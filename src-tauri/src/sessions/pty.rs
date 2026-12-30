use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use tauri::ipc::Channel;
use tokio::sync::mpsc;

use crate::error::{AppError, AppResult};

pub trait TerminalSessionHandle: Send {
    fn write_bytes(&mut self, data: &[u8]) -> AppResult<()>;
    fn resize(&mut self, cols: u16, rows: u16) -> AppResult<()>;
    fn close(&mut self);
}

pub struct PtyHandle {
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
}

impl TerminalSessionHandle for PtyHandle {
    fn write_bytes(&mut self, data: &[u8]) -> AppResult<()> {
        self.writer.write_all(data)?;
        let _ = self.writer.flush();
        Ok(())
    }

    fn resize(&mut self, cols: u16, rows: u16) -> AppResult<()> {
        self.master
            .resize(PtySize {
                rows: rows.max(2),
                cols: cols.max(2),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| AppError::Session(format!("PTY resize failed: {e}")))?;
        Ok(())
    }

    fn close(&mut self) {
        let _ = self.child.kill();
    }
}

pub struct StreamHandle {
    tx: mpsc::Sender<Vec<u8>>,
    resize_tx: Option<mpsc::Sender<(u16, u16)>>,
    cancel: Option<tokio::sync::oneshot::Sender<()>>,
    label: String,
}

impl StreamHandle {
    pub fn new(
        tx: mpsc::Sender<Vec<u8>>,
        cancel: tokio::sync::oneshot::Sender<()>,
        label: impl Into<String>,
    ) -> Self {
        Self {
            tx,
            resize_tx: None,
            cancel: Some(cancel),
            label: label.into(),
        }
    }

    pub fn with_resize(
        tx: mpsc::Sender<Vec<u8>>,
        resize_tx: mpsc::Sender<(u16, u16)>,
        cancel: tokio::sync::oneshot::Sender<()>,
        label: impl Into<String>,
    ) -> Self {
        Self {
            tx,
            resize_tx: Some(resize_tx),
            cancel: Some(cancel),
            label: label.into(),
        }
    }
}

impl TerminalSessionHandle for StreamHandle {
    fn write_bytes(&mut self, data: &[u8]) -> AppResult<()> {
        self.tx
            .try_send(data.to_vec())
            .map_err(|_| AppError::Session(format!("{} write channel closed", self.label)))
    }

    fn resize(&mut self, cols: u16, rows: u16) -> AppResult<()> {
        if let Some(rtx) = &self.resize_tx {
            let _ = rtx.try_send((cols.max(2), rows.max(2)));
        }
        Ok(())
    }

    fn close(&mut self) {
        if let Some(c) = self.cancel.take() {
            let _ = c.send(());
        }
    }
}

/// Optional transcript recorder (.log plain text or asciicast v2 .cast).
struct TranscriptWriter {
    file: File,
    started: Instant,
    is_cast: bool,
}

impl TranscriptWriter {
    fn create(path: &PathBuf, is_cast: bool, cols: u16, rows: u16) -> AppResult<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut file = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(path)?;
        if is_cast {
            let header = serde_json::json!({
                "version": 2,
                "width": cols.max(80),
                "height": rows.max(24),
                "timestamp": chrono::Utc::now().timestamp(),
                "env": { "TERM": "xterm-256color" }
            });
            writeln!(file, "{header}")?;
        }
        Ok(Self {
            file,
            started: Instant::now(),
            is_cast,
        })
    }

    fn record_output(&mut self, chunk: &str) {
        if self.is_cast {
            let elapsed = self.started.elapsed().as_secs_f64();
            let ev = serde_json::json!([elapsed, "o", chunk]);
            let _ = writeln!(self.file, "{ev}");
        } else {
            let _ = self.file.write_all(strip_ansi(chunk).as_bytes());
        }
        let _ = self.file.flush();
    }
}

const MAX_OUTPUT_BUF: usize = 32_768;

#[derive(Default)]
pub struct SessionManager {
    handles: Mutex<HashMap<String, Box<dyn TerminalSessionHandle>>>,
    output_bufs: Mutex<HashMap<String, String>>,
    transcripts: Mutex<HashMap<String, TranscriptWriter>>,
}

impl SessionManager {
    pub fn insert(&self, id: String, handle: Box<dyn TerminalSessionHandle>) {
        if let Ok(mut map) = self.handles.lock() {
            map.insert(id, handle);
        }
    }

    pub fn push_output(&self, tab_id: &str, chunk: &str) {
        if let Ok(mut bufs) = self.output_bufs.lock() {
            let entry = bufs.entry(tab_id.to_string()).or_default();
            entry.push_str(&strip_ansi(chunk));
            if entry.len() > MAX_OUTPUT_BUF {
                let trim = entry.len() - MAX_OUTPUT_BUF;
                let cut = entry
                    .char_indices()
                    .find(|(idx, _)| *idx >= trim)
                    .map(|(idx, _)| idx)
                    .unwrap_or(entry.len());
                entry.drain(..cut);
            }
        }
        if let Ok(mut tr) = self.transcripts.lock() {
            if let Some(w) = tr.get_mut(tab_id) {
                w.record_output(chunk);
            }
        }
    }

    pub fn output_contains(&self, tab_id: &str, needle: &str) -> bool {
        if needle.is_empty() {
            return true;
        }
        if let Ok(bufs) = self.output_bufs.lock() {
            if let Some(s) = bufs.get(tab_id) {
                return s.contains(needle);
            }
        }
        false
    }

