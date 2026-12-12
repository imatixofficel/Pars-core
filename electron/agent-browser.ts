import type { ToolSpec } from "./providers";
import { getSettings, uid } from "./db";
import { ask } from "./control";
import { addLog } from "./log";
import { PermissionError } from "./permissions";
import * as C from "./computer";
import * as AV from "./agent-view";

const COLORS = ["#7c5cff", "#ff5c8a", "#22c1a0", "#ffb020", "#3aa0ff", "#ff7a3d", "#9acd32", "#e056fd"];
export const colorFor = (name: string) => { let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
export const agentKey = (c: any) => (c?.agent?.name as string) || "main";

export const AGENT_GUIDE = `
HOW TO WORK LIKE A PERSON IN YOUR OWN BROWSER WINDOW
You have your OWN browser window and your OWN colored mouse cursor with your name on it. It never uses the user's real mouse or keyboard, so the user can keep working while you work.
1. browser_goto opens a page. 2. browser_screenshot shows the page (its size is written next to the screenshot). The page opens in a small browser window inside PARS ai. 3. To click: prefer browser_click with the visible text or a CSS selector. If that fails, read x,y from the LATEST screenshot and use browser_click_at. 4. browser_type clicks a field and types into it; submit:true presses Enter. 5. browser_scroll to see more of the page; browser_key for Enter, Tab, Escape, PageDown, Control+A. 6. After EVERY action that changes the page, call browser_screenshot or browser_text again and check the result before the next step. Never reuse coordinates from an old screenshot. 7. Banking, mail, password and payment pages are blocked: stop and tell the user. 8. If an action fails twice, change approach (another selector, other coordinates, another site). Never repeat the same failing action more than twice.
LONG TASKS: Work through the whole task without asking permission for every small step. Keep a short numbered plan and say which step you are on. Do NOT stop after a few actions - keep going until the task is completely finished, then give a short final report. If you were interrupted, continue from the last completed step instead of starting over.
Desktop apps other than the browser share the user's single real mouse: use them only when the user granted that app and no direct tool exists.`;

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const obj = (properties: any, required: string[] = []) => ({ type: "object", properties, required });
const S = { type: "string" }; const Num = { type: "number" };
const KEYS: Record<string, string> = { ctrl: "Control", control: "Control", shift: "Shift", alt: "Alt", enter: "Enter", return: "Enter", tab: "Tab", esc: "Escape", escape: "Escape", space: "Space", backspace: "Backspace", delete: "Delete", del: "Delete", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown" };
const normKeys = (s: string) => s.split("+").map((t) => KEYS[t.trim().toLowerCase()] || t.trim()).join("+");

type Res = string | { text: string; images?: string[] };
export function makeBrowserTools(deps: { need: (c: any, app: string, level: any, why: string) => Promise<any>; guard: (c: any, source: string, text: string) => Promise<string> }) {
  const { need, guard } = deps;
  const viewOf = (c: any) => { const k = agentKey(c); return AV.getView(k, k === "main" ? "PARS ai" : k); };
  const log = (c: any, tool: string, detail: string) => addLog({ kind: "tool", chatId: c.chatId, appId: "browser", tool, detail });
  const sig = (c: any): AbortSignal | undefined => c?.run?.ac?.signal;
  const T: { spec: ToolSpec; run: (a: any, c: any) => Promise<Res> }[] = [
    { spec: { name: "browser_goto", description: "Open a URL in YOUR OWN small browser window inside PARS ai (needs Read+Write+Web access to Browser). Banking, mail and password-manager sites are blocked.", parameters: obj({ url: S }, ["url"]) },
      run: async (a, c) => { await need(c, "browser", 2, "open a website"); const b = C.domainBlocked(a.url); if (b) throw new PermissionError(`Blocked (${b}). Ask the user to do this step themselves.`); const v = await viewOf(c); await AV.goto(v, a.url); log(c, "browser_goto", a.url); return `Opened ${v.wc.getURL()} - title: ${v.wc.getTitle()}. Take a screenshot to see it.`; } },
    { spec: { name: "browser_search", description: "Search Google in your browser window and return the result links.", parameters: obj({ query: S }, ["query"]) },
      run: async (a, c) => { await need(c, "browser", 2, "search the web"); const v = await viewOf(c); await AV.goto(v, "https://www.google.com/search?q=" + encodeURIComponent(a.query)); const links: string[] = await AV.evalJs(v, `[...document.querySelectorAll("a h3")].slice(0, 8).map((h) => h.textContent + " - " + (h.closest("a") || {}).href)`); return guard(c, "google", links.join("\n") || "No results parsed (maybe a consent/captcha page - use browser_screenshot)."); } },
    { spec: { name: "browser_text", description: "Get the visible text of the current page.", parameters: obj({}) },
      run: async (_a, c) => { await need(c, "browser", 1, "read the page"); const v = await viewOf(c); return guard(c, v.wc.getURL(), String(await AV.evalJs(v, "document.body ? document.body.innerText : ''")).slice(0, 60000)); } },
    { spec: { name: "browser_click", description: "Move your own mouse to an element (CSS selector or visible text) and click it.", parameters: obj({ selector: S, text: S, double: { type: "boolean" } }) },
      run: async (a, c) => { await need(c, "browser", 2, "click on a page"); const v = await viewOf(c); if (!a.selector && !a.text) throw new Error("Give a selector or the visible text of the element."); const pt = await AV.pointOf(v, a); if (!pt) throw new Error("Element not found or not visible. Take a screenshot and use browser_click_at."); await AV.click(v, pt.x, pt.y, { double: !!a.double }, sig(c)); log(c, "browser_click", a.text || a.selector); return "Clicked. Now at " + v.wc.getURL() + ". Take a screenshot to check the result."; } },
    { spec: { name: "browser_click_at", description: "Move your own mouse to pixel coordinates from the LATEST browser_screenshot and click.", parameters: obj({ x: Num, y: Num, button: { type: "string", enum: ["left", "right"] }, double: { type: "boolean" } }, ["x", "y"]) },
      run: async (a, c) => { await need(c, "browser", 2, "click on a page"); const v = await viewOf(c); await AV.click(v, Number(a.x), Number(a.y), { button: a.button, double: !!a.double }, sig(c)); log(c, "browser_click_at", `(${a.x},${a.y})`); return "Clicked. Take a screenshot to check the result."; } },
    { spec: { name: "browser_type", description: "Click a form field and type into it (replaces its content). Never used for passwords - ask the user to log in themselves.", parameters: obj({ selector: S, text: S, submit: { type: "boolean" } }, ["selector", "text"]) },
      run: async (a, c) => { await need(c, "browser", 2, "fill a form"); const v = await viewOf(c);
        const info: any = await AV.evalJs(v, `((s) => { let e = null; try { e = document.querySelector(s); } catch (x) {} if (!e) return null; return { pw: (e.type || "").toLowerCase() === "password" || /pass|\u0631\u0645\u0632/i.test((e.name || "") + (e.id || "") + (e.autocomplete || "")) }; })(${JSON.stringify(String(a.selector))})`);
        if (!info) throw new Error("Field not found. Take a screenshot to see the page."); if (info.pw) throw new PermissionError("This is a password field. Ask the user to log in themselves; I never type passwords.");
        const pt = await AV.pointOf(v, { selector: String(a.selector) }); if (pt) await AV.click(v, pt.x, pt.y, {}, sig(c));
        await AV.evalJs(v, `((s) => { const e = document.querySelector(s); if (!e) return; e.focus(); if (e.select) e.select(); else document.execCommand("selectAll"); })(${JSON.stringify(String(a.selector))})`);
        await AV.typeText(v, String(a.text), sig(c)); if (a.submit) { await new Promise((r) => setTimeout(r, rnd(120, 260))); await AV.press(v, "Enter"); } log(c, "browser_type", String(a.selector)); return "Typed."; } },
    { spec: { name: "browser_scroll", description: "Scroll the page with your own mouse wheel. amount in pixels: positive = down, negative = up (about 500 = one screen).", parameters: obj({ amount: Num }, ["amount"]) },
      run: async (a, c) => { await need(c, "browser", 1, "scroll the page"); const v = await viewOf(c); await AV.wheel(v, Number(a.amount) || 500, sig(c)); return "Scrolled. Take a screenshot to see the page."; } },
    { spec: { name: "browser_key", description: "Press a key or shortcut inside the page: Enter, Tab, Escape, PageDown, ArrowDown, Control+A, Control+C ...", parameters: obj({ keys: S }, ["keys"]) },
      run: async (a, c) => { await need(c, "browser", 2, "press keys on a page"); const k = normKeys(String(a.keys)); if (/^alt\+f4$|^control\+w$|^control\+shift\+w$/i.test(k)) throw new Error(`Key combination "${a.keys}" is not allowed.`); const v = await viewOf(c); await AV.press(v, k); await new Promise((r) => setTimeout(r, 150)); return "Done."; } },
    { spec: { name: "browser_screenshot", description: "Screenshot YOUR browser window. Use it after every action to check the result and to get coordinates for browser_click_at.", parameters: obj({}) },
      run: async (_a, c) => { await need(c, "browser", 1, "see the page"); if (!c.isLocal && !c.shotAllowed && !getSettings().sendScreenshotsOnline) { const r = await ask({ id: uid(), chatId: c.chatId, kind: "confirm", title: "Send screenshots to an online model?", detail: "Screenshots may contain private information and will be sent to the model's server." }, c.signal); if (r.decision !== "allow" && r.decision !== "once") throw new PermissionError("Screenshot not sent."); c.shotAllowed = true; }
        const v = await viewOf(c); const s = await AV.shot(v); return { text: `Screenshot of ${v.wc.getURL()} (${s.w}x${s.h} pixels). Coordinates for browser_click_at match this image.`, images: ["data:image/png;base64," + s.png.toString("base64")] }; } },
  ];
  return { specs: T.map((t) => t.spec), run: async (name: string, a: any, c: any): Promise<Res | undefined> => { const t = T.find((x) => x.spec.name === name); return t ? t.run(a, c) : undefined; } };
}
