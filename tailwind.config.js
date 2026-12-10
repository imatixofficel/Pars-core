import animate from "tailwindcss-animate";

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Inter", "Vazirmatn", "system-ui", "sans-serif"], fa: ["Vazirmatn", "Inter", "sans-serif"] },
      colors: {
        bg: "hsl(var(--bg) / <alpha-value>)",
        panel: "hsl(var(--panel) / <alpha-value>)",
        card: "hsl(var(--card) / <alpha-value>)",
        line: "hsl(var(--line) / <alpha-value>)",
        fg: "hsl(var(--fg) / <alpha-value>)",
        muted: "hsl(var(--muted) / <alpha-value>)",
        accent: "hsl(var(--accent) / <alpha-value>)",
        "accent-fg": "hsl(var(--accent-fg) / <alpha-value>)",
        danger: "hsl(var(--danger) / <alpha-value>)",
        ok: "hsl(var(--ok) / <alpha-value>)",
      },
      opacity: {
        1: "0.01", 2: "0.02", 3: "0.03", 4: "0.04", 6: "0.06", 7: "0.07", 8: "0.08", 9: "0.09",
        12: "0.12", 14: "0.14", 16: "0.16", 18: "0.18",
      },
      borderRadius: { xl2: "1.25rem" },
      boxShadow: { soft: "0 1px 2px hsl(var(--shadow)/.06), 0 8px 24px hsl(var(--shadow)/.08)" },
    },
  },
  plugins: [animate],
};
