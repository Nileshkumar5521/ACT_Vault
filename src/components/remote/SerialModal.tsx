import { useEffect, useState } from "react";
import { X, Cable, RotateCw } from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import type { SerialConfig, SerialPortInfo } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

interface SerialModalProps {
  onConnect: (cfg: SerialConfig) => void;
  onClose: () => void;
}

export function SerialModal({ onConnect, onClose }: SerialModalProps) {
  const pushToast = useAppStore((s) => s.pushToast);
  const [ports, setPorts] = useState<SerialPortInfo[]>([]);
  const [portName, setPortName] = useState("");
  const [baudRate, setBaudRate] = useState(115200);
  const [dataBits, setDataBits] = useState(8);
  const [stopBits, setStopBits] = useState(1);
  const [parity, setParity] = useState("none");
  const [flowControl, setFlowControl] = useState("none");

  const refresh = async () => {
    try {
      const list = await api.listSerialPorts();
      setPorts(list);
      if (list.length > 0 && !portName) setPortName(list[0].name);
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-vault-panel border border-vault-border rounded-xl shadow-2xl overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-vault-border flex items-center justify-between">
          <div className="font-semibold text-sm flex items-center gap-2">
            <Cable className="w-4 h-4 text-sky-400" /> Serial COM Console
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!portName) {
              pushToast("Select or enter a COM port", "error");
              return;
            }
            onConnect({
              port_name: portName,
              baud_rate: baudRate,
              data_bits: dataBits,
              stop_bits: stopBits,
              parity,
              flow_control: flowControl,
            });
          }}
          className="p-4 space-y-3"
        >
          <div className="flex gap-2">
            <select
              value={portName}
              onChange={(e) => setPortName(e.target.value)}
              className="flex-1 bg-vault-bg border border-vault-border rounded-lg px-2.5 py-2 outline-none"
            >
              <option value="">Select COM port...</option>
              {ports.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name} — {p.description}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void refresh()}
              className="px-2.5 rounded-lg border border-vault-border hover:bg-vault-surface"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <input
            value={portName}
            onChange={(e) => setPortName(e.target.value)}
            placeholder="Or type manually (e.g. COM3)"
            className="w-full bg-vault-bg border border-vault-border rounded-lg px-3 py-2 font-mono outline-none"
          />

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-slate-400 mb-1">Baud Rate</label>
              <select
                value={baudRate}
                onChange={(e) => setBaudRate(Number(e.target.value))}
                className="w-full bg-vault-bg border border-vault-border rounded-lg px-2 py-1.5"
              >
                {[9600, 19200, 38400, 57600, 115200, 230400, 921600].map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Data Bits</label>
              <select
                value={dataBits}
                onChange={(e) => setDataBits(Number(e.target.value))}
                className="w-full bg-vault-bg border border-vault-border rounded-lg px-2 py-1.5"
              >
                {[5, 6, 7, 8].map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Parity</label>
              <select
                value={parity}
                onChange={(e) => setParity(e.target.value)}
                className="w-full bg-vault-bg border border-vault-border rounded-lg px-2 py-1.5"
              >
                <option value="none">None</option>
                <option value="even">Even</option>
                <option value="odd">Odd</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Stop / Flow</label>
              <div className="grid grid-cols-2 gap-1">
                <select
                  value={stopBits}
                  onChange={(e) => setStopBits(Number(e.target.value))}
                  className="bg-vault-bg border border-vault-border rounded-lg px-1.5 py-1.5"
                >
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                </select>
                <select
                  value={flowControl}
                  onChange={(e) => setFlowControl(e.target.value)}
                  className="bg-vault-bg border border-vault-border rounded-lg px-1.5 py-1.5"
                >
                  <option value="none">None</option>
                  <option value="hardware">RTS</option>
                  <option value="software">XON</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-vault-border text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-sky-500 text-slate-950 font-semibold"
            >
              Open Serial Console
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
