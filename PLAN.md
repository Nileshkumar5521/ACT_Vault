# ACT Vault — Architecture & Implementation Plan

A modern, lightweight, Windows-first desktop application (portable to Linux/macOS) inspired by MobaXterm, built with **Tauri v2**, **Rust**, **React + TypeScript**, and **xterm.js**.

---

## 1. System Architecture

```mermaid
flowchart LR
    subgraph UI["Frontend (WebView2 — React + TypeScript)"]
        Login["Login / Vault Unlock"]
        Sidebar["Session Tree, Bookmarks & SFTP"]
        Tabs["Multi-Tab Workspace (xterm.js, Browser, VNC/RDP)"]
        Tools["Network Tools, Tunnels & Macros/Snippets"]
        MultiExec["Multi-Execution & Macro Recorder Bar"]
    end

    subgraph IPC["Tauri v2 IPC Layer"]
        Cmd["Async Commands (invoke)"]
        Chan["ipc::Channel (Low-Latency Streams)"]
    end

    subgraph Core["Rust Backend (Tokio Async Runtime)"]
        Auth["AuthService (AuthProvider Trait)"]
        Vault["Encrypted Vault (SQLite + AES-256-GCM + Argon2id)"]
        PTY["Local PTY (portable-pty)"]
        SSH["SSH & Tunnels (russh)"]
        SFTP["SFTP Client (russh-sftp)"]
        Macros["Macro Engine & Session Recorder"]
        Browser["Child WebView2 Manager (Isolated)"]
        Other["Telnet / Serial / RDP / VNC"]
        Net["Network Tools (ping, trace, DNS, scan, CIDR, WoL)"]
    end

    UI --> Cmd
    Chan --> UI
    Cmd --> Auth
    Cmd --> Vault
    Cmd --> PTY
    Cmd --> SSH
    Cmd --> SFTP
    Cmd --> Macros
    Cmd --> Browser
    Cmd --> Other
    Cmd --> Net
    PTY --> Chan
    SSH --> Chan
    Macros --> Chan
    Other --> Chan
    Net --> Chan
```

**Why this design?**
- **Tauri v2 `ipc::Channel` streaming** avoids JSON event broadcast overhead, keeping high-throughput terminal output and SFTP progress responsive.
- **Pure-async Rust core (`tokio`)** ensures networking, scanning, and file transfers never block the UI thread.
- **Cross-platform boundary**: OS-specific logic (Windows `mstsc.exe` / PowerShell / WSL detection / ICMP fallback) lives behind small adapters inside `src-tauri/src/platform/`.

---

## 2. Authentication & Encrypted Vault (Local Now → LDAP Later)

### Pluggable `AuthProvider` Trait
```rust
#[async_trait]
pub trait AuthProvider: Send + Sync {
    fn mode(&self) -> AuthMode; // Local | Ldap
    async fn is_initialized(&self) -> Result<bool, AuthError>;
    async fn initialize_local(&self, master_password: SecretString) -> Result<AuthSession, AuthError>;
    async fn authenticate(&self, credentials: Credentials) -> Result<AuthSession, AuthError>;
    async fn change_password(&self, current: SecretString, next: SecretString) -> Result<(), AuthError>;
    async fn lock(&self) -> Result<(), AuthError>;
}
```

| Mode | Status | How It Works |
| :--- | :--- | :--- |
| **`LocalAuthProvider`** | **v1 (Active)** | Single master password verified via **Argon2id**. Uses a **KEK/DEK split**: setup generates a random 256-bit **DEK** (Data Encryption Key) and wraps it with an Argon2id-derived **KEK** (Key Encryption Key) stored in SQLite (`rusqlite`). The unwrapped DEK stays only in memory with `zeroize::ZeroizeOnDrop` and encrypts session passwords, SSH private keys, passphrases, and tunnel secrets using **AES-256-GCM** with unique random nonces per row. Changing the master password only re-wraps the DEK (no full DB re-encryption). Auto-lock timeout wipes keys from memory. |
| **`LdapAuthProvider`** | **Future Slot (Stub + Config UI)** | Uses `ldap3` over **LDAPS (636)** or **StartTLS (389)** to bind and verify user credentials, fetch group memberships (`memberOf`) for future RBAC, and unwrap an additional **DEK slot** after successful directory auth. |

