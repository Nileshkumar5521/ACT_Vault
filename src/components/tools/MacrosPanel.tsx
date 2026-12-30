import { useState } from "react";
import { Play, Plus, Trash2, Circle, Square, Save, Pin, PinOff } from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import type { MacroItem, MacroStep } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

const BUTTON_COLORS = [
  { label: "Red", value: "#dc2626" },
  { label: "Blue", value: "#2563eb" },
  { label: "Green", value: "#059669" },
  { label: "Amber", value: "#d97706" },
  { label: "Purple", value: "#7c3aed" },
];

export function MacrosPanel() {
  const {
    macros,
    macroButtons,
    pinMacroButton,
    unpinMacroButton,
    replayMacro,
    recordingMacro,
    recordedSteps,
    startRecordingMacro,
    stopRecordingMacro,
    loadVaultData,
    pushToast,
  } = useAppStore();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [steps, setSteps] = useState<MacroStep[]>([
    { kind: "send", value: "uptime", masked: false },
  ]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [loops, setLoops] = useState(1);

  const [btnLabel, setBtnLabel] = useState("");
  const [btnColor, setBtnColor] = useState("#dc2626");

  const loadMacro = (m: MacroItem) => {
    setEditingId(m.id);
    setName(m.name);
    setDescription(m.description);
    setSteps(m.steps);
    const existingBtn = macroButtons.find((b) => b.macroId === m.id);
    setBtnLabel(existingBtn?.label ?? m.name.slice(0, 14));
    setBtnColor(existingBtn?.color ?? "#dc2626");
  };

  const saveMacro = async () => {
    if (!name.trim()) {
      pushToast("Macro name is required", "error");
      return;
    }
    try {
      const saved = await api.upsertMacro({ id: editingId, name, description, steps });
      setEditingId(saved.id);
      if (!btnLabel.trim()) setBtnLabel(saved.name.slice(0, 14));
      await loadVaultData();
      pushToast("Macro saved (encrypted in vault)", "success");
    } catch (err) {
      pushToast(extractErrorMessage(err), "error");
    }
  };

  const currentPinned = editingId
    ? macroButtons.find((b) => b.macroId === editingId)
    : undefined;

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-3 bg-vault-bg overflow-hidden">
      <div className="border-r border-vault-border p-4 overflow-auto space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Saved Macros</h2>
          <button
            onClick={() => {
              setEditingId(null);
              setName("");
              setDescription("");
              setBtnLabel("");
              setSteps([{ kind: "send", value: "", masked: false }]);
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-vault-surface hover:opacity-90 text-xs"
          >
            <Plus className="w-3.5 h-3.5" /> New
          </button>
        </div>

        <button
          onClick={() => {
            if (recordingMacro) {
              const captured = stopRecordingMacro();
              if (captured.length > 0) {
                setEditingId(null);
                setName(`Recorded Macro ${macros.length + 1}`);
                setSteps(captured);
                pushToast(`Captured ${captured.length} command step(s)`, "success");
              } else {
                pushToast("No commands recorded", "info");
              }
            } else {
              startRecordingMacro();
              pushToast("Recording started — run commands in any terminal tab", "info");
            }
          }}
          className={`w-full flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition ${
            recordingMacro
              ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
              : "bg-red-600/15 text-red-400 border border-red-500/30 hover:bg-red-600/25"
          }`}
        >
          {recordingMacro ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" /> Stop Recording ({recordedSteps.length})
            </>
          ) : (
            <>
              <Circle className="w-3.5 h-3.5 text-red-500 fill-red-500" /> Record Live Session
            </>
          )}
        </button>

        <div className="space-y-2">
          {macros.map((m) => {
            const isPinned = macroButtons.some((b) => b.macroId === m.id);
            return (
              <div
                key={m.id}
                onClick={() => loadMacro(m)}
                className={`p-3 rounded-xl border cursor-pointer transition ${
                  editingId === m.id
                    ? "bg-red-600/10 border-red-500/40"
                    : "bg-vault-panel border-vault-border hover:border-slate-500"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-100 truncate">
                    {m.name} {isPinned && <span className="text-[9px] text-amber-400">★ BTN</span>}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void replayMacro(m, speed, loops);
                      }}
                      title="Run macro"
                      className="p-1 rounded bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                    >
                      <Play className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        unpinMacroButton(m.id);
                        void api.deleteMacro(m.id).then(loadVaultData);
                      }}
                      title="Delete macro"
                      className="p-1 rounded text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  {m.steps.length} step(s) {m.description ? `• ${m.description}` : ""}
                </div>
              </div>
            );
          })}
          {macros.length === 0 && (
            <p className="text-xs text-slate-500 text-center py-6">
              No macros yet. Record a live workflow or create one on the right.
            </p>
          )}
        </div>
      </div>

      <div className="lg:col-span-2 p-5 overflow-auto space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-sm font-semibold">Macro Step Editor</h2>
          <div className="flex items-center gap-2 text-xs">
            <select
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="bg-vault-panel border border-vault-border rounded px-2 py-1"
              title="Replay speed"
            >
              <option value={0.5}>0.5×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
              <option value={4}>4×</option>
            </select>
            <input
              type="number"
              min={1}
              max={20}
              value={loops}
              onChange={(e) => setLoops(Number(e.target.value))}
              title="Loop count"
              className="w-14 bg-vault-panel border border-vault-border rounded px-2 py-1 text-center"
            />
            <button
              onClick={() => void saveMacro()}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold text-xs"
            >
              <Save className="w-3.5 h-3.5" /> Save Macro
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Macro name"
            className="bg-vault-panel border border-vault-border rounded-lg px-3 py-2 outline-none focus:border-red-500"
          />
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (optional)"
            className="bg-vault-panel border border-vault-border rounded-lg px-3 py-2 outline-none focus:border-red-500"
          />
        </div>

        {/* Custom Trigger Button Config */}
        {editingId && (
          <div className="bg-vault-panel border border-vault-border rounded-xl p-3.5 text-xs space-y-2.5">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Pin className="w-3.5 h-3.5 text-red-400" /> Custom Quick-Trigger Button
            </div>
            <p className="text-[11px] text-slate-400">
              Pin this macro as a one-click custom button in the quick-trigger bar above your workspace.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={btnLabel}
                onChange={(e) => setBtnLabel(e.target.value)}
                placeholder="Button label (e.g. Show VLAN)"
                className="flex-1 min-w-[160px] bg-vault-bg border border-vault-border rounded-lg px-2.5 py-1.5 outline-none"
              />
              <div className="flex items-center gap-1">
                {BUTTON_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    title={c.label}
                    onClick={() => setBtnColor(c.value)}
                    className={`w-6 h-6 rounded-full border-2 transition ${
                      btnColor === c.value ? "border-white scale-110" : "border-transparent"
                    }`}
                    style={{ backgroundColor: c.value }}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  pinMacroButton({
                    macroId: editingId,
                    label: btnLabel.trim() || name.trim().slice(0, 14) || "Macro",
                    color: btnColor,
                  });
                  pushToast("Pinned custom macro button to quick bar", "success");
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-white font-semibold"
                style={{ backgroundColor: btnColor }}
              >
                <Pin className="w-3.5 h-3.5" /> {currentPinned ? "Update Button" : "Pin Button"}
              </button>
              {currentPinned && (
                <button
                  type="button"
                  onClick={() => {
                    unpinMacroButton(editingId);
                    pushToast("Removed custom macro button", "info");
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-vault-border text-slate-300 hover:bg-vault-surface"
                >
                  <PinOff className="w-3.5 h-3.5" /> Unpin
                </button>
              )}
            </div>
          </div>
        )}

        <div className="space-y-2">
          {steps.map((step, i) => (
            <div
              key={i}
              className="flex items-center gap-2 bg-vault-panel border border-vault-border rounded-lg p-2 text-xs"
            >
              <span className="text-slate-500 font-mono w-6 text-center">{i + 1}</span>
              <select
                value={step.kind}
                onChange={(e) =>
                  setSteps((prev) =>
                    prev.map((s, idx) =>
                      idx === i ? { ...s, kind: e.target.value as MacroStep["kind"] } : s
                    )
                  )
                }
                className="bg-vault-bg border border-vault-border rounded px-2 py-1.5 outline-none"
              >
                <option value="send">send</option>
                <option value="wait_ms">wait_ms</option>
                <option value="wait_for_text">wait_for_text</option>
              </select>
              <input
                type={step.masked ? "password" : "text"}
                value={step.value}
                onChange={(e) =>
                  setSteps((prev) =>
                    prev.map((s, idx) => (idx === i ? { ...s, value: e.target.value } : s))
                  )
                }
                placeholder={step.kind === "wait_ms" ? "500" : "Command or text"}
                className="flex-1 bg-vault-bg border border-vault-border rounded px-2.5 py-1.5 font-mono outline-none"
              />
              <label className="flex items-center gap-1 text-[11px] text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={step.masked}
                  onChange={(e) =>
                    setSteps((prev) =>
                      prev.map((s, idx) => (idx === i ? { ...s, masked: e.target.checked } : s))
                    )
                  }
                />
                Mask
              </label>
              <button
                onClick={() => setSteps((prev) => prev.filter((_, idx) => idx !== i))}
                className="p-1 text-slate-400 hover:text-rose-300"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <button
          onClick={() => setSteps((prev) => [...prev, { kind: "send", value: "", masked: false }])}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-vault-border text-xs text-slate-300 hover:bg-vault-surface"
        >
          <Plus className="w-3.5 h-3.5" /> Add Step
        </button>
      </div>
    </div>
  );
}
