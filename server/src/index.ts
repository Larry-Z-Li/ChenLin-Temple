import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  FLAGS_PER_WEEK,
  COLOR_RE,
  DEFAULT_TEMPLE_TZ,
  ID_RE,
  PROTOCOL_VERSION,
  FRUIT_ID_RE,
  FRUIT_REGROW_MS,
  FRUIT_PER_DAY_PER_HALL,
  FLOWERS_PER_DAY_PER_HALL,
  INCENSE_PER_DAY_PER_HALL,
  WATER_PER_DAY_PER_HALL,
  FLOWER_REGROW_MS,
  INVENTORY_MAX,
  MAX_FLOWERS_PER_HALL,
  MAX_FRUIT_PER_HALL,
  MAX_INCENSE_PER_HALL,
  MAX_WATER_PER_HALL,
  isFlower,
  offeringLive,
  type Flower,
  SNAPSHOT_HZ,
  WHEEL_MAX,
  WHEEL_PUSH,
  WHEEL_PUSH_COOLDOWN_MS,
  isFruit,
  FRUITS,
  isTransform,
  wheelSpeedAfter,
  type Fruit,
  type Offering,
  sanitizeName,
  sanitizeText,
  WISH_COLOURS,
  WISH_COOLDOWN_MS,
  WISH_SLOTS,
  HALL_WISH_SLOTS,
  WISH_TEXT_MAX,
  WISH_TITLE_MAX,
  wishTtlMs,
  isTestName,
  BLESS_SPOTS,
  type Wish,
  type ClientMsg,
  type PlayerInfo,
  type ServerMsg,
  type Transform,
} from '../../shared/protocol';
import { GW_IDS, GW_MAX_PRESS_HZ, GreatWheelSim, isGwId, type GreatWheelState } from '../../shared/greatWheel';
import { FLAG_COLOURS, FLAG_LINES_N, FLAG_ORDER, flagSlots } from '../../shared/flagRing';
import { isBlocked } from '../../shared/moderation';
import { FLOWER_BEDS, OFFERING_HALL_IDS, PLANTS_PER_BED_MAX, WISH_BOARDS, isFlowerId, isFruitId, isWheelId } from '../../shared/ids';
import { openStore } from './store';
import { createAuth, type AuthSession } from './auth';

const PORT = Number(process.env.PORT ?? 8787);
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS ?? 150);
const MAX_MSG_BYTES = 2048;
const MAX_MSGS_PER_SEC = 40;
/** Sockets from one address (a family or a class on one network still fits) and in all. */
const MAX_CONN_PER_IP = 20;
const MAX_SOCKETS = MAX_PLAYERS + 50;
/** A socket has this long to say hello. */
const HELLO_TIMEOUT_MS = 15_000;
/** Lanterns: live ones per person (one in each hall; this many in the outdoor wish garden), new ones per hour on the
 * halls' walls (a person's, enough for one in every hall; and all of them, a backstop), lanterns a person takes down an
 * hour, reports that take one down. */
const WISHES_PER_PERSON = 4;
const WISHES_PER_PERSON_HALL = 1;
const HALL_WISHES_PER_PERSON_HOUR = 12;
const HALL_WISHES_PER_HOUR = 300;
const WISH_DELETES_PER_HOUR = 10;
const REPORTS_TO_REMOVE = 3;
const REPORTS_PER_HOUR = 10;
/** Set ADMIN_KEY to take a lantern down by hand: curl -X POST -H "authorization: Bearer $KEY" "https://<host>/api/remove-wish?id=…" */
const ADMIN_KEY = process.env.ADMIN_KEY ?? '';
/** The temple's time zone (day and night). */
const TEMPLE_TZ = process.env.TEMPLE_TZ ?? DEFAULT_TEMPLE_TZ;

const here = path.dirname(fileURLToPath(import.meta.url));
const STATIC_DIR = path.resolve(here, '../../client/dist');
/** Same id the client baked in (vite writes dist/build-id); used so old tabs reload after a deploy. */
const BUILD_ID = (() => {
  try {
    return fs.readFileSync(path.join(STATIC_DIR, 'build-id'), 'utf8').trim() || undefined;
  } catch {
    return process.env.RENDER_GIT_COMMIT || undefined;
  }
})();

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
};

