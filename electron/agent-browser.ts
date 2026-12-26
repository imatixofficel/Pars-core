import type { ToolSpec } from "./providers";
import { getSettings, uid } from "./db";
import { ask } from "./control";
import { addLog } from "./log";
import { PermissionError } from "./permissions";
import path from "node:path";
import * as C from "./computer";
import * as AV from "./agent-view";

const COLORS = ["#7c5cff", "#ff5c8a", "#22c1a0", "#ffb020", "#3aa0ff", "#ff7a3d", "#9acd32", "#e056fd"];
export const colorFor = (name: string) => { let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
export const agentKey = (c: any) => (c?.agent?.name as string) || "main";

export const AGENT_GUIDE = `
HOW TO WORK FAST LIKE A PERSON IN YOUR OWN BROWSER
You have your OWN browser window (a small one inside PARS ai) and your OWN blue mouse cursor with your name on it. It never uses the user's real mouse or keyboard, so the user keeps working. The user also sees your blue cursor moving on their screen.
SPEED RULES (very important - be quick, use as few steps as possible):
1. browser_goto opens a page AND already returns a numbered map of everything clickable plus the page text. Use that instead of a screenshot.
2. Click with browser_click {id:N} (N from the map). Type with browser_type {id:N, text, submit:true}. After a click/type the new page map is returned too, so you rarely need browser_map or a screenshot.
3. Use browser_screenshot ONLY when the map is not enough (images, canvas, video results). Then browser_click_at with coordinates from that latest screenshot.
4. browser_scroll to see more, browser_key for Enter/Tab/Escape/PageDown/Control+A. If the user allows it, browser_mode {mode:"chrome"} moves you into their real Chrome (separate agent profile).
5. Never repeat the same failing action more than twice: change approach. Banking, mail, password and payment pages are blocked: stop and tell the user. Never type passwords.
6. Do several independent things in ONE reply when you can (multiple tool calls).
LONG TASKS: Work through the whole task without asking permission for every small step. Keep a short numbered plan and say which step you are on. Do NOT stop after a few actions - keep going until the task is completely finished, then give a short final report. If you were interrupted, continue from the last completed step instead of starting over.
Desktop apps other than the browser share the user's single real mouse: use them only when the user granted that app and no direct tool exists.`;

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const obj = (properties: any, required: string[] = []) => ({ type: "object", properties, required });
const S = { type: "string" }; const Num = { type: "number" };
const KEYS: Record<string, string> = { ctrl: "Control", control: "Control", shift: "Shift", alt: "Alt", enter: "Enter", return: "Enter", tab: "Tab", esc: "Escape", escape: "Escape", space: "Space", backspace: "Backspace", delete: "Delete", del: "Delete", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown" };
const normKeys = (s: string) => s.split("+").map((t) => KEYS[t.trim().toLowerCase()] || t.trim()).join("+");

type Res = string | { text: string; images?: string[] };
const chromeKeys = new Set<string>();
export function makeBrowserTools(deps: { need: (c: any, app: string, level: any, why: string) => Promise<any>; guard: (c: any, source: string, text: string) => Promise<string> }) {
  const { need, guard } = deps;
  const viewOf = (c: any) => { const k = agentKey(c); const nm = k === "main" ? "PARS ai" : k; return chromeKeys.has(k) ? AV.getChromeView(k, nm) : AV.getView(k, nm); };
  const log = (c: any, tool: string, detail: string) => addLog({ kind: "tool", chatId: c.chatId, appId: "browser", tool, detail });
  const sig = (c: any): AbortSignal | undefined => c?.run?.ac?.signal;
  // waiting costs no credit, a retry does: wait until the page stops changing (max about 6s)
  const settle = async (v: AV.View) => {
    let last = ""; let same = 0;
    for (let i = 0; i < 20 && same < 2; i++) {
      await new Promise((r) => setTimeout(r, 300));
      try { const now = String(await v.evalJs("document.readyState + ':' + document.getElementsByTagName('*').length + ':' + (document.body ? document.body.innerText.length : 0)")); same = now === last && !now.startsWith("loading") ? same + 1 : 0; last = now; } catch { same = 0; }
    }
  };
  const mapOf = async (v: AV.View) => { await settle(v); try { return AV.mapText(await AV.pageMap(v)); } catch { return "(page is still loading - call browser_map in a moment)"; } };
  const sel = (a: any) => (a.id ? { id: Number(a.id) } : a.selector ? { selector: String(a.selector) } : a.text ? { text: String(a.text) } : null);
  const T: { spec: ToolSpec; run: (a: any, c: any) => Promise<Res> }[] = [
    { spec: { name: "browser_goto", description: "Open a URL in YOUR OWN browser. Returns the page text and a numbered map of clickable things (use the numbers with browser_click/browser_type). Needs Read+Write+Web access to Browser. Banking, mail and password sites are blocked.", parameters: obj({ url: S }, ["url"]) },
      run: async (a, c) => { await need(c, "browser", 2, "open a website"); const b = C.domainBlocked(a.url); if (b) throw new PermissionError(`Blocked (${b}). Ask the user to do this step themselves.`); const v = await viewOf(c); await AV.goto(v, a.url); log(c, "browser_goto", a.url); return guard(c, a.url, await mapOf(v)); } },
    { spec: { name: "browser_map", description: "Numbered map of everything clickable/typeable on the current page plus the page text (cheap alternative to a screenshot).", parameters: obj({}) },
      run: async (_a, c) => { await need(c, "browser", 1, "read the page"); const v = await viewOf(c); return guard(c, await v.url(), await mapOf(v)); } },
    { spec: { name: "browser_search", description: "Search Google in your browser and return the result links.", parameters: obj({ query: S }, ["query"]) },
      run: async (a, c) => { await need(c, "browser", 2, "search the web"); const v = await viewOf(c); await AV.goto(v, "https://www.google.com/search?q=" + encodeURIComponent(a.query)); const links: string[] = await v.evalJs(`[...document.querySelectorAll("a h3")].slice(0, 8).map((h) => h.textContent + " - " + (h.closest("a") || {}).href)`); return guard(c, "google", links.join("\n") || "No results parsed (maybe a consent/captcha page - use browser_map or browser_screenshot)."); } },
    { spec: { name: "browser_text", description: "Get the full visible text of the current page.", parameters: obj({}) },
      run: async (_a, c) => { await need(c, "browser", 1, "read the page"); const v = await viewOf(c); return guard(c, await v.url(), String(await v.evalJs("document.body ? document.body.innerText : ''")).slice(0, 60000)); } },
    { spec: { name: "browser_click", description: "Move your own mouse to an element and click it. Give id (number from the page map), or selector, or visible text. Returns the new page map.", parameters: obj({ id: Num, selector: S, text: S, double: { type: "boolean" } }) },
      run: async (a, c) => { await need(c, "browser", 2, "click on a page"); const v = await viewOf(c); const s = sel(a); if (!s) throw new Error("Give id, selector or text."); const pt = await AV.pointOf(v, s); if (!pt) throw new Error("Element not found (the page may have changed). Call browser_map again."); await AV.click(v, pt.x, pt.y, { double: !!a.double }, sig(c)); log(c, "browser_click", String(a.id || a.text || a.selector)); return guard(c, await v.url(), await mapOf(v)); } },
    { spec: { name: "browser_click_at", description: "Move your own mouse to pixel coordinates from the LATEST browser_screenshot and click.", parameters: obj({ x: Num, y: Num, button: { type: "string", enum: ["left", "right"] }, double: { type: "boolean" } }, ["x", "y"]) },
      run: async (a, c) => { await need(c, "browser", 2, "click on a page"); const v = await viewOf(c); await AV.click(v, Number(a.x), Number(a.y), { button: a.button, double: !!a.double }, sig(c)); log(c, "browser_click_at", `(${a.x},${a.y})`); return guard(c, await v.url(), await mapOf(v)); } },
    { spec: { name: "browser_type", description: "Click a form field (id from the page map, or selector) and type into it, replacing its content. submit:true presses Enter. Never for passwords.", parameters: obj({ id: Num, selector: S, text: S, submit: { type: "boolean" } }, ["text"]) },
      run: async (a, c) => { await need(c, "browser", 2, "fill a form"); const v = await viewOf(c); const s = sel(a); if (!s || !("id" in s || "selector" in s)) throw new Error("Give the id (from the page map) or a selector of the field."); const q = a.id ? `[data-pars-id="${Number(a.id)}"]` : String(a.selector);
        const info: any = await v.evalJs(`((s) => { let e = null; try { e = document.querySelector(s); } catch (x) {} if (!e) return null; return { pw: (e.type || "").toLowerCase() === "password" || /pass|\u0631\u0645\u0632/i.test((e.name || "") + (e.id || "") + (e.autocomplete || "")) }; })(${JSON.stringify(q)})`);
        if (!info) throw new Error("Field not found. Call browser_map again."); if (info.pw) throw new PermissionError("This is a password field. Ask the user to log in themselves; I never type passwords.");
        const pt = await AV.pointOf(v, { selector: q }); if (pt) await AV.click(v, pt.x, pt.y, {}, sig(c));
        await v.evalJs(`((s) => { const e = document.querySelector(s); if (!e) return; e.focus(); if (e.select) e.select(); else document.execCommand("selectAll"); })(${JSON.stringify(q)})`);
        await AV.typeText(v, String(a.text), sig(c)); if (a.submit) { await new Promise((r) => setTimeout(r, rnd(60, 140))); await AV.press(v, "Enter"); } log(c, "browser_type", q); return a.submit ? guard(c, await v.url(), await mapOf(v)) : "Typed."; } },
    { spec: { name: "browser_scroll", description: "Scroll the page with your own mouse wheel. amount in pixels: positive = down, negative = up (about 500 = one screen). Returns the new page map.", parameters: obj({ amount: Num }, ["amount"]) },
      run: async (a, c) => { await need(c, "browser", 1, "scroll the page"); const v = await viewOf(c); await AV.wheel(v, Number(a.amount) || 500, sig(c)); return guard(c, await v.url(), await mapOf(v)); } },
    { spec: { name: "browser_key", description: "Press a key or shortcut inside the page: Enter, Tab, Escape, PageDown, ArrowDown, Control+A, Control+C ...", parameters: obj({ keys: S }, ["keys"]) },
      run: async (a, c) => { await need(c, "browser", 2, "press keys on a page"); const k = normKeys(String(a.keys)); if (/^alt\+f4$|^control\+w$|^control\+shift\+w$/i.test(k)) throw new Error(`Key combination "${a.keys}" is not allowed.`); const v = await viewOf(c); await AV.press(v, k); return guard(c, await v.url(), await mapOf(v)); } },
    { spec: { name: "browser_mode", description: "Choose where you work: \"app\" = the small browser window inside PARS ai (default), \"chrome\" = the user's real Chrome/Edge (a separate agent profile, so the user may need to log in once). Needs Computer use access to Browser.", parameters: obj({ mode: { type: "string", enum: ["app", "chrome"] } }, ["mode"]) },
      run: async (a, c) => { const k = agentKey(c); if (a.mode === "chrome") { await need(c, "browser", 3, "work in your Chrome"); chromeKeys.add(k); await viewOf(c); return "You now work in Chrome. Your blue cursor is shown on the page and on the screen."; } chromeKeys.delete(k); await viewOf(c); return "Back in the small PARS ai browser window."; } },
    { spec: { name: "browser_set_download_folder", description: "Choose the folder where files you download from websites are saved (use the project's assets folder). Must be inside an allowed folder.", parameters: obj({ folder: S }, ["folder"]) },
      run: async (a, c) => { await need(c, "explorer", 2, "save downloads in a folder"); const p = path.resolve(String(a.folder)); C.assertAllowed(p, 2); AV.setDownloadDir(p); return "Downloads now go to " + p; } },
    { spec: { name: "browser_downloads", description: "List the latest files downloaded in your browser window (name, full path, state). Wait until state is done.", parameters: obj({}) },
      run: async () => { const l = AV.listDownloads(); return l.length ? l.map((d) => `${d.state}\t${d.bytes} bytes\t${d.path}`).join("\n") : "No downloads yet. Click the site's Download button, then check again."; } },
    { spec: { name: "browser_screenshot", description: "Screenshot YOUR browser window. Use it only when the page map is not enough (images, canvas, video); coordinates match for browser_click_at.", parameters: obj({}) },
      run: async (_a, c) => { await need(c, "browser", 1, "see the page"); if (!c.isLocal && !c.shotAllowed && !getSettings().sendScreenshotsOnline) { const r = await ask({ id: uid(), chatId: c.chatId, kind: "confirm", title: "Send screenshots to an online model?", detail: "Screenshots may contain private information and will be sent to the model's server." }, c.signal); if (r.decision !== "allow" && r.decision !== "once") throw new PermissionError("Screenshot not sent."); c.shotAllowed = true; }
        const v = await viewOf(c); const s = await AV.shot(v); return { text: `Screenshot of ${await v.url()} (${s.w}x${s.h} pixels). Coordinates for browser_click_at match this image.`, images: ["data:image/png;base64," + s.png.toString("base64")] }; } },
  ];
  return { specs: T.map((t) => t.spec), run: async (name: string, a: any, c: any): Promise<Res | undefined> => { const t = T.find((x) => x.spec.name === name); return t ? t.run(a, c) : undefined; } };
}
