import type { AppEntry, AskAnswer, Grant, Level } from "../shared/types";
import { LEVEL_NAMES } from "../shared/types";
import { put, list, del, uid, get, kvGet, kvSet } from "./db";
import { ask } from "./control";
import { addLog } from "./log";
import fs from "node:fs";
import path from "node:path";
import { shell } from "electron";

export class PermissionError extends Error { constructor(msg: string, public locked = false) { super(msg); } }

// Built-in "apps". Everything defaults to level 0 (no access).
export const BUILTIN_APPS: (AppEntry & { aliases: RegExp })[] = [
  { id: "screen", name: "صفحه‌ی نمایش / Screen", builtin: true, aliases: /^(screen|desktop|display|صفحه.*|دسکتاپ)$/i },
  { id: "paint", name: "Paint", builtin: true, aliases: /^(ms ?paint|paint|نقاشی|پینت)$/i },
  { id: "notepad", name: "Notepad", builtin: true, aliases: /^(notepad|نوت ?پد)$/i },
  { id: "explorer", name: "File Explorer / Files", builtin: true, aliases: /(explorer|اکسپلورر|فایل(‌|\s)?ها|پوشه|files?\b)/i },
  { id: "browser", name: "Browser", builtin: true, aliases: /(browser|مرورگر|chrome|edge|firefox|وب)/i },
  { id: "terminal", name: "Terminal / PowerShell", builtin: true, aliases: /(terminal|ترمینال|powershell|cmd|shell)/i },
  { id: "afterfx", name: "Adobe After Effects", aliases: /(after\s*effects|افتر\s*افکت|afterfx|\bae\b)/i },
  { id: "premiere", name: "Adobe Premiere Pro", aliases: /(premiere|پریمیر)/i },
  { id: "vscode", name: "Visual Studio Code", aliases: /(vs\s*code|vscode|visual\s*studio\s*code|ویژوال\s*استودیو)/i },
];
const SENSITIVE = /(keepass|bitwarden|1password|lastpass|dashlane|password|رمز|bank|بانک|wallet|کیف\s*پول|authenticator|defender|antivirus|security|امنیت|gpg|ssh)/i;
export const isSensitive = (idOrName: string) => SENSITIVE.test(idOrName);
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, "-").replace(/^-|-$/g, "");

let appCache: AppEntry[] | undefined;
function walkLnk(root: string, out: string[], depth = 0) { if (depth > 4 || !fs.existsSync(root)) return; for (const e of fs.readdirSync(root, { withFileTypes: true })) { const p = path.join(root, e.name); if (e.isDirectory()) walkLnk(p, out, depth + 1); else if (/\.lnk$/i.test(e.name)) out.push(p); } }
/** Installed apps = Start Menu shortcuts (read with Electron's own shell API - no scripts, no registry tools). */
export function scanApps(force = false): Promise<AppEntry[]> {
  if (appCache && !force) return Promise.resolve(appCache);
  const base: AppEntry[] = BUILTIN_APPS.map(({ aliases, ...a }) => ({ ...a, sensitive: false }));
  if (process.platform !== "win32") { appCache = base; return Promise.resolve(base); }
  const lnks: string[] = []; for (const r of [path.join(process.env.ProgramData || "C:\\ProgramData", "Microsoft", "Windows", "Start Menu", "Programs"), path.join(process.env.APPDATA || "", "Microsoft", "Windows", "Start Menu", "Programs")]) walkLnk(r, lnks);
  const seen = new Set(base.map((b) => b.id));
  for (const l of lnks) { const name = path.basename(l, ".lnk"); if (/(uninstall|readme|help|documentation|license|release notes|website|manual)/i.test(name)) continue; const id = slug(name); if (!id || seen.has(id)) continue; let exe: string | undefined; try { const t = shell.readShortcutLink(l).target; if (/\.exe$/i.test(t)) exe = t; } catch { /* broken shortcut */ } if (!exe) continue; seen.add(id); base.push({ id, name, exe, sensitive: isSensitive(name) }); }
  appCache = base.sort((a, b) => a.name.localeCompare(b.name)); return Promise.resolve(appCache);
}
export const appName = (id: string) => appCache?.find((a) => a.id === id)?.name || BUILTIN_APPS.find((a) => a.id === id)?.name || id;
const sensitiveApp = (id: string) => isSensitive(id) || !!appCache?.find((a) => a.id === id)?.sensitive;

// ---- storage ----
const grants = () => list<Grant>("grant", 2000);
const onceGrants = new Map<string, Map<string, Level>>(); // runId -> appId -> level
const deniedThisRun = new Map<string, Set<string>>();
export const lockedApps = () => new Set(list<{ id: string }>("locked", 2000).map((x) => x.id));
export const isLocked = (appId: string) => !!get("locked", appId);

