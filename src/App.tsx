import { useEffect, useState } from "react";
import { useApp } from "@/store/app";
import { useChat, initChatEvents } from "@/store/chat";
import { ipc } from "@/lib/ipc";
import Header from "@/components/Header";
import Sidebar from "@/components/Sidebar";
import ChatView from "@/components/ChatView";
import AskHost from "@/components/AskCard";
import CommandPalette from "@/components/CommandPalette";
import ControlOverlay from "@/components/ControlOverlay";
import AgentCursor from "@/components/AgentCursor";
import VoiceBar from "@/components/VoiceBar";
import FirstRun from "@/components/FirstRun";
import Models from "@/pages/Models"; import Studio from "@/pages/Studio"; import MyModel from "@/pages/MyModel"; import VoiceChat from "@/pages/VoiceChat"; import Animation from "@/pages/Animation"; import ClassNotes from "@/pages/ClassNotes"; import Agents from "@/pages/Agents"; import Projects from "@/pages/Projects"; import AppAccess from "@/pages/AppAccess"; import Tools from "@/pages/Tools"; import Settings from "@/pages/Settings"; import Docs from "@/pages/Docs"; import Files from "@/pages/Files";

export default function App() {
  if (location.hash === "#overlay") return <ControlOverlay />;
  if (location.hash === "#voicebar") return <VoiceBar />;
  if (location.hash === "#cursor") return <AgentCursor />;
  const { ready, page, settings, init, patch } = useApp(); const [boot, setBoot] = useState(false);
  useEffect(() => { void init().then(() => { useApp.setState({ ready: true }); initChatEvents(); }); }, []);
  if (!ready) return <div className="h-full bg-[#0c0c10]" />;
  if (!settings.firstRunDone && !boot) return <FirstRun onDone={() => { setBoot(true); void patch({ firstRunDone: true }); }} />;
  const Page = { chat: ChatView, models: Models, studio: Studio, mymodel: MyModel, voice: VoiceChat, animation: Animation, classnotes: ClassNotes, agents: Agents, projects: Projects, access: AppAccess, tools: Tools, settings: Settings, docs: Docs, files: Files }[page];
  return (
    <div className="flex h-full flex-col">
      <Header />
      <div id="app-root" className="flex min-h-0 flex-1"><Sidebar /><main className="flex min-w-0 flex-1 flex-col"><Page /></main></div>
      <AskHost /><CommandPalette />
    </div>);
}
