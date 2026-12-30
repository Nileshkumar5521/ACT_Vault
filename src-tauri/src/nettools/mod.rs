use std::net::ToSocketAddrs;
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::process::Command;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};
use tokio::sync::Semaphore;
use std::sync::Arc;

use crate::error::{AppError, AppResult};
use crate::vault::models::{DnsLookupResult, HttpCheckResult, PingLine, PortScanResult};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn validate_target_host(host: &str) -> AppResult<String> {
    let trimmed = host.trim();
    if trimmed.is_empty() || trimmed.len() > 253 {
        return Err(AppError::InvalidInput("Invalid hostname or IP".into()));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':' | '_'))
    {
        return Err(AppError::InvalidInput(
            "Host contains disallowed characters".into(),
        ));
    }
    Ok(trimmed.to_string())
}

pub async fn run_ping(host: String, count: u32) -> AppResult<Vec<PingLine>> {
    let host = validate_target_host(&host)?;
    let count = count.clamp(1, 20);

    tokio::task::spawn_blocking(move || {
        let mut cmd = Command::new("ping");
        #[cfg(windows)]
        {
            cmd.args(["-n", &count.to_string(), &host]);
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        #[cfg(not(windows))]
        {
            cmd.args(["-c", &count.to_string(), &host]);
        }
        let out = cmd.output()?;
        let text = String::from_utf8_lossy(&out.stdout);
        let mut lines = Vec::new();
        let mut seq = 0u32;
        for raw in text.lines() {
            let line = raw.trim();
            if line.is_empty() {
                continue;
            }
            let latency_ms = parse_ping_latency(line);
            let ok = latency_ms.is_some();
            if ok || line.contains("Request timed out") || line.contains("unreachable") {
                seq += 1;
            }
            lines.push(PingLine {
                seq,
                line: line.to_string(),
                latency_ms,
                ok,
            });
        }
        Ok(lines)
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?
}

fn parse_ping_latency(line: &str) -> Option<f64> {
    let lower = line.to_ascii_lowercase();
    for marker in ["time=", "time<"] {
        if let Some(idx) = lower.find(marker) {
            let rest = &lower[idx + marker.len()..];
            let num: String = rest
                .chars()
                .take_while(|c| c.is_ascii_digit() || *c == '.')
                .collect();
            if let Ok(v) = num.parse::<f64>() {
                return Some(v);
            }
        }
    }
    None
}

pub async fn run_traceroute(host: String) -> AppResult<String> {
    let host = validate_target_host(&host)?;
    tokio::task::spawn_blocking(move || {
        #[cfg(windows)]
        let mut cmd = {
            let mut c = Command::new("tracert");
            c.args(["-d", "-h", "20", "-w", "1000", &host]);
            c.creation_flags(CREATE_NO_WINDOW);
            c
        };
        #[cfg(not(windows))]
        let mut cmd = {
            let mut c = Command::new("traceroute");
            c.args(["-n", "-m", "20", &host]);
            c
        };
        let out = cmd.output()?;
        let stdout = String::from_utf8_lossy(&out.stdout);
        let stderr = String::from_utf8_lossy(&out.stderr);
        if stdout.trim().is_empty() && !stderr.trim().is_empty() {
            Ok(stderr.to_string())
        } else {
            Ok(stdout.to_string())
        }
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?
}

pub async fn run_dns_lookup(host: String, record_type: String) -> AppResult<DnsLookupResult> {
    let host = validate_target_host(&host)?;
    let rtype = match record_type.trim().to_ascii_uppercase().as_str() {
        "A" | "AAAA" | "MX" | "TXT" | "CNAME" | "NS" | "SRV" | "PTR" | "SOA" | "ANY" => {
            record_type.trim().to_ascii_uppercase()
        }
        _ => "A".to_string(),
    };
    let rt_clone = rtype.clone();
    let host_clone = host.clone();

    let raw_output = tokio::task::spawn_blocking(move || {
        let mut cmd = Command::new("nslookup");
        cmd.args([format!("-type={rt_clone}"), host_clone]);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let out = cmd.output()?;
        let mut combined = String::from_utf8_lossy(&out.stdout).to_string();
        let err = String::from_utf8_lossy(&out.stderr);
        if !err.trim().is_empty() {
            combined.push('\n');
            combined.push_str(&err);
        }
        Ok::<String, std::io::Error>(combined)
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))??;

    Ok(DnsLookupResult {
        host,
        record_type: rtype,
        raw_output,
    })
}

pub async fn scan_ports(
    host: String,
    ports: Vec<u16>,
    timeout_ms: u64,
) -> AppResult<Vec<PortScanResult>> {
    let host = validate_target_host(&host)?;
    let timeout = Duration::from_millis(timeout_ms.clamp(100, 5000));
    let ports: Vec<u16> = ports.into_iter().take(256).collect();
    if ports.is_empty() {
        return Ok(vec![]);
    }

    let ip = tokio::task::spawn_blocking({
        let h = host.clone();
        move || format!("{h}:0").to_socket_addrs().ok().and_then(|mut it| it.next()).map(|a| a.ip())
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?
    .ok_or_else(|| AppError::InvalidInput(format!("Could not resolve host: {host}")))?;

    let sem = Arc::new(Semaphore::new(64));
    let mut handles = Vec::with_capacity(ports.len());

    for port in ports {
        let permit = sem.clone();
        handles.push(tokio::spawn(async move {
            let _guard = permit.acquire().await.ok();
            let start = Instant::now();
            let addr = std::net::SocketAddr::new(ip, port);
            match tokio::time::timeout(timeout, TcpStream::connect(addr)).await {
                Ok(Ok(mut stream)) => {
                    let latency_ms = start.elapsed().as_millis() as u64;
                    let mut buf = [0u8; 128];
                    let banner = tokio::time::timeout(Duration::from_millis(250), stream.read(&mut buf))
                        .await
                        .ok()
                        .and_then(|r| r.ok())
                        .filter(|n| *n > 0)
                        .map(|n| String::from_utf8_lossy(&buf[..n]).trim().to_string());
                    PortScanResult {
                        port,
                        open: true,
                        latency_ms,
                        banner,
                    }
                }
                _ => PortScanResult {
                    port,
                    open: false,
                    latency_ms: start.elapsed().as_millis() as u64,
                    banner: None,
                },
            }
        }));
    }

    let mut results = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(r) = h.await {
            results.push(r);
        }
    }
    results.sort_by_key(|r| r.port);
    Ok(results)
}

pub async fn http_check(url_raw: String) -> AppResult<HttpCheckResult> {
    let parsed = url::Url::parse(url_raw.trim())
        .map_err(|e| AppError::InvalidInput(format!("Invalid URL: {e}")))?;
    let scheme = parsed.scheme();
    if scheme != "http" && scheme != "https" {
        return Err(AppError::InvalidInput("Only http:// and https:// URLs are supported".into()));
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| AppError::InvalidInput("Missing host".into()))?
        .to_string();
    let port = parsed.port_or_known_default().unwrap_or(80);

    let start = Instant::now();
    if scheme == "https" {
        // Use system PowerShell/curl safely without disabling TLS silently
        let url_clone = parsed.to_string();
        let output = tokio::task::spawn_blocking(move || {
            let mut cmd = Command::new("curl.exe");
            cmd.args(["-sS", "-i", "-L", "--max-time", "8", &url_clone]);
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);
            cmd.output()
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
        let latency_ms = start.elapsed().as_millis() as u64;
        let text = String::from_utf8_lossy(&output.stdout);
        let err = String::from_utf8_lossy(&output.stderr);
        if text.trim().is_empty() && !err.trim().is_empty() {
            return Err(AppError::Session(err.trim().to_string()));
        }
        return Ok(parse_raw_http_response(parsed.to_string(), &text, latency_ms));
    }

    let path = if let Some(q) = parsed.query() {
        format!("{}?{q}", parsed.path())
    } else {
        parsed.path().to_string()
    };
    let req_path = if path.is_empty() { "/" } else { &path };
    let mut stream = tokio::time::timeout(
        Duration::from_secs(6),
        TcpStream::connect(format!("{host}:{port}")),
    )
    .await
    .map_err(|_| AppError::Session("HTTP connection timed out".into()))??;

    let req = format!(
        "GET {req_path} HTTP/1.1\r\nHost: {host}\r\nUser-Agent: ACT-Vault/0.1\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(req.as_bytes()).await?;
    let mut buf = vec![0u8; 16384];
    let n = tokio::time::timeout(Duration::from_secs(6), stream.read(&mut buf))
        .await
        .map_err(|_| AppError::Session("HTTP read timed out".into()))??;
    let latency_ms = start.elapsed().as_millis() as u64;
    let raw = String::from_utf8_lossy(&buf[..n]);
    Ok(parse_raw_http_response(parsed.to_string(), &raw, latency_ms))
}

fn parse_raw_http_response(url: String, raw: &str, latency_ms: u64) -> HttpCheckResult {
    let (head, body) = raw
        .split_once("\r\n\r\n")
        .or_else(|| raw.split_once("\n\n"))
        .unwrap_or((raw, ""));
    let mut lines = head.lines();
    let status = lines.next().unwrap_or("Unknown").trim().to_string();
    let headers = lines
        .filter_map(|l| l.split_once(':'))
        .map(|(k, v)| (k.trim().to_string(), v.trim().to_string()))
        .collect();
    let body_preview = body.chars().take(1200).collect();
    HttpCheckResult {
        url,
        status,
        latency_ms,
        headers,
        body_preview,
    }
}

pub async fn send_wol(mac: String, broadcast: String, port: u16) -> AppResult<String> {
    let hex: String = mac.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    if hex.len() != 12 {
        return Err(AppError::InvalidInput(
            "MAC address must contain 12 hex digits (e.g. AA:BB:CC:DD:EE:FF)".into(),
        ));
    }
    let mut mac_bytes = [0u8; 6];
    for i in 0..6 {
        mac_bytes[i] = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16)
            .map_err(|_| AppError::InvalidInput("Invalid MAC hex byte".into()))?;
    }
    let mut packet = Vec::with_capacity(102);
    packet.extend_from_slice(&[0xFF; 6]);
    for _ in 0..16 {
        packet.extend_from_slice(&mac_bytes);
    }

    let socket = UdpSocket::bind("0.0.0.0:0").await?;
    socket.set_broadcast(true)?;
    let target = format!("{}:{port}", if broadcast.trim().is_empty() { "255.255.255.255" } else { broadcast.trim() });
    socket.send_to(&packet, &target).await?;
    Ok(format!("Sent Wake-on-LAN magic packet for {mac} to {target}"))
}
