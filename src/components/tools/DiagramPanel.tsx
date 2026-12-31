import { useEffect, useRef, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import {
  Trash2,
  Save,
  Link2,
  Download,
  Sparkles,
  Server,
  ZoomIn,
  ZoomOut,
  MousePointer2,
  Hand,
  Maximize2,
  Terminal,
  Copy,
  CheckSquare,
  Layers,
  Undo2,
  Redo2,
  Zap,
  Network,
} from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import type { DiagramItem, SessionItem } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

const MIN_SHEET_W = 2800;
const MIN_SHEET_H = 1800;

type DeviceKind =
  // Network & Compute
  | "cloud"
  | "firewall"
  | "router"
  | "core_switch"
  | "dist_switch"
  | "access_switch"
  | "server"
  | "ap"
  | "storage"
  // Electrical & Power
  | "grid"
  | "generator"
  | "transformer"
  | "mcb"
  | "ups"
  | "pdu"
  | "battery"
  | "inverter"
  | "ground";

type LinkKind =
  | "10g_fiber"
  | "1g_copper"
  | "lag"
  | "wan"
  | "mgmt"
  | "ac_power"
  | "dc_power"
  | "earth";

type ProposalState = "existing" | "proposed" | "upgrade" | "remove";

interface DiagramNode {
  id: string;
  label: string;
  kind: DeviceKind;
  x: number;
  y: number;
  ip: string;
  model: string;
  vlans: string;
  ports: string;
  power?: string;
  notes: string;
  proposal?: ProposalState;
  sessionId?: string | null;
}

interface DiagramEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  kind: LinkKind;
  color?: string;
  bundleGroup?: string;
  proposal?: ProposalState;
  bend?: number;
  labelPos?: number;
  comment?: string;
}

