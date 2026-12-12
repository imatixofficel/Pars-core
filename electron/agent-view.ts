import { BrowserWindow, session } from "electron";
import * as C from "./computer";

// A small browser window that belongs to PARS ai (one per agent). It is driven through the Chromium DevTools protocol,
// so the agent has its OWN mouse and keyboard: the user's real mouse is never used and the user can keep working.
let getMain: () => BrowserWindow | undefined = () => undefined;
export const setMainWindowGetter = (f: () => BrowserWindow | undefined) => { getMain = f; };

export interface View { key: string; name: string; win: BrowserWindow; wc: Electron.WebContents; cur: { x: number; y: number } }
const views = new Map<string, View>();
const VW = 820, VH = 520; let hooked = false;

const cursorScript = (name: string) => `(() => {
  if (window.__parsInit) return; window.__parsInit = true; const N = ${JSON.stringify(name)};
  const mk = () => { if (document.getElementById("__pars_cur") || !document.documentElement) return;
    const d = document.createElement("div"); d.id = "__pars_cur";
    d.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;will-change:transform;transform:translate(-120px,-120px);transition:transform 60ms linear";
    d.innerHTML = '<svg width="32" height="32" viewBox="0 0 32 32" style="filter:drop-shadow(0 3px 8px rgba(37,99,235,.75))"><defs><linearGradient id="__pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7dd3fc"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs><path d="M4 3l8.6 24.5 3.6-10.2L26.5 13.7z" fill="url(#__pg)" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg><span style="position:absolute;left:24px;top:22px;background:linear-gradient(135deg,#3b82f6,#2563eb);color:#fff;font:600 11px Segoe UI,Tahoma,sans-serif;padding:2px 10px;border-radius:999px;white-space:nowrap;box-shadow:0 2px 10px rgba(37,99,235,.55)"></span>';
    d.querySelector("span").textContent = N; document.documentElement.appendChild(d); };
  window.__parsMove = (x, y) => { mk(); const d = document.getElementById("__pars_cur"); if (d) d.style.transform = "translate(" + x + "px," + y + "px)"; };
  window.__parsClick = (x, y) => { mk(); const r = document.createElement("div"); r.style.cssText = "position:fixed;left:" + (x - 16) + "px;top:" + (y - 16) + "px;width:32px;height:32px;border-radius:50%;border:2px solid #3b82f6;background:rgba(59,130,246,.18);z-index:2147483646;pointer-events:none;transition:all .5s ease-out"; document.documentElement.appendChild(r); requestAnimationFrame(() => { r.style.transform = "scale(2.2)"; r.style.opacity = "0"; }); setTimeout(() => r.remove(), 650); };
  document.addEventListener("DOMContentLoaded", mk); mk();
})();`;

const sleep = (ms: number, sig?: AbortSignal) => new Promise<void>((res, rej) => { const t = setTimeout(res, ms); sig?.addEventListener("abort", () => { clearTimeout(t); rej(new Error("Stopped")); }, { once: true }); });
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const cdp = (v: View, method: string, params?: any) => v.wc.debugger.sendCommand(method, params);
export const evalJs = (v: View, code: string) => v.wc.executeJavaScript(code, true);
const inject = async (v: View) => { try { await evalJs(v, cursorScript(v.name) + `;window.__parsMove&&window.__parsMove(${v.cur.x},${v.cur.y})`); } catch {} };

