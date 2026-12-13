import { useEffect, useRef, useState } from "react";
import { NotebookPen, Square, Play, FolderOpen, ShieldAlert } from "lucide-react";
import { ipc, on } from "@/lib/ipc";

const CHUNK_MS = 40000, FRAME_MS = 20000;
async function toWav16k(blob: Blob): Promise<ArrayBuffer> {
  const ac = new AudioContext(); const buf = await ac.decodeAudioData(await blob.arrayBuffer()); const off = new OfflineAudioContext(1, Math.ceil(buf.duration * 16000), 16000); const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start(); const r = (await off.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + r.length * 2)); const w = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); out.setUint32(4, 36 + r.length * 2, true); w(8, "WAVEfmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, 16000, true); out.setUint32(28, 32000, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); w(36, "data"); out.setUint32(40, r.length * 2, true);
  r.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true)); void ac.close(); return out.buffer;
}
const rms = (wav: ArrayBuffer) => { const d = new Int16Array(wav, 44); let s = 0; const step = 8; let n = 0; for (let i = 0; i < d.length; i += step) { const x = d[i] / 32768; s += x * x; n++; } return Math.sqrt(s / Math.max(n, 1)); };
const load = (k: string, d: string) => { try { return localStorage.getItem("cn_" + k) ?? d; } catch { return d; } };
const save = (k: string, v: string) => { try { localStorage.setItem("cn_" + k, v); } catch { /* ignore */ } };

