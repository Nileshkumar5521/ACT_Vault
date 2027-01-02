import { useEffect, useState } from "react";
import {
  Terminal,
  Plus,
  Lock,
  Globe,
  Bookmark,
  Network,
  KeyRound,
  Waypoints,
  Settings,
  X,
  FolderPlus,
  Trash2,
  Edit3,
  Send,
  Star,
  Radio,
  Code2,
  Monitor,
  Play,
  FolderTree,
  HardDriveDownload,
  Cable,
  GitBranch,
  PanelLeftClose,
  PanelLeftOpen,
  HelpCircle,
  MoreHorizontal,
  Palette,
  AlertTriangle,
  ArrowUpCircle,
  Download,
  ExternalLink,
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import { api, extractErrorMessage } from "./lib/ipc";
import { THEMES, type ThemeId } from "./lib/themes";
import type { SerialConfig, SessionItem, WorkspaceTab } from "./lib/types";
import { useAppStore } from "./stores/appStore";
import { ActLogo } from "./components/brand/ActLogo";
import { VaultLockScreen } from "./components/auth/VaultLockScreen";
import { XtermView } from "./components/terminal/XtermView";
import { BrowserPane } from "./components/browser/BrowserPane";
import { SessionModal } from "./components/sessions/SessionModal";
import { FileExplorer } from "./components/files/FileExplorer";
import { FileServersPanel } from "./components/tools/FileServersPanel";
import { VncCanvas } from "./components/remote/VncCanvas";
import { SerialModal } from "./components/remote/SerialModal";
import { NetToolsPanel } from "./components/tools/NetToolsPanel";
import { DiagramPanel } from "./components/tools/DiagramPanel";
import { MacrosPanel } from "./components/tools/MacrosPanel";
import { CredentialsPanel } from "./components/tools/CredentialsPanel";
import { TunnelsPanel } from "./components/tools/TunnelsPanel";
import { HelpPanel } from "./components/tools/HelpPanel";
import { SettingsPanel } from "./components/tools/SettingsPanel";

type SidebarSection = "sessions" | "bookmarks" | "macros" | "snippets";

export default function App() {
  const {
    auth,
    loadingAuth,
    loadAuth,
    setAuth,
    theme,
    setTheme,
    sidebarOpen,
    setSidebarOpen,
    macroButtons,
    clearVaultData,
    folders,
    sessions,
    bookmarks,
    macros,
    snippets,
    shells,
    tabs,
    activeTabId,
    openTab,
    closeTab,
    closeOtherTabs,
    closeUnusedTabs,
    closeTabsToRight,
    closeAllTabs,
    setActiveTab,
    toggleTabMultiExec,
    multiExecOpen,
    setMultiExecOpen,
    recordingMacro,
    replayMacro,
    stopMacro,
    togglePauseMacro,
    macroRunState,
    macroPrompt,
    resolveMacroPrompt,
    updateInfo,
    setUpdateInfo,
    setOverlayOpen,
    loadVaultData,
    toasts,
    dismissToast,
    pushToast,
  } = useAppStore();

  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [promptValue, setPromptValue] = useState("");
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [draggingSessionId, setDraggingSessionId] = useState<string | null>(null);
  const [dropFolderTarget, setDropFolderTarget] = useState<string | "root" | null>(null);

  const [sidebarTab, setSidebarTab] = useState<SidebarSection>("sessions");
  const [search, setSearch] = useState("");
  const [quickConnect, setQuickConnect] = useState("");
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [serialModalOpen, setSerialModalOpen] = useState(false);
  const [fileEditorOpen, setFileEditorOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<SessionItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SessionItem | null>(null);
  const [broadcastInput, setBroadcastInput] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [showFolderInput, setShowFolderInput] = useState(false);
  const [showFilePane, setShowFilePane] = useState(false);
  const [showMacroBar, setShowMacroBar] = useState(false);
  const [tabMenuOpen, setTabMenuOpen] = useState(false);
  const [ctxTab, setCtxTab] = useState<{ id: string; x: number; y: number } | null>(null);

  useEffect(() => {
    void loadAuth();
  }, []);

  // Automatically check for software updates quietly after vault unlock and prompt if available
  useEffect(() => {
    if (!auth?.unlocked) return;
    let cancelled = false;
    void api
      .checkForUpdates()
      .then((res) => {
        if (!cancelled && res) {
          setUpdateInfo(res);
          if (res.update_available) {
            setUpdateModalOpen(true);
            pushToast(`Update found: v${res.latest_version} is ready to install`, "success");
          }
        }
      })
      .catch(() => {
        // Silent background check when offline or no update is published
      });
    return () => {
      cancelled = true;
    };
  }, [auth?.unlocked]);

  // Dismiss tab menus on outside click & toggle sidebar via Ctrl+B
  useEffect(() => {
    const closeMenus = () => {
      setTabMenuOpen(false);
      setCtxTab(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        const cur = useAppStore.getState().sidebarOpen;
        useAppStore.getState().setSidebarOpen(!cur);
      }
    };
    window.addEventListener("click", closeMenus);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", closeMenus);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // Sleep-aware auto-lock (default 15 min inactivity, also catches laptop sleep/wake)
  useEffect(() => {
    if (!auth?.unlocked || !auth.auto_lock_minutes) return;
    const timeoutMs = auth.auto_lock_minutes * 60_000;
    let lastActivity = Date.now();
    let lockedRef = false;

    const markActivity = () => {
      lastActivity = Date.now();
    };
    const checkIdle = () => {
      if (lockedRef) return;
      if (Date.now() - lastActivity >= timeoutMs) {
        lockedRef = true;
        void handleLock();
      }
    };

    const interval = window.setInterval(checkIdle, 10_000);
    const events = ["mousemove", "keydown", "click", "wheel", "pointerdown", "touchstart"];
    for (const ev of events) {
      window.addEventListener(ev, markActivity, { passive: true });
    }
    window.addEventListener("visibilitychange", checkIdle);
    window.addEventListener("focus", checkIdle);

    return () => {
      window.clearInterval(interval);
      for (const ev of events) {
        window.removeEventListener(ev, markActivity);
      }
      window.removeEventListener("visibilitychange", checkIdle);
      window.removeEventListener("focus", checkIdle);
    };
  }, [auth?.unlocked, auth?.auto_lock_minutes]);

  // Hide native child WebView2 whenever any modal overlay is open
  useEffect(() => {
    setOverlayOpen(
      sessionModalOpen ||
        serialModalOpen ||
        fileEditorOpen ||
        deleteTarget !== null ||
        updateModalOpen ||
        macroPrompt !== null
    );
  }, [sessionModalOpen, serialModalOpen, fileEditorOpen, deleteTarget, updateModalOpen, macroPrompt]);

  const handleLock = async () => {
    try {
      const next = await api.lockVault();
      clearVaultData();
      setAuth(next);
      pushToast("Vault locked", "info");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const launchSession = async (s: SessionItem) => {
    if (s.protocol === "rdp") {
      try {
        const msg = await api.launchRdp(s.host, s.port, s.username, s.id);
        pushToast(msg, "success");
      } catch (err) {
        pushToast(extractErrorMessage(err), "error");
      }
      return;
    }
    if (s.protocol === "browser") {
      openTab({
        id: `browser-${crypto.randomUUID()}`,
        title: s.name,
        kind: "browser",
        url: s.host.startsWith("http") ? s.host : `https://${s.host}`,
      });
      return;
    }
    if (s.protocol === "ftp") {
      const id = `ftp-${crypto.randomUUID()}`;
      try {
        await api.ftpConnect(id, s.id, s.host, s.port || 21, s.username, null);
        openTab({
          id,
          title: `FTP: ${s.name}`,
          kind: "ftp",
          protocol: "ftp",
          host: s.host,
          port: s.port || 21,
          username: s.username,
          sessionId: s.id,
          ftpConnected: true,
        });
      } catch (err) {
        pushToast(extractErrorMessage(err), "error");
      }
      return;
    }
    if (s.protocol === "vnc") {
      openTab({
        id: `vnc-${crypto.randomUUID()}`,
        title: `VNC: ${s.name}`,
        kind: "vnc",
        protocol: "vnc",
        host: s.host,
        port: s.port || 5900,
        sessionId: s.id,
      });
      return;
    }
    if (s.protocol === "local_shell") {
      openTab({
        id: `term-${crypto.randomUUID()}`,
        title: s.name,
        kind: "terminal",
        protocol: "local_shell",
        shell: shells[0],
      });
      return;
    }
    openTab({
      id: `term-${crypto.randomUUID()}`,
      title: s.name,
      kind: "terminal",
      protocol: s.protocol,
      host: s.host,
      port: s.port,
      username: s.username,
      sessionId: s.id,
    });
  };

  const confirmDeleteSession = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteSession(deleteTarget.id);
      await loadVaultData();
      pushToast(`Deleted session "${deleteTarget.name}"`, "info");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    } finally {
      setDeleteTarget(null);
    }
  };

  const handleQuickConnect = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = quickConnect.trim();
    if (!raw) return;
    if (raw.startsWith("http://") || raw.startsWith("https://")) {
      openTab({
        id: `browser-${crypto.randomUUID()}`,
        title: raw.replace(/^https?:\/\//, "").split("/")[0],
        kind: "browser",
        url: raw,
      });
    } else if (raw.startsWith("ftp://")) {
      const target = raw.slice(6);
      const [userHost, portStr] = target.split(":");
      const [username, host] = userHost.includes("@")
        ? userHost.split("@")
        : ["anonymous", userHost];
      const id = `ftp-${crypto.randomUUID()}`;
      void api
        .ftpConnect(id, null, host, Number(portStr) || 21, username, null)
        .then(() =>
          openTab({
            id,
            title: `FTP: ${host}`,
            kind: "ftp",
            protocol: "ftp",
            host,
            port: Number(portStr) || 21,
            username,
            ftpConnected: true,
          })
        )
        .catch((err) => pushToast(extractErrorMessage(err), "error"));
    } else if (raw.startsWith("vnc://")) {
      const [h, p] = raw.slice(6).split(":");
      openTab({
        id: `vnc-${crypto.randomUUID()}`,
        title: `VNC: ${h}`,
        kind: "vnc",
        protocol: "vnc",
        host: h,
        port: Number(p) || 5900,
      });
    } else if (raw.startsWith("rdp://")) {
      const [h, p] = raw.slice(6).split(":");
      void api
        .launchRdp(h, Number(p) || 3389)
        .then((msg) => pushToast(msg, "success"))
        .catch((err) => pushToast(extractErrorMessage(err), "error"));
    } else if (raw.startsWith("telnet://")) {
      const [h, p] = raw.slice(9).split(":");
      openTab({
        id: `term-${crypto.randomUUID()}`,
        title: `Telnet: ${h}`,
        kind: "terminal",
        protocol: "telnet",
        host: h,
        port: Number(p) || 23,
      });
    } else {
      const cleaned = raw.replace(/^ssh:\/\//, "");
      const [userHost, portStr] = cleaned.split(":");
      const [username, host] = userHost.includes("@")
        ? userHost.split("@")
        : ["", userHost];
      openTab({
        id: `term-${crypto.randomUUID()}`,
        title: host,
        kind: "terminal",
        protocol: "ssh",
        host,
        port: Number(portStr) || 22,
        username,
      });
    }
    setQuickConnect("");
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastInput) return;
    const targets = tabs
      .filter((t) => t.kind === "terminal" && t.multiExec)
      .map((t) => t.id);
    if (targets.length === 0) {
      pushToast("Check 'Multi' on one or more terminal tabs first", "error");
      return;
    }
    await api.broadcastTerminals(targets, broadcastInput + "\r");
    setBroadcastInput("");
  };

  const openSingletonTab = (tab: WorkspaceTab) => openTab(tab);

  const openSerialTab = (cfg: SerialConfig) => {
    setSerialModalOpen(false);
    openTab({
      id: `serial-${crypto.randomUUID()}`,
      title: `COM: ${cfg.port_name}`,
      kind: "terminal",
      protocol: "serial",
      serial: cfg,
    });
  };

  if (loadingAuth) {
    return (
      <div className="h-screen w-screen bg-vault-bg flex items-center justify-center text-sm text-slate-400 gap-3">
        <ActLogo size={32} />
        Initializing ACT Vault...
      </div>
    );
  }

  if (!auth?.unlocked) {
    return (
      <>
        <VaultLockScreen />
        {/* Dynamic Macro Prompt Input Modal */}
      {macroPrompt && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const val = promptValue;
              setPromptValue("");
              resolveMacroPrompt(val);
            }}
            className="w-full max-w-sm bg-vault-panel border border-vault-border rounded-xl shadow-2xl p-5 space-y-3 text-xs"
          >
            <div className="font-semibold text-sm text-slate-100">
              {macroPrompt.title}
            </div>
            <div className="text-[11px] text-slate-400 font-mono">
              Variable: {`{{${macroPrompt.varName}}}`}
            </div>
            <input
              autoFocus
              type={macroPrompt.masked ? "password" : "text"}
              value={promptValue}
              onChange={(e) => setPromptValue(e.target.value)}
              className="w-full bg-vault-bg border border-vault-border focus:border-sky-400 rounded-lg px-3 py-2 font-mono outline-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPromptValue("");
                  resolveMacroPrompt(null);
                }}
                className="px-3 py-1.5 rounded-lg border border-vault-border text-slate-300 hover:bg-vault-surface"
              >
                Cancel Macro
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
              >
                Continue
              </button>
            </div>
          </form>
        </div>
      )}

      <ToastStack toasts={toasts} dismiss={dismissToast} />
      </>
    );
  }

  const filteredSessions = sessions.filter((s) => {
    const q = search.toLowerCase();
    return (
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.host.toLowerCase().includes(q) ||
      s.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  const syncedFileMode: { mode: "sftp" | "ftp" | "local"; tabId: string; title: string } | null =
    activeTab?.kind === "terminal" && activeTab.protocol === "ssh" && activeTab.sftpReady
      ? { mode: "sftp", tabId: activeTab.id, title: activeTab.title }
      : activeTab?.kind === "ftp" && activeTab.ftpConnected
      ? { mode: "ftp", tabId: activeTab.id, title: activeTab.title }
      : activeTab?.kind === "terminal" && activeTab.protocol === "local_shell"
      ? { mode: "local", tabId: activeTab.id, title: "Local Files" }
      : null;

  const shouldShowRightFiles =
    showFilePane &&
    syncedFileMode !== null &&
    activeTab?.kind !== "ftp" &&
    activeTab?.kind !== "browser";

  const activeMacroButtons = macroButtons.filter((b) =>
    macros.some((m) => m.id === b.macroId)
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-vault-bg text-slate-100 overflow-hidden">
      {/* Ultra-slim Top Bar — all navigation lives inside the collapsible Sidebar (Ctrl+B) */}
      <header className="h-9 px-2 bg-vault-panel border-b border-vault-border flex items-center gap-1.5 shrink-0">
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          title={sidebarOpen ? "Hide Navigation Sidebar (Ctrl+B)" : "Show Navigation Sidebar (Ctrl+B)"}
          className={`flex items-center gap-1 px-1.5 py-1 rounded-md text-xs transition ${
            sidebarOpen ? "bg-vault-surface text-sky-400" : "hover:bg-vault-surface text-slate-300"
          }`}
        >
          {sidebarOpen ? (
            <PanelLeftClose className="w-4 h-4" />
          ) : (
            <PanelLeftOpen className="w-4 h-4" />
          )}
        </button>

        <div className="flex items-center gap-1.5 pr-2 border-r border-vault-border shrink-0">
          <ActLogo size={20} />
          <span className="font-bold text-xs tracking-tight hidden sm:inline">
            ACT <span className="text-sky-400">Vault</span>
          </span>
        </div>

        <form onSubmit={handleQuickConnect} className="flex-1 max-w-md flex items-center">
          <input
            value={quickConnect}
            onChange={(e) => setQuickConnect(e.target.value)}
            placeholder="Quick: user@host:22, ftp://, vnc://, telnet://, rdp://, https://"
            className="w-full bg-vault-bg border border-vault-border focus:border-sky-400 rounded-md px-2.5 py-1 text-[11px] outline-none"
          />
        </form>

        <div className="flex items-center gap-1 ml-auto shrink-0">
          {updateInfo?.update_available && (
            <button
              onClick={() => setUpdateModalOpen(true)}
              title={`Update to v${updateInfo.latest_version}`}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-semibold hover:bg-emerald-500/30"
            >
              <ArrowUpCircle className="w-3 h-3" /> v{updateInfo.latest_version}
            </button>
          )}
          {macroRunState?.running && (
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-semibold">
              <span className="max-w-[120px] truncate">
                {macroRunState.currentStep}/{macroRunState.totalSteps} {macroRunState.paused ? "PAUSED" : macroRunState.macroName}
              </span>
              <button
                onClick={togglePauseMacro}
                title={macroRunState.paused ? "Resume macro" : "Pause macro"}
                className="px-1 rounded hover:bg-emerald-500/25 text-amber-300"
              >
                {macroRunState.paused ? "▶" : "❚❚"}
              </button>
              <button
                onClick={stopMacro}
                title="Stop running macro"
                className="px-1 rounded hover:bg-rose-500/30 text-rose-300"
              >
                ■
              </button>
            </div>
          )}
          {recordingMacro && (
            <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 text-[10px] font-semibold animate-pulse">
              <Radio className="w-3 h-3" /> REC
            </span>
          )}
          {activeMacroButtons.length > 0 && (
            <button
              onClick={() => setShowMacroBar((v) => !v)}
              title="Toggle pinned macro quick bar"
              className={`p-1 rounded-md ${
                showMacroBar ? "bg-sky-500/20 text-sky-300" : "hover:bg-vault-surface text-slate-400"
              }`}
            >
              <Play className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => {
              setEditingSession(null);
              setSessionModalOpen(true);
            }}
            title="New Session"
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold"
          >
            <Plus className="w-3 h-3" /> Session
          </button>
          <button
            onClick={() => setShowFilePane((v) => !v)}
            title="Toggle Session Files Sidebar (SFTP / Local)"
            className={`p-1 rounded-md ${
              showFilePane ? "bg-sky-500/20 text-sky-300" : "hover:bg-vault-surface text-slate-300"
            }`}
          >
            <FolderTree className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void handleLock()}
            title="Lock Vault"
            className="p-1 rounded-md hover:bg-rose-500/20 text-slate-300 hover:text-rose-400"
          >
            <Lock className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {/* Left Collapsible Navigation & Sessions Sidebar (hidden by default; Ctrl+B) */}
        {sidebarOpen && (
          <aside className="w-64 shrink-0 bg-vault-panel border-r border-vault-border flex flex-col overflow-hidden">
            {/* Compact App Navigation moved into Sidebar */}
            <div className="p-2 border-b border-vault-border space-y-1.5">
              <div className="text-[9px] uppercase tracking-wider text-slate-500 font-semibold px-1">
                Tools & Workspace
              </div>
              <div className="grid grid-cols-3 gap-1 text-[10px]">
                {[
                  {
                    label: "Terminal",
                    icon: <Terminal className="w-3.5 h-3.5" />,
                    onClick: () =>
                      openTab({
                        id: `term-${crypto.randomUUID()}`,
                        title: shells[0]?.name ?? "PowerShell",
                        kind: "terminal",
                        protocol: "local_shell",
                        shell: shells[0],
                      }),
                  },
                  {
                    label: "Serial",
                    icon: <Cable className="w-3.5 h-3.5" />,
                    onClick: () => setSerialModalOpen(true),
                  },
                  {
                    label: "Browser",
                    icon: <Globe className="w-3.5 h-3.5" />,
                    onClick: () =>
                      openTab({
                        id: `browser-${crypto.randomUUID()}`,
                        title: "Browser",
                        kind: "browser",
                        url: "https://example.com",
                      }),
                  },
                  {
                    label: "FTP/TFTP",
                    icon: <HardDriveDownload className="w-3.5 h-3.5" />,
                    onClick: () =>
                      openSingletonTab({
                        id: "tool-fileservers",
                        title: "FTP / TFTP",
                        kind: "fileservers",
                      }),
                  },
                  {
                    label: "ISP Diagram",
                    icon: <GitBranch className="w-3.5 h-3.5 text-sky-400" />,
                    onClick: () =>
                      openSingletonTab({
                        id: "tool-diagram",
                        title: "ISP Architecture",
                        kind: "diagram",
                      }),
                  },
                  {
                    label: "Net Tools",
                    icon: <Network className="w-3.5 h-3.5" />,
                    onClick: () =>
                      openSingletonTab({ id: "tool-nettools", title: "Network Tools", kind: "nettools" }),
                  },
                  {
                    label: "Macros",
                    icon: <Play className="w-3.5 h-3.5" />,
                    onClick: () =>
                      openSingletonTab({ id: "tool-macros", title: "Macros", kind: "macros" }),
                  },
                  {
                    label: "Tunnels",
                    icon: <Waypoints className="w-3.5 h-3.5" />,
                    onClick: () =>
                      openSingletonTab({ id: "tool-tunnels", title: "Tunnels", kind: "tunnels" }),
                  },
                  {
                    label: "Creds",
                    icon: <KeyRound className="w-3.5 h-3.5" />,
                    onClick: () =>
                      openSingletonTab({ id: "tool-creds", title: "Credentials", kind: "credentials" }),
                  },
                  {
                    label: "Multi-Exec",
                    icon: <Send className="w-3.5 h-3.5" />,
                    active: multiExecOpen,
                    onClick: () => setMultiExecOpen(!multiExecOpen),
                  },
                  {
                    label: "Guide",
                    icon: <HelpCircle className="w-3.5 h-3.5" />,
                    onClick: () =>
                      openSingletonTab({ id: "tool-help", title: "Guide & Help", kind: "help" }),
                  },
                  {
                    label: "Settings",
                    icon: <Settings className="w-3.5 h-3.5" />,
                    onClick: () =>
                      openSingletonTab({ id: "tool-settings", title: "Settings", kind: "settings" }),
                  },
                ].map((nav) => (
                  <button
                    key={nav.label}
                    onClick={nav.onClick}
                    className={`flex flex-col items-center gap-0.5 py-1.5 px-1 rounded-lg border transition ${
                      nav.active
                        ? "bg-sky-500/20 border-sky-400/50 text-sky-300"
                        : "bg-vault-bg/70 border-vault-border/60 text-slate-300 hover:bg-vault-surface"
                    }`}
                  >
                    {nav.icon}
                    <span className="truncate max-w-full">{nav.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-4 border-b border-vault-border text-[10px] font-medium">
              {[
                { id: "sessions", label: "Sessions", icon: <Monitor className="w-3.5 h-3.5" /> },
                { id: "bookmarks", label: "Bookmarks", icon: <Bookmark className="w-3.5 h-3.5" /> },
                { id: "macros", label: "Macros", icon: <Play className="w-3.5 h-3.5" /> },
                { id: "snippets", label: "Snippets", icon: <Code2 className="w-3.5 h-3.5" /> },
              ].map((item) => (
                <button
                  key={item.id}
                  onClick={() => setSidebarTab(item.id as SidebarSection)}
                  className={`flex flex-col items-center gap-0.5 py-1.5 border-b-2 transition ${
                    sidebarTab === item.id
                      ? "border-sky-400 text-sky-400 bg-sky-500/5"
                      : "border-transparent text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </div>

            <div className="p-2 border-b border-vault-border flex items-center gap-1.5">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${sidebarTab}...`}
                className="flex-1 bg-vault-bg border border-vault-border rounded-md px-2.5 py-1 text-xs outline-none focus:border-red-500"
              />
              {sidebarTab === "sessions" && (
                <button
                  onClick={() => setShowFolderInput((v) => !v)}
                  title="New folder"
                  className="p-1.5 rounded hover:bg-vault-surface text-slate-400"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {showFolderInput && sidebarTab === "sessions" && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newFolderName.trim()) return;
                  await api.createFolder(newFolderName.trim());
                  setNewFolderName("");
                  setShowFolderInput(false);
                  await loadVaultData();
                }}
                className="p-2 border-b border-vault-border flex gap-1.5"
              >
                <input
                  autoFocus
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Folder name"
                  className="flex-1 bg-vault-bg border border-vault-border rounded px-2 py-1 text-xs outline-none"
                />
                <button className="px-2 py-1 rounded bg-red-600 text-white text-xs font-semibold">
                  Add
                </button>
              </form>
            )}

            <div className="flex-1 overflow-auto p-2 space-y-1">
              {sidebarTab === "sessions" && (
                <>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 px-2 pt-1 pb-0.5">
                    Local Shells
                  </div>
                  {shells.map((sh) => (
                    <button
                      key={sh.id}
                      onClick={() =>
                        openTab({
                          id: `term-${crypto.randomUUID()}`,
                          title: sh.name,
                          kind: "terminal",
                          protocol: "local_shell",
                          shell: sh,
                        })
                      }
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-xs text-slate-200 hover:bg-vault-surface"
                    >
                      <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate">{sh.name}</span>
                    </button>
                  ))}

                  <div className="text-[10px] uppercase tracking-wider text-slate-500 px-2 pt-3 pb-0.5 flex items-center justify-between">
                    <span>Folders & Sessions ({filteredSessions.length})</span>
                    {draggingSessionId && (
                      <span className="text-sky-400 normal-case">Drop on folder</span>
                    )}
                  </div>

                  {/* Folder Tree */}
                  {folders.map((folder) => {
                    const folderSessions = filteredSessions.filter(
                      (s) => s.folder_id === folder.id
                    );
                    const collapsed = Boolean(collapsedFolders[folder.id]);
                    const isDrop = dropFolderTarget === folder.id;
                    return (
                      <div
                        key={folder.id}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropFolderTarget(folder.id);
                        }}
                        onDragLeave={() => {
                          if (dropFolderTarget === folder.id) setDropFolderTarget(null);
                        }}
                        onDrop={async (e) => {
                          e.preventDefault();
                          const sid = e.dataTransfer.getData("text/session-id") || draggingSessionId;
                          setDropFolderTarget(null);
                          setDraggingSessionId(null);
                          if (!sid) return;
                          await api.moveSessionToFolder(sid, folder.id);
                          await loadVaultData();
                          pushToast(`Moved session to "${folder.name}"`, "success");
                        }}
                        className={`rounded-lg border transition ${
                          isDrop
                            ? "border-sky-400 bg-sky-500/15"
                            : "border-transparent"
                        }`}
                      >
                        <div className="group flex items-center gap-1 px-1.5 py-1 rounded-lg hover:bg-vault-surface text-xs">
                          <button
                            onClick={() =>
                              setCollapsedFolders((prev) => ({
                                ...prev,
                                [folder.id]: !prev[folder.id],
                              }))
                            }
                            className="flex-1 flex items-center gap-1.5 text-left min-w-0"
                          >
                            {collapsed ? (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            )}
                            {collapsed ? (
                              <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            ) : (
                              <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            )}
                            <span className="truncate font-semibold text-slate-200">
                              {folder.name}
                            </span>
                            <span className="text-[10px] text-slate-500 ml-auto shrink-0">
                              {folderSessions.length}
                            </span>
                          </button>
                          <button
                            onClick={async () => {
                              const next = window.prompt("Rename folder:", folder.name);
                              if (!next?.trim() || next.trim() === folder.name) return;
                              await api.renameFolder(folder.id, next.trim());
                              await loadVaultData();
                            }}
                            title="Rename folder"
                            className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-sky-300"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            onClick={async () => {
                              if (
                                !window.confirm(
                                  `Delete folder "${folder.name}"? Sessions inside will move to Unfiled.`
                                )
                              ) {
                                return;
                              }
                              await api.deleteFolder(folder.id);
                              await loadVaultData();
                            }}
                            title="Delete folder"
                            className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-rose-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>

                        {!collapsed && (
                          <div className="pl-4 space-y-0.5 pb-1">
                            {folderSessions.map((s) => (
                              <div
                                key={s.id}
                                draggable
                                onDragStart={(e) => {
                                  e.dataTransfer.setData("text/session-id", s.id);
                                  setDraggingSessionId(s.id);
                                }}
                                onDragEnd={() => {
                                  setDraggingSessionId(null);
                                  setDropFolderTarget(null);
                                }}
                                className="group flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-vault-surface text-xs cursor-grab active:cursor-grabbing"
                              >
                                <button
                                  onClick={() => void launchSession(s)}
                                  className="flex-1 flex items-center gap-1.5 text-left min-w-0"
                                >
                                  {s.favorite && (
                                    <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <div className="truncate text-slate-100 font-medium">{s.name}</div>
                                    <div className="truncate text-[10px] text-slate-500 font-mono">
                                      {s.protocol.toUpperCase()} • {s.host || "local"}
                                    </div>
                                  </div>
                                </button>
                                <select
                                  value={s.folder_id ?? ""}
                                  title="Move to folder"
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={async (e) => {
                                    const dest = e.target.value || null;
                                    await api.moveSessionToFolder(s.id, dest);
                                    await loadVaultData();
                                    pushToast("Session moved", "success");
                                  }}
                                  className="opacity-0 group-hover:opacity-100 w-4 h-4 bg-transparent text-[10px] cursor-pointer outline-none"
                                >
                                  <option value="">(Unfiled)</option>
                                  {folders.map((f) => (
                                    <option key={f.id} value={f.id}>
                                      {f.name}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  onClick={() => {
                                    setEditingSession(s);
                                    setSessionModalOpen(true);
                                  }}
                                  title="Edit / View Password"
                                  className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-amber-300"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                                <button
                                  onClick={() => setDeleteTarget(s)}
                                  title="Delete Session"
                                  className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-rose-400"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                            {folderSessions.length === 0 && (
                              <div className="text-[10px] text-slate-500 px-2 py-1 italic">
                                Drop sessions here
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Unfiled / Root Sessions Drop Zone */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDropFolderTarget("root");
                    }}
                    onDragLeave={() => {
                      if (dropFolderTarget === "root") setDropFolderTarget(null);
                    }}
                    onDrop={async (e) => {
                      e.preventDefault();
                      const sid = e.dataTransfer.getData("text/session-id") || draggingSessionId;
                      setDropFolderTarget(null);
                      setDraggingSessionId(null);
                      if (!sid) return;
                      await api.moveSessionToFolder(sid, null);
                      await loadVaultData();
                      pushToast("Moved session to Unfiled", "success");
                    }}
                    className={`rounded-lg border transition pt-1 ${
                      dropFolderTarget === "root"
                        ? "border-sky-400 bg-sky-500/15"
                        : "border-transparent"
                    }`}
                  >
                    {folders.length > 0 && (
                      <div className="text-[10px] uppercase tracking-wider text-slate-500 px-2 pb-0.5">
                        Unfiled ({filteredSessions.filter((s) => !s.folder_id).length})
                      </div>
                    )}
                    {filteredSessions
                      .filter((s) => !s.folder_id)
                      .map((s) => (
                        <div
                          key={s.id}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("text/session-id", s.id);
                            setDraggingSessionId(s.id);
                          }}
                          onDragEnd={() => {
                            setDraggingSessionId(null);
                            setDropFolderTarget(null);
                          }}
                          className="group flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-vault-surface text-xs cursor-grab active:cursor-grabbing"
                        >
                          <button
                            onClick={() => void launchSession(s)}
                            className="flex-1 flex items-center gap-2 text-left min-w-0"
                          >
                            {s.favorite && (
                              <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="truncate text-slate-100 font-medium">{s.name}</div>
                              <div className="truncate text-[10px] text-slate-500 font-mono">
                                {s.protocol.toUpperCase()} • {s.host || "local"}
                              </div>
                            </div>
                          </button>
                          {folders.length > 0 && (
                            <select
                              value={s.folder_id ?? ""}
                              title="Move to folder"
                              onClick={(e) => e.stopPropagation()}
                              onChange={async (e) => {
                                const dest = e.target.value || null;
                                await api.moveSessionToFolder(s.id, dest);
                                await loadVaultData();
                                pushToast("Session moved", "success");
                              }}
                              className="opacity-0 group-hover:opacity-100 w-4 h-4 bg-transparent text-[10px] cursor-pointer outline-none"
                            >
                              <option value="">(Unfiled)</option>
                              {folders.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.name}
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            onClick={() => {
                              setEditingSession(s);
                              setSessionModalOpen(true);
                            }}
                            title="Edit / View Password"
                            className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-amber-300"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => setDeleteTarget(s)}
                            title="Delete Session"
                            className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-rose-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                  </div>
                  {filteredSessions.length === 0 && (
                    <p className="text-[11px] text-slate-500 px-2 py-3">
                      No saved sessions yet. Click <span className="text-sky-400">+ Session</span> above.
                    </p>
                  )}
                </>
              )}

              {sidebarTab === "bookmarks" && (
                <>
                  {bookmarks
                    .filter(
                      (b) =>
                        !search ||
                        b.title.toLowerCase().includes(search.toLowerCase()) ||
                        b.url.toLowerCase().includes(search.toLowerCase())
                    )
                    .map((b) => (
                      <div
                        key={b.id}
                        className="group flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-vault-surface text-xs"
                      >
                        <button
                          onClick={() =>
                            openTab({
                              id: `browser-${crypto.randomUUID()}`,
                              title: b.title,
                              kind: "browser",
                              url: b.url,
                            })
                          }
                          className="flex-1 flex items-center gap-2 text-left min-w-0"
                        >
                          <Globe className="w-3.5 h-3.5 text-red-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="truncate text-slate-100">{b.title}</div>
                            <div className="truncate text-[10px] text-slate-500">{b.url}</div>
                          </div>
                        </button>
                        <button
                          onClick={() => void api.deleteBookmark(b.id).then(loadVaultData)}
                          className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                </>
              )}

              {sidebarTab === "macros" && (
                <>
                  <button
                    onClick={() =>
                      openSingletonTab({ id: "tool-macros", title: "Macros", kind: "macros" })
                    }
                    className="w-full mb-1.5 px-2.5 py-1.5 rounded-lg bg-red-600/15 border border-red-500/30 text-red-400 text-[11px] font-semibold hover:bg-red-600/25"
                  >
                    + Manage / Pin Macro Buttons
                  </button>
                  {macros
                    .filter(
                      (m) =>
                        !search || m.name.toLowerCase().includes(search.toLowerCase())
                    )
                    .map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-vault-surface text-xs"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="truncate font-medium text-slate-100">{m.name}</div>
                          <div className="text-[10px] text-slate-500">
                            {m.steps.length} step(s)
                          </div>
                        </div>
                        <button
                          onClick={() => void replayMacro(m)}
                          title="Run macro on active/checked terminal"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 text-[10px] font-semibold shrink-0"
                        >
                          <Play className="w-3 h-3" /> Run
                        </button>
                      </div>
                    ))}
                  {macros.length === 0 && (
                    <p className="text-[11px] text-slate-500 px-2 py-3">
                      No macros yet. Click Manage above to record or build one.
                    </p>
                  )}
                </>
              )}

              {sidebarTab === "snippets" && (
                <>
                  {snippets
                    .filter(
                      (sn) =>
                        !search ||
                        sn.name.toLowerCase().includes(search.toLowerCase()) ||
                        sn.command.toLowerCase().includes(search.toLowerCase())
                    )
                    .map((sn) => (
                      <button
                        key={sn.id}
                        onClick={() => {
                          if (activeTab?.kind === "terminal") {
                            void api.writeTerminal(activeTab.id, sn.command + "\r");
                          } else {
                            pushToast("Focus a terminal tab to run snippet", "info");
                          }
                        }}
                        className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-vault-surface text-xs space-y-0.5"
                      >
                        <div className="font-medium text-slate-100 truncate">{sn.name}</div>
                        <div className="font-mono text-[10px] text-red-400 truncate">
                          {sn.command}
                        </div>
                      </button>
                    ))}
                </>
              )}
            </div>

            {/* Compact Theme Picker inside Sidebar Footer */}
            <div className="p-2 border-t border-vault-border flex items-center gap-1.5 shrink-0">
              <Palette className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as ThemeId)}
                className="flex-1 bg-vault-bg border border-vault-border rounded px-2 py-1 text-[11px] outline-none cursor-pointer text-slate-200"
              >
                {THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </aside>
        )}

        {/* Main Workspace */}
        <main className="flex-1 flex flex-col overflow-hidden min-w-0">
          {/* Slim Tab bar with multi-tab close controls */}
          <div className="h-8 bg-vault-panel/80 border-b border-vault-border flex items-center shrink-0 relative">
            <div className="flex-1 flex items-center overflow-x-auto px-1 gap-1 h-full">
              {tabs.map((tab) => {
                const isActive = tab.id === activeTabId;
                return (
                  <div
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setCtxTab({ id: tab.id, x: e.clientX, y: e.clientY });
                    }}
                    className={`group flex items-center gap-2 px-3 py-1 rounded-t-lg text-xs cursor-pointer shrink-0 border-t-2 transition ${
                      isActive
                        ? "bg-vault-bg text-slate-100 border-red-500"
                        : "text-slate-400 border-transparent hover:bg-vault-surface"
                    }`}
                  >
                    {tab.kind === "terminal" && (
                      <input
                        type="checkbox"
                        checked={Boolean(tab.multiExec)}
                        title="Include in Multi-Execution broadcast"
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleTabMultiExec(tab.id)}
                        className="accent-red-500 w-3 h-3"
                      />
                    )}
                    <span className="max-w-[140px] truncate">{tab.title}</span>
                    {tab.sftpReady && (
                      <span className="text-[9px] px-1 rounded bg-emerald-500/20 text-emerald-300">
                        SFTP
                      </span>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                      className="text-slate-500 hover:text-slate-200"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            {tabs.length > 0 && (
              <div className="relative px-1.5 border-l border-vault-border shrink-0">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setTabMenuOpen((v) => !v);
                  }}
                  title="Tab close options"
                  className="p-1 rounded hover:bg-vault-surface text-slate-300"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
                {tabMenuOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-1 top-8 z-40 w-48 bg-vault-panel border border-vault-border rounded-lg shadow-2xl py-1 text-xs"
                  >
                    {activeTabId && (
                      <>
                        <button
                          onClick={() => {
                            closeTab(activeTabId);
                            setTabMenuOpen(false);
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-vault-surface text-slate-200"
                        >
                          Close Active Tab
                        </button>
                        <button
                          onClick={() => {
                            closeOtherTabs(activeTabId);
                            setTabMenuOpen(false);
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-vault-surface text-slate-200"
                        >
                          Close Other Tabs
                        </button>
                        <button
                          onClick={() => {
                            closeUnusedTabs();
                            setTabMenuOpen(false);
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-vault-surface text-slate-200"
                        >
                          Close Unused Tabs
                        </button>
                        <button
                          onClick={() => {
                            closeTabsToRight(activeTabId);
                            setTabMenuOpen(false);
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-vault-surface text-slate-200"
                        >
                          Close Tabs to Right
                        </button>
                      </>
                    )}
                    <div className="border-t border-vault-border my-1" />
                    <button
                      onClick={() => {
                        closeAllTabs();
                        setTabMenuOpen(false);
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-rose-500/20 text-rose-400 font-medium"
                    >
                      Close All Tabs ({tabs.length})
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Custom Macro Quick-Trigger Buttons Bar (hidden by default for max monitor space) */}
          {showMacroBar && activeMacroButtons.length > 0 && (
            <div className="px-2 py-0.5 bg-vault-panel/60 border-b border-vault-border flex items-center gap-1.5 overflow-x-auto shrink-0">
              <span className="text-[10px] uppercase tracking-wider text-slate-500 shrink-0">
                Macros:
              </span>
              {activeMacroButtons.map((btn) => {
                const macro = macros.find((m) => m.id === btn.macroId);
                if (!macro) return null;
                return (
                  <button
                    key={btn.macroId}
                    onClick={() => void replayMacro(macro)}
                    title={`Trigger macro: ${macro.name}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold text-white shrink-0 hover:opacity-90"
                    style={{ backgroundColor: btn.color }}
                  >
                    <Play className="w-2.5 h-2.5 fill-current" />
                    {btn.label}
                  </button>
                );
              })}
              <button
                onClick={() => setShowMacroBar(false)}
                className="ml-auto p-0.5 text-slate-400 hover:text-slate-100"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Content area */}
          <div className="flex-1 relative overflow-hidden">
            {tabs.length === 0 && (
              <div className="h-full flex flex-col items-center justify-center text-center p-8">
                <div className="mb-4 drop-shadow-xl">
                  <ActLogo size={68} />
                </div>
                <h2 className="text-xl font-bold text-slate-100">
                  Welcome to ACT <span className="text-red-500">Vault</span>
                </h2>
                <p className="text-xs text-slate-400 mt-1 max-w-md">
                  SSH/SFTP with session-synced files, FTP/TFTP servers, Serial COM, VNC, RDP,
                  isolated browser tabs, switch architecture diagrams, macros & custom trigger buttons.
                </p>
                <div className="flex flex-wrap justify-center gap-2 mt-5">
                  <button
                    onClick={() =>
                      openTab({
                        id: `term-${crypto.randomUUID()}`,
                        title: shells[0]?.name ?? "PowerShell",
                        kind: "terminal",
                        protocol: "local_shell",
                        shell: shells[0],
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
                  >
                    Open Local Terminal
                  </button>
                  <button
                    onClick={() =>
                      openSingletonTab({
                        id: "tool-diagram",
                        title: "Architecture Diagram",
                        kind: "diagram",
                      })
                    }
                    className="px-4 py-2 rounded-lg border border-vault-border hover:bg-vault-surface text-xs text-slate-200"
                  >
                    Switch Diagram
                  </button>
                  <button
                    onClick={() =>
                      openSingletonTab({
                        id: "tool-help",
                        title: "Guide & Help",
                        kind: "help",
                      })
                    }
                    className="px-4 py-2 rounded-lg border border-vault-border hover:bg-vault-surface text-xs text-slate-200"
                  >
                    Guide & Help
                  </button>
                </div>
              </div>
            )}

            {tabs.map((tab) => {
              const active = tab.id === activeTabId;
              if (tab.kind === "terminal") {
                return <XtermView key={tab.id} tab={tab} active={active} />;
              }
              if (tab.kind === "browser") {
                return <BrowserPane key={tab.id} tab={tab} active={active} />;
              }
              if (tab.kind === "vnc") {
                return <VncCanvas key={tab.id} tab={tab} active={active} />;
              }
              if (!active) return null;
              if (tab.kind === "ftp") {
                return (
                  <FileExplorer
                    key={tab.id}
                    mode="ftp"
                    tabId={tab.id}
                    title={tab.title}
                    onOverlayChange={setFileEditorOpen}
                  />
                );
              }
              if (tab.kind === "fileservers") return <FileServersPanel key={tab.id} />;
              if (tab.kind === "diagram") return <DiagramPanel key={tab.id} />;
              if (tab.kind === "nettools") return <NetToolsPanel key={tab.id} />;
              if (tab.kind === "macros") return <MacrosPanel key={tab.id} />;
              if (tab.kind === "tunnels") return <TunnelsPanel key={tab.id} />;
              if (tab.kind === "credentials") return <CredentialsPanel key={tab.id} />;
              if (tab.kind === "help") return <HelpPanel key={tab.id} />;
              if (tab.kind === "settings") return <SettingsPanel key={tab.id} />;
              return null;
            })}
          </div>

          {/* Multi-Execution Broadcast Bar */}
          {multiExecOpen && (
            <form
              onSubmit={handleBroadcast}
              className="h-10 px-3 bg-vault-panel border-t border-red-500/40 flex items-center gap-2 shrink-0"
            >
              <span className="text-[11px] font-semibold text-red-400 shrink-0">
                Multi-Exec ({tabs.filter((t) => t.kind === "terminal" && t.multiExec).length})
              </span>
              <input
                value={broadcastInput}
                onChange={(e) => setBroadcastInput(e.target.value)}
                placeholder="Type command to broadcast to all checked terminal tabs..."
                className="flex-1 bg-vault-bg border border-vault-border rounded px-2.5 py-1 text-xs font-mono outline-none focus:border-red-500"
              />
              <button className="px-3 py-1 rounded bg-red-600 text-white text-xs font-semibold">
                Send
              </button>
            </form>
          )}
        </main>

        {/* Session-Synced File Explorer Sidebar */}
        {shouldShowRightFiles && syncedFileMode && (
          <aside className="w-72 shrink-0 border-l border-vault-border bg-vault-panel overflow-hidden">
            <FileExplorer
              mode={syncedFileMode.mode}
              tabId={syncedFileMode.tabId}
              title={syncedFileMode.title}
              compact
              onOverlayChange={setFileEditorOpen}
            />
          </aside>
        )}
      </div>

      {/* Ultra-slim Status bar */}
      <footer className="h-5 px-2.5 bg-vault-panel border-t border-vault-border flex items-center justify-between text-[10px] text-slate-400 shrink-0">
        <div className="flex items-center gap-3">
          <span className="text-emerald-400">● Unlocked</span>
          <span>{auth.portable_mode ? "Portable" : "Desktop"}</span>
          {syncedFileMode && (
            <span className="text-sky-400">
              Files: {syncedFileMode.mode.toUpperCase()}
            </span>
          )}
          <span className="hidden md:inline text-slate-500">Ctrl+B: Sidebar</span>
        </div>
        <div>
          v0.7.4 • Tabs: {tabs.length} • Sessions: {sessions.length}
        </div>
      </footer>

      {/* Tab Right-Click Context Menu */}
      {ctxTab && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: ctxTab.x, top: ctxTab.y }}
          className="fixed z-50 w-44 bg-vault-panel border border-vault-border rounded-lg shadow-2xl py-1 text-xs"
        >
          <button
            onClick={() => {
              closeTab(ctxTab.id);
              setCtxTab(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-vault-surface text-slate-200"
          >
            Close Tab
          </button>
          <button
            onClick={() => {
              closeOtherTabs(ctxTab.id);
              setCtxTab(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-vault-surface text-slate-200"
          >
            Close Other Tabs
          </button>
          <button
            onClick={() => {
              closeTabsToRight(ctxTab.id);
              setCtxTab(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-vault-surface text-slate-200"
          >
            Close Tabs to Right
          </button>
          <div className="border-t border-vault-border my-1" />
          <button
            onClick={() => {
              closeAllTabs();
              setCtxTab(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-rose-500/20 text-rose-400 font-medium"
          >
            Close All Tabs
          </button>
        </div>
      )}

      {/* Delete Session Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-vault-panel border border-vault-border rounded-xl shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-rose-400" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Delete Session?</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Are you sure you want to permanently delete{" "}
                  <span className="font-semibold text-slate-100">
                    "{deleteTarget.name}"
                  </span>{" "}
                  and its saved credentials?
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-1.5 rounded-lg border border-vault-border text-xs text-slate-300 hover:bg-vault-surface"
              >
                Cancel
              </button>
              <button
                onClick={() => void confirmDeleteSession()}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs text-white font-semibold"
              >
                Delete Session
              </button>
            </div>
          </div>
        </div>
      )}

      {sessionModalOpen && (
        <SessionModal
          editing={editingSession}
          onClose={() => setSessionModalOpen(false)}
        />
      )}

      {serialModalOpen && (
        <SerialModal
          onConnect={openSerialTab}
          onClose={() => setSerialModalOpen(false)}
        />
      )}

      {/* Update Available Modal */}
      {updateModalOpen && updateInfo && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-vault-panel border border-vault-border rounded-xl shadow-2xl p-5 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <ArrowUpCircle className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">
                    Update Found — v{updateInfo.latest_version}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    A newer version is ready (installed: v{updateInfo.current_version}). Would you like to update now?
                  </p>
                </div>
              </div>
              <button
                onClick={() => setUpdateModalOpen(false)}
                className="text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {updateInfo.release_notes && (
              <pre className="bg-vault-bg border border-vault-border rounded-lg p-3 font-mono text-[11px] text-slate-300 whitespace-pre-wrap max-h-48 overflow-auto">
                {updateInfo.release_notes}
              </pre>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                onClick={() => setUpdateModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg border border-vault-border text-slate-300 hover:bg-vault-surface"
              >
                Later
              </button>
              {updateInfo.has_installer && (
                <button
                  disabled={installingUpdate}
                  onClick={async () => {
                    setInstallingUpdate(true);
                    try {
                      const msg = await api.downloadUpdateInstaller();
                      pushToast(msg, "success");
                      setUpdateModalOpen(false);
                    } catch (err) {
                      pushToast(extractErrorMessage(err), "error");
                    } finally {
                      setInstallingUpdate(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  {installingUpdate ? "Downloading update..." : "Update Now"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Dynamic Macro Prompt Input Modal */}
      {macroPrompt && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const val = promptValue;
              setPromptValue("");
              resolveMacroPrompt(val);
            }}
            className="w-full max-w-sm bg-vault-panel border border-vault-border rounded-xl shadow-2xl p-5 space-y-3 text-xs"
          >
            <div className="font-semibold text-sm text-slate-100">
              {macroPrompt.title}
            </div>
            <div className="text-[11px] text-slate-400 font-mono">
              Variable: {`{{${macroPrompt.varName}}}`}
            </div>
            <input
              autoFocus
              type={macroPrompt.masked ? "password" : "text"}
              value={promptValue}
              onChange={(e) => setPromptValue(e.target.value)}
              className="w-full bg-vault-bg border border-vault-border focus:border-sky-400 rounded-lg px-3 py-2 font-mono outline-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPromptValue("");
                  resolveMacroPrompt(null);
                }}
                className="px-3 py-1.5 rounded-lg border border-vault-border text-slate-300 hover:bg-vault-surface"
              >
                Cancel Macro
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
              >
                Continue
              </button>
            </div>
          </form>
        </div>
      )}

      <ToastStack toasts={toasts} dismiss={dismissToast} />
    </div>
  );
}

function ToastStack({
  toasts,
  dismiss,
}: {
  toasts: { id: string; message: string; tone: "info" | "success" | "error" }[];
  dismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-8 right-4 z-[60] flex flex-col gap-2 max-w-sm">
      {toasts.map((t) => (
        <div
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={`px-3.5 py-2.5 rounded-lg border text-xs shadow-xl cursor-pointer backdrop-blur ${
            t.tone === "error"
              ? "bg-rose-950/90 border-rose-500/40 text-rose-200"
              : t.tone === "success"
              ? "bg-emerald-950/90 border-emerald-500/40 text-emerald-200"
              : "bg-slate-900/95 border-vault-border text-slate-200"
          }`}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
