import { useState } from "react";
import { animate, motion } from "motion/react";
import { Languages, Check } from "lucide-react";
import { useApp, applyLang } from "@/store/app";
import { LANGS, dirOf } from "@/i18n";
import { Popover } from "./ui/menu";

export default function LanguageMenu() {
  const [open, setOpen] = useState(false); const lang = useApp((s) => s.settings.lang); const patch = useApp((s) => s.patch);
  const pick = async (code: any) => {
    setOpen(false); if (code === lang) return; const root = document.getElementById("app-root"); const out = dirOf(lang) === "rtl" ? 24 : -24;
    // old language slides/blurs out, then layout flips and the new one slides in from the mirrored side
    if (root) await animate(root, { opacity: 0, filter: "blur(8px)", x: out }, { duration: 0.18 }).finished;
    applyLang(code); await patch({ lang: code }); const inn = dirOf(code) === "rtl" ? -28 : 28;
    if (root) await animate(root, { opacity: [0, 1], filter: ["blur(8px)", "blur(0px)"], x: [inn, 0] }, { duration: 0.35, ease: "easeOut" }).finished;
  };
  return (
    <div className="fixed right-3 top-1.5 z-50">
      <motion.button whileTap={{ scale: 0.9 }} whileHover={{ rotate: 12 }} onClick={() => setOpen(!open)} className="btn-ghost h-8 w-8 !p-0" title="Language"><Languages size={18} /></motion.button>
      <Popover open={open} onClose={() => setOpen(false)} className="right-0 top-9 w-40 p-1">
        {LANGS.map((l, i) => <motion.button key={l.code} initial={{ opacity: 0, y: -6, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ delay: i * 0.05 }} onClick={() => pick(l.code)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm hover:bg-fg/6"><span>{l.label}</span>{lang === l.code && <Check size={14} className="text-accent" />}</motion.button>)}
      </Popover>
    </div>
  );
}
