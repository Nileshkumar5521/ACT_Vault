import { useEffect, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { Shield, Download, Server, Clock, Trash2, Palette, RefreshCw, ExternalLink } from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import { THEMES } from "../../lib/themes";
import { useAppStore } from "../../stores/appStore";

export function SettingsPanel() {
  const { auth, theme, setTheme, updateInfo, setUpdateInfo, loadAuth, pushToast } = useAppStore();
  const [appVersion, setAppVersion] = useState("0.7.1");
  const [hasGhToken, setHasGhToken] = useState(false);
  const [ghTokenInput, setGhTokenInput] = useState("");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [autoLock, setAutoLock] = useState(auth?.auto_lock_minutes ?? 15);
  const [ldapServer, setLdapServer] = useState(
    auth?.ldap_config.server_url ?? "ldaps://dc.example.local:636"
  );
  const [ldapBaseDn, setLdapBaseDn] = useState(
    auth?.ldap_config.base_dn ?? "DC=example,DC=local"
  );
  const [ldapBind, setLdapBind] = useState(
    auth?.ldap_config.bind_dn_template ?? "uid={username},ou=users,DC=example,DC=local"
  );
  const [knownHosts, setKnownHosts] = useState<[string, string, string, string][]>([]);

  const loadKnownHosts = async () => {
    try {
      setKnownHosts(await api.listKnownHosts());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadKnownHosts();
    void api.getAppVersion().then(setAppVersion).catch(() => {});
    void api.hasGithubToken().then(setHasGhToken).catch(() => {});
  }, []);

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    try {
      const res = await api.checkForUpdates();
      setUpdateInfo(res);
      if (res.update_available) {
        pushToast(`Update v${res.latest_version} is available!`, "success");
      } else {
        pushToast(`You are on the latest version (v${res.current_version})`, "info");
      }
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo?.asset_api_url || !updateInfo.asset_name) return;
    setDownloadingUpdate(true);
    try {
      const msg = await api.downloadUpdateInstaller(
        updateInfo.asset_api_url,
        updateInfo.asset_name
      );
      pushToast(msg, "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    } finally {
      setDownloadingUpdate(false);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.changeMasterPassword(currentPw, newPw);
      setCurrentPw("");
      setNewPw("");
      pushToast("Master password changed (DEK re-wrapped safely)", "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const exportBackup = async () => {
    try {
      const dest = await save({
        defaultPath: "act-vault-backup.db",
        filters: [{ name: "SQLite Vault Backup", extensions: ["db"] }],
      });
      if (dest) {
        await api.exportVaultBackup(dest);
        pushToast("Encrypted vault backup exported", "success");
      }
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  return (
    <div className="h-full overflow-auto bg-vault-bg p-6 space-y-6 max-w-3xl text-xs">
      <div className="bg-vault-panel border border-vault-border rounded-xl p-5 space-y-3">
        <div className="font-semibold text-sm text-slate-100 flex items-center gap-2">
          <Palette className="w-4 h-4 text-red-500" /> Appearance & Theme
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {THEMES.map((t) => (
            <button
              key={t.id}
              onClick={() => setTheme(t.id)}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border text-left transition ${
                theme === t.id
                  ? "border-red-500 bg-red-600/10 text-slate-100"
                  : "border-vault-border hover:bg-vault-surface text-slate-300"
              }`}
            >
              <span
                className="w-4 h-4 rounded-full border border-slate-400/50 shrink-0"
                style={{ backgroundColor: t.swatch }}
              />
              <span className="font-medium truncate">{t.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="bg-vault-panel border border-vault-border rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="font-semibold text-sm text-slate-100 flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-sky-400" /> Software Updates (GitHub Releases)
          </div>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-vault-bg border border-vault-border text-slate-300">
            Current: v{appVersion}
          </span>
        </div>
        <p className="text-slate-400">
          Automatically checks <span className="font-mono text-slate-300">github.com/Nileshkumar5521/ACT_Vault</span> for new releases — <span className="text-emerald-400 font-medium">no token required</span> for public repos.
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            disabled={checkingUpdate}
            onClick={() => void handleCheckUpdates()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? "animate-spin" : ""}`} />
            {checkingUpdate ? "Checking..." : "Check for Updates"}
          </button>
          <button
            onClick={() =>
              void api.openExternalUrl("https://github.com/Nileshkumar5521/ACT_Vault/releases")
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open Releases
          </button>
        </div>
        <details className="text-[11px] text-slate-400">
          <summary className="cursor-pointer hover:text-slate-200">
            Optional: GitHub Token (only needed if repo is private again)
          </summary>
          <div className="flex items-center gap-2 flex-wrap mt-2">
            <input
              type="password"
              value={ghTokenInput}
              onChange={(e) => setGhTokenInput(e.target.value)}
              placeholder={
                hasGhToken ? "Token saved (leave blank to keep)" : "github_pat_... (optional)"
              }
              className="flex-1 min-w-[200px] bg-vault-bg border border-vault-border rounded-lg px-3 py-1.5 font-mono outline-none"
            />
            <button
              onClick={() =>
                void api
                  .saveGithubToken(ghTokenInput)
                  .then(() => {
                    setHasGhToken(Boolean(ghTokenInput.trim()));
                    setGhTokenInput("");
                    pushToast("Optional GitHub token saved (encrypted)", "success");
                  })
                  .catch((err) => pushToast(extractErrorMessage(err), "error"))
              }
              className="px-3 py-1.5 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200"
            >
              Save Token
            </button>
          </div>
        </details>

        {updateInfo && (
          <div className="bg-vault-bg border border-vault-border rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="font-semibold text-slate-100">
                {updateInfo.update_available
                  ? `New version available: v${updateInfo.latest_version}`
                  : `Up to date (v${updateInfo.current_version})`}
              </div>
              <button
                onClick={() => void api.openExternalUrl(updateInfo.html_url)}
                className="inline-flex items-center gap-1 text-sky-400 hover:underline"
              >
                View Release <ExternalLink className="w-3 h-3" />
              </button>
            </div>
            {updateInfo.release_notes && (
              <pre className="text-[11px] text-slate-400 whitespace-pre-wrap font-mono max-h-28 overflow-auto">
                {updateInfo.release_notes}
              </pre>
            )}
            {updateInfo.update_available && updateInfo.asset_api_url && (
              <button
                disabled={downloadingUpdate}
                onClick={() => void handleInstallUpdate()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadingUpdate
                  ? "Downloading installer..."
                  : `Download & Launch ${updateInfo.asset_name}`}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="bg-vault-panel border border-vault-border rounded-xl p-5 space-y-2">
        <div className="font-semibold text-sm text-slate-100 flex items-center gap-2">
          <Shield className="w-4 h-4 text-sky-400" /> Vault Information
        </div>
        <div className="text-slate-400">
          Mode:{" "}
          <span className="text-slate-200 font-medium">
            {auth?.portable_mode ? "Portable (data/ next to executable)" : "Standard AppData"}
          </span>
        </div>
        <div className="text-slate-400 font-mono break-all">Path: {auth?.vault_path}</div>
        <button
          onClick={() => void exportBackup()}
          className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25 font-semibold"
        >
          <Download className="w-3.5 h-3.5" /> Export Encrypted Vault Backup
        </button>
      </div>

      <form
        onSubmit={changePassword}
        className="bg-vault-panel border border-vault-border rounded-xl p-5 space-y-3"
      >
        <div className="font-semibold text-sm text-slate-100">Change Master Password</div>
        <p className="text-slate-400">
          Uses KEK/DEK key wrapping — only the DEK slot is re-wrapped with a fresh Argon2id salt.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            type="password"
            required
            value={currentPw}
            onChange={(e) => setCurrentPw(e.target.value)}
            placeholder="Current master password"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
          />
          <input
            type="password"
            required
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
            placeholder="New master password (min 8 chars)"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
        >
          Update Master Password
        </button>
      </form>

      <div className="bg-vault-panel border border-vault-border rounded-xl p-5 space-y-3">
        <div className="font-semibold text-sm text-slate-100 flex items-center gap-2">
          <Clock className="w-4 h-4 text-sky-400" /> Auto-Lock Timeout
        </div>
        <div className="flex items-center gap-3">
          <input
            type="number"
            min={0}
            max={240}
            value={autoLock}
            onChange={(e) => setAutoLock(Number(e.target.value))}
            className="w-24 bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
          />
          <span className="text-slate-400">minutes of inactivity (0 = disabled)</span>
          <button
            onClick={() =>
              void api
                .setAutoLockMinutes(autoLock)
                .then(() => loadAuth())
                .then(() => pushToast("Auto-lock updated", "success"))
                .catch((err) => pushToast(extractErrorMessage(err), "error"))
            }
            className="px-3.5 py-2 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200"
          >
            Save
          </button>
        </div>
      </div>

      <div className="bg-vault-panel border border-vault-border rounded-xl p-5 space-y-3">
        <div className="font-semibold text-sm text-slate-100 flex items-center gap-2">
          <Server className="w-4 h-4 text-sky-400" /> LDAP / Active Directory (Future Slot)
        </div>
        <div className="grid grid-cols-1 gap-3">
          <input
            value={ldapServer}
            onChange={(e) => setLdapServer(e.target.value)}
            placeholder="ldaps://dc.example.local:636"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 font-mono outline-none"
          />
          <input
            value={ldapBaseDn}
            onChange={(e) => setLdapBaseDn(e.target.value)}
            placeholder="Base DN"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 font-mono outline-none"
          />
          <input
            value={ldapBind}
            onChange={(e) => setLdapBind(e.target.value)}
            placeholder="Bind DN Template"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 font-mono outline-none"
          />
        </div>
        <button
          onClick={() =>
            void api
              .saveLdapConfig({
                enabled: false,
                server_url: ldapServer,
                use_starttls: false,
                base_dn: ldapBaseDn,
                bind_dn_template: ldapBind,
                group_attribute: "memberOf",
                allowed_groups: [],
              })
              .then(() => pushToast("LDAP placeholder configuration saved", "success"))
              .catch((err) => pushToast(extractErrorMessage(err), "error"))
          }
          className="px-4 py-2 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200"
        >
          Save LDAP Placeholder
        </button>
      </div>

      <div className="bg-vault-panel border border-vault-border rounded-xl p-5 space-y-3">
        <div className="font-semibold text-sm text-slate-100">
          SSH Known Hosts (TOFU Verification)
        </div>
        {knownHosts.length === 0 ? (
          <p className="text-slate-500">No SSH hosts trusted yet.</p>
        ) : (
          <div className="space-y-2">
            {knownHosts.map(([hp, algo, fp]) => (
              <div
                key={hp}
                className="flex items-center justify-between gap-2 bg-vault-bg border border-vault-border rounded-lg px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="font-mono text-slate-200">{hp}</div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {algo} • {fp}
                  </div>
                </div>
                <button
                  onClick={() =>
                    void api
                      .deleteKnownHost(hp)
                      .then(loadKnownHosts)
                      .then(() => pushToast(`Removed ${hp}`, "info"))
                  }
                  className="p-1 text-slate-400 hover:text-rose-300 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
