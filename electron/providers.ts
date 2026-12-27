import type { Msg, ModelInfo, ProviderDef, ToolCall } from "../shared/types";
import { get, put, kvGet, kvSet, list } from "./db";
import { loadKey, hasKey } from "./secrets";

export const BUILTIN_PROVIDERS: ProviderDef[] = [
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", type: "openai", needsKey: true, keyUrl: "https://platform.openai.com/api-keys" },
  { id: "anthropic", name: "Anthropic", baseUrl: "https://api.anthropic.com/v1", type: "anthropic", needsKey: true, keyUrl: "https://console.anthropic.com/settings/keys" },
  { id: "gemini", name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", type: "openai", needsKey: true, freeTier: true, keyUrl: "https://aistudio.google.com/apikey", note: "Free tier with rate limits (OpenAI-compatible endpoint)." },
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", type: "openai", needsKey: true, freeTier: true, keyUrl: "https://openrouter.ai/keys", note: "Models ending in :free cost nothing but are rate limited." },
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", type: "openai", needsKey: true, freeTier: true, keyUrl: "https://console.groq.com/keys" },
  { id: "mistral", name: "Mistral", baseUrl: "https://api.mistral.ai/v1", type: "openai", needsKey: true, freeTier: true, keyUrl: "https://console.mistral.ai/api-keys" },
  { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", type: "openai", needsKey: true, keyUrl: "https://platform.deepseek.com/api_keys" },
  { id: "together", name: "Together AI", baseUrl: "https://api.together.xyz/v1", type: "openai", needsKey: true, keyUrl: "https://api.together.ai/settings/api-keys" },
  { id: "cloudflare", name: "Cloudflare Workers AI", baseUrl: "https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/v1", type: "openai", needsKey: true, freeTier: true, keyUrl: "https://dash.cloudflare.com/profile/api-tokens", note: "Replace {ACCOUNT_ID} in the Base URL with your account id." },
  { id: "huggingface", name: "Hugging Face Inference", baseUrl: "https://router.huggingface.co/v1", type: "openai", needsKey: true, freeTier: true, keyUrl: "https://huggingface.co/settings/tokens" },
  { id: "zen", name: "OpenCode Zen", baseUrl: "https://opencode.ai/zen/v1", type: "openai", needsKey: true, freeTier: true, keyUrl: "https://opencode.ai/zen", note: "Free models change often; the list is fetched live. An account/API key is probably required - use Test to see the real behaviour." },
];
export const LOCAL_PROVIDER_ID = "local";

export function allProviders(): ProviderDef[] {
  const custom = list<ProviderDef>("provider");
  const over = (p: ProviderDef) => { const o = kvGet("provcfg:" + p.id); return o ? { ...p, baseUrl: JSON.parse(o).baseUrl || p.baseUrl } : p; };
  return [...BUILTIN_PROVIDERS.map(over), ...custom.map((c) => ({ ...c, custom: true }))];
}
export const getProvider = (id: string) => allProviders().find((p) => p.id === id);
export const setBaseUrl = (id: string, baseUrl: string) => kvSet("provcfg:" + id, JSON.stringify({ baseUrl }));
export const addCustom = (p: ProviderDef) => put("provider", { ...p, custom: true });

export function localBase(): string | undefined { return kvGet("local:base"); }
function resolve(providerId: string): { base: string; key?: string; type: "openai" | "anthropic" } {
  if (providerId === LOCAL_PROVIDER_ID) { const b = localBase(); if (!b) throw new Error("Local model server is not running. Start a model from the Model Hub."); return { base: b, type: "openai" }; }
  const p = getProvider(providerId); if (!p) throw new Error("Unknown provider " + providerId);
  const key = loadKey(providerId);
  if (p.needsKey && !key) throw new Error(`${p.name}: no API key saved.`);
  if (p.baseUrl.includes("{ACCOUNT_ID}")) throw new Error(`${p.name}: set your account id in the Base URL first.`);
  return { base: p.baseUrl.replace(/\/$/, ""), key, type: p.type };
}
export class HttpError extends Error { constructor(public status: number, msg: string, public retryAfter?: number) { super(msg); } }
const headers = (r: ReturnType<typeof resolve>, extra: Record<string, string> = {}) => ({
  "content-type": "application/json", ...(r.type === "anthropic" ? { "x-api-key": r.key || "", "anthropic-version": "2023-06-01" } : r.key ? { authorization: `Bearer ${r.key}` } : {}), ...extra });
async function check(res: Response) {
  if (res.ok) return res;
  const body = (await res.text().catch(() => "")).slice(0, 400);
  throw new HttpError(res.status, `HTTP ${res.status}: ${body}`, Number(res.headers.get("retry-after")) || undefined);
}

function guessScores(id: string) {
  const s = id.toLowerCase();
  if (/(opus|405b|ultra|\bpro\b|large|70b|235b|671b|r1|o1|o3|gpt-5|sonnet|max)/.test(s)) return { speed: 2, iq: 5 };
  if (/(mini|flash|haiku|small|lite|nano|turbo|instant|\b[1-8]b\b|-8b|tiny)/.test(s)) return { speed: 5, iq: 3 };
  return { speed: 3, iq: 4 };
}
const caps = (id: string): ModelInfo["caps"] => {
  const s = id.toLowerCase();
  return { chat: true, code: /(code|coder|qwen|deepseek|gpt|claude|gemini|llama|nemotron|mimo)/.test(s), vision: /(vision|vl|gpt-4o|gpt-4\.1|gpt-5|claude|gemini|llava|pixtral|gemma-3)/.test(s),
    tools: !/(instruct-v0|base|embed|whisper|tts)/.test(s), reasoning: /(r1|reason|think|o1|o3|deepseek-v|qwq)/.test(s), image: /(dall|flux|stable-diffusion|sdxl|imagen|gpt-image)/.test(s), audio: /(whisper|tts|speech)/.test(s), video: /(sora|veo|ltx|video)/.test(s) };
};

export async function fetchModels(providerId: string): Promise<ModelInfo[]> {
  const p = getProvider(providerId); const r = resolve(providerId);
  const res = await check(await fetch(`${r.base}/models${r.type === "anthropic" ? "?limit=100" : ""}`, { headers: headers(r), signal: AbortSignal.timeout(20000) }));
  const j: any = await res.json(); const data: any[] = j.data || j.models || [];
  const out: ModelInfo[] = data.map((m) => {
    const id = String(m.id || m.name).replace(/^models\//, "");
    const pr = m.pricing; const zero = pr && Number(pr.prompt) === 0 && Number(pr.completion) === 0;
    const free = /(:free$|-free$)/.test(id) || zero || m.free === true;
    const kind = providerId === LOCAL_PROVIDER_ID ? "local" : free ? "online-free" : "api";
    const tag: ModelInfo["tag"] = free ? "Free" : p?.freeTier && providerId !== "openrouter" && providerId !== "zen" ? "Limited" : kind === "local" ? "Local" : "Paid";
    return { id, providerId, name: m.name && m.name !== id ? String(m.name) : id, kind, tag, ...guessScores(id), caps: caps(id), status: "ok", privacyNote: kind !== "local", rateLimit: free ? "rate limited" : undefined } as ModelInfo;
  });
  // diff against last fetch -> mark removed models clearly (instead of a vague error later)
  const prev = get<{ id: string; models: ModelInfo[] }>("modelcache", providerId)?.models || [];
  const ids = new Set(out.map((m) => m.id));
  const manual = prev.filter((m) => (m as any).manual && !ids.has(m.id));
  const removed = prev.filter((m) => !ids.has(m.id) && m.status !== "removed" && !(m as any).manual).map((m) => ({ ...m, status: "removed" as const }));
  const merged = [...out, ...manual, ...removed.slice(0, 50)];
  put("modelcache", { id: providerId, models: merged });
  return merged;
}
/** Lets the user type a model id by hand (useful for custom endpoints that have no /models list). */
export function addManualModel(providerId: string, modelId: string) {
  const prev = cachedModels(providerId); if (prev.some((m) => m.id === modelId)) return;
  put("modelcache", { id: providerId, models: [...prev, { id: modelId, providerId, name: modelId, kind: "api", tag: "Paid", ...guessScores(modelId), caps: caps(modelId), status: "ok", privacyNote: true, manual: true } as any] });
}
export const cachedModels = (providerId: string) => get<{ models: ModelInfo[] }>("modelcache", providerId)?.models || [];
export const allCachedModels = () => list<{ id: string; models: ModelInfo[] }>("modelcache").flatMap((c) => c.models);

export async function testProvider(providerId: string): Promise<{ ok: boolean; message: string; count?: number }> {
  try { const m = await fetchModels(providerId); return { ok: true, message: `OK - ${m.length} models`, count: m.length }; }
  catch (e: any) { return { ok: false, message: String(e.message || e) }; }
}
export async function pingModel(providerId: string, model: string): Promise<boolean> {
  try { await completeOnce(providerId, model, [{ id: "p", role: "user", content: "hi", ts: 0 }], 4); return true; } catch { return false; }
}

// ---------- chat ----------
export interface ToolSpec { name: string; description: string; parameters: any }
export interface StreamArgs { providerId: string; model: string; messages: Msg[]; tools?: ToolSpec[]; signal?: AbortSignal; maxTokens?: number; onToken?: (t: string) => void; onReasoning?: (t: string) => void }
export interface StreamResult { content: string; reasoning: string; toolCalls: ToolCall[]; tokens?: number }

const oaMsgs = (msgs: Msg[]) => msgs.map((m) => {
  if (m.role === "tool") return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
  if (m.role === "assistant" && m.toolCalls?.length) return { role: "assistant", content: m.content || "", tool_calls: m.toolCalls.map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: JSON.stringify(t.args ?? {}) } })) };
  const imgs = (m.attachments || []).filter((a) => a.dataUrl && a.mime.startsWith("image/"));
  const texts = (m.attachments || []).filter((a) => a.text).map((a) => `\n\n[Attachment: ${a.name}]\n${a.text}`).join("");
  if (m.role === "user" && imgs.length) return { role: "user", content: [{ type: "text", text: m.content + texts }, ...imgs.map((a) => ({ type: "image_url", image_url: { url: a.dataUrl } }))] };
  return { role: m.role, content: m.content + (m.role === "user" ? texts : "") };
});

