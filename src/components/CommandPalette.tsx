import { useEffect, useState } from "react";
import { Search, MessageSquare, Cpu, Sparkles, Bot, Shield, Settings, Boxes } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useApp, type Page } from "@/store/app";
import { useChat } from "@/store/chat";
import { Modal } from "./ui/menu";

export default function CommandPalette() {
  const { t } = useTranslation(); const { paletteOpen, setPalette, go } = useApp(); const { chats, open } = useChat(); const [q, setQ] = useState("");
  useEffect(() => { const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette(!useApp.getState().paletteOpen); } }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, []);
  useEffect(() => { if (paletteOpen) setQ(""); }, [paletteOpen]);
  const pages: { p: Page; l: string; i: any }[] = [{ p: "models", l: t("models"), i: Cpu }, { p: "studio", l: t("studio"), i: Sparkles }, { p: "agents", l: t("agents"), i: Bot }, { p: "projects", l: t("projects"), i: Boxes }, { p: "access", l: t("access"), i: Shield }, { p: "settings", l: t("settings"), i: Settings }];
  const ql = q.toLowerCase(); const cs = chats.filter((c) => c.title.toLowerCase().includes(ql)).slice(0, 6); const ps = pages.filter((p) => p.l.toLowerCase().includes(ql));
  const close = () => setPalette(false);
  return (
    <Modal open={paletteOpen} onClose={close}><div className="-m-1"><div className="mb-3 flex items-center gap-2 rounded-lg border border-line px-3"><Search size={15} className="text-muted" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchHint")} className="w-full bg-transparent py-2 text-sm outline-none" /></div>
      <p className="px-2 pb-1 text-xs text-muted">{t("searchRecent")}</p>
      {cs.map((c) => <button key={c.id} onClick={() => { void open(c.id); go("chat"); close(); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-fg/6"><MessageSquare size={14} className="text-muted" />{c.title}</button>)}
      {ps.map((p) => <button key={p.p} onClick={() => { go(p.p); close(); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-fg/6"><p.i size={14} className="text-muted" />{p.l}</button>)}</div></Modal>);
}
