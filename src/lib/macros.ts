import type { MacroStep } from "./types";

export const SPECIAL_KEYS: { label: string; value: string; bytes: string }[] = [
  { label: "Enter", value: "Enter", bytes: "\r" },
  { label: "Tab", value: "Tab", bytes: "\t" },
  { label: "Shift+Tab", value: "Shift+Tab", bytes: "\x1b[Z" },
  { label: "Space", value: "Space", bytes: " " },
  { label: "Backspace", value: "Backspace", bytes: "\x7f" },
  { label: "Delete", value: "Delete", bytes: "\x1b[3~" },
  { label: "Esc", value: "Esc", bytes: "\x1b" },
  { label: "Up Arrow", value: "Up", bytes: "\x1b[A" },
  { label: "Down Arrow", value: "Down", bytes: "\x1b[B" },
  { label: "Right Arrow", value: "Right", bytes: "\x1b[C" },
  { label: "Left Arrow", value: "Left", bytes: "\x1b[D" },
  { label: "Home", value: "Home", bytes: "\x1b[H" },
  { label: "End", value: "End", bytes: "\x1b[F" },
  { label: "Page Up", value: "PgUp", bytes: "\x1b[5~" },
  { label: "Page Down", value: "PgDn", bytes: "\x1b[6~" },
  { label: "Ctrl+C (Interrupt)", value: "Ctrl+C", bytes: "\x03" },
  { label: "Ctrl+D (EOF / Logout)", value: "Ctrl+D", bytes: "\x04" },
  { label: "Ctrl+Z (Suspend)", value: "Ctrl+Z", bytes: "\x1a" },
  { label: "Ctrl+L (Clear)", value: "Ctrl+L", bytes: "\x0c" },
  { label: "Ctrl+A (Line Start)", value: "Ctrl+A", bytes: "\x01" },
  { label: "Ctrl+E (Line End)", value: "Ctrl+E", bytes: "\x05" },
  { label: "Ctrl+U (Kill Line)", value: "Ctrl+U", bytes: "\x15" },
  { label: "Ctrl+W (Kill Word)", value: "Ctrl+W", bytes: "\x17" },
  { label: "Ctrl+K (Kill Right)", value: "Ctrl+K", bytes: "\x0b" },
  { label: "Ctrl+R (Reverse Search)", value: "Ctrl+R", bytes: "\x12" },
  { label: "Ctrl+]", value: "Ctrl+]", bytes: "\x1d" },
  { label: "F1", value: "F1", bytes: "\x1bOP" },
  { label: "F2", value: "F2", bytes: "\x1bOQ" },
  { label: "F3", value: "F3", bytes: "\x1bOR" },
  { label: "F4", value: "F4", bytes: "\x1bOS" },
  { label: "F5", value: "F5", bytes: "\x1b[15~" },
  { label: "F6", value: "F6", bytes: "\x1b[17~" },
  { label: "F7", value: "F7", bytes: "\x1b[18~" },
  { label: "F8", value: "F8", bytes: "\x1b[19~" },
  { label: "F9", value: "F9", bytes: "\x1b[20~" },
  { label: "F10", value: "F10", bytes: "\x1b[21~" },
  { label: "F11", value: "F11", bytes: "\x1b[23~" },
  { label: "F12", value: "F12", bytes: "\x1b[24~" },
];

const KEY_TO_BYTES = new Map<string, string>(
  SPECIAL_KEYS.map((k) => [k.value.toLowerCase(), k.bytes])
);

const BYTES_TO_KEY = new Map<string, string>(
  SPECIAL_KEYS.map((k) => [k.bytes, k.value])
);

// Application-cursor arrow/home/end aliases emitted by xterm in some SSH modes
BYTES_TO_KEY.set("\x1bOA", "Up");
BYTES_TO_KEY.set("\x1bOB", "Down");
BYTES_TO_KEY.set("\x1bOC", "Right");
BYTES_TO_KEY.set("\x1bOD", "Left");
BYTES_TO_KEY.set("\x1bOH", "Home");
BYTES_TO_KEY.set("\x1bOF", "End");
BYTES_TO_KEY.set("\x1b[1~", "Home");
BYTES_TO_KEY.set("\x1b[4~", "End");
BYTES_TO_KEY.set("\n", "Enter");
BYTES_TO_KEY.set("\b", "Backspace");

