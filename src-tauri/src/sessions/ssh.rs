use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use russh::client::{self, Handle, Handler};
use russh::keys::{decode_secret_key, HashAlg, PrivateKeyWithHashAlg, PublicKeyOrCertificate};
use russh::ChannelMsg;
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::FileAttributes;
use tauri::ipc::Channel;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{mpsc, oneshot, Mutex};

use crate::error::{AppError, AppResult};
use crate::files::FileEntry;
use crate::sessions::pty::{SessionManager, StreamHandle};
use crate::vault::db::VaultDb;

pub struct SshClientHandler {
    host_port: String,
    db: Arc<VaultDb>,
    trust_new_host: bool,
}

impl Handler for SshClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_public_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let fp = format!("{server_public_key:?}");
        let algo = "ssh-hostkey".to_string();
        match self.db.get_known_host(&self.host_port) {
            Ok(Some((_saved_algo, saved_fp))) => {
                if saved_fp == fp {
                    Ok(true)
                } else {
                    tracing::warn!("SSH host key mismatch for {}", self.host_port);
                    Ok(false)
                }
            }
            Ok(None) => {
                if self.trust_new_host {
                    let _ = self.db.save_known_host(&self.host_port, &algo, &fp);
                    Ok(true)
                } else {
                    Ok(false)
                }
            }
            Err(_) => Ok(false),
        }
    }
}

pub struct ActiveSshSession {
    pub handle: Arc<Handle<SshClientHandler>>,
    pub sftp: Option<Arc<SftpSession>>,
    pub host: String,
    pub port: u16,
    pub username: String,
}

#[derive(Default)]
pub struct SshManager {
    sessions: Mutex<HashMap<String, ActiveSshSession>>,
}

pub struct SshConnectOptions {
    pub tab_id: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: Option<String>,
    pub private_key: Option<String>,
    pub cols: u16,
    pub rows: u16,
    pub trust_new_host: bool,
}

