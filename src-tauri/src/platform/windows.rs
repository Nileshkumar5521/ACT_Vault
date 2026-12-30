use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;

use crate::error::{AppError, AppResult};
use crate::vault::models::{NetworkInterfaceInfo, ShellProfile};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn discover_shells() -> Vec<ShellProfile> {
    let mut shells = Vec::new();

    // PowerShell 7 (pwsh)
    if let Ok(out) = Command::new("where")
        .arg("pwsh.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        if out.status.success() {
            if let Some(path) = String::from_utf8_lossy(&out.stdout).lines().next() {
                shells.push(ShellProfile {
                    id: "pwsh".into(),
                    name: "PowerShell 7".into(),
                    program: path.trim().into(),
                    args: vec!["-NoLogo".into()],
                    kind: "powershell".into(),
                });
            }
        }
    }

    // Windows PowerShell 5.1
    shells.push(ShellProfile {
        id: "powershell".into(),
        name: "Windows PowerShell".into(),
        program: "powershell.exe".into(),
        args: vec!["-NoLogo".into()],
        kind: "powershell".into(),
    });

    // CMD
    shells.push(ShellProfile {
        id: "cmd".into(),
        name: "Command Prompt".into(),
        program: "cmd.exe".into(),
        args: vec![],
        kind: "cmd".into(),
    });

    // Git Bash
    for candidate in [
        r"C:\Program Files\Git\bin\bash.exe",
        r"C:\Program Files (x86)\Git\bin\bash.exe",
    ] {
        if Path::new(candidate).exists() {
            shells.push(ShellProfile {
                id: "git-bash".into(),
                name: "Git Bash".into(),
                program: candidate.into(),
                args: vec!["--login".into(), "-i".into()],
                kind: "bash".into(),
            });
            break;
        }
    }

    // WSL distributions
    if let Ok(out) = Command::new("wsl.exe")
        .args(["-l", "-q"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        if out.status.success() {
            let text = decode_wsl_output(&out.stdout);
            for distro in text
                .lines()
                .map(|l| l.trim().replace('\0', ""))
                .filter(|l| !l.is_empty())
            {
                shells.push(ShellProfile {
                    id: format!("wsl-{distro}"),
                    name: format!("WSL: {distro}"),
                    program: "wsl.exe".into(),
                    args: vec!["-d".into(), distro],
                    kind: "wsl".into(),
                });
            }
        }
    }

    // System OpenSSH client profile
    if let Ok(out) = Command::new("where")
        .arg("ssh.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        if out.status.success() {
            if let Some(p) = String::from_utf8_lossy(&out.stdout).lines().next() {
                if !p.trim().is_empty() {
                    let _ = p; // SSH sessions use ssh.exe inside PTY
                }
            }
        }
    }

    shells
}

fn decode_wsl_output(bytes: &[u8]) -> String {
    if bytes.len() >= 2 && bytes[1] == 0 {
        let u16s: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&u16s)
    } else {
        String::from_utf8_lossy(bytes).to_string()
    }
}

pub fn launch_rdp(
    host: &str,
    port: u16,
    username: Option<&str>,
    password: Option<&str>,
) -> AppResult<String> {
    let target = if port == 3389 || port == 0 {
        host.to_string()
    } else {
        format!("{host}:{port}")
    };
    let cred_key = format!("TERMSRV/{host}");

    let stored_cred = if let (Some(u), Some(p)) = (username, password) {
        if !u.is_empty() && !p.is_empty() {
            let status = Command::new("cmdkey.exe")
                .args([
                    &format!("/generic:{cred_key}"),
                    &format!("/user:{u}"),
                    &format!("/pass:{p}"),
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .status()?;
            if status.success() {
                record_ephemeral_rdp_key(&cred_key);
                true
            } else {
                false
            }
        } else {
            false
        }
    } else {
        false
    };

    let _child = Command::new("mstsc.exe")
        .arg(format!("/v:{target}"))
        .spawn()
        .map_err(|e| AppError::Session(format!("Failed to launch mstsc.exe: {e}")))?;

    if stored_cred {
        let key_clone = cred_key.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(12));
            delete_rdp_key(&key_clone);
            remove_ephemeral_rdp_key(&key_clone);
        });
    }

    Ok(format!("Launched mstsc.exe for {target}"))
}

fn ephemeral_keys_path() -> Option<std::path::PathBuf> {
    std::env::var_os("LOCALAPPDATA")
        .map(|d| std::path::PathBuf::from(d).join("ACT_Vault").join("ephemeral_rdp.json"))
}

fn load_ephemeral_keys() -> Vec<String> {
    ephemeral_keys_path()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_ephemeral_keys(keys: &[String]) {
    if let Some(p) = ephemeral_keys_path() {
        if let Some(parent) = p.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string(keys) {
            let _ = std::fs::write(p, json);
        }
    }
}

fn record_ephemeral_rdp_key(key: &str) {
    let mut keys = load_ephemeral_keys();
    if !keys.iter().any(|k| k == key) {
        keys.push(key.to_string());
        save_ephemeral_keys(&keys);
    }
}

fn remove_ephemeral_rdp_key(key: &str) {
    let mut keys = load_ephemeral_keys();
    keys.retain(|k| k != key);
    save_ephemeral_keys(&keys);
}

fn delete_rdp_key(target: &str) {
    let _ = Command::new("cmdkey.exe")
        .arg(format!("/delete:{target}"))
        .creation_flags(CREATE_NO_WINDOW)
        .status();
}

pub fn cleanup_stale_rdp_credentials() {
    for target in load_ephemeral_keys() {
        delete_rdp_key(&target);
    }
    save_ephemeral_keys(&[]);
}

pub fn list_interfaces() -> AppResult<Vec<NetworkInterfaceInfo>> {
    let ps = r#"Get-NetIPConfiguration | ForEach-Object { [PSCustomObject]@{ name = $_.InterfaceAlias; status = [string]$_.NetAdapter.Status; mac = $_.NetAdapter.MacAddress; ipv4 = @($_.IPv4Address.IPAddress); ipv6 = @($_.IPv6Address.IPAddress) } } | ConvertTo-Json -Compress"#;
    let out = Command::new("powershell.exe")
        .args(["-NoProfile", "-Command", ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output()?;
    let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if raw.is_empty() {
        return Ok(vec![]);
    }
    let val: serde_json::Value = serde_json::from_str(&raw).unwrap_or(serde_json::Value::Array(vec![]));
    let items = match val {
        serde_json::Value::Array(arr) => arr,
        other => vec![other],
    };
    let mut res = Vec::new();
    for item in items {
        let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if name.is_empty() {
            continue;
        }
        let status = item.get("status").and_then(|v| v.as_str()).unwrap_or("Unknown").to_string();
        let mac = item.get("mac").and_then(|v| v.as_str()).map(|s| s.to_string());
        let ipv4 = extract_str_array(item.get("ipv4"));
        let ipv6 = extract_str_array(item.get("ipv6"));
        res.push(NetworkInterfaceInfo {
            name,
            ipv4,
            ipv6,
            mac,
            status,
        });
    }
    Ok(res)
}

fn extract_str_array(v: Option<&serde_json::Value>) -> Vec<String> {
    match v {
        Some(serde_json::Value::Array(arr)) => arr
            .iter()
            .filter_map(|x| x.as_str().map(|s| s.to_string()))
            .collect(),
        Some(serde_json::Value::String(s)) if !s.is_empty() => vec![s.clone()],
        _ => vec![],
    }
}
