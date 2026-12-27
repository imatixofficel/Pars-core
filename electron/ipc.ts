import { installed } from "./local";
import { desktopCapturer } from "electron";
import { setShot } from "./tools";
import { startLive, stopLive, liveAudio } from "./gemini-live";
import { ipcMain, dialog, shell, app, BrowserWindow, globalShortcut } from "electron";
import fs from "node:fs";
import path from "node:path";
import { getSettings, setSettings, uid, dir, kvGet, kvSet, userDir, list as dbList, put, del, closeDb, delKind } from "./db";
import * as P from "./providers";
import { saveKey, removeKey } from "./secrets";
import * as Chat from "./chat";
import * as L from "./local";
import * as M from "./media";
import * as A from "./permissions";
import * as Ctl from "./control";
import { getLogs, clearLogs, addLog } from "./log";
import * as AG from "./agents-store";
import { getPrograms, scanPrograms, allowFolder } from "./studio";
import { buildAnimation } from "./animation";
import * as CN from "./classnotes";
import { runTeam, say, teamEvents } from "./agents";
import * as R from "./rag";
import * as MC from "./mcp";
import * as S from "./scheduler";
import { extractText } from "./rag";
import type { Attachment, Msg } from "../shared/types";
import { stt } from "./media";
import { screenshot } from "./computer";
import { broadcast } from "./bus";

const h = (ch: string, fn: (...a: any[]) => any) => ipcMain.handle(ch, async (_e, ...a) => { try { return await fn(...a); } catch (e: any) { throw new Error(String(e?.message || e)); } });
const ALLOWED_KINDS = ["skill", "prompt"];

