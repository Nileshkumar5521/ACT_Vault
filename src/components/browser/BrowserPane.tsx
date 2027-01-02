import { useEffect, useRef, useState } from "react";
import { writeText, readText, clear as clearClipboard } from "@tauri-apps/plugin-clipboard-manager";
import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  ExternalLink,
  BookmarkPlus,
  Globe,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
  KeyRound,
  Plus,
  Trash2,
  Copy,
  Sparkles,
  User,
  X,
  Cookie,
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

function extractHost(raw: string): string {
  try {
    const u = new URL(raw.includes("://") ? raw : `https://${raw}`);
    return u.hostname.toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

function originMatches(savedOrigin: string, currentUrl: string): boolean {
  const curOrig = extractOrigin(currentUrl).toLowerCase();
  const savOrig = extractOrigin(savedOrigin).toLowerCase();
  if (curOrig === savOrig) return true;
  const curHost = extractHost(currentUrl);
  const savHost = extractHost(savedOrigin);
  if (!curHost || !savHost) return false;
  return curHost === savHost || curHost.endsWith(`.${savHost}`) || savHost.endsWith(`.${curHost}`);
}

export function BrowserPane({ tab, active }: BrowserPaneProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [urlInput, setUrlInput] = useState(tab.url ?? "https://example.com");
  const [liveUrl, setLiveUrl] = useState(tab.url ?? "https://example.com");
  const [zoom, setZoom] = useState(1);
  const [credsOpen, setCredsOpen] = useState(false);
  const [creds, setCreds] = useState<BrowserCredItem[]>([]);
  const [showAllCreds, setShowAllCreds] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newUser, setNewUser] = useState("");
  const [newPass, setNewPass] = useState("");
  const [newLabel, setNewLabel] = useState("");

  const overlayOpen = useAppStore((s) => s.overlayOpen);
  const setOverlayOpen = useAppStore((s) => s.setOverlayOpen);
  const { updateTabUrl, loadVaultData, pushToast } = useAppStore();

  const currentOrigin = extractOrigin(liveUrl || urlInput);

  const loadCreds = async () => {
    try {
      setCreds(await api.listBrowserCreds());
    } catch {
      // ignore
    }
  };

  // Load saved logins immediately so the cookie-style quick-select bar is ready on every page
  useEffect(() => {
    if (active) {
      void loadCreds();
    }
  }, [active, credsOpen]);

  // Periodically sync real URL from child WebView2 (so clicking links updates matching saved logins!)
  useEffect(() => {
    if (!active || overlayOpen || credsOpen) return;
    const poll = setInterval(() => {
      void api
        .browserGetUrl(tab.id)
        .then((u) => {
          if (u && u !== liveUrl && (u.startsWith("http://") || u.startsWith("https://"))) {
            setLiveUrl(u);
            setUrlInput(u);
            try {
              updateTabUrl(tab.id, u, new URL(u).hostname);
            } catch {
              // ignore
            }
          }
        })
        .catch(() => {});
    }, 1500);
    return () => clearInterval(poll);
  }, [active, overlayOpen, credsOpen, tab.id, liveUrl]);

  // Pause child WebView2 whenever the Saved Logins modal is open so native WebView2 doesn't cover it
  const toggleCredsModal = (open: boolean) => {
    setCredsOpen(open);
    setOverlayOpen(open);
    if (!open) {
      setEditingId(null);
      setNewUser("");
      setNewPass("");
      setNewLabel("");
    }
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
      setLiveUrl(finalUrl);
      let hostTitle = finalUrl;
      try {
        hostTitle = new URL(finalUrl).hostname;
      } catch {
        // ignore
      }
      updateTabUrl(tab.id, finalUrl, hostTitle);
      void loadCreds();
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const addBookmark = async () => {
    const targetUrl = liveUrl || urlInput;
    try {
      let title = targetUrl;
      try {
        title = new URL(targetUrl.startsWith("http") ? targetUrl : `https://${targetUrl}`).hostname;
      } catch {
        // ignore
      }
      await api.upsertBookmark({
        folder: "General",
        title,
        url: targetUrl,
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
        id: editingId,
        origin: currentOrigin,
        label: newLabel.trim() || extractHost(currentOrigin) || currentOrigin,
        username: newUser.trim(),
        password: newPass || null,
      });
      setEditingId(null);
      setNewUser("");
      setNewPass("");
      setNewLabel("");
      await loadCreds();
      pushToast(`Login saved for ${extractHost(currentOrigin)}`, "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const fillDirectly = async (cred: BrowserCredItem) => {
    try {
      await api.browserAutofillCred(tab.id, cred.id);
      pushToast(`Filled username & password for ${cred.username}`, "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const autofillFromModal = async (cred: BrowserCredItem) => {
    toggleCredsModal(false);
    setTimeout(() => {
      void fillDirectly(cred);
    }, 140);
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

  const siteCreds = creds.filter((c) => originMatches(c.origin, liveUrl || urlInput));
  const displayedCreds = showAllCreds ? creds : siteCreds;

  return (
    <div className={`w-full h-full flex flex-col bg-vault-bg ${active ? "flex" : "hidden"}`}>
      {/* Address Toolbar */}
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
          title="Manage saved logins (cookies & sessions persist automatically)"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 text-xs font-medium"
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span>Logins</span>
          {siteCreds.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-amber-400 text-slate-950 text-[10px] font-bold">
              {siteCreds.length}
            </span>
          )}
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
        <button onClick={() => void api.openExternalUrl(liveUrl || urlInput)} title="Open externally" className="flex items-center gap-1 px-2 py-1.5 rounded hover:bg-vault-surface text-slate-300 text-xs">
          <ExternalLink className="w-3.5 h-3.5" /> External
        </button>
      </div>

      {/* Inline Browser-Style Selectable Saved Logins Bar (never covered by WebView2!) */}
      <div className="px-3 py-1.5 bg-slate-900/90 border-b border-vault-border flex items-center gap-2 text-[11px] overflow-x-auto shrink-0">
        {siteCreds.length > 0 ? (
          <>
            <span className="flex items-center gap-1 text-emerald-300 font-medium shrink-0">
              <Sparkles className="w-3.5 h-3.5" /> Click to fill login:
            </span>
            {siteCreds.map((c) => (
              <button
                key={c.id}
                onClick={() => void fillDirectly(c)}
                title={`Click to write username "${c.username}" and password into this page`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 transition shrink-0"
              >
                <User className="w-3 h-3" />
                <span className="font-semibold">{c.username}</span>
                {c.label && c.label !== c.origin && c.label !== extractHost(c.origin) && (
                  <span className="text-emerald-400/80">({c.label})</span>
                )}
                {c.has_password && <span className="text-slate-400 font-mono">••••</span>}
              </button>
            ))}
            <button
              onClick={() => toggleCredsModal(true)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-vault-border text-slate-300 hover:bg-vault-surface shrink-0 ml-auto"
            >
              <Plus className="w-3 h-3" /> Manage
            </button>
          </>
        ) : (
          <>
            <span className="flex items-center gap-1.5 text-slate-400 shrink-0">
              <Cookie className="w-3.5 h-3.5 text-sky-400" />
              Cookies & sessions stay saved automatically.
            </span>
            <span className="hidden md:flex items-center gap-1 text-slate-500 shrink-0">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Save a username & password for quick 1-click autofill:
            </span>
            <button
              onClick={() => toggleCredsModal(true)}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 shrink-0 ml-auto"
            >
              <Plus className="w-3 h-3" /> Save Login for {extractHost(currentOrigin) || "this site"}
            </button>
          </>
        )}
      </div>

      {/* Native Child WebView2 Viewport */}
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
                  <Plus className="w-3.5 h-3.5 text-sky-400" />
                  {editingId ? "Update Login for" : "Save Login for"}{" "}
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
                    placeholder={editingId ? "New password (leave blank to keep)" : "Password (encrypted)"}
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
                  {editingId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(null);
                        setNewUser("");
                        setNewPass("");
                        setNewLabel("");
                      }}
                      className="px-3 py-1.5 rounded border border-vault-border text-slate-300 hover:bg-vault-surface"
                    >
                      Cancel
                    </button>
                  )}
                  <button type="submit" className="px-3.5 py-1.5 rounded bg-sky-500 text-slate-950 font-semibold">
                    {editingId ? "Update" : "Save Login"}
                  </button>
                </div>
              </form>

              <div className="flex items-center justify-between">
                <span className="text-slate-400 font-medium">
                  {showAllCreds ? "All saved logins" : `Matching ${extractHost(currentOrigin)}`} ({displayedCreds.length})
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
                {displayedCreds.map((c) => (
                  <div key={c.id} className="bg-vault-bg border border-vault-border rounded-lg p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-100 truncate">{c.label}</div>
                      <div className="font-mono text-[11px] text-sky-400 truncate">
                        {c.username} {c.has_password && <span className="text-slate-500">• ••••••••</span>}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 truncate">{c.origin}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => void autofillFromModal(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-emerald-500 text-slate-950 font-semibold"
                      >
                        <Sparkles className="w-3 h-3" /> Fill
                      </button>
                      <button
                        onClick={() => {
                          setEditingId(c.id);
                          setNewUser(c.username);
                          setNewLabel(c.label);
                          setNewPass("");
                        }}
                        className="px-2 py-1.5 rounded border border-vault-border hover:bg-vault-surface text-slate-300"
                      >
                        Edit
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
                {displayedCreds.length === 0 && (
                  <div className="text-center text-slate-500 py-4">
                    No saved logins for this site yet. Add one above and it will appear in the 1-click bar above the browser.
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
