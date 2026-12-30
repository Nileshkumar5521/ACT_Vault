use std::collections::HashMap;
use std::time::Duration;

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use cipher::{generic_array::GenericArray, BlockEncrypt, KeyInit};
use des::Des;
use serde::Serialize;
use tauri::ipc::Channel;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, oneshot, Mutex};

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum VncEvent {
    Init { width: u16, height: u16, name: String },
    Rect { x: u16, y: u16, w: u16, h: u16, rgba_b64: String },
    Closed { reason: String },
}

pub enum VncInput {
    Pointer { x: u16, y: u16, buttons: u8 },
    Key { keysym: u32, down: bool },
}

struct VncHandle {
    tx: mpsc::Sender<VncInput>,
    cancel: oneshot::Sender<()>,
}

#[derive(Default)]
pub struct VncManager {
    sessions: Mutex<HashMap<String, VncHandle>>,
}

impl VncManager {
    pub async fn connect(
        &self,
        tab_id: String,
        host: String,
        port: u16,
        password: Option<String>,
        on_event: Channel<VncEvent>,
    ) -> AppResult<()> {
        let port = if port == 0 { 5900 } else { port };
        let addr = format!("{}:{port}", host.trim());
        let mut stream = tokio::time::timeout(Duration::from_secs(12), TcpStream::connect(&addr))
            .await
            .map_err(|_| AppError::Session(format!("VNC connect to {addr} timed out")))?
            .map_err(|e| AppError::Session(format!("VNC connect failed: {e}")))?;

        // Protocol version handshake
        let mut ver = [0u8; 12];
        stream.read_exact(&mut ver).await?;
        let is_38 = ver.starts_with(b"RFB 003.008") || ver.starts_with(b"RFB 003.007");
        stream
            .write_all(if is_38 { b"RFB 003.008\n" } else { b"RFB 003.003\n" })
            .await?;

        // Security negotiation
        let sec_type: u8 = if is_38 {
            let n = stream.read_u8().await?;
            if n == 0 {
                return Err(AppError::Session("VNC server rejected connection".into()));
            }
            let mut types = vec![0u8; n as usize];
            stream.read_exact(&mut types).await?;
            let chosen = if types.contains(&1) {
                1u8
            } else if types.contains(&2) {
                2u8
            } else {
                return Err(AppError::Session(format!(
                    "Unsupported VNC security types: {types:?}"
                )));
            };
            stream.write_u8(chosen).await?;
            chosen
        } else {
            stream.read_u32().await? as u8
        };

        if sec_type == 2 {
            let mut challenge = [0u8; 16];
            stream.read_exact(&mut challenge).await?;
            let pw = password.unwrap_or_default();
            let resp = vnc_des_encrypt(&pw, &challenge);
            stream.write_all(&resp).await?;
            let res = stream.read_u32().await?;
            if res != 0 {
                return Err(AppError::Session("VNC authentication failed".into()));
            }
        } else if is_38 && sec_type == 1 {
            let res = stream.read_u32().await?;
            if res != 0 {
                return Err(AppError::Session("VNC security handshake failed".into()));
            }
        }

        // ClientInit (shared = 1)
        stream.write_u8(1).await?;

        // ServerInit
        let width = stream.read_u16().await?;
        let height = stream.read_u16().await?;
        let mut pixfmt = [0u8; 16];
        stream.read_exact(&mut pixfmt).await?;
        let name_len = stream.read_u32().await? as usize;
        let mut name_buf = vec![0u8; name_len.min(512)];
        stream.read_exact(&mut name_buf).await?;
        let name = String::from_utf8_lossy(&name_buf).into_owned();

        // SetPixelFormat: 32bpp, depth 24, little-endian, true color, RGB shifts 0/8/16 (RGBA!)
        let set_pf: [u8; 20] = [
            0, 0, 0, 0, // msg=0, pad
            32, 24, 0, 1, // bpp, depth, big-endian=0, true-color=1
            0, 255, 0, 255, 0, 255, // red/green/blue max
            0, 8, 16, // red/green/blue shifts -> RGBA byte order
            0, 0, 0, // pad
        ];
        stream.write_all(&set_pf).await?;

        // SetEncodings: Raw (0)
        let set_enc: [u8; 8] = [2, 0, 0, 1, 0, 0, 0, 0];
        stream.write_all(&set_enc).await?;

        let _ = on_event.send(VncEvent::Init { width, height, name });

        // Request initial full frame
        request_update(&mut stream, 0, 0, 0, width, height).await?;

        let (tx, mut rx) = mpsc::channel::<VncInput>(128);
        let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
        self.sessions.lock().await.insert(
            tab_id.clone(),
            VncHandle {
                tx,
                cancel: cancel_tx,
            },
        );

        let (mut r, mut w) = stream.into_split();
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(Duration::from_millis(80));
            loop {
                tokio::select! {
                    _ = &mut cancel_rx => break,
                    _ = ticker.tick() => {
                        let req = [
                            3, 1, 0, 0, 0, 0,
                            (width >> 8) as u8, (width & 0xFF) as u8,
                            (height >> 8) as u8, (height & 0xFF) as u8,
                        ];
                        if w.write_all(&req).await.is_err() {
                            break;
                        }
                    }
                    Some(ev) = rx.recv() => {
                        match ev {
                            VncInput::Pointer { x, y, buttons } => {
                                let msg = [
                                    5, buttons,
                                    (x >> 8) as u8, (x & 0xFF) as u8,
                                    (y >> 8) as u8, (y & 0xFF) as u8,
                                ];
                                let _ = w.write_all(&msg).await;
                            }
                            VncInput::Key { keysym, down } => {
                                let mut msg = [0u8; 8];
                                msg[0] = 4;
                                msg[1] = if down { 1 } else { 0 };
                                msg[4..8].copy_from_slice(&keysym.to_be_bytes());
                                let _ = w.write_all(&msg).await;
                            }
                        }
                    }
                    msg_type = r.read_u8() => {
                        match msg_type {
                            Ok(0) => {
                                // FramebufferUpdate
                                if r.read_u8().await.is_err() { break; }
                                let Ok(rects) = r.read_u16().await else { break; };
                                for _ in 0..rects {
                                    let Ok(rx_pos) = r.read_u16().await else { break; };
                                    let Ok(ry_pos) = r.read_u16().await else { break; };
                                    let Ok(rw) = r.read_u16().await else { break; };
                                    let Ok(rh) = r.read_u16().await else { break; };
                                    let Ok(enc) = r.read_i32().await else { break; };
                                    if enc == 0 {
                                        let len = (rw as usize) * (rh as usize) * 4;
                                        let mut px = vec![0u8; len];
                                        if r.read_exact(&mut px).await.is_err() { break; }
                                        for chunk in px.chunks_exact_mut(4) {
                                            chunk[3] = 255; // Opaque alpha
                                        }
                                        if on_event.send(VncEvent::Rect {
                                            x: rx_pos,
                                            y: ry_pos,
                                            w: rw,
                                            h: rh,
                                            rgba_b64: B64.encode(&px),
                                        }).is_err() {
                                            break;
                                        }
                                    } else {
                                        break;
                                    }
                                }
                            }
                            Ok(1) => {
                                // SetColourMapEntries (skip)
                                let _ = r.read_u8().await;
                                let _ = r.read_u16().await;
                                if let Ok(n) = r.read_u16().await {
                                    let mut skip = vec![0u8; (n as usize) * 6];
                                    let _ = r.read_exact(&mut skip).await;
                                }
                            }
                            Ok(2) => {} // Bell
                            Ok(3) => {
                                // ServerCutText (skip)
                                let mut pad = [0u8; 3];
                                let _ = r.read_exact(&mut pad).await;
                                if let Ok(n) = r.read_u32().await {
                                    let mut skip = vec![0u8; (n as usize).min(65536)];
                                    let _ = r.read_exact(&mut skip).await;
                                }
                            }
                            _ => break,
                        }
                    }
                }
            }
            let _ = on_event.send(VncEvent::Closed {
                reason: "VNC session disconnected".into(),
            });
        });

        Ok(())
    }

    pub async fn send_input(&self, tab_id: &str, input: VncInput) {
        if let Some(h) = self.sessions.lock().await.get(tab_id) {
            let _ = h.tx.try_send(input);
        }
    }

    pub async fn close(&self, tab_id: &str) {
        if let Some(h) = self.sessions.lock().await.remove(tab_id) {
            let _ = h.cancel.send(());
        }
    }

    pub async fn close_all(&self) {
        for (_, h) in self.sessions.lock().await.drain() {
            let _ = h.cancel.send(());
        }
    }
}

