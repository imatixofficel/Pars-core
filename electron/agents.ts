import type { AgentDef, Msg, TeamDef } from "../shared/types";
import { uid, put, list, getSettings } from "./db";
import { broadcast } from "./bus";
import { runLoop, candidates, saveMsg, saveChat } from "./chat";
import { startRun, endRun, type Run } from "./control";
import { endRunGrants } from "./permissions";
import { listAgents, listTeams } from "./agents-store";
import { memoryPrompt } from "./rag";
import { AGENT_GUIDE, colorFor } from "./agent-browser";
import { PLAYBOOKS, ANIMATION_GUIDE } from "./studio";

export interface TeamEvent { runId: string; teamId: string; ts: number; kind: "plan" | "message" | "task" | "final" | "warn" | "error" | "working" | "idle"; from?: string; to?: string; color?: string; text: string; task?: { id: string; title: string; assignee: string; status: "todo" | "doing" | "done" } }
const emit = (e: Omit<TeamEvent, "ts">) => { const ev = { ...e, ts: Date.now() }; if (ev.kind !== "working" && ev.kind !== "idle") put("teamevent", { id: uid(), ...ev }, ev.ts); broadcast("team:event", ev); };
const interventions = new Map<string, string[]>();
export const say = (runId: string, text: string) => { (interventions.get(runId) || interventions.set(runId, []).get(runId)!).push(text); };
const groupsOf = (a: AgentDef) => Object.fromEntries(["web", "code", "docs", "memory", "projects", "files", "browser", "apps", "screen", "media", "mcp"].map((g) => [g, a.tools.includes(g)]));
const sysFor = (a: AgentDef, team: string, roleInTeam: string) => `You are the agent "${a.name}" in the team "${team}" (role: ${roleInTeam}). ${a.role}\n${a.systemPrompt}\nYou are working in a group chat: your teammates and the user can read your messages, so report clearly what you did. Be concise and deliver concrete output. You only have the app access the user granted; if a tool is refused, report it instead of working around it.${a.memory ? memoryPrompt() : ""}\n${AGENT_GUIDE}${a.tools.includes("apps") ? PLAYBOOKS : ""}${a.role === "Animation director" ? ANIMATION_GUIDE : ""}`;
const m = (role: "user" | "assistant", content: string): Msg => ({ id: uid(), role, content, ts: Date.now() });

async function turn(chatId: string, runId: string, run: Run, a: AgentDef, team: TeamDef, roleInTeam: string, prompt: string, budget: { used: number; cap?: number }): Promise<string> {
  const color = colorFor(a.name);
  emit({ runId, teamId: team.id, kind: "working", from: a.name, color, text: "thinking..." });
  try {
    const cands = candidates(a.modelId, {});
    const r = await runLoop({ chatId, runId, run, history: [m("user", prompt)], system: sysFor(a, team.name, roleInTeam), cands, groups: groupsOf(a), maxSteps: a.maxSteps, persist: false, agent: { name: a.name },
      onMsg: (msg) => { if (msg.toolCalls?.length) emit({ runId, teamId: team.id, kind: "working", from: a.name, color, text: msg.toolCalls.map((t) => t.name).join(", ") }); } });
    budget.used += r.tokens; if (team.tokenCap) { if (budget.used > team.tokenCap) throw new Error(`Token cap (${team.tokenCap}) exceeded - stopped.`); if (budget.used > team.tokenCap * 0.8) emit({ runId, teamId: team.id, kind: "warn", text: `Token usage at ${Math.round((budget.used / team.tokenCap) * 100)}% of cap.` }); }
    return r.text;
  } finally { emit({ runId, teamId: team.id, kind: "idle", from: a.name, color, text: "" }); }
}
/** If a turn is interrupted (network, rate limit...) it is retried up to 2 times instead of ending the whole project. */
async function turnRetry(...args: Parameters<typeof turn>): Promise<string> {
  for (let i = 0; ; i++) {
    try { return await turn(...args); }
    catch (e: any) { const msg = String(e?.message || e); if (/Stopped|Token cap/i.test(msg) || i >= 2) throw e; emit({ runId: args[1], teamId: args[4].id, kind: "warn", text: `Interrupted (${msg.slice(0, 120)}) - continuing...` }); await new Promise((r) => setTimeout(r, 2500)); }
  }
}
const parsePlan = (t: string): { id: string; title: string; assignee: string; detail: string; after: string[] }[] => { const j = t.match(/\[[\s\S]*\]/); if (!j) return []; try { return JSON.parse(j[0]).map((x: any, i: number) => ({ id: String(x.id || i + 1), title: String(x.title || x.task || "Task " + (i + 1)), assignee: String(x.assignee || ""), detail: String(x.detail || x.description || x.title || ""), after: (Array.isArray(x.after) ? x.after : []).map(String) })); } catch { return []; } };

