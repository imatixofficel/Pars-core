import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { Notification } from "electron";
import type { GenCardState } from "../shared/types";
import { dir, uid, get, put } from "./db";
import { emitChat } from "./bus";
import { getRaw, proxyJson, cloudflareRun } from "./providers";
import { kvGet } from "./db";
import { hasKey } from "./secrets";
import { ensureRuntime, installed, type InstalledModel } from "./local";
import { startRun, endRun } from "./control";

const ASPECT: Record<string, { api: string; w: number; h: number }> = {
  "1:1": { api: "1024x1024", w: 512, h: 512 }, "3:4": { api: "1024x1536", w: 512, h: 704 }, "4:3": { api: "1536x1024", w: 704, h: 512 },
  "9:16": { api: "1024x1536", w: 448, h: 768 }, "16:9": { api: "1536x1024", w: 768, h: 448 },
};
export const gens = new Map<string, AbortController>();
export const cancelGen = (id: string) => gens.get(id)?.abort();
export interface GenReq { kind: "image" | "video"; prompt: string; aspect?: string; seed?: number; steps?: number; count?: number; source: "local" | "api"; providerId?: string; model?: string; localModelId?: string; chatId: string; msgId: string; label?: string }

/** The picture maker to use: the one chosen in Studio, else a local model, else the free Cloudflare one. */
export function defaultImage(): any {
  const chosen = JSON.parse(kvGet("studio:image") || "null"); if (chosen) return chosen;
  if (installed().some((m) => m.kind === "image")) return { source: "local" };
  if (hasKey("cloudflare")) return { source: "api", providerId: "cloudflare", model: "@cf/black-forest-labs/flux-1-schnell" };
  return null;
}
export async function generate(r: GenReq): Promise<GenCardState> {
  const id = uid(); const aspect = r.aspect || (r.kind === "video" ? "16:9" : "3:4"); const ac = new AbortController(); gens.set(id, ac);
  const run = startRun("gen:" + id, r.chatId, "generation", ac.signal);
  let st: GenCardState = { id, kind: r.kind, aspect: aspect.replace(":", "/"), progress: 0, estimated: true, label: r.kind === "video" ? "Preparing..." : "Sketching it out...", status: "running", prompt: r.prompt };
  const push = (p: Partial<GenCardState>) => { st = { ...st, ...p }; emitChat({ chatId: r.chatId, type: "gen", msgId: r.msgId, gen: st }); if (st.status !== "running") { const k = `msg_${r.chatId}`; const m = get<any>(k, r.msgId); if (m) put(k, { ...m, gens: [...(m.gens || []).filter((x: any) => x.id !== st.id), st] }, m.ts); } };
  push({});
  try {
    let out: string;
    if (r.kind === "image" && r.source === "local") out = await localImage(r, aspect, ac.signal, push, run);
    else if (r.kind === "image") out = await apiImage(r, aspect, ac.signal, push);
    else if (r.source === "api") out = await apiVideo(r, aspect, ac.signal, push);
    else throw new Error("Local video generation is not implemented yet (LTX-Video needs a ComfyUI-class runtime). Choose an API video provider in Studio.");
    push({ progress: 100, estimated: false, status: "done", outputPath: out, label: "Done" });
    if (Notification.isSupported()) new Notification({ title: "PARS ai", body: r.kind === "video" ? "Video is ready" : "Image is ready" }).show();
  } catch (e: any) { const stopped = ac.signal.aborted; push({ status: stopped ? "canceled" : "error", error: stopped ? undefined : String(e.message || e), label: stopped ? "Canceled" : "Failed" }); }
  finally { gens.delete(id); endRun("gen:" + id); }
  return st;
}
// Smooth estimate for backends that report no progress: never passes 90% until the result really arrives.
function estimator(push: (p: Partial<GenCardState>) => void, expectedSec: number, label: string) {
  const t0 = Date.now(); const iv = setInterval(() => { const x = (Date.now() - t0) / 1000 / expectedSec; push({ progress: Math.min(90, Math.round(90 * (1 - Math.exp(-2.2 * x)))), estimated: true, label }); }, 600); return () => clearInterval(iv);
}
async function localImage(r: GenReq, aspect: string, signal: AbortSignal, push: (p: Partial<GenCardState>) => void, run: any) {
  const m = r.localModelId ? get<InstalledModel>("localmodel", r.localModelId) : installed().find((x) => x.kind === "image"); if (!m) throw new Error("No local image model installed. Install one from Model Hub.");
  const exe = await ensureRuntime("sd"); const dim = ASPECT[aspect] || ASPECT["1:1"]; const out = path.join(dir("gallery"), `${uid()}.png`);
  const args = ["-m", m.path, "-p", r.prompt, "-o", out, "-W", String(dim.w), "-H", String(dim.h), "--steps", String(r.steps || 20), ...(r.seed != null ? ["-s", String(r.seed)] : [])];
  await new Promise<void>((res, rej) => {
    const c = spawn(exe, args, { cwd: path.dirname(exe), windowsHide: true }); run.children.add({ kill: () => c.kill() }); signal.addEventListener("abort", () => c.kill(), { once: true });
    let tail = ""; const onData = (d: Buffer) => { const s = d.toString(); tail = (tail + s).slice(-2000); const mm = [...s.matchAll(/(\d+)\s*\/\s*(\d+)\s*-/g)].pop(); if (mm) push({ progress: Math.min(97, Math.round((+mm[1] / +mm[2]) * 97)), estimated: false, label: `Sampling ${mm[1]}/${mm[2]}` }); };
    c.stdout.on("data", onData); c.stderr.on("data", onData); c.on("error", rej); c.on("close", (code) => (code === 0 && fs.existsSync(out) ? res() : rej(new Error(signal.aborted ? "canceled" : `sd exited ${code}\n${tail}`))));
  }); return out;
}
async function apiImage(r: GenReq, aspect: string, signal: AbortSignal, push: (p: Partial<GenCardState>) => void) {
  if (!r.providerId || !r.model) throw new Error("Pick a provider and an image model in Studio."); const stop = estimator(push, 25, "Sketching it out...");
  try {
    if (r.providerId === "cloudflare") {
      const j: any = await (await cloudflareRun(r.model, { prompt: r.prompt }, signal)).json(); const b64 = j.result?.image; if (!b64) throw new Error(JSON.stringify(j.errors || j).slice(0, 300));
      const out = path.join(dir("gallery"), `${uid()}.jpg`); fs.writeFileSync(out, Buffer.from(b64, "base64")); return out;
    }
    const res = await proxyJson(r.providerId, "/images/generations", { model: r.model, prompt: r.prompt, n: 1, size: (ASPECT[aspect] || ASPECT["1:1"]).api }, signal); const j: any = await res.json(); const d = j.data?.[0]; if (!d) throw new Error(JSON.stringify(j).slice(0, 300));
    const out = path.join(dir("gallery"), `${uid()}.png`); if (d.b64_json) fs.writeFileSync(out, Buffer.from(d.b64_json, "base64")); else if (d.url) fs.writeFileSync(out, Buffer.from(await (await fetch(d.url, { signal })).arrayBuffer())); else throw new Error("No image in response"); return out;
  } finally { stop(); }
}
// OpenAI-style async video API (POST /videos, poll GET /videos/{id}, GET /videos/{id}/content). Provider support varies - experimental.
async function apiVideo(r: GenReq, aspect: string, signal: AbortSignal, push: (p: Partial<GenCardState>) => void) {
  if (!r.providerId || !r.model) throw new Error("Pick a provider and a video model in Studio.");
  const { getJson } = await import("./providers"); const size = aspect === "9:16" ? "720x1280" : aspect === "1:1" ? "1024x1024" : "1280x720";
  const j: any = await (await proxyJson(r.providerId, "/videos", { model: r.model, prompt: r.prompt, size }, signal)).json(); const vid = j.id; if (!vid) throw new Error("Provider did not return a video job: " + JSON.stringify(j).slice(0, 300));
  push({ stage: "queued", label: "Preparing..." });
  for (;;) {
    await new Promise((s) => setTimeout(s, 3000)); if (signal.aborted) throw new Error("canceled"); const s: any = await getJson(r.providerId, `/videos/${vid}`, signal);
    if (s.status === "failed") throw new Error(s.error?.message || "video failed"); if (typeof s.progress === "number") push({ progress: Math.min(97, s.progress), estimated: false, label: s.status === "queued" ? "Queued..." : "Rendering...", stage: s.status });
    if (s.status === "completed") break;
  }
  const res = await getRaw(r.providerId, `/videos/${vid}/content`, signal); const out = path.join(dir("gallery"), `${uid()}.mp4`); fs.writeFileSync(out, Buffer.from(await res.arrayBuffer())); return out;
}

