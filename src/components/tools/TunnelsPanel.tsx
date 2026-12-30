import { useEffect, useState } from "react";
import { Plus, Trash2, Terminal, Waypoints, Play, Square } from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import type { TunnelItem, TunnelStatus } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

export function TunnelsPanel() {
  const { tunnels, sessions, loadVaultData, openTab, pushToast } = useAppStore();
  const [name, setName] = useState("");
  const [tunnelType, setTunnelType] = useState<"local" | "remote" | "dynamic">("local");
  const [sessionId, setSessionId] = useState("");
  const [localPort, setLocalPort] = useState(8080);
  const [remoteHost, setRemoteHost] = useState("127.0.0.1");
  const [remotePort, setRemotePort] = useState(80);
  const [statuses, setStatuses] = useState<TunnelStatus[]>([]);

  const refreshStatuses = async () => {
    try {
      setStatuses(await api.listTunnelStatuses());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshStatuses();
    const timer = window.setInterval(() => void refreshStatuses(), 2000);
    return () => window.clearInterval(timer);
  }, []);

  const buildSshCmd = (t: TunnelItem) => {
    const s = sessions.find((x) => x.id === t.session_id);
    const target = s ? `${s.username ? `${s.username}@` : ""}${s.host} -p ${s.port || 22}` : "user@bastion";
    if (t.tunnel_type === "dynamic") {
      return `ssh -N -D ${t.local_host}:${t.local_port} ${target}`;
    }
    const flag = t.tunnel_type === "local" ? "-L" : "-R";
    return `ssh -N ${flag} ${t.local_host}:${t.local_port}:${t.remote_host}:${t.remote_port} ${target}`;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.upsertTunnel({
        name,
        session_id: sessionId || null,
        tunnel_type: tunnelType,
        local_host: "127.0.0.1",
        local_port: Number(localPort),
        remote_host: tunnelType === "dynamic" ? "" : remoteHost,
        remote_port: tunnelType === "dynamic" ? 0 : Number(remotePort),
        auto_start: false,
      });
      setName("");
      await loadVaultData();
      pushToast("Tunnel profile saved", "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  return (
    <div className="h-full overflow-auto bg-vault-bg p-5 space-y-6 max-w-4xl">
      <form
        onSubmit={handleSave}
        className="bg-vault-panel border border-vault-border rounded-xl p-4 space-y-3 text-xs"
      >
        <div className="font-semibold text-slate-200 flex items-center gap-2">
          <Waypoints className="w-4 h-4 text-sky-400" /> Managed SSH Tunnel Profile (-L / -R / -D SOCKS5)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tunnel name"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
          />
          <select
            value={tunnelType}
            onChange={(e) => setTunnelType(e.target.value as "local" | "remote" | "dynamic")}
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
          >
            <option value="local">Local Forward (-L)</option>
            <option value="remote">Remote Forward (-R)</option>
            <option value="dynamic">SOCKS5 Dynamic (-D)</option>
          </select>
          <select
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
          >
            <option value="">Link SSH Session (required for managed start)</option>
            {sessions
              .filter((s) => s.protocol === "ssh")
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.host})
                </option>
              ))}
          </select>
          <input
            type="number"
            value={localPort}
            onChange={(e) => setLocalPort(Number(e.target.value))}
            placeholder="Local port"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
          />
          {tunnelType !== "dynamic" && (
            <>
              <input
                value={remoteHost}
                onChange={(e) => setRemoteHost(e.target.value)}
                placeholder="Remote host"
                className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
              />
              <input
                type="number"
                value={remotePort}
                onChange={(e) => setRemotePort(Number(e.target.value))}
                placeholder="Remote port"
                className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
              />
            </>
          )}
        </div>
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
        >
          <Plus className="w-3.5 h-3.5" /> Save Tunnel
        </button>
      </form>

      <div className="space-y-2.5">
        {tunnels.map((t) => {
          const cmd = buildSshCmd(t);
          const st = statuses.find((x) => x.id === t.id);
          const isRunning = Boolean(st?.running);
          return (
            <div key={t.id} className="bg-vault-panel border border-vault-border rounded-xl p-4 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 font-semibold text-slate-100">
                  {t.name}
                  <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-sky-500/15 text-sky-300">
                    {t.tunnel_type}
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                      isRunning
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-slate-700/50 text-slate-400"
                    }`}
                  >
                    {isRunning ? `RUNNING (${st?.active_connections ?? 0} conn)` : "STOPPED"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {isRunning ? (
                    <button
                      onClick={() =>
                        void api
                          .stopTunnelLive(t.id)
                          .then(refreshStatuses)
                          .then(() => pushToast(`Stopped tunnel "${t.name}"`, "info"))
                      }
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/40"
                    >
                      <Square className="w-3.5 h-3.5" /> Stop
                    </button>
                  ) : (
                    <button
                      onClick={() =>
                        void api
                          .startTunnelLive(t.id)
                          .then(refreshStatuses)
                          .then(() => pushToast(`Tunnel "${t.name}" active`, "success"))
                          .catch((err) => pushToast(extractErrorMessage(err), "error"))
                      }
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold"
                    >
                      <Play className="w-3.5 h-3.5" /> Start Managed
                    </button>
                  )}
                  <button
                    onClick={() =>
                      openTab({
                        id: crypto.randomUUID(),
                        title: `Tunnel: ${t.name}`,
                        kind: "terminal",
                        protocol: "local_shell",
                        shell: {
                          id: "tunnel-ssh",
                          name: "SSH Tunnel",
                          program: "powershell.exe",
                          args: ["-NoExit", "-Command", cmd],
                          kind: "powershell",
                        },
                      })
                    }
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200"
                  >
                    <Terminal className="w-3.5 h-3.5" /> OpenSSH Tab
                  </button>
                  <button
                    onClick={() => void api.deleteTunnel(t.id).then(loadVaultData)}
                    className="p-1 text-slate-400 hover:text-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {st?.error && <div className="text-[11px] text-rose-300">{st.error}</div>}
              <pre className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 font-mono text-[11px] text-slate-300 overflow-auto">
                {cmd}
              </pre>
            </div>
          );
        })}
      </div>
    </div>
  );
}
