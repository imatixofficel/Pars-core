import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Image as Img, Film, AudioLines, Mic, Trash2 } from "lucide-react";
import { ipc } from "@/lib/ipc";
import { useApp } from "@/store/app";
import { useChat } from "@/store/chat";
import { Seg } from "@/components/ui/menu";
import GenerationCard from "@/components/GenerationCard";
import { mediaUrl } from "@/lib/utils";

const ASPECTS = ["1:1", "3:4", "4:3", "9:16", "16:9"];
function Source({ kind, value, onChange }: { kind: "image" | "video"; value: any; onChange: (v: any) => void }) {
  const { models } = useApp(); const [inst, setInst] = useState<any[]>([]); useEffect(() => { void ipc("local:installed").then(setInst); }, []);
  const cand = models.filter((m) => (kind === "image" ? m.caps.image : m.caps.video)); const v = value || { source: kind === "image" ? "local" : "api" };
  return <div className="space-y-2"><Seg value={v.source} onChange={(s) => onChange({ ...v, source: s })} options={[{ v: "local", label: "Local" }, { v: "api", label: "API" }]} />
    {v.source === "local" ? <select className="input" value={v.localModelId || ""} onChange={(e) => onChange({ ...v, localModelId: e.target.value })}><option value="">— installed image model —</option>{inst.filter((m) => m.kind === "image").map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
      : <div className="grid grid-cols-2 gap-2"><input dir="ltr" className="input" placeholder="provider id (openai, together...)" value={v.providerId || ""} onChange={(e) => onChange({ ...v, providerId: e.target.value })} /><input dir="ltr" list={"m" + kind} className="input" placeholder="model" value={v.model || ""} onChange={(e) => onChange({ ...v, model: e.target.value })} /><datalist id={"m" + kind}>{cand.map((m) => <option key={m.id} value={m.id} />)}</datalist></div>}</div>;
}
export default function Studio() {
  const { t } = useTranslation(); const [tab, setTab] = useState("image"); const cards = useChat((s) => s.studioCards); const [prompt, setPrompt] = useState(""); const [aspect, setAspect] = useState("3:4"); const [steps, setSteps] = useState(20); const [seed, setSeed] = useState("");
  const [def, setDef] = useState<any>({}); const [gal, setGal] = useState<any[]>([]); const [ttsText, setTts] = useState(""); const [audio, setAudio] = useState(""); const [stt, setStt] = useState(""); const [err, setErr] = useState("");
  useEffect(() => { void ipc("studio:getDefaults").then(setDef); void loadGal(); }, []); const loadGal = async () => setGal(await ipc("studio:gallery"));
  useEffect(() => { void loadGal(); }, [cards.length, cards[0]?.status]);
  const kind = tab === "video" ? "video" : "image"; const cur = def[kind];
  const gen = async () => { await ipc("studio:setDefault", kind, cur || {}); await ipc("studio:generate", { kind, prompt, aspect, steps, seed: seed ? +seed : undefined, ...(cur || { source: kind === "video" ? "api" : "local" }) }); };
  return (
    <div className="flex-1 overflow-y-auto p-6"><div className="mx-auto max-w-5xl space-y-5">
      <div className="flex items-center gap-3"><h1 className="text-xl font-semibold">{t("studio")}</h1><Seg value={tab} onChange={setTab} options={[{ v: "image", label: <span className="flex items-center gap-1"><Img size={12} />{t("gen.image")}</span> }, { v: "video", label: <span className="flex items-center gap-1"><Film size={12} />{t("gen.video")}</span> }, { v: "audio", label: <span className="flex items-center gap-1"><AudioLines size={12} />{t("gen.audio")}</span> }, { v: "gallery", label: t("gen.gallery") }]} /></div>
      {(tab === "image" || tab === "video") && <div className="grid gap-5 md:grid-cols-[360px_1fr]"><div className="card space-y-3 p-4">
        <textarea dir="auto" className="input min-h-28" placeholder="Prompt..." value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <div className="flex flex-wrap gap-1.5">{ASPECTS.map((a) => <button key={a} onClick={() => setAspect(a)} className={a === aspect ? "btn-primary !py-1 text-xs" : "btn-outline !py-1 text-xs"}>{a}</button>)}</div>
        {kind === "image" && <div className="grid grid-cols-2 gap-2 text-xs"><label>Steps<input type="number" className="input !py-1" value={steps} onChange={(e) => setSteps(+e.target.value)} /></label><label>Seed<input className="input !py-1" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="random" /></label></div>}
        <Source kind={kind} value={cur} onChange={(v) => setDef({ ...def, [kind]: v })} />
        <p className="text-[11px] text-muted">This source is also what <code>/{kind}</code> and the generate_{kind} tool use in chat.</p>
        <button disabled={!prompt.trim()} className="btn-primary w-full" onClick={() => gen().catch((e) => setErr(e.message))}>{t("gen.again").replace(/.*/, "Generate")}</button>{err && <p className="text-xs text-danger">{err}</p>}</div>
        <div className="flex flex-wrap items-start gap-4">{cards.filter((c) => c.kind === kind).map((c) => <GenerationCard key={c.id} g={c} onAgain={() => setPrompt(c.prompt || "")} />)}</div></div>}
      {tab === "audio" && <div className="grid gap-5 md:grid-cols-2"><div className="card space-y-3 p-4"><h3 className="font-medium">Text → Speech</h3><textarea dir="auto" className="input min-h-24" value={ttsText} onChange={(e) => setTts(e.target.value)} />
        <div className="grid grid-cols-2 gap-2"><select className="input" value={def.tts?.source || "local"} onChange={(e) => setDef({ ...def, tts: { ...def.tts, source: e.target.value } })}><option value="local">Local (Piper)</option><option value="api">API</option></select><input dir="ltr" className="input" placeholder="provider / model / voice" value={def.tts?.providerId || ""} onChange={(e) => setDef({ ...def, tts: { ...def.tts, providerId: e.target.value, model: "tts-1" } })} /></div>
        <button className="btn-primary w-full" disabled={!ttsText} onClick={async () => { try { setErr(""); await ipc("studio:setDefault", "tts", def.tts || { source: "local" }); setAudio(await ipc("studio:tts", ttsText, def.tts || { source: "local" })); } catch (e: any) { setErr(e.message); } }}>Generate</button>{audio && <audio controls src={mediaUrl(audio)} className="w-full" />}{err && <p className="text-xs text-danger">{err}</p>}</div>
        <div className="card space-y-3 p-4"><h3 className="flex items-center gap-2 font-medium"><Mic size={15} />Speech → Text</h3><select className="input" value={def.stt?.source || "local"} onChange={(e) => { const v = { ...def.stt, source: e.target.value, providerId: def.stt?.providerId || "openai", model: "whisper-1" }; setDef({ ...def, stt: v }); void ipc("studio:setDefault", "stt", v); }}><option value="local">Local (whisper.cpp)</option><option value="api">API (provider "openai" / whisper-1)</option></select>
          <p className="text-xs text-muted">Use the microphone button in the chat composer to dictate; it uses this setting.</p>{stt && <p dir="auto" className="text-sm">{stt}</p>}</div></div>}
      {tab === "gallery" && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{gal.map((g) => <div key={g.path} className="group relative overflow-hidden rounded-xl border border-line">{/\.(mp4|webm)$/.test(g.name) ? <video src={mediaUrl(g.path)} className="aspect-square w-full object-cover" controls /> : /\.(mp3|wav)$/.test(g.name) ? <audio src={mediaUrl(g.path)} controls className="w-full" /> : <img src={mediaUrl(g.path)} className="aspect-square w-full object-cover" onClick={() => ipc("files:open", g.path)} />}<button className="absolute end-1 top-1 hidden rounded bg-black/60 p-1 text-white group-hover:block" onClick={async () => { await ipc("studio:deleteItem", g.path); loadGal(); }}><Trash2 size={13} /></button></div>)}{gal.length === 0 && <p className="text-sm text-muted">—</p>}</div>}
    </div></div>);
}
