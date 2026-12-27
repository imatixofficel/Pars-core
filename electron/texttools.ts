// Tool calling for models that cannot do it natively (or that print the call as plain text), plus pure helpers.
import type { Msg, ToolCall } from "../shared/types";
import type { ToolSpec } from "./providers";

export const textToolPrompt = (specs: ToolSpec[]) => `\nTOOLS: you act on this computer by replying with ONLY this block (no other text), then waiting for the result:\n\`\`\`tool\n{"name":"TOOL","args":{}}\n\`\`\`\nAvailable (arguments ending with ? are optional):\n${specs.map((s) => { const p: any = s.parameters || {}; return `- ${s.name}(${Object.keys(p.properties || {}).map((k) => k + ((p.required || []).includes(k) ? "" : "?")).join(", ")}): ${s.description.slice(0, 120)}`; }).join("\n")}`;

/** Finds a tool call written as text. Only names that were really offered count, and only when the whole block is JSON. */
export function parseTextCall(content: string, names: Set<string>, newId: () => string): { call: ToolCall; rest: string } | undefined {
  const m = content.match(/```(?:tool|tool_call|json)\s*([\s\S]*?)```/) || content.match(/<tool_call>\s*([\s\S]*?)<\/tool_call>/) || content.match(/^\s*(\{[\s\S]*\})\s*$/);
  if (!m) return;
  try {
    const j = JSON.parse(m[1].trim()); const name = j.name || j.tool; let args = j.args ?? j.arguments ?? j.parameters ?? {};
    if (typeof args === "string") args = JSON.parse(args);
    if (names.has(name)) return { call: { id: "tx_" + newId(), name, args }, rest: content.replace(m[0], "").trim() };
  } catch { /* not a tool call */ }
}

/** Without native tools the API must not receive tool roles: rewrite them as ordinary messages. */
export const asPlainText = (h: Msg[]): Msg[] => h.map((m) => m.role === "tool" ? { ...m, role: "user", content: `[Tool result of ${m.toolName}]\n${m.content}` } as Msg
  : m.role === "assistant" && m.toolCalls?.length ? { ...m, toolCalls: undefined, content: `${m.content}\n${m.toolCalls.map((t) => "```tool\n" + JSON.stringify({ name: t.name, args: t.args }) + "\n```").join("\n")}`.trim() } : m);

export const GAVE_UP = /دسترسی ندارم|بلد نیستم|نمی[\u200c ]?تو?ا?نم|قادر (به .{0,30})?نیستم|امکان(ش)? (را )?ندارم|نمی[\u200c ]?بینم|نمی[\u200c ]?دانم.{0,20}باز|\bI (can(no|')t|am (not able|unable)|do(n't| not) have (access|the ability))/i;
export const WANTS_ACTION = /باز ?کن|بکش|نقاشی|برو |لاگین|وارد ش|کلیک|تایپ|بنویس تو|اجرا کن|\b(open|draw|go to|log ?in|click|type|launch)\b/i;

/** Picks a control by its name from the screen_elements list: exact name first, then a part of it. */
export function findControl(list: string, name: string): { x: number; y: number; name: string } | undefined {
  const norm = (s: string) => s.replace(/[\u200c&_]/g, "").trim().toLowerCase(); const want = norm(name); if (!want) return;
  const all = [...list.matchAll(/^\S+ "(.*)" \((-?\d+),(-?\d+)\)$/gm)].map((m) => ({ name: m[1], x: +m[2], y: +m[3] }));
  return all.find((c) => norm(c.name) === want) || all.find((c) => norm(c.name).includes(want));
}

// ---- drawing ----
export type Shape = { type: "line" | "polyline" | "rect" | "circle" | "ellipse"; points?: number[][]; x?: number; y?: number; w?: number; h?: number; r?: number; rx?: number; ry?: number };
/** Turns shapes (0..100 canvas units) into screen strokes inside the canvas box. */
export function strokes(shapes: Shape[], box: { x: number; y: number; w: number; h: number }): [number, number][][] {
  const n = (v: any, d = 0) => Math.max(0, Math.min(100, Number.isFinite(+v) ? +v : d));
  const P = (x: number, y: number): [number, number] => [Math.round(box.x + (n(x) / 100) * box.w), Math.round(box.y + (n(y) / 100) * box.h)];
  return shapes.slice(0, 60).map((s) => {
    if (s.type === "line" || s.type === "polyline") return (s.points || []).slice(0, 200).map((p) => P(p[0], p[1]));
    if (s.type === "rect") { const x = n(s.x), y = n(s.y), w = n(s.w, 10), h = n(s.h, 10); return [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h), P(x, y)]; }
    const m = Math.min(box.w, box.h); const cx = P(n(s.x, 50), n(s.y, 50));
    const rx = s.type === "circle" ? (n(s.r, 10) / 100) * m : (n(s.rx, 10) / 100) * box.w, ry = s.type === "circle" ? rx : (n(s.ry, 10) / 100) * box.h;
    return Array.from({ length: 49 }, (_, i): [number, number] => { const a = (i / 48) * Math.PI * 2; return [Math.round(cx[0] + rx * Math.cos(a)), Math.round(cx[1] + ry * Math.sin(a))]; });
  }).filter((p) => p.length > 1);
}

/** Largest near-white rectangle of a BGRA picture (the drawing canvas), ignoring the top toolbar area. */
export function whiteBox(px: Uint8Array, W: number, H: number) {
  const heights = new Array<number>(W).fill(0); let best = { x: 0, y: 0, w: 0, h: 0 };
  for (let y = Math.round(H * 0.12); y < H; y++) {
    for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; heights[x] = px[i] > 251 && px[i + 1] > 251 && px[i + 2] > 251 ? heights[x] + 1 : 0; }
    const st: number[] = [];
    for (let x = 0; x <= W; x++) {
      const cur = x === W ? 0 : heights[x];
      while (st.length && heights[st[st.length - 1]] >= cur) { const h = heights[st.pop()!]; const left = st.length ? st[st.length - 1] + 1 : 0; if (h * (x - left) > best.w * best.h) best = { x: left, y: y - h + 1, w: x - left, h }; }
      st.push(x);
    }
  }
  return best.w * best.h > W * H * 0.08 ? best : undefined;
}
