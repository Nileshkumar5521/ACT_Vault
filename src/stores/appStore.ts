import { create } from "zustand";
import { api } from "../lib/ipc";
import { applyThemeToDom, type ThemeId } from "../lib/themes";
import type {
  AuthStatus,
  BookmarkItem,
  CredentialItem,
  Folder,
  MacroItem,
  MacroStep,
  MacroTriggerButton,
  SessionItem,
  ShellProfile,
  SnippetItem,
  TunnelItem,
  UpdateCheckResult,
  WorkspaceTab,
} from "../lib/types";

interface Toast {
  id: string;
  message: string;
  tone: "info" | "success" | "error";
}

function loadTheme(): ThemeId {
  try {
    const v = localStorage.getItem("act_vault_theme");
    if (v && v !== "act-red-dark" && v !== "act-red-light") {
      return applyThemeToDom(v);
    }
  } catch {
    // ignore
  }
  return "midnight-ocean";
}

function loadMacroButtons(): MacroTriggerButton[] {
  try {
    const raw = localStorage.getItem("act_vault_macro_buttons");
    if (raw) return JSON.parse(raw) as MacroTriggerButton[];
  } catch {
    // ignore
  }
  return [];
}

function saveMacroButtons(buttons: MacroTriggerButton[]) {
  try {
    localStorage.setItem("act_vault_macro_buttons", JSON.stringify(buttons));
  } catch {
    // ignore
  }
}

function cleanupTabBackend(tab: WorkspaceTab) {
  if (tab.kind === "terminal") {
    void api.closeTerminal(tab.id);
  } else if (tab.kind === "browser") {
    void api.browserClose(tab.id);
  } else if (tab.kind === "ftp") {
    void api.ftpClose(tab.id);
  } else if (tab.kind === "vnc") {
    void api.vncClose(tab.id);
  }
}

interface AppStore {
  auth: AuthStatus | null;
  loadingAuth: boolean;
  theme: ThemeId;
  sidebarOpen: boolean;
  macroButtons: MacroTriggerButton[];
  folders: Folder[];
  sessions: SessionItem[];
  credentials: CredentialItem[];
  snippets: SnippetItem[];
  macros: MacroItem[];
  bookmarks: BookmarkItem[];
  tunnels: TunnelItem[];
  shells: ShellProfile[];
  tabs: WorkspaceTab[];
  activeTabId: string | null;
  overlayOpen: boolean;
  multiExecOpen: boolean;
  recordingMacro: boolean;
  recordedSteps: MacroStep[];
  updateInfo: UpdateCheckResult | null;
  toasts: Toast[];

  setAuth: (auth: AuthStatus) => void;
  setUpdateInfo: (info: UpdateCheckResult | null) => void;
  setTheme: (theme: ThemeId) => void;
  setSidebarOpen: (open: boolean) => void;
  setOverlayOpen: (open: boolean) => void;
  setMultiExecOpen: (open: boolean) => void;
  toggleTabMultiExec: (tabId: string) => void;
  pushToast: (message: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: string) => void;

  pinMacroButton: (btn: MacroTriggerButton) => void;
  unpinMacroButton: (macroId: string) => void;
  replayMacro: (macro: MacroItem, speed?: number, loops?: number) => Promise<void>;

  loadAuth: () => Promise<void>;
  loadVaultData: () => Promise<void>;
  clearVaultData: () => void;

  openTab: (tab: WorkspaceTab) => void;
  closeTab: (id: string) => void;
  closeOtherTabs: (keepId: string) => void;
  closeUnusedTabs: () => void;
  closeTabsToRight: (tabId: string) => void;
  closeAllTabs: () => void;
  setActiveTab: (id: string) => void;
  updateTabUrl: (id: string, url: string, title?: string) => void;
  updateTabMeta: (id: string, patch: Partial<WorkspaceTab>) => void;

  startRecordingMacro: () => void;
  stopRecordingMacro: () => MacroStep[];
  appendRecordedStep: (step: MacroStep) => void;
}

const initialTheme = loadTheme();
applyThemeToDom(initialTheme);

