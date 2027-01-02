export type DeviceKind =
  // ISP / Core
  | "cloud"
  | "ixp"
  | "border_router"
  | "core_router"
  | "core_switch"
  | "cgnat"
  | "firewall"
  | "rr"
  // FTTH / Aggregation
  | "dist_switch"
  | "access_switch"
  | "olt"
  | "splitter"
  | "ont"
  | "bng"
  | "microwave"
  // DC / Services
  | "aaa"
  | "nms"
  | "dns"
  | "server"
  | "storage"
  | "ap"
  // Power / Facility
  | "grid"
  | "generator"
  | "ats"
  | "transformer"
  | "mcb"
  | "ups"
  | "rectifier"
  | "pdu"
  | "battery"
  | "ground"
  // Legacy aliases
  | "router"
  | "inverter";

export type DeviceCategory = "isp" | "ftth" | "dc" | "power";

export type LinkKind =
  | "400g_dwdm"
  | "100g_fiber"
  | "10g_fiber"
  | "gpon"
  | "lag"
  | "bgp_peer"
  | "mpls"
  | "1g_copper"
  | "wan"
  | "mgmt"
  | "ac_power"
  | "dc_power"
  | "earth";

export type RouteStyle = "curved" | "orthogonal" | "straight";
export type ProposalState = "existing" | "proposed" | "upgrade" | "remove";

export interface DiagramNode {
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
  asn?: string;
  site?: string;
  role?: string;
  notes: string;
  proposal?: ProposalState;
  sessionId?: string | null;
}

export interface DiagramEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  kind: LinkKind;
  color?: string;
  speed?: string;
  fromPort?: string;
  toPort?: string;
  vlan?: string;
  circuitId?: string;
  distance?: string;
  bundleGroup?: string;
  route?: RouteStyle;
  proposal?: ProposalState;
  bend?: number;
  labelPos?: number;
  comment?: string;
}

