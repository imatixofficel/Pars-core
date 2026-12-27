import { onPointerBusy } from "./human";
import { app, ipcMain, BrowserWindow, globalShortcut, protocol, net, shell, screen, Menu, session, desktopCapturer } from "electron";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { initDb, getSettings, dir, closeDb } from "./db";
import { registerIpc } from "./ipc";
import { setEmitter, setBroadcast } from "./bus";
import { setAskSender, emergencyStop, onRunsChange, anyControlling, runs } from "./control";
import { stopLlama } from "./local";
import { closeBrowser } from "./computer";
import { startScheduler, stopScheduler } from "./scheduler";
import { allProviders, fetchModels, LOCAL_PROVIDER_ID } from "./providers";
import { ensureLocalRunning } from "./local";
import { hasKey } from "./secrets";
import { scanApps } from "./permissions";

protocol.registerSchemesAsPrivileged([{ scheme: "pars-media", privileges: { stream: true, supportFetchAPI: true, standard: true } }]);
const DEV = process.env.VITE_DEV_SERVER_URL;
import { setMainWindowGetter, closeAllViews } from "./agent-view";
import { setCursorShow } from "./cursorbus";
let win: BrowserWindow | undefined; let overlay: BrowserWindow | undefined; let cursorWin: BrowserWindow | undefined;
setMainWindowGetter(() => win);
let cursorIdle: NodeJS.Timeout | undefined;
setCursorShow(() => { try { const c = ensureCursorWin(); if (!c.isVisible()) c.showInactive(); clearTimeout(cursorIdle); cursorIdle = setTimeout(() => { }, 5000); } catch { /* ignore */ } });
if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

