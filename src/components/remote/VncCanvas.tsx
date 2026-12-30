import { useEffect, useRef, useState } from "react";
import { Channel } from "@tauri-apps/api/core";
import { Monitor } from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import type { VncEvent, WorkspaceTab } from "../../lib/types";

interface VncCanvasProps {
  tab: WorkspaceTab;
  active: boolean;
}

function mapKeyToKeysym(e: React.KeyboardEvent): number | null {
  if (e.key.length === 1) return e.key.charCodeAt(0);
  switch (e.key) {
    case "Backspace": return 0xff08;
    case "Tab": return 0xff09;
    case "Enter": return 0xff0d;
    case "Escape": return 0xff1b;
    case "Delete": return 0xffff;
    case "Home": return 0xff50;
    case "ArrowLeft": return 0xff51;
    case "ArrowUp": return 0xff52;
    case "ArrowRight": return 0xff53;
    case "ArrowDown": return 0xff54;
    case "End": return 0xff57;
    case "Shift": return 0xffe1;
    case "Control": return 0xffe3;
    case "Alt": return 0xffe9;
    default: return null;
  }
}

export function VncCanvas({ tab, active }: VncCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startedRef = useRef(false);
  const [status, setStatus] = useState("Connecting to VNC...");
  const [remoteName, setRemoteName] = useState("");
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const channel = new Channel<VncEvent>();
    channel.onmessage = (ev) => {
      const canvas = canvasRef.current;
      if (ev.kind === "init") {
        setDims({ w: ev.width, h: ev.height });
        setRemoteName(ev.name);
        setStatus("Connected");
        if (canvas) {
          canvas.width = ev.width;
          canvas.height = ev.height;
        }
      } else if (ev.kind === "rect" && canvas) {
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const bin = atob(ev.rgba_b64);
        const bytes = new Uint8ClampedArray(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const img = new ImageData(bytes, ev.w, ev.h);
        ctx.putImageData(img, ev.x, ev.y);
      } else if (ev.kind === "closed") {
        setStatus(ev.reason);
      }
    };

    void api
      .vncConnect(
        tab.id,
        tab.sessionId ?? null,
        tab.host ?? "127.0.0.1",
        tab.port ?? 5900,
        null,
        channel
      )
      .catch((err) => setStatus(`Error: ${extractErrorMessage(err)}`));
  }, [tab.id]);

  const sendPointer = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || dims.w === 0) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * dims.w);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * dims.h);
    void api.vncPointer(tab.id, Math.max(0, x), Math.max(0, y), e.buttons & 0x07);
  };

  return (
    <div className={`w-full h-full flex flex-col bg-black ${active ? "flex" : "hidden"}`}>
      <div className="px-3 py-1.5 bg-vault-panel border-b border-vault-border flex items-center justify-between text-xs text-slate-300">
        <span className="flex items-center gap-2">
          <Monitor className="w-3.5 h-3.5 text-sky-400" />
          VNC: {remoteName || `${tab.host}:${tab.port ?? 5900}`}
        </span>
        <span className="text-[11px] text-slate-400">
          {status} {dims.w > 0 ? `(${dims.w}×${dims.h})` : ""}
        </span>
      </div>
      <div className="flex-1 overflow-auto flex items-center justify-center p-2">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          onMouseMove={sendPointer}
          onMouseDown={sendPointer}
          onMouseUp={sendPointer}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            const ks = mapKeyToKeysym(e);
            if (ks !== null) {
              e.preventDefault();
              void api.vncKey(tab.id, ks, true);
            }
          }}
          onKeyUp={(e) => {
            const ks = mapKeyToKeysym(e);
            if (ks !== null) {
              void api.vncKey(tab.id, ks, false);
            }
          }}
          className="max-w-full max-h-full outline-none border border-vault-border shadow-2xl cursor-crosshair"
        />
      </div>
    </div>
  );
}
