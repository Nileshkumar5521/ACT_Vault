import { useEffect, useMemo, useRef, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  Trash2,
  Save,
  Link2,
  Download,
  ZoomIn,
  ZoomOut,
  MousePointer2,
  Hand,
  Maximize2,
  Terminal,
  Copy,
  Layers,
  Undo2,
  Redo2,
  PanelLeft,
  SlidersHorizontal,
  Search,
  Table2,
  LayoutTemplate,
  SquareDashedBottom,
  AlignHorizontalJustifyCenter,
  AlignVerticalJustifyCenter,
  X,
  Upload,
  Eye,
  Plus,
} from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import {
  CABLE_COLORS,
  CATEGORY_DEVICES,
  CATEGORY_LABEL,
  DEVICE_META,
  LINK_META,
  PROPOSAL_META,
  SPEED_PRESETS,
  TEMPLATES,
  ZONE_COLORS,
  autoLayoutByTier,
  buildCircuitCsv,
  buildMermaid,
  formatCapacity,
  parseSpeedGbps,
  type DeviceCategory,
  type DeviceKind,
  type DiagramData,
  type DiagramEdge,
  type DiagramMeta,
  type DiagramNode,
  type DiagramZone,
  type LinkKind,
  type ProposalState,
  type RouteStyle,
} from "../../lib/diagramTypes";
import type { DiagramItem, SessionItem } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

const NODE_W = 158;
const NODE_H = 66;
const MIN_SHEET_W = 2400;
const MIN_SHEET_H = 1500;

