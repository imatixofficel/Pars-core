export type Level = 0 | 1 | 2 | 3 | 4;
export const LEVEL_NAMES: Record<Level, string> = { 0: "No access", 1: "Reading", 2: "Reading and Write + Web", 3: "Computer use", 4: "Full access" };

export type Role = "system" | "user" | "assistant" | "tool";
export interface ToolCall { id: string; name: string; args: any }
export interface Attachment { name: string; mime: string; dataUrl?: string; text?: string; path?: string }
export interface Msg {
  id: string; role: Role; content: string; reasoning?: string;
  toolCalls?: ToolCall[]; toolCallId?: string; toolName?: string;
  attachments?: Attachment[]; model?: string; ts: number; tps?: number; tokens?: number;
  gens?: GenCardState[]; error?: string;
}
export interface GenCardState { id: string; kind: "image" | "video"; aspect: string; progress: number; estimated: boolean; label: string; status: "running" | "done" | "error" | "canceled"; outputPath?: string; error?: string; prompt?: string; stage?: string; etaSec?: number }

export type ModelKind = "api" | "local" | "online-free";
export interface ModelInfo {
  id: string; providerId: string; name: string; kind: ModelKind;
  tag?: "Recommended" | "Free" | "Limited" | "Paid" | "Local";
  speed: number; iq: number; // 1..5
  caps: { code?: boolean; chat?: boolean; vision?: boolean; tools?: boolean; image?: boolean; audio?: boolean; video?: boolean; reasoning?: boolean };
  rateLimit?: string; status?: "ok" | "down" | "removed" | "unknown"; privacyNote?: boolean;
}
export interface ProviderDef {
  id: string; name: string; baseUrl: string; type: "openai" | "anthropic"; needsKey: boolean; freeTier?: boolean;
  custom?: boolean; keyUrl?: string; note?: string; modelsPath?: string;
}
export interface Chat { id: string; title: string; ts: number; workFolder?: string; modelId?: string; projectId?: string; agentId?: string; teamId?: string; pinned?: boolean; tools?: Record<string, boolean>; grantsScope?: string }

export interface AskQuestion { question: string; type?: "single_select" | "multi_select" | "rank_priorities"; options: string[] }
export interface AskRequest { id: string; chatId: string; kind: "ask" | "permission" | "confirm"; questions?: AskQuestion[]; title?: string; detail?: string; appId?: string; level?: Level; sensitive?: boolean }
export interface AskAnswer { id: string; skipped?: boolean; answers?: (string | string[])[]; decision?: "always" | "chat" | "once" | "deny" | "deny-forever" | "allow" }

export type ChatEvent =
  | { chatId: string; type: "start"; msgId: string }
  | { chatId: string; type: "token"; msgId: string; text: string }
  | { chatId: string; type: "reasoning"; msgId: string; text: string }
  | { chatId: string; type: "tool"; msgId: string; call: ToolCall; result?: string; status: "running" | "done" | "error" | "blocked" }
  | { chatId: string; type: "ask"; req: AskRequest }
  | { chatId: string; type: "gen"; msgId: string; gen: GenCardState }
  | { chatId: string; type: "msg"; msg: Msg }
  | { chatId: string; type: "done"; msgId: string; tps?: number; tokens?: number }
  | { chatId: string; type: "error"; msgId: string; error: string };

export interface AppEntry { id: string; name: string; exe?: string; builtin?: boolean; sensitive?: boolean }
export interface Grant { appId: string; id: string; level: Level; scope: "once" | "chat" | "always" | "until"; chatId?: string; until?: number; at: number; lastConfirm?: number; noConfirm?: boolean }
export interface Hardware { ramGB: number; cpu: string; cores: number; gpu: string; vramGB: number; platform: string }
export interface AgentDef { id: string; name: string; avatar?: string; role: string; systemPrompt: string; modelId?: string; tools: string[]; memory: boolean; maxSteps: number; studio?: boolean; baseModelId?: string; workFolder?: string; usePrograms?: boolean; knowledge?: { id: string; name: string; text: string }[]; lessons?: { id: string; title: string; text: string }[] }
export interface TeamDef { id: string; name: string; members: { agentId: string; role: "manager" | "worker" | "reviewer" }[]; tokenCap?: number }
export interface Settings {
  lang: "fa" | "en" | "ar" | "tr"; theme: "dark" | "light"; firstRunDone: boolean; modelsDir: string;
  allowedFolders: string[]; blockedDomains: string[]; allowedDomains: string[]; autoUpdate: boolean;
  emergencyKey: string; routerPriority: "local" | "online"; maxSteps: number; maxMinutes: number;
  runMode: "step" | "auto-confirm" | "full-auto"; sendScreenshotsOnline: boolean; defaultModelId?: string;
  memoryEnabled: boolean; stopOnMouseMove: boolean; zenModelsEtag?: string;
}
export const DEFAULT_SETTINGS: Settings = {
  lang: "fa", theme: "dark", firstRunDone: false, modelsDir: "", allowedFolders: [], blockedDomains: [], allowedDomains: [],
  autoUpdate: true, emergencyKey: "CommandOrControl+Alt+Shift+X", routerPriority: "local", maxSteps: 25, maxMinutes: 10,
  runMode: "auto-confirm", sendScreenshotsOnline: false, memoryEnabled: true, stopOnMouseMove: false,
};
