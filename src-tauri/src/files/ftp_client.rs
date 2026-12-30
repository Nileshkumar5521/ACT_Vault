use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;
use tokio::sync::Mutex;

use crate::error::{AppError, AppResult};
use crate::files::FileEntry;

pub struct FtpConn {
    reader: BufReader<tokio::net::tcp::OwnedReadHalf>,
    writer: tokio::net::tcp::OwnedWriteHalf,
    host: String,
    cwd: String,
}

impl FtpConn {
    pub async fn connect(host: &str, port: u16, username: &str, password: &str) -> AppResult<Self> {
        let port = if port == 0 { 21 } else { port };
        let addr = format!("{}:{port}", host.trim());
        let stream = tokio::time::timeout(Duration::from_secs(12), TcpStream::connect(&addr))
            .await
            .map_err(|_| AppError::Session(format!("FTP connect to {addr} timed out")))?
            .map_err(|e| AppError::Session(format!("FTP connect failed: {e}")))?;

        let (r, w) = stream.into_split();
        let mut conn = Self {
            reader: BufReader::new(r),
            writer: w,
            host: host.trim().to_string(),
            cwd: "/".into(),
        };

        let (code, msg) = conn.read_reply().await?;
        if code >= 400 {
            return Err(AppError::Session(format!("FTP banner error {code}: {msg}")));
        }

        let user = if username.trim().is_empty() { "anonymous" } else { username.trim() };
        let (code, msg) = conn.cmd(&format!("USER {user}")).await?;
        if code == 331 {
            let pass = if password.is_empty() { "actvault@local" } else { password };
            let (pc, pm) = conn.cmd(&format!("PASS {pass}")).await?;
            if pc >= 400 {
                return Err(AppError::Session(format!("FTP login failed ({pc}): {pm}")));
            }
        } else if code >= 400 {
            return Err(AppError::Session(format!("FTP USER rejected ({code}): {msg}")));
        }

        let _ = conn.cmd("TYPE I").await;
        if let Ok((257, pwd_msg)) = conn.cmd("PWD").await {
            if let Some(p) = extract_quoted(&pwd_msg) {
                conn.cwd = p;
            }
        }
        Ok(conn)
    }

    async fn read_reply(&mut self) -> AppResult<(u16, String)> {
        let mut line = String::new();
        let mut full = String::new();
        let mut code_expected: Option<String> = None;

        loop {
            line.clear();
            let n = tokio::time::timeout(Duration::from_secs(12), self.reader.read_line(&mut line))
                .await
                .map_err(|_| AppError::Session("FTP reply timed out".into()))??;
            if n == 0 {
                return Err(AppError::Session("FTP server closed connection".into()));
            }
            let trimmed = line.trim_end_matches(&['\r', '\n'][..]);
            full.push_str(trimmed);
            full.push('\n');

            if trimmed.len() >= 4 && trimmed.chars().take(3).all(|c| c.is_ascii_digit()) {
                let c = &trimmed[..3];
                let sep = trimmed.as_bytes()[3];
                if code_expected.is_none() {
                    if sep == b' ' {
                        return Ok((c.parse().unwrap_or(500), full.trim().to_string()));
                    } else if sep == b'-' {
                        code_expected = Some(c.to_string());
                    }
                } else if Some(c) == code_expected.as_deref() && sep == b' ' {
                    return Ok((c.parse().unwrap_or(500), full.trim().to_string()));
                }
            }
        }
    }

    async fn cmd(&mut self, command: &str) -> AppResult<(u16, String)> {
        self.writer
            .write_all(format!("{command}\r\n").as_bytes())
            .await?;
        self.writer.flush().await?;
        self.read_reply().await
    }

    async fn open_pasv(&mut self) -> AppResult<TcpStream> {
        let (code, msg) = self.cmd("PASV").await?;
        if code != 227 {
            return Err(AppError::Session(format!("FTP PASV failed ({code}): {msg}")));
        }
        let addr = parse_pasv_addr(&msg, &self.host)
            .ok_or_else(|| AppError::Session(format!("Invalid PASV response: {msg}")))?;
        let stream = tokio::time::timeout(Duration::from_secs(12), TcpStream::connect(addr))
            .await
            .map_err(|_| AppError::Session("FTP passive data connect timed out".into()))??;
        Ok(stream)
    }

