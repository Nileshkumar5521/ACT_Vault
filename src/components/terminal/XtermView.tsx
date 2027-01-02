import { useEffect, useRef, useState } from "react";
import { Channel } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { save } from "@tauri-apps/plugin-dialog";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Search, X, FileText, Copy } from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import { identifySpecialKey } from "../../lib/macros";
import { getTheme } from "../../lib/themes";
import type { WorkspaceTab } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

interface XtermViewProps {
  tab: WorkspaceTab;
  active: boolean;
}

// Balanced standard xterm ANSI palette — faithfully reflects SSH colors
// without neon/overly bright folder overrides.
const SSH_ANSI_PALETTE = {
  black: "#000000",
  red: "#cd3131",
  green: "#0dbc79",
  yellow: "#e5e510",
  blue: "#2472c8",
  magenta: "#bc3fbc",
  cyan: "#11a8cd",
  white: "#d4d4d4",
  brightBlack: "#666666",
  brightRed: "#f14c4c",
  brightGreen: "#23d18b",
  brightYellow: "#f5f543",
  brightBlue: "#3b8eea",
  brightMagenta: "#d670d6",
  brightCyan: "#29b8db",
  brightWhite: "#e5e5e5",
};

export function XtermView({ tab, active }: XtermViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const startedRef = useRef(false);
  const lastCopiedRef = useRef("");
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingChunkRef = useRef("");
  const lastRecTimeRef = useRef<number | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [logging, setLogging] = useState(false);
  const [copiedBadge, setCopiedBadge] = useState(false);

  const appendRecordedStep = useAppStore((s) => s.appendRecordedStep);
  const updateTabMeta = useAppStore((s) => s.updateTabMeta);
  const pushToast = useAppStore((s) => s.pushToast);
  const themeId = useAppStore((s) => s.theme);
  const recordingMacro = useAppStore((s) => s.recordingMacro);

  // Flush pending typed characters when macro recording stops
  useEffect(() => {
    if (!recordingMacro) {
      if (pendingChunkRef.current.length > 0) {
        useAppStore.getState().appendRecordedStepRaw({
          kind: "send",
          value: pendingChunkRef.current,
          masked: false,
          append_enter: false,
        });
        pendingChunkRef.current = "";
      }
      lastRecTimeRef.current = null;
    } else {
      pendingChunkRef.current = "";
      lastRecTimeRef.current = Date.now();
    }
  }, [recordingMacro]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const initialTermTheme = getTheme(themeId).term;
    const term = new Terminal({
      cursorBlink: true,
      fontFamily: '"Cascadia Code", "JetBrains Mono", Consolas, monospace',
      fontSize: 13.5,
      lineHeight: 1.2,
      scrollback: 10000,
      // Reflect SSH colors faithfully without artificially brightening bold folders
      drawBoldTextInBrightColors: false,
      minimumContrastRatio: 1,
      rightClickSelectsWord: false,
      theme: {
        ...SSH_ANSI_PALETTE,
        ...initialTermTheme,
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

    const flashCopied = () => {
      setCopiedBadge(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopiedBadge(false), 1100);
    };

    const copySelection = async () => {
      if (!term.hasSelection()) {
        lastCopiedRef.current = "";
        return;
      }
      const selected = term.getSelection();
      if (!selected || selected === lastCopiedRef.current) return;
      try {
        await writeText(selected);
        lastCopiedRef.current = selected;
        flashCopied();
      } catch {
        try {
          await navigator.clipboard.writeText(selected);
          lastCopiedRef.current = selected;
          flashCopied();
        } catch {
          // ignore clipboard errors
        }
      }
    };

    const selDisposable = term.onSelectionChange(() => {
      if (!term.hasSelection()) {
        lastCopiedRef.current = "";
      }
    });

    const handleMouseUp = () => {
      // Wait one tick so xterm finalizes double/triple-click or drag selection
      setTimeout(() => void copySelection(), 10);
    };

    const handleContextMenu = async (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      let pasted = "";
      try {
        pasted = (await readText()) ?? "";
      } catch {
        try {
          pasted = await navigator.clipboard.readText();
        } catch {
          pasted = "";
        }
      }
      if (pasted.length > 0) {
        // term.paste respects bracketed paste mode & triggers onData cleanly
        term.paste(pasted);
      }
      term.focus();
    };

    el.addEventListener("mouseup", handleMouseUp);
    el.addEventListener("contextmenu", handleContextMenu);

    const flushPendingSend = () => {
      if (pendingChunkRef.current.length > 0) {
        appendRecordedStep({
          kind: "send",
          value: pendingChunkRef.current,
          masked: false,
          append_enter: false,
        });
        pendingChunkRef.current = "";
      }
    };

    const dataDisposable = term.onData((data) => {
      void api.writeTerminal(tab.id, data);

      // Observe every exact move (keys, pauses, pastes, text) without auto-pressing Enter
      if (useAppStore.getState().recordingMacro) {
        const now = Date.now();
        const prev = lastRecTimeRef.current;
        if (prev !== null) {
          const elapsed = now - prev;
          if (elapsed >= 180) {
            flushPendingSend();
            appendRecordedStep({
              kind: "wait_ms",
              value: String(Math.min(10000, Math.round(elapsed))),
              masked: false,
            });
          }
        }
        lastRecTimeRef.current = now;

        // Strip bracketed paste wrappers if present when recording
        const cleanData = data.replace(/^\x1b\[200~/, "").replace(/\x1b\[201~$/, "");

        const special = identifySpecialKey(cleanData);
        if (special) {
          if (special === "Backspace" && pendingChunkRef.current.length > 0) {
            pendingChunkRef.current = pendingChunkRef.current.slice(0, -1);
          } else {
            flushPendingSend();
            appendRecordedStep({ kind: "key", value: special, masked: false });
          }
        } else {
          // Handle pasted multi-line/mixed chunks accurately without appending extra Enter
          let i = 0;
          while (i < cleanData.length) {
            const ch = cleanData[i];
            if (ch === "\r" || ch === "\n") {
              flushPendingSend();
              appendRecordedStep({ kind: "key", value: "Enter", masked: false });
              if (ch === "\r" && cleanData[i + 1] === "\n") i++;
            } else if (ch === "\t") {
              flushPendingSend();
              appendRecordedStep({ kind: "key", value: "Tab", masked: false });
            } else if (ch === "\x7f" || ch === "\b") {
              if (pendingChunkRef.current.length > 0) {
                pendingChunkRef.current = pendingChunkRef.current.slice(0, -1);
              } else {
                appendRecordedStep({ kind: "key", value: "Backspace", masked: false });
              }
            } else if (ch.charCodeAt(0) < 32) {
              flushPendingSend();
              const ctrlName = identifySpecialKey(ch);
              if (ctrlName) {
                appendRecordedStep({ kind: "key", value: ctrlName, masked: false });
              }
            } else {
              pendingChunkRef.current += ch;
            }
            i++;
          }
          // If this was a multi-character paste chunk, commit it immediately so order is clear
          if (cleanData.length > 1 && pendingChunkRef.current.length > 0) {
            flushPendingSend();
          }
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
      el.removeEventListener("mouseup", handleMouseUp);
      el.removeEventListener("contextmenu", handleContextMenu);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      observer.disconnect();
      selDisposable.dispose();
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
        ...SSH_ANSI_PALETTE,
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
      <div className="absolute right-3 top-2 z-10 flex items-center gap-1.5">
        {copiedBadge && (
          <span className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold bg-emerald-500/20 border border-emerald-500/40 text-emerald-300">
            <Copy className="w-2.5 h-2.5" /> Copied
          </span>
        )}
        <button
          onClick={() => void toggleTranscript()}
          title={logging ? "Stop session transcript logging" : "Record session transcript (.cast / .log)"}
          className={`flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium border transition ${
            logging
              ? "bg-rose-500/20 border-rose-500/40 text-rose-300"
              : "bg-vault-panel/80 border-vault-border text-slate-400 hover:text-slate-100 opacity-60 hover:opacity-100"
          }`}
        >
          <FileText className="w-3 h-3" /> {logging ? "LOG ON" : "LOG"}
        </button>
      </div>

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
