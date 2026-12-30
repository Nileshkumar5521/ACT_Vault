import { useEffect, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Play, Square, Download, Upload, Server, HardDriveDownload } from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import type { FileServerStatus } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

export function FileServersPanel() {
  const { openTab, pushToast } = useAppStore();

  // Quick FTP client launcher
  const [ftpHost, setFtpHost] = useState("127.0.0.1");
  const [ftpPort, setFtpPort] = useState(2121);
  const [ftpUser, setFtpUser] = useState("anonymous");
  const [ftpPass, setFtpPass] = useState("");

  // Built-in FTP server
  const [ftpSrvPort, setFtpSrvPort] = useState(2121);
  const [ftpSrvRoot, setFtpSrvRoot] = useState("C:\\");
  const [ftpSrvUser, setFtpSrvUser] = useState("");
  const [ftpSrvPass, setFtpSrvPass] = useState("");
  const [ftpSrvWrite, setFtpSrvWrite] = useState(true);
  const [ftpSrvStatus, setFtpSrvStatus] = useState<FileServerStatus | null>(null);

  // Built-in TFTP server
  const [tftpSrvPort, setTftpSrvPort] = useState(69);
  const [tftpSrvRoot, setTftpSrvRoot] = useState("C:\\");
  const [tftpSrvWrite, setTftpSrvWrite] = useState(true);
  const [tftpSrvStatus, setTftpSrvStatus] = useState<FileServerStatus | null>(null);

  // TFTP client
  const [tftpHost, setTftpHost] = useState("127.0.0.1");
  const [tftpPort, setTftpPort] = useState(69);
  const [tftpFile, setTftpFile] = useState("running-config.txt");

  const refreshStatuses = async () => {
    try {
      const [fs, ts] = await Promise.all([api.ftpServerStatus(), api.tftpServerStatus()]);
      setFtpSrvStatus(fs);
      setTftpSrvStatus(ts);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshStatuses();
    const t = window.setInterval(() => void refreshStatuses(), 2500);
    return () => window.clearInterval(t);
  }, []);

  const pickFolder = async (setter: (p: string) => void) => {
    const dir = await open({ directory: true, multiple: false });
    if (typeof dir === "string") setter(dir);
  };

  const connectFtpClient = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = `ftp-${crypto.randomUUID()}`;
    try {
      await api.ftpConnect(id, null, ftpHost, ftpPort, ftpUser, ftpPass || null);
      openTab({
        id,
        title: `FTP: ${ftpHost}`,
        kind: "ftp",
        protocol: "ftp",
        host: ftpHost,
        port: ftpPort,
        username: ftpUser,
        ftpConnected: true,
      });
      pushToast(`Connected to FTP ${ftpHost}:${ftpPort}`, "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  return (
    <div className="h-full overflow-auto bg-vault-bg p-5 space-y-6 max-w-5xl text-xs">
      {/* Quick FTP Client */}
      <form
        onSubmit={connectFtpClient}
        className="bg-vault-panel border border-vault-border rounded-xl p-4 space-y-3"
      >
        <div className="font-semibold text-sm text-slate-100 flex items-center gap-2">
          <HardDriveDownload className="w-4 h-4 text-sky-400" /> FTP Client (GUI Browser Tab)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
          <input
            value={ftpHost}
            onChange={(e) => setFtpHost(e.target.value)}
            placeholder="Host / IP"
            className="md:col-span-2 bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
          />
          <input
            type="number"
            value={ftpPort}
            onChange={(e) => setFtpPort(Number(e.target.value))}
            placeholder="Port"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
          />
          <input
            value={ftpUser}
            onChange={(e) => setFtpUser(e.target.value)}
            placeholder="Username"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
          />
          <input
            type="password"
            value={ftpPass}
            onChange={(e) => setFtpPass(e.target.value)}
            placeholder="Password"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2 outline-none"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
        >
          Connect FTP Tab
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Built-in FTP Server */}
        <div className="bg-vault-panel border border-vault-border rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-sm text-slate-100 flex items-center gap-2">
              <Server className="w-4 h-4 text-emerald-400" /> Built-in FTP Server
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                ftpSrvStatus?.running
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-slate-700/60 text-slate-400"
              }`}
            >
              {ftpSrvStatus?.running ? `RUNNING ${ftpSrvStatus.bind}` : "STOPPED"}
            </span>
          </div>

          <div className="flex gap-2">
            <input
              value={ftpSrvRoot}
              onChange={(e) => setFtpSrvRoot(e.target.value)}
              placeholder="Root folder"
              className="flex-1 bg-vault-bg border border-vault-border rounded-lg px-2.5 py-1.5 font-mono"
            />
            <button
              onClick={() => void pickFolder(setFtpSrvRoot)}
              className="px-2.5 py-1.5 rounded-lg border border-vault-border hover:bg-vault-surface"
            >
              <FolderOpen className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <input
              type="number"
              value={ftpSrvPort}
              onChange={(e) => setFtpSrvPort(Number(e.target.value))}
              placeholder="Port"
              className="bg-vault-bg border border-vault-border rounded-lg px-2.5 py-1.5"
            />
            <input
              value={ftpSrvUser}
              onChange={(e) => setFtpSrvUser(e.target.value)}
              placeholder="User (blank=anon)"
              className="bg-vault-bg border border-vault-border rounded-lg px-2.5 py-1.5"
            />
            <input
              type="password"
              value={ftpSrvPass}
              onChange={(e) => setFtpSrvPass(e.target.value)}
              placeholder="Password"
              className="bg-vault-bg border border-vault-border rounded-lg px-2.5 py-1.5"
            />
          </div>

          <div className="flex items-center justify-between">
            <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={ftpSrvWrite}
                onChange={(e) => setFtpSrvWrite(e.target.checked)}
                className="accent-sky-500"
              />
              Allow uploads & edits
            </label>
            {ftpSrvStatus?.running ? (
              <button
                onClick={() => void api.ftpServerStop().then(setFtpSrvStatus)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/40 font-semibold"
              >
                <Square className="w-3.5 h-3.5" /> Stop
              </button>
            ) : (
              <button
                onClick={() =>
                  void api
                    .ftpServerStart("0.0.0.0", ftpSrvPort, ftpSrvRoot, ftpSrvUser, ftpSrvPass, ftpSrvWrite)
                    .then((st) => {
                      setFtpSrvStatus(st);
                      pushToast(`FTP Server started on ${st.bind}`, "success");
                    })
                    .catch((err) => pushToast(extractErrorMessage(err), "error"))
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold"
              >
                <Play className="w-3.5 h-3.5" /> Start FTP Server
              </button>
            )}
          </div>

          <pre className="bg-vault-bg border border-vault-border rounded-lg p-2.5 text-[10px] font-mono text-slate-400 h-32 overflow-auto whitespace-pre-wrap">
            {ftpSrvStatus?.logs.length
              ? ftpSrvStatus.logs.join("\n")
              : "FTP server logs will appear here."}
          </pre>
        </div>

        {/* Built-in TFTP Server */}
        <div className="bg-vault-panel border border-vault-border rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-sm text-slate-100 flex items-center gap-2">
              <Server className="w-4 h-4 text-amber-400" /> Built-in TFTP Server (UDP)
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                tftpSrvStatus?.running
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-slate-700/60 text-slate-400"
              }`}
            >
              {tftpSrvStatus?.running ? `RUNNING ${tftpSrvStatus.bind}` : "STOPPED"}
            </span>
          </div>

          <div className="flex gap-2">
            <input
              value={tftpSrvRoot}
              onChange={(e) => setTftpSrvRoot(e.target.value)}
              placeholder="Root folder"
              className="flex-1 bg-vault-bg border border-vault-border rounded-lg px-2.5 py-1.5 font-mono"
            />
            <button
              onClick={() => void pickFolder(setTftpSrvRoot)}
              className="px-2.5 py-1.5 rounded-lg border border-vault-border hover:bg-vault-surface"
            >
              <FolderOpen className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-3">
            <input
              type="number"
              value={tftpSrvPort}
              onChange={(e) => setTftpSrvPort(Number(e.target.value))}
              placeholder="UDP Port (69)"
              className="w-28 bg-vault-bg border border-vault-border rounded-lg px-2.5 py-1.5"
            />
            <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={tftpSrvWrite}
                onChange={(e) => setTftpSrvWrite(e.target.checked)}
                className="accent-sky-500"
              />
              Allow PUT uploads
            </label>
            <div className="ml-auto">
              {tftpSrvStatus?.running ? (
                <button
                  onClick={() => void api.tftpServerStop().then(setTftpSrvStatus)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/40 font-semibold"
                >
                  <Square className="w-3.5 h-3.5" /> Stop
                </button>
              ) : (
                <button
                  onClick={() =>
                    void api
                      .tftpServerStart("0.0.0.0", tftpSrvPort, tftpSrvRoot, tftpSrvWrite)
                      .then((st) => {
                        setTftpSrvStatus(st);
                        pushToast(`TFTP Server started on udp://${st.bind}`, "success");
                      })
                      .catch((err) => pushToast(extractErrorMessage(err), "error"))
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-semibold"
                >
                  <Play className="w-3.5 h-3.5" /> Start TFTP
                </button>
              )}
            </div>
          </div>

          <pre className="bg-vault-bg border border-vault-border rounded-lg p-2.5 text-[10px] font-mono text-slate-400 h-32 overflow-auto whitespace-pre-wrap">
            {tftpSrvStatus?.logs.length
              ? tftpSrvStatus.logs.join("\n")
              : "TFTP transfer logs will appear here."}
          </pre>
        </div>
      </div>

      {/* TFTP Client */}
      <div className="bg-vault-panel border border-vault-border rounded-xl p-4 space-y-3">
        <div className="font-semibold text-sm text-slate-100">TFTP Client (Quick GET / PUT)</div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <input
            value={tftpHost}
            onChange={(e) => setTftpHost(e.target.value)}
            placeholder="Server IP / Host"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2"
          />
          <input
            type="number"
            value={tftpPort}
            onChange={(e) => setTftpPort(Number(e.target.value))}
            placeholder="UDP Port"
            className="bg-vault-bg border border-vault-border rounded-lg px-3 py-2"
          />
          <input
            value={tftpFile}
            onChange={(e) => setTftpFile(e.target.value)}
            placeholder="Remote filename"
            className="md:col-span-2 bg-vault-bg border border-vault-border rounded-lg px-3 py-2 font-mono"
          />
        </div>
        <div className="flex gap-2">
          <button
            onClick={async () => {
              const dest = await save({ defaultPath: tftpFile });
              if (!dest) return;
              try {
                const n = await api.tftpClientGet(tftpHost, tftpPort, tftpFile, dest);
                pushToast(`TFTP GET OK (${n} bytes)`, "success");
              } catch (err) {
                pushToast(extractErrorMessage(err), "error");
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 text-slate-950 font-semibold"
          >
            <Download className="w-3.5 h-3.5" /> GET (Download)
          </button>
          <button
            onClick={async () => {
              const src = await open({ multiple: false });
              if (typeof src !== "string") return;
              try {
                const n = await api.tftpClientPut(tftpHost, tftpPort, src, tftpFile);
                pushToast(`TFTP PUT OK (${n} bytes)`, "success");
              } catch (err) {
                pushToast(extractErrorMessage(err), "error");
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200 font-semibold"
          >
            <Upload className="w-3.5 h-3.5" /> PUT (Upload)
          </button>
        </div>
      </div>
    </div>
  );
}
