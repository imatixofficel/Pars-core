import { useEffect } from "react";
import { motion } from "motion/react";
import Loader from "./Loader";
import { useApp } from "@/store/app";
// Shown only on the very first launch. Real work happens meanwhile (database, hardware scan, model recommendation).
const BEYT = ["بسی رنج بردم در این سال سی", "عجم زنده کردم بدین پارسی"];
export default function FirstRun({ onDone }: { onDone: () => void }) {
  const hw = useApp((s) => s.hardware);
  useEffect(() => { const t = setTimeout(onDone, 4600); return () => clearTimeout(t); }, [onDone]);
  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-10 bg-[#0c0c10] text-white">
      <div className="text-center" dir="rtl" style={{ fontFamily: "'Noto Nastaliq Urdu', Vazirmatn, serif" }}>
        {BEYT.map((l, i) => <motion.p key={i} initial={{ opacity: 0, y: 14, filter: "blur(10px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ delay: 0.3 + i * 0.9, duration: 1.1 }} className="my-3 text-2xl leading-[2.4] text-white/90 md:text-3xl">{l}</motion.p>)}
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 0.55 }} transition={{ delay: 2.4 }} className="text-sm" style={{ fontFamily: "Vazirmatn" }}>فردوسی</motion.p>
      </div>
      <Loader />
      <p className="text-xs text-white/40" dir="ltr">{hw ? `${hw.ramGB} GB RAM · ${hw.cores} cores${hw.gpu !== "unknown" ? " · " + hw.gpu.split(";")[0] : ""}` : "..."}</p>
    </div>
  );
}
