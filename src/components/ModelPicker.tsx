import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Plus, Wand2, Check } from "lucide-react";
import { useApp } from "@/store/app";
import { ipc } from "@/lib/ipc";
import { Popover } from "./ui/menu";
import { cn } from "@/lib/utils";
import type { ModelInfo } from "../../shared/types";

const Bar = ({ n, on }: { n: number; on: string }) => <span className="inline-flex gap-px">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={cn("h-2.5 w-[3px] rounded-sm", i <= n ? on : "bg-fg/15")} />)}</span>;
export const modelKey = (m: ModelInfo) => `${m.providerId}::${m.id}`;
export default function ModelPicker({ value, onChange, compact }: { value: string; onChange: (id: string) => void; compact?: boolean }) {
  const { t } = useTranslation(); const { models, go, localRunning } = useApp(); const [open, setOpen] = useState(false); const [q, setQ] = useState("");
  const [provs, setProvs] = useState<any[]>([]); useEffect(() => { if (open) void ipc("models:providers").then(setProvs).catch(() => {}); }, [open]);
  const list = useMemo(() => models.filter((m) => m.status !== "removed" && !m.caps.image && !m.caps.audio && !m.caps.video && (m.name + m.id).toLowerCase().includes(q.toLowerCase())), [models, q]);
  const nameOf = (id: string) => (id === "local" ? t("local") : provs.find((p) => p.id === id)?.name || id);
  const groups = useMemo(() => { const g = new Map<string, ModelInfo[]>(); for (const m of list) { if (!g.has(m.providerId)) g.set(m.providerId, []); g.get(m.providerId)!.push(m); } return [...g.entries()].sort((a, b) => (a[0] === "local" ? -1 : b[0] === "local" ? 1 : nameOf(a[0]).localeCompare(nameOf(b[0])))); }, [list, provs]);
  const sel = value === "auto" ? undefined : models.find((m) => modelKey(m) === value);
  const label = value === "auto" ? t("autoRouter") : sel?.name || value.split("::")[1];
  const tagCls = (tag?: string) => tag === "Recommended" ? "bg-accent/15 text-accent" : tag === "Free" ? "bg-ok/15 text-ok" : tag === "Local" ? "bg-sky-500/15 text-sky-400" : "bg-fg/10 text-muted";
  const tagLabel = (tag?: string) => ({ Recommended: t("rec"), Free: t("free"), Local: t("local"), Limited: t("limited"), Paid: t("paid") } as any)[tag || ""] || tag;
  const Row = ({ id, name, tag, speed, iq, active, onClick }: any) => (
    <button onClick={onClick} className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm hover:bg-fg/6", active && "bg-fg/8")}>
      <span className="min-w-0 flex-1 truncate" dir="ltr">{name}</span>{tag && <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[10px]", tagCls(tag))}>{tagLabel(tag)}</span>}
      {speed != null && <span className="flex shrink-0 items-center gap-2 text-[10px] text-muted" dir="ltr">{t("speed")}<Bar n={speed} on="bg-sky-400" />{t("iq")}<Bar n={iq} on="bg-accent" /></span>}{active && <Check size={14} className="text-accent" />}
    </button>);
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className={cn("flex h-8 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-xs text-muted hover:text-fg", compact && "px-2")}><Wand2 size={13} className={value === "auto" ? "text-accent" : ""} /><span className="max-w-[140px] truncate" dir="ltr">{label}</span><ChevronDown size={13} /></button>
      <Popover open={open} onClose={() => setOpen(false)} className="bottom-10 start-0 w-[440px] max-w-[90vw] p-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchModels")} className="input mb-2 !py-1.5" />
        <div className="max-h-72 space-y-0.5 overflow-y-auto">
          <Row name={t("autoRouter")} tag="Recommended" active={value === "auto"} onClick={() => { onChange("auto"); setOpen(false); }} />
          {list.length === 0 && <p className="p-3 text-xs text-muted">{t("noModels")}</p>}
          {groups.map(([pid, ms]) => <div key={pid}><p className="mt-2 flex items-center gap-2 px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted" dir="ltr"><span>{nameOf(pid)}</span><span className="rounded bg-fg/10 px-1.5 text-[10px] font-normal">{ms.length}</span><span className="h-px flex-1 bg-line" /></p>
            {ms.slice(0, 40).map((m) => <Row key={modelKey(m)} name={m.name} tag={m.tag} speed={m.speed} iq={m.iq} active={value === modelKey(m)} onClick={() => { onChange(modelKey(m)); setOpen(false); }} />)}</div>)}
        </div>
        <button onClick={() => { setOpen(false); go("models"); }} className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border border-line py-1.5 text-xs text-muted hover:text-fg"><Plus size={13} />{t("manageModels")}</button>
      </Popover>
    </div>
  );
}
