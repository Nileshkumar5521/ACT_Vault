import { useState } from "react";
import { writeText, readText, clear as clearClipboard } from "@tauri-apps/plugin-clipboard-manager";
import { X, Eye, EyeOff, Copy, Lock } from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import type { SessionItem, SessionProtocol } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

interface SessionModalProps {
  editing?: SessionItem | null;
  onClose: () => void;
}

const DEFAULT_PORTS: Record<SessionProtocol, number> = {
  ssh: 22,
  telnet: 23,
  rdp: 3389,
  vnc: 5900,
  ftp: 21,
  browser: 443,
  local_shell: 0,
  serial: 0,
};

export function SessionModal({ editing, onClose }: SessionModalProps) {
  const { folders, loadVaultData, pushToast } = useAppStore();
  const [name, setName] = useState(editing?.name ?? "");
  const [protocol, setProtocol] = useState<SessionProtocol>(editing?.protocol ?? "ssh");
  const [host, setHost] = useState(editing?.host ?? "");
  const [port, setPort] = useState<number>(editing?.port ?? 22);
  const [username, setUsername] = useState(editing?.username ?? "");
  const [password, setPassword] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [folderId, setFolderId] = useState<string>(editing?.folder_id ?? "");
  const [tagsText, setTagsText] = useState((editing?.tags ?? []).join(", "));
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [favorite, setFavorite] = useState(editing?.favorite ?? false);
  const [saving, setSaving] = useState(false);

  // Master-password gated reveal of existing saved password
  const [showRevealPrompt, setShowRevealPrompt] = useState(false);
  const [masterInput, setMasterInput] = useState("");
  const [revealedPw, setRevealedPw] = useState<string | null>(null);
  const [revealedHash, setRevealedHash] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.upsertSession({
        id: editing?.id ?? null,
        folder_id: folderId || null,
        name,
        protocol,
        host,
        port: Number(port) || DEFAULT_PORTS[protocol],
        username,
        password: password || null,
        private_key: privateKey || null,
        favorite,
        tags: tagsText
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        notes,
      });
      await loadVaultData();
      pushToast(editing ? "Session updated" : "Session saved to encrypted vault", "success");
      onClose();
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleRevealPassword = async () => {
    if (!editing?.id || !masterInput) return;
    setRevealing(true);
    try {
      const [secret, hash] = await api.revealSessionPassword(editing.id, masterInput);
      setRevealedPw(secret);
      setRevealedHash(hash);
      setShowRevealPrompt(false);
      setMasterInput("");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    } finally {
      setRevealing(false);
    }
  };

  const handleCopyRevealed = async () => {
    if (revealedPw === null || !revealedHash) return;
    await writeText(revealedPw);
    pushToast("Password copied — auto-clearing clipboard in 20s if unchanged", "success");
    const h = revealedHash;
    setTimeout(async () => {
      try {
        const cur = await readText();
        if (cur && (await api.hashSecretCheck(cur)) === h) {
          await clearClipboard();
        }
      } catch {
        // ignore
      }
    }, 20000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-vault-panel border border-vault-border rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-vault-border">
          <h2 className="text-sm font-semibold text-slate-100">
            {editing ? "Edit Session" : "New Session"}
          </h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-3.5 text-xs max-h-[82vh] overflow-auto">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-slate-300 mb-1">Session Name *</label>
              <input
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Prod Web 01"
                className="w-full bg-vault-bg border border-vault-border focus:border-red-500 rounded-lg px-3 py-2 outline-none"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Protocol</label>
              <select
                value={protocol}
                onChange={(e) => {
                  const p = e.target.value as SessionProtocol;
                  setProtocol(p);
                  setPort(DEFAULT_PORTS[p]);
                }}
                className="w-full bg-vault-bg border border-vault-border focus:border-red-500 rounded-lg px-2.5 py-2 outline-none"
              >
                <option value="ssh">SSH (+ SFTP)</option>
                <option value="ftp">FTP</option>
                <option value="rdp">RDP (mstsc)</option>
                <option value="vnc">VNC Canvas</option>
                <option value="telnet">Telnet</option>
                <option value="browser">Web / Device GUI</option>
                <option value="local_shell">Local Shell</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-slate-300 mb-1">
                {protocol === "browser" ? "URL" : "Host / IP"}
              </label>
              <input
                required={protocol !== "local_shell"}
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder={protocol === "browser" ? "https://192.168.1.1" : "10.0.0.10"}
                className="w-full bg-vault-bg border border-vault-border focus:border-red-500 rounded-lg px-3 py-2 outline-none"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Port</label>
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                className="w-full bg-vault-bg border border-vault-border focus:border-red-500 rounded-lg px-3 py-2 outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Username</label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin / root"
                className="w-full bg-vault-bg border border-vault-border focus:border-red-500 rounded-lg px-3 py-2 outline-none"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-slate-300">
                  Password{editing?.has_password ? " • saved" : ""}
                </label>
                {editing?.has_password && (
                  <button
                    type="button"
                    onClick={() => {
                      if (revealedPw !== null) {
                        setRevealedPw(null);
                      } else {
                        setShowRevealPrompt((v) => !v);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[10px] text-red-400 hover:text-red-300"
                  >
                    {revealedPw !== null ? (
                      <>
                        <EyeOff className="w-3 h-3" /> Hide
                      </>
                    ) : (
                      <>
                        <Eye className="w-3 h-3" /> View Saved
                      </>
                    )}
                  </button>
                )}
              </div>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={editing?.has_password ? "Leave blank to keep" : "Optional"}
                className="w-full bg-vault-bg border border-vault-border focus:border-red-500 rounded-lg px-3 py-2 outline-none"
              />
            </div>
          </div>

          {showRevealPrompt && (
            <div className="bg-vault-bg border border-red-500/40 rounded-lg p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-200 font-medium">
                <Lock className="w-3.5 h-3.5 text-red-400" /> Enter Master Password to view saved session password
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  autoFocus
                  value={masterInput}
                  onChange={(e) => setMasterInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleRevealPassword();
                    }
                  }}
                  placeholder="Master password..."
                  className="flex-1 bg-vault-panel border border-vault-border rounded px-2.5 py-1.5 outline-none"
                />
                <button
                  type="button"
                  disabled={revealing}
                  onClick={() => void handleRevealPassword()}
                  className="px-3 py-1.5 rounded bg-red-600 hover:bg-red-500 text-white font-semibold"
                >
                  {revealing ? "Verifying..." : "Unlock"}
                </button>
              </div>
            </div>
          )}

          {revealedPw !== null && (
            <div className="bg-vault-bg border border-emerald-500/40 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] text-emerald-400">Saved Password</div>
                <div className="font-mono text-xs text-slate-100 break-all select-text">
                  {revealedPw || "(empty)"}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyRevealed()}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
              >
                <Copy className="w-3 h-3" /> Copy
              </button>
            </div>
          )}

          {protocol === "ssh" && (
            <div>
              <label className="block text-slate-300 mb-1">
                SSH Private Key PEM (Encrypted){editing?.has_private_key ? " • saved" : ""}
              </label>
              <textarea
                rows={2}
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                placeholder={
                  editing?.has_private_key
                    ? "Leave blank to keep saved private key"
                    : "Optional -----BEGIN OPENSSH PRIVATE KEY-----"
                }
                className="w-full bg-vault-bg border border-vault-border focus:border-red-500 rounded-lg px-3 py-2 font-mono text-[10px] outline-none resize-none"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Folder</label>
              <select
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                className="w-full bg-vault-bg border border-vault-border focus:border-red-500 rounded-lg px-2.5 py-2 outline-none"
              >
                <option value="">(Root)</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Tags (comma separated)</label>
              <input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="prod, linux"
                className="w-full bg-vault-bg border border-vault-border focus:border-red-500 rounded-lg px-3 py-2 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-300 mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-vault-bg border border-vault-border focus:border-red-500 rounded-lg px-3 py-2 outline-none resize-none"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={favorite}
              onChange={(e) => setFavorite(e.target.checked)}
              className="accent-red-500"
            />
            Pin to Favorites
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-vault-border text-slate-300 hover:bg-vault-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Session"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
