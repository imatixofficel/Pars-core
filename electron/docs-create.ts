import fs from "node:fs";
import path from "node:path";
import { BrowserWindow } from "electron";
import { dir } from "./db";

const FA = /[\u0600-\u06FF]/;
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\*(.+?)\*/g, "<i>$1</i>").replace(/`(.+?)`/g, "<code>$1</code>");
export function mdToHtml(md: string): string {
  const rtl = FA.test(md); let html = ""; let inList = false; let inCode = false;
  for (const line of md.split(/\r?\n/)) {
    if (line.startsWith("```")) { html += inCode ? "</pre>" : "<pre>"; inCode = !inCode; continue; }
    if (inCode) { html += esc(line) + "\n"; continue; }
    const li = line.match(/^\s*[-*]\s+(.*)/); if (li) { if (!inList) { html += "<ul>"; inList = true; } html += `<li>${inline(li[1])}</li>`; continue; } if (inList) { html += "</ul>"; inList = false; }
    const h = line.match(/^(#{1,4})\s+(.*)/); if (h) html += `<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`; else if (line.trim()) html += `<p>${inline(line)}</p>`;
  }
  if (inList) html += "</ul>";
  return `<!doctype html><html dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>body{font-family:Vazirmatn,Tahoma,Segoe UI,sans-serif;line-height:1.8;padding:8px 14px;color:#111}code,pre{background:#f3f3f6;border-radius:6px;padding:2px 6px;direction:ltr;text-align:left}pre{padding:10px;white-space:pre-wrap}h1,h2,h3{margin:.8em 0 .3em}</style></head><body>${html}</body></html>`;
}
export const outDir = () => dir("outputs");
const safeName = (n: string, ext: string) => { const b = n.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/\.[a-z0-9]{1,5}$/i, ""); return `${b || "file"}.${ext}`; };

export async function createFile(format: string, filename: string, content: string, folder = outDir()): Promise<string> {
  fs.mkdirSync(folder, { recursive: true });
  const f = format.toLowerCase(); const p = path.join(folder, safeName(filename, f === "markdown" ? "md" : f));
  switch (f) {
    case "txt": case "md": case "markdown": case "csv": case "html": case "json": fs.writeFileSync(p, content, "utf8"); return p;
    case "pdf": {
      const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
      try { await w.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(/^\s*<!doctype|^\s*<html/i.test(content) ? content : mdToHtml(content))); fs.writeFileSync(p, await w.webContents.printToPDF({ pageSize: "A4", printBackground: true })); } finally { w.destroy(); }
      return p;
    }
    case "docx": {
      const d = await import("docx"); const rtl = FA.test(content);
      const kids = content.split(/\r?\n/).map((line) => {
        const h = line.match(/^(#{1,3})\s+(.*)/); const li = line.match(/^\s*[-*]\s+(.*)/); const text = (h ? h[2] : li ? li[1] : line).replace(/\*\*/g, "");
        return new d.Paragraph({ bidirectional: rtl, heading: h ? ([d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3] as any)[h[1].length - 1] : undefined, bullet: li ? { level: 0 } : undefined, children: [new d.TextRun({ text, rightToLeft: rtl, font: rtl ? "Vazirmatn" : undefined })] });
      });
      fs.writeFileSync(p, await d.Packer.toBuffer(new d.Document({ sections: [{ children: kids }] }))); return p;
    }
    case "xlsx": {
      const ExcelJS = (await import("exceljs")).default || (await import("exceljs")); const wb = new (ExcelJS as any).Workbook();
      let sheets: { name: string; rows: any[][] }[];
      try { const j = JSON.parse(content); sheets = j.sheets || [{ name: "Sheet1", rows: j.rows || j }]; } catch { sheets = [{ name: "Sheet1", rows: content.split(/\r?\n/).map((l) => l.split(",")) }]; }
      for (const s of sheets) { const ws = wb.addWorksheet(String(s.name || "Sheet").slice(0, 31)); s.rows.forEach((r) => ws.addRow(r)); ws.getRow(1).font = { bold: true }; ws.columns.forEach((c: any) => (c.width = 20)); }
      await wb.xlsx.writeFile(p); return p;
    }
    case "pptx": {
      const PptxGenJS = (await import("pptxgenjs")).default; const pr = new (PptxGenJS as any)(); let slides: { title: string; bullets?: string[]; notes?: string }[];
      try { slides = JSON.parse(content).slides || JSON.parse(content); } catch { slides = content.split(/\n---+\n/).map((b) => { const ls = b.trim().split(/\r?\n/); return { title: ls[0].replace(/^#+\s*/, ""), bullets: ls.slice(1).map((x) => x.replace(/^\s*[-*]\s*/, "")).filter(Boolean) }; }); }
      const rtl = FA.test(content);
      for (const s of slides) { const sl = pr.addSlide(); sl.addText(s.title, { x: 0.5, y: 0.4, w: 9, h: 1, fontSize: 30, bold: true, rtlMode: rtl, align: rtl ? "right" : "left" }); if (s.bullets?.length) sl.addText(s.bullets.map((t) => ({ text: t, options: { bullet: true, breakLine: true } })), { x: 0.6, y: 1.6, w: 8.8, h: 4, fontSize: 20, rtlMode: rtl, align: rtl ? "right" : "left" }); if (s.notes) sl.addNotes(s.notes); }
      await pr.writeFile({ fileName: p }); return p;
    }
    default: throw new Error(`Unsupported format: ${format}`);
  }
}
