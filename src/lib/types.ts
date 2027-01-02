export type AuthMode = "local" | "ldap";

export interface LdapConfig {
  enabled: boolean;
  server_url: string;
  use_starttls: boolean;
  base_dn: string;
  bind_dn_template: string;
  group_attribute: string;
  allowed_groups: string[];
}

export interface AuthStatus {
  initialized: boolean;
  unlocked: boolean;
  mode: AuthMode;
  auto_lock_minutes: number;
  portable_mode: boolean;
  vault_path: string;
  ldap_config: LdapConfig;
}

export type SessionProtocol =
  | "ssh"
  | "local_shell"
  | "telnet"
  | "serial"
  | "rdp"
  | "vnc"
  | "browser"
  | "ftp";

export interface Folder {
  id: string;
  parent_id: string | null;
  name: string;
  color: string | null;
  created_at: string;
}

export interface SessionItem {
  id: string;
  folder_id: string | null;
  name: string;
  protocol: SessionProtocol;
  host: string;
  port: number;
  username: string;
  has_password: boolean;
  has_private_key: boolean;
  favorite: boolean;
  color: string | null;
  tags: string[];
  notes: string;
  extra_json: string;
  created_at: string;
  updated_at: string;
}

export interface SessionInput {
  id?: string | null;
  folder_id?: string | null;
  name: string;
  protocol: SessionProtocol;
  host: string;
  port: number;
  username: string;
  password?: string | null;
  private_key?: string | null;
  clear_password?: boolean;
  clear_private_key?: boolean;
  favorite: boolean;
  color?: string | null;
  tags: string[];
  notes: string;
  extra_json?: string;
}

export interface CredentialItem {
  id: string;
  name: string;
  username: string;
  description: string;
  has_password: boolean;
  has_private_key: boolean;
  created_at: string;
}

export interface CredentialInput {
  id?: string | null;
  name: string;
  username: string;
  description: string;
  password?: string | null;
  private_key?: string | null;
}

export interface SnippetItem {
  id: string;
  name: string;
  category: string;
  command: string;
  description: string;
  created_at: string;
}

export interface SnippetInput {
  id?: string | null;
  name: string;
  category: string;
  command: string;
  description: string;
}

export type MacroStepKind =
  | "send"
  | "key"
  | "hold"
  | "wait_ms"
  | "wait_random"
  | "wait_for_text"
  | "expect_branch"
  | "rerun"
  | "prompt_input"
  | "set_var"
  | "clear_buffer"
  | "comment";

export interface MacroStep {
  kind: MacroStepKind;
  value: string;
  masked: boolean;
  append_enter?: boolean;
  timeout_ms?: number;
  duration_ms?: number;
  interval_ms?: number;
  min_ms?: number;
  max_ms?: number;
  repeat_count?: number;
  target_step?: number;
  else_step?: number;
  on_match?: string;
  on_timeout?: string;
  var_name?: string;
  branch_value?: string;
}

export interface MacroRunState {
  macroId: string;
  macroName: string;
  running: boolean;
  paused: boolean;
  currentStep: number;
  totalSteps: number;
  currentLoop: number;
  totalLoops: number; // 0 = infinite
  statusText: string;
}

export interface MacroItem {
  id: string;
  name: string;
  description: string;
  steps: MacroStep[];
  created_at: string;
  updated_at: string;
}

export interface MacroInput {
  id?: string | null;
  name: string;
  description: string;
  steps: MacroStep[];
}

export interface BookmarkItem {
  id: string;
  folder: string;
  title: string;
  url: string;
  tags: string[];
  pinned: boolean;
  linked_session_id: string | null;
  created_at: string;
}

export interface BookmarkInput {
  id?: string | null;
  folder: string;
  title: string;
  url: string;
  tags: string[];
  pinned: boolean;
  linked_session_id?: string | null;
}

export interface TunnelItem {
  id: string;
  name: string;
  session_id: string | null;
  tunnel_type: "local" | "remote" | "dynamic";
  local_host: string;
  local_port: number;
  remote_host: string;
  remote_port: number;
  auto_start: boolean;
  created_at: string;
}

export interface TunnelInput {
  id?: string | null;
  name: string;
  session_id?: string | null;
  tunnel_type: "local" | "remote" | "dynamic";
  local_host: string;
  local_port: number;
  remote_host: string;
  remote_port: number;
  auto_start: boolean;
}

export interface ShellProfile {
  id: string;
  name: string;
  program: string;
  args: string[];
  kind: string;
}

export interface NetworkInterfaceInfo {
  name: string;
  ipv4: string[];
  ipv6: string[];
  mac: string | null;
  status: string;
}

export interface PortScanResult {
  port: number;
  open: boolean;
  latency_ms: number;
  banner: string | null;
}

export interface PingLine {
  seq: number;
  line: string;
  latency_ms: number | null;
  ok: boolean;
}

export interface DnsLookupResult {
  host: string;
  record_type: string;
  raw_output: string;
}

export interface HttpCheckResult {
  url: string;
  status: string;
  latency_ms: number;
  headers: [string, string][];
  body_preview: string;
}

export interface FileEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  modified: string | null;
  permissions: string | null;
}

export interface FileServerStatus {
  running: boolean;
  bind: string;
  root_dir: string;
  logs: string[];
}

export interface TunnelStatus {
  id: string;
  running: boolean;
  active_connections: number;
  error: string | null;
}

export interface SerialPortInfo {
  name: string;
  description: string;
}

export interface SerialConfig {
  port_name: string;
  baud_rate: number;
  data_bits: number;
  stop_bits: number;
  parity: string;
  flow_control: string;
}

export type VncEvent =
  | { kind: "init"; width: number; height: number; name: string }
  | { kind: "rect"; x: number; y: number; w: number; h: number; rgba_b64: string }
  | { kind: "closed"; reason: string };

export interface DiagramItem {
  id: string;
  name: string;
  description: string;
  data_json: string;
  created_at: string;
  updated_at: string;
}

export interface DiagramInput {
  id?: string | null;
  name: string;
  description: string;
  data_json: string;
}

export interface UpdateCheckResult {
  current_version: string;
  latest_version: string;
  update_available: boolean;
  release_name: string;
  release_notes: string;
  published_at: string;
  has_installer: boolean;
  asset_name: string | null;
  asset_size: number | null;
}

export interface BrowserCredItem {
  id: string;
  origin: string;
  label: string;
  username: string;
  has_password: boolean;
  created_at: string;
  updated_at: string;
}

export interface BrowserCredInput {
  id?: string | null;
  origin: string;
  label: string;
  username: string;
  password?: string | null;
}

export interface MacroTriggerButton {
  macroId: string;
  label: string;
  color: string;
}

export type WorkspaceTabKind =
  | "terminal"
  | "browser"
  | "ftp"
  | "vnc"
  | "diagram"
  | "nettools"
  | "fileservers"
  | "macros"
  | "tunnels"
  | "credentials"
  | "help"
  | "settings";

export interface WorkspaceTab {
  id: string;
  title: string;
  kind: WorkspaceTabKind;
  protocol?: SessionProtocol;
  shell?: ShellProfile;
  serial?: SerialConfig;
  host?: string;
  port?: number;
  username?: string;
  url?: string;
  multiExec?: boolean;
  sessionId?: string;
  sftpReady?: boolean;
  ftpConnected?: boolean;
  transcriptActive?: boolean;
}
