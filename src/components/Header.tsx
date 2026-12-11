import { Search, Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useApp } from "@/store/app";
import LanguageMenu from "./LanguageMenu";

export default function Header() {
  const { t } = useTranslation(); const { settings, patch, setPalette } = useApp();
  return (
    <header className="flex h-11 shrink-0 items-center justify-between border-b border-line bg-panel px-3" dir="ltr">
      <div className="flex items-center gap-2 text-sm font-semibold tracking-wide"><img src="./logo-white.png" className="hidden h-6 w-6 dark:block" /><img src="./logo-dark.png" className="h-6 w-6 dark:hidden" />PARS ai</div>
      <div className="flex items-center gap-1 pe-10">
        <button onClick={() => setPalette(true)} className="flex h-8 items-center gap-2 rounded-lg border border-line bg-card px-3 text-xs text-muted hover:text-fg"><Search size={14} />{t("search")}<kbd className="ms-3 rounded bg-fg/10 px-1">Ctrl K</kbd></button>
        <button onClick={() => patch({ theme: settings.theme === "dark" ? "light" : "dark" })} className="btn-ghost h-8 w-8 !p-0">{settings.theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}</button>
      </div>
      <LanguageMenu />
    </header>
  );
}
