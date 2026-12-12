# Main page load under 10 seconds

## Executive summary

Make [the start page](https://www.chenlin9.com/) interactive in **2–4 seconds** on a cold load, with **under 10 seconds** required. Show a still of the temple so visitors can type, choose a robe and server, and submit a destination while the 3D world loads.

Prioritize reducing shader compilation and synchronous world construction before tuning downloads. Shader warm-up was the longest stage in **21 of 37** foreground reports and world setup in **12 of 37**. Build and warm only the intro first, prepare the selected landing area next, and load distant scenery and optional models in the background.

Related: [#20 — Progressive world boot](https://github.com/Larry-Z-Li/ChenLin-Temple/issues/20), [Phone OOM and progressive boot](./PHONE-OOM-PROGRESSIVE-BOOT.md).

## Targets and measurement

These are proposed cold-load targets, not measured results. Track each milestone from navigation start unless noted.

| Milestone | Target | What counts |
|---|---|---|
| Start page visible | <3 s | Entry panel over a poster or fallback background; no opaque loader |
| Start page interactive | Aim for 2–4 s; <5 s preferred, **<10 s required** | Input responds and one Enter or hall request is accepted and acknowledged |
| Live intro | <10 s | First usable 3D view replaces the poster, not merely a canvas allocation |
| Flight and landing | Measure separately | Click to flight, click to player control, and time until the destination altar is visible |

Record successful starts as well as errors, including aborted visits and time spent hidden. Report p75 and p95 by device and cold/warm cache. A faster menu is not a win if a long freeze simply moves to the first click.

## What production shows

`client/src/main.ts` mounts `showEntry()` before importing the game, but the loader covers it. `entry.ready()` waits for `startGame()` to build the valley, wait for boot assets, warm shaders and return, then for `whenShown()` to settle or time out. The first 3D draw is recorded **before** the menu is uncovered.

Production `/api/debugs` snapshot, 10–12 Dec 2026 UTC: 464 automatic reports, 78 with boot timings on build `7b890fd`. Of those, 37 were normal navigations with a recorded first draw and no recorded time hidden. `game.ts` writes four rounded elapsed times in `ctx.gfx` via `bootNote()`; `config/diag.ts` records the first draw in `ctx.load`.

| Stage | Median | Longest stage in reports |
|---|---:|---:|
| Navigation to `startGame()` | 2 s | 4/37 |
| World setup, including manifest requests and mesh merging | 5 s | 12/37 |
| Remaining `bootLoads()` wait, including model parsing and textures | 2 s | 0/37 |
| Shader warm-up, including scheduling and driver waits | **16 s** | **21/37** |

Median first draw: **33 s**. Stage medians do not add up to the median total. These are diagnostic reports, not a random sample of cold visits or distinct visitors. Grouping identical device class, rounded stage times and first draw leaves 27 combinations; shader warm-up is still longest in 15. Four of nine suspected memory failures across builds occurred during loading; none of the nine was tagged `7b890fd`.

**Correction:** The earlier estimate that network waits accounted for 60–70% of load time was unsupported. Downloads overlap world construction and other requests. The Sydney HAR captures from 12 Dec cannot isolate the time spent waiting on the network:

- HAR 1 was truncated; the first visit's last recorded model finished at ~41 s. HAR 2 starts during asset loading, without navigation metadata. Its last model finished ~19.6 s after the first captured site request. Neither measures when Enter actually worked.
- HAR 2 recorded 35 GLB requests (~56 MiB). `bell.glb` (10.8–15.0 s) ran inside `stupa-stele.glb` (5.2–15.2 s). Both could overlap world construction. All 35 returned `DYNAMIC`, including `acala-halo.glb` (~0.47 s), so that header alone does not explain the difference.
- The remaining asset wait excludes downloads completed during construction. The shader timer is not pure GPU execution time either. Prioritize a smaller first scene and fewer shaders while also deferring optional downloads.

## Follow-up — Verify mainland China load times after deployment

**Open question:** Are mainland China (`CN`) starts slower on comparable devices? If so, is the extra time in asset delivery, world setup or shader warm-up? The 10–12 Dec snapshot had no country data. WeChat, Simplified Chinese and `ctx.gfx` geometry counts are not location evidence.

- [ ] **Verify country reporting first.** After deploying the server change in `b47b91a`, record the rollout time in UTC. Submit a test report from a known mainland connection and one from outside mainland China. Check `/debugs` with the read key (`kind=all` for manual tests). Expect `ctx.country` to match each connection's IP country, e.g. `CN` and `AU`. If missing, verify that Cloudflare sends `CF-IPCountry` and Render forwards it to `/api/bug`. Missing country means unknown, not non-China.
- [ ] **Compare like for like.** Read `/api/debugs?kind=auto&limit=500` before the rolling buffer fills. Count post-rollout reports by `CN`, other known countries and unknown. On the same client build, compare foreground navigations with first draws by device class and browser (especially WeChat). Record sample sizes, median and p75 for `ctx.load` first draw and the four `ctx.gfx` stages. Count suspected OOMs and missing first draws separately. If `CN` samples are sparse, leave the question open.
- [ ] **Check the cause.** If `CN` starts are slower, capture matched cold loads from both regions. Measure when the form accepts input against the **<10 s** target, separately from first draw. Compare `ctx.cdn` with actual asset waits before testing regional servers or CDN changes. The probes do not block entry, and a long shader stage alone is not evidence of a network problem.

HUD and boot-failure reports include `ctx.cdn` (`config/cdnProbe.ts`). The client fetches `brand/seal.svg` (~1.1 KB) from the CDN and origin in parallel (`cache: no-store`, independent 10 s timeouts). This compares latency, not sustained download speed. Each result appears as soon as it finishes; `pending` means the report was sent first. Probe `ttfb` measures elapsed time until JavaScript receives the headers, so main-thread stalls can inflate it. `boot` lists the two slowest completed CDN resources through entry readiness or boot failure, excluding the diagnostic fetches.

`cf=` is `?` until R2 CORS exposes `cf-cache-status` (`node scripts/upload-assets.mjs --cors`). Optional: Cloudflare Transform Rule on `assets.chenlin9.com` adding `Timing-Allow-Origin: *` for detailed Resource Timing TTFB.

**Record findings here:** UTC window, server revision, client build, country coverage, group sizes, timings, limitations and next action. Pending deployment and verification.

## P0 — Static homepage

1. Capture the current ridge view without UI. Export desktop and portrait mobile WebP stills (Lanczos, quality 75, stripped metadata, no upscaling; maximum 4096 and 1536 px respectively). Refresh them when the intro framing changes.
2. In `client/index.html`, prioritize only the matching poster over the current sky and flag preloads. Match its CDN URL to the rendered image. Keep system fonts and a plain background as fallbacks; **do not wait for fonts, poster decoding or WebGL**.
3. In `main.ts` and `ui/entry.ts`, uncover the form as soon as handlers are attached. Check the initial bundle for unnecessary Three.js dependencies. Start world preparation after the UI paints, yielding frequently enough for typing and clicks to remain responsive.
4. Let visitors choose a robe immediately. Retain the color and apply it when the monk exists. Move server status and selection out of `startGame()` so an early choice is not lost while `game` is null. Preserve sign-in and the independent 佛家奇門 link.

### Early Enter and resume

- Check for an update resume before accepting a new destination. A resume prepares the saved location instead of flying to the gate.
- On Enter or a hall click, unlock audio in the gesture and save the name, color, server and destination once. Acknowledge immediately and prevent duplicate submissions. Do not remove the panel on today's fixed one-second timer if the scene is not ready.
- Keep the poster or live intro visible with progress until the selected route has terrain, collision, camera blockers, controls and a safe landing surface. Recheck server capacity; allow a new selection if full. On a failed import or lost graphics context, show recovery options instead of a blank canvas.
- Launch the flight once the route is safe. Optional deity meshes, accessories and distant scenery never block flight or landing.

## P0 — Reduce shader compilation

Shader warm-up alone took **16 s at the median** and was the longest stage in **21 of 37 reports**. That exceeds the entire 10-second live intro target. The timer includes scheduling and driver waits, so measure both warm-up and first draw after narrowing the scene.

Split `startGame()` into an intro scene and later world batches. Start with renderer, sky, terrain, ridge path, pacing monk, foreground stupas, gate/plaza and enough distant silhouettes to match the still. Use one renderer and crossfade only after the live view has drawn. Release the poster once the transition completes.

`core/warmShaders.ts` walks hidden objects too. Pass an explicit set of intro objects to warm-up and draw the same set initially; setting `visible = false` alone does not limit compilation. Keep the small batches and yields. Warm the selected landing area next, before it appears, then other areas and lighting variants as needed. Avoid a full-scene compile during the first flight.

## P1 — Progressive world construction

Prioritize the chosen route and hall exterior, nearby paths and vegetation, then distant stupas, caves and interior detail. Keep thangka images proximity-loaded. Yield between batches and split individual expensive builders if they still block input.

`game.ts` currently performs scene-wide merging, shadow setup, layer assignment and distance registration once. Process **only new roots** for each batch, warm their materials, then re-arm `GradualReveal` before showing them. Avoid duplicate registration of previously merged meshes. Preserve collision geometry, seats, camera blockers and interaction data before an area is reachable. Keep statue anchors available to the cached prostration lookup even when their meshes have not arrived.

## P1 — Defer GLBs

### Prioritize deity GLBs by destination

**No GLB is required to use the form.** Once the form responds and the first view's essential assets have priority, use spare capacity to fetch lightweight level-of-detail (LOD) models. Default Enter lands at `SPAWN` just outside the mountain gate, not inside a hall. The first deity hall straight ahead across the plaza is 寶光明殿 (`baosheng`). Keep that landing point unchanged.

| Homepage choice | Hall to prioritize | Center model first | Other altar models next |
|---|---|---|---|
| Default Enter → 山門 / plaza | 寶光明殿 `baosheng` | `ratnasambhava.lod.glb` | `marici.lod.glb`, `acala.lod.glb` |
| 生門殿 | `caishen` | `sanmendaikoku.lod.glb` | `jambhala.lod.glb`, `vaisravana.lod.glb` |
| 休門殿 | `yangsheng` | `cundi.lod.glb` | `ragaraja.lod.glb`, `kurukulla.lod.glb` |
| 開門殿 | `guanyin` | `cintamanicakra.lod.glb` | `chenrezig.lod.glb`, `thousand-armed.lod.glb` |
| 景門殿 | `wenshu` | `manjushri.lod.glb` | Single figure |

Use the shortcut IDs in `ui/entry.ts`, `SPAWN`, `TRAVEL_SPOTS` and `HALLS[].deities` in `config/layout.ts`, and `client/public/assets/models/index.json` as the source of truth. The table documents the current mapping, not a second hard-coded manifest. For example, `qianshou` resolves to `thousand-armed.glb`.

### Scheduling rules

1. **No selection yet:** prefetch the default hall's center LOD first, then one center LOD per shortcut in menu order. Use idle capacity for side figures, default hall first. On constrained phones or data-saving connections, skip speculative requests if needed. Do not enqueue all 13 models as mandatory boot work.
2. **Selection made:** immediately promote the chosen hall's center and side LODs ahead of any unstarted speculation, even if the choice arrives before `startGame()` returns. For normal Enter, promote `baosheng`. Pause unrelated prefetch during flight. Use the landing view rather than the ridge camera or halls flown over. Aim to show the selected altar by touchdown, but keep the hall usable if its GLBs are late.
3. **After landing:** prioritize visible doorways and the nearest halls. Use the existing ~85 m light-model trigger as a fallback, not a reason to fetch every nearby hall at once. Upgrade to full models for the active view only after its LODs, keeping device limits and distance-based eviction. Apply the same destination override to fast travel and resume.

### Queue and memory constraints

- `buildings/statue.ts` currently requests every desktop LOD immediately. Keep statue slots and altar anchors, but schedule the meshes separately on both desktop and phones. `updateStatueDetail()` also runs during the intro and can request full models independently; enforce the priority policy there too.
- `core/loadQueue.ts` is FIFO. Give queued work a destination priority and deduplicate by resolved asset URL, including in-flight loads. Separate optional work from `bootLoads()` at **both** `queueLoad()` and `core/modelLoader.ts`. Removing a wait alone still spends bandwidth, decode time and memory.
- Bound concurrent downloads, parsing and GPU uploads. Prefer prefetching bytes to decoding every unchosen hall. Keep phone model variants, fallback URLs and low-memory limits. A missing LOD must not trigger a speculative full-size download.

### Large props and accessories last

- **Default hall:** `acala-halo.glb` (~8 MB) and `boar.glb` are accessories. Decouple `addHalo()` and `addAtFeet()` from first LOD arrival so prefetching the default altar does not pull them in.
- **Bell:** retain the procedural bell and interaction. Defer `bell.glb` (~4 MB) and the independent Marici request in `activities/bodhiBell.ts`; reuse the same Marici asset as 寶光明殿.
- **Stupa court and falls garden:** defer `stupa-stele.glb` (~7 MB in the capture) and `garden-rocks.glb` (~1.6 MB) until their areas are relevant. Keep collisions and lightweight placeholders consistent. These builders use direct model loads, so changing the statue queue alone is insufficient.

## P2 — WebP for every shipped PNG and JPEG

Convert the PNG and JPEG files the game still downloads to WebP so the same pictures transfer smaller. This does not move the shader or world-setup stages; do it alongside the poster, and do not let it delay the intro split. `index.html` currently preloads three of them at high priority: `sky/milkyway-eso.jpg` (~2.7 MB, desktop), `sky/milkyway-eso.2k.jpg` (~0.7 MB, phones), and `flags/lungta.jpg` (~0.3 MB, everyone).

Use the same encode as the poster: Lanczos, quality 75, stripped metadata, no upscaling, maximum 4096 px (1536 px for a `-mobile` variant when one is used). WebP keeps alpha, so the moon, Four Symbols, wheel mantra, and stupa emblem stay transparent. Normal and roughness maps are data, not photos: encode those lossless, or raise the quality, and compare the surface before replacing them. The Milky Way KTX2 path stays; only the JPEG preload and soft fallback change format.

Update every URL with the file (`index.html`, `milkyWay.ts`, `prayerFlags.ts`, `flagRing.ts`, `cliffTemple.ts`, `lecterns.ts`, `skyChart.ts`, `sky.ts`, `greatWheelModel.ts`, `prayerWheels.ts`, `stupas.ts`, `surfaces.ts`). Delete the old PNG or JPEG once nothing references it, including unused sources already beside a WebP (`plaques/kalachakra-symbol.jpg`, `ceilings/kalachakra-mandala-original.jpg`), so the CDN does not keep serving both. Leave PWA and apple-touch icons as PNG, and leave `texture-mocks/` and `mocks/ui-bg.jpg` (dev pages only; mocks are not uploaded).

## Build and verification order

1. Add timing marks and baseline the current menu, first draw, flight and landing on desktop, mobile Safari and WeChat.
2. Ship the poster and responsive form with pending-entry handling. Test delayed fonts, missing poster, delayed game import, repeated clicks, server full, sign-in, resume and WebGL failure.
3. Split the intro scene and shader work. Verify the poster never fades to an empty canvas, and compilation does not freeze the first flight.
4. Test default Enter and each of the four shortcuts, both immediately and after idling. Confirm the selected hall jumps the queue, shared assets load once, and stalled optional GLBs do not delay entry.
5. Enable incremental world batches. Check walking, seating, prostration, fast travel, memory pressure and context loss. Compare all milestones against baseline before considering CDN tuning.
6. Convert shipped PNG and JPEG images to WebP and drop the old files. Check the sky preload, prayer-flag print, wall and floor surfaces, moon, Four Symbols, and any picture with transparency. Confirm normal maps still read correctly.
