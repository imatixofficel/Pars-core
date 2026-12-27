import { execFile } from "node:child_process";
import * as H from "./human";
import type { Run } from "./control";
import { cursorShow } from "./cursorbus";

// The agents' own mouse: a drawn cursor per agent; this script only checks which program is under a point.
const PS = `
Add-Type @'
using System;using System.Text;using System.Runtime.InteropServices;
public struct PT{public int X,Y;}
public class G{
[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")]public static extern IntPtr WindowFromPoint(PT p);
[DllImport("user32.dll")]public static extern bool ScreenToClient(IntPtr h,ref PT p);
[DllImport("user32.dll")]public static extern int GetWindowThreadProcessId(IntPtr h,out int id);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);}
'@
[void][G]::SetProcessDPIAware()
$p=New-Object PT;$p.X=$env:GX;$p.Y=$env:GY
$h=[G]::WindowFromPoint($p);$id=0;[void][G]::GetWindowThreadProcessId($h,[ref]$id)
$proc=(Get-Process -Id $id).ProcessName.ToLower()
if(-not ($env:GAPP.Split('|') | ?{$_ -and ($_.Contains($proc) -or $proc.Contains($_))})){"WRONG|$proc";exit}
"OK"`;

export interface GhostAct { kind: "left" | "double" | "right" | "drag" | "type"; x: number; y: number; x2?: number; y2?: number; text?: string; enter?: boolean; apps: string[] }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The process that owns the window at a point must be the granted app (checked before every action). */
async function owner(x: number, y: number, apps: string[]) {
  const env = { ...process.env, GX: String(Math.round(x)), GY: String(Math.round(y)), GAPP: apps.join("|").toLowerCase().replace(/\.exe/g, "") };
  const out = await new Promise<string>((res, rej) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", PS], { env, timeout: 20000, windowsHide: true }, (e, o) => (e ? rej(e) : res(o.trim()))));
  if (out !== "OK") throw new Error(`That point belongs to "${out.split("|")[1] || "another window"}", not the granted app. Put the app's window there, uncovered.`);
}

/** x/y are physical pixels. Uses the same borrowed-pointer input as the main assistant, so it works in every program. */
export async function ghost(who: { id: string; name: string }, a: GhostAct, run: Run, stillActive: () => Promise<void>): Promise<string> {
  cursorShow(); await sleep(60);
  await owner(a.x, a.y, a.apps);
  if (a.kind === "drag") await owner(a.x2 ?? a.x, a.y2 ?? a.y, a.apps);
  H.setActor(who);
  if (a.kind === "drag") await H.drag(a.x, a.y, a.x2 ?? a.x, a.y2 ?? a.y, run);
  else {
    await H.moveTo(a.x, a.y, run); H.setActor(who); await H.click(a.kind === "type" ? "left" : a.kind, run);
    if (a.kind === "type") { await stillActive(); await H.typeText(a.text || "", run); if (a.enter) await H.pressCombo("enter", run); }
  }
  return "Done with your own cursor.";
}
