---
name: launch-local
description: >-
  Start the Chenlin Academy / temple local dev instance (client + realtime
  server). Use when the user asks to launch, run, start, or open a local
  instance, local server, npm run dev, localhost, or play the temple locally.
---

# Launch local temple

## Goal

Bring up the local stack and tell the user the URL.

## Steps

1. **Check terminals** — if `npm run dev` (or client/server `dev`) is already running for this repo, do not start a second copy; reuse it and report the URL.
2. **Install if needed** — from the repo root, if `node_modules` is missing: `npm install` (Node ≥ 20).
3. **Start** — from the repo root, run in the background:
   ```bash
   npm run dev
   ```
   That starts both workspaces via concurrently: Vite client **:5173** and WebSocket server **:8787**.
4. **Wait for ready** — client is up when Vite prints its local URL; server when it logs `Temple server listening`.
5. **Report** — open/use **http://localhost:5173**. Note: without the server the client still runs offline; with both, multiplayer works (two tabs).

## Ports

| Process | Default |
|---------|---------|
| Client (Vite) | http://localhost:5173 |
| Server (WS + API) | http://localhost:8787 (`PORT` overrides) |

Vite proxies `/ws` and `/api` to the server.

## Optional

- **Production-style local:** `npm run build && npm start` → everything on http://localhost:8787
- **Tour (needs Chrome + `npm run dev`):** `npm run tour` → screenshots + `tour-out/report.md`

## Do not

- Kill an existing healthy `npm run dev` unless the user asks to restart
- Commit, push, or deploy as part of launching
