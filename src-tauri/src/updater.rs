use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use url::Url;
use zeroize::Zeroize;

use crate::error::{AppError, AppResult};

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

mod cfg {
    include!(concat!(env!("OUT_DIR"), "/update_cfg.rs"));
}

fn decode_bytes(data: &[u8], mask: &[u8]) -> String {
    let mut raw: Vec<u8> = data
        .iter()
        .zip(mask.iter())
        .map(|(b, k)| b ^ k)
        .collect();
    let s = String::from_utf8(raw.clone()).unwrap_or_default();
    raw.zeroize();
    s
}

#[derive(Debug, Clone)]
pub struct PendingUpdateAsset {
    pub api_url: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_name: String,
    pub release_notes: String,
    pub published_at: String,
    pub has_installer: bool,
    pub asset_name: Option<String>,
    pub asset_size: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct ReleasePayload {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    published_at: Option<String>,
    assets: Option<Vec<ReleaseAsset>>,
}

#[derive(Debug, Deserialize)]
struct ReleaseAsset {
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

/// Remove any raw URLs or auto-generated changelog links from release notes shown in UI.
pub fn sanitize_release_notes(raw: &str) -> String {
    let mut kept = Vec::new();
    for line in raw.lines() {
        let lower = line.to_ascii_lowercase();
        if lower.contains("full changelog") || lower.contains("http://") || lower.contains("https://") {
            continue;
        }
        kept.push(line.trim_end());
    }
    kept.join("\n").trim().to_string()
}

fn build_http_client(timeout_secs: u64) -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent(format!("ACT-Vault/{CURRENT_VERSION}"))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .map_err(|_| AppError::Session("Unable to initialize update client".into()))
}

fn build_feed_url() -> AppResult<String> {
    if !cfg::UPDATE_CONFIGURED {
        return Err(AppError::NotFound("Update service is not configured for this build".into()));
    }
    let mut host = decode_bytes(cfg::ENC_API_HOST.0, cfg::ENC_API_HOST.1);
    let mut owner = decode_bytes(cfg::ENC_OWNER.0, cfg::ENC_OWNER.1);
    let mut repo = decode_bytes(cfg::ENC_REPO.0, cfg::ENC_REPO.1);
    let url = format!("https://{host}/repos/{owner}/{repo}/releases/latest");
    host.zeroize();
    owner.zeroize();
    repo.zeroize();
    Ok(url)
}

fn is_allowed_download_url(raw_url: &str) -> bool {
    let Ok(parsed) = Url::parse(raw_url) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let host_lower = host.to_ascii_lowercase();
    cfg::ENC_DL_HOSTS.iter().any(|(b, m)| {
        let mut allowed = decode_bytes(b, m);
        let matched = host_lower == allowed.to_ascii_lowercase();
        allowed.zeroize();
        matched
    })
}

async fn fetch_release_json(client: &reqwest::Client, url: &str, token: Option<&str>) -> AppResult<ReleasePayload> {
    let mut accept = decode_bytes(cfg::ENC_ACCEPT.0, cfg::ENC_ACCEPT.1);
    let mut ver_hdr = decode_bytes(cfg::ENC_VER_HDR.0, cfg::ENC_VER_HDR.1);
    let mut ver_val = decode_bytes(cfg::ENC_VER_VAL.0, cfg::ENC_VER_VAL.1);

    let mut last_err: Option<AppError> = None;
    for attempt in 0..2 {
        let mut req = client.get(url);
        if !accept.is_empty() {
            req = req.header("Accept", accept.as_str());
        }
        if !ver_hdr.is_empty() && !ver_val.is_empty() {
            req = req.header(ver_hdr.as_str(), ver_val.as_str());
        }
        if let Some(tok) = token.filter(|s| !s.trim().is_empty()) {
            req = req.bearer_auth(tok.trim());
        }

        match req.send().await {
            Ok(resp) => {
                let status = resp.status();
                if status.as_u16() == 401 || status.as_u16() == 403 {
                    accept.zeroize();
                    ver_hdr.zeroize();
                    ver_val.zeroize();
                    return Err(AppError::Session("Update server rejected the request".into()));
                }
                if status.as_u16() == 404 {
                    accept.zeroize();
                    ver_hdr.zeroize();
                    ver_val.zeroize();
                    return Err(AppError::NotFound("No update package is currently available".into()));
                }
                if !status.is_success() {
                    accept.zeroize();
                    ver_hdr.zeroize();
                    ver_val.zeroize();
                    return Err(AppError::Session("Unable to check for updates right now".into()));
                }
                match resp.json::<ReleasePayload>().await {
                    Ok(payload) => {
                        accept.zeroize();
                        ver_hdr.zeroize();
                        ver_val.zeroize();
                        return Ok(payload);
                    }
                    Err(_) => {
                        last_err = Some(AppError::Session("Received invalid update metadata".into()));
                    }
                }
            }
            Err(_) => {
                last_err = Some(AppError::Session(
                    "Unable to reach the update server. Check your internet connection and try again.".into(),
                ));
            }
        }

        if attempt == 0 {
            tokio::time::sleep(Duration::from_millis(450)).await;
        }
    }

    accept.zeroize();
    ver_hdr.zeroize();
    ver_val.zeroize();
    Err(last_err.unwrap_or_else(|| AppError::Session("Unable to check for updates right now".into())))
}

pub async fn check_latest_release(
    token: Option<String>,
) -> AppResult<(UpdateCheckResult, Option<PendingUpdateAsset>)> {
    let mut url = build_feed_url()?;
    let client = build_http_client(15)?;
    let rel = fetch_release_json(&client, &url, token.as_deref()).await;
    url.zeroize();
    let rel = rel?;

    let latest_clean = rel.tag_name.trim_start_matches(['v', 'V']).to_string();
    let update_available = is_newer_version(&latest_clean, CURRENT_VERSION);

    let setup_asset = rel.assets.as_deref().and_then(|list| {
        list.iter()
            .find(|a| {
                let n = a.name.to_ascii_lowercase();
                n.ends_with(".exe") && n.contains("setup")
            })
            .or_else(|| list.iter().find(|a| a.name.to_ascii_lowercase().ends_with(".exe")))
    });

    let pending = if update_available {
        setup_asset
            .filter(|a| is_allowed_download_url(&a.url))
            .map(|a| PendingUpdateAsset {
                api_url: a.url.clone(),
                name: a.name.clone(),
            })
    } else {
        None
    };

    let result = UpdateCheckResult {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: latest_clean,
        update_available,
        release_name: rel.name.unwrap_or_else(|| rel.tag_name.clone()),
        release_notes: sanitize_release_notes(rel.body.as_deref().unwrap_or("")),
        published_at: rel.published_at.unwrap_or_default(),
        has_installer: pending.is_some(),
        asset_name: setup_asset.map(|a| a.name.clone()),
        asset_size: setup_asset.map(|a| a.size),
    };

    Ok((result, pending))
}

pub async fn download_and_launch_installer(
    asset: PendingUpdateAsset,
    token: Option<String>,
) -> AppResult<String> {
    if !is_allowed_download_url(&asset.api_url) {
        return Err(AppError::InvalidInput("Update source rejected".into()));
    }

    let safe_name: String = asset
        .name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    let dest: PathBuf = std::env::temp_dir().join(if safe_name.is_empty() {
        "ACT_Vault_Setup_Update.exe".to_string()
    } else {
        safe_name
    });

    let client = build_http_client(180)?;
    let mut req = client
        .get(&asset.api_url)
        .header("Accept", "application/octet-stream");
    if let Some(tok) = token.filter(|s| !s.trim().is_empty()) {
        req = req.bearer_auth(tok.trim());
    }

    let resp = req
        .send()
        .await
        .map_err(|_| AppError::Session("Update download failed. Please check your connection.".into()))?;
    if !resp.status().is_success() {
        return Err(AppError::Session("Update download failed. Please try again later.".into()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|_| AppError::Session("Update download was interrupted. Please try again.".into()))?;

    if bytes.is_empty() {
        return Err(AppError::Session("Downloaded update package was empty".into()));
    }

    std::fs::write(&dest, &bytes)
        .map_err(|_| AppError::Session("Could not save the update installer to temp folder".into()))?;

    Command::new(&dest)
        .spawn()
        .map_err(|_| AppError::Session("Downloaded update, but failed to launch installer".into()))?;

    Ok("Update downloaded and installer launched".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_works() {
        assert!(is_newer_version("0.7.2", "0.7.1"));
        assert!(is_newer_version("v1.0.0", "0.9.9"));
        assert!(!is_newer_version("0.7.1", "0.7.1"));
        assert!(!is_newer_version("0.5.9", "0.7.1"));
    }

    #[test]
    fn sanitize_strips_urls_and_changelog() {
        let raw = "Fixed TLS bug\nAdded dark theme\n**Full Changelog**: https://example.com/compare/a...b\nSee https://example.org";
        assert_eq!(sanitize_release_notes(raw), "Fixed TLS bug\nAdded dark theme");
    }

    #[test]
    fn feed_url_decodes_when_configured() {
        if cfg::UPDATE_CONFIGURED {
            let url = build_feed_url().expect("configured url");
            assert!(url.starts_with("https://"));
            assert!(url.ends_with("/releases/latest"));
        }
    }
}
