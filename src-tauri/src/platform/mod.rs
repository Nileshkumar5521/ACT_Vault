#[cfg(windows)]
mod windows;
#[cfg(not(windows))]
mod unix;

use crate::error::AppResult;
use crate::vault::models::{NetworkInterfaceInfo, ShellProfile};

pub fn discover_shells() -> Vec<ShellProfile> {
    #[cfg(windows)]
    {
        windows::discover_shells()
    }
    #[cfg(not(windows))]
    {
        unix::discover_shells()
    }
}

pub fn launch_rdp(host: &str, port: u16, username: Option<&str>, password: Option<&str>) -> AppResult<String> {
    #[cfg(windows)]
    {
        windows::launch_rdp(host, port, username, password)
    }
    #[cfg(not(windows))]
    {
        let _ = (host, port, username, password);
        Err(crate::error::AppError::Session(
            "Native mstsc.exe RDP launcher is currently Windows-only".into(),
        ))
    }
}

pub fn cleanup_stale_rdp_credentials() {
    #[cfg(windows)]
    windows::cleanup_stale_rdp_credentials();
}

pub fn list_interfaces() -> AppResult<Vec<NetworkInterfaceInfo>> {
    #[cfg(windows)]
    {
        windows::list_interfaces()
    }
    #[cfg(not(windows))]
    {
        unix::list_interfaces()
    }
}
