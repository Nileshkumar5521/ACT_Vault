import { useEffect, useRef, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  Folder,
  FileText,
  FilePlus,
  FileEdit,
  ArrowUp,
  RotateCw,
  Upload,
  Download,
  FolderPlus,
  Trash2,
  Edit3,
  Shield,
  X,
  Save,
  HardDrive,
  Server,
  Search,
  WrapText,
} from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import type { FileEntry } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

export type FileMode = "local" | "sftp" | "ftp";

interface FileExplorerProps {
  mode: FileMode;
  tabId: string;
  title?: string;
  compact?: boolean;
  onOverlayChange?: (open: boolean) => void;
}

interface EditorState {
  path: string;
  name: string;
  content: string;
  original: string;
  isNew?: boolean;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function parentDir(path: string, mode: FileMode): string {
  if (mode === "local") {
    const cleaned = path.replace(/[\\/]+$/, "");
    const idx = Math.max(cleaned.lastIndexOf("\\"), cleaned.lastIndexOf("/"));
    if (idx <= 2) return cleaned.includes("\\") ? `${cleaned.slice(0, 2)}\\` : "/";
    return cleaned.slice(0, idx);
  }
  const cleaned = path.replace(/\/+$/, "");
  if (!cleaned || cleaned === "/") return "/";
  const idx = cleaned.lastIndexOf("/");
  return idx <= 0 ? "/" : cleaned.slice(0, idx);
}

function joinPath(dir: string, name: string, mode: FileMode): string {
  if (mode === "local") {
    const sep = dir.includes("\\") ? "\\" : "/";
    return `${dir.replace(/[\\/]+$/, "")}${sep}${name}`;
  }
  return dir === "/" ? `/${name}` : `${dir.replace(/\/+$/, "")}/${name}`;
}

function looksBinary(text: string): boolean {
  const sample = text.slice(0, 2000);
  let nulls = 0;
  for (let i = 0; i < sample.length; i++) {
    if (sample.charCodeAt(i) === 0) nulls++;
  }
  return nulls > 0;
}

export function FileExplorer({
  mode,
  tabId,
  title,
  compact = false,
  onOverlayChange,
}: FileExplorerProps) {
  const pushToast = useAppStore((s) => s.pushToast);
  const [cwd, setCwd] = useState(mode === "local" ? "" : mode === "sftp" ? "." : "/");
  const [pathInput, setPathInput] = useState(mode === "local" ? "" : "/");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [savingEditor, setSavingEditor] = useState(false);
  const [wordWrap, setWordWrap] = useState(false);
  const [fontSize, setFontSize] = useState(12.5);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const setEditorOpen = (val: EditorState | null) => {
    setEditor(val);
    setFindOpen(false);
    onOverlayChange?.(val !== null);
  };

  const loadDir = async (target?: string) => {
    const req = target !== undefined ? target : cwd;
    setLoading(true);
    setError(null);
    try {
      let res: [string, FileEntry[]];
      if (mode === "local") {
        res = await api.localListDir(req);
      } else if (mode === "sftp") {
        res = await api.sftpListDir(tabId, req);
      } else {
        res = await api.ftpListDir(tabId, req || undefined);
      }
      setCwd(res[0]);
      setPathInput(res[0]);
      setEntries(res[1]);
    } catch (err) {
      setError(extractErrorMessage(err));
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setEntries([]);
    setError(null);
    const initial = mode === "local" ? "" : mode === "sftp" ? "." : "/";
    setCwd(initial);
    setPathInput(initial === "." ? "/" : initial);
    void loadDir(initial);
  }, [mode, tabId]);

  const isDirty = editor !== null && editor.content !== editor.original;

  // Ctrl+S save & Ctrl+F find inside editor modal
  useEffect(() => {
    if (!editor) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveEditorFile();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFindOpen(true);
      } else if (e.key === "Escape") {
        if (findOpen) {
          setFindOpen(false);
        } else {
          tryCloseEditor();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor, findOpen]);

  const openFile = async (entry: FileEntry) => {
    if (entry.is_dir) {
      void loadDir(entry.path);
      return;
    }
    try {
      const content =
        mode === "local"
          ? await api.localReadText(entry.path)
          : mode === "sftp"
          ? await api.sftpReadText(tabId, entry.path)
          : await api.ftpReadText(tabId, entry.path);
      if (looksBinary(content)) {
        const proceed = window.confirm(
          `"${entry.name}" looks like a binary file. Opening and saving it as text may corrupt it. Open anyway?`
        );
        if (!proceed) return;
      }
      setEditorOpen({ path: entry.path, name: entry.name, content, original: content });
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const handleNewFile = () => {
    const name = window.prompt("New file name (e.g. config.txt, script.sh):");
    if (!name?.trim()) return;
    const target = joinPath(cwd, name.trim(), mode);
    setEditorOpen({
      path: target,
      name: name.trim(),
      content: "",
      original: "",
      isNew: true,
    });
  };

  const tryCloseEditor = () => {
    if (isDirty && !window.confirm("You have unsaved changes. Discard and close?")) {
      return;
    }
    setEditorOpen(null);
  };

  const writeContentToPath = async (targetPath: string, content: string) => {
    if (mode === "local") {
      await api.localWriteText(targetPath, content);
    } else if (mode === "sftp") {
      await api.sftpWriteText(tabId, targetPath, content);
    } else {
      await api.ftpWriteText(tabId, targetPath, content);
    }
  };

  const saveEditorFile = async () => {
    if (!editor) return;
    setSavingEditor(true);
    try {
      await writeContentToPath(editor.path, editor.content);
      setEditor({ ...editor, original: editor.content, isNew: false });
      pushToast(`Saved ${editor.name}`, "success");
      void loadDir();
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    } finally {
      setSavingEditor(false);
    }
  };

  const saveEditorAsCopy = async () => {
    if (!editor) return;
    const dest = await save({ defaultPath: editor.name });
    if (!dest) return;
    try {
      await api.saveTextFile(dest, editor.content);
      pushToast(`Saved local copy to ${dest}`, "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const handleReplaceAll = () => {
    if (!editor || !findText) return;
    const parts = editor.content.split(findText);
    const count = parts.length - 1;
    if (count === 0) {
      pushToast(`"${findText}" not found`, "info");
      return;
    }
    setEditor({ ...editor, content: parts.join(replaceText) });
    pushToast(`Replaced ${count} occurrence(s)`, "success");
  };

  const handleFindNext = () => {
    const el = textareaRef.current;
    if (!editor || !el || !findText) return;
    const start = el.selectionEnd ?? 0;
    let idx = editor.content.indexOf(findText, start);
    if (idx === -1) idx = editor.content.indexOf(findText, 0);
    if (idx === -1) {
      pushToast(`"${findText}" not found`, "info");
      return;
    }
    el.focus();
    el.setSelectionRange(idx, idx + findText.length);
  };

  const handleUpload = async () => {
    if (mode === "local") return;
    try {
      const selected = await open({ multiple: false });
      if (!selected || typeof selected !== "string") return;
      if (mode === "sftp") {
        await api.sftpUpload(tabId, selected, cwd);
      } else {
        await api.ftpUpload(tabId, selected, cwd);
      }
      pushToast("Upload complete", "success");
      void loadDir();
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const handleDownload = async (entry: FileEntry) => {
    if (mode === "local" || entry.is_dir) return;
    try {
      const dest = await save({ defaultPath: entry.name });
      if (!dest) return;
      if (mode === "sftp") {
        await api.sftpDownload(tabId, entry.path, dest);
      } else {
        await api.ftpDownload(tabId, entry.path, dest);
      }
      pushToast(`Downloaded ${entry.name}`, "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const handleMkdir = async () => {
    const name = window.prompt("New folder name:");
    if (!name?.trim()) return;
    const target = joinPath(cwd, name.trim(), mode);
    try {
      if (mode === "local") {
        await api.localMkdir(target);
      } else if (mode === "sftp") {
        await api.sftpMkdir(tabId, target);
      } else {
        await api.ftpMkdir(tabId, target);
      }
      pushToast("Folder created", "success");
      void loadDir();
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const handleRename = async (entry: FileEntry) => {
    const nextName = window.prompt("Rename to:", entry.name);
    if (!nextName?.trim() || nextName.trim() === entry.name) return;
    const dest = joinPath(cwd, nextName.trim(), mode);
    try {
      if (mode === "local") {
        await api.localRename(entry.path, dest);
      } else if (mode === "sftp") {
        await api.sftpRename(tabId, entry.path, dest);
      } else {
        await api.ftpRename(tabId, entry.path, dest);
      }
      pushToast("Renamed", "success");
      void loadDir();
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const handleDelete = async (entry: FileEntry) => {
    if (!window.confirm(`Delete "${entry.name}"?`)) return;
    try {
      if (mode === "local") {
        await api.localDelete(entry.path, entry.is_dir);
      } else if (mode === "sftp") {
        await api.sftpDelete(tabId, entry.path, entry.is_dir);
      } else {
        await api.ftpDelete(tabId, entry.path, entry.is_dir);
      }
      pushToast("Deleted", "success");
      void loadDir();
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const handleChmod = async (entry: FileEntry) => {
    if (mode !== "sftp") return;
    const val = window.prompt("Octal permissions (e.g. 644, 755):", entry.permissions ?? "644");
    if (!val?.trim()) return;
    const parsed = parseInt(val.trim(), 8);
    if (Number.isNaN(parsed)) {
      pushToast("Invalid octal mode", "error");
      return;
    }
    try {
      await api.sftpChmod(tabId, entry.path, parsed);
      pushToast(`Updated permissions to ${val.trim()}`, "success");
      void loadDir();
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const lineCount = editor ? editor.content.split("\n").length : 0;

  return (
    <div className="h-full flex flex-col bg-vault-panel overflow-hidden text-xs">
      <div className="px-2.5 py-2 border-b border-vault-border flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {mode === "local" ? (
            <HardDrive className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <Server className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          )}
          <span className="font-semibold text-slate-200 truncate">
            {title ?? (mode === "sftp" ? "SFTP Files" : mode === "ftp" ? "FTP Files" : "Local Files")}
          </span>
          <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-vault-bg text-slate-400 border border-vault-border shrink-0">
            {mode}
          </span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={() => void loadDir(parentDir(cwd, mode))}
            title="Parent directory"
            className="p-1 rounded hover:bg-vault-surface text-slate-300"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void loadDir()}
            title="Refresh"
            className="p-1 rounded hover:bg-vault-surface text-slate-300"
          >
            <RotateCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            onClick={handleNewFile}
            title="Create new file"
            className="p-1 rounded hover:bg-vault-surface text-emerald-400"
          >
            <FilePlus className="w-3.5 h-3.5" />
          </button>
          {mode !== "local" && (
            <button
              onClick={() => void handleUpload()}
              title="Upload file"
              className="p-1 rounded hover:bg-vault-surface text-sky-400"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => void handleMkdir()}
            title="New folder"
            className="p-1 rounded hover:bg-vault-surface text-slate-300"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void loadDir(pathInput);
        }}
        className="px-2 py-1.5 border-b border-vault-border shrink-0"
      >
        <input
          value={pathInput}
          onChange={(e) => setPathInput(e.target.value)}
          placeholder="Path..."
          className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 text-[11px] font-mono outline-none focus:border-sky-400"
        />
      </form>

      <div className="flex-1 overflow-auto p-1.5 space-y-0.5">
        {error && (
          <div className="m-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-300">
            {error}
          </div>
        )}
        {!error &&
          entries.map((entry) => (
            <div
              key={entry.path}
              className="group flex items-center gap-1.5 px-2 py-1 rounded hover:bg-vault-surface transition"
            >
              <button
                onClick={() => void openFile(entry)}
                title={entry.is_dir ? "Open folder" : "Click to view & edit file"}
                className="flex-1 flex items-center gap-1.5 text-left min-w-0"
              >
                {entry.is_dir ? (
                  <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
                <span className="truncate text-slate-200">{entry.name}</span>
              </button>
              {!compact && (
                <span className="text-[10px] text-slate-500 font-mono shrink-0">
                  {entry.is_dir ? "DIR" : formatSize(entry.size)}
                </span>
              )}
              {!compact && entry.permissions && (
                <span className="text-[10px] text-slate-500 font-mono shrink-0">
                  {entry.permissions}
                </span>
              )}
              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 shrink-0">
                {!entry.is_dir && (
                  <button
                    onClick={() => void openFile(entry)}
                    title="Edit file"
                    className="p-0.5 text-emerald-400 hover:text-emerald-300"
                  >
                    <FileEdit className="w-3 h-3" />
                  </button>
                )}
                {mode !== "local" && !entry.is_dir && (
                  <button
                    onClick={() => void handleDownload(entry)}
                    title="Download"
                    className="p-0.5 text-slate-400 hover:text-sky-300"
                  >
                    <Download className="w-3 h-3" />
                  </button>
                )}
                {mode === "sftp" && (
                  <button
                    onClick={() => void handleChmod(entry)}
                    title="Chmod"
                    className="p-0.5 text-slate-400 hover:text-amber-300"
                  >
                    <Shield className="w-3 h-3" />
                  </button>
                )}
                <button
                  onClick={() => void handleRename(entry)}
                  title="Rename"
                  className="p-0.5 text-slate-400 hover:text-slate-200"
                >
                  <Edit3 className="w-3 h-3" />
                </button>
                <button
                  onClick={() => void handleDelete(entry)}
                  title="Delete"
                  className="p-0.5 text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        {!error && !loading && entries.length === 0 && (
          <div className="text-[11px] text-slate-500 text-center py-6">Empty folder</div>
        )}
      </div>

      {/* Built-in File Editor Modal */}
      {editor && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-5xl h-[86vh] bg-vault-panel border border-vault-border rounded-xl flex flex-col shadow-2xl overflow-hidden">
            {/* Editor Header */}
            <div className="px-4 py-2.5 border-b border-vault-border flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <FileEdit className="w-4 h-4 text-sky-400 shrink-0" />
                <span className="text-xs font-mono text-slate-100 truncate">
                  {editor.path}
                </span>
                {isDirty && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold shrink-0">
                    Modified
                  </span>
                )}
                <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-vault-bg text-slate-400 border border-vault-border shrink-0">
                  {mode}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => setFindOpen((v) => !v)}
                  title="Find & Replace (Ctrl+F)"
                  className={`p-1.5 rounded-lg border text-xs ${
                    findOpen
                      ? "bg-sky-500/20 border-sky-500/40 text-sky-300"
                      : "border-vault-border hover:bg-vault-surface text-slate-300"
                  }`}
                >
                  <Search className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setWordWrap((w) => !w)}
                  title="Toggle word wrap"
                  className={`p-1.5 rounded-lg border text-xs ${
                    wordWrap
                      ? "bg-sky-500/20 border-sky-500/40 text-sky-300"
                      : "border-vault-border hover:bg-vault-surface text-slate-300"
                  }`}
                >
                  <WrapText className="w-3.5 h-3.5" />
                </button>
                <div className="flex items-center border border-vault-border rounded-lg overflow-hidden">
                  <button
                    onClick={() => setFontSize((s) => Math.max(10, s - 1))}
                    className="px-2 py-1 hover:bg-vault-surface text-slate-300 text-[11px]"
                  >
                    A-
                  </button>
                  <button
                    onClick={() => setFontSize((s) => Math.min(20, s + 1))}
                    className="px-2 py-1 hover:bg-vault-surface text-slate-300 text-[11px] border-l border-vault-border"
                  >
                    A+
                  </button>
                </div>
                <button
                  onClick={() => void saveEditorAsCopy()}
                  title="Save a copy to local disk"
                  className="px-2.5 py-1.5 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200 text-xs"
                >
                  Save Copy
                </button>
                <button
                  disabled={savingEditor}
                  onClick={() => void saveEditorFile()}
                  title="Save file (Ctrl+S)"
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingEditor ? "Saving..." : editor.isNew ? "Create & Save" : "Save"}
                </button>
                <button
                  onClick={tryCloseEditor}
                  className="p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Find & Replace Bar */}
            {findOpen && (
              <div className="px-4 py-2 bg-vault-surface border-b border-vault-border flex items-center gap-2 flex-wrap text-xs">
                <input
                  autoFocus
                  value={findText}
                  onChange={(e) => setFindText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleFindNext();
                  }}
                  placeholder="Find text..."
                  className="bg-vault-bg border border-vault-border rounded px-2.5 py-1 font-mono w-48 outline-none focus:border-sky-400"
                />
                <input
                  value={replaceText}
                  onChange={(e) => setReplaceText(e.target.value)}
                  placeholder="Replace with..."
                  className="bg-vault-bg border border-vault-border rounded px-2.5 py-1 font-mono w-48 outline-none focus:border-sky-400"
                />
                <button
                  onClick={handleFindNext}
                  className="px-2.5 py-1 rounded border border-vault-border hover:bg-vault-panel text-slate-200"
                >
                  Find Next
                </button>
                <button
                  onClick={handleReplaceAll}
                  className="px-2.5 py-1 rounded bg-sky-500/20 border border-sky-500/40 text-sky-300 font-medium"
                >
                  Replace All
                </button>
              </div>
            )}

            {/* Line Numbers + Editor */}
            <div className="flex-1 flex overflow-hidden bg-vault-bg">
              <div
                ref={gutterRef}
                style={{ fontSize: `${fontSize}px`, lineHeight: 1.55 }}
                className="w-12 shrink-0 py-3 px-2 text-right font-mono text-slate-500 bg-vault-panel/50 border-r border-vault-border overflow-hidden select-none"
              >
                {Array.from({ length: lineCount }, (_, i) => (
                  <div key={i}>{i + 1}</div>
                ))}
              </div>
              <textarea
                ref={textareaRef}
                value={editor.content}
                onChange={(e) => setEditor({ ...editor, content: e.target.value })}
                onScroll={(e) => {
                  if (gutterRef.current) {
                    gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Tab") {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const start = el.selectionStart;
                    const end = el.selectionEnd;
                    const next =
                      editor.content.slice(0, start) + "  " + editor.content.slice(end);
                    setEditor({ ...editor, content: next });
                    requestAnimationFrame(() => {
                      el.selectionStart = el.selectionEnd = start + 2;
                    });
                  }
                }}
                style={{ fontSize: `${fontSize}px`, lineHeight: 1.55 }}
                className={`flex-1 w-full bg-vault-bg text-slate-100 font-mono p-3 outline-none resize-none ${
                  wordWrap ? "whitespace-pre-wrap" : "whitespace-pre overflow-x-auto"
                }`}
                spellCheck={false}
              />
            </div>

            {/* Editor Status Bar */}
            <div className="px-4 py-1.5 bg-vault-panel border-t border-vault-border flex items-center justify-between text-[10px] text-slate-400">
              <div>
                {lineCount} line(s) • {editor.content.length} chars • UTF-8
              </div>
              <div>Ctrl+S Save • Ctrl+F Find/Replace • Tab inserts 2 spaces</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