export function resolveKeyBytes(name: string): string {
  const exact = KEY_TO_BYTES.get(name.trim().toLowerCase());
  if (exact !== undefined) return exact;
  // Support Ctrl+<letter> dynamically
  const m = /^ctrl\+([a-z])$/i.exec(name.trim());
  if (m) {
    return String.fromCharCode(m[1].toUpperCase().charCodeAt(0) - 64);
  }
  return name;
}

export function identifySpecialKey(data: string): string | null {
  const direct = BYTES_TO_KEY.get(data);
  if (direct) return direct;
  if (data.length === 1) {
    const code = data.charCodeAt(0);
    if (code >= 1 && code <= 26) {
      return `Ctrl+${String.fromCharCode(code + 64)}`;
    }
  }
  return null;
}

export function interpolateMacroVars(
  input: string,
  vars: Record<string, string>
): string {
  const now = new Date();
  const builtins: Record<string, string> = {
    date: now.toISOString().slice(0, 10),
    time: now.toTimeString().slice(0, 8),
    timestamp: now.toISOString(),
  };
  return input.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (match, key) => {
    const k = String(key);
    if (Object.prototype.hasOwnProperty.call(vars, k)) return vars[k];
    if (Object.prototype.hasOwnProperty.call(builtins, k)) return builtins[k];
    return match;
  });
}

export function createDefaultStep(kind: MacroStep["kind"]): MacroStep {
  switch (kind) {
    case "send":
      return { kind: "send", value: "", masked: false, append_enter: false };
    case "key":
      return { kind: "key", value: "Enter", masked: false };
    case "hold":
      return {
        kind: "hold",
        value: "Down",
        masked: false,
        duration_ms: 1500,
        interval_ms: 100,
      };
    case "wait_ms":
      return { kind: "wait_ms", value: "500", masked: false };
    case "wait_random":
      return {
        kind: "wait_random",
        value: "",
        masked: false,
        min_ms: 300,
        max_ms: 1200,
      };
    case "wait_for_text":
      return {
        kind: "wait_for_text",
        value: "",
        masked: false,
        timeout_ms: 15000,
        on_timeout: "stop",
        target_step: 1,
      };
    case "expect_branch":
      return {
        kind: "expect_branch",
        value: "",
        masked: false,
        timeout_ms: 8000,
        on_match: "continue",
        on_timeout: "goto",
        target_step: 1,
        else_step: 1,
        branch_value: "",
      };
    case "rerun":
      return {
        kind: "rerun",
        value: "500",
        masked: false,
        target_step: 1,
        repeat_count: 2,
      };
    case "prompt_input":
      return {
        kind: "prompt_input",
        value: "Enter value",
        masked: false,
        var_name: "input",
      };
    case "set_var":
      return {
        kind: "set_var",
        value: "",
        masked: false,
        var_name: "target",
      };
    case "clear_buffer":
      return { kind: "clear_buffer", value: "", masked: false };
    case "comment":
      return { kind: "comment", value: "", masked: false };
  }
}

export function describeStep(step: MacroStep): string {
  switch (step.kind) {
    case "send":
      return `${step.masked ? "••••" : JSON.stringify(step.value)}${step.append_enter ? " + Enter" : ""}`;
    case "key":
      return `[${step.value}]`;
    case "hold":
      return `Hold [${step.value}] for ${step.duration_ms ?? 1000}ms (every ${step.interval_ms ?? 100}ms)`;
    case "wait_ms":
      return `Wait ${step.value || 0}ms`;
    case "wait_random":
      return `Wait ${step.min_ms ?? 300}–${step.max_ms ?? 1200}ms`;
    case "wait_for_text":
      return `Expect "${step.value}" (${step.timeout_ms ?? 15000}ms → ${step.on_timeout ?? "stop"})`;
    case "expect_branch":
      return `If "${step.value}" → ${step.on_match ?? "continue"} else ${step.on_timeout ?? "stop"}`;
    case "rerun":
      return `Jump to #${step.target_step ?? 1} (${(step.repeat_count ?? 1) === 0 ? "∞" : `${step.repeat_count ?? 1}×`})`;
    case "prompt_input":
      return `Prompt {{${step.var_name ?? "input"}}}`;
    case "set_var":
      return `Set {{${step.var_name ?? "var"}}} = ${step.masked ? "••••" : step.value}`;
    case "clear_buffer":
      return "Clear expect buffer";
    case "comment":
      return step.value || "Note";
  }
}
