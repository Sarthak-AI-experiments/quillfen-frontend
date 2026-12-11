import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      // Semantic colours: one class, both themes. A sweep replaces bg-white
      // with bg-surface once and the page is dark-correct by construction.
      colors: {
        surface: "rgb(var(--color-surface) / <alpha-value>)",
        "surface-2": "rgb(var(--color-surface-2) / <alpha-value>)",
        ink: "rgb(var(--color-text) / <alpha-value>)",
        "ink-2": "rgb(var(--color-text-muted) / <alpha-value>)",
        "ink-3": "rgb(var(--color-text-faint) / <alpha-value>)",
        line: "rgb(var(--color-border) / <alpha-value>)",
      },
      // Bare `border` / `border-r` / `border-b` (Preflight's default colour)
      // follow the token too — the sidebar and header dividers were a bright
      // gray-200 line on dark.
      borderColor: {
        DEFAULT: "rgb(var(--color-border) / <alpha-value>)",
      },
    },
  },
  plugins: [],
} satisfies Config;
