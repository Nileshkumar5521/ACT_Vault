use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use tokio::net::UdpSocket;
use tokio::sync::{oneshot, Mutex};

use crate::error::{AppError, AppResult};
use crate::files::ftp_server::FileServerStatus;
use crate::files::safe_join_root;

const OP_RRQ: u16 = 1;
const OP_WRQ: u16 = 2;
const OP_DATA: u16 = 3;
const OP_ACK: u16 = 4;
const OP_ERROR: u16 = 5;
const BLOCK_SIZE: usize = 512;

struct RunningTftpServer {
    cancel: oneshot::Sender<()>,
    bind: String,
    root_dir: String,
    logs: Arc<Mutex<Vec<String>>>,
}

#[derive(Default)]
pub struct TftpServerManager {
    server: Mutex<Option<RunningTftpServer>>,
}

impl TftpServerManager {
    pub async fn start(
        &self,
        bind_ip: String,
        port: u16,
        root_dir: String,
        allow_write: bool,
    ) -> AppResult<FileServerStatus> {
        self.stop().await;
        let root = std::fs::canonicalize(&root_dir)
            .map_err(|e| AppError::InvalidInput(format!("Invalid TFTP root folder: {e}")))?;
        let ip = if bind_ip.trim().is_empty() { "0.0.0.0" } else { bind_ip.trim() };
        let bind = format!("{ip}:{}", if port == 0 { 69 } else { port });
        let socket = UdpSocket::bind(&bind)
            .await
            .map_err(|e| AppError::Session(format!("Cannot bind TFTP UDP server on {bind}: {e}")))?;
        let logs = Arc::new(Mutex::new(vec![format!(
            "TFTP server listening on udp://{bind} (root: {}, write={allow_write})",
            root.display()
        )]));
        let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();

        let logs_bg = logs.clone();
        let root_arc = Arc::new(root.clone());

        tokio::spawn(async move {
            let mut buf = [0u8; 600];
            loop {
                tokio::select! {
                    _ = &mut cancel_rx => break,
                    res = socket.recv_from(&mut buf) => {
                        match res {
                            Ok((n, peer)) if n >= 4 => {
                                let op = u16::from_be_bytes([buf[0], buf[1]]);
                                if let Some(filename) = parse_cstr(&buf[2..n]) {
                                    let l = logs_bg.clone();
                                    let r = root_arc.clone();
                                    match op {
                                        OP_RRQ => {
                                            tokio::spawn(serve_rrq(peer, r, filename, l));
                                        }
                                        OP_WRQ => {
                                            tokio::spawn(serve_wrq(peer, r, filename, allow_write, l));
                                        }
                                        _ => {}
                                    }
                                }
                            }
                            Ok(_) => {}
                            Err(_) => break,
                        }
                    }
                }
            }
        });

        let status = FileServerStatus {
            running: true,
            bind: bind.clone(),
            root_dir: root.display().to_string(),
            logs: logs.lock().await.clone(),
        };
        *self.server.lock().await = Some(RunningTftpServer {
            cancel: cancel_tx,
            bind,
            root_dir: root.display().to_string(),
            logs,
        });
        Ok(status)
    }

    pub async fn stop(&self) {
        if let Some(s) = self.server.lock().await.take() {
            let _ = s.cancel.send(());
        }
    }

    pub async fn status(&self) -> FileServerStatus {
        match self.server.lock().await.as_ref() {
            Some(s) => FileServerStatus {
                running: true,
                bind: s.bind.clone(),
                root_dir: s.root_dir.clone(),
                logs: s.logs.lock().await.clone(),
            },
            None => FileServerStatus {
                running: false,
                bind: String::new(),
                root_dir: String::new(),
                logs: vec![],
            },
        }
    }
}

async fn log_tftp(logs: &Arc<Mutex<Vec<String>>>, msg: String) {
    let mut g = logs.lock().await;
    g.push(msg);
    if g.len() > 200 {
        let d = g.len() - 200;
        g.drain(..d);
    }
}

