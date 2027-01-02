use std::path::PathBuf;
use std::time::{Duration, Instant};

use tauri::{ipc::Channel, AppHandle, State};
use zeroize::Zeroizing;

use crate::auth::Credentials;
use crate::browser::{self, BrowserBounds};
use crate::error::{AppError, AppResult};
use crate::files::ftp_server::FileServerStatus;
use crate::files::{self, tftp, FileEntry};
use crate::nettools;
use crate::platform;
use crate::remote::vnc::{VncEvent, VncInput};
use crate::sessions::serial::{self, SerialConfig, SerialPortInfo};
use crate::sessions::ssh::{self, SshConnectOptions};
use crate::sessions::telnet;
use crate::sessions::tunnels::TunnelStatus;
use crate::state::AppState;
use crate::updater::{self, UpdateCheckResult};
use crate::vault::crypto::sha256_hex;
use crate::vault::models::{
    AuthMode, AuthStatus, BookmarkInput, BookmarkItem, BrowserCredInput, BrowserCredItem,
    CredentialInput, CredentialItem, DiagramInput, DiagramItem, DnsLookupResult, Folder,
    HttpCheckResult, LdapConfig, MacroInput, MacroItem, NetworkInterfaceInfo, PingLine,
    PortScanResult, SessionInput, SessionItem, ShellProfile, SnippetInput, SnippetItem,
    TunnelInput, TunnelItem,
};

// ─── Auth & Vault Lifecycle ──────────────────────────────────────────────────

#[tauri::command]
pub async fn get_auth_status(state: State<'_, AppState>) -> AppResult<AuthStatus> {
    Ok(AuthStatus {
        initialized: state.db.has_local_slot()?,
        unlocked: state.is_unlocked().await,
        mode: AuthMode::Local,
        auto_lock_minutes: state.db.get_auto_lock_minutes()?,
        portable_mode: state.db.portable_mode,
        vault_path: state.db.path.display().to_string(),
        ldap_config: state.db.get_ldap_config()?,
    })
}

#[tauri::command]
pub async fn initialize_vault(
    state: State<'_, AppState>,
    master_password: String,
) -> AppResult<AuthStatus> {
    let dek = state
        .auth_provider()
        .initialize_local(Zeroizing::new(master_password))
        .await?;
    state.set_dek(dek).await;
    get_auth_status(state).await
}

#[tauri::command]
pub async fn unlock_vault(
    state: State<'_, AppState>,
    master_password: String,
) -> AppResult<AuthStatus> {
    let dek = state
        .auth_provider()
        .authenticate(Credentials {
            username: None,
            password: Zeroizing::new(master_password),
        })
        .await?;
    state.set_dek(dek).await;
    get_auth_status(state).await
}

#[tauri::command]
pub async fn lock_vault(app: AppHandle, state: State<'_, AppState>) -> AppResult<AuthStatus> {
    state.clear_dek().await;
    state.close_all_runtime().await;
    browser::close_all(&app);
    get_auth_status(state).await
}

#[tauri::command]
pub async fn change_master_password(
    state: State<'_, AppState>,
    current_password: String,
    new_password: String,
) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state
        .auth_provider()
        .change_password(Zeroizing::new(current_password), Zeroizing::new(new_password))
        .await
}

#[tauri::command]
pub async fn set_auto_lock_minutes(state: State<'_, AppState>, minutes: u32) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.set_auto_lock_minutes(minutes.clamp(0, 240))
}

#[tauri::command]
pub async fn save_ldap_config(state: State<'_, AppState>, config: LdapConfig) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.set_ldap_config(&config)
}

#[tauri::command]
pub async fn export_vault_backup(state: State<'_, AppState>, dest_path: String) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.checkpoint_and_copy_to(&PathBuf::from(dest_path))
}

// ─── Folders & Sessions ──────────────────────────────────────────────────────

#[tauri::command]
pub async fn list_folders(state: State<'_, AppState>) -> AppResult<Vec<Folder>> {
    let _ = state.require_dek().await?;
    state.db.list_folders()
}

#[tauri::command]
pub async fn create_folder(
    state: State<'_, AppState>,
    name: String,
    parent_id: Option<String>,
    color: Option<String>,
) -> AppResult<Folder> {
    let _ = state.require_dek().await?;
    state.db.create_folder(name, parent_id, color)
}

#[tauri::command]
pub async fn delete_folder(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.delete_folder(&id)
}

#[tauri::command]
pub async fn rename_folder(
    state: State<'_, AppState>,
    id: String,
    name: String,
) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.rename_folder(&id, &name)
}

