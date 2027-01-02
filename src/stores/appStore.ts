import { create } from "zustand";
import { api } from "../lib/ipc";
import { interpolateMacroVars, resolveKeyBytes } from "../lib/macros";
import { applyThemeToDom, type ThemeId } from "../lib/themes";
import type {
  AuthStatus,
  BookmarkItem,
  CredentialItem,
  Folder,
  MacroItem,
  MacroRunState,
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

function loadSidebarOpen(): boolean {
  try {
    return localStorage.getItem("act_vault_sidebar_open") === "1";
  } catch {
    return false;
  }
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

interface MacroPromptState {
  title: string;
  varName: string;
  masked: boolean;
  resolve: (value: string | null) => void;
}

// Module-level cancellation & pause tokens so running loops respond immediately
let macroCancelToken = 0;
let macroPausedFlag = false;

async function sleepCancellable(
  ms: number,
  token: number,
  checkPaused: () => boolean
): Promise<boolean> {
  const step = 40;
  let remaining = Math.max(0, ms);
  while (remaining > 0) {
    if (token !== macroCancelToken) return false;
    while (checkPaused()) {
      if (token !== macroCancelToken) return false;
      await new Promise((r) => setTimeout(r, 60));
    }
    const chunk = Math.min(step, remaining);
    await new Promise((r) => setTimeout(r, chunk));
    remaining -= chunk;
  }
  return token === macroCancelToken;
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
  macroRunState: MacroRunState | null;
  macroPrompt: MacroPromptState | null;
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
  stopMacro: () => void;
  togglePauseMacro: () => void;
  resolveMacroPrompt: (value: string | null) => void;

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
  appendRecordedStepRaw: (step: MacroStep) => void;
}

const initialTheme = loadTheme();
applyThemeToDom(initialTheme);

export const useAppStore = create<AppStore>((set, get) => ({
  auth: null,
  loadingAuth: true,
  theme: initialTheme,
  sidebarOpen: loadSidebarOpen(),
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
  macroRunState: null,
  macroPrompt: null,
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
  setSidebarOpen: (open) => {
    try {
      localStorage.setItem("act_vault_sidebar_open", open ? "1" : "0");
    } catch {
      // ignore
    }
    set({ sidebarOpen: open });
  },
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

  stopMacro: () => {
    macroCancelToken += 1;
    macroPausedFlag = false;
    const prompt = get().macroPrompt;
    if (prompt) prompt.resolve(null);
    set({ macroRunState: null, macroPrompt: null });
    get().pushToast("Macro stopped", "info");
  },

  togglePauseMacro: () => {
    macroPausedFlag = !macroPausedFlag;
    set((s) =>
      s.macroRunState
        ? { macroRunState: { ...s.macroRunState, paused: macroPausedFlag } }
        : {}
    );
  },

  resolveMacroPrompt: (value) => {
    const p = get().macroPrompt;
    if (p) {
      set({ macroPrompt: null });
      p.resolve(value);
    }
  },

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

    const token = ++macroCancelToken;
    macroPausedFlag = false;
    const targetIds = targets.map((t) => t.id);
    const primary = targets[0];
    const safeSpeed = Math.max(0.25, Math.min(4, speed));
    const totalLoops = loops <= 0 ? 0 : Math.min(999, loops); // 0 = infinite until stopped
    const steps = m.steps;

    const vars: Record<string, string> = {
      user: primary.username ?? "",
      host: primary.host ?? primary.title ?? "",
    };

    const setStatus = (
      currentLoop: number,
      currentStep: number,
      statusText: string
    ) => {
      if (token !== macroCancelToken) return;
      set({
        macroRunState: {
          macroId: m.id,
          macroName: m.name,
          running: true,
          paused: macroPausedFlag,
          currentStep,
          totalSteps: steps.length,
          currentLoop,
          totalLoops,
          statusText,
        },
      });
    };

    const waitIfPaused = async (): Promise<boolean> => {
      while (macroPausedFlag) {
        if (token !== macroCancelToken) return false;
        await new Promise((r) => setTimeout(r, 60));
      }
      return token === macroCancelToken;
    };

    const pollMatch = async (needle: string, timeoutMs: number): Promise<boolean> => {
      const deadline = Date.now() + Math.max(100, timeoutMs);
      while (Date.now() < deadline) {
        if (token !== macroCancelToken) return false;
        if (!(await waitIfPaused())) return false;
        const slice = Math.min(500, Math.max(100, deadline - Date.now()));
        const matched = await api.waitForTerminalText(primary.id, needle, slice);
        if (matched) return true;
      }
      return false;
    };

    pushToast(
      `Running "${m.name}" (${totalLoops === 0 ? "∞" : `${totalLoops}×`} @ ${safeSpeed}×) on ${targets.length} tab(s)`,
      "info"
    );

    const jumpCounts = new Map<number, number>();
    let loopNum = 1;

    try {
      while (totalLoops === 0 || loopNum <= totalLoops) {
        let idx = 0;
        let safetyCounter = 0;

        while (idx >= 0 && idx < steps.length) {
          if (token !== macroCancelToken) return;
          if (!(await waitIfPaused())) return;
          if (totalLoops !== 0 && ++safetyCounter > 10000) {
            pushToast("Macro halted: exceeded 10,000 dynamic steps", "error");
            return;
          }

          const step = steps[idx];
          setStatus(loopNum, idx + 1, `${step.kind}`);

          if (step.kind === "comment") {
            idx++;
            continue;
          }

          if (step.kind === "clear_buffer") {
            await api.clearTerminalOutputBuf(primary.id);
            idx++;
            continue;
          }

          if (step.kind === "set_var") {
            const name = (step.var_name ?? "var").trim();
            if (name) vars[name] = interpolateMacroVars(step.value, vars);
            idx++;
            continue;
          }

          if (step.kind === "prompt_input") {
            const varName = (step.var_name ?? "input").trim() || "input";
            const answer = await new Promise<string | null>((resolve) => {
              set({
                macroPrompt: {
                  title: step.value || `Enter value for ${varName}`,
                  varName,
                  masked: step.masked,
                  resolve,
                },
              });
            });
            if (token !== macroCancelToken || answer === null) {
              pushToast("Macro cancelled at input prompt", "info");
              return;
            }
            vars[varName] = answer;
            idx++;
            continue;
          }

          if (step.kind === "wait_ms") {
            const rawMs = Number(interpolateMacroVars(step.value, vars)) || 250;
            const delay = Math.max(10, Math.round(rawMs / safeSpeed));
            setStatus(loopNum, idx + 1, `Wait ${delay}ms`);
            if (!(await sleepCancellable(delay, token, () => macroPausedFlag))) return;
            idx++;
            continue;
          }

          if (step.kind === "wait_random") {
            const lo = Math.max(10, step.min_ms ?? 300);
            const hi = Math.max(lo, step.max_ms ?? 1200);
            const delay = Math.round((lo + Math.random() * (hi - lo)) / safeSpeed);
            setStatus(loopNum, idx + 1, `Random wait ${delay}ms`);
            if (!(await sleepCancellable(delay, token, () => macroPausedFlag))) return;
            idx++;
            continue;
          }

          if (step.kind === "send") {
            const text = interpolateMacroVars(step.value, vars);
            // NEVER force Enter unless user explicitly enabled append_enter!
            const payload = step.append_enter === true ? text + "\r" : text;
            if (payload.length > 0) {
              await api.broadcastTerminals(targetIds, payload);
            }
            idx++;
            continue;
          }

          if (step.kind === "key") {
            const bytes = resolveKeyBytes(step.value || "Enter");
            await api.broadcastTerminals(targetIds, bytes);
            idx++;
            continue;
          }

          if (step.kind === "hold") {
            const duration = Math.max(50, Math.round((step.duration_ms ?? 1000) / safeSpeed));
            const interval = Math.max(25, Math.round((step.interval_ms ?? 100) / safeSpeed));
            const bytes = resolveKeyBytes(interpolateMacroVars(step.value || "Down", vars));
            const endAt = Date.now() + duration;
            setStatus(loopNum, idx + 1, `Holding ${step.value} (${duration}ms)`);
            while (Date.now() < endAt) {
              if (token !== macroCancelToken) return;
              if (!(await waitIfPaused())) return;
              await api.broadcastTerminals(targetIds, bytes);
              if (!(await sleepCancellable(interval, token, () => macroPausedFlag))) return;
            }
            idx++;
            continue;
          }

          if (step.kind === "wait_for_text") {
            const needle = interpolateMacroVars(step.value, vars);
            const timeout = Math.max(200, step.timeout_ms ?? 15000);
            setStatus(loopNum, idx + 1, `Expect "${needle}"`);
            const ok = await pollMatch(needle, timeout);
            if (token !== macroCancelToken) return;
            if (ok) {
              idx++;
            } else {
              const action = step.on_timeout ?? "stop";
              if (action === "continue") {
                idx++;
              } else if (action === "retry") {
                const maxRetries = step.repeat_count ?? 2;
                const used = jumpCounts.get(idx) ?? 0;
                if (used < maxRetries) {
                  jumpCounts.set(idx, used + 1);
                  continue;
                }
                pushToast(`Expect "${needle}" failed after ${maxRetries} retries`, "error");
                return;
              } else if (action === "goto") {
                const dst = Math.max(1, Math.min(steps.length, step.target_step ?? 1)) - 1;
                idx = dst;
              } else if (action === "rerun") {
                idx = 0;
              } else {
                pushToast(`Timed out waiting for "${needle}"`, "error");
                return;
              }
            }
            continue;
          }

          if (step.kind === "expect_branch") {
            const needle = interpolateMacroVars(step.value, vars);
            const timeout = Math.max(200, step.timeout_ms ?? 8000);
            setStatus(loopNum, idx + 1, `Check "${needle}"`);
            const ok = await pollMatch(needle, timeout);
            if (token !== macroCancelToken) return;
            const action = ok ? step.on_match ?? "continue" : step.on_timeout ?? "stop";
            if (action === "send" && step.branch_value) {
              await api.broadcastTerminals(
                targetIds,
                interpolateMacroVars(step.branch_value, vars)
              );
              idx++;
            } else if (action === "goto") {
              const target1 = ok ? step.target_step ?? idx + 2 : step.else_step ?? step.target_step ?? 1;
              idx = Math.max(1, Math.min(steps.length, target1)) - 1;
            } else if (action === "rerun") {
              idx = 0;
            } else if (action === "stop") {
              pushToast(
                ok ? `Matched "${needle}" — stopping` : `Did not match "${needle}" — stopping`,
                ok ? "info" : "error"
              );
              return;
            } else {
              idx++;
            }
            continue;
          }

          if (step.kind === "rerun") {
            const maxRepeats = step.repeat_count ?? 1; // 0 = infinite
            const used = jumpCounts.get(idx) ?? 0;
            if (maxRepeats === 0 || used < maxRepeats) {
              jumpCounts.set(idx, used + 1);
              const delayMs = Math.max(0, Math.round((Number(step.value) || 0) / safeSpeed));
              if (delayMs > 0) {
                setStatus(loopNum, idx + 1, `Rerun wait ${delayMs}ms`);
                if (!(await sleepCancellable(delayMs, token, () => macroPausedFlag))) return;
              }
              idx = Math.max(1, Math.min(steps.length, step.target_step ?? 1)) - 1;
              continue;
            }
            jumpCounts.delete(idx);
            idx++;
            continue;
          }

          idx++;
        }

        jumpCounts.clear();
        loopNum++;
      }

      if (token === macroCancelToken) {
        pushToast(`Finished macro "${m.name}"`, "success");
      }
    } finally {
      if (token === macroCancelToken) {
        macroPausedFlag = false;
        set({ macroRunState: null, macroPrompt: null });
      }
    }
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
  appendRecordedStepRaw: (step) =>
    set((s) => ({ recordedSteps: [...s.recordedSteps, step] })),
}));
