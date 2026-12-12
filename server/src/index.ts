import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { gzipSync } from 'node:zlib';
import {
  FLAGS_PER_DAY,
  FLAG_STATIONS,
  FLAG_STATION_HOLD_MS,
  COLOR_RE,
  DEFAULT_TEMPLE_TZ,
  ID_RE,
  PROTOCOL_VERSION,
  FRUIT_PER_DAY_PER_HALL,
  DEER_MEALS_PER_DAY,
  FLOWERS_PER_DAY_PER_HALL,
  INCENSE_PER_DAY_PER_HALL,
  WATER_PER_DAY_PER_HALL,
  INVENTORY_MAX,
  MAX_FLOWERS_PER_HALL,
  MAX_FRUIT_PER_HALL,
  MAX_INCENSE_PER_HALL,
  WATER_DROP_MS,
  WATER_FIFTHS,
  ALMOND_MAX,
  MAX_PERFUME_PER_HALL,
  PERFUME_CARRY_MAX,
  WATER_CARRY_MAX,
  FLOWERS_CARRY_MAX,
  PERFUME_MORTARS,
  PERFUME_PER_DAY_PER_HALL,
  isFlower,
  stillOffered,
  crowdTable,
  CROWDED,
  type HeldOffering,
  type Flower,
  SNAPSHOT_HZ,
  WHEEL_MAX,
  WHEEL_PUSH,
  WHEEL_PUSH_COOLDOWN_MS,
  isFruit,
  FRUITS,
  FLOWERS,
  isTransform,
  wheelSpeedAfter,
  type Fruit,
  type Offering,
  MAX_NAME_LEN,
  sanitizeName,
  sanitizeText,
  WISH_COLOURS,
  WISH_COOLDOWN_MS,
  WISH_SLOTS,
  HALL_WISH_SLOTS,
  WISH_TEXT_MAX,
  WORLDS,
  WORLD_MAX,
  WISH_TITLE_MAX,
  wishTtlMs,
  isTestName,
  BLESS_AGAIN_MS,
  BLESS_SPOTS,
  type Wish,
  type ClientMsg,
  type PlayerInfo,
  type ServerMsg,
  type Transform,
  type WelcomeMsg,
} from '../../shared/protocol';
import {
  CROPS_BAN_PER_DAY, CROPS_WARN_PER_DAY, FLOWER_GROW_MS, FLOWER_PICKS, FLOWER_PLANTS_PER_DAY, FLOWER_PLOTS, TREE_FRUIT, TREE_PLANTS_PER_DAY, TREE_GROW_MS, TREE_PLOTS, TREE_SEEDS, isSeed, isTreeSeed, plotKind, plotStage, seedCost, seedsMax,
  type GardenPlot, type Purse, type Seed,
} from '../../shared/garden';
import { BIN_SNAP, BIN_TICK, BIN_WORLD, CROWD_MS, SNAP_ENTRY, VIEW_MAX, VIEW_NEAR, VIEW_R, VIEW_R_OUT, crowdCell, writeCrowd, writeSnapEntry } from '../../shared/view';
import { GW_AT, GW_IDS, GW_MAX_PRESS_HZ, GreatWheelSim, isGwId, type GreatWheelState } from '../../shared/greatWheel';
import { FLAG_COLOURS, FLAG_LINES_N, FLAG_ORDER, flagSlots } from '../../shared/flagRing';
import { isBlocked, isBlockedName } from '../../shared/moderation';
import { AFTER_MIN, EARLY_MIN, LIVE_SESSIONS, OVERRUN_MIN, SESSION_TZ, allSessions, nextSitting, noticeSitting, openSitting, parseSession, sessionHalls, setPostedSessions, sittings, type LiveSession, type RoomJoin, type Sitting } from '../../shared/rooms';
import { OFFERING_HALL_IDS, WISH_BOARDS, isWheelId } from '../../shared/ids';
import { NEWS_BODY_MAX, NEWS_MAX, NEWS_TITLE_MAX, announcementOver, type Announcement, type Texts } from '../../shared/news';
import { openStore } from './store';
import { createAuth, type AuthSession } from './auth';
import { mailStatus } from './mail';

const PORT = Number(process.env.PORT ?? 8787);
const MAX_MSG_BYTES = 2048;
const MAX_MSGS_PER_SEC = 40;
/** Sockets from one address (a family or a class on one network still fits; a gathering on one Wi-Fi may need more:
 * MAX_CONN_PER_IP in Render's environment) and in all. */
const MAX_CONN_PER_IP = Math.max(1, Number(process.env.MAX_CONN_PER_IP) || 40);
const MAX_SOCKETS = WORLDS * WORLD_MAX + 50; // (every world full, and some still saying hello)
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
/** Read-only key for bug / OOM debugs (GET /api/debugs, /api/bugs, /debugs). Does not allow remove-wish or notices. */
const DEBUGS_KEY = process.env.DEBUGS_KEY ?? '';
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
  '.webmanifest': 'application/manifest+json', // (the temple on a phone's home screen: client/public/manifest.webmanifest)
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
  if (req.url === '/api/news' || req.url?.startsWith('/api/news?')) return void newsRoute(req, res);
  if (req.url === '/api/sessions' || req.url?.startsWith('/api/sessions?')) return void sessionsRoute(req, res);
  if (req.method === 'POST' && req.url?.startsWith('/api/room?')) return void setRoom(req, res);
  if (req.method === 'GET' && req.url?.startsWith('/api/room/join?')) return void roomJoin(req, res);
  if (req.method === 'POST' && req.url === '/api/reset-flags') return resetFlagCounts(req, res);
  if (req.method === 'POST' && req.url?.startsWith('/api/unban')) return void unban(req, res);
  if (req.method === 'GET' && req.url?.startsWith('/api/bans')) return void listBans(req, res);
  if (req.method === 'GET' && req.url === '/api/mail') return void (isAdmin(req) ? res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(mailStatus())) : res.writeHead(403).end()); // (what became of the mail: see mail.ts)
  if (req.method === 'GET' && req.url === '/api/traffic') return void (isAdmin(req) ? res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(trafficReport(), null, 1)) : res.writeHead(403).end());
  if (req.method === 'POST' && req.url?.startsWith('/api/plant')) return plantByHand(req, res);
  if (req.method === 'POST' && req.url?.startsWith('/api/pull')) return pullByHand(req, res);
  if (req.method === 'GET' && req.url === '/api/profile') return void profile(req, res);
  if (req.method === 'POST' && req.url === '/api/bug') return void bugReport(req, res);
  if (req.method === 'GET' && req.url === '/api/bugs') {
    if (!canReadDebugs(req)) return void res.writeHead(403).end();
    return void res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(bugs));
  }
  if (req.method === 'GET' && (req.url === '/api/debugs' || req.url?.startsWith('/api/debugs?'))) return void listDebugs(req, res);
  if (req.method === 'GET' && (req.url === '/debugs' || req.url?.startsWith('/debugs?'))) return void serveDebugsPage(res);
  if (req.url === '/api/status') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    // each world's: present, those actually in it (placed, so others can see them; testers go unseen, so aren't
    // counted); full, when every joined connection fills its places. And the whole temple's (for older pages).
    const each = worlds.map((w) => ({ present: w.present(), max: WORLD_MAX, full: w.joined() >= WORLD_MAX }));
    res.end(JSON.stringify({ present: each.reduce((a, w) => a + w.present, 0), max: WORLDS * WORLD_MAX, full: each.every((w) => w.full), worlds: each }));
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
  const etag = etagOf(file, st), rel = path.relative(STATIC_DIR, file);
  // JSON manifests: no-store so a new chant/sutra list isn't stuck behind a disk cache after deploy.
  // Hashed JS/CSS: immutable. Other assets (audio, models): a day, then re-check (URLs also carry ?v=build).
  const cache = rel === 'index.html' || rel.endsWith('.json') ? 'no-store' :
    /^assets[\\/][^\\/]+-[A-Za-z0-9_-]{8}\.(js|css)$/.test(rel) ? 'public, max-age=31536000, immutable' : 'public, max-age=86400, stale-while-revalidate=604800';
  const head = { etag, 'last-modified': st.mtime.toUTCString(), 'cache-control': cache };
  if (req.headers['if-none-match'] === etag) return void (served.notModified++, res.writeHead(304, head).end());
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
    countServed(rel, end - start + 1);
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...head, 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size });
  if (req.method === 'HEAD') return void res.end();
  countServed(rel, size);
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
  /**
   * Almonds in the hand (0 or ALMOND_MAX), bottles of perfume carried, and the perfume being made: 0 nothing in the
   * mortar, 1 the almond in, 2 the flower too (`perfumeFlower`: which). The perfume being made is the person's, not the
   * mortar's: it waits while they're away from the hut, and is taken up again at whichever mortar they come back to.
   */
  almond: number;
  /** The bottles of perfume carried: the flower each was made with. */
  perfumes: Flower[];
  /** Where the carried things above (and the perfume being made) are kept: the account's hands, shared by its tabs (see Hands); a guest's own. */
  hands: Hands;
  perfumeStage: 0 | 1 | 2;
  perfumeFlower: Flower | null;
  /** The mortar in the perfume hut this person is at (-1: none). */
  mortar: number;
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
  /** The account's seeds and spent merit, as last read or changed (shared/garden.ts), and whether a change is being saved now (one at a time). */
  purse: Purse | null;
  pursing: boolean;
  /** Their browser unpacks gzip: the welcome's lanterns and offerings come packed (view.ts BIN_WORLD). */
  gz: boolean;
  /** A tester (isTestName): sees everyone, is shown to no one. */
  tester: boolean;
  /** The number their moves carry in others' BIN_SNAP frames (unique among those connected). */
  n: number;
  /** One more with every move they send: someone shown them is sent it when what they had is older. */
  ver: number;
  /** Whom they're shown (see view.ts), and the `ver` of each they were last sent. */
  view: Map<Client, number>;
  /** Where they stood when their view was last worked out. */
  viewX: number;
  viewZ: number;
  /** Text messages for them waiting for the next tick, then sent together in one frame, in order. */
  out: string[];
  /** (refreshView's scratch mark: chosen this time.) */
  mark: number;
}

/** Everyone connected, in every world (accounts signing in or out reach them all). */
const allClients = new Map<string, Client>();

/** What's been sent (for the [load] line in the log). */
const traffic = { bytes: 0, frames: 0 };
/**
 * Everything this server has sent since it started, by kind: Render bills every byte it sends (5 GB a month on Hobby,
 * then by the GB), the live connections' as well as the files'. The files by folder (and the page's own bundles, the
 * page), the 50 that sent most, how many were answered "not changed" (no body), and the live connections' (with a
 * rough allowance for each frame's wrapping on the wire). GET /api/traffic with the admin key; an hourly [traffic] line.
 */
const served = { since: Date.now(), kinds: new Map<string, { bytes: number; n: number }>(), files: new Map<string, number>(), notModified: 0, wsBytes: 0, wsFrames: 0 };
function countServed(rel: string, bytes: number) {
  const parts = rel.split(/[\\/]/);
  const kind = rel === 'index.html' ? 'page' : parts[0] === 'assets' && parts.length === 2 ? 'bundles (js, css)' : parts.slice(0, Math.min(2, parts.length - 1)).join('/') || parts[0];
  const k = served.kinds.get(kind) ?? { bytes: 0, n: 0 };
  k.bytes += bytes, k.n++;
  served.kinds.set(kind, k);
  if (served.files.has(rel) || served.files.size < 2000) served.files.set(rel, (served.files.get(rel) ?? 0) + bytes);
}
/** The server's own requests out (the store's saves, Zoom's checks, mail, sign-in checks): billed as sent too. Counted
 * by where they go: what's sent (the body, the address, and a rough allowance for headers and TLS); answers come in free. */
const outbound = new Map<string, { bytes: number; n: number }>();
{
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    try {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url), b = init?.body;
      const n = (typeof b === 'string' ? Buffer.byteLength(b) : b instanceof Uint8Array ? b.byteLength : 0) + u.href.length + 400;
      const o = outbound.get(u.host) ?? { bytes: 0, n: 0 };
      (o.bytes += n), o.n++;
      outbound.set(u.host, o);
    } catch { /* (counting only: never in the way of the request) */ }
    return realFetch(input, init);
  }) as typeof fetch;
}
const WS_WRAP = 60; // (bytes a frame takes on the wire beyond its payload, roughly: its header, TLS's, TCP/IP's)
function trafficReport() {
  const MB = (b: number) => Math.round(b / 1e4) / 100, h = (Date.now() - served.since) / 3.6e6;
  const files = [...served.kinds.values()].reduce((a, k) => a + k.bytes, 0), ws = served.wsBytes + served.wsFrames * WS_WRAP;
  const out = [...outbound.values()].reduce((a, o) => a + o.bytes, 0);
  return {
    since: new Date(served.since).toISOString(), hours: Math.round(h * 100) / 100,
    totalMB: MB(files + ws + out), perDayMB: h > 0.05 ? MB(((files + ws + out) / h) * 24) : null,
    filesMB: MB(files), liveMB: MB(ws), liveFrames: served.wsFrames, outMB: MB(out), notChanged: served.notModified,
    out: [...outbound].sort((a, b) => b[1].bytes - a[1].bytes).map(([host, o]) => ({ host, MB: MB(o.bytes), n: o.n })),
    kinds: [...served.kinds].sort((a, b) => b[1].bytes - a[1].bytes).map(([kind, k]) => ({ kind, MB: MB(k.bytes), n: k.n })),
    top: [...served.files].sort((a, b) => b[1] - a[1]).slice(0, 50).map(([file, b]) => ({ file, MB: MB(b) })),
  };
}
setInterval(() => {
  const t = trafficReport();
  console.log(`[traffic] ${t.hours} h since start: ${t.totalMB} MB (files ${t.filesMB}: ${t.kinds.slice(0, 5).map((k) => `${k.kind} ${k.MB}`).join(', ')}; live ${t.liveMB}; own requests ${t.outMB}) · ~${t.perDayMB} MB a day`);
}, 3600_000);
/** A file's ETag by its content (kept while its size and time stand): by its time, as before, every deploy (a fresh
 * copy of every file) made browsers fetch again in full what they already had. */
const etags = new Map<string, { key: string; tag: string }>();
function etagOf(file: string, st: fs.Stats) {
  const key = `${st.size}-${st.mtimeMs}`, had = etags.get(file);
  if (had?.key === key) return had.tag;
  const tag = `W/"${createHash('sha1').update(fs.readFileSync(file)).digest('base64url').slice(0, 20)}"`;
  etags.set(file, { key, tag });
  return tag;
}
// ---------- Wish lanterns (kept in the store: Upstash Redis when configured, else a JSON file; see store.ts) ----------
const DATA_DIR = process.env.DATA_DIR ?? path.resolve(here, '../data');
const store = openStore(DATA_DIR);

/**
 * A stored value read surely: the store out of reach for a moment (at boot, as a deploy starts) must not look like
 * "nothing saved", or the next save writes an empty start over what's kept. Five tries, then it throws.
 */
// (once a load has failed every try, the store is taken for down and the rest try once each: with 14 keys loaded one
// after another, five tries apiece kept a server restarted during an outage from listening for a quarter of an hour)
let storeDown = false;
async function loadSure(key: string, what: string): Promise<string | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      const v = await store.load(key);
      storeDown = false;
      return v;
    } catch (e) {
      if (attempt >= (storeDown ? 1 : 5)) throw ((storeDown = true), e);
      console.warn(`[${what}] load failed (attempt ${attempt}): trying again`, (e as Error).message);
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}
/** Every saver's "save now", for a shutdown (see the SIGTERM handler at the end). */
const savers = new Set<() => Promise<void>>();
/*
 * A deploy's overlap. The new server loads every list while the old one is still taking lamps, flags and offerings for
 * a few seconds more, and saving them as it closes (its SIGTERM). Each list is saved as one value, so the new one's
 * first save wrote over all that. So the new one saves nothing till it has caught up: 15 s after its first visitor (the
 * old one had its SIGTERM as the visitors came over, and is gone within 8 s), or two minutes after it started, it reads
 * each list again and takes in what it didn't have (each keeper's `merge`), then saves.
 */
