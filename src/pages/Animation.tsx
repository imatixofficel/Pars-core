import { useState } from "react";
import { Clapperboard, FolderOpen, Play, Film, Wand2, Type } from "lucide-react";
import { ipc } from "@/lib/ipc";
import { useChat } from "@/store/chat";
import { useApp } from "@/store/app";

const SIZES: Record<string, { w: number; h: number; label: string }> = { "16:9": { w: 1920, h: 1080, label: "16:9  (YouTube)" }, "9:16": { w: 1080, h: 1920, label: "9:16  (Reels / Shorts)" }, "1:1": { w: 1080, h: 1080, label: "1:1  (Instagram)" } };

export default function Animation() {
  const DEF = { name: "", idea: "", lang: "fa", aspect: "16:9", scenes: "6", visualSite: "https://labs.google/fx/tools/flow", voiceSite: "https://elevenlabs.io", style: "", music: "", folder: "", font: "", subSize: "1", subColor: "#ffffff", subPos: "bottom", subBox: false, transition: "fade" };
  const [f, setF] = useState<typeof DEF>(() => { try { return { ...DEF, ...JSON.parse(localStorage.getItem("anim_form") || "{}") }; } catch { return DEF; } });
  const [busy, setBusy] = useState(false); const [res, setRes] = useState<{ file?: string; seconds?: number; err?: string }>({});
  const { newChat, send } = useChat(); const go = useApp((s) => s.go); const set = (k: string, v: any) => { const n = { ...f, [k]: v }; setF(n); try { localStorage.setItem("anim_form", JSON.stringify({ ...n, name: "", idea: "" })); } catch { /* ignore */ } };
  const sz = SIZES[f.aspect];
  const start = async () => {
    const list: any[] = await ipc("agents:list"); const base = { name: "Animator", role: "Animation director", systemPrompt: "You are a careful animation director. You plan scenes, produce images/videos and voices (in websites or Studio models) and assemble the final video with animation_build. You never type passwords: the user logs in once in the small browser window.", tools: ["web", "docs", "memory", "files", "browser", "apps", "media"], memory: true, maxSteps: 250, workFolder: f.folder };
    let ag = list.find((a) => a.role === "Animation director"); await ipc("agents:save", { ...(ag || {}), ...base }); ag = (await ipc("agents:list")).find((a: any) => a.role === "Animation director");
    let fontPath = ""; let musicPath = ""; try { if (f.font) fontPath = await ipc("project:copyIn", f.folder, f.font, "fonts"); if (f.music) musicPath = await ipc("project:copyIn", f.folder, f.music, "assets"); } catch { /* keep going without them */ }
    const subStyle = { ...(fontPath ? { fontFile: fontPath } : {}), size: Number(f.subSize) || 1, color: f.subColor, position: f.subPos, box: f.subBox };
    const prompt = `بساز: انیمیشن «${f.name || "بدون اسم"}»
ایده / متن: ${f.idea}
زبان گفتار و زیرنویس: ${f.lang === "fa" ? "فارسی" : "English"}
نسبت و اندازه: ${f.aspect} (${sz.w}x${sz.h})
تعداد صحنه: حدود ${f.scenes}
سایت ساخت عکس و ویدیو: ${f.visualSite}
سایت ساخت صدا: ${f.voiceSite}
${f.style ? "STYLE GUIDE for every image/video prompt (copy it word for word into each prompt so all scenes look consistent): " + f.style + "\n" : ""}${musicPath ? "Background music file: " + musicPath + "\n" : ""}Subtitle style: pass this exact object as subtitleStyle to animation_build: ${JSON.stringify(subStyle)}
Transitions between scenes: ${f.transition}
پوشه‌ی پروژه: ${f.folder}

Follow your animation production guide now, from planning to final.mp4 with width ${sz.w} and height ${sz.h} and transition ${f.transition}. Save everything inside the project folder. Do not stop until the video is built.`;
    const id = await newChat({ agentId: ag.id, title: "🎬 " + (f.name || "Animation") }); void id; void send(prompt, { agentId: ag.id }); go("chat");
  };
  const build = async () => { setBusy(true); setRes({}); try { setRes(await ipc("animation:build", f.folder)); } catch (e: any) { setRes({ err: String(e.message || e).replace(/^Error invoking remote method '[^']+': /, "") }); } setBusy(false); };
  return (
    <div className="flex-1 overflow-y-auto p-6"><div className="mx-auto max-w-3xl space-y-4">
      <h1 className="flex items-center gap-2 text-xl font-semibold"><Clapperboard size={20} />انیمیشن‌سازی</h1>
      <p className="text-sm text-muted">ایده‌ات رو بگو. ایجنت خودش توی مرورگر کوچیک داخل برنامه می‌ره سایت ساخت عکس/ویدیو و صدا، صحنه‌ها رو می‌سازه، دانلود می‌کنه و با برش‌های تمیز، صدا و زیرنویس یه ویدیوی نهایی تحویل می‌ده. بار اول فقط باید توی پنجره‌ی کوچیک خودت وارد حسابت بشی (رمز رو هیچ‌وقت ایجنت نمی‌زنه).</p>
      <div className="card space-y-3 p-4">
        <input dir="auto" className="input" placeholder="اسم پروژه / Project name" value={f.name} onChange={(e) => set("name", e.target.value)} />
        <textarea dir="auto" className="input min-h-28" placeholder="ایده یا متن داستان / Idea or story (what should the animation be about?)" value={f.idea} onChange={(e) => set("idea", e.target.value)} />
        <div className="grid grid-cols-3 gap-2">
          <select className="input" value={f.lang} onChange={(e) => set("lang", e.target.value)}><option value="fa">فارسی</option><option value="en">English</option></select>
          <select className="input" value={f.aspect} onChange={(e) => set("aspect", e.target.value)}>{Object.entries(SIZES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
          <input dir="ltr" className="input" placeholder="Scenes" value={f.scenes} onChange={(e) => set("scenes", e.target.value.replace(/\D/g, ""))} />
        </div>
        <input dir="ltr" className="input" placeholder="Image/video site" value={f.visualSite} onChange={(e) => set("visualSite", e.target.value)} />
        <input dir="ltr" className="input" placeholder="Voice site" value={f.voiceSite} onChange={(e) => set("voiceSite", e.target.value)} />
        <textarea dir="auto" className="input min-h-20" placeholder="استایل تصویر (کتاب سبک): مثلاً «نقاشی آبرنگ، رنگ‌های گرم، شخصیت اصلی: پسر ۱۰ ساله با کت قرمز، نمای سینمایی». ایجنت همین رو توی تک‌تک پرامپت‌ها کپی می‌کنه تا همه‌ی صحنه‌ها هم‌سبک بشن." value={f.style} onChange={(e) => set("style", e.target.value)} />
        <div className="flex gap-2"><input dir="ltr" className="input" placeholder="Background music file (optional)" value={f.music} onChange={(e) => set("music", e.target.value)} /><button className="btn-outline shrink-0" onClick={async () => { const p = await ipc("audio:pick"); if (p) set("music", p); }}>Music</button></div>
        <div className="space-y-2 rounded-xl border border-line p-3">
          <p className="flex items-center gap-2 text-sm font-medium"><Type size={15} />استایل زیرنویس</p>
          <div className="flex gap-2"><input dir="ltr" className="input" placeholder="Font file (.ttf / .otf) - your own font" value={f.font} onChange={(e) => set("font", e.target.value)} /><button className="btn-outline shrink-0" onClick={async () => { const p = await ipc("font:pick"); if (p) set("font", p); }}>Font</button></div>
          <div className="grid grid-cols-4 gap-2 text-xs">
            <label className="space-y-1"><span className="text-muted">اندازه</span><input type="number" step="0.1" min="0.5" max="2.5" className="input" value={f.subSize} onChange={(e) => set("subSize", e.target.value)} /></label>
            <label className="space-y-1"><span className="text-muted">رنگ</span><input type="color" className="input !p-1" value={f.subColor} onChange={(e) => set("subColor", e.target.value)} /></label>
            <label className="space-y-1"><span className="text-muted">جای متن</span><select className="input" value={f.subPos} onChange={(e) => set("subPos", e.target.value)}><option value="bottom">پایین</option><option value="middle">وسط</option><option value="top">بالا</option></select></label>
            <label className="space-y-1"><span className="text-muted">کادر پشتش</span><select className="input" value={f.subBox ? "1" : "0"} onChange={(e) => set("subBox", e.target.value === "1")}><option value="0">ندارد</option><option value="1">دارد</option></select></label>
          </div>
          <label className="flex items-center gap-2 text-xs"><span className="text-muted">برش بین صحنه‌ها:</span><select className="input !w-auto" value={f.transition} onChange={(e) => set("transition", e.target.value)}><option value="fade">نرم (fade)</option><option value="cut">تیز (cut)</option></select></label>
        </div>
        <div className="flex gap-2"><input dir="ltr" className="input" placeholder="C:\Projects\my-animation" value={f.folder} onChange={(e) => set("folder", e.target.value)} /><button className="btn-outline shrink-0" onClick={async () => { const p = await ipc("app:pickFolder"); if (p) set("folder", p); }}><FolderOpen size={15} />Folder</button></div>
        <button className="btn-primary w-full" disabled={!f.idea.trim() || !f.folder.trim()} onClick={start}><Play size={15} />شروع ساخت / Start production</button>
      </div>
      <div className="card space-y-2 p-4">
        <p className="flex items-center gap-2 text-sm font-medium"><Wand2 size={15} />ساخت دستی ویدیو از storyboard.json</p>
        <p className="text-xs text-muted">اگه خودت عکس/ویدیو/صدا آماده کردی، توی پوشه‌ی پروژه یه فایل storyboard.json بذار و اینجا بزن. (ایجنت هم همین فایل رو می‌نویسه.)</p>
        <pre dir="ltr" className="overflow-x-auto rounded-lg bg-fg/5 p-2 text-[11px]">{`{ "width": 1920, "height": 1080, "transition": "fade",
  "subtitleStyle": { "fontFile": "fonts/MyFont.ttf", "size": 1.2, "color": "#ffffff", "position": "bottom", "box": false },
  "scenes": [
  { "image": "assets/s1.png", "audio": "assets/s1.mp3", "text": "متن زیرنویس" },
  { "video": "assets/s2.mp4", "text": "Scene two", "duration": 5 } ] }`}</pre>
        <button className="btn-outline" disabled={!f.folder || busy} onClick={build}><Film size={15} />{busy ? "در حال ساخت..." : "Build video"}</button>
        {res.file && <div className="rounded-lg border border-line p-2 text-sm"><p>✅ {res.seconds}s</p><p dir="ltr" className="break-all text-xs text-muted">{res.file}</p><button className="btn-primary mt-2 !py-1 text-xs" onClick={() => ipc("animation:open", f.folder)}><FolderOpen size={13} />Open folder</button></div>}
        {res.err && <p dir="auto" className="whitespace-pre-wrap text-xs text-danger">{res.err}</p>}
      </div>
    </div></div>
  );
}
