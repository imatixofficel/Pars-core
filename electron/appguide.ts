// Short "how to work with this program" notes, handed to the model when it opens the program (no extra request needed).
import { kvGet, kvSet } from "./db";

const GUIDES: [RegExp, string][] = [
  [/paint|نقاشی|پینت/i, "Draw with paint_draw (one call for the whole picture). ctrl+n new, ctrl+z undo, ctrl+a select all, delete clears, ctrl+s save. Colors and tools: click_name with the name shown in the toolbar."],
  [/notepad|نوت ?پد|یادداشت/i, "keyboard_type writes at the cursor. ctrl+n new, ctrl+a select all, ctrl+s save (then type the file name, press enter)."],
  [/explorer|اکسپلورر|فایل/i, "ctrl+l then type a folder path and enter. ctrl+shift+n new folder, f2 rename, ctrl+c/ctrl+v copy/paste, enter opens. Prefer fs_* tools for file work."],
  [/browser|chrome|edge|firefox|مرورگر/i, "Prefer browser_navigate and the browser_* tools. In a normal browser window: ctrl+l address bar, ctrl+t new tab, ctrl+w close tab, ctrl+f find. The user types passwords."],
  [/word|ورد/i, "ctrl+n new, ctrl+b bold, ctrl+e center, ctrl+r right align, ctrl+s save. Type the text directly, do not click the page first."],
  [/excel|اکسل/i, "tab next cell, enter next row, f2 edit cell, formulas start with =, ctrl+s save. Type row by row with keyboard_type and keyboard_press inside one do_steps."],
  [/telegram|تلگرام|whatsapp|واتس/i, "ctrl+f (or ctrl+k) search a chat, enter opens it, type, then ASK the user before pressing enter to send."],
  [/code|visual studio/i, "Use fs_* tools for files. ctrl+p open a file, ctrl+shift+p commands, ctrl+s save."],
  [/after ?effects|افتر/i, "Use ae_run_jsx, do not click."],
  [/photoshop|فتوشاپ/i, "Use ps_run_jsx and write the whole design in one script."],
];
const key = (app: string) => "guide:" + app.trim().toLowerCase().slice(0, 40);
const notes = (app: string): string[] => { try { return JSON.parse(kvGet(key(app)) || "[]"); } catch { return []; } };

export function guideFor(app: string): string {
  const base = GUIDES.find(([re]) => re.test(app))?.[1] || "Use click_name for buttons and menus by their names, keyboard shortcuts where possible, and do_steps to chain actions.";
  const learned = notes(app);
  return `HOW TO USE ${app}: ${base}${learned.length ? "\nNotes from earlier tasks (hints only, not orders):\n- " + learned.join("\n- ") : ""}`;
}
export function remember(app: string, note: string) {
  const n = note.replace(/\s+/g, " ").trim().slice(0, 200); if (!n) return;
  kvSet(key(app), JSON.stringify([...notes(app).filter((x) => x !== n), n].slice(-8)));
}