#[tauri::command]
pub async fn move_session_to_folder(
    state: State<'_, AppState>,
    session_id: String,
    folder_id: Option<String>,
) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.move_session_to_folder(&session_id, folder_id)
}

#[tauri::command]
pub async fn list_sessions(state: State<'_, AppState>) -> AppResult<Vec<SessionItem>> {
    let _ = state.require_dek().await?;
    state.db.list_sessions()
}

#[tauri::command]
pub async fn upsert_session(
    state: State<'_, AppState>,
    input: SessionInput,
) -> AppResult<SessionItem> {
    let dek = state.require_dek().await?;
    state.db.upsert_session(&dek, input)
}

#[tauri::command]
pub async fn delete_session(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.delete_session(&id)
}

#[tauri::command]
pub async fn reveal_session_password(
    state: State<'_, AppState>,
    session_id: String,
    master_password: String,
) -> AppResult<(String, String)> {
    let _ = state
        .auth_provider()
        .authenticate(Credentials {
            username: None,
            password: Zeroizing::new(master_password),
        })
        .await?;
    let dek = state.require_dek().await?;
    let pw = state
        .db
        .get_session_secret(&dek, &session_id, "password")?
        .unwrap_or_default();
    let hash = sha256_hex(&pw);
    Ok((pw, hash))
}

#[tauri::command]
pub async fn hash_secret_check(value: String) -> AppResult<String> {
    Ok(sha256_hex(&value))
}

// ─── Known Hosts (SSH TOFU) ──────────────────────────────────────────────────

#[tauri::command]
pub async fn list_known_hosts(
    state: State<'_, AppState>,
) -> AppResult<Vec<(String, String, String, String)>> {
    let _ = state.require_dek().await?;
    state.db.list_known_hosts()
}

#[tauri::command]
pub async fn delete_known_host(state: State<'_, AppState>, host_port: String) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.delete_known_host(&host_port)
}

// ─── Credentials ─────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn list_credentials(state: State<'_, AppState>) -> AppResult<Vec<CredentialItem>> {
    let _ = state.require_dek().await?;
    state.db.list_credentials()
}

#[tauri::command]
pub async fn upsert_credential(
    state: State<'_, AppState>,
    input: CredentialInput,
) -> AppResult<CredentialItem> {
    let dek = state.require_dek().await?;
    state.db.upsert_credential(&dek, input)
}

#[tauri::command]
pub async fn delete_credential(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.delete_credential(&id)
}

#[tauri::command]
pub async fn reveal_credential_password(
    state: State<'_, AppState>,
    id: String,
    master_password: String,
) -> AppResult<(String, String)> {
    let _ = state
        .auth_provider()
        .authenticate(Credentials {
            username: None,
            password: Zeroizing::new(master_password),
        })
        .await?;
    let dek = state.require_dek().await?;
    let pw = state.db.get_credential_password(&dek, &id)?.unwrap_or_default();
    let hash = sha256_hex(&pw);
    Ok((pw, hash))
}

// ─── Snippets & Macros ───────────────────────────────────────────────────────

#[tauri::command]
pub async fn list_snippets(state: State<'_, AppState>) -> AppResult<Vec<SnippetItem>> {
    let _ = state.require_dek().await?;
    state.db.list_snippets()
}

#[tauri::command]
pub async fn upsert_snippet(
    state: State<'_, AppState>,
    input: SnippetInput,
) -> AppResult<SnippetItem> {
    let _ = state.require_dek().await?;
    state.db.upsert_snippet(input)
}

#[tauri::command]
pub async fn delete_snippet(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.delete_snippet(&id)
}

#[tauri::command]
pub async fn list_macros(state: State<'_, AppState>) -> AppResult<Vec<MacroItem>> {
    let dek = state.require_dek().await?;
    state.db.list_macros(&dek)
}

#[tauri::command]
pub async fn upsert_macro(state: State<'_, AppState>, input: MacroInput) -> AppResult<MacroItem> {
    let dek = state.require_dek().await?;
    state.db.upsert_macro(&dek, input)
}

#[tauri::command]
pub async fn delete_macro(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.delete_macro(&id)
}

