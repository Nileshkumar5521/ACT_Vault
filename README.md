# ACT Vault

A lightweight, Windows-first desktop application inspired by MobaXterm, built with **Tauri v2**, **Rust**, **React + TypeScript**, **Tailwind CSS**, and **xterm.js**.

## Portable Desktop Build (Ready to Run & Transfer)

- **`release/ACT_Vault_Portable/ACT Vault.exe`**
- **`release/ACT_Vault_Portable/portable.flag`** (keeps your encrypted `data/vault.db` right beside `ACT Vault.exe`)

### Run on this laptop
Double-click `release/ACT_Vault_Portable/ACT Vault.exe`. On first run, create your local master password (minimum 8 characters).

### Transfer to another Windows laptop
1. Copy the entire **`release/ACT_Vault_Portable/`** folder to any Windows 10/11 (64-bit) laptop (no Node.js, Rust, Git, or Visual Studio Build Tools needed).
2. Keeping `portable.flag` stores `data/vault.db` beside the executable so your encrypted sessions, keys, bookmarks, macros, and known hosts move with the folder. Delete `portable.flag` to store the vault in `%APPDATA%\com.actvault.desktop\vault.db` instead.
3. Ensure **Microsoft Edge WebView2 Runtime** is installed (pre-installed on Windows 11 and most updated Windows 10 PCs).
4. If Windows SmartScreen warns on an unsigned build, click **More info → Run anyway**.

## Features Included

- **Encrypted Vault & Auth:** KEK/DEK key wrapping (`Argon2id` + `AES-256-GCM` per row in bundled SQLite), `AuthProvider` trait (`LocalAuthProvider` active + `LdapAuthProvider` placeholder & config UI), auto-lock inactivity timer, encrypted backup export, and portable mode.
- **Native SSH (`russh`) + SFTP (`russh-sftp`) + Host Key TOFU:** Connects natively with saved password or encrypted PEM private key, verifies host keys against SQLite `known_hosts` (view/remove in Settings), and automatically falls back to system OpenSSH (`ssh.exe`) when no credentials are saved.
- **Session-Synced File Explorer Sidebar:** Automatically displays files for whichever session is currently active — **SFTP** for native SSH tabs, **FTP** for FTP tabs, and **Local Files** for local shell tabs — with path bar, upload, download, new folder, rename, delete, `chmod` (SFTP), and **inline text viewer/editor modal** (up to 2 MB).
- **FTP & TFTP (Client + Built-in Local Servers):**
  - **FTP Client Tab:** Passive-mode GUI browser (`PASV`, `LIST`, `RETR`, `STOR`, `MKD`, `DELE`, `RMD`, `RNFR`/`RNTO`) with inline file editing.
  - **Built-in FTP Server:** Start/stop local TCP FTP server with selectable root folder, port, optional username/password auth, read/write toggle, path traversal guard, and live log.
  - **TFTP Client & Server (UDP RFC 1350):** Quick `GET`/`PUT` client plus built-in local TFTP server (UDP port 69 or custom port) with root folder picker, read/write toggle, and live transfer log.
- **Local Shells, Telnet & Serial COM:** Auto-detected PowerShell 5.1/7, CMD, Git Bash, WSL distros; async TCP Telnet client with IAC negotiation; auto-discovered COM/TTY Serial console (`serialport`) with configurable baud rate, data/stop bits, parity, and flow control.
- **Managed SSH Tunnels:** Save `-L` (local), `-R` (remote), and `-D` (SOCKS5 dynamic) tunnel profiles; start/stop live managed tunnels directly over `russh` with status badges and active connection counts (or open an OpenSSH tunnel tab).
- **RDP & Embedded VNC:** Windows `mstsc.exe` launcher with tracked ephemeral `cmdkey.exe` cleanup (timeout, exit, startup), plus pure-Rust **VNC (RFB 3.3/3.8)** HTML5 `<canvas>` viewer (NoAuth & DES auth, mouse + keyboard forwarding).
- **Multi-Execution, Macros & Transcripts:** Broadcast commands to checked terminal tabs; record live sessions into encrypted macros; step editor (`send`, `wait_ms`, `wait_for_text` expect matching with timeout, `Mask` flag); replay speed (`0.5×–4×`) and loop count; per-tab `.cast` (asciicast v2) / `.log` transcript recording toggle.
- **Isolated Built-in Browser & Bookmarks:** Real native Tauri v2 child **WebView2** tabs strictly isolated via `"webviews": ["main"]` capabilities, with bookmarks manager and open-in-external-browser fallback for self-signed TLS certs.
- **Network Tools Suite:** Ping (with latency chart), Traceroute, DNS lookup, async TCP Port Scanner (with banner peek), HTTP/HTTPS inspector, Subnet/CIDR calculator, Wake-on-LAN, and local NIC viewer.

## Build & Test Commands

```powershell
# Frontend type-check & build
npm run build

# Rust unit tests
$env:AWS_LC_SYS_PREBUILT_NASM = "1"
cargo test --manifest-path src-tauri\Cargo.toml --lib

# Release executable (standalone portable binary)
$env:AWS_LC_SYS_PREBUILT_NASM = "1"
npm run tauri build -- --no-bundle

# Optional NSIS / MSI installers
npx tauri bundle --bundles nsis,msi
```
