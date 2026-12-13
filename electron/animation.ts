import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

// Builds a finished animation from scenes: every scene = a video clip or a still image (slow zoom) + optional voice + subtitle text.
// Small fade cuts between scenes, optional background music, subtitles burned in. Uses the bundled ffmpeg (or ffmpeg from PATH).
export interface Scene { video?: string; image?: string; audio?: string; text?: string; duration?: number }
export interface SubStyle { fontFile?: string; fontName?: string; size?: number; color?: string; outline?: string; position?: "bottom" | "middle" | "top"; box?: boolean }
export interface BuildOpts { folder: string; scenes: Scene[]; width?: number; height?: number; fps?: number; music?: string; musicVolume?: number; subtitles?: boolean; output?: string; fontName?: string; subtitleStyle?: SubStyle; transition?: "fade" | "cut" }

/** family name stored inside a .ttf/.otf file (so the subtitle renderer can pick the font the user added) */
export function fontFamily(file: string): string | undefined {
  try {
    const b = fs.readFileSync(file); let off = 0; if (b.toString("latin1", 0, 4) === "ttcf") off = b.readUInt32BE(12); const n = b.readUInt16BE(off + 4);
    for (let i = 0; i < n; i++) { const r = off + 12 + i * 16; if (b.toString("latin1", r, r + 4) !== "name") continue; const o = b.readUInt32BE(r + 8); const cnt = b.readUInt16BE(o + 2); const so = o + b.readUInt16BE(o + 4); let best: string | undefined;
      for (let k = 0; k < cnt; k++) { const rr = o + 6 + k * 12; const plat = b.readUInt16BE(rr), id = b.readUInt16BE(rr + 6), len = b.readUInt16BE(rr + 8), po = b.readUInt16BE(rr + 10); if (id !== 1 && id !== 16) continue; const raw = Buffer.from(b.subarray(so + po, so + po + len)); const s = plat === 3 || plat === 0 ? raw.swap16().toString("utf16le") : raw.toString("latin1"); if (id === 16) return s; if (!best) best = s; }
      return best; }
  } catch { /* unreadable font */ }
  return undefined;
}
const assColor = (hex?: string, def = "FFFFFF") => { const h = (hex || def).replace("#", "").padEnd(6, "0").slice(0, 6); return `&H${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}&`; };

export function ffmpegPath(): string {
  try { const p = createRequire(__filename)("ffmpeg-static") as string | null; if (p) { const u = p.replace("app.asar" + path.sep, "app.asar.unpacked" + path.sep); if (fs.existsSync(u)) return u; if (fs.existsSync(p)) return p; } } catch { /* fall back to PATH */ }
  return "ffmpeg";
}
export function runFfmpeg(args: string[], cwd?: string, onChild?: (kill: () => void) => void): Promise<{ code: number; out: string }> {
  return new Promise((res) => {
    const c = spawn(ffmpegPath(), ["-y", "-hide_banner", ...args], { cwd, windowsHide: true }); onChild?.(() => c.kill()); let out = "";
    c.stderr.on("data", (d) => (out = (out + d).slice(-6000))); c.stdout.on("data", (d) => (out = (out + d).slice(-6000)));
    c.on("error", (e) => res({ code: -1, out: "Could not start ffmpeg: " + e.message })); c.on("close", (code) => res({ code: code ?? -1, out }));
  });
}
export async function probeDuration(file: string): Promise<number> {
  const r = await runFfmpeg(["-i", file], undefined); const m = r.out.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
}
const ts = (t: number) => { const ms = Math.round(t * 1000); const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000), x = ms % 1000; const p = (n: number, l = 2) => String(n).padStart(l, "0"); return `${p(h)}:${p(m)}:${p(s)},${p(x, 3)}`; };
const wrap = (s: string, n = 38) => { const words = s.replace(/\s+/g, " ").trim().split(" "); const lines: string[] = []; let cur = ""; for (const w of words) { if ((cur + " " + w).trim().length > n && cur) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim(); } if (cur) lines.push(cur); return lines.join("\n"); };

