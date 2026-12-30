use std::path::PathBuf;
use std::sync::Arc;

use serde::Serialize;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{oneshot, Mutex};

use crate::error::{AppError, AppResult};
use crate::files::safe_join_root;

#[derive(Debug, Clone, Serialize)]
pub struct FileServerStatus {
    pub running: bool,
    pub bind: String,
    pub root_dir: String,
    pub logs: Vec<String>,
}

struct RunningFtpServer {
    cancel: oneshot::Sender<()>,
    bind: String,
    root_dir: String,
    logs: Arc<Mutex<Vec<String>>>,
}

#[derive(Default)]
pub struct FtpServerManager {
    server: Mutex<Option<RunningFtpServer>>,
}

impl FtpServerManager {
    pub async fn start(
        &self,
        bind_ip: String,
        port: u16,
        root_dir: String,
        username: String,
        password: String,
        allow_write: bool,
    ) -> AppResult<FileServerStatus> {
        self.stop().await;
        let root = std::fs::canonicalize(&root_dir)
            .map_err(|e| AppError::InvalidInput(format!("Invalid FTP root folder: {e}")))?;
        let ip = if bind_ip.trim().is_empty() { "0.0.0.0" } else { bind_ip.trim() };
        let bind = format!("{ip}:{port}");
        let listener = TcpListener::bind(&bind)
            .await
            .map_err(|e| AppError::Session(format!("Cannot bind FTP server on {bind}: {e}")))?;
        let local_ip = listener.local_addr()?.ip();
        let logs = Arc::new(Mutex::new(vec![format!(
            "FTP server listening on {bind} (root: {})",
            root.display()
        )]));
        let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();

        let logs_bg = logs.clone();
        let root_arc = Arc::new(root.clone());
        let user_arc = Arc::new(username);
        let pass_arc = Arc::new(password);

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut cancel_rx => break,
                    res = listener.accept() => {
                        match res {
                            Ok((stream, peer)) => {
                                let l = logs_bg.clone();
                                let r = root_arc.clone();
                                let u = user_arc.clone();
                                let p = pass_arc.clone();
                                let adv_ip = if local_ip.is_unspecified() {
                                    stream.local_addr().ok().map(|a| a.ip()).unwrap_or(local_ip)
                                } else {
                                    local_ip
                                };
                                tokio::spawn(handle_client(stream, peer.to_string(), adv_ip, r, u, p, allow_write, l));
                            }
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
        *self.server.lock().await = Some(RunningFtpServer {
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

async fn push_log(logs: &Arc<Mutex<Vec<String>>>, msg: String) {
    let mut g = logs.lock().await;
    g.push(msg);
    if g.len() > 200 {
        let drop = g.len() - 200;
        g.drain(..drop);
    }
}

async fn handle_client(
    stream: TcpStream,
    peer: String,
    adv_ip: std::net::IpAddr,
    root: Arc<PathBuf>,
    req_user: Arc<String>,
    req_pass: Arc<String>,
    allow_write: bool,
    logs: Arc<Mutex<Vec<String>>>,
) {
    push_log(&logs, format!("[{peer}] Connected")).await;
    let (r, mut w) = stream.into_split();
    let mut reader = BufReader::new(r);
    let _ = w.write_all(b"220 ACT Vault FTP Server Ready\r\n").await;

    let mut authed = req_user.is_empty();
    let mut pending_user = String::new();
    let mut cwd = "/".to_string();
    let mut pasv_listener: Option<TcpListener> = None;
    let mut rename_from: Option<PathBuf> = None;
    let mut line = String::new();

    loop {
        line.clear();
        match reader.read_line(&mut line).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {}
        }
        let trimmed = line.trim_end();
        let (cmd, arg) = match trimmed.split_once(' ') {
            Some((c, a)) => (c.to_ascii_uppercase(), a.trim().to_string()),
            None => (trimmed.to_ascii_uppercase(), String::new()),
        };

        let reply = match cmd.as_str() {
            "USER" => {
                pending_user = arg;
                if req_user.is_empty() {
                    authed = true;
                    "230 Anonymous login accepted\r\n".to_string()
                } else {
                    "331 Password required\r\n".to_string()
                }
            }
            "PASS" => {
                if req_user.is_empty() || (pending_user == *req_user && arg == *req_pass) {
                    authed = true;
                    push_log(&logs, format!("[{peer}] Authenticated as {pending_user}")).await;
                    "230 Login successful\r\n".to_string()
                } else {
                    "530 Login incorrect\r\n".to_string()
                }
            }
            "SYST" => "215 UNIX Type: L8\r\n".to_string(),
            "FEAT" => "211-Features:\r\n UTF8\r\n SIZE\r\n211 End\r\n".to_string(),
            "OPTS" | "TYPE" | "NOOP" => "200 OK\r\n".to_string(),
            "QUIT" => {
                let _ = w.write_all(b"221 Goodbye\r\n").await;
                break;
            }
            _ if !authed => "530 Please login first\r\n".to_string(),
            "PWD" | "XPWD" => format!("257 \"{cwd}\" is current directory\r\n"),
            "CWD" | "XCWD" => {
                let next = if arg.starts_with('/') { arg } else { format!("{}/{arg}", cwd.trim_end_matches('/')) };
                if let Ok(p) = safe_join_root(&root, &next) {
                    if p.is_dir() {
                        cwd = normalize_virt(&next);
                        "250 Directory changed\r\n".to_string()
                    } else {
                        "550 Directory not found\r\n".to_string()
                    }
                } else {
                    "550 Access denied\r\n".to_string()
                }
            }
            "CDUP" => {
                let mut parts: Vec<&str> = cwd.split('/').filter(|s| !s.is_empty()).collect();
                parts.pop();
                cwd = format!("/{}", parts.join("/"));
                "250 OK\r\n".to_string()
            }
            "PASV" => {
                match TcpListener::bind("0.0.0.0:0").await {
                    Ok(l) => {
                        let port = l.local_addr().map(|a| a.port()).unwrap_or(0);
                        let octets = match adv_ip {
                            std::net::IpAddr::V4(v4) => v4.octets(),
                            std::net::IpAddr::V6(_) => [127, 0, 0, 1],
                        };
                        pasv_listener = Some(l);
                        format!(
                            "227 Entering Passive Mode ({},{},{},{},{},{})\r\n",
                            octets[0], octets[1], octets[2], octets[3], port / 256, port % 256
                        )
                    }
                    Err(_) => "425 Cannot open passive socket\r\n".to_string(),
                }
            }
            "LIST" | "NLST" => {
                let Some(l) = pasv_listener.take() else {
                    let _ = w.write_all(b"425 Use PASV first\r\n").await;
                    continue;
                };
                let _ = w.write_all(b"150 Opening data connection\r\n").await;
                if let Ok((mut ds, _)) = l.accept().await {
                    let target = safe_join_root(&root, &cwd).unwrap_or_else(|_| (*root).clone());
                    let mut listing = String::new();
                    if let Ok(rd) = std::fs::read_dir(&target) {
                        for entry in rd.flatten() {
                            let name = entry.file_name().to_string_lossy().into_owned();
                            if cmd == "NLST" {
                                listing.push_str(&format!("{name}\r\n"));
                            } else {
                                let meta = entry.metadata().ok();
                                let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
                                let sz = meta.as_ref().map(|m| m.len()).unwrap_or(0);
                                let perm = if is_dir { "drwxr-xr-x" } else { "-rw-r--r--" };
                                listing.push_str(&format!("{perm} 1 act act {sz} Jan 01 00:00 {name}\r\n"));
                            }
                        }
                    }
                    let _ = ds.write_all(listing.as_bytes()).await;
                    let _ = ds.shutdown().await;
                }
                "226 Transfer complete\r\n".to_string()
            }
            "SIZE" => {
                let full = if arg.starts_with('/') { arg } else { format!("{}/{arg}", cwd.trim_end_matches('/')) };
                match safe_join_root(&root, &full).and_then(|p| std::fs::metadata(p).map_err(|e| AppError::Io(e))) {
                    Ok(m) => format!("213 {}\r\n", m.len()),
                    Err(_) => "550 File not found\r\n".to_string(),
                }
            }
            "RETR" => {
                let Some(l) = pasv_listener.take() else {
                    let _ = w.write_all(b"425 Use PASV first\r\n").await;
                    continue;
                };
                let full = if arg.starts_with('/') { arg.clone() } else { format!("{}/{arg}", cwd.trim_end_matches('/')) };
                match safe_join_root(&root, &full).and_then(|p| std::fs::read(p).map_err(AppError::Io)) {
                    Ok(bytes) => {
                        let _ = w.write_all(b"150 Sending file\r\n").await;
                        if let Ok((mut ds, _)) = l.accept().await {
                            let _ = ds.write_all(&bytes).await;
                            let _ = ds.shutdown().await;
                        }
                        push_log(&logs, format!("[{peer}] RETR {full} ({} bytes)", bytes.len())).await;
                        "226 Transfer complete\r\n".to_string()
                    }
                    Err(_) => "550 File not found\r\n".to_string(),
                }
            }
            "STOR" => {
                if !allow_write {
                    "550 Read-only server\r\n".to_string()
                } else if let Some(l) = pasv_listener.take() {
                    let full = if arg.starts_with('/') { arg.clone() } else { format!("{}/{arg}", cwd.trim_end_matches('/')) };
                    match safe_join_root(&root, &full) {
                        Ok(dest) => {
                            let _ = w.write_all(b"150 Ready for upload\r\n").await;
                            if let Ok((mut ds, _)) = l.accept().await {
                                let mut buf = Vec::new();
                                let _ = ds.read_to_end(&mut buf).await;
                                let _ = std::fs::write(&dest, &buf);
                                push_log(&logs, format!("[{peer}] STOR {full} ({} bytes)", buf.len())).await;
                            }
                            "226 Transfer complete\r\n".to_string()
                        }
                        Err(_) => "550 Access denied\r\n".to_string(),
                    }
                } else {
                    "425 Use PASV first\r\n".to_string()
                }
            }
            "MKD" | "XMKD" => {
                if !allow_write {
                    "550 Read-only server\r\n".to_string()
                } else {
                    let full = if arg.starts_with('/') { arg } else { format!("{}/{arg}", cwd.trim_end_matches('/')) };
                    match safe_join_root(&root, &full).and_then(|p| std::fs::create_dir_all(p).map_err(AppError::Io)) {
                        Ok(_) => "257 Directory created\r\n".to_string(),
                        Err(_) => "550 Could not create directory\r\n".to_string(),
                    }
                }
            }
            "DELE" => {
                if !allow_write {
                    "550 Read-only server\r\n".to_string()
                } else {
                    let full = if arg.starts_with('/') { arg } else { format!("{}/{arg}", cwd.trim_end_matches('/')) };
                    match safe_join_root(&root, &full).and_then(|p| std::fs::remove_file(p).map_err(AppError::Io)) {
                        Ok(_) => "250 File deleted\r\n".to_string(),
                        Err(_) => "550 Delete failed\r\n".to_string(),
                    }
                }
            }
            "RMD" | "XRMD" => {
                if !allow_write {
                    "550 Read-only server\r\n".to_string()
                } else {
                    let full = if arg.starts_with('/') { arg } else { format!("{}/{arg}", cwd.trim_end_matches('/')) };
                    match safe_join_root(&root, &full).and_then(|p| std::fs::remove_dir_all(p).map_err(AppError::Io)) {
                        Ok(_) => "250 Directory removed\r\n".to_string(),
                        Err(_) => "550 Remove failed\r\n".to_string(),
                    }
                }
            }
            "RNFR" => {
                let full = if arg.starts_with('/') { arg } else { format!("{}/{arg}", cwd.trim_end_matches('/')) };
                match safe_join_root(&root, &full) {
                    Ok(p) if p.exists() => {
                        rename_from = Some(p);
                        "350 Ready for RNTO\r\n".to_string()
                    }
                    _ => "550 File not found\r\n".to_string(),
                }
            }
            "RNTO" => {
                if !allow_write {
                    "550 Read-only server\r\n".to_string()
                } else if let Some(from) = rename_from.take() {
                    let full = if arg.starts_with('/') { arg } else { format!("{}/{arg}", cwd.trim_end_matches('/')) };
                    match safe_join_root(&root, &full).and_then(|to| std::fs::rename(from, to).map_err(AppError::Io)) {
                        Ok(_) => "250 Renamed\r\n".to_string(),
                        Err(_) => "550 Rename failed\r\n".to_string(),
                    }
                } else {
                    "503 RNFR required first\r\n".to_string()
                }
            }
            _ => "502 Command not implemented\r\n".to_string(),
        };
        if w.write_all(reply.as_bytes()).await.is_err() {
            break;
        }
    }
}

fn normalize_virt(p: &str) -> String {
    let mut parts = Vec::new();
    for seg in p.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            other => parts.push(other),
        }
    }
    format!("/{}", parts.join("/"))
}