let caughtUp = false;
const catchers: { what: string; key: () => string; merge: (stored: string | null) => boolean; mark: () => void; kick: () => void }[] = [];
let catching: Promise<void> | null = null;
function catchUp() {
  return (catching ??= (async () => {
    const changed: boolean[] = [];
    for (const c of catchers) {
      try {
        changed.push(c.merge(await store.load(c.key())));
      } catch (e) {
        changed.push(false);
        console.warn(`[${c.what}] catch-up read failed: what's here is saved as it is`, (e as Error).message);
      }
    }
    caughtUp = true;
    catchers.forEach((c, i) => (changed[i] ? c.mark() : c.kick()));
    console.log(`[server] caught up with the store: ${changed.filter(Boolean).length} of ${catchers.length} lists had more from the server before`);
  })());
}
let catchUpArmed = false;
/** A visitor came: catch up 15 s on (the first one only). */
function armCatchUp() {
  if (catchUpArmed) return;
  catchUpArmed = true;
  setTimeout(() => void catchUp(), 15_000).unref();
}
setTimeout(() => void catchUp(), 120_000).unref();
/** A JSON value, or `fallback` when there's none or it doesn't parse (a merge never throws over a damaged value). */
function parsed<T>(v: string | null, fallback: T): T {
  try {
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
/**
 * A value kept in the store: `mark()` it after a change and it's saved 2 s later (changes meanwhile go with it).
 * A failed save tries again 15 s later (before, one failed save was simply lost); saves never overlap (an older one
 * finishing last would win); and whatever's waiting is saved on shutdown. `enabled` false (its load failed): never
 * saved, so what's stored isn't overwritten.
 */
function keeper(key: () => string, what: string, value: () => string, enabled: () => boolean = () => true, merge: (stored: string | null) => boolean = () => false) {
  let timer: NodeJS.Timeout | null = null, dirty = false, chain: Promise<void> = Promise.resolve();
  const run = async () => {
    if (!dirty || !enabled() || !caughtUp) return; // (not caught up yet: kept, and saved once it is)
    dirty = false;
    try {
      await store.save(key(), value());
    } catch (e) {
      dirty = true;
      console.warn(`[${what}] save failed: trying again in 15 s`, (e as Error).message);
      timer ??= setTimeout(go, 15_000);
    }
  };
  const go = () => {
    timer = null;
    chain = chain.then(run);
  };
  savers.add(async () => {
    if (timer) clearTimeout(timer), (timer = null);
    chain = chain.then(run);
    await chain;
  });
  const mark = () => {
    dirty = true;
    timer ??= setTimeout(go, 2000);
  };
  catchers.push({ what, key, merge, mark, kick: () => dirty && mark() });
  return mark;
}
// Who hung flags when (account 'a:<id>' or a guest's address hash → times), for FLAGS_PER_DAY in any 24 hours. Kept in
// the store, so a restart or a deploy doesn't hand everyone a fresh day.
const FLAG_DAY_MS = 24 * 3600_000;
const flagGivers = new Map<string, number[]>();
let giversLoaded = false;
try {
  const now = Date.now(), saved = JSON.parse((await loadSure('flag-givers.json', 'flags')) ?? '{}') as Record<string, number[]>;
  for (const [who, times] of Object.entries(saved && typeof saved === 'object' ? saved : {})) {
    const recent = (Array.isArray(times) ? times : []).filter((t) => Number.isFinite(t) && now - t < FLAG_DAY_MS);
    if (recent.length) flagGivers.set(who, recent);
  }
  giversLoaded = true;
} catch (e) {
  console.warn('[flags] givers load failed: the daily limit starts afresh this run, and is not saved (what is kept stays)', (e as Error).message);
}
/** Flags `who` may still hang now, and when the next frees up (0 if some are left). */
function flagsLeft(who: string, now: number) {
  const recent = (flagGivers.get(who) ?? []).filter((t) => now - t < FLAG_DAY_MS);
  if (recent.length) flagGivers.set(who, recent);
  else flagGivers.delete(who);
  const left = Math.max(0, FLAGS_PER_DAY - recent.length);
  return { left, next: left > 0 ? 0 : Math.min(...recent) + FLAG_DAY_MS };
}
/** The givers kept (shared by every world: the day's number is a person's, wherever they hang them). */
const saveGivers = keeper(() => 'flag-givers.json', 'flags', () => {
  const now = Date.now();
  for (const who of [...flagGivers.keys()]) flagsLeft(who, now); // (drop what's older than a day)
  return JSON.stringify(Object.fromEntries(flagGivers));
}, () => giversLoaded, (stored) => { // (flags hung on the server before: each person's times, both servers')
  const now = Date.now();
  let more = false;
  for (const [who, times] of Object.entries(parsed<Record<string, unknown>>(stored, {}))) {
    const have = flagGivers.get(who) ?? [];
    const add = (Array.isArray(times) ? times : []).filter((t): t is number => Number.isFinite(t) && now - (t as number) < FLAG_DAY_MS && !have.includes(t as number));
    if (add.length) flagGivers.set(who, [...have, ...add].sort((a, b) => a - b)), (more = true);
  }
  return more;
});

// When each person (`who`) last finished a blessing that counted: another (of any lamp, in any world) BLESS_AGAIN_MS later.
const blessedAt = new Map<string, number>();
/** Who is blessing one now, in any world (one at a time a person: several tabs or worlds each held one, and all counted). */
const blessingNow = new Set<string>();
/** Whose blessing it is: an account's, or a guest's connection (a guest's address is shared by everyone behind it: a
 * campus, an office, a phone network; keyed by that, one guest's blessing made all of them wait). */
const blesser = (c: { account: unknown; who: string; id: string }) => (c.account ? c.who : `c:${c.id}`);

// ---------- The planted gardens' news: how many of an account's flowers were plucked and fruit picked by others that it
// hasn't been told of (and credited) yet: account id -> [flowers, fruit]. Told as it happens to one who is here, as they
// come in to one who wasn't; off the list once their page says it has them (gardenAck). Kept in the store. ----------
const gardenNews = new Map<string, [number, number]>();
let newsLoaded = false;
try {
  const saved = JSON.parse((await loadSure('garden-news.json', 'garden')) ?? '{}') as Record<string, unknown> | null;
  for (const [id, v] of Object.entries(saved && typeof saved === 'object' ? saved : {})) {
    if (Array.isArray(v) && Number.isInteger(v[0]) && Number.isInteger(v[1]) && (v[0] > 0 || v[1] > 0)) gardenNews.set(id, [Math.max(0, v[0]), Math.max(0, v[1])]);
  }
  newsLoaded = true;
} catch (e) {
  console.warn('[garden] news load failed: what is picked this run is told only to those here (what is kept stays)', (e as Error).message);
}
const saveNews = keeper(() => 'garden-news.json', 'garden', () => JSON.stringify(Object.fromEntries(gardenNews)), () => newsLoaded, (stored) => {
  const saved = parsed<Record<string, unknown> | null>(stored, null);
  if (!newsLoaded || !saved || typeof saved !== 'object') return false;
  let more = false;
  for (const [id, v] of Object.entries(saved)) {
    if (!Array.isArray(v) || !Number.isInteger(v[0]) || !Number.isInteger(v[1]) || gardenNews.has(id)) continue; // (one we have: ours is the later)
    gardenNews.set(id, [Math.max(0, v[0]), Math.max(0, v[1])]), (more = true);
  }
  return more;
});
/**
 * What an account carries: fruit, flowers, a jug of water, an almond, bottles of perfume, and a perfume half made. The
 * account's, not the tab's: saved under `hands:<account id>` (a few seconds after it changes, as the last of its tabs
 * closes, and at a shutdown), so leaving (the tab closed, another device, a restart, a deploy) doesn't empty the hands.
 * Tabs open at once on one account share the one set here (nothing doubled). Only accounts pick and carry.
 */
interface Hands {
  inventory: Partial<Record<Fruit, number>>;
  flowers: Partial<Record<Flower, number>>;
  water: number;
  almond: number;
  perfumes: Flower[];
  perfumeStage: 0 | 1 | 2;
  perfumeFlower: Flower | null;
}
const HAND_KEYS = ['inventory', 'flowers', 'water', 'almond', 'perfumes', 'perfumeStage', 'perfumeFlower'] as const;
const freshHands = (): Hands => ({ inventory: {}, flowers: {}, water: 0, almond: 0, perfumes: [], perfumeStage: 0, perfumeFlower: null });
/** The hands of accounts here now (or a moment ago), what was last saved of each ('' empty), and `noSave`: the store couldn't be read (what's saved isn't written over). */
const handsOf = new Map<string, { h: Hands; saved: string; at: number; noSave?: true; busy?: boolean }>();
const handsLoading = new Map<string, Promise<void>>();
const handsKey = (id: string) => `hands:${id}`;
function handsJson(h: Hands) {
  const any = Object.values(h.inventory).some((n) => n) || Object.values(h.flowers).some((n) => n) || h.water || h.almond || h.perfumes.length || h.perfumeStage;
  return any ? JSON.stringify(h) : '';
}
/** A saved set, checked: counts whole and not below 0, only real fruit and flowers. */
function readHands(raw: string | null): Hands {
  const h = freshHands();
  let v: Partial<Hands> | null = null;
  try { v = raw ? (JSON.parse(raw) as Partial<Hands>) : null; } catch { /* (unreadable: empty hands) */ }
  if (!v || typeof v !== 'object') return h;
  const n = (x: unknown, max: number) => (Number.isInteger(x) ? Math.max(0, Math.min(max, x as number)) : 0);
  for (const [k, c] of Object.entries(v.inventory ?? {})) if (isFruit(k) && n(c, 99)) h.inventory[k] = n(c, 99);
  for (const [k, c] of Object.entries(v.flowers ?? {})) if (isFlower(k) && n(c, 99)) h.flowers[k] = n(c, 99);
  h.water = n(v.water, 99), h.almond = n(v.almond, 99);
  h.perfumes = Array.isArray(v.perfumes) ? v.perfumes.filter(isFlower).slice(0, 99) : [];
  h.perfumeStage = v.perfumeStage === 1 || v.perfumeStage === 2 ? v.perfumeStage : 0;
  h.perfumeFlower = isFlower(v.perfumeFlower) ? v.perfumeFlower : null;
  if (h.perfumeStage === 2 && !h.perfumeFlower) h.perfumeStage = 1;
  return h;
}
/** An account's hands from the store, before its socket opens (once, whoever else is opening one for it). */
function loadHands(id: string) {
  const had = handsOf.get(id);
  if (had) return (had.at = Date.now()), Promise.resolve();
  let p = handsLoading.get(id);
  if (!p) {
    p = store.load(handsKey(id)).then(
      (raw) => void (handsOf.has(id) || handsOf.set(id, { h: readHands(raw), saved: raw ?? '', at: Date.now() })),
      (e) => { console.error('[hands] load failed', e); handsOf.has(id) || handsOf.set(id, { h: freshHands(), saved: '', at: Date.now(), noSave: true }); },
    ).finally(() => handsLoading.delete(id));
    handsLoading.set(id, p);
  }
  return p;
}
async function saveHands(id: string) {
  const e = handsOf.get(id), s = e && !e.noSave ? handsJson(e.h) : null;
  if (!e || s === null || s === e.saved) return;
  const was = e.saved;
  e.saved = s, (e.busy = true);
  try { await store.save(handsKey(id), s); } catch (err) { if (e.saved === s) e.saved = was; console.error('[hands] save failed', err); } // (tried again next round)
  e.busy = false;
}
/** Every few seconds: the hands that changed saved, and those of accounts gone (no tab open for a while) let go. */
setInterval(() => {
  const here = new Set<string>();
  for (const c of allClients.values()) if (c.account) here.add(c.account.id);
  const now = Date.now();
  for (const [id, e] of handsOf) {
    void saveHands(id);
    if (!here.has(id) && now - e.at > 30_000 && !e.busy && (e.noSave || e.saved === handsJson(e.h))) handsOf.delete(id); // (saved, and the save done)
    else if (here.has(id)) e.at = now;
  }
}, 4000);
savers.add(async () => void (await Promise.allSettled([...handsOf.keys()].map(saveHands))));
/** Someone else picked what `owner` ('a:<account id>') planted (`n` at once: a planting pulled up by hand, what was left on
 * it paid for): counted for them, and said at once if they're here (in any world). */
function gardenPicked(owner: string, tree: boolean, n = 1) {
  if (!owner.startsWith('a:') || n < 1) return;
  const id = owner.slice(2), cur = gardenNews.get(id) ?? [0, 0];
  cur[tree ? 1 : 0] += n;
  gardenNews.set(id, cur);
  saveNews();
  for (const c of allClients.values()) if (c.account?.id === id && c.info) return send(c, { t: 'gardenNews', flowers: tree ? 0 : n, fruit: tree ? n : 0, ...(n === 1 && { live: true as const }) }); // (one of their tabs: it's credited once)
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
/**
 * A count kept by a day of its own, not the temple's: its place ends '@YYYY-MM-DD' (the plantings, by the planter's own
 * day, see 'plant'), and that day isn't long past. Such a count stays through the temple's midnight, and is read back
 * after a restart whatever the temple's day is by then.
 */
const ownDayCount = (key: string, now: number) => {
  const m = /@(\d{4}-\d{2}-\d{2})$/.exec(key);
  return !!m && m[1] >= new Date(now - 2 * 86400_000).toISOString().slice(0, 10);
};
/**
 * The planter's own date, from the minutes their clock is ahead of UTC (sent with the planting; any real zone, -12 h to
 * +14 h), or the temple's where a page from before sends none. The temple's day turns at 4 in the afternoon in Taiwan:
 * counted by it, flowers planted in the evening still filled "today" the whole next morning.
 */
const plantersDay = (tzo: unknown, now: number) => (typeof tzo === 'number' && Number.isInteger(tzo) && tzo >= -720 && tzo <= 840 ? new Date(now + tzo * 60_000).toISOString().slice(0, 10) : templeDay(now));
const PER_DAY = { fruit: FRUIT_PER_DAY_PER_HALL, flower: FLOWERS_PER_DAY_PER_HALL, water: WATER_PER_DAY_PER_HALL, incense: INCENSE_PER_DAY_PER_HALL, perfume: PERFUME_PER_DAY_PER_HALL, plantFlower: FLOWER_PLANTS_PER_DAY, plantTree: TREE_PLANTS_PER_DAY, discard: CROPS_BAN_PER_DAY, deer: DEER_MEALS_PER_DAY } as const; // (plantFlower, plantTree: seeds planted, counted under the place 'garden@<the planter's own day>', see plantersDay; deer: a deer's meals, `who` the deer, the place its world, `w<n>`)
let fruitLoaded = false;
try {
  const saved = JSON.parse((await loadSure('fruit-today.json', 'fruit')) ?? '{}') as { day?: string; counts?: Record<string, number> } | null;
  if (saved?.counts && typeof saved.counts === 'object') for (const [k, n] of Object.entries(saved.counts)) if (Number.isFinite(n) && n > 0 && (saved.day === fruitDay || ownDayCount(k, Date.now()))) fruitToday.set(k, n);
  fruitLoaded = true;
} catch (e) {
  console.warn('[fruit] daily counts load failed: today starts afresh this run, and is not saved (what is kept stays)', (e as Error).message);
}
const saveFruitToday = keeper(() => 'fruit-today.json', 'fruit', () => JSON.stringify({ day: fruitDay, counts: Object.fromEntries(fruitToday) }), () => fruitLoaded, (stored) => {
  const saved = parsed<{ day?: string; counts?: Record<string, unknown> }>(stored, {});
  if (!saved?.counts || typeof saved.counts !== 'object') return false;
  const sameDay = saved.day === fruitDay, at = Date.now();
  let more = false; // (offered on the server before: the larger count of the two)
  for (const [k, n] of Object.entries(saved.counts)) if (typeof n === 'number' && (sameDay || ownDayCount(k, at)) && n > (fruitToday.get(k) ?? 0)) fruitToday.set(k, n), (more = true);
  return more;
});
/** How many more of `kind` `who` may offer at `hall` today (a new temple day clears every count). */
function leftToday(kind: keyof typeof PER_DAY, who: string, hall: string, now: number) {
  const d = templeDay(now);
  if (d !== fruitDay) {
    fruitDay = d;
    if (fruitToday.size) {
      for (const k of [...fruitToday.keys()]) if (!ownDayCount(k, now)) fruitToday.delete(k); // (the plantings, counted by the planter's own day, stay)
      saveFruitToday();
    }
  }
  return Math.max(0, PER_DAY[kind] - (fruitToday.get(`${kind}|${who}|${hall}`) ?? 0));
}
/** The halls where `who` has offered incense today, and how many sticks are left there (the rest: all of them). */
function incenseLeftOf(who: string, now: number) {
  const out: Record<string, number> = {};
  for (const hall of OFFERING_HALL_IDS) {
    const n = leftToday('incense', who, hall, now);
    if (n < INCENSE_PER_DAY_PER_HALL) out[hall] = n;
  }
  return out;
}
/** A deer's id, as the client names them (wildlife.ts: deer-<n>, one a range). */
const DEER_ID_RE = /^deer-\d{1,2}$/;
/** What each deer in world `w` has eaten today. */
function deerFedToday(w: number, now: number) {
  leftToday('deer', '', '', now); // (a new temple day: the counts cleared first)
  const out: Record<string, number> = {};
  for (const [k, n] of fruitToday) {
    const m = /^deer\|(deer-\d{1,2})\|w(\d+)$/.exec(k);
    if (m && Number(m[2]) === w) out[m[1]] = n;
  }
  return out;
}
function countToday(kind: keyof typeof PER_DAY, who: string, hall: string, n: number) {
  const key = `${kind}|${who}|${hall}`;
  fruitToday.set(key, (fruitToday.get(key) ?? 0) + n);
  saveFruitToday();
}

/** The salt that keeps the address hashes from being reversed; kept beside the lanterns so limits survive restarts. */
const SALT = await (async () => {
  try {
    const saved = await loadSure('salt', 'salt');
    if (saved) return saved;
  } catch {
    return randomBytes(16).toString('hex'); // store unreachable: limits just reset on restart (don't overwrite)
  }
  const s = randomBytes(16).toString('hex');
  await store.save('salt', s).catch(() => {});
  return s;
})();
const hashWho = (ip: string) => createHash('sha256').update(SALT + ip).digest('hex').slice(0, 16);
/** The visitor's address: CF-Connecting-IP, which Render's Cloudflare edge always sets (it replaces any a visitor sends:
 * the one that can't be forged; Render's logs show it on every request, the same as True-Client-IP and the single
 * X-Forwarded-For entry), else True-Client-IP, else the first X-Forwarded-For entry (forgeable), else the socket's. */
const ipOf = (req: http.IncomingMessage) =>
  String(req.headers['cf-connecting-ip'] ?? '').trim() || String(req.headers['true-client-ip'] ?? '').trim() || String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket.remoteAddress || '?';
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
    for (const c of allClients.values()) if (c.sess === sess) Object.assign(c, { account: null, sess: null, who: c.ipWho, hands: freshHands() }); // (the account's hands stay the account's)
  },
  onAccountChange: (a) => {
    for (const c of allClients.values()) if (c.account?.id === a.id) Object.assign(c.account, { name: a.name, verified: a.verified });
  },
  // A password reset signed the account out everywhere: its sockets carry on as guests.
  onSessionsEnded: (id) => {
    for (const c of allClients.values()) if (c.account?.id === id) Object.assign(c, { account: null, sess: null, who: c.ipWho, hands: freshHands() });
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

/** Bearer token from `authorization: Bearer <key>` only (one in the URL ends up in shell history and request logs). */
function bearerKey(req: http.IncomingMessage) {
  return /^Bearer (.+)$/i.exec(String(req.headers.authorization ?? ''))?.[1].trim() ?? '';
}
function keyMatches(got: string, want: string) {
  if (!want) return false;
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}
/** The admin key: remove-wish, notices, and (also) reading debugs. */
function isAdmin(req: http.IncomingMessage) {
  return keyMatches(bearerKey(req), ADMIN_KEY);
}
/** Read bug / OOM reports: DEBUGS_KEY, or ADMIN_KEY as a fallback. */
function canReadDebugs(req: http.IncomingMessage) {
  const got = bearerKey(req);
  return keyMatches(got, DEBUGS_KEY) || keyMatches(got, ADMIN_KEY);
}

/** An update announced to everyone (curl -X POST -H "authorization: Bearer $KEY" "https://<host>/api/notice?minutes=10";
 * minutes=0 takes it back): when it's due. */
let updateAt = 0;
function announce(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!isAdmin(req)) return res.writeHead(403).end();
  const q = new URL(req.url ?? '', 'http://x').searchParams;
  const minutes = Math.min(120, Math.max(0, Number(q.get('minutes') ?? 10) || 0));
  updateAt = minutes ? Date.now() + minutes * 60_000 : 0;
  for (const w of worlds) w.broadcast({ t: 'notice', kind: 'update', in: minutes * 60_000 });
  res.writeHead(200).end(minutes ? `announced: update in ${minutes} min to ${[...allClients.values()].filter((c) => c.info).length} players` : 'withdrawn');
}

// ---------- 寺院消息 notices, posted by hand with the admin key: on every news board and in their card, without a push
// (shared/news.ts). One at a time, as JSON: title and body a string, or one per language ({"zh-Hans": "…", "en": "…"});
// start and end ISO times with their offset; tz the zone they're set in; hall a hall's id (with a start: that hall's Zoom
// room opens for it, from 20 minutes before; zoom "B" account B's meeting, "none" no room); id an earlier one's, to replace it:
//   curl -X POST -H "authorization: Bearer $TEMPLE_ADMIN_KEY" -H "content-type: application/json" --data-binary @notice.json https://<host>/api/news
//   curl -X DELETE -H "authorization: Bearer $TEMPLE_ADMIN_KEY" "https://<host>/api/news?id=<id>"
//   curl https://<host>/api/news   (what's up: anyone, and every page)
// Kept in the store (news.json), the same in every world. An event drops off the boards by itself a day after it
// ends (the pages see to that), and from here a month after. Pages ask again every ten minutes and as a card opens: an
// ETag, so a 304 with nothing in it while nothing's changed. ----------
const NEWS_KEY = 'news.json';
let notices: Announcement[] = [], noticesTag = '"0"';
/** The live sessions added on the server (POST /api/sessions, below): sent with the notices. */
let postedSessions: LiveSession[] = [];
const SESSIONS_KEY = 'sessions.json', SESSIONS_MAX = 50;
/** Whether the kept sessions were read (till then, none changed: saving would lose them). */
let sessionsLoaded = false;
const retagNotices = () => (noticesTag = `"${createHash('sha1').update(JSON.stringify([notices, postedSessions])).digest('base64url').slice(0, 16)}"`);
const noticesReady = Promise.all([sessionsReady0(), store.load(NEWS_KEY)]).then(([, raw]) => raw).then(
  (raw) => {
    if (raw) notices = (JSON.parse(raw) as Announcement[]).filter((a) => a && typeof a.id === 'string');
    retagNotices();
  },
  (e) => console.warn('[news] not loaded:', e),
);
const NEWS_LANG = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;
/** A notice's text: one string, or one per language; `lines`, its line breaks kept (a body), else one line (a title). */
function noticeTexts(v: unknown, max: number, lines: boolean): Texts | null {
  const one = (x: unknown) => {
    if (typeof x !== 'string') return null;
    const clean = lines ? x.split(/\r?\n/).map((l) => sanitizeText(l, max)).join('\n').replace(/\n{3,}/g, '\n\n').trim() : sanitizeText(x, max);
    return [...clean].slice(0, max).join('') || null;
  };
  if (typeof v === 'string') return one(v);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 12)) {
    const text = NEWS_LANG.test(k) ? one(x) : null;
    if (text) out[k] = text;
  }
  return Object.keys(out).length ? out : null;
}
const noticeTime = (v: unknown) => (typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v)) ? v : undefined);
async function newsRoute(req: http.IncomingMessage, res: http.ServerResponse) {
  await noticesReady;
  if (req.method === 'GET') {
    const head = { etag: noticesTag, 'cache-control': 'no-cache' };
    if (req.headers['if-none-match'] === noticesTag) return void res.writeHead(304, head).end();
    return void res.writeHead(200, { ...head, 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ news: notices, sessions: postedSessions }));
  }
  if (!isAdmin(req) && !fromThisMachine(req)) return void res.writeHead(403).end(); // (a local dev run, from this machine: no key needed)
  const save = () => (retagNotices(), store.save(NEWS_KEY, JSON.stringify(notices)));
  if (req.method === 'DELETE') {
    const id = new URL(req.url ?? '', 'http://x').searchParams.get('id') ?? '', before = notices.length;
    notices = notices.filter((a) => a.id !== id);
    if (notices.length === before) return void res.writeHead(404).end('no such notice');
    try { await save(); } catch { return void res.writeHead(500).end('not saved'); }
    refreshHalls('a notice taken down');
    return void res.writeHead(200).end('removed');
  }
  if (req.method !== 'POST') return void res.writeHead(405).end();
  let body: Record<string, unknown>;
  try { body = await readSmallJson(req, 64 * 1024); } catch { return void res.writeHead(400).end('not JSON (or over 64 KB)'); }
  const title = noticeTexts(body.title, NEWS_TITLE_MAX, false), text = noticeTexts(body.body, NEWS_BODY_MAX, true);
  if (!title) return void res.writeHead(400).end('a title, please');
  const start = noticeTime(body.start), end = noticeTime(body.end);
  if ((body.start !== undefined && !start) || (body.end !== undefined && !end)) return void res.writeHead(400).end('start, end: ISO times with the offset, e.g. 2026-12-12T17:30:00-08:00');
  let tz: string | undefined;
  if (body.tz !== undefined) {
    try { tz = new Intl.DateTimeFormat('en', { timeZone: String(body.tz) }).resolvedOptions().timeZone; } catch { return void res.writeHead(400).end('tz: an IANA zone, e.g. America/Los_Angeles'); }
  }
  const hall = typeof body.hall === 'string' && /^[a-z]{2,20}$/.test(body.hall) ? body.hall : undefined;
  const zoom = body.zoom === 'B' || body.zoom === 'none' ? body.zoom : undefined;
  const old = typeof body.id === 'string' ? notices.find((a) => a.id === body.id) : undefined;
  const n: Announcement = {
    id: old?.id ?? randomUUID().slice(0, 8), title,
    ...(start ? { start } : {}), ...(end ? { end } : {}), ...(tz ? { tz } : {}), ...(hall ? { hall } : {}), ...(zoom ? { zoom } : {}), ...(text ? { body: text } : {}),
    at: old?.at ?? Date.now(),
  };
  const monthAgo = Date.now() - 30 * 86400_000;
  notices = [n, ...notices.filter((a) => a.id !== n.id && !announcementOver(a, monthAgo))].slice(0, NEWS_MAX);
  try { await save(); } catch { return void res.writeHead(500).end('not saved'); }
  refreshHalls('a notice');
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(n, null, 1));
}

