import { safeStorage } from "electron";
import { kvGet, kvSet, kvDel } from "./db";
// API keys are only ever stored encrypted with Electron safeStorage (Windows DPAPI / Credential Manager backed). Never plain text.
export function saveKey(providerId: string, key: string) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure storage is not available on this system; refusing to store the key in plain text.");
  kvSet("key:" + providerId, safeStorage.encryptString(key).toString("base64"));
}
export function loadKey(providerId: string): string | undefined {
  const v = kvGet("key:" + providerId); if (!v) return undefined;
  try { return safeStorage.decryptString(Buffer.from(v, "base64")); } catch { return undefined; }
}
export const hasKey = (providerId: string) => !!kvGet("key:" + providerId);
export const removeKey = (providerId: string) => kvDel("key:" + providerId);
// Redact anything that looks like a credential before text is sent to a model or written to the log.
const PATTERNS = [/sk-[A-Za-z0-9_\-]{16,}/g, /gsk_[A-Za-z0-9]{16,}/g, /AIza[0-9A-Za-z_\-]{30,}/g, /ghp_[A-Za-z0-9]{30,}/g, /hf_[A-Za-z0-9]{20,}/g, /Bearer\s+[A-Za-z0-9._\-]{20,}/g, /(password|passwd|pwd|secret|token|api[_-]?key)\s*[:=]\s*\S+/gi];
export const redact = (t: string) => PATTERNS.reduce((s, r) => s.replace(r, "[REDACTED]"), t);
