import type { Msg } from "../shared/types";
import { put, list, del, uid } from "./db";
import { runLoop, candidates, saveMsg, saveChat } from "./chat";
import { startRun, endRun } from "./control";
import { listAgents } from "./agents-store";
import { broadcast } from "./bus";
import { Notification } from "electron";

export interface Task { id: string; name: string; prompt: string; agentId?: string; modelId?: string; kind: "daily" | "every"; time?: string; minutes?: number; enabled: boolean; lastRun?: number; lastChat?: string }
export const listTasks = () => list<Task>("schedule");
export const saveTask = (t: Partial<Task>) => put("schedule", { id: t.id || uid(), name: t.name || "Task", prompt: t.prompt || "", agentId: t.agentId, modelId: t.modelId, kind: t.kind || "daily", time: t.time || "09:00", minutes: t.minutes || 60, enabled: t.enabled ?? true, lastRun: t.lastRun, lastChat: t.lastChat } as Task);
export const deleteTask = (id: string) => del("schedule", id);
const due = (t: Task, now: Date) => { if (!t.enabled) return false; if (t.kind === "every") return Date.now() - (t.lastRun || 0) >= (t.minutes || 60) * 60000; const [h, m] = (t.time || "09:00").split(":").map(Number); const at = new Date(now); at.setHours(h, m, 0, 0); return now >= at && (t.lastRun || 0) < at.getTime(); };
export async function runTask(t: Task) {
  const chatId = "sched:" + t.id + ":" + Date.now(); saveChat({ id: chatId, title: "⏰ " + t.name, ts: Date.now(), agentId: t.agentId });
  const agent = t.agentId ? listAgents().find((a) => a.id === t.agentId) : undefined; const run = startRun(chatId, chatId, "scheduled:" + t.name);
  const um: Msg = { id: uid(), role: "user", content: t.prompt, ts: Date.now() }; saveMsg(chatId, um);
  try { await runLoop({ chatId, runId: chatId, run, history: [um], system: `You are running unattended as a scheduled task "${t.name}". You cannot ask the user questions or request new permissions; use only what is already granted.${agent ? "\n" + agent.role + "\n" + agent.systemPrompt : ""}`, cands: candidates(agent?.modelId || t.modelId, {}), groups: agent ? Object.fromEntries(agent.tools.map((g) => [g, true])) : { web: true, docs: true, memory: true } }); }
  catch (e: any) { saveMsg(chatId, { id: uid(), role: "assistant", content: "", error: String(e.message || e), ts: Date.now() }); }
  finally { endRun(chatId); put("schedule", { ...t, lastRun: Date.now(), lastChat: chatId }); broadcast("schedule:ran", { id: t.id, chatId }); if (Notification.isSupported()) new Notification({ title: "Pars AI", body: `Task finished: ${t.name}` }).show(); }
}
let timer: NodeJS.Timeout | undefined;
export const startScheduler = () => { timer = setInterval(() => { for (const t of listTasks()) if (due(t, new Date())) { put("schedule", { ...t, lastRun: Date.now() }); void runTask(t); } }, 30000); };
export const stopScheduler = () => timer && clearInterval(timer);
