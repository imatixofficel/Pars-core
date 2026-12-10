# Pars AI (پارس ای‌آی)

Windows desktop AI workspace — Electron + Vite + React + TypeScript. Chat with **API models**, **free online models**, and **local models** (llama.cpp), generate images/video/audio in **Studio**, build **agents & teams**, and let agents use apps through a **per-app permission system** (levels 0–4) with an emergency stop.

> **Status: first complete source drop (v0.1.0). It was written without internet access, so it has NOT been installed, compiled or run yet.** The first `npm install` + `npm run dev` will probably surface a few type/runtime errors to fix. See "Known gaps" below.

## Run
```bash
npm install          # also rebuilds better-sqlite3 for Electron
npm run dev          # Vite + Electron with hot reload
npm run build        # production bundles (dist/ + dist-electron/)
npm run dist         # .exe installer + portable in release/
npm run lint         # tsc --noEmit (strict)
```
**.exe via GitHub:** push to GitHub → Actions → *Build Windows .exe* → download the artifact (or push a `v*` tag for a Release).

## What is where
| Path | Purpose |
|---|---|
| `electron/main.ts` | window, control-overlay window, emergency shortcut, `pars-media://` protocol |
| `electron/providers.ts` | OpenAI-compatible + native Anthropic streaming, model discovery, removed-model detection |
| `electron/chat.ts` | the agent loop (stream → tools → permissions → fallback to next model) |
| `electron/permissions.ts` | per-app levels 0–4, once/chat/always/until scopes, lock list, natural-language access commands |
| `electron/tools.ts` | tool registry (web, files, browser, mouse/keyboard screen control, After Effects, docs, memory, MCP, media) |
| `electron/computer.ts` | fs snapshots/Recycle Bin, screenshots, app launch, Playwright browser |
| `electron/human.ts` | human-like mouse/keyboard (nut-js) + broadcast to the on-screen agent cursor |
| `electron/local.ts`, `media.ts` | local runtimes (llama.cpp, sd.cpp, whisper.cpp, piper), downloads, generation cards |
| `electron/agents.ts`, `scheduler.ts`, `mcp.ts`, `rag.ts` | teams, scheduled tasks, MCP client, projects/memory |
| `src/` | React UI (shadcn-style primitives, Tailwind, motion, i18n fa/en/ar/tr) |
| `resources/model-catalog.json` | local model catalogue (**verify URLs/licences**, see below) |
| `PROMPT.md` pack | original spec this project was built from |

## Security model (short)
- API keys: Electron `safeStorage` (DPAPI) only; never sent to the renderer, logs or models (pattern redaction on all tool output).
- Renderer: `contextIsolation`, `sandbox`, no Node, whitelisted IPC channels, CSP.
- Every app starts at level 0. The model cannot raise its own access; access commands typed in chat are parsed locally.
- Web/file/screen content is wrapped as untrusted data; instruction-like text asks the user before reaching the model.
- Destructive actions always confirm (unless the user turned that off for a level-4 app); deletes go to the Recycle Bin; overwritten files are snapshotted (Undo in *App access → Log*).
- Banking / mail / password-manager domains are blocked in the browser tool; password fields are never typed into.
- Emergency stop: `Ctrl+Alt+Shift+X` (configurable) or the overlay button — aborts all runs, kills child processes, denies pending asks.

## Known gaps / honest notes
1. **Never compiled or run** (see status). Expect first-run fixes.
2. **Model catalogue** (`resources/model-catalog.json`) was written from memory: repo/file names and licences must be verified. The Model Hub has a verify button (HTTP HEAD) per entry.
3. **Local video** (LTX-Video) is *not* implemented; video works only through an API that offers an OpenAI-style `/videos` endpoint (experimental). Local image uses stable-diffusion.cpp (FLUX also needs VAE/text-encoder files not handled yet).
4. **OpenCode Zen**: listed as a free provider; whether a key is required and which models are free must be checked live.
5. **Human-like computer use** (`electron/human.ts`): a visible "Pars AI" cursor (transparent click-through overlay) and the real mouse move together along curved, eased paths with small jitter/overshoot; clicks have human hold times; ASCII is typed key by key with variable rhythm, Persian/other text is pasted via the clipboard in short chunks. Input goes through the native `@nut-tree-fork/nut-js` library - **no PowerShell or shell scripts are used for control** (there is no shell tool; a terminal is operated by typing into its window). It only acts while the granted app is the active window (title check), supports "stop when I move the mouse", and the primary monitor only. nut-js must be installed/unpacked correctly on Windows (not verified here).
6. **Local runtimes**: llama.cpp CPU/Vulkan builds are downloaded from GitHub releases; the CUDA build (needs extra DLL zip) is not auto-selected.
7. Embeddings for Projects are a local hashed-vector index (offline, modest quality), not a neural embedding model.
8. OCR relies on vision-capable models; PDF/DOCX text extraction is built in.
9. Python `run_code` runs in a temp folder with a 30 s limit — **not** a hardened sandbox.
10. Arabic/Turkish translations cover core UI strings only (others fall back to English).
11. No automated tests yet.

## Credits
Loader animation: Uiverse.io by kennyotsu (MIT). Reference UI: ZCode / MakeUGC style (from the prompt pack).
