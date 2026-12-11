import type { ToolSpec } from "./providers";
import { getSettings, uid } from "./db";
import { ask, setControlling } from "./control";
import { addLog } from "./log";
import { PermissionError } from "./permissions";
import * as C from "./computer";

const COLORS = ["#7c5cff", "#ff5c8a", "#22c1a0", "#ffb020", "#3aa0ff", "#ff7a3d", "#9acd32", "#e056fd"];
export const colorFor = (name: string) => { let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
export const agentKey = (c: any) => (c?.agent?.name as string) || "main";

export const AGENT_GUIDE = `
HOW TO WORK LIKE A PERSON IN YOUR OWN BROWSER WINDOW
You have your OWN browser window and your OWN colored mouse cursor with your name on it. It never uses the user's real mouse or keyboard, so the user can keep working while you work.
1. browser_goto opens a page. 2. browser_screenshot shows the page (1280x800). 3. To click: prefer browser_click with the visible text or a CSS selector. If that fails, read x,y from the LATEST screenshot and use browser_click_at. 4. browser_type clicks a field and types into it; submit:true presses Enter. 5. browser_scroll to see more of the page; browser_key for Enter, Tab, Escape, PageDown, Control+A. 6. After EVERY action that changes the page, call browser_screenshot or browser_text again and check the result before the next step. Never reuse coordinates from an old screenshot. 7. Banking, mail, password and payment pages are blocked: stop and tell the user. 8. If an action fails twice, change approach (another selector, other coordinates, another site). Never repeat the same failing action more than twice.
LONG TASKS: Work through the whole task without asking permission for every small step. Keep a short numbered plan and say which step you are on. Do NOT stop after a few actions - keep going until the task is completely finished, then give a short final report. If you were interrupted, continue from the last completed step instead of starting over.
Desktop apps other than the browser share the user's single real mouse: use them only when the user granted that app and no direct tool exists.`;

const cursorScript = (name: string, color: string) => `(() => {
  if (window.__parsInit) return; window.__parsInit = true;
  const N = ${JSON.stringify(name)}, C = ${JSON.stringify(color)};
  const mk = () => { if (document.getElementById("__pars_cur") || !document.documentElement) return;
    const d = document.createElement("div"); d.id = "__pars_cur";
    d.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;will-change:transform;transform:translate(-100px,-100px)";
    d.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" style="filter:drop-shadow(0 1px 3px rgba(0,0,0,.55))"><path d="M3 2l7.5 19 2.6-7.9L21 10.5z" fill="' + C + '" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><span style="position:absolute;left:20px;top:18px;background:' + C + ';color:#fff;font:600 11px Segoe UI,Tahoma,sans-serif;padding:1px 7px;border-radius:9px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.4)"></span>';
    d.querySelector("span").textContent = N; document.documentElement.appendChild(d); };
  window.__parsMove = (x, y) => { mk(); const d = document.getElementById("__pars_cur"); if (d) d.style.transform = "translate(" + x + "px," + y + "px)"; };
  window.__parsClick = (x, y) => { mk(); const r = document.createElement("div"); r.style.cssText = "position:fixed;left:" + (x - 14) + "px;top:" + (y - 14) + "px;width:28px;height:28px;border-radius:50%;border:2px solid " + C + ";z-index:2147483646;pointer-events:none;transition:all .45s ease-out;opacity:.9"; document.documentElement.appendChild(r); requestAnimationFrame(() => { r.style.transform = "scale(2)"; r.style.opacity = "0"; }); setTimeout(() => r.remove(), 600); };
  document.addEventListener("DOMContentLoaded", mk); mk();
})();`;

const sleep = (ms: number, c: any) => new Promise<void>((res, rej) => { const t = setTimeout(res, ms); c?.run?.ac?.signal?.addEventListener("abort", () => { clearTimeout(t); rej(new Error("Stopped")); }, { once: true }); });
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pos = new WeakMap<object, { x: number; y: number }>();
const ready = new WeakSet<object>();
const bez = (p0: number, p1: number, p2: number, p3: number, t: number) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; };

