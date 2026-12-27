import { desktopCapturer, screen, shell } from "electron";
import { spawn, execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { dir, getSettings, uid } from "./db";
import { addLog } from "./log";
import { ffmpegPath } from "./animation";
import type { Run } from "./control";

// ---------- file system (snapshot before change, Recycle Bin instead of delete) ----------
export const inside = (p: string, roots: string[]) => roots.some((r) => { const rel = path.relative(path.resolve(r), path.resolve(p)); return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel)); });
export function assertAllowed(p: string, level: number) {
  if (level >= 4) return;
  const roots = getSettings().allowedFolders;
  if (!roots.length) throw new Error("No allowed folders configured. Add one in Settings > Allowed folders.");
  if (!inside(p, roots)) throw new Error(`Path is outside the allowed folders: ${p}`);
}
export function snapshot(p: string): string | undefined {
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return undefined;
  const d = dir("snapshots", String(Date.now())); const to = path.join(d, path.basename(p)); fs.copyFileSync(p, to); return to;
}
export const trash = (p: string) => shell.trashItem(p);

// ---------- screen ----------
export async function screenshot(): Promise<{ path: string; dataUrl: string; w: number; h: number }> {
  const d = screen.getPrimaryDisplay(); const sf = d.scaleFactor;
  const src = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: Math.round(d.size.width * sf), height: Math.round(d.size.height * sf) } });
  const img = src[0].thumbnail; const small = img.getSize().width > 1280 ? img.resize({ width: 1280 }) : img; // smaller picture = fewer tokens
  const p = path.join(dir("shots"), `${uid()}.png`); fs.writeFileSync(p, small.toPNG());
  const sz = small.getSize(); return { path: p, dataUrl: "data:image/jpeg;base64," + small.toJPEG(70).toString("base64"), w: sz.width, h: sz.height };
}
// ---------- launching apps / scripting ----------
export function launch(exe: string, args: string[] = [], run?: Run) {
  const c = spawn(exe, args, { detached: true, stdio: "ignore", windowsHide: false }); c.unref(); return c.pid;
}
export function findExe(candidates: string[]): string | undefined { return candidates.find((c) => fs.existsSync(c)); }
export function afterFxExe(): string | undefined {
  const root = "C:\\Program Files\\Adobe"; if (!fs.existsSync(root)) return undefined;
  for (const d of fs.readdirSync(root).filter((x) => /After Effects/i.test(x)).sort().reverse()) { const p = path.join(root, d, "Support Files", "AfterFX.exe"); if (fs.existsSync(p)) return p; }
}
export function runJsx(jsx: string): { ok: boolean; message: string } {
  const exe = afterFxExe(); if (!exe) return { ok: false, message: "After Effects was not found under C:\\Program Files\\Adobe." };
  const f = path.join(dir("jsx"), `${uid()}.jsx`); fs.writeFileSync(f, jsx, "utf8");
  launch(exe, ["-r", f]); return { ok: true, message: `Script sent to After Effects (-r ${f}).` };
}
export function ffmpeg(args: string[], run?: Run): Promise<{ out: string; code: number }> {
  return new Promise((res) => { const c = spawn(ffmpegPath(), args, { windowsHide: true }); run?.children.add({ kill: () => c.kill() }); let o = ""; c.stderr.on("data", (d) => (o += d)); c.stdout.on("data", (d) => (o += d)); c.on("error", (e) => res({ out: "ffmpeg not found in PATH: " + e.message, code: 127 })); c.on("close", (code) => res({ out: o.slice(-4000), code: code ?? 1 })); });
}
export function runCode(lang: "js" | "python", code: string, run?: Run): Promise<{ out: string; err: string }> {
  return new Promise(async (resolve) => {
    const d = dir("sandbox", uid());
    if (lang === "js") {
      const vm = await import("node:vm"); let out = ""; const ctx = vm.createContext({ console: { log: (...a: any[]) => (out += a.map(String).join(" ") + "\n") }, Math, JSON, Date, setTimeout: undefined });
      try { const r = vm.runInContext(code, ctx, { timeout: 5000 }); if (r !== undefined) out += String(r); resolve({ out, err: "" }); } catch (e: any) { resolve({ out, err: String(e.message || e) }); } return;
    }
    const f = path.join(d, "main.py"); fs.writeFileSync(f, code);
    const c = spawn(process.platform === "win32" ? "python" : "python3", [f], { cwd: d, windowsHide: true, env: { PATH: process.env.PATH, PYTHONIOENCODING: "utf-8", MPLBACKEND: "Agg" } });
    run?.children.add({ kill: () => c.kill() }); let out = "", err = ""; c.stdout.on("data", (x) => (out += x)); c.stderr.on("data", (x) => (err += x));
    const t = setTimeout(() => { c.kill(); err += "\n[timeout 30s]"; }, 30000); c.on("error", (e) => { clearTimeout(t); resolve({ out, err: "Python not found: " + e.message }); });
    c.on("close", () => { clearTimeout(t); const files = fs.readdirSync(d).filter((x) => x !== "main.py"); resolve({ out: out.slice(0, 20000) + (files.length ? `\n[files created in ${d}: ${files.join(", ")}]` : ""), err: err.slice(0, 4000) }); });
  });
}

