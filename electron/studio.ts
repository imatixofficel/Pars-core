import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { AgentDef } from "../shared/types";
import { kvGet, kvSet, getSettings, setSettings, get, put } from "./db";

// "My model": a custom assistant built on top of a local model. It is taught with lessons, knows the programs installed
// on this computer (full scan) and can be given a work folder. (It teaches the assistant with instructions and notes - it does not retrain the model weights.)
export interface Program { name: string; path?: string }
export interface ProgramScan { programs: Program[]; ts: number }

const run = (cmd: string, args: string[]) => new Promise<string>((res) => execFile(cmd, args, { windowsHide: true, maxBuffer: 20 * 1024 * 1024 }, (e, out) => res(e ? "" : String(out))));
export const getPrograms = (): ProgramScan => { try { return JSON.parse(kvGet("studio:programs") || "null") || { programs: [], ts: 0 }; } catch { return { programs: [], ts: 0 }; } };

export async function scanPrograms(): Promise<ProgramScan> {
  const out: Program[] = []; const seen = new Set<string>();
  const add = (name: string, p?: string) => { name = name.trim(); const k = name.toLowerCase(); if (!name || seen.has(k) || /^(kb\d+|update for|security update|hotfix|microsoft visual c\+\+|vulkan run ?time|windows (sdk|software development kit))/i.test(name) || /redistributable|runtime|driver|\.net (core|framework)? ?(host|runtime)/i.test(name)) return; seen.add(k); out.push({ name, path: p }); };
  if (process.platform === "win32") {
    const roots = [path.join(process.env.ProgramData || "C:\\ProgramData", "Microsoft", "Windows", "Start Menu", "Programs"), path.join(process.env.APPDATA || "", "Microsoft", "Windows", "Start Menu", "Programs")];
    const walk = (d: string, depth = 0) => { if (depth > 4) return; let es: fs.Dirent[]; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, depth + 1); else if (/\.lnk$/i.test(e.name) && !/uninstall|readme|help|website|manual|license|documentation/i.test(e.name)) add(e.name.replace(/\.lnk$/i, ""), p); } };
    roots.forEach((r) => walk(r));
    for (const key of ["HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall", "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall", "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall"]) {
      const txt = await run("reg", ["query", key, "/s", "/v", "DisplayName"]); for (const m of txt.matchAll(/DisplayName\s+REG_SZ\s+(.+)/g)) add(m[1]);
    }
  }
  out.sort((a, b) => a.name.localeCompare(b.name)); const r = { programs: out.slice(0, 700), ts: Date.now() }; kvSet("studio:programs", JSON.stringify(r)); return r;
}

/** the user explicitly gave this folder to an assistant, so file tools may work inside it */
export function allowFolder(p?: string) { if (!p) return; const abs = path.resolve(p); const st = getSettings(); if (!st.allowedFolders.some((f) => path.resolve(f) === abs)) setSettings({ allowedFolders: [...st.allowedFolders, abs] }); }

export function addLesson(agentId: string, title: string, text: string) {
  const a = get<AgentDef>("agent", agentId); if (!a) throw new Error("Model not found."); const lessons = [...(a.lessons || []), { id: Math.random().toString(36).slice(2, 9), title: String(title).slice(0, 80), text: String(text).slice(0, 4000) }].slice(-60);
  put("agent", { ...a, lessons }); return lessons;
}

export function studioPrompt(a: AgentDef): string {
  let s = "";
  if (a.lessons?.length) s += "\n\nWHAT YOU HAVE BEEN TAUGHT (these lessons come from your owner - follow them):\n" + a.lessons.map((l, i) => `${i + 1}. ${l.title}: ${l.text}`).join("\n");
  const pr = getPrograms(); if (a.usePrograms !== false && pr.programs.length) s += `\n\nPROGRAMS INSTALLED ON THIS COMPUTER (full scan of ${new Date(pr.ts).toLocaleDateString()}): ${pr.programs.slice(0, 300).map((p) => p.name).join("; ")}.\nWhen the user mentions one of these programs you know it is installed. Use app_launch to open it - it does not open a second copy if the program is already running. You can learn how a program works by reading its screen and by asking the user; save what you learn with teach_lesson.`;
  if (a.workFolder) s += `\n\nYOUR WORK FOLDER: ${a.workFolder}\nDo all file work inside this folder with the fs_* tools and absolute paths. Create sub-folders when needed and tell the user which files you created.`;
  return s;
}