// ---------- Live sessions added, changed and taken down by hand (the admin key), no push: kept in the store
// (sessions.json), after those in the code (shared/rooms.ts LIVE_SESSIONS); on every news board, their halls' rooms
// opened by them, as by those. One at a time, as JSON (shared/rooms.ts parseSession says what it takes, and what's wrong):
//   curl -X POST -H "authorization: Bearer $TEMPLE_ADMIN_KEY" -H "content-type: application/json" \
//     --data '{"id":"marici-sat","hall":"baosheng","minutes":60,"weekly":[6],"at":"19:30","title":{"en":"Marīcī practice","zh-Hant":"摩利支天共修"}}' \
//     https://<host>/api/sessions
//   (once: "2026-12-14 10:00" in place of weekly and at; times the temple's, Los Angeles; zoom "B": account B's meeting;
//   the same id again: that one changed. It answers with the session and when it's next held, to check.)
//   curl -X DELETE -H "authorization: Bearer $TEMPLE_ADMIN_KEY" "https://<host>/api/sessions?id=marici-sat"
//   curl https://<host>/api/sessions   (anyone: the sessions, and every room to open in the next two weeks, from the
//   sessions and from the board's notices that give a hall and a time)
function sessionsReady0() {
  return store.load(SESSIONS_KEY).then(
    (raw) => {
      const list = raw ? (JSON.parse(raw) as unknown[]) : [];
      postedSessions = (Array.isArray(list) ? list : []).flatMap((o) => { const x = parseSession(o); return typeof x === 'string' ? [] : [x]; });
      setPostedSessions(postedSessions);
      sessionsLoaded = true;
    },
    (e) => console.warn('[sessions] not loaded (none can be changed till the server restarts):', e),
  );
}
/** An instant as the temple's clocks show it: "Sat, Dec 12, 5:30 PM PST". */
const templeWhen = (t: number) => new Intl.DateTimeFormat('en-US', { timeZone: SESSION_TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(t);
const sittingOut = (x: Sitting | null) => x && { opens: templeWhen(x.start - EARLY_MIN * 60_000), starts: templeWhen(x.start), ends: templeWhen(x.end), closes: templeWhen(x.end + AFTER_MIN * 60_000) };
/** A one-time session that's over (a day past its end): dropped as the list's next changed. */
const sessionOver = (x: LiveSession, now: number) => 'once' in x && !nextSitting(x, now - 86_400_000);
async function sessionsRoute(req: http.IncomingMessage, res: http.ServerResponse) {
  await noticesReady;
  const json = (code: number, body: unknown) => void res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(body, null, 1));
  const now = Date.now();
  if (req.method === 'GET') {
    const after = AFTER_MIN * 60_000, stillOn = (y: Sitting) => y.end + after > now; // (still open: its hour after the end)
    const rooms = [...allSessions().flatMap((x) => sittings(x, now - after, now + 14 * 86_400_000).filter(stillOn)), ...noticeSittings().filter((y) => stillOn(y) && y.start < now + 14 * 86_400_000)]
      .sort((a, b) => a.start - b.start)
      .map((y) => ({ hall: y.session.hall, title: y.session.title.en, zoom: y.session.zoom, from: y.session.id.startsWith('news-') ? 'notice' : LIVE_SESSIONS.includes(y.session) ? 'code' : 'session', ...sittingOut(y) }));
    return json(200, { sessions: postedSessions.map((x) => ({ ...x, next: sittingOut(nextSitting(x, now)) })), inCode: LIVE_SESSIONS.map((x) => x.id), rooms });
  }
  if (!isAdmin(req) && !fromThisMachine(req)) return void res.writeHead(403).end(); // (a local dev run, from this machine: no key needed)
  if (!sessionsLoaded) return void res.writeHead(503).end('the sessions kept were not read from the store: none can be changed till the server restarts');
  const commit = async (list: LiveSession[]) => {
    await store.save(SESSIONS_KEY, JSON.stringify(list));
    postedSessions = list;
    setPostedSessions(list);
    retagNotices();
    refreshHalls('the sessions changed');
    void pollZoom();
  };
  if (req.method === 'DELETE') {
    const id = new URL(req.url ?? '', 'http://x').searchParams.get('id') ?? '';
    if (LIVE_SESSIONS.some((x) => x.id === id)) return void res.writeHead(400).end(`${id} is in the code (shared/rooms.ts LIVE_SESSIONS): taken out there`);
    if (!postedSessions.some((x) => x.id === id)) return void res.writeHead(404).end('no such session');
    try { await commit(postedSessions.filter((x) => x.id !== id)); } catch { return void res.writeHead(500).end('not saved'); }
    console.log(`[sessions] ${id} taken down`);
    return json(200, { removed: id });
  }
  if (req.method !== 'POST') return void res.writeHead(405).end();
  let body: Record<string, unknown>;
  try { body = await readSmallJson(req, 16 * 1024); } catch { return void res.writeHead(400).end('not JSON (or over 16 KB)'); }
  const x = parseSession({ id: randomUUID().slice(0, 8), ...body });
  if (typeof x === 'string') return void res.writeHead(400).end(x);
  if (LIVE_SESSIONS.some((y) => y.id === x.id)) return void res.writeHead(400).end(`${x.id} is in the code (shared/rooms.ts LIVE_SESSIONS): another id, please`);
  const list = [x, ...postedSessions.filter((y) => y.id !== x.id && !sessionOver(y, now))];
  if (list.length > SESSIONS_MAX) return void res.writeHead(400).end(`${SESSIONS_MAX} at most: take one down first`);
  try { await commit(list); } catch { return void res.writeHead(500).end('not saved'); }
  const next = nextSitting(x, now);
  console.log(`[sessions] ${x.id} set: ${x.hall}, next ${next ? templeWhen(next.start) : 'none to come'}`);
  json(200, { session: x, next: sittingOut(next), ...(next ? {} : { warning: 'it is not held again: a time in the past?' }) });
}

// ---------- Live sessions (shared/rooms.ts LIVE_SESSIONS): a Zoom meeting at a set time in a hall, joined from that
// hall's cushions. A hall is open (its Join shown to those sitting there) from EARLY_MIN before a session to AFTER_MIN
// past its planned end, its meeting over or not; past that while its Zoom meeting is still going on (OVERRUN_MIN past the
// end at most). Open, its Join shows greyed till the meeting's on
// (hallLive: Zoom says it's started; or, where Zoom can't be asked, from the session's start, or at once by hand).
// Looked at every 10 s; everyone in every world told when a hall opens or shuts, or its meeting comes on or goes off. By hand (the admin key): a hall opened for a session not on the list (or to try it), or
// one shut:
//   curl -X POST -H "authorization: Bearer $TEMPLE_ADMIN_KEY" "https://<host>/api/room?hall=baosheng&open=1&minutes=90"
//   (open=0: shut till its session's over; minutes: 120 if not said; zoom=B: account B's meeting)
// A notice on the news boards with a hall and a start opens that hall the same way, that once (shared/rooms.ts noticeSitting:
// posted with the admin key, /api/news above, no push). (A local dev run, from this machine: no key needed, the seat's dev switch.) Joining is a short-lived signature for
// Zoom's Meeting SDK (its meeting shown in the game: zoomJoin), or the mock panel without the keys (a local run). ----------
/** The halls open now, and whether each one's meeting is on (Join can be pressed) or not yet. */
const hallsOpen = new Map<string, boolean>();
/** Halls opened or shut by hand, till when. */
const byHand = new Map<string, { open: boolean; until: number; zoom: LiveSession['zoom'] }>();
const roomStates = () => Object.fromEntries(hallsOpen);
/** Only accounts may join (a real meeting: its passcode and signature); the mock lets anyone in. */
const ROOM_ACCOUNTS_ONLY = false as boolean;
/** A local dev run, and the call from this machine itself (no proxy between, no other site's page): the mock's dev switch. */
const DEV_RUN = !process.env.RENDER && process.env.NODE_ENV !== 'production' && !process.env.UPSTASH_REDIS_REST_URL;
/** A local dev run carries without limit (fruit, flowers, almonds, jugs, bottles, seeds held), to try things out; the live server keeps every limit. The client lifts them too (config/devCaps.ts). */
const DEV_NO_CAPS = DEV_RUN;
const capOf = (n: number) => (DEV_NO_CAPS ? Infinity : n);
function fromThisMachine(req: http.IncomingMessage) {
  const ip = (req.socket.remoteAddress ?? '').replace(/^::ffff:/i, ''), origin = req.headers.origin;
  return DEV_RUN && (ip === '127.0.0.1' || ip === '::1')
    && !['x-forwarded-for', 'forwarded', 'x-real-ip', 'cf-connecting-ip'].some((k) => req.headers[k] !== undefined)
    && (!origin || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
}
/** The board's notices for an event in a hall, as sittings (their rooms open like a session on the list's). */
const noticeSittings = () => notices.flatMap((a) => noticeSitting(a) ?? []);
/** Whose meeting a hall is open for now (null: it's shut). */
function hallOpenFor(hall: string, now = Date.now()): LiveSession['zoom'] | null {
  const hand = byHand.get(hall);
  if (hand && hand.until > now) return hand.open ? hand.zoom : null;
  const x = openSitting(hall, now, (z) => zoomWas.get(z) === true, noticeSittings());
  if (!x) return null;
  return x.session.zoom;
}
/** Whether Zoom can be asked about an account's meeting (its status app's keys, and the meeting's number). */
const zoomAskable = (acct: LiveSession['zoom']) => ['ACCOUNT_ID', 'CLIENT_ID', 'CLIENT_SECRET', 'MEETING_ID'].every((k) => (process.env[`ZOOM_${acct}_${k}`] ?? '').trim());
/** Whether an open hall's meeting is on (its Join can be pressed): as Zoom says, when it can be asked and answers;
 * where it can't, a hall opened by hand at once, a session on the list from its start. */
function hallLive(hall: string, acct: LiveSession['zoom'], now = Date.now()) {
  const z = zoomWas.get(acct);
  if (z !== undefined) return z;
  if (zoomAskable(acct) && !zoomErr.has(acct)) return false; // (not asked yet: greyed till it answers, seconds)
  const hand = byHand.get(hall);
  if (hand && hand.until > now) return hand.open;
  const x = openSitting(hall, now, () => false, noticeSittings());
  return !!x && now >= x.start;
}
/** Every hall with sessions (or opened by hand) looked at again: those that opened or shut, or whose meeting came on
 * or went off, everyone told. */
function refreshHalls(why = 'its session') {
  const now = Date.now();
  for (const [h, x] of byHand) if (x.until <= now) byHand.delete(h);
  for (const hall of new Set([...sessionHalls(), ...noticeSittings().map((x) => x.session.hall), ...byHand.keys(), ...hallsOpen.keys()])) {
    const acct = hallOpenFor(hall, now), open = !!acct, live = !!acct && hallLive(hall, acct, now);
    if (open === hallsOpen.has(hall) && (!open || hallsOpen.get(hall) === live)) continue;
    if (open) hallsOpen.set(hall, live);
    else hallsOpen.delete(hall);
    for (const w of worlds) w.broadcast({ t: 'room', id: hall, open, live });
    console.log(`[rooms] ${hall} ${open ? (live ? 'open, its meeting on' : 'open, its meeting not on yet') : 'shut'} (${why})`);
  }
}
setInterval(() => refreshHalls(), 10_000);
setTimeout(() => refreshHalls(), 1000);
/** POST /api/room?hall=…&open=1|0[&minutes=…][&zoom=A|B]: a hall opened or shut by hand. */
function setRoom(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!isAdmin(req) && !fromThisMachine(req)) return void res.writeHead(403).end();
  const q = new URL(req.url ?? '', 'http://x').searchParams, hall = q.get('hall') ?? '', open = q.get('open') === '1', now = Date.now();
  if (!/^[a-z]{2,20}$/.test(hall)) return void res.writeHead(400).end('hall?');
  const x = openSitting(hall, now, (z) => zoomWas.get(z) === true, noticeSittings());
  const until = open ? now + Math.min(600, Math.max(5, Number(q.get('minutes')) || 120)) * 60_000 : Math.max(now + 60_000, x ? x.end + OVERRUN_MIN * 60_000 : 0);
  byHand.set(hall, { open, until, zoom: q.get('zoom') === 'B' ? 'B' : 'A' });
  refreshHalls('by hand');
  if (open) void pollZoom(); // (whether its meeting's on: asked now, not in up to 10 s)
  res.writeHead(200).end(`${hall}: ${open ? 'open' : 'shut'} till ${new Date(until).toISOString()}`);
}

// ---------- Whether a session's Zoom meeting is going on (Join greyed till it is; one running over its time) ----------
// Every 10 s while one of its sessions is open or about to be, the server asks Zoom whether the account's meeting has
// started, with its server-to-server app (ZOOM_<account>_ACCOUNT_ID, _CLIENT_ID, _CLIENT_SECRET: "Temple room status",
// its scope "View a meeting"). Without those keys, the schedule alone.
const zoomTokens = new Map<string, { token: string; until: number }>();
async function zoomToken(acct: string): Promise<string | null> {
  const env = (k: string) => (process.env[`ZOOM_${acct}_${k}`] ?? '').trim();
  const account = env('ACCOUNT_ID'), client = env('CLIENT_ID'), secret = env('CLIENT_SECRET');
  if (!account || !client || !secret) return null;
  const had = zoomTokens.get(acct);
  if (had && had.until > Date.now()) return had.token;
  const res = await fetch(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(account)}`, {
    method: 'POST', headers: { authorization: `Basic ${Buffer.from(`${client}:${secret}`).toString('base64')}` }, signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Zoom token: ${res.status} ${(await res.text().catch(() => '')).slice(0, 160)}`);
  const j = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!j.access_token) throw new Error('Zoom token: none given');
  zoomTokens.set(acct, { token: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 120) * 1000 });
  return j.access_token;
}
/** Whether an account's meeting is going on, as Zoom says; null when there's no asking (no keys). */
async function zoomLive(acct: LiveSession['zoom']): Promise<boolean | null> {
  const mn = (process.env[`ZOOM_${acct}_MEETING_ID`] ?? '').replace(/\D/g, '');
  if (!mn) return null;
  const token = await zoomToken(acct);
  if (!token) return null;
  const res = await fetch(`https://api.zoom.us/v2/meetings/${mn}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  // a stale token, or one from before a scope was added to the app (Zoom says 400, code 4711): a new one next time
  if (!res.ok && res.status !== 404) zoomTokens.delete(acct);
  if (!res.ok) throw new Error(`Zoom meeting: ${res.status} ${(await res.text().catch(() => '')).slice(0, 160)}`);
  return ((await res.json()) as { status?: string }).status === 'started';
}
/** Each account's meeting going on or not, as last asked (none: not asked lately, or can't be). */
const zoomWas = new Map<LiveSession['zoom'], boolean>(), zoomErr = new Map<string, string>();
async function pollZoom() {
  const now = Date.now(), MIN = 60_000, open: Sitting[] = [];
  for (const s of allSessions()) open.push(...sittings(s, now - OVERRUN_MIN * MIN, now + EARLY_MIN * MIN).filter((x) => now >= x.start - EARLY_MIN * MIN));
  open.push(...noticeSittings().filter((x) => now >= x.start - EARLY_MIN * MIN && now <= x.end + OVERRUN_MIN * MIN));
  const wanted = new Set<LiveSession['zoom']>([...open.map((x) => x.session.zoom), ...[...byHand.values()].filter((x) => x.open).map((x) => x.zoom)]);
  for (const acct of ['A', 'B'] as const) {
    if (!wanted.has(acct)) { zoomWas.delete(acct); continue; } // (nothing on: not asked, and nothing kept from before)
    try {
      const live = await zoomLive(acct);
      if (zoomErr.get(acct)) console.log(`[rooms] Zoom ${acct}: answering again`), zoomErr.delete(acct);
      if (live === null) { zoomWas.delete(acct); continue; }
      if (zoomWas.get(acct) !== live) console.log(`[rooms] Zoom ${acct}: meeting ${live ? 'started' : 'not going on'}`);
      zoomWas.set(acct, live);
    } catch (e) {
      const m = String((e as Error)?.message ?? e);
      if (zoomErr.get(acct) !== m) console.log(`[rooms] Zoom ${acct}: ${m}`), zoomErr.set(acct, m); // (once, not every 20 s)
    }
  }
  refreshHalls();
}
setTimeout(() => void pollZoom(), 3000);
setInterval(() => void pollZoom(), 10_000);
/** GET /api/room/join?hall=…: what joining takes, while the hall's open (and, for a real meeting, to an account). */
async function roomJoin(req: http.IncomingMessage, res: http.ServerResponse) {
  res.setHeader('cache-control', 'no-store');
  const json = (code: number, body: object) => void res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  const hall = new URL(req.url ?? '', 'http://x').searchParams.get('hall') ?? '', acct = hallOpenFor(hall);
  if (!acct) return json(409, { error: 'closed' });
  if (!hallLive(hall, acct)) return json(409, { error: 'notYet' }); // (its meeting not on yet: Join's greyed till it is)
  if (ROOM_ACCOUNTS_ONLY && !(await auth.upgradeSession(req))) return json(401, { error: 'login' });
  json(200, { join: zoomJoin(acct) ?? ({ mock: true } satisfies RoomJoin) });
}
/**
 * An account's Zoom meeting (its settings on the server, ZOOM_<account>_SDK_KEY, _SDK_SECRET, _MEETING_ID, _PASSCODE,
 * and _JOIN_URL, the invite link, for phones), with a signature for Zoom's Meeting SDK to join it as a participant, good
 * for two hours; null without them (the mock, as on a local run).
 */
function zoomJoin(acct: LiveSession['zoom']): RoomJoin | null {
  const env = (k: string) => (process.env[`ZOOM_${acct}_${k}`] ?? '').trim();
  const key = env('SDK_KEY'), secret = env('SDK_SECRET'), meetingNumber = env('MEETING_ID').replace(/\D/g, '');
  if (!key || !secret || !meetingNumber) return null;
  const now = Math.floor(Date.now() / 1000) - 30, exp = now + 2 * 3600; // (a little in the past: clocks differ)
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ appKey: key, sdkKey: key, mn: meetingNumber, role: 0, iat: now, exp, tokenExp: exp })}`;
  const signature = `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
  const joinUrl = env('JOIN_URL');
  return { zoom: { signature, meetingNumber, password: env('PASSCODE'), ...(/^https:\/\/[\w.-]*zoom\.us\//.test(joinUrl) ? { joinUrl } : {}) } };
}

/**
 * POST /api/reset-flags (the admin key): everyone's count of flags hung today set back to nothing, so each may hang
 * FLAGS_PER_DAY again from now. The flags already on the lines stay up. Those in the temple are told at once.
 *   curl -X POST -H "authorization: Bearer $TEMPLE_ADMIN_KEY" https://<host>/api/reset-flags
 */
/**
 * Plant the gardens by hand: curl -X POST -H "authorization: Bearer $KEY" "https://<host>/api/plant?n=20" puts 20 flowers
 * (kinds at random, in bloom already, 行者's) into empty plots of the first world. `world=2…`: another; `trees=1`: fruit
 * trees in the tree garden (`fruit=1`: the fruits only, no almond trees); `grown=0`: as seeds, to grow in their own
 * time. At most 100 at a time. `topup=1`: the day's-end top-up run now instead (five fruit trees where fewer than five
 * stand, ten flowers where fewer than ten).
 */
function plantByHand(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!isAdmin(req)) return res.writeHead(403).end();
  const q = new URL(req.url ?? '/', 'http://x').searchParams, n = Math.min(100, Math.max(1, Math.floor(Number(q.get('n')) || 20)));
  const w = Number(q.get('world')) || 1, world = worlds[w - 1], trees = q.get('trees') === '1' || q.get('fruit') === '1', grown = q.get('grown') !== '0';
  const fruitOnly = q.get('fruit') === '1';
  if (q.get('topup') === '1') { // the day's-end top-up, now (every world, or `world=`): what the timer below does each midnight
    const out = (q.has('world') ? [w] : worlds.map((_, i) => i + 1)).map((k) => { const d = worlds[k - 1]?.topUpGarden(); return d ? `world ${k}: ${d.trees} fruit trees, ${d.flowers} flowers` : `world ${k}: none such`; });
    console.log(`[garden] topped up by hand: ${out.join('; ')}`);
    return void res.writeHead(200).end(`planted — ${out.join('; ')}`);
  }
  if (!world) return res.writeHead(404).end('no such world');
  const done = world.plantByHand(n, trees, grown, fruitOnly), what = fruitOnly ? 'fruit trees' : trees ? 'trees' : 'flowers';
  console.log(`[garden] planted by hand: ${done} ${what} in world ${w}`);
  res.writeHead(200).end(`planted ${done} ${what} in world ${w}${done < n ? ' (no more empty plots)' : ''}`);
}
/**
 * Pull up plantings by hand: curl -X POST -H "authorization: Bearer $KEY" "https://<host>/api/pull?plot=t12&world=1" takes
 * the tree (or flower: `f…`) in that plot; `kind=almond` (any seed's name) every planting of that kind instead, in every
 * world (or `world=`). `by=temple`: only the temple's own (行者's), `by=people`: only people's. Whoever planted each is paid
 * for what was still on it, as if it had been picked (FRUIT_PICK_MERIT a fruit, FLOWER_PLUCK_MERIT a picking); the fruit
 * and flowers go with it, to nobody.
 */
function pullByHand(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!isAdmin(req)) return res.writeHead(403).end();
  const q = new URL(req.url ?? '/', 'http://x').searchParams, plot = q.get('plot') ?? undefined, kind = q.get('kind') ?? undefined;
  const by = q.get('by') === 'temple' ? 'temple' : q.get('by') === 'people' ? 'people' : undefined;
  if (plot !== undefined ? !plotKind(plot) : !isSeed(kind)) return res.writeHead(400).end('plot=<t12, f30…> or kind=<seed> wanted');
  const ws = q.has('world') || plot !== undefined ? [Number(q.get('world')) || 1] : worlds.map((_, i) => i + 1);
  const out = ws.map((k) => {
    const d = worlds[k - 1]?.pullByHand({ plot, kind: kind as Seed | undefined, by });
    return d ? `world ${k}: ${d.pulled} pulled${d.fruit || d.flowers ? `, planters paid for ${d.fruit} fruit and ${d.flowers} flowers` : ''}` : `world ${k}: none such`;
  });
  console.log(`[garden] pulled by hand (${plot ?? kind}${by ? ', ' + by : ''}): ${out.join('; ')}`);
  res.writeHead(200).end(out.join('; '));
}
/** Lift an account's ban by hand: curl -X POST -H "authorization: Bearer $KEY" "https://<host>/api/unban?id=<account id>" (the id is in the server's log line of the ban). */
/** The banned accounts: curl -H "authorization: Bearer $KEY" https://<host>/api/bans (name, id, when; lift one with /api/unban?id=). */
async function listBans(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!isAdmin(req)) return res.writeHead(403).end();
  try {
    const list = await auth.banned();
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(list.map((b) => ({ ...b, when: new Date(b.at).toISOString() }))));
  } catch (e) {
    res.writeHead(500).end(String((e as Error).message));
  }
}
async function unban(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!isAdmin(req)) return res.writeHead(403).end();
  const id = new URL(req.url ?? '/', 'http://x').searchParams.get('id') ?? '';
  const done = /^[A-Za-z0-9_-]{16}$/.test(id) && (await auth.ban(id, false));
  if (done) console.log(`[ban] lifted by hand: account ${id}`);
  res.writeHead(done ? 200 : 404).end(done ? 'unbanned' : 'no such account');
}
function resetFlagCounts(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!isAdmin(req)) return res.writeHead(403).end();
  const people = flagGivers.size;
  flagGivers.clear();
  saveGivers();
  let told = 0;
  for (const c of allClients.values()) if (c.info) (send(c, { t: 'flagsLeft', left: FLAGS_PER_DAY, next: 0 }), told++);
  console.log(`[flags] daily counts reset by hand: ${people} people's cleared, ${told} in the temple told`);
  res.writeHead(200).end(`reset: ${people} people's daily flag counts cleared (${told} in the temple told)`);
}

/** A signed-in person's profile (the start page's Profile): their lanterns still lit in every world (which wall, which
 * world, till when) and their prayer flags hung in each (counted since flags were kept with who hung them), and how many
 * they may still hang this week. Merit and its breakdown are on the account itself. */
async function profile(req: http.IncomingMessage, res: http.ServerResponse) {
  const s = await auth.upgradeSession(req);
  res.setHeader('cache-control', 'no-store');
  if (!s) return void res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"auth"}');
  const who = `a:${s.account.id}`, now = Date.now();
  const lamps = worlds.flatMap((w) => w.lampsOf(who, now).map((l) => ({ world: w.id, ...l })));
  const { left, next } = flagsLeft(who, now);
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ lamps, flags: { worlds: worlds.map((w) => w.flagsOf(who)), left, next } }));
}