// ---------- Static hosting of the built client (production) ----------
const server = http.createServer((req, res) => {
  // Headcount only (no names), e.g. curl https://<host>/api/status
  res.setHeader('x-content-type-options', 'nosniff');
  // never shown inside another site's frame (no clickjacking of Report or Sign out); referrers carry only the origin
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('content-security-policy', "frame-ancestors 'none'");
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  if (req.headers['x-forwarded-proto'] === 'https') res.setHeader('strict-transport-security', 'max-age=31536000');
  if (auth.owns(req)) return void auth.handle(req, res); // accounts: /api/auth/*, /api/account (auth.ts)
  if (req.method === 'POST' && req.url?.startsWith('/api/remove-wish')) return removeWishByHand(req, res);
  if (req.method === 'POST' && req.url?.startsWith('/api/notice')) return announce(req, res);
  if (req.url === '/api/status') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    // present: those actually in the temple (placed, so others can see them); the limit counts every joined connection
    const joined = [...clients.values()].filter((c) => c.info);
    res.end(JSON.stringify({ present: joined.filter((c) => c.placed && !isTestName(c.info!.name)).length, // (testers aren't counted: they go unseen)
      max: MAX_PLAYERS, full: joined.length >= MAX_PLAYERS }));
    return;
  }
  if (!fs.existsSync(STATIC_DIR)) {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('Temple server running. Build the client (npm run build) to serve it from here.');
    return;
  }
  let urlPath: string;
  try {
    urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  } catch {
    res.writeHead(400).end(); // e.g. "/%" — malformed escapes used to throw and take the server down
    return;
  }
  let file = path.normalize(path.join(STATIC_DIR, urlPath));
  if (file !== STATIC_DIR && !file.startsWith(STATIC_DIR + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(STATIC_DIR, 'index.html');
  const st = fs.statSync(file), size = st.size, type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  // Let browsers keep what they've had (the free plan's bandwidth is limited): the build's hashed files for good, the
  // rest (models, sounds, pictures) for a day and then only re-checked (an unchanged file answers 304, no body); the
  // page itself always re-checked, so a new deploy is picked up at once.
  const etag = `W/"${size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`, rel = path.relative(STATIC_DIR, file);
  // JSON manifests: no-store so a new chant/sutra list isn't stuck behind a disk cache after deploy.
  // Hashed JS/CSS: immutable. Other assets (audio, models): a day, then re-check (URLs also carry ?v=build).
  const cache = rel === 'index.html' || rel.endsWith('.json') ? 'no-store' :
    /^assets[\\/][^\\/]+-[A-Za-z0-9_-]{8}\.(js|css)$/.test(rel) ? 'public, max-age=31536000, immutable' : 'public, max-age=86400, stale-while-revalidate=604800';
  const head = { etag, 'last-modified': st.mtime.toUTCString(), 'cache-control': cache };
  if (req.headers['if-none-match'] === etag) return void res.writeHead(304, head).end();
  // Byte ranges: iPhones won't play audio (the chants) from a server that can't send part of a file.
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : size - Number(range[2]); // "-500": the last 500 bytes
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(end, size - 1);
    if (start > end || start >= size) {
      res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
      return;
    }
    res.writeHead(206, { ...head, 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
    if (req.method === 'HEAD') return void res.end();
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...head, 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size });
  if (req.method === 'HEAD') return void res.end();
  fs.createReadStream(file).pipe(res);
});

// ---------- Realtime state ----------
interface Client {
  id: string;
  ws: WebSocket;
  info: PlayerInfo | null;
  /** Has sent where they are: only then do others see them (not at the default spot in the south hall). */
  placed?: boolean;
  tr: Transform;
  dirty: boolean;
  seat: string | null;
  lastPush: number;
  lastGwPress: number;
  lastOffer: number;
  lastStrike: number;
  lastFlag: number;
  lastWish: number;
  lastFeed: number;
  /** Fruit this person picked and hasn't offered yet (server-authoritative). */
  inventory: Partial<Record<Fruit, number>>;
  /** Flowers picked in the flower garden and not yet offered (their own bunch: up to INVENTORY_MAX, beside the fruit). */
  flowers: Partial<Record<Flower, number>>;
  /** Bowls of water from the release pond carried (0 or 1), not yet offered. */
  water: number;
  lastWater: number;
  /** Taking a seat and starting a blessing are told to everyone: each at most every SEAT_GAP_MS / BLESS_GAP_MS. */
  lastSeat: number;
  lastBless: number;
  alive: boolean;
  msgWindowStart: number;
  msgCount: number;
  /** Who they are for wish ownership, limits and reports: `a:<account id>` when signed in, else a salted hash of their
   * address (never the address itself). */
  who: string;
  /** The address hash, also kept when signed in (one address can't report a lantern three times over three accounts). */
  ipWho: string;
  ip: string;
  /** The account the socket was opened with (its cookie at connect), and that session's hash (to drop it on logout).
   * `verified`: its email is confirmed (needed to hang wishes and flags); kept current when it's confirmed meanwhile. */
  account: { id: string; name: string; verified: boolean } | null;
  sess: string | null;
}

const clients = new Map<string, Client>();
const seats = new Map<string, string>(); // seatId -> playerId
/** wheelId -> speed (rev/s) as of time t (ms). Speed decays analytically between pushes. */
const wheels = new Map<string, { speed: number; t: number }>();
const MAX_TRACKED_WHEELS = 500;

function wheelSpeedNow(id: string, now: number) {
  const w = wheels.get(id);
  return w ? wheelSpeedAfter(w.speed, (now - w.t) / 1000) : 0;
}

function turningWheels(now: number) {
  const out: Record<string, number> = {};
  for (const id of wheels.keys()) {
    const s = wheelSpeedNow(id, now);
    if (s > 0) out[id] = Math.round(s * 1000) / 1000;
  }
  return out;
}

/** fruitId -> time picked (ms). Regrows after FRUIT_REGROW_MS. */
const picked = new Map<string, number>();
const MAX_TRACKED_FRUIT = 3000;
/** Flower plant id (`<bed>:<plant>`) -> when its flowers were picked (ms). They bloom again after FLOWER_REGROW_MS. */
const flowersPicked = new Map<string, number>();
const MAX_TRACKED_FLOWERS = FLOWER_BEDS * PLANTS_PER_BED_MAX; // (room for every id isFlowerId takes)
/** hallId (OFFERING_HALL_IDS) -> today's offerings, with absolute timestamps. */
const offerings = new Map<string, (Omit<Offering, 'ago'> & { at: number })[]>();
let offeringSeq = 0;

/** Offerings are cleared every five hours: windows of 5 h on the clock (incense burns out sooner; fruit and water go after an hour). */
const OFFERING_WINDOW_MS = 5 * 3600_000;
const offeringWindow = () => Math.floor(Date.now() / OFFERING_WINDOW_MS);
let currentWindow = offeringWindow();

// ---------- Wish lanterns (kept in the store: Upstash Redis when configured, else a JSON file; see store.ts) ----------
const DATA_DIR = process.env.DATA_DIR ?? path.resolve(here, '../data');
const store = openStore(DATA_DIR);
/** Saved with who hung it and who reported it (hashes); `pub` strips those before anything is sent. */
type StoredWish = Wish & { owner?: string; reports?: string[] };
const wishes = new Map<string, StoredWish>();
const pub = ({ owner: _o, reports: _r, ...w }: StoredWish): Wish => w;
/** Only once the saved lanterns are in may we save: saving after a failed load would wipe them. */
let wishesLoaded = false;
for (let attempt = 1; attempt <= 5 && !wishesLoaded; attempt++) {
  try {
    const list = JSON.parse((await store.load('wishes.json')) ?? '[]') as StoredWish[];
    for (const w of list) if (w && typeof w.id === 'string' && Date.now() - w.at < wishTtlMs(w.board === 'hall' ? 'baosheng' : w.board)) wishes.set(w.id, w.board === 'hall' ? { ...w, board: 'baosheng' } : w); // the first wall was baosheng's
    wishesLoaded = true;
    console.log(`Loaded ${wishes.size} wish lanterns from ${store.kind}`);
  } catch (e) {
    console.warn(`[wishes] load failed (attempt ${attempt}):`, (e as Error).message);
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
}
if (!wishesLoaded) console.error('[wishes] could not load the saved lanterns: new ones will NOT be saved (so the old ones are not overwritten)');
let saveTimer: NodeJS.Timeout | null = null;
function saveWishes() {
  if (!wishesLoaded) return;
  saveTimer ??= setTimeout(() => {
    saveTimer = null;
    store.save('wishes.json', JSON.stringify([...wishes.values()])).catch((e) => console.warn('[wishes] save failed', (e as Error).message));
  }, 2000);
}
function pruneWishes(now = Date.now()) {
  for (const w of wishes.values()) {
    if (now - w.at >= wishTtlMs(w.board)) { // (a month on a hall's wall; six on the lamp hall's or in the garden)
      wishes.delete(w.id);
      broadcast({ t: 'wishRemoved', id: w.id });
      saveWishes();
    }
  }
}
setInterval(pruneWishes, 10 * 60 * 1000);

// ---------- Prayer flags, hung by Garuda on the ring of lines round the temples (kept in the store like the lanterns).
// Only each flag's colour and place are kept: what its giver wrote on it stays with them. ----------
const hungFlags: [number, number, number][] = []; // [line, slot, colour]
const flagsOn = new Array<number>(FLAG_LINES_N).fill(0), flagTaken = new Set<string>();
let flagsLoaded = false;
try {
  for (const f of JSON.parse((await store.load('flags.json')) ?? '[]') as [number, number, number][]) {
    if (!Array.isArray(f) || f[0] >= FLAG_LINES_N || f[1] >= flagSlots(f[0]) || flagTaken.has(`${f[0]}:${f[1]}`)) continue; // (a line made shorter by a moved pole drops its extras)
    hungFlags.push(f), flagTaken.add(`${f[0]}:${f[1]}`), flagsOn[f[0]]++;
  }
  flagsLoaded = true;
  console.log(`Loaded ${hungFlags.length} prayer flags`);
} catch (e) {
  console.warn('[flags] load failed: new ones will not be saved', (e as Error).message);
}
// Who hung flags when (account 'a:<id>' or a guest's address hash → times), for FLAGS_PER_WEEK in any 7 days. Kept in
// the store, so a restart or a deploy doesn't hand everyone a fresh week.
const WEEK_MS = 7 * 24 * 3600_000;
const flagGivers = new Map<string, number[]>();
try {
  const now = Date.now();
  for (const [who, times] of Object.entries(JSON.parse((await store.load('flag-givers.json')) ?? '{}') as Record<string, number[]>)) {
    const recent = (Array.isArray(times) ? times : []).filter((t) => Number.isFinite(t) && now - t < WEEK_MS);
    if (recent.length) flagGivers.set(who, recent);
  }
} catch (e) {
  console.warn('[flags] givers load failed: the weekly limit starts afresh', (e as Error).message);
}
/** Flags `who` may still hang now, and when the next frees up (0 if some are left). */
function flagsLeft(who: string, now: number) {
  const recent = (flagGivers.get(who) ?? []).filter((t) => now - t < WEEK_MS);
  if (recent.length) flagGivers.set(who, recent);
  else flagGivers.delete(who);
  const left = Math.max(0, FLAGS_PER_WEEK - recent.length);
  return { left, next: left > 0 ? 0 : Math.min(...recent) + WEEK_MS };
}
let flagSaveTimer: NodeJS.Timeout | null = null;
function saveFlags() {
  if (!flagsLoaded) return;
  flagSaveTimer ??= setTimeout(() => {
    flagSaveTimer = null;
    store.save('flags.json', JSON.stringify(hungFlags)).catch((e) => console.warn('[flags] save failed', (e as Error).message));
    const now = Date.now();
    for (const who of [...flagGivers.keys()]) flagsLeft(who, now); // (drop what's older than a week)
    store.save('flag-givers.json', JSON.stringify(Object.fromEntries(flagGivers))).catch((e) => console.warn('[flags] givers save failed', (e as Error).message));
  }, 2000);
}
/** Where the next flag goes: a line chosen at random among those with room (so they scatter round the ring), filled from its middle out. */
function freeFlagSlot(): [number, number] | null {
  return FLAG_ORDER.find(([line, slot]) => !flagTaken.has(`${line}:${slot}`)) ?? null; // (nearest the table hut first, then further)
}

// ---------- Fruit offered today: FRUIT_PER_DAY_PER_HALL a person (`who`) a hall a temple day (midnight to midnight in
// TEMPLE_TZ), counted as offered even once it's gone from the table. Kept in the store, so a restart or a deploy doesn't
// hand out a fresh day; only today's counts are kept. ----------
const dayFormat = (() => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: TEMPLE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }); // (a bad TEMPLE_TZ)
  }
})();
/** The temple's date, 'YYYY-MM-DD'. */
const templeDay = (now = Date.now()) => dayFormat.format(now);
let fruitDay = templeDay();
/** `${kind}|${who}|${hall}` -> fruit / flowers / water / incense offered there today. */
const fruitToday = new Map<string, number>();
const PER_DAY = { fruit: FRUIT_PER_DAY_PER_HALL, flower: FLOWERS_PER_DAY_PER_HALL, water: WATER_PER_DAY_PER_HALL, incense: INCENSE_PER_DAY_PER_HALL } as const;
try {
  const saved = JSON.parse((await store.load('fruit-today.json')) ?? '{}') as { day?: string; counts?: Record<string, number> };
  if (saved.day === fruitDay && saved.counts) for (const [k, n] of Object.entries(saved.counts)) if (Number.isFinite(n) && n > 0) fruitToday.set(k, n);
} catch (e) {
  console.warn('[fruit] daily counts load failed: today starts afresh', (e as Error).message);
}
let fruitSaveTimer: NodeJS.Timeout | null = null;
function saveFruitToday() {
  fruitSaveTimer ??= setTimeout(() => {
    fruitSaveTimer = null;
    store.save('fruit-today.json', JSON.stringify({ day: fruitDay, counts: Object.fromEntries(fruitToday) })).catch((e) => console.warn('[fruit] daily counts save failed', (e as Error).message));
  }, 2000);
}
/** How many more of `kind` `who` may offer at `hall` today (a new temple day clears every count). */
function leftToday(kind: keyof typeof PER_DAY, who: string, hall: string, now: number) {
  const d = templeDay(now);
  if (d !== fruitDay) {
    fruitDay = d;
    if (fruitToday.size) fruitToday.clear(), saveFruitToday();
  }
  return Math.max(0, PER_DAY[kind] - (fruitToday.get(`${kind}|${who}|${hall}`) ?? 0));
}
function countToday(kind: keyof typeof PER_DAY, who: string, hall: string, n: number) {
  const key = `${kind}|${who}|${hall}`;
  fruitToday.set(key, (fruitToday.get(key) ?? 0) + n);
  saveFruitToday();
}

