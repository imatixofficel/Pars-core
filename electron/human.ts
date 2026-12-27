import { screen, clipboard } from "electron";
import { getSettings } from "./db";
import { broadcast } from "./bus";
import type { Run } from "./control";

// Human-like input: a real mouse/keyboard driven through a native library (nut-js) - NO PowerShell/shell scripts.
// The same positions are broadcast to a transparent overlay that draws a visible "Pars AI" cursor.
let nut: any;
async function N() { if (!nut) { try { nut = await import("@nut-tree-fork/nut-js"); nut.mouse.config.autoDelayMs = 0; nut.mouse.config.mouseSpeed = 2000; nut.keyboard.config.autoDelayMs = 0; } catch (e: any) { throw new Error("Native input library (@nut-tree-fork/nut-js) could not be loaded: " + e.message); } } return nut; }

const sleep = (ms: number, run?: Run) => new Promise<void>((res, rej) => { const t = setTimeout(res, ms); run?.ac.signal.addEventListener("abort", () => { clearTimeout(t); rej(new Error("Stopped")); }, { once: true }); });
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const sf = () => screen.getPrimaryDisplay().scaleFactor;
export const physicalSize = () => { const d = screen.getPrimaryDisplay(); return { w: Math.round(d.size.width * d.scaleFactor), h: Math.round(d.size.height * d.scaleFactor) }; };
/** screenshot pixel -> physical screen pixel */
export const shotToScreen = (x: number, y: number, shotW: number, shotH: number) => { const p = physicalSize(); return { x: Math.round((x / shotW) * p.w), y: Math.round((y / shotH) * p.h) }; };
let actor: { id?: string; name?: string } = {};
/** Whose coloured cursor the next desktop moves belong to. */
export const setActor = (a?: { id?: string; name: string }) => { actor = a ? { id: a.id || a.name, name: a.name } : {}; };
const show = (x: number, y: number, extra: any = {}) => broadcast("cursor:pos", { x: x / sf(), y: y / sf(), ...actor, ...extra }); // overlay works in DIPs

let cur: { x: number; y: number } | undefined;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// PARS has its own drawn cursor. Windows has only ONE real pointer, and modern apps ignore faked window messages,
// so for the split second of a click / scroll / drag the real pointer is borrowed and then put back where the user had it.
let busy: (on: boolean) => void = () => {};
/** The top bar uses this to let clicks pass through it while PARS is acting. */
export const onPointerBusy = (f: (on: boolean) => void) => { busy = f; };
async function borrow<T>(f: (n: any) => Promise<T>): Promise<T> {
  const n = await N(); const home = await n.mouse.getPosition(); busy(true);
  try { return await f(n); }
  finally { await new Promise((r) => setTimeout(r, 60)); try { await n.mouse.setPosition(new n.Point(home.x, home.y)); } finally { busy(false); } }
}
const put = async (n: any, x: number, y: number, run: Run) => { await n.mouse.setPosition(new n.Point(Math.round(x), Math.round(y))); await sleep(35, run); };

