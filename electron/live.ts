import { execFile } from "node:child_process";
import { desktopCapturer } from "electron";
import * as C from "./computer";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const peek = async () => (await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 320, height: 180 } }))[0].thumbnail.toBitmap();

/** Watches the screen until it stops changing (max 4s), then returns one sharp frame. */
export async function settledFrame(signal?: AbortSignal) {
  await sleep(150);
  let prev = await peek();
  for (const end = Date.now() + 4000; Date.now() < end && !signal?.aborted; ) {
    await sleep(200);
    const next = await peek();
    if (next.equals(prev)) break;
    prev = next;
  }
  return C.screenshot();
}

const PS = `
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms
Add-Type 'using System;using System.Runtime.InteropServices;public class W{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();}'
[void][W]::SetProcessDPIAware()
$root=[System.Windows.Automation.AutomationElement]::FromHandle([W]::GetForegroundWindow())
$all=$root.FindAll('Descendants',[System.Windows.Automation.Condition]::TrueCondition)
"SCREEN|$([System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Width)"
$n=0
foreach($e in $all){$c=$e.Current;$r=$c.BoundingRectangle
if($c.Name -and -not $c.IsOffscreen -and $r.Width -gt 0){"$($c.ControlType.ProgrammaticName.Split('.')[1])|$($c.Name -replace '[\\r\\n|]',' ')|$([int]($r.X+$r.Width/2))|$([int]($r.Y+$r.Height/2))";if(++$n -ge 120){break}}}`;

/** Named controls of the active window, with centres in screenshot coordinates. */
export function elements(shotWidth: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", PS], { timeout: 15000, windowsHide: true, maxBuffer: 1 << 20 }, (err, out) => {
      if (err) return reject(new Error("Could not read the window's controls; use screen_screenshot."));
      const [head, ...rows] = out.trim().split(/\r?\n/);
      const k = shotWidth / Number(head.split("|")[1]);
      resolve(rows.map((l) => { const [t, name, x, y] = l.split("|"); return `${t} "${name.slice(0, 60)}" (${Math.round(+x * k)},${Math.round(+y * k)})`; }).join("\n") || "No named controls; use the screenshot.");
    });
  });
}