#[tauri::command]
pub async fn wait_for_terminal_text(
    state: State<'_, AppState>,
    tab_id: String,
    needle: String,
    timeout_ms: u64,
) -> AppResult<bool> {
    let deadline = Instant::now() + Duration::from_millis(timeout_ms.clamp(100, 120_000));
    while Instant::now() < deadline {
        if state.sessions.output_contains(&tab_id, &needle) {
            state.sessions.clear_output_buf(&tab_id);
            return Ok(true);
        }
        tokio::time::sleep(Duration::from_millis(60)).await;
    }
    Ok(false)
}

#[tauri::command]
pub async fn clear_terminal_output_buf(
    state: State<'_, AppState>,
    tab_id: String,
) -> AppResult<()> {
    state.sessions.clear_output_buf(&tab_id);
    Ok(())
}

#[tauri::command]
pub async fn start_transcript(
    state: State<'_, AppState>,
    tab_id: String,
    path: String,
    is_cast: bool,
    cols: u16,
    rows: u16,
) -> AppResult<()> {
    state
        .sessions
        .start_transcript(&tab_id, PathBuf::from(path), is_cast, cols, rows)
}

#[tauri::command]
pub async fn stop_transcript(state: State<'_, AppState>, tab_id: String) -> AppResult<()> {
    state.sessions.stop_transcript(&tab_id);
    Ok(())
}

// ─── Bookmarks & Tunnels ─────────────────────────────────────────────────────

#[tauri::command]
pub async fn list_bookmarks(state: State<'_, AppState>) -> AppResult<Vec<BookmarkItem>> {
    let _ = state.require_dek().await?;
    state.db.list_bookmarks()
}

#[tauri::command]
pub async fn upsert_bookmark(
    state: State<'_, AppState>,
    input: BookmarkInput,
) -> AppResult<BookmarkItem> {
    let _ = state.require_dek().await?;
    state.db.upsert_bookmark(input)
}

#[tauri::command]
pub async fn delete_bookmark(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.delete_bookmark(&id)
}

#[tauri::command]
pub async fn list_tunnels(state: State<'_, AppState>) -> AppResult<Vec<TunnelItem>> {
    let _ = state.require_dek().await?;
    state.db.list_tunnels()
}

#[tauri::command]
pub async fn upsert_tunnel(
    state: State<'_, AppState>,
    input: TunnelInput,
) -> AppResult<TunnelItem> {
    let _ = state.require_dek().await?;
    state.db.upsert_tunnel(input)
}

#[tauri::command]
pub async fn delete_tunnel(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.tunnels.stop_tunnel(&id).await;
    state.db.delete_tunnel(&id)
}

#[tauri::command]
pub async fn start_tunnel_live(state: State<'_, AppState>, tunnel_id: String) -> AppResult<()> {
    let dek = state.require_dek().await?;
    let tunnels = state.db.list_tunnels()?;
    let tunnel = tunnels
        .into_iter()
        .find(|t| t.id == tunnel_id)
        .ok_or_else(|| AppError::NotFound("Tunnel profile".into()))?;
    let sid = tunnel
        .session_id
        .clone()
        .ok_or_else(|| AppError::InvalidInput("Link an SSH session with saved credentials to start a live managed tunnel".into()))?;
    let sess = state.db.get_session_by_id(&sid)?;
    let pw = state.db.get_session_secret(&dek, &sid, "password")?;
    let pk = state.db.get_session_secret(&dek, &sid, "private_key")?;
    state
        .tunnels
        .start_tunnel(state.db.clone(), tunnel, pw, pk, sess.host, sess.port, sess.username)
        .await
}

#[tauri::command]
pub async fn stop_tunnel_live(state: State<'_, AppState>, tunnel_id: String) -> AppResult<()> {
    state.tunnels.stop_tunnel(&tunnel_id).await;
    Ok(())
}

#[tauri::command]
pub async fn list_tunnel_statuses(state: State<'_, AppState>) -> AppResult<Vec<TunnelStatus>> {
    Ok(state.tunnels.statuses().await)
}

// ─── Switch Architecture / Network Topology Diagrams ─────────────────────────

#[tauri::command]
pub async fn list_diagrams(state: State<'_, AppState>) -> AppResult<Vec<DiagramItem>> {
    let _ = state.require_dek().await?;
    state.db.list_diagrams()
}

#[tauri::command]
pub async fn upsert_diagram(
    state: State<'_, AppState>,
    input: DiagramInput,
) -> AppResult<DiagramItem> {
    let _ = state.require_dek().await?;
    state.db.upsert_diagram(input)
}

#[tauri::command]
pub async fn delete_diagram(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.delete_diagram(&id)
}