async fn request_update(
    stream: &mut TcpStream,
    inc: u8,
    x: u16,
    y: u16,
    w: u16,
    h: u16,
) -> AppResult<()> {
    let req = [
        3,
        inc,
        (x >> 8) as u8,
        (x & 0xFF) as u8,
        (y >> 8) as u8,
        (y & 0xFF) as u8,
        (w >> 8) as u8,
        (w & 0xFF) as u8,
        (h >> 8) as u8,
        (h & 0xFF) as u8,
    ];
    stream.write_all(&req).await?;
    Ok(())
}

fn vnc_des_encrypt(password: &str, challenge: &[u8; 16]) -> [u8; 16] {
    let mut key_bytes = [0u8; 8];
    for (i, b) in password.bytes().take(8).enumerate() {
        key_bytes[i] = b.reverse_bits();
    }
    let cipher = Des::new(GenericArray::from_slice(&key_bytes));
    let mut out = [0u8; 16];
    let mut b1 = GenericArray::clone_from_slice(&challenge[0..8]);
    let mut b2 = GenericArray::clone_from_slice(&challenge[8..16]);
    cipher.encrypt_block(&mut b1);
    cipher.encrypt_block(&mut b2);
    out[0..8].copy_from_slice(&b1);
    out[8..16].copy_from_slice(&b2);
    out
}
