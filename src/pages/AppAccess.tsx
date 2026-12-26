import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search, ShieldAlert, Trash2, Undo2, Lock, Unlock, Plus, FolderPlus } from "lucide-react";
import { ipc } from "@/lib/ipc";
import { useApp } from "@/store/app";
import { Seg, Modal } from "@/components/ui/menu";
import { cn } from "@/lib/utils";

function AppsTab() {
  const { t } = useTranslation(); const [apps, setApps] = useState<any[]>([]); const [g, setG] = useState<any>({ grants: [], locked: [] }); const [q, setQ] = useState(""); const [warn, setWarn] = useState<any>(null); const [loading, setLoading] = useState(true);
  const load = async () => { setApps(await ipc("access:apps")); setG(await ipc("access:grants")); setLoading(false); }; useEffect(() => { void load(); }, []);
  const lvOf = (id: string) => Math.max(0, ...g.grants.filter((x: any) => x.appId === id).map((x: any) => x.level));
  const setLv = async (a: any, lv: number) => { if (lv === 0) await ipc("access:revoke", a.id); else if (lv === 4) { setWarn({ a, noConfirm: false }); return; } else await ipc("access:grant", a.id, lv, "always"); load(); };
  const shown = useMemo(() => apps.filter((a) => a.name.toLowerCase().includes(q.toLowerCase())).slice(0, 150), [apps, q]);
  return (<div className="space-y-4">
    <div className="flex gap-2"><div className="flex flex-1 items-center gap-2 rounded-lg border border-line bg-card px-3"><Search size={14} className="text-muted" /><input className="w-full bg-transparent py-2 text-sm outline-none" placeholder={t("search")} value={q} onChange={(e) => setQ(e.target.value)} /></div><button className="btn-outline" onClick={async () => { setLoading(true); setApps(await ipc("access:rescan")); setLoading(false); }}>Rescan</button><button className="btn-danger" onClick={async () => { await ipc("access:revokeAll"); load(); }}>Revoke all</button></div>
    <p className="text-xs text-muted">{([] as string[]).concat(t("lv") as any).map((l: string, i: number) => `${i}: ${l}`).join("  ·  ")}. Tip: you can also type in chat, e.g. «به After Effects سطح Computer use بده».</p>
    {loading && <p className="text-sm text-muted">Scanning installed apps...</p>}
    <div className="space-y-1.5">{shown.map((a) => { const lv = lvOf(a.id); const locked = g.locked.includes(a.id); return (
      <div key={a.id} className="card flex flex-wrap items-center gap-3 px-3 py-2"><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><span className="truncate text-sm font-medium" dir="auto">{a.name}</span>{a.sensitive && <span className="chip !bg-amber-500/15 !text-amber-400">sensitive</span>}{locked && <span className="chip !bg-danger/15 !text-danger">locked</span>}</div>{lv > 0 && <p className="text-[11px] text-muted">{t("lvDesc")[lv]}</p>}</div>
        {locked ? <button className="btn-outline !py-1 text-xs" onClick={async () => { await ipc("access:unlock", a.id); load(); }}><Unlock size={13} />Unlock</button> : <><Seg value={lv} onChange={(v) => setLv(a, v)} options={[0, 1, 2, 3, 4].map((i) => ({ v: i, label: String(i) }))} /><button className="text-muted hover:text-danger" title="never ask again" onClick={async () => { await ipc("access:lock", a.id); load(); }}><Lock size={14} /></button></>}</div>); })}</div>
    <Modal open={!!warn} onClose={() => setWarn(null)} title={t("lv")[4]}><div className="space-y-3"><div className="flex gap-2 rounded-lg bg-danger/10 p-3 text-sm text-danger"><ShieldAlert size={18} className="shrink-0" /><p>Full access removes the scope limits: the agent can run shell commands, install/uninstall software and change settings for «{warn?.a.name}». Mistakes can be hard to undo. Dangerous actions will still ask unless you turn confirmations off below.</p></div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={warn?.noConfirm} onChange={(e) => setWarn({ ...warn, noConfirm: e.target.checked })} />Do not ask before dangerous actions (not recommended)</label>
      <div className="flex gap-2"><button className="btn-danger flex-1" onClick={async () => { await ipc("access:grant", warn.a.id, 4, "always", undefined, undefined, warn.noConfirm); setWarn(null); load(); }}>I understand - grant</button><button className="btn-outline flex-1" onClick={() => setWarn(null)}>{t("cancel")}</button></div></div></Modal>
    {g.grants.length > 0 && <div className="card p-3"><b className="text-sm">Active grants</b>{g.grants.map((x: any) => <div key={x.id} className="mt-1 flex items-center gap-2 text-xs"><span className="flex-1" dir="auto">{x.appId}</span><span className="chip">L{x.level}</span><span className="chip">{x.scope}{x.until ? ` → ${new Date(x.until).toLocaleTimeString()}` : ""}</span><button onClick={async () => { await ipc("access:revoke", x.appId); load(); }}><Trash2 size={12} /></button></div>)}</div>}
  </div>);
}
function ListEditor({ title, items, onChange, folder }: { title: string; items: string[]; onChange: (v: string[]) => void; folder?: boolean }) {
  const [v, setV] = useState(""); return <div className="card space-y-2 p-4"><b className="text-sm">{title}</b>{items.map((x) => <div key={x} className="flex items-center gap-2 text-sm"><span className="flex-1 truncate" dir="ltr">{x}</span><button onClick={() => onChange(items.filter((y) => y !== x))}><Trash2 size={13} className="text-muted" /></button></div>)}
    <div className="flex gap-2">{folder ? <button className="btn-outline !py-1 text-xs" onClick={async () => { const f = await ipc("app:pickFolder"); if (f) onChange([...items, f]); }}><FolderPlus size={14} />Add folder</button> : <><input dir="ltr" className="input !py-1 text-xs" placeholder="example.com" value={v} onChange={(e) => setV(e.target.value)} /><button className="btn-outline !py-1" onClick={() => { if (v) { onChange([...items, v]); setV(""); } }}><Plus size={14} /></button></>}</div></div>;
}
function LogTab() {
  const [logs, setLogs] = useState<any[]>([]); const load = async () => setLogs(await ipc("access:logs")); useEffect(() => { void load(); const i = setInterval(load, 4000); return () => clearInterval(i); }, []);
  const kindCls = (k: string) => (k === "deny" || k === "stop" ? "text-danger" : k === "grant" ? "text-ok" : "text-muted");
  return <div className="space-y-2"><div className="flex justify-between"><p className="text-xs text-muted">Every grant, step and stop is recorded here (secrets are redacted). Files can be restored with Undo.</p><button className="btn-outline !py-1 text-xs" onClick={async () => { await ipc("access:clearLogs"); load(); }}>Clear</button></div>
    {logs.map((l) => <div key={l.id} className="card flex items-start gap-3 px-3 py-2 text-xs"><span className="w-16 shrink-0 text-muted" dir="ltr">{new Date(l.ts).toLocaleTimeString()}</span><span className={cn("w-12 shrink-0 font-mono", kindCls(l.kind))}>{l.kind}</span><div className="min-w-0 flex-1 break-words" dir="auto">{l.tool && <b dir="ltr">{l.tool} </b>}{l.detail}</div>{l.undo && <button className="btn-outline !py-0.5 text-[11px]" onClick={async () => { try { await ipc("access:undo", l.id); load(); } catch (e: any) { alert(e.message); } }}><Undo2 size={12} />Undo</button>}</div>)}</div>;
}
export default function AppAccess() {
  const { t } = useTranslation(); const [tab, setTab] = useState("apps"); const { settings, patch } = useApp();
  return (<div className="flex-1 overflow-y-auto p-6"><div className="mx-auto max-w-4xl space-y-5"><div className="flex items-center gap-3"><h1 className="text-xl font-semibold">{t("access")}</h1><Seg value={tab} onChange={setTab} options={[{ v: "apps", label: "Apps" }, { v: "scope", label: "Folders & domains" }, { v: "log", label: "Log / Undo" }]} /></div>
    {tab === "apps" && <AppsTab />}{tab === "log" && <LogTab />}
    {tab === "scope" && <div className="grid gap-4 md:grid-cols-2"><ListEditor folder title={t("settingsT.folders")} items={settings.allowedFolders} onChange={(v) => patch({ allowedFolders: v })} /><ListEditor title={t("settingsT.domains")} items={settings.allowedDomains} onChange={(v) => patch({ allowedDomains: v })} /><ListEditor title={t("settingsT.blocked")} items={settings.blockedDomains} onChange={(v) => patch({ blockedDomains: v })} /></div>}
  </div></div>);
}