    pub async fn list_dir(&mut self, path: Option<&str>) -> AppResult<(String, Vec<FileEntry>)> {
        if let Some(p) = path.filter(|s| !s.trim().is_empty()) {
            let (code, msg) = self.cmd(&format!("CWD {}", p.trim())).await?;
            if code >= 400 {
                return Err(AppError::Session(format!("FTP CWD failed ({code}): {msg}")));
            }
            if let Ok((257, pwd_msg)) = self.cmd("PWD").await {
                if let Some(q) = extract_quoted(&pwd_msg) {
                    self.cwd = q;
                } else {
                    self.cwd = p.trim().to_string();
                }
            } else {
                self.cwd = p.trim().to_string();
            }
        }

        let mut data = self.open_pasv().await?;
        let (code, msg) = self.cmd("LIST").await?;
        if code >= 400 {
            return Err(AppError::Session(format!("FTP LIST failed ({code}): {msg}")));
        }
        let mut raw = Vec::new();
        data.read_to_end(&mut raw).await?;
        drop(data);
        let _ = self.read_reply().await;

        let text = String::from_utf8_lossy(&raw);
        let mut entries = parse_ftp_list(&text, &self.cwd);
        entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        Ok((self.cwd.clone(), entries))
    }

    pub async fn read_bytes(&mut self, remote_path: &str) -> AppResult<Vec<u8>> {
        let mut data = self.open_pasv().await?;
        let (code, msg) = self.cmd(&format!("RETR {remote_path}")).await?;
        if code >= 400 {
            return Err(AppError::Session(format!("FTP RETR failed ({code}): {msg}")));
        }
        let mut buf = Vec::new();
        data.read_to_end(&mut buf).await?;
        drop(data);
        let _ = self.read_reply().await;
        Ok(buf)
    }

    pub async fn write_bytes(&mut self, remote_path: &str, bytes: &[u8]) -> AppResult<()> {
        let mut data = self.open_pasv().await?;
        let (code, msg) = self.cmd(&format!("STOR {remote_path}")).await?;
        if code >= 400 {
            return Err(AppError::Session(format!("FTP STOR failed ({code}): {msg}")));
        }
        data.write_all(bytes).await?;
        data.shutdown().await?;
        drop(data);
        let (done, dmsg) = self.read_reply().await?;
        if done >= 400 {
            return Err(AppError::Session(format!("FTP STOR finalize failed ({done}): {dmsg}")));
        }
        Ok(())
    }

    pub async fn mkdir(&mut self, path: &str) -> AppResult<()> {
        let (code, msg) = self.cmd(&format!("MKD {path}")).await?;
        if code >= 400 {
            return Err(AppError::Session(format!("FTP MKD failed ({code}): {msg}")));
        }
        Ok(())
    }

    pub async fn delete(&mut self, path: &str, is_dir: bool) -> AppResult<()> {
        let c = if is_dir { format!("RMD {path}") } else { format!("DELE {path}") };
        let (code, msg) = self.cmd(&c).await?;
        if code >= 400 {
            return Err(AppError::Session(format!("FTP delete failed ({code}): {msg}")));
        }
        Ok(())
    }

    pub async fn rename(&mut self, from: &str, to: &str) -> AppResult<()> {
        let (c1, m1) = self.cmd(&format!("RNFR {from}")).await?;
        if c1 >= 400 {
            return Err(AppError::Session(format!("FTP RNFR failed ({c1}): {m1}")));
        }
        let (c2, m2) = self.cmd(&format!("RNTO {to}")).await?;
        if c2 >= 400 {
            return Err(AppError::Session(format!("FTP RNTO failed ({c2}): {m2}")));
        }
        Ok(())
    }

    pub async fn quit(mut self) {
        let _ = self.cmd("QUIT").await;
    }
}

#[derive(Default)]
pub struct FtpClientManager {
    sessions: Mutex<HashMap<String, FtpConn>>,
}

impl FtpClientManager {
    pub async fn connect(
        &self,
        tab_id: String,
        host: &str,
        port: u16,
        username: &str,
        password: &str,
    ) -> AppResult<String> {
        let conn = FtpConn::connect(host, port, username, password).await?;
        let cwd = conn.cwd.clone();
        self.sessions.lock().await.insert(tab_id, conn);
        Ok(cwd)
    }

    pub async fn list_dir(&self, tab_id: &str, path: Option<&str>) -> AppResult<(String, Vec<FileEntry>)> {
        let mut map = self.sessions.lock().await;
        let conn = map.get_mut(tab_id).ok_or_else(|| AppError::NotFound("FTP session".into()))?;
        conn.list_dir(path).await
    }

    pub async fn read_text(&self, tab_id: &str, path: &str) -> AppResult<String> {
        let mut map = self.sessions.lock().await;
        let conn = map.get_mut(tab_id).ok_or_else(|| AppError::NotFound("FTP session".into()))?;
        let bytes = conn.read_bytes(path).await?;
        if bytes.len() > 2 * 1024 * 1024 {
            return Err(AppError::InvalidInput("File is larger than 2 MB inline editor limit".into()));
        }
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }

    pub async fn write_text(&self, tab_id: &str, path: &str, content: &str) -> AppResult<()> {
        let mut map = self.sessions.lock().await;
        let conn = map.get_mut(tab_id).ok_or_else(|| AppError::NotFound("FTP session".into()))?;
        conn.write_bytes(path, content.as_bytes()).await
    }

