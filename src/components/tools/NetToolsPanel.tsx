import { useState } from "react";
import { Activity, Globe, Search, Radio, Wifi, Calculator, Server } from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import { calculateCidr } from "../../lib/cidr";
import type {
  DnsLookupResult,
  HttpCheckResult,
  NetworkInterfaceInfo,
  PingLine,
  PortScanResult,
} from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

type ToolId = "ping" | "trace" | "dns" | "portscan" | "http" | "cidr" | "wol" | "nics";

export function NetToolsPanel() {
  const pushToast = useAppStore((s) => s.pushToast);
  const [tool, setTool] = useState<ToolId>("ping");
  const [busy, setBusy] = useState(false);

  // Ping
  const [pingHost, setPingHost] = useState("8.8.8.8");
  const [pingCount, setPingCount] = useState(4);
  const [pingLines, setPingLines] = useState<PingLine[]>([]);

  // Trace
  const [traceHost, setTraceHost] = useState("1.1.1.1");
  const [traceOut, setTraceOut] = useState("");

  // DNS
  const [dnsHost, setDnsHost] = useState("example.com");
  const [dnsType, setDnsType] = useState("A");
  const [dnsRes, setDnsRes] = useState<DnsLookupResult | null>(null);

  // Port scan
  const [scanHost, setScanHost] = useState("127.0.0.1");
  const [scanPortsText, setScanPortsText] = useState("22,80,443,3389,5432,8080");
  const [scanResults, setScanResults] = useState<PortScanResult[]>([]);

  // HTTP
  const [httpUrl, setHttpUrl] = useState("https://example.com");
  const [httpRes, setHttpRes] = useState<HttpCheckResult | null>(null);

  // CIDR
  const [cidrInput, setCidrInput] = useState("192.168.1.10/24");
  const cidrRes = calculateCidr(cidrInput);

  // WoL
  const [wolMac, setWolMac] = useState("AA:BB:CC:DD:EE:FF");
  const [wolBroadcast, setWolBroadcast] = useState("255.255.255.255");
  const [wolStatus, setWolStatus] = useState("");

  // NICs
  const [nics, setNics] = useState<NetworkInterfaceInfo[]>([]);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const tabs: { id: ToolId; label: string; icon: React.ReactNode }[] = [
    { id: "ping", label: "Ping", icon: <Activity className="w-3.5 h-3.5" /> },
    { id: "trace", label: "Traceroute", icon: <Globe className="w-3.5 h-3.5" /> },
    { id: "dns", label: "DNS", icon: <Search className="w-3.5 h-3.5" /> },
    { id: "portscan", label: "Port Scan", icon: <Server className="w-3.5 h-3.5" /> },
    { id: "http", label: "HTTP/TLS", icon: <Globe className="w-3.5 h-3.5" /> },
    { id: "cidr", label: "CIDR", icon: <Calculator className="w-3.5 h-3.5" /> },
    { id: "wol", label: "Wake-on-LAN", icon: <Radio className="w-3.5 h-3.5" /> },
    { id: "nics", label: "Interfaces", icon: <Wifi className="w-3.5 h-3.5" /> },
  ];

  const maxLatency = Math.max(
    1,
    ...pingLines.map((p) => p.latency_ms ?? 0)
  );

  return (
    <div className="h-full flex flex-col bg-vault-bg p-5 overflow-auto">
      <div className="flex flex-wrap items-center gap-1.5 mb-5 border-b border-vault-border pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTool(t.id)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              tool === t.id
                ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                : "text-slate-400 hover:bg-vault-surface hover:text-slate-200 border border-transparent"
            }`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {tool === "ping" && (
        <div className="space-y-4 max-w-3xl">
          <div className="flex gap-2">
            <input
              value={pingHost}
              onChange={(e) => setPingHost(e.target.value)}
              placeholder="Host or IP"
              className="flex-1 bg-vault-panel border border-vault-border rounded-lg px-3 py-2 text-xs outline-none focus:border-sky-400"
            />
            <input
              type="number"
              min={1}
              max={20}
              value={pingCount}
              onChange={(e) => setPingCount(Number(e.target.value))}
              className="w-20 bg-vault-panel border border-vault-border rounded-lg px-3 py-2 text-xs outline-none"
            />
            <button
              disabled={busy}
              onClick={() =>
                void runAction(async () => {
                  setPingLines(await api.netPing(pingHost, pingCount));
                })
              }
              className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
            >
              {busy ? "Pinging..." : "Run Ping"}
            </button>
          </div>

          {pingLines.some((l) => l.latency_ms !== null) && (
            <div className="bg-vault-panel border border-vault-border rounded-xl p-4">
              <div className="text-[11px] text-slate-400 mb-2">Latency (ms)</div>
              <div className="flex items-end gap-2 h-24">
                {pingLines
                  .filter((l) => l.latency_ms !== null)
                  .map((l, i) => (
                    <div key={i} className="flex-1 flex flex-col items-center gap-1">
                      <span className="text-[10px] text-sky-300">{l.latency_ms}</span>
                      <div
                        className="w-full rounded-t bg-sky-500/80 min-h-[4px]"
                        style={{
                          height: `${Math.max(8, ((l.latency_ms ?? 0) / maxLatency) * 72)}px`,
                        }}
                      />
                    </div>
                  ))}
              </div>
            </div>
          )}

          <pre className="bg-vault-panel border border-vault-border rounded-xl p-4 text-xs font-mono text-slate-300 whitespace-pre-wrap">
            {pingLines.length > 0
              ? pingLines.map((l) => l.line).join("\n")
              : "Enter a target host and click Run Ping."}
          </pre>
        </div>
      )}

      {tool === "trace" && (
        <div className="space-y-4 max-w-3xl">
          <div className="flex gap-2">
            <input
              value={traceHost}
              onChange={(e) => setTraceHost(e.target.value)}
              className="flex-1 bg-vault-panel border border-vault-border rounded-lg px-3 py-2 text-xs outline-none focus:border-sky-400"
            />
            <button
              disabled={busy}
              onClick={() =>
                void runAction(async () => {
                  setTraceOut(await api.netTraceroute(traceHost));
                })
              }
              className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
            >
              {busy ? "Tracing..." : "Run Traceroute"}
            </button>
          </div>
          <pre className="bg-vault-panel border border-vault-border rounded-xl p-4 text-xs font-mono text-slate-300 whitespace-pre-wrap min-h-[160px]">
            {traceOut || "Traceroute output will appear here (max 20 hops)."}
          </pre>
        </div>
      )}

      {tool === "dns" && (
        <div className="space-y-4 max-w-3xl">
          <div className="flex gap-2">
            <input
              value={dnsHost}
              onChange={(e) => setDnsHost(e.target.value)}
              className="flex-1 bg-vault-panel border border-vault-border rounded-lg px-3 py-2 text-xs outline-none focus:border-sky-400"
            />
            <select
              value={dnsType}
              onChange={(e) => setDnsType(e.target.value)}
              className="bg-vault-panel border border-vault-border rounded-lg px-3 py-2 text-xs outline-none"
            >
              {["A", "AAAA", "MX", "TXT", "CNAME", "NS", "SRV", "PTR", "SOA"].map((rt) => (
                <option key={rt}>{rt}</option>
              ))}
            </select>
            <button
              disabled={busy}
              onClick={() =>
                void runAction(async () => {
                  setDnsRes(await api.netDnsLookup(dnsHost, dnsType));
                })
              }
              className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
            >
              {busy ? "Looking up..." : "Lookup"}
            </button>
          </div>
          <pre className="bg-vault-panel border border-vault-border rounded-xl p-4 text-xs font-mono text-slate-300 whitespace-pre-wrap min-h-[160px]">
            {dnsRes ? dnsRes.raw_output : "DNS records will appear here."}
          </pre>
        </div>
      )}

      {tool === "portscan" && (
        <div className="space-y-4 max-w-3xl">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              value={scanHost}
              onChange={(e) => setScanHost(e.target.value)}
              placeholder="Target host"
              className="bg-vault-panel border border-vault-border rounded-lg px-3 py-2 text-xs outline-none focus:border-sky-400"
            />
            <input
              value={scanPortsText}
              onChange={(e) => setScanPortsText(e.target.value)}
              placeholder="Ports (e.g. 22,80,443,3389)"
              className="bg-vault-panel border border-vault-border rounded-lg px-3 py-2 text-xs outline-none focus:border-sky-400"
            />
            <button
              disabled={busy}
              onClick={() =>
                void runAction(async () => {
                  const ports = scanPortsText
                    .split(",")
                    .map((s) => Number(s.trim()))
                    .filter((n) => Number.isInteger(n) && n > 0 && n <= 65535);
                  setScanResults(await api.netPortScan(scanHost, ports, 800));
                })
              }
              className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
            >
              {busy ? "Scanning..." : "Scan Ports"}
            </button>
          </div>

          <div className="bg-vault-panel border border-vault-border rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-vault-surface text-slate-400">
                <tr>
                  <th className="text-left px-4 py-2">Port</th>
                  <th className="text-left px-4 py-2">State</th>
                  <th className="text-left px-4 py-2">Latency</th>
                  <th className="text-left px-4 py-2">Banner</th>
                </tr>
              </thead>
              <tbody>
                {scanResults.map((r) => (
                  <tr key={r.port} className="border-t border-vault-border">
                    <td className="px-4 py-2 font-mono">{r.port}</td>
                    <td className="px-4 py-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          r.open
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-slate-700/50 text-slate-400"
                        }`}
                      >
                        {r.open ? "OPEN" : "CLOSED"}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-slate-400">{r.latency_ms} ms</td>
                    <td className="px-4 py-2 font-mono text-slate-400 truncate max-w-xs">
                      {r.banner ?? "—"}
                    </td>
                  </tr>
                ))}
                {scanResults.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                      No scan results yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tool === "http" && (
        <div className="space-y-4 max-w-3xl">
          <div className="flex gap-2">
            <input
              value={httpUrl}
              onChange={(e) => setHttpUrl(e.target.value)}
              placeholder="https://example.com"
              className="flex-1 bg-vault-panel border border-vault-border rounded-lg px-3 py-2 text-xs outline-none focus:border-sky-400"
            />
            <button
              disabled={busy}
              onClick={() =>
                void runAction(async () => {
                  setHttpRes(await api.netHttpCheck(httpUrl));
                })
              }
              className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
            >
              {busy ? "Checking..." : "Inspect"}
            </button>
          </div>
          {httpRes && (
            <div className="space-y-3">
              <div className="bg-vault-panel border border-vault-border rounded-xl p-3 flex items-center justify-between text-xs">
                <span className="font-mono text-emerald-300">{httpRes.status}</span>
                <span className="text-slate-400">{httpRes.latency_ms} ms</span>
              </div>
              <div className="bg-vault-panel border border-vault-border rounded-xl p-3 text-xs font-mono space-y-1 max-h-52 overflow-auto">
                {httpRes.headers.map(([k, v], idx) => (
                  <div key={idx}>
                    <span className="text-sky-300">{k}:</span>{" "}
                    <span className="text-slate-300">{v}</span>
                  </div>
                ))}
              </div>
              <pre className="bg-vault-panel border border-vault-border rounded-xl p-3 text-[11px] font-mono text-slate-400 whitespace-pre-wrap max-h-56 overflow-auto">
                {httpRes.body_preview}
              </pre>
            </div>
          )}
        </div>
      )}

      {tool === "cidr" && (
        <div className="space-y-4 max-w-2xl">
          <input
            value={cidrInput}
            onChange={(e) => setCidrInput(e.target.value)}
            placeholder="e.g. 10.10.20.1/24"
            className="w-full bg-vault-panel border border-vault-border rounded-lg px-3 py-2 text-sm font-mono outline-none focus:border-sky-400"
          />
          {cidrRes ? (
            <div className="grid grid-cols-2 gap-3 text-xs">
              {[
                ["Canonical CIDR", cidrRes.cidr],
                ["Netmask", cidrRes.netmask],
                ["Wildcard Mask", cidrRes.wildcard],
                ["Network Address", cidrRes.network],
                ["Broadcast Address", cidrRes.broadcast],
                ["First Usable Host", cidrRes.firstHost],
                ["Last Usable Host", cidrRes.lastHost],
                ["Usable / Total Hosts", `${cidrRes.usableHosts} / ${cidrRes.totalAddresses}`],
                ["IPv4 Class", cidrRes.ipClass],
              ].map(([label, value]) => (
                <div key={label} className="bg-vault-panel border border-vault-border rounded-xl p-3">
                  <div className="text-[11px] text-slate-400">{label}</div>
                  <div className="font-mono text-slate-100 mt-0.5">{value}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-rose-300">Enter a valid IPv4 CIDR block.</div>
          )}
        </div>
      )}

      {tool === "wol" && (
        <div className="space-y-3 max-w-md">
          <input
            value={wolMac}
            onChange={(e) => setWolMac(e.target.value)}
            placeholder="AA:BB:CC:DD:EE:FF"
            className="w-full bg-vault-panel border border-vault-border rounded-lg px-3 py-2 text-xs font-mono outline-none"
          />
          <input
            value={wolBroadcast}
            onChange={(e) => setWolBroadcast(e.target.value)}
            placeholder="255.255.255.255"
            className="w-full bg-vault-panel border border-vault-border rounded-lg px-3 py-2 text-xs font-mono outline-none"
          />
          <button
            disabled={busy}
            onClick={() =>
              void runAction(async () => {
                setWolStatus(await api.netWol(wolMac, wolBroadcast, 9));
              })
            }
            className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs"
          >
            Send Magic Packet
          </button>
          {wolStatus && <div className="text-xs text-emerald-300">{wolStatus}</div>}
        </div>
      )}

      {tool === "nics" && (
        <div className="space-y-3 max-w-3xl">
          <button
            disabled={busy}
            onClick={() =>
              void runAction(async () => {
                setNics(await api.netInterfaces());
              })
            }
            className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs"
          >
            {busy ? "Loading..." : "Refresh Interfaces"}
          </button>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {nics.map((nic, idx) => (
              <div key={idx} className="bg-vault-panel border border-vault-border rounded-xl p-4 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-100">{nic.name}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300">
                    {nic.status}
                  </span>
                </div>
                <div className="font-mono text-slate-400">MAC: {nic.mac ?? "—"}</div>
                <div className="font-mono text-slate-300">IPv4: {nic.ipv4.join(", ") || "—"}</div>
                <div className="font-mono text-slate-400 truncate">IPv6: {nic.ipv6.join(", ") || "—"}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