function pairKey(a: string, b: string): string {
  return a < b ? `${a}__${b}` : `${b}__${a}`;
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

/** Hardware-inspired crisp SVG vector glyph per ISP / Power device type */
function HardwareIcon({ kind, color }: { kind: DeviceKind; color: string }) {
  switch (kind) {
    case "cloud":
    case "ixp":
      return (
        <path
          d="M4 11.5h8.2a2.6 2.6 0 0 0 .2-5.2A3.7 3.7 0 0 0 5.4 5.4a2.8 2.8 0 0 0-1.4 6.1Z"
          fill="none"
          stroke={color}
          strokeWidth="1.4"
        />
      );
    case "border_router":
    case "core_router":
    case "router":
    case "bng":
    case "rr":
      return (
        <g stroke={color} strokeWidth="1.3" fill="none">
          <circle cx="8" cy="8" r="5.5" />
          <path d="M4.5 8h7M8 4.5v7M6.2 6.2 8 4.5l1.8 1.7M6.2 9.8 8 11.5l1.8-1.7" />
        </g>
      );
    case "core_switch":
    case "dist_switch":
    case "access_switch":
      return (
        <g stroke={color} strokeWidth="1.2" fill="none">
          <rect x="2" y="4" width="12" height="8" rx="1.2" />
          <path d="M4 6.7h1.5M6.7 6.7h1.5M9.5 6.7H11M4 9.3h1.5M6.7 9.3h1.5M9.5 9.3H11" strokeWidth="1.4" />
        </g>
      );
    case "olt":
      return (
        <g stroke={color} strokeWidth="1.2" fill="none">
          <rect x="1.5" y="3.5" width="13" height="9" rx="1.2" />
          <path d="M4 6v4M6.5 6v4M9 6v4M11.5 6v4" />
        </g>
      );
    case "splitter":
      return (
        <g stroke={color} strokeWidth="1.3" fill="none">
          <polygon points="3,4 13,8 3,12" />
          <line x1="1" y1="8" x2="3" y2="8" />
          <path d="M13 6h2M13 8h2M13 10h2" />
        </g>
      );
    case "firewall":
    case "cgnat":
      return (
        <g stroke={color} strokeWidth="1.2" fill="none">
          <rect x="2" y="3" width="12" height="10" rx="1" />
          <path d="M2 6.5h12M2 9.8h12M6 3v3.5M10 3v3.5M8 6.5v3.3M5 9.8V13M11 9.8V13" />
        </g>
      );
    case "grid":
    case "generator":
    case "ats":
    case "transformer":
    case "mcb":
    case "ups":
    case "rectifier":
    case "inverter":
    case "pdu":
      return <path d="M9.2 1.2 3.2 8.8H7.5L6.2 14.8 12.6 7H8.2Z" fill={color} />;
    case "battery":
      return (
        <g stroke={color} strokeWidth="1.3" fill="none">
          <rect x="2" y="4.5" width="11" height="7" rx="1.2" />
          <line x1="13" y1="6.7" x2="14.6" y2="6.7" />
          <rect x="3.8" y="6.2" width="3.5" height="3.6" fill={color} />
        </g>
      );
    case "ground":
      return (
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round">
          <line x1="8" y1="2" x2="8" y2="8" />
          <line x1="3" y1="8" x2="13" y2="8" />
          <line x1="5" y1="10.8" x2="11" y2="10.8" />
          <line x1="6.8" y1="13.5" x2="9.2" y2="13.5" />
        </g>
      );
    default:
      return (
        <g stroke={color} strokeWidth="1.2" fill="none">
          <rect x="2.5" y="2.8" width="11" height="4.2" rx="1" />
          <rect x="2.5" y="9" width="11" height="4.2" rx="1" />
          <circle cx="5" cy="4.9" r="0.6" fill={color} />
          <circle cx="5" cy="11.1" r="0.6" fill={color} />
        </g>
      );
  }
}

export function DiagramPanel() {
  const { sessions, openTab, shells, pushToast } = useAppStore();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialTpl = TEMPLATES[0].data;
  const [diagrams, setDiagrams] = useState<DiagramItem[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [name, setName] = useState("ISP Core + FTTH POP");
  const [nodes, setNodes] = useState<DiagramNode[]>(initialTpl.nodes);
  const [edges, setEdges] = useState<DiagramEdge[]>(initialTpl.edges);
  const [zones, setZones] = useState<DiagramZone[]>(initialTpl.zones ?? []);
  const [meta, setMeta] = useState<DiagramMeta>(
    initialTpl.meta ?? { project: "ISP Topology", revision: "Rev 1.0", author: "NOC Engineering" }
  );
  const [past, setPast] = useState<DiagramData[]>([]);
  const [future, setFuture] = useState<DiagramData[]>([]);

  // Collapsible drawers — keep inspector closed until user selects an object for max canvas space!
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(false);
  const [bomOpen, setBomOpen] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);

  const [paletteCat, setPaletteCat] = useState<DeviceCategory>("isp");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [tool, setTool] = useState<"select" | "hand" | "link">("select");
  const [routeMode, setRouteMode] = useState<RouteStyle>("orthogonal");
  const [linkStart, setLinkStart] = useState<string | null>(null);
  const [linkKind, setLinkKind] = useState<LinkKind>("100g_fiber");
  const [linkColor, setLinkColor] = useState("#a78bfa");
  const [linkSpeed, setLinkSpeed] = useState("100G");
  const [linkCount, setLinkCount] = useState(1);
  const [linkBundle, setLinkBundle] = useState("Po1");
  const [proposalFilter, setProposalFilter] = useState<"all" | "existing" | "proposed">("all");
  const [snapGrid, setSnapGrid] = useState(true);
  const [locateQuery, setLocateQuery] = useState("");

  // Layer visibility toggles
  const [showZones, setShowZones] = useState(true);
  const [showPower, setShowPower] = useState(true);
  const [showMgmt, setShowMgmt] = useState(true);
  const [showPorts, setShowPorts] = useState(true);
  const [showLegend, setShowLegend] = useState(true);
  const [showGrid, setShowGrid] = useState(true);

  const [zoom, setZoom] = useState(0.58);
  const [pan, setPan] = useState({ x: 24, y: 20 });
  const [panning, setPanning] = useState<{ sx: number; sy: number; ox: number; oy: number } | null>(null);
  const [draggingGroup, setDraggingGroup] = useState<{
    sx: number;
    sy: number;
    origins: Record<string, { x: number; y: number }>;
  } | null>(null);
  const [draggingZone, setDraggingZone] = useState<{
    id: string;
    mode: "move" | "resize";
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    ow: number;
    oh: number;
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

  const snapshot = (): DiagramData => ({
    nodes: nodes.map((n) => ({ ...n })),
    edges: edges.map((e) => ({ ...e })),
    zones: zones.map((z) => ({ ...z })),
    meta: { ...meta },
  });

  const pushHistory = () => {
    setPast((p) => [...p.slice(-24), snapshot()]);
    setFuture([]);
  };

  const undo = () => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setFuture((f) => [snapshot(), ...f.slice(0, 24)]);
    setPast((p) => p.slice(0, -1));
    setNodes(prev.nodes);
    setEdges(prev.edges);
    setZones(prev.zones ?? []);
    if (prev.meta) setMeta(prev.meta);
  };

  const redo = () => {
    if (future.length === 0) return;
    const next = future[0];
    setPast((p) => [...p.slice(-24), snapshot()]);
    setFuture((f) => f.slice(1));
    setNodes(next.nodes);
    setEdges(next.edges);
    setZones(next.zones ?? []);
    if (next.meta) setMeta(next.meta);
  };

  const loadList = async () => {
    try {
      setDiagrams(await api.listDiagrams());
    } catch {
      // ignore
    }
  };

  const sheetW = Math.max(
    MIN_SHEET_W,
    ...nodes.map((n) => n.x + 380),
    ...zones.map((z) => z.x + z.width + 240)
  );
  const sheetH = Math.max(
    MIN_SHEET_H,
    ...nodes.map((n) => n.y + 320),
    ...zones.map((z) => z.y + z.height + 240)
  );

  const fitSheet = (targetNodes?: DiagramNode[], targetZones?: DiagramZone[]) => {
    const ns = targetNodes ?? nodes;
    const zs = targetZones ?? zones;
    const rect = canvasBoxRef.current?.getBoundingClientRect();
    if (!rect || (ns.length === 0 && zs.length === 0)) {
      setZoom(0.75);
      setPan({ x: 24, y: 20 });
      return;
    }
    const xs = [
      ...ns.map((n) => n.x - NODE_W / 2 - 40),
      ...zs.map((z) => z.x - 30),
    ];
    const xe = [
      ...ns.map((n) => n.x + NODE_W / 2 + 40),
      ...zs.map((z) => z.x + z.width + 30),
    ];
    const ys = [
      ...ns.map((n) => n.y - NODE_H / 2 - 40),
      ...zs.map((z) => z.y - 40),
    ];
    const ye = [
      ...ns.map((n) => n.y + NODE_H / 2 + 60),
      ...zs.map((z) => z.y + z.height + 30),
    ];
    const minX = Math.min(...xs);
    const maxX = Math.max(...xe);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ye);
    const bw = Math.max(200, maxX - minX);
    const bh = Math.max(200, maxY - minY);
    const zx = (rect.width - 48) / bw;
    const zy = (rect.height - 48) / bh;
    const nextZoom = Math.min(1.4, Math.max(0.22, Math.min(zx, zy)));
    setZoom(nextZoom);
    setPan({
      x: Math.round((rect.width - bw * nextZoom) / 2 - minX * nextZoom),
      y: Math.round((rect.height - bh * nextZoom) / 2 - minY * nextZoom),
    });
  };

  useEffect(() => {
    void loadList();
    const timer = setTimeout(() => fitSheet(), 100);
    return () => clearTimeout(timer);
  }, []);

  // Keyboard shortcuts: M, H, C, F, Ctrl+A, Ctrl+Z/Y, Ctrl+D, Delete, Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.ctrlKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelectedIds(nodes.map((n) => n.id));
        setSelectedEdgeId(null);
        setSelectedZoneId(null);
      } else if (e.ctrlKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      } else if (e.ctrlKey && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (e.ctrlKey && e.key.toLowerCase() === "d" && selectedIds.length > 0) {
        e.preventDefault();
        pushHistory();
        const clones: DiagramNode[] = nodes
          .filter((n) => selectedIds.includes(n.id))
          .map((n) => ({
            ...n,
            id: `n_${crypto.randomUUID().slice(0, 8)}`,
            label: `${n.label}-COPY`,
            x: n.x + 40,
            y: n.y + 40,
          }));
        setNodes((p) => [...p, ...clones]);
        setSelectedIds(clones.map((c) => c.id));
      } else if ((e.key === "Delete" || e.key === "Backspace") && (selectedIds.length > 0 || selectedEdgeId || selectedZoneId)) {
        e.preventDefault();
        pushHistory();
        if (selectedEdgeId) {
          setEdges((p) => p.filter((x) => x.id !== selectedEdgeId));
          setSelectedEdgeId(null);
        } else if (selectedZoneId) {
          setZones((p) => p.filter((z) => z.id !== selectedZoneId));
          setSelectedZoneId(null);
        } else if (selectedIds.length > 0) {
          const drop = new Set(selectedIds);
          setNodes((p) => p.filter((n) => !drop.has(n.id)));
          setEdges((p) => p.filter((ed) => !drop.has(ed.from) && !drop.has(ed.to)));
          setSelectedIds([]);
        }
      } else if (!e.ctrlKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === "m") setTool("select");
        else if (k === "h") setTool("hand");
        else if (k === "c") {
          setTool("link");
          setLinkStart(null);
        } else if (k === "f") {
          fitSheet();
        } else if (k === "escape") {
          setLinkStart(null);
          setSelectedIds([]);
          setSelectedEdgeId(null);
          setSelectedZoneId(null);
          setRightOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nodes, edges, zones, selectedIds, selectedEdgeId, selectedZoneId, past, future]);

  const toCanvas = (clientX: number, clientY: number) => {
    const rect = canvasBoxRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const snap = (v: number) => (snapGrid ? Math.round(v / 20) * 20 : Math.round(v));

  const addDevice = (kind: DeviceKind) => {
    pushHistory();
    const rect = canvasBoxRef.current?.getBoundingClientRect();
    const cx = rect ? (rect.width / 2 - pan.x) / zoom : 600;
    const cy = rect ? (rect.height / 2 - pan.y) / zoom : 400;
    const dm = DEVICE_META[kind];
    const id = `n_${crypto.randomUUID().slice(0, 8)}`;
    const idx = nodes.filter((n) => n.kind === kind).length + 1;
    const newNode: DiagramNode = {
      id,
      label: `${dm.short}-${String(idx).padStart(2, "0")}`,
      kind,
      x: snap(cx + (Math.random() * 80 - 40)),
      y: snap(cy + (Math.random() * 60 - 30)),
      ip: dm.category === "power" ? "" : "10.0.0.1",
      model: dm.name,
      vlans: "",
      ports: "",
      power: dm.category === "power" ? "48V DC" : "",
      notes: "",
      proposal: "existing",
    };
    setNodes((p) => [...p, newNode]);
    setSelectedIds([id]);
    setSelectedEdgeId(null);
    setSelectedZoneId(null);
    setRightOpen(true);
    setTool("select");
  };

  const addZone = () => {
    pushHistory();
    const rect = canvasBoxRef.current?.getBoundingClientRect();
    const cx = rect ? (rect.width / 2 - pan.x) / zoom : 500;
    const cy = rect ? (rect.height / 2 - pan.y) / zoom : 350;
    const z: DiagramZone = {
      id: `z_${crypto.randomUUID().slice(0, 8)}`,
      label: "NEW POP / ZONE",
      subtitle: "Region / VRF / Ring",
      x: snap(cx - 220),
      y: snap(cy - 140),
      width: 440,
      height: 280,
      color: ZONE_COLORS[zones.length % ZONE_COLORS.length],
    };
    setZones((p) => [...p, z]);
    setSelectedZoneId(z.id);
    setSelectedIds([]);
    setSelectedEdgeId(null);
    setRightOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      pushToast("Diagram name is required", "error");
      return;
    }
    try {
      const payload: DiagramData = { nodes, edges, zones, meta };
      const saved = await api.upsertDiagram({
        id: currentId,
        name: name.trim(),
        description: meta.project ?? "",
        data_json: JSON.stringify(payload),
      });
      setCurrentId(saved.id);
      await loadList();
      pushToast("Architecture diagram saved (encrypted in vault)", "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const loadDiagram = (d: DiagramItem) => {
    try {
      const parsed = JSON.parse(d.data_json) as DiagramData;
      setCurrentId(d.id);
      setName(d.name);
      setNodes(parsed.nodes ?? []);
      setEdges(parsed.edges ?? []);
      setZones(parsed.zones ?? []);
      setMeta(parsed.meta ?? { revision: "Rev 1.0" });
      setPast([]);
      setFuture([]);
      setSelectedIds([]);
      setSelectedEdgeId(null);
      setSelectedZoneId(null);
      setTimeout(() => fitSheet(parsed.nodes ?? [], parsed.zones ?? []), 40);
    } catch {
      pushToast("Could not parse saved diagram", "error");
    }
  };

  const applyTemplate = (tplId: string) => {
    const tpl = TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    pushHistory();
    setCurrentId(null);
    setName(tpl.name);
    setNodes(tpl.data.nodes.map((n) => ({ ...n })));
    setEdges(tpl.data.edges.map((e) => ({ ...e })));
    setZones((tpl.data.zones ?? []).map((z) => ({ ...z })));
    setMeta(tpl.data.meta ?? { revision: "Rev 1.0" });
    setSelectedIds([]);
    setSelectedEdgeId(null);
    setSelectedZoneId(null);
    setTplOpen(false);
    setTimeout(() => fitSheet(tpl.data.nodes, tpl.data.zones ?? []), 40);
  };

  const exportSvg = async () => {
    const svg = svgRef.current;
    if (!svg) return;
    const dest = await save({
      defaultPath: `${name.replace(/[^a-zA-Z0-9_-]/g, "_")}.svg`,
      filters: [{ name: "SVG Vector Graphic", extensions: ["svg"] }],
    });
    if (!dest) return;
    try {
      const cloned = svg.cloneNode(true) as SVGSVGElement;
      cloned.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      cloned.setAttribute("viewBox", `0 0 ${sheetW} ${sheetH}`);
      cloned.setAttribute("width", String(sheetW));
      cloned.setAttribute("height", String(sheetH));
      const str = new XMLSerializer().serializeToString(cloned);
      await api.saveTextFile(dest, str);
      pushToast(`Exported SVG to ${dest}`, "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const exportCsv = async () => {
    const dest = await save({
      defaultPath: `${name.replace(/[^a-zA-Z0-9_-]/g, "_")}_circuits.csv`,
      filters: [{ name: "CSV Spreadsheet", extensions: ["csv"] }],
    });
    if (!dest) return;
    try {
      await api.saveTextFile(dest, buildCircuitCsv({ nodes, edges, zones, meta }));
      pushToast(`Exported circuit matrix CSV to ${dest}`, "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const exportJson = async () => {
    const dest = await save({
      defaultPath: `${name.replace(/[^a-zA-Z0-9_-]/g, "_")}.json`,
      filters: [{ name: "Diagram JSON", extensions: ["json"] }],
    });
    if (!dest) return;
    try {
      await api.saveTextFile(dest, JSON.stringify({ name, nodes, edges, zones, meta }, null, 2));
      pushToast(`Exported diagram JSON to ${dest}`, "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const importJsonFile = async () => {
    const path = await open({
      multiple: false,
      filters: [{ name: "Diagram JSON", extensions: ["json"] }],
    });
    if (!path || Array.isArray(path)) return;
    try {
      const raw = await api.localReadText(path);
      const parsed = JSON.parse(raw) as DiagramData & { name?: string };
      pushHistory();
      if (parsed.name) setName(parsed.name);
      setNodes(parsed.nodes ?? []);
      setEdges(parsed.edges ?? []);
      setZones(parsed.zones ?? []);
      setMeta(parsed.meta ?? { revision: "Rev 1.0" });
      setCurrentId(null);
      setTimeout(() => fitSheet(parsed.nodes ?? [], parsed.zones ?? []), 40);
      pushToast("Imported diagram JSON", "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const launchLinkedSession = (sessionId: string) => {
    const s: SessionItem | undefined = sessions.find((x) => x.id === sessionId);
    if (!s) {
      pushToast("Linked session no longer exists", "error");
      return;
    }
    openTab({
      id: `sess-${s.id}-${Date.now()}`,
      title: s.name,
      kind: s.protocol === "browser" ? "browser" : s.protocol === "vnc" ? "vnc" : s.protocol === "ftp" ? "ftp" : "terminal",
      protocol: s.protocol,
      host: s.host,
      port: s.port,
      username: s.username,
      sessionId: s.id,
      shell: shells[0],
    });
  };

  const locateDevice = (q: string) => {
    setLocateQuery(q);
    if (!q.trim()) return;
    const ql = q.toLowerCase();
    const match = nodes.find(
      (n) =>
        n.label.toLowerCase().includes(ql) ||
        n.ip.toLowerCase().includes(ql) ||
        n.model.toLowerCase().includes(ql) ||
        n.vlans.toLowerCase().includes(ql) ||
        (n.asn ?? "").toLowerCase().includes(ql)
    );
    if (match && canvasBoxRef.current) {
      const rect = canvasBoxRef.current.getBoundingClientRect();
      setSelectedIds([match.id]);
      setSelectedEdgeId(null);
      setPan({
        x: Math.round(rect.width / 2 - match.x * zoom),
        y: Math.round(rect.height / 2 - match.y * zoom),
      });
    }
  };

  // Visibility filters
  const visibleNodes = useMemo(
    () =>
      nodes.filter((n) => {
        if (!showPower && DEVICE_META[n.kind].category === "power") return false;
        const p = n.proposal ?? "existing";
        if (proposalFilter === "existing") return p === "existing" || p === "remove";
        if (proposalFilter === "proposed") return p !== "remove";
        return true;
      }),
    [nodes, showPower, proposalFilter]
  );

  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const visibleEdges = useMemo(
    () =>
      edges.filter((e) => {
        if (!visibleNodeIds.has(e.from) || !visibleNodeIds.has(e.to)) return false;
        const lm = LINK_META[e.kind] ?? LINK_META["10g_fiber"];
        if (!showPower && lm.isPower) return false;
        if (!showMgmt && lm.isMgmt) return false;
        const p = e.proposal ?? "existing";
        if (proposalFilter === "existing") return p === "existing" || p === "remove";
        if (proposalFilter === "proposed") return p !== "remove";
        return true;
      }),
    [edges, visibleNodeIds, showPower, showMgmt, proposalFilter]
  );

  // Pair grouping for parallel uplinks & automatic LACP dotted capsules
  const edgeGeometry = useMemo(() => {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const groups = new Map<string, DiagramEdge[]>();
    for (const e of visibleEdges) {
      const k = pairKey(e.from, e.to);
      const list = groups.get(k) ?? [];
      list.push(e);
      groups.set(k, list);
    }

    const out: {
      edge: DiagramEdge;
      ax: number;
      ay: number;
      bx: number;
      by: number;
      pathD: string;
      midX: number;
      midY: number;
      ctrlX: number;
      ctrlY: number;
      nx: number;
      ny: number;
      baseAutoOffset: number;
      pPortX: number;
      pPortY: number;
      zPortX: number;
      zPortY: number;
      groupKey: string;
      siblingIndex: number;
      siblingCount: number;
    }[] = [];

    for (const [gk, list] of groups.entries()) {
      list.forEach((edge, idx) => {
        const a = nodeMap.get(edge.from);
        const b = nodeMap.get(edge.to);
        if (!a || !b) return;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const spread = list.length > 1 ? 30 : 0;
        const autoOff = (idx - (list.length - 1) / 2) * spread;
        const bend = edge.bend ?? 0;
        const totalOff = autoOff + bend;
        const style: RouteStyle = edge.route ?? routeMode;

        let pathD: string;
        let ctrlX = (a.x + b.x) / 2 + nx * totalOff;
        let ctrlY = (a.y + b.y) / 2 + ny * totalOff;
        let midX: number;
        let midY: number;
        let pPortX: number;
        let pPortY: number;
        let zPortX: number;
        let zPortY: number;

        if (style === "orthogonal") {
          const verticalFirst = Math.abs(dy) >= Math.abs(dx);
          const offShift = totalOff * 0.65;
          if (verticalFirst) {
            const my = (a.y + b.y) / 2 + offShift * 0.25;
            const axOff = a.x + autoOff * 0.55;
            const bxOff = b.x + autoOff * 0.55;
            pathD = `M ${axOff} ${a.y} L ${axOff} ${my} L ${bxOff} ${my} L ${bxOff} ${b.y}`;
            midX = (axOff + bxOff) / 2;
            midY = my;
            ctrlX = midX;
            ctrlY = my;
            pPortX = axOff + 6;
            pPortY = a.y + (my > a.y ? NODE_H / 2 + 12 : -NODE_H / 2 - 8);
            zPortX = bxOff + 6;
            zPortY = b.y + (my > b.y ? NODE_H / 2 + 12 : -NODE_H / 2 - 8);
          } else {
            const mx = (a.x + b.x) / 2 + offShift * 0.25;
            const ayOff = a.y + autoOff * 0.55;
            const byOff = b.y + autoOff * 0.55;
            pathD = `M ${a.x} ${ayOff} L ${mx} ${ayOff} L ${mx} ${byOff} L ${b.x} ${byOff}`;
            midX = mx;
            midY = (ayOff + byOff) / 2;
            ctrlX = mx;
            ctrlY = midY;
            pPortX = a.x + (mx > a.x ? NODE_W / 2 + 8 : -NODE_W / 2 - 36);
            pPortY = ayOff - 5;
            zPortX = b.x + (mx > b.x ? NODE_W / 2 + 8 : -NODE_W / 2 - 36);
            zPortY = byOff - 5;
          }
        } else if (style === "straight") {
          const sx = a.x + nx * autoOff * 0.55;
          const sy = a.y + ny * autoOff * 0.55;
          const ex = b.x + nx * autoOff * 0.55;
          const ey = b.y + ny * autoOff * 0.55;
          pathD = `M ${sx} ${sy} L ${ex} ${ey}`;
          const t = edge.labelPos ?? 0.5;
          midX = sx + (ex - sx) * t;
          midY = sy + (ey - sy) * t;
          ctrlX = (sx + ex) / 2;
          ctrlY = (sy + ey) / 2;
          pPortX = sx + (ex - sx) * 0.18;
          pPortY = sy + (ey - sy) * 0.18 - 6;
          zPortX = sx + (ex - sx) * 0.82;
          zPortY = sy + (ey - sy) * 0.82 - 6;
        } else {
          pathD = `M ${a.x} ${a.y} Q ${ctrlX} ${ctrlY} ${b.x} ${b.y}`;
          const t = edge.labelPos ?? 0.5;
          const pt = quadPoint(a.x, a.y, ctrlX, ctrlY, b.x, b.y, t);
          midX = pt.x;
          midY = pt.y;
          const pPt = quadPoint(a.x, a.y, ctrlX, ctrlY, b.x, b.y, 0.22);
          const zPt = quadPoint(a.x, a.y, ctrlX, ctrlY, b.x, b.y, 0.78);
          pPortX = pPt.x;
          pPortY = pPt.y - 6;
          zPortX = zPt.x;
          zPortY = zPt.y - 6;
        }

        out.push({
          edge,
          ax: a.x,
          ay: a.y,
          bx: b.x,
          by: b.y,
          pathD,
          midX,
          midY,
          ctrlX,
          ctrlY,
          nx,
          ny,
          baseAutoOffset: autoOff,
          pPortX,
          pPortY,
          zPortX,
          zPortY,
          groupKey: gk,
          siblingIndex: idx,
          siblingCount: list.length,
        });
      });
    }
    return out;
  }, [nodes, visibleEdges, routeMode]);

  // Automatic LACP / Bundle dotted capsules with auto-summed aggregate bandwidth!
  const bundles = useMemo(() => {
    const map = new Map<string, typeof edgeGeometry>();
    for (const g of edgeGeometry) {
      if (!g.edge.bundleGroup) continue;
      const bk = `${g.groupKey}::${g.edge.bundleGroup}`;
      const list = map.get(bk) ?? [];
      list.push(g);
      map.set(bk, list);
    }
    return [...map.entries()]
      .filter(([, list]) => list.length >= 2)
      .map(([bk, list]) => {
        const cx = list.reduce((s, g) => s + g.midX, 0) / list.length;
        const cy = list.reduce((s, g) => s + g.midY, 0) / list.length;
        const capGbps = list.reduce((s, g) => s + parseSpeedGbps(g.edge.speed), 0);
        const capText = formatCapacity(capGbps);
        const title = list[0].edge.bundleGroup!;
        const w = Math.max(92, Math.min(180, (title.length + (capText ? capText.length + 5 : 4)) * 7));
        return {
          key: bk,
          title,
          count: list.length,
          capText,
          cx,
          cy,
          w,
          h: 36,
          color: list[0].edge.color || LINK_META[list[0].edge.kind]?.color || "#34d399",
        };
      });
  }, [edgeGeometry]);

  const totalCapacityGbps = useMemo(
    () =>
      edges
        .filter((e) => !LINK_META[e.kind]?.isPower && (e.proposal ?? "existing") !== "remove")
        .reduce((s, e) => s + parseSpeedGbps(e.speed), 0),
    [edges]
  );

  const bomByRole = useMemo(() => {
    const map = new Map<string, { role: string; model: string; count: number; color: string }>();
    for (const n of nodes) {
      const dm = DEVICE_META[n.kind];
      const key = `${dm.name}||${n.model}`;
      const prev = map.get(key);
      if (prev) prev.count += 1;
      else map.set(key, { role: dm.name, model: n.model || "—", count: 1, color: dm.color });
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [nodes]);

  const selectedNode = selectedIds.length === 1 ? nodes.find((n) => n.id === selectedIds[0]) ?? null : null;
  const selectedEdge = selectedEdgeId ? edges.find((e) => e.id === selectedEdgeId) ?? null : null;
  const selectedZone = selectedZoneId ? zones.find((z) => z.id === selectedZoneId) ?? null : null;

  const handleCanvasMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button === 1 || tool === "hand") {
      setPanning({ sx: e.clientX, sy: e.clientY, ox: pan.x, oy: pan.y });
      return;
    }
    if (tool === "select") {
      const pt = toCanvas(e.clientX, e.clientY);
      setMarquee({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
      if (!e.shiftKey) {
        setSelectedIds([]);
        setSelectedEdgeId(null);
        setSelectedZoneId(null);
      }
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (panning) {
      setPan({ x: panning.ox + (e.clientX - panning.sx), y: panning.oy + (e.clientY - panning.sy) });
      return;
    }
    if (bendingEdge) {
      const pt = toCanvas(e.clientX, e.clientY);
      const mx = (bendingEdge.ax + bendingEdge.bx) / 2;
      const my = (bendingEdge.ay + bendingEdge.by) / 2;
      const proj = (pt.x - mx) * bendingEdge.nx + (pt.y - my) * bendingEdge.ny;
      const nextBend = Math.round((proj * 1.4 - bendingEdge.baseAutoOffset) / 5) * 5;
      setEdges((p) =>
        p.map((ed) => (ed.id === bendingEdge.edgeId ? { ...ed, bend: Math.max(-550, Math.min(550, nextBend)) } : ed))
      );
      return;
    }
    if (draggingZone) {
      const dx = (e.clientX - draggingZone.sx) / zoom;
      const dy = (e.clientY - draggingZone.sy) / zoom;
      setZones((p) =>
        p.map((z) =>
          z.id === draggingZone.id
            ? draggingZone.mode === "move"
              ? { ...z, x: snap(draggingZone.ox + dx), y: snap(draggingZone.oy + dy) }
              : {
                  ...z,
                  width: Math.max(180, snap(draggingZone.ow + dx)),
                  height: Math.max(120, snap(draggingZone.oh + dy)),
                }
            : z
        )
      );
      return;
    }
    if (draggingGroup) {
      const dx = (e.clientX - draggingGroup.sx) / zoom;
      const dy = (e.clientY - draggingGroup.sy) / zoom;
      setNodes((p) =>
        p.map((n) => {
          const orig = draggingGroup.origins[n.id];
          if (!orig) return n;
          return { ...n, x: snap(orig.x + dx), y: snap(orig.y + dy) };
        })
      );
      return;
    }
    if (marquee) {
      const pt = toCanvas(e.clientX, e.clientY);
      setMarquee((m) => (m ? { ...m, x2: pt.x, y2: pt.y } : null));
    }
  };

  const handleCanvasMouseUp = () => {
    if (marquee) {
      const minX = Math.min(marquee.x1, marquee.x2);
      const maxX = Math.max(marquee.x1, marquee.x2);
      const minY = Math.min(marquee.y1, marquee.y2);
      const maxY = Math.max(marquee.y1, marquee.y2);
      if (maxX - minX > 8 || maxY - minY > 8) {
        const hits = visibleNodes
          .filter((n) => n.x >= minX && n.x <= maxX && n.y >= minY && n.y <= maxY)
          .map((n) => n.id);
        setSelectedIds(hits);
        if (hits.length === 1) setRightOpen(true);
      }
      setMarquee(null);
    }
    setPanning(null);
    setDraggingGroup(null);
    setDraggingZone(null);
    setBendingEdge(null);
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
        pushToast(`Select destination from ${node.label} (Esc to cancel)`, "info");
      } else if (linkStart !== node.id) {
        pushHistory();
        const cnt = Math.max(1, Math.min(8, linkCount));
        const bundleName = cnt > 1 || linkKind === "lag" ? linkBundle || "Po1" : undefined;
        const added: DiagramEdge[] = [];
        for (let i = 1; i <= cnt; i++) {
          added.push({
            id: `e_${crypto.randomUUID().slice(0, 8)}`,
            from: linkStart,
            to: node.id,
            label: cnt > 1 ? `L${i}` : LINK_META[linkKind].name.split(" ")[0],
            kind: linkKind,
            speed: linkSpeed || LINK_META[linkKind].defaultSpeed,
            color: linkColor,
            bundleGroup: bundleName,
            proposal: "proposed",
          });
        }
        setEdges((p) => [...p, ...added]);
        setSelectedEdgeId(added[0].id);
        setSelectedIds([]);
        setSelectedZoneId(null);
        setRightOpen(true);
        setLinkStart(null);
        pushToast(`Connected ${cnt}× ${LINK_META[linkKind].name} link(s)`, "success");
      }
      return;
    }

    const activeSel = e.shiftKey
      ? selectedIds.includes(node.id)
        ? selectedIds.filter((x) => x !== node.id)
        : [...selectedIds, node.id]
      : selectedIds.includes(node.id)
      ? selectedIds
      : [node.id];

    setSelectedIds(activeSel);
    setSelectedEdgeId(null);
    setSelectedZoneId(null);
    setRightOpen(true);

    const origins: Record<string, { x: number; y: number }> = {};
    nodes.forEach((n) => {
      if (activeSel.includes(n.id)) origins[n.id] = { x: n.x, y: n.y };
    });
    pushHistory();
    setDraggingGroup({ sx: e.clientX, sy: e.clientY, origins });
  };

  const alignSelected = (axis: "h" | "v") => {
    if (selectedIds.length < 2) return;
    pushHistory();
    const sel = nodes.filter((n) => selectedIds.includes(n.id));
    if (axis === "h") {
      const avgY = snap(sel.reduce((s, n) => s + n.y, 0) / sel.length);
      setNodes((p) => p.map((n) => (selectedIds.includes(n.id) ? { ...n, y: avgY } : n)));
    } else {
      const avgX = snap(sel.reduce((s, n) => s + n.x, 0) / sel.length);
      setNodes((p) => p.map((n) => (selectedIds.includes(n.id) ? { ...n, x: avgX } : n)));
    }
  };

  const locateLower = locateQuery.trim().toLowerCase();

  return (
    <div className="h-full w-full flex bg-vault-bg overflow-hidden text-xs">
      {/* Left Collapsible ISP Hardware Library & Saved Diagrams */}
      {leftOpen && (
        <aside className="w-56 shrink-0 bg-vault-panel border-r border-vault-border flex flex-col overflow-hidden">
          <div className="p-2 border-b border-vault-border flex items-center justify-between gap-1">
            <span className="font-semibold text-[11px] uppercase tracking-wider text-sky-400">
              ISP Library
            </span>
            <button
              onClick={() => setLeftOpen(false)}
              title="Collapse library for more canvas space"
              className="p-1 rounded hover:bg-vault-surface text-slate-400"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-2 border-b border-vault-border space-y-1.5">
            <div className="grid grid-cols-2 gap-1">
              {(Object.keys(CATEGORY_DEVICES) as DeviceCategory[]).map((cat) => (
                <button
                  key={cat}
                  onClick={() => setPaletteCat(cat)}
                  className={`px-1.5 py-1 rounded text-[10px] font-semibold border transition ${
                    paletteCat === cat
                      ? "bg-sky-500/20 border-sky-400/50 text-sky-300"
                      : "bg-vault-bg border-vault-border text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {CATEGORY_LABEL[cat]}
                </button>
              ))}
            </div>
            <div className="space-y-1 max-h-56 overflow-auto pr-0.5">
              {CATEGORY_DEVICES[paletteCat].map((kind) => {
                const dm = DEVICE_META[kind];
                return (
                  <button
                    key={kind}
                    onClick={() => addDevice(kind)}
                    className="w-full flex items-center gap-2 px-2 py-1 rounded-md bg-vault-bg hover:bg-vault-surface border border-vault-border/70 text-left transition"
                  >
                    <svg width="16" height="16" viewBox="0 0 16 16" className="shrink-0">
                      <HardwareIcon kind={kind} color={dm.color} />
                    </svg>
                    <span className="truncate text-[11px] text-slate-200 flex-1">{dm.name}</span>
                    <Plus className="w-3 h-3 text-slate-500" />
                  </button>
                );
              })}
            </div>
            <button
              onClick={addZone}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md border border-dashed border-sky-500/50 text-sky-300 hover:bg-sky-500/10 text-[11px] font-medium"
            >
              <SquareDashedBottom className="w-3.5 h-3.5" /> Add POP / Zone Frame
            </button>
          </div>

          {/* Saved Diagrams */}
          <div className="p-2 flex-1 overflow-auto space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold px-1 mb-1">
              Saved ({diagrams.length})
            </div>
            {diagrams.map((d) => (
              <div
                key={d.id}
                onClick={() => loadDiagram(d)}
                className={`px-2 py-1.5 rounded-md border cursor-pointer flex items-center justify-between gap-1 ${
                  currentId === d.id
                    ? "bg-sky-500/15 border-sky-500/40 text-sky-200"
                    : "bg-vault-bg/60 border-transparent hover:bg-vault-surface text-slate-300"
                }`}
              >
                <span className="truncate text-[11px]">{d.name}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void api.deleteDiagram(d.id).then(loadList);
                  }}
                  className="p-0.5 text-slate-500 hover:text-rose-400"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </aside>
      )}

      {/* Center Canvas + Slim Floating Toolbar */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Slim Engineering Toolbar */}
        <div className="px-2 py-1.5 bg-vault-panel border-b border-vault-border flex items-center gap-1.5 flex-wrap shrink-0">
          <button
            onClick={() => setLeftOpen((v) => !v)}
            title="Toggle ISP Hardware Library"
            className={`p-1.5 rounded border ${leftOpen ? "bg-sky-500/20 border-sky-400/50 text-sky-300" : "border-vault-border text-slate-300 hover:bg-vault-surface"}`}
          >
            <PanelLeft className="w-3.5 h-3.5" />
          </button>

          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Diagram title"
            className="w-40 bg-vault-bg border border-vault-border rounded px-2 py-1 text-[11px] font-semibold outline-none focus:border-sky-400"
          />

          {/* Tools M / H / C */}
          <div className="flex items-center border border-vault-border rounded-md overflow-hidden bg-vault-bg">
            <button
              onClick={() => setTool("select")}
              title="Select / Move (M)"
              className={`px-2 py-1 flex items-center gap-1 text-[11px] ${tool === "select" ? "bg-sky-500 text-slate-950 font-semibold" : "text-slate-300 hover:bg-vault-surface"}`}
            >
              <MousePointer2 className="w-3.5 h-3.5" /> M
            </button>
            <button
              onClick={() => setTool("hand")}
              title="Hand / Pan (H)"
              className={`px-2 py-1 flex items-center gap-1 text-[11px] ${tool === "hand" ? "bg-sky-500 text-slate-950 font-semibold" : "text-slate-300 hover:bg-vault-surface"}`}
            >
              <Hand className="w-3.5 h-3.5" /> H
            </button>
            <button
              onClick={() => {
                setTool("link");
                setLinkStart(null);
              }}
              title="Cable / Fiber Link (C)"
              className={`px-2 py-1 flex items-center gap-1 text-[11px] ${tool === "link" ? "bg-emerald-500 text-slate-950 font-semibold" : "text-slate-300 hover:bg-vault-surface"}`}
            >
              <Link2 className="w-3.5 h-3.5" /> C
            </button>
          </div>

          {tool === "link" && (
            <div className="flex items-center gap-1 bg-emerald-500/10 border border-emerald-500/30 rounded-md px-1.5 py-0.5 text-[10px]">
              <select
                value={linkKind}
                onChange={(e) => {
                  const k = e.target.value as LinkKind;
                  setLinkKind(k);
                  setLinkColor(LINK_META[k].color);
                  if (LINK_META[k].defaultSpeed) setLinkSpeed(LINK_META[k].defaultSpeed!);
                }}
                className="bg-vault-bg border border-vault-border rounded px-1 py-0.5"
              >
                {(Object.keys(LINK_META) as LinkKind[]).map((k) => (
                  <option key={k} value={k}>
                    {LINK_META[k].name}
                  </option>
                ))}
              </select>
              <select
                value={linkSpeed}
                onChange={(e) => setLinkSpeed(e.target.value)}
                className="bg-vault-bg border border-vault-border rounded px-1 py-0.5"
              >
                {SPEED_PRESETS.map((sp) => (
                  <option key={sp} value={sp}>{sp}</option>
                ))}
              </select>
              <select
                value={linkCount}
                onChange={(e) => setLinkCount(Number(e.target.value))}
                title="Parallel cables (LACP bundle)"
                className="bg-vault-bg border border-vault-border rounded px-1 py-0.5"
              >
                {[1, 2, 3, 4, 6, 8].map((c) => (
                  <option key={c} value={c}>{c}×</option>
                ))}
              </select>
              <input
                value={linkBundle}
                onChange={(e) => setLinkBundle(e.target.value)}
                placeholder="Po1"
                className="w-12 bg-vault-bg border border-vault-border rounded px-1 py-0.5 font-mono"
              />
            </div>
          )}

          {/* Routing Style */}
          <select
            value={routeMode}
            onChange={(e) => setRouteMode(e.target.value as RouteStyle)}
            title="Default cable routing style"
            className="bg-vault-bg border border-vault-border rounded px-1.5 py-1 text-[11px]"
          >
            <option value="orthogonal">90° Ortho</option>
            <option value="curved">Curved</option>
            <option value="straight">Straight</option>
          </select>

          {/* Proposal Filter */}
          <select
            value={proposalFilter}
            onChange={(e) => setProposalFilter(e.target.value as "all" | "existing" | "proposed")}
            title="Proposal view filter"
            className="bg-vault-bg border border-vault-border rounded px-1.5 py-1 text-[11px]"
          >
            <option value="all">All States</option>
            <option value="existing">Existing Only</option>
            <option value="proposed">Proposed View</option>
          </select>

          {/* Undo / Redo / Auto Layout / Align */}
          <button onClick={undo} disabled={past.length === 0} title="Undo (Ctrl+Z)" className="p-1 rounded border border-vault-border disabled:opacity-30 hover:bg-vault-surface">
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button onClick={redo} disabled={future.length === 0} title="Redo (Ctrl+Y)" className="p-1 rounded border border-vault-border disabled:opacity-30 hover:bg-vault-surface">
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              pushHistory();
              const laid = autoLayoutByTier(nodes);
              setNodes(laid);
              setTimeout(() => fitSheet(laid, zones), 30);
              pushToast("Auto-arranged by ISP tier", "success");
            }}
            title="Auto-arrange devices by ISP tier"
            className="px-1.5 py-1 rounded border border-vault-border hover:bg-vault-surface text-[11px] flex items-center gap-1"
          >
            <Layers className="w-3 h-3 text-sky-400" /> Auto
          </button>
          {selectedIds.length >= 2 && (
            <>
              <button onClick={() => alignSelected("h")} title="Align horizontally" className="p-1 rounded border border-vault-border hover:bg-vault-surface">
                <AlignHorizontalJustifyCenter className="w-3.5 h-3.5 text-amber-300" />
              </button>
              <button onClick={() => alignSelected("v")} title="Align vertically" className="p-1 rounded border border-vault-border hover:bg-vault-surface">
                <AlignVerticalJustifyCenter className="w-3.5 h-3.5 text-amber-300" />
              </button>
            </>
          )}

          {/* Templates dropdown */}
          <div className="relative">
            <button
              onClick={() => setTplOpen((v) => !v)}
              className="px-1.5 py-1 rounded border border-vault-border hover:bg-vault-surface text-[11px] flex items-center gap-1"
            >
              <LayoutTemplate className="w-3 h-3 text-violet-400" /> Templates
            </button>
            {tplOpen && (
              <div className="absolute left-0 top-7 z-40 w-64 bg-vault-panel border border-vault-border rounded-lg shadow-2xl p-1.5 space-y-1">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => applyTemplate(t.id)}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-vault-surface"
                  >
                    <div className="font-semibold text-slate-100">{t.name}</div>
                    <div className="text-[10px] text-slate-400">{t.desc}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Search / Locate */}
          <div className="flex items-center gap-1 bg-vault-bg border border-vault-border rounded px-1.5 py-0.5">
            <Search className="w-3 h-3 text-slate-500" />
            <input
              value={locateQuery}
              onChange={(e) => locateDevice(e.target.value)}
              placeholder="Find host/IP"
              className="w-24 bg-transparent text-[10px] outline-none"
            />
          </div>

          <div className="flex items-center gap-1 ml-auto">
            <button onClick={() => setBomOpen(true)} title="BOM & Circuit Matrix Report" className="px-2 py-1 rounded border border-vault-border hover:bg-vault-surface text-[11px] flex items-center gap-1">
              <Table2 className="w-3 h-3 text-emerald-400" /> BOM
            </button>
            <button onClick={() => void exportSvg()} title="Export SVG" className="px-2 py-1 rounded border border-vault-border hover:bg-vault-surface text-[11px] flex items-center gap-1">
              <Download className="w-3 h-3" /> SVG
            </button>
            <button onClick={() => void exportJson()} title="Export JSON" className="p-1 rounded border border-vault-border hover:bg-vault-surface">
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => void importJsonFile()} title="Import JSON" className="p-1 rounded border border-vault-border hover:bg-vault-surface">
              <Upload className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => void handleSave()} className="px-2.5 py-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-[11px] flex items-center gap-1">
              <Save className="w-3 h-3" /> Save
            </button>
            <button
              onClick={() => setRightOpen((v) => !v)}
              title="Toggle Properties Inspector"
              className={`p-1 rounded border ${rightOpen ? "bg-sky-500/20 border-sky-400/50 text-sky-300" : "border-vault-border text-slate-300 hover:bg-vault-surface"}`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Ultra-slim Layer Toggle & Zoom Strip */}
        <div className="px-2.5 py-1 bg-vault-panel/50 border-b border-vault-border flex items-center justify-between gap-2 text-[10px] text-slate-400 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-2 shrink-0">
            <span className="flex items-center gap-1 text-slate-500"><Eye className="w-3 h-3" /> Layers:</span>
            {[
              { label: "Zones", on: showZones, set: setShowZones },
              { label: "Power", on: showPower, set: setShowPower },
              { label: "MGMT", on: showMgmt, set: setShowMgmt },
              { label: "Ports", on: showPorts, set: setShowPorts },
              { label: "Title/Legend", on: showLegend, set: setShowLegend },
              { label: "Grid", on: showGrid, set: setShowGrid },
              { label: "Snap", on: snapGrid, set: setSnapGrid },
            ].map((ly) => (
              <button
                key={ly.label}
                onClick={() => ly.set((v) => !v)}
                className={`px-1.5 py-0.5 rounded border transition ${
                  ly.on ? "bg-sky-500/15 border-sky-500/40 text-sky-300" : "border-transparent text-slate-500 hover:text-slate-300"
                }`}
              >
                {ly.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="font-mono text-emerald-400">
              {nodes.length} dev • {edges.length} links{totalCapacityGbps > 0 ? ` • ${formatCapacity(totalCapacityGbps)} agg` : ""}
            </span>
            <button onClick={() => setZoom((z) => Math.max(0.2, z - 0.1))} className="p-0.5 hover:text-slate-100"><ZoomOut className="w-3.5 h-3.5" /></button>
            <span className="font-mono w-9 text-center">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom((z) => Math.min(2.2, z + 0.1))} className="p-0.5 hover:text-slate-100"><ZoomIn className="w-3.5 h-3.5" /></button>
            <button onClick={() => fitSheet()} title="Fit diagram (F)" className="p-0.5 hover:text-sky-400"><Maximize2 className="w-3.5 h-3.5" /></button>
          </div>
        </div>

        {/* Interactive Infinite-Feeling CAD SVG Canvas */}
        <div
          ref={canvasBoxRef}
          onWheel={(e) => {
            if (e.ctrlKey) {
              e.preventDefault();
              setZoom((z) => Math.min(2.5, Math.max(0.2, z + (e.deltaY < 0 ? 0.08 : -0.08))));
            } else {
              setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
            }
          }}
          className={`flex-1 relative overflow-hidden select-none bg-[#070c16] ${
            tool === "hand" || panning ? "cursor-grab active:cursor-grabbing" : tool === "link" ? "cursor-crosshair" : "cursor-default"
          }`}
        >
          <input ref={fileInputRef} type="file" className="hidden" />
          <svg
            ref={svgRef}
            width="100%"
            height="100%"
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
            onMouseLeave={handleCanvasMouseUp}
          >
            <defs>
              <pattern id="isp-grid-sm" width="20" height="20" patternUnits="userSpaceOnUse">
                <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#131e33" strokeWidth="0.8" />
              </pattern>
              <pattern id="isp-grid-lg" width="100" height="100" patternUnits="userSpaceOnUse">
                <rect width="100" height="100" fill="url(#isp-grid-sm)" />
                <path d="M 100 0 L 0 0 0 100" fill="none" stroke="#1d2d4a" strokeWidth="1.2" />
              </pattern>
            </defs>

            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Sheet Background */}
              <rect
                x={0}
                y={0}
                width={sheetW}
                height={sheetH}
                fill={showGrid ? "url(#isp-grid-lg)" : "#080e1a"}
                stroke="#223556"
                strokeWidth="2"
              />

              {/* POP / Region / VRF Zones */}
              {showZones &&
                zones.map((z) => {
                  const isSel = selectedZoneId === z.id;
                  return (
                    <g key={z.id}>
                      <rect
                        x={z.x}
                        y={z.y}
                        width={z.width}
                        height={z.height}
                        rx={14}
                        fill={z.color}
                        fillOpacity={0.05}
                        stroke={z.color}
                        strokeWidth={isSel ? 2.5 : 1.5}
                        strokeDasharray="10 6"
                        strokeOpacity={isSel ? 0.95 : 0.45}
                        style={{ cursor: "move" }}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          pushHistory();
                          setSelectedZoneId(z.id);
                          setSelectedIds([]);
                          setSelectedEdgeId(null);
                          setRightOpen(true);
                          setDraggingZone({
                            id: z.id,
                            mode: "move",
                            sx: e.clientX,
                            sy: e.clientY,
                            ox: z.x,
                            oy: z.y,
                            ow: z.width,
                            oh: z.height,
                          });
                        }}
                      />
                      <text x={z.x + 14} y={z.y + 20} fill={z.color} fontSize="11" fontWeight="700" letterSpacing="1">
                        {z.label}
                      </text>
                      {z.subtitle && (
                        <text x={z.x + 14} y={z.y + 34} fill="#94a3b8" fontSize="9.5">
                          {z.subtitle}
                        </text>
                      )}
                      {/* Resize corner handle */}
                      <rect
                        x={z.x + z.width - 12}
                        y={z.y + z.height - 12}
                        width={12}
                        height={12}
                        rx={3}
                        fill={z.color}
                        fillOpacity={isSel ? 0.9 : 0.4}
                        style={{ cursor: "nwse-resize" }}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          pushHistory();
                          setSelectedZoneId(z.id);
                          setDraggingZone({
                            id: z.id,
                            mode: "resize",
                            sx: e.clientX,
                            sy: e.clientY,
                            ox: z.x,
                            oy: z.y,
                            ow: z.width,
                            oh: z.height,
                          });
                        }}
                      />
                    </g>
                  );
                })}

              {/* Links / Fiber / Power Cables */}
              {edgeGeometry.map((g) => {
                const { edge } = g;
                const lm = LINK_META[edge.kind] ?? LINK_META["10g_fiber"];
                const strokeColor = edge.color || lm.color;
                const prop = edge.proposal ?? "existing";
                const isSel = selectedEdgeId === edge.id;
                const dash = prop === "proposed" || prop === "upgrade" ? "8 4" : prop === "remove" ? "4 3" : lm.dash;
                const tag = [edge.speed, edge.label].filter(Boolean).join(" • ");

                return (
                  <g
                    key={edge.id}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setSelectedEdgeId(edge.id);
                      setSelectedIds([]);
                      setSelectedZoneId(null);
                      setRightOpen(true);
                    }}
                    style={{ cursor: "pointer" }}
                  >
                    {/* Wide hit target */}
                    <path d={g.pathD} fill="none" stroke="transparent" strokeWidth={14} />
                    {/* Crisp cable stroke */}
                    <path
                      d={g.pathD}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={isSel ? lm.width + 2 : lm.width}
                      strokeDasharray={dash}
                      opacity={prop === "remove" ? 0.45 : 0.92}
                    />
                    {/* Midpoint label pill */}
                    {tag && (
                      <g transform={`translate(${g.midX}, ${g.midY})`}>
                        <rect
                          x={-Math.max(24, tag.length * 3.4 + 6)}
                          y={-9}
                          width={Math.max(48, tag.length * 6.8 + 12)}
                          height={18}
                          rx={9}
                          fill="#0a1222"
                          stroke={isSel ? "#ffffff" : strokeColor}
                          strokeWidth={isSel ? 1.5 : 0.9}
                        />
                        <text textAnchor="middle" y={3.5} fill="#e2e8f0" fontSize="9.5" fontFamily="monospace">
                          {tag}
                        </text>
                      </g>
                    )}
                    {/* A-Port / Z-Port Engineering Callouts */}
                    {showPorts && edge.fromPort && (
                      <text x={g.pPortX} y={g.pPortY} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
                        {edge.fromPort}
                      </text>
                    )}
                    {showPorts && edge.toPort && (
                      <text x={g.zPortX} y={g.zPortY} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
                        {edge.toPort}
                      </text>
                    )}
                    {/* Bend handle when selected */}
                    {isSel && (
                      <circle
                        cx={g.ctrlX}
                        cy={g.ctrlY}
                        r={7}
                        fill="#facc15"
                        stroke="#0a1222"
                        strokeWidth={2}
                        style={{ cursor: "grab" }}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          pushHistory();
                          setBendingEdge({
                            edgeId: edge.id,
                            ax: g.ax,
                            ay: g.ay,
                            bx: g.bx,
                            by: g.by,
                            nx: g.nx,
                            ny: g.ny,
                            baseAutoOffset: g.baseAutoOffset,
                          });
                        }}
                      />
                    )}
                  </g>
                );
              })}

              {/* LACP / Bundle Dotted Capsules with Auto-Summed Bandwidth */}
              {bundles.map((b) => (
                <g key={b.key} pointerEvents="none">
                  <rect
                    x={b.cx - b.w / 2}
                    y={b.cy - b.h / 2}
                    width={b.w}
                    height={b.h}
                    rx={18}
                    fill={b.color}
                    fillOpacity={0.09}
                    stroke={b.color}
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                  />
                  <rect
                    x={b.cx - b.w / 2 + 8}
                    y={b.cy - b.h / 2 - 9}
                    width={b.w - 16}
                    height={15}
                    rx={7}
                    fill="#070c16"
                    stroke={b.color}
                    strokeWidth={1}
                  />
                  <text textAnchor="middle" x={b.cx} y={b.cy - b.h / 2 + 2} fill={b.color} fontSize="9" fontWeight="700" fontFamily="monospace">
                    {b.title} • {b.count}×{b.capText ? ` = ${b.capText}` : " LAG"}
                  </text>
                </g>
              ))}

              {/* ISP Hardware Faceplate Nodes */}
              {visibleNodes.map((n) => {
                const dm = DEVICE_META[n.kind];
                const isSel = selectedIds.includes(n.id);
                const isStart = linkStart === n.id;
                const isLocateHit =
                  locateLower.length > 0 &&
                  (n.label.toLowerCase().includes(locateLower) ||
                    n.ip.toLowerCase().includes(locateLower) ||
                    (n.asn ?? "").toLowerCase().includes(locateLower));
                const prop = n.proposal ?? "existing";
                const pMeta = PROPOSAL_META[prop];

                return (
                  <g
                    key={n.id}
                    transform={`translate(${n.x - NODE_W / 2}, ${n.y - NODE_H / 2})`}
                    onMouseDown={(e) => handleNodeMouseDown(e, n)}
                    style={{ cursor: tool === "link" ? "crosshair" : "move" }}
                  >
                    {/* Glow ring if selected/located */}
                    {(isSel || isStart || isLocateHit) && (
                      <rect
                        x={-5}
                        y={-5}
                        width={NODE_W + 10}
                        height={NODE_H + 10}
                        rx={12}
                        fill="none"
                        stroke={isStart ? "#10b981" : isLocateHit ? "#facc15" : "#38bdf8"}
                        strokeWidth={2}
                        strokeDasharray={isStart ? "5 3" : undefined}
                      />
                    )}
                    {/* Chassis Card */}
                    <rect
                      x={0}
                      y={0}
                      width={NODE_W}
                      height={NODE_H}
                      rx={8}
                      fill={dm.bg}
                      stroke={prop !== "existing" ? pMeta.stroke : dm.color}
                      strokeWidth={isSel ? 2 : 1.4}
                      strokeDasharray={pMeta.dash}
                      opacity={prop === "remove" ? 0.55 : 1}
                    />
                    {/* Top Tier Header Bar */}
                    <rect x={1} y={1} width={NODE_W - 2} height={20} rx={7} fill={dm.color} fillOpacity={0.18} />
                    <g transform="translate(8, 3)">
                      <HardwareIcon kind={n.kind} color={dm.color} />
                    </g>
                    <text x={29} y={14.5} fill={dm.color} fontSize="9" fontWeight="700" fontFamily="monospace">
                      {dm.short}{n.asn ? ` • ${n.asn}` : ""}
                    </text>
                    {n.sessionId && (
                      <circle cx={NODE_W - 10} cy={11} r={3.5} fill="#22c55e" />
                    )}

                    {/* Hostname */}
                    <text x={10} y={37} fill="#f1f5f9" fontSize="11.5" fontWeight="700">
                      {n.label}
                    </text>
                    {/* Loopback / Mgmt IP + Model */}
                    <text x={10} y={50} fill="#93c5fd" fontSize="9.5" fontFamily="monospace">
                      {n.ip || n.power || n.model}
                    </text>
                    {/* Sub-detail row */}
                    <text x={10} y={61} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
                      {[n.model !== (n.ip || n.power || n.model) ? n.model : "", n.ports].filter(Boolean).join(" • ").slice(0, 26)}
                    </text>

                    {/* Proposal Badge */}
                    {pMeta.badge && (
                      <g transform={`translate(${NODE_W - 34}, -8)`}>
                        <rect width={32} height={14} rx={4} fill={pMeta.stroke} />
                        <text x={16} y={10} textAnchor="middle" fill="#090d16" fontSize="8" fontWeight="800">
                          {pMeta.badge}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Marquee Box Select */}
              {marquee && (
                <rect
                  x={Math.min(marquee.x1, marquee.x2)}
                  y={Math.min(marquee.y1, marquee.y2)}
                  width={Math.abs(marquee.x2 - marquee.x1)}
                  height={Math.abs(marquee.y2 - marquee.y1)}
                  fill="#38bdf8"
                  fillOpacity={0.12}
                  stroke="#38bdf8"
                  strokeDasharray="5 3"
                />
              )}

              {/* Engineering CAD Title Block & Auto-Legend */}
              {showLegend && (
                <g transform={`translate(${sheetW - 410}, ${sheetH - 185})`}>
                  <rect width={390} height={165} rx={10} fill="#0c1526" stroke="#2d4269" strokeWidth={1.6} />
                  <rect width={390} height={34} rx={10} fill="#15233e" />
                  <text x={14} y={16} fill="#38bdf8" fontSize="11" fontWeight="800" letterSpacing="0.8">
                    {name.toUpperCase()}
                  </text>
                  <text x={14} y={28} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
                    {meta.project || "ISP Architecture"} • {meta.revision || "Rev 1.0"} • {meta.author || "NOC"}
                  </text>
                  <text x={14} y={53} fill="#cbd5e1" fontSize="9" fontFamily="monospace">
                    Devices: {nodes.length}  |  Links: {edges.length}  |  Agg Capacity: {formatCapacity(totalCapacityGbps) || "N/A"}
                  </text>
                  <line x1={14} y1={62} x2={376} y2={62} stroke="#1f3152" />
                  {[
                    ["400G DWDM", "#e879f9"],
                    ["100G LR4", "#a78bfa"],
                    ["10G SFP+", "#38bdf8"],
                    ["GPON/XGS", "#2dd4bf"],
                    ["LACP Bundle", "#34d399"],
                    ["BGP Peering", "#fb923c"],
                    ["MPLS Ring", "#818cf8"],
                    ["AC / DC Power", "#ef4444"],
                  ].map(([lbl, col], i) => {
                    const colX = 14 + (i % 2) * 182;
                    const rowY = 78 + Math.floor(i / 2) * 20;
                    return (
                      <g key={lbl} transform={`translate(${colX}, ${rowY})`}>
                        <line x1={0} y1={0} x2={22} y2={0} stroke={col} strokeWidth={3} />
                        <text x={28} y={3.5} fill="#cbd5e1" fontSize="9.5">{lbl}</text>
                      </g>
                    );
                  })}
                </g>
              )}
            </g>
          </svg>
        </div>
      </div>

      {/* Right Collapsible Engineering Properties Inspector */}
      {rightOpen && (
        <aside className="w-64 shrink-0 bg-vault-panel border-l border-vault-border p-3 overflow-auto space-y-2.5">
          <div className="flex items-center justify-between border-b border-vault-border pb-1.5">
            <span className="font-semibold text-[11px] uppercase tracking-wider text-sky-400">
              {selectedNode ? "Device Specs" : selectedEdge ? "Link / Circuit" : selectedZone ? "POP / Zone" : "Document Meta"}
            </span>
            <button onClick={() => setRightOpen(false)} className="p-0.5 text-slate-400 hover:text-slate-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {!selectedNode && !selectedEdge && !selectedZone && (
            <div className="space-y-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Project</span>
                <input
                  value={meta.project ?? ""}
                  onChange={(e) => setMeta((m) => ({ ...m, project: e.target.value }))}
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 mt-0.5"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Revision</span>
                <input
                  value={meta.revision ?? ""}
                  onChange={(e) => setMeta((m) => ({ ...m, revision: e.target.value }))}
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 mt-0.5 font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Author / Team</span>
                <input
                  value={meta.author ?? ""}
                  onChange={(e) => setMeta((m) => ({ ...m, author: e.target.value }))}
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 mt-0.5"
                />
              </label>
              <button
                onClick={async () => {
                  await navigator.clipboard.writeText(buildMermaid({ nodes, edges, zones, meta }));
                  pushToast("Copied Mermaid topology diagram", "success");
                }}
                className="w-full py-1.5 rounded border border-vault-border hover:bg-vault-surface text-slate-200"
              >
                Copy Mermaid Code
              </button>
              <button
                onClick={() => void exportCsv()}
                className="w-full py-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 font-medium"
              >
                Export Circuit CSV
              </button>
            </div>
          )}

          {selectedZone && (
            <div className="space-y-2">
              <input
                value={selectedZone.label}
                onChange={(e) => setZones((p) => p.map((z) => (z.id === selectedZone.id ? { ...z, label: e.target.value } : z)))}
                className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 font-semibold"
              />
              <input
                value={selectedZone.subtitle ?? ""}
                onChange={(e) => setZones((p) => p.map((z) => (z.id === selectedZone.id ? { ...z, subtitle: e.target.value } : z)))}
                placeholder="Subtitle / VRF / Ring"
                className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1"
              />
              <div className="flex flex-wrap gap-1.5">
                {ZONE_COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setZones((p) => p.map((z) => (z.id === selectedZone.id ? { ...z, color: c } : z)))}
                    className={`w-5 h-5 rounded-full border-2 ${selectedZone.color === c ? "border-white scale-110" : "border-transparent"}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <button
                onClick={() => {
                  pushHistory();
                  setZones((p) => p.filter((z) => z.id !== selectedZone.id));
                  setSelectedZoneId(null);
                }}
                className="w-full py-1.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30"
              >
                Delete Zone
              </button>
            </div>
          )}

          {selectedNode && (
            <div className="space-y-2">
              <div className="flex items-center gap-1">
                <input
                  value={selectedNode.label}
                  onChange={(e) => setNodes((p) => p.map((n) => (n.id === selectedNode.id ? { ...n, label: e.target.value } : n)))}
                  className="flex-1 bg-vault-bg border border-vault-border rounded px-2 py-1 font-semibold"
                />
                <button
                  onClick={() => {
                    pushHistory();
                    setNodes((p) => p.filter((n) => n.id !== selectedNode.id));
                    setEdges((p) => p.filter((ed) => ed.from !== selectedNode.id && ed.to !== selectedNode.id));
                    setSelectedIds([]);
                  }}
                  className="p-1 text-slate-400 hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {[
                { label: "Loopback / Mgmt IP", key: "ip" as const },
                { label: "Model / Platform", key: "model" as const },
                { label: "ASN / Domain", key: "asn" as const },
                { label: "VLANs / VRF / IS-IS", key: "vlans" as const },
                { label: "Ports / Slot Spec", key: "ports" as const },
                { label: "Power / PoE Budget", key: "power" as const },
              ].map((f) => (
                <label key={f.key} className="block">
                  <span className="text-[10px] text-slate-400">{f.label}</span>
                  <input
                    value={selectedNode[f.key] ?? ""}
                    onChange={(e) =>
                      setNodes((p) => p.map((n) => (n.id === selectedNode.id ? { ...n, [f.key]: e.target.value } : n)))
                    }
                    className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 font-mono mt-0.5"
                  />
                </label>
              ))}
              <label className="block">
                <span className="text-[10px] text-slate-400">Proposal State</span>
                <select
                  value={selectedNode.proposal ?? "existing"}
                  onChange={(e) =>
                    setNodes((p) =>
                      p.map((n) => (n.id === selectedNode.id ? { ...n, proposal: e.target.value as ProposalState } : n))
                    )
                  }
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 mt-0.5"
                >
                  {(Object.keys(PROPOSAL_META) as ProposalState[]).map((k) => (
                    <option key={k} value={k}>{PROPOSAL_META[k].label}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Linked Vault Session</span>
                <select
                  value={selectedNode.sessionId ?? ""}
                  onChange={(e) =>
                    setNodes((p) =>
                      p.map((n) => (n.id === selectedNode.id ? { ...n, sessionId: e.target.value || null } : n))
                    )
                  }
                  className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 mt-0.5"
                >
                  <option value="">None</option>
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.protocol})</option>
                  ))}
                </select>
              </label>
              {selectedNode.sessionId && (
                <button
                  onClick={() => launchLinkedSession(selectedNode.sessionId!)}
                  className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded bg-emerald-500 text-slate-950 font-semibold"
                >
                  <Terminal className="w-3.5 h-3.5" /> SSH / Open Session
                </button>
              )}
            </div>
          )}

          {selectedEdge && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-400">Link Type</span>
                <button
                  onClick={() => {
                    pushHistory();
                    setEdges((p) => p.filter((x) => x.id !== selectedEdge.id));
                    setSelectedEdgeId(null);
                  }}
                  className="p-0.5 text-slate-400 hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <select
                value={selectedEdge.kind}
                onChange={(e) => {
                  const k = e.target.value as LinkKind;
                  setEdges((p) =>
                    p.map((x) =>
                      x.id === selectedEdge.id ? { ...x, kind: k, color: LINK_META[k].color } : x
                    )
                  );
                }}
                className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1"
              >
                {(Object.keys(LINK_META) as LinkKind[]).map((k) => (
                  <option key={k} value={k}>{LINK_META[k].name}</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-1.5">
                <label>
                  <span className="text-[10px] text-slate-400">A-Port</span>
                  <input
                    value={selectedEdge.fromPort ?? ""}
                    onChange={(e) => setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, fromPort: e.target.value } : x)))}
                    placeholder="Hu0/0/1"
                    className="w-full bg-vault-bg border border-vault-border rounded px-1.5 py-1 font-mono"
                  />
                </label>
                <label>
                  <span className="text-[10px] text-slate-400">Z-Port</span>
                  <input
                    value={selectedEdge.toPort ?? ""}
                    onChange={(e) => setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, toPort: e.target.value } : x)))}
                    placeholder="Eth1/1"
                    className="w-full bg-vault-bg border border-vault-border rounded px-1.5 py-1 font-mono"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label>
                  <span className="text-[10px] text-slate-400">Speed</span>
                  <select
                    value={selectedEdge.speed ?? ""}
                    onChange={(e) => setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, speed: e.target.value } : x)))}
                    className="w-full bg-vault-bg border border-vault-border rounded px-1.5 py-1"
                  >
                    <option value="">—</option>
                    {SPEED_PRESETS.map((sp) => (
                      <option key={sp} value={sp}>{sp}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="text-[10px] text-slate-400">LAG / Bundle</span>
                  <input
                    value={selectedEdge.bundleGroup ?? ""}
                    onChange={(e) => setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, bundleGroup: e.target.value || undefined } : x)))}
                    placeholder="Po10"
                    className="w-full bg-vault-bg border border-vault-border rounded px-1.5 py-1 font-mono"
                  />
                </label>
              </div>
              <input
                value={selectedEdge.label}
                onChange={(e) => setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, label: e.target.value } : x)))}
                placeholder="Label"
                className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 font-mono"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  value={selectedEdge.vlan ?? ""}
                  onChange={(e) => setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, vlan: e.target.value } : x)))}
                  placeholder="VLAN/VRF"
                  className="w-full bg-vault-bg border border-vault-border rounded px-1.5 py-1 font-mono"
                />
                <input
                  value={selectedEdge.circuitId ?? ""}
                  onChange={(e) => setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, circuitId: e.target.value } : x)))}
                  placeholder="Circuit ID"
                  className="w-full bg-vault-bg border border-vault-border rounded px-1.5 py-1 font-mono"
                />
              </div>
              <input
                value={selectedEdge.distance ?? ""}
                onChange={(e) => setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, distance: e.target.value } : x)))}
                placeholder="Optical distance / loss (e.g. 14km / -9dBm)"
                className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1 font-mono"
              />
              <select
                value={selectedEdge.proposal ?? "existing"}
                onChange={(e) => setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, proposal: e.target.value as ProposalState } : x)))}
                className="w-full bg-vault-bg border border-vault-border rounded px-2 py-1"
              >
                {(Object.keys(PROPOSAL_META) as ProposalState[]).map((k) => (
                  <option key={k} value={k}>{PROPOSAL_META[k].label}</option>
                ))}
              </select>
              <div>
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>Bend Angle</span>
                  <span className="font-mono">{selectedEdge.bend ?? 0}</span>
                </div>
                <input
                  type="range"
                  min={-500}
                  max={500}
                  step={5}
                  value={selectedEdge.bend ?? 0}
                  onChange={(e) => setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, bend: Number(e.target.value) } : x)))}
                  className="w-full accent-sky-400"
                />
              </div>
              <div>
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>Label Position</span>
                  <span className="font-mono">{Math.round((selectedEdge.labelPos ?? 0.5) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={85}
                  value={Math.round((selectedEdge.labelPos ?? 0.5) * 100)}
                  onChange={(e) => setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, labelPos: Number(e.target.value) / 100 } : x)))}
                  className="w-full accent-sky-400"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CABLE_COLORS.map((col) => (
                  <button
                    key={col}
                    onClick={() => setEdges((p) => p.map((x) => (x.id === selectedEdge.id ? { ...x, color: col } : x)))}
                    className={`w-4 h-4 rounded-full border-2 ${(selectedEdge.color || LINK_META[selectedEdge.kind].color) === col ? "border-white scale-110" : "border-transparent"}`}
                    style={{ backgroundColor: col }}
                  />
                ))}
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
                  pushToast(`Added parallel member to ${bundle}`, "success");
                }}
                className="w-full py-1.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold"
              >
                + Add Parallel Uplink (LACP)
              </button>
            </div>
          )}
        </aside>
      )}

      {/* BOM & Circuit Matrix Report Modal */}
      {bomOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[85vh] bg-vault-panel border border-vault-border rounded-xl shadow-2xl flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-vault-border flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-100">ISP BOM & Circuit Matrix — {name}</h3>
                <p className="text-[11px] text-slate-400">
                  {nodes.length} devices • {edges.length} links • {bundles.length} LACP bundle(s) • Aggregate Capacity: {formatCapacity(totalCapacityGbps) || "N/A"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => void exportCsv()}
                  className="px-3 py-1.5 rounded bg-emerald-500 text-slate-950 font-semibold flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </button>
                <button onClick={() => setBomOpen(false)} className="p-1 text-slate-400 hover:text-slate-100">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 overflow-auto space-y-4">
              <div>
                <h4 className="font-semibold text-sky-400 mb-2">Hardware Summary (BOM)</h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {bomByRole.map((b) => (
                    <div key={`${b.role}-${b.model}`} className="bg-vault-bg border border-vault-border rounded-lg p-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-100 truncate" style={{ color: b.color }}>{b.role}</div>
                        <div className="text-[10px] text-slate-400 truncate">{b.model}</div>
                      </div>
                      <span className="text-sm font-mono font-bold text-slate-100">×{b.count}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h4 className="font-semibold text-emerald-400 mb-2">Circuit & Port Matrix</h4>
                <div className="overflow-auto border border-vault-border rounded-lg">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="bg-vault-bg text-slate-400">
                      <tr>
                        <th className="p-2 border-b border-vault-border">A-End</th>
                        <th className="p-2 border-b border-vault-border">A-Port</th>
                        <th className="p-2 border-b border-vault-border">Z-End</th>
                        <th className="p-2 border-b border-vault-border">Z-Port</th>
                        <th className="p-2 border-b border-vault-border">Type</th>
                        <th className="p-2 border-b border-vault-border">Speed</th>
                        <th className="p-2 border-b border-vault-border">LAG</th>
                        <th className="p-2 border-b border-vault-border">VLAN/CID</th>
                        <th className="p-2 border-b border-vault-border">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {edges.map((e) => {
                        const a = nodes.find((n) => n.id === e.from);
                        const b = nodes.find((n) => n.id === e.to);
                        return (
                          <tr key={e.id} className="hover:bg-vault-surface/40 border-b border-vault-border/50 font-mono">
                            <td className="p-2 text-slate-100">{a?.label ?? e.from}</td>
                            <td className="p-2 text-slate-400">{e.fromPort || "—"}</td>
                            <td className="p-2 text-slate-100">{b?.label ?? e.to}</td>
                            <td className="p-2 text-slate-400">{e.toPort || "—"}</td>
                            <td className="p-2">{LINK_META[e.kind]?.name ?? e.kind}</td>
                            <td className="p-2 text-sky-300">{e.speed || "—"}</td>
                            <td className="p-2 text-emerald-300">{e.bundleGroup || "—"}</td>
                            <td className="p-2 text-slate-400">{[e.vlan, e.circuitId].filter(Boolean).join(" / ") || "—"}</td>
                            <td className="p-2 uppercase text-[10px]">{e.proposal ?? "existing"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