    pub fn output_len(&self, tab_id: &str) -> usize {
        self.output_bufs
            .lock()
            .ok()
            .and_then(|b| b.get(tab_id).map(|s| s.len()))
            .unwrap_or(0)
    }

    pub fn clear_output_buf(&self, tab_id: &str) {
        if let Ok(mut bufs) = self.output_bufs.lock() {
            if let Some(s) = bufs.get_mut(tab_id) {
                s.clear();
            }
        }
    }

    pub fn start_transcript(
        &self,
        tab_id: &str,
        path: PathBuf,
        is_cast: bool,
        cols: u16,
        rows: u16,
    ) -> AppResult<()> {
        let writer = TranscriptWriter::create(&path, is_cast, cols, rows)?;
        let mut map = self
            .transcripts
            .lock()
            .map_err(|_| AppError::Internal("Transcript mutex poisoned".into()))?;
        map.insert(tab_id.to_string(), writer);
        Ok(())
    }

    pub fn stop_transcript(&self, tab_id: &str) {
        if let Ok(mut map) = self.transcripts.lock() {
            map.remove(tab_id);
        }
    }

    pub fn is_transcript_active(&self, tab_id: &str) -> bool {
        self.transcripts
            .lock()
            .ok()
            .map(|m| m.contains_key(tab_id))
            .unwrap_or(false)
    }

    pub fn spawn_pty(
        self: &Arc<Self>,
        tab_id: String,
        program: String,
        args: Vec<String>,
        cols: u16,
        rows: u16,
        on_data: Channel<String>,
    ) -> AppResult<()> {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: rows.max(2),
                cols: cols.max(2),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| AppError::Session(format!("Failed to open PTY: {e}")))?;

        let mut cmd = CommandBuilder::new(&program);
        for arg in args {
            cmd.arg(arg);
        }
        cmd.env("TERM", "xterm-256color");

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| AppError::Session(format!("Failed to spawn '{program}': {e}")))?;
        drop(pair.slave);

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| AppError::Session(format!("Failed to clone PTY reader: {e}")))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| AppError::Session(format!("Failed to acquire PTY writer: {e}")))?;

        self.insert(
            tab_id.clone(),
            Box::new(PtyHandle {
                writer,
                master: pair.master,
                child,
            }),
        );

        let mgr = self.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let chunk = String::from_utf8_lossy(&buf[..n]).into_owned();
                        mgr.push_output(&tab_id, &chunk);
                        if on_data.send(chunk).is_err() {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
            let _ = on_data.send("\r\n\x1b[90m[Process exited]\x1b[0m\r\n".into());
            mgr.close(&tab_id);
        });

        Ok(())
    }

    pub fn write(&self, tab_id: &str, data: &str) -> AppResult<()> {
        let mut map = self
            .handles
            .lock()
            .map_err(|_| AppError::Internal("Session mutex poisoned".into()))?;
        let handle = map
            .get_mut(tab_id)
            .ok_or_else(|| AppError::NotFound(format!("Active terminal {tab_id}")))?;
        handle.write_bytes(data.as_bytes())
    }

    pub fn write_many(&self, tab_ids: &[String], data: &str) -> AppResult<usize> {
        let mut map = self
            .handles
            .lock()
            .map_err(|_| AppError::Internal("Session mutex poisoned".into()))?;
        let mut sent = 0usize;
        for id in tab_ids {
            if let Some(handle) = map.get_mut(id) {
                if handle.write_bytes(data.as_bytes()).is_ok() {
                    sent += 1;
                }
            }
        }
        Ok(sent)
    }

    pub fn resize(&self, tab_id: &str, cols: u16, rows: u16) -> AppResult<()> {
        let mut map = self
            .handles
            .lock()
            .map_err(|_| AppError::Internal("Session mutex poisoned".into()))?;
        if let Some(handle) = map.get_mut(tab_id) {
            handle.resize(cols, rows)?;
        }
        Ok(())
    }

    pub fn close(&self, tab_id: &str) {
        if let Ok(mut map) = self.handles.lock() {
            if let Some(mut handle) = map.remove(tab_id) {
                handle.close();
            }
        }
        self.stop_transcript(tab_id);
        if let Ok(mut bufs) = self.output_bufs.lock() {
            bufs.remove(tab_id);
        }
    }

    pub fn close_all(&self) {
        if let Ok(mut map) = self.handles.lock() {
            for (_, mut handle) in map.drain() {
                handle.close();
            }
        }
        if let Ok(mut tr) = self.transcripts.lock() {
            tr.clear();
        }
        if let Ok(mut bufs) = self.output_bufs.lock() {
            bufs.clear();
        }
    }
}

/// Strip ANSI CSI / OSC escape sequences for plain-text logs and macro expect matching.
pub fn strip_ansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            match chars.peek() {
                Some('[') => {
                    chars.next();
                    while let Some(nc) = chars.next() {
                        if ('@'..='~').contains(&nc) {
                            break;
                        }
                    }
                }
                Some(']') => {
                    chars.next();
                    while let Some(nc) = chars.next() {
                        if nc == '\x07' {
                            break;
                        }
                        if nc == '\x1b' && chars.peek() == Some(&'\\') {
                            chars.next();
                            break;
                        }
                    }
                }
                _ => {}
            }
        } else {
            out.push(c);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strip_ansi_cleans_csi_sequences() {
        assert_eq!(strip_ansi("\x1b[32mOK\x1b[0m prompt# "), "OK prompt# ");
    }
}
