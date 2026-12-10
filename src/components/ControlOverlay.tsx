import { useEffect, useState } from "react";
import { Pause, Play, OctagonX, Bot } from "lucide-react";
import { ipc, on } from "@/lib/ipc";
import { useTranslation } from "react-i18next";

// Always-on-top bar shown ONLY while an agent is actively controlling the computer.
export default function ControlOverlay() {
  const { t } = useTranslation(); const [s, setS] = useState<any>({ paused: false, runs: [] });
  useEffect(() => { document.documentElement.style.background = "transparent"; document.body.style.background = "transparent"; void ipc("control:state").then(setS); return on("control:state", setS); }, []);
  return (
    <div className="flex h-full items-center gap-3 rounded-2xl border border-white/15 bg-[#14141aee] px-4 text-white shadow-2xl backdrop-blur" dir="auto">
      <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-70" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" /></span>
      <Bot size={16} /><span className="flex-1 truncate text-sm">{t("control.active")}{s.runs?.[0] ? ` · ${s.runs[0].steps}` : ""}</span>
      {s.paused ? <button onClick={() => ipc("control:resume")} className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20" title={t("control.resume")}><Play size={15} /></button> : <button onClick={() => ipc("control:pause")} className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20" title={t("control.pause")}><Pause size={15} /></button>}
      <button onClick={() => ipc("control:stop")} className="flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-medium hover:bg-red-500"><OctagonX size={14} />{t("control.stop")}</button>
    </div>);
}