export interface DiagramZone {
  id: string;
  label: string;
  subtitle?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

export interface DiagramMeta {
  project?: string;
  revision?: string;
  author?: string;
  customer?: string;
  date?: string;
}

export interface DiagramData {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  zones?: DiagramZone[];
  meta?: DiagramMeta;
}

export const CATEGORY_DEVICES: Record<DeviceCategory, DeviceKind[]> = {
  isp: ["cloud", "ixp", "border_router", "core_router", "core_switch", "bng", "cgnat", "firewall", "rr"],
  ftth: ["dist_switch", "access_switch", "olt", "splitter", "ont", "microwave", "ap"],
  dc: ["aaa", "nms", "dns", "server", "storage"],
  power: ["grid", "generator", "ats", "transformer", "mcb", "ups", "rectifier", "battery", "pdu", "ground"],
};

export const CATEGORY_LABEL: Record<DeviceCategory, string> = {
  isp: "ISP / Core",
  ftth: "FTTH / Agg",
  dc: "DC / Ops",
  power: "Power",
};

export const DEVICE_META: Record<
  DeviceKind,
  { name: string; color: string; bg: string; short: string; tier: number; category: DeviceCategory }
> = {
  // ISP / Core
  cloud: { name: "Upstream Transit", color: "#38bdf8", bg: "#0c2233", short: "ISP", tier: 0, category: "isp" },
  ixp: { name: "Peering / IXP", color: "#22d3ee", bg: "#0a242c", short: "IXP", tier: 0, category: "isp" },
  border_router: { name: "Border / BGP RTR", color: "#fb923c", bg: "#2b190d", short: "BGP", tier: 1, category: "isp" },
  router: { name: "Router", color: "#fb923c", bg: "#2a1b10", short: "RTR", tier: 1, category: "isp" },
  core_router: { name: "Core MPLS (P/PE)", color: "#f97316", bg: "#2a170c", short: "MPLS", tier: 1, category: "isp" },
  core_switch: { name: "Core Switch", color: "#a78bfa", bg: "#1f1636", short: "CORE", tier: 2, category: "isp" },
  bng: { name: "BNG / BRAS", color: "#e879f9", bg: "#2a1430", short: "BNG", tier: 2, category: "isp" },
  cgnat: { name: "CGNAT / DPI", color: "#f472b6", bg: "#2b1423", short: "NAT", tier: 2, category: "isp" },
  firewall: { name: "FW / DDoS Scrub", color: "#f87171", bg: "#2b1316", short: "FW", tier: 1, category: "isp" },
  rr: { name: "Route Reflector", color: "#c084fc", bg: "#221638", short: "RR", tier: 1, category: "isp" },
  // FTTH / Agg
  dist_switch: { name: "Agg / Dist SW", color: "#60a5fa", bg: "#12213b", short: "AGG", tier: 3, category: "ftth" },
  access_switch: { name: "Access SW (PoE+)", color: "#34d399", bg: "#102822", short: "ACC", tier: 4, category: "ftth" },
  olt: { name: "OLT (GPON/XGS)", color: "#2dd4bf", bg: "#0d2927", short: "OLT", tier: 4, category: "ftth" },
  splitter: { name: "Optical Splitter", color: "#a3e635", bg: "#1b280e", short: "SPL", tier: 5, category: "ftth" },
  ont: { name: "ONT / CPE", color: "#86efac", bg: "#10261b", short: "ONT", tier: 5, category: "ftth" },
  microwave: { name: "MW / Wireless", color: "#fde047", bg: "#2b260d", short: "MW", tier: 4, category: "ftth" },
  ap: { name: "Access Point", color: "#facc15", bg: "#2b250e", short: "AP", tier: 5, category: "ftth" },
  // DC / Services
  aaa: { name: "AAA / RADIUS", color: "#38bdf8", bg: "#102235", short: "AAA", tier: 3, category: "dc" },
  nms: { name: "NMS / Telemetry", color: "#4ade80", bg: "#0f2719", short: "NMS", tier: 3, category: "dc" },
  dns: { name: "DNS / Anycast", color: "#818cf8", bg: "#171c3a", short: "DNS", tier: 3, category: "dc" },
  server: { name: "Server / VM Host", color: "#cbd5e1", bg: "#1e293b", short: "SRV", tier: 4, category: "dc" },
  storage: { name: "Storage / NAS", color: "#22d3ee", bg: "#0e262e", short: "NAS", tier: 4, category: "dc" },
  // Power / Facility
  grid: { name: "Mains 3-Ph Grid", color: "#ef4444", bg: "#2d1215", short: "GRID", tier: 0, category: "power" },
  generator: { name: "DG Generator", color: "#f97316", bg: "#2c1a0e", short: "DG", tier: 0, category: "power" },
  ats: { name: "ATS Changeover", color: "#fb923c", bg: "#2a1b10", short: "ATS", tier: 1, category: "power" },
  transformer: { name: "Transformer", color: "#f59e0b", bg: "#291c10", short: "XFMR", tier: 1, category: "power" },
  mcb: { name: "MCB / Breaker", color: "#facc15", bg: "#2b240d", short: "MCB", tier: 1, category: "power" },
  ups: { name: "Online UPS", color: "#f59e0b", bg: "#2a200d", short: "UPS", tier: 2, category: "power" },
  rectifier: { name: "Rectifier -48V", color: "#fb7185", bg: "#2c141d", short: "RECT", tier: 2, category: "power" },
  inverter: { name: "Inverter / Rect", color: "#fb7185", bg: "#2c141d", short: "INV", tier: 2, category: "power" },
  battery: { name: "Battery Bank", color: "#fbbf24", bg: "#28220f", short: "BATT", tier: 3, category: "power" },
  pdu: { name: "Metered PDU", color: "#eab308", bg: "#27210d", short: "PDU", tier: 3, category: "power" },
  ground: { name: "Earth Pit / PE", color: "#84cc16", bg: "#1b2810", short: "GND", tier: 4, category: "power" },
};

export const LINK_META: Record<
  LinkKind,
  { name: string; color: string; width: number; dash?: string; defaultSpeed?: string; isPower?: boolean; isMgmt?: boolean }
> = {
  "400g_dwdm": { name: "400G DWDM", color: "#e879f9", width: 3.6, defaultSpeed: "400G" },
  "100g_fiber": { name: "100G LR4 Fiber", color: "#a78bfa", width: 3.2, defaultSpeed: "100G" },
  "10g_fiber": { name: "10G SFP+ Fiber", color: "#38bdf8", width: 2.6, defaultSpeed: "10G" },
  gpon: { name: "GPON / XGS-PON", color: "#2dd4bf", width: 2.4, defaultSpeed: "10G PON" },
  lag: { name: "LACP Bundle", color: "#34d399", width: 2.8, defaultSpeed: "10G" },
  bgp_peer: { name: "BGP Peering", color: "#fb923c", width: 2.6, dash: "10 5", defaultSpeed: "100G" },
  mpls: { name: "MPLS / Ring", color: "#818cf8", width: 3.0, defaultSpeed: "100G" },
  "1g_copper": { name: "1G Copper", color: "#60a5fa", width: 2.0, defaultSpeed: "1G" },
  wan: { name: "WAN / Transit", color: "#f97316", width: 2.8, dash: "9 5", defaultSpeed: "10G" },
  mgmt: { name: "OOB / MGMT", color: "#94a3b8", width: 1.6, dash: "5 4", defaultSpeed: "1G", isMgmt: true },
  ac_power: { name: "AC Power 230/415V", color: "#ef4444", width: 2.8, isPower: true },
  dc_power: { name: "DC -48V Telecom", color: "#f59e0b", width: 2.6, dash: "8 3", isPower: true },
  earth: { name: "Earth / PE", color: "#84cc16", width: 2.0, dash: "4 4", isPower: true },
};

export const SPEED_PRESETS = ["1G", "2.5G", "10G", "25G", "40G", "100G", "400G", "2.5G PON", "10G PON"];

export const CABLE_COLORS = [
  "#e879f9",
  "#a78bfa",
  "#38bdf8",
  "#2dd4bf",
  "#34d399",
  "#facc15",
  "#fb923c",
  "#ef4444",
  "#818cf8",
  "#84cc16",
  "#94a3b8",
];

export const ZONE_COLORS = [
  "#38bdf8",
  "#a78bfa",
  "#34d399",
  "#fb923c",
  "#f472b6",
  "#facc15",
  "#ef4444",
];

export const PROPOSAL_META: Record<
  ProposalState,
  { label: string; badge: string; stroke: string; dash?: string }
> = {
  existing: { label: "Existing", badge: "", stroke: "" },
  proposed: { label: "Proposed (NEW)", badge: "NEW", stroke: "#10b981", dash: "7 4" },
  upgrade: { label: "Upgrade (CHG)", badge: "CHG", stroke: "#f59e0b", dash: "7 4" },
  remove: { label: "Remove (REM)", badge: "REM", stroke: "#ef4444", dash: "4 3" },
};

export function parseSpeedGbps(speed?: string): number {
  if (!speed) return 0;
  const s = speed.toUpperCase();
  const m = /(\d+(?:\.\d+)?)\s*(G|M|T)/.exec(s);
  if (!m) return 0;
  const n = Number(m[1]);
  if (m[2] === "T") return n * 1000;
  if (m[2] === "M") return n / 1000;
  return n;
}

export function formatCapacity(gbps: number): string {
  if (gbps <= 0) return "";
  if (gbps >= 1000) return `${(gbps / 1000).toFixed(gbps % 1000 === 0 ? 0 : 1)}T`;
  return `${Number.isInteger(gbps) ? gbps : gbps.toFixed(1)}G`;
}

export const TEMPLATES: { id: string; name: string; desc: string; data: DiagramData }[] = [
  {
    id: "isp-ftth-pop",
    name: "ISP Core + FTTH POP",
    desc: "Peering, BGP, MPLS core, BNG/CGNAT, OLT, splitter, ONT & -48V power room",
    data: {
      meta: {
        project: "Metro POP & FTTH Rollout",
        revision: "Rev 2.0",
        customer: "ISP Carrier Backbone",
        author: "NOC Engineering",
      },
      zones: [
        { id: "z-edge", label: "PEERING & EDGE", subtitle: "AS64512 • BGP Edge", x: 180, y: 170, width: 960, height: 210, color: "#fb923c" },
        { id: "z-core", label: "CORE POP — DC1", subtitle: "MPLS Ring • BNG • CGNAT", x: 180, y: 400, width: 960, height: 270, color: "#a78bfa" },
        { id: "z-ops", label: "OSS / BSS SERVICES", subtitle: "AAA • NMS • Anycast DNS", x: 1180, y: 400, width: 320, height: 500, color: "#38bdf8" },
        { id: "z-ftth", label: "FTTH ACCESS SECTOR", subtitle: "GPON / XGS-PON Distribution", x: 180, y: 700, width: 960, height: 420, color: "#2dd4bf" },
        { id: "z-pwr", label: "POWER ROOM (-48V DC)", subtitle: "Mains + DG + Rectifier + Batt", x: 1540, y: 170, width: 520, height: 730, color: "#ef4444" },
      ],
      nodes: [
        { id: "t1", label: "TRANSIT-A (T1)", kind: "cloud", x: 380, y: 90, ip: "203.0.113.1", model: "Tier-1 Upstream", vlans: "", ports: "2×100G", asn: "AS3356", notes: "Primary transit", proposal: "existing" },
        { id: "ix1", label: "IXP-PEERING", kind: "ixp", x: 880, y: 90, ip: "198.51.100.1", model: "Metro IXP", vlans: "", ports: "2×100G", asn: "AS64000", notes: "Local peering", proposal: "existing" },
        { id: "br1", label: "BGP-EDGE-01", kind: "border_router", x: 380, y: 270, ip: "10.255.0.1", model: "ASR-9904", vlans: "Full BGP", ports: "8×100G", asn: "AS64512", notes: "", proposal: "existing" },
        { id: "br2", label: "BGP-EDGE-02", kind: "border_router", x: 880, y: 270, ip: "10.255.0.2", model: "ASR-9904", vlans: "Full BGP", ports: "8×100G", asn: "AS64512", notes: "", proposal: "existing" },
        { id: "fw1", label: "DDOS-SCRUB", kind: "firewall", x: 630, y: 270, ip: "10.255.0.5", model: "HA Pair", vlans: "FlowSpec", ports: "4×100G", notes: "", proposal: "upgrade" },
        { id: "cr1", label: "CORE-MPLS-01", kind: "core_router", x: 380, y: 495, ip: "10.255.1.1", model: "NCS-5504", vlans: "ISIS/SR", ports: "16×100G", asn: "AS64512", notes: "", proposal: "existing" },
        { id: "cr2", label: "CORE-MPLS-02", kind: "core_router", x: 880, y: 495, ip: "10.255.1.2", model: "NCS-5504", vlans: "ISIS/SR", ports: "16×100G", asn: "AS64512", notes: "", proposal: "existing" },
        { id: "bng1", label: "BNG-BRAS-01", kind: "bng", x: 630, y: 495, ip: "10.255.2.1", model: "MX-480", vlans: "PPPoE/IPoE", ports: "4×100G", notes: "64k subs", proposal: "existing" },
        { id: "nat1", label: "CGNAT-01", kind: "cgnat", x: 630, y: 615, ip: "10.255.2.10", model: "A10 / VSR", vlans: "NAT444", ports: "4×100G", notes: "NAT pool", proposal: "proposed" },
        { id: "agg1", label: "AGG-NORTH-01", kind: "dist_switch", x: 380, y: 790, ip: "10.10.1.1", model: "L3 100G", vlans: "100-400", ports: "24×10G/4×100G", notes: "", proposal: "existing" },
        { id: "agg2", label: "AGG-SOUTH-01", kind: "dist_switch", x: 880, y: 790, ip: "10.10.2.1", model: "L3 100G", vlans: "500-800", ports: "24×10G/4×100G", notes: "", proposal: "proposed" },
        { id: "olt1", label: "OLT-SEC-12", kind: "olt", x: 380, y: 945, ip: "10.20.12.2", model: "16-PON XGS", vlans: "QinQ 1200", ports: "16×PON", power: "-48V DC", notes: "", proposal: "existing" },
        { id: "olt2", label: "OLT-SEC-14", kind: "olt", x: 880, y: 945, ip: "10.20.14.2", model: "16-PON GPON", vlans: "QinQ 1400", ports: "16×PON", power: "-48V DC", notes: "", proposal: "proposed" },
        { id: "spl1", label: "SPLITTER 1:32", kind: "splitter", x: 260, y: 1065, ip: "ODN", model: "PLC 1:32", vlans: "", ports: "32 Drops", notes: "1.8 km", proposal: "existing" },
        { id: "ont1", label: "ONT-CLUSTER", kind: "ont", x: 500, y: 1065, ip: "PPPoE", model: "Wi-Fi 6 ONT", vlans: "200/300", ports: "4×1G", notes: "Subscribers", proposal: "existing" },
        { id: "aaa1", label: "AAA / RADIUS", kind: "aaa", x: 1340, y: 495, ip: "10.99.0.10", model: "FreeRADIUS HA", vlans: "MGMT", ports: "2×10G", notes: "", proposal: "existing" },
        { id: "nms1", label: "NMS / ZABBIX", kind: "nms", x: 1340, y: 650, ip: "10.99.0.20", model: "Prometheus/SNMP", vlans: "MGMT", ports: "2×10G", notes: "", proposal: "existing" },
        { id: "dns1", label: "ANYCAST DNS", kind: "dns", x: 1340, y: 805, ip: "10.99.0.53", model: "Unbound/BGP", vlans: "VRF:INET", ports: "2×10G", notes: "", proposal: "existing" },
        // Power Room
        { id: "grid1", label: "MAINS 415V", kind: "grid", x: 1680, y: 265, ip: "", model: "3-Phase Utility", vlans: "", ports: "125A", power: "63kW", notes: "", proposal: "existing" },
        { id: "dg1", label: "DG-BACKUP", kind: "generator", x: 1920, y: 265, ip: "", model: "82.5kVA", vlans: "", ports: "Auto Start", power: "Diesel", notes: "", proposal: "existing" },
        { id: "ats1", label: "ATS PANEL", kind: "ats", x: 1800, y: 415, ip: "", model: "Auto Transfer", vlans: "", ports: "125A TPN", power: "415V AC", notes: "", proposal: "existing" },
        { id: "rect1", label: "RECTIFIER -48V", kind: "rectifier", x: 1680, y: 585, ip: "10.99.9.10", model: "Eltek N+1", vlans: "MGMT", ports: "SNMP", power: "18kW -48V", notes: "", proposal: "existing" },
        { id: "batt1", label: "LI-ION BATT", kind: "battery", x: 1930, y: 585, ip: "", model: "48V 400Ah ×2", vlans: "", ports: "8h Hold", power: "48V DC", notes: "", proposal: "existing" },
        { id: "pdu1", label: "DCDB / PDU-A", kind: "pdu", x: 1680, y: 785, ip: "10.99.9.12", model: "Metered DC", vlans: "MGMT", ports: "16×MCB", power: "-48V DC", notes: "", proposal: "existing" },
        { id: "gnd1", label: "EARTH PIT", kind: "ground", x: 1930, y: 785, ip: "", model: "Copper Bus", vlans: "", ports: "", power: "<0.8 Ω", notes: "", proposal: "existing" },
      ],
      edges: [
        { id: "e1", from: "t1", to: "br1", label: "Transit 100G", speed: "100G", fromPort: "Po0/0", toPort: "Hu0/0/0/0", kind: "bgp_peer", proposal: "existing" },
        { id: "e2", from: "ix1", to: "br2", label: "IXP Peering", speed: "100G", fromPort: "IX-42", toPort: "Hu0/0/0/0", kind: "bgp_peer", proposal: "existing" },
        { id: "e3", from: "br1", to: "fw1", label: "Clean Pipe", speed: "100G", kind: "100g_fiber", proposal: "upgrade" },
        { id: "e4", from: "br2", to: "fw1", label: "Clean Pipe", speed: "100G", kind: "100g_fiber", proposal: "upgrade" },
        { id: "e5a", from: "br1", to: "cr1", label: "Hu0/1", speed: "100G", kind: "lag", bundleGroup: "Po10", proposal: "existing" },
        { id: "e5b", from: "br1", to: "cr1", label: "Hu0/2", speed: "100G", kind: "lag", bundleGroup: "Po10", proposal: "existing" },
        { id: "e6a", from: "br2", to: "cr2", label: "Hu0/1", speed: "100G", kind: "lag", bundleGroup: "Po20", proposal: "existing" },
        { id: "e6b", from: "br2", to: "cr2", label: "Hu0/2", speed: "100G", kind: "lag", bundleGroup: "Po20", proposal: "existing" },
        { id: "e7a", from: "cr1", to: "cr2", label: "Ring-A", speed: "400G", kind: "400g_dwdm", bundleGroup: "DWDM-R1", proposal: "existing", bend: -55 },
        { id: "e7b", from: "cr1", to: "cr2", label: "Ring-B", speed: "400G", kind: "400g_dwdm", bundleGroup: "DWDM-R1", proposal: "existing", bend: 55 },
        { id: "e8", from: "cr1", to: "bng1", label: "SR-MPLS", speed: "100G", kind: "mpls", proposal: "existing" },
        { id: "e9", from: "cr2", to: "bng1", label: "SR-MPLS", speed: "100G", kind: "mpls", proposal: "existing" },
        { id: "e10", from: "bng1", to: "nat1", label: "NAT444", speed: "100G", kind: "100g_fiber", proposal: "proposed" },
        { id: "e11a", from: "cr1", to: "agg1", label: "Te0/1", speed: "100G", kind: "lag", bundleGroup: "Po101", proposal: "existing" },
        { id: "e11b", from: "cr1", to: "agg1", label: "Te0/2", speed: "100G", kind: "lag", bundleGroup: "Po101", proposal: "existing" },
        { id: "e11c", from: "cr1", to: "agg1", label: "Te0/3", speed: "100G", kind: "lag", bundleGroup: "Po101", proposal: "existing" },
        { id: "e12", from: "cr2", to: "agg2", label: "100G Trunk", speed: "100G", kind: "mpls", proposal: "proposed" },
        { id: "e13", from: "agg1", to: "agg2", label: "East-West", speed: "100G", kind: "mpls", proposal: "proposed" },
        { id: "e14", from: "agg1", to: "olt1", label: "XGS Uplink", speed: "10G", fromPort: "Xe1/1", toPort: "Uplink0", kind: "10g_fiber", proposal: "existing" },
        { id: "e15", from: "agg2", to: "olt2", label: "GPON Uplink", speed: "10G", kind: "10g_fiber", proposal: "proposed" },
        { id: "e16", from: "olt1", to: "spl1", label: "PON 0/1", speed: "10G PON", distance: "1.8 km", kind: "gpon", proposal: "existing" },
        { id: "e17", from: "spl1", to: "ont1", label: "Drop Fiber", speed: "1G", kind: "gpon", proposal: "existing" },
        { id: "m1", from: "bng1", to: "aaa1", label: "RADIUS", speed: "1G", kind: "mgmt", proposal: "existing" },
        { id: "m2", from: "cr2", to: "nms1", label: "SNMP/gNMI", speed: "1G", kind: "mgmt", proposal: "existing" },
        { id: "m3", from: "bng1", to: "dns1", label: "Anycast", speed: "10G", kind: "10g_fiber", proposal: "existing" },
        // Power
        { id: "p1", from: "grid1", to: "ats1", label: "AC 415V", kind: "ac_power", proposal: "existing" },
        { id: "p2", from: "dg1", to: "ats1", label: "DG Feed", kind: "ac_power", proposal: "existing" },
        { id: "p3", from: "ats1", to: "rect1", label: "3-Ph Feed", kind: "ac_power", proposal: "existing" },
        { id: "p4", from: "rect1", to: "batt1", label: "48V Bus", kind: "dc_power", proposal: "existing" },
        { id: "p5", from: "rect1", to: "pdu1", label: "-48V Main", kind: "dc_power", proposal: "existing" },
        { id: "p6", from: "rect1", to: "gnd1", label: "Earth PE", kind: "earth", proposal: "existing" },
      ],
    },
  },
  {
    id: "spine-leaf-dc",
    name: "DC Spine-Leaf Fabric",
    desc: "2× Spine, 4× Leaf with 100G LACP ECMP bundles, Compute & Storage",
    data: {
      meta: { project: "Data Center Leaf-Spine", revision: "Rev 1.0", customer: "Internal DC" },
      zones: [
        { id: "z-sp", label: "SPINE LAYER", subtitle: "400G CLOS Fabric", x: 240, y: 120, width: 1000, height: 180, color: "#a78bfa" },
        { id: "z-lf", label: "LEAF / TOR LAYER", subtitle: "100G Uplinks • EVPN/VXLAN", x: 240, y: 380, width: 1000, height: 200, color: "#38bdf8" },
      ],
      nodes: [
        { id: "sp1", label: "SPINE-01", kind: "core_switch", x: 520, y: 210, ip: "10.0.0.1", model: "7060X5", vlans: "EVPN", ports: "32×400G", notes: "", proposal: "existing" },
        { id: "sp2", label: "SPINE-02", kind: "core_switch", x: 960, y: 210, ip: "10.0.0.2", model: "7060X5", vlans: "EVPN", ports: "32×400G", notes: "", proposal: "existing" },
        { id: "lf1", label: "LEAF-01", kind: "dist_switch", x: 340, y: 480, ip: "10.0.1.1", model: "7050SX3", vlans: "VXLAN", ports: "48×25G", notes: "", proposal: "existing" },
        { id: "lf2", label: "LEAF-02", kind: "dist_switch", x: 600, y: 480, ip: "10.0.1.2", model: "7050SX3", vlans: "VXLAN", ports: "48×25G", notes: "", proposal: "existing" },
        { id: "lf3", label: "LEAF-03", kind: "dist_switch", x: 880, y: 480, ip: "10.0.1.3", model: "7050SX3", vlans: "VXLAN", ports: "48×25G", notes: "", proposal: "proposed" },
        { id: "lf4", label: "LEAF-04", kind: "dist_switch", x: 1140, y: 480, ip: "10.0.1.4", model: "7050SX3", vlans: "VXLAN", ports: "48×25G", notes: "", proposal: "proposed" },
        { id: "sv1", label: "K8S-NODE-01", kind: "server", x: 470, y: 720, ip: "10.10.1.11", model: "Dell R760", vlans: "100", ports: "2×25G", notes: "", proposal: "existing" },
        { id: "nas1", label: "NVME-SAN", kind: "storage", x: 1010, y: 720, ip: "10.10.2.50", model: "All-Flash", vlans: "200", ports: "4×25G", notes: "", proposal: "proposed" },
      ],
      edges: [
        { id: "d1", from: "sp1", to: "lf1", label: "ECMP", speed: "100G", kind: "100g_fiber", proposal: "existing" },
        { id: "d2", from: "sp1", to: "lf2", label: "ECMP", speed: "100G", kind: "100g_fiber", proposal: "existing" },
        { id: "d3", from: "sp1", to: "lf3", label: "ECMP", speed: "100G", kind: "100g_fiber", proposal: "proposed" },
        { id: "d4", from: "sp1", to: "lf4", label: "ECMP", speed: "100G", kind: "100g_fiber", proposal: "proposed" },
        { id: "d5", from: "sp2", to: "lf1", label: "ECMP", speed: "100G", kind: "100g_fiber", proposal: "existing" },
        { id: "d6", from: "sp2", to: "lf2", label: "ECMP", speed: "100G", kind: "100g_fiber", proposal: "existing" },
        { id: "d7", from: "sp2", to: "lf3", label: "ECMP", speed: "100G", kind: "100g_fiber", proposal: "proposed" },
        { id: "d8", from: "sp2", to: "lf4", label: "ECMP", speed: "100G", kind: "100g_fiber", proposal: "proposed" },
        { id: "d9", from: "lf1", to: "sv1", label: "MLAG", speed: "25G", kind: "lag", bundleGroup: "Bond0", proposal: "existing" },
        { id: "d10", from: "lf2", to: "sv1", label: "MLAG", speed: "25G", kind: "lag", bundleGroup: "Bond0", proposal: "existing" },
        { id: "d11", from: "lf3", to: "nas1", label: "MLAG", speed: "25G", kind: "lag", bundleGroup: "SAN-Po1", proposal: "proposed" },
        { id: "d12", from: "lf4", to: "nas1", label: "MLAG", speed: "25G", kind: "lag", bundleGroup: "SAN-Po1", proposal: "proposed" },
      ],
    },
  },
  {
    id: "enterprise-campus",
    name: "Enterprise Campus Core",
    desc: "Dual ISP, HA Firewall, Core/Dist/Access switches, Wi-Fi 6E & UPS",
    data: {
      meta: { project: "Campus Network Upgrade", revision: "Rev 1.2" },
      zones: [
        { id: "z-hq", label: "HQ MDF / SERVER ROOM", subtitle: "Redundant Core + UPS", x: 300, y: 200, width: 700, height: 420, color: "#60a5fa" },
      ],
      nodes: [
        { id: "isp", label: "DUAL ISP WAN", kind: "cloud", x: 640, y: 110, ip: "WAN", model: "Active-Active", vlans: "", ports: "2×10G", notes: "", proposal: "existing" },
        { id: "fw1", label: "FW-HA-01", kind: "firewall", x: 640, y: 280, ip: "10.0.0.1", model: "FortiGate HA", vlans: "DMZ/LAN", ports: "8×10G", notes: "", proposal: "existing" },
        { id: "core1", label: "SW-CORE-01", kind: "core_switch", x: 640, y: 470, ip: "10.0.1.1", model: "L3 Stack", vlans: "10,20,30,99", ports: "24×SFP+", notes: "", proposal: "existing" },
        { id: "acc1", label: "SW-FL1-POE", kind: "access_switch", x: 380, y: 740, ip: "10.0.10.11", model: "48p PoE+", vlans: "10,20", ports: "48×1G", notes: "", proposal: "existing" },
        { id: "ap1", label: "AP-FLOOR-1", kind: "ap", x: 640, y: 740, ip: "10.0.20.51", model: "Wi-Fi 6E", vlans: "20", ports: "1×2.5G", notes: "", proposal: "upgrade" },
        { id: "ups1", label: "UPS-MDF-01", kind: "ups", x: 920, y: 470, ip: "10.0.99.5", model: "Online 10kVA", vlans: "99", ports: "SNMP", power: "10kVA", notes: "", proposal: "existing" },
      ],
      edges: [
        { id: "c1", from: "isp", to: "fw1", label: "WAN", speed: "10G", kind: "wan", proposal: "existing" },
        { id: "c2a", from: "fw1", to: "core1", label: "X1", speed: "10G", kind: "lag", bundleGroup: "Po1", proposal: "existing" },
        { id: "c2b", from: "fw1", to: "core1", label: "X2", speed: "10G", kind: "lag", bundleGroup: "Po1", proposal: "existing" },
        { id: "c3", from: "core1", to: "acc1", label: "Trunk", speed: "10G", kind: "10g_fiber", proposal: "existing" },
        { id: "c4", from: "acc1", to: "ap1", label: "PoE+", speed: "2.5G", kind: "1g_copper", proposal: "upgrade" },
        { id: "c5", from: "ups1", to: "core1", label: "AC Feed", kind: "ac_power", proposal: "existing" },
      ],
    },
  },
  {
    id: "blank",
    name: "Blank Canvas",
    desc: "Start with an empty ISP sheet",
    data: { nodes: [], edges: [], zones: [], meta: { revision: "Rev 1.0" } },
  },
];

export function autoLayoutByTier(nodes: DiagramNode[]): DiagramNode[] {
  const netNodes = nodes.filter((n) => DEVICE_META[n.kind].category !== "power");
  const pwrNodes = nodes.filter((n) => DEVICE_META[n.kind].category === "power");

  const arrangeGroup = (group: DiagramNode[], startX: number, gapX: number, startY: number, gapY: number) => {
    const tiers = new Map<number, DiagramNode[]>();
    for (const n of group) {
      const t = DEVICE_META[n.kind].tier;
      const list = tiers.get(t) ?? [];
      list.push(n);
      tiers.set(t, list);
    }
    const keys = [...tiers.keys()].sort((a, b) => a - b);
    const maxCols = Math.max(1, ...keys.map((k) => tiers.get(k)!.length));
    const totalW = (maxCols - 1) * gapX;
    const out: DiagramNode[] = [];
    keys.forEach((k, rowIdx) => {
      const row = tiers.get(k)!;
      const rowW = (row.length - 1) * gapX;
      const offsetX = startX + (totalW - rowW) / 2;
      row.forEach((n, colIdx) => {
        out.push({
          ...n,
          x: Math.round((offsetX + colIdx * gapX) / 20) * 20,
          y: Math.round((startY + rowIdx * gapY) / 20) * 20,
        });
      });
    });
    return { out, maxRight: startX + totalW + 260 };
  };

  const net = arrangeGroup(netNodes, 240, 260, 120, 190);
  const pwr = arrangeGroup(pwrNodes, netNodes.length > 0 ? net.maxRight + 120 : 240, 250, 160, 190);
  return [...net.out, ...pwr.out];
}

export function buildMermaid(data: DiagramData): string {
  const lines = ["flowchart TD"];
  const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_]/g, "_");
  for (const n of data.nodes) {
    const meta = DEVICE_META[n.kind];
    const lbl = `${meta.short}: ${n.label}${n.ip ? `\\n${n.ip}` : ""}`.replace(/"/g, "'");
    lines.push(`  ${safeId(n.id)}["${lbl}"]`);
  }
  for (const e of data.edges) {
    const parts = [e.bundleGroup, e.speed, e.label].filter(Boolean).join(" ");
    const tag = parts ? `|"${parts.replace(/"/g, "'")}"|` : "";
    lines.push(`  ${safeId(e.from)} ---${tag} ${safeId(e.to)}`);
  }
  return lines.join("\n");
}

