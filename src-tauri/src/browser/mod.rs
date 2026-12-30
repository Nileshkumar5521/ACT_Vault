use serde::Deserialize;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewBuilder, WebviewUrl};
use url::Url;

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Deserialize)]
pub struct BrowserBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

fn sanitize_label(tab_id: &str) -> String {
    let clean: String = tab_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    format!("browser-{clean}")
}

fn normalize_url(raw: &str) -> AppResult<Url> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("URL cannot be empty".into()));
    }
    let with_scheme = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let parsed = Url::parse(&with_scheme)
        .map_err(|e| AppError::InvalidInput(format!("Invalid URL: {e}")))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        other => Err(AppError::InvalidInput(format!(
            "Unsupported browser URL scheme: {other}"
        ))),
    }
}

/// Create or update an isolated child WebView2 inside the main window.
/// Always runs inside an async command to avoid Windows WebView2 deadlocks.
pub fn open_or_update(
    app: &AppHandle,
    tab_id: &str,
    url_raw: &str,
    bounds: BrowserBounds,
) -> AppResult<String> {
    let label = sanitize_label(tab_id);
    let url = normalize_url(url_raw)?;
    let url_str = url.to_string();

    if let Some(existing) = app.get_webview(&label) {
        existing.set_position(LogicalPosition::new(bounds.x, bounds.y))?;
        existing.set_size(LogicalSize::new(bounds.width.max(50.0), bounds.height.max(50.0)))?;
        existing.navigate(url)?;
        existing.show()?;
        return Ok(url_str);
    }

    let window = app
        .get_window("main")
        .ok_or_else(|| AppError::NotFound("Main window".into()))?;

    let webview_builder = WebviewBuilder::new(label, WebviewUrl::External(url));
    window.add_child(
        webview_builder,
        LogicalPosition::new(bounds.x, bounds.y),
        LogicalSize::new(bounds.width.max(50.0), bounds.height.max(50.0)),
    )?;

    Ok(url_str)
}

pub fn set_bounds(app: &AppHandle, tab_id: &str, bounds: BrowserBounds) -> AppResult<()> {
    let label = sanitize_label(tab_id);
    if let Some(wv) = app.get_webview(&label) {
        wv.set_position(LogicalPosition::new(bounds.x, bounds.y))?;
        wv.set_size(LogicalSize::new(bounds.width.max(10.0), bounds.height.max(10.0)))?;
    }
    Ok(())
}

pub fn set_visible(app: &AppHandle, tab_id: &str, visible: bool) -> AppResult<()> {
    let label = sanitize_label(tab_id);
    if let Some(wv) = app.get_webview(&label) {
        if visible {
            wv.show()?;
        } else {
            wv.hide()?;
        }
    }
    Ok(())
}

pub fn set_zoom(app: &AppHandle, tab_id: &str, scale_factor: f64) -> AppResult<()> {
    let label = sanitize_label(tab_id);
    if let Some(wv) = app.get_webview(&label) {
        wv.set_zoom(scale_factor.clamp(0.25, 4.0))?;
    }
    Ok(())
}

pub fn hide_all(app: &AppHandle) {
    for (label, wv) in app.webviews() {
        if label.starts_with("browser-") {
            let _ = wv.hide();
        }
    }
}

pub fn navigate(app: &AppHandle, tab_id: &str, url_raw: &str) -> AppResult<String> {
    let label = sanitize_label(tab_id);
    let url = normalize_url(url_raw)?;
    let url_str = url.to_string();
    if let Some(wv) = app.get_webview(&label) {
        wv.navigate(url)?;
    }
    Ok(url_str)
}

pub fn eval_history(app: &AppHandle, tab_id: &str, action: &str) -> AppResult<()> {
    let label = sanitize_label(tab_id);
    if let Some(wv) = app.get_webview(&label) {
        let js = match action {
            "back" => "history.back()",
            "forward" => "history.forward()",
            "reload" => "location.reload()",
            "stop" => "window.stop()",
            _ => return Err(AppError::InvalidInput("Unknown browser action".into())),
        };
        wv.eval(js)?;
    }
    Ok(())
}

pub fn close(app: &AppHandle, tab_id: &str) -> AppResult<()> {
    let label = sanitize_label(tab_id);
    if let Some(wv) = app.get_webview(&label) {
        wv.close()?;
    }
    Ok(())
}

pub fn close_all(app: &AppHandle) {
    for (label, wv) in app.webviews() {
        if label.starts_with("browser-") {
            let _ = wv.close();
        }
    }
}
