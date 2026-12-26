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
const bez = (p0: number, p1: number, p2: number, p3: number, t: number) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; };

async function glide(x1: number, y1: number, run: Run, tag?: string) {
  const n = await N(); const p = await n.mouse.getPosition(); const x0 = p.x, y0 = p.y; const dist = Math.hypot(x1 - x0, y1 - y0);
  if (dist < 2) { cur = { x: x1, y: y1 }; return; }
  // curved path: two control points pushed sideways, like a hand arc; Fitts-style duration
  const nx = -(y1 - y0) / dist, ny = (x1 - x0) / dist; const bend = rnd(-0.18, 0.18) * dist;
  const c1 = { x: x0 + (x1 - x0) * 0.3 + nx * bend, y: y0 + (y1 - y0) * 0.3 + ny * bend }, c2 = { x: x0 + (x1 - x0) * 0.75 + nx * bend * 0.5, y: y0 + (y1 - y0) * 0.75 + ny * bend * 0.5 };
  const ms = Math.min(650, 110 + dist * 0.22 + rnd(0, 50)); const steps = Math.max(8, Math.round(ms / 12)); let last = { x: x0, y: y0 }; const guard = getSettings().stopOnMouseMove;
  for (let i = 1; i <= steps; i++) {
    if (run.ac.signal.aborted) throw new Error("Stopped"); if (run.paused) await sleep(100, run);
    const t = ease(i / steps); const jx = i < steps ? rnd(-0.8, 0.8) : 0, jy = i < steps ? rnd(-0.8, 0.8) : 0; const x = Math.round(bez(x0, c1.x, c2.x, x1, t) + jx), y = Math.round(bez(y0, c1.y, c2.y, y1, t) + jy);
    if (guard && i > 1) { const real = await n.mouse.getPosition(); if (Math.hypot(real.x - last.x, real.y - last.y) > 14) throw new Error("You moved the mouse - control stopped."); }
    await n.mouse.setPosition(new n.Point(x, y)); last = { x, y }; show(x, y, { tag }); await sleep(ms / steps);
  }
  cur = { x: x1, y: y1 };
}
/** Move like a person: arc, ease in/out, sometimes overshoot and correct, then a short settle pause. */
async function moveTo0(x: number, y: number, run: Run, tag = "Pars AI") {
  const p = physicalSize(); x = Math.max(0, Math.min(p.w - 1, x)); y = Math.max(0, Math.min(p.h - 1, y));
  const n = await N(); const here = await n.mouse.getPosition(); const dist = Math.hypot(x - here.x, y - here.y);
  if (dist > 350 && Math.random() < 0.35) { const a = Math.atan2(y - here.y, x - here.x), o = rnd(6, 16); await glide(x + Math.cos(a) * o, y + Math.sin(a) * o, run, tag); await sleep(rnd(60, 140), run); }
  await glide(x, y, run, tag); await sleep(rnd(25, 80), run);
}
async function click0(button: "left" | "right" | "double", run: Run) {
  const n = await N(); const b = button === "right" ? n.Button.RIGHT : n.Button.LEFT; const times = button === "double" ? 2 : 1; const p = await n.mouse.getPosition();
  for (let i = 0; i < times; i++) { await n.mouse.pressButton(b); show(p.x, p.y, { click: true }); await sleep(rnd(20, 55), run); await n.mouse.releaseButton(b); if (i + 1 < times) await sleep(rnd(40, 80), run); }
  await sleep(rnd(60, 150), run);
}
async function drag0(x1: number, y1: number, x2: number, y2: number, run: Run) {
  const n = await N(); await moveTo0(x1, y1, run); await n.mouse.pressButton(n.Button.LEFT); show(x1, y1, { click: true }); await sleep(rnd(80, 160), run);
  try { await glide(x2, y2, run, "drag"); } finally { await n.mouse.releaseButton(n.Button.LEFT); } await sleep(rnd(150, 300), run);
}
async function scroll0(amount: number, run: Run) {
  const n = await N(); const steps = Math.max(1, Math.round(Math.abs(amount))); for (let i = 0; i < steps; i++) { if (amount > 0) await n.mouse.scrollUp(3); else await n.mouse.scrollDown(3); await sleep(rnd(50, 120), run); } await sleep(rnd(150, 300), run);
}
/** ASCII is typed key by key with human rhythm; other scripts (Persian...) are pasted through the clipboard in short chunks. */
async function typeText0(text: string, run: Run) {
  const n = await N(); const p = await n.mouse.getPosition(); show(p.x, p.y, { typing: true });
  const chunks = text.match(/[\x20-\x7e]+|[^\x20-\x7e]+/g) || [];
  for (const c of chunks) {
    if (/^[\x20-\x7e]+$/.test(c)) { for (const ch of c) { if (run.ac.signal.aborted) throw new Error("Stopped"); await n.keyboard.type(ch); await sleep(rnd(12, 45) + (/[ .,]/.test(ch) ? rnd(10, 40) : 0), run); } }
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
  await n.keyboard.pressKey(...keys); await sleep(rnd(40, 90), run); await n.keyboard.releaseKey(...keys); await sleep(rnd(150, 350), run);
}
export async function activeWindowTitle(): Promise<string> { const n = await N(); const w = await n.getActiveWindow(); return String(await w.title); }
export const hideCursor = () => broadcast("cursor:pos", { hide: true });
void cur;

// There is only ONE real mouse and keyboard: when several agents use desktop apps at the same time, their actions wait in line (browsers are not affected - each agent has its own).
let desk: Promise<unknown> = Promise.resolve();
const lock = <A extends any[], R>(f: (...a: A) => Promise<R>) => (...a: A): Promise<R> => { const r = desk.then(() => f(...a)); desk = r.catch(() => {}); return r; };
export const moveTo = lock(moveTo0); export const click = lock(click0); export const drag = lock(drag0); export const scroll = lock(scroll0); export const typeText = lock(typeText0); export const pressCombo = lock(pressCombo0);