async function prep(page: any, name: string) {
  if (ready.has(page)) return; ready.add(page); const s = cursorScript(name, colorFor(name));
  await page.addInitScript(s).catch(() => {}); await page.evaluate(s).catch(() => {});
}
async function showAt(page: any, x: number, y: number) { await page.evaluate((p: number[]) => (window as any).__parsMove?.(p[0], p[1]), [x, y]).catch(() => {}); }
/** Move the agent's own virtual mouse along a curved, human-like path (synthetic events - the real mouse is never touched). */
async function glide(page: any, x: number, y: number, c: any) {
  const from = pos.get(page) || { x: rnd(60, 300), y: rnd(60, 300) }; const dist = Math.hypot(x - from.x, y - from.y);
  const n = Math.max(10, Math.min(45, Math.round(dist / 22) + 8)); const nx = dist ? -(y - from.y) / dist : 0, ny = dist ? (x - from.x) / dist : 0; const bend = rnd(-0.15, 0.15) * dist;
  const c1 = { x: from.x + (x - from.x) * 0.3 + nx * bend, y: from.y + (y - from.y) * 0.3 + ny * bend }, c2 = { x: from.x + (x - from.x) * 0.75 + nx * bend * 0.5, y: from.y + (y - from.y) * 0.75 + ny * bend * 0.5 };
  for (let i = 1; i <= n; i++) {
    const t0 = i / n; const t = t0 < 0.5 ? 4 * t0 * t0 * t0 : 1 - Math.pow(-2 * t0 + 2, 3) / 2;
    const px = bez(from.x, c1.x, c2.x, x, t), py = bez(from.y, c1.y, c2.y, y, t);
    await page.mouse.move(px, py); await showAt(page, px, py); await sleep(rnd(7, 16), c);
  }
  pos.set(page, { x, y });
}
async function clickAt(page: any, x: number, y: number, c: any, o: { button?: "left" | "right"; double?: boolean } = {}) {
  await glide(page, x, y, c); await sleep(rnd(80, 200), c);
  await page.evaluate((p: number[]) => (window as any).__parsClick?.(p[0], p[1]), [x, y]).catch(() => {});
  await page.mouse.click(x, y, { button: o.button || "left", clickCount: o.double ? 2 : 1, delay: rnd(40, 90) });
  await sleep(rnd(200, 450), c);
}
const locate = (p: any, a: any) => { if (a.text) return p.getByText(String(a.text), { exact: false }).first(); if (a.selector) return p.locator(String(a.selector)).first(); throw new Error("Give a selector or the visible text of the element."); };
const pointOf = async (loc: any) => { await loc.scrollIntoViewIfNeeded({ timeout: 8000 }); const b = await loc.boundingBox(); if (!b) throw new Error("The element is not visible on the page."); return { x: b.x + b.width * rnd(0.3, 0.7), y: b.y + b.height * rnd(0.35, 0.65) }; };
const KEYS: Record<string, string> = { ctrl: "Control", control: "Control", shift: "Shift", alt: "Alt", enter: "Enter", return: "Enter", tab: "Tab", esc: "Escape", escape: "Escape", space: "Space", backspace: "Backspace", delete: "Delete", del: "Delete", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown" };
const normKeys = (s: string) => s.split("+").map((t) => KEYS[t.trim().toLowerCase()] || t.trim()).join("+");
const obj = (properties: any, required: string[] = []) => ({ type: "object", properties, required });
const S = { type: "string" }; const Num = { type: "number" };

type Res = string | { text: string; images?: string[] };
export function makeBrowserTools(deps: { need: (c: any, app: string, level: any, why: string) => Promise<any>; guard: (c: any, source: string, text: string) => Promise<string> }) {
  const { need, guard } = deps;
  const pageOf = async (c: any) => { const s = getSettings(); const name = agentKey(c); const p = await C.agentPage(name, s.allowedDomains, s.blockedDomains); await prep(p, name === "main" ? "PARS ai" : name); return p; };
  const log = (c: any, tool: string, detail: string) => addLog({ kind: "tool", chatId: c.chatId, appId: "browser", tool, detail });
  const T: { spec: ToolSpec; run: (a: any, c: any) => Promise<Res> }[] = [
    { spec: { name: "browser_goto", description: "Open a URL in YOUR OWN browser window (needs Read+Write+Web access to Browser). Banking, mail and password-manager sites are blocked.", parameters: obj({ url: S }, ["url"]) },
      run: async (a, c) => { await need(c, "browser", 2, "open a website"); const b = C.domainBlocked(a.url); if (b) throw new PermissionError(`Blocked (${b}). Ask the user to do this step themselves.`); const p = await pageOf(c); setControlling(c.run, true); await p.goto(a.url, { timeout: 30000, waitUntil: "domcontentloaded" }); log(c, "browser_goto", a.url); return `Opened ${p.url()} - title: ${await p.title()}. Take a screenshot to see it.`; } },
    { spec: { name: "browser_search", description: "Search Google in your browser window and return the result links.", parameters: obj({ query: S }, ["query"]) },
      run: async (a, c) => { await need(c, "browser", 2, "search the web"); const p = await pageOf(c); setControlling(c.run, true); await p.goto("https://www.google.com/search?q=" + encodeURIComponent(a.query), { waitUntil: "domcontentloaded" }); const links = await p.$$eval("a h3", (hs: any[]) => hs.slice(0, 8).map((h) => `${h.textContent} - ${h.closest("a")?.href}`)); return guard(c, "google", links.join("\n") || "No results parsed (maybe a consent/captcha page - use browser_screenshot)."); } },
    { spec: { name: "browser_text", description: "Get the visible text of the current page.", parameters: obj({}) },
      run: async (_a, c) => { await need(c, "browser", 1, "read the page"); const p = await pageOf(c); return guard(c, p.url(), await p.evaluate(() => document.body.innerText)); } },
    { spec: { name: "browser_click", description: "Move your own mouse to an element (CSS selector or visible text) and click it.", parameters: obj({ selector: S, text: S, double: { type: "boolean" } }) },
      run: async (a, c) => { await need(c, "browser", 2, "click on a page"); const p = await pageOf(c); setControlling(c.run, true); const loc = locate(p, a); try { const pt = await pointOf(loc); await clickAt(p, pt.x, pt.y, c, { double: !!a.double }); } catch (e: any) { if (/Stopped/.test(String(e.message))) throw e; await loc.click({ timeout: 6000 }); } await p.waitForLoadState("domcontentloaded", { timeout: 4000 }).catch(() => {}); log(c, "browser_click", a.text || a.selector); return "Clicked. Now at " + p.url() + ". Take a screenshot to check the result."; } },
    { spec: { name: "browser_click_at", description: "Move your own mouse to pixel coordinates from the LATEST browser_screenshot (1280x800) and click.", parameters: obj({ x: Num, y: Num, button: { type: "string", enum: ["left", "right"] }, double: { type: "boolean" } }, ["x", "y"]) },
      run: async (a, c) => { await need(c, "browser", 2, "click on a page"); const p = await pageOf(c); setControlling(c.run, true); await clickAt(p, Number(a.x), Number(a.y), c, { button: a.button, double: !!a.double }); await p.waitForLoadState("domcontentloaded", { timeout: 3000 }).catch(() => {}); log(c, "browser_click_at", `(${a.x},${a.y})`); return "Clicked. Take a screenshot to check the result."; } },
    { spec: { name: "browser_type", description: "Click a form field and type into it. Never used for passwords - ask the user to log in themselves.", parameters: obj({ selector: S, text: S, submit: { type: "boolean" } }, ["selector", "text"]) },
      run: async (a, c) => { await need(c, "browser", 2, "fill a form"); const p = await pageOf(c); const loc = p.locator(String(a.selector)).first();
        const isPw = await loc.evaluate((e: any) => (e.type || "").toLowerCase() === "password" || /pass|رمز/i.test((e.name || "") + (e.id || "") + (e.autocomplete || ""))).catch(() => false); if (isPw) throw new PermissionError("This is a password field. Ask the user to log in themselves; I never type passwords.");
        setControlling(c.run, true); try { const pt = await pointOf(loc); await clickAt(p, pt.x, pt.y, c); } catch (e: any) { if (/Stopped/.test(String(e.message))) throw e; }
        await loc.fill(""); const txt = String(a.text); if (txt.length <= 300) await p.keyboard.type(txt, { delay: 35 }); else await loc.fill(txt); if (a.submit) { await sleep(rnd(200, 400), c); await p.keyboard.press("Enter"); } log(c, "browser_type", String(a.selector)); return "Typed."; } },
    { spec: { name: "browser_scroll", description: "Scroll the page with your own mouse wheel. amount in pixels: positive = down, negative = up (about 600 = one screen).", parameters: obj({ amount: Num }, ["amount"]) },
      run: async (a, c) => { await need(c, "browser", 1, "scroll the page"); const p = await pageOf(c); setControlling(c.run, true); const v = p.viewportSize() || { width: 1280, height: 800 }; await glide(p, v.width / 2, v.height / 2, c); let left = Number(a.amount) || 600; while (Math.abs(left) > 0) { const d = Math.sign(left) * Math.min(Math.abs(left), 200); await p.mouse.wheel(0, d); left -= d; await sleep(rnd(40, 90), c); } await sleep(300, c); return "Scrolled. Take a screenshot to see the page."; } },
    { spec: { name: "browser_key", description: "Press a key or shortcut inside the page: Enter, Tab, Escape, PageDown, ArrowDown, Control+A, Control+C ...", parameters: obj({ keys: S }, ["keys"]) },
      run: async (a, c) => { await need(c, "browser", 2, "press keys on a page"); const k = normKeys(String(a.keys)); if (/^alt\+f4$|^control\+w$|^control\+shift\+w$/i.test(k)) throw new Error(`Key combination "${a.keys}" is not allowed.`); const p = await pageOf(c); setControlling(c.run, true); await p.keyboard.press(k); await sleep(rnd(150, 350), c); return "Done."; } },
    { spec: { name: "browser_screenshot", description: "Screenshot YOUR browser window (1280x800). Use it after every action to check the result and to get coordinates for browser_click_at.", parameters: obj({}) },
      run: async (_a, c) => { await need(c, "browser", 1, "see the page"); if (!c.isLocal && !c.shotAllowed && !getSettings().sendScreenshotsOnline) { const r = await ask({ id: uid(), chatId: c.chatId, kind: "confirm", title: "Send screenshots to an online model?", detail: "Screenshots may contain private information and will be sent to the model's server." }, c.signal); if (r.decision !== "allow" && r.decision !== "once") throw new PermissionError("Screenshot not sent."); c.shotAllowed = true; }
        const p = await pageOf(c); const b: Buffer = await p.screenshot({ type: "png" }); const v = p.viewportSize() || { width: 1280, height: 800 }; return { text: `Screenshot of ${p.url()} (${v.width}x${v.height}). Coordinates for browser_click_at match this image.`, images: ["data:image/png;base64," + b.toString("base64")] }; } },
  ];
  return { specs: T.map((t) => t.spec), run: async (name: string, a: any, c: any): Promise<Res | undefined> => { const t = T.find((x) => x.spec.name === name); return t ? t.run(a, c) : undefined; } };
}
