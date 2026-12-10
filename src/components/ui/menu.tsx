import { useEffect, useRef, type ReactNode } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

export function useOutside(onOut: () => void, active = true) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!active) return; const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOut(); }; const k = (e: KeyboardEvent) => e.key === "Escape" && onOut(); document.addEventListener("mousedown", h); document.addEventListener("keydown", k); return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); }; }, [active, onOut]);
  return ref;
}
export function Popover({ open, onClose, children, className }: { open: boolean; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useOutside(onClose, open); if (!open) return null;
  return <motion.div ref={ref} initial={{ opacity: 0, y: 6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.12 }} className={cn("absolute z-50 rounded-xl border border-line bg-panel shadow-soft", className)}>{children}</motion.div>;
}
export interface MenuItem { label: string; icon?: ReactNode; onClick?: () => void; danger?: boolean; sep?: boolean }
export function CtxMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useOutside(onClose); const w = 200; const left = Math.min(x, window.innerWidth - w - 8); const top = Math.min(y, window.innerHeight - items.length * 36 - 16);
  return <motion.div ref={ref} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.1 }} style={{ left, top, width: w }} className="fixed z-[70] rounded-xl border border-line bg-panel p-1 shadow-soft">
    {items.map((it, i) => it.sep ? <div key={i} className="my-1 border-t border-line" /> : <button key={i} onClick={() => { onClose(); it.onClick?.(); }} className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-sm hover:bg-fg/6", it.danger && "text-danger")}>{it.icon}{it.label}</button>)}
  </motion.div>;
}
export function Switch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <button role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-accent" : "bg-fg/20")}><span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all", checked ? "start-[1.125rem]" : "start-0.5")} /></button>;
}
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onMouseDown={onClose}><motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} onMouseDown={(e) => e.stopPropagation()} className={cn("max-h-[88vh] w-full overflow-auto rounded-xl2 border border-line bg-panel p-5 shadow-soft", wide ? "max-w-3xl" : "max-w-lg")}>{title && <h3 className="mb-4 text-lg font-semibold">{title}</h3>}{children}</motion.div></div>;
}
export const Seg = ({ value, onChange, options }: { value: string | number; onChange: (v: any) => void; options: { v: string | number; label: ReactNode }[] }) => (
  <div className="inline-flex rounded-lg border border-line bg-card p-0.5">{options.map((o) => <button key={o.v} onClick={() => onChange(o.v)} className={cn("rounded-md px-2.5 py-1 text-xs transition-colors", value === o.v ? "bg-accent text-accent-fg" : "text-muted hover:text-fg")}>{o.label}</button>)}</div>
);
