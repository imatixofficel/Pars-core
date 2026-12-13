import { create } from "zustand";
import type { Settings, Hardware, ModelInfo } from "../../shared/types";
import { DEFAULT_SETTINGS } from "../../shared/types";
import { ipc, on } from "@/lib/ipc";
import i18n, { dirOf } from "@/i18n";

export type Page = "chat" | "models" | "studio" | "agents" | "projects" | "access" | "tools" | "settings" | "docs" | "files" | "mymodel" | "voice" | "animation" | "classnotes";
interface App {
  ready: boolean; settings: Settings; hardware?: Hardware; recommended: string[]; version: string;
  page: Page; sidebarCollapsed: boolean; paletteOpen: boolean; artifact: { code: string; lang: string } | null;
  models: ModelInfo[]; localRunning: boolean; localModelId?: string; selectedModel: string;
  init: () => Promise<void>; go: (p: Page) => void; patch: (p: Partial<Settings>) => Promise<void>; refreshModels: () => Promise<void>;
  setPalette: (v: boolean) => void; setArtifact: (a: App["artifact"]) => void; toggleSidebar: () => void; selectModel: (id: string) => void;
}
export const applyLang = (l: string) => { document.documentElement.lang = l; document.documentElement.dir = dirOf(l); i18n.changeLanguage(l); };
export const applyTheme = (t: string) => document.documentElement.classList.toggle("dark", t === "dark");

export const useApp = create<App>((set, get) => ({
  ready: false, settings: DEFAULT_SETTINGS, recommended: [], version: "", page: "chat", sidebarCollapsed: false, paletteOpen: false, artifact: null, models: [], localRunning: false, selectedModel: "auto",
  init: async () => {
    const r = await ipc("system:init"); applyLang(r.settings.lang); applyTheme(r.settings.theme);
    set({ settings: r.settings, hardware: r.hardware, recommended: r.recommended, version: r.version, selectedModel: r.settings.defaultModelId || "auto" });
    on("settings:changed", (s) => set({ settings: s })); on("local:state", (s) => { set({ localRunning: s.running, localModelId: s.modelId }); void get().refreshModels(); });
    void get().refreshModels(); const ls = await ipc("local:state"); set({ localRunning: ls.running, localModelId: ls.modelId });
  },
  go: (page) => set({ page }),
  patch: async (p) => { const s = await ipc("settings:set", p); set({ settings: s }); if (p.lang) applyLang(p.lang); if (p.theme) applyTheme(p.theme); },
  refreshModels: async () => set({ models: await ipc("models:cached") }),
  setPalette: (paletteOpen) => set({ paletteOpen }), setArtifact: (artifact) => set({ artifact }), toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  selectModel: (selectedModel) => set({ selectedModel }),
}));