async fn serve_rrq(
    peer: std::net::SocketAddr,
    root: Arc<PathBuf>,
    filename: String,
    logs: Arc<Mutex<Vec<String>>>,
) {
    let Ok(sock) = UdpSocket::bind("0.0.0.0:0").await else { return };
    let path = match safe_join_root(&root, &filename) {
        Ok(p) => p,
        Err(_) => {
            let _ = sock.send_to(&build_error(2, "Access denied"), peer).await;
            return;
        }
    };
    let data = match std::fs::read(&path) {
        Ok(d) => d,
        Err(_) => {
            let _ = sock.send_to(&build_error(1, "File not found"), peer).await;
            log_tftp(&logs, format!("[{peer}] GET {filename} -> NOT FOUND")).await;
            return;
        }
    };
    let mut ack_buf = [0u8; 64];
    let mut block: u16 = 1;
    let mut offset = 0usize;
    loop {
        let end = (offset + BLOCK_SIZE).min(data.len());
        let chunk = &data[offset..end];
        let pkt = build_data(block, chunk);
        let mut acked = false;
        for _ in 0..4 {
            let _ = sock.send_to(&pkt, peer).await;
            if let Ok(Ok((n, _))) =
                tokio::time::timeout(Duration::from_secs(2), sock.recv_from(&mut ack_buf)).await
            {
                if n >= 4
                    && u16::from_be_bytes([ack_buf[0], ack_buf[1]]) == OP_ACK
                    && u16::from_be_bytes([ack_buf[2], ack_buf[3]]) == block
                {
                    acked = true;
                    break;
                }
            }
        }
        if !acked {
            log_tftp(&logs, format!("[{peer}] GET {filename} -> TIMEOUT at block {block}")).await;
            return;
        }
        offset = end;
        if chunk.len() < BLOCK_SIZE {
            break;
        }
        block = block.wrapping_add(1);
    }
    log_tftp(&logs, format!("[{peer}] GET {filename} ({} bytes OK)", data.len())).await;
}

async fn serve_wrq(
    peer: std::net::SocketAddr,
    root: Arc<PathBuf>,
    filename: String,
    allow_write: bool,
    logs: Arc<Mutex<Vec<String>>>,
) {
    let Ok(sock) = UdpSocket::bind("0.0.0.0:0").await else { return };
    if !allow_write {
        let _ = sock.send_to(&build_error(2, "Server is read-only"), peer).await;
        return;
    }
    let path = match safe_join_root(&root, &filename) {
        Ok(p) => p,
        Err(_) => {
            let _ = sock.send_to(&build_error(2, "Access denied"), peer).await;
            return;
        }
    };
    let _ = sock.send_to(&build_ack(0), peer).await;
    let mut out = Vec::new();
    let mut buf = [0u8; 600];
    let mut expected: u16 = 1;
    loop {
        match tokio::time::timeout(Duration::from_secs(5), sock.recv_from(&mut buf)).await {
            Ok(Ok((n, _))) if n >= 4 => {
                let op = u16::from_be_bytes([buf[0], buf[1]]);
                let blk = u16::from_be_bytes([buf[2], buf[3]]);
                if op == OP_DATA && blk == expected {
                    let payload = &buf[4..n];
                    out.extend_from_slice(payload);
                    let _ = sock.send_to(&build_ack(expected), peer).await;
                    if payload.len() < BLOCK_SIZE {
                        break;
                    }
                    expected = expected.wrapping_add(1);
                }
            }
            _ => {
                log_tftp(&logs, format!("[{peer}] PUT {filename} -> TIMEOUT")).await;
                return;
            }
        }
    }
    if std::fs::write(&path, &out).is_ok() {
        log_tftp(&logs, format!("[{peer}] PUT {filename} ({} bytes OK)", out.len())).await;
    } else {
        let _ = sock.send_to(&build_error(0, "Disk write failed"), peer).await;
    }
}

// ─── TFTP Client (GET / PUT) ─────────────────────────────────────────────────

