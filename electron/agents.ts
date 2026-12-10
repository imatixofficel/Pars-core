import type { AgentDef, Msg, TeamDef } from "../shared/types";
import { uid, put, list, getSettings } from "./db";
import { broadcast } from "./bus";
import { runLoop, candidates, saveMsg, saveChat } from "./chat";
import { startRun, endRun, type Run } from "./control";
import { endRunGrants } from "./permissions";
import { listAgents, listTeams } from "./agents-store";
import { memoryPrompt } from "./rag";

export interface TeamEvent { runId: string; teamId: string; ts: number; kind: "plan" | "message" | "task" | "final" | "warn" | "error"; from?: string; to?: string; text: string; task?: { id: string; title: string; assignee: string; status: "todo" | "doing" | "done" } }
const emit = (e: Omit<TeamEvent, "ts">) => { const ev = { ...e, ts: Date.now() }; put("teamevent", { id: uid(), ...ev }, ev.ts); broadcast("team:event", ev); };
const interventions = new Map<string, string[]>();
export const say = (runId: string, text: string) => { (interventions.get(runId) || interventions.set(runId, []).get(runId)!).push(text); };
const groupsOf = (a: AgentDef) => Object.fromEntries(["web", "code", "docs", "memory", "projects", "files", "browser", "apps", "screen", "media", "mcp"].map((g) => [g, a.tools.includes(g)]));
const sysFor = (a: AgentDef, team: string, roleInTeam: string) => `You are the agent "${a.name}" in the team "${team}" (role: ${roleInTeam}). ${a.role}\n${a.systemPrompt}\nBe concise and deliver concrete output. You only have the app access the user granted; if a tool is refused, report it instead of working around it.${a.memory ? memoryPrompt() : ""}`;
const m = (role: "user" | "assistant", content: string): Msg => ({ id: uid(), role, content, ts: Date.now() });

async function turn(chatId: string, runId: string, run: Run, a: AgentDef, team: TeamDef, roleInTeam: string, prompt: string, budget: { used: number; cap?: number }): Promise<string> {
  const cands = candidates(a.modelId, {}); const r = await runLoop({ chatId, runId, run, history: [m("user", prompt)], system: sysFor(a, team.name, roleInTeam), cands, groups: groupsOf(a), maxSteps: a.maxSteps, persist: false });
  budget.used += r.tokens; if (team.tokenCap) { if (budget.used > team.tokenCap) throw new Error(`Token cap (${team.tokenCap}) exceeded - stopped.`); if (budget.used > team.tokenCap * 0.8) emit({ runId, teamId: team.id, kind: "warn", text: `Token usage at ${Math.round((budget.used / team.tokenCap) * 100)}% of cap.` }); }
  return r.text;
}
const parsePlan = (t: string): { id: string; title: string; assignee: string; detail: string }[] => { const j = t.match(/\[[\s\S]*\]/); if (!j) return []; try { return JSON.parse(j[0]).map((x: any, i: number) => ({ id: String(x.id || i + 1), title: String(x.title || x.task || "Task " + (i + 1)), assignee: String(x.assignee || ""), detail: String(x.detail || x.description || x.title || "") })); } catch { return []; } };

export async function runTeam(teamId: string, project: string, chatId = "team-ui"): Promise<string> {
  const team = listTeams().find((t) => t.id === teamId); if (!team) throw new Error("Team not found"); const agents = listAgents();
  const members = team.members.map((x) => ({ ...x, a: agents.find((a) => a.id === x.agentId)! })).filter((x) => x.a);
  if (!members.length) throw new Error("The team has no members."); const mgr = members.find((x) => x.role === "manager") || members[0]; const workers = members.filter((x) => x.role === "worker"); const rev = members.find((x) => x.role === "reviewer");
  const runId = uid(); const run = startRun(runId, chatId, "team:" + team.name); const budget = { used: 0, cap: team.tokenCap };
  try {
    emit({ runId, teamId, kind: "message", from: "user", to: mgr.a.name, text: project });
    const planTxt = await turn(chatId, runId, run, mgr.a, team, "manager", `Project from the user:\n${project}\n\nTeam workers: ${(workers.length ? workers : [mgr]).map((w) => `${w.a.name} (${w.a.role})`).join("; ")}.\nSplit the project into 2-6 tasks. Reply with ONLY a JSON array: [{"id":"1","title":"...","assignee":"<worker name>","detail":"..."}].`, budget);
    let plan = parsePlan(planTxt); if (!plan.length) plan = [{ id: "1", title: "Do the project", assignee: (workers[0] || mgr).a.name, detail: project }];
    emit({ runId, teamId, kind: "plan", from: mgr.a.name, text: plan.map((t) => `${t.id}. ${t.title} -> ${t.assignee}`).join("\n") });
    const results: string[] = [];
    for (const t of plan) {
      const w = members.find((x) => x.a.name.toLowerCase() === t.assignee.toLowerCase()) || workers[0] || mgr; const task = { id: t.id, title: t.title, assignee: w.a.name };
      emit({ runId, teamId, kind: "task", from: mgr.a.name, to: w.a.name, text: t.detail, task: { ...task, status: "doing" } });
      const extra = (interventions.get(runId) || []).splice(0).map((x) => `\nUser note: ${x}`).join("");
      const out = await turn(chatId, runId, run, w.a, team, w.role, `Task: ${t.title}\n${t.detail}\n\nContext (results so far):\n${results.join("\n---\n").slice(-6000) || "(none)"}${extra}`, budget);
      results.push(`[${w.a.name}] ${t.title}:\n${out}`); emit({ runId, teamId, kind: "message", from: w.a.name, to: mgr.a.name, text: out.slice(0, 3000), task: { ...task, status: "done" } });
    }
    let final = results.join("\n\n");
    if (rev) { const review = await turn(chatId, runId, run, rev.a, team, "reviewer", `Review the work below against the original project. List problems or reply APPROVED.\n\nProject: ${project}\n\n${final.slice(-8000)}`, budget); emit({ runId, teamId, kind: "message", from: rev.a.name, to: mgr.a.name, text: review.slice(0, 3000) }); results.push(`[review]\n${review}`); }
    final = await turn(chatId, runId, run, mgr.a, team, "manager", `Compile the final deliverable for the user from the team's work. Original project: ${project}\n\n${results.join("\n\n").slice(-9000)}`, budget);
    emit({ runId, teamId, kind: "final", from: mgr.a.name, text: final }); return final;
  } catch (e: any) { emit({ runId, teamId, kind: "error", text: String(e.message || e) }); throw e; }
  finally { endRun(runId); endRunGrants(runId); interventions.delete(runId); }
}
export const teamEvents = (teamId: string) => list<any>("teamevent", 500).filter((e) => e.teamId === teamId).reverse();
void getSettings; void saveMsg; void saveChat;
