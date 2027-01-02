import { useState } from "react";
import {
  Play,
  Plus,
  Trash2,
  Circle,
  Square,
  Save,
  Pin,
  PinOff,
  ArrowUp,
  ArrowDown,
  Copy,
  Pause,
  RotateCcw,
} from "lucide-react";
import { api, extractErrorMessage } from "../../lib/ipc";
import {
  SPECIAL_KEYS,
  createDefaultStep,
  describeStep,
} from "../../lib/macros";
import type { MacroItem, MacroStep, MacroStepKind } from "../../lib/types";
import { useAppStore } from "../../stores/appStore";

const BUTTON_COLORS = [
  { label: "Red", value: "#dc2626" },
  { label: "Blue", value: "#2563eb" },
  { label: "Green", value: "#059669" },
  { label: "Amber", value: "#d97706" },
  { label: "Purple", value: "#7c3aed" },
];

const STEP_PALETTE: { kind: MacroStepKind; label: string; badge: string }[] = [
  { kind: "send", label: "Send Text", badge: "bg-sky-500/15 text-sky-300 border-sky-500/30" },
  { kind: "key", label: "Key", badge: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30" },
  { kind: "hold", label: "Hold", badge: "bg-violet-500/15 text-violet-300 border-violet-500/30" },
  { kind: "wait_ms", label: "Wait", badge: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  { kind: "wait_random", label: "Rand Wait", badge: "bg-amber-500/15 text-amber-200 border-amber-500/30" },
  { kind: "wait_for_text", label: "Expect", badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  { kind: "expect_branch", label: "If / Branch", badge: "bg-teal-500/15 text-teal-300 border-teal-500/30" },
  { kind: "rerun", label: "Rerun / Jump", badge: "bg-rose-500/15 text-rose-300 border-rose-500/30" },
  { kind: "prompt_input", label: "Prompt", badge: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30" },
  { kind: "set_var", label: "Set Var", badge: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30" },
  { kind: "clear_buffer", label: "Clear Buf", badge: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
  { kind: "comment", label: "Note", badge: "bg-slate-600/20 text-slate-400 border-slate-600/30" },
];

export function MacrosPanel() {
  const {
    macros,
    macroButtons,
    pinMacroButton,
    unpinMacroButton,
    replayMacro,
    stopMacro,
    togglePauseMacro,
    macroRunState,
    recordingMacro,
    recordedSteps,
    startRecordingMacro,
    stopRecordingMacro,
    appendRecordedStep,
    loadVaultData,
    pushToast,
  } = useAppStore();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [steps, setSteps] = useState<MacroStep[]>([createDefaultStep("send")]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [loops, setLoops] = useState(1); // 0 = infinite until Stop

  const [btnLabel, setBtnLabel] = useState("");
  const [btnColor, setBtnColor] = useState("#dc2626");

  const loadMacro = (m: MacroItem) => {
    setEditingId(m.id);
    setName(m.name);
    setDescription(m.description);
    setSteps(m.steps.map((s) => ({ ...s })));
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

  const updateStep = (idx: number, patch: Partial<MacroStep>) => {
    setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const moveStep = (idx: number, dir: -1 | 1) => {
    setSteps((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const duplicateStep = (idx: number) => {
    setSteps((prev) => {
      const next = [...prev];
      next.splice(idx + 1, 0, { ...prev[idx] });
      return next;
    });
  };

  const runCurrentDraft = () => {
    const draft: MacroItem = {
      id: editingId ?? "draft",
      name: name.trim() || "Draft Macro",
      description,
      steps,
      created_at: "",
      updated_at: "",
    };
    void replayMacro(draft, speed, loops);
  };

  const currentPinned = editingId
    ? macroButtons.find((b) => b.macroId === editingId)
    : undefined;

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-3 bg-vault-bg overflow-hidden">
      {/* Left Sidebar: Saved Macros + Live Recorder */}
      <div className="border-r border-vault-border p-4 overflow-auto space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Saved Macros</h2>
          <button
            onClick={() => {
              setEditingId(null);
              setName("");
              setDescription("");
              setBtnLabel("");
              setSteps([createDefaultStep("send")]);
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
              // Defer one tick so any trailing partial text flush in XtermView lands cleanly
              setTimeout(() => {
                const latest = useAppStore.getState().recordedSteps;
                const finalSteps = latest.length >= captured.length ? latest : captured;
                if (finalSteps.length > 0) {
                  setEditingId(null);
                  setName(`Recorded Macro ${macros.length + 1}`);
                  setSteps(finalSteps);
                  pushToast(`Captured ${finalSteps.length} exact action(s) (no auto-Enter added)`, "success");
                } else {
                  pushToast("No actions recorded", "info");
                }
              }, 40);
            } else {
              startRecordingMacro();
              pushToast("Recording EVERY key, pause & paste — switch to any terminal tab", "info");
            }
          }}
          className={`w-full flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition ${
            recordingMacro
              ? "bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse"
              : "bg-red-600/15 text-red-400 border border-red-500/30 hover:bg-red-600/25"
          }`}
        >
          {recordingMacro ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" /> Stop Recording ({recordedSteps.length})
            </>
          ) : (
            <>
              <Circle className="w-3.5 h-3.5 text-red-500 fill-red-500" /> Record Live Session (Exact)
            </>
          )}
        </button>

        {recordingMacro && (
          <div className="bg-rose-950/30 border border-rose-500/30 rounded-lg p-2.5 text-[11px] space-y-2">
            <div className="text-rose-200 font-medium">
              Observing keys, special keys, pastes & pauses live. Quick-insert mid-recording:
            </div>
            <div className="flex flex-wrap gap-1">
              <button
                onClick={() => appendRecordedStep(createDefaultStep("clear_buffer"))}
                className="px-2 py-0.5 rounded bg-vault-panel border border-vault-border hover:bg-vault-surface"
              >
                + Clear Buf
              </button>
              <button
                onClick={() => appendRecordedStep(createDefaultStep("wait_for_text"))}
                className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
              >
                + Expect
              </button>
              <button
                onClick={() => appendRecordedStep({ kind: "wait_ms", value: "1000", masked: false })}
                className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30"
              >
                + Wait 1s
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          {macros.map((m) => {
            const isPinned = macroButtons.some((b) => b.macroId === m.id);
            const isRunningThis = macroRunState?.macroId === m.id && macroRunState.running;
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
                    {isRunningThis ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          stopMacro();
                        }}
                        title="Stop macro"
                        className="p-1 rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                      </button>
                    ) : (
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
                    )}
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
              No macros yet. Record a live workflow or build one on the right.
            </p>
          )}
        </div>
      </div>

      {/* Right Workspace: Dynamic Step Builder & Playback Bar */}
      <div className="lg:col-span-2 p-5 overflow-auto space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="text-sm font-semibold">Dynamic Macro Builder</h2>
            <p className="text-[11px] text-slate-400">
              Exact input mode: <span className="text-sky-400 font-mono">Send Text</span> never adds Enter unless you enable{" "}
              <span className="font-mono">+Enter</span> or add a <span className="font-mono">Key: Enter</span> step. Variables:{" "}
              <span className="font-mono text-slate-300">{"{{user}} {{host}} {{date}} {{time}}"}</span>
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs flex-wrap">
            <select
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="bg-vault-panel border border-vault-border rounded px-2 py-1"
              title="Playback speed"
            >
              <option value={0.25}>0.25×</option>
              <option value={0.5}>0.5×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
              <option value={4}>4×</option>
            </select>
            <label className="flex items-center gap-1 bg-vault-panel border border-vault-border rounded px-2 py-1" title="Loop count (0 = repeat forever until Stop)">
              <RotateCcw className="w-3 h-3 text-slate-400" />
              <input
                type="number"
                min={0}
                max={999}
                value={loops}
                onChange={(e) => setLoops(Math.max(0, Number(e.target.value)))}
                className="w-11 bg-transparent text-center outline-none"
              />
              <span className="text-[10px] text-slate-400">{loops === 0 ? "∞" : "×"}</span>
            </label>
            {macroRunState?.running ? (
              <>
                <button
                  onClick={togglePauseMacro}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold"
                >
                  <Pause className="w-3.5 h-3.5" /> {macroRunState.paused ? "Resume" : "Pause"}
                </button>
                <button
                  onClick={stopMacro}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold"
                >
                  <Square className="w-3.5 h-3.5 fill-current" /> Stop
                </button>
              </>
            ) : (
              <button
                onClick={runCurrentDraft}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                <Play className="w-3.5 h-3.5" /> Test Run
              </button>
            )}
            <button
              onClick={() => void saveMacro()}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold"
            >
              <Save className="w-3.5 h-3.5" /> Save
            </button>
          </div>
        </div>

        {/* Live Running Banner */}
        {macroRunState?.running && (
          <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-lg px-3 py-2 flex items-center justify-between text-xs text-emerald-200">
            <span>
              <strong>{macroRunState.macroName}</strong> — Loop{" "}
              {macroRunState.currentLoop}/{macroRunState.totalLoops === 0 ? "∞" : macroRunState.totalLoops} • Step{" "}
              {macroRunState.currentStep}/{macroRunState.totalSteps} ({macroRunState.statusText})
              {macroRunState.paused && " • PAUSED"}
            </span>
          </div>
        )}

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

        {/* Quick-Insert Dynamic Step Palette */}
        <div className="bg-vault-panel border border-vault-border rounded-xl p-3 space-y-2">
          <div className="text-[11px] text-slate-400 font-medium">Add Step:</div>
          <div className="flex flex-wrap gap-1.5">
            {STEP_PALETTE.map((item) => (
              <button
                key={item.kind}
                onClick={() => setSteps((prev) => [...prev, createDefaultStep(item.kind)])}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium hover:brightness-125 transition ${item.badge}`}
              >
                <Plus className="w-3 h-3" /> {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Steps List */}
        <div className="space-y-2">
          {steps.map((step, i) => {
            const isCurrent =
              macroRunState?.running &&
              macroRunState.currentStep === i + 1;
            return (
              <div
                key={i}
                className={`bg-vault-panel border rounded-xl p-2.5 text-xs space-y-2 transition ${
                  isCurrent ? "border-emerald-400 ring-1 ring-emerald-400/50" : "border-vault-border"
                }`}
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-slate-400 font-mono text-[11px] w-7 text-center font-bold">
                    #{i + 1}
                  </span>
                  <select
                    value={step.kind}
                    onChange={(e) => {
                      const nextKind = e.target.value as MacroStepKind;
                      const def = createDefaultStep(nextKind);
                      updateStep(i, { ...def, value: step.value || def.value });
                    }}
                    className="bg-vault-bg border border-vault-border rounded px-2 py-1 outline-none font-medium"
                  >
                    {STEP_PALETTE.map((p) => (
                      <option key={p.kind} value={p.kind}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-slate-400 truncate flex-1 font-mono">
                    {describeStep(step)}
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      onClick={() => moveStep(i, -1)}
                      disabled={i === 0}
                      title="Move up"
                      className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => moveStep(i, 1)}
                      disabled={i === steps.length - 1}
                      title="Move down"
                      className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => duplicateStep(i)}
                      title="Duplicate step"
                      className="p-1 text-slate-400 hover:text-sky-300"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setSteps((prev) => prev.filter((_, idx) => idx !== i))}
                      title="Delete step"
                      className="p-1 text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Kind-specific exact controls */}
                {step.kind === "send" && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      type={step.masked ? "password" : "text"}
                      value={step.value}
                      onChange={(e) => updateStep(i, { value: e.target.value })}
                      placeholder="Exact text to type (no auto-Enter unless checked)"
                      className="flex-1 min-w-[180px] bg-vault-bg border border-vault-border rounded px-2.5 py-1.5 font-mono outline-none"
                    />
                    <label className="flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer px-2 py-1 rounded bg-vault-bg border border-vault-border">
                      <input
                        type="checkbox"
                        checked={step.append_enter === true}
                        onChange={(e) => updateStep(i, { append_enter: e.target.checked })}
                      />
                      + Enter
                    </label>
                    <label className="flex items-center gap-1 text-[11px] text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={step.masked}
                        onChange={(e) => updateStep(i, { masked: e.target.checked })}
                      />
                      Mask
                    </label>
                  </div>
                )}

                {step.kind === "key" && (
                  <div className="flex items-center gap-2">
                    <select
                      value={step.value}
                      onChange={(e) => updateStep(i, { value: e.target.value })}
                      className="bg-vault-bg border border-vault-border rounded px-2.5 py-1.5 font-mono outline-none flex-1"
                    >
                      {SPECIAL_KEYS.map((k) => (
                        <option key={k.value} value={k.value}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {step.kind === "hold" && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <select
                      value={step.value}
                      onChange={(e) => updateStep(i, { value: e.target.value })}
                      className="bg-vault-bg border border-vault-border rounded px-2 py-1.5 font-mono outline-none"
                    >
                      {SPECIAL_KEYS.map((k) => (
                        <option key={k.value} value={k.value}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1 text-[11px] text-slate-400">
                      Duration (ms):
                      <input
                        type="number"
                        min={50}
                        step={100}
                        value={step.duration_ms ?? 1500}
                        onChange={(e) => updateStep(i, { duration_ms: Number(e.target.value) })}
                        className="w-20 bg-vault-bg border border-vault-border rounded px-2 py-1 font-mono"
                      />
                    </label>
                    <label className="flex items-center gap-1 text-[11px] text-slate-400">
                      Every (ms):
                      <input
                        type="number"
                        min={25}
                        step={25}
                        value={step.interval_ms ?? 100}
                        onChange={(e) => updateStep(i, { interval_ms: Number(e.target.value) })}
                        className="w-16 bg-vault-bg border border-vault-border rounded px-2 py-1 font-mono"
                      />
                    </label>
                  </div>
                )}

                {step.kind === "wait_ms" && (
                  <label className="flex items-center gap-2 text-[11px] text-slate-400">
                    Milliseconds:
                    <input
                      type="number"
                      min={10}
                      step={50}
                      value={step.value}
                      onChange={(e) => updateStep(i, { value: e.target.value })}
                      className="w-28 bg-vault-bg border border-vault-border rounded px-2.5 py-1.5 font-mono text-slate-100"
                    />
                  </label>
                )}

                {step.kind === "wait_random" && (
                  <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-400">
                    <label className="flex items-center gap-1">
                      Min (ms):
                      <input
                        type="number"
                        min={10}
                        value={step.min_ms ?? 300}
                        onChange={(e) => updateStep(i, { min_ms: Number(e.target.value) })}
                        className="w-20 bg-vault-bg border border-vault-border rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </label>
                    <label className="flex items-center gap-1">
                      Max (ms):
                      <input
                        type="number"
                        min={10}
                        value={step.max_ms ?? 1200}
                        onChange={(e) => updateStep(i, { max_ms: Number(e.target.value) })}
                        className="w-20 bg-vault-bg border border-vault-border rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </label>
                  </div>
                )}

                {step.kind === "wait_for_text" && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      value={step.value}
                      onChange={(e) => updateStep(i, { value: e.target.value })}
                      placeholder="Text to expect (e.g. Password:, #, yes/no)"
                      className="flex-1 min-w-[160px] bg-vault-bg border border-vault-border rounded px-2.5 py-1.5 font-mono outline-none"
                    />
                    <input
                      type="number"
                      min={200}
                      step={500}
                      value={step.timeout_ms ?? 15000}
                      onChange={(e) => updateStep(i, { timeout_ms: Number(e.target.value) })}
                      title="Timeout (ms)"
                      className="w-24 bg-vault-bg border border-vault-border rounded px-2 py-1.5 font-mono"
                    />
                    <select
                      value={step.on_timeout ?? "stop"}
                      onChange={(e) => updateStep(i, { on_timeout: e.target.value })}
                      title="On timeout"
                      className="bg-vault-bg border border-vault-border rounded px-2 py-1.5"
                    >
                      <option value="stop">On timeout: Stop</option>
                      <option value="continue">On timeout: Continue</option>
                      <option value="retry">On timeout: Retry</option>
                      <option value="goto">On timeout: Jump #</option>
                      <option value="rerun">On timeout: Rerun Start</option>
                    </select>
                    {(step.on_timeout === "goto") && (
                      <input
                        type="number"
                        min={1}
                        max={steps.length}
                        value={step.target_step ?? 1}
                        onChange={(e) => updateStep(i, { target_step: Number(e.target.value) })}
                        title="Target step #"
                        className="w-16 bg-vault-bg border border-vault-border rounded px-2 py-1.5 font-mono"
                      />
                    )}
                    {(step.on_timeout === "retry") && (
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={step.repeat_count ?? 2}
                        onChange={(e) => updateStep(i, { repeat_count: Number(e.target.value) })}
                        title="Max retries"
                        className="w-14 bg-vault-bg border border-vault-border rounded px-2 py-1.5 font-mono"
                      />
                    )}
                  </div>
                )}

                {step.kind === "expect_branch" && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <input
                        value={step.value}
                        onChange={(e) => updateStep(i, { value: e.target.value })}
                        placeholder="If terminal outputs..."
                        className="flex-1 min-w-[150px] bg-vault-bg border border-vault-border rounded px-2.5 py-1.5 font-mono outline-none"
                      />
                      <input
                        type="number"
                        min={200}
                        step={500}
                        value={step.timeout_ms ?? 8000}
                        onChange={(e) => updateStep(i, { timeout_ms: Number(e.target.value) })}
                        title="Timeout (ms)"
                        className="w-24 bg-vault-bg border border-vault-border rounded px-2 py-1.5 font-mono"
                      />
                    </div>
                    <div className="flex items-center gap-2 flex-wrap text-[11px]">
                      <span className="text-emerald-400 font-semibold">THEN:</span>
                      <select
                        value={step.on_match ?? "continue"}
                        onChange={(e) => updateStep(i, { on_match: e.target.value })}
                        className="bg-vault-bg border border-vault-border rounded px-2 py-1"
                      >
                        <option value="continue">Continue</option>
                        <option value="send">Send Text</option>
                        <option value="goto">Jump to Step #</option>
                        <option value="rerun">Rerun Start</option>
                        <option value="stop">Stop</option>
                      </select>
                      {step.on_match === "goto" && (
                        <input
                          type="number"
                          min={1}
                          value={step.target_step ?? 1}
                          onChange={(e) => updateStep(i, { target_step: Number(e.target.value) })}
                          className="w-14 bg-vault-bg border border-vault-border rounded px-2 py-1 font-mono"
                        />
                      )}
                      <span className="text-rose-400 font-semibold ml-1">ELSE:</span>
                      <select
                        value={step.on_timeout ?? "goto"}
                        onChange={(e) => updateStep(i, { on_timeout: e.target.value })}
                        className="bg-vault-bg border border-vault-border rounded px-2 py-1"
                      >
                        <option value="continue">Continue</option>
                        <option value="send">Send Text</option>
                        <option value="goto">Jump to Step #</option>
                        <option value="rerun">Rerun Start</option>
                        <option value="stop">Stop</option>
                      </select>
                      {step.on_timeout === "goto" && (
                        <input
                          type="number"
                          min={1}
                          value={step.else_step ?? 1}
                          onChange={(e) => updateStep(i, { else_step: Number(e.target.value) })}
                          className="w-14 bg-vault-bg border border-vault-border rounded px-2 py-1 font-mono"
                        />
                      )}
                    </div>
                    {(step.on_match === "send" || step.on_timeout === "send") && (
                      <input
                        value={step.branch_value ?? ""}
                        onChange={(e) => updateStep(i, { branch_value: e.target.value })}
                        placeholder="Text to send for selected branch"
                        className="w-full bg-vault-bg border border-vault-border rounded px-2.5 py-1 font-mono outline-none"
                      />
                    )}
                  </div>
                )}

                {step.kind === "rerun" && (
                  <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-400">
                    <label className="flex items-center gap-1">
                      Jump to #:
                      <input
                        type="number"
                        min={1}
                        max={steps.length}
                        value={step.target_step ?? 1}
                        onChange={(e) => updateStep(i, { target_step: Number(e.target.value) })}
                        className="w-14 bg-vault-bg border border-vault-border rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </label>
                    <label className="flex items-center gap-1">
                      Repeats (0 = ∞):
                      <input
                        type="number"
                        min={0}
                        max={999}
                        value={step.repeat_count ?? 2}
                        onChange={(e) => updateStep(i, { repeat_count: Number(e.target.value) })}
                        className="w-16 bg-vault-bg border border-vault-border rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </label>
                    <label className="flex items-center gap-1">
                      Delay (ms):
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={step.value}
                        onChange={(e) => updateStep(i, { value: e.target.value })}
                        className="w-20 bg-vault-bg border border-vault-border rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </label>
                  </div>
                )}

                {(step.kind === "prompt_input" || step.kind === "set_var") && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      value={step.var_name ?? ""}
                      onChange={(e) => updateStep(i, { var_name: e.target.value })}
                      placeholder="var name"
                      className="w-32 bg-vault-bg border border-vault-border rounded px-2.5 py-1.5 font-mono outline-none"
                    />
                    <input
                      type={step.masked ? "password" : "text"}
                      value={step.value}
                      onChange={(e) => updateStep(i, { value: e.target.value })}
                      placeholder={step.kind === "prompt_input" ? "Prompt message shown to user" : "Value"}
                      className="flex-1 min-w-[160px] bg-vault-bg border border-vault-border rounded px-2.5 py-1.5 font-mono outline-none"
                    />
                    <label className="flex items-center gap-1 text-[11px] text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={step.masked}
                        onChange={(e) => updateStep(i, { masked: e.target.checked })}
                      />
                      Mask
                    </label>
                  </div>
                )}

                {step.kind === "comment" && (
                  <input
                    value={step.value}
                    onChange={(e) => updateStep(i, { value: e.target.value })}
                    placeholder="Comment / section label"
                    className="w-full bg-vault-bg border border-vault-border rounded px-2.5 py-1.5 outline-none text-slate-300"
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* Custom Trigger Button Config */}
        {editingId && (
          <div className="bg-vault-panel border border-vault-border rounded-xl p-3.5 text-xs space-y-2.5">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Pin className="w-3.5 h-3.5 text-red-400" /> Custom Quick-Trigger Button
            </div>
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
      </div>
    </div>
  );
}
