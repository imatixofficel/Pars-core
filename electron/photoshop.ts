import { execFile } from "node:child_process";

/** Runs an ExtendScript inside Photoshop (COM, Windows) and returns the last value or the error. */
export function photoshopJsx(code: string): Promise<string> {
  const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference='Stop'; try { $app = New-Object -ComObject Photoshop.Application; "OK: " + $app.DoJavaScript($env:PSJSX) } catch { "FAILED: " + $_.Exception.Message }`;
  return new Promise((resolve) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { env: { ...process.env, PSJSX: code }, timeout: 120000, windowsHide: true, maxBuffer: 1 << 20 },
    (e, out) => resolve(out.trim() || "FAILED: " + (e?.message || "no answer from Photoshop"))));
}