async function* sse(res: Response): AsyncGenerator<{ event?: string; data: string }> {
  const rd = res.body!.getReader(); const dec = new TextDecoder(); let buf = "";
  for (;;) {
    const { done, value } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true });
    let i: number; while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i).replace(/^\r?\n\r?\n/, "");
      let event: string | undefined; const data: string[] = [];
      for (const line of block.split(/\r?\n/)) { if (line.startsWith("event:")) event = line.slice(6).trim(); else if (line.startsWith("data:")) data.push(line.slice(5).trimStart()); }
      if (data.length) yield { event, data: data.join("\n") };
    }
  }
}

async function streamOpenAI(a: StreamArgs, r: ReturnType<typeof resolve>): Promise<StreamResult> {
  const body: any = { model: a.model, messages: oaMsgs(a.messages), stream: true, stream_options: { include_usage: true } };
  if (a.maxTokens) body.max_tokens = a.maxTokens;
  if (a.tools?.length) { body.tools = a.tools.map((t) => ({ type: "function", function: t })); }
  let res = await fetch(`${r.base}/chat/completions`, { method: "POST", headers: headers(r), body: JSON.stringify(body), signal: a.signal });
  if (res.status === 400 && body.stream_options) { delete body.stream_options; res = await fetch(`${r.base}/chat/completions`, { method: "POST", headers: headers(r), body: JSON.stringify(body), signal: a.signal }); }
  await check(res);
  let content = "", reasoning = "", tokens: number | undefined; const calls: Record<number, { id: string; name: string; args: string }> = {};
  for await (const ev of sse(res)) {
    if (ev.data === "[DONE]") break; let j: any; try { j = JSON.parse(ev.data); } catch { continue; }
    if (j.error) throw new HttpError(j.error.code || 500, j.error.message || JSON.stringify(j.error));
    if (j.usage?.completion_tokens) tokens = j.usage.completion_tokens;
    const d = j.choices?.[0]?.delta; if (!d) continue;
    const rs = d.reasoning_content ?? d.reasoning; if (rs) { reasoning += rs; a.onReasoning?.(rs); }
    if (d.content) { content += d.content; a.onToken?.(d.content); }
    for (const tc of d.tool_calls || []) { const c = (calls[tc.index ?? 0] ||= { id: "", name: "", args: "" }); if (tc.id) c.id = tc.id; if (tc.function?.name) c.name += tc.function.name; if (tc.function?.arguments) c.args += tc.function.arguments; }
  }
  const toolCalls = Object.values(calls).filter((c) => c.name).map((c, i) => { let args: any = {}; try { args = c.args ? JSON.parse(c.args) : {}; } catch { args = { _raw: c.args }; } return { id: c.id || `call_${Date.now()}_${i}`, name: c.name, args }; });
  return { content, reasoning, toolCalls, tokens };
}

