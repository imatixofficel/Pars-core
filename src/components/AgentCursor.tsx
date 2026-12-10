import { useEffect, useRef, useState } from "react";
import { on } from "@/lib/ipc";

// Full-screen, click-through overlay. It draws the visible "Pars AI" mouse the agent is driving.
// Positions come from the main process (the same points the real mouse is moved through).
export default function AgentCursor() {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null); const [typing, setTyping] = useState(false); const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]); const id = useRef(0); const idle = useRef<any>();
  useEffect(() => {
    document.documentElement.style.background = "transparent"; document.body.style.background = "transparent";
    return on("cursor:pos", (p) => {
      if (p.hide) { setPos(null); return; }
      setPos({ x: p.x, y: p.y }); if (typeof p.typing === "boolean") setTyping(p.typing);
      if (p.click) { const k = ++id.current; setRipples((r) => [...r, { id: k, x: p.x, y: p.y }]); setTimeout(() => setRipples((r) => r.filter((q) => q.id !== k)), 700); }
      clearTimeout(idle.current); idle.current = setTimeout(() => setTyping(false), 4000);
    });
  }, []);
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden">
      {ripples.map((r) => <span key={r.id} className="absolute rounded-full border-2 border-[#956afa]" style={{ left: r.x - 4, top: r.y - 4, width: 8, height: 8, animation: "agent-ripple .7s ease-out forwards" }} />)}
      {pos && <div className="absolute will-change-transform" style={{ transform: `translate(${pos.x}px, ${pos.y}px)`, transition: "transform 30ms linear" }}>
        <svg width="26" height="26" viewBox="0 0 24 24" style={{ filter: "drop-shadow(0 2px 6px rgba(149,106,250,.7))" }}><path d="M3 2l7.5 19 2.6-7.9L21 10.5z" fill="#956afa" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg>
        <div className="absolute start-5 top-5 whitespace-nowrap rounded-full bg-[#956afa] px-2 py-0.5 text-[11px] font-medium text-white shadow-lg" style={{ fontFamily: "Inter, Vazirmatn, sans-serif" }}>Pars AI{typing ? " ⌨" : ""}</div></div>}
      <style>{"@keyframes agent-ripple{from{transform:scale(1);opacity:.9}to{transform:scale(7);opacity:0}}"}</style>
    </div>);
}
