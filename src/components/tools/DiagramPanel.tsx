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
} from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import type { DiagramItem, SessionItem } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

const SHEET_W = 2400;
const SHEET_H = 1600;

type DeviceKind =
  | "cloud"
  | "firewall"
  | "router"
  | "core_switch"
  | "dist_switch"
  | "access_switch"
  | "server"
  | "ap"
  | "storage";

type LinkKind = "10g_fiber" | "1g_copper" | "lag" | "wan" | "mgmt";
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
  /** Extra manual perpendicular bend offset (-360..360) so users can angle/bend cables freely */
  bend?: number;
  /** Label slide position along cable curve (0.15..0.85) */
  labelPos?: number;
  comment?: string;
}

interface DiagramData {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

const DEVICE_META: Record<
  DeviceKind,
  { name: string; color: string; bg: string; short: string }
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
};

const CABLE_COLORS = [
  "#a78bfa",
  "#38bdf8",
  "#34d399",
  "#facc15",
  "#f87171",
  "#fb923c",
  "#22d3ee",
  "#f472b6",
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
    { id: "isp", label: "ISP Fiber", kind: "cloud", x: 760, y: 120, ip: "WAN", model: "Dual ISP", vlans: "", ports: "", notes: "", proposal: "existing" },
    { id: "fw1", label: "FW-EDGE-01", kind: "firewall", x: 760, y: 260, ip: "10.0.0.1", model: "HA Pair", vlans: "Outside/DMZ", ports: "8×10G", notes: "", proposal: "existing" },
    { id: "core1", label: "SW-CORE-01", kind: "core_switch", x: 760, y: 440, ip: "10.0.1.1", model: "L3 Core", vlans: "10,20,30,99", ports: "24×SFP+", notes: "", proposal: "existing" },
    { id: "dist1", label: "SW-DIST-A", kind: "dist_switch", x: 420, y: 680, ip: "10.0.1.11", model: "L3 Dist", vlans: "10,20", ports: "24×1G/4×10G", notes: "", proposal: "existing" },
    { id: "dist2", label: "SW-DIST-B", kind: "dist_switch", x: 1100, y: 680, ip: "10.0.1.12", model: "L3 Dist", vlans: "30,99", ports: "24×1G/4×10G", notes: "", proposal: "proposed" },
    { id: "acc1", label: "SW-ACC-FL1", kind: "access_switch", x: 260, y: 920, ip: "10.0.10.21", model: "48p PoE+", vlans: "10 (Corp)", ports: "48×1G", notes: "", proposal: "existing" },
    { id: "ap1", label: "AP-FLOOR-1", kind: "ap", x: 560, y: 920, ip: "10.0.20.51", model: "Wi-Fi 6E", vlans: "20 (WiFi)", ports: "1×2.5G", notes: "", proposal: "upgrade" },
    { id: "srv1", label: "APP-CLUSTER", kind: "server", x: 960, y: 920, ip: "10.0.30.10", model: "Proxmox", vlans: "30 (Srv)", ports: "2×10G", notes: "", proposal: "existing" },
    { id: "nas1", label: "NAS-BACKUP", kind: "storage", x: 1260, y: 920, ip: "10.0.30.50", model: "12-Bay", vlans: "30 (Srv)", ports: "2×10G", notes: "", proposal: "existing" },
  ],
  edges: [
    { id: "e1", from: "isp", to: "fw1", label: "WAN 1G", kind: "wan", color: "#fb923c", proposal: "existing" },
    { id: "e2", from: "fw1", to: "core1", label: "Te1/1 ↔ Te1/1", kind: "lag", color: "#34d399", bundleGroup: "Po1", proposal: "existing" },
    { id: "e2b", from: "fw1", to: "core1", label: "Te1/2 ↔ Te1/2", kind: "lag", color: "#34d399", bundleGroup: "Po1", proposal: "existing" },
    // 3-uplink LACP bundle between SW-CORE-01 and SW-DIST-A
    { id: "e3a", from: "core1", to: "dist1", label: "Te1/0/1", kind: "lag", color: "#a78bfa", bundleGroup: "Po10", proposal: "existing", labelPos: 0.38 },
    { id: "e3b", from: "core1", to: "dist1", label: "Te1/0/2", kind: "lag", color: "#a78bfa", bundleGroup: "Po10", proposal: "existing", labelPos: 0.5 },
    { id: "e3c", from: "core1", to: "dist1", label: "Te1/0/3", kind: "lag", color: "#a78bfa", bundleGroup: "Po10", proposal: "existing", labelPos: 0.62 },
    // Proposed 2x LACP bundle to SW-DIST-B
    { id: "e4a", from: "core1", to: "dist2", label: "Te2/0/1", kind: "lag", color: "#34d399", bundleGroup: "Po20", proposal: "proposed", labelPos: 0.42 },
    { id: "e4b", from: "core1", to: "dist2", label: "Te2/0/2", kind: "lag", color: "#34d399", bundleGroup: "Po20", proposal: "proposed", labelPos: 0.58 },
    { id: "e5", from: "dist1", to: "acc1", label: "Gi1/0/1 ↔ Te1/1", kind: "10g_fiber", color: "#38bdf8", proposal: "existing" },
    { id: "e6", from: "dist1", to: "ap1", label: "PoE+ 2.5G", kind: "1g_copper", color: "#facc15", proposal: "upgrade" },
    { id: "e7", from: "dist2", to: "srv1", label: "Bond0 2×10G", kind: "lag", color: "#22d3ee", bundleGroup: "Bond0", proposal: "proposed" },
    { id: "e8", from: "dist2", to: "nas1", label: "10G Storage", kind: "10g_fiber", color: "#f472b6", proposal: "proposed" },
  ],
};

function pairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function quadPoint(
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
  t: number
) {
  const mt = 1 - t;
  return {
    x: mt * mt * x1 + 2 * mt * t * cx + t * t * x2,
    y: mt * mt * y1 + 2 * mt * t * cy + t * t * y2,
  };
}

function buildMermaid(data: DiagramData): string {
  const lines = ["flowchart TD"];
  for (const n of data.nodes) {
    const sub = [n.ip, n.model, n.proposal && n.proposal !== "existing" ? n.proposal.toUpperCase() : ""]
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
  const [name, setName] = useState("Core Switch Architecture");
  const [nodes, setNodes] = useState<DiagramNode[]>(STARTER_TEMPLATE.nodes);
  const [edges, setEdges] = useState<DiagramEdge[]>(STARTER_TEMPLATE.edges);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [tool, setTool] = useState<"select" | "hand" | "link">("select");
  const [linkStart, setLinkStart] = useState<string | null>(null);
  const [linkKind, setLinkKind] = useState<LinkKind>("lag");
  const [linkColor, setLinkColor] = useState("#34d399");
  const [linkCount, setLinkCount] = useState(1);
  const [linkBundle, setLinkBundle] = useState("Po1");
  const [proposalFilter, setProposalFilter] = useState<"all" | "existing" | "proposed">("all");

  const [zoom, setZoom] = useState(0.65);
  const [pan, setPan] = useState({ x: 20, y: 10 });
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

  const loadList = async () => {
    try {
      setDiagrams(await api.listDiagrams());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadList();
  }, []);

  // Keyboard shortcuts: M = Mouse, H = Hand, C = Cable, Ctrl+A = Select All, Del = Delete
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const lower = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && lower === "a") {
        e.preventDefault();
        setSelectedIds(nodes.map((n) => n.id));
        setSelectedEdgeId(null);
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
          const idSet = new Set(selectedIds);
          setNodes((p) => p.filter((n) => !idSet.has(n.id)));
          setEdges((p) => p.filter((ed) => !idSet.has(ed.from) && !idSet.has(ed.to)));
          setSelectedIds([]);
        } else if (selectedEdgeId) {
          setEdges((p) => p.filter((ed) => ed.id !== selectedEdgeId));
          setSelectedEdgeId(null);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nodes, selectedIds, selectedEdgeId]);

  const clientToSvg = (clientX: number, clientY: number) => {
    const rect = canvasBoxRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const fitSheet = () => {
    const rect = canvasBoxRef.current?.getBoundingClientRect();
    if (!rect || nodes.length === 0) {
      setZoom(0.6);
      setPan({ x: 20, y: 10 });
      return;
    }
    const minX = Math.min(...nodes.map((n) => n.x - 100));
    const maxX = Math.max(...nodes.map((n) => n.x + 100));
    const minY = Math.min(...nodes.map((n) => n.y - 70));
    const maxY = Math.max(...nodes.map((n) => n.y + 70));
    const w = Math.max(300, maxX - minX);
    const h = Math.max(200, maxY - minY);
    const nextZoom = Math.min(1.5, Math.max(0.25, Math.min((rect.width - 40) / w, (rect.height - 40) / h)));
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({
      x: Math.round((rect.width - w * nextZoom) / 2 - minX * nextZoom),
      y: Math.round((rect.height - h * nextZoom) / 2 - minY * nextZoom),
    });
  };

  const loadDiagram = (item: DiagramItem) => {
    try {
      const parsed = JSON.parse(item.data_json) as DiagramData;
      setCurrentId(item.id);
      setName(item.name);
      setNodes(parsed.nodes ?? []);
      setEdges(parsed.edges ?? []);
      setSelectedIds([]);
      setSelectedEdgeId(null);
      setTimeout(fitSheet, 20);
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
    const meta = DEVICE_META[kind];
    const center = clientToSvg(
      (canvasBoxRef.current?.getBoundingClientRect().left ?? 0) +
        (canvasBoxRef.current?.getBoundingClientRect().width ?? 600) / 2,
      (canvasBoxRef.current?.getBoundingClientRect().top ?? 0) +
        (canvasBoxRef.current?.getBoundingClientRect().height ?? 400) / 2
    );
    const n: DiagramNode = {
      id: `n_${crypto.randomUUID().slice(0, 8)}`,
      label: `${meta.short}-${nodes.length + 1}`,
      kind,
      x: Math.max(100, Math.min(SHEET_W - 100, Math.round(center.x / 10) * 10)),
      y: Math.max(80, Math.min(SHEET_H - 80, Math.round(center.y / 10) * 10)),
      ip: "",
      model: meta.name,
      vlans: "",
      ports: "",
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
      pushToast("No saved sessions yet — loaded starter 3-tier template", "info");
      setNodes(STARTER_TEMPLATE.nodes);
      setEdges(STARTER_TEMPLATE.edges);
      return;
    }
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
    sessions.slice(0, 24).forEach((s: SessionItem, i: number) => {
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
        x: 360 + col * 270,
        y: 440 + row * 180,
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
    setTimeout(fitSheet, 20);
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
      // Compute perpendicular projection so quadratic control point follows the user's cursor cleanly!
      const proj = (pt.x - midX) * bendingEdge.nx + (pt.y - midY) * bendingEdge.ny;
      const manualBend = Math.round(
        Math.max(-420, Math.min(420, proj * 1.4 - bendingEdge.baseAutoOffset))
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
            x: Math.max(80, Math.min(SHEET_W - 80, Math.round((orig.x + dx) / 10) * 10)),
            y: Math.max(50, Math.min(SHEET_H - 50, Math.round((orig.y + dy) / 10) * 10)),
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
        pushToast(`Click target device to connect ${linkCount}× cable(s) from "${node.label}"`, "info");
      } else if (linkStart !== node.id) {
        const count = Math.max(1, Math.min(8, linkCount));
        const useBundle = count >= 2 || linkKind === "lag" ? linkBundle.trim() || "Po1" : "";
        const added: DiagramEdge[] = [];
        for (let i = 0; i < count; i++) {
          added.push({
            id: `e_${crypto.randomUUID().slice(0, 8)}`,
            from: linkStart,
            to: node.id,
            label: count > 1 ? `Te1/0/${i + 1}` : LINK_META[linkKind].name.split(" ")[0],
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
          count > 1 ? `Added ${count}× LACP bundled links (${useBundle})` : "Cable link created",
          "success"
        );
      }
      return;
    }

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
      const t = edge.labelPos ?? (n <= 2 ? 0.5 : 0.36 + ((idx % 3) * 0.14));
      const mid = quadPoint(a.x, a.y, cx, cy, b.x, b.y, t);
      const handle = quadPoint(a.x, a.y, cx, cy, b.x, b.y, 0.5);
      edgeGeometry.push({
        edge,
        x1: a.x,
        y1: a.y,
        cx,
        cy,
        x2: b.x,
        y2: b.y,
        nx,
        ny,
        baseAutoOffset,
        midX: mid.x,
        midY: mid.y,
        handleX: handle.x,
        handleY: handle.y,
      });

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
      const maxDist = Math.max(
        ...bucket.points.map((p) => Math.hypot(p.x - avgX, p.y - avgY))
      );
      const span = Math.max(54, maxDist * 2 + 34);
      const angleDeg = (Math.atan2(ny, nx) * 180) / Math.PI;
      bundleOverlays.push({
        key: bKey,
        label: `LACP · ${bundleName} (${bucket.points.length}×)`,
        cx: avgX,
        cy: avgY,
        angleDeg,
        span,
        color: bucket.color,
      });
    }
  }

  const newCount = nodes.filter((n) => n.proposal === "proposed").length;
  const chgCount = nodes.filter((n) => n.proposal === "upgrade").length;
  const remCount = nodes.filter((n) => n.proposal === "remove").length;

  const selectedNode = selectedIds.length === 1 ? nodes.find((n) => n.id === selectedIds[0]) ?? null : null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) ?? null;

  return (
    <div className="h-full flex bg-vault-bg overflow-hidden text-xs">
      {/* Left Palette & Saved Diagrams */}
      <div className="w-56 shrink-0 bg-vault-panel border-r border-vault-border flex flex-col overflow-hidden">
        <div className="p-2.5 border-b border-vault-border space-y-2">
          <div className="font-semibold text-slate-200">Add Switch / Device</div>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(DEVICE_META) as DeviceKind[]).map((k) => {
              const m = DEVICE_META[k];
              return (
                <button
                  key={k}
                  onClick={() => addNode(k)}
                  className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-vault-border hover:bg-vault-surface text-[10px] text-left text-slate-200"
                >
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: m.color }} />
                  <span className="truncate">{m.short}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-2.5 border-b border-vault-border space-y-1.5">
          <div className="font-semibold text-slate-200">Quick Templates</div>
          <button
            onClick={() => {
              setCurrentId(null);
              setName("3-Tier Switch Architecture");
              setNodes(STARTER_TEMPLATE.nodes);
              setEdges(STARTER_TEMPLATE.edges);
              setTimeout(fitSheet, 20);
            }}
            className="w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-400 border border-sky-500/30 hover:bg-sky-500/25 font-medium"
          >
            <Sparkles className="w-3.5 h-3.5" /> 3-Tier LACP Proposal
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

      {/* Center Canvas */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <div className="px-2.5 py-1.5 bg-vault-panel border-b border-vault-border flex items-center gap-2 flex-wrap">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="bg-vault-bg border border-vault-border rounded-lg px-2.5 py-1 text-xs font-semibold outline-none focus:border-sky-400 w-44"
          />

          <div className="flex items-center gap-0.5 p-0.5 bg-vault-bg rounded-lg border border-vault-border">
            <button
              onClick={() => {
                setTool("select");
                setLinkStart(null);
              }}
              title="Mouse Select / Box Select (Shortcut: M)"
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium ${
                tool === "select" ? "bg-sky-500/20 text-sky-300" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <MousePointer2 className="w-3.5 h-3.5" /> Mouse
              <kbd className="text-[9px] px-1 rounded bg-vault-surface border border-vault-border">M</kbd>
            </button>
            <button
              onClick={() => {
                setTool("hand");
                setLinkStart(null);
              }}
              title="Hand Pan Tool (Shortcut: H)"
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium ${
                tool === "hand" ? "bg-sky-500/20 text-sky-300" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Hand className="w-3.5 h-3.5" /> Hand
              <kbd className="text-[9px] px-1 rounded bg-vault-surface border border-vault-border">H</kbd>
            </button>
            <button
              onClick={() => setTool("link")}
              title="Cable / LACP Link Tool (Shortcut: C)"
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium ${
                tool === "link" ? "bg-sky-500/20 text-sky-300" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Link2 className="w-3.5 h-3.5" /> Cable
              <kbd className="text-[9px] px-1 rounded bg-vault-surface border border-vault-border">C</kbd>
            </button>
          </div>

          <button
            onClick={() => setSelectedIds(nodes.map((n) => n.id))}
            title="Select All Devices (Ctrl+A)"
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-vault-border hover:bg-vault-surface text-[11px] text-slate-300"
          >
            <CheckSquare className="w-3.5 h-3.5" /> All
          </button>

          <div className="flex items-center gap-0.5 p-0.5 bg-vault-bg rounded-lg border border-vault-border" title="Project Proposal Filter">
            <Layers className="w-3.5 h-3.5 text-slate-400 mx-1" />
            {(["all", "existing", "proposed"] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => setProposalFilter(mode)}
                className={`px-2 py-0.5 rounded text-[10px] capitalize font-medium ${
                  proposalFilter === mode ? "bg-emerald-500/20 text-emerald-300" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 ml-auto">
            <button
              onClick={() => setZoom((z) => Math.max(0.2, Number((z - 0.1).toFixed(2))))}
              title="Zoom Out"
              className="p-1.5 rounded hover:bg-vault-surface text-slate-300"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[10px] font-mono w-9 text-center text-slate-400">
              {Math.round(zoom * 100)}%
            </span>
            <button
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.1).toFixed(2))))}
              title="Zoom In"
              className="p-1.5 rounded hover:bg-vault-surface text-slate-300"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={fitSheet}
              title="Fit Diagram to Screen"
              className="p-1.5 rounded hover:bg-vault-surface text-slate-300"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                void navigator.clipboard.writeText(buildMermaid({ nodes, edges }));
                pushToast("Copied Mermaid chart syntax", "success");
              }}
              title="Copy Mermaid flowchart"
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200"
            >
              <Copy className="w-3.5 h-3.5" /> Mermaid
            </button>
            <button
              onClick={() => void exportSvg()}
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg border border-vault-border hover:bg-vault-surface text-slate-200"
            >
              <Download className="w-3.5 h-3.5" /> SVG
            </button>
            <button
              onClick={() => void saveDiagram()}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
            >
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
              <select
                value={linkCount}
                onChange={(e) => setLinkCount(Number(e.target.value))}
                className="bg-vault-bg border border-vault-border rounded px-1.5 py-0.5"
              >
                {[1, 2, 3, 4, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}×
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1 text-slate-300">
              LACP / Bundle:
              <input
                value={linkBundle}
                onChange={(e) => setLinkBundle(e.target.value)}
                placeholder="Po1"
                className="w-16 bg-vault-bg border border-vault-border rounded px-1.5 py-0.5 font-mono"
              />
            </label>
            <div className="flex items-center gap-1">
              {CABLE_COLORS.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setLinkColor(col)}
                  className={`w-4 h-4 rounded-full border-2 ${
                    linkColor === col ? "border-white scale-110" : "border-transparent"
                  }`}
                  style={{ backgroundColor: col }}
                />
              ))}
            </div>
          </div>
        )}

        {/* Spacious 2400×1600 Interactive SVG Canvas */}
        <div
          ref={canvasBoxRef}
          onMouseDown={handleCanvasMouseDown}
          onMouseMove={handleCanvasMouseMove}
          onMouseUp={handleCanvasMouseUp}
          onMouseLeave={handleCanvasMouseUp}
          onWheel={(e) => {
            e.preventDefault();
            setZoom((z) => Math.min(3, Math.max(0.2, Number((z + (e.deltaY < 0 ? 0.08 : -0.08)).toFixed(2)))));
          }}
          style={{ backgroundColor: "var(--v-canvas)" }}
          className={`flex-1 overflow-hidden relative ${
            tool === "hand" ? (panning ? "cursor-grabbing" : "cursor-grab") : "cursor-default"
          }`}
        >
          <svg
            ref={svgRef}
            width={SHEET_W}
            height={SHEET_H}
            viewBox={`0 0 ${SHEET_W} ${SHEET_H}`}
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
            <rect width={SHEET_W} height={SHEET_H} fill="#0b1120" />
            <rect width={SHEET_W} height={SHEET_H} fill="url(#grid)" />
            <rect
              x="4"
              y="4"
              width={SHEET_W - 8}
              height={SHEET_H - 8}
              fill="none"
              stroke="#334155"
              strokeWidth="2"
              strokeDasharray="10 6"
            />

            {/* Bendable Curved Non-Overlapping Cables */}
            {edgeGeometry.map(({ edge, x1, y1, cx, cy, x2, y2, nx, ny, baseAutoOffset, midX, midY, handleX, handleY }) => {
              const meta = LINK_META[edge.kind];
              const strokeColor = edge.color || meta.color;
              const active = edge.id === selectedEdgeId;
              const prop = PROPOSAL_META[edge.proposal ?? "existing"];
              const dash =
                edge.proposal === "proposed" || edge.proposal === "upgrade"
                  ? prop.dash
                  : meta.dash;
              const labelW = Math.max(44, edge.label.length * 7.6 + 16);
              return (
                <g
                  key={edge.id}
                  onMouseDown={(ev) => ev.stopPropagation()}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setSelectedEdgeId(edge.id);
                    setSelectedIds([]);
                  }}
                  style={{ cursor: "pointer" }}
                >
                  <path
                    d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={16}
                  />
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
                      <rect
                        x={midX - labelW / 2}
                        y={midY - 11}
                        width={labelW}
                        height={21}
                        rx={5}
                        fill="#0b1120"
                        stroke={active ? "#facc15" : strokeColor}
                        strokeWidth={active ? 1.5 : 1.1}
                      />
                      <text
                        x={midX}
                        y={midY + 3.5}
                        textAnchor="middle"
                        fill="#f8fafc"
                        fontSize="11.5"
                        fontWeight="600"
                        fontFamily="Consolas, monospace"
                      >
                        {edge.label}
                      </text>
                    </g>
                  )}

                  {/* Draggable Cable Bend Handle on selected cable */}
                  {active && (
                    <g
                      style={{ cursor: "grab" }}
                      onMouseDown={(ev) => {
                        ev.stopPropagation();
                        setBendingEdge({
                          edgeId: edge.id,
                          ax: x1,
                          ay: y1,
                          bx: x2,
                          by: y2,
                          nx,
                          ny,
                          baseAutoOffset,
                        });
                      }}
                    >
                      <circle cx={handleX} cy={handleY} r={11} fill="#facc15" fillOpacity={0.25} />
                      <circle cx={handleX} cy={handleY} r={6} fill="#facc15" stroke="#0b1120" strokeWidth={2} />
                    </g>
                  )}
                </g>
              );
            })}

            {/* Dotted LACP / Port-Channel Bundle Capsule Overlays */}
            {bundleOverlays.map((b) => (
              <g key={b.key} style={{ pointerEvents: "none" }}>
                <rect
                  x={b.cx - b.span / 2}
                  y={b.cy - 20}
                  width={b.span}
                  height={40}
                  rx={20}
                  fill="none"
                  stroke={b.color}
                  strokeWidth={2}
                  strokeDasharray="6 5"
                  transform={`rotate(${b.angleDeg}, ${b.cx}, ${b.cy})`}
                />
                <rect
                  x={b.cx - b.label.length * 4 - 10}
                  y={b.cy - 40}
                  width={b.label.length * 8 + 20}
                  height={20}
                  rx={10}
                  fill="#0b1120"
                  stroke={b.color}
                  strokeWidth={1.3}
                />
                <text
                  x={b.cx}
                  y={b.cy - 26.5}
                  textAnchor="middle"
                  fill={b.color}
                  fontSize="11"
                  fontWeight="bold"
                  fontFamily="Segoe UI, sans-serif"
                >
                  {b.label}
                </text>
              </g>
            ))}

            {/* Switch / Device Nodes */}
            {visibleNodes.map((n) => {
              const m = DEVICE_META[n.kind];
              const active = selectedIds.includes(n.id) || n.id === linkStart;
              const prop = PROPOSAL_META[n.proposal ?? "existing"];
              const borderColor = active ? "#facc15" : prop.stroke || m.color;
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x - 76}, ${n.y - 32})`}
                  opacity={n.proposal === "remove" ? 0.55 : 1}
                  style={{
                    cursor: tool === "hand" ? "grab" : tool === "link" ? "crosshair" : "move",
                  }}
                  onMouseDown={(ev) => handleNodeMouseDown(ev, n)}
                >
                  <rect
                    width={152}
                    height={64}
                    rx={11}
                    fill={m.bg}
                    stroke={borderColor}
                    strokeWidth={active ? 2.8 : 1.8}
                    strokeDasharray={prop.dash}
                  />
                  <rect width={42} height={17} x={7} y={7} rx={4} fill={m.color} fillOpacity={0.22} />
                  <text
                    x={28}
                    y={19}
                    textAnchor="middle"
                    fill={m.color}
                    fontSize="9.5"
                    fontWeight="bold"
                    fontFamily="Segoe UI, sans-serif"
                  >
                    {m.short}
                  </text>
                  <text
                    x={145}
                    y={19}
                    textAnchor="end"
                    fill="#cbd5e1"
                    fontSize="9.5"
                    fontFamily="Consolas, monospace"
                  >
                    {n.ports}
                  </text>
                  <text
                    x={76}
                    y={39}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="13"
                    fontWeight="bold"
                    fontFamily="Segoe UI, sans-serif"
                  >
                    {n.label}
                  </text>
                  <text
                    x={76}
                    y={55}
                    textAnchor="middle"
                    fill="#e2e8f0"
                    fontSize="10.5"
                    fontFamily="Consolas, monospace"
                  >
                    {n.ip || n.model}
                  </text>

                  {prop.badge && (
                    <g transform="translate(108, -10)">
                      <rect width={40} height={16} rx={8} fill={prop.stroke} />
                      <text
                        x={20}
                        y={11.5}
                        textAnchor="middle"
                        fill="#0f172a"
                        fontSize="8.8"
                        fontWeight="bold"
                      >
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
            <span>Sheet: {SHEET_W}×{SHEET_H}</span>
            <span className="text-emerald-400 font-semibold">{newCount} Proposed</span>
            <span className="text-amber-400 font-semibold">{chgCount} Upgrade</span>
            <span className="text-rose-400 font-semibold">{remCount} Remove</span>
            <span>• Click a cable & drag the yellow dot to bend</span>
            <span>• M / H / C / Ctrl+A</span>
          </div>
          {selectedIds.length > 1 && (
            <div className="flex items-center gap-2 text-amber-400">
              <span>{selectedIds.length} selected</span>
              <button
                onClick={() => {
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
                  ["Model / Role", "model"],
                  ["VLANs", "vlans"],
                  ["Ports", "ports"],
                ] as const
              ).map(([lbl, key]) => (
                <div key={key}>
                  <label className="block text-[10px] text-slate-400 mb-0.5">{lbl}</label>
                  <input
                    value={selectedNode[key]}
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
                      p.map((n) =>
                        n.id === selectedNode.id
                          ? { ...n, proposal: e.target.value as ProposalState }
                          : n
                      )
                    )
                  }
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 text-xs"
                >
                  {(Object.keys(PROPOSAL_META) as ProposalState[]).map((k) => (
                    <option key={k} value={k}>
                      {PROPOSAL_META[k].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Notes</label>
                <textarea
                  rows={2}
                  value={selectedNode.notes}
                  onChange={(e) =>
                    setNodes((p) =>
                      p.map((n) => (n.id === selectedNode.id ? { ...n, notes: e.target.value } : n))
                    )
                  }
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 text-xs resize-none"
                />
              </div>

              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Link to Vault Session</label>
                <select
                  value={selectedNode.sessionId ?? ""}
                  onChange={(e) =>
                    setNodes((p) =>
                      p.map((n) =>
                        n.id === selectedNode.id ? { ...n, sessionId: e.target.value || null } : n
                      )
                    )
                  }
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 text-xs"
                >
                  <option value="">None</option>
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.protocol})
                    </option>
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
                <span className="font-semibold text-slate-100">Cable / LACP Link</span>
                <button
                  onClick={() => {
                    setEdges((p) => p.filter((x) => x.id !== selectedEdge.id));
                    setSelectedEdgeId(null);
                  }}
                  className="p-1 text-slate-400 hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Port / Trunk Label</label>
                <input
                  value={selectedEdge.label}
                  onChange={(e) =>
                    setEdges((p) =>
                      p.map((x) => (x.id === selectedEdge.id ? { ...x, label: e.target.value } : x))
                    )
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
                  min={-360}
                  max={360}
                  step={5}
                  value={selectedEdge.bend ?? 0}
                  onChange={(e) =>
                    setEdges((p) =>
                      p.map((x) =>
                        x.id === selectedEdge.id ? { ...x, bend: Number(e.target.value) } : x
                      )
                    )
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
                    setEdges((p) =>
                      p.map((x) =>
                        x.id === selectedEdge.id
                          ? { ...x, labelPos: Number(e.target.value) / 100 }
                          : x
                      )
                    )
                  }
                  className="w-full accent-sky-400"
                />
              </div>

              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">
                  LACP / Bundle Group (dotted box)
                </label>
                <input
                  value={selectedEdge.bundleGroup ?? ""}
                  onChange={(e) =>
                    setEdges((p) =>
                      p.map((x) =>
                        x.id === selectedEdge.id
                          ? { ...x, bundleGroup: e.target.value || undefined }
                          : x
                      )
                    )
                  }
                  placeholder="e.g. Po1 (blank = single link)"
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
                        setEdges((p) =>
                          p.map((x) => (x.id === selectedEdge.id ? { ...x, color: col } : x))
                        )
                      }
                      className={`w-5 h-5 rounded-full border-2 ${
                        (selectedEdge.color || LINK_META[selectedEdge.kind].color) === col
                          ? "border-white scale-110"
                          : "border-transparent"
                      }`}
                      style={{ backgroundColor: col }}
                    />
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Proposal Stage</label>
                <select
                  value={selectedEdge.proposal ?? "existing"}
                  onChange={(e) =>
                    setEdges((p) =>
                      p.map((x) =>
                        x.id === selectedEdge.id
                          ? { ...x, proposal: e.target.value as ProposalState }
                          : x
                      )
                    )
                  }
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 text-xs"
                >
                  {(Object.keys(PROPOSAL_META) as ProposalState[]).map((k) => (
                    <option key={k} value={k}>
                      {PROPOSAL_META[k].label}
                    </option>
                  ))}
                </select>
              </div>
              <button
                onClick={() => {
                  const bundle = selectedEdge.bundleGroup || "Po1";
                  const dup: DiagramEdge = {
                    ...selectedEdge,
                    id: `e_${crypto.randomUUID().slice(0, 8)}`,
                    bundleGroup: bundle,
                    label: `${selectedEdge.label}+`,
                  };
                  setEdges((p) =>
                    p
                      .map((x) => (x.id === selectedEdge.id ? { ...x, bundleGroup: bundle } : x))
                      .concat(dup)
                  );
                  pushToast(`Added parallel uplink into LACP ${bundle}`, "success");
                }}
                className="w-full py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold"
              >
                + Add Parallel Uplink to Bundle
              </button>
              <textarea
                rows={2}
                value={selectedEdge.comment ?? ""}
                onChange={(e) =>
                  setEdges((p) =>
                    p.map((x) => (x.id === selectedEdge.id ? { ...x, comment: e.target.value } : x))
                  )
                }
                placeholder="Link / cable comment..."
                className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 text-xs resize-none"
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
