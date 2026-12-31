import { useEffect, useRef, useState } from "react";
import { writeText, readText, clear as clearClipboard } from "@tauri-apps/plugin-clipboard-manager";
import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  ExternalLink,
  BookmarkPlus,
  Globe,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
  KeyRound,
  Plus,
  Trash2,
  Copy,
  Sparkles,
  X,
} from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import type { BrowserCredItem, WorkspaceTab } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

interface BrowserPaneProps {
  tab: WorkspaceTab;
  active: boolean;
}

function extractOrigin(raw: string): string {
  try {
    const u = new URL(raw.includes("://") ? raw : `https://${raw}`);
    return u.origin;
  } catch {
    return raw.trim();
  }
}

export function BrowserPane({ tab, active }: BrowserPaneProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [urlInput, setUrlInput] = useState(tab.url ?? "https://example.com");
  const [zoom, setZoom] = useState(1);
  const [credsOpen, setCredsOpen] = useState(false);
  const [creds, setCreds] = useState<BrowserCredItem[]>([]);
  const [showAllCreds, setShowAllCreds] = useState(false);
  const [newUser, setNewUser] = useState("");
  const [newPass, setNewPass] = useState("");
  const [newLabel, setNewLabel] = useState("");

  const overlayOpen = useAppStore((s) => s.overlayOpen);
  const setOverlayOpen = useAppStore((s) => s.setOverlayOpen);
  const { updateTabUrl, loadVaultData, pushToast } = useAppStore();

  const currentOrigin = extractOrigin(urlInput);

  const loadCreds = async () => {
    try {
      setCreds(await api.listBrowserCreds());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (credsOpen) {
      void loadCreds();
    }
  }, [credsOpen]);

  // Pause child WebView2 whenever the Saved Logins modal is open so native WebView2 doesn't cover it
  const toggleCredsModal = (open: boolean) => {
    setCredsOpen(open);
    setOverlayOpen(open);
  };

  const applyZoom = async (next: number) => {
    const clamped = Math.min(3, Math.max(0.4, Number(next.toFixed(2))));
    setZoom(clamped);
    try {
      await api.browserSetZoom(tab.id, clamped);
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const getBounds = () => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0, width: 800, height: 500 };
    return {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.max(100, Math.round(rect.width)),
      height: Math.max(100, Math.round(rect.height)),
    };
  };

  useEffect(() => {
    if (!active || overlayOpen || credsOpen) {
      void api.browserSetVisible(tab.id, false);
      return;
    }

    let cancelled = false;
    const sync = async () => {
      try {
        const bounds = getBounds();
        if (!cancelled) {
          await api.browserOpen(tab.id, tab.url ?? urlInput, bounds);
        }
      } catch (err) {
        if (!cancelled) pushToast(extractErrorMessage(err), "error");
      }
    };
    const timer = setTimeout(() => void sync(), 40);

    const observer = new ResizeObserver(() => {
      if (!overlayOpen && !credsOpen && active) {
        void api.browserSetBounds(tab.id, getBounds());
      }
    });
    if (viewportRef.current) observer.observe(viewportRef.current);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      observer.disconnect();
      void api.browserSetVisible(tab.id, false);
    };
  }, [active, overlayOpen, credsOpen, tab.id]);

  const navigate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const finalUrl = await api.browserNavigate(tab.id, urlInput);
      setUrlInput(finalUrl);
      let hostTitle = finalUrl;
      try {
        hostTitle = new URL(finalUrl).hostname;
      } catch {
        // ignore
      }
      updateTabUrl(tab.id, finalUrl, hostTitle);
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const addBookmark = async () => {
    try {
      let title = urlInput;
      try {
        title = new URL(urlInput.startsWith("http") ? urlInput : `https://${urlInput}`).hostname;
      } catch {
        // ignore
      }
      await api.upsertBookmark({
        folder: "General",
        title,
        url: urlInput,
        tags: [],
        pinned: false,
      });
      await loadVaultData();
      pushToast("Bookmark saved", "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const saveLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUser.trim()) return;
    try {
      await api.upsertBrowserCred({
        origin: currentOrigin,
        label: newLabel.trim() || currentOrigin,
        username: newUser.trim(),
        password: newPass || null,
      });
      setNewUser("");
      setNewPass("");
      setNewLabel("");
      await loadCreds();
      pushToast(`Login saved (encrypted) for ${currentOrigin}`, "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const autofill = async (cred: BrowserCredItem) => {
    toggleCredsModal(false);
    // Allow native child webview to become visible first
    setTimeout(async () => {
      try {
        await api.browserAutofillCred(tab.id, cred.id);
        pushToast(`Auto-filled login for ${cred.username}`, "success");
      } catch (err) {
        pushToast(extractErrorMessage(err), "error");
      }
    }, 120);
  };

  const copyPass = async (cred: BrowserCredItem) => {
    try {
      const [pw, hash] = await api.copyBrowserCredPassword(cred.id);
      await writeText(pw);
      pushToast("Password copied — auto-clearing clipboard in 20s if unchanged", "success");
      setTimeout(async () => {
        try {
          const cur = await readText();
          if (cur && (await api.hashSecretCheck(cur)) === hash) {
            await clearClipboard();
          }
        } catch {
          // ignore
        }
      }, 20000);
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const matchingCreds = showAllCreds
    ? creds
    : creds.filter(
        (c) =>
          currentOrigin.toLowerCase().includes(c.origin.toLowerCase()) ||
          c.origin.toLowerCase().includes(currentOrigin.toLowerCase())
      );

  return (
    <div className={`w-full h-full flex flex-col bg-vault-bg ${active ? "flex" : "hidden"}`}>
      <div className="flex items-center gap-1.5 px-3 py-2 bg-vault-panel border-b border-vault-border">
        <button onClick={() => void api.browserAction(tab.id, "back")} title="Back" className="p-1.5 rounded hover:bg-vault-surface text-slate-300">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <button onClick={() => void api.browserAction(tab.id, "forward")} title="Forward" className="p-1.5 rounded hover:bg-vault-surface text-slate-300">
          <ArrowRight className="w-4 h-4" />
        </button>
        <button onClick={() => void api.browserAction(tab.id, "reload")} title="Reload" className="p-1.5 rounded hover:bg-vault-surface text-slate-300">
          <RotateCw className="w-4 h-4" />
        </button>

        <form onSubmit={navigate} className="flex-1 flex items-center gap-2 bg-vault-bg border border-vault-border focus-within:border-sky-400 rounded-lg px-2.5 py-1">
          <Globe className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <input
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://..."
            className="w-full bg-transparent text-xs text-slate-100 outline-none"
          />
        </form>

        <button
          onClick={() => toggleCredsModal(true)}
          title="Saved Logins & Autofill (encrypted in vault)"
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 text-xs font-medium"
        >
          <KeyRound className="w-3.5 h-3.5" /> Logins
        </button>

        <div className="flex items-center gap-0.5 px-1 border border-vault-border rounded-lg bg-vault-bg">
          <button onClick={() => void applyZoom(zoom - 0.1)} title="Zoom out" className="p-1 rounded hover:bg-vault-surface text-slate-300">
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => void applyZoom(1)} title="Reset zoom" className="px-1.5 text-[10px] font-mono text-slate-300 hover:text-sky-400">
            {Math.round(zoom * 100)}%
          </button>
          <button onClick={() => void applyZoom(zoom + 0.1)} title="Zoom in" className="p-1 rounded hover:bg-vault-surface text-slate-300">
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        <button onClick={() => void addBookmark()} title="Bookmark this URL" className="p-1.5 rounded hover:bg-vault-surface text-slate-300">
          <BookmarkPlus className="w-4 h-4" />
        </button>
        <button onClick={() => void api.openExternalUrl(urlInput)} title="Open externally" className="flex items-center gap-1 px-2 py-1.5 rounded hover:bg-vault-surface text-slate-300 text-xs">
          <ExternalLink className="w-3.5 h-3.5" /> External
        </button>
      </div>

      <div className="px-3 py-1 bg-slate-900/80 border-b border-vault-border flex items-center gap-1.5 text-[11px] text-slate-400">
        <ShieldAlert className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        Isolated child WebView2 — websites cannot read vault secrets; Autofill runs only when you click it.
      </div>

      <div ref={viewportRef} className="flex-1 relative bg-slate-950">
        {(overlayOpen || credsOpen) && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-500">
            Browser paused while dialog is open
          </div>
        )}
      </div>

      {/* Saved Browser Logins & Autofill Modal */}
      {credsOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-vault-panel border border-vault-border rounded-xl shadow-2xl overflow-hidden text-xs">
            <div className="px-4 py-3 border-b border-vault-border flex items-center justify-between">
              <div className="font-semibold text-sm flex items-center gap-2 text-slate-100">
                <KeyRound className="w-4 h-4 text-amber-400" /> Saved Browser Logins
              </div>
              <button onClick={() => toggleCredsModal(false)} className="text-slate-400 hover:text-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 max-h-[75vh] overflow-auto">
              <form onSubmit={saveLogin} className="bg-vault-bg border border-vault-border rounded-xl p-3 space-y-2.5">
                <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-sky-400" /> Save Login for{" "}
                  <span className="font-mono text-sky-400 truncate">{currentOrigin}</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    value={newUser}
                    onChange={(e) => setNewUser(e.target.value)}
                    placeholder="Username / Email"
                    className="bg-vault-panel border border-vault-border rounded px-2.5 py-1.5 outline-none"
                  />
                  <input
                    type="password"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    placeholder="Password (encrypted)"
                    className="bg-vault-panel border border-vault-border rounded px-2.5 py-1.5 outline-none"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="Label (optional, e.g. Firewall Admin)"
                    className="flex-1 bg-vault-panel border border-vault-border rounded px-2.5 py-1.5 outline-none"
                  />
                  <button type="submit" className="px-3.5 py-1.5 rounded bg-sky-500 text-slate-950 font-semibold">
                    Save Login
                  </button>
                </div>
              </form>

              <div className="flex items-center justify-between">
                <span className="text-slate-400 font-medium">
                  {showAllCreds ? "All saved logins" : `Matching ${currentOrigin}`} ({matchingCreds.length})
                </span>
                <label className="inline-flex items-center gap-1.5 text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAllCreds}
                    onChange={(e) => setShowAllCreds(e.target.checked)}
                    className="accent-sky-500"
                  />
                  Show all sites
                </label>
              </div>

              <div className="space-y-2">
                {matchingCreds.map((c) => (
                  <div key={c.id} className="bg-vault-bg border border-vault-border rounded-lg p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-100 truncate">{c.label}</div>
                      <div className="font-mono text-[11px] text-sky-400 truncate">{c.username}</div>
                      <div className="font-mono text-[10px] text-slate-500 truncate">{c.origin}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => void autofill(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-emerald-500 text-slate-950 font-semibold"
                      >
                        <Sparkles className="w-3 h-3" /> Auto-Fill
                      </button>
                      {c.has_password && (
                        <button
                          onClick={() => void copyPass(c)}
                          title="Copy password"
                          className="p-1.5 rounded border border-vault-border hover:bg-vault-surface text-slate-300"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => void api.deleteBrowserCred(c.id).then(loadCreds)}
                        title="Delete login"
                        className="p-1.5 rounded text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                {matchingCreds.length === 0 && (
                  <div className="text-center text-slate-500 py-4">
                    No saved logins for this site yet.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