interface DiagramData {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

const NETWORK_DEVICES: DeviceKind[] = [
  "cloud",
  "firewall",
  "router",
  "core_switch",
  "dist_switch",
  "access_switch",
  "server",
  "ap",
  "storage",
];

const ELECTRICAL_DEVICES: DeviceKind[] = [
  "grid",
  "generator",
  "transformer",
  "mcb",
  "ups",
  "pdu",
  "battery",
  "inverter",
  "ground",
];

const DEVICE_META: Record<
  DeviceKind,
  { name: string; color: string; bg: string; short: string; electrical?: boolean }
> = {
  cloud: { name: "ISP / Cloud", color: "#38bdf8", bg: "#0c2233", short: "ISP" },
  firewall: { name: "Firewall", color: "#f87171", bg: "#2b1316", short: "FW" },
  router: { name: "Router", color: "#fb923c", bg: "#2a1b10", short: "RTR" },
  core_switch: { name: "Core Switch", color: "#a78bfa", bg: "#1f1636", short: "CORE" },
  dist_switch: { name: "Distribution SW", color: "#60a5fa", bg: "#12213b", short: "DIST" },
  access_switch: { name: "Access Switch", color: "#34d399", bg: "#102822", short: "ACC" },
  server: { name: "Server / Host", color: "#cbd5e1", bg: "#1e293b", short: "SRV" },
  ap: { name: "Access Point", color: "#facc15", bg: "#2b250e", short: "AP" },
  storage: { name: "Storage / NAS", color: "#22d3ee", bg: "#0e262e", short: "NAS" },
  // Electrical
  grid: { name: "Mains / Utility Grid", color: "#ef4444", bg: "#2d1215", short: "GRID", electrical: true },
  generator: { name: "Generator / DG", color: "#f97316", bg: "#2c1a0e", short: "DG", electrical: true },
  transformer: { name: "Transformer / Meter", color: "#fb923c", bg: "#291c10", short: "XFMR", electrical: true },
  mcb: { name: "Circuit Breaker / MCB", color: "#facc15", bg: "#2b240d", short: "MCB", electrical: true },
  ups: { name: "UPS System", color: "#f59e0b", bg: "#2a200d", short: "UPS", electrical: true },
  pdu: { name: "Rack PDU", color: "#eab308", bg: "#27210d", short: "PDU", electrical: true },
  battery: { name: "Battery Bank", color: "#fbbf24", bg: "#28220f", short: "BATT", electrical: true },
  inverter: { name: "Inverter / Rectifier", color: "#fb7185", bg: "#2c141d", short: "INV", electrical: true },
  ground: { name: "Earthing / Ground", color: "#84cc16", bg: "#1b2810", short: "GND", electrical: true },
};

const LINK_META: Record<
  LinkKind,
  { name: string; color: string; width: number; dash?: string }
> = {
  "10g_fiber": { name: "10G SFP+ Fiber", color: "#a78bfa", width: 2.8 },
  "1g_copper": { name: "1G Copper", color: "#38bdf8", width: 2.2 },
  lag: { name: "LACP / Bundle", color: "#34d399", width: 2.8 },
  wan: { name: "WAN / ISP", color: "#fb923c", width: 2.8, dash: "9 5" },
  mgmt: { name: "MGMT / OOB", color: "#94a3b8", width: 1.8, dash: "5 4" },
  ac_power: { name: "AC Power (230/415V)", color: "#ef4444", width: 3 },
  dc_power: { name: "DC Power (-48/12V)", color: "#f59e0b", width: 2.8, dash: "8 3" },
  earth: { name: "Earth / Ground", color: "#84cc16", width: 2.2, dash: "5 4" },
};

const CABLE_COLORS = [
  "#a78bfa",
  "#38bdf8",
  "#34d399",
  "#facc15",
  "#ef4444",
  "#fb923c",
  "#22d3ee",
  "#f472b6",
  "#84cc16",
  "#94a3b8",
];

const PROPOSAL_META: Record<
  ProposalState,
  { label: string; badge: string; stroke: string; dash?: string }
> = {
  existing: { label: "Existing", badge: "", stroke: "" },
  proposed: { label: "Proposed (NEW)", badge: "NEW", stroke: "#10b981", dash: "7 4" },
  upgrade: { label: "Upgrade (CHG)", badge: "CHG", stroke: "#f59e0b", dash: "7 4" },
  remove: { label: "Remove (REM)", badge: "REM", stroke: "#ef4444", dash: "4 3" },
};

const STARTER_TEMPLATE: DiagramData = {
  nodes: [
    // Network tier
    { id: "isp", label: "ISP Fiber", kind: "cloud", x: 640, y: 120, ip: "WAN", model: "Dual ISP", vlans: "", ports: "", notes: "", proposal: "existing" },
    { id: "fw1", label: "FW-EDGE-01", kind: "firewall", x: 640, y: 270, ip: "10.0.0.1", model: "HA Pair", vlans: "Outside/DMZ", ports: "8×10G", notes: "", proposal: "existing" },
    { id: "core1", label: "SW-CORE-01", kind: "core_switch", x: 640, y: 460, ip: "10.0.1.1", model: "L3 Core", vlans: "10,20,30", ports: "24×SFP+", notes: "", proposal: "existing" },
    { id: "dist1", label: "SW-DIST-A", kind: "dist_switch", x: 340, y: 720, ip: "10.0.1.11", model: "L3 Dist", vlans: "10,20", ports: "24×1G/4×10G", notes: "", proposal: "existing" },
    { id: "dist2", label: "SW-DIST-B", kind: "dist_switch", x: 940, y: 720, ip: "10.0.1.12", model: "L3 Dist", vlans: "30,99", ports: "24×1G/4×10G", notes: "", proposal: "proposed" },
    { id: "acc1", label: "SW-ACC-FL1", kind: "access_switch", x: 200, y: 970, ip: "10.0.10.21", model: "48p PoE+", vlans: "10 (Corp)", ports: "48×1G", power: "370W PoE", notes: "", proposal: "existing" },
    { id: "ap1", label: "AP-FLOOR-1", kind: "ap", x: 470, y: 970, ip: "10.0.20.51", model: "Wi-Fi 6E", vlans: "20", ports: "1×2.5G", notes: "", proposal: "upgrade" },
    { id: "srv1", label: "APP-CLUSTER", kind: "server", x: 820, y: 970, ip: "10.0.30.10", model: "Proxmox", vlans: "30", ports: "2×10G", notes: "", proposal: "existing" },
    { id: "nas1", label: "NAS-BACKUP", kind: "storage", x: 1090, y: 970, ip: "10.0.30.50", model: "12-Bay", vlans: "30", ports: "2×10G", notes: "", proposal: "existing" },
    // Electrical / Power tier (right side)
    { id: "grid1", label: "MAINS 415V", kind: "grid", x: 1460, y: 120, ip: "", model: "3-Phase", vlans: "", ports: "", power: "63A", notes: "", proposal: "existing" },
    { id: "dg1", label: "DG-BACKUP", kind: "generator", x: 1700, y: 120, ip: "", model: "40kVA", vlans: "", ports: "", power: "Auto ATS", notes: "", proposal: "existing" },
    { id: "mcb1", label: "MAIN-MCB", kind: "mcb", x: 1580, y: 270, ip: "", model: "DP/TPN", vlans: "", ports: "", power: "32A", notes: "", proposal: "existing" },
    { id: "ups1", label: "UPS-RACK-01", kind: "ups", x: 1580, y: 460, ip: "10.0.99.5", model: "Online 6kVA", vlans: "MGMT", ports: "SNMP", power: "6kVA / 48V", notes: "", proposal: "existing" },
    { id: "batt1", label: "BATT-BANK", kind: "battery", x: 1840, y: 460, ip: "", model: "16×12V", vlans: "", ports: "", power: "192V DC", notes: "", proposal: "existing" },
    { id: "pdu1", label: "PDU-RACK-A", kind: "pdu", x: 1460, y: 720, ip: "10.0.99.6", model: "Metered", vlans: "", ports: "12×C13", power: "16A 230V", notes: "", proposal: "existing" },
    { id: "gnd1", label: "EARTH-PIT", kind: "ground", x: 1720, y: 720, ip: "", model: "Copper Rod", vlans: "", ports: "", power: "<1 Ohm", notes: "", proposal: "existing" },
  ],
  edges: [
    { id: "e1", from: "isp", to: "fw1", label: "WAN 1G", kind: "wan", color: "#fb923c", proposal: "existing" },
    { id: "e2", from: "fw1", to: "core1", label: "Te1/1", kind: "lag", color: "#34d399", bundleGroup: "Po1", proposal: "existing", labelPos: 0.42 },
    { id: "e2b", from: "fw1", to: "core1", label: "Te1/2", kind: "lag", color: "#34d399", bundleGroup: "Po1", proposal: "existing", labelPos: 0.58 },
    { id: "e3a", from: "core1", to: "dist1", label: "Te1/0/1", kind: "lag", color: "#a78bfa", bundleGroup: "Po10", proposal: "existing", labelPos: 0.36 },
    { id: "e3b", from: "core1", to: "dist1", label: "Te1/0/2", kind: "lag", color: "#a78bfa", bundleGroup: "Po10", proposal: "existing", labelPos: 0.5 },
    { id: "e3c", from: "core1", to: "dist1", label: "Te1/0/3", kind: "lag", color: "#a78bfa", bundleGroup: "Po10", proposal: "existing", labelPos: 0.64 },
    { id: "e4a", from: "core1", to: "dist2", label: "Te2/0/1", kind: "lag", color: "#34d399", bundleGroup: "Po20", proposal: "proposed", labelPos: 0.42 },
    { id: "e4b", from: "core1", to: "dist2", label: "Te2/0/2", kind: "lag", color: "#34d399", bundleGroup: "Po20", proposal: "proposed", labelPos: 0.58 },
    { id: "e5", from: "dist1", to: "acc1", label: "10G Trunk", kind: "10g_fiber", color: "#38bdf8", proposal: "existing" },
    { id: "e6", from: "dist1", to: "ap1", label: "PoE+ 2.5G", kind: "1g_copper", color: "#facc15", proposal: "upgrade" },
    { id: "e7", from: "dist2", to: "srv1", label: "Bond0 10G", kind: "lag", color: "#22d3ee", bundleGroup: "Bond0", proposal: "proposed" },
    { id: "e8", from: "dist2", to: "nas1", label: "10G Storage", kind: "10g_fiber", color: "#f472b6", proposal: "proposed" },
    // Power links
    { id: "p1", from: "grid1", to: "mcb1", label: "AC 415V", kind: "ac_power", color: "#ef4444", proposal: "existing" },
    { id: "p2", from: "dg1", to: "mcb1", label: "ATS Feed", kind: "ac_power", color: "#f97316", proposal: "existing" },
    { id: "p3", from: "mcb1", to: "ups1", label: "32A Feed", kind: "ac_power", color: "#ef4444", proposal: "existing" },
    { id: "p4", from: "ups1", to: "batt1", label: "192V DC", kind: "dc_power", color: "#f59e0b", proposal: "existing" },
    { id: "p5", from: "ups1", to: "pdu1", label: "230V Out", kind: "ac_power", color: "#ef4444", proposal: "existing" },
    { id: "p6", from: "ups1", to: "gnd1", label: "Earth PE", kind: "earth", color: "#84cc16", proposal: "existing" },
    { id: "p7", from: "pdu1", to: "core1", label: "PSU Feed", kind: "ac_power", color: "#ef4444", bend: 80, proposal: "existing" },
  ],
};

/** Crisp mini vector glyph rendered inside each diagram node */
function DeviceGlyph({ kind, color }: { kind: DeviceKind; color: string }) {
  switch (kind) {
    case "ups":
    case "mcb":
    case "grid":
    case "generator":
    case "transformer":
    case "inverter":
      return <path d="M9 1 L3 9 H7.5 L6 15 L12.5 7 H8 Z" fill={color} />;
    case "battery":
      return (
        <g stroke={color} strokeWidth="1.4" fill="none">
          <rect x="2" y="4" width="11" height="8" rx="1.5" />
          <line x1="13" y1="6.5" x2="14.5" y2="6.5" />
          <rect x="4" y="6" width="3" height="4" fill={color} />
        </g>
      );
    case "ground":
      return (
        <g stroke={color} strokeWidth="1.6" strokeLinecap="round">
          <line x1="8" y1="2" x2="8" y2="8" />
          <line x1="3" y1="8" x2="13" y2="8" />
          <line x1="5" y1="11" x2="11" y2="11" />
          <line x1="7" y1="14" x2="9" y2="14" />
        </g>
      );
    case "pdu":
      return (
        <g stroke={color} strokeWidth="1.2" fill="none">
          <rect x="1.5" y="4" width="13" height="8" rx="1.5" />
          <circle cx="5" cy="8" r="1" fill={color} />
          <circle cx="8" cy="8" r="1" fill={color} />
          <circle cx="11" cy="8" r="1" fill={color} />
        </g>
      );
    case "cloud":
      return <path d="M4.5 12 H12 A2.8 2.8 0 0 0 12 6.5 A4 4 0 0 0 4.5 7 A2.6 2.6 0 0 0 4.5 12 Z" fill={color} fillOpacity="0.85" />;
    case "firewall":
      return (
        <g stroke={color} strokeWidth="1.2" fill={color} fillOpacity="0.3">
          <rect x="2" y="3" width="12" height="10" rx="1" />
          <line x1="2" y1="8" x2="14" y2="8" />
          <line x1="8" y1="3" x2="8" y2="8" />
          <line x1="5" y1="8" x2="5" y2="13" />
          <line x1="11" y1="8" x2="11" y2="13" />
        </g>
      );
    case "router":
      return (
        <g stroke={color} strokeWidth="1.4" fill="none">
          <circle cx="8" cy="8" r="5.5" />
          <line x1="4.5" y1="8" x2="11.5" y2="8" />
          <line x1="8" y1="4.5" x2="8" y2="11.5" />
        </g>
      );
    case "core_switch":
    case "dist_switch":
    case "access_switch":
      return (
        <g stroke={color} strokeWidth="1.3" fill="none">
          <rect x="1.5" y="4.5" width="13" height="7" rx="1.2" />
          <circle cx="4.5" cy="8" r="0.9" fill={color} />
          <circle cx="7" cy="8" r="0.9" fill={color} />
          <circle cx="9.5" cy="8" r="0.9" fill={color} />
          <circle cx="12" cy="8" r="0.9" fill={color} />
        </g>
      );
    case "ap":
      return (
        <g stroke={color} strokeWidth="1.4" fill="none" strokeLinecap="round">
          <path d="M2.5 6.5 Q8 1.5 13.5 6.5" />
          <path d="M4.8 9 Q8 6 11.2 9" />
          <circle cx="8" cy="11.8" r="1.1" fill={color} />
        </g>
      );
    default:
      return (
        <g stroke={color} strokeWidth="1.3" fill="none">
          <rect x="2.5" y="2.5" width="11" height="4.5" rx="1" />
          <rect x="2.5" y="9" width="11" height="4.5" rx="1" />
          <circle cx="5" cy="4.7" r="0.7" fill={color} />
          <circle cx="5" cy="11.2" r="0.7" fill={color} />
        </g>
      );
  }
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function quadPoint(x1: number, y1: number, cx: number, cy: number, x2: number, y2: number, t: number) {
  const mt = 1 - t;
  return {
    x: mt * mt * x1 + 2 * mt * t * cx + t * t * x2,
    y: mt * mt * y1 + 2 * mt * t * cy + t * t * y2,
  };
}

function buildMermaid(data: DiagramData): string {
  const lines = ["flowchart TD"];
  for (const n of data.nodes) {
    const sub = [n.ip, n.power, n.model, n.proposal && n.proposal !== "existing" ? n.proposal.toUpperCase() : ""]
      .filter(Boolean)
      .join(" / ");
    const label = sub ? `${n.label} (${sub})` : n.label;
    lines.push(`  ${n.id.replace(/[^a-zA-Z0-9_]/g, "_")}["${label.replace(/"/g, "'")}"]`);
  }
  const bundleSeen = new Set<string>();
  for (const e of data.edges) {
    const a = e.from.replace(/[^a-zA-Z0-9_]/g, "_");
    const b = e.to.replace(/[^a-zA-Z0-9_]/g, "_");
    if (e.bundleGroup) {
      const k = `${pairKey(a, b)}::${e.bundleGroup}`;
      if (bundleSeen.has(k)) continue;
      bundleSeen.add(k);
      const count = data.edges.filter(
        (x) => pairKey(x.from, x.to) === pairKey(e.from, e.to) && x.bundleGroup === e.bundleGroup
      ).length;
      lines.push(`  ${a} ===|"LACP ${e.bundleGroup} (${count}×)"| ${b}`);
    } else {
      lines.push(e.label ? `  ${a} -- "${e.label}" --- ${b}` : `  ${a} --- ${b}`);
    }
  }
  return lines.join("\n");
}

export function DiagramPanel() {
  const { sessions, openTab, shells, pushToast } = useAppStore();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);

  const [diagrams, setDiagrams] = useState<DiagramItem[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [name, setName] = useState("Network & Power Architecture");
  const [nodes, setNodes] = useState<DiagramNode[]>(STARTER_TEMPLATE.nodes);
  const [edges, setEdges] = useState<DiagramEdge[]>(STARTER_TEMPLATE.edges);
  const [past, setPast] = useState<DiagramData[]>([]);
  const [future, setFuture] = useState<DiagramData[]>([]);

  const [paletteTab, setPaletteTab] = useState<"network" | "electrical">("network");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [tool, setTool] = useState<"select" | "hand" | "link">("select");
  const [linkStart, setLinkStart] = useState<string | null>(null);
  const [linkKind, setLinkKind] = useState<LinkKind>("lag");
  const [linkColor, setLinkColor] = useState("#34d399");
  const [linkCount, setLinkCount] = useState(1);
  const [linkBundle, setLinkBundle] = useState("Po1");
  const [proposalFilter, setProposalFilter] = useState<"all" | "existing" | "proposed">("all");
  const [snapGrid, setSnapGrid] = useState(true);

  const [zoom, setZoom] = useState(0.55);
  const [pan, setPan] = useState({ x: 24, y: 20 });
  const [panning, setPanning] = useState<{ sx: number; sy: number; ox: number; oy: number } | null>(null);
  const [draggingGroup, setDraggingGroup] = useState<{
    sx: number;
    sy: number;
    origins: Record<string, { x: number; y: number }>;
  } | null>(null);
  const [bendingEdge, setBendingEdge] = useState<{
    edgeId: string;
    ax: number;
    ay: number;
    bx: number;
    by: number;
    nx: number;
    ny: number;
    baseAutoOffset: number;
  } | null>(null);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);

  const pushHistory = () => {
    setPast((p) => [...p.slice(-24), { nodes, edges }]);
    setFuture([]);
  };

  const undo = () => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setFuture((f) => [{ nodes, edges }, ...f.slice(0, 24)]);
    setPast((p) => p.slice(0, -1));
    setNodes(prev.nodes);
    setEdges(prev.edges);
    setSelectedIds([]);
    setSelectedEdgeId(null);
  };