impl SshManager {
    pub async fn connect_shell(
        &self,
        db: Arc<VaultDb>,
        term_mgr: Arc<SessionManager>,
        opts: SshConnectOptions,
        on_data: Channel<String>,
    ) -> AppResult<String> {
        let port = if opts.port == 0 { 22 } else { opts.port };
        let host_port = format!("{}:{port}", opts.host.trim());

        let config = Arc::new(client::Config {
            inactivity_timeout: Some(Duration::from_secs(600)),
            keepalive_interval: Some(Duration::from_secs(30)),
            ..Default::default()
        });

        let handler = SshClientHandler {
            host_port: host_port.clone(),
            db,
            trust_new_host: opts.trust_new_host,
        };

        let mut handle = tokio::time::timeout(
            Duration::from_secs(15),
            client::connect(config, (opts.host.trim(), port), handler),
        )
        .await
        .map_err(|_| AppError::Session(format!("SSH connection to {host_port} timed out")))?
        .map_err(|e| {
            AppError::Session(format!(
                "SSH connect to {host_port} failed (verify host/key/TOFU): {e}"
            ))
        })?;

        let user = if opts.username.trim().is_empty() {
            "root".to_string()
        } else {
            opts.username.trim().to_string()
        };

        let mut authed = false;
        if let Some(key_pem) = opts.private_key.as_deref().filter(|s| !s.trim().is_empty()) {
            let key_pair = decode_secret_key(key_pem, None)
                .map_err(|e| AppError::Session(format!("Invalid SSH private key: {e}")))?;
            let pk = PrivateKeyWithHashAlg::new(Arc::new(key_pair), Some(HashAlg::Sha256));
            let res = handle
                .authenticate_publickey(&user, pk)
                .await
                .map_err(|e| AppError::Session(format!("SSH key auth error: {e}")))?;
            authed = res.success();
        }

        if !authed {
            if let Some(pw) = opts.password.as_deref().filter(|s| !s.is_empty()) {
                let res = handle
                    .authenticate_password(&user, pw)
                    .await
                    .map_err(|e| AppError::Session(format!("SSH password auth error: {e}")))?;
                authed = res.success();
            }
        }

        if !authed {
            return Err(AppError::Session(format!(
                "SSH authentication failed for {user}@{host_port}. Save a valid password or private key on the session (or use OpenSSH mode for interactive prompt)."
            )));
        }

        // Open interactive PTY shell channel
        let mut channel = handle
            .channel_open_session()
            .await
            .map_err(|e| AppError::Session(format!("Failed to open SSH shell channel: {e}")))?;
        channel
            .request_pty(
                true,
                "xterm-256color",
                opts.cols.max(20) as u32,
                opts.rows.max(5) as u32,
                0,
                0,
                &[],
            )
            .await
            .map_err(|e| AppError::Session(format!("Failed to request PTY: {e}")))?;
        channel
            .request_shell(true)
            .await
            .map_err(|e| AppError::Session(format!("Failed to request shell: {e}")))?;

        // Open paired SFTP subsystem channel automatically so the side file explorer works instantly
        let sftp = match handle.channel_open_session().await {
            Ok(sftp_ch) => match sftp_ch.request_subsystem(true, "sftp").await {
                Ok(_) => SftpSession::new(sftp_ch.into_stream())
                    .await
                    .ok()
                    .map(Arc::new),
                Err(_) => None,
            },
            Err(_) => None,
        };
        let has_sftp = sftp.is_some();

        let handle_arc = Arc::new(handle);
        {
            let mut map = self.sessions.lock().await;
            map.insert(
                opts.tab_id.clone(),
                ActiveSshSession {
                    handle: handle_arc,
                    sftp,
                    host: opts.host.trim().to_string(),
                    port,
                    username: user.clone(),
                },
            );
        }

        let (write_tx, mut write_rx) = mpsc::channel::<Vec<u8>>(256);
        let (resize_tx, mut resize_rx) = mpsc::channel::<(u16, u16)>(32);
        let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();

        term_mgr.insert(
            opts.tab_id.clone(),
            Box::new(StreamHandle::with_resize(
                write_tx,
                resize_tx,
                cancel_tx,
                "SSH",
            )),
        );

        let _ = on_data.send(format!(
            "\x1b[32mConnected via native SSH (russh) to {user}@{host_port}{}\x1b[0m\r\n",
            if has_sftp { " [SFTP Ready]" } else { "" }
        ));

        let tab_id_bg = opts.tab_id.clone();
        let term_mgr_bg = term_mgr.clone();
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut cancel_rx => {
                        let _ = channel.close().await;
                        break;
                    }
                    Some(bytes) = write_rx.recv() => {
                        if channel.data(&bytes[..]).await.is_err() {
                            break;
                        }
                    }
                    Some((c, r)) = resize_rx.recv() => {
                        let _ = channel.window_change(c as u32, r as u32, 0, 0).await;
                    }
                    msg = channel.wait() => {
                        match msg {
                            Some(ChannelMsg::Data { data }) => {
                                let text = String::from_utf8_lossy(&data).into_owned();
                                term_mgr_bg.push_output(&tab_id_bg, &text);
                                if on_data.send(text).is_err() {
                                    break;
                                }
                            }
                            Some(ChannelMsg::ExtendedData { data, .. }) => {
                                let text = String::from_utf8_lossy(&data).into_owned();
                                term_mgr_bg.push_output(&tab_id_bg, &text);
                                let _ = on_data.send(text);
                            }
                            Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) | None => break,
                            _ => {}
                        }
                    }
                }
            }
            let _ = on_data.send("\r\n\x1b[90m[SSH session closed]\x1b[0m\r\n".into());
            term_mgr_bg.close(&tab_id_bg);
        });

        Ok(if has_sftp {
            "connected_sftp".into()
        } else {
            "connected".into()
        })
    }

    pub async fn get_sftp(&self, tab_id: &str) -> AppResult<Arc<SftpSession>> {
        let map = self.sessions.lock().await;
        let sess = map
            .get(tab_id)
            .ok_or_else(|| AppError::NotFound("No active native SSH session for this tab".into()))?;
        sess.sftp
            .clone()
            .ok_or_else(|| AppError::Session("SFTP subsystem is not available on this server".into()))
    }

    pub async fn get_handle(&self, tab_id: &str) -> Option<Arc<Handle<SshClientHandler>>> {
        let map = self.sessions.lock().await;
        map.get(tab_id).map(|s| s.handle.clone())
    }

    pub async fn remove(&self, tab_id: &str) {
        let mut map = self.sessions.lock().await;
        map.remove(tab_id);
    }

    pub async fn remove_all(&self) {
        let mut map = self.sessions.lock().await;
        map.clear();
    }

    pub async fn has_sftp(&self, tab_id: &str) -> bool {
        let map = self.sessions.lock().await;
        map.get(tab_id).and_then(|s| s.sftp.as_ref()).is_some()
    }
}

