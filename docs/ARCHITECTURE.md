# Architecture

```
Renderer (React, sandboxed)  ──window.pars.invoke/on──►  Preload (whitelist)  ──►  Main (Electron/Node)
   zustand stores                                                                   ipc.ts → modules
```
* **One agent loop** (`chat.ts: runLoop`) serves chat, agents, teams and scheduled tasks.
* **Permissions** are checked inside each tool (`requireLevel(ctx, appId, level)`), not by the model. Denied-forever apps are *locked* and never prompt again.
* **Runs** (`control.ts`) register abort controllers + child processes → emergency stop kills everything; `checkpoint()` enforces step/time limits and pause.
* **Data**: SQLite (`docs(kind,id,json,ts)` + `kv`). Per-chat messages use kind `msg_<chatId>`.
* **Auto router**: cached model lists (refreshed on start and every 3 h) → ranked free/local candidates → fallback on 402/404/429/5xx/network errors.
