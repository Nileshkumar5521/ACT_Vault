use crate::error::AppResult;
use crate::vault::models::{NetworkInterfaceInfo, ShellProfile};

pub fn discover_shells() -> Vec<ShellProfile> {
    let mut shells = Vec::new();
    if let Ok(sh) = std::env::var("SHELL") {
        shells.push(ShellProfile {
            id: "default-shell".into(),
            name: sh.split('/').last().unwrap_or("Shell").to_string(),
            program: sh,
            args: vec!["-l".into()],
            kind: "bash".into(),
        });
    }
    for (id, name, path) in [
        ("bash", "Bash", "/bin/bash"),
        ("zsh", "Zsh", "/bin/zsh"),
        ("sh", "POSIX sh", "/bin/sh"),
    ] {
        if std::path::Path::new(path).exists() {
            shells.push(ShellProfile {
                id: id.into(),
                name: name.into(),
                program: path.into(),
                args: vec![],
                kind: "bash".into(),
            });
        }
    }
    shells
}

pub fn list_interfaces() -> AppResult<Vec<NetworkInterfaceInfo>> {
    Ok(vec![])
}
