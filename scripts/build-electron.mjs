// Bundles electron/main.ts + preload.ts to CommonJS (native / optional deps stay external).
import { build, context } from "esbuild";
const watch = process.argv.includes("--watch");
const opts = {
  entryPoints: { main: "electron/main.ts", preload: "electron/preload.ts" },
  outdir: "dist-electron", outExtension: { ".js": ".cjs" },
  bundle: true, platform: "node", format: "cjs", target: "node20", sourcemap: true,
  external: ["electron", "better-sqlite3", "playwright-core", "pdf-parse", "exceljs", "docx", "pptxgenjs", "@modelcontextprotocol/sdk", "electron-updater", "@nut-tree-fork/nut-js", "adm-zip", "ffmpeg-static"],
  logLevel: "info",
};
if (watch) { const c = await context(opts); await c.watch(); } else { await build(opts); }
