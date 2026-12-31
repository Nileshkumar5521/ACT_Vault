import { Channel, invoke } from "@tauri-apps/api/core";
import type {
  AuthStatus,
  BookmarkInput,
  BookmarkItem,
  BrowserCredInput,
  BrowserCredItem,
  CredentialInput,
  CredentialItem,
  DiagramInput,
  DiagramItem,
  DnsLookupResult,
  FileEntry,
  FileServerStatus,
  Folder,
  HttpCheckResult,
  LdapConfig,
  MacroInput,
  MacroItem,
  NetworkInterfaceInfo,
  PingLine,
  PortScanResult,
  SerialConfig,
  SerialPortInfo,
  SessionInput,
  SessionItem,
  ShellProfile,
  SnippetInput,
  SnippetItem,
  TunnelInput,
  TunnelItem,
  TunnelStatus,
  UpdateCheckResult,
  VncEvent,
} from "./types";

export interface BrowserBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function extractErrorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return "Unexpected error";
}

export const api = {
  // Auth & Vault
  getAuthStatus: () => invoke<AuthStatus>("get_auth_status"),
  initializeVault: (masterPassword: string) =>
    invoke<AuthStatus>("initialize_vault", { masterPassword }),
  unlockVault: (masterPassword: string) =>
    invoke<AuthStatus>("unlock_vault", { masterPassword }),
  lockVault: () => invoke<AuthStatus>("lock_vault"),
  changeMasterPassword: (currentPassword: string, newPassword: string) =>
    invoke<void>("change_master_password", { currentPassword, newPassword }),
  setAutoLockMinutes: (minutes: number) =>
    invoke<void>("set_auto_lock_minutes", { minutes }),
  saveLdapConfig: (config: LdapConfig) =>
    invoke<void>("save_ldap_config", { config }),
  exportVaultBackup: (destPath: string) =>
    invoke<void>("export_vault_backup", { destPath }),

  // Folders & Sessions
  listFolders: () => invoke<Folder[]>("list_folders"),
  createFolder: (name: string, parentId?: string | null, color?: string | null) =>
    invoke<Folder>("create_folder", { name, parentId, color }),
  renameFolder: (id: string, name: string) =>
    invoke<void>("rename_folder", { id, name }),
  deleteFolder: (id: string) => invoke<void>("delete_folder", { id }),
  moveSessionToFolder: (sessionId: string, folderId: string | null) =>
    invoke<void>("move_session_to_folder", { sessionId, folderId }),
  listSessions: () => invoke<SessionItem[]>("list_sessions"),
  upsertSession: (input: SessionInput) =>
    invoke<SessionItem>("upsert_session", { input }),
  deleteSession: (id: string) => invoke<void>("delete_session", { id }),
  revealSessionPassword: (sessionId: string, masterPassword: string) =>
    invoke<[string, string]>("reveal_session_password", {
      sessionId,
      masterPassword,
    }),
  hashSecretCheck: (value: string) =>
    invoke<string>("hash_secret_check", { value }),

  // Known Hosts
  listKnownHosts: () =>
    invoke<[string, string, string, string][]>("list_known_hosts"),
  deleteKnownHost: (hostPort: string) =>
    invoke<void>("delete_known_host", { hostPort }),

  // Credentials
  listCredentials: () => invoke<CredentialItem[]>("list_credentials"),
  upsertCredential: (input: CredentialInput) =>
    invoke<CredentialItem>("upsert_credential", { input }),
  deleteCredential: (id: string) => invoke<void>("delete_credential", { id }),
  revealCredentialPassword: (id: string, masterPassword: string) =>
    invoke<[string, string]>("reveal_credential_password", { id, masterPassword }),

  // Snippets, Macros & Transcripts
  listSnippets: () => invoke<SnippetItem[]>("list_snippets"),
  upsertSnippet: (input: SnippetInput) =>
    invoke<SnippetItem>("upsert_snippet", { input }),
  deleteSnippet: (id: string) => invoke<void>("delete_snippet", { id }),
  listMacros: () => invoke<MacroItem[]>("list_macros"),
  upsertMacro: (input: MacroInput) =>
    invoke<MacroItem>("upsert_macro", { input }),
  deleteMacro: (id: string) => invoke<void>("delete_macro", { id }),
  waitForTerminalText: (tabId: string, needle: string, timeoutMs: number) =>
    invoke<boolean>("wait_for_terminal_text", { tabId, needle, timeoutMs }),
  startTranscript: (
    tabId: string,
    path: string,
    isCast: boolean,
    cols: number,
    rows: number
  ) => invoke<void>("start_transcript", { tabId, path, isCast, cols, rows }),
  stopTranscript: (tabId: string) => invoke<void>("stop_transcript", { tabId }),

  // Bookmarks & Live Tunnels
  listBookmarks: () => invoke<BookmarkItem[]>("list_bookmarks"),
  upsertBookmark: (input: BookmarkInput) =>
    invoke<BookmarkItem>("upsert_bookmark", { input }),
  deleteBookmark: (id: string) => invoke<void>("delete_bookmark", { id }),
  listTunnels: () => invoke<TunnelItem[]>("list_tunnels"),
  upsertTunnel: (input: TunnelInput) =>
    invoke<TunnelItem>("upsert_tunnel", { input }),
  deleteTunnel: (id: string) => invoke<void>("delete_tunnel", { id }),
  startTunnelLive: (tunnelId: string) =>
    invoke<void>("start_tunnel_live", { tunnelId }),
  stopTunnelLive: (tunnelId: string) =>
    invoke<void>("stop_tunnel_live", { tunnelId }),
  listTunnelStatuses: () => invoke<TunnelStatus[]>("list_tunnel_statuses"),

  // Architecture / Switch Diagrams
  listDiagrams: () => invoke<DiagramItem[]>("list_diagrams"),
  upsertDiagram: (input: DiagramInput) =>
    invoke<DiagramItem>("upsert_diagram", { input }),
  deleteDiagram: (id: string) => invoke<void>("delete_diagram", { id }),
  saveTextFile: (path: string, content: string) =>
    invoke<void>("save_text_file", { path, content }),

  // Updates (Private GitHub Releases)
  getAppVersion: () => invoke<string>("get_app_version"),
  hasGithubToken: () => invoke<boolean>("has_github_token"),
  saveGithubToken: (token: string) =>
    invoke<void>("save_github_token", { token }),
  checkForUpdates: () => invoke<UpdateCheckResult>("check_for_updates"),
  downloadUpdateInstaller: (assetApiUrl: string, assetName: string) =>
    invoke<string>("download_update_installer", { assetApiUrl, assetName }),

  // Terminals, SSH, Telnet & Serial
  listShells: () => invoke<ShellProfile[]>("list_shells"),
  listSerialPorts: () => invoke<SerialPortInfo[]>("list_serial_ports"),
  startLocalShell: (
    tabId: string,
    program: string,
    args: string[],
    cols: number,
    rows: number,
    onData: Channel<string>
  ) =>
    invoke<void>("start_local_shell", {
      tabId,
      program,
      args,
      cols,
      rows,
      onData,
    }),
  startSshTerminal: (
    tabId: string,
    sessionId: string | null,
    host: string,
    port: number,
    username: string,
    cols: number,
    rows: number,
    onData: Channel<string>
  ) =>
    invoke<string>("start_ssh_terminal", {
      tabId,
      sessionId,
      host,
      port,
      username,
      cols,
      rows,
      onData,
    }),
  startTelnetTerminal: (
    tabId: string,
    host: string,
    port: number,
    onData: Channel<string>
  ) => invoke<void>("start_telnet_terminal", { tabId, host, port, onData }),
  startSerialTerminal: (
    tabId: string,
    config: SerialConfig,
    onData: Channel<string>
  ) => invoke<void>("start_serial_terminal", { tabId, config, onData }),
  writeTerminal: (tabId: string, data: string) =>
    invoke<void>("write_terminal", { tabId, data }),
  broadcastTerminals: (tabIds: string[], data: string) =>
    invoke<number>("broadcast_terminals", { tabIds, data }),
  resizeTerminal: (tabId: string, cols: number, rows: number) =>
    invoke<void>("resize_terminal", { tabId, cols, rows }),
  closeTerminal: (tabId: string) => invoke<void>("close_terminal", { tabId }),

  // Local Files
  localListDir: (path: string) =>
    invoke<[string, FileEntry[]]>("local_list_dir", { path }),
  localReadText: (path: string) => invoke<string>("local_read_text", { path }),
  localWriteText: (path: string, content: string) =>
    invoke<void>("local_write_text", { path, content }),
  localMkdir: (path: string) => invoke<void>("local_mkdir", { path }),
  localRename: (from: string, to: string) =>
    invoke<void>("local_rename", { from, to }),
  localDelete: (path: string, isDir: boolean) =>
    invoke<void>("local_delete", { path, isDir }),

  // SFTP (attached to active SSH session)
  sftpHasSession: (tabId: string) =>
    invoke<boolean>("sftp_has_session", { tabId }),
  sftpListDir: (tabId: string, path: string) =>
    invoke<[string, FileEntry[]]>("sftp_list_dir", { tabId, path }),
  sftpReadText: (tabId: string, path: string) =>
    invoke<string>("sftp_read_text", { tabId, path }),
  sftpWriteText: (tabId: string, path: string, content: string) =>
    invoke<void>("sftp_write_text", { tabId, path, content }),
  sftpUpload: (tabId: string, localPath: string, remoteDir: string) =>
    invoke<string>("sftp_upload", { tabId, localPath, remoteDir }),
  sftpDownload: (tabId: string, remotePath: string, localPath: string) =>
    invoke<void>("sftp_download", { tabId, remotePath, localPath }),
  sftpMkdir: (tabId: string, path: string) =>
    invoke<void>("sftp_mkdir", { tabId, path }),
  sftpRename: (tabId: string, from: string, to: string) =>
    invoke<void>("sftp_rename", { tabId, from, to }),
  sftpDelete: (tabId: string, path: string, isDir: boolean) =>
    invoke<void>("sftp_delete", { tabId, path, isDir }),
  sftpChmod: (tabId: string, path: string, modeOctal: number) =>
    invoke<void>("sftp_chmod", { tabId, path, modeOctal }),

  // FTP Client
  ftpConnect: (
    tabId: string,
    sessionId: string | null,
    host: string,
    port: number,
    username: string,
    password: string | null
  ) =>
    invoke<string>("ftp_connect", {
      tabId,
      sessionId,
      host,
      port,
      username,
      password,
    }),
  ftpListDir: (tabId: string, path?: string | null) =>
    invoke<[string, FileEntry[]]>("ftp_list_dir", { tabId, path }),
  ftpReadText: (tabId: string, path: string) =>
    invoke<string>("ftp_read_text", { tabId, path }),
  ftpWriteText: (tabId: string, path: string, content: string) =>
    invoke<void>("ftp_write_text", { tabId, path, content }),
  ftpUpload: (tabId: string, localPath: string, remoteDir: string) =>
    invoke<string>("ftp_upload", { tabId, localPath, remoteDir }),
  ftpDownload: (tabId: string, remotePath: string, localPath: string) =>
    invoke<void>("ftp_download", { tabId, remotePath, localPath }),
  ftpMkdir: (tabId: string, path: string) =>
    invoke<void>("ftp_mkdir", { tabId, path }),
  ftpRename: (tabId: string, from: string, to: string) =>
    invoke<void>("ftp_rename", { tabId, from, to }),
  ftpDelete: (tabId: string, path: string, isDir: boolean) =>
    invoke<void>("ftp_delete", { tabId, path, isDir }),
  ftpClose: (tabId: string) => invoke<void>("ftp_close", { tabId }),

  // Built-in FTP/TFTP Servers & TFTP Client
  ftpServerStart: (
    bindIp: string,
    port: number,
    rootDir: string,
    username: string,
    password: string,
    allowWrite: boolean
  ) =>
    invoke<FileServerStatus>("ftp_server_start", {
      bindIp,
      port,
      rootDir,
      username,
      password,
      allowWrite,
    }),
  ftpServerStop: () => invoke<FileServerStatus>("ftp_server_stop"),
  ftpServerStatus: () => invoke<FileServerStatus>("ftp_server_status"),
  tftpServerStart: (
    bindIp: string,
    port: number,
    rootDir: string,
    allowWrite: boolean
  ) =>
    invoke<FileServerStatus>("tftp_server_start", {
      bindIp,
      port,
      rootDir,
      allowWrite,
    }),
  tftpServerStop: () => invoke<FileServerStatus>("tftp_server_stop"),
  tftpServerStatus: () => invoke<FileServerStatus>("tftp_server_status"),
  tftpClientGet: (
    host: string,
    port: number,
    remoteFile: string,
    localPath: string
  ) => invoke<number>("tftp_client_get", { host, port, remoteFile, localPath }),
  tftpClientPut: (
    host: string,
    port: number,
    localPath: string,
    remoteFile: string
  ) => invoke<number>("tftp_client_put", { host, port, localPath, remoteFile }),

  // RDP & VNC
  launchRdp: (
    host: string,
    port: number,
    username?: string | null,
    sessionId?: string | null
  ) => invoke<string>("launch_rdp_session", { sessionId, host, port, username }),
  vncConnect: (
    tabId: string,
    sessionId: string | null,
    host: string,
    port: number,
    password: string | null,
    onEvent: Channel<VncEvent>
  ) =>
    invoke<void>("vnc_connect", {
      tabId,
      sessionId,
      host,
      port,
      password,
      onEvent,
    }),
  vncPointer: (tabId: string, x: number, y: number, buttons: number) =>
    invoke<void>("vnc_pointer", { tabId, x, y, buttons }),
  vncKey: (tabId: string, keysym: number, down: boolean) =>
    invoke<void>("vnc_key", { tabId, keysym, down }),
  vncClose: (tabId: string) => invoke<void>("vnc_close", { tabId }),

  // Isolated Child Browser
  browserOpen: (tabId: string, url: string, bounds: BrowserBounds) =>
    invoke<string>("browser_open", { tabId, url, bounds }),
  browserSetBounds: (tabId: string, bounds: BrowserBounds) =>
    invoke<void>("browser_set_bounds", { tabId, bounds }),
  browserSetVisible: (tabId: string, visible: boolean) =>
    invoke<void>("browser_set_visible", { tabId, visible }),
  browserHideAll: () => invoke<void>("browser_hide_all"),
  browserNavigate: (tabId: string, url: string) =>
    invoke<string>("browser_navigate", { tabId, url }),
  browserAction: (tabId: string, action: "back" | "forward" | "reload" | "stop") =>
    invoke<void>("browser_action", { tabId, action }),
  browserSetZoom: (tabId: string, scaleFactor: number) =>
    invoke<void>("browser_set_zoom", { tabId, scaleFactor }),
  listBrowserCreds: () => invoke<BrowserCredItem[]>("list_browser_creds"),
  upsertBrowserCred: (input: BrowserCredInput) =>
    invoke<BrowserCredItem>("upsert_browser_cred", { input }),
  deleteBrowserCred: (id: string) =>
    invoke<void>("delete_browser_cred", { id }),
  browserAutofillCred: (tabId: string, credId: string) =>
    invoke<void>("browser_autofill_cred", { tabId, credId }),
  copyBrowserCredPassword: (credId: string) =>
    invoke<[string, string]>("copy_browser_cred_password", { credId }),
  browserClose: (tabId: string) => invoke<void>("browser_close", { tabId }),
  openExternalUrl: (url: string) => invoke<void>("open_external_url", { url }),

  // Network Tools
  netPing: (host: string, count: number) =>
    invoke<PingLine[]>("net_ping", { host, count }),
  netTraceroute: (host: string) => invoke<string>("net_traceroute", { host }),
  netDnsLookup: (host: string, recordType: string) =>
    invoke<DnsLookupResult>("net_dns_lookup", { host, recordType }),
  netPortScan: (host: string, ports: number[], timeoutMs: number) =>
    invoke<PortScanResult[]>("net_port_scan", { host, ports, timeoutMs }),
  netHttpCheck: (url: string) => invoke<HttpCheckResult>("net_http_check", { url }),
  netWol: (mac: string, broadcast: string, port: number) =>
    invoke<string>("net_wol", { mac, broadcast, port }),
  netInterfaces: () => invoke<NetworkInterfaceInfo[]>("net_interfaces"),
};