// ---------- Bug reports (Settings → Report a bug): kept in the store (the latest BUGS_KEPT) and written to the log.
// Read with DEBUGS_KEY (or ADMIN_KEY): curl -H "authorization: Bearer $KEY" "https://<host>/api/bugs"
// Auto / OOM debugs: GET /api/debugs?kind=auto|oom|all&limit=100 — or open /debugs (no 3D client). ----------
const BUG_TEXT_MAX = 1000, BUGS_KEPT = 500, BUGS_PER_HOUR = 5;
type BugReport = { at: number; text: string; who: string; ctx: Record<string, string> };
// (a load that failed, or a value that isn't a list of reports: none kept this run, and none saved over what's stored;
// before, a bad value stopped the server from starting at all)
let bugsLoaded = false;
const bugs: BugReport[] = await loadSure('bugs.json', 'bug').then((v) => {
  const list: unknown = JSON.parse(v ?? '[]');
  if (!Array.isArray(list)) throw new Error('not a list');
  bugsLoaded = true;
  return (list as BugReport[]).filter((b) => b && typeof b.text === 'string');
}).catch((e) => (console.warn('[bug] reports load failed: new ones are not saved this run', (e as Error).message), []));
const bugsLoadedUpTo = bugs.reduce((m, b) => Math.max(m, b.at || 0), 0);
const saveBugs = keeper(() => 'bugs.json', 'bug', () => JSON.stringify(bugs), () => bugsLoaded, (stored) => {
  const have = new Set(bugs.map((b) => `${b.at}|${b.who}`)); // (sent to the server before after this one loaded)
  const add = parsed<unknown>(stored, []);
  const more = (Array.isArray(add) ? (add as BugReport[]) : []).filter((b) => b && typeof b.text === 'string' && b.at > bugsLoadedUpTo && !have.has(`${b.at}|${b.who}`));
  if (!more.length) return false;
  bugs.push(...more);
  bugs.sort((a, b) => a.at - b.at);
  if (bugs.length > BUGS_KEPT) bugs.splice(0, bugs.length - BUGS_KEPT);
  return true;
});
const DEBUGS_HTML = path.resolve(here, '../public/debugs.html');
function serveDebugsPage(res: http.ServerResponse) {
  // (read whole, its failure answered: an unread stream's error had no handler, and took down every world with it)
  fs.readFile(DEBUGS_HTML, (e, html) => {
    if (e) return void res.writeHead((e as NodeJS.ErrnoException).code === 'ENOENT' ? 404 : 500).end('debugs page missing');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(html);
  });
}
/** Auto crash / OOM breadcrumbs (and optionally all bugs). DEBUGS_KEY (or ADMIN_KEY). Newest first. */
function listDebugs(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!canReadDebugs(req)) return void res.writeHead(403).end();
  const q = new URL(req.url ?? '', 'http://x').searchParams;
  const kind = (q.get('kind') || 'auto').toLowerCase();
  const limit = Math.min(500, Math.max(1, Number(q.get('limit') ?? 100) || 100));
  const match = (b: BugReport) => {
    const t = b.text.trim();
    if (kind === 'all') return true;
    if (kind === 'oom') return /^\[auto\]\s*oom-suspected\b/i.test(t);
    return t.startsWith('[auto]'); // crashes, context lost, frame errors, oom
  };
  const matched = bugs.filter(match);
  const reports = matched.slice().reverse().slice(0, limit);
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ kind, total: matched.length, reports }));
}
/** A request's JSON body, up to `max` bytes (more: refused). */
function readSmallJson(req: http.IncomingMessage, max: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) return void (reject(new Error('too big')), req.destroy());
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (typeof v === 'object' && v && !Array.isArray(v)) resolve(v);
        else reject(new Error('not an object'));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}
async function bugReport(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!ourOrigin(req)) return void res.writeHead(403).end(); // (our own page only)
  const ip = ipOf(req), key = `bug:${hashWho(ip)}`;
  if (!underLimit(key, BUGS_PER_HOUR, 3600_000)) return void res.writeHead(429).end();
  noteHit(key); // (counted now, before the body arrives: many sent at once each passed the check above)
  let body: Record<string, unknown>;
  try {
    body = await readSmallJson(req, 8 * 1024);
  } catch {
    return void res.writeHead(400).end();
  }
  // (line by line: sanitizeText makes a line break a space, and a report reads better with its own)
  const text = String(body.text ?? '').split(/\r?\n/).map((l) => sanitizeText(l, BUG_TEXT_MAX)).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, BUG_TEXT_MAX);
  if (!text) return void res.writeHead(400).end();
  // what the page said of itself (build, server, where, device, crash notes): short strings only
  const ctx: Record<string, string> = {};
  const raw = typeof body.ctx === 'object' && body.ctx ? (body.ctx as Record<string, unknown>) : {};
  for (const k of Object.keys(raw).slice(0, 24)) {
    if (k.toLowerCase() !== 'country' && /^[a-z][a-z0-9]{0,11}$/i.test(k)) ctx[k] = sanitizeText(String(raw[k]), 400);
  }
  // Best-effort diagnostics only. Cloudflare sends XX for unknown locations and T1 for Tor.
  const country = req.headers['cf-ipcountry'];
  if (typeof country === 'string' && /^[a-z]{2}$/i.test(country) && country.toUpperCase() !== 'XX') ctx.country = country.toUpperCase();
  const s = await auth.upgradeSession(req);
  const report: BugReport = { at: Date.now(), text, who: s ? `a:${s.account.id}` : `ip:${hashWho(ip)}`, ctx };
  bugs.push(report);
  // Over the limit: the oldest automatic one goes first (anyone can send one calling itself '[auto]': a flood of them
  // mustn't push out what people wrote), else the oldest
  while (bugs.length > BUGS_KEPT) {
    const i = bugs.findIndex((b) => b.text.startsWith('[auto]'));
    bugs.splice(i >= 0 && i < bugs.length - 1 ? i : 0, 1);
  }
  saveBugs();
  console.log(`[bug] ${report.who} (world ${ctx.world ?? '?'}, build ${ctx.build ?? '?'}): ${text.replace(/\n/g, ' / ').slice(0, 300)}`);
  res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
}

function removeWishByHand(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!isAdmin(req)) return res.writeHead(403).end();
  const q = new URL(req.url ?? '', 'http://x').searchParams;
  const id = q.get('id') ?? '';
  if (!worlds.some((w) => w.removeWish(id))) return res.writeHead(404).end(); // (whichever world it hangs in)
  res.writeHead(200).end('removed');
}

/** Past this much unsent to one socket, it isn't reading (gone, or holding the server's memory hostage): cut it off.
 * (Room for a whole welcome still arriving over a slow phone line: 256 KB cut people off while it came.) */
const MAX_BUFFERED = 4 * 1024 * 1024;
/** …and this far behind, it isn't sent moves (stale by the time they'd arrive; the latest go once it has caught up). */
const MOVES_BEHIND = 64 * 1024;
function sendRaw(c: Client, data: string | ArrayBuffer | Buffer) {
  if (c.ws.readyState !== WebSocket.OPEN) return;
  if (c.ws.bufferedAmount > MAX_BUFFERED) return void c.ws.terminate();
  c.ws.send(data);
  const n = typeof data === 'string' ? Buffer.byteLength(data) : data.byteLength;
  traffic.frames++, (traffic.bytes += n);
  served.wsFrames++, (served.wsBytes += n);
}

/** To one person: with the next tick's frame, in order with all else they're sent (before their hello: at once). */
function send(c: Client, msg: ServerMsg) {
  const data = JSON.stringify(msg);
  if (c.info) c.out.push(data);
  else sendRaw(c, data);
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
  const w = Number(new URL(req.url ?? '/', 'http://x').searchParams.get('w')), world = worlds[(Number.isInteger(w) && w >= 1 && w <= worlds.length ? w : 1) - 1];
  void auth.upgradeSession(req).then(async (s) => {
    if (s) upgradeSessions.set(req, s), await loadHands(s.account.id); // (what the account carries, in its hands as it comes in)
    wss.handleUpgrade(req, socket, head, (ws) => (armCatchUp(), world.accept(ws, req)));
  });
});

// A stray error or a promise nobody caught (a failed save, a fetch that timed out) is logged, not fatal: Node would
// otherwise end the process, and with it everyone's connection at once.
process.on('unhandledRejection', (e) => console.error('[server] unhandled rejection', e));
process.on('uncaughtException', (e) => console.error('[server] uncaught exception', e));
// Render stops the old server with SIGTERM on every deploy (Ctrl-C here is SIGINT): what's waiting to be saved (a lamp
// lit, a flag hung, the counts of the last 2 s) is saved first, then it goes. Eight seconds at most.
let closing = false;
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    if (closing) return;
    closing = true;
    console.log(`[server] ${sig}: saving what's waiting, then closing`);
    const bye = () => process.exit(0);
    setTimeout(bye, 8000).unref();
    void catchUp().then(() => Promise.allSettled([...savers].map((f) => f()))).then(bye); // (caught up first, if it wasn't)
  });
}

// ---------- Ten times a second: whom each person is shown, and all they're sent (see shared/view.ts) ----------
const GRID = 32;
const gridKey = (i: number, j: number) => (i + 512) * 1024 + (j + 512);
let tick = 0;
const tickMs = { sum: 0, max: 0, n: 0 };

