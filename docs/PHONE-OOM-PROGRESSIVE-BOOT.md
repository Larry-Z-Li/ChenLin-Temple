# Phone OOM, home-page crashes, progressive boot

Notes for a later pass: what we think is going wrong on phones (esp. Safari), what evidence we have, and how to load the temple **progressively** so the ensō / start page don’t require the whole world in GPU memory.

Related code today: `client/src/main.ts`, `client/src/game.ts`, `client/src/config/device.ts`, `client/src/config/breadcrumb.ts`, `client/src/buildings/thangka.ts`, `client/src/buildings/statue.ts`, `/debugs` + `GET /api/debugs` (`DEBUGS_KEY`).

---

## Symptom

On production (`https://chenlin9.com`), some phones see the **home / loading** experience reload itself several times, then Safari shows:

> A problem repeatedly occurred on “https://chenlin9.com”

That dialog is Safari’s **WebContent crash-retry** message (usually memory / GPU process kill), not our update banner.

---

## Hypothesis (ranked)

### 1. Safari OOM during first boot (most likely)

**Claim:** The ensō waits on a **full** `startGame()` — every hall, gardens, outdoor props, thangka texture loads kicking off, then heavy `renderer.compile` / light–night **prewarm** (several full-scene compiles). Peak memory hits **before** the start page is usable. Safari jetsams the tab; it auto-reloads; same peak; after a few tries → the dialog.

**Why “home page” still fits:** Users describe it as the home/load experience because that’s all they’ve seen. The kill is on the **boot path that unlocks** home, not because home itself is a light page.

**Evidence in code:**

- `main.ts` awaits full `startGame` then `progress(1)` / `entry.ready()`.
- `game.ts` builds all `HALLS`, then compile/prewarm before systems settle.
- `device.ts` already treats silent in-view death as OOM (`temple.alive` → `oomSuspectedThisBoot` / tier demotion).
- Demotion alone **does not** skip the heavy boot — weak phones still build everything.

**Coded reloads are secondary:**

| Path | Behaviour | Infinite loop on intro? |
|------|-----------|-------------------------|
| Safari jetsam auto-reload | No JS involved | **Yes** (until Safari gives up) |
| `webglcontextlost` → `location.reload` | At most once / 5 min (`temple.lostAt`) | No |
| `reloadForUpdate` | After join / outdated; 20s banner | No (wrong timing for first load) |

Breadcrumb / `/api/bug` reporting is diagnostic only; it should not cause this.

### 2. Thangkas make boot heavier (aggravator, not sole cause)

**Claim:** Adding more / larger thangkas increases first-load peak **even on the home path**, because halls (and thangka `TextureLoader.load`) run inside `startGame` before the ensō finishes.

- `buildHall` → `buildThangka` starts loading webps immediately.
- Interior cull only skips **drawing**; decoded textures stay in memory once loaded.
- On-disk webp size ≪ GPU RGBA cost.

So thankas aren’t required to explain the Safari dialog, but **more thankas on the current path can make OOM more likely**.

### 3. Less likely

- Update/build-mismatch reload loops (shape/timing don’t match rapid home crash).
- Breadcrumb `sessionStorage` writes every 1–4s (negligible vs Three.js).

---

## What “ensō loads today”

Ensō progress ≈ “whole world ready enough to show start + Enter,” **not** “ridge view only.”

Roughly:

1. Locale / entry UI shell  
2. Dynamic-import `game` + **full** world build  
3. Shader compile (+ prewarms)  
4. `progress(1)` → circle closes → start page  

Statue **full** GLBs are already distance-streamed; hall **LOD** statues and thangka **images** are not deferred the same way.

---

## Suggested direction: progressive boot

**Rule:** Ensō = can show home and accept Enter — **not** every hall painting and interior in GPU memory.

### Phases

| Phase | Ready | User sees |
|-------|--------|-----------|
| **Shell** | Renderer, sky, terrain, ridge intro camera, entry UI | Ensō done → **start page** |
| **Grounds** | Paths, gates, garden shells, outdoor props | Background (still on start page) |
| **Hall shells** | Walls/roofs; no interiors / thangka images / heavy furnishings yet | Background |
| **Near detail** | After Enter or when hall near: interiors, thangka textures, statue LODs → full | Lander / play |

Compile/prewarm: shell materials first; defer the rest until after home or after land (short hitch later ≫ boot jetsam).

### Concrete follow-ups (implementation checklist)

1. **Circuit breaker** — If `oomSuspectedThisBoot` (or repeated `crashedAt` in a short window), **do not** import/start the full 3D boot; show a static recovery page (“close other tabs/apps, try again”) so Safari stops the reload loop.
2. **Split `startGame`** — `bootShell()` unlocks entry; chunk the rest with idle/yield (`queueMicrotask` / `requestIdleCallback` / awaited slices).
3. **Defer thangka images** — Hang blank/cheap panels at build; `TextureLoader` only when that hall’s interior is shown (`interiorShown` / near camera). Share one texture per file URL.
4. **OOM-aware lite boot** — On weak / post-crash: force low gfx, 1× DPR, smaller shadows, skip merge and/or skip full-scene compile+prewarm.
5. **Don’t reload on context loss during `loading` / `intro`** — Demote + toast / lite mode instead of feeding Safari’s retry count.
6. **Keep breadcrumbs** — Use `/debugs?kind=oom` (`DEBUGS_KEY`). If many die at `phase=loading` / `step=compile`, that confirms hypothesis (1).

### What not to assume

- Interior cull alone fixes memory (it doesn’t unload textures).  
- Tier demotion alone fixes boot OOM (same build stack).  
- “Home page is light” — today it isn’t; it’s the **tail of a full boot**.

---

## Telemetry already in place

- Heartbeat breadcrumb (`temple.breadcrumb` in `sessionStorage`): dense 1s for first 30s, then 4s; phase + load + compile step + graphics/pose/full-statue count.
- Next boot after silent kill: `[auto] oom-suspected` → `/api/bug` (Redis/store).
- Read UI: `/debugs` (no Three.js); API: `GET /api/debugs?kind=auto|oom|all` with `Authorization: Bearer $DEBUGS_KEY` (or `ADMIN_KEY`).

Use that data next time before guessing which phase dies.

---

## Pointers

- Boot orchestration: [ARCHITECTURE.md](./ARCHITECTURE.md) (boot sequence section).  
- Assets / models: [ASSETS.md](./ASSETS.md).  
- Phone tiers / crash mark: `client/src/config/device.ts`.  
- Statue streaming precedent: `client/src/buildings/statue.ts` (`updateStatueDetail`).  
