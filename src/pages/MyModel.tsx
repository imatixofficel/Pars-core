import { useEffect, useState } from "react";
import { Plus, Trash2, MessageSquare, ScanSearch, FolderOpen, GraduationCap, Cpu, Sparkles, Pencil, FileText } from "lucide-react";
import { ipc } from "@/lib/ipc";
import { useChat } from "@/store/chat";
import { useApp } from "@/store/app";
import { Modal, Switch } from "@/components/ui/menu";

const GROUPS = ["web", "docs", "memory", "files", "browser", "apps", "screen", "media", "code", "projects"];
const NEW = () => ({ name: "", role: "Custom model", systemPrompt: "", tools: ["web", "docs", "memory", "files", "browser", "apps", "screen", "media"], memory: true, maxSteps: 80, studio: true, baseModelId: "", workFolder: "", usePrograms: true, lessons: [] as any[] });

function Editor({ a, locals, onClose, onSave }: { a: any; locals: any[]; onClose: () => void; onSave: () => void }) {
  const [v, setV] = useState<any>({ ...NEW(), ...a }); const [lt, setLt] = useState(""); const [lx, setLx] = useState(""); const go = useApp((s) => s.go);
  const addLesson = () => { if (!lx.trim()) return; setV({ ...v, lessons: [...(v.lessons || []), { id: Math.random().toString(36).slice(2, 9), title: lt.trim() || lx.trim().slice(0, 40), text: lx.trim() }] }); setLt(""); setLx(""); };
  return (
    <Modal open onClose={onClose} title={a?.id ? v.name : "ساخت مدل اختصاصی / New custom model"} wide>
      <div className="space-y-4">
        <input dir="auto" className="input" placeholder="اسم مدل / Model name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
        <div>
          <p className="mb-1 text-sm text-muted">مدل پایه (محلی) / Base local model</p>
          {locals.length ? <select className="input" value={v.baseModelId} onChange={(e) => setV({ ...v, baseModelId: e.target.value })}><option value="">— انتخاب کن / choose —</option>{locals.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
            : <div className="rounded-lg border border-line p-3 text-sm text-muted">هنوز مدل متنی محلی نصب نکردی. اول از بخش «مدل‌ها» یکی نصب کن. <button className="btn-outline ms-2 !py-1 text-xs" onClick={() => { onClose(); go("models"); }}><Cpu size={13} />Models</button></div>}
        </div>
        <textarea dir="auto" className="input min-h-24" placeholder="شخصیت و دستورها / Personality & instructions (e.g. You are my video editor assistant...)" value={v.systemPrompt} onChange={(e) => setV({ ...v, systemPrompt: e.target.value })} />
        <div>
          <p className="mb-1 text-sm text-muted">پوشه‌ی کار / Work folder</p>
          <div className="flex gap-2"><input dir="ltr" className="input" placeholder="C:\Projects\my-work" value={v.workFolder} onChange={(e) => setV({ ...v, workFolder: e.target.value })} /><button className="btn-outline shrink-0" onClick={async () => { const f = await ipc("app:pickFolder"); if (f) setV({ ...v, workFolder: f }); }}><FolderOpen size={15} />Browse</button></div>
          <p className="mt-1 text-xs text-muted">همه‌ی فایل‌هایی که می‌سازه همین‌جا ذخیره می‌شه. (اجازه‌ی کار روی این پوشه داده می‌شه.)</p>
        </div>
        <div>
          <p className="mb-1 text-sm text-muted">ابزارها / Tools (still limited by App access)</p>
          <div className="grid grid-cols-3 gap-2">{GROUPS.map((g) => <label key={g} className="flex items-center justify-between rounded-lg border border-line px-2 py-1 text-xs"><span dir="ltr">{g}</span><Switch checked={v.tools.includes(g)} onChange={(on) => setV({ ...v, tools: on ? [...v.tools, g] : v.tools.filter((x: string) => x !== g) })} /></label>)}</div>
        </div>
        <label className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm"><span>از اسکن برنامه‌های کامپیوتر استفاده کن / Use my installed-programs scan</span><Switch checked={v.usePrograms !== false} onChange={(on) => setV({ ...v, usePrograms: on })} /></label>
        <div className="rounded-xl border border-line p-3">
          <p className="mb-2 flex items-center gap-2 text-sm font-medium"><GraduationCap size={15} />آموزش دادن / Teach it ({(v.lessons || []).length})</p>
          <div className="mb-2 max-h-40 space-y-1 overflow-y-auto">{(v.lessons || []).map((l: any) => <div key={l.id} className="flex items-start gap-2 rounded-lg bg-fg/5 px-2 py-1 text-xs"><div className="min-w-0 flex-1"><b dir="auto">{l.title}</b><p dir="auto" className="whitespace-pre-wrap text-muted">{l.text}</p></div><button className="btn-ghost !p-1 text-danger" onClick={() => setV({ ...v, lessons: v.lessons.filter((x: any) => x.id !== l.id) })}><Trash2 size={13} /></button></div>)}</div>
          <input dir="auto" className="input mb-2" placeholder="عنوان درس / Lesson title (e.g. How to render in After Effects)" value={lt} onChange={(e) => setLt(e.target.value)} />
          <textarea dir="auto" className="input min-h-16" placeholder="چیزی که باید یاد بگیره... / What it should learn..." value={lx} onChange={(e) => setLx(e.target.value)} />
          <button className="btn-outline mt-2 !py-1 text-xs" disabled={!lx.trim()} onClick={addLesson}><Plus size={13} />Add lesson</button>
          <p className="mt-2 text-xs text-muted">توی چت هم می‌تونی بگی «این رو یاد بگیر» و خودش درس رو ذخیره می‌کنه.</p>
        </div>
        <div className="rounded-xl border border-line p-3">
          <p className="mb-2 flex items-center gap-2 text-sm font-medium"><FileText size={15} />فایل‌های دانش / Knowledge files ({(v.knowledge || []).length})</p>
          <p className="mb-2 text-xs text-muted">فایل‌های متنی، PDF، Word یا کد بهش بده (مثلاً راهنمای افتر افکت). همیشه توی حافظه‌ش می‌مونه و موقع کار توش می‌گرده.</p>
          <div className="mb-2 space-y-1">{(v.knowledge || []).map((k: any) => <div key={k.id} className="flex items-center gap-2 rounded-lg bg-fg/5 px-2 py-1 text-xs"><span className="min-w-0 flex-1 truncate" dir="auto">{k.name}</span><span className="text-muted">{Math.round(k.text.length / 1000)}k</span><button className="btn-ghost !p-1 text-danger" onClick={() => setV({ ...v, knowledge: v.knowledge.filter((x: any) => x.id !== k.id) })}><Trash2 size={13} /></button></div>)}</div>
          <button className="btn-outline !py-1 text-xs" onClick={async () => { const fs: any[] = await ipc("knowledge:pick"); if (fs.length) setV({ ...v, knowledge: [...(v.knowledge || []), ...fs] }); }}><Plus size={13} />Add files</button>
        </div>
        <button className="btn-primary w-full" disabled={!v.name || !v.baseModelId} onClick={async () => { await ipc("agents:save", v); onSave(); onClose(); }}>Save</button>
      </div>
    </Modal>
  );
}

export default function MyModel() {
  const [agents, setAgents] = useState<any[]>([]); const [locals, setLocals] = useState<any[]>([]); const [edit, setEdit] = useState<any>(null); const [scan, setScan] = useState<{ programs: { name: string }[]; ts: number }>({ programs: [], ts: 0 }); const [scanning, setScanning] = useState(false);
  const { newChat } = useChat(); const go = useApp((s) => s.go);
  const load = async () => { setAgents((await ipc("agents:list")).filter((a: any) => a.studio)); setLocals((await ipc("local:installed")).filter((m: any) => m.kind === "text")); setScan(await ipc("programs:get")); };
  useEffect(() => { void load(); }, []);
  const doScan = async () => { setScanning(true); try { setScan(await ipc("programs:scan")); } catch (e: any) { alert(e.message); } setScanning(false); };
  return (
    <div className="flex-1 overflow-y-auto p-6"><div className="mx-auto max-w-5xl space-y-5">
      <div className="flex items-center gap-3"><h1 className="flex items-center gap-2 text-xl font-semibold"><Sparkles size={20} />ساخت مدل اختصاصی</h1><div className="flex-1" /><button className="btn-primary" onClick={() => setEdit(NEW())}><Plus size={15} />مدل جدید</button></div>
      <p className="text-sm text-muted">یه دستیار شخصی روی مدل محلی خودت بساز: اسم بذار، بهش درس یاد بده، پوشه‌ی کار بده و بذار برنامه‌های کامپیوترت رو بشناسه. ساختن و ویرایشش هم توی چت انجام می‌شه. (این روش با دستور و یادداشت آموزش می‌ده، وزن‌های مدل عوض نمی‌شه.)</p>
      <div className="card flex flex-wrap items-center gap-3 p-4">
        <ScanSearch size={20} className="text-accent" /><div className="min-w-0 flex-1"><p className="font-medium">اسکن کامل برنامه‌ها / Scan installed programs</p><p className="text-xs text-muted">{scan.ts ? `${scan.programs.length} برنامه پیدا شد · ${new Date(scan.ts).toLocaleString()}` : "هنوز اسکن نشده"}</p></div>
        <button className="btn-primary" disabled={scanning} onClick={doScan}>{scanning ? "..." : "Scan"}</button>
        {scan.programs.length > 0 && <div className="flex max-h-20 w-full flex-wrap gap-1 overflow-y-auto" dir="ltr">{scan.programs.slice(0, 80).map((p) => <span key={p.name} className="chip">{p.name}</span>)}{scan.programs.length > 80 && <span className="chip">+{scan.programs.length - 80}</span>}</div>}
      </div>
      {agents.length === 0 && <div className="card p-8 text-center text-sm text-muted">هنوز مدل اختصاصی نساختی. دکمه‌ی «مدل جدید» رو بزن.</div>}
      <div className="grid gap-3 md:grid-cols-2">{agents.map((a) => (
        <div key={a.id} className="card space-y-2 p-4">
          <div className="flex items-center gap-2"><Sparkles size={16} className="text-accent" /><b className="flex-1" dir="auto">{a.name}</b><span className="chip">{locals.find((m) => m.id === a.baseModelId)?.name || "—"}</span></div>
          <p className="line-clamp-2 text-xs text-muted" dir="auto">{a.systemPrompt || "—"}</p>
          <div className="flex flex-wrap gap-1 text-[11px] text-muted"><span className="chip">{(a.lessons || []).length} درس</span>{a.workFolder && <span className="chip" dir="ltr">{a.workFolder}</span>}</div>
          <div className="flex gap-1"><button className="btn-primary !py-1 text-xs" onClick={async () => { await newChat({ agentId: a.id, title: a.name }); go("chat"); }}><MessageSquare size={13} />Chat</button><button className="btn-outline !py-1 text-xs" onClick={() => setEdit(a)}><Pencil size={13} />Teach / Edit</button><button className="btn-ghost !py-1 text-xs text-danger" onClick={async () => { await ipc("agents:delete", a.id); load(); }}><Trash2 size={13} /></button></div>
        </div>))}</div>
    </div>
      {edit && <Editor a={edit} locals={locals} onClose={() => setEdit(null)} onSave={load} />}
    </div>
  );
}