**Security defaults**
- Zero plaintext secrets in SQLite, logs, or frontend `localStorage`.
- Vault key never leaves the Rust backend.
- **Child browser webview isolation**: External websites opened in the built-in browser run in separate labeled Tauri v2 child webviews (`browser-*`). `capabilities/default.json` scopes IPC access strictly via `"webviews": ["main"]` (NOT `"windows": ["main"]`, which would also match child webviews) so remote websites cannot invoke vault, SSH, SFTP, or filesystem commands.
- Frontend receives masked secret metadata (`hasPassword: true`, `keyFingerprint`) unless explicitly viewing/copying a secret after re-authentication.
- Automatic clipboard clear timer stores a hash of the copied secret and clears only if clipboard content still matches.
- Macro recorder tracks echo-off / password-like prompts (plus explicit pause) so raw passwords are not saved into macros or `.log`/`.cast` transcripts; transcripts are opt-in with a clear warning.

---

## 3. Feature & Crate Matrix

| Module | Capabilities | Backend Tech / Crates | Frontend Component |
| :--- | :--- | :--- | :--- |
| **SSH Terminal** | Password, private key (Ed25519/RSA/ECDSA), keyboard-interactive, ProxyJump bastion, host key TOFU verification (`known_hosts`), resize, themes, search | `russh` (`aws-lc-rs` with `prebuilt-nasm` / `AWS_LC_SYS_PREBUILT_NASM=1`), `tokio` | `xterm.js` + `@xterm/addon-fit`, `@xterm/addon-search`, `@xterm/addon-web-links` |
| **Local Shells** | Auto-detect PowerShell 5.1/7, CMD, WSL distros, Git Bash (and Bash/Zsh on Linux/macOS) | `portable-pty` | `xterm.js` |
| **SFTP Sidebar** | Follow active SSH session, browse, upload/download with progress, drag & drop, rename, delete, mkdir, chmod, inline text file viewer/editor | `russh-sftp` | File tree/table + CodeMirror/Monaco lite modal |
| **Session Manager & Vault** | Folders, tags, favorites, quick-connect bar, color labels, import/export encrypted backup, reusable credential profiles | `rusqlite` (bundled), `aes-gcm`, `argon2`, `zeroize` | Sidebar tree + Session/Credential modal |
| **SSH Tunnels** | Local (`-L`), Remote (`-R`), Dynamic SOCKS5 (`-D`), start/stop toggle, live status & error view | `russh` direct/forwarded TCP + Tokio SOCKS5 handler | Dedicated Tunnels tab/panel |
| **Multi-Execution & Snippets** | Broadcast keystrokes/commands to checked terminal tabs simultaneously; searchable command snippets with `{{host}}`/`{{user}}` variables | Frontend multiplexer + Rust session writer fan-out | Bottom broadcast bar + Snippets drawer |
| **Macros & Process Recording** | Record live terminal workflows (keystrokes, commands, timings) into reusable macros; pause/resume recording; mask sensitive lines (e.g., passwords) & inject vault variables (`{{password}}`); edit steps (`send`, `wait_ms`, `wait_for_text` expect prompt); replay in active or multiple tabs with speed/loop controls; optional session transcript logging (`.log` / asciicast `.cast` v2) | Rust `MacroRecorder` & `MacroPlayer` state machine + encrypted SQLite macro storage | Record/Stop toolbar indicator + Macro Editor & Library panel |
| **Built-in Browser & Bookmarks** | Real embedded browser tabs using native Tauri v2 child **WebView2** (no `<iframe>` blocking on `X-Frame-Options` sites); back/forward/reload/stop/URL bar/zoom/open-externally; bookmarks manager in encrypted SQLite (folders, tags, search, pin/favorites, browsing history, link bookmarks directly to SSH sessions for device GUIs like firewalls/Proxmox/iDRAC/Grafana); isolated IPC security boundary (`"webviews": ["main"]`); overlay-aware child webview hiding/clipping for modals/dropdowns; self-signed TLS certs rely on OS trust store + open-externally fallback in v1 (optional Windows `ServerCertificateErrorDetected` COM hook deferred) | Tauri v2 (`unstable` feature) `window.add_child` Webview manager (`browser-*` labels, `async` commands only on Windows) + `rusqlite` bookmarks/history tables | Browser tab chrome (toolbar + bookmark bar) synced to child WebView2 bounds + Bookmarks sidebar tab |
| **Telnet & Serial** | Telnet TCP client with IAC negotiation; COM/TTY serial discovery, baud rate, data/stop bits, parity, flow control | `tokio::net::TcpStream` + IAC parser; `serialport` | `xterm.js` |
| **RDP & VNC** | **Phase 1:** RDP launcher using Windows `mstsc.exe` + ephemeral Credential Manager entry (cleaned up on exit *and* stale entries purged on next startup), plus embedded VNC client streaming frames to canvas.<br>**Phase 2:** Embedded pure-Rust RDP via **IronRDP** canvas. | Windows `cmdkey`/`mstsc` wrapper (Phase 1); RFB client / `ironrdp` (Phase 2) | Launch view / HTML5 `<canvas>` |
| **Networking Tools** | Ping (continuous chart), Traceroute, DNS lookup (`A`/`AAAA`/`MX`/`TXT`/`CNAME`/`NS`/`SRV`/`PTR`), async TCP Port Scanner (rate-limited), HTTP/TLS cert checker, Subnet/CIDR calculator, Wake-on-LAN, local NICs & ARP viewer | `hickory-resolver`, `tokio::net`, `rustls`/`x509-parser`, OS ICMP/tracert adapter (cleanly parsed) + pure-TS CIDR math | Tabbed Network Tools workbench |

