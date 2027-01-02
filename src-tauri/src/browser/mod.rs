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
/// Uses a persistent data directory so cookies and site sessions persist like a normal browser.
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
        existing.show()?;
        return Ok(url_str);
    }

    let window = app
        .get_window("main")
        .ok_or_else(|| AppError::NotFound("Main window".into()))?;

    let profile_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("./data"))
        .join("browser_profile");
    let _ = std::fs::create_dir_all(&profile_dir);

    let webview_builder = WebviewBuilder::new(label, WebviewUrl::External(url))
        .data_directory(profile_dir);
    window.add_child(
        webview_builder,
        LogicalPosition::new(bounds.x, bounds.y),
        LogicalSize::new(bounds.width.max(50.0), bounds.height.max(50.0)),
    )?;

    Ok(url_str)
}

pub fn get_url(app: &AppHandle, tab_id: &str) -> AppResult<Option<String>> {
    let label = sanitize_label(tab_id);
    if let Some(wv) = app.get_webview(&label) {
        return Ok(wv.url().ok().map(|u| u.to_string()));
    }
    Ok(None)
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

/// Safely autofill username & password inputs inside an isolated child WebView2.
/// Values are JSON-serialized (never interpolated raw) to prevent JS injection.
pub fn autofill_login(
    app: &AppHandle,
    tab_id: &str,
    username: &str,
    password: &str,
) -> AppResult<()> {
    let label = sanitize_label(tab_id);
    let wv = app
        .get_webview(&label)
        .ok_or_else(|| AppError::NotFound("Browser tab webview".into()))?;
    let user_js = serde_json::to_string(username)?;
    let pass_js = serde_json::to_string(password)?;
    let script = format!(
        r#"(function() {{
          function setVal(el, val) {{
            if (!el) return false;
            var proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
            var desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && desc.set) desc.set.call(el, val);
            else el.value = val;
            el.dispatchEvent(new Event('input', {{ bubbles: true }}));
            el.dispatchEvent(new Event('change', {{ bubbles: true }}));
            return true;
          }}
          function isVisible(el) {{
            if (!el || el.disabled || el.readOnly) return false;
            var r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          }}
          var allPws = Array.prototype.slice.call(document.querySelectorAll('input[type="password"]'));
          var pw = allPws.find(isVisible) || allPws[0] || null;
          var user = null;
          var allInputs = Array.prototype.slice.call(document.querySelectorAll(
            'input[type="email"], input[type="text"], input[type="tel"], input:not([type])'
          ));
          if (pw && pw.form) {{
            var formInputs = Array.prototype.slice.call(pw.form.querySelectorAll(
              'input[type="email"], input[type="text"], input[type="tel"], input:not([type])'
            ));
            user = formInputs.find(isVisible) || null;
          }}
          if (!user && pw) {{
            var pwIdx = Array.prototype.indexOf.call(document.querySelectorAll('input'), pw);
            var inputsAll = Array.prototype.slice.call(document.querySelectorAll('input'));
            for (var j = pwIdx - 1; j >= 0; j--) {{
              var cand = inputsAll[j];
              var t = (cand.type || 'text').toLowerCase();
              if ((t === 'text' || t === 'email' || t === 'tel') && isVisible(cand)) {{
                user = cand;
                break;
              }}
            }}
          }}
          if (!user) {{
            user = allInputs.find(function(el) {{
              var hint = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '') + ' ' + (el.autocomplete || '')).toLowerCase();
              return isVisible(el) && /(user|email|login|account|id)/.test(hint);
            }}) || allInputs.find(isVisible) || null;
          }}
          var filledUser = setVal(user, {user_js});
          var filledPw = setVal(pw, {pass_js});
          if (filledPw && pw) pw.focus();
          else if (filledUser && user) user.focus();
        }})();"#
    );
    wv.eval(&script)?;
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
