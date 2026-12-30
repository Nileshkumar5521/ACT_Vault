export type ThemeId =
  | "midnight-ocean"
  | "carbon-indigo"
  | "forest-ops"
  | "amber-graphite"
  | "clean-light";

export interface ThemeDef {
  id: ThemeId;
  name: string;
  swatch: string;
  isLight: boolean;
  vars: Record<string, string>;
  term: {
    background: string;
    foreground: string;
    cursor: string;
    selectionBackground: string;
  };
}

export const THEMES: ThemeDef[] = [
  {
    id: "midnight-ocean",
    name: "Midnight Ocean",
    swatch: "#38bdf8",
    isLight: false,
    vars: {
      "--v-bg": "#0b1120",
      "--v-panel": "#111a2e",
      "--v-surface": "#1a2640",
      "--v-border": "#2a3c5f",
      "--v-accent": "#38bdf8",
      "--v-text": "#f1f5f9",
      "--v-muted": "#94a3b8",
      "--v-canvas": "#080d18",
      "--v-grid": "#18243a",
    },
    term: {
      background: "#0b1120",
      foreground: "#f1f5f9",
      cursor: "#38bdf8",
      selectionBackground: "rgba(56,189,248,0.3)",
    },
  },
  {
    id: "carbon-indigo",
    name: "Carbon Indigo",
    swatch: "#818cf8",
    isLight: false,
    vars: {
      "--v-bg": "#10121a",
      "--v-panel": "#181b26",
      "--v-surface": "#222638",
      "--v-border": "#333952",
      "--v-accent": "#818cf8",
      "--v-text": "#f4f4f5",
      "--v-muted": "#a1a1aa",
      "--v-canvas": "#0c0e14",
      "--v-grid": "#202536",
    },
    term: {
      background: "#10121a",
      foreground: "#f4f4f5",
      cursor: "#818cf8",
      selectionBackground: "rgba(129,140,248,0.32)",
    },
  },
  {
    id: "forest-ops",
    name: "Forest Ops",
    swatch: "#34d399",
    isLight: false,
    vars: {
      "--v-bg": "#0a1412",
      "--v-panel": "#10201c",
      "--v-surface": "#173029",
      "--v-border": "#254a40",
      "--v-accent": "#34d399",
      "--v-text": "#ecfdf5",
      "--v-muted": "#86b5a5",
      "--v-canvas": "#070e0d",
      "--v-grid": "#183029",
    },
    term: {
      background: "#0a1412",
      foreground: "#ecfdf5",
      cursor: "#34d399",
      selectionBackground: "rgba(52,211,153,0.28)",
    },
  },
  {
    id: "amber-graphite",
    name: "Amber Graphite",
    swatch: "#f59e0b",
    isLight: false,
    vars: {
      "--v-bg": "#141416",
      "--v-panel": "#1d1e22",
      "--v-surface": "#272930",
      "--v-border": "#3b3e47",
      "--v-accent": "#f59e0b",
      "--v-text": "#f5f5f4",
      "--v-muted": "#a8a29e",
      "--v-canvas": "#0f0f11",
      "--v-grid": "#26282e",
    },
    term: {
      background: "#141416",
      foreground: "#f5f5f4",
      cursor: "#f59e0b",
      selectionBackground: "rgba(245,158,11,0.3)",
    },
  },
  {
    id: "clean-light",
    name: "Clean Daylight",
    swatch: "#f8fafc",
    isLight: true,
    vars: {
      "--v-bg": "#f1f5f9",
      "--v-panel": "#ffffff",
      "--v-surface": "#e2e8f0",
      "--v-border": "#cbd5e1",
      "--v-accent": "#0284c7",
      "--v-text": "#0f172a",
      "--v-muted": "#475569",
      "--v-canvas": "#e8edf5",
      "--v-grid": "#cbd5e1",
    },
    term: {
      background: "#0f172a",
      foreground: "#f8fafc",
      cursor: "#38bdf8",
      selectionBackground: "rgba(56,189,248,0.35)",
    },
  },
];

export function getTheme(id: string): ThemeDef {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

export function applyThemeToDom(id: string): ThemeId {
  const def = getTheme(id);
  const root = document.documentElement;
  for (const [k, v] of Object.entries(def.vars)) {
    root.style.setProperty(k, v);
  }
  root.setAttribute("data-theme", def.id);
  if (def.isLight) {
    root.classList.remove("dark");
    root.classList.add("light");
  } else {
    root.classList.add("dark");
    root.classList.remove("light");
  }
  return def.id;
}
