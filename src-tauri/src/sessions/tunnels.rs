use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::{oneshot, Mutex};

use crate::error::{AppError, AppResult};
use crate::sessions::ssh::{connect_standalone_handle, SshClientHandler};
use crate::vault::db::VaultDb;
use crate::vault::models::TunnelItem;

#[derive(Debug, Clone, Serialize)]
pub struct TunnelStatus {
    pub id: String,
    pub running: bool,
    pub active_connections: usize,
    pub error: Option<String>,
}

struct RunningTunnel {
    cancel: oneshot::Sender<()>,
    active_conns: Arc<AtomicUsize>,
    error: Arc<Mutex<Option<String>>>,
}

#[derive(Default)]
pub struct TunnelManager {
    running: Mutex<HashMap<String, RunningTunnel>>,
}

impl TunnelManager {
    pub async fn start_tunnel(
        &self,
        db: Arc<VaultDb>,
        tunnel: TunnelItem,
        password: Option<String>,
        private_key: Option<String>,
        host: String,
        port: u16,
        username: String,
    ) -> AppResult<()> {
        if self.running.lock().await.contains_key(&tunnel.id) {
            return Ok(());
        }

        let handle = connect_standalone_handle(
            db,
            &host,
            port,
            &username,
            password.as_deref(),
            private_key.as_deref(),
        )
        .await?;

        let bind_addr = format!("{}:{}", tunnel.local_host, tunnel.local_port);
        let active_conns = Arc::new(AtomicUsize::new(0));
        let err_slot = Arc::new(Mutex::new(None));
        let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();

        if tunnel.tunnel_type == "remote" {
            handle
                .tcpip_forward(tunnel.remote_host.clone(), tunnel.remote_port as u32)
                .await
                .map_err(|e| AppError::Session(format!("Remote forward failed: {e}")))?;
            let id = tunnel.id.clone();
            let r_host = tunnel.remote_host.clone();
            let r_port = tunnel.remote_port as u32;
            tokio::spawn(async move {
                let _ = (&mut cancel_rx).await;
                let _ = handle.cancel_tcpip_forward(r_host, r_port).await;
                let _ = id;
            });
        } else {
            let listener = TcpListener::bind(&bind_addr)
                .await
                .map_err(|e| AppError::Session(format!("Failed to bind {bind_addr}: {e}")))?;
            let is_dynamic = tunnel.tunnel_type == "dynamic";
            let r_host = tunnel.remote_host.clone();
            let r_port = tunnel.remote_port as u32;
            let conns = active_conns.clone();
            let err_bg = err_slot.clone();

            tokio::spawn(async move {
                loop {
                    tokio::select! {
                        _ = &mut cancel_rx => break,
                        res = listener.accept() => {
                            match res {
                                Ok((socket, peer)) => {
                                    let h = handle.clone();
                                    let c = conns.clone();
                                    let rh = r_host.clone();
                                    tokio::spawn(async move {
                                        c.fetch_add(1, Ordering::Relaxed);
                                        let _ = if is_dynamic {
                                            proxy_socks5(socket, h, peer.ip().to_string(), peer.port() as u32).await
                                        } else {
                                            proxy_local_forward(socket, h, rh, r_port, peer.ip().to_string(), peer.port() as u32).await
                                        };
                                        c.fetch_sub(1, Ordering::Relaxed);
                                    });
                                }
                                Err(e) => {
                                    *err_bg.lock().await = Some(e.to_string());
                                    break;
                                }
                            }
                        }
                    }
                }
            });
        }

        self.running.lock().await.insert(
            tunnel.id,
            RunningTunnel {
                cancel: cancel_tx,
                active_conns,
                error: err_slot,
            },
        );
        Ok(())
    }

    pub async fn stop_tunnel(&self, id: &str) {
        if let Some(rt) = self.running.lock().await.remove(id) {
            let _ = rt.cancel.send(());
        }
    }

    pub async fn stop_all(&self) {
        let mut map = self.running.lock().await;
        for (_, rt) in map.drain() {
            let _ = rt.cancel.send(());
        }
    }

    pub async fn statuses(&self) -> Vec<TunnelStatus> {
        let map = self.running.lock().await;
        let mut out = Vec::with_capacity(map.len());
        for (id, rt) in map.iter() {
            out.push(TunnelStatus {
                id: id.clone(),
                running: true,
                active_connections: rt.active_conns.load(Ordering::Relaxed),
                error: rt.error.lock().await.clone(),
            });
        }
        out
    }
}

async fn proxy_local_forward(
    mut socket: tokio::net::TcpStream,
    handle: Arc<russh::client::Handle<SshClientHandler>>,
    remote_host: String,
    remote_port: u32,
    origin_ip: String,
    origin_port: u32,
) -> AppResult<()> {
    let channel = handle
        .channel_open_direct_tcpip(remote_host, remote_port, origin_ip, origin_port)
        .await
        .map_err(|e| AppError::Session(format!("direct-tcpip failed: {e}")))?;
    let mut remote = channel.into_stream();
    let _ = tokio::io::copy_bidirectional(&mut socket, &mut remote).await;
    Ok(())
}

async fn proxy_socks5(
    mut socket: tokio::net::TcpStream,
    handle: Arc<russh::client::Handle<SshClientHandler>>,
    origin_ip: String,
    origin_port: u32,
) -> AppResult<()> {
    // SOCKS5 greeting
    let mut head = [0u8; 2];
    socket.read_exact(&mut head).await?;
    if head[0] != 0x05 {
        return Err(AppError::Session("Only SOCKS5 supported".into()));
    }
    let mut methods = vec![0u8; head[1] as usize];
    socket.read_exact(&mut methods).await?;
    socket.write_all(&[0x05, 0x00]).await?; // No auth

    // CONNECT request
    let mut req = [0u8; 4];
    socket.read_exact(&mut req).await?;
    if req[1] != 0x01 {
        socket.write_all(&[0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0]).await?;
        return Err(AppError::Session("Only SOCKS5 CONNECT supported".into()));
    }
    let target_host = match req[3] {
        0x01 => {
            let mut ip = [0u8; 4];
            socket.read_exact(&mut ip).await?;
            std::net::Ipv4Addr::from(ip).to_string()
        }
        0x03 => {
            let mut len = [0u8; 1];
            socket.read_exact(&mut len).await?;
            let mut dom = vec![0u8; len[0] as usize];
            socket.read_exact(&mut dom).await?;
            String::from_utf8_lossy(&dom).into_owned()
        }
        0x04 => {
            let mut ip = [0u8; 16];
            socket.read_exact(&mut ip).await?;
            std::net::Ipv6Addr::from(ip).to_string()
        }
        _ => return Err(AppError::Session("Unsupported SOCKS5 ATYP".into())),
    };
    let mut port_bytes = [0u8; 2];
    socket.read_exact(&mut port_bytes).await?;
    let target_port = u16::from_be_bytes(port_bytes) as u32;

    match handle
        .channel_open_direct_tcpip(target_host, target_port, origin_ip, origin_port)
        .await
    {
        Ok(channel) => {
            socket.write_all(&[0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]).await?;
            let mut remote = channel.into_stream();
            let _ = tokio::io::copy_bidirectional(&mut socket, &mut remote).await;
            Ok(())
        }
        Err(e) => {
            let _ = socket.write_all(&[0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]).await;
            Err(AppError::Session(format!("SOCKS5 forward failed: {e}")))
        }
    }
}