export async function runTeam(teamId: string, project: string, chatId = "team-ui"): Promise<string> {
  const team = listTeams().find((t) => t.id === teamId); if (!team) throw new Error("Team not found"); const agents = listAgents();
  const members = team.members.map((x) => ({ ...x, a: agents.find((a) => a.id === x.agentId)! })).filter((x) => x.a);
  if (!members.length) throw new Error("The team has no members."); const mgr = members.find((x) => x.role === "manager") || members[0]; const workers = members.filter((x) => x.role === "worker"); const rev = members.find((x) => x.role === "reviewer");
  const runId = uid(); const run = startRun(runId, chatId, "team:" + team.name); const budget = { used: 0, cap: team.tokenCap };
  try {
    emit({ runId, teamId, kind: "message", from: "user", to: mgr.a.name, text: project });
    const planTxt = await turnRetry(chatId, runId, run, mgr.a, team, "manager", `Project from the user:\n${project}\n\nTeam workers: ${(workers.length ? workers : [mgr]).map((w) => `${w.a.name} (${w.a.role})`).join("; ")}.\nSplit the project into 2-6 tasks. Work inside one desktop program stays ONE task for ONE worker (there is only one mouse; each worker has an observer tool, look, that sees for them). Tasks that do not need another task's result run AT THE SAME TIME on different workers (much faster), so only add "after" when a task really needs an earlier result. Reply with ONLY a JSON array: [{"id":"1","title":"...","assignee":"<worker name>","detail":"...","after":["<ids it waits for, or empty>"]}].`, budget);
    let plan = parsePlan(planTxt); if (!plan.length) plan = [{ id: "1", title: "Do the project", assignee: (workers[0] || mgr).a.name, detail: project, after: [] }];
    emit({ runId, teamId, kind: "plan", from: mgr.a.name, text: plan.map((t) => `${t.id}. ${t.title} -> ${t.assignee}`).join("\n") });
    const results: string[] = []; const done = new Set<string>(); const pending = [...plan];
    const runTask = async (t: (typeof plan)[number]) => {
      const w = members.find((x) => x.a.name.toLowerCase() === t.assignee.toLowerCase()) || workers[0] || mgr; const task = { id: t.id, title: t.title, assignee: w.a.name };
      emit({ runId, teamId, kind: "task", from: mgr.a.name, to: w.a.name, text: t.detail, task: { ...task, status: "doing" } });
      const extra = (interventions.get(runId) || []).splice(0).map((x) => `\nUser note: ${x}`).join("");
      const out = await turnRetry(chatId, runId, run, w.a, team, w.role, `Task: ${t.title}\n${t.detail}\n\nContext (results so far):\n${results.join("\n---\n").slice(-6000) || "(none)"}${extra}`, budget);
      results.push(`[${w.a.name}] ${t.title}:\n${out}`); emit({ runId, teamId, kind: "message", from: w.a.name, to: mgr.a.name, text: out.slice(0, 3000), task: { ...task, status: "done" } });
    };
    // Independent tasks run at the same time (different agents work in parallel); tasks of the same agent run one after another.
    while (pending.length) {
      const ready = pending.filter((t) => t.after.every((id) => done.has(id) || !plan.some((p) => p.id === id))); const wave = ready.length ? ready : [pending[0]];
      const groups = new Map<string, typeof plan>(); for (const t of wave) { const k = t.assignee.toLowerCase(); (groups.get(k) || groups.set(k, []).get(k)!).push(t); }
      await Promise.all([...groups.values()].map(async (g) => { for (const t of g) await runTask(t); }));
      for (const t of wave) { done.add(t.id); pending.splice(pending.indexOf(t), 1); }
    }
    let final = results.join("\n\n");
    if (rev) { const review = await turnRetry(chatId, runId, run, rev.a, team, "reviewer", `Review the work below against the original project. List problems or reply APPROVED.\n\nProject: ${project}\n\n${final.slice(-8000)}`, budget); emit({ runId, teamId, kind: "message", from: rev.a.name, to: mgr.a.name, text: review.slice(0, 3000) }); results.push(`[review]\n${review}`); }
    final = await turnRetry(chatId, runId, run, mgr.a, team, "manager", `Compile the final deliverable for the user from the team's work. Original project: ${project}\n\n${results.join("\n\n").slice(-9000)}`, budget);
    emit({ runId, teamId, kind: "final", from: mgr.a.name, text: final }); return final;
  } catch (e: any) { emit({ runId, teamId, kind: "error", text: String(e.message || e) }); throw e; }
  finally { endRun(runId); endRunGrants(runId); interventions.delete(runId); }
}
export const teamEvents = (teamId: string) => list<any>("teamevent", 500).filter((e) => e.teamId === teamId).reverse();
void getSettings; void saveMsg; void saveChat;
