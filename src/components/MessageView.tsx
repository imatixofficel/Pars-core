import { useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { useTranslation } from "react-i18next";
import { Copy, Check, RefreshCw, Pencil, ChevronDown, Wrench, Eye, AlertTriangle, Loader2, ShieldX } from "lucide-react";
import type { Msg } from "../../shared/types";
import { useApp } from "@/store/app";
import { useChat } from "@/store/chat";
import GenerationCard from "./GenerationCard";
import { TextShimmerWave } from "./ui/text-shimmer-wave";
import { cn, isFa } from "@/lib/utils";

const textOf = (n: any): string => (typeof n === "string" ? n : Array.isArray(n) ? n.map(textOf).join("") : n?.props ? textOf(n.props.children) : "");
const PREVIEW = new Set(["html", "svg", "mermaid", "jsx", "tsx"]);
function CopyBtn({ text }: { text: string }) { const [ok, setOk] = useState(false); const { t } = useTranslation(); return <button onClick={() => { void navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1200); }} className="flex items-center gap-1 text-xs text-muted hover:text-fg">{ok ? <Check size={13} /> : <Copy size={13} />}{ok ? t("copied") : t("copy")}</button>; }
function Code({ className, children }: { className?: string; children?: ReactNode }) {
  const setArtifact = useApp((s) => s.setArtifact); const lang = /language-([\w-]+)/.exec(className || "")?.[1]; const raw = textOf(children).replace(/\n$/, "");
  if (!lang && !raw.includes("\n")) return <code>{children}</code>;
  return <div className="my-3 overflow-hidden rounded-xl border border-line bg-black/30" dir="ltr"><div className="flex items-center justify-between border-b border-line px-3 py-1.5"><span className="text-xs text-muted">{lang || "code"}</span><div className="flex gap-3">{lang && PREVIEW.has(lang) && <button onClick={() => setArtifact({ code: raw, lang })} className="flex items-center gap-1 text-xs text-accent"><Eye size={13} />Preview</button>}<CopyBtn text={raw} /></div></div><pre className="overflow-x-auto p-3 text-[13px] leading-6"><code className={className}>{children}</code></pre></div>;
}
export const Markdown = ({ text }: { text: string }) => <div className="prose-chat" dir="auto"><ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={{ code: Code as any, pre: ({ children }) => <>{children}</>, a: ({ href, children }) => <a href={href} onClick={(e) => { e.preventDefault(); if (href) void window.pars.invoke("files:openExternal", href); }}>{children}</a> }}>{text}</ReactMarkdown></div>;

export default function MessageView({ m, last, toolMsgs, streaming, onRetry, onEdit }: { m: Msg; last: boolean; toolMsgs: Record<string, string>; streaming: boolean; onRetry: () => void; onEdit: (m: Msg) => void }) {
  const { t } = useTranslation(); const tools = useChat((s) => s.tools); const send = useChat((s) => s.send);
  if (m.role === "tool") return null;
  if (m.role === "user") return (
    <div className="group flex flex-col items-end gap-1"><div className="max-w-[80%] rounded-2xl bg-accent/15 px-4 py-2.5 text-[15px] leading-7" dir="auto">
      {m.attachments?.map((a, i) => a.dataUrl ? <img key={i} src={a.dataUrl} className="mb-2 max-h-48 rounded-lg" /> : <span key={i} className="chip mb-1 me-1">{a.name}</span>)}<div className="whitespace-pre-wrap">{m.content}</div></div>
      <button onClick={() => onEdit(m)} className="opacity-0 transition group-hover:opacity-100"><Pencil size={13} className="text-muted" /></button></div>);
  const waiting = streaming && last && !m.content && !m.toolCalls?.length && !m.gens?.length && !m.error;
  return (
    <div className="group space-y-1">
      {waiting && <TextShimmerWave className="text-sm [--base-color:#7c7c7c] [--base-gradient-color:#fff]" duration={1.2}>{t("thinking")}</TextShimmerWave>}
      {m.reasoning && <details className="rounded-lg border border-line px-3 py-1.5 text-sm text-muted" open={streaming && last && !m.content}><summary className="cursor-pointer select-none">{t("reasoning")}</summary><div className="mt-1 whitespace-pre-wrap text-[13px] leading-6" dir="auto">{m.reasoning}</div></details>}
      {m.toolCalls?.map((c) => { const st = tools[c.id]; const res = st?.result ?? toolMsgs[c.id]; const status = st?.status ?? (res?.startsWith("ERROR") ? "error" : res !== undefined ? "done" : "running");
        return <details key={c.id} className="rounded-lg border border-line text-sm"><summary className="flex cursor-pointer select-none items-center gap-2 px-3 py-1.5">{status === "running" ? <Loader2 size={14} className="animate-spin text-accent" /> : status === "blocked" ? <ShieldX size={14} className="text-danger" /> : <Wrench size={14} className={status === "error" ? "text-danger" : "text-ok"} />}<span dir="ltr" className="font-mono text-xs">{c.name}</span><ChevronDown size={13} className="ms-auto text-muted" /></summary>
          <div className="space-y-1 border-t border-line p-3 text-xs" dir="ltr"><pre className="whitespace-pre-wrap break-all text-muted">{JSON.stringify(c.args, null, 1).slice(0, 1500)}</pre>{res && <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all">{res.slice(0, 3000)}</pre>}</div></details>; })}
      {m.content && <Markdown text={m.content} />}
      {m.gens?.map((g) => <GenerationCard key={g.id} g={g} onAgain={() => send(`/${g.kind} ${g.prompt}`)} onVariation={() => send(`/${g.kind} ${g.prompt} (variation, different composition)`)} />)}
      {m.error && <div className="flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 p-3 text-sm" dir="auto"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" /><div className="flex-1 whitespace-pre-wrap break-words">{m.error}</div><button onClick={onRetry} className="btn-outline !py-1 text-xs"><RefreshCw size={12} />{t("retry")}</button></div>}
      {!streaming || !last ? <div className={cn("flex items-center gap-3 text-xs text-muted opacity-0 transition group-hover:opacity-100", isFa(m.content) && "")}>{m.content && <CopyBtn text={m.content} />}{last && m.content && <button onClick={onRetry} className="flex items-center gap-1 hover:text-fg"><RefreshCw size={13} />{t("regenerate")}</button>}{m.tps && <span dir="ltr">{m.tps} {t("tokensPerSec")}</span>}{m.model && <span dir="ltr" className="truncate">{m.model.split("::")[1]}</span>}</div> : null}
    </div>);
}