export const useAppStore = create<AppStore>((set, get) => ({
  auth: null,
  loadingAuth: true,
  theme: initialTheme,
  sidebarOpen: true,
  macroButtons: loadMacroButtons(),
  folders: [],
  sessions: [],
  credentials: [],
  snippets: [],
  macros: [],
  bookmarks: [],
  tunnels: [],
  shells: [],
  tabs: [],
  activeTabId: null,
  overlayOpen: false,
  multiExecOpen: false,
  recordingMacro: false,
  recordedSteps: [],
  updateInfo: null,
  toasts: [],

  setAuth: (auth) => set({ auth }),
  setUpdateInfo: (updateInfo) => set({ updateInfo }),
  setTheme: (theme) => {
    const resolved = applyThemeToDom(theme);
    try {
      localStorage.setItem("act_vault_theme", resolved);
    } catch {
      // ignore
    }
    set({ theme: resolved });
  },
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setOverlayOpen: (open) => {
    set({ overlayOpen: open });
    if (open) {
      void api.browserHideAll();
    } else {
      const active = get().tabs.find((t) => t.id === get().activeTabId);
      if (active?.kind === "browser") {
        void api.browserSetVisible(active.id, true);
      }
    }
  },
  setMultiExecOpen: (open) => set({ multiExecOpen: open }),
  toggleTabMultiExec: (tabId) =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === tabId ? { ...t, multiExec: !t.multiExec } : t
      ),
    })),

  pushToast: (message, tone = "info") => {
    const id = crypto.randomUUID();
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, tone }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 4000);
  },
  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  pinMacroButton: (btn) =>
    set((s) => {
      const next = [
        ...s.macroButtons.filter((b) => b.macroId !== btn.macroId),
        btn,
      ];
      saveMacroButtons(next);
      return { macroButtons: next };
    }),
  unpinMacroButton: (macroId) =>
    set((s) => {
      const next = s.macroButtons.filter((b) => b.macroId !== macroId);
      saveMacroButtons(next);
      return { macroButtons: next };
    }),

  replayMacro: async (m, speed = 1, loops = 1) => {
    const { tabs, activeTabId, pushToast } = get();
    const multiTargets = tabs.filter((t) => t.kind === "terminal" && t.multiExec);
    const activeTerm = tabs.find((t) => t.id === activeTabId && t.kind === "terminal");
    const targets =
      multiTargets.length > 0 ? multiTargets : activeTerm ? [activeTerm] : [];
    if (targets.length === 0) {
      pushToast("Open or focus a terminal tab first to run a macro", "error");
      return;
    }
    const count = Math.max(1, Math.min(20, loops));
    pushToast(
      `Running "${m.name}" (${count}× @ ${speed}×) on ${targets.length} tab(s)`,
      "info"
    );
    for (let l = 0; l < count; l++) {
      for (const step of m.steps) {
        if (step.kind === "wait_ms") {
          const delay = Math.max(30, Math.round((Number(step.value) || 250) / speed));
          await new Promise((r) => setTimeout(r, delay));
        } else if (step.kind === "wait_for_text") {
          const ok = await api.waitForTerminalText(targets[0].id, step.value, 15000);
          if (!ok) {
            pushToast(`Timed out waiting for "${step.value}"`, "error");
            return;
          }
        } else if (step.kind === "send") {
          await api.broadcastTerminals(
            targets.map((t) => t.id),
            step.value + "\r"
          );
          await new Promise((r) => setTimeout(r, Math.max(40, Math.round(120 / speed))));
        }
      }
    }
    pushToast(`Finished macro "${m.name}"`, "success");
  },

  loadAuth: async () => {
    try {
      const auth = await api.getAuthStatus();
      set({ auth, loadingAuth: false });
      if (auth.unlocked) {
        await get().loadVaultData();
      }
    } catch {
      set({ loadingAuth: false });
    }
  },

  loadVaultData: async () => {
    const [
      folders,
      sessions,
      credentials,
      snippets,
      macros,
      bookmarks,
      tunnels,
      shells,
    ] = await Promise.all([
      api.listFolders(),
      api.listSessions(),
      api.listCredentials(),
      api.listSnippets(),
      api.listMacros(),
      api.listBookmarks(),
      api.listTunnels(),
      api.listShells(),
    ]);
    set({
      folders,
      sessions,
      credentials,
      snippets,
      macros,
      bookmarks,
      tunnels,
      shells,
    });
  },

  clearVaultData: () => {
    set({
      folders: [],
      sessions: [],
      credentials: [],
      snippets: [],
      macros: [],
      bookmarks: [],
      tunnels: [],
      tabs: [],
      activeTabId: null,
      recordingMacro: false,
      recordedSteps: [],
    });
  },

  openTab: (tab) =>
    set((s) => {
      const existing = s.tabs.find((t) => t.id === tab.id);
      if (existing) {
        return { activeTabId: existing.id };
      }
      return { tabs: [...s.tabs, tab], activeTabId: tab.id };
    }),

  closeTab: (id) => {
    const tab = get().tabs.find((t) => t.id === id);
    if (tab) cleanupTabBackend(tab);
    set((s) => {
      const nextTabs = s.tabs.filter((t) => t.id !== id);
      const nextActive =
        s.activeTabId === id
          ? nextTabs[nextTabs.length - 1]?.id ?? null
          : s.activeTabId;
      return { tabs: nextTabs, activeTabId: nextActive };
    });
  },

  closeOtherTabs: (keepId) => {
    const current = get().tabs;
    for (const t of current) {
      if (t.id !== keepId) cleanupTabBackend(t);
    }
    set({
      tabs: current.filter((t) => t.id === keepId),
      activeTabId: keepId,
    });
  },

  closeUnusedTabs: () => {
    const { tabs, activeTabId } = get();
    const keep = tabs.filter((t) => t.id === activeTabId);
    for (const t of tabs) {
      if (t.id !== activeTabId) cleanupTabBackend(t);
    }
    set({ tabs: keep, activeTabId: keep[0]?.id ?? null });
  },

  closeTabsToRight: (tabId) => {
    const { tabs, activeTabId } = get();
    const idx = tabs.findIndex((t) => t.id === tabId);
    if (idx < 0) return;
    const toRemove = tabs.slice(idx + 1);
    for (const t of toRemove) cleanupTabBackend(t);
    const keep = tabs.slice(0, idx + 1);
    const activeStillExists = keep.some((t) => t.id === activeTabId);
    set({
      tabs: keep,
      activeTabId: activeStillExists ? activeTabId : keep[keep.length - 1]?.id ?? null,
    });
  },

  closeAllTabs: () => {
    for (const t of get().tabs) cleanupTabBackend(t);
    set({ tabs: [], activeTabId: null });
  },

  setActiveTab: (id) => set({ activeTabId: id }),
  updateTabUrl: (id, url, title) =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === id ? { ...t, url, title: title ?? t.title } : t
      ),
    })),
  updateTabMeta: (id, patch) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    })),

  startRecordingMacro: () => set({ recordingMacro: true, recordedSteps: [] }),
  stopRecordingMacro: () => {
    const steps = get().recordedSteps;
    set({ recordingMacro: false });
    return steps;
  },
  appendRecordedStep: (step) =>
    set((s) =>
      s.recordingMacro ? { recordedSteps: [...s.recordedSteps, step] } : s
    ),
}));