export async function buildAnimation(o: BuildOpts, log: (m: string) => void = () => {}, onChild?: (kill: () => void) => void): Promise<{ file: string; seconds: number; srt?: string }> {
  const W = o.width || 1920, H = o.height || 1080, fps = o.fps || 30; const folder = path.resolve(o.folder); fs.mkdirSync(folder, { recursive: true }); const work = path.join(folder, "_build"); fs.mkdirSync(work, { recursive: true });
  if (!o.scenes?.length) throw new Error("No scenes given.");
  const durs: number[] = []; const segs: string[] = [];
  for (let i = 0; i < o.scenes.length; i++) {
    const sc = o.scenes[i]; const n = i + 1; const must = (f?: string) => { if (f && !fs.existsSync(f)) throw new Error(`Scene ${n}: file not found: ${f}`); return f; };
    const media = must(sc.video) || must(sc.image); const aud = must(sc.audio); if (!media) throw new Error(`Scene ${n} needs a "video" or an "image".`);
    let d = sc.duration || 0; if (aud) { const ad = await probeDuration(aud); if (ad > 0) d = Math.max(d, ad + 0.35); } if (!d && sc.video) d = await probeDuration(sc.video); d = Math.max(1.5, d || 4); durs.push(d);
    const seg = path.join(work, `seg_${n}.mp4`); segs.push(seg); const fi = o.transition === "cut" ? 0 : Math.min(0.15, d / 4); const frames = Math.round(d * fps);
    const args: string[] = [];
    if (sc.video) args.push("-stream_loop", "-1", "-i", sc.video); else args.push("-loop", "1", "-framerate", String(fps), "-i", sc.image!);
    if (aud) args.push("-i", aud); else args.push("-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo");
    const vf = sc.video ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${fps}`
      : `scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},zoompan=z='min(zoom+0.0007,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=${fps},setsar=1`;
    args.push("-filter_complex", `[0:v]${vf}${fi ? `,fade=t=in:st=0:d=${fi},fade=t=out:st=${(d - fi).toFixed(3)}:d=${fi}` : ""},format=yuv420p[v];[1:a]apad=whole_dur=${d.toFixed(3)},afade=t=in:st=0:d=0.04,afade=t=out:st=${(d - 0.08).toFixed(3)}:d=0.08,aformat=sample_rates=44100:channel_layouts=stereo[a]`,
      "-map", "[v]", "-map", "[a]", "-t", d.toFixed(3), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", String(fps), "-c:a", "aac", "-b:a", "192k", seg);
    log(`Scene ${n}/${o.scenes.length} (${d.toFixed(1)}s)`); const r = await runFfmpeg(args, undefined, onChild); if (r.code !== 0 || !fs.existsSync(seg)) throw new Error(`ffmpeg failed on scene ${n}:\n${r.out.slice(-900)}`);
  }
  fs.writeFileSync(path.join(work, "list.txt"), segs.map((s) => `file '${path.basename(s)}'`).join("\n"), "utf8");
  log("Joining scenes"); let r = await runFfmpeg(["-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "joined.mp4"], work, onChild); if (r.code !== 0) throw new Error("ffmpeg could not join the scenes:\n" + r.out.slice(-600));
  const total = durs.reduce((a, b) => a + b, 0); let srt: string | undefined;
  if (o.subtitles !== false && o.scenes.some((s) => s.text?.trim())) { let t = 0, k = 0; const parts: string[] = []; o.scenes.forEach((s, i) => { if (s.text?.trim()) parts.push(`${++k}\n${ts(t + 0.1)} --> ${ts(t + durs[i] - 0.15)}\n${wrap(s.text, W < H ? 26 : 40)}\n`); t += durs[i]; }); srt = path.join(folder, "subtitles.srt"); fs.writeFileSync(srt, "\uFEFF" + parts.join("\n"), "utf8"); fs.copyFileSync(srt, path.join(work, "subs.srt")); }
  const out = path.resolve(o.output || path.join(folder, "final.mp4")); const ss = o.subtitleStyle || {}; let font = ss.fontName || o.fontName || "Tahoma"; let fontsdir = "";
  if (ss.fontFile && fs.existsSync(ss.fontFile)) { fs.mkdirSync(path.join(work, "fonts"), { recursive: true }); fs.copyFileSync(ss.fontFile, path.join(work, "fonts", path.basename(ss.fontFile))); fontsdir = ":fontsdir=fonts"; font = fontFamily(ss.fontFile) || font; }
  const fsz = Math.round((Math.min(W, H) / 22) * (ss.size || 1)); const align = ss.position === "top" ? 8 : ss.position === "middle" ? 5 : 2;
  const style = `FontName=${font},FontSize=${fsz},PrimaryColour=${assColor(ss.color)},OutlineColour=${assColor(ss.outline, "000000")},BorderStyle=${ss.box ? 3 : 1},Outline=${ss.box ? 6 : 2},Shadow=0,BackColour=&H80000000&,Alignment=${align},MarginV=${Math.round(H / 14)}`;
  const sub = srt ? `subtitles=subs.srt${fontsdir}:force_style='${style}'` : "";
  const args = ["-i", "joined.mp4"]; let vmap = "0:v"; let amap = "0:a"; const fc: string[] = [];
  if (o.music && fs.existsSync(o.music)) { args.push("-stream_loop", "-1", "-i", path.resolve(o.music)); fc.push(`[1:a]volume=${o.musicVolume ?? 0.12}[m]`, "[0:a][m]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]"); amap = "[a]"; }
  if (sub) { fc.push(`[0:v]${sub}[v]`); vmap = "[v]"; }
  if (fc.length) args.push("-filter_complex", fc.join(";")); args.push("-map", vmap, "-map", amap, "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", total.toFixed(3), out);
  log("Final render"); r = await runFfmpeg(args, work, onChild); if (r.code !== 0 || !fs.existsSync(out)) throw new Error("Final render failed:\n" + r.out.slice(-900));
  try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ }
  return { file: out, seconds: Math.round(total * 10) / 10, srt };
}