#[tauri::command]
pub async fn save_text_file(path: String, content: String) -> AppResult<()> {
    let dest = PathBuf::from(path.trim());
    if let Some(parent) = dest.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    std::fs::write(&dest, content.as_bytes())?;
    Ok(())
}

// ─── Software Updater ────────────────────────────────────────────────────────

#[tauri::command]
pub async fn get_app_version() -> AppResult<String> {
    Ok(updater::CURRENT_VERSION.to_string())
}

#[tauri::command]
pub async fn has_github_token(state: State<'_, AppState>) -> AppResult<bool> {
    let _ = state.require_dek().await?;
    state.db.has_github_token()
}

#[tauri::command]
pub async fn save_github_token(state: State<'_, AppState>, token: String) -> AppResult<()> {
    let dek = state.require_dek().await?;
    state.db.save_github_token(&dek, &token)
}

#[tauri::command]
pub async fn check_for_updates(state: State<'_, AppState>) -> AppResult<UpdateCheckResult> {
    let dek = state.require_dek().await?;
    let token = state.db.get_github_token(&dek)?;
    let (result, pending) = updater::check_latest_release(token).await?;
    state.set_pending_update(pending).await;
    Ok(result)
}

#[tauri::command]
pub async fn download_update_installer(state: State<'_, AppState>) -> AppResult<String> {
    let dek = state.require_dek().await?;
    let token = state.db.get_github_token(&dek)?;
    let asset = match state.get_pending_update().await {
        Some(a) => a,
        None => {
            let (_, pending) = updater::check_latest_release(token.clone()).await?;
            let found = pending.ok_or_else(|| {
                AppError::NotFound("No update package is currently available".into())
            })?;
            state.set_pending_update(Some(found.clone())).await;
            found
        }
    };
    updater::download_and_launch_installer(asset, token).await
}

// ─── Local Shells, Native SSH, Telnet & Serial ───────────────────────────────

#[tauri::command]
pub async fn list_shells() -> AppResult<Vec<ShellProfile>> {
    Ok(platform::discover_shells())
}

#[tauri::command]
pub async fn list_serial_ports() -> AppResult<Vec<SerialPortInfo>> {
    serial::list_serial_ports()
}

#[tauri::command]
pub async fn start_local_shell(
    state: State<'_, AppState>,
    tab_id: String,
    program: String,
    args: Vec<String>,
    cols: u16,
    rows: u16,
    on_data: Channel<String>,
) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state
        .sessions
        .spawn_pty(tab_id, program, args, cols, rows, on_data)
}

#[tauri::command]
pub async fn start_ssh_terminal(
    state: State<'_, AppState>,
    tab_id: String,
    session_id: Option<String>,
    host: String,
    port: u16,
    username: String,
    cols: u16,
    rows: u16,
    on_data: Channel<String>,
) -> AppResult<String> {
    let dek = state.require_dek().await?;
    let mut password = None;
    let mut private_key = None;
    if let Some(sid) = session_id.as_deref() {
        password = state.db.get_session_secret(&dek, sid, "password")?;
        private_key = state.db.get_session_secret(&dek, sid, "private_key")?;
    }

    // Try native russh (with live SFTP channel attached) when credentials are stored.
    if password.as_deref().map(|s| !s.is_empty()).unwrap_or(false)
        || private_key.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false)
    {
        match state
            .ssh
            .connect_shell(
                state.db.clone(),
                state.sessions.clone(),
                SshConnectOptions {
                    tab_id: tab_id.clone(),
                    host: host.clone(),
                    port,
                    username: username.clone(),
                    password,
                    private_key,
                    cols,
                    rows,
                    trust_new_host: true,
                },
                on_data.clone(),
            )
            .await
        {
            Ok(mode) => return Ok(mode),
            Err(e) => {
                let _ = on_data.send(format!(
                    "\x1b[33m[Native SSH/SFTP note: {e}]\r\nFalling back to system OpenSSH...\x1b[0m\r\n"
                ));
            }
        }
    }

    // Fallback to interactive system OpenSSH inside PTY
    let host = host.trim().to_string();
    if host.is_empty() {
        return Err(AppError::InvalidInput("SSH host is required".into()));
    }
    let port = if port == 0 { 22 } else { port };
    let target = if username.trim().is_empty() {
        host
    } else {
        format!("{}@{host}", username.trim())
    };
    let args = vec![
        "-p".to_string(),
        port.to_string(),
        "-o".to_string(),
        "ServerAliveInterval=30".to_string(),
        target,
    ];
    state
        .sessions
        .spawn_pty(tab_id, "ssh".into(), args, cols, rows, on_data)?;
    Ok("openssh".into())
}