export async function getView(key: string, name: string): Promise<View> {
  const old = views.get(key); if (old && !old.win.isDestroyed()) { if (!old.win.isVisible()) old.win.showInactive(); return old; }
  const ses = session.fromPartition("persist:pars-agents");
  if (!hooked) { hooked = true; ses.webRequest.onBeforeRequest((d, cb) => { try { if (/^https?:/i.test(d.url) && C.domainBlocked(d.url)) return cb({ cancel: true }); } catch { /* ignore */ } cb({}); }); ses.setPermissionRequestHandler((_w, _p, cb) => cb(false)); }
  const main = getMain(); const b = main && !main.isDestroyed() ? main.getBounds() : undefined; const n = views.size;
  const win = new BrowserWindow({ parent: main && !main.isDestroyed() ? main : undefined, width: VW, height: VH, useContentSize: true, x: b ? Math.max(0, b.x + b.width - VW - 30 - n * 30) : undefined, y: b ? Math.max(0, b.y + b.height - VH - 40 - n * 30) : undefined, show: false, skipTaskbar: true, title: `${name} - PARS ai`, autoHideMenuBar: true, backgroundColor: "#ffffff", webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.setMenu(null); const wc = win.webContents; const v: View = { key, name, win, wc, cur: { x: rnd(120, 400), y: rnd(100, 260) } };
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) void wc.loadURL(url); return { action: "deny" }; });
  wc.on("will-navigate", (e, u) => { if (!/^https?:/i.test(u) && u !== "about:blank") e.preventDefault(); });
  wc.on("dom-ready", () => void inject(v)); wc.on("did-navigate-in-page", () => void inject(v));
  win.on("closed", () => { views.delete(key); });
  try { wc.debugger.attach("1.3"); await cdp(v, "Emulation.setFocusEmulationEnabled", { enabled: true }); } catch { /* already attached */ }
  await wc.loadURL("about:blank").catch(() => {}); win.showInactive(); views.set(key, v); await inject(v); return v;
}
export function closeAllViews() { for (const v of views.values()) try { v.win.destroy(); } catch { /* ignore */ } views.clear(); }

