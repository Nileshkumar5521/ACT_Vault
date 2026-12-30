/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        vault: {
          bg: "var(--v-bg)",
          panel: "var(--v-panel)",
          surface: "var(--v-surface)",
          border: "var(--v-border)",
          accent: "var(--v-accent)",
          accentHover: "#b91c1c",
        },
      },
      fontFamily: {
        mono: ['"Cascadia Code"', '"JetBrains Mono"', "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};