#[tauri::command]
pub async fn start_telnet_terminal(
    state: State<'_, AppState>,
    tab_id: String,
    host: String,
    port: u16,
    on_data: Channel<String>,
) -> AppResult<()> {
    let _ = state.require_dek().await?;
    let port = if port == 0 { 23 } else { port };
    telnet::spawn_telnet(state.sessions.clone(), tab_id, host, port, on_data).await
}

#[tauri::command]
pub async fn start_serial_terminal(
    state: State<'_, AppState>,
    tab_id: String,
    config: SerialConfig,
    on_data: Channel<String>,
) -> AppResult<()> {
    let _ = state.require_dek().await?;
    serial::spawn_serial(state.sessions.clone(), tab_id, config, on_data)
}

#[tauri::command]
pub async fn write_terminal(
    state: State<'_, AppState>,
    tab_id: String,
    data: String,
) -> AppResult<()> {
    state.sessions.write(&tab_id, &data)
}

#[tauri::command]
pub async fn broadcast_terminals(
    state: State<'_, AppState>,
    tab_ids: Vec<String>,
    data: String,
) -> AppResult<usize> {
    state.sessions.write_many(&tab_ids, &data)
}

#[tauri::command]
pub async fn resize_terminal(
    state: State<'_, AppState>,
    tab_id: String,
    cols: u16,
    rows: u16,
) -> AppResult<()> {
    state.sessions.resize(&tab_id, cols, rows)
}

#[tauri::command]
pub async fn close_terminal(state: State<'_, AppState>, tab_id: String) -> AppResult<()> {
    state.sessions.close(&tab_id);
    state.ssh.remove(&tab_id).await;
    Ok(())
}

// ─── Session-Synced Files (Local + SFTP + FTP) ───────────────────────────────

#[tauri::command]
pub async fn local_list_dir(path: String) -> AppResult<(String, Vec<FileEntry>)> {
    files::local_list_dir(&path)
}

#[tauri::command]
pub async fn local_read_text(path: String) -> AppResult<String> {
    files::local_read_text(&path)
}

#[tauri::command]
pub async fn local_write_text(path: String, content: String) -> AppResult<()> {
    files::local_write_text(&path, &content)
}

#[tauri::command]
pub async fn local_mkdir(path: String) -> AppResult<()> {
    files::local_mkdir(&path)
}

#[tauri::command]
pub async fn local_rename(from: String, to: String) -> AppResult<()> {
    files::local_rename(&from, &to)
}

#[tauri::command]
pub async fn local_delete(path: String, is_dir: bool) -> AppResult<()> {
    files::local_delete(&path, is_dir)
}

#[tauri::command]
pub async fn sftp_has_session(state: State<'_, AppState>, tab_id: String) -> AppResult<bool> {
    Ok(state.ssh.has_sftp(&tab_id).await)
}

#[tauri::command]
pub async fn sftp_list_dir(
    state: State<'_, AppState>,
    tab_id: String,
    path: String,
) -> AppResult<(String, Vec<FileEntry>)> {
    let sftp = state.ssh.get_sftp(&tab_id).await?;
    ssh::sftp_list_dir(sftp, &path).await
}

#[tauri::command]
pub async fn sftp_read_text(
    state: State<'_, AppState>,
    tab_id: String,
    path: String,
) -> AppResult<String> {
    let sftp = state.ssh.get_sftp(&tab_id).await?;
    ssh::sftp_read_text(sftp, &path).await
}

#[tauri::command]
pub async fn sftp_write_text(
    state: State<'_, AppState>,
    tab_id: String,
    path: String,
    content: String,
) -> AppResult<()> {
    let sftp = state.ssh.get_sftp(&tab_id).await?;
    ssh::sftp_write_text(sftp, &path, &content).await
}

#[tauri::command]
pub async fn sftp_upload(
    state: State<'_, AppState>,
    tab_id: String,
    local_path: String,
    remote_dir: String,
) -> AppResult<String> {
    let sftp = state.ssh.get_sftp(&tab_id).await?;
    ssh::sftp_upload(sftp, &local_path, &remote_dir).await
}

#[tauri::command]
pub async fn sftp_download(
    state: State<'_, AppState>,
    tab_id: String,
    remote_path: String,
    local_path: String,
) -> AppResult<()> {
    let sftp = state.ssh.get_sftp(&tab_id).await?;
    ssh::sftp_download(sftp, &remote_path, &local_path).await
}