/** Who `c` is shown: those within VIEW_R (kept till past VIEW_R_OUT), the VIEW_MAX nearest. Comers are sent a 'join'
 * (who they are and where), goers a 'leave'. Worked out once a second, and at once when `c` has moved a way (a crowd of
 * a few hundred round the stupa makes this the server's heaviest work: no sorting of objects, nothing made but the messages). */
let candD = new Float64Array(2048), sorted = new Float64Array(2048), viewStamp = 0;
const candO: Client[] = [];
function refreshView(c: Client, grid: Map<number, Client[]>) {
  candO.length = 0; // (also at the end; and here, in case the last one was cut short by an error)
  const x = c.tr[0], z = c.tr[2], in2 = VIEW_R * VIEW_R, out2 = VIEW_R_OUT * VIEW_R_OUT;
  c.viewX = x;
  c.viewZ = z;
  let k = 0;
  const i1 = Math.floor((x + VIEW_R_OUT) / GRID), j0 = Math.floor((z - VIEW_R_OUT) / GRID), j1 = Math.floor((z + VIEW_R_OUT) / GRID);
  for (let i = Math.floor((x - VIEW_R_OUT) / GRID); i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const cell = grid.get(gridKey(i, j));
    if (!cell) continue;
    for (const o of cell) {
      if (o === c) continue;
      const dx = o.tr[0] - x, dz = o.tr[2] - z, d = dx * dx + dz * dz, shown = c.view.has(o);
      if (d >= (shown ? out2 : in2)) continue;
      if (k === candD.length) {
        const more = new Float64Array(k * 2);
        more.set(candD);
        (candD = more), (sorted = new Float64Array(k * 2));
      }
      candD[k] = shown ? d * 0.3 : d; // (in a crowd, one shown keeps their place till another is half as far: avatars aren't made and unmade all the time)
      candO[k++] = o;
    }
  }
  let limit = Infinity; // (more than VIEW_MAX: the nearest, by the VIEW_MAX-th score)
  if (k > VIEW_MAX) {
    const s = sorted.subarray(0, k);
    s.set(candD.subarray(0, k));
    s.sort();
    limit = s[VIEW_MAX - 1];
  }
  const stamp = ++viewStamp;
  let kept = 0;
  for (let q = 0; q < k && kept < VIEW_MAX; q++) if (candD[q] <= limit) (candO[q].mark = stamp), (candO[kept++] = candO[q]);
  for (const o of c.view.keys()) {
    if (o.mark === stamp) continue;
    c.view.delete(o);
    c.out.push(JSON.stringify({ t: 'leave', id: o.id } satisfies ServerMsg));
  }
  for (let q = 0; q < kept; q++) {
    const o = candO[q];
    if (c.view.has(o)) continue;
    c.view.set(o, o.ver);
    c.out.push(JSON.stringify({ t: 'join', player: { ...o.info!, tr: o.tr, n: o.n } } satisfies ServerMsg));
  }
  candO.length = 0;
}

/** Everything for `c` this tick in one frame: `text` (its messages, '' for none), then the moves of those they're shown
 * that they haven't had yet (the near ones' every tick, the far ones' every third, spread over the ticks by their number). */
const moved: Client[] = [];
function sendTick(c: Client, text: string) {
  moved.length = 0; // (as candO in refreshView)
  let k = 0;
  if (c.view.size && c.ws.bufferedAmount <= MOVES_BEHIND) {
    const near2 = VIEW_NEAR * VIEW_NEAR;
    for (const [o, had] of c.view) {
      if (o.ver === had) continue;
      if ((tick + o.n) % 3 !== 0) {
        const dx = o.tr[0] - c.tr[0], dz = o.tr[2] - c.tr[2];
        if (dx * dx + dz * dz > near2) continue;
      }
      moved[k++] = o;
    }
  }
  if (!k) return void (text && sendRaw(c, text));
  const tb = text ? Buffer.from(text, 'utf8') : null, at = tb ? 5 + tb.length : 1;
  const buf = Buffer.allocUnsafe(at + k * SNAP_ENTRY), dv = new DataView(buf.buffer, buf.byteOffset, buf.length);
  buf[0] = tb ? BIN_TICK : BIN_SNAP;
  if (tb) (buf.writeUInt32LE(tb.length, 1), tb.copy(buf, 5));
  for (let i = 0; i < k; i++) {
    writeSnapEntry(dv, at + i * SNAP_ENTRY, moved[i].n, moved[i].tr);
    c.view.set(moved[i], moved[i].ver);
  }
  moved.length = 0;
  sendRaw(c, buf);
}

/** One person's part of a tick, kept to itself: an error there (a socket gone bad, a missing field) is logged (at most
 * once a minute) and the tick goes on for everyone else. */
let tickErrors = 0, tickErrorAt = 0;
function guard(fn: () => void) {
  try {
    fn();
  } catch (e) {
    tickErrors++;
    const now = Date.now();
    if (now - tickErrorAt > 60_000) (tickErrorAt = now), console.error(`[tick] ${tickErrors} error(s) in a tick (skipped that person, went on); latest:`, e);
  }
}

// How the server is bearing up (Render's log): people, what's sent, how long a tick takes (it has 100 ms), memory.
const LOAD_LOG_S = Number(process.env.LOAD_LOG_S) || 60;
setInterval(() => {
  const joined = [...allClients.values()].filter((c) => c.info).length;
  if (joined) console.log(`[load] ${joined} in the temple (worlds ${worlds.map((w) => w.joined()).join(' · ')}) · sent ${(traffic.bytes / LOAD_LOG_S / 1024).toFixed(0)} KB/s in ${(traffic.frames / LOAD_LOG_S).toFixed(0)} frames/s · tick ${(tickMs.sum / Math.max(1, tickMs.n)).toFixed(1)} ms (most ${tickMs.max.toFixed(0)}) · ${(process.memoryUsage().rss / 1048576).toFixed(0)} MB`);
  traffic.bytes = traffic.frames = 0;
  Object.assign(tickMs, { sum: 0, max: 0, n: 0 });
}, LOAD_LOG_S * 1000);

// ---------- A world: its own people, lamp walls, offerings, gardens and prayer flags (WORLDS of them, in one process) ----------
/** What the rest of the server reaches a world by. */
interface World {
  id: number;
  /** A socket opened on this world (its `?w=`). */
  accept(ws: WebSocket, req: http.IncomingMessage): void;
  /** Its part of each tick. */
  tick(): void;
  /** To everyone in it. */
  broadcast(msg: ServerMsg): void;
  /** Takes down a lantern by hand, if it hangs here. */
  removeWish(id: string): boolean;
  /** Plants `n` flowers (or trees) by hand in empty plots here, 行者's, grown already if `grown`; how many went in. */
  plantByHand(n: number, trees: boolean, grown: boolean, fruitOnly?: boolean): number;
  /** The day's end: fewer than GARDEN_MIN_TREES fruit trees standing (almond trees not counted) and that many more are planted; fewer than GARDEN_MIN_FLOWERS flowers, and that many more. Grown already, 行者's. How many went in. */
  topUpGarden(): { trees: number; flowers: number };
  /** Pulls up by hand the planting in `plot`, or every one of `kind` (`by`: the temple's own or people's only): each one's
   * planter paid for what was left on it, as if picked; its fruit or flowers gone with it. How many, and what was paid for. */
  pullByHand(m: { plot?: string; kind?: Seed; by?: 'temple' | 'people' }): { pulled: number; fruit: number; flowers: number };
  /** `who`'s lanterns still lit on `board` here (a person's are counted across every world: one a hall, wherever). */
  owned(who: string, board: string, now: number): number;
  /** The walls `who` has a lantern still lit on here. */
  ownedBoards(who: string, now: number): string[];
  /** `who`'s lanterns still lit here, and their flags hung here (for their profile). */
  lampsOf(who: string, now: number): { board: string; title: string; at: number; until: number }[];
  flagsOf(who: string): number;
  /** Those in it others can see (placed, not testers), and every joined connection (what its limit counts). */
  present(): number;
  joined(): number;
}