function csvCell(v?: string): string {
  const s = (v ?? "").replace(/"/g, '""');
  return `"${s}"`;
}

export function buildCircuitCsv(data: DiagramData): string {
  const nodeMap = new Map(data.nodes.map((n) => [n.id, n]));
  const header = [
    "Link ID",
    "From Device",
    "From IP",
    "A-Port",
    "To Device",
    "To IP",
    "Z-Port",
    "Link Type",
    "Speed",
    "Bundle/LAG",
    "VLAN/VRF",
    "Circuit ID",
    "Distance/Loss",
    "Label",
    "Status",
    "Notes",
  ].join(",");
  const rows = data.edges.map((e) => {
    const a = nodeMap.get(e.from);
    const b = nodeMap.get(e.to);
    return [
      csvCell(e.id),
      csvCell(a?.label ?? e.from),
      csvCell(a?.ip),
      csvCell(e.fromPort),
      csvCell(b?.label ?? e.to),
      csvCell(b?.ip),
      csvCell(e.toPort),
      csvCell(LINK_META[e.kind]?.name ?? e.kind),
      csvCell(e.speed),
      csvCell(e.bundleGroup),
      csvCell(e.vlan),
      csvCell(e.circuitId),
      csvCell(e.distance),
      csvCell(e.label),
      csvCell(e.proposal ?? "existing"),
      csvCell(e.comment),
    ].join(",");
  });
  return [header, ...rows].join("\r\n");
}
