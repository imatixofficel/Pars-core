import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "motion/react";
import { useChat } from "@/store/chat";
import { useApp } from "@/store/app";
import { ipc } from "@/lib/ipc";
import MessageView from "./MessageView";
import Composer from "./Composer";
import ArtifactPanel from "./ArtifactPanel";
import type { Msg } from "../../shared/types";

export default function ChatView() {
  const { t } = useTranslation(); const { activeId, messages, streaming, send, reload } = useChat(); const artifact = useApp((s) => s.artifact); const selected = useApp((s) => s.selectedModel);
  const msgs = (activeId && messages[activeId]) || []; const end = useRef<HTMLDivElement>(null); const busy = !!(activeId && streaming[activeId]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs.length, msgs[msgs.length - 1]?.content, busy]);
  const toolMsgs = useMemo(() => Object.fromEntries(msgs.filter((m) => m.role === "tool").map((m) => [m.toolCallId!, m.content])), [msgs]);
  const visible = msgs.filter((m) => m.role !== "tool");
  const retry = async () => { if (!activeId) return; const lastUser = [...msgs].reverse().find((m) => m.role === "user"); if (!lastUser) return; await ipc("chat:truncateFrom", activeId, lastUser.id); await reload(activeId); await send(lastUser.content, { attachments: lastUser.attachments, modelId: selected }); };
  const edit = async (m: Msg) => { const v = prompt("", m.content); if (v == null || !activeId) return; await ipc("chat:truncateFrom", activeId, m.id); await reload(activeId); await send(v, { attachments: m.attachments, modelId: selected }); };
  if (!activeId || visible.length === 0) return (
    <div className="flex flex-1">
      <div className="flex flex-1 flex-col items-center justify-center gap-8 px-6 pb-16">
        <motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="text-2xl text-muted md:text-3xl">{t("homeA")} <b className="font-bold text-fg">{t("homeB")}</b>{t("homeC")}</motion.h1>
        <Composer big />
      </div>
      <ArtifactPanel />
    </div>);
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex-1 overflow-y-auto px-6 py-6"><div className="mx-auto max-w-3xl space-y-6">
          {visible.map((m, i) => <MessageView key={m.id} m={m} last={i === visible.length - 1} toolMsgs={toolMsgs} streaming={busy} onRetry={retry} onEdit={edit} />)}<div ref={end} /></div></div>
        <div className="px-6 pb-4"><Composer /></div>
      </div>
      <ArtifactPanel />
    </div>);
}
