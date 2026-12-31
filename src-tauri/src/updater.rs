use std::io::Write;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const GITHUB_OWNER: &str = "Nileshkumar5521";
pub const GITHUB_REPO: &str = "ACT_Vault";
pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_name: String,
    pub release_notes: String,
    pub html_url: String,
    pub published_at: String,
    pub asset_api_url: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct GhRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: String,
    published_at: Option<String>,
    assets: Option<Vec<GhAsset>>,
}

#[derive(Debug, Deserialize)]
struct GhAsset {
    name: String,
    url: String,
    size: u64,
}

fn parse_semver(raw: &str) -> (u64, u64, u64) {
    let cleaned = raw.trim().trim_start_matches(['v', 'V']);
    let core = cleaned.split('-').next().unwrap_or(cleaned);
    let mut parts = core.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

pub fn is_newer_version(latest: &str, current: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
}

/// Run curl with sensitive headers passed via stdin (`--config -`) so tokens never appear in argv.
fn run_curl_json(url: &str, token: Option<&str>) -> AppResult<String> {
    let mut cfg = format!(
        "url = \"{}\"\nheader = \"Accept: application/vnd.github+json\"\nheader = \"X-GitHub-Api-Version: 2022-11-28\"\nheader = \"User-Agent: ACT-Vault/{}\"\n",
        url.replace('"', ""),
        CURRENT_VERSION
    );
    if let Some(tok) = token.filter(|s| !s.trim().is_empty()) {
        let clean = tok.trim().replace('"', "");
        cfg.push_str(&format!("header = \"Authorization: Bearer {clean}\"\n"));
    }

    let mut cmd = Command::new("curl.exe");
    cmd.args(["-sS", "-L", "--max-time", "15", "-w", "\n%{http_code}", "--config", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| AppError::Session(format!("Failed to invoke curl.exe: {e}")))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(cfg.as_bytes())?;
    }
    let output = child.wait_with_output()?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(AppError::Session(format!("Update check failed: {}", err.trim())));
    }

    let raw = String::from_utf8_lossy(&output.stdout).into_owned();
    let (body, code_str) = raw
        .rsplit_once('\n')
        .unwrap_or((raw.as_str(), "0"));
    let code = code_str.trim().parse::<u16>().unwrap_or(0);
    if code == 401 || code == 403 {
        return Err(AppError::InvalidCredentials);
    }
    if code == 404 {
        return Err(AppError::NotFound(
            "No published GitHub release found yet (create a release with ACT_Vault_Setup.exe attached on GitHub)".into(),
        ));
    }
    if code < 200 || code >= 300 {
        return Err(AppError::Session(format!("GitHub API returned HTTP {code}")));
    }
    Ok(body.to_string())
}

pub async fn check_latest_release(token: Option<String>) -> AppResult<UpdateCheckResult> {
    tokio::task::spawn_blocking(move || {
        let url = format!(
            "https://api.github.com/repos/{GITHUB_OWNER}/{GITHUB_REPO}/releases/latest"
        );
        let body = run_curl_json(&url, token.as_deref())?;
        let rel: GhRelease = serde_json::from_str(&body)
            .map_err(|e| AppError::Session(format!("Invalid GitHub release JSON: {e}")))?;

        let latest_clean = rel.tag_name.trim_start_matches(['v', 'V']).to_string();
        let update_available = is_newer_version(&latest_clean, CURRENT_VERSION);

        let setup_asset = rel.assets.as_deref().and_then(|list| {
            list.iter()
                .find(|a| a.name.to_ascii_lowercase().ends_with(".exe") && a.name.to_ascii_lowercase().contains("setup"))
                .or_else(|| list.iter().find(|a| a.name.to_ascii_lowercase().ends_with(".exe")))
        });

        Ok(UpdateCheckResult {
            current_version: CURRENT_VERSION.to_string(),
            latest_version: latest_clean,
            update_available,
            release_name: rel.name.unwrap_or_else(|| rel.tag_name.clone()),
            release_notes: rel.body.unwrap_or_default(),
            html_url: rel.html_url,
            published_at: rel.published_at.unwrap_or_default(),
            asset_api_url: setup_asset.map(|a| a.url.clone()),
            asset_name: setup_asset.map(|a| a.name.clone()),
            asset_size: setup_asset.map(|a| a.size),
        })
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?
}

pub async fn download_and_launch_installer(
    asset_api_url: String,
    asset_name: String,
    token: Option<String>,
) -> AppResult<String> {
    if !asset_api_url.starts_with("https://api.github.com/")
        && !asset_api_url.starts_with("https://github.com/")
    {
        return Err(AppError::InvalidInput("Only GitHub release URLs are allowed".into()));
    }
    let safe_name: String = asset_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    let dest: PathBuf = std::env::temp_dir().join(if safe_name.is_empty() {
        "ACT_Vault_Setup_Update.exe".to_string()
    } else {
        safe_name
    });
    let dest_str = dest.display().to_string();

    tokio::task::spawn_blocking(move || {
        let mut cfg = format!(
            "url = \"{}\"\noutput = \"{}\"\nheader = \"Accept: application/octet-stream\"\nheader = \"User-Agent: ACT-Vault/{}\"\n",
            asset_api_url.replace('"', ""),
            dest.display().to_string().replace('\\', "/").replace('"', ""),
            CURRENT_VERSION
        );
        if let Some(tok) = token.filter(|s| !s.trim().is_empty()) {
            let clean = tok.trim().replace('"', "");
            cfg.push_str(&format!("header = \"Authorization: Bearer {clean}\"\n"));
        }

        let mut cmd = Command::new("curl.exe");
        cmd.args(["-sS", "-L", "--fail", "--max-time", "180", "--config", "-"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| AppError::Session(format!("Failed to invoke curl.exe: {e}")))?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(cfg.as_bytes())?;
        }
        let output = child.wait_with_output()?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(AppError::Session(format!("Download failed: {}", err.trim())));
        }

        Command::new(&dest)
            .spawn()
            .map_err(|e| AppError::Session(format!("Failed to launch installer: {e}")))?;

        Ok(format!("Downloaded & launched {dest_str}"))
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_works() {
        assert!(is_newer_version("0.7.0", "0.6.0"));
        assert!(is_newer_version("v1.0.0", "0.9.9"));
        assert!(!is_newer_version("0.6.0", "0.6.0"));
        assert!(!is_newer_version("0.5.9", "0.6.0"));
    }
}