pub async fn connect_standalone_handle(
    db: Arc<VaultDb>,
    host: &str,
    port: u16,
    username: &str,
    password: Option<&str>,
    private_key: Option<&str>,
) -> AppResult<Arc<Handle<SshClientHandler>>> {
    let port = if port == 0 { 22 } else { port };
    let host_port = format!("{}:{port}", host.trim());
    let config = Arc::new(client::Config {
        inactivity_timeout: Some(Duration::from_secs(600)),
        keepalive_interval: Some(Duration::from_secs(30)),
        ..Default::default()
    });
    let handler = SshClientHandler {
        host_port: host_port.clone(),
        db,
        trust_new_host: true,
    };
    let mut handle = tokio::time::timeout(
        Duration::from_secs(15),
        client::connect(config, (host.trim(), port), handler),
    )
    .await
    .map_err(|_| AppError::Session(format!("SSH tunnel connect to {host_port} timed out")))?
    .map_err(|e| AppError::Session(format!("SSH tunnel connect failed: {e}")))?;

    let mut authed = false;
    if let Some(kp) = private_key.filter(|s| !s.trim().is_empty()) {
        let key_pair = decode_secret_key(kp, None)
            .map_err(|e| AppError::Session(format!("Invalid private key: {e}")))?;
        let pk = PrivateKeyWithHashAlg::new(Arc::new(key_pair), Some(HashAlg::Sha256));
        authed = handle
            .authenticate_publickey(username, pk)
            .await
            .map_err(|e| AppError::Session(e.to_string()))?
            .success();
    }
    if !authed {
        if let Some(pw) = password.filter(|s| !s.is_empty()) {
            authed = handle
                .authenticate_password(username, pw)
                .await
                .map_err(|e| AppError::Session(e.to_string()))?
                .success();
        }
    }
    if !authed {
        return Err(AppError::Session("SSH tunnel authentication failed".into()));
    }
    Ok(Arc::new(handle))
}

// ─── SFTP Operations ─────────────────────────────────────────────────────────

pub async fn sftp_list_dir(sftp: Arc<SftpSession>, path: &str) -> AppResult<(String, Vec<FileEntry>)> {
    let target = if path.trim().is_empty() { "." } else { path.trim() };
    let canon = sftp
        .canonicalize(target)
        .await
        .unwrap_or_else(|_| target.to_string());
    let rd = sftp
        .read_dir(&canon)
        .await
        .map_err(|e| AppError::Session(format!("SFTP list failed: {e}")))?;

    let mut entries = Vec::new();
    for item in rd {
        let name = item.file_name();
        if name == "." || name == ".." {
            continue;
        }
        let meta = item.metadata();
        let full_path = if canon == "/" {
            format!("/{name}")
        } else {
            format!("{}/{name}", canon.trim_end_matches('/'))
        };
        let is_dir = meta.is_dir();
        let perms = meta
            .permissions
            .map(|p| format!("{:o}", p & 0o7777))
            .unwrap_or_default();
        entries.push(FileEntry {
            name,
            path: full_path,
            is_dir,
            size: meta.size.unwrap_or(0),
            modified: meta.mtime.map(|m| m.to_string()),
            permissions: if perms.is_empty() { None } else { Some(perms) },
        });
    }
    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok((canon, entries))
}