/** The salt that keeps the address hashes from being reversed; kept beside the lanterns so limits survive restarts. */
const SALT = await (async () => {
  try {
    const saved = await store.load('salt');
    if (saved) return saved;
  } catch {
    return randomBytes(16).toString('hex'); // store unreachable: limits just reset on restart (don't overwrite)
  }
  const s = randomBytes(16).toString('hex');
  await store.save('salt', s).catch(() => {});
  return s;
})();
const hashWho = (ip: string) => createHash('sha256').update(SALT + ip).digest('hex').slice(0, 16);
/** The visitor's address: True-Client-IP, which Render's (Cloudflare) edge sets, else the first X-Forwarded-For entry
 * (which a visitor can forge: Render adds to the header rather than replacing it), else the socket's. */
const ipOf = (req: http.IncomingMessage) =>
  String(req.headers['true-client-ip'] ?? '').trim() || String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket.remoteAddress || '?';
let ipShapeLogged = false;
/** Once a run, the shape of the address headers (never the addresses), to confirm which one the edge sets. */
function logIpShape(req: http.IncomingMessage) {
  if (ipShapeLogged || !process.env.RENDER) return;
  ipShapeLogged = true;
  const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').map((v) => v.trim()).filter(Boolean), tci = String(req.headers['true-client-ip'] ?? '').trim();
  console.log(`[ip] x-forwarded-for entries: ${xff.length}; true-client-ip: ${tci ? 'set' : 'absent'}${tci ? ` (= first xff: ${tci === xff[0]}, = last xff: ${tci === xff.at(-1)})` : ''}; cf-connecting-ip: ${req.headers['cf-connecting-ip'] ? 'set' : 'absent'}`);
}
const connsByIp = new Map<string, number>();