export function registerIpc(registerEmergency: () => void, win: () => BrowserWindow | undefined) {
  // ---- system / settings ----
  h("system:init", async () => { const hw = await L.hardware(); const s = getSettings(); fs.mkdirSync(s.modelsDir, { recursive: true }); const cat = L.loadCatalog(); const rec = L.recommend(hw, cat.text).slice(0, 3).map((m: any) => m.name); return { settings: s, hardware: hw, recommended: rec, version: app.getVersion() }; });
  h("settings:get", () => getSettings());
  h("settings:set", (p: any) => { const old = getSettings(); const n = setSettings(p); if (p.emergencyKey && p.emergencyKey !== old.emergencyKey) registerEmergency(); broadcast("settings:changed", n); return n; });
  h("app:pickFolder", async () => { const r = await dialog.showOpenDialog({ properties: ["openDirectory"] }); return r.canceled ? undefined : r.filePaths[0]; });
  // ---- chats ----
  h("chat:list", () => Chat.listChats());
  h("chat:create", (p: any) => Chat.saveChat({ id: uid(), title: p?.title || "New chat", ts: Date.now(), modelId: p?.modelId, projectId: p?.projectId, agentId: p?.agentId }));
  h("chat:messages", (id: string) => Chat.getMessages(id));
  h("chat:delete", (id: string) => Chat.deleteChat(id));
  h("chat:rename", (id: string, title: string) => { const c = Chat.listChats().find((x) => x.id === id); if (c) Chat.saveChat({ ...c, title }); });
  h("chat:update", (id: string, patch: any) => { const c = Chat.listChats().find((x) => x.id === id); if (c) Chat.saveChat({ ...c, ...patch, ts: c.ts }); });
  h("chat:duplicate", (id: string) => { const c = Chat.listChats().find((x) => x.id === id)!; const n = Chat.saveChat({ ...c, id: uid(), title: c.title + " (copy)", ts: Date.now() }); for (const m of Chat.getMessages(id)) Chat.saveMsg(n.id, { ...m, id: uid() }); return n; });
  h("chat:send", (p: any) => { void Chat.send(p); return true; });
  h("chat:stop", (chatId: string) => Chat.stop(chatId));
  h("chat:answer", (a: any) => Ctl.answerAsk(a));
  h("chat:truncateFrom", (chatId: string, msgId: string) => { let del2 = false; for (const m of Chat.getMessages(chatId)) { if (m.id === msgId) del2 = true; if (del2) del(Chat.msgKind(chatId), m.id); } });
  h("chat:export", async (id: string) => { const c = Chat.listChats().find((x) => x.id === id)!; const md = Chat.getMessages(id).filter((m) => m.role !== "tool").map((m) => `### ${m.role}\n\n${m.content}`).join("\n\n"); const r = await dialog.showSaveDialog({ defaultPath: c.title.replace(/[^\w\u0600-\u06ff -]/g, "_") + ".md" }); if (!r.canceled && r.filePath) fs.writeFileSync(r.filePath, md); });
  h("chat:search", (q: string) => { const ql = q.toLowerCase(); return Chat.listChats().filter((c) => c.title.toLowerCase().includes(ql)).slice(0, 10); });
  // ---- models ----
  h("models:providers", () => P.providerStatus());
  h("models:saveKey", (id: string, key: string) => saveKey(id, key.trim()));
  h("models:removeKey", (id: string) => removeKey(id));
  h("models:setBaseUrl", (id: string, url: string) => P.setBaseUrl(id, url));
  h("models:addCustom", (p: any) => { const id = p.id || "custom-" + uid(); P.addCustom({ id, name: String(p.name || "Custom API").trim(), baseUrl: String(p.baseUrl || "").trim().replace(/\/$/, ""), type: p.type === "anthropic" ? "anthropic" : "openai", needsKey: !!(p.key || p.needsKey) }); if (p.key) saveKey(id, String(p.key).trim()); if (p.model) P.addManualModel(id, String(p.model).trim()); return id; });
  h("models:deleteCustom", (id: string) => { if (!String(id).startsWith("custom-")) throw new Error("Only custom providers can be deleted."); del("provider", id); del("modelcache", id); removeKey(id); return true; });
  h("models:test", (id: string) => P.testProvider(id));
  h("models:cached", () => P.allCachedModels());
  h("models:ping", async (pid: string, model: string) => P.pingModel(pid, model));
  h("models:refreshAll", async () => { const out: any = {}; for (const p of P.providerStatus()) if (p.hasKey || p.id === "zen" || (p as any).custom) { try { out[p.id] = (await P.fetchModels(p.id)).length; } catch (e: any) { out[p.id] = "error: " + String(e.message).slice(0, 120); } } if (kvGet("local:base")) { try { await P.fetchModels(P.LOCAL_PROVIDER_ID); } catch {} } return out; });
  // ---- local models ----
  h("local:hardware", () => L.hardware());
  h("local:catalog", async () => { const hw = await L.hardware(); const c = L.loadCatalog(); return { hw, text: L.recommend(hw, c.text), image: L.recommend(hw, c.image), audio: L.recommend(hw, c.audio), video: c.video, note: c._note }; });
  h("local:verify", (kind: string, id: string) => { const m = L.loadCatalog()[kind].find((x: any) => x.id === id); return L.verifyEntry(m); });
  h("local:install", async (kind: "text" | "image" | "audio", id: string) => { const m = L.loadCatalog()[kind].find((x: any) => x.id === id); if (!m || m.unsupported) throw new Error("Not available"); await L.installModel(kind, m); if (kind === "text") void L.ensureLocalRunning().then(() => P.fetchModels(P.LOCAL_PROVIDER_ID)).catch(() => {}); if (kind === "image" && !kvGet("studio:image")) kvSet("studio:image", JSON.stringify({ source: "local" })); if (kind === "audio") { const k = /whisper/i.test(m.name || m.id || "") ? "stt" : "tts"; if (!kvGet("studio:" + k)) kvSet("studio:" + k, JSON.stringify({ source: "local" })); } return true; });
  h("local:cancel", (id: string) => L.cancelDownload(id));
  h("local:remove", (id: string) => L.removeModel(id));
  h("local:installed", () => L.installed());
  h("local:start", async (id: string) => { await L.startLlama(id); await P.fetchModels(P.LOCAL_PROVIDER_ID).catch(() => {}); return true; });
  h("local:stop", () => L.stopLlama());
  h("local:state", () => ({ running: !!kvGet("local:base"), modelId: kvGet("local:model") }));
  h("local:openDir", () => shell.openPath(getSettings().modelsDir));
  // ---- studio ----
  h("studio:generate", (r: any) => { const msgId = uid(); void M.generate({ ...r, chatId: r.chatId || "studio", msgId }); return msgId; });
  h("studio:cancel", (id: string) => M.cancelGen(id));
  h("studio:getDefaults", () => ({ image: JSON.parse(kvGet("studio:image") || "null"), video: JSON.parse(kvGet("studio:video") || "null"), tts: JSON.parse(kvGet("studio:tts") || "null"), stt: JSON.parse(kvGet("studio:stt") || "null") }));
  h("studio:setDefault", (k: string, v: any) => kvSet("studio:" + k, JSON.stringify(v)));
  h("studio:tts", async (text: string, o: any) => M.tts(text, o || JSON.parse(kvGet("studio:tts") || "{}")));
  h("studio:gallery", () => { const d = dir("gallery"); return fs.readdirSync(d).map((f) => ({ name: f, path: path.join(d, f), ts: fs.statSync(path.join(d, f)).mtimeMs })).sort((a, b) => b.ts - a.ts).slice(0, 200); });
  h("studio:deleteItem", (p: string) => { if (path.dirname(p) === dir("gallery")) fs.unlinkSync(p); });
  ipcMain.handle("voice:liveStart", (e) => startLive(e.sender));
  h("voice:liveStop", () => stopLive()); h("voice:pcm", (d: string) => liveAudio(d));
  h("voice:ask", async (text: string) => {
    // a picture costs credit, so it is attached only when the request is about the screen
    const shot = getSettings().sendScreenshotsOnline && /صفحه|اینجا|این ?رو|می‌?بینی|ببین|کلیک|screen|click/i.test(text) ? await screenshot() : undefined;
    if (shot) setShot(shot.w, shot.h); // lets the model click on this picture without taking another one
    await Chat.send({ chatId: "voicebar", text, groups: { screen: true, apps: true, web: true, browser: true, code: false, docs: false, projects: false, media: /عکس|تصویر|لوگو|پوستر|image|picture|photo/i.test(text), mcp: false, files: false, memory: false }, attachments: shot ? [{ name: "screen.png", mime: "image/png", dataUrl: shot.dataUrl } as any] : undefined });
    const m = Chat.getMessages("voicebar").filter((x) => x.role === "assistant").pop(); return m?.error || m?.content || "";
  });
  // live preview for the top bar only: stays on this computer, costs no credit
  h("voice:peek", async () => (await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 240, height: 135 } }))[0]?.thumbnail.toDataURL());
  h("voice:transcribe", async (buf: ArrayBuffer, ext: string) => { const f = path.join(dir("tmp"), uid() + "." + ext); fs.writeFileSync(f, Buffer.from(buf)); try {
    const chosen = kvGet("studio:stt"); if (chosen) return await stt(f, JSON.parse(chosen));
    if (installed().some((m) => m.kind === "audio" && /whisper/i.test(m.name))) return await stt(f, { source: "local" });
    return await P.transcribeAuto(fs.readFileSync(f)); // no setup needed when a free key exists
  } finally { fs.unlinkSync(f); } });
  // ---- access / logs ----
  h("access:apps", () => A.scanApps()); h("access:rescan", () => A.scanApps(true));
  h("access:grants", () => ({ grants: A.listGrants(), locked: [...A.lockedApps()] }));
  h("access:grant", (appId: string, level: any, scope: any, chatId?: string, minutes?: number, noConfirm?: boolean) => A.grant(appId, level, scope, chatId, minutes, noConfirm));
  h("access:revoke", (id: string) => A.revoke(id)); h("access:revokeAll", () => A.revokeAll());
  h("access:lock", (id: string) => A.lock(id)); h("access:unlock", (id: string) => A.unlock(id));
  h("access:logs", () => getLogs(400)); h("access:clearLogs", () => clearLogs());
  h("access:undo", async (logId: string) => { const l = getLogs(5000).find((x) => x.id === logId); if (!l?.undo) throw new Error("Nothing to undo"); const u = l.undo; if (u.type === "restore" && u.snapshot && u.to) fs.copyFileSync(u.snapshot, u.to); else if (u.type === "delete-created" && u.to && fs.existsSync(u.to)) await shell.trashItem(u.to); else if (u.type === "move-back" && u.from && u.to) fs.renameSync(u.from, u.to); addLog({ kind: "undo", detail: "Undid: " + l.detail }); return true; });
  h("control:stop", () => Ctl.emergencyStop("button")); h("control:pause", () => Ctl.pauseAll()); h("control:resume", () => Ctl.resumeAll());
  h("control:state", () => ({ controlling: Ctl.anyControlling(), paused: [...Ctl.runs.values()].some((r) => r.paused), runs: [...Ctl.runs.values()].map((r) => ({ id: r.id, label: r.label, steps: r.steps })) }));
  // ---- agents / teams ----
  h("agents:list", () => AG.listAgents()); h("agents:save", (a: any) => { const r = AG.saveAgent(a); if (a.workFolder) allowFolder(a.workFolder); return r; });
  h("knowledge:pick", async () => { const r = await dialog.showOpenDialog({ properties: ["openFile", "multiSelections"], filters: [{ name: "Text, PDF, Word, code", extensions: ["txt", "md", "pdf", "docx", "json", "csv", "jsx", "js", "ts", "py", "html", "xml", "yml", "yaml", "log"] }, { name: "All files", extensions: ["*"] }] }); if (r.canceled) return []; const out: { id: string; name: string; text: string }[] = []; for (const f of r.filePaths) { try { out.push({ id: uid(), name: path.basename(f), text: (await extractText(f)).slice(0, 300000) }); } catch { /* skip unreadable */ } } return out; });
  h("animation:build", async (folder: string) => { allowFolder(folder); const sb = JSON.parse(fs.readFileSync(path.join(folder, "storyboard.json"), "utf8")); const res = (f?: string) => (f ? (path.isAbsolute(f) ? f : path.join(folder, f)) : undefined); const scenes = (sb.scenes || []).map((s: any) => ({ video: res(s.video), image: res(s.image), audio: res(s.audio), text: s.text, duration: s.duration })); const st = sb.subtitleStyle ? { ...sb.subtitleStyle, fontFile: res(sb.subtitleStyle.fontFile) } : undefined; return buildAnimation({ folder, scenes, width: sb.width, height: sb.height, fps: sb.fps, music: res(sb.music), subtitles: sb.subtitles, subtitleStyle: st, transition: sb.transition }); });
  h("animation:open", (p: string) => shell.openPath(p));
  h("project:copyIn", (folder: string, file: string, sub: string) => { allowFolder(folder); const d = path.join(folder, sub); fs.mkdirSync(d, { recursive: true }); const to = path.join(d, path.basename(file)); fs.copyFileSync(file, to); return to; });
  h("font:pick", async () => { const r = await dialog.showOpenDialog({ properties: ["openFile"], filters: [{ name: "Fonts", extensions: ["ttf", "otf", "ttc"] }] }); return r.canceled ? undefined : r.filePaths[0]; });
  h("audio:pick", async () => { const r = await dialog.showOpenDialog({ properties: ["openFile"], filters: [{ name: "Audio", extensions: ["mp3", "wav", "m4a", "ogg", "flac"] }] }); return r.canceled ? undefined : r.filePaths[0]; });
  h("classnotes:start", (o: any) => CN.start(o)); h("classnotes:audio", (id: string, buf: ArrayBuffer) => CN.audio(id, buf)); h("classnotes:frame", (id: string, d: string) => CN.frame(id, d)); h("classnotes:stop", (id: string) => CN.stop(id));
  h("programs:get", () => getPrograms()); h("programs:scan", () => scanPrograms()); h("agents:delete", (id: string) => AG.deleteAgent(id)); h("agents:duplicate", (id: string) => AG.duplicateAgent(id));
  h("teams:list", () => AG.listTeams()); h("teams:save", (t: any) => AG.saveTeam(t)); h("teams:delete", (id: string) => AG.deleteTeam(id));
  h("team:run", (teamId: string, project: string) => { void runTeam(teamId, project).catch(() => {}); return true; }); h("team:say", (runId: string, t: string) => say(runId, t)); h("team:events", (id: string) => teamEvents(id));
  h("files:avatar", async () => { const r = await dialog.showOpenDialog({ filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }], properties: ["openFile"] }); if (r.canceled) return; const b = fs.readFileSync(r.filePaths[0]); return `data:image/${path.extname(r.filePaths[0]).slice(1).replace("jpg", "jpeg")};base64,${b.toString("base64")}`; });
  // ---- projects / memory / mcp / library / schedule ----
  h("projects:list", () => R.listProjects()); h("projects:save", (p: any) => R.saveProject(p)); h("projects:delete", (id: string) => R.deleteProject(id));
  h("projects:addDoc", async (id: string) => { const r = await dialog.showOpenDialog({ properties: ["openFile", "multiSelections"] }); if (r.canceled) return R.listProjects().find((x) => x.id === id); let p; for (const f of r.filePaths) p = await R.addDocument(id, f); return p; });
  h("projects:removeDoc", (id: string, docId: string) => R.removeDocument(id, docId));
  h("memory:list", () => R.listMemory()); h("memory:add", (t: string) => R.addMemory(t)); h("memory:remove", (id: string) => R.removeMemory(id)); h("memory:clear", () => R.clearMemory());
  h("mcp:list", () => MC.listMcp()); h("mcp:save", (s: any) => MC.saveMcp(s)); h("mcp:delete", (id: string) => MC.deleteMcp(id)); h("mcp:test", (id: string) => MC.testMcp(id));
  h("lib:list", (kind: string) => { if (!ALLOWED_KINDS.includes(kind)) throw new Error("bad kind"); return dbList(kind); });
  h("lib:save", (kind: string, doc: any) => { if (!ALLOWED_KINDS.includes(kind)) throw new Error("bad kind"); return put(kind, { ...doc, id: doc.id || uid() }); });
  h("lib:delete", (kind: string, id: string) => { if (!ALLOWED_KINDS.includes(kind)) throw new Error("bad kind"); del(kind, id); });
  h("schedule:list", () => S.listTasks()); h("schedule:save", (t: any) => S.saveTask(t)); h("schedule:delete", (id: string) => S.deleteTask(id)); h("schedule:runNow", (id: string) => { const t = S.listTasks().find((x) => x.id === id); if (t) void S.runTask(t); });
  // ---- files / attachments ----
  h("files:pick", async (): Promise<Attachment[]> => { const r = await dialog.showOpenDialog({ properties: ["openFile", "multiSelections"] }); if (r.canceled) return []; return Promise.all(r.filePaths.map((f) => readAttachment(f))); });
  h("files:read", (f: string) => readAttachment(f));
  h("files:openOutputs", () => shell.openPath(dir("outputs")));
  h("files:reveal", (p: string) => shell.showItemInFolder(p)); h("files:open", (p: string) => shell.openPath(p));
  h("files:saveAs", async (p: string) => { const r = await dialog.showSaveDialog({ defaultPath: path.basename(p) }); if (!r.canceled && r.filePath) fs.copyFileSync(p, r.filePath); return !r.canceled; });
  h("files:openExternal", (u: string) => { if (/^https:\/\//.test(u)) return shell.openExternal(u); });
  h("files:dataUrl", (p: string) => { const ok = [dir("gallery"), dir("outputs"), dir("shots")].some((d) => path.resolve(p).startsWith(d)); if (!ok) throw new Error("not allowed"); return `data:image/${path.extname(p).slice(1) || "png"};base64,${fs.readFileSync(p).toString("base64")}`; });
  // ---- updater / backup ----
  h("updater:check", async () => { if (!app.isPackaged) return "dev"; const { autoUpdater } = await import("electron-updater"); const r = await autoUpdater.checkForUpdates(); return r?.updateInfo?.version || "none"; });
  h("backup:export", async () => { const r = await dialog.showSaveDialog({ defaultPath: `pars-ai-backup-${new Date().toISOString().slice(0, 10)}.db` }); if (r.canceled || !r.filePath) return false; const { default: Database } = await import("better-sqlite3"); const db = new Database(path.join(userDir(), "pars-ai.db")); await db.backup(r.filePath); db.close(); return true; });
  h("backup:import", async () => { const r = await dialog.showOpenDialog({ filters: [{ name: "Backup", extensions: ["db"] }], properties: ["openFile"] }); if (r.canceled) return false; closeDb(); fs.copyFileSync(r.filePaths[0], path.join(userDir(), "pars-ai.db")); app.relaunch(); app.exit(0); return true; });
  h("backup:wipe", async (scope: string) => { if (scope === "chats") { for (const c of Chat.listChats()) Chat.deleteChat(c.id); } else if (scope === "logs") clearLogs(); else if (scope === "memory") R.clearMemory(); else if (scope === "all") { Ctl.emergencyStop("wipe"); closeDb(); fs.rmSync(userDir(), { recursive: true, force: true }); app.relaunch(); app.exit(0); } });
  void globalShortcut; void win; void delKind;
}
async function readAttachment(f: string): Promise<Attachment> {
  const ext = path.extname(f).toLowerCase(); const name = path.basename(f); const st = fs.statSync(f); if (st.size > 25e6) throw new Error("File too large (25MB max).");
  const img: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
  if (img[ext]) return { name, mime: img[ext], dataUrl: `data:${img[ext]};base64,${fs.readFileSync(f).toString("base64")}`, path: f };
  return { name, mime: "text/plain", text: (await extractText(f)).slice(0, 60000), path: f };
}
export type { Msg };
