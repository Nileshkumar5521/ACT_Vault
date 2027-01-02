use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AuthMode {
    Local,
    Ldap,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthStatus {
    pub initialized: bool,
    pub unlocked: bool,
    pub mode: AuthMode,
    pub auto_lock_minutes: u32,
    pub portable_mode: bool,
    pub vault_path: String,
    pub ldap_config: LdapConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LdapConfig {
    pub enabled: bool,
    pub server_url: String,
    pub use_starttls: bool,
    pub base_dn: String,
    pub bind_dn_template: String,
    pub group_attribute: String,
    pub allowed_groups: Vec<String>,
}

impl Default for LdapConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            server_url: "ldaps://dc.example.local:636".into(),
            use_starttls: false,
            base_dn: "DC=example,DC=local".into(),
            bind_dn_template: "uid={username},ou=users,DC=example,DC=local".into(),
            group_attribute: "memberOf".into(),
            allowed_groups: vec![],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionProtocol {
    Ssh,
    LocalShell,
    Telnet,
    Serial,
    Rdp,
    Vnc,
    Browser,
    Ftp,
}

impl SessionProtocol {
    pub fn as_str(&self) -> &'static str {
        match self {
            SessionProtocol::Ssh => "ssh",
            SessionProtocol::LocalShell => "local_shell",
            SessionProtocol::Telnet => "telnet",
            SessionProtocol::Serial => "serial",
            SessionProtocol::Rdp => "rdp",
            SessionProtocol::Vnc => "vnc",
            SessionProtocol::Browser => "browser",
            SessionProtocol::Ftp => "ftp",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "ssh" => SessionProtocol::Ssh,
            "local_shell" => SessionProtocol::LocalShell,
            "telnet" => SessionProtocol::Telnet,
            "serial" => SessionProtocol::Serial,
            "rdp" => SessionProtocol::Rdp,
            "vnc" => SessionProtocol::Vnc,
            "browser" => SessionProtocol::Browser,
            "ftp" => SessionProtocol::Ftp,
            _ => SessionProtocol::Ssh,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Folder {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub color: Option<String>,
    pub created_at: String,
}

/// Safe frontend metadata — never carries plaintext passwords or private keys.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionItem {
    pub id: String,
    pub folder_id: Option<String>,
    pub name: String,
    pub protocol: SessionProtocol,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub has_password: bool,
    pub has_private_key: bool,
    pub favorite: bool,
    pub color: Option<String>,
    pub tags: Vec<String>,
    pub notes: String,
    pub extra_json: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SessionInput {
    pub id: Option<String>,
    pub folder_id: Option<String>,
    pub name: String,
    pub protocol: SessionProtocol,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: Option<String>,
    pub private_key: Option<String>,
    pub clear_password: Option<bool>,
    pub clear_private_key: Option<bool>,
    pub favorite: bool,
    pub color: Option<String>,
    pub tags: Vec<String>,
    pub notes: String,
    pub extra_json: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CredentialItem {
    pub id: String,
    pub name: String,
    pub username: String,
    pub description: String,
    pub has_password: bool,
    pub has_private_key: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CredentialInput {
    pub id: Option<String>,
    pub name: String,
    pub username: String,
    pub description: String,
    pub password: Option<String>,
    pub private_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnippetItem {
    pub id: String,
    pub name: String,
    pub category: String,
    pub command: String,
    pub description: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SnippetInput {
    pub id: Option<String>,
    pub name: String,
    pub category: String,
    pub command: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MacroStep {
    pub kind: String, // "send" | "key" | "hold" | "wait_ms" | "wait_random" | "wait_for_text" | "expect_branch" | "rerun" | "prompt_input" | "set_var" | "clear_buffer" | "comment"
    pub value: String,
    #[serde(default)]
    pub masked: bool,
    #[serde(default)]
    pub append_enter: Option<bool>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    #[serde(default)]
    pub duration_ms: Option<u64>,
    #[serde(default)]
    pub interval_ms: Option<u64>,
    #[serde(default)]
    pub min_ms: Option<u64>,
    #[serde(default)]
    pub max_ms: Option<u64>,
    #[serde(default)]
    pub repeat_count: Option<u32>,
    #[serde(default)]
    pub target_step: Option<u32>,
    #[serde(default)]
    pub else_step: Option<u32>,
    #[serde(default)]
    pub on_match: Option<String>,
    #[serde(default)]
    pub on_timeout: Option<String>,
    #[serde(default)]
    pub var_name: Option<String>,
    #[serde(default)]
    pub branch_value: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MacroItem {
    pub id: String,
    pub name: String,
    pub description: String,
    pub steps: Vec<MacroStep>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MacroInput {
    pub id: Option<String>,
    pub name: String,
    pub description: String,
    pub steps: Vec<MacroStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BookmarkItem {
    pub id: String,
    pub folder: String,
    pub title: String,
    pub url: String,
    pub tags: Vec<String>,
    pub pinned: bool,
    pub linked_session_id: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BookmarkInput {
    pub id: Option<String>,
    pub folder: String,
    pub title: String,
    pub url: String,
    pub tags: Vec<String>,
    pub pinned: bool,
    pub linked_session_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TunnelItem {
    pub id: String,
    pub name: String,
    pub session_id: Option<String>,
    pub tunnel_type: String, // "local" | "remote" | "dynamic"
    pub local_host: String,
    pub local_port: u16,
    pub remote_host: String,
    pub remote_port: u16,
    pub auto_start: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TunnelInput {
    pub id: Option<String>,
    pub name: String,
    pub session_id: Option<String>,
    pub tunnel_type: String,
    pub local_host: String,
    pub local_port: u16,
    pub remote_host: String,
    pub remote_port: u16,
    pub auto_start: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiagramItem {
    pub id: String,
    pub name: String,
    pub description: String,
    pub data_json: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DiagramInput {
    pub id: Option<String>,
    pub name: String,
    pub description: String,
    pub data_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrowserCredItem {
    pub id: String,
    pub origin: String,
    pub label: String,
    pub username: String,
    pub has_password: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BrowserCredInput {
    pub id: Option<String>,
    pub origin: String,
    pub label: String,
    pub username: String,
    pub password: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct VaultBackup {
    pub format_version: u32,
    pub exported_at: String,
    pub auth_slots_json: String,
    pub tables_json: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ShellProfile {
    pub id: String,
    pub name: String,
    pub program: String,
    pub args: Vec<String>,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct NetworkInterfaceInfo {
    pub name: String,
    pub ipv4: Vec<String>,
    pub ipv6: Vec<String>,
    pub mac: Option<String>,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PortScanResult {
    pub port: u16,
    pub open: bool,
    pub latency_ms: u64,
    pub banner: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PingLine {
    pub seq: u32,
    pub line: String,
    pub latency_ms: Option<f64>,
    pub ok: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct DnsLookupResult {
    pub host: String,
    pub record_type: String,
    pub raw_output: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct HttpCheckResult {
    pub url: String,
    pub status: String,
    pub latency_ms: u64,
    pub headers: Vec<(String, String)>,
    pub body_preview: String,
}