const webPrefs = { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true };
const url = (hash = "") => (DEV ? DEV + "#" + hash : "file://" + path.join(__dirname, "../dist/index.html") + "#" + hash);
function hardenNav(w: BrowserWindow) {
  w.webContents.setWindowOpenHandler(({ url: u }) => { if (/^https:\/\//.test(u)) shell.openExternal(u); return { action: "deny" }; });
  w.webContents.on("will-navigate", (e, u) => { if (!u.startsWith(DEV || "file://")) e.preventDefault(); });
}
function createWindow() {
  win = new BrowserWindow({ width: 1280, height: 820, minWidth: 900, minHeight: 600, show: false, backgroundColor: "#15151a", title: "Pars ai", icon: path.join(__dirname, "../resources/icon.png"), webPreferences: webPrefs });
  Menu.setApplicationMenu(null); hardenNav(win); win.loadURL(url("")); win.once("ready-to-show", () => win!.show());
  win.on("closed", () => { win = undefined; closeAllViews(); overlay?.close(); cursorWin?.close(); bar?.close(); });
}
function ensureOverlay() {
  if (overlay) return overlay; const { width } = screen.getPrimaryDisplay().workAreaSize;
  overlay = new BrowserWindow({ width: 440, height: 64, x: Math.round((width - 440) / 2), y: 72, frame: false, transparent: true, alwaysOnTop: true, resizable: false, skipTaskbar: true, focusable: false, show: false, webPreferences: webPrefs });
  overlay.setAlwaysOnTop(true, "screen-saver"); hardenNav(overlay); overlay.loadURL(url("overlay")); overlay.on("closed", () => (overlay = undefined)); return overlay;
}
let bar: BrowserWindow | undefined;
// Fixed transparent window; clicks pass through everywhere except on the box, which animates inside it.
// (No content protection: on Windows it can make a transparent window disappear completely.)
function ensureBar() {
  if (bar) return bar; const { x, y, width } = screen.getPrimaryDisplay().workArea;
  bar = new BrowserWindow({ width: 420, height: 440, x: x + Math.round((width - 420) / 2), y, frame: false, transparent: true, alwaysOnTop: true, resizable: false, skipTaskbar: true, focusable: false, hasShadow: false, show: false, webPreferences: webPrefs });
  bar.setAlwaysOnTop(true, "screen-saver"); bar.setIgnoreMouseEvents(true, { forward: true }); hardenNav(bar);
  bar.once("ready-to-show", () => { bar?.showInactive(); bar?.moveTop(); });
  bar.loadURL(url("voicebar")); bar.on("closed", () => (bar = undefined)); return bar;
}
ipcMain.handle("app:barHit", (_e, on: boolean) => { if (bar && !bar.isDestroyed()) bar.setIgnoreMouseEvents(!on, { forward: true }); });
// takes the keyboard only while the user is typing in the box
ipcMain.handle("app:barFocus", (_e, on: boolean) => { if (!bar || bar.isDestroyed()) return; bar.setFocusable(on); if (on) bar.focus(); else bar.blur(); bar.setAlwaysOnTop(true, "screen-saver"); bar.setSkipTaskbar(true); });
// Windows has a privacy switch that blocks the microphone for desktop apps
ipcMain.handle("app:micSettings", () => shell.openExternal("ms-settings:privacy-microphone"));
// while PARS is clicking or drawing, the bar must not catch those clicks
onPointerBusy((on) => { if (on && bar && !bar.isDestroyed()) bar.setIgnoreMouseEvents(true, { forward: true }); if (cursorWin && !cursorWin.isDestroyed()) cursorWin.moveTop(); });
function ensureCursorWin() {
  if (cursorWin) return cursorWin; const b = screen.getPrimaryDisplay().bounds;
  cursorWin = new BrowserWindow({ x: b.x, y: b.y, width: b.width, height: b.height, frame: false, transparent: true, alwaysOnTop: true, resizable: false, movable: false, skipTaskbar: true, focusable: false, hasShadow: false, show: false, webPreferences: webPrefs });
  cursorWin.setIgnoreMouseEvents(true); cursorWin.setAlwaysOnTop(true, "screen-saver"); hardenNav(cursorWin); cursorWin.loadURL(url("cursor")); cursorWin.on("closed", () => (cursorWin = undefined)); return cursorWin;
}
const send = (ch: string, p: any) => { for (const w of [win, overlay, cursorWin, bar]) if (w && !w.isDestroyed()) w.webContents.send(ch, p); };
function registerEmergency() { globalShortcut.unregisterAll(); try { globalShortcut.register(getSettings().emergencyKey, () => emergencyStop("global shortcut")); globalShortcut.register("CommandOrControl+Shift+Space", () => ensureBar().webContents.send("overlay:state", "toggle")); } catch {} }
function broadcastControl() {
  const st = { controlling: anyControlling(), paused: [...runs.values()].some((r) => r.paused), runs: [...runs.values()].map((r) => ({ id: r.id, label: r.label, steps: r.steps })) };
  send("control:state", st); const o = ensureOverlay(); const c = ensureCursorWin(); if (st.controlling) { o.showInactive(); c.showInactive(); } else { o.hide(); }
}
async function refreshModels() { for (const p of allProviders()) if (hasKey(p.id) || p.id === "zen") { try { await fetchModels(p.id); } catch { /* offline or no key: keep cache */ } } }

app.whenReady().then(async () => {
  initDb(); dir("models"); dir("outputs"); dir("gallery");
  protocol.handle("pars-media", (req) => { let p = decodeURIComponent(new URL(req.url).pathname); if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1); const full = path.resolve(p); const ok = [dir("gallery"), dir("outputs")].some((d) => full.startsWith(d)); return ok ? net.fetch(pathToFileURL(full).toString(), { headers: req.headers as any }) : new Response("forbidden", { status: 403 }); });
  setEmitter((e) => send("chat:event", e)); setBroadcast((c, p) => send(c, p)); setAskSender((chatId, req) => send("chat:event", { chatId, type: "ask", req }));
  registerIpc(registerEmergency, () => win); registerEmergency(); onRunsChange(broadcastControl); createWindow(); startScheduler(); ensureBar(); ensureCursorWin().showInactive();
  // class notes: capture the screen + the computer's sound (Windows loopback) when the PARS ai window asks for it
  // microphone for our own windows only (the built-in browser uses another session and stays blocked)
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(wc.getURL().startsWith(DEV || "file://") || perm === "clipboard-sanitized-write"));
  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => { void desktopCapturer.getSources({ types: ["screen"] }).then((src) => cb({ video: src[0], audio: "loopback" })).catch(() => cb({})); });
  setTimeout(() => void ensureLocalRunning().then(async (ok) => { if (ok) { try { await fetchModels(LOCAL_PROVIDER_ID); } catch { /* ignore */ } } }), 2500);
  setTimeout(() => { void scanApps(); void refreshModels(); }, 3000); setInterval(refreshModels, 3 * 3600 * 1000);
  if (app.isPackaged && getSettings().autoUpdate) { try { const { autoUpdater } = await import("electron-updater"); autoUpdater.checkForUpdatesAndNotify().catch(() => {}); } catch {} }
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("before-quit", async () => { emergencyStop("quit"); stopScheduler(); stopLlama(); await closeBrowser(); globalShortcut.unregisterAll(); try { closeDb(); } catch {} });
