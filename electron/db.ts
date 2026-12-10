import Database from "better-sqlite3";
import { app } from "electron";
import path from "node:path";
import fs from "node:fs";
import { DEFAULT_SETTINGS, type Settings } from "../shared/types";

let db: Database.Database;
export const userDir = () => app.getPath("userData");
export const dir = (...p: string[]) => { const d = path.join(userDir(), ...p); fs.mkdirSync(d, { recursive: true }); return d; };

export function initDb() {
  db = new Database(path.join(userDir(), "pars-ai.db"));
  db.pragma("journal_mode = WAL");
  db.exec(`CREATE TABLE IF NOT EXISTS docs (kind TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY(kind,id));
           CREATE INDEX IF NOT EXISTS docs_kind_ts ON docs(kind, ts DESC);
           CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
}
export const put = <T extends { id: string }>(kind: string, doc: T, ts = Date.now()) => { db.prepare("INSERT OR REPLACE INTO docs(kind,id,json,ts) VALUES (?,?,?,?)").run(kind, doc.id, JSON.stringify(doc), ts); return doc; };
export const get = <T = any>(kind: string, id: string): T | undefined => { const r = db.prepare("SELECT json FROM docs WHERE kind=? AND id=?").get(kind, id) as any; return r ? JSON.parse(r.json) : undefined; };
export const list = <T = any>(kind: string, limit = 500): T[] => (db.prepare("SELECT json FROM docs WHERE kind=? ORDER BY ts DESC LIMIT ?").all(kind, limit) as any[]).map((r) => JSON.parse(r.json));
export const del = (kind: string, id: string) => db.prepare("DELETE FROM docs WHERE kind=? AND id=?").run(kind, id);
export const delKind = (kind: string) => db.prepare("DELETE FROM docs WHERE kind=?").run(kind);
export const kvGet = (k: string): string | undefined => (db.prepare("SELECT v FROM kv WHERE k=?").get(k) as any)?.v;
export const kvSet = (k: string, v: string) => db.prepare("INSERT OR REPLACE INTO kv(k,v) VALUES (?,?)").run(k, v);
export const kvDel = (k: string) => db.prepare("DELETE FROM kv WHERE k=?").run(k);
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function getSettings(): Settings {
  const s = { ...DEFAULT_SETTINGS, modelsDir: path.join(userDir(), "models") };
  const raw = kvGet("settings"); return raw ? { ...s, ...JSON.parse(raw) } : s;
}
export function setSettings(p: Partial<Settings>) { const n = { ...getSettings(), ...p }; kvSet("settings", JSON.stringify(n)); return n; }
export const closeDb = () => db?.close();