/** Moves only the drawn cursor: the user's pointer is not touched. */
async function glide(x1: number, y1: number, run: Run, tag?: string) {
  const from = cur || { x: x1 - 120, y: y1 - 90 }; const dist = Math.hypot(x1 - from.x, y1 - from.y);
  const steps = Math.max(4, Math.round(Math.min(350, 90 + dist * 0.15) / 16));
  for (let i = 1; i <= steps; i++) {
    if (run.ac.signal.aborted) throw new Error("Stopped"); while (run.paused) await sleep(100, run);
    const t = ease(i / steps); show(from.x + (x1 - from.x) * t, from.y + (y1 - from.y) * t, { tag }); await sleep(16, run);
  }
  cur = { x: x1, y: y1 };
}
async function moveTo0(x: number, y: number, run: Run, tag = "Pars AI") {
  const p = physicalSize(); await glide(Math.max(0, Math.min(p.w - 1, x)), Math.max(0, Math.min(p.h - 1, y)), run, tag);
}
async function press(n: any, button: "left" | "right" | "double", run: Run) {
  const b = button === "right" ? n.Button.RIGHT : n.Button.LEFT; const times = button === "double" ? 2 : 1;
  for (let i = 0; i < times; i++) { await n.mouse.pressButton(b); try { await sleep(40, run); } finally { await n.mouse.releaseButton(b); } if (i + 1 < times) await sleep(60, run); }
}
async function click0(button: "left" | "right" | "double", run: Run) {
  if (!cur) { const p = await (await N()).mouse.getPosition(); cur = { x: p.x, y: p.y }; }
  const { x, y } = cur;
  await borrow(async (n) => { await put(n, x, y, run); show(x, y, { click: true }); await press(n, button, run); });
  await sleep(120, run);
}
async function drag0(x1: number, y1: number, x2: number, y2: number, run: Run) { await path0([[x1, y1], [x2, y2]], run); }
async function scroll0(amount: number, run: Run) {
  const steps = Math.max(1, Math.round(Math.abs(amount))); const at = cur;
  await borrow(async (n) => { if (at) await put(n, at.x, at.y, run); for (let i = 0; i < steps; i++) { if (amount > 0) await n.mouse.scrollUp(3); else await n.mouse.scrollDown(3); await sleep(50, run); } });
  await sleep(200, run);
}
/** ASCII is typed key by key with human rhythm; other scripts (Persian...) are pasted through the clipboard in short chunks. */
async function typeText0(text: string, run: Run) {
  const n = await N(); const p = await n.mouse.getPosition(); show(p.x, p.y, { typing: true });
  const chunks = text.match(/[\x20-\x7e]+|[^\x20-\x7e]+/g) || [];
  for (const c of chunks) {
    if (/^[\x20-\x7e]+$/.test(c)) { for (const ch of c) { if (run.ac.signal.aborted) throw new Error("Stopped"); await n.keyboard.type(ch); await sleep(4, run); } }
    else { const old = clipboard.readText(); clipboard.writeText(c); await sleep(80, run); await n.keyboard.pressKey(n.Key.LeftControl, n.Key.V); await n.keyboard.releaseKey(n.Key.LeftControl, n.Key.V); await sleep(rnd(150, 300), run); clipboard.writeText(old); }
  }
  show(p.x, p.y, { typing: false }); await sleep(rnd(150, 350), run);
}
const BAD = /^(alt\+f4|ctrl\+alt\+(del|delete)|(win|meta|super)\+r|ctrl\+shift\+esc)$/;
async function pressCombo0(combo: string, run: Run) {
  const c = combo.toLowerCase().replace(/\s+/g, ""); if (BAD.test(c)) throw new Error(`Key combination "${combo}" is not allowed.`);
  const n = await N(); const K = n.Key; const named: Record<string, any> = { ctrl: K.LeftControl, control: K.LeftControl, shift: K.LeftShift, alt: K.LeftAlt, win: K.LeftSuper, meta: K.LeftSuper, super: K.LeftSuper, enter: K.Enter, return: K.Enter, tab: K.Tab, esc: K.Escape, escape: K.Escape, space: K.Space, backspace: K.Backspace, delete: K.Delete, del: K.Delete, up: K.Up, down: K.Down, left: K.Left, right: K.Right, home: K.Home, end: K.End, pageup: K.PageUp, pagedown: K.PageDown };
  const keys = c.split("+").map((t) => named[t] ?? (/^f\d{1,2}$/.test(t) ? K[t.toUpperCase()] : /^[a-z]$/.test(t) ? K[t.toUpperCase()] : /^\d$/.test(t) ? K["Num" + t] : undefined));
  if (keys.some((k) => k === undefined)) throw new Error(`Unknown key in "${combo}". Use e.g. ctrl+c, enter, tab, f5.`);
  await n.keyboard.pressKey(...keys); await sleep(30, run); await n.keyboard.releaseKey(...keys); await sleep(80, run);
}
export async function activeWindowTitle(): Promise<string> { const n = await N(); const w = await n.getActiveWindow(); return String(await w.title); }
export const hideCursor = () => broadcast("cursor:pos", { hide: true });

/** Holds the button and follows the points exactly, so drawings keep their shape. */
async function path0(pts: [number, number][], run: Run) {
  await moveTo0(pts[0][0], pts[0][1], run); const guard = getSettings().stopOnMouseMove;
  await borrow(async (n) => {
    await put(n, pts[0][0], pts[0][1], run); await n.mouse.pressButton(n.Button.LEFT); show(pts[0][0], pts[0][1], { click: true });
    let at = pts[0];
    try {
      await sleep(60, run);
      for (const [x, y] of pts.slice(1)) {
        const [x0, y0] = at; const steps = Math.max(2, Math.ceil(Math.hypot(x - x0, y - y0) / 14));
        for (let i = 1; i <= steps; i++) {
          if (run.ac.signal.aborted) throw new Error("Stopped");
          if (guard) { const real = await n.mouse.getPosition(); if (Math.hypot(real.x - (x0 + ((x - x0) * (i - 1)) / steps), real.y - (y0 + ((y - y0) * (i - 1)) / steps)) > 20) throw new Error("You moved the mouse - control stopped."); }
          const px = Math.round(x0 + ((x - x0) * i) / steps), py = Math.round(y0 + ((y - y0) * i) / steps);
          await n.mouse.setPosition(new n.Point(px, py)); show(px, py, { tag: "drag" }); await sleep(8, run);
        }
        at = [x, y];
      }
      await sleep(60, run);
    } finally { await n.mouse.releaseButton(n.Button.LEFT); }
    cur = { x: at[0], y: at[1] };
  });
  await sleep(100, run);
}
// There is only ONE real mouse and keyboard: when several agents use desktop apps at the same time, their actions wait in line (browsers are not affected - each agent has its own).
let desk: Promise<unknown> = Promise.resolve();
const lock = <A extends any[], R>(f: (...a: A) => Promise<R>) => (...a: A): Promise<R> => { const r = desk.then(() => f(...a)); desk = r.catch(() => {}); return r; };
export const drawPath = lock(path0); export const moveTo = lock(moveTo0); export const click = lock(click0); export const drag = lock(drag0); export const scroll = lock(scroll0); export const typeText = lock(typeText0); export const pressCombo = lock(pressCombo0);
