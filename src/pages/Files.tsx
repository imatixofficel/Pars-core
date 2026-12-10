import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderOpen, FileText } from "lucide-react";
import { ipc } from "@/lib/ipc";

export default function Files() {
  const { t } = useTranslation(); const [g, setG] = useState<any[]>([]); useEffect(() => { void ipc("studio:gallery").then(setG); }, []);
  return <div className="flex-1 overflow-y-auto p-6"><div className="mx-auto max-w-3xl space-y-4"><h1 className="text-xl font-semibold">{t("files")}</h1><p className="text-sm text-muted">Everything the app creates (documents, images, videos, audio) is saved in its own output and gallery folders.</p>
    <button className="btn-outline" onClick={() => ipc("files:openOutputs")}><FolderOpen size={14} />{t("openFolder")}</button>
    {g.map((f) => <button key={f.path} onClick={() => ipc("files:reveal", f.path)} className="card flex w-full items-center gap-3 p-3 text-start text-sm"><FileText size={15} className="text-muted" /><span className="flex-1 truncate" dir="ltr">{f.name}</span><span className="text-xs text-muted">{new Date(f.ts).toLocaleString()}</span></button>)}</div></div>;
}
