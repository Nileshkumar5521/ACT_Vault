import { useState } from "react";
import { Lock, KeyRound, Server, Eye, EyeOff, FolderOpen } from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import { useAppStore } from "../../stores/appStore";
import { ActLogo } from "../brand/ActLogo";

export function VaultLockScreen() {
  const { auth, setAuth, loadVaultData, pushToast } = useAppStore();
  const isInit = auth?.initialized ?? false;

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [authTab, setAuthTab] = useState<"local" | "ldap">("local");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (authTab === "ldap") {
      setError("LDAP authentication is a future slot. Unlock with your Local Master Password for now.");
      return;
    }
    if (!isInit) {
      if (password.length < 8) {
        setError("Master password must be at least 8 characters.");
        return;
      }
      if (password !== confirm) {
        setError("Passwords do not match.");
        return;
      }
    }
    setBusy(true);
    try {
      const status = isInit
        ? await api.unlockVault(password)
        : await api.initializeVault(password);
      setAuth(status);
      setPassword("");
      setConfirm("");
      await loadVaultData();
      pushToast(isInit ? "Vault unlocked" : "Encrypted vault created", "success");
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-screen w-screen bg-vault-bg flex items-center justify-center p-6 relative overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_25%_20%,rgba(229,25,45,0.14),transparent_45%),radial-gradient(circle_at_80%_80%,rgba(255,255,255,0.05),transparent_40%)]" />

      <div className="relative w-full max-w-md bg-vault-panel/95 border border-vault-border rounded-2xl shadow-2xl p-8 backdrop-blur">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="mb-3 drop-shadow-xl">
            <ActLogo size={60} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            ACT <span className="text-red-500">Vault</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            {isInit
              ? "Unlock your encrypted workspace"
              : "Create your local master password (AES-256-GCM + Argon2id)"}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 bg-vault-bg border border-vault-border rounded-lg mb-5">
          <button
            type="button"
            onClick={() => {
              setAuthTab("local");
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition ${
              authTab === "local"
                ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" /> Local Vault
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthTab("ldap");
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition ${
              authTab === "ldap"
                ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Server className="w-3.5 h-3.5" /> LDAP (Soon)
          </button>
        </div>

        {authTab === "local" ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {isInit ? "Master Password" : "New Master Password"}
              </label>
              <div className="relative">
                <input
                  type={showPw ? "text" : "password"}
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter at least 8 characters"
                  className="w-full bg-vault-bg border border-vault-border focus:border-sky-400 rounded-lg px-3 py-2.5 pr-10 text-sm text-slate-100 outline-none transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {!isInit && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Confirm Master Password
                </label>
                <input
                  type={showPw ? "text" : "password"}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Re-enter master password"
                  className="w-full bg-vault-bg border border-vault-border focus:border-sky-400 rounded-lg px-3 py-2.5 text-sm text-slate-100 outline-none transition"
                />
              </div>
            )}

            {error && (
              <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-semibold text-sm py-2.5 rounded-lg transition shadow-lg shadow-red-600/25"
            >
              <Lock className="w-4 h-4" />
              {busy
                ? isInit
                  ? "Deriving key & unlocking..."
                  : "Generating KEK/DEK vault..."
                : isInit
                ? "Unlock Vault"
                : "Create Encrypted Vault"}
            </button>
          </form>
        ) : (
          <div className="text-xs text-slate-300 bg-vault-bg border border-vault-border rounded-lg p-4 space-y-2">
            <p className="font-semibold text-sky-300">
              Enterprise LDAP / Active Directory (Planned)
            </p>
            <p className="text-slate-400 leading-relaxed">
              The vault uses a KEK/DEK key-wrapping schema ready for an LDAPS (636) /
              StartTLS (389) provider slot. Configure your directory placeholder inside
              Settings after unlocking locally.
            </p>
          </div>
        )}

        <div className="mt-6 pt-4 border-t border-vault-border flex items-center gap-2 text-[11px] text-slate-500">
          <FolderOpen className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate" title={auth?.vault_path}>
            {auth?.portable_mode ? "Portable Vault: " : "Vault: "}
            {auth?.vault_path ?? "Initializing..."}
          </span>
        </div>
      </div>
    </div>
  );
}
