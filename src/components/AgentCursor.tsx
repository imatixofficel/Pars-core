import { useEffect, useRef, useState } from "react";
import { on } from "@/lib/ipc";

// Full-screen, click-through overlay. It draws the agents' blue "mouse" (one per agent) on the real screen.
// Positions come from the main process: desktop actions and the agents' browser windows (mirrored) both use it.
interface Cur { x: number; y: number; name: string; typing: boolean; seen: number; temp: boolean }
const hue = (n: string) => n.includes("سبز") ? ["#86efac", "#16a34a"] : n.includes("نارنجی") ? ["#fdba74", "#ea580c"] : ["#7dd3fc", "#2563eb"];
const REST: Record<string, Cur> = { main: { x: 90, y: 140, name: "PARS ai", typing: false, seen: 0, temp: false } };
export default function AgentCursor() {
  const [curs, setCurs] = useState<Record<string, Cur>>(REST); const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]); const rid = useRef(0);
  useEffect(() => {
    document.documentElement.style.background = "transparent"; document.body.style.background = "transparent";
    const off = on("cursor:pos", (p) => {
      if (p.hide) { setCurs(REST); return; }
      const key = p.id || "desktop";
      setCurs((c) => ({ ...c, [key]: { x: p.x, y: p.y, name: p.name || "PARS ai", typing: typeof p.typing === "boolean" ? p.typing : c[key]?.typing || false, seen: Date.now(), temp: !!p.id } }));
      if (p.click) { const k = ++rid.current; setRipples((r) => [...r, { id: k, x: p.x, y: p.y }]); setTimeout(() => setRipples((r) => r.filter((q) => q.id !== k)), 600); }
    });
    const gc = setInterval(() => setCurs((c) => { const n: Record<string, Cur> = {}; let ch = false; for (const [k, v] of Object.entries(c)) { if (v.temp && Date.now() - v.seen > 5000) ch = true; else n[k] = v.typing && Date.now() - v.seen > 3000 ? { ...v, typing: false } : v; } return ch ? n : c; }), 1000);
    return () => { off(); clearInterval(gc); };
  }, []);
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden">
      {ripples.map((r) => <span key={r.id} className="absolute rounded-full border-2 border-[#3b82f6] bg-[#3b82f6]/20" style={{ left: r.x - 6, top: r.y - 6, width: 12, height: 12, animation: "agent-ripple .6s ease-out forwards" }} />)}
      {Object.entries(curs).map(([k, c]) => (
        <div key={k} className="absolute will-change-transform" style={{ transform: `translate(${c.x}px, ${c.y}px)`, transition: "transform 40ms linear" }}>
          <svg width="30" height="30" viewBox="0 0 32 32" style={{ filter: "drop-shadow(0 3px 8px " + hue(c.name)[1] + ")" }}><defs><linearGradient id={"pg" + k} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={hue(c.name)[0]} /><stop offset="1" stopColor={hue(c.name)[1]} /></linearGradient></defs><path d="M4 3l8.6 24.5 3.6-10.2L26.5 13.7z" fill={`url(#pg${k})`} stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" /></svg>
          <div className="absolute start-6 top-5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-lg" style={{ background: "linear-gradient(135deg," + hue(c.name)[1] + "," + hue(c.name)[1] + ")", fontFamily: "Inter, Vazirmatn, sans-serif" }}>{c.name}{c.typing ? " ⌨" : ""}</div>
        </div>))}
      <style>{"@keyframes agent-ripple{from{transform:scale(1);opacity:.9}to{transform:scale(5);opacity:0}}"}</style>
    </div>);
}
