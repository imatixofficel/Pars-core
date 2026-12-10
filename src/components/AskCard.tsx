import { useState } from "react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";
import { ShieldAlert, GripVertical, Check } from "lucide-react";
import { useChat } from "@/store/chat";
import type { AskRequest } from "../../shared/types";
import { cn } from "@/lib/utils";

function Questions({ req }: { req: AskRequest }) {
  const { t } = useTranslation(); const answer = useChat((s) => s.answer); const qs = req.questions || []; const [i, setI] = useState(0); const [ans, setAns] = useState<any[]>([]);
  const q = qs[i]; const [sel, setSel] = useState<string[]>(q?.options || []); const [custom, setCustom] = useState(""); const [picked, setPicked] = useState<string[]>([]);
  const next = (v: string | string[]) => { const a = [...ans, v]; if (i + 1 >= qs.length) answer({ id: req.id, answers: a }); else { setAns(a); setI(i + 1); setSel(qs[i + 1].options); setPicked([]); setCustom(""); } };
  const type = q.type || "single_select";
  return (
    <div>
      <div className="mb-3 flex items-center justify-between text-xs text-muted"><span>{i + 1}/{qs.length}</span><button onClick={() => answer({ id: req.id, skipped: true })} className="hover:text-fg">{t("ask.skip")}</button></div>
      <p className="mb-3 font-medium">{q.question}</p>
      <div className="space-y-2">
        {type === "single_select" && q.options.map((o) => <button key={o} onClick={() => next(o)} className="w-full rounded-xl border border-line px-3 py-2 text-start text-sm hover:border-accent hover:bg-accent/10">{o}</button>)}
        {type === "multi_select" && <>{q.options.map((o) => <button key={o} onClick={() => setPicked(picked.includes(o) ? picked.filter((x) => x !== o) : [...picked, o])} className={cn("flex w-full items-center justify-between rounded-xl border px-3 py-2 text-start text-sm", picked.includes(o) ? "border-accent bg-accent/10" : "border-line")}>{o}{picked.includes(o) && <Check size={14} />}</button>)}<button disabled={!picked.length} onClick={() => next(picked)} className="btn-primary w-full">{t("ask.next")}</button></>}
        {type === "rank_priorities" && <>{sel.map((o, k) => <div key={o} draggable onDragStart={(e) => e.dataTransfer.setData("i", String(k))} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const from = +e.dataTransfer.getData("i"); const n = [...sel]; const [m] = n.splice(from, 1); n.splice(k, 0, m); setSel(n); }} className="flex cursor-grab items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm"><GripVertical size={14} className="text-muted" /><span className="text-xs text-muted">{k + 1}</span>{o}</div>)}<button onClick={() => next(sel)} className="btn-primary w-full">{t("ask.submit")}</button></>}
        <div className="flex gap-2 pt-1"><input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={t("ask.custom")} className="input !py-1.5" onKeyDown={(e) => e.key === "Enter" && custom && next(custom)} /><button disabled={!custom} onClick={() => next(custom)} className="btn-outline">{t("ask.submit")}</button></div>
      </div>
    </div>);
}
function Permission({ req }: { req: AskRequest }) {
  const { t } = useTranslation(); const answer = useChat((s) => s.answer); const d = (decision: string) => answer({ id: req.id, decision });
  if (req.kind === "confirm") return (<div><div className="mb-2 flex items-center gap-2 font-medium"><ShieldAlert size={18} className="text-amber-400" />{req.title}</div><p className="mb-4 whitespace-pre-wrap break-words text-sm text-muted" dir="auto">{req.detail}</p><div className="flex gap-2"><button onClick={() => d("allow")} className="btn-primary flex-1">{t("perm.allow")}</button><button onClick={() => d("deny")} className="btn-outline flex-1">{t("perm.deny")}</button></div></div>);
  return (
    <div>
      <div className="mb-2 flex items-center gap-2 font-medium"><ShieldAlert size={18} className="text-accent" />{t("perm.title")}</div>
      <p className="text-sm"><b>{req.title}</b></p><p className="mb-1 text-sm text-muted" dir="auto">{req.detail}</p>
      {req.sensitive && <p className="my-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-400">{t("perm.sensitive")}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2"><button onClick={() => d("always")} className="btn-primary">{t("perm.allowAlways")}</button><button onClick={() => d("chat")} className="btn-outline">{t("perm.thisChat")}</button><button onClick={() => d("once")} className="btn-outline">{t("perm.once")}</button><button onClick={() => d("deny")} className="btn-danger">{t("perm.deny")}</button></div>
      <button onClick={() => d("deny-forever")} className="mt-2 w-full text-center text-xs text-muted hover:text-danger">{t("perm.denyForever")}</button>
    </div>);
}
// One global host: cards appear above everything regardless of the page, one at a time.
export default function AskHost() {
  const asks = useChat((s) => s.asks); const req = asks[0]; if (!req) return null;
  return <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[80] flex justify-center px-4"><motion.div key={req.id} initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} className="pointer-events-auto w-full max-w-md rounded-2xl border border-line bg-panel p-4 shadow-soft">{req.kind === "ask" ? <Questions req={req} /> : <Permission req={req} />}</motion.div></div>;
}
