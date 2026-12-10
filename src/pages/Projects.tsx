import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2, FilePlus2, MessageSquare, FileText } from "lucide-react";
import { ipc } from "@/lib/ipc";
import { useChat } from "@/store/chat";
import { useApp } from "@/store/app";
import { cn } from "@/lib/utils";

export default function Projects() {
  const { t } = useTranslation(); const [list, setList] = useState<any[]>([]); const [sel, setSel] = useState<any>(null); const { newChat } = useChat(); const go = useApp((s) => s.go); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const load = async () => setList(await ipc("projects:list")); useEffect(() => { void load(); }, []);
  const save = async (p: any) => { const r = await ipc("projects:save", p); setSel(r); load(); return r; };
  return (
    <div className="flex-1 overflow-y-auto p-6"><div className="mx-auto grid max-w-5xl gap-5 md:grid-cols-[260px_1fr]">
      <div className="space-y-2"><div className="flex items-center justify-between"><h1 className="text-xl font-semibold">{t("projects")}</h1><button className="btn-primary !p-2" onClick={() => save({ name: "New project", instructions: "" })}><Plus size={15} /></button></div>{list.map((p) => <button key={p.id} onClick={() => setSel(p)} className={cn("card w-full p-3 text-start", sel?.id === p.id && "border-accent")}><b className="text-sm">{p.name}</b><p className="text-xs text-muted">{p.docs.length} files</p></button>)}</div>
      {sel && <div className="space-y-3"><div className="card space-y-3 p-4"><input className="input" value={sel.name} onChange={(e) => setSel({ ...sel, name: e.target.value })} onBlur={() => save(sel)} /><textarea dir="auto" className="input min-h-28" placeholder="Project instructions: tone, rules, context..." value={sel.instructions} onChange={(e) => setSel({ ...sel, instructions: e.target.value })} onBlur={() => save(sel)} />
        <div className="flex gap-2"><button className="btn-primary" onClick={async () => { const c = await newChat({ projectId: sel.id, title: sel.name }); void c; go("chat"); }}><MessageSquare size={14} />Chat</button><button className="btn-danger" onClick={async () => { await ipc("projects:delete", sel.id); setSel(null); load(); }}><Trash2 size={14} /></button></div></div>
        <div className="card space-y-2 p-4"><div className="flex items-center justify-between"><b className="text-sm">Knowledge files</b><button disabled={busy} className="btn-outline !py-1 text-xs" onClick={async () => { setBusy(true); setErr(""); try { setSel(await ipc("projects:addDoc", sel.id)); load(); } catch (e: any) { setErr(e.message); } setBusy(false); }}><FilePlus2 size={14} />{busy ? "..." : t("add")}</button></div>{err && <p className="text-xs text-danger">{err}</p>}
          {sel.docs.map((d: any) => <div key={d.id} className="flex items-center gap-2 text-sm"><FileText size={14} className="text-muted" /><span className="flex-1 truncate">{d.name}</span><span className="text-xs text-muted">{Math.round(d.chars / 1000)}k chars</span><button onClick={async () => setSel(await ipc("projects:removeDoc", sel.id, d.id))}><Trash2 size={13} className="text-muted" /></button></div>)}
          <p className="text-[11px] text-muted">Search is fully offline (hashed-vector index). The model reads the files through the project_search tool.</p></div></div>}
    </div></div>);
}
