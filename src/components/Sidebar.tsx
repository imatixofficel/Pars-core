import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, MessageSquare, FolderOpen, Bot, Boxes, Sparkles, Shield, Settings as Cog, BookOpen, PanelLeftClose, MoreHorizontal, Pencil, Copy, Download, Trash2, Cpu, Wrench, ChevronDown, FolderInput, HardDrive, AudioLines, Wand2, Clapperboard, NotebookPen } from "lucide-react";
import { useApp, type Page } from "@/store/app";
import { useChat } from "@/store/chat";
import { ipc } from "@/lib/ipc";
import { cn, toFa } from "@/lib/utils";
import { CtxMenu, Modal, type MenuItem } from "./ui/menu";

export default function Sidebar() {
  const { t, i18n } = useTranslation(); const { page, go, sidebarCollapsed: col, toggleSidebar, hardware, localRunning, models } = useApp();
  const { chats, activeId, open, newChat, load } = useChat(); const [all, setAll] = useState(false); const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null); const [projects, setProjects] = useState<any[]>([]); const [moveId, setMoveId] = useState<string | null>(null);
  useEffect(() => { void load(); }, []);
  const N = (n: number) => (i18n.language === "fa" ? toFa(n) : n);
  const shown = all ? chats : chats.slice(0, 5);
  const items = (id: string): MenuItem[] => [
    { label: t("rename"), icon: <Pencil size={14} />, onClick: () => setRenaming({ id, title: chats.find((c) => c.id === id)?.title || "" }) },
    { label: t("duplicate"), icon: <Copy size={14} />, onClick: async () => { await ipc("chat:duplicate", id); load(); } },
    { label: t("moveTo"), icon: <FolderInput size={14} />, onClick: async () => { setProjects(await ipc("projects:list")); setMoveId(id); } },
    { label: t("download"), icon: <Download size={14} />, onClick: () => ipc("chat:export", id) }, { label: "", sep: true },
    { label: t("delete"), icon: <Trash2 size={14} />, danger: true, onClick: async () => { await ipc("chat:delete", id); if (activeId === id) await open(null); load(); } },
  ];
  const nav = (p: Page, icon: any, label: string) => <button key={p} onClick={() => go(p)} title={label} className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-muted transition-colors hover:bg-fg/6 hover:text-fg", page === p && "bg-fg/8 text-fg", col && "justify-center")}>{icon}{!col && label}</button>;
  const localCount = models.filter((m) => m.kind === "local").length;
  return (
    <aside className={cn("flex shrink-0 flex-col border-e border-line bg-panel transition-all duration-200", col ? "w-14" : "w-64")}>
      <div className={cn("flex items-center gap-2 p-3", col && "flex-col")}>
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-card px-2 py-1.5 text-sm font-medium"><img src="./logo-white.png" className="hidden h-5 w-5 dark:block" /><img src="./logo-dark.png" className="h-5 w-5 dark:hidden" />{!col && <><span className="flex-1 truncate">{t("app")}</span><ChevronDown size={14} className="text-muted" /></>}</div>
        <button onClick={() => { void open(null); go("chat"); }} className="btn-outline h-9 w-9 !p-0" title={t("newChat")}><Plus size={16} /></button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-2 pb-2">
        {!col && <section><p className="px-2.5 pb-1 text-xs text-muted">{t("recent")}</p>
          {shown.map((c) => <div key={c.id} onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, id: c.id }); }} onClick={() => { void open(c.id); go("chat"); }} className={cn("group flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm hover:bg-fg/6", activeId === c.id && page === "chat" && "bg-fg/8")}><span className="flex-1 truncate">{c.title}</span><button onClick={(e) => { e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, id: c.id }); }} className="opacity-0 group-hover:opacity-100"><MoreHorizontal size={15} /></button></div>)}
          {chats.length > 5 && <button onClick={() => setAll(!all)} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-sm text-muted hover:text-fg"><ChevronDown size={14} className={cn(all && "rotate-180")} />{t("viewAll")}</button>}
        </section>}
        {col && <button onClick={() => go("chat")} className="flex w-full justify-center rounded-lg p-2 text-muted hover:bg-fg/6"><MessageSquare size={17} /></button>}
        <section>{!col && <p className="px-2.5 pb-1 text-xs text-muted">{t("space")}</p>}
          {nav("files", <FolderOpen size={17} />, t("files"))}{nav("agents", <Bot size={17} />, t("agents"))}{nav("projects", <Boxes size={17} />, t("projects"))}{nav("voice", <AudioLines size={17} />, t("voiceChat"))}{nav("mymodel", <Wand2 size={17} />, t("mymodel"))}{nav("animation", <Clapperboard size={17} />, t("animation"))}{nav("classnotes", <NotebookPen size={17} />, t("classnotes"))}{nav("studio", <Sparkles size={17} />, t("studio"))}{nav("models", <Cpu size={17} />, t("models"))}{nav("access", <Shield size={17} />, t("access"))}{nav("tools", <Wrench size={17} />, t("tools"))}{nav("settings", <Cog size={17} />, t("settings"))}
        </section>
        <section>{!col && <p className="px-2.5 pb-1 text-xs text-muted">{t("other")}</p>}{nav("docs", <BookOpen size={17} />, t("docs"))}</section>
      </div>
      <div className="space-y-2 p-2">
        <button onClick={toggleSidebar} className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-muted hover:bg-fg/6", col && "justify-center")}><PanelLeftClose size={16} className={cn("rtl:rotate-180", col && "rotate-180 rtl:rotate-0")} />{!col && t("collapse")}</button>
        {!col && <div className="card space-y-1.5 p-3 text-xs"><div className="flex justify-between"><span className="font-medium">{t("local")}</span><span className={cn("chip", localRunning && "!bg-ok/20 !text-ok")}>{localRunning ? "● running" : "idle"}</span></div>
          <div className="flex items-center gap-1 text-muted"><HardDrive size={12} />{hardware ? `${N(hardware.ramGB)} GB RAM` : "..."} · {N(localCount)} {t("models")}</div><div className="h-1 overflow-hidden rounded bg-fg/10"><div className="h-full bg-gradient-to-r from-accent to-sky-400" style={{ width: localRunning ? "70%" : "8%" }} /></div></div>}
        <div className={cn("flex items-center gap-2 rounded-xl border border-line bg-card p-2", col && "justify-center")}><div className="flex h-8 w-8 items-center justify-center rounded-full bg-accent/20 text-sm font-bold text-accent">P</div>{!col && <div className="min-w-0 text-xs"><div className="truncate font-medium">{i18n.language === "fa" ? "کاربر محلی" : "Local user"}</div><div className="truncate text-muted">100% on-device data</div></div>}</div>
      </div>
      {menu && <CtxMenu x={menu.x} y={menu.y} items={items(menu.id)} onClose={() => setMenu(null)} />}
      <Modal open={!!renaming} onClose={() => setRenaming(null)} title={t("rename")}><input autoFocus className="input" value={renaming?.title || ""} onChange={(e) => setRenaming({ ...renaming!, title: e.target.value })} onKeyDown={async (e) => { if (e.key === "Enter") { await ipc("chat:rename", renaming!.id, renaming!.title); setRenaming(null); load(); } }} /></Modal>
      <Modal open={!!moveId} onClose={() => setMoveId(null)} title={t("moveTo")}>{projects.length === 0 && <p className="text-sm text-muted">{t("projects")}: —</p>}{projects.map((p) => <button key={p.id} className="btn-ghost w-full !justify-start" onClick={async () => { await ipc("chat:update", moveId, { projectId: p.id }); setMoveId(null); }}>{p.name}</button>)}</Modal>
    </aside>
  );
}
