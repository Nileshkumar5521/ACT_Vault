pub mod auth;
pub mod browser;
pub mod commands;
pub mod error;
pub mod files;
pub mod nettools;
pub mod platform;
pub mod remote;
pub mod sessions;
pub mod state;
pub mod updater;
pub mod vault;

use std::sync::Arc;
use tauri::Manager;

use state::AppState;
use vault::db::VaultDb;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .try_init();

    platform::cleanup_stale_rdp_credentials();

    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::path::PathBuf::from("./data"));
            let db = Arc::new(VaultDb::open_default(app_data_dir)?);
            app.manage(AppState::new(db));
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                if let Some(state) = window.try_state::<AppState>() {
                    state.sessions.close_all();
                }
                platform::cleanup_stale_rdp_credentials();
            }
        })
        .invoke_handler(tauri::generate_handler![
            // Auth & Vault
            commands::get_auth_status,
            commands::initialize_vault,
            commands::unlock_vault,
            commands::lock_vault,
            commands::change_master_password,
            commands::set_auto_lock_minutes,
            commands::save_ldap_config,
            commands::export_vault_backup,
            // Folders & Sessions
            commands::list_folders,
            commands::create_folder,
            commands::rename_folder,
            commands::delete_folder,
            commands::move_session_to_folder,
            commands::list_sessions,
            commands::upsert_session,
            commands::delete_session,
            commands::reveal_session_password,
            commands::hash_secret_check,
            // Known Hosts
            commands::list_known_hosts,
            commands::delete_known_host,
            // Credentials
            commands::list_credentials,
            commands::upsert_credential,
            commands::delete_credential,
            commands::reveal_credential_password,
            // Snippets, Macros & Transcripts
            commands::list_snippets,
            commands::upsert_snippet,
            commands::delete_snippet,
            commands::list_macros,
            commands::upsert_macro,
            commands::delete_macro,
            commands::wait_for_terminal_text,
            commands::clear_terminal_output_buf,
            commands::start_transcript,
            commands::stop_transcript,
            // Bookmarks & Live Tunnels
            commands::list_bookmarks,
            commands::upsert_bookmark,
            commands::delete_bookmark,
            commands::list_tunnels,
            commands::upsert_tunnel,
            commands::delete_tunnel,
            commands::start_tunnel_live,
            commands::stop_tunnel_live,
            commands::list_tunnel_statuses,
            // Diagrams
            commands::list_diagrams,
            commands::upsert_diagram,
            commands::delete_diagram,
            commands::save_text_file,
            // Software Updates
            commands::get_app_version,
            commands::has_github_token,
            commands::save_github_token,
            commands::check_for_updates,
            commands::download_update_installer,
            // Terminals, SSH, Telnet & Serial
            commands::list_shells,
            commands::list_serial_ports,
            commands::start_local_shell,
            commands::start_ssh_terminal,
            commands::start_telnet_terminal,
            commands::start_serial_terminal,
            commands::write_terminal,
            commands::broadcast_terminals,
            commands::resize_terminal,
            commands::close_terminal,
            // Local & SFTP File Explorer
            commands::local_list_dir,
            commands::local_read_text,
            commands::local_write_text,
            commands::local_mkdir,
            commands::local_rename,
            commands::local_delete,
            commands::sftp_has_session,
            commands::sftp_list_dir,
            commands::sftp_read_text,
            commands::sftp_write_text,
            commands::sftp_upload,
            commands::sftp_download,
            commands::sftp_mkdir,
            commands::sftp_rename,
            commands::sftp_delete,
            commands::sftp_chmod,
            // FTP Client & Built-in FTP/TFTP Servers
            commands::ftp_connect,
            commands::ftp_list_dir,
            commands::ftp_read_text,
            commands::ftp_write_text,
            commands::ftp_upload,
            commands::ftp_download,
            commands::ftp_mkdir,
            commands::ftp_rename,
            commands::ftp_delete,
            commands::ftp_close,
            commands::ftp_server_start,
            commands::ftp_server_stop,
            commands::ftp_server_status,
            commands::tftp_server_start,
            commands::tftp_server_stop,
            commands::tftp_server_status,
            commands::tftp_client_get,
            commands::tftp_client_put,
            // RDP & VNC
            commands::launch_rdp_session,
            commands::vnc_connect,
            commands::vnc_pointer,
            commands::vnc_key,
            commands::vnc_close,
            // Isolated Child Browser
            commands::browser_open,
            commands::browser_set_bounds,
            commands::browser_set_visible,
            commands::browser_hide_all,
            commands::browser_navigate,
            commands::browser_get_url,
            commands::browser_action,
            commands::browser_set_zoom,
            commands::list_browser_creds,
            commands::upsert_browser_cred,
            commands::delete_browser_cred,
            commands::browser_autofill_cred,
            commands::copy_browser_cred_password,
            commands::browser_close,
            commands::open_external_url,
            // Network Tools
            commands::net_ping,
            commands::net_traceroute,
            commands::net_dns_lookup,
            commands::net_port_scan,
            commands::net_http_check,
            commands::net_wol,
            commands::net_interfaces,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ACT Vault");
}
