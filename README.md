# 辰霖學院 · Chenlin Academy

A browser-based 3D temple where people can practise together online: walk the grounds, kneel on a cushion in silence, count prayer beads, read sutras, listen to chants, turn prayer wheels, offer incense, fruit, flowers and water, hang wishes and prayer flags, and do prostrations.

**Visit: [www.chenlin9.com](https://www.chenlin9.com)** (hosted on Render, see `render.yaml`; also at https://nine-palace-temple.onrender.com).

Statues, the bell and most surfaces are real models and photo textures; a few deities still wait for their models and show a name plate on the altar meanwhile (see [docs/ASSETS.md](docs/ASSETS.md)).

## Run it

```bash
npm install
npm run dev          # client http://localhost:5173 + realtime server :8787
```

Open the URL in two browser windows to see multiplayer. If the server isn't running, the client runs in offline mode.

Production: `npm run build && npm start` serves everything from http://localhost:8787 (set `PORT` to change it).

**Check everything at once:** with `npm run dev` running, `npm run tour` plays through the temple in a headless Chrome at desktop and iPhone-portrait size (start page, landing, every fast-travel stop, inside a hall, kneeling, the lantern list, the bell, the map, night) and writes screenshots plus `tour-out/report.md` (draw calls per stop, any errors). `npm run tour phone` does one size. It needs Chrome installed (or `CHROME_PATH`).

## Controls

| | |
|---|---|
| WASD / arrows | walk (Shift = faster) |
| drag / scroll | look around / zoom |
| E | kneel on a cushion · sit on a bench · pick fruit · take / light / offer incense · offer fruit · tap repeatedly beside a prayer wheel to spin it faster |
| 1 / 2 / 3 | on a cushion: prayer beads · sutras · three prostrations. On a bench: 1 beads · 2 sutras |
| B | bow with palms together (合掌) |
| C | chants (listen anywhere, even while walking) |
| ← → | move prayer beads one bead |
| Esc | leave the current activity / stand up |
| M | map (drawn south-up) |
| Phone / tablet | joystick to walk · drag to look · pinch to zoom · tap the prompt to interact |

## Layout

All buildings and statues face south; players spawn in the south. The map is drawn south-up, so east appears on the left.

```
                       S  (arrival, gate, map board)
                 PLAZA 廣場 (lantern canopy) · lamp hall 千燈殿
          靈骨塔 ·        寶光明殿 (摩利支天)          · 文昌塔
   spring 龍泉   地藏殿      景門文殊殿     虛空藏苑
 W               藏密殿     ┌ 萬佛塔 ┐     東密殿      僧舍 | orchard 果園 + flower garden 花園  E
   release pond 放生池 (water tables 取水)
                 開門觀音殿   休門準提殿   生門財神殿
   abbot 住持 · 如意塔      成就度母殿            · 多寶塔
                         dragon pool 泰山龍池
                     cherry grove 櫻花樹林 + wish lanterns
                       N
```

Everything is data-driven from [client/src/config/layout.ts](client/src/config/layout.ts), modelled on the client's site plan: the Ten Thousand Buddha Stupa in a walled court (prayer wheels inside its walls) ringed by eight halls on the eight gates, each with its own deities (see `HALLS`). The previous single-hall build lives on the `single-hall-layout` branch.

## Project structure

```
shared/protocol.ts      wire protocol (client ⇄ server)
server/src/index.ts     WebSocket server: presence, positions, cushion & wheel ownership
client/src/
  config/               layout, deities, theme, user settings
  i18n/                 t() + locales/en.ts (add languages here)
  world/                terrain, sky, vegetation, pond, waterfall
  buildings/            halls, cushions, offering tables, statue slots, thangka mounts, prayer wheels
  player/               avatar (posable), local player, camera
  activities/           seat session, prayer beads, sutra reader, chant panel
  audio/                ambient playlist, chant player, synthesized bead/bell sounds
  net/                  client connection, remote players
  ui/                   HUD, entry screen, minimap
client/public/assets/   your content (sutras, chants, ambient, thangkas, models)
```

## Languages

Default is Traditional Chinese (`zh-Hant`), with English selectable. Every UI string goes through `t('key')`. To add a language, copy `client/src/i18n/locales/zh-Hant.ts`, translate it, and register it in `LOCALES` in `client/src/i18n/index.ts`. Hall and gate plaques read right to left in Chinese, as traditional inscriptions do. Content manifests accept per-language titles and files.

## Practice features

- **Offerings:** every hall has the same offering table: four three-tier fruit platters, eight vases, a five-step 供水 water rack and the incense bowl.
  - **Incense:** at any hall's table or the courtyard burner, one press takes, lights, bows and plants a stick (burns 30 min); then you step aside for the next person.
  - **Fruit:** pick it in the orchard (carry 5) and offer the basket on the platters; 3 merit each, it stays an hour.
  - **Flowers:** pick them in the flower garden (ten kinds; a picked plant regrows in 15 min; carry 5); they fill the vases, up to 30 stems a vase; 3 merit each.
  - **Water:** at one of the six tables round the release pond, take a gold bowl, walk round to the shore and fill it, then set it on a hall's rack (50 bowls); 5 merit, it stays an hour.
  - **Limits:** each person may offer 5 fruit, 5 flowers and 1 bowl of water at each hall a day (the temple's day, midnight in `TEMPLE_TZ`, default America/Los_Angeles); the tables are also cleared every five hours.
- **Prostrations:** on a cushion press 3: stand, palms to crown / mouth / heart, kneel, forehead to floor, palms up, rise; three times, then stay kneeling.
- **Soundscape:** wind, the waterfall and stream (louder as you approach), birdsong, an occasional wind chime, footsteps by surface, and a temple bell on the hour. Synthesized by default; drop recordings into `client/public/assets/sfx/index.json` to replace any of them.
- **Day & night:** the sky follows the temple's clock (`TEMPLE_TZ`): dawn and dusk glow, a moonlit night with stars, lanterns lit after dark, crickets instead of birds. ⚙ → *Always day* opts out.
- **Furnishings:** bronze incense burner, stone lanterns, red lanterns and wind bells on the eaves, column couplets (placeholder texts in `config/layout.ts`), stone tablet at the gate, koi, mani stones on the ridge, painted ceilings, canopies and water bowls in the halls, drifting leaves.
- **Fast travel:** open the temple map (minimap, M, or the map board) and tap a hall, pagoda or landmark; a cloud flies you there.
- **Lights:** a canopy of colourful lotus lanterns over the approach, more along the courtyard and in the Bodhi tree, palace lanterns inside the halls, paper path lanterns, glowing lotus flowers and drifting water lanterns on the pond.
- **Hall instruments:** strike the bowl bell (磬), wooden fish (木魚), drum and bell in the hall; everyone nearby hears it.
- **Gardens & life:** a walled flower garden beside the orchard (both on flagstone walks), a bamboo grove path, a pavilion on the lotus pond (with a small stupa), a maple-and-moss tea corner, two little huts, a stupa at the heart of the courtyard; footpaths, pavilion footbridges over the rivers (which you can't wade into), picnic tables; deer that wander lawns and paths (feed them any fruit), cats napping about, butterflies by day and fireflies at night; the ridge stupas glow after dark. A map board beside the walk up to 寶光明殿 (E, M or ◫ for the big map).
- **Accounts:** optional; you can visit as a guest with just a name. Signing in (on the start screen: Google, or email and password with a confirmation email and password reset) keeps your merit, settings, name and robe, and your wishes on any device; a Google sign-in and an email sign-in for the same Gmail address are one account. Hanging wishes and prayer flags needs a confirmed account.
- **Prayer flags:** at the flag hut, write a prayer and give it to Garuda, who carries it up to the lines round the temples; one a day per account (`POST /api/reset-flags` with the admin key clears everyone's count); they flutter in the wind.
- **Lantern walls (光明燈, in every hall):** two 7×7 walls of dark red lanterns behind each altar. The wall or the writing table opens a numbered grid: a free lantern takes your wish (title, wish, colour) and lights for a month (six months in the lamp hall 千燈殿); one wish per account in each hall; a lit one shows the wish, how many times it's been blessed, and 祝福願望 — it floats down into your hands, you carry it before the altar, bow three times as it brightens, and hang it back (others see it; nobody else can take it while it's out). Stored in Upstash Redis when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set (free tier; survives redeploys on hosts without a lasting disk, like Render's free plan), otherwise in `server/data/wishes.json` (set `DATA_DIR` to move it, e.g. onto a persistent disk). If the saved lanterns can't be loaded at start, new ones aren't saved, so nothing gets overwritten.
- **Keeping the wall kind:** a word filter (swearing, slurs, links; English and Chinese, in `shared/moderation.ts`), one lantern a minute per person and one per hall each (counted by account), at most 12 new hall lanterns an hour per account (and 300 across the walls), and a Report button in the list — three different people reporting a lantern takes it down. To take one down yourself, set `ADMIN_KEY` on the server and `curl -X POST -H "authorization: Bearer $KEY" "https://<host>/api/remove-wish?id=<id>"` (ids are in `wishes.json`). Addresses are only ever stored as salted hashes.
- **Graphics:** ⚙ settings has High / Low (Low is the default on phones; a computer that can't hold 40 fps on High is moved to Low once, and remembers), a frame-rate counter (also `?fps` in the address), plus ambient and effects volume. Hall interiors aren't drawn when you're well outside (see `client/src/core/interiorCull.ts`).

## Deploying

Render builds from `main` (`render.yaml`, Starter plan): one Node service on **one hostname** (`www.chenlin9.com`) serving the SPA, `/api`, and `/ws`. Same-origin cookies; no `CLIENT_ORIGINS` / `COOKIE_DOMAIN`.

`buildFilter.ignoredPaths` skips deploys that don't change the running app (docs, CI, scripts, and `client/public/assets` / `basis` already shipped to Cloudflare R2). Changes under `client/src`, `server`, or `shared` still redeploy and drop WebSockets. Splitting the SPA onto a second host without breaking cookies would need a reverse proxy on that same hostname.

Settings live in Render's environment, never in the repo:

| Variable | What it's for |
|---|---|
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | wishes, accounts, sessions and daily counts (Upstash Redis) |
| `ADMIN_KEY` | admin endpoints (remove a wish, post an update notice, post or take down news) |
| `DEBUGS_KEY` | read-only: `GET /api/bugs` (players' bug reports), `/debugs` and `GET /api/debugs` (crash reports); nothing else. `ADMIN_KEY` also works |
| `GOOGLE_CLIENT_ID` | Google sign-in (the Web client ID; without it only email sign-in shows) |
| `RESEND_API_KEY`, `MAIL_FROM` | confirmation and password-reset emails (Resend; chenlin9.com verified there) |
| `MAIL_PER_DAY`, `MAIL_PER_HOUR` | mail ceilings (default 100 a day, 40 an hour: Resend's free plan; raise both on a paid plan) |
| `MAX_CONN_PER_IP`, `SIGNUPS_PER_IP_DAY` | sockets from one address (default 40) and accounts made from one a day (default 5): raise for a gathering on one Wi-Fi |

**News without a push.** Notices on the news boards (and in the card they open) come from the server: post one with the admin key, a JSON file holding `title` (a string, or one per language), and if it's an event `start`/`end` (ISO times with their offset), `tz` (the zone they're set in), `hall` (a hall's id); `body` is the longer text, folded under the title; `id` (an earlier one's) replaces that one:
`curl -X POST -H "authorization: Bearer $TEMPLE_ADMIN_KEY" -H "content-type: application/json" --data-binary @notice.json https://<host>/api/news`; take one down with `curl -X DELETE -H "authorization: Bearer $TEMPLE_ADMIN_KEY" "https://<host>/api/news?id=<id>"`; `GET /api/news` lists them. An event drops off the boards a day after it ends. (`shared/news.ts`, `server/src/index.ts` `newsRoute`, `client/src/content/announcements.ts`.)

**Worlds.** The temple runs as 6 worlds ("servers" on the start page) of 48 people each, in one process (`shared/protocol.ts` `WORLDS`, `WORLD_MAX`): each has its own people, lamp walls, offerings, gardens and prayer flags; accounts, merit and the daily limits are shared. World 1 keeps the lanterns and flags hung before there were worlds. A page picks one with `/ws?w=N`; `/api/status` lists each one's headcount.

**A big crowd.** Each person is sent only the 40 nearest within 80 m, in a compact binary form; the rest of the temple comes every 2 s as map dots and the headcount (`shared/view.ts`). The server logs a `[load]` line every minute: people, what it sends (KB/s), how long its 10-a-second tick takes (it has 100 ms) and memory. To try a crowd against a server on your own machine: `cd server && PORT=8899 MAX_CONN_PER_IP=5000 LOAD_LOG_S=10 DATA_DIR=/tmp/temple-load npx tsx src/index.ts`, then `node scripts/loadtest.mjs 250 60` (spread over the worlds) (it refuses anything but localhost).

Assets (models, chants, textures, sky, sounds) are served from Cloudflare R2 at `assets.chenlin9.com`, each under its content fingerprint, falling back to the game server if one is missing. Before pushing a change to anything in `client/public/assets`, commit it and upload what's new with `node scripts/upload-assets.mjs` (needs `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` in your environment). A GitHub Action (`.github/workflows/upload-assets.yml`, with those three as repo secrets) does this on each push to `main` that touches `client/public/assets` (or the upload scripts / `basis/`), so merged pull requests get their files up; it can also be run by hand from the Actions tab (e.g. to retry a failed upload).

## Roadmap

- Real statues, thangkas, chants and recorded ambience (see docs/ASSETS.md)
- Group practice sessions, a personal practice log, server persistence, more than one server past ~1000 people

## Credits

- Night sky Milky Way: [ESO/S. Brunier](https://www.eso.org/public/images/eso0932a/), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Photo textures (plaster, dark wood, Japanese stone wall, wood planks and the texture comparison sets): [Poly Haven](https://polyhaven.com), CC0; Grass004 in the comparison page: [ambientCG](https://ambientcg.com), CC0. Details in `client/public/assets/*/CREDITS.md`.
