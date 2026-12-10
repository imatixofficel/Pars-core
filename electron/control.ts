import type { AskAnswer, AskRequest } from "../shared/types";
import { getSettings } from "./db";
import { addLog } from "./log";
import { broadcast } from "./bus";

// A "run" is one model/agent task. Everything long-running registers here so the emergency stop can kill it.
export interface Run { id: string; chatId: string; label: string; ac: AbortController; started: number; steps: number; paused: boolean; resume?: () => void; children: Set<{ kill: () => void }>; controlling: boolean }
export const runs = new Map<string, Run>();
type Listener = () => void; const listeners = new Set<Listener>();
export const onRunsChange = (f: Listener) => { listeners.add(f); return () => listeners.delete(f); };
const emit = () => listeners.forEach((f) => f());

export function startRun(id: string, chatId: string, label: string, parent?: AbortSignal): Run {
  const r: Run = { id, chatId, label, ac: new AbortController(), started: Date.now(), steps: 0, paused: false, children: new Set(), controlling: false };
  parent?.addEventListener("abort", () => r.ac.abort()); runs.set(id, r); emit(); return r;
}
export function endRun(id: string) { const r = runs.get(id); if (!r) return; r.children.forEach((c) => { try { c.kill(); } catch {} }); runs.delete(id); if (!anyControlling()) broadcast("cursor:pos", { hide: true }); emit(); }
export const setControlling = (r: Run, v: boolean) => { r.controlling = v; emit(); };
export const anyControlling = () => [...runs.values()].some((r) => r.controlling);
export function pauseAll() { runs.forEach((r) => (r.paused = true)); emit(); }
export function resumeAll() { runs.forEach((r) => { r.paused = false; r.resume?.(); }); emit(); }
export function stopRun(id: string) { const r = runs.get(id); if (r) { r.ac.abort(); r.children.forEach((c) => { try { c.kill(); } catch {} }); } }
export function emergencyStop(reason = "emergency stop") {
  addLog({ kind: "stop", detail: reason });
  runs.forEach((r) => { r.ac.abort(); r.children.forEach((c) => { try { c.kill(); } catch {} }); r.resume?.(); });
  pendingAsks.forEach((p) => p.resolve({ id: p.id, skipped: true, decision: "deny" })); pendingAsks.clear();
  emit();
}
/** Called between every step: enforces abort, pause, step limit and time limit. */
export async function checkpoint(r: Run, maxSteps = getSettings().maxSteps, maxMinutes = getSettings().maxMinutes) {
  if (r.ac.signal.aborted) throw new Error("Stopped");
  if (r.paused) { await new Promise<void>((res) => (r.resume = res)); r.resume = undefined; if (r.ac.signal.aborted) throw new Error("Stopped"); }
  if (++r.steps > maxSteps) throw new Error(`Step limit (${maxSteps}) reached - task stopped.`);
  if (Date.now() - r.started > maxMinutes * 60000) throw new Error(`Time limit (${maxMinutes} min) reached - task stopped.`);
}

// ---- interactive asks (ask_user card, permission requests, confirmations) ----
export const pendingAsks = new Map<string, { id: string; resolve: (a: AskAnswer) => void }>();
let sender: ((chatId: string, req: AskRequest) => void) | undefined;
export const setAskSender = (f: typeof sender) => (sender = f);
export function ask(req: AskRequest, signal?: AbortSignal): Promise<AskAnswer> {
  // unattended (scheduled) runs can never obtain new permissions
  if (req.chatId.startsWith("sched:")) return Promise.resolve({ id: req.id, skipped: true, decision: "deny" });
  return new Promise((resolve, reject) => {
    if (!sender) return reject(new Error("UI not ready"));
    pendingAsks.set(req.id, { id: req.id, resolve });
    signal?.addEventListener("abort", () => { pendingAsks.delete(req.id); reject(new Error("Stopped")); }, { once: true });
    sender(req.chatId, req);
  });
}
export const answerAsk = (a: AskAnswer) => { const p = pendingAsks.get(a.id); if (p) { pendingAsks.delete(a.id); p.resolve(a); } };
