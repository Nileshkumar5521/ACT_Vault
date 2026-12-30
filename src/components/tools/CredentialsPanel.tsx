import { useState } from "react";
import { writeText, readText, clear as clearClipboard } from "@tauri-apps/plugin-clipboard-manager";
import { Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import { useAppStore } from "../../stores/appStore";

export function CredentialsPanel() {
  const { credentials, loadVaultData, pushToast } = useAppStore();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [description, setDescription] = useState("");
  const [reauthPw, setReauthPw] = useState("");
  const [copyingId, setCopyingId] = useState<string | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.upsertCredential({ name, username, description, password });
      setName("");
      setUsername("");
      setPassword("");
      setDescription("");
      await loadVaultData();
      pushToast("Credential profile encrypted & saved", "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const handleCopySecret = async (id: string) => {
    try {
      const [secret, secretHash] = await api.revealCredentialPassword(id, reauthPw);
      await writeText(secret);
      setCopyingId(null);
      setReauthPw("");
      pushToast("Password copied — auto-clearing clipboard in 20s if unchanged", "success");
      setTimeout(async () => {
        try {
          const current = await readText();
          if (current) {
            const currentHash = await api.hashSecretCheck(current);
            if (currentHash === secretHash) {
              await clearClipboard();
            }
          }
        } catch {
          // ignore
        }
      }, 20000);
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  return (
    <div className="h-full overflow-auto bg-vault-bg p-5 space-y-6 max-w-4xl">
      <form
        onSubmit={handleAdd}
        className="bg-vault-panel border border-vault-border rounded-xl p-4 space-y-3 text-xs"
      >
        <div className="font-semibold text-slate-200 flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-sky-400" /> Add Reusable Credential Profile
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Profile name (e.g. Prod Root)"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none focus:border-sky-400"
          />
          <input
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Username"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none focus:border-sky-400"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (encrypted with AES-256-GCM)"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none focus:border-sky-400"
          />
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Notes / description"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none focus:border-sky-400"
          />
        </div>
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
        >
          <Plus className="w-3.5 h-3.5" /> Save Credential
        </button>
      </form>

      <div className="space-y-2.5">
        {credentials.map((c) => (
          <div
            key={c.id}
            className="bg-vault-panel border border-vault-border rounded-xl p-4 flex flex-col gap-3 text-xs"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-slate-100">{c.name}</div>
                <div className="text-slate-400 font-mono">
                  {c.username} {c.description ? `• ${c.description}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {c.has_password && (
                  <button
                    onClick={() => setCopyingId(copyingId === c.id ? null : c.id)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy Password
                  </button>
                )}
                <button
                  onClick={() => void api.deleteCredential(c.id).then(loadVaultData)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {copyingId === c.id && (
              <div className="flex items-center gap-2 pt-2 border-t border-vault-border">
                <input
                  type="password"
                  autoFocus
                  value={reauthPw}
                  onChange={(e) => setReauthPw(e.target.value)}
                  placeholder="Re-enter master password to copy"
                  className="flex-1 bg-vault-bg border border-vault-border rounded-lg px-3 py-1.5 outline-none"
                />
                <button
                  onClick={() => void handleCopySecret(c.id)}
                  className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold"
                >
                  Confirm Copy
                </button>
              </div>
            )}
          </div>
        ))}
        {credentials.length === 0 && (
          <div className="text-xs text-slate-500 text-center py-8">
            No saved credential profiles yet.
          </div>
        )}
      </div>
    </div>
  );
}
