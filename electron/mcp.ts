import { put, list, del, uid } from "./db";
import type { ToolSpec } from "./providers";

export interface McpServer { id: string; name: string; command: string; args: string[]; env?: Record<string, string>; enabled: boolean }
export const listMcp = () => list<McpServer>("mcp");
export const saveMcp = (s: Partial<McpServer>) => put("mcp", { id: s.id || uid(), name: s.name || "server", command: s.command || "", args: s.args || [], env: s.env, enabled: s.enabled ?? true } as McpServer);
export const deleteMcp = async (id: string) => { await disconnect(id); del("mcp", id); };

const clients = new Map<string, { client: any; tools: any[] }>();
async function connect(s: McpServer) {
  if (clients.has(s.id)) return clients.get(s.id)!;
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const transport = new StdioClientTransport({ command: s.command, args: s.args, env: { ...(process.env as any), ...(s.env || {}) } });
  const client = new Client({ name: "pars-ai", version: "0.1.0" }, { capabilities: {} }); await client.connect(transport);
  const tools = (await client.listTools()).tools; const e = { client, tools }; clients.set(s.id, e); return e;
}
export async function disconnect(id: string) { const c = clients.get(id); if (c) { try { await c.client.close(); } catch {} clients.delete(id); } }
export async function mcpTools(): Promise<{ spec: ToolSpec; server: McpServer; tool: string }[]> {
  const out: { spec: ToolSpec; server: McpServer; tool: string }[] = [];
  for (const s of listMcp().filter((x) => x.enabled)) { try { const { tools } = await connect(s); for (const t of tools) out.push({ server: s, tool: t.name, spec: { name: `mcp_${s.name.replace(/\W+/g, "_")}_${t.name}`.slice(0, 64), description: `[MCP:${s.name}] ${t.description || t.name}`, parameters: t.inputSchema || { type: "object", properties: {} } } }); } catch { /* server unavailable */ } }
  return out;
}
export async function callMcp(server: McpServer, tool: string, args: any): Promise<string> {
  const { client } = await connect(server); const r: any = await client.callTool({ name: tool, arguments: args });
  return (r.content || []).map((c: any) => (c.type === "text" ? c.text : `[${c.type}]`)).join("\n").slice(0, 20000);
}
export async function testMcp(id: string) { const s = listMcp().find((x) => x.id === id)!; await disconnect(id); const { tools } = await connect(s); return tools.map((t) => t.name); }