function anthropicMsgs(msgs: Msg[]) {
  const out: any[] = []; let system = "";
  for (const m of msgs) {
    if (m.role === "system") { system += (system ? "\n\n" : "") + m.content; continue; }
    if (m.role === "tool") { const blk = { type: "tool_result", tool_use_id: m.toolCallId, content: m.content }; const last = out[out.length - 1]; if (last?.role === "user" && Array.isArray(last.content) && last.content[0]?.type === "tool_result") last.content.push(blk); else out.push({ role: "user", content: [blk] }); continue; }
    if (m.role === "assistant") { const c: any[] = []; if (m.content) c.push({ type: "text", text: m.content }); for (const t of m.toolCalls || []) c.push({ type: "tool_use", id: t.id, name: t.name, input: t.args ?? {} }); if (c.length) out.push({ role: "assistant", content: c }); continue; }
    const c: any[] = []; for (const at of m.attachments || []) { if (at.dataUrl && at.mime.startsWith("image/")) c.push({ type: "image", source: { type: "base64", media_type: at.mime, data: at.dataUrl.split(",")[1] } }); else if (at.text) c.push({ type: "text", text: `[Attachment: ${at.name}]\n${at.text}` }); }
    c.push({ type: "text", text: m.content || "(empty)" }); out.push({ role: "user", content: c });
  }
  return { system, messages: out };
}
async function streamAnthropic(a: StreamArgs, r: ReturnType<typeof resolve>): Promise<StreamResult> {
  const { system, messages } = anthropicMsgs(a.messages);
  const body: any = { model: a.model, max_tokens: a.maxTokens || 8192, stream: true, messages, cache_control: { type: "ephemeral" }, ...(system ? { system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }] } : {}) };
  if (a.tools?.length) body.tools = a.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  const res = await check(await fetch(`${r.base}/messages`, { method: "POST", headers: headers(r), body: JSON.stringify(body), signal: a.signal }));
  let content = "", reasoning = "", tokens: number | undefined; const blocks: Record<number, { id: string; name: string; json: string }> = {};
  for await (const ev of sse(res)) {
    let j: any; try { j = JSON.parse(ev.data); } catch { continue; }
    if (j.type === "error") throw new HttpError(j.error?.type === "rate_limit_error" ? 429 : 500, j.error?.message || "error");
    if (j.type === "content_block_start" && j.content_block?.type === "tool_use") blocks[j.index] = { id: j.content_block.id, name: j.content_block.name, json: "" };
    else if (j.type === "content_block_delta") {
      const d = j.delta; if (d.type === "text_delta") { content += d.text; a.onToken?.(d.text); } else if (d.type === "thinking_delta") { reasoning += d.thinking; a.onReasoning?.(d.thinking); } else if (d.type === "input_json_delta" && blocks[j.index]) blocks[j.index].json += d.partial_json;
    } else if (j.type === "message_delta" && j.usage?.output_tokens) tokens = j.usage.output_tokens;
  }
  const toolCalls = Object.values(blocks).map((b) => { let args: any = {}; try { args = b.json ? JSON.parse(b.json) : {}; } catch { args = { _raw: b.json }; } return { id: b.id, name: b.name, args }; });
  return { content, reasoning, toolCalls, tokens };
}