#[tauri::command]
pub async fn sftp_mkdir(
    state: State<'_, AppState>,
    tab_id: String,
    path: String,
) -> AppResult<()> {
    let sftp = state.ssh.get_sftp(&tab_id).await?;
    ssh::sftp_mkdir(sftp, &path).await
}

#[tauri::command]
pub async fn sftp_rename(
    state: State<'_, AppState>,
    tab_id: String,
    from: String,
    to: String,
) -> AppResult<()> {
    let sftp = state.ssh.get_sftp(&tab_id).await?;
    ssh::sftp_rename(sftp, &from, &to).await
}

#[tauri::command]
pub async fn sftp_delete(
    state: State<'_, AppState>,
    tab_id: String,
    path: String,
    is_dir: bool,
) -> AppResult<()> {
    let sftp = state.ssh.get_sftp(&tab_id).await?;
    ssh::sftp_delete(sftp, &path, is_dir).await
}

#[tauri::command]
pub async fn sftp_chmod(
    state: State<'_, AppState>,
    tab_id: String,
    path: String,
    mode_octal: u32,
) -> AppResult<()> {
    let sftp = state.ssh.get_sftp(&tab_id).await?;
    ssh::sftp_chmod(sftp, &path, mode_octal).await
}

// ─── FTP Client ──────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn ftp_connect(
    state: State<'_, AppState>,
    tab_id: String,
    session_id: Option<String>,
    host: String,
    port: u16,
    username: String,
    password: Option<String>,
) -> AppResult<String> {
    let dek = state.require_dek().await?;
    let pw = if let Some(p) = password.filter(|s| !s.is_empty()) {
        p
    } else if let Some(sid) = session_id {
        state.db.get_session_secret(&dek, &sid, "password")?.unwrap_or_default()
    } else {
        String::new()
    };
    state.ftp_client.connect(tab_id, &host, port, &username, &pw).await
}

#[tauri::command]
pub async fn ftp_list_dir(
    state: State<'_, AppState>,
    tab_id: String,
    path: Option<String>,
) -> AppResult<(String, Vec<FileEntry>)> {
    state.ftp_client.list_dir(&tab_id, path.as_deref()).await
}

#[tauri::command]
pub async fn ftp_read_text(
    state: State<'_, AppState>,
    tab_id: String,
    path: String,
) -> AppResult<String> {
    state.ftp_client.read_text(&tab_id, &path).await
}

#[tauri::command]
pub async fn ftp_write_text(
    state: State<'_, AppState>,
    tab_id: String,
    path: String,
    content: String,
) -> AppResult<()> {
    state.ftp_client.write_text(&tab_id, &path, &content).await
}

#[tauri::command]
pub async fn ftp_upload(
    state: State<'_, AppState>,
    tab_id: String,
    local_path: String,
    remote_dir: String,
) -> AppResult<String> {
    state.ftp_client.upload(&tab_id, &local_path, &remote_dir).await
}

#[tauri::command]
pub async fn ftp_download(
    state: State<'_, AppState>,
    tab_id: String,
    remote_path: String,
    local_path: String,
) -> AppResult<()> {
    state.ftp_client.download(&tab_id, &remote_path, &local_path).await
}

#[tauri::command]
pub async fn ftp_mkdir(state: State<'_, AppState>, tab_id: String, path: String) -> AppResult<()> {
    state.ftp_client.mkdir(&tab_id, &path).await
}

#[tauri::command]
pub async fn ftp_rename(
    state: State<'_, AppState>,
    tab_id: String,
    from: String,
    to: String,
) -> AppResult<()> {
    state.ftp_client.rename(&tab_id, &from, &to).await
}

#[tauri::command]
pub async fn ftp_delete(
    state: State<'_, AppState>,
    tab_id: String,
    path: String,
    is_dir: bool,
) -> AppResult<()> {
    state.ftp_client.delete(&tab_id, &path, is_dir).await
}

#[tauri::command]
pub async fn ftp_close(state: State<'_, AppState>, tab_id: String) -> AppResult<()> {
    state.ftp_client.close(&tab_id).await;
    Ok(())
}

// ─── Built-in FTP & TFTP Servers + TFTP Client ───────────────────────────────

#[tauri::command]
pub async fn ftp_server_start(
    state: State<'_, AppState>,
    bind_ip: String,
    port: u16,
    root_dir: String,
    username: String,
    password: String,
    allow_write: bool,
) -> AppResult<FileServerStatus> {
    let _ = state.require_dek().await?;
    state
        .ftp_server
        .start(bind_ip, port, root_dir, username, password, allow_write)
        .await
}