async function createWorld(W: number): Promise<World> {
  // (world 1 keeps the keys the single temple used, so what hung there before stays in it; the others are new)
  const WISHES_KEY = W === 1 ? 'wishes.json' : `wishes.w${W}.json`, FLAGS_KEY = W === 1 ? 'flags.json' : `flags.w${W}.json`;
  const clients = new Map<string, Client>();
  /** Everyone connected, by their `n`. */
  const byN = new Map<number, Client>();
  let nextN = 0;
  /** A number no one connected has (moves are sent by it: two bytes, not their eight-letter id). */
  function takeN() {
    for (let i = 0; i < 65536; i++) {
      const n = (nextN + i) & 0xffff;
      if (!byN.has(n)) return (nextN = (n + 1) & 0xffff), n;
    }
    return -1;
  }
  /** State sent often (a prayer wheel's speed, a great wheel turning): only the latest of each key goes, every `every`
   * ticks, to those within `r2` (squared metres) of where it is; everyone else has the latest every FAR_TICKS (1.5 s). */
  const latest = new Map<string, { data: string; x: number; z: number; r2: number; every: number }>();
  const latestFar = new Map<string, string>();
  const FAR_TICKS = 15;
  /** The welcome's packed part (worldPack): every lantern and offering, gzipped once, shared by all joining meanwhile. */
  let pack: { buf: ArrayBuffer; at: number; ver: number } | null = null;
  let worldVer = 0;
  /** What changed since the pack was made: sent after it, so whoever joins with it is caught up. */
  let sincePack: string[] = [];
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

  // ---------- The planted gardens (shared/garden.ts): plot id -> what's planted there, by whom ('a:<account id>', never
  // sent; `n` their name then), when; a tree's fruit picked (`c`) on its bearing day `d`. Kept in the store. ----------
  const GARDEN_KEY = W === 1 ? 'garden.json' : `garden.w${W}.json`;
  interface Planted { k: Seed; o: string; n: string; at: number; d?: number; /** Times picked: a tree's fruit taken, or a flower's pickings. */ c?: number }
  const plots = new Map<string, Planted>();
  const goodPlot = (p: string, v: unknown): v is Planted => {
    const pl = v as Planted, kind = plotKind(p);
    return !!kind && !!pl && typeof pl === 'object' && isSeed(pl.k) && (kind === 't') === isTreeSeed(pl.k) && typeof pl.o === 'string' && typeof pl.n === 'string' && Number.isFinite(pl.at);
  };
  let gardenLoaded = false;
  try {
    const saved = JSON.parse((await loadSure(GARDEN_KEY, 'garden')) ?? '{}') as Record<string, unknown> | null, now = Date.now();
    for (const [p, v] of Object.entries(saved && typeof saved === 'object' ? saved : {})) if (goodPlot(p, v) && plotStage(v.k, now - v.at) !== 'over') plots.set(p, v);
    gardenLoaded = true;
    if (plots.size) console.log(`[world ${W}] loaded ${plots.size} planted plots`);
  } catch (e) {
    console.warn('[garden] load failed: nothing can be planted on this server this run (what is kept stays)', (e as Error).message);
  }
  const loadedPlots = new Set(plots.keys());
  /** Plots a planting is being paid for in (its seed taken from the account: a moment), so two don't land in one. */
  const planting = new Map<string, string>();
  const plotMsg = (p: string, pl: Planted, now: number, mine = false): GardenPlot => ({
    p, k: pl.k, by: isTestName(pl.n) ? '行者' : pl.n, age: Math.max(0, now - pl.at), // (a tester's plants, those already in the ground too: 行者's, not the tester's name)
    ...(pl.d !== undefined || pl.c ? { day: pl.d ?? 0, picked: pl.c ?? 0 } : {}),
    ...(mine ? { mine: true as const } : {}),
  });
  const saveGarden = keeper(() => GARDEN_KEY, 'garden', () => JSON.stringify(Object.fromEntries(plots)), () => gardenLoaded, (stored) => {
    const saved = parsed<Record<string, unknown> | null>(stored, null);
    if (!gardenLoaded || !saved || typeof saved !== 'object') return false;
    const now = Date.now();
    let more = false;
    for (const [p, v] of Object.entries(saved)) {
      if (!goodPlot(p, v) || plots.has(p) || loadedPlots.has(p) || plotStage(v.k, now - v.at) === 'over') continue; // (planted on the server before, after this one read the list)
      plots.set(p, v), (more = true);
      for (const c of clients.values()) if (c.info) send(c, { t: 'plot', p, plot: plotMsg(p, v, now, !!c.account && v.o === c.who) });
    }
    return more;
  });

  /** hallId (OFFERING_HALL_IDS) -> today's offerings, with absolute timestamps. */
  const offerings = new Map<string, HeldOffering[]>();
  let offeringSeq = 0;

  /** Each run's offerings' ids begin with its own mark: those kept from the last run (offerings.json) never share one. */
  const offerTag = Date.now().toString(36);
  const offerId = () => `o${offerTag}${++offeringSeq}`;

  /** Saved with who hung it and who reported it (hashes); `pub` strips those before anything is sent. */
  type StoredWish = Wish & { owner?: string; reports?: string[] };
  const wishes = new Map<string, StoredWish>();
  /** A lantern as everyone sees it: no owner or reports, and a private one without its name. */
  /** A wish as everyone sees it: no owner or reports; a private one without its name, a hidden one without its words. */
  const pub = (s: StoredWish): Wish => ({ ...own(s), ...(s.hidden ? { text: '' } : {}) });
  /** …and as its owner sees it: its words too. */
  const own = ({ owner: _o, reports: _r, ...w }: StoredWish): Wish => (w.anon ? { ...w, name: '' } : w);
  /** Only once the saved lanterns are in may we save: saving after a failed load would wipe them. */
  let wishesLoaded = false;
  // (2026-12: 國學殿's id became wenshu, and the old wenshu, 虛空藏殿, xukongzang. Lanterns saved under the old ids are
  // renamed once, as they're first loaded by a server that knows the new ones: none were hung under the new ids before
  // it. A marker for each world stops a second run, which would move the south hall's on to the south-east; the list
  // as it was is kept beside it for 60 days.)
  const HALL_RENAME: Record<string, string> = { wenshu: 'xukongzang', guoxue: 'wenshu' }, RENAMED = `migrated-hall-ids-2026-12.w${W}`;
  for (let attempt = 1; attempt <= 5 && !wishesLoaded; attempt++) {
    try {
      const raw = (await store.load(WISHES_KEY)) ?? '[]', list = JSON.parse(raw) as StoredWish[];
      const rename = !(await store.load(RENAMED)) && !(await store.load('migrated-hall-ids-2026-12'));
      let moved = 0;
      if (rename) for (const w of list) { const to = w?.board ? HALL_RENAME[w.board] : undefined; if (to) (w.board = to as StoredWish['board']), moved++; }
      if (rename) { // (the marker even with none to move: any hung from now on are under the new ids)
        if (moved) {
          await store.save(`${WISHES_KEY}.before-hall-rename`, raw, 60 * 86400);
          await store.save(WISHES_KEY, JSON.stringify(list));
        }
        await store.save(RENAMED, new Date().toISOString());
        console.log(`[world ${W}] hall ids renamed on ${moved} saved lanterns`);
      }
      for (const w of list) if (w && typeof w.id === 'string' && Date.now() - w.at < wishTtlMs(w.board === 'hall' ? 'baosheng' : w.board)) wishes.set(w.id, w.board === 'hall' ? { ...w, board: 'baosheng' } : w); // the first wall was baosheng's
      wishesLoaded = true;
      console.log(`[world ${W}] loaded ${wishes.size} wish lanterns from ${store.kind}`);
    } catch (e) {
      console.warn(`[wishes] load failed (attempt ${attempt}):`, (e as Error).message);
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
  if (!wishesLoaded) console.error('[wishes] could not load the saved lanterns: new ones will NOT be saved (so the old ones are not overwritten)');
  /** The lanterns as loaded: one of these gone from the store when catching up was taken down on the server before. */
  const loadedWishIds = new Set(wishes.keys());
  const saveWishes = keeper(() => WISHES_KEY, 'wishes', () => JSON.stringify([...wishes.values()]), () => wishesLoaded, (stored) => {
    if (!wishesLoaded) return false;
    const list = parsed<unknown>(stored, null);
    if (!Array.isArray(list)) return false;
    let more = false;
    const inStore = new Set<string>(), hooks = new Set([...wishes.values()].map((w) => `${w.board}|${w.slot}`));
    for (const raw of list as StoredWish[]) {
      if (!raw || typeof raw.id !== 'string') continue;
      const s = raw.board === 'hall' ? { ...raw, board: 'baosheng' as const } : raw;
      inStore.add(s.id);
      const w = wishes.get(s.id);
      if (w) { // blessed or reported there meanwhile
        let seen = false;
        if ((s.prayers ?? 0) > (w.prayers ?? 0)) (w.prayers = s.prayers), (seen = more = true);
        for (const r of s.reports ?? []) if (!w.reports?.includes(r)) (w.reports = [...(w.reports ?? []), r]), (more = true);
        if (seen) broadcast({ t: 'wishUpdated', wish: pub(w) });
      } else if (!loadedWishIds.has(s.id) && Date.now() - s.at < wishTtlMs(s.board) && !hooks.has(`${s.board}|${s.slot}`)) { // lit there meanwhile (its hook still free here)
        wishes.set(s.id, s);
        hooks.add(`${s.board}|${s.slot}`);
        broadcast({ t: 'wishAdded', wish: pub(s) });
        more = true;
      }
    }
    for (const id of loadedWishIds) if (wishes.has(id) && !inStore.has(id)) { // taken down there meanwhile
      wishes.delete(id);
      broadcast({ t: 'wishRemoved', id });
      more = true;
    }
    return more;
  });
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
  // [line, slot, colour, who hung it] (who: 'a:<account id>'; kept for their profile's count, never sent: the others
  // are sent only the first three. Flags hung before this was kept have none), when it was hung (it comes down
  // FLAG_TTL_MS later; one saved before this was kept counts from when this server first loaded it).
  const FLAG_TTL_MS = 30 * 24 * 3600_000;
  const hungFlags: [number, number, number, (string | null)?, number?][] = [];
  const flagsSent = () => hungFlags.map(([line, slot, colour]) => [line, slot, colour] as [number, number, number]);
  const flagsOn = new Array<number>(FLAG_LINES_N).fill(0), flagTaken = new Set<string>();
  let flagsLoaded = false, flagsStamped = false;
  try {
    const saved: unknown = JSON.parse((await loadSure(FLAGS_KEY, 'flags')) ?? '[]');
    if (!Array.isArray(saved)) throw new Error('not a list');
    const now = Date.now();
    for (const f of saved as typeof hungFlags) {
      if (!Array.isArray(f) || f[0] >= FLAG_LINES_N || f[1] >= flagSlots(f[0]) || flagTaken.has(`${f[0]}:${f[1]}`)) continue; // (a line made shorter by a moved pole drops its extras)
      if (typeof f[4] !== 'number') (f[3] ??= null), (f[4] = now), (flagsStamped = true); // (hung before times were kept: its month runs from now)
      if (now - f[4]! >= FLAG_TTL_MS) { flagsStamped = true; continue; } // (its month ran out while the server was down)
      hungFlags.push(f), flagTaken.add(`${f[0]}:${f[1]}`), flagsOn[f[0]]++;
    }
    flagsLoaded = true;
    console.log(`[world ${W}] loaded ${hungFlags.length} prayer flags`);
  } catch (e) {
    console.warn('[flags] load failed: no flags can be hung on this server this run (what is kept stays)', (e as Error).message);
  }
  /** The flags' places as loaded (one hung there since, on the server before, is taken in when catching up). */
  const loadedFlagPlaces = new Set(flagTaken);
  const markFlags = keeper(() => FLAGS_KEY, 'flags', () => JSON.stringify(hungFlags), () => flagsLoaded, (stored) => {
    if (!flagsLoaded) return false;
    const saved = parsed<unknown>(stored, null);
    if (!Array.isArray(saved)) return false;
    let more = false;
    for (const f of saved as typeof hungFlags) {
      if (!Array.isArray(f) || !(f[0] >= 0 && f[0] < FLAG_LINES_N) || !(f[1] >= 0 && f[1] < flagSlots(f[0]))) continue;
      const place = `${f[0]}:${f[1]}`;
      if (flagTaken.has(place) || loadedFlagPlaces.has(place)) continue;
      if (typeof f[4] !== 'number') f[4] = Date.now();
      hungFlags.push(f), flagTaken.add(place), flagsOn[f[0]]++;
      broadcast({ t: 'flag', line: f[0], slot: f[1], color: f[2], by: '' });
      more = true;
    }
    return more;
  });
  function saveFlags() {
    markFlags();
    saveGivers();
  }
  if (flagsStamped) markFlags(); // (the times just given, and any taken down at load, are kept)
  // A flag comes down a month after it was hung: its place is free for another.
  setInterval(() => {
    const now = Date.now();
    let gone = false;
    for (let i = hungFlags.length - 1; i >= 0; i--) {
      const [line, slot, , , at] = hungFlags[i];
      if (now - (at ?? now) < FLAG_TTL_MS) continue;
      hungFlags.splice(i, 1), flagTaken.delete(`${line}:${slot}`), flagsOn[line]--;
      broadcast({ t: 'flagGone', line, slot });
      gone = true;
    }
    if (gone) markFlags();
  }, 3600_000);
  /** The flag huts someone is giving a flag at (one Garuda a hut at a time), till they're done or FLAG_STATION_HOLD_MS. */
  const flagStations = new Map<number, { by: Client; until: number }>();
  function freeFlagStation(st: number) {
    if (flagStations.delete(st)) broadcast({ t: 'flagStation', station: st, busy: false });
  }
  setInterval(() => { // (held too long: a tab closed mid-ceremony without saying)
    const now = Date.now();
    for (const [st, h] of flagStations) if (now >= h.until) freeFlagStation(st);
  }, 5000);
  /** Where the next flag goes: a line chosen at random among those with room (so they scatter round the ring), filled from its middle out. */
  function freeFlagSlot(): [number, number] | null {
    return FLAG_ORDER.find(([line, slot]) => !flagTaken.has(`${line}:${slot}`)) ?? null; // (nearest the table hut first, then further)
  }

  /** Lanterns off the wall being blessed: wish id → who (their connection, and the person: `who`), which spot before the altar, since when. */
  const blessings = new Map<string, { by: string; who: string; spot: number; board: string; since: number }>();
  /** A blessing takes about 20 s; under this it doesn't count, over BLESS_MAX_MS the lantern goes back by itself. */
  const BLESS_MIN_MS = 8_000, BLESS_MAX_MS = 90_000;
  const SEAT_GAP_MS = 250, BLESS_GAP_MS = 1_000;
  function endBlessing(id: string, counted: boolean) {
    const b = blessings.get(id);
    if (!b) return;
    blessings.delete(id);
    blessingNow.delete(b.who);
    const w = wishes.get(id);
    if (w && counted) {
      w.prayers = (w.prayers ?? 0) + 1;
      saveWishes();
      blessedAt.set(b.who, Date.now()); // (their next waits BLESS_AGAIN_MS)
    }
    broadcast({ t: 'blessing', id, by: null, spot: b.spot, prayers: w?.prayers ?? 0 });
  }

  const inventoryCount = (c: Client) => Object.values(c.inventory).reduce((a, b) => a + (b ?? 0), 0);

  /**
   * 供水: the seven chalices on a hall's table share one level, in fifths. A jug poured along them raises it one; one
   * goes (evaporated) every WATER_DROP_MS, counted from when they were last empty (an hour: full, empty again in five). Kept
   * with the offerings (offerings.json).
   */
  const waterLevels = new Map<string, { level: number; dropAt: number }>();
  /** A hall's chalices now: how full, and how long till the next fifth goes (0 when empty). */
  function waterAt(hall: string, now: number) {
    const w = waterLevels.get(hall);
    if (!w) return { level: 0, next: 0 };
    while (w.level > 0 && now >= w.dropAt) (w.level--, (w.dropAt += WATER_DROP_MS));
    if (w.level <= 0) return waterLevels.delete(hall), { level: 0, next: 0 };
    return { level: w.level, next: w.dropAt - now };
  }
  function liveWater(now: number) {
    const out: Record<string, [number, number]> = {};
    for (const hall of [...waterLevels.keys()]) {
      const w = waterAt(hall, now);
      if (w.level) out[hall] = [w.level, w.next];
    }
    return out;
  }

  /**
   * The tables (and the chalices' water) kept in the store, a day's worth: a deploy or a restart used to clear them.
   * Saved a moment after each change; read as the world starts; a deploy's overlap merged in (what the old server took
   * meanwhile, by id: each run's ids are its own, offerTag).
   */
  const OFFER_KEY = W === 1 ? 'offerings.json' : `offerings.w${W}.json`;
  type KeptOffering = HeldOffering;
  type KeptTables = { tables?: Record<string, unknown[]>; water?: Record<string, { level?: unknown; dropAt?: unknown }> };
  const KINDS: readonly string[] = ['incense', 'fruit', 'flower', 'water', 'perfume'];
  const goodOffering = (v: unknown): v is KeptOffering => {
    const o = v as KeptOffering;
    return !!o && typeof o === 'object' && typeof o.id === 'string' && o.id.length <= 40 && KINDS.includes(o.kind) && Number.isFinite(o.at) &&
      (o.fruit === undefined || isFruit(o.fruit)) && (o.flower === undefined || isFlower(o.flower)) && (o.side === undefined || o.side === 1 || o.side === -1) &&
      (o.until === undefined || Number.isFinite(o.until)) && (o.cut === undefined || (Number.isInteger(o.cut) && o.cut >= 1 && o.cut <= CROWDED.length));
  };
  const keptLevel = (v: { level?: unknown; dropAt?: unknown } | undefined) =>
    v && Number.isInteger(v.level) && (v.level as number) >= 1 && (v.level as number) <= WATER_FIFTHS && Number.isFinite(v.dropAt) ? { level: v.level as number, dropAt: v.dropAt as number } : null;
  let offeringsLoaded = false;
  try {
    const saved = parsed<KeptTables | null>(await loadSure(OFFER_KEY, 'offerings'), null), now = Date.now();
    for (const [hall, list] of Object.entries(saved?.tables ?? {})) {
      if (!OFFERING_HALL_IDS.has(hall) || !Array.isArray(list)) continue;
      const live = stillOffered(list.filter(goodOffering), now);
      if (live.length) offerings.set(hall, live);
    }
    for (const [hall, v] of Object.entries(saved?.water ?? {})) {
      const w = keptLevel(v);
      if (OFFERING_HALL_IDS.has(hall) && w) waterLevels.set(hall, w);
    }
    offeringsLoaded = true;
    if (offerings.size) console.log(`[world ${W}] loaded the offerings of ${offerings.size} tables`);
  } catch (e) {
    console.warn('[offerings] load failed: the tables start empty this run, and are not saved over', (e as Error).message);
  }
  const saveOfferings = keeper(() => OFFER_KEY, 'offerings', () => {
    const now = Date.now(), tables: Record<string, KeptOffering[]> = {}, water: Record<string, { level: number; dropAt: number }> = {};
    for (const [hall, list] of offerings) {
      const live = stillOffered(list, now);
      if (live.length) tables[hall] = live;
    }
    for (const hall of [...waterLevels.keys()]) {
      waterAt(hall, now);
      const w = waterLevels.get(hall);
      if (w) water[hall] = { level: w.level, dropAt: w.dropAt };
    }
    return JSON.stringify({ tables, water });
  }, () => offeringsLoaded, (stored) => {
    const saved = parsed<KeptTables | null>(stored, null);
    if (!offeringsLoaded || !saved || typeof saved !== 'object') return false;
    const now = Date.now();
    let more = false;
    for (const [hall, list] of Object.entries(saved.tables ?? {})) {
      if (!OFFERING_HALL_IDS.has(hall) || !Array.isArray(list)) continue;
      const mine = offerings.get(hall) ?? [], ids = new Set(mine.map((o) => o.id));
      const fresh = stillOffered(list.filter(goodOffering).filter((o) => !ids.has(o.id)), now);
      if (!fresh.length) continue;
      const table = [...stillOffered(mine, now), ...fresh];
      offerings.set(hall, table), (more = true);
      for (const o of fresh) broadcast({ t: 'offered', hall, offering: told(o, now), by: '' });
      tellCuts(hall, crowdTable(table, now), now);
    }
    for (const [hall, v] of Object.entries(saved.water ?? {})) {
      const w = keptLevel(v), cur = waterAt(hall, now);
      if (!OFFERING_HALL_IDS.has(hall) || !w || w.level <= cur.level || w.dropAt <= now) continue;
      waterLevels.set(hall, w), (more = true);
      broadcast({ t: 'waterLevel', hall, level: w.level, next: w.dropAt - now });
    }
    return more;
  });

  /** The perfume hut's mortars: who is at each (one person a mortar, PERFUME_MORTARS of them). */
  const mortars: (string | null)[] = Array.from({ length: PERFUME_MORTARS }, () => null);
  /** Away from the mortar (left it, or gone): it's free for another. (What they were making stays theirs: see Client.) */
  function leaveMortar(c: Client) {
    if (c.mortar < 0) return;
    const n = c.mortar;
    c.mortar = -1;
    if (mortars[n] !== c.id) return;
    mortars[n] = null;
    broadcast({ t: 'mortar', n, by: null });
  }

  /** An offering as pages are told it: how long ago it was offered, and how long it has left if a busy table cut it short. */
  function told({ at, until, cut, ...o }: HeldOffering, now: number): Offering {
    return until === undefined ? { ...o, ago: now - at } : { ...o, ago: now - at, left: until - now };
  }
  /** Tell every page of offerings a busy table just cut short (crowdTable), so they go from its table when the server's do. */
  function tellCuts(hall: string, cut: HeldOffering[], now: number) {
    if (cut.length) broadcast({ t: 'offeringsCut', hall, cuts: cut.map((o) => ({ id: o.id, left: o.until! - now })) });
  }

  /** What's still on the tables: burnt-out incense, what's had its day, and what a busy table cut short and is due, are gone. */
  function liveOfferings(now: number) {
    const out: Record<string, Offering[]> = {};
    for (const [hall, list] of offerings) {
      const live = stillOffered(list, now);
      if (live.length) out[hall] = live.map((o) => told(o, now));
    }
    return out;
  }

  /** The messages that change the welcome's packed part (lanterns and offerings). */
  const WORLD_MSGS = new Set<ServerMsg['t']>(['wishAdded', 'wishRemoved', 'wishUpdated', 'blessing', 'offered', 'offeringsCut', 'newDay']);
  /** To everyone in the temple (but `except`), with the next tick's frame. */
  function broadcast(msg: ServerMsg, except?: string) {
    const data = JSON.stringify(msg);
    if (WORLD_MSGS.has(msg.t)) {
      worldVer++;
      if (pack && sincePack.length >= 500) pack = null; // (a great deal since: pack afresh)
      else if (pack) sincePack.push(data);
    }
    for (const c of clients.values()) if (c.info && c.id !== except) c.out.push(data);
  }
  function broadcastLatest(key: string, msg: ServerMsg, x: number, z: number, r: number, every = 1) {
    const data = JSON.stringify(msg);
    latest.set(key, { data, x, z, r2: r * r, every });
    latestFar.set(key, data);
  }
  /** To those within `r` metres of `c` (an instrument struck: no one farther would hear it). */
  function broadcastNear(c: Client, r: number, msg: ServerMsg) {
    const data = JSON.stringify(msg), r2 = r * r;
    for (const o of clients.values()) {
      if (!o.info || o === c) continue;
      const dx = o.tr[0] - c.tr[0], dz = o.tr[2] - c.tr[2];
      if (dx * dx + dz * dz < r2) o.out.push(data);
    }
  }
  /** How far an instrument carries (the great bell's 160 m, client instruments.ts REACH, and a little more). */
  const STRIKE_HEARD_M = 175;

  /** Every lantern and offering, gzipped (a full temple's is about a megabyte of JSON; a thousand people rejoining after a
   * deploy would each have been sent their own at once). Packed afresh when something changed (at most once a second;
   * those joining meanwhile are sent what changed since, after it) and every 15 s (the offerings' ages move on). */
  function worldPack(now: number) {
    if (!pack || (pack.ver !== worldVer && now - pack.at >= 1000) || now - pack.at >= 15_000) {
      const z = gzipSync(JSON.stringify({ wishes: [...wishes.values()].map(pub), offerings: liveOfferings(now) }), { level: 6 });
      const buf = new ArrayBuffer(1 + z.length), u8 = new Uint8Array(buf);
      u8[0] = BIN_WORLD;
      u8.set(z, 1);
      pack = { buf, at: now, ver: worldVer };
      sincePack = [];
    }
    return pack;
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
        broadcastLatest(`gw:${wheel}`, { t: 'gw', wheel, ...w.sim.state(), at: now }, ...GW_AT[wheel], 160);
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
      if (joinedCount() >= WORLD_MAX) { // (this world's places all taken: the page offers another)
        send(c, { t: 'full' });
        return c.ws.close(4001, 'full');
      }
      c.info = {
        id: c.id,
        name: sanitizeName(msg.name),
        color: typeof msg.color === 'string' && COLOR_RE.test(msg.color) ? msg.color : '#c0392b',
      };
      c.tester = isTestName(c.info.name);
      c.gz = msg.gz === true;
      const now = Date.now();
      // (those near come as 'join's once they've said where they are: see refreshView)
      const welcome: Omit<WelcomeMsg, 'wishes' | 'offerings'> = {
        t: 'welcome',
        id: c.id,
        tz: TEMPLE_TZ,
        present: [...clients.values()].filter((o) => o.info && o.placed && !o.tester).length + (c.tester ? 0 : 1),
        seats: Object.fromEntries(seats),
        wheels: turningWheels(now),
        gw: greatWheelStates(),
        picked: {},
        myWishes: [...wishes.values()].filter((w) => w.owner === c.who).map((w) => w.id),
        deerFed: deerFedToday(W, now),
        incenseLeft: incenseLeftOf(c.who, now),
        myWishTexts: Object.fromEntries([...wishes.values()].filter((w) => w.owner === c.who && w.hidden).map((w) => [w.id, w.text])),
        account: c.account && { id: c.account.id, name: c.account.name },
        blessings: Object.fromEntries([...blessings].map(([id, b]) => [id, { by: b.by, spot: b.spot }])),
        water: liveWater(now),
        mortars: [...mortars],
        garden: [...plots].filter(([, pl]) => plotStage(pl.k, now - pl.at) !== 'over').map(([p, pl]) => plotMsg(p, pl, now, !!c.account && pl.o === c.who)),
        purse: c.account ? c.purse ?? { seeds: {}, spent: 0 } : undefined,
        carried: inventoryCount(c) || Object.values(c.flowers).some((n) => n) || c.water || c.almond || c.perfumes.length ? { fruit: c.inventory, flowers: c.flowers, water: c.water, almond: c.almond, perfumes: c.perfumes } : undefined,
        flags: flagsSent(),
        ...(({ left, next }) => ({ flagsLeft: left, flagsNext: next }))(flagsLeft(c.who, now)),
        flagStations: [...flagStations.keys()],
        notice: updateAt > now ? { kind: 'update', in: updateAt - now } : undefined,
        rooms: roomStates(),
        build: BUILD_ID,
        world: W,
        wishesElsewhere: (() => {
          const out: Record<string, number> = {};
          for (const w of worlds) if (w.id !== W) for (const b of w.ownedBoards(c.who, now)) out[b] ??= w.id;
          return out;
        })(),
      };
      if (c.gz) {
        // the lanterns and offerings packed (shared by all joining meanwhile), the rest, then what's changed since the pack
        sendRaw(c, worldPack(now).buf);
        sendRaw(c, JSON.stringify(welcome));
        c.out.push(...sincePack);
      } else sendRaw(c, JSON.stringify({ ...welcome, offerings: liveOfferings(now), wishes: [...wishes.values()].map(pub) } satisfies WelcomeMsg));
      const news = c.account && gardenNews.get(c.account.id); // (what others picked of theirs while they were away)
      if (news) send(c, { t: 'gardenNews', flowers: news[0], fruit: news[1] });
      return; // others are shown them once they've said where they are (see 'move')
    }

    switch (msg.t) {
      case 'move':
        if (isTransform(msg.tr)) {
          c.tr = msg.tr;
          c.ver++;
          c.placed = true; // (those near are told of them at the next tick: see refreshView)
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
        // (its speed after the last of the pushes, 3 times a second, to those about the pusher: a crowd mashing the wheels
        // otherwise sent everyone round the stupa 10 KB/s; the pusher's own wheel has already turned on their screen)
        broadcastLatest(`push:${msg.wheel}`, { t: 'push', wheel: msg.wheel, by: c.id, speed }, c.tr[0], c.tr[2], 70, 3);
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
        if (msg.inst === 'bodhi-bell') return; // (the great bell is heard only by whoever rings it; pages still on the old client send it)
        const now = Date.now();
        if (now - c.lastStrike < 300) return;
        c.lastStrike = now;
        broadcastNear(c, STRIKE_HEARD_M, { t: 'strike', inst: msg.inst, by: c.id });
        break;
      }
      case 'flagHang': {
        const now = Date.now();
        if (!Number.isInteger(msg.color) || msg.color < 0 || msg.color >= FLAG_COLOURS.length) return;
        if (!c.account) return send(c, { t: 'flagDenied', reason: 'login' }); // (prayer flags need an account, like wishes)
        if (!c.account.verified) return send(c, { t: 'flagDenied', reason: 'verify' }); // (…whose email is confirmed)
        if (!flagsLoaded) return send(c, { t: 'flagDenied', reason: 'slow' }); // (this server's flags didn't load: hung now, they'd be lost, the day's allowance spent)
        const st = Number.isInteger(msg.station) && msg.station! >= 0 && msg.station! < FLAG_STATIONS ? msg.station! : 0;
        const held = flagStations.get(st);
        if (held && held.by !== c && now < held.until) return send(c, { t: 'flagDenied', reason: 'station' }); // (one Garuda a hut: someone's is on his way)
        if (now - c.lastFlag < 20000) return send(c, { t: 'flagDenied', reason: 'slow' });
        const quota = flagsLeft(c.who, now); // (FLAGS_PER_DAY a person in any 24 hours: an account's on any device)
        if (quota.left <= 0) return send(c, { t: 'flagDenied', reason: 'day', next: quota.next });
        const at = freeFlagSlot();
        if (!at) return send(c, { t: 'flagDenied', reason: 'full' });
        c.lastFlag = now;
        flagGivers.set(c.who, [...(flagGivers.get(c.who) ?? []), now]);
        const after = flagsLeft(c.who, now);
        send(c, { t: 'flagsLeft', left: after.left, next: after.next });
        hungFlags.push([at[0], at[1], msg.color, c.who, now]), flagTaken.add(`${at[0]}:${at[1]}`), flagsOn[at[0]]++;
        saveFlags();
        broadcast({ t: 'flag', line: at[0], slot: at[1], color: msg.color, by: c.id });
        flagStations.set(st, { by: c, until: now + FLAG_STATION_HOLD_MS });
        broadcast({ t: 'flagStation', station: st, busy: true });
        break;
      }
      case 'flagDone': {
        const held = flagStations.get(msg.station);
        if (held?.by === c) freeFlagStation(msg.station);
        break;
      }
      case 'wish': {
        if (!c.account) return send(c, { t: 'wishDenied', reason: 'login' }); // hanging a wish needs an account (guests: sign in, then reconnect)
        if (!c.account.verified) return send(c, { t: 'wishDenied', reason: 'verify' }); // …whose email is confirmed (Google's always is)
        const now = Date.now();
        const title = sanitizeText(msg.title, WISH_TITLE_MAX), text = sanitizeText(msg.text, WISH_TEXT_MAX), asName = sanitizeText(msg.name, MAX_NAME_LEN);
        if (!title) return send(c, { t: 'wishDenied', reason: 'empty' });
        if (isBlocked(`${title} ${text}`) || (asName && isBlockedName(asName))) return send(c, { t: 'wishDenied', reason: 'blocked' });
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
        // One lantern a person in each hall (every hall's walls, the lamp hall's too), four in the garden; per account, and
        // across every world (a person's place on a wall is theirs wherever it hangs: lighting one in each world is not
        // the point). When it hangs in another world, they're told which.
        const mine = worlds.map((w) => w.owned(c.who, board, now));
        if (mine.reduce((a, b) => a + b, 0) >= (isHall ? WISHES_PER_PERSON_HALL : WISHES_PER_PERSON)) {
          return send(c, { t: 'wishDenied', reason: 'limit', ...(mine[W - 1] ? {} : { world: worlds[mine.findIndex((n) => n > 0)].id }) });
        }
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
        const wish: StoredWish = { id: randomUUID().slice(0, 12), board, slot, title, text, color, name: asName || c.account.name || c.info.name, at: now, owner: c.who, ...(msg.anon === true ? { anon: true as const } : {}), ...(msg.hidden === true ? { hidden: true as const } : {}) }; // (the name written on its form, the account's when none: not the socket's; kept on a private one too, never sent)
        wishes.set(wish.id, wish);
        saveWishes();
        broadcast({ t: 'wishAdded', wish: pub(wish) }, c.id);
        send(c, { t: 'wishAdded', wish: own(wish), mine: true }); // (its words too, hidden or not: theirs)
        break;
      }
      case 'wishEdit': {
        const w = typeof msg.id === 'string' ? wishes.get(msg.id) : undefined;
        if (!w || w.owner !== c.who) return;
        const title = sanitizeText(msg.title, WISH_TITLE_MAX), text = sanitizeText(msg.text, WISH_TEXT_MAX), asName = sanitizeText(msg.name, MAX_NAME_LEN);
        if (!title) return send(c, { t: 'wishDenied', reason: 'empty' });
        if (isBlocked(`${title} ${text}`) || (asName && isBlockedName(asName))) return send(c, { t: 'wishDenied', reason: 'blocked' });
        if (!underLimit(`wish-edit:${c.who}`, 30, 3600_000)) return send(c, { t: 'wishDenied', reason: 'busy' });
        noteHit(`wish-edit:${c.who}`);
        const color = Number.isInteger(msg.color) && msg.color >= 0 && msg.color < WISH_COLOURS ? msg.color : w.color;
        w.title = title;
        w.text = text;
        w.color = color;
        if (typeof msg.name === 'string') w.name = asName || c.account?.name || c.info?.name || w.name; // (its name rewritten; emptied: the account's again. Older clients send none: kept)
        if (msg.anon === true) w.anon = true;
        else if (msg.anon === false) delete w.anon;
        if (msg.hidden === true) w.hidden = true;
        else if (msg.hidden === false) delete w.hidden;
        saveWishes();
        broadcast({ t: 'wishUpdated', wish: pub(w) }, c.id);
        send(c, { t: 'wishUpdated', wish: own(w) }); // (to the one who changed it: with its words, hidden or not)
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
        if (!w || (w.board ?? 'garden') === 'garden') return; // (old garden lanterns carry no board)
        const b = blessings.get(w.id);
        if (msg.done) return b?.by === c.id ? endBlessing(w.id, Date.now() - b.since >= BLESS_MIN_MS) : undefined;
        if (b || [...blessings.values()].some((x) => x.by === c.id)) return; // in someone's hands already; one at a time
        const who = blesser(c);
        if (blessingNow.has(who)) return; // (one in their hands already, in another tab or world)
        const wait = (blessedAt.get(who) ?? 0) + BLESS_AGAIN_MS - Date.now();
        if (wait > 0) return send(c, { t: 'blessDenied', id: w.id, wait }); // (they blessed one a moment ago, here or on another device)
        if (Date.now() - c.lastBless < BLESS_GAP_MS) return;
        c.lastBless = Date.now();
        const taken = new Set([...blessings.values()].filter((x) => x.board === w.board).map((x) => x.spot));
        const spot = [...Array(BLESS_SPOTS).keys()].find((i) => !taken.has(i)) ?? taken.size % BLESS_SPOTS; // all taken: share
        blessings.set(w.id, { by: c.id, who, spot, board: w.board ?? '', since: Date.now() });
        blessingNow.add(who);
        broadcast({ t: 'blessing', id: w.id, by: c.id, spot });
        break;
      }
      case 'report': {
        if (!c.account?.verified) return; // (signed-in and confirmed only: guests', or throwaway sign-ups', reports could take any wish down)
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
        if (typeof msg.deer !== 'string' || !DEER_ID_RE.test(msg.deer)) return; // (the valley's deer only: each is counted for the day)
        const now = Date.now();
        if (now - c.lastFeed < 800) return;
        // The fruit they offered, or whatever else they're carrying.
        const fruit = isFruit(msg.fruit) && c.inventory[msg.fruit] ? msg.fruit : FRUITS.find((f) => c.inventory[f]);
        if (!fruit) return;
        if (leftToday('deer', msg.deer, `w${W}`, now) <= 0) return send(c, { t: 'deerFull', deer: msg.deer }); // (eaten its fill today: from everyone here)
        c.lastFeed = now;
        c.inventory[fruit]!--;
        countToday('deer', msg.deer, `w${W}`, 1);
        broadcast({ t: 'fed', deer: msg.deer, by: c.id, fruit, meals: DEER_MEALS_PER_DAY - leftToday('deer', msg.deer, `w${W}`, now) });
        break;
      }
      case 'pick':
      case 'pickFlower':
        return; // (a page from before the gardens were planted by hand: nothing grows there by itself now)
      case 'seedBuy': {
        if (!c.account) return send(c, { t: 'gardenDenied', reason: 'login' });
        if (!isSeed(msg.seed) || !Number.isInteger(msg.n) || msg.n < 1 || msg.n > seedsMax(msg.seed)) return;
        if (c.pursing) return send(c, { t: 'gardenDenied', reason: 'busy' });
        c.pursing = true;
        const seed = msg.seed, n = msg.n, cost = seedCost(seed) * n;
        let why: 'merit' | 'held' | null = null as 'merit' | 'held' | null;
        void auth.purse(c.account.id, typeof msg.merit === 'number' ? msg.merit : null, (a) => {
          const sameKind = (Object.entries(a.seeds) as [Seed, number][]).reduce((sum, [s, k]) => sum + (isTreeSeed(s) === isTreeSeed(seed) ? k : 0), 0);
          if (sameKind + n > capOf(seedsMax(seed))) return (why = 'held'), false; // (flower seeds all together, tree seeds all together)
          if (a.merit - a.spent < cost) return (why = 'merit'), false;
          a.spent += cost;
          a.seeds[seed] = (a.seeds[seed] ?? 0) + n;
          return true;
        }).then((purse) => {
          c.pursing = false;
          if (!purse) return send(c, { t: 'gardenDenied', reason: 'busy' });
          c.purse = purse;
          if (why) send(c, { t: 'gardenDenied', reason: why });
          send(c, { t: 'purse', purse });
        });
        break;
      }
      case 'plant': {
        const denied = (reason: Extract<ServerMsg, { t: 'gardenDenied' }>['reason']) => send(c, { t: 'gardenDenied', reason });
        if (!c.account) return denied('login');
        const kind = plotKind(msg.plot);
        if (!kind || !isSeed(msg.seed) || (kind === 't') !== isTreeSeed(msg.seed)) return;
        if (!gardenLoaded || c.pursing) return denied('busy');
        const plot = msg.plot, seed = msg.seed, owner = c.who, name = c.account.name || c.info.name, id = c.account.id;
        if (plots.has(plot) || planting.has(plot)) return denied('taken');
        const count = kind === 't' ? 'plantTree' : 'plantFlower', place = `garden@${plantersDay(msg.tzo, Date.now())}`; // (a day of the planter's own)
        let coming = 0; // (theirs of this kind on its way into the ground: counted with today's)
        for (const [p, o] of planting) if (o === owner && plotKind(p) === kind) coming++;
        if (leftToday(count, owner, place, Date.now()) - coming <= 0) return denied('limit'); // (FLOWER_PLANTS_PER_DAY, TREE_PLANTS_PER_DAY a temple day)
        c.pursing = true;
        planting.set(plot, owner);
        let had = false;
        void auth.purse(id, null, (a) => {
          if (!((a.seeds[seed] ?? 0) > 0)) return false;
          a.seeds[seed]--;
          return (had = true);
        }).then((purse) => {
          c.pursing = false;
          planting.delete(plot);
          if (!purse) return denied('busy');
          c.purse = purse;
          send(c, { t: 'purse', purse });
          if (!had) return denied('noSeed');
          const pl: Planted = { k: seed, o: owner, n: name, at: Date.now() };
          countToday(count, owner, place, 1);
          plots.set(plot, pl);
          saveGarden();
          broadcast({ t: 'plot', p: plot, plot: plotMsg(plot, pl, pl.at) }, c.id);
          send(c, { t: 'plot', p: plot, plot: plotMsg(plot, pl, pl.at, true) });
        });
        break;
      }
      case 'harvest': {
        if (!c.account) return send(c, { t: 'needAccount' }); // (picking, as planting, is an account's)
        const denied = (reason: Extract<ServerMsg, { t: 'gardenDenied' }>['reason']) => send(c, { t: 'gardenDenied', reason });
        const p = msg.plot, pl = typeof p === 'string' ? plots.get(p) : undefined, now = Date.now();
        if (!pl) return denied('gone');
        const age = now - pl.at, stage = plotStage(pl.k, age);
        if (stage === 'growing') return denied('unripe');
        if (stage === 'over') {
          plots.delete(p), saveGarden();
          broadcast({ t: 'plot', p, plot: null });
          return denied('gone');
        }
        if (isTreeSeed(pl.k)) {
          const taken = pl.c ?? 0;
          if (taken >= TREE_FRUIT) { // (bare: it should have gone with its last fruit)
            plots.delete(p), saveGarden();
            broadcast({ t: 'plot', p, plot: null });
            return denied('gone');
          }
          if (pl.k === 'almond' ? c.almond >= capOf(ALMOND_MAX) : inventoryCount(c) >= capOf(INVENTORY_MAX)) return denied('full');
          pl.d = 0;
          pl.c = taken + 1;
          if (pl.k === 'almond') send(c, { t: 'almond', n: ++c.almond }); // (an almond: one in the hand, for the perfume hut)
          else c.inventory[pl.k] = (c.inventory[pl.k] ?? 0) + 1;
          if (pl.c >= TREE_FRUIT) plots.delete(p), broadcast({ t: 'plot', p, plot: null }); // (its last fruit: the tree goes, the plot is free)
          else broadcast({ t: 'plot', p, plot: plotMsg(p, pl, now) });
        } else {
          if (Object.values(c.flowers).reduce((a, b) => a + (b ?? 0), 0) >= capOf(FLOWERS_CARRY_MAX)) return denied('full');
          pl.c = (pl.c ?? 0) + 1; // (picked FLOWER_PICKS times: then it's gone, and the plot is free)
          c.flowers[pl.k] = (c.flowers[pl.k] ?? 0) + 1;
          if (pl.c >= FLOWER_PICKS) plots.delete(p), broadcast({ t: 'plot', p, plot: null });
          else broadcast({ t: 'plot', p, plot: plotMsg(p, pl, now) });
        }
        saveGarden();
        broadcast({ t: 'harvested', p, seed: pl.k, by: c.id });
        if (pl.o !== c.who) gardenPicked(pl.o, isTreeSeed(pl.k)); // (their own: theirs to pick, and nothing earned)
        break;
      }
      case 'discard': {
        // The inventory's "discard": one thing put down for good. A crop thrown away (fruit, a flower, the almond) is
        // counted for its account's day: warned from CROPS_WARN_PER_DAY, banned at CROPS_BAN_PER_DAY.
        if (!c.account) return;
        let crop = false;
        if (msg.what === 'fruit' && isFruit(msg.kind) && (c.inventory[msg.kind] ?? 0) > 0) c.inventory[msg.kind]!--, (crop = true);
        else if (msg.what === 'flower' && isFlower(msg.kind) && (c.flowers[msg.kind] ?? 0) > 0) c.flowers[msg.kind]!--, (crop = true);
        else if (msg.what === 'almond' && c.almond > 0) send(c, { t: 'almond', n: --c.almond }), (crop = true);
        if (crop) {
          const id = c.account.id, now = Date.now();
          countToday('discard', c.who, 'garden', 1);
          const n = CROPS_BAN_PER_DAY - leftToday('discard', c.who, 'garden', now);
          if (n >= CROPS_BAN_PER_DAY) {
            console.log(`[ban] account ${id}: ${n} crops thrown away today`);
            send(c, { t: 'banned' });
            void auth.ban(id);
          } else if (n >= CROPS_WARN_PER_DAY) send(c, { t: 'cropWarning', n });
          break;
        }
        if (msg.what === 'perfume' && isFlower(msg.kind) && c.perfumes.includes(msg.kind)) {
          c.perfumes.splice(c.perfumes.indexOf(msg.kind), 1);
          send(c, { t: 'perfume', n: c.perfumes.length, kinds: c.perfumes });
        } else if (msg.what === 'seed' && c.account && isSeed(msg.kind) && !c.pursing) {
          const seed = msg.kind;
          c.pursing = true;
          void auth.purse(c.account.id, null, (a) => ((a.seeds[seed] ?? 0) > 0 ? (a.seeds[seed]--, true) : false)).then((purse) => {
            c.pursing = false;
            if (purse) send(c, { t: 'purse', purse: (c.purse = purse) });
          });
        }
        break;
      }
      case 'gardenAck': {
        const cur = c.account && gardenNews.get(c.account.id);
        if (!c.account || !cur) return;
        const n = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : 0);
        cur[0] = Math.max(0, cur[0] - n(msg.flowers));
        cur[1] = Math.max(0, cur[1] - n(msg.fruit));
        if (!cur[0] && !cur[1]) gardenNews.delete(c.account.id);
        saveNews();
        break;
      }
      case 'pickAlmond':
        return; // (the almond trees that stood in the orchard are gone: almonds come off the trees people plant, by 'harvest')
      case 'mortar': {
        const n = Number(msg.n);
        if (!Number.isInteger(n) || n < 0 || n >= PERFUME_MORTARS) return;
        if (!msg.on) return void (c.mortar === n && leaveMortar(c));
        if (!c.account) return send(c, { t: 'needAccount' }); // (making perfume is an account's)
        if (mortars[n] && mortars[n] !== c.id) return send(c, { t: 'mortar', n, by: mortars[n] }); // (someone's there: told who)
        if (c.mortar >= 0 && c.mortar !== n) leaveMortar(c);
        c.mortar = n;
        mortars[n] = c.id;
        broadcast({ t: 'mortar', n, by: c.id });
        send(c, { t: 'perfumeStage', stage: c.perfumeStage, flower: (c.perfumeStage === 2 && c.perfumeFlower) || undefined }); // (where they left off)
        break;
      }
      case 'perfume': {
        // At a mortar only. What goes in is taken from you as it goes in: starting over ('reset') loses it; walking
        // away doesn't (it's there when you step back up). The bottle is yours only once both are in.
        if (c.mortar < 0 || mortars[c.mortar] !== c.id) return send(c, { t: 'perfumeStage', stage: c.perfumeStage });
        if (msg.step === 'reset') (c.perfumeStage = 0), (c.perfumeFlower = null);
        else if (msg.step === 'almond' && c.perfumeStage === 0 && c.almond >= 1 && c.perfumes.length < capOf(PERFUME_CARRY_MAX)) { // (no room for another bottle: nothing is begun)
          c.almond--;
          c.perfumeStage = 1;
          send(c, { t: 'almond', n: c.almond });
        } else if (msg.step === 'flower' && c.perfumeStage === 1 && isFlower(msg.flower) && (c.flowers[msg.flower] ?? 0) > 0) {
          c.flowers[msg.flower]!--;
          c.perfumeStage = 2;
          c.perfumeFlower = msg.flower;
          return send(c, { t: 'perfumeStage', stage: 2, flower: msg.flower });
        } else if (msg.step === 'bottle' && c.perfumeStage === 2 && c.perfumeFlower && c.perfumes.length < capOf(PERFUME_CARRY_MAX)) {
          c.perfumes.push(c.perfumeFlower); // (the bottle is that flower's: its colour, its name)
          c.perfumeStage = 0;
          c.perfumeFlower = null;
          send(c, { t: 'perfume', n: c.perfumes.length, kinds: c.perfumes });
        }
        send(c, { t: 'perfumeStage', stage: c.perfumeStage }); // (where it stands now: also the answer to a step that wasn't taken)
        break;
      }
      case 'drawWater': {
        if (!c.account) return send(c, { t: 'needAccount' }); // (carrying water is an account's)
        const now = Date.now();
        if (now - c.lastWater < 500) return;
        c.lastWater = now;
        if (c.water >= capOf(WATER_CARRY_MAX)) return send(c, { t: 'waterDenied', reason: 'carrying' }); // (as many jugs as may be carried)
        c.water++;
        send(c, { t: 'water', n: c.water });
        break;
      }
      case 'pourWater': {
        c.water = Math.max(0, c.water - 1); // (one jug poured out)
        send(c, { t: 'water', n: c.water });
        break;
      }
      case 'offer': {
        if (typeof msg.hall !== 'string' || !OFFERING_HALL_IDS.has(msg.hall)) return; // (a real hall's table, or the stupa court's burner)
        const now = Date.now();
        if (now - c.lastOffer < 800) return;
        // Drop what's gone (burnt-out incense, what's had its day, the earliest of a busy table's cut short: crowdTable) as we go, so the list stays small and their places free up.
        const list = stillOffered(offerings.get(msg.hall) ?? [], now);
        const added: Omit<Offering, 'ago'>[] = [];
        const unseen: Omit<Offering, 'ago'>[] = []; // (taken, the table being full: not on it, told to the giver alone)
        const count = (kind: Offering['kind']) => list.filter((o) => o.kind === kind).length;
        if (msg.kind === 'incense') { // (INCENSE_PER_DAY_PER_HALL a person: one alone can't keep every hall's bowl full)
          if (leftToday('incense', c.who, msg.hall, now) <= 0) return send(c, { t: 'offerDenied', reason: 'daily' });
          countToday('incense', c.who, msg.hall, 1);
          (count('incense') >= MAX_INCENSE_PER_HALL ? unseen : added).push({ id: offerId(), kind: 'incense' });
        } else if (msg.kind === 'fruit' && Array.isArray(msg.fruits)) {
          // The whole basket at once, as much as there's room for on the plates and as this person may still offer here today.
          let room = MAX_FRUIT_PER_HALL - count('fruit');
          const allowed = leftToday('fruit', c.who, msg.hall, now);
          const side = msg.side === 1 || msg.side === -1 ? msg.side : undefined; // (the end of the table they stand at: its plates take the fruit)
          const have = { ...c.inventory };
          let wanted = 0;
          for (const f of msg.fruits.slice(0, capOf(INVENTORY_MAX))) {
            if (!isFruit(f) || !have[f]) continue;
            have[f]!--;
            wanted++;
            if (added.length + unseen.length >= allowed) continue;
            c.inventory[f]!--;
            const o: Omit<Offering, 'ago'> = side ? { id: offerId(), kind: 'fruit', fruit: f, side } : { id: offerId(), kind: 'fruit', fruit: f };
            if (room > 0) room--, added.push(o);
            else unseen.push(o); // (the plates full: taken all the same)
          }
          const n = added.length + unseen.length;
          if (!n) return send(c, { t: 'offerDenied', reason: !wanted ? 'noFruit' : 'daily' });
          countToday('fruit', c.who, msg.hall, n);
          if (n < wanted && n >= allowed) send(c, { t: 'offerPartial', hall: msg.hall, offered: n, kept: wanted - n }); // (the rest stays in the basket)
        } else if (msg.kind === 'flower' && Array.isArray(msg.flowers)) {
          // Into the vases, as many as there's room for and as this person may still offer here today (the rest stay in hand).
          let room = MAX_FLOWERS_PER_HALL - count('flower'), wanted = 0;
          const allowed = leftToday('flower', c.who, msg.hall, now), have = { ...c.flowers };
          for (const f of msg.flowers.slice(0, capOf(INVENTORY_MAX))) {
            if (!isFlower(f) || !have[f]) continue;
            have[f]!--;
            wanted++;
            if (added.length + unseen.length >= allowed) continue;
            c.flowers[f]!--;
            const o: Omit<Offering, 'ago'> = { id: offerId(), kind: 'flower', flower: f };
            if (room > 0) room--, added.push(o);
            else unseen.push(o); // (the vases full: taken all the same)
          }
          const n = added.length + unseen.length;
          if (!n) return send(c, { t: 'offerDenied', reason: !wanted ? 'noFlower' : 'daily' });
          countToday('flower', c.who, msg.hall, n);
          if (n < wanted && n >= allowed) send(c, { t: 'offerPartial', hall: msg.hall, offered: n, kept: wanted - n });
        } else if (msg.kind === 'perfume') {
          // A bottle of perfume, onto the table's two trays (twenty to a tray); it stays an hour, as fruit does.
          if (c.perfumes.length < 1) return send(c, { t: 'offerDenied', reason: 'noPerfume' });
          if (leftToday('perfume', c.who, msg.hall, now) <= 0) return send(c, { t: 'offerDenied', reason: 'daily' });
          const chosen = isFlower(msg.flower) ? c.perfumes.indexOf(msg.flower) : -1, made = c.perfumes.splice(Math.max(0, chosen), 1)[0]; // (the bottle asked for, if they carry it; else the first)
          countToday('perfume', c.who, msg.hall, 1);
          (count('perfume') >= MAX_PERFUME_PER_HALL ? unseen : added).push({ id: offerId(), kind: 'perfume', flower: made }); // (the trays full: taken all the same)
          send(c, { t: 'perfume', n: c.perfumes.length, kinds: c.perfumes });
        } else if (msg.kind === 'water') {
          // A jug, poured along the table's seven chalices: each a fifth fuller (see waterAt). Not one of the table's
          // listed offerings any more (a bowl on a rack, for an hour): the chalices' level is told on its own.
          if (c.water < 1) return send(c, { t: 'offerDenied', reason: 'noWater' });
          if (leftToday('water', c.who, msg.hall, now) <= 0) return send(c, { t: 'offerDenied', reason: 'daily' });
          const w = waterAt(msg.hall, now);
          c.water--;
          countToday('water', c.who, msg.hall, 1);
          c.lastOffer = now;
          if (w.level >= WATER_FIFTHS) { // (full already: the merit, and the pouring played to the giver; the level and its timer as they were)
            send(c, { t: 'offered', hall: msg.hall, offering: { id: offerId(), kind: 'water', ago: 0, unseen: true }, by: c.id });
            send(c, { t: 'water', n: c.water });
            break;
          }
          const next = w.level ? w.next : WATER_DROP_MS;
          waterLevels.set(msg.hall, { level: w.level + 1, dropAt: now + next });
          broadcast({ t: 'offered', hall: msg.hall, offering: { id: offerId(), kind: 'water', ago: 0 }, by: c.id }); // (the one who poured hears it was taken; a page from before the chalices draws its bowl)
          broadcast({ t: 'waterLevel', hall: msg.hall, level: w.level + 1, next });
          saveOfferings();
          send(c, { t: 'water', n: c.water }); // (the jugs still carried: it said 0, from when one was carried, and the other two couldn't be poured)
          break;
        } else return;
        c.lastOffer = now;
        const table: HeldOffering[] = [...list, ...added.map((o) => ({ ...o, at: now }))];
        offerings.set(msg.hall, table);
        const cut = crowdTable(table, now); // (a busy table: the earliest have their time left cut short)
        if (added.length) saveOfferings();
        for (const o of added) broadcast({ t: 'offered', hall: msg.hall, offering: { ...o, ago: 0 }, by: c.id });
        for (const o of unseen) send(c, { t: 'offered', hall: msg.hall, offering: { ...o, ago: 0, unseen: true }, by: c.id });
        tellCuts(msg.hall, cut, now);
        break;
      }
    }
  }

  function accept(ws: WebSocket, req: http.IncomingMessage) {
    ws.on('error', () => ws.terminate()); // (a frame over MAX_MSG_BYTES, or a malformed one: without this, the whole server fell over)
    const ip = ipOf(req);
    const signedIn = upgradeSessions.get(req) ?? null;
    if ((connsByIp.get(ip) ?? 0) >= MAX_CONN_PER_IP || allClients.size >= MAX_SOCKETS) return ws.close(1013, 'busy');
    const n = takeN();
    if (n < 0) return ws.close(1013, 'busy');
    connsByIp.set(ip, (connsByIp.get(ip) ?? 0) + 1);
    const c: Client = {
      id: randomUUID().slice(0, 8),
      ws,
      info: null,
      tr: [0, 0, 55, 0, 0, 0],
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
      almond: 0,
      perfumes: [],
      hands: freshHands(),
      perfumeStage: 0,
      perfumeFlower: null,
      mortar: -1,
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
      purse: signedIn ? { seeds: (signedIn.account.seeds ?? {}) as Purse['seeds'], spent: signedIn.account.spent ?? 0 } : null,
      pursing: false,
      gz: false,
      tester: false,
      n,
      ver: 0,
      view: new Map(),
      viewX: Infinity,
      viewZ: Infinity,
      out: [],
      mark: 0,
    };
    // What they carry is their hands' (the account's, if signed in: read as the socket opened; see Hands).
    for (const k of HAND_KEYS) Object.defineProperty(c, k, { get: () => c.hands[k], set: (v) => void ((c.hands as unknown as Record<string, unknown>)[k] = v), enumerable: true, configurable: true });
    if (signedIn) {
      const id = signedIn.account.id, e = handsOf.get(id) ?? { h: freshHands(), saved: '', at: 0, noSave: true as const }; // (not read: nothing saved over what's kept)
      handsOf.set(id, ((e.at = Date.now()), e));
      c.hands = e.h;
    }
    clients.set(c.id, c);
    allClients.set(c.id, c);
    byN.set(n, c);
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
      if (c.account) void saveHands(c.account.id); // (what they carry, kept for their next visit: see Hands)
      const n = (connsByIp.get(c.ip) ?? 1) - 1;
      if (n > 0) connsByIp.set(c.ip, n);
      else connsByIp.delete(c.ip);
      try {
        for (const [id, b] of blessings) if (b.by === c.id) endBlessing(id, false);
        releaseSeat(c);
        leaveMortar(c);
        for (const [st, h] of flagStations) if (h.by === c) freeFlagStation(st); // (gone mid-ceremony: their hut is free)
        for (const w of greatWheels.values()) w.sim.remove(c.id);
      } catch (e) {
        console.error('[close] letting go of what they held failed', e);
      } finally { // (whatever happened above, they're gone: no ghost left in the temple)
        clients.delete(c.id);
        allClients.delete(c.id);
        byN.delete(c.n);
        const gone = JSON.stringify({ t: 'leave', id: c.id } satisfies ServerMsg);
        for (const o of clients.values()) if (o.view.delete(c)) o.out.push(gone); // (those who were shown them)
      }
    });
  }

  /** The whole temple for the map: how many are here, and a dot for every few metres someone stands in (one frame, the same for all). */
  function sendCrowd() {
    const cells = new Set<number>();
    let present = 0;
    for (const c of clients.values()) {
      if (!c.info || !c.placed || c.tester) continue;
      present++;
      const k = crowdCell(c.tr[0], c.tr[2]);
      if (k >= 0) cells.add(k);
    }
    const buf = writeCrowd(present, cells, cells.size);
    for (const c of clients.values()) if (c.info) guard(() => sendRaw(c, buf));
  }

  /** This world's part of the tick (see the ticker below): whom each is shown, and their frame. */
  function tickWorld() {
    const grid = new Map<number, Client[]>(); // everyone who can be seen, by where they stand
    for (const c of clients.values()) {
      if (!c.info || !c.placed || c.tester) continue;
      const k = gridKey(Math.floor(c.tr[0] / GRID), Math.floor(c.tr[2] / GRID)), cell = grid.get(k);
      if (cell) cell.push(c);
      else grid.set(k, [c]);
    }
    const nearNow = [...latest].filter(([, e]) => tick % e.every === 0), farNow = tick % FAR_TICKS === 0 ? [...latestFar.values()] : [];
    for (const [k] of nearNow) latest.delete(k);
    if (farNow.length) (latestFar.clear(), latest.clear());
    for (const c of clients.values()) {
      if (!c.info) continue;
      guard(() => {
        if (c.placed && ((tick + c.n) % 10 === 0 || Math.abs(c.tr[0] - c.viewX) + Math.abs(c.tr[2] - c.viewZ) > 16)) refreshView(c, grid);
        // text first (comers' 'join's before the moves that name them), all of it in one frame
        const parts = farNow.length ? c.out.concat(farNow) : c.out;
        for (const [, e] of nearNow) {
          const dx = c.tr[0] - e.x, dz = c.tr[2] - e.z;
          if (dx * dx + dz * dz < e.r2 && !farNow.length) parts.push(e.data); // (a far tick has them all already)
        }
        c.out = [];
        sendTick(c, parts.length ? (parts.length === 1 ? parts[0] : `[${parts.join(',')}]`) : '');
      });
    }
    if (tick % (CROWD_MS / 100) === 0) guard(sendCrowd);
  }

  // A lantern held too long (a closed tab, a stalled client) goes back on its wall.
  setInterval(() => {
    const now = Date.now();
    for (const [id, b] of blessings) if (now - b.since > BLESS_MAX_MS || !wishes.has(id)) endBlessing(id, false);
  }, 3000);

  // (no clearing of the tables on the clock any more: each offering goes a day after it was made, OFFERING_LAST_MS; on a busy table the earliest sooner: crowdTable)

  // Drop dead connections; forget wheels that have stopped, fruit and flowers that have grown back, offerings that are gone.
  setInterval(() => {
    const now = Date.now();
    for (const id of wheels.keys()) if (wheelSpeedNow(id, now) === 0) wheels.delete(id);
    for (const [p, pl] of plots) { // (a bloom nobody picked has withered, a tree has borne its seven days: the plot is free)
      if (plotStage(pl.k, now - pl.at) !== 'over') continue;
      plots.delete(p), saveGarden();
      broadcast({ t: 'plot', p, plot: null });
    }
    for (const [who, at] of blessedAt) if (now - at >= BLESS_AGAIN_MS) blessedAt.delete(who); // (their wait is over)
    for (const [hall, list] of offerings) { // (burnt-out incense, what's had its day, the earliest of a busy table's: off the tables)
      const live = stillOffered(list, now);
      if (!live.length) offerings.delete(hall);
      else if (live.length < list.length) offerings.set(hall, live);
    }
    for (const c of clients.values()) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      c.ws.ping();
    }
  }, 30_000);

  const joinedCount = () => { let n = 0; for (const c of clients.values()) if (c.info) n++; return n; };
  return {
    id: W,
    accept,
    tick: tickWorld,
    broadcast: (msg) => broadcast(msg),
    removeWish(id) {
      if (!wishes.has(id)) return false;
      wishes.delete(id);
      broadcast({ t: 'wishRemoved', id });
      saveWishes();
      return true;
    },
    owned(who, board, now) {
      let n = 0;
      for (const w of wishes.values()) if (w.owner === who && (w.board ?? 'garden') === board && now - w.at < wishTtlMs(w.board)) n++;
      return n;
    },
    lampsOf(who, now) {
      const out: { board: string; title: string; at: number; until: number }[] = [];
      for (const w of wishes.values()) if (w.owner === who && now - w.at < wishTtlMs(w.board)) out.push({ board: w.board ?? 'garden', title: w.title, at: w.at, until: w.at + wishTtlMs(w.board) });
      return out;
    },
    flagsOf(who) {
      let n = 0;
      for (const f of hungFlags) if (f[3] === who) n++;
      return n;
    },
    ownedBoards(who, now) {
      const out = new Set<string>();
      for (const w of wishes.values()) if (w.owner === who && now - w.at < wishTtlMs(w.board)) out.add(w.board ?? 'garden');
      return [...out];
    },
    plantByHand(n, trees, grown, fruitOnly = false) {
      if (!gardenLoaded) return 0;
      const free: string[] = [], kinds: readonly Seed[] = trees ? (fruitOnly ? FRUITS : TREE_SEEDS) : FLOWERS, now = Date.now();
      for (let i = 0; i < (trees ? TREE_PLOTS : FLOWER_PLOTS); i++) {
        const p = `${trees ? 't' : 'f'}${i}`;
        if (!plots.has(p) && !planting.has(p)) free.push(p);
      }
      let done = 0;
      for (; done < n && free.length; done++) {
        const p = free.splice(Math.floor(Math.random() * free.length), 1)[0]; // (scattered over the beds, a kind each at random)
        // (the temple's own: nobody's account, so nobody is paid when it's picked; 行者 over it)
        const pl: Planted = { k: kinds[Math.floor(Math.random() * kinds.length)], o: 'temple', n: '行者', at: now - (grown ? (trees ? TREE_GROW_MS : FLOWER_GROW_MS) + 1000 : 0) };
        plots.set(p, pl);
        broadcast({ t: 'plot', p, plot: plotMsg(p, pl, now) });
      }
      if (done) saveGarden();
      return done;
    },
    topUpGarden() {
      if (!gardenLoaded) return { trees: 0, flowers: 0 };
      const now = Date.now();
      let trees = 0, flowers = 0;
      for (const pl of plots.values()) {
        if (plotStage(pl.k, now - pl.at) === 'over') continue; // (dead, not yet cleared away)
        if (!isTreeSeed(pl.k)) flowers++;
        else if (pl.k !== 'almond') trees++; // (almond trees don't count: asked)
      }
      return {
        trees: trees < GARDEN_MIN_TREES ? (this as World).plantByHand(GARDEN_MIN_TREES, true, true, true) : 0,
        flowers: flowers < GARDEN_MIN_FLOWERS ? (this as World).plantByHand(GARDEN_MIN_FLOWERS, false, true) : 0,
      };
    },
    pullByHand({ plot, kind, by }) {
      const out = { pulled: 0, fruit: 0, flowers: 0 };
      if (!gardenLoaded) return out;
      const now = Date.now();
      for (const [p, pl] of [...plots]) {
        if (plot !== undefined ? p !== plot : pl.k !== kind) continue;
        if (by === 'temple' ? pl.o !== 'temple' : by === 'people' ? pl.o === 'temple' : false) continue;
        const tree = isTreeSeed(pl.k), left = plotStage(pl.k, now - pl.at) === 'over' ? 0 : Math.max(0, (tree ? TREE_FRUIT : FLOWER_PICKS) - (pl.c ?? 0));
        plots.delete(p);
        broadcast({ t: 'plot', p, plot: null });
        out.pulled++;
        if (left && pl.o.startsWith('a:')) gardenPicked(pl.o, tree, left), tree ? (out.fruit += left) : (out.flowers += left);
      }
      if (out.pulled) saveGarden();
      return out;
    },
    present: () => { let n = 0; for (const c of clients.values()) if (c.info && c.placed && !c.tester) n++; return n; },
    joined: joinedCount,
  };
}

