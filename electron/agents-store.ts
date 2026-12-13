import type { AgentDef, TeamDef } from "../shared/types";
import { put, list, del, uid } from "./db";
export const listAgents = () => list<AgentDef>("agent");
export const saveAgent = (a: Partial<AgentDef>) => put("agent", { id: a.id || uid(), name: a.name || "Agent", avatar: a.avatar, role: a.role || "", systemPrompt: a.systemPrompt || "", modelId: a.modelId, tools: a.tools || ["web", "docs", "memory"], memory: a.memory ?? false, maxSteps: a.maxSteps || 20, studio: a.studio, baseModelId: a.baseModelId, workFolder: a.workFolder, usePrograms: a.usePrograms, lessons: a.lessons, knowledge: a.knowledge } as AgentDef);
export const deleteAgent = (id: string) => del("agent", id);
export const duplicateAgent = (id: string) => { const a = listAgents().find((x) => x.id === id); return a ? saveAgent({ ...a, id: undefined, name: a.name + " (copy)" }) : undefined; };
export const listTeams = () => list<TeamDef>("team");
export const saveTeam = (t: Partial<TeamDef>) => put("team", { id: t.id || uid(), name: t.name || "Team", members: t.members || [], tokenCap: t.tokenCap } as TeamDef);
export const deleteTeam = (id: string) => del("team", id);
