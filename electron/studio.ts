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
  if (a.knowledge?.length) s += `\n\nKNOWLEDGE FILES given by your owner (permanent memory): ${a.knowledge.map((k) => k.name).join(", ")}.\nBefore doing a task these files may cover, call knowledge_search with a few keywords and follow what you find.`;
  if (a.workFolder) s += `\n\nYOUR WORK FOLDER: ${a.workFolder}\nDo all file work inside this folder with the fs_* tools and absolute paths. Create sub-folders when needed and tell the user which files you created.`;
  return s;
}

// ---------------- built-in know-how that every assistant with program access carries ----------------
export const PLAYBOOKS = `

BUILT-IN KNOW-HOW FOR PROGRAMS (use it, it saves time):
AFTER EFFECTS - never click around when a script can do it. Use ae_run_jsx (ExtendScript = old JavaScript: var only, no let/const/arrow functions/template strings). Your code runs inside one undo step; the value of the LAST EXPRESSION is returned to you, errors are returned as text.
 Inspect first, then change, then verify by returning values. Examples: comp list: var r=[];for(var i=1;i<=app.project.numItems;i++){var it=app.project.item(i);r.push(it.name+" ("+it.typeName+")")};r.join("\n")
 Active comp: var c=app.project.activeItem; (c instanceof CompItem) ? c.name+" "+c.width+"x"+c.height+" "+c.duration+"s" : "no active comp"
 New comp: app.project.items.addComp("Name",1920,1080,1,10,30). Layers (indexes start at 1): c.layers.addSolid([0,0,0],"BG",c.width,c.height,1,c.duration); c.layers.addText("Hello"); c.layer(1).name.
 Properties by matchName: transform=layer.property("ADBE Transform Group"); position=transform.property("ADBE Position"); scale "ADBE Scale"; rotation "ADBE Rotate Z"; opacity "ADBE Opacity". position.setValue([960,540]); keyframes: position.setValueAtTime(0,[0,540]); position.setValueAtTime(1,[960,540]); expressions: position.expression="wiggle(2,30)".
 Effects: layer.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2"). Import: app.project.importFile(new ImportOptions(File("C:/path/file.mp4"))). Add to comp: c.layers.add(item). Render: var q=app.project.renderQueue.items.add(c); q.outputModule(1).file=File("C:/out/video.mov"); app.project.renderQueue.render(). Save: app.project.save(File("C:/path/p.aep")).
 Times are seconds; colors are 0-1 arrays; always check app.project.activeItem instanceof CompItem before using it. Keep each script small and do one job.
VS CODE - do not click around either. Read with fs_read / fs_search, make small exact edits with fs_replace, create files with fs_write, add to files with fs_append, then re-read the changed part to check it. Use vscode_open to show the user a file at a line. Explain briefly what you changed. You have no shell: tell the user the command to run tests/builds.`;

export const ANIMATION_GUIDE = `

ANIMATION PRODUCTION (you are the animation director). The user gives an idea; you deliver a finished video with cuts, voice and subtitles.
1. PLAN: write a short script and a storyboard of scenes (3-8 seconds each, a narration sentence + a visual prompt for each). Save storyboard.json in the project folder: {"scenes":[{"text":"narration/subtitle","image":"assets/s1.png","video":"assets/s1.mp4","audio":"assets/s1.mp3","duration":5}]} (use image OR video per scene, audio optional).
2. Call browser_set_download_folder with <project folder>/assets.
3. VISUALS: open the image/video site the user named (browser_goto) in YOUR OWN browser window. If a login page appears, STOP and use ask_user: tell the user to log in once in the small "PARS ai" browser window (never type passwords yourself); then continue. For every scene: type the visual prompt (browser_type), start generation, wait and look (browser_screenshot every 10-20 seconds, max 15 checks), then click the site's Download button. Check browser_downloads until state is done, and remember the file path.
4. VOICE: open the voice site the user named (e.g. a text-to-speech page), paste each scene's narration (browser_type), generate, download, check browser_downloads. If the user has a local/API speech model in Studio, use it instead. Keep the same voice for all scenes.
5. If a site or button looks different from what you expect, adapt by reading the screenshot; do not give up after one failure; if blocked by payment, captcha or login, ask the user.
6. ASSEMBLE: call animation_build with the folder, every scene (full file paths of the downloaded files, narration as "text") and the size the user wants. It joins the scenes with small fade cuts, mixes voice and optional music and burns the subtitles.
7. Tell the user the path of final.mp4 and the subtitles.srt, and offer to change scenes (re-generate one scene and build again).
Work through ALL scenes without stopping to ask unless you are blocked.`;

// ---------------- knowledge files (given by the user, remembered forever by this assistant) ----------------
const chunks = (name: string, text: string) => { const out: { name: string; text: string }[] = []; const paras = text.split(/\n{2,}/); let cur = ""; for (const p of paras) { if ((cur + "\n\n" + p).length > 1200 && cur) { out.push({ name, text: cur.trim() }); cur = p; } else cur += (cur ? "\n\n" : "") + p; } if (cur.trim()) out.push({ name, text: cur.trim() }); return out.flatMap((c) => c.text.length > 1800 ? c.text.match(/[\s\S]{1,1500}/g)!.map((t) => ({ name, text: t })) : [c]); };
const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
export function searchKnowledge(a: AgentDef, query: string, n = 4): string {
  const all = (a.knowledge || []).flatMap((k) => chunks(k.name, k.text)); if (!all.length) return "No knowledge files were added to this model.";
  const q = [...new Set(words(query))]; const df = new Map<string, number>(); for (const c of all) for (const w of new Set(words(c.text))) df.set(w, (df.get(w) || 0) + 1);
  const scored = all.map((c) => { const ws = words(c.text); const tf = new Map<string, number>(); ws.forEach((w) => tf.set(w, (tf.get(w) || 0) + 1)); let sc = 0; for (const w of q) sc += (tf.get(w) || 0) * Math.log(1 + all.length / (df.get(w) || 1)); return { c, sc }; }).filter((x) => x.sc > 0).sort((x, y) => y.sc - x.sc).slice(0, n);
  return scored.length ? scored.map((x) => `[${x.c.name}]\n${x.c.text}`).join("\n\n---\n\n") : "Nothing found in the knowledge files for that query. Try other words.";
}