// ---------- The worlds, and the tick that runs them all ----------
const worlds: World[] = [];
for (let w = 1; w <= WORLDS; w++) worlds.push(await createWorld(w));

setInterval(() => {
  const t0 = performance.now();
  tick++;
  for (const w of worlds) guard(w.tick); // (one world's trouble doesn't stop the others')
  const ms = performance.now() - t0;
  tickMs.sum += ms;
  tickMs.n++;
  tickMs.max = Math.max(tickMs.max, ms);
}, 1000 / SNAPSHOT_HZ);

// The gardens never bare (asked): as each temple day ends, a world with fewer than five fruit trees (almond trees not
// counted) is planted five more, and one with fewer than ten flowers ten more: grown already, 行者's, in empty plots.
// Looked at once a minute; done once at the turn of the day (a server started mid-day waits for the day's end).
const GARDEN_MIN_TREES = 5, GARDEN_MIN_FLOWERS = 10;
let gardenDay = templeDay();
setInterval(() => {
  const d = templeDay();
  if (d === gardenDay) return;
  gardenDay = d;
  worlds.forEach((w, i) => guard(() => {
    const done = w.topUpGarden();
    if (done.trees || done.flowers) console.log(`[garden] day's end, world ${i + 1}: planted ${done.trees} fruit trees, ${done.flowers} flowers`);
  }));
}, 60_000);

// The limits' records (shared by every world): forget what's past its hour.
setInterval(() => {
  const now = Date.now();
  for (const [k, at] of lastWishBy) if (now - at >= WISH_COOLDOWN_MS) lastWishBy.delete(k);
  for (const [k, list] of recent) if (!list.some((t) => now - t < 3600_000)) recent.delete(k);
}, 30_000);

server.headersTimeout = 15_000; // (a slow trickle of headers or a body doesn't hold a connection for minutes)
server.requestTimeout = 30_000;
server.listen(PORT, () => console.log(`Temple server listening on http://localhost:${PORT} (ws: /ws, offerings kept a day, incense half an hour; temple time ${TEMPLE_TZ})`));
