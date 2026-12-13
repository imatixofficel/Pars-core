import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from "electron";
// Narrow, explicit bridge: the renderer can only call whitelisted channel prefixes and subscribe to whitelisted events.
const INVOKE = /^(system|settings|chat|models|local|studio|access|agents|teams|team|projects|memory|mcp|lib|schedule|files|updater|backup|voice|control|app):/;
const EVENTS = new Set(["chat:event", "download:progress", "local:state", "team:event", "control:state", "schedule:ran", "settings:changed", "overlay:state", "cursor:pos", "classnotes:update"]);
contextBridge.exposeInMainWorld("pars", {
  invoke: (channel: string, ...args: any[]) => { if (!INVOKE.test(channel)) throw new Error("blocked channel " + channel); return ipcRenderer.invoke(channel, ...args); },
  on: (channel: string, cb: (payload: any) => void) => { if (!EVENTS.has(channel)) throw new Error("blocked event " + channel); const h = (_e: IpcRendererEvent, p: any) => cb(p); ipcRenderer.on(channel, h); return () => ipcRenderer.removeListener(channel, h); },
  pathOf: (f: File) => webUtils.getPathForFile(f),
  platform: process.platform,
});