pub async fn tftp_get(host: &str, port: u16, remote_file: &str, local_path: &str) -> AppResult<usize> {
    let port = if port == 0 { 69 } else { port };
    let server_addr = format!("{}:{port}", host.trim());
    let sock = UdpSocket::bind("0.0.0.0:0").await?;
    let rrq = build_req(OP_RRQ, remote_file.trim());
    sock.send_to(&rrq, &server_addr).await?;

    let mut data = Vec::new();
    let mut buf = [0u8; 600];
    let mut expected: u16 = 1;
    loop {
        let (n, peer) = tokio::time::timeout(Duration::from_secs(5), sock.recv_from(&mut buf))
            .await
            .map_err(|_| AppError::Session("TFTP GET timed out".into()))??;
        if n < 4 {
            continue;
        }
        let op = u16::from_be_bytes([buf[0], buf[1]]);
        if op == OP_ERROR {
            let msg = parse_cstr(&buf[4..n]).unwrap_or_else(|| "TFTP error".into());
            return Err(AppError::Session(format!("TFTP server error: {msg}")));
        }
        let blk = u16::from_be_bytes([buf[2], buf[3]]);
        if op == OP_DATA && blk == expected {
            let payload = &buf[4..n];
            data.extend_from_slice(payload);
            sock.send_to(&build_ack(blk), peer).await?;
            if payload.len() < BLOCK_SIZE {
                break;
            }
            expected = expected.wrapping_add(1);
        }
    }
    let len = data.len();
    tokio::fs::write(local_path, data).await?;
    Ok(len)
}

pub async fn tftp_put(host: &str, port: u16, local_path: &str, remote_file: &str) -> AppResult<usize> {
    let port = if port == 0 { 69 } else { port };
    let server_addr = format!("{}:{port}", host.trim());
    let data = tokio::fs::read(local_path).await?;
    let sock = UdpSocket::bind("0.0.0.0:0").await?;
    let wrq = build_req(OP_WRQ, remote_file.trim());
    sock.send_to(&wrq, &server_addr).await?;

    let mut buf = [0u8; 256];
    let (n, peer) = tokio::time::timeout(Duration::from_secs(5), sock.recv_from(&mut buf))
        .await
        .map_err(|_| AppError::Session("TFTP PUT handshake timed out".into()))??;
    if n < 4 {
        return Err(AppError::Session("Invalid TFTP response".into()));
    }
    let op = u16::from_be_bytes([buf[0], buf[1]]);
    if op == OP_ERROR {
        let msg = parse_cstr(&buf[4..n]).unwrap_or_else(|| "TFTP error".into());
        return Err(AppError::Session(format!("TFTP server error: {msg}")));
    }

    let mut block: u16 = 1;
    let mut offset = 0usize;
    loop {
        let end = (offset + BLOCK_SIZE).min(data.len());
        let chunk = &data[offset..end];
        sock.send_to(&build_data(block, chunk), peer).await?;
        let (an, _) = tokio::time::timeout(Duration::from_secs(5), sock.recv_from(&mut buf))
            .await
            .map_err(|_| AppError::Session("TFTP PUT ACK timed out".into()))??;
        if an >= 4 && u16::from_be_bytes([buf[0], buf[1]]) == OP_ERROR {
            let msg = parse_cstr(&buf[4..an]).unwrap_or_else(|| "TFTP error".into());
            return Err(AppError::Session(format!("TFTP server error: {msg}")));
        }
        offset = end;
        if chunk.len() < BLOCK_SIZE {
            break;
        }
        block = block.wrapping_add(1);
    }
    Ok(data.len())
}

fn build_req(op: u16, filename: &str) -> Vec<u8> {
    let mut v = Vec::new();
    v.extend_from_slice(&op.to_be_bytes());
    v.extend_from_slice(filename.as_bytes());
    v.push(0);
    v.extend_from_slice(b"octet");
    v.push(0);
    v
}

fn build_data(block: u16, payload: &[u8]) -> Vec<u8> {
    let mut v = Vec::with_capacity(4 + payload.len());
    v.extend_from_slice(&OP_DATA.to_be_bytes());
    v.extend_from_slice(&block.to_be_bytes());
    v.extend_from_slice(payload);
    v
}

fn build_ack(block: u16) -> [u8; 4] {
    [0, OP_ACK as u8, (block >> 8) as u8, (block & 0xFF) as u8]
}

fn build_error(code: u16, msg: &str) -> Vec<u8> {
    let mut v = Vec::new();
    v.extend_from_slice(&OP_ERROR.to_be_bytes());
    v.extend_from_slice(&code.to_be_bytes());
    v.extend_from_slice(msg.as_bytes());
    v.push(0);
    v
}

fn parse_cstr(bytes: &[u8]) -> Option<String> {
    let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
    let s = String::from_utf8_lossy(&bytes[..end]).into_owned();
    if s.is_empty() { None } else { Some(s) }
}
