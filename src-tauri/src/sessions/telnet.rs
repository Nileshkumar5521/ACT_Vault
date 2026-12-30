use std::sync::Arc;

use tauri::ipc::Channel;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, oneshot};

use crate::error::{AppError, AppResult};
use crate::sessions::pty::{SessionManager, StreamHandle};

const IAC: u8 = 255;
const DONT: u8 = 254;
const DO: u8 = 253;
const WONT: u8 = 252;
const WILL: u8 = 251;
const SB: u8 = 250;
const SE: u8 = 240;

/// Spawn an async Telnet TCP session with minimal IAC negotiation (refuse unknown options cleanly).
pub async fn spawn_telnet(
    mgr: Arc<SessionManager>,
    tab_id: String,
    host: String,
    port: u16,
    on_data: Channel<String>,
) -> AppResult<()> {
    let addr = format!("{host}:{port}");
    let stream = TcpStream::connect(&addr)
        .await
        .map_err(|e| AppError::Session(format!("Telnet connect to {addr} failed: {e}")))?;

    let (mut reader, mut writer) = stream.into_split();
    let (tx, mut rx) = mpsc::channel::<Vec<u8>>(128);
    let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();

    mgr.insert(tab_id.clone(), Box::new(StreamHandle::new(tx.clone(), cancel_tx, "Telnet")));

    let _ = on_data.send(format!("\x1b[36mConnected via Telnet to {addr}\x1b[0m\r\n"));

    tokio::spawn(async move {
        let mut buf = [0u8; 4096];
        let mut in_sb = false;
        loop {
            tokio::select! {
                _ = &mut cancel_rx => break,
                maybe_out = rx.recv() => {
                    match maybe_out {
                        Some(bytes) => {
                            if writer.write_all(&bytes).await.is_err() {
                                break;
                            }
                        }
                        None => break,
                    }
                }
                read_res = reader.read(&mut buf) => {
                    match read_res {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            let (clean, replies) = filter_iac(&buf[..n], &mut in_sb);
                            if !replies.is_empty() {
                                let _ = writer.write_all(&replies).await;
                            }
                            if !clean.is_empty() {
                                let text = String::from_utf8_lossy(&clean).into_owned();
                                mgr.push_output(&tab_id, &text);
                                if on_data.send(text).is_err() {
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        }
        let _ = on_data.send("\r\n\x1b[90m[Telnet connection closed]\x1b[0m\r\n".into());
        mgr.close(&tab_id);
    });

    Ok(())
}

/// Strip Telnet IAC command sequences from stream output and generate safe WONT/DONT replies.
pub fn filter_iac(input: &[u8], in_sb: &mut bool) -> (Vec<u8>, Vec<u8>) {
    let mut out = Vec::with_capacity(input.len());
    let mut replies = Vec::new();
    let mut i = 0;

    while i < input.len() {
        let b = input[i];
        if *in_sb {
            if b == IAC && i + 1 < input.len() && input[i + 1] == SE {
                *in_sb = false;
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }
        if b == IAC {
            if i + 1 >= input.len() {
                break;
            }
            let cmd = input[i + 1];
            match cmd {
                IAC => {
                    out.push(IAC);
                    i += 2;
                }
                SB => {
                    *in_sb = true;
                    i += 2;
                }
                DO | DONT => {
                    if i + 2 >= input.len() {
                        break;
                    }
                    let opt = input[i + 2];
                    if cmd == DO {
                        replies.extend_from_slice(&[IAC, WONT, opt]);
                    }
                    i += 3;
                }
                WILL | WONT => {
                    if i + 2 >= input.len() {
                        break;
                    }
                    let opt = input[i + 2];
                    if cmd == WILL {
                        replies.extend_from_slice(&[IAC, DONT, opt]);
                    }
                    i += 3;
                }
                _ => {
                    i += 2;
                }
            }
        } else {
            out.push(b);
            i += 1;
        }
    }

    (out, replies)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iac_refuses_do_and_preserves_text() {
        let mut in_sb = false;
        let data = b"Hello\xff\xfd\x18World";
        let (clean, replies) = filter_iac(data, &mut in_sb);
        assert_eq!(clean, b"HelloWorld");
        assert_eq!(replies, vec![IAC, WONT, 0x18]);
    }
}
