/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Inter", "Vazirmatn", "system-ui", "sans-serif"], fa: ["Vazirmatn", "Inter", "sans-serif"] },
      colors: {
        bg: "hsl(var(--bg))", panel: "hsl(var(--panel))", card: "hsl(var(--card))", line: "hsl(var(--line))",
        fg: "hsl(var(--fg))", muted: "hsl(var(--muted))", accent: "hsl(var(--accent))", "accent-fg": "hsl(var(--accent-fg))",
        danger: "hsl(var(--danger))", ok: "hsl(var(--ok))",
      },
      borderRadius: { xl2: "1.25rem" },
      boxShadow: { soft: "0 1px 2px hsl(var(--shadow)/.06), 0 8px 24px hsl(var(--shadow)/.08)" },
    },
  },
  plugins: [require("tailwindcss-animate")],
};
