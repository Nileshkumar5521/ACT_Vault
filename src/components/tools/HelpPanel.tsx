import { useState } from "react";
import {
  BookOpen,
  Terminal,
  FolderTree,
  GitBranch,
  Play,
  Shield,
  HardDriveDownload,
  Keyboard,
  Laptop,
  Search,
} from "lucide-react";

const SECTIONS = [
  {
    id: "quick",
    title: "Quick Start & Quick Connect",
    icon: Terminal,
    items: [
      "SSH: Type user@10.0.0.10:22 (or ssh://user@host:22) in the top Quick Connect bar and press Enter.",
      "FTP: Type ftp://user@10.0.0.20:21 to open a live passive-mode FTP browser tab.",
      "VNC: Type vnc://10.0.0.30:5900 to open the embedded canvas VNC viewer.",
      "RDP: Type rdp://10.0.0.40:3389 to launch Windows Remote Desktop with temporary credential injection.",
      "Telnet: Type telnet://10.0.0.50:23 to connect to switches/routers/legacy hosts.",
      "Browser: Type https://192.168.1.1 to open an isolated WebView2 tab (cannot access vault secrets).",
    ],
  },
  {
    id: "files",
    title: "Session-Synced Files (SFTP / FTP / Local)",
    icon: FolderTree,
    items: [
      "When you click any active SSH tab (with saved password/key), the right sidebar automatically shows live SFTP files for that remote server.",
      "On Local Shell tabs, the right sidebar automatically shows your local computer folders.",
      "Click any file (or the green Edit icon) to open the full built-in editor with line numbers, Find & Replace (Ctrl+F), Word Wrap, A-/A+ font size, Save Copy, and Ctrl+S save directly back to the server.",
      "Click the New File icon (+) beside New Folder to create and edit config files or scripts directly on Local, SFTP, or FTP.",
      "Toggle the left or right sidebar anytime using the sidebar icons in the top toolbar.",
    ],
  },
  {
    id: "diagram",
    title: "Switch Architecture & Network Diagrams",
    icon: GitBranch,
    items: [
      "Add devices (ISP, Firewall, Router, Core/Dist/Access Switches, Servers, APs, NAS) from the left palette.",
      "Shortcuts: press M for Mouse (click/box-select), H for Hand (drag to pan), C for Cable (multi-link / LACP bundle).",
      "Spacious auto-scaling canvas (starts at 2800×1800 and expands automatically): use Auto-Fit, Undo/Redo (Ctrl+Z/Y), Duplicate (Ctrl+D), Snap-to-Grid, and drag the yellow dot on any cable to bend it.",
      "Includes both Network devices (Core/Dist/Access Switch, Firewall, Router, Server, AP, NAS) and Electrical equipment (Mains, Generator/DG, Transformer, MCB, UPS, PDU, Battery Bank, Inverter, Ground) with AC/DC/Earth cable types.",
      "Pick any cable color and tag devices/links as Existing, Proposed (NEW), Upgrade (CHG), or Remove (REM) with All / Existing / Proposed view filters.",
      "Export to SVG vector file (uses native Rust writer so it saves cleanly to any folder) or copy Mermaid flowchart text.",
    ],
  },
  {
    id: "macros",
    title: "Macros & Custom Trigger Buttons",
    icon: Play,
    items: [
      "Open the Macros tab in the top toolbar to record live terminal commands or build multi-step macros (send, wait_ms, wait_for_text).",
      "Run any saved macro directly from the Left Sidebar → Macros tab beside Sessions and Bookmarks.",
      "Pin any macro as a Custom Trigger Button with your own short label & color so it appears as a one-click button right above your workspace.",
      "Macros replay on the active terminal tab, or simultaneously on all checked 'Multi' tabs.",
    ],
  },
  {
    id: "servers",
    title: "FTP & TFTP Servers",
    icon: HardDriveDownload,
    items: [
      "Open FTP / TFTP from the toolbar to start a built-in local FTP server (TCP) or TFTP server (UDP port 69).",
      "Great for backing up Cisco/MikroTik/switch configs or upgrading router firmware over the local network.",
      "Always verify Windows Firewall allows inbound traffic on the chosen port when connecting from external switches.",
    ],
  },
  {
    id: "security",
    title: "Vault Security & Password Viewing",
    icon: Shield,
    items: [
      "All secrets (passwords, SSH private keys, macros) are encrypted in SQLite using AES-256-GCM with a random 256-bit DEK wrapped by Argon2id.",
      "To view a saved session password: click Edit on a session → click 'View Saved Password' → enter your Master Password.",
      "Copied passwords automatically clear from the clipboard after 20 seconds (only if clipboard content hasn't changed).",
      "Delete protection: deleting a session always asks for confirmation first.",
      "Use Settings → Change Master Password to re-wrap the vault key instantly, or Export Encrypted Vault Backup.",
    ],
  },
  {
    id: "tabs",
    title: "Tabs, Multi-Execution & Shortcuts",
    icon: Keyboard,
    items: [
      "Right-click any tab (or click the ⋯ menu at the right edge of the tab bar) to Close Other Tabs, Close Unused Tabs, Close Tabs to Right, or Close All Tabs.",
      "Ctrl+F inside any terminal tab opens terminal search.",
      "Check the 'Multi' checkbox on multiple terminal tabs and toggle the Broadcast bar (Send icon) to run commands on all of them at once.",
      "Click the 'LOG' button in the top-right corner of any terminal to save a .cast (asciicast v2) or plain .log transcript.",
    ],
  },
  {
    id: "transfer",
    title: "Installing on Another Laptop",
    icon: Laptop,
    items: [
      "Share only ACT_Vault_Setup.exe (~3 MB) to any Windows 10/11 (64-bit) laptop — no Node.js, Rust, or Visual Studio needed.",
      "The setup wizard lets the user pick any install folder, create Desktop/Start Menu shortcuts, and optionally enable Portable Mode.",
      "To also move your saved sessions & diagrams, export an encrypted backup from Settings and place it as vault.db in %APPDATA%\\com.actvault.desktop\\ (or <install folder>\\data\\ in Portable Mode).",
    ],
  },
];

export function HelpPanel() {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filtered = SECTIONS.filter(
    (s) =>
      !q ||
      s.title.toLowerCase().includes(q) ||
      s.items.some((item) => item.toLowerCase().includes(q))
  );

  return (
    <div className="h-full overflow-auto bg-vault-bg p-6 text-xs">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-vault-border pb-4">
          <div>
            <h1 className="text-lg font-bold text-slate-100 flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-red-500" /> ACT Vault Guide & Help
            </h1>
            <p className="text-slate-400 mt-0.5">
              Quick reference for SSH/SFTP, FTP/TFTP, Switch Diagrams, Macros, Security, and Deployment.
            </p>
          </div>
          <div className="flex items-center gap-2 bg-vault-panel border border-vault-border rounded-lg px-2.5 py-1.5 w-64">
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search help topics..."
              className="w-full bg-transparent outline-none text-xs text-slate-100"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((sec) => {
            const Icon = sec.icon;
            return (
              <div
                key={sec.id}
                className="bg-vault-panel border border-vault-border rounded-xl p-4 space-y-2.5"
              >
                <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Icon className="w-4 h-4 text-red-500 shrink-0" /> {sec.title}
                </h2>
                <ul className="space-y-1.5 text-slate-300 leading-relaxed list-disc pl-4">
                  {sec.items.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
