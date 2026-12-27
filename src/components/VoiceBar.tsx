import { useEffect, useRef, useState } from "react";
import { ipc, on } from "@/lib/ipc";
import { Mic, ArrowUp, Phone, PhoneOff, Square, X } from "lucide-react";
import type { AskRequest, AskAnswer, ChatEvent } from "../../shared/types";

// White box at the top of the screen: talk or type, see the screen live, answer permission questions.
async function toWav(blob: Blob) {
  const ac = new AudioContext(); const a = await ac.decodeAudioData(await blob.arrayBuffer()); await ac.close();
  const off = new OfflineAudioContext(1, Math.ceil(a.duration * 16000), 16000); const s = off.createBufferSource(); s.buffer = a; s.connect(off.destination); s.start();
  const d = (await off.startRendering()).getChannelData(0); const v = new DataView(new ArrayBuffer(44 + d.length * 2));
  const str = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + d.length * 2, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, d.length * 2, true);
  d.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return v.buffer;
}
export default function VoiceBar() {
  const [state, setState] = useState("آماده"); const [said, setSaid] = useState(""); const [answer, setAnswer] = useState("");
  const rec = useRef<MediaRecorder>(); const busy = useRef(false);
  const [recording, setRecording] = useState(false); const [hover, setHover] = useState(false); const [typing, setTyping] = useState(false);
  const mic0 = async () => {
    try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } }); }
    catch { void ipc("app:micSettings"); throw new Error("میکروفون باز نشد. در تنظیمات ویندوز که باز شد، دسترسی برنامه‌های دسکتاپ به میکروفون را روشن کن."); }
  };
  const toggle = async () => {
    if (rec.current?.state === "recording") return rec.current.stop();
    if (busy.current) return; busy.current = true;
    try {
      const stream = await mic0(); const r = new MediaRecorder(stream); rec.current = r; const parts: Blob[] = [];
      const ac = new AudioContext(); await ac.resume(); setRecording(true); const an = ac.createAnalyser(); ac.createMediaStreamSource(stream).connect(an); const buf = new Uint8Array(an.fftSize);
      let heard = false, quiet = Date.now(); const start = Date.now();
      const vad = setInterval(() => { an.getByteTimeDomainData(buf); if (buf.some((x) => Math.abs(x - 128) > 8)) { heard = true; quiet = Date.now(); } if ((heard && Date.now() - quiet > 1100) || Date.now() - start > 30000) r.stop(); }, 100);
      r.ondataavailable = (e) => parts.push(e.data);
      r.onstop = async () => {
        setRecording(false); if (!heard) { clearInterval(vad); stream.getTracks().forEach((t) => t.stop()); void ac.close(); busy.current = false; setState("صدایی نشنیدم"); return; }
        clearInterval(vad); stream.getTracks().forEach((t) => t.stop()); void ac.close();
        try { setState("تبدیل صدا به متن"); const text: string = await ipc("voice:transcribe", await toWav(new Blob(parts)), "wav"); setSaid(text); if (text) { setState("در حال انجام"); setAnswer(await ipc("voice:ask", text)); } setState("آماده"); }
        catch (e: any) { setState("خطا"); setAnswer(e.message); }
        busy.current = false;
      };
      setSaid(""); setAnswer(""); setState("گوش می‌دم"); r.start();
    } catch (e: any) { busy.current = false; setAnswer(e.message); }
  };
  const live = useRef<{ stop: () => void }>(); const [calling, setCalling] = useState(false);
  const call = async () => {
    if (live.current) { live.current.stop(); return; }
    let mic: MediaStream; try { mic = await mic0(); } catch (e: any) { setState("خطا"); setAnswer(e.message); return; }
    const inp = new AudioContext({ sampleRate: 16000 }); const out = new AudioContext({ sampleRate: 24000 }); let at = 0; let playing: AudioBufferSourceNode[] = []; let fresh = true;
    const node = inp.createScriptProcessor(2048, 1, 1); inp.createMediaStreamSource(mic).connect(node); node.connect(inp.destination);
    node.onaudioprocess = (e) => { const pcm = new Int16Array(e.inputBuffer.getChannelData(0).map((x) => x * 32767)); void ipc("voice:pcm", btoa(String.fromCharCode(...new Uint8Array(pcm.buffer)))); };
    const off = on("overlay:state", (p: any) => {
      if (p === "toggle") return;
      if (p.closed !== undefined) { live.current?.stop(); setState("تماس تمام شد"); if (p.closed) setAnswer(p.closed); return; }
      if (p.ready) setState("تماس زنده: صفحه دیده می‌شود 🔴");
      if (p.audio) { const pcm = new Int16Array(Uint8Array.from(atob(p.audio), (c) => c.charCodeAt(0)).buffer); const b = out.createBuffer(1, pcm.length, 24000); b.getChannelData(0).set(Float32Array.from(pcm, (x) => x / 32768)); const s = out.createBufferSource(); s.buffer = b; s.connect(out.destination); at = Math.max(at, out.currentTime); s.start(at); at += b.duration; playing.push(s); }
      if (p.interrupted) { playing.forEach((s) => s.stop()); playing = []; at = 0; }
      if (p.you) setSaid((t) => (fresh ? "" : t) + p.you); if (p.ai) { setAnswer((t) => (fresh ? "" : t) + p.ai); fresh = false; }
      if (p.turnEnd) fresh = true;
    });
    live.current = { stop: () => { live.current = undefined; setCalling(false); off(); node.disconnect(); mic.getTracks().forEach((t) => t.stop()); void inp.close(); void out.close(); void ipc("voice:liveStop"); } };
    setCalling(true); setSaid(""); setAnswer(""); setState("در حال وصل شدن");
    try { await ipc("voice:liveStart"); } catch (e: any) { live.current?.stop(); setState("خطا"); setAnswer(e.message); }
  };
  const [text, setText] = useState(""); const [working, setWorking] = useState(false); const [step, setStep] = useState("");
  const [asks, setAsks] = useState<AskRequest[]>([]); const [peek, setPeek] = useState(""); const box = useRef<HTMLDivElement>(null);
  const send = async () => {
    const q = text.trim(); if (!q || busy.current) return; busy.current = true;
    setText(""); setSaid(q); setAnswer(""); setState("در حال انجام"); void ipc("app:barFocus", false);
    try { setAnswer(await ipc("voice:ask", q)); setState("آماده"); } catch (e: any) { setState("خطا"); setAnswer(e.message); }
    busy.current = false;
  };
  const reply = (a: AskAnswer) => { void ipc("chat:answer", a); setAsks((l) => l.filter((x) => x.id !== a.id)); };
  const stop = () => { void ipc("chat:stop", "voicebar"); setAsks([]); };
  useEffect(() => on("chat:event", (e: ChatEvent) => {
    if (e.chatId !== "voicebar") return;
    if (e.type === "ask") setAsks((l) => [...l, e.req]);
    if (e.type === "start") setWorking(true);
    if (e.type === "tool" && e.status === "running") setStep(e.call.name);
    if (e.type === "done" || e.type === "error") { setWorking(false); setStep(""); setAsks([]); }
  }), []);
  // live preview while working (local only, no credit)
  useEffect(() => {
    if (!working) { setPeek(""); return; }
    let alive = true; let t: ReturnType<typeof setTimeout>;
    const tick = async () => { try { const p = await ipc("voice:peek"); if (alive) setPeek(p); } catch { /* no preview */ } if (alive) t = setTimeout(tick, 700); };
    void tick(); return () => { alive = false; clearTimeout(t); };
  }, [working]);
  const open = hover || typing || recording || calling || working || !!answer || asks.length > 0 || state === "خطا";
  const enter = () => { setHover(true); void ipc("app:barHit", true); }; const leave = () => { setHover(false); void ipc("app:barHit", false); };
  useEffect(() => { document.documentElement.style.background = document.body.style.background = "transparent"; return on("overlay:state", (p: any) => { if (p === "toggle") void toggle(); }); }, []);
  const round = "flex h-7 w-7 shrink-0 items-center justify-center rounded-full shadow-[0_2px_0_rgba(0,0,0,.18)] active:translate-y-[1px] active:shadow-none ";
  const btn = "rounded-full px-3 py-1.5 text-xs font-bold shadow-[0_3px_0_rgba(0,0,0,.18)] active:translate-y-[2px] active:shadow-none ";
  return (<div dir="rtl" className="flex justify-center pt-1.5">
    <div ref={box} onMouseEnter={enter} onMouseLeave={leave} style={{ width: open ? 390 : 170 }} className="transition-all duration-300 ease-out rounded-[22px] border border-white bg-gradient-to-b from-white to-slate-200 p-1.5 text-xs text-slate-800 shadow-[0_3px_0_#b9c2d0,0_6px_12px_rgba(0,0,0,.25),inset_0_1px_0_#fff]">
      <div className="flex items-center gap-1.5">
        <button onClick={() => void toggle()} title="صحبت کن (Ctrl+Shift+Space)" aria-label="صحبت" className={round + (recording ? "animate-pulse ring-4 ring-sky-300 " : "") + "bg-gradient-to-b from-sky-300 to-blue-600 text-white shadow-[0_2px_0_#1e40af]"}><Mic size={15} /></button>
        {open
          ? <input value={text} onChange={(e) => setText(e.target.value)} onPointerDown={(e) => { const el = e.currentTarget; setTyping(true); void ipc("app:barFocus", true).then(() => el.focus()); }} onBlur={() => { setTyping(false); void ipc("app:barFocus", false); }} onKeyDown={(e) => e.key === "Enter" && void send()} placeholder="بگو یا بنویس چه کار کنم…" className="h-7 min-w-0 flex-1 rounded-full bg-white px-3 text-slate-800 shadow-[inset_0_1px_3px_rgba(0,0,0,.18)] outline-none" />
          : <span className="flex-1 text-center font-bold text-slate-600">پارس</span>}
        {open && (working
          ? <button onClick={stop} title="توقف" aria-label="توقف" className={round + "bg-red-500 text-white"}><Square size={12} fill="currentColor" /></button>
          : <button onClick={() => void send()} title="بفرست" aria-label="بفرست" className={round + "bg-blue-600 text-white"}><ArrowUp size={15} /></button>)}
        {open && <button onClick={() => void call()} title={calling ? "قطع تماس" : "تماس زنده"} aria-label={calling ? "قطع تماس" : "تماس زنده"} className={round + (calling ? "bg-red-600 text-white" : "bg-white text-slate-700")}>{calling ? <PhoneOff size={14} /> : <Phone size={14} />}</button>}
      </div>
      {(state !== "آماده" || step) && <p className="mt-1 text-center text-[10px] text-slate-500">{state}{step && ` · ${step}`}</p>}
      {peek && <img src={peek} alt="" className="mx-auto mt-1 w-60 rounded-xl border border-slate-300 shadow" />}
      {said && open && <p className="mt-1 px-2 text-slate-500">{said}</p>}
      {answer && <div className="mt-1 flex items-start gap-1 px-2"><p className="max-h-40 flex-1 overflow-y-auto whitespace-pre-wrap">{answer}</p><button aria-label="بستن" onClick={() => { setAnswer(""); setSaid(""); setState("آماده"); }} className="text-slate-400"><X size={14} /></button></div>}
      {asks.map((a) => (<div key={a.id} className="mt-2 rounded-2xl bg-amber-50 p-2 shadow-inner">
        {a.kind === "ask" ? (a.questions || []).slice(0, 1).map((q) => (<div key={q.question}><p className="font-bold">{q.question}</p><div className="mt-1 flex flex-wrap gap-2">{(q.options || []).map((o) => <button key={o} className={btn + "bg-white"} onClick={() => reply({ id: a.id, answers: [o] })}>{o}</button>)}<button className={btn + "bg-slate-200"} onClick={() => reply({ id: a.id, skipped: true })}>رد کردن</button></div></div>))
          : (<><p className="font-bold">{a.title}</p><p className="max-h-20 overflow-y-auto text-xs text-slate-600">{a.detail}</p><div className="mt-1 flex gap-2">
            <button className={btn + "bg-emerald-600 text-white"} onClick={() => reply({ id: a.id, decision: a.kind === "permission" ? "once" : "allow" })}>اجازه می‌دم</button>
            {a.kind === "permission" && !a.sensitive && <button className={btn + "bg-white"} onClick={() => reply({ id: a.id, decision: "chat" })}>برای این گفتگو</button>}
            <button className={btn + "bg-slate-200"} onClick={() => reply({ id: a.id, decision: "deny" })}>نه</button></div></>)}
      </div>))}
    </div>
  </div>);
}
