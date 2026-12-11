import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { KeyRound, RefreshCw, ExternalLink, Download, Play, Square, Trash2, CheckCircle2, XCircle, Zap, FolderOpen, Plus } from "lucide-react";
import { ipc, on } from "@/lib/ipc";
import { useApp } from "@/store/app";
import { Seg, Modal } from "@/components/ui/menu";
import { cn, fmtBytes } from "@/lib/utils";
import { modelKey } from "@/components/ModelPicker";

function Provider({ p, models, reload }: { p: any; models: any[]; reload: () => void }) {
  const [key, setKey] = useState(""); const [url, setUrl] = useState(p.baseUrl); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false); const { selectModel, selectedModel, refreshModels } = useApp(); const [pings, setPings] = useState<Record<string, boolean>>({});
  const mine = models.filter((m) => m.providerId === p.id); const wrap = async (f: () => Promise<any>) => { setBusy(true); try { await f(); } catch (e: any) { setMsg(e.message); } setBusy(false); };
  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2"><b>{p.name}</b>{p.freeTier && <span className="chip !bg-ok/15 !text-ok">free tier</span>}{p.hasKey && <span className="chip !bg-accent/15 !text-accent">key saved</span>}<div className="flex-1" />{p.custom && <button className="btn-ghost !py-1 text-xs text-danger" title="Delete this API" onClick={async () => { await ipc("models:deleteCustom", p.id); reload(); }}><Trash2 size={13} /></button>}{p.keyUrl && <button className="btn-ghost !py-1 text-xs" onClick={() => ipc("files:openExternal", p.keyUrl)}><ExternalLink size={13} />Get key</button>}</div>
      {p.note && <p className="text-xs text-muted">{p.note}</p>}
      {p.baseUrl.includes("{ACCOUNT_ID}") || p.custom ? <input dir="ltr" className="input !py-1.5 text-xs" value={url} onChange={(e) => setUrl(e.target.value)} onBlur={() => ipc("models:setBaseUrl", p.id, url)} /> : null}
      <div className="flex gap-2"><input dir="ltr" type="password" className="input !py-1.5 text-xs" placeholder={p.hasKey ? "••••••••••••" : "API key"} value={key} onChange={(e) => setKey(e.target.value)} />
        <button disabled={!key || busy} className="btn-primary !py-1 text-xs" onClick={() => wrap(async () => { await ipc("models:saveKey", p.id, key); setKey(""); reload(); setMsg("saved (encrypted)"); })}><KeyRound size={13} />Save</button>
        {p.hasKey && <button className="btn-ghost !py-1 text-xs" onClick={async () => { await ipc("models:removeKey", p.id); reload(); }}><Trash2 size={13} /></button>}
        <button disabled={busy} className="btn-outline !py-1 text-xs" onClick={() => wrap(async () => { const r = await ipc("models:test", p.id); setMsg(r.message); await refreshModels(); })}><RefreshCw size={13} className={busy ? "animate-spin" : ""} />Test</button></div>
      {msg && <p className="break-words text-xs text-muted" dir="auto">{msg}</p>}
      {mine.length > 0 && <div className="max-h-56 space-y-1 overflow-y-auto">{mine.slice(0, 60).map((m) => <div key={m.id} className="flex items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-fg/5"><span className={cn("h-2 w-2 rounded-full", m.status === "removed" ? "bg-danger" : pings[m.id] === false ? "bg-amber-400" : "bg-ok")} /><span className="flex-1 truncate" dir="ltr">{m.name}</span><span className="chip">{m.tag}</span>{m.status === "removed" && <span className="text-danger">removed</span>}
        <button className="text-muted hover:text-fg" title="ping" onClick={async () => setPings({ ...pings, [m.id]: await ipc("models:ping", m.providerId, m.id) })}><Zap size={12} /></button>
        <button className={cn("rounded px-1.5 text-[11px]", selectedModel === modelKey(m) ? "bg-accent text-accent-fg" : "bg-fg/8")} onClick={() => selectModel(modelKey(m))}>use</button></div>)}</div>}
      {p.freeTier && <p className="text-[11px] text-amber-400/90">Free online models send your prompts to that provider's servers and may use them for training. Do not paste secrets.</p>}
    </div>);
}
function LocalTab() {
  const { t } = useTranslation(); const [cat, setCat] = useState<any>(); const [inst, setInst] = useState<any[]>([]); const [prog, setProg] = useState<Record<string, any>>({}); const [ver, setVer] = useState<Record<string, any>>({}); const [err, setErr] = useState(""); const { localRunning, localModelId } = useApp(); const [busy, setBusy] = useState("");
  const load = async () => { setCat(await ipc("local:catalog")); setInst(await ipc("local:installed")); };
  useEffect(() => { void load(); return on("download:progress", (p) => { setProg((x) => ({ ...x, [p.id]: p })); if (p.done) void load(); }); }, []);
  const run = async (id: string, f: () => Promise<any>) => { setBusy(id); setErr(""); try { await f(); } catch (e: any) { setErr(e.message); } setBusy(""); await load(); };
  if (!cat) return <p className="text-sm text-muted">...</p>;
  const Section = ({ title, kind, items }: any) => <div className="space-y-2"><h3 className="font-medium">{title}</h3>{items.map((m: any) => { const have = inst.find((x) => x.catalogId === m.id); const p = prog[m.id]; return (
    <div key={m.id} className={cn("card flex flex-wrap items-center gap-3 p-3", !m.fits && "opacity-60")}><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><b className="text-sm" dir="ltr">{m.name}</b>{m.recommended && <span className="chip !bg-accent/15 !text-accent">{t("rec")}</span>}{!m.fits && <span className="chip !bg-danger/15 !text-danger">needs {m.minRamGB} GB RAM</span>}</div>
      <p className="text-xs text-muted" dir="ltr">{m.sizeGB} GB · RAM ≥ {m.minRamGB} GB{m.vramGB ? ` · VRAM ~${m.vramGB} GB` : ""} · {m.license || ""} {m.note || ""}</p>
      {ver[m.id] && <p className={cn("text-xs", ver[m.id].ok ? "text-ok" : "text-danger")}>{ver[m.id].ok ? "URL verified" : "URL not found (HTTP " + ver[m.id].status + ")"}</p>}
      {p && !p.done && <div className="mt-1"><div className="h-1.5 overflow-hidden rounded bg-fg/10"><div className="h-full bg-accent" style={{ width: `${p.total ? (p.got / p.total) * 100 : 5}%` }} /></div><span className="text-[11px] text-muted" dir="ltr">{fmtBytes(p.got)} / {fmtBytes(p.total)} · {fmtBytes(p.speed || 0)}/s</span></div>}{p?.error && <p className="text-xs text-danger">{p.error}</p>}</div>
      {!m.unsupported && <button className="btn-ghost !p-1.5" title="verify" onClick={async () => setVer({ ...ver, [m.id]: await ipc("local:verify", kind, m.id) })}>{ver[m.id]?.ok ? <CheckCircle2 size={16} className="text-ok" /> : <XCircle size={16} className="text-muted" />}</button>}
      {m.unsupported ? <span className="chip">experimental</span> : have ? <>{kind === "text" && (localRunning && localModelId === m.id ? <button className="btn-outline !py-1 text-xs" onClick={() => ipc("local:stop")}><Square size={13} />{t("stopIt")}</button> : <button disabled={busy === m.id} className="btn-primary !py-1 text-xs" onClick={() => run(m.id, () => ipc("local:start", m.id))}><Play size={13} />{busy === m.id ? "..." : t("start")}</button>)}<button className="btn-ghost !p-1.5" onClick={() => run(m.id, () => ipc("local:remove", m.id))}><Trash2 size={15} /></button></>
        : p && !p.done ? <button className="btn-outline !py-1 text-xs" onClick={() => ipc("local:cancel", m.id)}>{t("cancel")}</button> : <button disabled={!m.fits} className="btn-primary !py-1 text-xs" onClick={() => run(m.id, () => ipc("local:install", kind, m.id))}><Download size={13} />{t("install")}</button>}</div>); })}</div>;
  return (<div className="space-y-5"><div className="card flex flex-wrap items-center gap-4 p-4 text-sm" dir="ltr"><span><b>RAM</b> {cat.hw.ramGB} GB</span><span><b>CPU</b> {cat.hw.cpu} ({cat.hw.cores})</span><span className="min-w-0 truncate"><b>GPU</b> {cat.hw.gpu}{cat.hw.vramGB ? ` (${cat.hw.vramGB} GB)` : ""}</span><button className="btn-outline ms-auto !py-1 text-xs" onClick={() => ipc("local:openDir")}><FolderOpen size={13} />{t("openFolder")}</button></div>
    <p className="text-xs text-amber-400/90">{cat.note}</p>{err && <p className="whitespace-pre-wrap break-words text-sm text-danger" dir="auto">{err}</p>}
    <Section title="Text / Code" kind="text" items={cat.text} /><Section title="Image" kind="image" items={cat.image} /><Section title="Audio" kind="audio" items={cat.audio} /><Section title="Video" kind="video" items={cat.video} /></div>);
}
export default function Models() {
  const { t } = useTranslation(); const [tab, setTab] = useState("free"); const [prov, setProv] = useState<any[]>([]); const { models, refreshModels, settings, patch } = useApp(); const [add, setAdd] = useState(false); const [cu, setCu] = useState({ name: "", baseUrl: "", key: "", type: "openai", model: "" }); const [addErr, setAddErr] = useState(""); const [adding, setAdding] = useState(false);
  const reload = async () => { setProv(await ipc("models:providers")); await refreshModels(); }; useEffect(() => { void reload(); }, []);
  const free = prov.filter((p) => p.freeTier || p.id === "zen"); const api = prov.filter((p) => !p.freeTier && p.id !== "zen");
  return (
    <div className="flex-1 overflow-y-auto p-6"><div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-xl font-semibold">{t("models")}</h1><Seg value={tab} onChange={setTab} options={[{ v: "free", label: t("free") + " (online)" }, { v: "api", label: "API" }, { v: "local", label: t("local") }]} /><div className="flex-1" />
        <Seg value={settings.routerPriority} onChange={(v) => patch({ routerPriority: v })} options={[{ v: "local", label: t("settingsT.prefLocal") }, { v: "online", label: t("settingsT.prefOnline") }]} />
        <button className="btn-primary !py-1 text-xs" onClick={() => setAdd(true)}><Plus size={13} />Custom API</button><button className="btn-outline !py-1 text-xs" onClick={async () => { await ipc("models:refreshAll"); await reload(); }}><RefreshCw size={13} /></button></div>
      {tab === "free" && <><p className="text-sm text-muted">Pick a provider, create a free key on its site, paste it here. The Auto router then uses the free models and falls back when one is rate limited or removed.</p><div className="grid gap-4 md:grid-cols-2">{free.map((p) => <Provider key={p.id} p={p} models={models} reload={reload} />)}</div></>}
      {tab === "api" && <><div className="grid gap-4 md:grid-cols-2">{api.map((p) => <Provider key={p.id} p={p} models={models} reload={reload} />)}</div><button className="btn-outline" onClick={() => setAdd(true)}><Plus size={14} />Custom OpenAI-compatible endpoint</button></>}
      {tab === "local" && <LocalTab />}
      <Modal open={add} onClose={() => setAdd(false)} title="Custom API"><div className="space-y-3">
        <input className="input" placeholder={t("name") + " (e.g. My server)"} value={cu.name} onChange={(e) => setCu({ ...cu, name: e.target.value })} />
        <input dir="ltr" className="input" placeholder="Base URL  https://host/v1" value={cu.baseUrl} onChange={(e) => setCu({ ...cu, baseUrl: e.target.value })} />
        <input dir="ltr" type="password" className="input" placeholder="API key" value={cu.key} onChange={(e) => setCu({ ...cu, key: e.target.value })} />
        <div className="flex gap-2"><select className="input !w-44" value={cu.type} onChange={(e) => setCu({ ...cu, type: e.target.value })}><option value="openai">OpenAI-compatible</option><option value="anthropic">Anthropic-style</option></select>
          <input dir="ltr" className="input" placeholder="Model name (optional, if the list is empty)" value={cu.model} onChange={(e) => setCu({ ...cu, model: e.target.value })} /></div>
        <p className="text-xs text-muted">Works with any server that speaks the OpenAI chat API (LM Studio, Ollama, vLLM, OpenRouter-like gateways...). The key is stored encrypted. Its models are shown under its own name everywhere.</p>
        {addErr && <p className="break-words text-xs text-danger" dir="auto">{addErr}</p>}
        <button className="btn-primary w-full" disabled={!cu.baseUrl || adding} onClick={async () => { setAdding(true); setAddErr(""); try { const id = await ipc("models:addCustom", cu); setCu({ name: "", baseUrl: "", key: "", type: "openai", model: "" }); setTab("api"); const r = await ipc("models:test", id).catch((e: any) => ({ ok: false, message: e.message })); await reload(); if (!r.ok && !cu.model) setAddErr("Saved, but the model list could not be loaded: " + r.message + " - type a model name and add again."); else setAdd(false); } catch (e: any) { setAddErr(e.message); } setAdding(false); }}>{adding ? "..." : t("add")}</button></div></Modal>
    </div></div>);
}
