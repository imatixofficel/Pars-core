import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, ArrowUp, Square, Mic, Paperclip, X, ShieldCheck, FileText, BookMarked, Zap } from "lucide-react";
import { useApp } from "@/store/app";
import { useChat } from "@/store/chat";
import { ipc } from "@/lib/ipc";
import { cn, toFa } from "@/lib/utils";
import ModelPicker from "./ModelPicker";
import { Popover, Switch } from "./ui/menu";
import type { Attachment } from "../../shared/types";

const GROUPS = ["web", "code", "docs", "memory", "projects", "files", "browser", "apps", "screen", "media", "mcp"];
async function toWav16k(blob: Blob): Promise<ArrayBuffer> {
  const ac = new AudioContext(); const buf = await ac.decodeAudioData(await blob.arrayBuffer()); const off = new OfflineAudioContext(1, Math.ceil(buf.duration * 16000), 16000); const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start(); const r = (await off.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + r.length * 2)); const w = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); out.setUint32(4, 36 + r.length * 2, true); w(8, "WAVEfmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, 16000, true); out.setUint32(28, 32000, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); w(36, "data"); out.setUint32(40, r.length * 2, true);
  r.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true)); void ac.close(); return out.buffer;
}
export default function Composer({ big }: { big?: boolean }) {
  const { t, i18n } = useTranslation(); const { selectModel, selectedModel, go } = useApp(); const { send, stop, streaming, activeId, toolGroups, setGroup, newChat, open } = useChat();
  const [text, setText] = useState(""); const [files, setFiles] = useState<Attachment[]>([]); const [menu, setMenu] = useState(false); const [acc, setAcc] = useState(false); const [grants, setGrants] = useState<any[]>([]);
  const [lib, setLib] = useState<{ prompts: any[]; skills: any[] }>({ prompts: [], skills: [] }); const [rec, setRec] = useState<MediaRecorder | null>(null); const ta = useRef<HTMLTextAreaElement>(null);
  const busy = !!(activeId && streaming[activeId]);
  useEffect(() => { void Promise.all([ipc("lib:list", "prompt"), ipc("lib:list", "skill")]).then(([prompts, skills]) => setLib({ prompts, skills })); }, [menu]);
  useEffect(() => { if (ta.current) { ta.current.style.height = "auto"; ta.current.style.height = Math.min(ta.current.scrollHeight, 220) + "px"; } }, [text]);
  const slash = text.startsWith("/") && !text.includes(" ") ? [{ k: "/image", d: "Generate image" }, { k: "/video", d: "Generate video" }, { k: "/new", d: t("newChat") }, ...lib.prompts.map((p) => ({ k: "/" + p.name, d: p.text.slice(0, 50), text: p.text }))].filter((x) => x.k.startsWith(text)) : [];
  const submit = async () => {
    const v = text.trim(); if ((!v && !files.length) || busy) return; if (v === "/new") { setText(""); await open(null); return; }
    const f = files; setText(""); setFiles([]); await send(v, { attachments: f.length ? f : undefined, modelId: selectedModel });
  };
  const addFiles = async (fs: File[]) => { const out: Attachment[] = []; for (const f of fs) { try { out.push(await ipc("files:read", window.pars.pathOf(f))); } catch (e: any) { alert(e.message); } } setFiles((x) => [...x, ...out]); };
  const mic = async () => {
    if (rec) { rec.stop(); return; } const st = await navigator.mediaDevices.getUserMedia({ audio: true }); const r = new MediaRecorder(st); const parts: Blob[] = [];
    r.ondataavailable = (e) => parts.push(e.data); r.onstop = async () => { st.getTracks().forEach((x) => x.stop()); setRec(null); try { const wav = await toWav16k(new Blob(parts)); const txt = await ipc("voice:transcribe", wav, "wav"); setText((x) => (x + " " + txt).trim()); } catch (e: any) { alert(e.message); } }; r.start(); setRec(r);
  };
  const n = grants.length;
  return (
    <div className={cn("relative mx-auto w-full", big ? "max-w-3xl" : "max-w-3xl")}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void addFiles([...e.dataTransfer.files]); }}>
      {slash.length > 0 && <div className="absolute bottom-full mb-2 w-full rounded-xl border border-line bg-panel p-1 shadow-soft">{slash.map((s: any) => <button key={s.k} onClick={() => setText(s.text ?? s.k + " ")} className="flex w-full gap-3 rounded-lg px-3 py-1.5 text-start text-sm hover:bg-fg/6"><span className="font-mono text-accent" dir="ltr">{s.k}</span><span className="truncate text-muted">{s.d}</span></button>)}</div>}
      <div className="rounded-2xl border border-line bg-card p-3 shadow-soft transition focus-within:border-accent/60" style={{ boxShadow: "0 0 40px -12px hsl(var(--accent)/.35)" }}>
        {files.length > 0 && <div className="mb-2 flex flex-wrap gap-2">{files.map((f, i) => <div key={i} className="flex items-center gap-2 rounded-lg border border-line px-2 py-1 text-xs">{f.dataUrl ? <img src={f.dataUrl} className="h-7 w-7 rounded object-cover" /> : <FileText size={14} />}<span className="max-w-[140px] truncate">{f.name}</span><button onClick={() => setFiles(files.filter((_, j) => j !== i))}><X size={12} /></button></div>)}</div>}
        <textarea ref={ta} value={text} onChange={(e) => setText(e.target.value)} rows={big ? 2 : 1} placeholder={t("placeholder")} dir="auto" className="w-full resize-none bg-transparent px-1 text-[15px] leading-7 outline-none placeholder:text-muted/70"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); } }} onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); void Promise.all(f.map((x) => new Promise<Attachment>((r) => { const fr = new FileReader(); fr.onload = () => r({ name: x.name || "paste.png", mime: x.type, dataUrl: String(fr.result) }); fr.readAsDataURL(x); }))).then((a) => setFiles((x) => [...x, ...a])); } }} />
        <div className="mt-2 flex items-center gap-2">
          <div className="relative"><button onClick={() => setMenu(!menu)} className="flex h-8 w-8 items-center justify-center rounded-full border border-line text-muted hover:text-fg"><Plus size={16} /></button>
            <Popover open={menu} onClose={() => setMenu(false)} className="bottom-10 start-0 w-72 p-2">
              <button onClick={async () => { setMenu(false); setFiles((x) => [...x, ...[]]); const a: Attachment[] = await ipc("files:pick"); setFiles((x) => [...x, ...a]); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-fg/6"><Paperclip size={15} />{t("attach")}</button>
              <p className="px-2.5 pt-2 text-[11px] text-muted">{t("toolsMenu")}</p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 px-2.5 py-1">{GROUPS.map((g) => <label key={g} className="flex items-center justify-between gap-2 text-xs"><span dir="ltr">{g}</span><Switch checked={toolGroups[g] !== false} onChange={(v) => setGroup(g, v)} /></label>)}</div>
              {lib.skills.length > 0 && <><p className="px-2.5 pt-2 text-[11px] text-muted">{t("skills")}</p>{lib.skills.map((s) => <button key={s.id} onClick={() => { setText((x) => `[Skill: ${s.name}]\n${s.instructions}\n\n${x}`); setMenu(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm hover:bg-fg/6"><Zap size={14} />{s.name}</button>)}</>}
              {lib.prompts.length > 0 && <><p className="px-2.5 pt-2 text-[11px] text-muted">{t("prompts")}</p>{lib.prompts.map((p) => <button key={p.id} onClick={() => { setText(p.text); setMenu(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm hover:bg-fg/6"><BookMarked size={14} />{p.name}</button>)}</>}
            </Popover></div>
          <div className="relative"><button onClick={async () => { const g = await ipc("access:grants"); setGrants(g.grants); setAcc(!acc); }} className="flex h-8 items-center gap-1.5 rounded-full border border-line px-2.5 text-xs text-muted hover:text-fg"><ShieldCheck size={14} />{t("accessChip")}</button>
            <Popover open={acc} onClose={() => setAcc(false)} className="bottom-10 start-0 w-64 p-2 text-sm">{n === 0 ? <p className="p-2 text-xs text-muted">{t("noGrants")}</p> : grants.map((g) => <div key={g.id} className="flex justify-between px-2 py-1 text-xs"><span>{g.appId}</span><span className="text-muted">L{i18n.language === "fa" ? toFa(g.level) : g.level} · {g.scope}</span></div>)}<button onClick={() => { setAcc(false); go("access"); }} className="btn-outline mt-1 w-full !py-1 text-xs">{t("access")}</button></Popover></div>
          <ModelPicker value={selectedModel} onChange={selectModel} />
          <div className="flex-1" />
          <button onClick={mic} className={cn("flex h-8 w-8 items-center justify-center rounded-full text-muted hover:text-fg", rec && "animate-pulse bg-danger/20 text-danger")}><Mic size={16} /></button>
          {busy ? <button onClick={stop} className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-accent-fg"><Square size={14} fill="currentColor" /></button>
            : <button onClick={submit} disabled={!text.trim() && !files.length} className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-accent-fg disabled:opacity-40"><ArrowUp size={18} /></button>}
        </div>
      </div>
    </div>);
}