// ---------- browser (Playwright, uses the installed Edge/Chrome; separate profile) ----------
let ctxP: Promise<any> | undefined; let page: any;
export async function browserPage(allowedDomains: string[], blocked: string[]) {
  if (!ctxP) {
    ctxP = (async () => {
      const { chromium } = await import("playwright-core");
      const userDataDir = dir("browser-profile");
      let c: any; for (const channel of ["msedge", "chrome"]) { try { c = await chromium.launchPersistentContext(userDataDir, { channel, headless: false, acceptDownloads: true, viewport: { width: 1280, height: 800 } }); break; } catch { /* try next */ } }
      if (!c) throw new Error("Could not launch Edge or Chrome. Install one of them.");
      await c.route("**/*", (r: any) => { try { const h = new URL(r.request().url()).hostname; if (blocked.some((b) => h.endsWith(b))) return r.abort(); if (allowedDomains.length && r.request().resourceType() === "document" && !allowedDomains.some((a) => h.endsWith(a))) return r.abort(); } catch {} r.continue(); });
      return c;
    })();
  }
  const c = await ctxP; page = c.pages()[0] || (await c.newPage()); return page;
}
const agentPages = new Map<string, any>();
export async function closeBrowser() { try { const c = await ctxP; await c?.close(); } catch {} ctxP = undefined; page = undefined; agentPages.clear(); }
/** One separate browser WINDOW per agent. Playwright drives it with synthetic events, so the user's real mouse is never touched. */
export async function agentPage(key: string, allowedDomains: string[], blocked: string[]) {
  const first = await browserPage(allowedDomains, blocked);
  if (key === "main") return first;
  const old = agentPages.get(key); if (old && !old.isClosed()) return old;
  const c = await ctxP!; const waitNew = c.waitForEvent("page", { timeout: 10000 }); let pg: any;
  try { const cdp = await c.newCDPSession(first); await cdp.send("Target.createTarget", { url: "about:blank", newWindow: true }); pg = await waitNew; }
  catch { waitNew.catch(() => {}); pg = await c.newPage(); }
  agentPages.set(key, pg); return pg;
}
export const BANK_PM_DOMAINS = ["paypal.com", "bitwarden.com", "1password.com", "lastpass.com", "mail.google.com", "outlook.live.com", "outlook.office.com", "bank", "mellat", "melli", "saman", "parsian", "shaparak.ir", "zarinpal.com", "idpay.ir"];
export function domainBlocked(url: string) { try { const h = new URL(url).hostname; return getSettings().blockedDomains.some((b) => h.endsWith(b)) ? "user blocklist" : BANK_PM_DOMAINS.some((b) => h.includes(b)) ? "banking / mail / password-manager" : undefined; } catch { return "invalid url"; } }
void addLog;

/** Is a program with this executable name already running? (so we do not open a second copy) */
export function isRunning(exe: string): Promise<boolean> { const n = path.basename(exe); return new Promise((res) => execFile("tasklist", ["/FI", `IMAGENAME eq ${n}`, "/NH"], { windowsHide: true }, (e, out) => res(!e && String(out).toLowerCase().includes(n.toLowerCase())))); }
/** Bring an already-running program to the front. */
export function focusExe(exe: string): Promise<void> { const n = path.basename(exe).replace(/\.exe$/i, "").replace(/[^\w.\- ]/g, ""); const ps = `$p = Get-Process -Name '${n}' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; if ($p) { Add-Type -Name W -Namespace P -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(System.IntPtr h, int c);'; [void][P.W]::ShowWindowAsync($p.MainWindowHandle, 3); Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.Interaction]::AppActivate($p.Id) }`; return new Promise((res) => execFile("powershell", ["-NoProfile", "-Command", ps], { windowsHide: true }, () => res())); }

/** Run ExtendScript in After Effects and wait for the answer: the last expression value (or an error) is written to a file and returned. Runs inside one undo step. */
export async function runJsxWait(jsx: string, timeoutMs = 90000): Promise<{ ok: boolean; message: string }> {
  const exe = afterFxExe(); if (!exe) return { ok: false, message: "After Effects was not found under C:\\Program Files\\Adobe." };
  const id = uid(); const resFile = path.join(dir("jsx"), `${id}.result.txt`).replace(/\\/g, "/"); const f = path.join(dir("jsx"), `${id}.jsx`);
  const wrapper = `var __f = new File(${JSON.stringify(resFile)}); function __w(s) { __f.encoding = "UTF-8"; __f.open("w"); __f.write(String(s)); __f.close(); }
var __undo = false; try { app.beginUndoGroup("PARS ai"); __undo = true; var __r = eval(${JSON.stringify(jsx)}); if (__undo) app.endUndoGroup(); __w("OK" + (__r === undefined ? "" : "\\n" + String(__r))); } catch (e) { try { if (__undo) app.endUndoGroup(); } catch (x) {} __w("ERROR: " + e.toString() + (e.line ? " (line " + e.line + ")" : "")); }`;
  fs.writeFileSync(f, wrapper, "utf8"); launch(exe, ["-r", f]);
  const t0 = Date.now(); while (Date.now() - t0 < timeoutMs) { await new Promise((r) => setTimeout(r, 400)); if (fs.existsSync(resFile)) { await new Promise((r) => setTimeout(r, 150)); const out = fs.readFileSync(resFile, "utf8").replace(/^\uFEFF/, ""); try { fs.unlinkSync(resFile); } catch { /* ignore */ } return { ok: out.startsWith("OK"), message: out.startsWith("OK") ? (out.slice(2).trim() || "Done (no return value).") : out }; } }
  return { ok: false, message: "No answer from After Effects in time. It may still be starting, or a dialog box is open in After Effects. Try again in a moment." };
}
export function vscodeExe(): string | undefined {
  const c = [path.join(process.env.LOCALAPPDATA || "", "Programs", "Microsoft VS Code", "Code.exe"), path.join(process.env.ProgramFiles || "C:\\Program Files", "Microsoft VS Code", "Code.exe"), path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Microsoft VS Code", "Code.exe")];
  return c.find((x) => fs.existsSync(x));
}