    pub async fn upload(&self, tab_id: &str, local_path: &str, remote_dir: &str) -> AppResult<String> {
        let fname = Path::new(local_path)
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| AppError::InvalidInput("Invalid local filename".into()))?;
        let dest = if remote_dir == "/" {
            format!("/{fname}")
        } else {
            format!("{}/{fname}", remote_dir.trim_end_matches('/'))
        };
        let bytes = tokio::fs::read(local_path).await?;
        let mut map = self.sessions.lock().await;
        let conn = map.get_mut(tab_id).ok_or_else(|| AppError::NotFound("FTP session".into()))?;
        conn.write_bytes(&dest, &bytes).await?;
        Ok(dest)
    }

    pub async fn download(&self, tab_id: &str, remote_path: &str, local_path: &str) -> AppResult<()> {
        let mut map = self.sessions.lock().await;
        let conn = map.get_mut(tab_id).ok_or_else(|| AppError::NotFound("FTP session".into()))?;
        let bytes = conn.read_bytes(remote_path).await?;
        tokio::fs::write(local_path, bytes).await?;
        Ok(())
    }

    pub async fn mkdir(&self, tab_id: &str, path: &str) -> AppResult<()> {
        let mut map = self.sessions.lock().await;
        let conn = map.get_mut(tab_id).ok_or_else(|| AppError::NotFound("FTP session".into()))?;
        conn.mkdir(path).await
    }

    pub async fn rename(&self, tab_id: &str, from: &str, to: &str) -> AppResult<()> {
        let mut map = self.sessions.lock().await;
        let conn = map.get_mut(tab_id).ok_or_else(|| AppError::NotFound("FTP session".into()))?;
        conn.rename(from, to).await
    }

    pub async fn delete(&self, tab_id: &str, path: &str, is_dir: bool) -> AppResult<()> {
        let mut map = self.sessions.lock().await;
        let conn = map.get_mut(tab_id).ok_or_else(|| AppError::NotFound("FTP session".into()))?;
        conn.delete(path, is_dir).await
    }

    pub async fn close(&self, tab_id: &str) {
        if let Some(conn) = self.sessions.lock().await.remove(tab_id) {
            tokio::spawn(conn.quit());
        }
    }

    pub async fn close_all(&self) {
        let drained: Vec<FtpConn> = self.sessions.lock().await.drain().map(|(_, c)| c).collect();
        for c in drained {
            tokio::spawn(c.quit());
        }
    }
}

fn extract_quoted(s: &str) -> Option<String> {
    let start = s.find('"')? + 1;
    let end = s[start..].find('"')? + start;
    Some(s[start..end].to_string())
}

fn parse_pasv_addr(msg: &str, fallback_host: &str) -> Option<String> {
    let start = msg.find('(')? + 1;
    let end = msg[start..].find(')')? + start;
    let nums: Vec<u16> = msg[start..end]
        .split(',')
        .filter_map(|p| p.trim().parse::<u16>().ok())
        .collect();
    if nums.len() != 6 {
        return None;
    }
    let port = nums[4] * 256 + nums[5];
    let ip = format!("{}.{}.{}.{}", nums[0], nums[1], nums[2], nums[3]);
    let host = if ip == "0.0.0.0" { fallback_host } else { &ip };
    Some(format!("{host}:{port}"))
}

fn parse_ftp_list(text: &str, cwd: &str) -> Vec<FileEntry> {
    let mut out = Vec::new();
    for raw in text.lines() {
        let line = raw.trim_end();
        if line.is_empty() {
            continue;
        }
        // Unix-style LIST: drwxr-xr-x 2 user group 4096 Jan 01 12:00 name
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 9 && (parts[0].starts_with('d') || parts[0].starts_with('-') || parts[0].starts_with('l')) {
            let is_dir = parts[0].starts_with('d');
            let size = parts[4].parse::<u64>().unwrap_or(0);
            let name = parts[8..].join(" ");
            if name == "." || name == ".." {
                continue;
            }
            let path = if cwd == "/" {
                format!("/{name}")
            } else {
                format!("{}/{name}", cwd.trim_end_matches('/'))
            };
            out.push(FileEntry {
                name,
                path,
                is_dir,
                size,
                modified: Some(format!("{} {} {}", parts[5], parts[6], parts[7])),
                permissions: Some(parts[0].to_string()),
            });
        } else {
            // Fallback NLST style
            let name = line.trim().to_string();
            if name == "." || name == ".." {
                continue;
            }
            let path = if cwd == "/" {
                format!("/{name}")
            } else {
                format!("{}/{name}", cwd.trim_end_matches('/'))
            };
            out.push(FileEntry {
                name,
                path,
                is_dir: false,
                size: 0,
                modified: None,
                permissions: None,
            });
        }
    }
    out
}
