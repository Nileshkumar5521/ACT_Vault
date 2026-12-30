import { useEffect, useRef, useState } from "react";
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
} from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import type { WorkspaceTab } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

interface BrowserPaneProps {
  tab: WorkspaceTab;
  active: boolean;
}

export function BrowserPane({ tab, active }: BrowserPaneProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [urlInput, setUrlInput] = useState(tab.url ?? "https://example.com");
  const [zoom, setZoom] = useState(1);
  const overlayOpen = useAppStore((s) => s.overlayOpen);
  const { updateTabUrl, loadVaultData, pushToast } = useAppStore();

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
    if (!active || overlayOpen) {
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
      if (!overlayOpen && active) {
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
  }, [active, overlayOpen, tab.id]);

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

  return (
    <div className={`w-full h-full flex flex-col bg-vault-bg ${active ? "flex" : "hidden"}`}>
      <div className="flex items-center gap-1.5 px-3 py-2 bg-vault-panel border-b border-vault-border">
        <button
          onClick={() => void api.browserAction(tab.id, "back")}
          title="Back"
          className="p-1.5 rounded hover:bg-vault-surface text-slate-300"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <button
          onClick={() => void api.browserAction(tab.id, "forward")}
          title="Forward"
          className="p-1.5 rounded hover:bg-vault-surface text-slate-300"
        >
          <ArrowRight className="w-4 h-4" />
        </button>
        <button
          onClick={() => void api.browserAction(tab.id, "reload")}
          title="Reload"
          className="p-1.5 rounded hover:bg-vault-surface text-slate-300"
        >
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

        <div className="flex items-center gap-0.5 px-1 border border-vault-border rounded-lg bg-vault-bg">
          <button
            onClick={() => void applyZoom(zoom - 0.1)}
            title="Zoom out"
            className="p-1 rounded hover:bg-vault-surface text-slate-300"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void applyZoom(1)}
            title="Reset zoom to 100%"
            className="px-1.5 text-[10px] font-mono text-slate-300 hover:text-sky-400"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={() => void applyZoom(zoom + 0.1)}
            title="Zoom in"
            className="p-1 rounded hover:bg-vault-surface text-slate-300"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          onClick={() => void addBookmark()}
          title="Bookmark this URL"
          className="p-1.5 rounded hover:bg-vault-surface text-slate-300"
        >
          <BookmarkPlus className="w-4 h-4" />
        </button>
        <button
          onClick={() => void api.openExternalUrl(urlInput)}
          title="Open in default external browser (useful for self-signed TLS)"
          className="flex items-center gap-1 px-2 py-1.5 rounded hover:bg-vault-surface text-slate-300 text-xs"
        >
          <ExternalLink className="w-3.5 h-3.5" /> External
        </button>
      </div>

      <div className="px-3 py-1 bg-slate-900/80 border-b border-vault-border flex items-center gap-1.5 text-[11px] text-slate-400">
        <ShieldAlert className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        Isolated child WebView2 — no access to ACT Vault IPC, credentials, or local filesystem.
      </div>

      <div ref={viewportRef} className="flex-1 relative bg-slate-950">
        {overlayOpen && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-500">
            Browser paused while dialog is open
          </div>
        )}
      </div>
    </div>
  );
}