// ---------- Accounts (optional; see auth.ts) ----------
const auth = createAuth({
  store,
  ipOf,
  // Logged out: that session's sockets carry on as guests (their own address again) until they reconnect.
  onLogout: (sess) => {
    for (const c of clients.values()) if (c.sess === sess) Object.assign(c, { account: null, sess: null, who: c.ipWho });
  },
  onAccountChange: (a) => {
    for (const c of clients.values()) if (c.account?.id === a.id) Object.assign(c.account, { name: a.name, verified: a.verified });
  },
  // A password reset signed the account out everywhere: its sockets carry on as guests.
  onSessionsEnded: (id) => {
    for (const c of clients.values()) if (c.account?.id === id) Object.assign(c, { account: null, sess: null, who: c.ipWho });
  },
});
/** Sockets' accounts, found from the cookie while the upgrade waits (see the 'upgrade' handler below). */
const upgradeSessions = new WeakMap<http.IncomingMessage, AuthSession>();
const lastWishBy = new Map<string, number>();
/** Recent times, per key, for "n per hour" limits. */
const recent = new Map<string, number[]>();
function underLimit(key: string, max: number, windowMs: number, now = Date.now()) {
  const list = (recent.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.set(key, list);
  return list.length < max;
}
const noteHit = (key: string, now = Date.now()) => recent.get(key)?.push(now) ?? recent.set(key, [now]);

/** Lanterns off the wall being blessed: wish id → who, which spot before the altar, since when. */
const blessings = new Map<string, { by: string; spot: number; board: string; since: number }>();
/** A blessing takes about 20 s; under this it doesn't count, over BLESS_MAX_MS the lantern goes back by itself. */
const BLESS_MIN_MS = 8_000, BLESS_MAX_MS = 90_000;
const SEAT_GAP_MS = 250, BLESS_GAP_MS = 1_000;
function endBlessing(id: string, counted: boolean) {
  const b = blessings.get(id);
  if (!b) return;
  blessings.delete(id);
  const w = wishes.get(id);
  if (w && counted) {
    w.prayers = (w.prayers ?? 0) + 1;
    saveWishes();
  }
  broadcast({ t: 'blessing', id, by: null, spot: b.spot, prayers: w?.prayers ?? 0 });
}

/** The admin key, from `authorization: Bearer <key>` only (one in the URL ends up in shell history and request logs). */
function isAdmin(req: http.IncomingMessage) {
  const key = Buffer.from(/^Bearer (.+)$/i.exec(String(req.headers.authorization ?? ''))?.[1].trim() ?? ''), want = Buffer.from(ADMIN_KEY);
  return !!ADMIN_KEY && key.length === want.length && timingSafeEqual(key, want);
}

/** An update announced to everyone (curl -X POST -H "authorization: Bearer $KEY" "https://<host>/api/notice?minutes=10";
 * minutes=0 takes it back): when it's due. */
let updateAt = 0;
function announce(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!isAdmin(req)) return res.writeHead(403).end();
  const q = new URL(req.url ?? '', 'http://x').searchParams;
  const minutes = Math.min(120, Math.max(0, Number(q.get('minutes') ?? 10) || 0));
  updateAt = minutes ? Date.now() + minutes * 60_000 : 0;
  broadcast({ t: 'notice', kind: 'update', in: minutes * 60_000 });
  res.writeHead(200).end(minutes ? `announced: update in ${minutes} min to ${[...clients.values()].filter((c) => c.info).length} players` : 'withdrawn');
}

function removeWishByHand(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!isAdmin(req)) return res.writeHead(403).end();
  const q = new URL(req.url ?? '', 'http://x').searchParams;
  const w = wishes.get(q.get('id') ?? '');
  if (!w) return res.writeHead(404).end();
  wishes.delete(w.id);
  broadcast({ t: 'wishRemoved', id: w.id });
  saveWishes();
  res.writeHead(200).end('removed');
}

const inventoryCount = (c: Client) => Object.values(c.inventory).reduce((a, b) => a + (b ?? 0), 0);

/** What's still on the tables: burnt-out incense, and fruit and water past their hour, are gone. */
function liveOfferings(now: number) {
  const out: Record<string, Offering[]> = {};
  for (const [hall, list] of offerings) {
    const live = list.filter((o) => offeringLive(o.kind, now - o.at));
    if (live.length) out[hall] = live.map(({ at, ...o }) => ({ ...o, ago: now - at }));
  }
  return out;
}

/** Past this much unsent to one socket, it isn't reading (gone, or holding the server's memory hostage): cut it off. */
const MAX_BUFFERED = 256 * 1024;
function sendRaw(c: Client, data: string) {
  if (c.ws.readyState !== WebSocket.OPEN) return;
  if (c.ws.bufferedAmount > MAX_BUFFERED) return void c.ws.terminate();
  c.ws.send(data);
}

function send(c: Client, msg: ServerMsg) {
  sendRaw(c, JSON.stringify(msg));
}

function broadcast(msg: ServerMsg, except?: string) {
  const data = JSON.stringify(msg);
  for (const c of clients.values()) if (c.info && c.id !== except) sendRaw(c, data);
}

/** The great prayer wheels: the server turns each (its own riders, queues, speed) and decides who is in which opening; clients only draw them and walk their own person. */
const greatWheels = new Map(GW_IDS.map((wheel) => [wheel, {
  sim: new GreatWheelSim({
    board: (id, opening, stair) => {
      const c = clients.get(id);
      if (c) send(c, { t: 'gwDo', wheel, ev: 'board', opening, stair });
    },
    exit: (id) => {
      const c = clients.get(id);
      if (c) send(c, { t: 'gwDo', wheel, ev: 'exit' });
    },
  }),
  sent: -1,
  sentAt: 0,
}]));
/** The wheel a person is on or queued at (one at a time). */
const wheelOf = (id: string) => [...greatWheels.values()].find((w) => w.sim.has(id));
const greatWheelStates = () => Object.fromEntries([...greatWheels].map(([id, w]) => [id, w.sim.state()])) as Record<string, GreatWheelState>;
let gwLast = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.25, (now - gwLast) / 1000);
  gwLast = now;
  for (const [wheel, w] of greatWheels) {
    w.sim.step(dt);
    // on every change, and ten times a second while it turns (clients carry the angle on between, and correct themselves)
    if (w.sim.version !== w.sent || (w.sim.moving && now - w.sentAt > 100)) {
      w.sent = w.sim.version;
      w.sentAt = now;
      broadcast({ t: 'gw', wheel, ...w.sim.state() });
    }
  }
}, 50);

function releaseSeat(c: Client) {
  if (c.seat && seats.get(c.seat) === c.id) {
    seats.delete(c.seat);
    broadcast({ t: 'seat', seat: c.seat, by: null });
  }
  c.seat = null;
}

