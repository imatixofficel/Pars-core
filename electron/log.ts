import { put, list, del, uid, getSettings } from "./db";
import { redact } from "./secrets";
export interface LogEntry { id: string; ts: number; kind: "tool" | "grant" | "revoke" | "stop" | "deny" | "step" | "undo" | "info"; chatId?: string; appId?: string; tool?: string; detail: string; screenshot?: string; undo?: { type: "restore" | "delete-created" | "move-back"; from?: string; to?: string; snapshot?: string } }
export function addLog(e: Omit<LogEntry, "id" | "ts">): LogEntry { const l: LogEntry = { ...e, detail: redact(String(e.detail)).slice(0, 4000), id: uid(), ts: Date.now() }; put("log", l, l.ts); return l; }
export const getLogs = (limit = 300) => list<LogEntry>("log", limit);
export const clearLogs = () => { for (const l of list<LogEntry>("log", 100000)) del("log", l.id); };
void getSettings;