  const redo = () => {
    if (future.length === 0) return;
    const next = future[0];
    setPast((p) => [...p.slice(-24), { nodes, edges }]);
    setFuture((f) => f.slice(1));
    setNodes(next.nodes);
    setEdges(next.edges);
  };

  const loadList = async () => {
    try {
      setDiagrams(await api.listDiagrams());
    } catch {
      // ignore
    }
  };

  // Dynamic auto-scaling sheet bounds — expands automatically as nodes are added or dragged!
  const sheetW = Math.max(
    MIN_SHEET_W,
    ...nodes.map((n) => n.x + 360)
  );
  const sheetH = Math.max(
    MIN_SHEET_H,
    ...nodes.map((n) => n.y + 300)
  );

  const fitSheet = (overrideNodes?: DiagramNode[]) => {
    const targetNodes = overrideNodes ?? nodes;
    const rect = canvasBoxRef.current?.getBoundingClientRect();
    if (!rect || targetNodes.length === 0) {
      setZoom(0.6);
      setPan({ x: 24, y: 20 });
      return;
    }
    const minX = Math.min(...targetNodes.map((n) => n.x - 120));
    const maxX = Math.max(...targetNodes.map((n) => n.x + 120));
    const minY = Math.min(...targetNodes.map((n) => n.y - 80));
    const maxY = Math.max(...targetNodes.map((n) => n.y + 80));
    const w = Math.max(360, maxX - minX);
    const h = Math.max(240, maxY - minY);
    const nextZoom = Math.min(
      1.6,
      Math.max(0.18, Math.min((rect.width - 48) / w, (rect.height - 48) / h))
    );
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({
      x: Math.round((rect.width - w * nextZoom) / 2 - minX * nextZoom),
      y: Math.round((rect.height - h * nextZoom) / 2 - minY * nextZoom),
    });
  };

