import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFile, type ChildProcess } from "node:child_process";
import { app } from "electron";
import { dir, getSettings, put, list, del, get, kvGet, kvSet, kvDel, uid } from "./db";
import { broadcast } from "./bus";
import type { Hardware } from "../shared/types";

export function loadCatalog(): any { const cands = [path.join(process.resourcesPath || "", "model-catalog.json"), path.join(app.getAppPath(), "resources", "model-catalog.json")]; for (const c of cands) if (fs.existsSync(c)) return JSON.parse(fs.readFileSync(c, "utf8")); return { text: [], image: [], audio: [], video: [], runtimes: {} }; }

export async function hardware(): Promise<Hardware> {
  let gpu = "unknown", vram = 0;
  try { const info: any = await app.getGPUInfo("basic"); const g = info?.gpuDevice?.find((d: any) => d.active) || info?.gpuDevice?.[0]; if (g) gpu = `${g.vendorId === 0x10de ? "NVIDIA" : g.vendorId === 0x1002 ? "AMD" : g.vendorId === 0x8086 ? "Intel" : "GPU"} ${g.deviceString || ""}`.trim(); } catch { /* keep unknown */ }
  await new Promise<void>((res) => execFile("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], { timeout: 8000 }, (e, out) => { if (!e && out) { const [n, m] = out.split("\n")[0].split(","); gpu = n.trim(); vram = Math.round(Number(m) / 1024); } res(); }));
  return { ramGB: Math.round(os.totalmem() / 2 ** 30), cpu: os.cpus()[0]?.model || "?", cores: os.cpus().length, gpu, vramGB: vram, platform: `${os.platform()} ${os.arch()}` };
}
export function recommend(hw: Hardware, items: any[]) {
  return items.map((m) => ({ ...m, fits: hw.ramGB >= m.minRamGB, recommended: hw.ramGB >= m.minRamGB && hw.ramGB < m.minRamGB * 2.2 && !m.unsupported && (!m.vramGB || hw.vramGB >= m.vramGB || m.sizeGB < 3) })).sort((a, b) => Number(b.fits) - Number(a.fits) || b.iq - a.iq);
}
const hfUrl = (repo: string, file: string) => `https://huggingface.co/${repo}/resolve/main/${file}`;
export async function verifyEntry(m: any): Promise<{ ok: boolean; status: number }> { try { const r = await fetch(hfUrl(m.repo, m.file), { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(15000) }); return { ok: r.ok, status: r.status }; } catch { return { ok: false, status: 0 }; } }

// ---- downloads (resume + hash check when the host publishes a sha256) ----
const dl = new Map<string, AbortController>();
export const cancelDownload = (id: string) => dl.get(id)?.abort();
export async function download(id: string, url: string, dest: string, label: string): Promise<string> {
  fs.mkdirSync(path.dirname(dest), { recursive: true }); const part = dest + ".part"; const ac = new AbortController(); dl.set(id, ac);
  try {
    let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    const res = await fetch(url, { headers: have ? { range: `bytes=${have}-` } : {}, redirect: "follow", signal: ac.signal });
    if (res.status === 416) have = 0; else if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status} for ${url}`);
    const append = res.status === 206; if (!append) have = 0;
    const total = have + Number(res.headers.get("content-length") || 0); const sha = (res.headers.get("x-linked-etag") || "").replace(/"/g, "");
    const out = fs.createWriteStream(part, { flags: append ? "a" : "w" }); let got = have, last = 0; const t0 = Date.now(); const b0 = have;
    const rd = res.body!.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; out.write(value); got += value.length; const now = Date.now(); if (now - last > 400) { last = now; broadcast("download:progress", { id, label, got, total, speed: (got - b0) / ((now - t0) / 1000), done: false }); } }
    await new Promise<void>((r) => out.end(r));
    if (/^[a-f0-9]{64}$/i.test(sha)) { const h = crypto.createHash("sha256"); await new Promise<void>((r, j) => fs.createReadStream(part).on("data", (d) => h.update(d)).on("end", () => r()).on("error", j)); if (h.digest("hex") !== sha.toLowerCase()) { fs.unlinkSync(part); throw new Error("Hash mismatch - corrupted download removed."); } }
    fs.renameSync(part, dest); broadcast("download:progress", { id, label, got, total: got, done: true }); return dest;
  } catch (e: any) { broadcast("download:progress", { id, label, error: e.name === "AbortError" ? "canceled" : e.message, done: true }); throw e; } finally { dl.delete(id); }
}
export interface InstalledModel { id: string; catalogId: string; kind: "text" | "image" | "audio"; name: string; path: string; extra?: string[] }
export const installed = () => list<InstalledModel>("localmodel");
export async function installModel(kind: "text" | "image" | "audio", entry: any) {
  const base = path.join(getSettings().modelsDir, kind); const dest = path.join(base, path.basename(entry.file));
  await download(entry.id, hfUrl(entry.repo, entry.file), dest, entry.name);
  const extra: string[] = []; for (const x of entry.extra || []) extra.push(await download(entry.id + ":x", hfUrl(entry.repo, x), path.join(base, path.basename(x)), entry.name));
  put("localmodel", { id: entry.id, catalogId: entry.id, kind, name: entry.name, path: dest, extra } as InstalledModel); return dest;
}
/** Stops the model if it is running (Windows locks open files), deletes all its files, and reports failure. */
export async function removeModel(id: string) {
  const m = get<InstalledModel>("localmodel", id); if (!m) return;
  if (kvGet("local:model") === id) { const p = llama; stopLlama(); if (p && p.exitCode === null) await new Promise<void>((r) => { p.once("exit", () => r()); setTimeout(r, 5000); }); del("modelcache", "local"); }
  for (const f of [m.path, ...(m.extra || [])]) for (const file of [f, f + ".part"]) {
    try { await fs.promises.rm(file, { force: true, maxRetries: 8, retryDelay: 300 }); }
    catch (e: any) { throw new Error(`Could not delete ${file} (${e.code}). Close any program using it, then try again.`); }
  }
  del("localmodel", id);
}

// ---- runtimes (llama.cpp, stable-diffusion.cpp, whisper.cpp, piper) downloaded from their official GitHub releases on demand ----
const RT_PICK: Record<string, (assets: string[], hw: Hardware) => string | undefined> = {
  llama: (a, hw) => { const gpu = hw.vramGB > 0 || /nvidia|amd|radeon/i.test(hw.gpu); return (gpu ? a.find((x) => /bin-win-vulkan-x64\.zip$/.test(x)) : undefined) || a.find((x) => /bin-win-cpu-x64\.zip$/.test(x)) || a.find((x) => /bin-win-avx2-x64\.zip$/.test(x)); },
  sd: (a) => a.find((x) => /bin-win-avx2-x64\.zip$/.test(x)) || a.find((x) => /win.*x64\.zip$/.test(x)),
  whisper: (a) => a.find((x) => /whisper-bin-x64\.zip$/.test(x)) || a.find((x) => /bin.*x64.*\.zip$/.test(x)),
  piper: (a) => a.find((x) => /windows_amd64\.zip$/.test(x)),
};
export function findFile(root: string, name: string): string | undefined { if (!fs.existsSync(root)) return; for (const e of fs.readdirSync(root, { withFileTypes: true })) { const p = path.join(root, e.name); if (e.isDirectory()) { const r = findFile(p, name); if (r) return r; } else if (e.name.toLowerCase() === name.toLowerCase()) return p; } }
export const runtimeExe = (rt: string) => { const c = loadCatalog().runtimes?.[rt]; return c ? findFile(path.join(dir("runtimes"), rt), c.exe) : undefined; };
export async function ensureRuntime(rt: "llama" | "sd" | "whisper" | "piper"): Promise<string> {
  const have = runtimeExe(rt); if (have) return have; if (process.platform !== "win32") throw new Error("Local runtimes are downloaded for Windows only.");
  const cfg = loadCatalog().runtimes[rt]; const hw = await hardware();
  let pick: string | undefined, url: string | undefined, why = "";
  try {
    const res = await fetch(`https://api.github.com/repos/${cfg.repo}/releases?per_page=15`, { headers: { "user-agent": "pars-ai", accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) why = `GitHub API HTTP ${res.status}` + (res.status === 403 || res.status === 429 ? " (rate limit or blocked - try later or use a VPN)" : "");
    else {
      const rels: any[] = await res.json();
      for (const rel of rels) {
        if (rel.draft) continue;
        const names: string[] = (rel.assets || []).map((a: any) => a.name); const p = RT_PICK[rt](names, hw);
        if (p) { pick = p; url = rel.assets.find((a: any) => a.name === p).browser_download_url; break; }
      }
    }
  } catch (e: any) { why = e.message || String(e); }
  if (!url && rt === "llama") { // pinned fallback build
    const gpu = hw.vramGB > 0 || /nvidia|amd|radeon/i.test(hw.gpu); pick = `llama-b10082-bin-win-${gpu ? "vulkan" : "cpu"}-x64.zip`;
    url = `https://github.com/ggml-org/llama.cpp/releases/download/b10082/${pick}`;
  }
  if (!url || !pick) throw new Error(`No suitable Windows build found in ${cfg.repo}. ${why}`.trim());
  const zip = path.join(dir("runtimes", "_dl"), pick);
  await download("rt:" + rt, url, zip, `${rt} runtime`);
  const target = dir("runtimes", rt); const AdmZip = (await import("adm-zip")).default; new AdmZip(zip).extractAllTo(target, true); try { fs.unlinkSync(zip); } catch {}
  const exe = runtimeExe(rt); if (!exe) throw new Error(`${cfg.exe} not found after extraction.`); return exe;
}

// ---- llama-server lifecycle ----
let llama: ChildProcess | undefined;
export const stopLlama = () => { try { llama?.kill(); } catch {} llama = undefined; kvDel("local:base"); kvDel("local:model"); broadcast("local:state", { running: false }); };
type Try = { ok: true; base: string } | { ok: false; log: string; stopped?: boolean };
async function tryStart(exe: string, args: string[], port: number, modelId: string): Promise<Try> {
  let log = ""; let exited = false; const child = spawn(exe, args, { cwd: path.dirname(exe), windowsHide: true }); llama = child;
  child.stderr?.on("data", (d) => (log = (log + d).slice(-3000))); child.stdout?.on("data", (d) => (log = (log + d).slice(-3000)));
  child.on("error", (e) => { log += "\n" + e.message; exited = true; });
  child.on("exit", () => { exited = true; if (llama === child) { llama = undefined; kvDel("local:base"); broadcast("local:state", { running: false }); } });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 240; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (llama !== child) return { ok: false, log, stopped: !exited };
    if (exited) return { ok: false, log };
    try { if ((await fetch(base + "/health")).ok) { kvSet("local:base", base + "/v1"); kvSet("local:model", modelId); kvSet("local:last", modelId); broadcast("local:state", { running: true, modelId }); return { ok: true, base }; } } catch {}
  }
  try { child.kill(); } catch {} return { ok: false, log: log + "\n(the model did not finish loading within 4 minutes)" };
}
export async function startLlama(modelId: string): Promise<string> {
  const m = get<InstalledModel>("localmodel", modelId); if (!m) throw new Error("Model is not installed."); stopLlama();
  const exe = await ensureRuntime("llama"); const hw = await hardware();
  const gpu = /vulkan|cuda|hip/i.test(exe) || hw.vramGB > 0; const ngl = gpu ? ["-ngl", "99"] : [];
  // try the best settings first, then simpler ones (older/newer llama.cpp builds, low memory GPUs)
  const attempts: string[][] = [[...ngl, "--jinja", "-c", "16384"], [...ngl, "--jinja", "-c", "8192"], [...ngl, "-c", "8192"], ["--jinja", "-c", "8192"], ["-c", "4096"]]; let last = "";
  for (const extra of attempts) {
    const port = 18000 + Math.floor(Math.random() * 1000);
    const r = await tryStart(exe, ["-m", m.path, "--host", "127.0.0.1", "--port", String(port), ...extra], port, modelId);
    if (r.ok) return r.base; if (r.stopped) throw new Error("Stopped"); last = r.log;
  }
  throw new Error("llama-server could not load this model (tried 3 different settings).\nThe model may be too big for your memory, or the file may be damaged - delete it and install again.\n" + last.slice(-1200));
}
void uid;

/** Local models start by themselves: the last used one (or the first installed text model) is loaded in the background when PARS ai opens. */
let starting: Promise<boolean> | undefined;
export function ensureLocalRunning(): Promise<boolean> {
  if (llama && kvGet("local:base")) return Promise.resolve(true);
  if (kvGet("local:autostart") === "0") return Promise.resolve(false);
  if (starting) return starting;
  const texts = installed().filter((m) => m.kind === "text"); if (!texts.length) return Promise.resolve(false);
  const want = kvGet("local:last"); const m = texts.find((x) => x.id === want) || texts[0];
  starting = (async () => { try { await startLlama(m.id); return true; } catch (e: any) { console.error("[local autostart]", e?.message || e); return false; } finally { starting = undefined; } })();
  return starting;
}
