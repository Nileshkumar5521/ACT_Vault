pub mod ftp_client;
pub mod ftp_server;
pub mod tftp;

use std::path::{Path, PathBuf};
use serde::{Deserialize, Serialize};
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: Option<String>,
    pub permissions: Option<String>,
}

pub fn default_local_dir() -> String {
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_else(|_| ".".into())
}

pub fn local_list_dir(path: &str) -> AppResult<(String, Vec<FileEntry>)> {
    let target = if path.trim().is_empty() {
        PathBuf::from(default_local_dir())
    } else {
        PathBuf::from(path.trim())
    };
    let canon = std::fs::canonicalize(&target).unwrap_or(target.clone());
    // Strip Windows extended prefix for friendly UI display
    let display_dir = canon
        .display()
        .to_string()
        .trim_start_matches(r"\\?\")
        .to_string();

    let mut entries = Vec::new();
    let rd = std::fs::read_dir(&target)
        .map_err(|e| AppError::Session(format!("Cannot read folder '{}': {e}", target.display())))?;
    for item in rd.flatten() {
        let name = item.file_name().to_string_lossy().into_owned();
        let meta = item.metadata().ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let modified = meta
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs().to_string());
        let p = item
            .path()
            .display()
            .to_string()
            .trim_start_matches(r"\\?\")
            .to_string();
        entries.push(FileEntry {
            name,
            path: p,
            is_dir,
            size,
            modified,
            permissions: None,
        });
    }
    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok((display_dir, entries))
}

pub fn local_read_text(path: &str) -> AppResult<String> {
    let meta = std::fs::metadata(path)?;
    if meta.len() > 2 * 1024 * 1024 {
        return Err(AppError::InvalidInput("File is larger than 2 MB inline editor limit".into()));
    }
    let bytes = std::fs::read(path)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

pub fn local_write_text(path: &str, content: &str) -> AppResult<()> {
    std::fs::write(path, content.as_bytes())?;
    Ok(())
}

pub fn local_mkdir(path: &str) -> AppResult<()> {
    std::fs::create_dir_all(path)?;
    Ok(())
}

pub fn local_rename(from: &str, to: &str) -> AppResult<()> {
    std::fs::rename(from, to)?;
    Ok(())
}

pub fn local_delete(path: &str, is_dir: bool) -> AppResult<()> {
    if is_dir {
        std::fs::remove_dir_all(path)?;
    } else {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

/// Safely join a relative path beneath a server root directory, blocking `..` traversal.
pub fn safe_join_root(root: &Path, req: &str) -> AppResult<PathBuf> {
    let cleaned = req.replace('\\', "/");
    let mut out = root.to_path_buf();
    for comp in cleaned.split('/') {
        if comp.is_empty() || comp == "." {
            continue;
        }
        if comp == ".." {
            if out != root {
                out.pop();
            }
            continue;
        }
        out.push(comp);
    }
    if !out.starts_with(root) {
        return Err(AppError::InvalidInput("Path escapes server root".into()));
    }
    Ok(out)
}