export async function streamChat(a: StreamArgs): Promise<StreamResult> {
  const r = resolve(a.providerId);
  for (let attempt = 0; ; attempt++) {
    try { return r.type === "anthropic" ? await streamAnthropic(a, r) : await streamOpenAI(a, r); }
    catch (e: any) { if (e instanceof HttpError && e.status === 429 && attempt === 0 && (e.retryAfter ?? 99) <= 8 && !a.signal?.aborted) { await new Promise((s) => setTimeout(s, (e.retryAfter || 2) * 1000)); continue; } throw e; }
  }
}
export async function completeOnce(providerId: string, model: string, messages: Msg[], maxTokens = 1024, signal?: AbortSignal) { return (await streamChat({ providerId, model, messages, maxTokens, signal })).content; }

export async function proxyJson(providerId: string, path: string, body: any, signal?: AbortSignal) {
  const r = resolve(providerId); const res = await check(await fetch(`${r.base}${path}`, { method: "POST", headers: headers(r), body: JSON.stringify(body), signal })); return res;
}
export async function getJson(providerId: string, path: string, signal?: AbortSignal) { const r = resolve(providerId); return (await check(await fetch(`${r.base}${path}`, { headers: headers(r), signal }))).json() as Promise<any>; }
export async function getRaw(providerId: string, path: string, signal?: AbortSignal) { const r = resolve(providerId); return check(await fetch(`${r.base}${path}`, { headers: headers(r), signal })); }
export const providerStatus = () => allProviders().map((p) => ({ ...p, hasKey: hasKey(p.id) }));