---

## 4. Proposed Repository Structure

```text
ACT_vault/
├── package.json
├── index.html
├── vite.config.ts
├── tsconfig.json
├── src/                         # React + TypeScript + Tailwind UI
│   ├── main.tsx
│   ├── App.tsx
│   ├── lib/
│   │   ├── ipc.ts               # Typed Tauri invoke & Channel wrappers
│   │   └── cidr.ts              # Pure client-side Subnet/CIDR utilities
│   ├── stores/                  # Zustand state (auth, sessions, tabs, multi-exec)
│   ├── components/
│   │   ├── layout/              # Titlebar, Sidebar, StatusBar, SplitPane
│   │   ├── auth/                # First-run Vault Setup, Unlock, Auth Mode settings (Local/LDAP stub)
│   │   ├── terminal/            # XtermView, TabBar, MultiExecBar, SnippetsDrawer
│   │   ├── macros/              # MacroRecorderBar, MacroLibrary, MacroStepEditor
│   │   ├── browser/             # BrowserTabChrome, BookmarksSidebar, BookmarkModal
│   │   ├── sftp/                # SftpBrowser, TransferQueue, InlineEditor
│   │   ├── sessions/            # SessionTree, SessionFormModal, CredentialVault
│   │   ├── tunnels/             # TunnelManager
│   │   ├── remote/              # RdpPanel, VncCanvas, SerialConfigModal
│   │   └── nettools/            # Ping, Traceroute, Dns, PortScanner, HttpTls, Subnet, Wol
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/default.json
    └── src/
        ├── main.rs
        ├── lib.rs               # Tauri builder, managed AppState, command registry
        ├── error.rs             # Unified serializable error type
        ├── auth/                # mod.rs (AuthProvider trait), local.rs, ldap_stub.rs
        ├── vault/               # db.rs (SQLite migrations), crypto.rs (Argon2id + AES-256-GCM), models.rs
        ├── sessions/            # pty.rs, ssh.rs, sftp.rs, tunnels.rs, telnet.rs, serial.rs
        ├── macros/              # recorder.rs, player.rs, transcript.rs
        ├── browser/             # webview_manager.rs, bookmarks.rs
        ├── remote/              # rdp.rs, vnc.rs
        ├── nettools/            # ping.rs, traceroute.rs, dns.rs, portscan.rs, http_tls.rs, wol.rs, interfaces.rs
        └── platform/            # windows.rs, unix.rs (shell discovery, mstsc wrapper, etc.)
```

---

## 5. Phased Implementation Roadmap

1. **Phase 0 — Prerequisites & Scaffolding**
   - Install Node.js LTS, Rust (`rustup`), MSVC C++ Build Tools + Windows SDK (Git already installed).
   - Scaffold Tauri v2 + React + TypeScript + Tailwind + Zustand + Lucide icons.
2. **Phase 1 — Vault & Auth Foundation**
   - `AuthProvider` trait (`LocalAuthProvider` active + `LdapAuthProvider` interface & config UI placeholder).
   - Versioned SQLite migrations (including foundation tables for `bookmarks`, `macros`, and `tunnels`), **KEK/DEK** key wrapping (Argon2id KEK + AES-256-GCM wrapped 256-bit DEK), First-Run Setup / Lock / Unlock UI, auto-lock timer.
   - Supporting crates: `secrecy`, `async-trait`, `thiserror`, `serde`/`serde_json`, `uuid`, `chrono`, `rand`, `tracing`, plus Tauri plugins (`dialog`, `fs`, `clipboard-manager`).