function handle(c: Client, msg: ClientMsg) {
  if (!c.info) {
    if (msg.t !== 'hello' || msg.v !== PROTOCOL_VERSION) return c.ws.close(4000, `v${PROTOCOL_VERSION}`); // (says which version it speaks: a newer one tells an old tab to reload)
    const joined = [...clients.values()].filter((o) => o.info).length;
    if (joined >= MAX_PLAYERS) {
      send(c, { t: 'full' });
      return c.ws.close(4001, 'full');
    }
    c.info = {
      id: c.id,
      name: sanitizeName(msg.name),
      color: typeof msg.color === 'string' && COLOR_RE.test(msg.color) ? msg.color : '#c0392b',
    };
    const others = [...clients.values()]
      .filter((o) => o.info && o.placed && o.id !== c.id)
      .map((o) => ({ ...o.info!, tr: o.tr }));
    const now = Date.now();
    const pickedAgo: Record<string, number> = {};
    for (const [id, at] of picked) if (now - at < FRUIT_REGROW_MS) pickedAgo[id] = now - at;
    const flowersAgo: Record<string, number> = {};
    for (const [id, at] of flowersPicked) if (now - at < FLOWER_REGROW_MS) flowersAgo[id] = now - at;
    send(c, {
      t: 'welcome',
      id: c.id,
      tz: TEMPLE_TZ,
      players: others,
      seats: Object.fromEntries(seats),
      wheels: turningWheels(now),
      gw: greatWheelStates(),
      picked: pickedAgo,
      flowers: flowersAgo,
      offerings: liveOfferings(now),
      wishes: [...wishes.values()].map(pub),
      myWishes: [...wishes.values()].filter((w) => w.owner === c.who).map((w) => w.id),
      account: c.account && { id: c.account.id, name: c.account.name },
      blessings: Object.fromEntries([...blessings].map(([id, b]) => [id, { by: b.by, spot: b.spot }])),
      flags: hungFlags,
      ...(({ left, next }) => ({ flagsLeft: left, flagsNext: next }))(flagsLeft(c.who, now)),
      notice: updateAt > now ? { kind: 'update', in: updateAt - now } : undefined,
      build: BUILD_ID,
    });
    return; // others hear of them with their first position (see 'move')
  }

  switch (msg.t) {
    case 'move':
      if (isTransform(msg.tr)) {
        c.tr = msg.tr;
        c.dirty = true;
        if (!c.placed) {
          c.placed = true;
          broadcast({ t: 'join', player: { ...c.info, tr: c.tr } }, c.id);
        }
      }
      break;
    case 'seat': {
      if (msg.seat === null) return releaseSeat(c);
      if (typeof msg.seat !== 'string' || !ID_RE.test(msg.seat)) return;
      const nowS = Date.now();
      if (nowS - c.lastSeat < SEAT_GAP_MS) return;
      c.lastSeat = nowS;
      const holder = seats.get(msg.seat);
      if (holder && holder !== c.id) return send(c, { t: 'seatDenied', seat: msg.seat });
      releaseSeat(c);
      seats.set(msg.seat, c.id);
      c.seat = msg.seat;
      broadcast({ t: 'seat', seat: msg.seat, by: c.id });
      break;
    }
    case 'push': {
      if (!isWheelId(msg.wheel)) return; // (only the temple's own wheels: made-up ones would fill the table)
      const now = Date.now();
      if (now - c.lastPush < WHEEL_PUSH_COOLDOWN_MS) return;
      if (!wheels.has(msg.wheel) && wheels.size >= MAX_TRACKED_WHEELS) return;
      c.lastPush = now;
      const speed = Math.min(WHEEL_MAX, wheelSpeedNow(msg.wheel, now) + WHEEL_PUSH);
      wheels.set(msg.wheel, { speed, t: now });
      broadcast({ t: 'push', wheel: msg.wheel, by: c.id, speed });
      break;
    }
    case 'gw': {
      if (!isGwId(msg.wheel)) return;
      const w = greatWheels.get(msg.wheel)!;
      if (msg.op === 'join') {
        // (still walking off a wheel, this or another: free to queue again; that refusal sent people straight back off)
        for (const o of greatWheels.values()) if (o.sim.exiting(c.id)) o.sim.remove(c.id);
        if (!c.placed || wheelOf(c.id) || !w.sim.join(c.id, msg.stair)) send(c, { t: 'gwDo', wheel: msg.wheel, ev: 'denied' });
      } else if (msg.op === 'leave') w.sim.leave(c.id);
      else if (msg.op === 'press') {
        const now = Date.now(); // (the limit is per person, across wheels)
        if (now - c.lastGwPress >= 1000 / GW_MAX_PRESS_HZ - 2) {
          c.lastGwPress = now;
          w.sim.press(c.id);
        }
      }
      break;
    }
    case 'strike': {
      if (typeof msg.inst !== 'string' || !ID_RE.test(msg.inst)) return;
      const now = Date.now();
      if (now - c.lastStrike < 300) return;
      c.lastStrike = now;
      broadcast({ t: 'strike', inst: msg.inst, by: c.id }, c.id);
      break;
    }
    case 'flagHang': {
      const now = Date.now();
      if (!Number.isInteger(msg.color) || msg.color < 0 || msg.color >= FLAG_COLOURS.length) return;
      if (!c.account) return send(c, { t: 'flagDenied', reason: 'login' }); // (prayer flags need an account, like wishes)
      if (!c.account.verified) return send(c, { t: 'flagDenied', reason: 'verify' }); // (…whose email is confirmed)
      if (now - c.lastFlag < 20000) return send(c, { t: 'flagDenied', reason: 'slow' });
      const quota = flagsLeft(c.who, now); // (FLAGS_PER_WEEK a person in any 7 days: an account's on any device)
      if (quota.left <= 0) return send(c, { t: 'flagDenied', reason: 'week', next: quota.next });
      const at = freeFlagSlot();
      if (!at) return send(c, { t: 'flagDenied', reason: 'full' });
      c.lastFlag = now;
      flagGivers.set(c.who, [...(flagGivers.get(c.who) ?? []), now]);
      const after = flagsLeft(c.who, now);
      send(c, { t: 'flagsLeft', left: after.left, next: after.next });
      hungFlags.push([at[0], at[1], msg.color]), flagTaken.add(`${at[0]}:${at[1]}`), flagsOn[at[0]]++;
      saveFlags();
      broadcast({ t: 'flag', line: at[0], slot: at[1], color: msg.color, by: c.id });
      break;
    }
    case 'wish': {
      if (!c.account) return send(c, { t: 'wishDenied', reason: 'login' }); // hanging a wish needs an account (guests: sign in, then reconnect)
      if (!c.account.verified) return send(c, { t: 'wishDenied', reason: 'verify' }); // …whose email is confirmed (Google's always is)
      const now = Date.now();
      const title = sanitizeText(msg.title, WISH_TITLE_MAX), text = sanitizeText(msg.text, WISH_TEXT_MAX);
      if (!title) return send(c, { t: 'wishDenied', reason: 'empty' });
      if (isBlocked(`${title} ${text}`)) return send(c, { t: 'wishDenied', reason: 'blocked' });
      // every hall has its own lantern wall (board = the hall's id; 'hall' from older clients = baosheng, none = the garden)
      const board = msg.board === undefined ? 'garden' : msg.board === 'hall' ? 'baosheng' : msg.board;
      if (typeof board !== 'string' || !WISH_BOARDS.has(board)) return; // (only real walls: made-up ones would be kept a month)
      const isHall = board !== 'garden';
      const onBoard = () => [...wishes.values()].filter((w) => (w.board ?? 'garden') === board);
      pruneWishes(now);
      const used = new Set(onBoard().map((w) => w.slot));
      // The hall has two walls (left, right), each filling on its own; the garden is one set of racks.
      const half = HALL_WISH_SLOTS / 2, side = isHall && (msg.side === 0 || msg.side === 1) ? msg.side : null;
      const [lo, hi] = board === 'garden' ? [0, WISH_SLOTS] : side === null ? [0, HALL_WISH_SLOTS] : [side * half, side * half + half];
      // a hook picked on the wall's grid, if it's still free; otherwise the first free one
      const asked = isHall && Number.isInteger(msg.slot) && msg.slot! >= lo && msg.slot! < hi ? msg.slot! : null;
      if (asked !== null && used.has(asked)) return send(c, { t: 'wishDenied', reason: 'taken' });
      let slot = asked ?? [...Array(hi - lo).keys()].map((s) => s + lo).find((s) => !used.has(s));
      // The hall's wall turns you away when every hook is taken.
      if (slot === undefined && isHall) return send(c, { t: 'wishDenied', reason: 'full' });
      // The garden's cooldown follows the person (their address), not the connection: reloading doesn't reset it.
      // (A hall has none: one lamp a person there is limit enough, with the hourly cap below.)
      if (!isHall && now - Math.max(c.lastWish, lastWishBy.get(c.who) ?? 0) < WISH_COOLDOWN_MS) return send(c, { t: 'wishDenied', reason: 'slow' });
      // One lantern a person in each hall (every hall's walls, the lamp hall's too), four in the garden; per account.
      if (onBoard().filter((w) => w.owner === c.who).length >= (isHall ? WISHES_PER_PERSON_HALL : WISHES_PER_PERSON)) return send(c, { t: 'wishDenied', reason: 'limit' });
      if (isHall) { // (a person's hour, so one account hanging and taking down over and over doesn't stop everyone else's)
        if (!underLimit(`hall-wishes:${c.who}`, HALL_WISHES_PER_PERSON_HOUR, 3600_000, now) || !underLimit('hall-wishes', HALL_WISHES_PER_HOUR, 3600_000, now)) return send(c, { t: 'wishDenied', reason: 'busy' });
        noteHit(`hall-wishes:${c.who}`, now);
        noteHit('hall-wishes', now);
      }
      c.lastWish = now;
      lastWishBy.set(c.who, now);
      // The garden, when full: take down the oldest lantern and reuse its hook.
      if (slot === undefined) {
        const oldest = onBoard().reduce((a, b) => (a.at <= b.at ? a : b));
        wishes.delete(oldest.id);
        broadcast({ t: 'wishRemoved', id: oldest.id });
        slot = oldest.slot;
      }
      const color = Number.isInteger(msg.color) && msg.color >= 0 && msg.color < WISH_COLOURS ? msg.color : 0;
      const wish: StoredWish = { id: randomUUID().slice(0, 12), board, slot, title, text, color, name: c.account.name || c.info.name, at: now, owner: c.who }; // (the account's name: not whatever the socket says)
      wishes.set(wish.id, wish);
      saveWishes();
      broadcast({ t: 'wishAdded', wish: pub(wish) });
      break;
    }
    case 'wishEdit': {
      const w = typeof msg.id === 'string' ? wishes.get(msg.id) : undefined;
      if (!w || w.owner !== c.who) return;
      const title = sanitizeText(msg.title, WISH_TITLE_MAX), text = sanitizeText(msg.text, WISH_TEXT_MAX);
      if (!title) return send(c, { t: 'wishDenied', reason: 'empty' });
      if (isBlocked(`${title} ${text}`)) return send(c, { t: 'wishDenied', reason: 'blocked' });
      if (!underLimit(`wish-edit:${c.who}`, 30, 3600_000)) return send(c, { t: 'wishDenied', reason: 'busy' });
      noteHit(`wish-edit:${c.who}`);
      const color = Number.isInteger(msg.color) && msg.color >= 0 && msg.color < WISH_COLOURS ? msg.color : w.color;
      w.title = title;
      w.text = text;
      w.color = color;
      saveWishes();
      broadcast({ t: 'wishUpdated', wish: pub(w) });
      break;
    }
    case 'wishDelete': {
      const w = typeof msg.id === 'string' ? wishes.get(msg.id) : undefined;
      if (!w || w.owner !== c.who || blessings.has(w.id)) return; // (not while it's off the wall in someone's hands)
      if (!underLimit(`wish-delete:${c.who}`, WISH_DELETES_PER_HOUR, 3600_000)) return;
      noteHit(`wish-delete:${c.who}`);
      wishes.delete(w.id);
      broadcast({ t: 'wishRemoved', id: w.id });
      saveWishes();
      break;
    }
    case 'bless': {
      const w = typeof msg.id === 'string' ? wishes.get(msg.id) : undefined;
      if (!w || w.board === 'garden') return;
      const b = blessings.get(w.id);
      if (msg.done) return b?.by === c.id ? endBlessing(w.id, Date.now() - b.since >= BLESS_MIN_MS) : undefined;
      if (b || [...blessings.values()].some((x) => x.by === c.id)) return; // in someone's hands already; one at a time
      if (Date.now() - c.lastBless < BLESS_GAP_MS) return;
      c.lastBless = Date.now();
      const taken = new Set([...blessings.values()].filter((x) => x.board === w.board).map((x) => x.spot));
      const spot = [...Array(BLESS_SPOTS).keys()].find((i) => !taken.has(i)) ?? taken.size % BLESS_SPOTS; // all taken: share
      blessings.set(w.id, { by: c.id, spot, board: w.board ?? '', since: Date.now() });
      broadcast({ t: 'blessing', id: w.id, by: c.id, spot });
      break;
    }
    case 'report': {
      if (!c.account) return; // (signed-in only: guests' reports, from forged or borrowed addresses, could take any wish down)
      const w = typeof msg.id === 'string' ? wishes.get(msg.id) : undefined;
      // A report is kept as who|address-hash: neither the same account (from anywhere) nor the same address (under
      // several accounts) counts twice. (Older reports are a bare address hash.)
      const mine = new Set([c.who, c.ipWho]);
      if (!w || mine.has(w.owner ?? '') || w.reports?.some((r) => r.split('|').some((k) => mine.has(k)))) return;
      if (!underLimit(`report:${c.who}`, REPORTS_PER_HOUR, 3600_000) || !underLimit(`report:${c.ipWho}`, REPORTS_PER_HOUR, 3600_000)) return;
      noteHit(`report:${c.who}`);
      if (c.ipWho !== c.who) noteHit(`report:${c.ipWho}`);
      w.reports = [...(w.reports ?? []), c.who === c.ipWho ? c.who : `${c.who}|${c.ipWho}`];
      if (w.reports.length >= REPORTS_TO_REMOVE) {
        wishes.delete(w.id);
        broadcast({ t: 'wishRemoved', id: w.id });
        console.log(`[wishes] took down ${w.id} after ${w.reports.length} reports`);
      }
      saveWishes();
      break;
    }
    case 'feed': {
      if (typeof msg.deer !== 'string' || !ID_RE.test(msg.deer)) return;
      const now = Date.now();
      if (now - c.lastFeed < 800) return;
      // The fruit they offered, or whatever else they're carrying.
      const fruit = isFruit(msg.fruit) && c.inventory[msg.fruit] ? msg.fruit : FRUITS.find((f) => c.inventory[f]);
      if (!fruit) return;
      c.lastFeed = now;
      c.inventory[fruit]!--;
      broadcast({ t: 'fed', deer: msg.deer, by: c.id, fruit });
      break;
    }
    case 'pick': {
      if (!isFruitId(msg.fruit)) return; // (only fruit growing in the orchard, each its own kind)
      const kind = FRUIT_ID_RE.exec(msg.fruit)![1] as Fruit;
      const now = Date.now();
      const at = picked.get(msg.fruit);
      if (at !== undefined && now - at < FRUIT_REGROW_MS) return send(c, { t: 'pickDenied', fruit: msg.fruit, reason: 'gone' });
      if (inventoryCount(c) >= INVENTORY_MAX) return send(c, { t: 'pickDenied', fruit: msg.fruit, reason: 'full' });
      if (at === undefined && picked.size >= MAX_TRACKED_FRUIT) return;
      picked.set(msg.fruit, now);
      c.inventory[kind] = (c.inventory[kind] ?? 0) + 1;
      broadcast({ t: 'picked', fruit: msg.fruit, by: c.id });
      break;
    }
    case 'pickFlower': {
      if (!isFlowerId(msg.plant) || !isFlower(msg.flower)) return; // (a bed in the flower garden, a plant within its count)
      const now = Date.now();
      const at = flowersPicked.get(msg.plant);
      if (at !== undefined && now - at < FLOWER_REGROW_MS) return send(c, { t: 'flowerDenied', plant: msg.plant, reason: 'gone' });
      if (Object.values(c.flowers).reduce((a, b) => a + (b ?? 0), 0) >= INVENTORY_MAX) return send(c, { t: 'flowerDenied', plant: msg.plant, reason: 'full' });
      if (at === undefined && flowersPicked.size >= MAX_TRACKED_FLOWERS) return;
      flowersPicked.set(msg.plant, now);
      c.flowers[msg.flower] = (c.flowers[msg.flower] ?? 0) + 1;
      broadcast({ t: 'flowerPicked', plant: msg.plant, flower: msg.flower, by: c.id });
      break;
    }
    case 'drawWater': {
      const now = Date.now();
      if (now - c.lastWater < 500) return;
      c.lastWater = now;
      if (c.water >= 1) return send(c, { t: 'waterDenied', reason: 'carrying' }); // (one bowl at a time)
      c.water = 1;
      send(c, { t: 'water', n: c.water });
      break;
    }
    case 'pourWater': {
      c.water = 0;
      send(c, { t: 'water', n: 0 });
      break;
    }
    case 'offer': {
      if (typeof msg.hall !== 'string' || !OFFERING_HALL_IDS.has(msg.hall)) return; // (a real hall's table, or the stupa court's burner)
      const now = Date.now();
      if (now - c.lastOffer < 800) return;
      // Drop what's gone (burnt-out incense, fruit and water past their hour) as we go, so the list stays small and their places free up.
      const list = (offerings.get(msg.hall) ?? []).filter((o) => offeringLive(o.kind, now - o.at));
      const added: Omit<Offering, 'ago'>[] = [];
      const count = (kind: Offering['kind']) => list.filter((o) => o.kind === kind).length;
      if (msg.kind === 'incense') { // (INCENSE_PER_DAY_PER_HALL a person: one alone can't keep every hall's bowl full)
        if (leftToday('incense', c.who, msg.hall, now) <= 0) return send(c, { t: 'offerDenied', reason: 'daily' });
        if (count('incense') >= MAX_INCENSE_PER_HALL) return send(c, { t: 'offerDenied', reason: 'full' });
        countToday('incense', c.who, msg.hall, 1);
        added.push({ id: `o${++offeringSeq}`, kind: 'incense' });
      } else if (msg.kind === 'fruit' && Array.isArray(msg.fruits)) {
        // The whole basket at once, as much as there's room for on the plates and as this person may still offer here today.
        let room = MAX_FRUIT_PER_HALL - count('fruit');
        const allowed = leftToday('fruit', c.who, msg.hall, now);
        const have = { ...c.inventory };
        let wanted = 0;
        for (const f of msg.fruits.slice(0, INVENTORY_MAX)) {
          if (!isFruit(f) || !have[f]) continue;
          have[f]!--;
          wanted++;
          if (room <= 0 || added.length >= allowed) continue;
          c.inventory[f]!--;
          room--;
          added.push({ id: `o${++offeringSeq}`, kind: 'fruit', fruit: f });
        }
        if (!added.length) return send(c, { t: 'offerDenied', reason: !wanted ? 'noFruit' : allowed <= 0 ? 'daily' : 'full' });
        countToday('fruit', c.who, msg.hall, added.length);
        if (added.length < wanted && added.length >= allowed) send(c, { t: 'offerPartial', hall: msg.hall, offered: added.length, kept: wanted - added.length }); // (the rest stays in the basket)
      } else if (msg.kind === 'flower' && Array.isArray(msg.flowers)) {
        // Into the vases, as many as there's room for and as this person may still offer here today (the rest stay in hand).
        let room = MAX_FLOWERS_PER_HALL - count('flower'), wanted = 0;
        const allowed = leftToday('flower', c.who, msg.hall, now), have = { ...c.flowers };
        for (const f of msg.flowers.slice(0, INVENTORY_MAX)) {
          if (!isFlower(f) || !have[f]) continue;
          have[f]!--;
          wanted++;
          if (room <= 0 || added.length >= allowed) continue;
          c.flowers[f]!--;
          room--;
          added.push({ id: `o${++offeringSeq}`, kind: 'flower', flower: f });
        }
        if (!added.length) return send(c, { t: 'offerDenied', reason: !wanted ? 'noFlower' : allowed <= 0 ? 'daily' : 'full' });
        countToday('flower', c.who, msg.hall, added.length);
        if (added.length < wanted && added.length >= allowed) send(c, { t: 'offerPartial', hall: msg.hall, offered: added.length, kept: wanted - added.length });
      } else if (msg.kind === 'water') {
        if (c.water < 1) return send(c, { t: 'offerDenied', reason: 'noWater' });
        if (leftToday('water', c.who, msg.hall, now) <= 0) return send(c, { t: 'offerDenied', reason: 'daily' });
        if (count('water') >= MAX_WATER_PER_HALL) return send(c, { t: 'offerDenied', reason: 'full' });
        c.water = 0;
        countToday('water', c.who, msg.hall, 1);
        added.push({ id: `o${++offeringSeq}`, kind: 'water' });
      } else return;
      c.lastOffer = now;
      offerings.set(msg.hall, [...list, ...added.map((o) => ({ ...o, at: now }))]);
      for (const o of added) broadcast({ t: 'offered', hall: msg.hall, offering: { ...o, ago: 0 }, by: c.id });
      if (msg.kind === 'water') send(c, { t: 'water', n: 0 });
      break;
    }
  }
}

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MSG_BYTES });
/** A socket from our own page: its Origin (browsers always send one) names the host it connects to, or both are this
 * machine (Vite's dev proxy). No Origin: not a browser, let through (the limits still apply). */
