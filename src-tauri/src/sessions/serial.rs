use std::io::{Read, Write};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serialport::{DataBits, FlowControl, Parity, SerialPortType, StopBits};
use tauri::ipc::Channel;
use tokio::sync::{mpsc, oneshot};

use crate::error::{AppError, AppResult};
use crate::sessions::pty::{SessionManager, StreamHandle};

#[derive(Debug, Clone, Serialize)]
pub struct SerialPortInfo {
    pub name: String,
    pub description: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SerialConfig {
    pub port_name: String,
    pub baud_rate: u32,
    pub data_bits: u8,
    pub stop_bits: u8,
    pub parity: String,
    pub flow_control: String,
}

pub fn list_serial_ports() -> AppResult<Vec<SerialPortInfo>> {
    let ports = serialport::available_ports()
        .map_err(|e| AppError::Session(format!("Failed to enumerate serial ports: {e}")))?;
    Ok(ports
        .into_iter()
        .map(|p| {
            let description = match p.port_type {
                SerialPortType::UsbPort(u) => format!(
                    "USB {}{}",
                    u.manufacturer.unwrap_or_default(),
                    u.product.map(|s| format!(" {s}")).unwrap_or_default()
                )
                .trim()
                .to_string(),
                SerialPortType::BluetoothPort => "Bluetooth Serial".into(),
                SerialPortType::PciPort => "PCI Serial".into(),
                SerialPortType::Unknown => "Serial Port".into(),
            };
            SerialPortInfo {
                name: p.port_name,
                description: if description.is_empty() {
                    "Serial Port".into()
                } else {
                    description
                },
            }
        })
        .collect())
}

pub fn spawn_serial(
    mgr: Arc<SessionManager>,
    tab_id: String,
    cfg: SerialConfig,
    on_data: Channel<String>,
) -> AppResult<()> {
    let data_bits = match cfg.data_bits {
        5 => DataBits::Five,
        6 => DataBits::Six,
        7 => DataBits::Seven,
        _ => DataBits::Eight,
    };
    let stop_bits = match cfg.stop_bits {
        2 => StopBits::Two,
        _ => StopBits::One,
    };
    let parity = match cfg.parity.to_ascii_lowercase().as_str() {
        "odd" => Parity::Odd,
        "even" => Parity::Even,
        _ => Parity::None,
    };
    let flow = match cfg.flow_control.to_ascii_lowercase().as_str() {
        "software" | "xonxoff" => FlowControl::Software,
        "hardware" | "rtscts" => FlowControl::Hardware,
        _ => FlowControl::None,
    };

    let mut port = serialport::new(&cfg.port_name, cfg.baud_rate)
        .data_bits(data_bits)
        .stop_bits(stop_bits)
        .parity(parity)
        .flow_control(flow)
        .timeout(Duration::from_millis(80))
        .open()
        .map_err(|e| AppError::Session(format!("Failed to open {}: {e}", cfg.port_name)))?;

    let mut reader = port
        .try_clone()
        .map_err(|e| AppError::Session(format!("Failed to clone serial port: {e}")))?;

    let (tx, mut rx) = mpsc::channel::<Vec<u8>>(128);
    let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();

    mgr.insert(tab_id.clone(), Box::new(StreamHandle::new(tx, cancel_tx, "Serial")));
    let _ = on_data.send(format!(
        "\x1b[36mConnected to {} ({} baud)\x1b[0m\r\n",
        cfg.port_name, cfg.baud_rate
    ));

    // Writer task
    std::thread::spawn(move || {
        loop {
            if cancel_rx.try_recv().is_ok() {
                break;
            }
            match rx.try_recv() {
                Ok(bytes) => {
                    if port.write_all(&bytes).is_err() {
                        break;
                    }
                    let _ = port.flush();
                }
                Err(mpsc::error::TryRecvError::Empty) => {
                    std::thread::sleep(Duration::from_millis(10));
                }
                Err(mpsc::error::TryRecvError::Disconnected) => break,
            }
        }
    });

    // Reader task
    std::thread::spawn(move || {
        let mut buf = [0u8; 1024];
        loop {
            match reader.read(&mut buf) {
                Ok(0) => {}
                Ok(n) => {
                    let chunk = String::from_utf8_lossy(&buf[..n]).into_owned();
                    mgr.push_output(&tab_id, &chunk);
                    if on_data.send(chunk).is_err() {
                        break;
                    }
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(_) => break,
            }
        }
        let _ = on_data.send("\r\n\x1b[90m[Serial port closed]\x1b[0m\r\n".into());
        mgr.close(&tab_id);
    });

    Ok(())
}
