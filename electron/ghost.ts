import { execFile } from "node:child_process";
import { broadcast } from "./bus";
import { cursorShow } from "./cursorbus";

// Virtual mouse: posts input straight to a window, so the user's real pointer never moves.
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
function L($q){$c=$q;[void][G]::ScreenToClient($h,[ref]$c);[IntPtr](($c.Y -shl 16) -bor ($c.X -band 0xffff))}
function S($m,$w,$l){[void][G]::PostMessage($h,$m,[IntPtr]$w,$l)}
$a=L $p
switch($env:GKIND){
'left'{S 0x200 0 $a;S 0x201 1 $a;S 0x202 0 $a}
'double'{S 0x201 1 $a;S 0x202 0 $a;S 0x203 1 $a;S 0x202 0 $a}
'right'{S 0x204 2 $a;S 0x205 0 $a}
'drag'{S 0x201 1 $a;$e=New-Object PT;$e.X=$env:GX2;$e.Y=$env:GY2
 1..25|%{$t=New-Object PT;$t.X=$p.X+($e.X-$p.X)*$_/25;$t.Y=$p.Y+($e.Y-$p.Y)*$_/25;S 0x200 1 (L $t);Start-Sleep -m 8};S 0x202 0 (L $e)}
'type'{S 0x201 1 $a;S 0x202 0 $a;foreach($ch in $env:GTEXT.ToCharArray()){S 0x102 ([int]$ch) ([IntPtr]1)}
 if($env:GENTER -eq '1'){S 0x100 13 ([IntPtr]1);S 0x101 13 ([IntPtr]1)}}
}
"OK"`;

export interface GhostAct { kind: "left" | "double" | "right" | "drag" | "type"; x: number; y: number; x2?: number; y2?: number; text?: string; enter?: boolean; apps: string[] }
const last: Record<string, { x: number; y: number }> = {};

async function glide(who: { id: string; name: string }, x: number, y: number, click: boolean) {
  cursorShow();
  const from = last[who.id] || { x: 40, y: 40 };
  for (let i = 1; i <= 12; i++) {
    broadcast("cursor:pos", { ...who, x: from.x + ((x - from.x) * i) / 12, y: from.y + ((y - from.y) * i) / 12, click: click && i === 12 });
    await new Promise((r) => setTimeout(r, 16));
  }
  last[who.id] = { x, y };
}

/** x/y are physical pixels; scale converts them for the overlay. */
export async function ghost(who: { id: string; name: string }, a: GhostAct, scale: number): Promise<string> {
  await glide(who, a.x / scale, a.y / scale, true);
  const env = { ...process.env, GKIND: a.kind, GX: String(a.x), GY: String(a.y), GX2: String(a.x2 ?? a.x), GY2: String(a.y2 ?? a.y), GTEXT: a.text || "", GENTER: a.enter ? "1" : "", GAPP: a.apps.join("|").toLowerCase().replace(/\.exe/g, "") };
  const out = await new Promise<string>((res, rej) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", PS], { env, timeout: 20000, windowsHide: true }, (e, o) => (e ? rej(e) : res(o.trim()))));
  if (out.startsWith("WRONG|")) throw new Error(`That point belongs to "${out.split("|")[1]}", not the granted app. Put the app's window there, uncovered.`);
  if (a.kind === "drag") await glide(who, (a.x2 ?? a.x) / scale, (a.y2 ?? a.y) / scale, false);
  return "Sent with the virtual mouse. Check the live view: some apps ignore background input.";
}