#[tauri::command]
pub async fn ftp_server_stop(state: State<'_, AppState>) -> AppResult<FileServerStatus> {
    state.ftp_server.stop().await;
    Ok(state.ftp_server.status().await)
}

#[tauri::command]
pub async fn ftp_server_status(state: State<'_, AppState>) -> AppResult<FileServerStatus> {
    Ok(state.ftp_server.status().await)
}

#[tauri::command]
pub async fn tftp_server_start(
    state: State<'_, AppState>,
    bind_ip: String,
    port: u16,
    root_dir: String,
    allow_write: bool,
) -> AppResult<FileServerStatus> {
    let _ = state.require_dek().await?;
    state.tftp_server.start(bind_ip, port, root_dir, allow_write).await
}

#[tauri::command]
pub async fn tftp_server_stop(state: State<'_, AppState>) -> AppResult<FileServerStatus> {
    state.tftp_server.stop().await;
    Ok(state.tftp_server.status().await)
}

#[tauri::command]
pub async fn tftp_server_status(state: State<'_, AppState>) -> AppResult<FileServerStatus> {
    Ok(state.tftp_server.status().await)
}

#[tauri::command]
pub async fn tftp_client_get(
    host: String,
    port: u16,
    remote_file: String,
    local_path: String,
) -> AppResult<usize> {
    tftp::tftp_get(&host, port, &remote_file, &local_path).await
}

#[tauri::command]
pub async fn tftp_client_put(
    host: String,
    port: u16,
    local_path: String,
    remote_file: String,
) -> AppResult<usize> {
    tftp::tftp_put(&host, port, &local_path, &remote_file).await
}

// ─── RDP & VNC ───────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn launch_rdp_session(
    state: State<'_, AppState>,
    session_id: Option<String>,
    host: String,
    port: u16,
    username: Option<String>,
) -> AppResult<String> {
    let dek = state.require_dek().await?;
    let password = if let Some(sid) = session_id {
        state.db.get_session_secret(&dek, &sid, "password")?
    } else {
        None
    };
    platform::launch_rdp(&host, port, username.as_deref(), password.as_deref())
}

#[tauri::command]
pub async fn vnc_connect(
    state: State<'_, AppState>,
    tab_id: String,
    session_id: Option<String>,
    host: String,
    port: u16,
    password: Option<String>,
    on_event: Channel<VncEvent>,
) -> AppResult<()> {
    let dek = state.require_dek().await?;
    let pw = if password.as_deref().map(|s| !s.is_empty()).unwrap_or(false) {
        password
    } else if let Some(sid) = session_id {
        state.db.get_session_secret(&dek, &sid, "password")?
    } else {
        None
    };
    state.vnc.connect(tab_id, host, port, pw, on_event).await
}

#[tauri::command]
pub async fn vnc_pointer(
    state: State<'_, AppState>,
    tab_id: String,
    x: u16,
    y: u16,
    buttons: u8,
) -> AppResult<()> {
    state.vnc.send_input(&tab_id, VncInput::Pointer { x, y, buttons }).await;
    Ok(())
}

#[tauri::command]
pub async fn vnc_key(
    state: State<'_, AppState>,
    tab_id: String,
    keysym: u32,
    down: bool,
) -> AppResult<()> {
    state.vnc.send_input(&tab_id, VncInput::Key { keysym, down }).await;
    Ok(())
}

#[tauri::command]
pub async fn vnc_close(state: State<'_, AppState>, tab_id: String) -> AppResult<()> {
    state.vnc.close(&tab_id).await;
    Ok(())
}

// ─── Isolated Child WebView2 Browser ─────────────────────────────────────────

#[tauri::command]
pub async fn browser_open(
    app: AppHandle,
    state: State<'_, AppState>,
    tab_id: String,
    url: String,
    bounds: BrowserBounds,
) -> AppResult<String> {
    let _ = state.require_dek().await?;
    browser::open_or_update(&app, &tab_id, &url, bounds)
}

#[tauri::command]
pub async fn browser_set_bounds(
    app: AppHandle,
    tab_id: String,
    bounds: BrowserBounds,
) -> AppResult<()> {
    browser::set_bounds(&app, &tab_id, bounds)
}

#[tauri::command]
pub async fn browser_set_visible(
    app: AppHandle,
    tab_id: String,
    visible: bool,
) -> AppResult<()> {
    browser::set_visible(&app, &tab_id, visible)
}

