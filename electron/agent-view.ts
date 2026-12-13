import { BrowserWindow, session, app } from "electron";
import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import * as C from "./computer";
import { broadcast } from "./bus";
import { cursorShow } from "./cursorbus";

// A browser the agent drives through the Chromium DevTools protocol, so it has its OWN mouse and keyboard:
//  - kind "app":    a small window that belongs to PARS ai (default)
//  - kind "chrome": the user's Chrome/Edge (opened with a separate agent profile), when the user allows it
// The agent's blue cursor is drawn inside the page AND mirrored on the real screen by the overlay window.
let getMain: () => BrowserWindow | undefined = () => undefined;
export const setMainWindowGetter = (f: () => BrowserWindow | undefined) => { getMain = f; };

export interface MapItem { id: number; tag: string; text: string }
export interface View {
  key: string; name: string; kind: "app" | "chrome"; cur: { x: number; y: number }; win?: BrowserWindow;
  send(method: string, params?: any): Promise<any>; evalJs(code: string): Promise<any>;
  size(): Promise<{ w: number; h: number }>; url(): Promise<string>; title(): Promise<string>; origin(): Promise<{ x: number; y: number }>;
}
const views = new Map<string, View>();
const VW = 820, VH = 520; let hooked = false;
// files the agent downloads from websites (images, videos, voices) go into the folder the agent chose
let downloadDir = ""; export interface Dl { name: string; path: string; state: string; bytes: number }
const dls: Dl[] = [];
export const setDownloadDir = (d: string) => { fs.mkdirSync(d, { recursive: true }); downloadDir = d; };
export const listDownloads = () => dls.slice(-30).map((d) => ({ ...d }));

const cursorScript = (name: string) => `(() => {
  if (window.__parsInit) return; window.__parsInit = true; const N = ${JSON.stringify(name)};
  const mk = () => { if (document.getElementById("__pars_cur") || !document.documentElement) return;
    const d = document.createElement("div"); d.id = "__pars_cur";
    d.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;will-change:transform;transform:translate(-120px,-120px);transition:transform 40ms linear";
    d.innerHTML = '<svg width="32" height="32" viewBox="0 0 32 32" style="filter:drop-shadow(0 3px 8px rgba(37,99,235,.75))"><defs><linearGradient id="__pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7dd3fc"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs><path d="M4 3l8.6 24.5 3.6-10.2L26.5 13.7z" fill="url(#__pg)" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg><span style="position:absolute;left:24px;top:22px;background:linear-gradient(135deg,#3b82f6,#2563eb);color:#fff;font:600 11px Segoe UI,Tahoma,sans-serif;padding:2px 10px;border-radius:999px;white-space:nowrap;box-shadow:0 2px 10px rgba(37,99,235,.55)"></span>';
    d.querySelector("span").textContent = N; document.documentElement.appendChild(d); };
  window.__parsMove = (x, y) => { mk(); const d = document.getElementById("__pars_cur"); if (d) d.style.transform = "translate(" + x + "px," + y + "px)"; };
  window.__parsClick = (x, y) => { mk(); const r = document.createElement("div"); r.style.cssText = "position:fixed;left:" + (x - 16) + "px;top:" + (y - 16) + "px;width:32px;height:32px;border-radius:50%;border:2px solid #3b82f6;background:rgba(59,130,246,.18);z-index:2147483646;pointer-events:none;transition:all .4s ease-out"; document.documentElement.appendChild(r); requestAnimationFrame(() => { r.style.transform = "scale(2.2)"; r.style.opacity = "0"; }); setTimeout(() => r.remove(), 500); };
  document.addEventListener("DOMContentLoaded", mk); mk();
})();`;

