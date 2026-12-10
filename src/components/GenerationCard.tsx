import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Download, RefreshCw, Shuffle, Send, X, Copy } from "lucide-react";
import type { GenCardState } from "../../shared/types";
import { TextShimmerWave } from "./ui/text-shimmer-wave";
import { ipc } from "@/lib/ipc";
import { mediaUrl, toFa } from "@/lib/utils";
import { useApp } from "@/store/app";

// Dot-matrix canvas (ChatGPT-style): brightness follows real progress; a soft wave runs through the grid.
function DotGrid({ progress }: { progress: number }) {
  const ref = useRef<HTMLCanvasElement>(null); const p = useRef(progress); p.current = progress;
  useEffect(() => {
    const c = ref.current!; const ctx = c.getContext("2d")!; let raf = 0; const dpr = window.devicePixelRatio || 1;
    const fit = () => { c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr; }; fit(); const ro = new ResizeObserver(fit); ro.observe(c);
    const draw = (t: number) => {
      const W = c.width, H = c.height, gap = 14 * dpr, cols = Math.floor(W / gap), rows = Math.floor(H / gap); ctx.clearRect(0, 0, W, H);
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const fill = (y / rows) < p.current / 100 ? 1 : 0.25; const wave = 0.5 + 0.5 * Math.sin(t / 420 + x * 0.35 + y * 0.28);
        const a = Math.min(1, 0.12 + fill * (0.25 + 0.6 * wave)); ctx.fillStyle = `hsla(${250 + (x / cols) * 20}, 90%, ${60 + wave * 15}%, ${a})`; ctx.beginPath(); ctx.arc(x * gap + gap / 2, y * gap + gap / 2, (1.2 + wave * 0.9) * dpr, 0, 6.3); ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw); return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" />;
}
export default function GenerationCard({ g, onAgain, onVariation }: { g: GenCardState; onAgain?: () => void; onVariation?: () => void }) {
  const { t, i18n } = useTranslation(); const go = useApp((s) => s.go); const aspect = g.aspect.replace(":", "/"); const num = (n: number) => (i18n.language === "fa" ? toFa(n) : n);
  const label = g.label === "Sketching it out..." ? t("gen.sketching") : g.label === "Preparing..." ? t("gen.preparing") : g.label === "Rendering..." ? t("gen.rendering") : g.label;
  return (
    <div className="my-3 w-full max-w-sm">
      {g.status === "running" && <TextShimmerWave className="mb-2 text-sm [--base-color:#7c7c7c] [--base-gradient-color:#fff]" duration={1.2}>{label}</TextShimmerWave>}
      <div className="relative overflow-hidden rounded-2xl border border-line bg-black" style={{ aspectRatio: aspect }}>
        {g.status === "running" && <><DotGrid progress={g.progress} />
          <div className="absolute bottom-3 end-3 rounded-full bg-white/10 px-3 py-1 text-sm text-white backdrop-blur" dir="ltr">{g.estimated ? "~" : ""}{num(g.progress)}%</div>
          <button onClick={() => ipc("studio:cancel", g.id)} className="absolute start-3 top-3 rounded-full bg-white/10 p-1.5 text-white hover:bg-white/20" title={t("cancel")}><X size={14} /></button></>}
        {g.status === "done" && g.outputPath && (g.kind === "video" ? <video src={mediaUrl(g.outputPath)} controls className="h-full w-full object-cover" /> : <img src={mediaUrl(g.outputPath)} className="blur-in h-full w-full object-cover" />)}
        {(g.status === "error" || g.status === "canceled") && <div className="flex h-full items-center justify-center p-4 text-center text-sm text-white/70" dir="auto">{g.status === "canceled" ? t("gen.canceled") : g.error}</div>}
      </div>
      {g.status === "done" && g.outputPath && <div className="mt-2 flex flex-wrap gap-1.5">
        <button className="btn-outline !py-1 text-xs" onClick={() => ipc("files:saveAs", g.outputPath)}><Download size={13} />{t("gen.save")}</button>
        <button className="btn-outline !py-1 text-xs" onClick={() => ipc("files:reveal", g.outputPath)}><Copy size={13} /></button>
        {onAgain && <button className="btn-outline !py-1 text-xs" onClick={onAgain}><RefreshCw size={13} />{t("gen.again")}</button>}
        {onVariation && <button className="btn-outline !py-1 text-xs" onClick={onVariation}><Shuffle size={13} />{t("gen.variation")}</button>}
        <button className="btn-outline !py-1 text-xs" onClick={() => go("agents")}><Send size={13} />{t("gen.sendAgent")}</button></div>}
    </div>);
}
