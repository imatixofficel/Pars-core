import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Settings2 } from "lucide-react";
import { ipc } from "@/lib/ipc";
import { useChat } from "@/store/chat";
import { useApp } from "@/store/app";
import { mediaUrl } from "@/lib/utils";

type St = "off" | "listening" | "hearing" | "thinking" | "speaking";
const LABEL: Record<St, string> = { off: "برای شروع صحبت، دکمه‌ی میکروفون رو بزن", listening: "دارم گوش می‌دم...", hearing: "می‌شنوم...", thinking: "دارم فکر می‌کنم...", speaking: "دارم جواب می‌دم (وسط حرفم بپر)" };
const COLOR: Record<St, string> = { off: "59,130,246", listening: "59,130,246", hearing: "34,211,238", thinking: "167,139,250", speaking: "52,211,153" };

async function toWav16k(blob: Blob): Promise<ArrayBuffer> {
  const ac = new AudioContext(); const buf = await ac.decodeAudioData(await blob.arrayBuffer()); const off = new OfflineAudioContext(1, Math.ceil(buf.duration * 16000), 16000); const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start(); const r = (await off.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + r.length * 2)); const w = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); out.setUint32(4, 36 + r.length * 2, true); w(8, "WAVEfmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, 16000, true); out.setUint32(28, 32000, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); w(36, "data"); out.setUint32(40, r.length * 2, true);
  r.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true)); void ac.close(); return out.buffer;
}
const clean = (t: string) => t.replace(/```[\s\S]*?```/g, " ").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/https?:\/\/\S+/g, "").replace(/[*_`#>~|]/g, "").replace(/\s+/g, " ").trim();

export default function VoiceChat() {
  const [st, setSt] = useState<St>("off"); const [me, setMe] = useState(""); const [ai, setAi] = useState(""); const [err, setErr] = useState("");
  const stRef = useRef<St>("off"); const orb = useRef<HTMLDivElement>(null); const ring = useRef<HTMLDivElement>(null); const stop = useRef<() => void>(() => {});
  const go = useApp((s) => s.go); const setState = (s: St) => { stRef.current = s; setSt(s); };
  useEffect(() => () => stop.current(), []);

  const speak = async (text: string) => {
    const t = clean(text); if (!t) return; const fa = /[\u0600-\u06FF]/.test(t); const lang = fa ? "fa-IR" : "en-US"; const voices = speechSynthesis.getVoices(); const v = voices.find((x) => x.lang.toLowerCase().startsWith(lang.slice(0, 2)));
    if (v) {
      const parts = t.split(/(?<=[.!?؟۔\n])\s+/).filter(Boolean);
      await new Promise<void>((res) => { speechSynthesis.cancel(); parts.forEach((p, i) => { const u = new SpeechSynthesisUtterance(p); u.voice = v; u.lang = v.lang; u.rate = 1.03; if (i === parts.length - 1) { u.onend = () => res(); u.onerror = () => res(); } speechSynthesis.speak(u); }); });
      return;
    }
    try { const f = await ipc("studio:tts", t.slice(0, 1200)); await new Promise<void>((res) => { const a = new Audio(mediaUrl(f)); a.onended = () => res(); a.onerror = () => res(); void a.play().catch(() => res()); stop.current = ((old) => () => { a.pause(); old(); })(stop.current); }); }
    catch { setErr("صدایی برای خوندن جواب پیدا نشد. توی «استودیو» یه مدل تبدیل متن به صدا انتخاب کن."); }
  };

  const start = async () => {
    setErr(""); let media: MediaStream;
    try { media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch { setErr("به میکروفون دسترسی نداریم."); return; }
    const ac = new AudioContext(); const an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(media).connect(an); const data = new Uint8Array(an.fftSize);
    let rec: MediaRecorder | null = null; let parts: Blob[] = []; let recStart = 0; let lastVoice = 0; let alive = true; let raf = 0; let loud = 0; let chatId = useChat.getState().activeId;
    const TH = 0.04;
    const level = () => { an.getByteTimeDomainData(data); let s = 0; for (const d of data) { const x = (d - 128) / 128; s += x * x; } return Math.sqrt(s / data.length); };
    const beginRec = () => { if (rec) return; parts = []; rec = new MediaRecorder(media); rec.ondataavailable = (e) => parts.push(e.data); rec.start(); recStart = Date.now(); setState("hearing"); };
    const finish = async () => {
      if (!rec) return; const r = rec; rec = null; const long = Date.now() - recStart > 500; await new Promise<void>((res) => { r.onstop = () => res(); r.stop(); }); if (!long) { setState("listening"); return; }
      setState("thinking");
      try {
        const txt = String(await ipc("voice:transcribe", await toWav16k(new Blob(parts)), "wav")).trim(); if (!txt) { setState("listening"); return; }
        setMe(txt); setAi("");
        if (!chatId) chatId = await useChat.getState().newChat({ title: "گفتگوی صوتی" });
        const id = chatId!; await useChat.getState().send(txt, { voice: true });
        await new Promise<void>((res) => { if (!useChat.getState().streaming[id]) return res(); const un = useChat.subscribe((s) => { if (!s.streaming[id]) { un(); res(); } }); setTimeout(() => { un(); res(); }, 600000); });
        if (!alive) return; const msgs = await ipc("chat:messages", id); const last = [...msgs].reverse().find((m: any) => m.role === "assistant" && (m.content || m.error)); const reply = last?.error ? "یه خطا پیش اومد." : last?.content || ""; setAi(reply);
        if (reply && alive) { setState("speaking"); await speak(reply); }
      } catch (e: any) { setErr(String(e.message || e)); }
      if (alive) setState("listening");
    };
    const tick = () => {
      if (!alive) return; const lv = level(); const s = stRef.current; const now = Date.now();
      if (orb.current) orb.current.style.transform = `scale(${1 + Math.min(lv * 5, 0.55) + (s === "thinking" ? Math.sin(now / 250) * 0.05 : 0) + (s === "speaking" ? Math.sin(now / 130) * 0.06 : 0)})`;
      if (ring.current) ring.current.style.transform = `scale(${1.25 + Math.min(lv * 9, 0.9)})`;
      if (s === "listening" || s === "hearing") { if (lv > TH) { lastVoice = now; beginRec(); } else if (rec && now - lastVoice > 1100) void finish(); }
      if (s === "speaking") { loud = lv > TH * 3 ? loud + 1 : 0; if (loud > 4) { speechSynthesis.cancel(); loud = 0; lastVoice = now; beginRec(); } } // you can interrupt the answer by talking
      raf = requestAnimationFrame(tick);
    };
    stop.current = () => { alive = false; cancelAnimationFrame(raf); try { rec?.stop(); } catch { /* ignore */ } media.getTracks().forEach((t) => t.stop()); void ac.close(); speechSynthesis.cancel(); setState("off"); };
    setState("listening"); tick();
  };
  const toggle = () => { if (stRef.current === "off") void start(); else stop.current(); };
  const c = COLOR[st];
  return (
    <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden" style={{ background: `radial-gradient(ellipse at 50% 40%, rgba(${c},0.18), rgba(12,12,16,1) 65%)`, transition: "background 0.6s" }}>
      <button className="btn-ghost absolute end-4 top-4 text-xs" onClick={() => go("studio")}><Settings2 size={14} />صدا / Studio</button>
      <div className="relative flex h-72 w-72 items-center justify-center">
        <div ref={ring} className="absolute h-44 w-44 rounded-full" style={{ border: `2px solid rgba(${c},0.35)`, transition: "transform 0.12s, border-color 0.6s" }} />
        <div ref={orb} className="h-44 w-44 rounded-full" style={{ background: `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.95), rgba(${c},0.95) 38%, rgba(${c},0.35) 72%, rgba(${c},0.05))`, boxShadow: `0 0 90px 22px rgba(${c},0.45), inset 0 0 40px rgba(255,255,255,0.25)`, transition: "transform 0.08s linear, background 0.6s, box-shadow 0.6s" }} />
      </div>
      <p className="mt-2 text-sm text-muted">{LABEL[st]}</p>
      <button onClick={toggle} className="mt-6 flex h-16 w-16 items-center justify-center rounded-full text-white shadow-xl transition-transform hover:scale-105" style={{ background: st === "off" ? "linear-gradient(135deg,#3b82f6,#2563eb)" : "linear-gradient(135deg,#ef4444,#dc2626)" }}>{st === "off" ? <Mic size={26} /> : <MicOff size={26} />}</button>
      <div className="mt-8 w-full max-w-xl space-y-2 px-6 text-center">
        {me && <p dir="auto" className="rounded-xl bg-fg/5 px-4 py-2 text-sm text-muted">{me}</p>}
        {ai && <p dir="auto" className="max-h-40 overflow-y-auto rounded-xl border border-line bg-card px-4 py-2 text-sm">{ai}</p>}
        {err && <p dir="auto" className="text-xs text-danger">{err}</p>}
      </div>
    </div>
  );
}
