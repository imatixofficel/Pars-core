import { useEffect, useMemo, useState } from "react";
import { X, Copy, Download, Code2, Eye } from "lucide-react";
import { useApp } from "@/store/app";
import { Seg } from "./ui/menu";

function srcdocFor(lang: string, code: string, svg?: string): string {
  const base = `<meta charset="utf-8"><style>body{margin:0;font-family:system-ui,Vazirmatn,sans-serif}</style>`;
  if (lang === "html") return /<html/i.test(code) ? code : base + code;
  if (lang === "svg") return base + `<body style="display:grid;place-items:center;min-height:100vh;background:#fff">${code}</body>`;
  if (lang === "mermaid") return base + `<body style="background:#fff;display:grid;place-items:center;min-height:100vh">${svg || "..."}</body>`;
  // jsx/tsx: needs internet for React + Babel from a CDN (runs inside a sandboxed iframe with no access to the app)
  const body = code.replace(/export\s+default\s+function\s+(\w+)/, "function $1").replace(/export\s+default\s+(\w+);?/, "const __App = $1;").replace(/^import .*$/gm, "");
  const name = /function\s+(\w+)/.exec(body)?.[1] || (/const __App/.test(body) ? "__App" : "App");
  return `${base}<div id="root"></div><script src="https://unpkg.com/react@18/umd/react.development.js"></script><script src="https://unpkg.com/react-dom@18/umd/react-dom.development.js"></script><script src="https://unpkg.com/@babel/standalone/babel.min.js"></script><script type="text/babel" data-presets="react">const {useState,useEffect,useRef,useMemo,useCallback}=React;${body}\nReactDOM.createRoot(document.getElementById('root')).render(<${name}/>)</script>`;
}
export default function ArtifactPanel() {
  const art = useApp((s) => s.artifact); const set = useApp((s) => s.setArtifact); const [tab, setTab] = useState<"preview" | "code">("preview"); const [code, setCode] = useState(""); const [svg, setSvg] = useState("");
  useEffect(() => { if (art) { setCode(art.code); setTab("preview"); } }, [art]);
  useEffect(() => { if (art?.lang !== "mermaid") return; let dead = false; (async () => { try { const m = (await import("mermaid")).default; m.initialize({ startOnLoad: false, securityLevel: "strict" }); const r = await m.render("m" + Date.now(), code); if (!dead) setSvg(r.svg); } catch (e: any) { if (!dead) setSvg(`<pre style="color:#b00">${String(e.message).replace(/</g, "&lt;")}</pre>`); } })(); return () => { dead = true; }; }, [art?.lang, code]);
  const doc = useMemo(() => (art ? srcdocFor(art.lang, code, svg) : ""), [art, code, svg]);
  if (!art) return null;
  const ext = art.lang === "mermaid" ? "mmd" : art.lang === "tsx" ? "tsx" : art.lang;
  return (
    <div className="flex w-[46%] min-w-[340px] shrink-0 flex-col border-s border-line bg-panel">
      <div className="flex items-center justify-between border-b border-line p-2"><Seg value={tab} onChange={setTab} options={[{ v: "preview", label: <span className="flex items-center gap-1"><Eye size={12} />Preview</span> }, { v: "code", label: <span className="flex items-center gap-1"><Code2 size={12} />Code</span> }]} />
        <div className="flex gap-1"><button className="btn-ghost !p-1.5" onClick={() => navigator.clipboard.writeText(code)}><Copy size={15} /></button><button className="btn-ghost !p-1.5" onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([code])); a.download = `artifact.${ext}`; a.click(); }}><Download size={15} /></button><button className="btn-ghost !p-1.5" onClick={() => set(null)}><X size={15} /></button></div></div>
      {tab === "preview" ? <iframe key={doc.length} title="preview" sandbox="allow-scripts" srcDoc={doc} className="h-full w-full flex-1 bg-white" /> : <textarea value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} dir="ltr" className="flex-1 resize-none bg-transparent p-3 font-mono text-[13px] outline-none" />}
    </div>);
}