export async function goto(v: View, url: string) {
  await Promise.race([v.wc.loadURL(url).catch((e: any) => { if (!/ERR_ABORTED/.test(String(e))) throw e; }), new Promise((_r, rej) => setTimeout(() => rej(new Error("The page took too long to load.")), 30000))]);
}
/** Find an element by CSS selector or visible text, scroll it into view and return a point inside it. */
export async function pointOf(v: View, a: { selector?: string; text?: string }): Promise<{ x: number; y: number } | null> {
  const code = `((a) => { let el = null;
    if (a.selector) { try { el = document.querySelector(a.selector); } catch (e) { return null; } }
    else if (a.text) { const t = String(a.text).trim().toLowerCase(); const label = (e) => String(e.innerText || e.value || e.getAttribute("aria-label") || e.placeholder || e.title || "").trim().toLowerCase();
      const all = [...document.querySelectorAll("a,button,input,textarea,select,summary,label,[role=button],[role=link],[onclick],h1,h2,h3,h4,li,span,div,p")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2; });
      el = all.find((e) => label(e) === t) || all.filter((e) => label(e).includes(t)).sort((x, y) => label(x).length - label(y).length)[0] || null; }
    if (!el) return null; el.scrollIntoView({ block: "center", inline: "center" }); const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return null;
    return { x: r.left + r.width * (0.3 + Math.random() * 0.4), y: r.top + r.height * (0.35 + Math.random() * 0.3) }; })(${JSON.stringify(a)})`;
  return evalJs(v, code);
}
const show = (v: View, x: number, y: number) => evalJs(v, `window.__parsMove&&window.__parsMove(${x},${y})`).catch(() => {});
/** Fast, curved mouse movement with synthetic events. */
export async function glide(v: View, x: number, y: number, sig?: AbortSignal) {
  const from = v.cur; const dist = Math.hypot(x - from.x, y - from.y); const n = Math.max(6, Math.min(14, Math.round(dist / 70) + 5));
  const nx = dist ? -(y - from.y) / dist : 0, ny = dist ? (x - from.x) / dist : 0; const bend = rnd(-0.12, 0.12) * dist;
  for (let i = 1; i <= n; i++) {
    const t0 = i / n; const t = t0 < 0.5 ? 2 * t0 * t0 : 1 - Math.pow(-2 * t0 + 2, 2) / 2; const arc = Math.sin(Math.PI * t) * bend;
    const px = from.x + (x - from.x) * t + nx * arc, py = from.y + (y - from.y) * t + ny * arc;
    await cdp(v, "Input.dispatchMouseEvent", { type: "mouseMoved", x: px, y: py, button: "none" }); await show(v, px, py); await sleep(rnd(4, 8), sig);
  }
  v.cur = { x, y };
}
export async function click(v: View, x: number, y: number, o: { button?: "left" | "right"; double?: boolean } = {}, sig?: AbortSignal) {
  await glide(v, x, y, sig); await sleep(rnd(40, 90), sig); await evalJs(v, `window.__parsClick&&window.__parsClick(${x},${y})`).catch(() => {});
  const button = o.button || "left"; const buttons = button === "left" ? 1 : 2;
  for (let i = 1; i <= (o.double ? 2 : 1); i++) { await cdp(v, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, buttons, clickCount: i }); await sleep(rnd(25, 60), sig); await cdp(v, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, buttons: 0, clickCount: i }); if (i === 1 && o.double) await sleep(rnd(40, 80), sig); }
  await sleep(rnd(120, 260), sig);
}
export async function wheel(v: View, dy: number, sig?: AbortSignal) {
  const [w, h] = v.win.getContentSize(); await glide(v, w / 2, h / 2, sig); let left = dy;
  while (Math.abs(left) > 0) { const d = Math.sign(left) * Math.min(Math.abs(left), 300); await cdp(v, "Input.dispatchMouseEvent", { type: "mouseWheel", x: v.cur.x, y: v.cur.y, deltaX: 0, deltaY: d }); left -= d; await sleep(rnd(20, 45), sig); }
  await sleep(150, sig);
}
export async function typeText(v: View, text: string, sig?: AbortSignal) {
  if (text.length > 60) { await cdp(v, "Input.insertText", { text }); return; }
  for (let i = 0; i < text.length; i += 2) { await cdp(v, "Input.insertText", { text: text.slice(i, i + 2) }); await sleep(rnd(10, 28), sig); }
}
const KC: Record<string, [string, number]> = { Enter: ["Enter", 13], Tab: ["Tab", 9], Escape: ["Escape", 27], Backspace: ["Backspace", 8], Delete: ["Delete", 46], ArrowUp: ["ArrowUp", 38], ArrowDown: ["ArrowDown", 40], ArrowLeft: ["ArrowLeft", 37], ArrowRight: ["ArrowRight", 39], PageUp: ["PageUp", 33], PageDown: ["PageDown", 34], Home: ["Home", 36], End: ["End", 35], Space: [" ", 32] };
export async function press(v: View, combo: string) {
  const parts = combo.split("+").map((s) => s.trim()); const main = parts.pop()!; let mod = 0;
  for (const p of parts) { const l = p.toLowerCase(); if (l === "control" || l === "ctrl") mod |= 2; else if (l === "shift") mod |= 8; else if (l === "alt") mod |= 1; else if (l === "meta" || l === "win") mod |= 4; }
  const named = KC[main]; const key = named ? named[0] : main; const vk = named ? named[1] : main.length === 1 ? main.toUpperCase().charCodeAt(0) : 0;
  const code = named ? main : /^[a-z]$/i.test(main) ? "Key" + main.toUpperCase() : /^\d$/.test(main) ? "Digit" + main : main;
  const cmd = mod === 2 ? (({ a: "selectAll", c: "copy", v: "paste", x: "cut", z: "undo", y: "redo" } as any)[main.toLowerCase()] as string | undefined) : undefined;
  const text = mod === 0 || mod === 8 ? (main === "Enter" ? "\r" : main === "Space" ? " " : named ? undefined : main) : undefined;
  await cdp(v, "Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", modifiers: mod, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, text, commands: cmd ? [cmd] : undefined });
  await cdp(v, "Input.dispatchKeyEvent", { type: "keyUp", modifiers: mod, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
}
export async function shot(v: View): Promise<{ png: Buffer; w: number; h: number }> {
  const [w, h] = v.win.getContentSize(); let img = await v.wc.capturePage(); const s = img.getSize(); if (s.width !== w) img = img.resize({ width: w, height: h });
  return { png: img.toPNG(), w, h };
}
