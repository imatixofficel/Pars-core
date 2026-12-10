import fs from "node:fs";
import path from "node:path";
import { put, list, del, uid, getSettings, dir } from "./db";

// ---- offline "embeddings": hashed uni+bigram vectors (no network, no model download). Good enough for local project search.
const DIM = 512;
const tok = (s: string) => s.toLowerCase().normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
function embed(text: string): Float32Array {
  const v = new Float32Array(DIM); const t = tok(text);
  const h = (s: string) => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
  t.forEach((w, i) => { v[h(w) % DIM] += 1; if (i) v[h(t[i - 1] + " " + w) % DIM] += 0.7; });
  let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; for (let i = 0; i < DIM; i++) v[i] /= n; return v;
}
const b64 = (f: Float32Array) => Buffer.from(f.buffer).toString("base64");
const unb64 = (s: string) => { const b = Buffer.from(s, "base64"); return new Float32Array(b.buffer, b.byteOffset, DIM); };
const chunks = (text: string, size = 900, overlap = 120) => { const out: string[] = []; for (let i = 0; i < text.length; i += size - overlap) out.push(text.slice(i, i + size)); return out; };

export interface Project { id: string; name: string; instructions: string; docs: { id: string; name: string; chars: number }[] }
export const listProjects = () => list<Project>("project");
export const saveProject = (p: Partial<Project> & { id?: string }) => put("project", { id: p.id || uid(), name: p.name || "Project", instructions: p.instructions || "", docs: p.docs || [] } as Project);
export function deleteProject(id: string) { del("project", id); for (const c of list<any>("chunk", 100000)) if (c.projectId === id) del("chunk", c.id); }

export async function extractText(file: string): Promise<string> {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".pdf") { const pdf = (await import("pdf-parse")).default; return (await pdf(fs.readFileSync(file))).text; }
  if (ext === ".docx") { const AdmZip = (await import("adm-zip")).default; const xml = new AdmZip(file).readAsText("word/document.xml"); return xml.replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"); }
  return fs.readFileSync(file, "utf8");
}
export async function addDocument(projectId: string, file: string) {
  const p = listProjects().find((x) => x.id === projectId); if (!p) throw new Error("project not found");
  const text = await extractText(file); const docId = uid(); const name = path.basename(file);
  chunks(text).forEach((c, i) => put("chunk", { id: `${docId}:${i}`, projectId, docId, docName: name, text: c, vec: b64(embed(c)) }));
  p.docs.push({ id: docId, name, chars: text.length }); put("project", p); return p;
}
export function removeDocument(projectId: string, docId: string) { for (const c of list<any>("chunk", 100000)) if (c.docId === docId) del("chunk", c.id); const p = listProjects().find((x) => x.id === projectId)!; p.docs = p.docs.filter((d) => d.id !== docId); put("project", p); return p; }
export function search(projectId: string, q: string, k = 5) {
  const qv = embed(q); const scored = list<any>("chunk", 100000).filter((c) => c.projectId === projectId).map((c) => { const v = unb64(c.vec); let s = 0; for (let i = 0; i < DIM; i++) s += v[i] * qv[i]; return { s, c }; });
  return scored.sort((a, b) => b.s - a.s).slice(0, k).filter((x) => x.s > 0.05).map((x) => ({ doc: x.c.docName, text: x.c.text, score: +x.s.toFixed(3) }));
}

// ---- long-term memory (visible/editable/disable-able in the UI) ----
export interface Memory { id: string; text: string; ts: number }
export const listMemory = () => list<Memory>("memory");
export const addMemory = (text: string) => put("memory", { id: uid(), text: text.slice(0, 500), ts: Date.now() });
export const removeMemory = (id: string) => del("memory", id);
export const clearMemory = () => listMemory().forEach((m) => del("memory", m.id));
export const memoryPrompt = () => { if (!getSettings().memoryEnabled) return ""; const m = listMemory().slice(0, 40); return m.length ? "\n\nLong-term memory about the user (user-editable):\n" + m.map((x) => `- ${x.text}`).join("\n") : ""; };
void dir;
