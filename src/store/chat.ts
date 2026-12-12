import { create } from "zustand";
import type { Chat, Msg, ChatEvent, AskRequest, GenCardState, Attachment } from "../../shared/types";
import { ipc, on } from "@/lib/ipc";

interface ToolState { status: "running" | "done" | "error" | "blocked"; result?: string }
interface S {
  chats: Chat[]; activeId: string | null; messages: Record<string, Msg[]>; streaming: Record<string, boolean>; tools: Record<string, ToolState>; asks: AskRequest[]; studioCards: GenCardState[]; toolGroups: Record<string, boolean>;
  load: () => Promise<void>; open: (id: string | null) => Promise<void>; newChat: (o?: Partial<Chat>) => Promise<string>; send: (text: string, o?: { attachments?: Attachment[]; modelId?: string; agentId?: string; voice?: boolean }) => Promise<void>;
  stop: () => void; answer: (a: any) => void; apply: (e: ChatEvent) => void; reload: (id: string) => Promise<void>; setGroup: (g: string, v: boolean) => void;
}
const upd = (m: Record<string, Msg[]>, chatId: string, msgId: string, f: (x: Msg) => Msg) => ({ ...m, [chatId]: (m[chatId] || []).map((x) => (x.id === msgId ? f(x) : x)) });

export const useChat = create<S>((set, get) => ({
  chats: [], activeId: null, messages: {}, streaming: {}, tools: {}, asks: [], studioCards: [], toolGroups: {},
  load: async () => { set({ chats: (await ipc("chat:list")).filter((c: Chat) => !c.id.startsWith("studio")) }); },
  reload: async (id) => { const m = await ipc("chat:messages", id); set((s) => ({ messages: { ...s.messages, [id]: m } })); },
  open: async (id) => { set({ activeId: id }); if (id) await get().reload(id); },
  newChat: async (o) => { const c = await ipc("chat:create", { title: "گفتگوی جدید", ...o }); set((s) => ({ chats: [c, ...s.chats] })); await get().open(c.id); return c.id; },
  send: async (text, o = {}) => {
    let id = get().activeId; if (!id) id = await get().newChat({ modelId: o.modelId, agentId: o.agentId });
    const um: Msg = { id: "tmp" + Date.now(), role: "user", content: text, attachments: o.attachments, ts: Date.now() };
    set((s) => ({ messages: { ...s.messages, [id!]: [...(s.messages[id!] || []), um] }, streaming: { ...s.streaming, [id!]: true } }));
    await ipc("chat:send", { chatId: id, text, attachments: o.attachments, modelId: o.modelId, agentId: o.agentId, voice: o.voice, groups: get().toolGroups });
  },
  stop: () => { const id = get().activeId; if (id) void ipc("chat:stop", id); },
  answer: (a) => { void ipc("chat:answer", a); set((s) => ({ asks: s.asks.filter((x) => x.id !== a.id) })); },
  setGroup: (g, v) => set((s) => ({ toolGroups: { ...s.toolGroups, [g]: v } })),
  apply: (e) => {
    const id = e.chatId;
    if (e.type === "ask") return set((s) => ({ asks: [...s.asks, e.req] }));
    if (id === "studio" || id === "team-ui") { if (e.type === "gen") set((s) => ({ studioCards: [e.gen, ...s.studioCards.filter((c) => c.id !== e.gen.id)] })); return; }
    switch (e.type) {
      case "start": set((s) => ({ streaming: { ...s.streaming, [id]: true }, messages: { ...s.messages, [id]: [...(s.messages[id] || []), { id: e.msgId, role: "assistant", content: "", ts: Date.now() }] } })); break;
      case "token": set((s) => ({ messages: upd(s.messages, id, e.msgId, (m) => ({ ...m, content: m.content + e.text })) })); break;
      case "reasoning": set((s) => ({ messages: upd(s.messages, id, e.msgId, (m) => ({ ...m, reasoning: (m.reasoning || "") + e.text })) })); break;
      case "tool": set((s) => ({ tools: { ...s.tools, [e.call.id]: { status: e.status, result: e.result } }, messages: upd(s.messages, id, e.msgId, (m) => ({ ...m, toolCalls: (m.toolCalls || []).some((c) => c.id === e.call.id) ? m.toolCalls : [...(m.toolCalls || []), e.call] })) })); break;
      case "gen": set((s) => { const has = (s.messages[id] || []).some((m) => m.id === e.msgId); const msgs = has ? s.messages[id] : [...(s.messages[id] || []), { id: e.msgId, role: "assistant" as const, content: "", ts: Date.now() }]; return { messages: upd({ ...s.messages, [id]: msgs }, id, e.msgId, (m) => ({ ...m, gens: [...(m.gens || []).filter((g) => g.id !== e.gen.id), e.gen] })) }; }); break;
      case "msg": set((s) => ({ messages: { ...s.messages, [id]: [...(s.messages[id] || []).filter((m) => m.id !== e.msg.id), e.msg] } })); break;
      case "done": case "error": {
        set((s) => ({ streaming: { ...s.streaming, [id]: false } }));
        void ipc("chat:messages", id).then((m) => set((s) => ({ messages: { ...s.messages, [id]: m } }))); void get().load(); break; }
    }
  },
}));
export const initChatEvents = () => on("chat:event", (e) => useChat.getState().apply(e));