3. **Phase 2 — Core Terminal, Multi-Exec & Macros**
   - Multi-tab workspace, split panes, local PTY (PowerShell / CMD / WSL).
   - SSH client (`russh`) with password/key auth, host key verification prompt, session manager tree & saved credentials.
   - Multi-execution broadcast bar, command snippets, **Macro Recorder & Player** (record/edit/mask/expect/replay), and optional session transcript logging (`.log`/`.cast`).
4. **Phase 3 — SFTP, SSH Tunnels & Built-in Browser**
   - Dockable SFTP sidebar synced to the active SSH tab (browse, transfer queue, drag & drop, inline edit, chmod).
   - Tunnel manager (`-L`, `-R`, `-D` SOCKS5).
   - **Built-in Web Browser tabs** (isolated native WebView2 child webviews) with **Bookmarks manager** (folders, tags, history, linked device GUIs, open-in-external-browser fallback).
5. **Phase 4 — Networking Tools Suite**
   - Ping, Traceroute, DNS lookup, TCP Port Scanner, HTTP/TLS Inspector, Subnet/CIDR Calculator, Wake-on-LAN, Interfaces/ARP.
6. **Phase 5 — Telnet, Serial, RDP & VNC**
   - Telnet + Serial console inside `xterm.js`.
   - Windows RDP launcher (`mstsc.exe` + temporary Credential Manager entry) and embedded VNC canvas viewer (with clean interface for future embedded IronRDP).
7. **Phase 6 — Polish, Packaging & Testing**
   - Security audit of crypto/secret handling, unit tests (crypto, CIDR, IAC parser).
   - Build as a **standalone native desktop app** (no dev server or build tools needed on target laptops): Windows NSIS `-setup.exe` / `.msi` installer (with WebView2 bootstrapper / optional offline installer) **and** portable `.exe` build (optional `data/` folder beside the `.exe` for portable vault storage, plus encrypted Export/Import backup).
   - Verify clean-laptop portability (Windows 10/11 x64, WebView2 Runtime, VC++ Runtime / static CRT check).

---

## 6. Current Machine Status (Windows)

Verified on this machine:
- ✅ **WebView2 Runtime** (`159.0.4402.78`, reported in original plan)
- ✅ **OpenSSH** (`ssh.exe`), **WSL**, **winget** (reported in original plan)
- ✅ **Git** (`2.52.0.windows.1`)

Missing prerequisites required to compile & run Tauri v2 locally:
- ❌ **Node.js LTS** (`OpenJS.NodeJS.LTS`)
- ❌ **Rust toolchain** (`Rustlang.Rustup`)
- ❌ **Microsoft C++ Build Tools + Windows SDK** (`Microsoft.VisualStudio.2022.BuildTools` — ~2–4 GB, requires Windows admin/UAC prompt)

> **Note:** On **Tauri v2**, you still need a Windows C linker (`x86_64-pc-windows-msvc` via Build Tools is the officially recommended path for Tauri v2, `rusqlite`, and `aws-lc-rs`). With `prebuilt-nasm` / `AWS_LC_SYS_PREBUILT_NASM=1` configured, separate **NASM** and **CMake** installs are not required for non-FIPS builds.

---

## 7. Finalized Architecture Decisions

| Decision | Choice | Notes |
| :--- | :--- | :--- |
| **Vault Key Architecture** | **KEK/DEK split from Phase 1** | Random 256-bit DEK wrapped with Argon2id-derived KEK; ready for password rotation & future LDAP/recovery slots. |
| **SSH/TLS Crypto Backend** | **`aws-lc-rs` + `prebuilt-nasm`** | Avoids separate NASM/CMake installation on Windows (set `AWS_LC_SYS_PREBUILT_NASM=1` in `.cargo/config.toml` for non-FIPS builds). |
| **Multi-WebView Browser** | **Tauri v2 `unstable` + `"webviews": ["main"]`** | Child webviews created only from `async` commands; UI hides/clips active child webview when overlays open. |
| **Self-Signed TLS (v1)** | **OS trust store + Open Externally fallback** | Keeps WebView2 integration clean and cross-platform; Windows `ServerCertificateErrorDetected` COM hook can be added later if needed. |
| **Workspace Location** | **Stay here for now** | Revisit moving outside OneDrive (e.g., `C:\dev\ACT_vault`) before running `npm install` / `cargo build` to avoid sync churn and file locks. |