pub async fn sftp_read_text(sftp: Arc<SftpSession>, path: &str) -> AppResult<String> {
    let mut file = sftp
        .open(path)
        .await
        .map_err(|e| AppError::Session(format!("SFTP open failed: {e}")))?;
    let mut buf = Vec::new();
    file.read_to_end(&mut buf)
        .await
        .map_err(|e| AppError::Session(format!("SFTP read failed: {e}")))?;
    if buf.len() > 2 * 1024 * 1024 {
        return Err(AppError::InvalidInput("File is larger than 2 MB inline editor limit".into()));
    }
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

pub async fn sftp_write_text(sftp: Arc<SftpSession>, path: &str, content: &str) -> AppResult<()> {
    let mut file = sftp
        .create(path)
        .await
        .map_err(|e| AppError::Session(format!("SFTP create failed: {e}")))?;
    file.write_all(content.as_bytes())
        .await
        .map_err(|e| AppError::Session(format!("SFTP write failed: {e}")))?;
    file.flush()
        .await
        .map_err(|e| AppError::Session(format!("SFTP flush failed: {e}")))?;
    Ok(())
}

pub async fn sftp_upload(sftp: Arc<SftpSession>, local_path: &str, remote_dir: &str) -> AppResult<String> {
    let lp = Path::new(local_path);
    let fname = lp
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| AppError::InvalidInput("Invalid local filename".into()))?;
    let dest = if remote_dir == "/" {
        format!("/{fname}")
    } else {
        format!("{}/{fname}", remote_dir.trim_end_matches('/'))
    };
    let data = tokio::fs::read(lp).await?;
    let mut rf = sftp
        .create(&dest)
        .await
        .map_err(|e| AppError::Session(format!("SFTP upload create failed: {e}")))?;
    rf.write_all(&data)
        .await
        .map_err(|e| AppError::Session(format!("SFTP upload write failed: {e}")))?;
    rf.flush()
        .await
        .map_err(|e| AppError::Session(format!("SFTP upload flush failed: {e}")))?;
    Ok(dest)
}

pub async fn sftp_download(sftp: Arc<SftpSession>, remote_path: &str, local_path: &str) -> AppResult<()> {
    let mut rf = sftp
        .open(remote_path)
        .await
        .map_err(|e| AppError::Session(format!("SFTP download open failed: {e}")))?;
    let mut data = Vec::new();
    rf.read_to_end(&mut data)
        .await
        .map_err(|e| AppError::Session(format!("SFTP download read failed: {e}")))?;
    tokio::fs::write(local_path, data).await?;
    Ok(())
}

pub async fn sftp_mkdir(sftp: Arc<SftpSession>, path: &str) -> AppResult<()> {
    sftp.create_dir(path)
        .await
        .map_err(|e| AppError::Session(format!("SFTP mkdir failed: {e}")))
}

pub async fn sftp_rename(sftp: Arc<SftpSession>, from: &str, to: &str) -> AppResult<()> {
    sftp.rename(from, to)
        .await
        .map_err(|e| AppError::Session(format!("SFTP rename failed: {e}")))
}

pub async fn sftp_delete(sftp: Arc<SftpSession>, path: &str, is_dir: bool) -> AppResult<()> {
    if is_dir {
        sftp.remove_dir(path)
            .await
            .map_err(|e| AppError::Session(format!("SFTP rmdir failed: {e}")))
    } else {
        sftp.remove_file(path)
            .await
            .map_err(|e| AppError::Session(format!("SFTP delete failed: {e}")))
    }
}

pub async fn sftp_chmod(sftp: Arc<SftpSession>, path: &str, mode_octal: u32) -> AppResult<()> {
    let mut attrs = FileAttributes::empty();
    attrs.permissions = Some(mode_octal);
    sftp.set_metadata(path, attrs)
        .await
        .map_err(|e| AppError::Session(format!("SFTP chmod failed: {e}")))
}