// ---- audio ----
export async function tts(text: string, o: { source: "local" | "api"; providerId?: string; model?: string; voice?: string; localModelId?: string }): Promise<string> {
  const out = path.join(dir("gallery"), `${uid()}.${o.source === "api" ? "mp3" : "wav"}`);
  if (o.source === "api") { const res = await proxyJson(o.providerId!, "/audio/speech", { model: o.model, input: text, voice: o.voice || "alloy" }); fs.writeFileSync(out, Buffer.from(await res.arrayBuffer())); return out; }
  const m = o.localModelId ? get<InstalledModel>("localmodel", o.localModelId) : installed().find((x) => x.kind === "audio" && /piper/i.test(x.name)); if (!m) throw new Error("Install a Piper voice from Model Hub.");
  const exe = await ensureRuntime("piper");
  await new Promise<void>((res, rej) => { const c = spawn(exe, ["-m", m.path, "-f", out], { cwd: path.dirname(exe), windowsHide: true }); c.stdin.end(text); c.on("error", rej); c.on("close", (code) => (code === 0 ? res() : rej(new Error("piper exited " + code)))); }); return out;
}
export async function stt(file: string, o: { source: "local" | "api"; providerId?: string; model?: string }): Promise<string> {
  if (o.source === "api") { const form = new FormData(); form.append("file", new Blob([fs.readFileSync(file)]), path.basename(file)); form.append("model", o.model || "whisper-1"); const { loadKey, } = await import("./secrets"); const { getProvider } = await import("./providers"); const p = getProvider(o.providerId!)!; const res = await fetch(`${p.baseUrl.replace(/\/$/, "")}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${loadKey(p.id) || ""}` }, body: form }); if (!res.ok) throw new Error(`STT HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`); return ((await res.json()) as any).text; }
  const m = installed().find((x) => x.kind === "audio" && /whisper/i.test(x.name)); if (!m) throw new Error("Install a Whisper model from Model Hub."); const exe = await ensureRuntime("whisper");
  return new Promise((res, rej) => { const c = spawn(exe, ["-m", m.path, "-f", file, "-nt", "-l", "auto"], { cwd: path.dirname(exe), windowsHide: true }); let o2 = ""; c.stdout.on("data", (d) => (o2 += d)); c.on("error", rej); c.on("close", () => res(o2.trim())); });
}