function ourOrigin(req: http.IncomingMessage) {
  const origin = req.headers.origin;
  if (!origin) return true;
  let host: string;
  try {
    host = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const hosts = [req.headers.host, String(req.headers['x-forwarded-host'] ?? '').split(',')[0].trim()].filter(Boolean).map((h) => h!.toLowerCase());
  const loopback = (h: string) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h);
  return hosts.includes(host) || (loopback(host) && hosts.some(loopback));
}
// The upgrade waits for the cookie's account (only when there is a cookie), so it's known before the first message.
server.on('upgrade', (req, socket, head) => {
  if ((req.url ?? '').split('?')[0] !== '/ws') return void socket.destroy();
  socket.on('error', () => {});
  if (!ourOrigin(req)) return void socket.destroy(); // (another site's page, opening sockets from its visitors' browsers)
  logIpShape(req);
  void auth.upgradeSession(req).then((s) => {
    if (s) upgradeSessions.set(req, s);
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
});

wss.on('connection', (ws, req) => {
  ws.on('error', () => ws.terminate()); // (a frame over MAX_MSG_BYTES, or a malformed one: without this, the whole server fell over)
  const ip = ipOf(req);
  const signedIn = upgradeSessions.get(req) ?? null;
  if ((connsByIp.get(ip) ?? 0) >= MAX_CONN_PER_IP || clients.size >= MAX_SOCKETS) return ws.close(1013, 'busy');
  connsByIp.set(ip, (connsByIp.get(ip) ?? 0) + 1);
  const c: Client = {
    id: randomUUID().slice(0, 8),
    ws,
    info: null,
    tr: [0, 0, 55, 0, 0, 0],
    dirty: false,
    seat: null,
    lastPush: 0,
    lastGwPress: 0,
    lastOffer: 0,
    lastStrike: 0,
    lastFlag: 0,
    lastWish: 0,
    lastFeed: 0,
    inventory: {},
    flowers: {},
    water: 0,
    lastWater: 0,
    lastSeat: 0,
    lastBless: 0,
    alive: true,
    msgWindowStart: Date.now(),
    msgCount: 0,
    who: signedIn ? `a:${signedIn.account.id}` : hashWho(ip),
    ipWho: hashWho(ip),
    ip,
    account: signedIn && { id: signedIn.account.id, name: signedIn.account.name, verified: signedIn.account.verified },
    sess: signedIn?.sessHash ?? null,
  };
  clients.set(c.id, c);
  setTimeout(() => !c.info && ws.close(4002, 'no hello'), HELLO_TIMEOUT_MS);

  ws.on('pong', () => (c.alive = true));
  ws.on('message', (raw) => {
    const now = Date.now();
    if (now - c.msgWindowStart > 1000) {
      c.msgWindowStart = now;
      c.msgCount = 0;
    }
    if (++c.msgCount > MAX_MSGS_PER_SEC) return;
    try {
      handle(c, JSON.parse(raw.toString()) as ClientMsg);
    } catch {
      /* ignore malformed */
    }
  });
  ws.on('close', () => {
    for (const [id, b] of blessings) if (b.by === c.id) endBlessing(id, false);
    const n = (connsByIp.get(c.ip) ?? 1) - 1;
    if (n > 0) connsByIp.set(c.ip, n);
    else connsByIp.delete(c.ip);
    releaseSeat(c);
    for (const w of greatWheels.values()) w.sim.remove(c.id);
    clients.delete(c.id);
    if (c.info && c.placed) broadcast({ t: 'leave', id: c.id });
  });
});

// Position snapshots
setInterval(() => {
  const tr: Record<string, Transform> = {};
  let any = false;
  for (const c of clients.values()) {
    if (c.info && c.placed && c.dirty) {
      tr[c.id] = c.tr;
      c.dirty = false;
      any = true;
    }
  }
  if (any) broadcast({ t: 'snap', tr });
}, 1000 / SNAPSHOT_HZ);

// A lantern held too long (a closed tab, a stalled client) goes back on its wall.
setInterval(() => {
  const now = Date.now();
  for (const [id, b] of blessings) if (now - b.since > BLESS_MAX_MS || !wishes.has(id)) endBlessing(id, false);
}, 3000);

// Every five hours: clear the offering tables (clients clear theirs on 'newDay').
setInterval(() => {
  const w = offeringWindow();
  if (w !== currentWindow) {
    currentWindow = w;
    offerings.clear();
    broadcast({ t: 'newDay' });
  }
}, 30_000);

// Drop dead connections; forget wheels that have stopped, fruit and flowers that have grown back, offerings that are gone.
setInterval(() => {
  const now = Date.now();
  for (const id of wheels.keys()) if (wheelSpeedNow(id, now) === 0) wheels.delete(id);
  for (const [id, at] of picked) if (now - at >= FRUIT_REGROW_MS) picked.delete(id);
  for (const [id, at] of flowersPicked) if (now - at >= FLOWER_REGROW_MS) flowersPicked.delete(id);
  for (const [hall, list] of offerings) { // (fruit and water past their hour, burnt-out incense: off the tables)
    const live = list.filter((o) => offeringLive(o.kind, now - o.at));
    if (!live.length) offerings.delete(hall);
    else if (live.length < list.length) offerings.set(hall, live);
  }
  for (const [k, at] of lastWishBy) if (now - at >= WISH_COOLDOWN_MS) lastWishBy.delete(k);
  for (const [k, list] of recent) if (!list.some((t) => now - t < 3600_000)) recent.delete(k);
  for (const c of clients.values()) {
    if (!c.alive) {
      c.ws.terminate();
      continue;
    }
    c.alive = false;
    c.ws.ping();
  }
}, 30_000);

server.headersTimeout = 15_000; // (a slow trickle of headers or a body doesn't hold a connection for minutes)
server.requestTimeout = 30_000;
server.listen(PORT, () => console.log(`Temple server listening on http://localhost:${PORT} (ws: /ws, offerings cleared every 5 h; temple time ${TEMPLE_TZ})`));