export default function ClassNotes() {
  const [title, setTitle] = useState(load("title", "")); const [base, setBase] = useState(load("base", "")); const [lang, setLang] = useState(load("lang", "fa")); const [mic, setMic] = useState(load("mic", "0") === "1");
  const [run, setRun] = useState(false); const [st, setSt] = useState({ status: "", chunks: 0, slides: 0, notes: "", err: "", folder: "" }); const [err, setErr] = useState(""); const [done, setDone] = useState<{ folder: string } | null>(null);
  const level = useRef<HTMLDivElement>(null); const stopFn = useRef<() => Promise<void>>(async () => {}); const sid = useRef("");
  useEffect(() => on("classnotes:update", (p) => { if (p.id === sid.current) setSt({ status: p.status, chunks: p.chunks, slides: p.slides, notes: p.notes, err: p.err, folder: p.folder }); }), []);
  useEffect(() => () => { void stopFn.current(); }, []);

  const start = async () => {
    setErr(""); setDone(null); save("title", title); save("base", base); save("lang", lang); save("mic", mic ? "1" : "0");
    let stream: MediaStream; try { stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }); } catch (e: any) { setErr("نتونستم صفحه و صدای سیستم رو بگیرم: " + (e.message || e)); return; }
    const aTracks = stream.getAudioTracks(); if (!aTracks.length) { stream.getTracks().forEach((t) => t.stop()); setErr("صدای سیستم قابل ضبط نیست (این قابلیت روی ویندوز کار می‌کنه)."); return; }
    const ac = new AudioContext(); const dest = ac.createMediaStreamDestination(); const sys = ac.createMediaStreamSource(new MediaStream(aTracks)); sys.connect(dest); const an = ac.createAnalyser(); an.fftSize = 512; sys.connect(an); let micStream: MediaStream | undefined;
    if (mic) { try { micStream = await navigator.mediaDevices.getUserMedia({ audio: true }); ac.createMediaStreamSource(micStream).connect(dest); } catch { /* no mic: only the class sound */ } }
    const s = await ipc("classnotes:start", { title: title || "کلاس", base, lang }); sid.current = s.id; setSt({ status: "listening", chunks: 0, slides: 0, notes: "", err: "", folder: s.folder }); setRun(true);
    let alive = true; const handles: Promise<void>[] = []; let rec: MediaRecorder | null = null; let raf = 0; const d8 = new Uint8Array(an.fftSize);
    const handle = async (parts: Blob[]) => { try { const blob = new Blob(parts); if (blob.size < 3000) return; const wav = await toWav16k(blob); if (rms(wav) < 0.004) return; await ipc("classnotes:audio", s.id, wav); } catch { /* skip a bad chunk */ } };
    const cycle = () => { if (!alive) return; const parts: Blob[] = []; const r = new MediaRecorder(dest.stream); rec = r; r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); }; r.onstop = () => { if (alive) cycle(); handles.push(handle(parts)); }; r.start(); setTimeout(() => { if (r.state === "recording") r.stop(); }, CHUNK_MS); };
    cycle();
    const video = document.createElement("video"); video.muted = true; video.srcObject = new MediaStream(stream.getVideoTracks()); await video.play().catch(() => {}); const cv = document.createElement("canvas"); const sm = document.createElement("canvas"); sm.width = 32; sm.height = 18; let prev: Uint8ClampedArray | null = null;
    const grab = async () => { if (!alive || !video.videoWidth) return; cv.width = 1280; cv.height = Math.round((1280 * video.videoHeight) / video.videoWidth); cv.getContext("2d")!.drawImage(video, 0, 0, cv.width, cv.height); const sc = sm.getContext("2d")!; sc.drawImage(video, 0, 0, 32, 18); const px = sc.getImageData(0, 0, 32, 18).data; let diff = 0; if (prev) for (let i = 0; i < px.length; i += 4) diff += Math.abs(px[i] - prev[i]) + Math.abs(px[i + 1] - prev[i + 1]) + Math.abs(px[i + 2] - prev[i + 2]); const changed = !prev || diff / (32 * 18 * 3) > 6; prev = px; if (changed) await ipc("classnotes:frame", s.id, cv.toDataURL("image/jpeg", 0.72)); };
    const fi = setInterval(() => void grab(), FRAME_MS); setTimeout(() => void grab(), 3000);
    const tick = () => { if (!alive) return; an.getByteTimeDomainData(d8); let sum = 0; for (const x of d8) { const v = (x - 128) / 128; sum += v * v; } if (level.current) level.current.style.width = Math.min(100, Math.sqrt(sum / d8.length) * 400) + "%"; raf = requestAnimationFrame(tick); }; tick();
    const finish = async () => {
      if (!alive) return; alive = false; clearInterval(fi); cancelAnimationFrame(raf); setRun(false);
      try { rec?.state === "recording" && rec.stop(); } catch { /* ignore */ } await new Promise((r) => setTimeout(r, 400)); await Promise.all(handles);
      stream.getTracks().forEach((t) => t.stop()); micStream?.getTracks().forEach((t) => t.stop()); void ac.close();
      try { const r = await ipc("classnotes:stop", s.id); setDone({ folder: r.folder }); } catch (e: any) { setErr(String(e.message || e)); }
    };
    stopFn.current = finish; stream.getVideoTracks()[0]?.addEventListener("ended", () => void finish());
  };
  const pretty: Record<string, string> = { listening: "دارم گوش می‌دم", "writing notes": "دارم یادداشت می‌نویسم", finishing: "دارم جمع‌بندی می‌کنم", done: "تموم شد" };
  return (
    <div className="flex-1 overflow-y-auto p-6"><div className="mx-auto grid max-w-6xl gap-4 lg:grid-cols-[360px_1fr]">
      <div className="space-y-3">
        <h1 className="flex items-center gap-2 text-xl font-semibold"><NotebookPen size={20} />حضور در کلاس آنلاین</h1>
        <p className="text-sm text-muted">کلاس آنلاینت رو (Zoom، Meet، Skype ...) مثل همیشه باز کن و اینجا شروع رو بزن. PARS ai صدای کلاس رو گوش می‌ده، صفحه‌ی اسلاید/تخته رو می‌خونه و خودش یادداشت مرتب می‌نویسه. آخرش هم خلاصه، نکته‌ها و تکلیف‌ها رو جدا می‌ده.</p>
        <div className="card space-y-2 p-3">
          <input dir="auto" className="input" placeholder="اسم کلاس / Class name" value={title} onChange={(e) => setTitle(e.target.value)} disabled={run} />
          <div className="flex gap-2"><input dir="ltr" className="input" placeholder="C:\Notes" value={base} onChange={(e) => setBase(e.target.value)} disabled={run} /><button className="btn-outline shrink-0" disabled={run} onClick={async () => { const p = await ipc("app:pickFolder"); if (p) setBase(p); }}><FolderOpen size={15} /></button></div>
          <select className="input" value={lang} onChange={(e) => setLang(e.target.value)} disabled={run}><option value="fa">زبان یادداشت: فارسی</option><option value="en">Notes language: English</option><option value="auto">همزبان با کلاس / same as class</option></select>
          <label className="flex items-center justify-between text-sm"><span>صدای میکروفون من هم ضبط بشه</span><input type="checkbox" checked={mic} onChange={(e) => setMic(e.target.checked)} disabled={run} /></label>
          {!run ? <button className="btn-primary w-full" disabled={!base.trim()} onClick={start}><Play size={15} />شروع گوش دادن</button> : <button className="btn-primary w-full !bg-red-600" onClick={() => void stopFn.current()}><Square size={15} />پایان کلاس و ساخت خلاصه</button>}
          {run && <div><div className="h-2 overflow-hidden rounded-full bg-fg/10"><div ref={level} className="h-full rounded-full bg-accent transition-[width] duration-100" /></div><p className="mt-1 text-xs text-muted">{pretty[st.status] || st.status} · {st.chunks} بخش صدا · {st.slides} اسلاید</p></div>}
          {(err || st.err) && <p dir="auto" className="text-xs text-danger">{err || st.err}</p>}
          {done && <div className="rounded-lg border border-line p-2 text-sm"><p>✅ یادداشت‌ها آماده‌ست (notes.md، summary.md، transcript.txt، slides)</p><button className="btn-primary mt-2 !py-1 text-xs" onClick={() => ipc("animation:open", done.folder)}><FolderOpen size={13} />باز کردن پوشه</button></div>}
        </div>
        <div className="flex gap-2 rounded-xl border border-line p-3 text-xs text-muted"><ShieldAlert size={16} className="mt-0.5 shrink-0 text-accent" /><p>ضبط کلاس فقط وقتی درسته که معلم/دانشگاه اجازه داده باشه. صدا و تصویر روی همین کامپیوتر پردازش می‌شن. ولی اگه مدل آنلاین انتخاب کرده باشی، متن کلاس برای نوشتن یادداشت به سرور اون مدل فرستاده می‌شه. برنامه باید باز بمونه و کامپیوتر خاموش نشه. اگه Whisper (تبدیل صدا به متن) رو توی «استودیو» تنظیم نکرده باشی، گوش دادن کار نمی‌کنه.</p></div>
      </div>
      <div className="card min-h-[480px] p-4"><p className="mb-2 text-sm font-medium">یادداشت زنده</p><pre dir="auto" className="max-h-[70vh] overflow-y-auto whitespace-pre-wrap text-sm leading-7">{st.notes || (run ? "هنوز یادداشتی ننوشتم. چند دقیقه‌ی اول صبر کن..." : "اینجا یادداشت‌ها نشون داده می‌شن.")}</pre></div>
    </div></div>
  );
}