  useEffect(() => {
    void loadList();
    const timer = setTimeout(() => fitSheet(), 60);
    const ro = new ResizeObserver(() => fitSheet());
    if (canvasBoxRef.current) ro.observe(canvasBoxRef.current);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  // Keyboard shortcuts: M, H, C, Ctrl+A, Ctrl+Z, Ctrl+Y, Ctrl+D, Delete
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const lower = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && lower === "a") {
        e.preventDefault();
        setSelectedIds(nodes.map((n) => n.id));
        setSelectedEdgeId(null);
      } else if ((e.ctrlKey || e.metaKey) && lower === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && lower === "y") {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && lower === "d" && selectedIds.length > 0) {
        e.preventDefault();
        pushHistory();
        const dupes = nodes
          .filter((n) => selectedIds.includes(n.id))
          .map((n) => ({
            ...n,
            id: `n_${crypto.randomUUID().slice(0, 8)}`,
            label: `${n.label}-copy`,
            x: n.x + 60,
            y: n.y + 60,
          }));
        setNodes((p) => [...p, ...dupes]);
        setSelectedIds(dupes.map((d) => d.id));
      } else if (lower === "m" && !e.ctrlKey && !e.metaKey) {
        setTool("select");
        setLinkStart(null);
      } else if (lower === "h" && !e.ctrlKey && !e.metaKey) {
        setTool("hand");
        setLinkStart(null);
      } else if (lower === "c" && !e.ctrlKey && !e.metaKey) {
        setTool("link");
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedIds.length > 0) {
          pushHistory();
          const idSet = new Set(selectedIds);
          setNodes((p) => p.filter((n) => !idSet.has(n.id)));
          setEdges((p) => p.filter((ed) => !idSet.has(ed.from) && !idSet.has(ed.to)));
          setSelectedIds([]);
        } else if (selectedEdgeId) {
          pushHistory();
          setEdges((p) => p.filter((ed) => ed.id !== selectedEdgeId));
          setSelectedEdgeId(null);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nodes, edges, selectedIds, selectedEdgeId, past, future]);