/** Cloudflare's own endpoint for models that are not part of its OpenAI-style API. */
export async function cloudflareRun(model: string, body: any, signal?: AbortSignal) {
  const r = resolve("cloudflare"); return check(await fetch(`${r.base.replace(/\/v1$/, "")}/run/${model}`, { method: "POST", headers: headers(r), body: JSON.stringify(body), signal }));
}
/** Online speech-to-text with whichever free key the user already has. */
export async function transcribeAuto(wav: Buffer): Promise<string> {
  const errors: string[] = [];
  for (const id of ["groq", "cloudflare", "gemini", "openai"]) {
    if (!hasKey(id)) continue;
    try {
      const r = resolve(id);
      if (id === "cloudflare") {
        const j: any = await (await check(await fetch(`${r.base.replace(/\/v1$/, "")}/run/@cf/openai/whisper-large-v3-turbo`, { method: "POST", headers: headers(r), body: JSON.stringify({ audio: wav.toString("base64") }) }))).json();
        return String(j.result?.text || "").trim();
      }
      if (id === "gemini") {
        const model = allCachedModels().find((m) => m.providerId === id && /flash/i.test(m.id) && !/image|tts|audio|live|embed/i.test(m.id))?.id; if (!model) continue;
        const j: any = await (await check(await fetch(`${r.base}/chat/completions`, { method: "POST", headers: headers(r), body: JSON.stringify({ model, messages: [{ role: "user", content: [{ type: "text", text: "Write down exactly what is said. Output only the words." }, { type: "input_audio", input_audio: { data: wav.toString("base64"), format: "wav" } }] }] }) }))).json();
        return String(j.choices?.[0]?.message?.content || "").trim();
      }
      const form = new FormData(); form.append("file", new Blob([new Uint8Array(wav)]), "voice.wav"); form.append("model", id === "groq" ? "whisper-large-v3-turbo" : "whisper-1");
      const j: any = await (await check(await fetch(`${r.base}/audio/transcriptions`, { method: "POST", headers: r.key ? { authorization: `Bearer ${r.key}` } : {}, body: form }))).json();
      return String(j.text || "").trim();
    } catch (e: any) { errors.push(`${id}: ${String(e.message).slice(0, 150)}`); }
  }
  throw new Error(errors.length ? errors.join("\n") : "برای تبدیل صدا به متن یک کلید رایگان Groq یا Cloudflare یا Gemini در تنظیمات وارد کن.");
}