const sleep = (ms: number, sig?: AbortSignal) => new Promise<void>((res, rej) => { const t = setTimeout(res, ms); sig?.addEventListener("abort", () => { clearTimeout(t); rej(new Error("Stopped")); }, { once: true }); });
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
export const evalJs = (v: View, code: string) => v.evalJs(code);
const inject = async (v: View) => { try { await v.evalJs(cursorScript(v.name) + `;window.__parsMove&&window.__parsMove(${v.cur.x},${v.cur.y})`); } catch { /* page not ready */ } };
const checkBlocked = (url: string) => { try { return /^https?:/i.test(url) ? C.domainBlocked(url) : undefined; } catch { return undefined; } };

// ---------------- the small window inside PARS ai ----------------
export async function getView(key: string, name: string): Promise<View> {
  const old = views.get(key); if (old && (old.kind === "chrome" || (old.win && !old.win.isDestroyed()))) { if (old.win && !old.win.isVisible()) old.win.showInactive(); return old; }
  const ses = session.fromPartition("persist:pars-agents");
  if (!hooked) {
    hooked = true; ses.webRequest.onBeforeRequest((d, cb) => { if (checkBlocked(d.url)) return cb({ cancel: true }); cb({}); }); ses.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    ses.on("will-download", (_e, item) => { const dir = downloadDir || path.join(process.env.USERPROFILE || process.env.HOME || ".", "Downloads"); fs.mkdirSync(dir, { recursive: true }); const name = item.getFilename().replace(/[\\/:*?"<>|]/g, "_"); let p = path.join(dir, name); for (let i = 1; fs.existsSync(p); i++) p = path.join(dir, name.replace(/(\.[^.]*)?$/, `_${i}$1`)); item.setSavePath(p); const rec: Dl = { name: path.basename(p), path: p, state: "downloading", bytes: 0 }; dls.push(rec); item.on("updated", () => { rec.bytes = item.getReceivedBytes(); }); item.once("done", (_ev, st) => { rec.state = st === "completed" ? "done" : st; rec.bytes = item.getReceivedBytes(); }); });
  }
  const main = getMain(); const b = main && !main.isDestroyed() ? main.getBounds() : undefined; const n = views.size;
  const win = new BrowserWindow({ parent: main && !main.isDestroyed() ? main : undefined, width: VW, height: VH, useContentSize: true, x: b ? Math.max(0, b.x + b.width - VW - 30 - n * 30) : undefined, y: b ? Math.max(0, b.y + b.height - VH - 40 - n * 30) : undefined, show: false, skipTaskbar: true, title: `${name} - PARS ai`, autoHideMenuBar: true, backgroundColor: "#ffffff", webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.setMenu(null); const wc = win.webContents;
  const v: View = { key, name, kind: "app", win, cur: { x: rnd(120, 400), y: rnd(100, 260) },
    send: (m, p) => wc.debugger.sendCommand(m, p), evalJs: (code) => wc.executeJavaScript(code, true),
    size: async () => { const [w, h] = win.getContentSize(); return { w, h }; }, url: async () => wc.getURL(), title: async () => wc.getTitle(),
    origin: async () => { const r = win.getContentBounds(); return { x: r.x, y: r.y }; } };
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) void wc.loadURL(url); return { action: "deny" }; });
  wc.on("will-navigate", (e, u) => { if (!/^https?:/i.test(u) && u !== "about:blank") e.preventDefault(); });
  wc.on("dom-ready", () => void inject(v)); wc.on("did-navigate-in-page", () => void inject(v));
  win.on("closed", () => { views.delete(key); });
  try { wc.debugger.attach("1.3"); await v.send("Emulation.setFocusEmulationEnabled", { enabled: true }); } catch { /* already attached */ }
  await wc.loadURL("about:blank").catch(() => {}); win.showInactive(); views.set(key, v); await inject(v); return v;
}

// ---------------- the user's Chrome / Edge (only when the user allows it) ----------------
let chromeBrowser: any; let routed = false;
const chromePath = () => [path.join(process.env.ProgramFiles || "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"), path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Google", "Chrome", "Application", "chrome.exe"), path.join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"), path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Microsoft", "Edge", "Application", "msedge.exe"), path.join(process.env.ProgramFiles || "C:\\Program Files", "Microsoft", "Edge", "Application", "msedge.exe")].find((p) => fs.existsSync(p));
async function ensureChrome() {
  if (chromeBrowser?.isConnected?.()) return chromeBrowser;
  const exe = chromePath(); if (!exe) throw new Error("Chrome or Edge was not found on this computer.");
  const port = 9340 + Math.floor(Math.random() * 50); const prof = path.join(app.getPath("userData"), "chrome-agent"); fs.mkdirSync(prof, { recursive: true });
  spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--no-first-run", "--no-default-browser-check", "--window-size=1180,780", "about:blank"], { detached: true, stdio: "ignore" }).unref();
  for (let i = 0; i < 60; i++) { await sleep(250); try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break; } catch { /* not ready */ } }
  const { chromium } = await import("playwright-core"); chromeBrowser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); return chromeBrowser;
}
export async function getChromeView(key: string, name: string): Promise<View> {
  const old = views.get(key); if (old?.kind === "chrome") { try { await old.evalJs("1"); return old; } catch { views.delete(key); } }
  const br = await ensureChrome(); const ctx = br.contexts()[0]; if (!routed) { routed = true; await ctx.route("**/*", (r: any) => (checkBlocked(r.request().url()) ? r.abort() : r.continue())); }
  const used = new Set([...views.values()].filter((x) => x.kind === "chrome").map((x: any) => x.__page)); let page = ctx.pages().find((p: any) => !used.has(p)); if (!page) page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page); await cdp.send("Page.enable").catch(() => {});
  const v: View & { __page?: any } = { key, name, kind: "chrome", cur: { x: rnd(120, 400), y: rnd(100, 260) }, __page: page,
    send: (m, p) => cdp.send(m, p),
    evalJs: async (code) => { const r = await cdp.send("Runtime.evaluate", { expression: code, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
    size: async () => { const r: any = await v.evalJs("({w: innerWidth, h: innerHeight})"); return { w: r.w, h: r.h }; }, url: async () => page.url(), title: async () => page.title(),
    origin: async () => { const r: any = await v.evalJs("({x: screenX + (outerWidth - innerWidth) / 2, y: screenY + (outerHeight - innerHeight) - (outerWidth - innerWidth) / 2})"); return { x: r.x, y: r.y }; } };
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: cursorScript(name) }).catch(() => {}); page.on("domcontentloaded", () => void inject(v));
  await page.bringToFront().catch(() => {}); views.set(key, v); await inject(v); return v;
}
export function closeAllViews() { for (const v of views.values()) try { v.win?.destroy(); } catch { /* ignore */ } views.clear(); try { chromeBrowser?.close(); } catch { /* ignore */ } chromeBrowser = undefined; }

// ---------------- actions (fast) ----------------
export async function goto(v: View, url: string) {
  if (v.kind === "app") { await Promise.race([v.win!.webContents.loadURL(url).catch((e: any) => { if (!/ERR_ABORTED/.test(String(e))) throw e; }), new Promise((_r, rej) => setTimeout(() => rej(new Error("The page took too long to load.")), 30000))]); return; }
  await v.send("Page.navigate", { url }); const t0 = Date.now(); await sleep(250);
  while (Date.now() - t0 < 30000) { try { if (["interactive", "complete"].includes(await v.evalJs("document.readyState"))) return; } catch { /* navigating */ } await sleep(200); }
}
/** A numbered list of everything clickable/typeable on the page. Cheaper and more reliable than a screenshot, and works with models that cannot see images. */
export async function pageMap(v: View): Promise<{ items: MapItem[]; text: string; url: string; title: string }> {
  return v.evalJs(`(() => { document.querySelectorAll("[data-pars-id]").forEach((e) => e.removeAttribute("data-pars-id"));
    const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 3 && r.height > 3 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && cs.visibility !== "hidden" && cs.display !== "none"; };
    const els = [...document.querySelectorAll('a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[contenteditable=""],[contenteditable=true],[onclick]')].filter(vis).slice(0, 70);
    const items = els.map((e, i) => { e.setAttribute("data-pars-id", String(i + 1)); const t = String(e.innerText || e.value || e.getAttribute("aria-label") || e.placeholder || e.title || e.alt || "").replace(/\\s+/g, " ").trim().slice(0, 70); return { id: i + 1, tag: e.tagName.toLowerCase() + (e.tagName === "INPUT" && e.type ? ":" + e.type : ""), text: t }; });
    return { items, text: String(document.body ? document.body.innerText : "").replace(/\\s+/g, " ").trim().slice(0, 700), url: location.href, title: document.title }; })()`);
}
export const mapText = (m: { items: MapItem[]; text: string; url: string; title: string }) => `PAGE ${m.url} - "${m.title}"\nTEXT: ${m.text}\nCLICKABLE (use the number with browser_click / browser_type):\n${m.items.map((i) => `[${i.id}] ${i.tag} "${i.text}"`).join("\n") || "(nothing found - use browser_screenshot)"}`;

/** Find an element by number, CSS selector or visible text, scroll it into view and return a point inside it. */
export async function pointOf(v: View, a: { selector?: string; text?: string; id?: number }): Promise<{ x: number; y: number } | null> {
  const sel = a.id ? `[data-pars-id="${Number(a.id)}"]` : a.selector;
  const code = `((a) => { let el = null;
    if (a.selector) { try { el = document.querySelector(a.selector); } catch (e) { return null; } }
    else if (a.text) { const t = String(a.text).trim().toLowerCase(); const label = (e) => String(e.innerText || e.value || e.getAttribute("aria-label") || e.placeholder || e.title || "").trim().toLowerCase();
      const all = [...document.querySelectorAll("a,button,input,textarea,select,summary,label,[role=button],[role=link],[onclick],h1,h2,h3,h4,li,span,div,p")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2; });
      el = all.find((e) => label(e) === t) || all.filter((e) => label(e).includes(t)).sort((x, y) => label(x).length - label(y).length)[0] || null; }
    if (!el) return null; el.scrollIntoView({ block: "center", inline: "center" }); const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return null;
    return { x: r.left + r.width * (0.3 + Math.random() * 0.4), y: r.top + r.height * (0.35 + Math.random() * 0.3) }; })(${JSON.stringify(sel ? { selector: sel } : { text: a.text })})`;
  return v.evalJs(code);
}
const mirror = (v: View, o: { x: number; y: number }, x: number, y: number, extra: any = {}) => { cursorShow(); broadcast("cursor:pos", { x: o.x + x, y: o.y + y, id: v.key, name: v.name, ...extra }); };
const show = (v: View, x: number, y: number) => v.evalJs(`window.__parsMove&&window.__parsMove(${x},${y})`).catch(() => {});
/** Very fast, slightly curved mouse movement with synthetic events (the real mouse is never used). */
export async function glide(v: View, x: number, y: number, sig?: AbortSignal) {
  const from = v.cur; const dist = Math.hypot(x - from.x, y - from.y); const n = Math.max(4, Math.min(9, Math.round(dist / 120) + 4)); const o = await v.origin().catch(() => ({ x: 0, y: 0 }));
  const nx = dist ? -(y - from.y) / dist : 0, ny = dist ? (x - from.x) / dist : 0; const bend = rnd(-0.1, 0.1) * dist;
  for (let i = 1; i <= n; i++) {
    const t0 = i / n; const t = t0 < 0.5 ? 2 * t0 * t0 : 1 - Math.pow(-2 * t0 + 2, 2) / 2; const arc = Math.sin(Math.PI * t) * bend;
    const px = from.x + (x - from.x) * t + nx * arc, py = from.y + (y - from.y) * t + ny * arc;
    await Promise.all([v.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: px, y: py, button: "none" }), show(v, px, py)]); mirror(v, o, px, py); await sleep(rnd(2, 4), sig);
  }
  v.cur = { x, y };
}
export async function click(v: View, x: number, y: number, o: { button?: "left" | "right"; double?: boolean } = {}, sig?: AbortSignal) {
  await glide(v, x, y, sig); const org = await v.origin().catch(() => ({ x: 0, y: 0 })); mirror(v, org, x, y, { click: true }); v.evalJs(`window.__parsClick&&window.__parsClick(${x},${y})`).catch(() => {});
  const button = o.button || "left"; const buttons = button === "left" ? 1 : 2;
  for (let i = 1; i <= (o.double ? 2 : 1); i++) { await v.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, buttons, clickCount: i }); await sleep(rnd(12, 30), sig); await v.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, buttons: 0, clickCount: i }); if (i === 1 && o.double) await sleep(rnd(25, 50), sig); }
  await sleep(rnd(50, 120), sig);
}
export async function wheel(v: View, dy: number, sig?: AbortSignal) {
  const { w, h } = await v.size(); await glide(v, w / 2, h / 2, sig); let left = dy;
  while (Math.abs(left) > 0) { const d = Math.sign(left) * Math.min(Math.abs(left), 400); await v.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: v.cur.x, y: v.cur.y, deltaX: 0, deltaY: d }); left -= d; await sleep(rnd(10, 25), sig); }
  await sleep(80, sig);
}
export async function typeText(v: View, text: string, sig?: AbortSignal) {
  const o = await v.origin().catch(() => ({ x: 0, y: 0 })); mirror(v, o, v.cur.x, v.cur.y, { typing: true });
  if (text.length > 40) { await v.send("Input.insertText", { text }); return; }
  for (let i = 0; i < text.length; i += 4) { await v.send("Input.insertText", { text: text.slice(i, i + 4) }); await sleep(rnd(6, 14), sig); }
}
const KC: Record<string, [string, number]> = { Enter: ["Enter", 13], Tab: ["Tab", 9], Escape: ["Escape", 27], Backspace: ["Backspace", 8], Delete: ["Delete", 46], ArrowUp: ["ArrowUp", 38], ArrowDown: ["ArrowDown", 40], ArrowLeft: ["ArrowLeft", 37], ArrowRight: ["ArrowRight", 39], PageUp: ["PageUp", 33], PageDown: ["PageDown", 34], Home: ["Home", 36], End: ["End", 35], Space: [" ", 32] };
export async function press(v: View, combo: string) {
  const parts = combo.split("+").map((s) => s.trim()); const main = parts.pop()!; let mod = 0;
  for (const p of parts) { const l = p.toLowerCase(); if (l === "control" || l === "ctrl") mod |= 2; else if (l === "shift") mod |= 8; else if (l === "alt") mod |= 1; else if (l === "meta" || l === "win") mod |= 4; }
  const named = KC[main]; const key = named ? named[0] : main; const vk = named ? named[1] : main.length === 1 ? main.toUpperCase().charCodeAt(0) : 0;
  const code = named ? main : /^[a-z]$/i.test(main) ? "Key" + main.toUpperCase() : /^\d$/.test(main) ? "Digit" + main : main;
  const cmd = mod === 2 ? (({ a: "selectAll", c: "copy", v: "paste", x: "cut", z: "undo", y: "redo" } as any)[main.toLowerCase()] as string | undefined) : undefined;
  const text = mod === 0 || mod === 8 ? (main === "Enter" ? "\r" : main === "Space" ? " " : named ? undefined : main) : undefined;
  await v.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", modifiers: mod, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, text, commands: cmd ? [cmd] : undefined });
  await v.send("Input.dispatchKeyEvent", { type: "keyUp", modifiers: mod, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
}
export async function shot(v: View): Promise<{ png: Buffer; w: number; h: number }> {
  const { w, h } = await v.size();
  if (v.kind === "app") { let img = await v.win!.webContents.capturePage(); const s = img.getSize(); if (s.width !== w) img = img.resize({ width: w, height: h }); return { png: img.toPNG(), w, h }; }
  const r = await v.send("Page.captureScreenshot", { format: "png" }); return { png: Buffer.from(r.data, "base64"), w, h };
}