  const clientToSvg = (clientX: number, clientY: number) => {
    const rect = canvasBoxRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const snap = (v: number) => (snapGrid ? Math.round(v / 20) * 20 : Math.round(v));

  const loadDiagram = (item: DiagramItem) => {
    try {
      const parsed = JSON.parse(item.data_json) as DiagramData;
      setCurrentId(item.id);
      setName(item.name);
      setNodes(parsed.nodes ?? []);
      setEdges(parsed.edges ?? []);
      setPast([]);
      setFuture([]);
      setSelectedIds([]);
      setSelectedEdgeId(null);
      setTimeout(() => fitSheet(parsed.nodes ?? []), 30);
    } catch {
      pushToast("Could not parse diagram JSON", "error");
    }
  };

  const saveDiagram = async () => {
    try {
      const saved = await api.upsertDiagram({
        id: currentId,
        name: name.trim() || "Untitled Diagram",
        description: `${nodes.length} nodes, ${edges.length} links`,
        data_json: JSON.stringify({ nodes, edges }),
      });
      setCurrentId(saved.id);
      await loadList();
      pushToast("Diagram saved to vault", "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const addNode = (kind: DeviceKind) => {
    pushHistory();
    const meta = DEVICE_META[kind];
    const rect = canvasBoxRef.current?.getBoundingClientRect();
    const center = clientToSvg(
      (rect?.left ?? 0) + (rect?.width ?? 700) / 2,
      (rect?.top ?? 0) + (rect?.height ?? 500) / 2
    );
    const n: DiagramNode = {
      id: `n_${crypto.randomUUID().slice(0, 8)}`,
      label: `${meta.short}-${nodes.length + 1}`,
      kind,
      x: Math.max(120, snap(center.x)),
      y: Math.max(80, snap(center.y)),
      ip: "",
      model: meta.name,
      vlans: "",
      ports: "",
      power: meta.electrical ? "230V" : "",
      notes: "",
      proposal: proposalFilter === "proposed" ? "proposed" : "existing",
    };
    setNodes((prev) => [...prev, n]);
    setSelectedIds([n.id]);
    setSelectedEdgeId(null);
    setTool("select");
  };

  const generateFromSessions = () => {
    if (sessions.length === 0) {
      pushToast("No saved sessions yet — loaded Network & Power template", "info");
      setNodes(STARTER_TEMPLATE.nodes);
      setEdges(STARTER_TEMPLATE.edges);
      setTimeout(() => fitSheet(STARTER_TEMPLATE.nodes), 30);
      return;
    }
    pushHistory();
    const core: DiagramNode = {
      id: "core_root",
      label: "CORE-SWITCH",
      kind: "core_switch",
      x: 900,
      y: 180,
      ip: "10.0.0.1",
      model: "L3 Core",
      vlans: "All",
      ports: `${sessions.length}+ ports`,
      notes: "Auto-generated hub",
      proposal: "existing",
    };
    const generated: DiagramNode[] = [core];
    const genEdges: DiagramEdge[] = [];
    sessions.slice(0, 30).forEach((s: SessionItem, i: number) => {
      const col = i % 5;
      const row = Math.floor(i / 5);
      const kind: DeviceKind =
        s.protocol === "ssh"
          ? s.name.toLowerCase().includes("sw")
            ? "access_switch"
            : s.name.toLowerCase().includes("fw")
            ? "firewall"
            : "server"
          : s.protocol === "rdp" || s.protocol === "vnc"
          ? "server"
          : "access_switch";
      const nid = `sess_${s.id.slice(0, 8)}`;
      generated.push({
        id: nid,
        label: s.name,
        kind,
        x: 340 + col * 280,
        y: 440 + row * 190,
        ip: s.host,
        model: s.protocol.toUpperCase(),
        vlans: "",
        ports: s.port ? `:${s.port}` : "",
        notes: s.notes,
        proposal: "existing",
        sessionId: s.id,
      });
      genEdges.push({
        id: `e_${i}`,
        from: core.id,
        to: nid,
        label: `${s.protocol.toUpperCase()}:${s.port}`,
        kind: kind === "access_switch" ? "10g_fiber" : "1g_copper",
        color: kind === "access_switch" ? "#a78bfa" : "#38bdf8",
        proposal: "existing",
      });
    });
    setCurrentId(null);
    setName("Sessions Topology");
    setNodes(generated);
    setEdges(genEdges);
    setTimeout(() => fitSheet(generated), 30);
    pushToast(`Generated diagram from ${sessions.length} saved session(s)`, "success");
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tool === "hand" || e.button === 1) {
      e.preventDefault();
      setPanning({ sx: e.clientX, sy: e.clientY, ox: pan.x, oy: pan.y });
      return;
    }
    if (tool === "select") {
      const pt = clientToSvg(e.clientX, e.clientY);
      setMarquee({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
      if (!e.shiftKey) setSelectedIds([]);
      setSelectedEdgeId(null);
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (bendingEdge) {
      const pt = clientToSvg(e.clientX, e.clientY);
      const midX = (bendingEdge.ax + bendingEdge.bx) / 2;
      const midY = (bendingEdge.ay + bendingEdge.by) / 2;
      const proj = (pt.x - midX) * bendingEdge.nx + (pt.y - midY) * bendingEdge.ny;
      const manualBend = Math.round(
        Math.max(-520, Math.min(520, proj * 1.4 - bendingEdge.baseAutoOffset))
      );
      setEdges((prev) =>
        prev.map((ed) => (ed.id === bendingEdge.edgeId ? { ...ed, bend: manualBend } : ed))
      );
      return;
    }
    if (panning) {
      setPan({ x: panning.ox + (e.clientX - panning.sx), y: panning.oy + (e.clientY - panning.sy) });
      return;
    }
    if (draggingGroup) {
      const pt = clientToSvg(e.clientX, e.clientY);
      const dx = pt.x - draggingGroup.sx;
      const dy = pt.y - draggingGroup.sy;
      setNodes((prev) =>
        prev.map((n) => {
          const orig = draggingGroup.origins[n.id];
          if (!orig) return n;
          return {
            ...n,
            x: Math.max(80, snap(orig.x + dx)),
            y: Math.max(50, snap(orig.y + dy)),
          };
        })
      );
      return;
    }
    if (marquee) {
      const pt = clientToSvg(e.clientX, e.clientY);
      setMarquee({ ...marquee, x2: pt.x, y2: pt.y });
    }
  };

  const handleCanvasMouseUp = () => {
    if (marquee) {
      const minX = Math.min(marquee.x1, marquee.x2);
      const maxX = Math.max(marquee.x1, marquee.x2);
      const minY = Math.min(marquee.y1, marquee.y2);
      const maxY = Math.max(marquee.y1, marquee.y2);
      if (maxX - minX > 6 || maxY - minY > 6) {
        setSelectedIds(
          nodes.filter((n) => n.x >= minX && n.x <= maxX && n.y >= minY && n.y <= maxY).map((n) => n.id)
        );
      }
      setMarquee(null);
    }
    setBendingEdge(null);
    setPanning(null);
    setDraggingGroup(null);
  };

  const handleNodeMouseDown = (e: React.MouseEvent, node: DiagramNode) => {
    e.stopPropagation();
    if (tool === "hand") {
      setPanning({ sx: e.clientX, sy: e.clientY, ox: pan.x, oy: pan.y });
      return;
    }
    if (tool === "link") {
      if (!linkStart) {
        setLinkStart(node.id);
        pushToast(`Click target device to connect ${linkCount}× link(s) from "${node.label}"`, "info");
      } else if (linkStart !== node.id) {
        pushHistory();
        const count = Math.max(1, Math.min(8, linkCount));
        const useBundle = count >= 2 || linkKind === "lag" ? linkBundle.trim() || "Po1" : "";
        const added: DiagramEdge[] = [];
        for (let i = 0; i < count; i++) {
          added.push({
            id: `e_${crypto.randomUUID().slice(0, 8)}`,
            from: linkStart,
            to: node.id,
            label: count > 1 ? `Link-${i + 1}` : LINK_META[linkKind].name.split(" ")[0],
            kind: linkKind,
            color: linkColor,
            bundleGroup: useBundle || undefined,
            proposal: proposalFilter === "proposed" ? "proposed" : "existing",
            bend: 0,
            labelPos: count > 1 ? Number((0.35 + (i / Math.max(1, count - 1)) * 0.3).toFixed(2)) : 0.5,
          });
        }
        setEdges((prev) => [...prev, ...added]);
        setSelectedEdgeId(added[0].id);
        setSelectedIds([]);
        setLinkStart(null);
        pushToast(
          count > 1 ? `Added ${count}× LACP bundled links (${useBundle})` : "Link created",
          "success"
        );
      }
      return;
    }

    pushHistory();
    let nextSel = selectedIds;
    if (e.shiftKey) {
      nextSel = selectedIds.includes(node.id)
        ? selectedIds.filter((id) => id !== node.id)
        : [...selectedIds, node.id];
    } else if (!selectedIds.includes(node.id)) {
      nextSel = [node.id];
    }
    setSelectedIds(nextSel);
    setSelectedEdgeId(null);

    const pt = clientToSvg(e.clientX, e.clientY);
    const origins: Record<string, { x: number; y: number }> = {};
    for (const n of nodes) {
      if (nextSel.includes(n.id)) origins[n.id] = { x: n.x, y: n.y };
    }
    setDraggingGroup({ sx: pt.x, sy: pt.y, origins });
  };

  const exportSvg = async () => {
    if (!svgRef.current) return;
    const dest = await save({
      defaultPath: `${name.replace(/[^a-zA-Z0-9_-]/g, "_")}.svg`,
      filters: [{ name: "SVG Vector Chart", extensions: ["svg"] }],
    });
    if (!dest) return;
    try {
      const source = new XMLSerializer().serializeToString(svgRef.current);
      await api.saveTextFile(dest, source);
      pushToast(`Saved SVG diagram to ${dest}`, "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const launchLinkedSession = (sessionId: string) => {
    const s = sessions.find((x) => x.id === sessionId);
    if (!s) return;
    if (s.protocol === "browser") {
      openTab({ id: `browser-${crypto.randomUUID()}`, title: s.name, kind: "browser", url: s.host });
    } else if (s.protocol === "vnc") {
      openTab({ id: `vnc-${crypto.randomUUID()}`, title: `VNC: ${s.name}`, kind: "vnc", protocol: "vnc", host: s.host, port: s.port, sessionId: s.id });
    } else if (s.protocol === "rdp") {
      void api.launchRdp(s.host, s.port, s.username, s.id);
    } else {
      openTab({
        id: `term-${crypto.randomUUID()}`,
        title: s.name,
        kind: "terminal",
        protocol: s.protocol,
        host: s.host,
        port: s.port,
        username: s.username,
        sessionId: s.id,
        shell: s.protocol === "local_shell" ? shells[0] : undefined,
      });
    }
  };

  const visibleNodes = nodes.filter((n) => {
    const p = n.proposal ?? "existing";
    if (proposalFilter === "existing") return p !== "proposed";
    return true;
  });
  const visibleNodeIds = new Set(visibleNodes.map((n) => n.id));
  const visibleEdges = edges.filter((e) => {
    if (!visibleNodeIds.has(e.from) || !visibleNodeIds.has(e.to)) return false;
    const p = e.proposal ?? "existing";
    if (proposalFilter === "existing") return p !== "proposed";
    return true;
  });

  const pairGroups = new Map<string, DiagramEdge[]>();
  for (const e of visibleEdges) {
    const k = pairKey(e.from, e.to);
    const list = pairGroups.get(k) ?? [];
    list.push(e);
    pairGroups.set(k, list);
  }

  const edgeGeometry: {
    edge: DiagramEdge;
    x1: number;
    y1: number;
    cx: number;
    cy: number;
    x2: number;
    y2: number;
    nx: number;
    ny: number;
    baseAutoOffset: number;
    midX: number;
    midY: number;
    handleX: number;
    handleY: number;
  }[] = [];

  const bundleOverlays: {
    key: string;
    label: string;
    cx: number;
    cy: number;
    angleDeg: number;
    span: number;
    color: string;
  }[] = [];

  for (const [pk, group] of pairGroups.entries()) {
    const n = group.length;
    const baseA = visibleNodes.find((x) => x.id === group[0].from);
    const baseB = visibleNodes.find((x) => x.id === group[0].to);
    if (!baseA || !baseB) continue;

    const [pA, pB] = baseA.id < baseB.id ? [baseA, baseB] : [baseB, baseA];
    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;
    const spacing = n === 1 ? 0 : n <= 3 ? 62 : 48;

    const bundleBuckets = new Map<string, { points: { x: number; y: number }[]; color: string }>();

    group.forEach((edge, idx) => {
      const a = visibleNodes.find((x) => x.id === edge.from)!;
      const b = visibleNodes.find((x) => x.id === edge.to)!;
      const offsetIndex = idx - (n - 1) / 2;
      const baseAutoOffset = offsetIndex * spacing * 1.35;
      const totalOffset = baseAutoOffset + (edge.bend ?? 0);
      const cx = (a.x + b.x) / 2 + nx * totalOffset;
      const cy = (a.y + b.y) / 2 + ny * totalOffset;
      const t = edge.labelPos ?? (n <= 2 ? 0.5 : 0.36 + (idx % 3) * 0.14);
      const mid = quadPoint(a.x, a.y, cx, cy, b.x, b.y, t);
      const handle = quadPoint(a.x, a.y, cx, cy, b.x, b.y, 0.5);
      edgeGeometry.push({ edge, x1: a.x, y1: a.y, cx, cy, x2: b.x, y2: b.y, nx, ny, baseAutoOffset, midX: mid.x, midY: mid.y, handleX: handle.x, handleY: handle.y });

      if (edge.bundleGroup) {
        const bKey = `${pk}::${edge.bundleGroup}`;
        const bucket = bundleBuckets.get(bKey) ?? {
          points: [],
          color: edge.color || LINK_META[edge.kind].color,
        };
        bucket.points.push(handle);
        bundleBuckets.set(bKey, bucket);
      }
    });

    for (const [bKey, bucket] of bundleBuckets.entries()) {
      if (bucket.points.length < 2) continue;
      const bundleName = bKey.split("::").pop() ?? "LACP";
      const avgX = bucket.points.reduce((s, p) => s + p.x, 0) / bucket.points.length;
      const avgY = bucket.points.reduce((s, p) => s + p.y, 0) / bucket.points.length;
      const maxDist = Math.max(...bucket.points.map((p) => Math.hypot(p.x - avgX, p.y - avgY)));
      const span = Math.max(54, maxDist * 2 + 34);
      const angleDeg = (Math.atan2(ny, nx) * 180) / Math.PI;
      bundleOverlays.push({ key: bKey, label: `LACP · ${bundleName} (${bucket.points.length}×)`, cx: avgX, cy: avgY, angleDeg, span, color: bucket.color });
    }
  }

  const newCount = nodes.filter((n) => n.proposal === "proposed").length;
  const chgCount = nodes.filter((n) => n.proposal === "upgrade").length;
  const remCount = nodes.filter((n) => n.proposal === "remove").length;

  const selectedNode = selectedIds.length === 1 ? nodes.find((n) => n.id === selectedIds[0]) ?? null : null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) ?? null;

  return (
    <div className="h-full flex bg-vault-bg overflow-hidden text-xs">
      {/* Left Palette: Network + Electrical */}
      <div className="w-56 shrink-0 bg-vault-panel border-r border-vault-border flex flex-col overflow-hidden">
        <div className="grid grid-cols-2 border-b border-vault-border text-[11px] font-medium">
          <button
            onClick={() => setPaletteTab("network")}
            className={`flex items-center justify-center gap-1 py-2 border-b-2 transition ${
              paletteTab === "network" ? "border-sky-400 text-sky-400 bg-sky-500/5" : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Network className="w-3.5 h-3.5" /> Network
          </button>
          <button
            onClick={() => setPaletteTab("electrical")}
            className={`flex items-center justify-center gap-1 py-2 border-b-2 transition ${
              paletteTab === "electrical" ? "border-amber-400 text-amber-400 bg-amber-500/5" : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Zap className="w-3.5 h-3.5" /> Electrical
          </button>
        </div>

        <div className="p-2.5 border-b border-vault-border">
          <div className="grid grid-cols-2 gap-1.5">
            {(paletteTab === "network" ? NETWORK_DEVICES : ELECTRICAL_DEVICES).map((k) => {
              const m = DEVICE_META[k];
              return (
                <button
                  key={k}
                  onClick={() => addNode(k)}
                  title={m.name}
                  className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-vault-border hover:bg-vault-surface text-[10px] text-left text-slate-200"
                >
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: m.color }} />
                  <span className="truncate font-medium">{m.short}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-2.5 border-b border-vault-border space-y-1.5">
          <div className="font-semibold text-slate-200 text-[11px]">Templates</div>
          <button
            onClick={() => {
              pushHistory();
              setCurrentId(null);
              setName("Network & Power Architecture");
              setNodes(STARTER_TEMPLATE.nodes);
              setEdges(STARTER_TEMPLATE.edges);
              setTimeout(() => fitSheet(STARTER_TEMPLATE.nodes), 30);
            }}
            className="w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-400 border border-sky-500/30 hover:bg-sky-500/25 font-medium"
          >
            <Sparkles className="w-3.5 h-3.5" /> Network + Power Demo
          </button>
          <button
            onClick={generateFromSessions}
            className="w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200"
          >
            <Server className="w-3.5 h-3.5" /> From Saved Sessions
          </button>
        </div>

        <div className="flex-1 overflow-auto p-2.5 space-y-1.5">
          <div className="font-semibold text-slate-400 text-[10px] uppercase tracking-wider">
            Saved Diagrams ({diagrams.length})
          </div>
          {diagrams.map((d) => (
            <div
              key={d.id}
              onClick={() => loadDiagram(d)}
              className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg cursor-pointer ${
                currentId === d.id
                  ? "bg-sky-500/15 border border-sky-500/30 text-sky-300"
                  : "hover:bg-vault-surface text-slate-300 border border-transparent"
              }`}
            >
              <div className="min-w-0">
                <div className="truncate font-medium">{d.name}</div>
                <div className="text-[10px] text-slate-500 truncate">{d.description}</div>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  void api.deleteDiagram(d.id).then(loadList);
                }}
                className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-400"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Center Auto-Scaling Canvas */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <div className="px-2.5 py-1.5 bg-vault-panel border-b border-vault-border flex items-center gap-1.5 flex-wrap">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="bg-vault-bg border border-vault-border rounded-lg px-2.5 py-1 text-xs font-semibold outline-none focus:border-sky-400 w-44"
          />

          <div className="flex items-center gap-0.5 p-0.5 bg-vault-bg rounded-lg border border-vault-border">
            <button
              onClick={() => { setTool("select"); setLinkStart(null); }}
              title="Mouse Select / Box Select (M)"
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium ${tool === "select" ? "bg-sky-500/20 text-sky-300" : "text-slate-400 hover:text-slate-200"}`}
            >
              <MousePointer2 className="w-3.5 h-3.5" /> Mouse
              <kbd className="text-[9px] px-1 rounded bg-vault-surface border border-vault-border">M</kbd>
            </button>
            <button
              onClick={() => { setTool("hand"); setLinkStart(null); }}
              title="Hand Pan Tool (H)"
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium ${tool === "hand" ? "bg-sky-500/20 text-sky-300" : "text-slate-400 hover:text-slate-200"}`}
            >
              <Hand className="w-3.5 h-3.5" /> Hand
              <kbd className="text-[9px] px-1 rounded bg-vault-surface border border-vault-border">H</kbd>
            </button>
            <button
              onClick={() => setTool("link")}
              title="Cable / Power / LACP Link Tool (C)"
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium ${tool === "link" ? "bg-sky-500/20 text-sky-300" : "text-slate-400 hover:text-slate-200"}`}
            >
              <Link2 className="w-3.5 h-3.5" /> Cable
              <kbd className="text-[9px] px-1 rounded bg-vault-surface border border-vault-border">C</kbd>
            </button>
          </div>

          <button onClick={undo} disabled={past.length === 0} title="Undo (Ctrl+Z)" className="p-1.5 rounded hover:bg-vault-surface text-slate-300 disabled:opacity-30">
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button onClick={redo} disabled={future.length === 0} title="Redo (Ctrl+Y)" className="p-1.5 rounded hover:bg-vault-surface text-slate-300 disabled:opacity-30">
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => setSelectedIds(nodes.map((n) => n.id))} title="Select All (Ctrl+A)" className="p-1.5 rounded hover:bg-vault-surface text-slate-300">
            <CheckSquare className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setSnapGrid((v) => !v)}
            title="Toggle Snap to Grid"
            className={`px-2 py-1 rounded border text-[10px] font-medium ${snapGrid ? "border-sky-500/40 bg-sky-500/15 text-sky-300" : "border-vault-border text-slate-400"}`}
          >
            Snap
          </button>

          <div className="flex items-center gap-0.5 p-0.5 bg-vault-bg rounded-lg border border-vault-border" title="Project Proposal Filter">
            <Layers className="w-3.5 h-3.5 text-slate-400 mx-1" />
            {(["all", "existing", "proposed"] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => setProposalFilter(mode)}
                className={`px-1.5 py-0.5 rounded text-[10px] capitalize font-medium ${proposalFilter === mode ? "bg-emerald-500/20 text-emerald-300" : "text-slate-400 hover:text-slate-200"}`}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 ml-auto">
            <button onClick={() => setZoom((z) => Math.max(0.18, Number((z - 0.1).toFixed(2))))} title="Zoom Out" className="p-1.5 rounded hover:bg-vault-surface text-slate-300">
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[10px] font-mono w-9 text-center text-slate-400">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom((z) => Math.min(3, Number((z + 0.1).toFixed(2))))} title="Zoom In" className="p-1.5 rounded hover:bg-vault-surface text-slate-300">
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => fitSheet()} title="Auto-Fit All Devices" className="flex items-center gap-1 px-2 py-1 rounded border border-vault-border hover:bg-vault-surface text-[10px] text-slate-200">
              <Maximize2 className="w-3 h-3" /> Fit
            </button>
            <button
              onClick={() => {
                void navigator.clipboard.writeText(buildMermaid({ nodes, edges }));
                pushToast("Copied Mermaid chart syntax", "success");
              }}
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => void exportSvg()} title="Export SVG" className="flex items-center gap-1 px-2 py-1.5 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200">
              <Download className="w-3.5 h-3.5" /> SVG
            </button>
            <button onClick={() => void saveDiagram()} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold">
              <Save className="w-3.5 h-3.5" /> Save
            </button>
          </div>
        </div>

        {tool === "link" && (
          <div className="px-3 py-1.5 bg-vault-surface border-b border-vault-border flex items-center gap-3 flex-wrap text-[11px]">
            <span className="font-semibold text-sky-300">Cable Setup:</span>
            <select
              value={linkKind}
              onChange={(e) => {
                const k = e.target.value as LinkKind;
                setLinkKind(k);
                setLinkColor(LINK_META[k].color);
              }}
              className="bg-vault-bg border border-vault-border rounded px-2 py-0.5"
            >
              {(Object.keys(LINK_META) as LinkKind[]).map((k) => (
                <option key={k} value={k}>
                  {LINK_META[k].name}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1 text-slate-300">
              Uplinks:
              <select value={linkCount} onChange={(e) => setLinkCount(Number(e.target.value))} className="bg-vault-bg border border-vault-border rounded px-1.5 py-0.5">
                {[1, 2, 3, 4, 6, 8].map((n) => (
                  <option key={n} value={n}>{n}×</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1 text-slate-300">
              LACP:
              <input value={linkBundle} onChange={(e) => setLinkBundle(e.target.value)} placeholder="Po1" className="w-16 bg-vault-bg border border-vault-border rounded px-1.5 py-0.5 font-mono" />
            </label>
            <div className="flex items-center gap-1">
              {CABLE_COLORS.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setLinkColor(col)}
                  className={`w-4 h-4 rounded-full border-2 ${linkColor === col ? "border-white scale-110" : "border-transparent"}`}
                  style={{ backgroundColor: col }}
                />
              ))}
            </div>
          </div>
        )}

        {/* Auto-Scaling Canvas */}
        <div
          ref={canvasBoxRef}
          onMouseDown={handleCanvasMouseDown}
          onMouseMove={handleCanvasMouseMove}
          onMouseUp={handleCanvasMouseUp}
          onMouseLeave={handleCanvasMouseUp}
          onWheel={(e) => {
            e.preventDefault();
            setZoom((z) => Math.min(3, Math.max(0.18, Number((z + (e.deltaY < 0 ? 0.08 : -0.08)).toFixed(2)))));
          }}
          style={{ backgroundColor: "var(--v-canvas)" }}
          className={`flex-1 overflow-hidden relative ${tool === "hand" ? (panning ? "cursor-grabbing" : "cursor-grab") : "cursor-default"}`}
        >
          <svg
            ref={svgRef}
            width={sheetW}
            height={sheetH}
            viewBox={`0 0 ${sheetW} ${sheetH}`}
            xmlns="http://www.w3.org/2000/svg"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: "0 0",
            }}
            className="block select-none"
          >
            <defs>
              <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#334155" strokeOpacity="0.28" strokeWidth="0.8" />
              </pattern>
            </defs>
            <rect width={sheetW} height={sheetH} fill="#0b1120" />
            <rect width={sheetW} height={sheetH} fill="url(#grid)" />

            {/* Cables */}
            {edgeGeometry.map(({ edge, x1, y1, cx, cy, x2, y2, nx, ny, baseAutoOffset, midX, midY, handleX, handleY }) => {
              const meta = LINK_META[edge.kind];
              const strokeColor = edge.color || meta.color;
              const active = edge.id === selectedEdgeId;
              const prop = PROPOSAL_META[edge.proposal ?? "existing"];
              const dash = edge.proposal === "proposed" || edge.proposal === "upgrade" ? prop.dash : meta.dash;
              const labelW = Math.max(46, edge.label.length * 7.8 + 16);
              return (
                <g
                  key={edge.id}
                  onMouseDown={(ev) => ev.stopPropagation()}
                  onClick={(ev) => { ev.stopPropagation(); setSelectedEdgeId(edge.id); setSelectedIds([]); }}
                  style={{ cursor: "pointer" }}
                >
                  <path d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`} fill="none" stroke="transparent" strokeWidth={18} />
                  <path
                    d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
                    fill="none"
                    stroke={active ? "#facc15" : strokeColor}
                    strokeWidth={active ? meta.width + 2 : meta.width}
                    strokeDasharray={dash}
                    strokeOpacity={edge.proposal === "remove" ? 0.5 : 0.96}
                  />
                  {edge.label && (
                    <g>
                      <rect x={midX - labelW / 2} y={midY - 11} width={labelW} height={22} rx={6} fill="#0b1120" stroke={active ? "#facc15" : strokeColor} strokeWidth={active ? 1.6 : 1.1} />
                      <text x={midX} y={midY + 4} textAnchor="middle" fill="#f8fafc" fontSize="11.5" fontWeight="700" fontFamily="Consolas, monospace">
                        {edge.label}
                      </text>
                    </g>
                  )}
                  {active && (
                    <g
                      style={{ cursor: "grab" }}
                      onMouseDown={(ev) => {
                        ev.stopPropagation();
                        pushHistory();
                        setBendingEdge({ edgeId: edge.id, ax: x1, ay: y1, bx: x2, by: y2, nx, ny, baseAutoOffset });
                      }}
                    >
                      <circle cx={handleX} cy={handleY} r={12} fill="#facc15" fillOpacity={0.28} />
                      <circle cx={handleX} cy={handleY} r={6.5} fill="#facc15" stroke="#0b1120" strokeWidth={2} />
                    </g>
                  )}
                </g>
              );
            })}

            {/* Dotted LACP Capsule Boxes */}
            {bundleOverlays.map((b) => (
              <g key={b.key} style={{ pointerEvents: "none" }}>
                <rect x={b.cx - b.span / 2} y={b.cy - 20} width={b.span} height={40} rx={20} fill="none" stroke={b.color} strokeWidth={2} strokeDasharray="6 5" transform={`rotate(${b.angleDeg}, ${b.cx}, ${b.cy})`} />
                <rect x={b.cx - b.label.length * 4 - 10} y={b.cy - 40} width={b.label.length * 8 + 20} height={20} rx={10} fill="#0b1120" stroke={b.color} strokeWidth={1.3} />
                <text x={b.cx} y={b.cy - 26.5} textAnchor="middle" fill={b.color} fontSize="11" fontWeight="bold" fontFamily="Segoe UI, sans-serif">
                  {b.label}
                </text>
              </g>
            ))}

            {/* Network & Electrical Device Nodes with Vector Glyphs */}
            {visibleNodes.map((n) => {
              const m = DEVICE_META[n.kind];
              const active = selectedIds.includes(n.id) || n.id === linkStart;
              const prop = PROPOSAL_META[n.proposal ?? "existing"];
              const borderColor = active ? "#facc15" : prop.stroke || m.color;
              const subLine = m.electrical ? (n.power || n.model) : (n.ip || n.model);
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x - 80}, ${n.y - 35})`}
                  opacity={n.proposal === "remove" ? 0.55 : 1}
                  style={{ cursor: tool === "hand" ? "grab" : tool === "link" ? "crosshair" : "move" }}
                  onMouseDown={(ev) => handleNodeMouseDown(ev, n)}
                >
                  <rect width={160} height={70} rx={12} fill={m.bg} stroke={borderColor} strokeWidth={active ? 2.8 : 1.8} strokeDasharray={prop.dash} />
                  <g transform="translate(9, 8)">
                    <DeviceGlyph kind={n.kind} color={m.color} />
                  </g>
                  <rect width={40} height={16} x={29} y={8} rx={4} fill={m.color} fillOpacity={0.2} />
                  <text x={49} y={19.5} textAnchor="middle" fill={m.color} fontSize="9" fontWeight="bold" fontFamily="Segoe UI, sans-serif">
                    {m.short}
                  </text>
                  <text x={152} y={19.5} textAnchor="end" fill="#cbd5e1" fontSize="9.5" fontFamily="Consolas, monospace">
                    {m.electrical ? (n.power ?? "") : n.ports}
                  </text>
                  <text x={80} y={42} textAnchor="middle" fill="#f8fafc" fontSize="13.5" fontWeight="bold" fontFamily="Segoe UI, sans-serif">
                    {n.label}
                  </text>
                  <text x={80} y={59} textAnchor="middle" fill="#e2e8f0" fontSize="10.5" fontFamily="Consolas, monospace">
                    {subLine}
                  </text>
                  {prop.badge && (
                    <g transform="translate(114, -10)">
                      <rect width={42} height={16} rx={8} fill={prop.stroke} />
                      <text x={21} y={11.5} textAnchor="middle" fill="#0f172a" fontSize="8.8" fontWeight="bold">
                        {prop.badge}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {marquee && (
              <rect
                x={Math.min(marquee.x1, marquee.x2)}
                y={Math.min(marquee.y1, marquee.y2)}
                width={Math.abs(marquee.x2 - marquee.x1)}
                height={Math.abs(marquee.y2 - marquee.y1)}
                fill="rgba(56,189,248,0.14)"
                stroke="#38bdf8"
                strokeDasharray="4 3"
                strokeWidth={1.2}
              />
            )}
          </svg>
        </div>

        <div className="px-3 py-1.5 bg-vault-panel border-t border-vault-border flex items-center justify-between gap-3 text-[10px] text-slate-400 flex-wrap">
          <div className="flex items-center gap-3 flex-wrap">
            <span>Auto-Sheet: {sheetW}×{sheetH}</span>
            <span className="text-emerald-400 font-semibold">{newCount} Proposed</span>
            <span className="text-amber-400 font-semibold">{chgCount} Upgrade</span>
            <span className="text-rose-400 font-semibold">{remCount} Remove</span>
            <span>• Shortcuts: M / H / C / Ctrl+Z / Ctrl+D / Ctrl+A</span>
          </div>
          {selectedIds.length > 1 && (
            <div className="flex items-center gap-2 text-amber-400">
              <span>{selectedIds.length} selected</span>
              <button
                onClick={() => {
                  pushHistory();
                  const idSet = new Set(selectedIds);
                  setNodes((p) => p.filter((n) => !idSet.has(n.id)));
                  setEdges((p) => p.filter((ed) => !idSet.has(ed.from) && !idSet.has(ed.to)));
                  setSelectedIds([]);
                }}
                className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-400"
              >
                Delete Selected
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right Device / Cable Inspector */}
      {(selectedNode || selectedEdge) && (
        <div className="w-64 shrink-0 bg-vault-panel border-l border-vault-border p-3 space-y-2.5 overflow-auto">
          {selectedNode && (
            <>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-100">Device Inspector</span>
                <button
                  onClick={() => {
                    pushHistory();
                    setNodes((p) => p.filter((x) => x.id !== selectedNode.id));
                    setEdges((p) => p.filter((e) => e.from !== selectedNode.id && e.to !== selectedNode.id));
                    setSelectedIds([]);
                  }}
                  className="p-1 text-slate-400 hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {(
                [
                  ["Label / Hostname", "label"],
                  ["IP Address", "ip"],
                  ["Model / Rating", "model"],
                  ["Power / Load (e.g. 6kVA, 16A)", "power"],
                  ["VLANs", "vlans"],
                  ["Ports", "ports"],
                ] as const
              ).map(([lbl, key]) => (
                <div key={key}>
                  <label className="block text-[10px] text-slate-400 mb-0.5">{lbl}</label>
                  <input
                    value={selectedNode[key] ?? ""}
                    onChange={(e) =>
                      setNodes((p) =>
                        p.map((n) => (n.id === selectedNode.id ? { ...n, [key]: e.target.value } : n))
                      )
                    }
                    className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 text-xs outline-none focus:border-sky-400"
                  />
                </div>
              ))}

              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Proposal Stage</label>
                <select
                  value={selectedNode.proposal ?? "existing"}
                  onChange={(e) =>
                    setNodes((p) =>
                      p.map((n) => (n.id === selectedNode.id ? { ...n, proposal: e.target.value as ProposalState } : n))
                    )
                  }
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 text-xs"
                >
                  {(Object.keys(PROPOSAL_META) as ProposalState[]).map((k) => (
                    <option key={k} value={k}>{PROPOSAL_META[k].label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Link to Vault Session</label>
                <select
                  value={selectedNode.sessionId ?? ""}
                  onChange={(e) =>
                    setNodes((p) =>
                      p.map((n) => (n.id === selectedNode.id ? { ...n, sessionId: e.target.value || null } : n))
                    )
                  }
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 text-xs"
                >
                  <option value="">None</option>
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.protocol})</option>
                  ))}
                </select>
              </div>

              {selectedNode.sessionId && (
                <button
                  onClick={() => launchLinkedSession(selectedNode.sessionId!)}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold"
                >
                  <Terminal className="w-3.5 h-3.5" /> Open Linked Session
                </button>
              )}
            </>
          )}

          {selectedEdge && (
            <>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-100">Cable / Power Link</span>
                <button
                  onClick={() => {
                    pushHistory();
                    setEdges((p) => p.filter((x) => x.id !== selectedEdge.id));
                    setSelectedEdgeId(null);
                  }}
                  className="p-1 text-slate-400 hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Cable Label</label>
                <input
                  value={selectedEdge.label}
                  onChange={(e) =>
                    setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, label: e.target.value } : x)))
                  }
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 text-xs font-mono"
                />
              </div>
              <div>
                <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                  <span>Cable Bend / Angle</span>
                  <span className="font-mono">{selectedEdge.bend ?? 0}</span>
                </div>
                <input
                  type="range"
                  min={-500}
                  max={500}
                  step={5}
                  value={selectedEdge.bend ?? 0}
                  onChange={(e) =>
                    setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, bend: Number(e.target.value) } : x)))
                  }
                  className="w-full accent-sky-400"
                />
              </div>
              <div>
                <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                  <span>Label Position</span>
                  <span className="font-mono">{Math.round((selectedEdge.labelPos ?? 0.5) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={85}
                  step={1}
                  value={Math.round((selectedEdge.labelPos ?? 0.5) * 100)}
                  onChange={(e) =>
                    setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, labelPos: Number(e.target.value) / 100 } : x)))
                  }
                  className="w-full accent-sky-400"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">LACP / Bundle Group</label>
                <input
                  value={selectedEdge.bundleGroup ?? ""}
                  onChange={(e) =>
                    setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, bundleGroup: e.target.value || undefined } : x)))
                  }
                  placeholder="e.g. Po1"
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Cable Color</label>
                <div className="flex flex-wrap gap-1.5">
                  {CABLE_COLORS.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() =>
                        setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, color: col } : x)))
                      }
                      className={`w-5 h-5 rounded-full border-2 ${(selectedEdge.color || LINK_META[selectedEdge.kind].color) === col ? "border-white scale-110" : "border-transparent"}`}
                      style={{ backgroundColor: col }}
                    />
                  ))}
                </div>
              </div>
              <button
                onClick={() => {
                  pushHistory();
                  const bundle = selectedEdge.bundleGroup || "Po1";
                  const dup: DiagramEdge = {
                    ...selectedEdge,
                    id: `e_${crypto.randomUUID().slice(0, 8)}`,
                    bundleGroup: bundle,
                    label: `${selectedEdge.label}+`,
                  };
                  setEdges((p) =>
                    p.map((x) => (x.id === selectedEdge.id ? { ...x, bundleGroup: bundle } : x)).concat(dup)
                  );
                  pushToast(`Added parallel link to ${bundle}`, "success");
                }}
                className="w-full py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold"
              >
                + Add Parallel Uplink
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
