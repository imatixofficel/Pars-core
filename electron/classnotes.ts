import fs from "node:fs";
import path from "node:path";
import { uid, dir, kvGet } from "./db";
import { broadcast } from "./bus";
import { stt } from "./media";
import { streamChat } from "./providers";
import { candidates } from "./chat";
import { allowFolder } from "./studio";

// Class notes: PARS ai listens to the online class (system audio), looks at the slides/board and writes organised notes by itself.
interface Sess { id: string; title: string; folder: string; lang: string; t0: number; chunks: number; transcript: string[]; pending: string[]; slideTexts: string[]; notes: string; slides: number; busy: boolean; lastErr: string }
const sessions = new Map<string, Sess>();
const safe = (s: string) => s.replace(/[\\/:*?"<>|]/g, "_").trim().slice(0, 60) || "class";
const mmss = (ms: number) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };

async function llm(system: string, user: string, images?: string[]): Promise<string> {
  const cands = candidates("auto", { vision: !!images?.length }); if (!cands.length) throw new Error("No model is available for writing notes. Pick or install a model first.");
  let last: any;
  for (const c of cands) {
    try { const r = await streamChat({ providerId: c.providerId, model: c.model, signal: new AbortController().signal, messages: [{ id: "s", role: "system", content: system, ts: 0 }, { id: "u", role: "user", content: user, attachments: images?.map((d, i) => ({ name: `slide${i}.jpg`, mime: "image/jpeg", dataUrl: d })), ts: 0 }], onToken() {}, onReasoning() {} } as any); if (r.content.trim()) return r.content.trim(); } catch (e) { last = e; }
  }
  throw last || new Error("The model returned nothing.");
}
const push = (s: Sess, status: string) => broadcast("classnotes:update", { id: s.id, chunks: s.chunks, slides: s.slides, notes: s.notes.slice(-6000), status, err: s.lastErr, folder: s.folder });

export function start(o: { title: string; base: string; lang?: string }) {
  allowFolder(o.base); const d = new Date(); const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}_${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
  const folder = path.join(o.base, `${safe(o.title)}_${stamp}`); fs.mkdirSync(path.join(folder, "slides"), { recursive: true });
  const s: Sess = { id: uid(), title: o.title || "Class", folder, lang: o.lang || "fa", t0: Date.now(), chunks: 0, transcript: [], pending: [], slideTexts: [], notes: "", slides: 0, busy: false, lastErr: "" };
  sessions.set(s.id, s); push(s, "listening"); return { id: s.id, folder };
}
const lang = (s: Sess) => (s.lang === "fa" ? "Persian (فارسی)" : s.lang === "en" ? "English" : "the same language as the class");
async function updateNotes(s: Sess, final = false) {
  if (s.busy || (!s.pending.length && !s.slideTexts.length && !final)) return; s.busy = true; push(s, "writing notes");
  try {
    const newTx = s.pending.splice(0).join("\n"); const slides = s.slideTexts.splice(0).join("\n---\n");
    const out = await llm(`You are an attentive, organised student taking excellent class notes. Write in ${lang(s)}. Output ONLY the updated notes in Markdown. Structure: "# <topic>", then "##" sections with short bullet points; put **definitions**, formulas, examples, names, dates, deadlines, homework and exam hints in clearly marked bullets (use "⚠" for homework/deadlines and "❓" for open questions). Merge the new information into the existing notes, never drop earlier important points, remove repetition, do not invent facts that were not said or shown.`,
      `Class: ${s.title}\n\nCURRENT NOTES:\n${s.notes || "(empty)"}\n\nNEW TRANSCRIPT:\n${newTx || "(none)"}\n${slides ? `\nTEXT SEEN ON SLIDES / BOARD:\n${slides}\n` : ""}`);
    s.notes = out; fs.writeFileSync(path.join(s.folder, "notes.md"), out, "utf8"); s.lastErr = "";
  } catch (e: any) { s.lastErr = String(e.message || e).slice(0, 200); s.pending.unshift(...[]); }
  s.busy = false; push(s, final ? "done" : "listening");
}
export async function audio(id: string, buf: ArrayBuffer) {
  const s = sessions.get(id); if (!s) throw new Error("Session not found."); const f = path.join(dir("tmp"), uid() + ".wav"); fs.writeFileSync(f, Buffer.from(buf));
  try { const text = (await stt(f, JSON.parse(kvGet("studio:stt") || '{"source":"local"}'))).trim(); s.chunks++; if (text.length > 3) { const line = `[${mmss(Date.now() - s.t0)}] ${text}`; s.transcript.push(line); s.pending.push(text); fs.appendFileSync(path.join(s.folder, "transcript.txt"), line + "\n", "utf8"); s.lastErr = ""; } }
  catch (e: any) { s.lastErr = "Speech-to-text failed: " + String(e.message || e).slice(0, 160); }
  finally { try { fs.unlinkSync(f); } catch { /* ignore */ } }
  push(s, "listening"); if (s.pending.join(" ").length > 900) void updateNotes(s);
}
export async function frame(id: string, dataUrl: string) {
  const s = sessions.get(id); if (!s) return; s.slides++; const file = path.join(s.folder, "slides", `slide_${String(s.slides).padStart(3, "0")}_${mmss(Date.now() - s.t0).replace(":", "-")}.jpg`); fs.writeFileSync(file, Buffer.from(dataUrl.split(",")[1] || "", "base64")); push(s, "listening");
  try { const t = await llm("Read this slide / whiteboard / shared screen from an online class. Return its important text exactly as written (keep the language), then one short line describing any diagram or image. If it is just a camera view of people, reply exactly: NONE.", "What is on the screen?", [dataUrl]); if (!/^NONE\b/i.test(t)) { s.slideTexts.push(`[${mmss(Date.now() - s.t0)}] ${t.slice(0, 1500)}`); fs.appendFileSync(path.join(s.folder, "slides.txt"), `${path.basename(file)}\n${t}\n\n`, "utf8"); } } catch { /* no vision model: the picture is still saved */ }
}
export async function stop(id: string) {
  const s = sessions.get(id); if (!s) throw new Error("Session not found."); push(s, "finishing"); while (s.busy) await new Promise((r) => setTimeout(r, 500)); await updateNotes(s, true);
  try { const sum = await llm(`You write the final study sheet of a class. Write in ${lang(s)}. Markdown. Sections: "## Summary" (5-8 lines), "## Key points", "## Definitions & formulas", "## Homework / deadlines / exam hints", "## Questions to ask the teacher". Use only the notes.`, s.notes || s.transcript.join("\n").slice(-12000)); fs.writeFileSync(path.join(s.folder, "summary.md"), sum, "utf8"); } catch { /* summary is optional */ }
  push(s, "done"); sessions.delete(id); return { folder: s.folder, notes: s.notes };
}