export function effectiveLevel(appId: string, chatId?: string, runId?: string): Level {
  if (isLocked(appId)) return 0;
  let lv: Level = 0; const now = Date.now();
  for (const g of grants()) {
    if (g.appId !== appId) continue;
    if (g.until && g.until < now) { del("grant", g.id); continue; }
    if (g.scope === "chat" && g.chatId !== chatId) continue;
    if (g.scope === "always" && sensitiveApp(appId) && now - (g.lastConfirm || g.at) > 7 * 864e5) continue; // re-confirm sensitive apps weekly
    if (g.level > lv) lv = g.level;
  }
  const o = runId ? onceGrants.get(runId)?.get(appId) : undefined; if (o && o > lv) lv = o;
  return lv;
}
export function grant(appId: string, level: Level, scope: Grant["scope"], chatId?: string, minutes?: number, noConfirm = false) {
  if (level === 0) return revoke(appId);
  const g: Grant = { id: uid(), appId, level, scope, chatId, at: Date.now(), lastConfirm: Date.now(), until: scope === "until" && minutes ? Date.now() + minutes * 60000 : undefined, noConfirm };
  for (const old of grants()) if (old.appId === appId && old.scope === scope && old.chatId === chatId) del("grant", old.id);
  put("grant", g); del("locked", appId); addLog({ kind: "grant", appId, chatId, detail: `${appName(appId)} -> ${LEVEL_NAMES[level]} (${scope}${minutes ? " " + minutes + "m" : ""})` }); return g;
}
export function revoke(appId: string) { for (const g of grants()) if (g.appId === appId) del("grant", g.id); onceGrants.forEach((m) => m.delete(appId)); addLog({ kind: "revoke", appId, detail: `Revoked ${appName(appId)}` }); }
export function revokeAll() { for (const g of grants()) del("grant", g.id); onceGrants.clear(); addLog({ kind: "revoke", detail: "Revoked ALL app access" }); }
export function lock(appId: string) { revoke(appId); put("locked", { id: appId }); addLog({ kind: "deny", appId, detail: `${appName(appId)} locked - no more requests` }); }
export const unlock = (appId: string) => del("locked", appId);
export const listGrants = () => grants().filter((g) => !g.until || g.until > Date.now());
export const endRunGrants = (runId: string) => { onceGrants.delete(runId); deniedThisRun.delete(runId); };
export const noConfirmFor = (appId: string, chatId?: string, runId?: string) => effectiveLevel(appId, chatId, runId) === 4 && grants().some((g) => g.appId === appId && g.noConfirm);

export interface PCtx { chatId: string; runId: string; signal: AbortSignal }

/** Ensure `needed` level for `appId`. Asks the user ONCE (card), remembers per scope, never self-escalates. */
export async function requireLevel(ctx: PCtx, appId: string, needed: Level, why: string): Promise<void> {
  if (isLocked(appId)) throw new PermissionError(`This task needs ${appName(appId)} (${LEVEL_NAMES[needed]}) and I do not have access. Stopping here.`, true);
  if (effectiveLevel(appId, ctx.chatId, ctx.runId) >= needed) return;
  const denied = deniedThisRun.get(ctx.runId) || new Set(); if (denied.has(appId + ":" + needed)) throw new PermissionError(`Access to ${appName(appId)} was refused for this task.`);
  const ans: AskAnswer = await ask({ id: uid(), chatId: ctx.chatId, kind: "permission", appId, level: needed, sensitive: sensitiveApp(appId), title: appName(appId), detail: `${LEVEL_NAMES[needed]} - ${why}` }, ctx.signal);
  switch (ans.decision) {
    case "always": grant(appId, needed, "always", ctx.chatId); return;
    case "chat": grant(appId, needed, "chat", ctx.chatId); return;
    case "once": { const m = onceGrants.get(ctx.runId) || new Map(); m.set(appId, needed); onceGrants.set(ctx.runId, m); addLog({ kind: "grant", appId, chatId: ctx.chatId, detail: `${appName(appId)} -> ${LEVEL_NAMES[needed]} (once)` }); return; }
    case "deny-forever": lock(appId); throw new PermissionError(`This task needs ${appName(appId)} and I do not have access. Stopping.`, true);
    default: { denied.add(appId + ":" + needed); deniedThisRun.set(ctx.runId, denied); addLog({ kind: "deny", appId, chatId: ctx.chatId, detail: `Refused ${LEVEL_NAMES[needed]} for ${appName(appId)}` }); throw new PermissionError(`Access to ${appName(appId)} was refused.`); }
  }
}