#[tauri::command]
pub async fn browser_hide_all(app: AppHandle) -> AppResult<()> {
    browser::hide_all(&app);
    Ok(())
}

#[tauri::command]
pub async fn browser_navigate(
    app: AppHandle,
    tab_id: String,
    url: String,
) -> AppResult<String> {
    browser::navigate(&app, &tab_id, &url)
}

#[tauri::command]
pub async fn browser_get_url(app: AppHandle, tab_id: String) -> AppResult<Option<String>> {
    browser::get_url(&app, &tab_id)
}

#[tauri::command]
pub async fn browser_action(app: AppHandle, tab_id: String, action: String) -> AppResult<()> {
    browser::eval_history(&app, &tab_id, &action)
}

#[tauri::command]
pub async fn browser_set_zoom(
    app: AppHandle,
    tab_id: String,
    scale_factor: f64,
) -> AppResult<()> {
    browser::set_zoom(&app, &tab_id, scale_factor)
}

// ─── Browser Saved Logins (Encrypted Vault Autofill) ─────────────────────────

#[tauri::command]
pub async fn list_browser_creds(state: State<'_, AppState>) -> AppResult<Vec<BrowserCredItem>> {
    let _ = state.require_dek().await?;
    state.db.list_browser_creds()
}

#[tauri::command]
pub async fn upsert_browser_cred(
    state: State<'_, AppState>,
    input: BrowserCredInput,
) -> AppResult<BrowserCredItem> {
    let dek = state.require_dek().await?;
    state.db.upsert_browser_cred(&dek, input)
}

#[tauri::command]
pub async fn delete_browser_cred(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let _ = state.require_dek().await?;
    state.db.delete_browser_cred(&id)
}

#[tauri::command]
pub async fn browser_autofill_cred(
    app: AppHandle,
    state: State<'_, AppState>,
    tab_id: String,
    cred_id: String,
) -> AppResult<()> {
    let dek = state.require_dek().await?;
    let (user, pass) = state.db.get_browser_cred_secret(&dek, &cred_id)?;
    browser::autofill_login(&app, &tab_id, &user, &pass)
}

#[tauri::command]
pub async fn copy_browser_cred_password(
    state: State<'_, AppState>,
    cred_id: String,
) -> AppResult<(String, String)> {
    let dek = state.require_dek().await?;
    let (_user, pass) = state.db.get_browser_cred_secret(&dek, &cred_id)?;
    let hash = sha256_hex(&pass);
    Ok((pass, hash))
}

#[tauri::command]
pub async fn browser_close(app: AppHandle, tab_id: String) -> AppResult<()> {
    browser::close(&app, &tab_id)
}

#[tauri::command]
pub async fn open_external_url(url: String) -> AppResult<()> {
    let parsed = url::Url::parse(url.trim())
        .map_err(|e| AppError::InvalidInput(format!("Invalid URL: {e}")))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(AppError::InvalidInput("Only http/https URLs allowed".into()));
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(parsed.as_str())
            .spawn()?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(parsed.as_str())
            .spawn()?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(parsed.as_str())
            .spawn()?;
    }
    Ok(())
}

// ─── Network Tools ───────────────────────────────────────────────────────────

#[tauri::command]
pub async fn net_ping(host: String, count: u32) -> AppResult<Vec<PingLine>> {
    nettools::run_ping(host, count).await
}

#[tauri::command]
pub async fn net_traceroute(host: String) -> AppResult<String> {
    nettools::run_traceroute(host).await
}

#[tauri::command]
pub async fn net_dns_lookup(host: String, record_type: String) -> AppResult<DnsLookupResult> {
    nettools::run_dns_lookup(host, record_type).await
}

#[tauri::command]
pub async fn net_port_scan(
    host: String,
    ports: Vec<u16>,
    timeout_ms: u64,
) -> AppResult<Vec<PortScanResult>> {
    nettools::scan_ports(host, ports, timeout_ms).await
}

#[tauri::command]
pub async fn net_http_check(url: String) -> AppResult<HttpCheckResult> {
    nettools::http_check(url).await
}

#[tauri::command]
pub async fn net_wol(mac: String, broadcast: String, port: u16) -> AppResult<String> {
    nettools::send_wol(mac, broadcast, if port == 0 { 9 } else { port }).await
}

#[tauri::command]
pub async fn net_interfaces() -> AppResult<Vec<NetworkInterfaceInfo>> {
    tokio::task::spawn_blocking(platform::list_interfaces)
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?
}
