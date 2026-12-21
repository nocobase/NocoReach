---
name: Local pnpm dev can proxy to another app's backend
description: On a machine running several dev servers, a pnpm dev restart can lose its backend port and keep forwarding the public port to another application
type: project
modified: 2026-12-17
---

Start local verification with `NOCOBASE_STRICT_STARTUP=true APP_SERVER_PORT=<free port> pnpm dev`, and confirm the served module is this checkout's (`curl <origin>/main/client/<file>` contains the edit) before trusting a browser result.

**Why:** without strict startup, `pnpm dev` puts a connection proxy on `APP_SERVER_PORT` and picks a backend port from 14000 upward. When a configuration or lockfile change restarted the server, the backend hit `EADDRINUSE` and the proxy kept forwarding to another task's backend, which served that task's Vite and database: the browser showed old code, and sign-in and writes went to the other application.

**How to apply:** use strict startup and a dedicated `DB_FILENAME`/`APP_STORAGE_DIR` under the task's temporary directory; after any restart, check `dev.log` for `EADDRINUSE`.
