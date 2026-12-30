import { useEffect, useRef, useState } from "react";
import { Channel } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { save } from "@tauri-apps/plugin-dialog";
import { Search, X, FileText } from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import { getTheme } from "../../lib/themes";
import type { WorkspaceTab } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

interface XtermViewProps {
  tab: WorkspaceTab;
  active: boolean;
}

export function XtermView({ tab, active }: XtermViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const startedRef = useRef(false);
  const lineBufRef = useRef("");

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [logging, setLogging] = useState(false);

  const appendRecordedStep = useAppStore((s) => s.appendRecordedStep);
  const updateTabMeta = useAppStore((s) => s.updateTabMeta);
  const pushToast = useAppStore((s) => s.pushToast);
  const themeId = useAppStore((s) => s.theme);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new Terminal({
      cursorBlink: true,
      fontFamily: '"Cascadia Code", "JetBrains Mono", Consolas, monospace',
      fontSize: 13.5,
      lineHeight: 1.2,
      scrollback: 10000,
      theme: {
        background: "#0b0f17",
        foreground: "#e2e8f0",
        cursor: "#38bdf8",
        selectionBackground: "rgba(56,189,248,0.28)",
        black: "#1e293b",
        red: "#f87171",
        green: "#4ade80",
        yellow: "#facc15",
        blue: "#60a5fa",
        magenta: "#c084fc",
        cyan: "#22d3ee",
        white: "#e2e8f0",
      },
    });

    const fit = new FitAddon();
    const search = new SearchAddon();
    term.loadAddon(fit);
    term.loadAddon(search);
    term.loadAddon(new WebLinksAddon());

    term.open(el);
    fit.fit();

    termRef.current = term;
    fitRef.current = fit;
    searchRef.current = search;

    const dataDisposable = term.onData((data) => {
      void api.writeTerminal(tab.id, data);

      // Capture macro lines on Enter when recording is active
      if (useAppStore.getState().recordingMacro) {
        if (data === "\r" || data === "\n") {
          const line = lineBufRef.current;
          if (line.trim().length > 0) {
            appendRecordedStep({ kind: "send", value: line, masked: false });
          }
          lineBufRef.current = "";
        } else if (data === "\u007f" || data === "\b") {
          lineBufRef.current = lineBufRef.current.slice(0, -1);
        } else if (data.length === 1 && data.charCodeAt(0) >= 32) {
          lineBufRef.current += data;
        }
      }
    });

    const resizeDisposable = term.onResize(({ cols, rows }) => {
      void api.resizeTerminal(tab.id, cols, rows);
    });

    const observer = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        fit.fit();
      }
    });
    observer.observe(el);

    if (!startedRef.current) {
      startedRef.current = true;
      const channel = new Channel<string>();
      channel.onmessage = (chunk) => {
        term.write(chunk);
      };

      const start = async () => {
        try {
          if (tab.protocol === "ssh" && tab.host) {
            const mode = await api.startSshTerminal(
              tab.id,
              tab.sessionId ?? null,
              tab.host,
              tab.port ?? 22,
              tab.username ?? "",
              term.cols,
              term.rows,
              channel
            );
            if (mode === "connected_sftp") {
              updateTabMeta(tab.id, { sftpReady: true });
            }
          } else if (tab.protocol === "telnet" && tab.host) {
            await api.startTelnetTerminal(tab.id, tab.host, tab.port ?? 23, channel);
          } else if (tab.protocol === "serial" && tab.serial) {
            await api.startSerialTerminal(tab.id, tab.serial, channel);
          } else if (tab.shell) {
            await api.startLocalShell(
              tab.id,
              tab.shell.program,
              tab.shell.args,
              term.cols,
              term.rows,
              channel
            );
          } else {
            await api.startLocalShell(
              tab.id,
              "powershell.exe",
              ["-NoLogo"],
              term.cols,
              term.rows,
              channel
            );
          }
        } catch (err) {
          term.writeln(`\r\n\x1b[31m[Error] ${extractErrorMessage(err)}\x1b[0m\r\n`);
        }
      };
      void start();
    }

    return () => {
      observer.disconnect();
      dataDisposable.dispose();
      resizeDisposable.dispose();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      searchRef.current = null;
    };
  }, [tab.id]);

  useEffect(() => {
    const t = getTheme(themeId).term;
    if (termRef.current) {
      termRef.current.options.theme = {
        ...termRef.current.options.theme,
        ...t,
      };
    }
  }, [themeId]);

  useEffect(() => {
    if (active) {
      setTimeout(() => {
        fitRef.current?.fit();
        termRef.current?.focus();
      }, 25);
    }
  }, [active]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (active && e.ctrlKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (active && e.key === "Escape" && searchOpen) {
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, searchOpen]);

  const toggleTranscript = async () => {
    if (logging) {
      await api.stopTranscript(tab.id);
      setLogging(false);
      updateTabMeta(tab.id, { transcriptActive: false });
      pushToast("Session transcript stopped", "info");
      return;
    }
    const dest = await save({
      defaultPath: `${tab.title.replace(/[^a-zA-Z0-9_-]/g, "_")}.cast`,
      filters: [
        { name: "Asciicast v2", extensions: ["cast"] },
        { name: "Plain Text Log", extensions: ["log", "txt"] },
      ],
    });
    if (!dest) return;
    try {
      const isCast = dest.toLowerCase().endsWith(".cast");
      await api.startTranscript(
        tab.id,
        dest,
        isCast,
        termRef.current?.cols ?? 80,
        termRef.current?.rows ?? 24
      );
      setLogging(true);
      updateTabMeta(tab.id, { transcriptActive: true });
      pushToast(`Recording session output to ${dest}`, "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  return (
    <div
      className={`relative w-full h-full bg-vault-bg ${
        active ? "block" : "hidden"
      }`}
    >
      <button
        onClick={() => void toggleTranscript()}
        title={logging ? "Stop session transcript logging" : "Record session transcript (.cast / .log)"}
        className={`absolute right-3 top-2 z-10 flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium border transition ${
          logging
            ? "bg-rose-500/20 border-rose-500/40 text-rose-300"
            : "bg-vault-panel/80 border-vault-border text-slate-400 hover:text-slate-100 opacity-60 hover:opacity-100"
        }`}
      >
        <FileText className="w-3 h-3" /> {logging ? "LOG ON" : "LOG"}
      </button>

      {searchOpen && (
        <div className="absolute right-4 top-3 z-20 flex items-center gap-1.5 bg-vault-panel border border-vault-border rounded-lg px-2.5 py-1.5 shadow-xl">
          <Search className="w-3.5 h-3.5 text-slate-400" />
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              searchRef.current?.findNext(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                if (e.shiftKey) {
                  searchRef.current?.findPrevious(searchQuery);
                } else {
                  searchRef.current?.findNext(searchQuery);
                }
              }
            }}
            placeholder="Find in terminal..."
            className="bg-transparent text-xs text-slate-100 outline-none w-44"
          />
          <button
            onClick={() => setSearchOpen(false)}
            className="text-slate-400 hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
}