/** Destructive actions always need an explicit yes, unless the app is at level 4 with "no confirmation" chosen by the user. */
export async function confirmDestructive(ctx: PCtx, appId: string, title: string, detail: string) {
  if (noConfirmFor(appId, ctx.chatId, ctx.runId)) return;
  const a = await ask({ id: uid(), chatId: ctx.chatId, kind: "confirm", appId, title, detail }, ctx.signal);
  if (a.decision !== "allow" && a.decision !== "once" && a.decision !== "always") throw new PermissionError("Action was not approved.");
}
export const DESTRUCTIVE_CMD = /(\brm\b|\bdel\b|\berase\b|rmdir|remove-item|\bri\b|format-|\bformat\b|diskpart|shutdown|restart-computer|stop-computer|\breg\b|set-itemproperty.*hklm|winget\s+(install|uninstall)|choco\s+(install|uninstall)|msiexec|\bsc\s+(delete|stop)|taskkill|invoke-expression|\biex\b|send-mailmessage|net\s+user|schtasks\s+\/create|curl.*\|\s*(sh|iex)|move-item.*-force)/i;

// ---- natural language access commands (handled locally, never trusted from the model) ----
const LEVELS: [RegExp, Level][] = [
  [/(no\s*access|بدون\s*دسترسی|سطح\s*[0۰]|level\s*0)/i, 0],
  [/(read(ing)?\s*(and|&|\+)\s*write|write|web|وب|نوشتن|سطح\s*[2۲]|level\s*2)/i, 2],
  [/(computer\s*use|کامپیوتر\s*یوز|کنترل\s*(برنامه|کامپیوتر)|سطح\s*[3۳]|level\s*3)/i, 3],
  [/(full(\s*access)?|دسترسی\s*کامل|کامل|سطح\s*[4۴]|level\s*4)/i, 4],
  [/(reading|read\s*only|فقط\s*(خواندن|دیدن)|خواندن|سطح\s*[1۱]|level\s*1)/i, 1],
];
export async function parseAccessCommand(text: string, chatId: string): Promise<string | null> {
  const t = text.trim(); if (t.length > 200) return null;
  if (/(همه.{0,15}(دسترسی|اجازه).{0,15}(پس\s*بگیر|لغو|حذف)|revoke\s+all|remove\s+all\s+access)/i.test(t)) { revokeAll(); return "همه‌ی دسترسی‌ها پس گرفته شد. / All app access revoked."; }
  const apps = await scanApps();
  const sorted = [...apps].sort((a, b) => b.name.length - a.name.length);
  let target: AppEntry | undefined;
  for (const b of BUILTIN_APPS) if (b.aliases.test(t)) { target = apps.find((a) => a.id === b.id); break; }
  if (!target) target = sorted.find((a) => a.name.length > 2 && t.toLowerCase().includes(a.name.toLowerCase()));
  if (!target) return null;
  if (/(دیگه|دیگر|never|stop).{0,25}(دسترسی|اجازه|access|permission).{0,15}(نگیر|نخواه|ask)|(don'?t|do not)\s+ask.{0,20}access|دسترسی\s*نخواه/i.test(t)) { lock(target.id); return `«${target.name}» قفل شد و دیگر درخواست دسترسی برای آن نمی‌دهم. / Locked.`; }
  if (/(پس\s*بگیر|لغو|revoke|remove)/i.test(t)) { revoke(target.id); return `دسترسی «${target.name}» لغو شد.`; }
  if (!/(بده|بکن|کن\b|ست|set|give|grant|make|change)/i.test(t)) return null;
  const lv = LEVELS.find(([r]) => r.test(t))?.[1]; if (lv === undefined) return null;
  const mins = (() => { const m = t.match(/(\d+)\s*(دقیقه|min|ساعت|hour|h\b)/i); if (!m) return undefined; return /ساعت|hour|h/i.test(m[2]) ? +m[1] * 60 : +m[1]; })();
  const scope: Grant["scope"] = /(همیشه|always|دائم)/i.test(t) ? "always" : mins ? "until" : "chat";
  if (lv === 4 && !/(بدون\s*تأیید|no\s*confirm)/i.test(t) && sensitiveApp(target.id)) return `«${target.name}» برنامه‌ی حساس است؛ برای سطح ۴ از «دسترسی برنامه‌ها» در منو اقدام کن تا هشدار کامل را ببینی.`;
  grant(target.id, lv, scope, chatId, mins, lv === 4 && /(بدون\s*تأیید|no\s*confirm)/i.test(t));
  return `«${target.name}» → ${LEVEL_NAMES[lv]} (${scope === "chat" ? "فقط همین چت" : scope === "always" ? "همیشه" : mins + " دقیقه"}).`;
}
void kvGet; void kvSet;
