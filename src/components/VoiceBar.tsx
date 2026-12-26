import { useEffect, useRef, useState } from "react";
import { ipc, on } from "@/lib/ipc";

// Floating island: listens, shows what you said, answers in place.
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
  const [state, setState] = useState("آماده (Ctrl+Shift+Space)"); const [said, setSaid] = useState(""); const [answer, setAnswer] = useState("");
  const rec = useRef<MediaRecorder>(); const busy = useRef(false);
  const toggle = async () => {
    if (rec.current?.state === "recording") return rec.current.stop();
    if (busy.current) return; busy.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); const r = new MediaRecorder(stream); rec.current = r; const parts: Blob[] = [];
      const ac = new AudioContext(); const an = ac.createAnalyser(); ac.createMediaStreamSource(stream).connect(an); const buf = new Uint8Array(an.fftSize);
      let heard = false, quiet = Date.now(); const start = Date.now();
      const vad = setInterval(() => { an.getByteTimeDomainData(buf); if (buf.some((x) => Math.abs(x - 128) > 8)) { heard = true; quiet = Date.now(); } if ((heard && Date.now() - quiet > 1100) || Date.now() - start > 30000) r.stop(); }, 100);
      r.ondataavailable = (e) => parts.push(e.data);
      r.onstop = async () => {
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
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } });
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
  useEffect(() => { document.documentElement.style.background = document.body.style.background = "transparent"; return on("overlay:state", (p: any) => { if (p === "toggle") void toggle(); }); }, []);
  return (<div dir="rtl" className="p-2"><div className="rounded-3xl bg-black/85 p-3 text-sm text-white">
    <button onClick={() => void toggle()} className="mx-auto flex items-center gap-2"><span className="h-5 w-5 rounded-full bg-gradient-to-br from-sky-300 to-blue-600" />{state}</button>
    <button onClick={() => void call()} className={"mx-auto mt-2 block rounded-full px-4 py-1 " + (calling ? "bg-red-600" : "bg-blue-600")}>{calling ? "قطع تماس" : "تماس زنده"}</button>
    {said && <p className="mt-2 text-white/60">{said}</p>}{answer && <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap">{answer}</p>}
  </div></div>);
}
