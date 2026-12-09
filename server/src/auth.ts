import type http from 'node:http';
import type { TLSSocket } from 'node:tls';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import {
  COLOR_RE,
  EMAIL_MAX_LEN,
  PASSWORD_MAX_LEN,
  PASSWORD_MIN_LEN,
  ACCOUNT_SETTINGS_MAX_BYTES,
  sanitizeName,
  type AccountPlan,
  type AccountPublic,
} from '../../shared/protocol';
import type { Store } from './store';
import { forgotSeen, mailConfigured, mailLang, resetMail, sendMail, verifyMail } from './mail';
import { mailable } from './mailable';

/**
 * Optional accounts: email + password, or Google. Guests need none; an account keeps merit, progress, settings,
 * name and robe colour, and a verified one may hang wishes and prayer flags (index.ts).
 *
 * Kept in the Store (Upstash Redis in production), as JSON:
 *   acct:<id>                    → StoredAccount
 *   acct-email:<lowercased email> → id   (every account's address: one account per address, see "One address, one account")
 *   acct-google:<sub>            → id   (a Google sign-in, linked to its account)
 *   sess:<sha256(token) hex>     → { acct, exp, epoch }   ('' once logged out; the token itself is only ever in the cookie)
 *   verify:<sha256(token) hex>   → { acct, exp: +24 h }          (the token is only ever in the mailed link)
 *   reset:<sha256(token) hex>    → { acct, exp: +1 h, epoch }
 * The Store has no delete or TTL: '' stands for "gone" (a link once used), and expiry is checked here.
 *
 * Email + password accounts start unverified: sign-up mails a link (/?verify=<token>) and POST /api/auth/verify
 * confirms it. A forgotten password: POST /api/auth/forgot mails /?reset=<token>, POST /api/auth/reset sets a new one.
 * Each account has an `epoch`: a session is good only while it matches, and a reset bumps it, so every other
 * device is signed out (and the account's other reset links die with it). Google accounts count as verified.
 *
 * One address, one account: Google and email + password with the same address land in the same account.
 *   - Sign-up claims the address in acct-email (taken already, by any account: 'taken').
 *   - A Google sign-in is found by Google's id first. Else, if Google answers for the address (googleOwnsEmail), the
 *     account holding it is linked to that Google id: as it is if its address was confirmed; if it wasn't, whoever
 *     signed up with it may not own the mailbox, so its password, sessions and mailed links all end (epoch, verified)
 *     and the mailbox's owner can set a password of their own with "Forgot password". With no account holding it, a
 *     new one is made and claims the address. (Google accounts from before this claim theirs at their next sign-in.)
 *   - An address on a Google account that Google doesn't answer for (confirmed once, may have changed hands since) is
 *     never linked or claimed: such a sign-in keeps an account of its own, as before.
 *   - "Forgot password" mails any account holding the address, Google ones too: the reset sets a password on it, so it
 *     has both ways in. Logging in with a password on an account without one is the same 'invalid' as a wrong one.
 *
 * TODO(later): change email / password, delete account, "sign out everywhere" (bump the epoch), paid plans (AccountPlan).
 */

const COOKIE = 'temple_session';
const SESSION_MS = 30 * 24 * 3600_000;
/** A session used with less than this left is extended to a full 30 days again (staying signed in while you visit). */
const SESSION_RENEW_MS = 15 * 24 * 3600_000;
const MAX_BODY = 16 * 1024;
/** Merit is earned on the client: it may only go up, and only by this much per save (blunts a forged number). */
const MERIT_STEP_MAX = 5000;
const PROGRESS_MAX_KEYS = 256;
const PROGRESS_KEY_RE = /^(?!constructor$|prototype$)[A-Za-z0-9_.:-]{1,64}$/;
const DEFAULT_COLOR = '#8e2b1f';
/** Password hashing: scrypt N=2^15, r=8, p=1, 32-byte salt, 64-byte key, stored as 'scrypt$N$r$p$salt$hash'. */
const SCRYPT_N = 1 << 15, SCRYPT_R = 8, SCRYPT_P = 1, SALT_BYTES = 32, KEY_BYTES = 64;
/** A plain address check: something@something.tld, no spaces, quotes, slashes or brackets (the address is also part of a store key). */
const EMAIL_RE = /^[^\s@/\\<>()[\]"'`,;:]+@[^\s@/\\<>()[\]"'`,;:]+\.[^\s@/\\<>()[\]"'`,;:.]+$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const ID_RE = /^[A-Za-z0-9_-]{16}$/;
/** Where Google's whole-page sign-in leaves its credential for the page (sessionStorage; see googleReturn). */
const GOOGLE_RETURN_KEY = 'temple.gsi';
const GOOGLE_ISS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const VERIFY_MS = 24 * 3600_000;
const RESET_MS = 3600_000;
/** Where mailed links point: the page the request came from, if it's one of ours, else the main site. */
const LINK_ORIGINS = new Set(['https://www.chenlin9.com', 'https://chenlin9.com', 'https://nine-palace-temple.onrender.com', 'http://localhost:5173']);
const DEFAULT_LINK_ORIGIN = 'https://www.chenlin9.com';

interface StoredAccount {
  v: 1;
  id: string;
  /** The account's address: the one signed up with, or the (verified) one Google gave. Shown to its owner. */
  email: string | null;
  /** Password hash (null: no password, e.g. a Google account that never set one). */
  pw: string | null;
  /** Google's subject id of the Google sign-in linked to it (null: none). */
  google: string | null;
  name: string;
  color: string;
  merit: number;
  progress: Record<string, number>;
  settings: Record<string, unknown> | null;
  plan: AccountPlan;
  /** The gardens (shared/garden.ts): merit spent on seeds, and the seeds held. Missing: none. Only the game changes them (`purse` below). */
  spent?: number;
  seeds?: Record<string, number>;
  /** Banned (when): it can't be signed in to, and every session of it is ended. Taken off by hand (unban, below). */
  banned?: number;
  /** The address is confirmed (Google's always is). Missing in accounts from before verification: false for password ones. */
  verified: boolean;
  /** Session generation: sessions made in another are no longer good (bumped by a password reset). Missing = 0. */
  epoch: number;
  created: number;
  updated: number;
}

interface StoredSession {
  acct: string;
  exp: number;
  /** The account's epoch when it was made (missing = 0). */
  epoch?: number;
}

/** A mailed one-time link (verify / reset), stored under the sha256 of its token. */
interface StoredToken {
  acct: string;
  exp: number;
  /** verify links: opened once already (kept, till it expires, so opening it again says it's done, not "expired"). */
  used?: boolean;
  /** reset links: the account's epoch when mailed (a reset since then spends them all). */
  epoch?: number;
}

export interface AuthSession {
  account: AccountPublic;
  /** sha256 of the session token: lets the game drop the account from sockets when this session logs out. */
  sessHash: string;
}

export interface AuthOptions {
  store: Store;
  /** The visitor's address (for rate limits). */
  ipOf: (req: http.IncomingMessage) => string;
  /** A session ended (logout): sockets opened with it carry on as guests. */
  onLogout?: (sessHash: string) => void;
  /** An account's public side changed (e.g. its name, or it was verified). */
  onAccountChange?: (account: AccountPublic) => void;
  /** Every session of this account ended (a password reset): its sockets carry on as guests. */
  onSessionsEnded?: (accountId: string) => void;
}

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Accounts kept in memory as well (this server is the only one that writes them), so the store isn't read twice for
 * every save of someone's merit and settings: with a thousand signed in, those reads were most of Upstash's bill.
 * Each is read afresh after ACCT_CACHE_MS; a read that a save overtook isn't kept. */
const ACCT_CACHE_MS = 10 * 60_000, ACCT_CACHE_MAX = 20_000;
/** Looking up who a cookie belongs to, a minute, from one address. Generous: everyone behind one address (a phone
 * network's shared one, a gathering's Wi-Fi) reloads at once after a deploy; the lookups are cached, and a session's
 * token can't be guessed, so this only keeps a flood of made-up cookies off the store. */
const LOOKUPS_PER_IP_MIN = 300;
/** Accounts made from one address a day (a gathering on one Wi-Fi may need more: SIGNUPS_PER_IP_DAY in Render's environment). */
const SIGNUPS_PER_IP_DAY = Math.max(1, Number(process.env.SIGNUPS_PER_IP_DAY) || 5);
function cachedAccounts(raw: Store): Store {
  const cache = new Map<string, { v: string | null; at: number }>();
  // Each save's number (one count for all keys, only ever rising), the latest begun for each account, and how many of
  // its saves are still being written. A read is kept only if no save to that account began while it was out; a save's
  // value is kept only if it's the latest begun and nothing else is still being written (an earlier save finishing
  // after a later one began would otherwise leave the older account in memory, for the next change to build on).
  // `floor`: when the record of begun saves was last emptied (a key not in it counts as begun then).
  let seq = 0, floor = 0;
  const begun = new Map<string, number>(), writing = new Map<string, number>();
  const cached = (key: string) => key.startsWith('acct:');
  const keep = (key: string, v: string | null) => {
    if (cache.size >= ACCT_CACHE_MAX) cache.clear();
    cache.set(key, { v, at: Date.now() });
  };
  return {
    kind: raw.kind,
    keys: (prefix) => raw.keys(prefix),
    async load(key) {
      if (!cached(key)) return raw.load(key);
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < ACCT_CACHE_MS) return hit.v;
      const before = seq, v = await raw.load(key);
      if ((begun.get(key) ?? floor) <= before && !writing.has(key)) keep(key, v);
      return v;
    },
    async save(key, value) {
      if (!cached(key)) return raw.save(key, value);
      const mine = ++seq;
      begun.set(key, mine);
      writing.set(key, (writing.get(key) ?? 0) + 1);
      cache.delete(key); // (gone while it's being written: a read meanwhile goes to the store)
      try {
        await raw.save(key, value);
      } finally {
        const left = (writing.get(key) ?? 1) - 1;
        if (left > 0) writing.set(key, left);
        else writing.delete(key);
      }
      if (begun.get(key) === mine && !writing.has(key)) keep(key, value || null);
      if (begun.size >= ACCT_CACHE_MAX && !writing.size) (begun.clear(), (floor = seq));
    },
  };
}

export function createAuth(opts: AuthOptions) {
  const store = cachedAccounts(opts.store);
  const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID?.trim() || null;
  // Cloudflare Turnstile (the "are you a person" check) on sign-up and "forgot my password": on when its secret is set
  // (Render: TURNSTILE_SECRET); the site key is public. Off on this machine, or anywhere without the secret.
  const TURNSTILE_SECRET = process.env.TURNSTILE_SECRET?.trim() || null;
  const TURNSTILE_SITE_KEY = process.env.TURNSTILE_SITE_KEY?.trim() || '0x4AAAAAAGYq9zGEN7g3Mujy';

  // ---------- small helpers ----------
  const loadJson = async <T>(key: string): Promise<T | null> => {
    const raw = await store.load(key);
    if (!raw) return null; // (missing, or '' = deleted)
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  };
  /** `ttlS`: gone from the store by itself after that long (sessions, mailed links: before, every one was kept for good). */
  const saveJson = (key: string, value: unknown, ttlS?: number) => store.save(key, JSON.stringify(value), ttlS);
  const DAY_S = 86_400;
  /** Seconds until `exp` (ms), plus `slackS`; at least a minute. */
  const ttlTo = (exp: number, slackS: number) => Math.max(60, Math.ceil((exp - Date.now()) / 1000) + slackS);

  /** One thing at a time per key (e.g. two sign-ups racing for one address), within this process. */
  const locks = new Map<string, Promise<void>>();
  async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    const tail = prev.then(() => mine);
    locks.set(key, tail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (locks.get(key) === tail) locks.delete(key);
    }
  }

  /** Sliding-window rate limits, in memory: true (and counted) if under `max` in the last `windowMs`. */
  const hits = new Map<string, { win: number; t: number[] }>();
  function allow(key: string, max: number, windowMs = 60_000) {
    const now = Date.now();
    const list = (hits.get(key)?.t ?? []).filter((t) => now - t < windowMs);
    const ok = list.length < max;
    if (ok) list.push(now);
    hits.set(key, { win: windowMs, t: list });
    return ok;
  }
  setInterval(() => {
    const now = Date.now();
    if (hits.size > 200_000) hits.clear(); // (a flood of addresses: forget them all rather than grow without end)
    for (const [k, h] of hits) if (!h.t.some((t) => now - t < h.win)) hits.delete(k); // (each kept as long as its own window: a day for daily limits)
  }, 60_000).unref();

  /**
   * Turnstile's answer for this request's token. Cloudflare out of reach (not the token's fault): let it through.
   * `unavailable`: the page says the check couldn't run there at all (in WeChat's browser it often doesn't: no box, or
   * a box that fails, and no token ever, so nobody there could sign up). Let through, but only a few such from one
   * address a day and a few dozen an hour in all: a bot that says so can't make accounts (and send mail) by the
   * thousand. Its account still has to confirm its address before it can light a lamp.
   */
  async function human(req: http.IncomingMessage, token: unknown, unavailable = false, kind: 'signup' | 'forgot' = 'signup'): Promise<boolean> {
    if (!TURNSTILE_SECRET) return true;
    if ((typeof token !== 'string' || !token) && unavailable) {
      // (each kind its own hourly budget: "forgot" requests, which need no address of their own, can't use up sign-ups')
      const ok = allow(`nocheck-ip:${kind}:${opts.ipOf(req)}`, 6, 24 * 3600_000) && allow(`nocheck:${kind}`, 30, 3600_000);
      console.log(`[auth] robot check unavailable on their side: ${ok ? 'let through' : 'refused (over the limit)'}`);
      return ok;
    }
    if (typeof token !== 'string' || !token || token.length > 2048) return false;
    try {
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret: TURNSTILE_SECRET, response: token, remoteip: opts.ipOf(req) }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return res.status < 500;
      return ((await res.json()) as { success?: boolean }).success === true;
    } catch {
      return true;
    }
  }

  // ---------- unconfirmed accounts: gone after a week ----------
  // A password account whose address isn't confirmed within UNCONFIRMED_MS is deleted (its address free again: also for
  // its real owner, if someone else signed up with it). Sign-ups are listed under 'acct-pending' ([id, created]) and
  // looked over every hour.
  const UNCONFIRMED_MS = 7 * 24 * 3600_000, PENDING = 'acct-pending';
  async function notePending(id: string, at: number) {
    await withLock(PENDING, async () => {
      const list = (await loadJson<[string, number][]>(PENDING)) ?? [];
      list.push([id, at]);
      await saveJson(PENDING, list);
    });
  }
  async function sweepPending() {
    await withLock(PENDING, async () => {
      const list = (await loadJson<[string, number][]>(PENDING)) ?? [];
      const now = Date.now(), keep: [string, number][] = [];
      let gone = 0;
      for (const [id, at] of list) {
        if (now - at < UNCONFIRMED_MS) { keep.push([id, at]); continue; }
        await withLock(`acct:${id}`, async () => {
          const a = await loadAccount(id);
          if (!a || a.verified || a.google) return; // (confirmed since, or linked to Google: it stays)
          await store.save(`acct:${id}`, '');
          if (a.email && (await store.load(`acct-email:${a.email}`)) === id) await store.save(`acct-email:${a.email}`, '');
          opts.onSessionsEnded?.(id);
          gone++;
        });
      }
      if (keep.length !== list.length) await saveJson(PENDING, keep);
      if (gone) console.log(`[auth] deleted ${gone} account(s) left unconfirmed for a week`);
    });
  }
  const sweep = () => void sweepPending().catch((e) => console.warn('[auth] unconfirmed sweep failed:', (e as Error).message));
  setTimeout(sweep, 60_000).unref();
  setInterval(sweep, 3600_000).unref();

  // ---------- passwords ----------
  const scryptKey = (pw: string, salt: Buffer, N: number, r: number, p: number, len: number) =>
    new Promise<Buffer>((res, rej) =>
      scrypt(pw.normalize('NFKC'), salt, len, { N, r, p, maxmem: 256 * N * r * p }, (e, key) => (e ? rej(e) : res(key))),
    );
  /** Hashing is slow on purpose: let only two run at once (it uses the thread pool the file and DNS work share). */
  let hashing = 0;
  const waiting: (() => void)[] = [];
  async function limited<T>(fn: () => Promise<T>): Promise<T> {
    if (hashing >= 2) {
      if (waiting.length >= 64) throw new HttpError(429, 'slow');
      await new Promise<void>((r) => waiting.push(r)); // (handed the slot by whoever finishes)
    } else hashing++;
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else hashing--;
    }
  }
  async function hashPassword(pw: string) {
    const salt = randomBytes(SALT_BYTES);
    const key = await limited(() => scryptKey(pw, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P, KEY_BYTES));
    return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
  }
  async function checkPassword(pw: string, stored: string) {
    const [kind, n, r, p, salt, hash] = stored.split('$');
    const N = Number(n), R = Number(r), P = Number(p);
    if (kind !== 'scrypt' || !salt || !hash || !(N >= 2 && N <= 1 << 20 && R >= 1 && R <= 32 && P >= 1 && P <= 4)) return false;
    const want = Buffer.from(hash, 'base64url');
    const got = await limited(() => scryptKey(pw, Buffer.from(salt, 'base64url'), N, R, P, want.length));
    return got.length === want.length && timingSafeEqual(got, want);
  }
  /** Checked against when the address has no account, so a wrong address takes as long as a wrong password. */
  let dummyHash: Promise<string> | null = null;
  const dummy = () => (dummyHash ??= hashPassword(randomBytes(16).toString('hex')));

  // ---------- accounts ----------
  const toPublic = (a: StoredAccount): AccountPublic => ({
    id: a.id,
    email: a.email,
    google: !!a.google,
    verified: !!a.google || a.verified === true,
    name: a.name,
    color: a.color,
    merit: a.merit,
    progress: a.progress ?? {},
    settings: a.settings ?? null,
    plan: a.plan ?? 'free',
    spent: a.spent ?? 0,
    seeds: a.seeds ?? {},
  });
  async function loadAccount(id: string) {
    const a = ID_RE.test(id) ? await loadJson<StoredAccount>(`acct:${id}`) : null;
    if (a) {
      a.verified = !!a.google || a.verified === true; // (accounts from before verification: Google ones verified, password ones not)
      a.epoch = Number.isInteger(a.epoch) ? a.epoch : 0;
    }
    return a;
  }
  async function newAccount(fields: Pick<StoredAccount, 'email' | 'pw' | 'google' | 'name' | 'color'>) {
    let id = randomBytes(12).toString('base64url');
    while (await store.load(`acct:${id}`)) id = randomBytes(12).toString('base64url');
    const now = Date.now();
    const a: StoredAccount = {
      v: 1, id, ...fields, merit: 0, progress: {}, settings: null, plan: 'free', verified: !!fields.google, epoch: 0, created: now, updated: now,
    };
    await saveJson(`acct:${id}`, a);
    return a;
  }

  // ---------- sessions & cookies ----------
  const isHttps = (req: http.IncomingMessage) =>
    !!(req.socket as TLSSocket).encrypted || String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase() === 'https';
  const cookieFor = (req: http.IncomingMessage, token: string, maxAgeS: number) =>
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeS}${isHttps(req) ? '; Secure' : ''}`;
  function tokenOf(req: http.IncomingMessage) {
    for (const part of String(req.headers.cookie ?? '').split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0 && part.slice(0, eq).trim() === COOKIE) {
        const v = part.slice(eq + 1).trim();
        return TOKEN_RE.test(v) ? v : null;
      }
    }
    return null;
  }
  /** Sessions looked up lately (good ones only), so a page's sign-in check, socket and saves don't each ask the store.
   * Lookups that miss it are limited per address: made-up cookies can't run up the store's bill. */
  const sessCache = new Map<string, { s: StoredSession; at: number }>();
  const SESS_CACHE_MS = 5 * 60_000;
  function cacheSession(sessHash: string, s: StoredSession) {
    sessCache.delete(sessHash);
    sessCache.set(sessHash, { s, at: Date.now() });
    if (sessCache.size > 20_000) sessCache.delete(sessCache.keys().next().value!); // (the oldest)
  }
  async function writeSession(sessHash: string, s: StoredSession) {
    await saveJson(`sess:${sessHash}`, s, Number.isFinite(s.exp) ? ttlTo(s.exp, DAY_S) : undefined);
    cacheSession(sessHash, s);
  }
  async function startSession(req: http.IncomingMessage, res: http.ServerResponse, a: StoredAccount) {
    if (a.banned) throw new HttpError(403, 'banned'); // (every way in: password, Google, a confirmation or reset link)
    const token = randomBytes(32).toString('base64url');
    await writeSession(sha256(token), { acct: a.id, exp: Date.now() + SESSION_MS, epoch: a.epoch });
    res.setHeader('set-cookie', cookieFor(req, token, SESSION_MS / 1000));
  }
  /** End the session behind this request's cookie, if any (its sockets carry on as guests). Doesn't touch the cookie. */
  async function endSession(req: http.IncomingMessage) {
    const token = tokenOf(req);
    if (!token) return;
    const sessHash = sha256(token);
    sessCache.delete(sessHash);
    if (await store.load(`sess:${sessHash}`)) await store.save(`sess:${sessHash}`, '');
    opts.onLogout?.(sessHash);
  }
  /** Sign this browser in as `a` (a link from its mail was opened here): kept if it's already signed in as `a`, else
   * whatever session it had ends and a new one starts. */
  async function signInAs(req: http.IncomingMessage, res: http.ServerResponse, a: StoredAccount) {
    const cur = await sessionOf(req).catch(() => null);
    if (cur && cur.account.id === a.id) return;
    await endSession(req);
    await startSession(req, res, a);
  }
  /** The signed-in account behind a request's cookie, if any (and the session still good). */
  async function sessionOf(req: http.IncomingMessage) {
    const token = tokenOf(req);
    if (!token) return null;
    const sessHash = sha256(token);
    const hit = sessCache.get(sessHash);
    let s: StoredSession | null;
    if (hit && Date.now() - hit.at < SESS_CACHE_MS) s = hit.s;
    else {
      if (!allow(`sess-lookup:${opts.ipOf(req)}`, LOOKUPS_PER_IP_MIN)) throw new HttpError(429, 'slow');
      s = await loadJson<StoredSession>(`sess:${sessHash}`);
      if (s && typeof s.acct === 'string' && typeof s.exp === 'number') cacheSession(sessHash, s);
      else s = null;
    }
    if (!s || s.exp <= Date.now()) return null;
    const account = await loadAccount(s.acct);
    if (!account || account.banned || (s.epoch ?? 0) !== account.epoch) return null; // (a password reset since: signed out here; or banned)
    return { token, sessHash, session: s, account };
  }

  /** The request came from our own page: its Origin names the host it was sent to (or both are this machine, as with
   * Vite's dev proxy on another port). Browsers always send Origin on POST/PUT, and a page elsewhere can't fake it. */
  function sameOrigin(req: http.IncomingMessage) {
    const origin = req.headers.origin;
    if (!origin) return false;
    let o: URL;
    try {
      o = new URL(origin);
    } catch {
      return false;
    }
    const hosts = [req.headers.host, String(req.headers['x-forwarded-host'] ?? '').split(',')[0].trim()].filter(Boolean).map((h) => h!.toLowerCase());
    if (hosts.includes(o.host.toLowerCase())) return true;
    const loopback = (h: string) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h);
    return loopback(o.host) && hosts.some(loopback);
  }

  // ---------- HTTP plumbing ----------
  function reply(res: http.ServerResponse, status: number, body: unknown) {
    if (res.headersSent) return;
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  }
  function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    return readText(req).then((text) => {
      if (!text.trim()) return {};
      try {
        const v = JSON.parse(text, (k, val) => (k === '__proto__' ? undefined : val)); // (no '__proto__' keys kept anywhere)
        if (isPlainObject(v)) return v;
      } catch { /* (below) */ }
      throw new HttpError(400, 'body');
    });
  }
  function readText(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      if (Number(req.headers['content-length'] ?? 0) > MAX_BODY) return reject(new HttpError(413, 'big'));
      const chunks: Buffer[] = [];
      let size = 0, done = false;
      const fail = (e: HttpError) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(e);
      };
      const timer = setTimeout(() => fail(new HttpError(408, 'timeout')), 10_000);
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > MAX_BODY) return fail(new HttpError(413, 'big'));
        if (!done) chunks.push(c);
      });
      req.on('error', () => fail(new HttpError(400, 'body')));
      req.on('end', () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(Buffer.concat(chunks).toString('utf8'));
      });
    });
  }

  const cleanEmail = (v: unknown) => {
    if (typeof v !== 'string') return null;
    const e = v.trim().toLowerCase();
    return e.length <= EMAIL_MAX_LEN && EMAIL_RE.test(e) ? e : null;
  };
  const passwordOk = (v: unknown): v is string => typeof v === 'string' && v.length >= PASSWORD_MIN_LEN && v.length <= PASSWORD_MAX_LEN;
  /** A name someone chose: the game's name rules, and refused (not quietly made "Pilgrim") if nothing of it is left. */
  const strictName = (v: unknown) => {
    if (typeof v !== 'string') return null;
    const n = sanitizeName(v);
    return n === 'Pilgrim' && v.trim().toLowerCase() !== 'pilgrim' ? null : n;
  };
  const cleanColor = (v: unknown) => (typeof v === 'string' && COLOR_RE.test(v) ? v.toLowerCase() : null);
  const tokenOk = (v: unknown): v is string => typeof v === 'string' && TOKEN_RE.test(v);

  // ---------- mailed one-time links ----------
  const linkOrigin = (req: http.IncomingMessage) => {
    const o = String(req.headers.origin ?? '');
    return LINK_ORIGINS.has(o) ? o : DEFAULT_LINK_ORIGIN;
  };
  /** A new one-time token: only its sha256 is stored, the token itself goes out in the mail. */
  async function newToken(kind: 'verify' | 'reset', rec: StoredToken) {
    const token = randomBytes(32).toString('base64url');
    await saveJson(`${kind}:${sha256(token)}`, rec, ttlTo(rec.exp, 7 * DAY_S)); // (kept a week past its end: opened late, it says "expired", not "unknown")
    return token;
  }
  /** Mail to one account at most once a minute and five times an hour (sign-up's counts; no ceiling a day: asked, 7 Dec). */
  const mailAllowed = (id: string) => allow(`mail-min:${id}`, 1, 60_000) && allow(`mail-hour:${id}`, 5, 3600_000);
  async function mailVerify(req: http.IncomingMessage, a: StoredAccount, lang: unknown) {
    if (!a.email) return;
    const token = await newToken('verify', { acct: a.id, exp: Date.now() + VERIFY_MS });
    const m = verifyMail(mailLang(lang), `${linkOrigin(req)}/?verify=${token}`);
    void sendMail(a.email, m.subject, m.html, m.text); // (not waited for: the answer doesn't depend on it)
  }

  // ---------- the endpoints ----------
  async function signup(req: http.IncomingMessage, res: http.ServerResponse) {
    const ip = opts.ipOf(req);
    if (!allow(`signup-ip:${ip}`, 10)) throw new HttpError(429, 'slow');
    const body = await readJson(req);
    const email = cleanEmail(body.email);
    if (!email) throw new HttpError(400, 'email');
    if (!passwordOk(body.password)) throw new HttpError(400, 'password');
    const name = strictName(body.name);
    if (!name) throw new HttpError(400, 'name');
    if (!allow(`signup-email:${email}`, 5)) throw new HttpError(429, 'slow');
    if (!(await human(req, body.turnstile, body.noCheck === true))) throw new HttpError(400, 'bot');
    if (!(await mailable(email))) throw new HttpError(400, 'email'); // (a domain that takes no mail, or a throwaway inbox)
    if (!allow(`signup-ip-day:${ip}`, SIGNUPS_PER_IP_DAY, 24 * 3600_000)) throw new HttpError(429, 'slow'); // (accounts made, an address a day)
    const password = body.password;
    const account = await withLock(`email:${email}`, async () => {
      const held = await store.load(`acct-email:${email}`);
      if (held) { // (any account's: a password one, or Google's)
        // ...unless it's one never confirmed in a week that the hourly sweep doesn't know of (made before its list, or
        // its listing failed), or the account is gone: then the address is free again. Before, it was "taken" for good.
        const stale = await withLock(`acct:${held}`, async () => {
          const old = await loadAccount(held);
          if (old && (old.verified || old.google || !(Date.now() - old.created >= UNCONFIRMED_MS))) return false;
          if (old) await store.save(`acct:${held}`, ''), opts.onSessionsEnded?.(held);
          return true;
        });
        if (!stale) throw new HttpError(400, 'taken');
        console.log('[auth] an address held by a week-old unconfirmed account (or none) is free again: signed up afresh');
      }
      const pw = await hashPassword(password);
      const a = await newAccount({ email, pw, google: null, name, color: cleanColor(body.color) ?? DEFAULT_COLOR });
      await store.save(`acct-email:${email}`, a.id);
      return a;
    });
    await notePending(account.id, account.created).catch(() => {}); // (deleted in a week unless its address is confirmed)
    await startSession(req, res, account);
    if (mailAllowed(account.id)) await mailVerify(req, account, body.lang);
    reply(res, 200, { account: toPublic(account) });
  }

  async function login(req: http.IncomingMessage, res: http.ServerResponse) {
    const ip = opts.ipOf(req);
    if (!allow(`login-ip:${ip}`, 10)) throw new HttpError(429, 'slow');
    const body = await readJson(req);
    const email = cleanEmail(body.email);
    if (!email || typeof body.password !== 'string' || body.password.length > PASSWORD_MAX_LEN) throw new HttpError(401, 'invalid');
    if (!allow(`login-email:${email}`, 5)) throw new HttpError(429, 'slow');
    const id = await store.load(`acct-email:${email}`);
    const account = id ? await loadAccount(id) : null;
    // The same answer, after the same work, whether the address is unknown or the password wrong.
    const ok = account?.pw ? await checkPassword(body.password, account.pw) : (await checkPassword(body.password, await dummy()), false);
    if (!ok || !account) throw new HttpError(401, 'invalid');
    await startSession(req, res, account);
    reply(res, 200, { account: toPublic(account) });
  }

  async function google(req: http.IncomingMessage, res: http.ServerResponse) {
    if (!GOOGLE_CLIENT_ID) throw new HttpError(503, 'off');
    if (!allow(`google-ip:${opts.ipOf(req)}`, 20)) throw new HttpError(429, 'slow');
    const body = await readJson(req);
    const cred = body.credential;
    if (typeof cred !== 'string' || cred.length > 4096 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(cred)) throw new HttpError(401, 'invalid');
    // Google checks the token's signature for us; we check it was meant for this site and is still fresh.
    let info: Record<string, unknown>;
    try {
      const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(cred)}`, { signal: AbortSignal.timeout(8000) });
      if (r.status >= 500) throw new HttpError(502, 'unavailable');
      if (!r.ok) throw new HttpError(401, 'invalid');
      info = (await r.json()) as Record<string, unknown>;
    } catch (e) {
      throw e instanceof HttpError ? e : new HttpError(502, 'unavailable');
    }
    const sub = typeof info.sub === 'string' && /^[0-9A-Za-z_-]{1,255}$/.test(info.sub) ? info.sub : null;
    const exp = Number(info.exp);
    const verified = info.email_verified === true || info.email_verified === 'true';
    if (!sub || info.aud !== GOOGLE_CLIENT_ID || !GOOGLE_ISS.has(String(info.iss)) || !(exp * 1000 > Date.now()) || !verified) {
      throw new HttpError(401, 'invalid');
    }
    const email = cleanEmail(info.email); // (only a well-formed address is ever a store key)
    const gName = typeof info.given_name === 'string' ? info.given_name : typeof info.name === 'string' ? info.name : '';
    const { account, linked, ended } = await googleAccount({
      sub,
      email,
      shown: typeof info.email === 'string' ? info.email.trim().toLowerCase().slice(0, EMAIL_MAX_LEN) : null,
      owned: googleOwnsEmail(email, info.hd),
      name: gName,
    }, body);
    if (ended) opts.onSessionsEnded?.(account.id);
    const pub = toPublic(account);
    if (linked) opts.onAccountChange?.(pub);
    await startSession(req, res, account);
    reply(res, 200, { account: pub });
  }

  /**
   * Google's sign-in as a whole-page trip (in-app browsers such as WeChat's, where its popup can't hand the result back
   * to the page and is left white): Google posts the credential here as a form, from its own site. Nothing is signed in
   * here: the credential is handed to our page (this tab's sessionStorage), which checks it carries the nonce it made
   * before leaving (so no other site can sign this browser in to an account of its choosing) and then sends it to
   * /api/auth/google like the popup's. This address must be among the Google client's authorized redirect URIs.
   */
  async function googleReturn(req: http.IncomingMessage, res: http.ServerResponse) {
    const cred = allow(`google-ret-ip:${opts.ipOf(req)}`, 30) ? new URLSearchParams(await readText(req).catch(() => '')).get('credential') ?? '' : '';
    const ok = cred.length <= 4096 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(cred); // (nothing that could break out of the script below)
    const headers = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };
    if (!ok) return void res.writeHead(303, { ...headers, location: '/' }).end(); // (too many, or none: back to the page, as it was)
    res.writeHead(200, { ...headers, 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>…</title>`
      + `<style>html,body{margin:0;height:100%;background:#fff}</style></head><body>`
      + `<script>try{sessionStorage.setItem(${JSON.stringify(GOOGLE_RETURN_KEY)},${JSON.stringify(cred)})}catch(e){}location.replace("/")</script></body></html>`);
  }

  /** Google answers for this address, so whoever signs in to Google with it owns the mailbox now: a Gmail address, or
   * one in a Google Workspace domain (`hd`). Any other address on a Google account was confirmed once, when that
   * account was made, and may have changed hands since: Google's advice is not to link accounts on it. */
  const googleOwnsEmail = (email: string | null, hd: unknown) =>
    !!email && (/@(gmail|googlemail)\.com$/.test(email) || (typeof hd === 'string' && hd.length > 0));

  /** The account a Google sign-in (its token already checked, its address verified) lands in; see "One address, one
   * account" at the top. `linked`: an existing account was just joined to this Google id. `ended`: that account's
   * other sessions were ended (an unconfirmed address's password and links taken away). */
  async function googleAccount(
    g: { sub: string; email: string | null; shown: string | null; owned: boolean; name: string },
    prefs: Record<string, unknown>,
  ): Promise<{ account: StoredAccount; linked: boolean; ended: boolean }> {
    return withLock(`google:${g.sub}`, async () => {
      const id = await store.load(`acct-google:${g.sub}`);
      const found = id ? await loadAccount(id) : null;
      if (found) {
        // From before addresses were shared: its address joins the index now, unless another account holds it.
        const email = g.email;
        if (g.owned && email && found.email === email) {
          await withLock(`email:${email}`, async () => {
            if (!(await store.load(`acct-email:${email}`))) await store.save(`acct-email:${email}`, found.id);
          });
        }
        return { account: found, linked: false, ended: false };
      }
      const create = async () => {
        const name = strictName(prefs.name) ?? strictName(g.name) ?? 'Pilgrim'; // (the name they play under first: a real name isn't shown unasked)
        const a = await newAccount({ email: g.shown, pw: null, google: g.sub, name, color: cleanColor(prefs.color) ?? DEFAULT_COLOR });
        await store.save(`acct-google:${g.sub}`, a.id);
        return a;
      };
      const email = g.email;
      if (!g.owned || !email) return { account: await create(), linked: false, ended: false };
      return withLock(`email:${email}`, async () => {
        const held = await store.load(`acct-email:${email}`);
        if (held) {
          const joined = await withLock(`acct:${held}`, async () => {
            const a = await loadAccount(held); // (fresh, inside the lock)
            if (!a) return null;
            const ended = !a.verified;
            if (ended) {
              // Nobody had confirmed this address, so its password was set by whoever signed up with it: maybe not
              // the mailbox's owner, who is signing in now. It goes, with every session (the epoch) and every mailed
              // link (verify: `verified`; reset: the epoch); they can set a password of their own with "Forgot password".
              a.pw = null;
              a.verified = true;
              a.epoch += 1;
            }
            if (!a.google) a.google = g.sub;
            a.updated = Date.now();
            await saveJson(`acct:${a.id}`, a);
            await store.save(`acct-google:${g.sub}`, a.id);
            return { account: a, linked: true, ended };
          });
          if (joined) return joined;
          // (the address pointed at an account that's gone: it's the new one's now)
        }
        const a = await create();
        await store.save(`acct-email:${email}`, a.id);
        return { account: a, linked: false, ended: false };
      });
    });
  }

  async function logout(req: http.IncomingMessage, res: http.ServerResponse) {
    await endSession(req);
    res.setHeader('set-cookie', cookieFor(req, '', 0));
    reply(res, 200, {});
  }

  async function me(req: http.IncomingMessage, res: http.ServerResponse) {
    if (!allow(`me-ip:${opts.ipOf(req)}`, LOOKUPS_PER_IP_MIN)) throw new HttpError(429, 'slow');
    const s = await sessionOf(req);
    if (!s) {
      if (tokenOf(req)) res.setHeader('set-cookie', cookieFor(req, '', 0)); // (a stale cookie: drop it)
      return reply(res, 200, { account: null });
    }
    if (s.session.exp - Date.now() < SESSION_RENEW_MS) {
      await writeSession(s.sessHash, { acct: s.account.id, exp: Date.now() + SESSION_MS, epoch: s.account.epoch });
      res.setHeader('set-cookie', cookieFor(req, s.token, SESSION_MS / 1000));
    }
    reply(res, 200, { account: toPublic(s.account) });
  }

  async function update(req: http.IncomingMessage, res: http.ServerResponse) {
    const s = await sessionOf(req);
    if (!s) throw new HttpError(401, 'auth');
    if (!allow(`account-put:${s.account.id}`, 60)) throw new HttpError(429, 'slow');
    const body = await readJson(req);
    // Check everything before changing anything.
    let name: string | undefined, color: string | undefined, merit: number | undefined;
    let settings: Record<string, unknown> | null | undefined, progress: Record<string, number> | undefined;
    if (body.name !== undefined) {
      if (typeof body.name !== 'string') throw new HttpError(400, 'name');
      name = sanitizeName(body.name); // (as for a name said in hello: what the filter refuses becomes "Pilgrim")
    }
    if (body.color !== undefined) {
      color = cleanColor(body.color) ?? undefined;
      if (!color) throw new HttpError(400, 'color');
    }
    if (body.settings !== undefined) {
      if (body.settings !== null && !isPlainObject(body.settings)) throw new HttpError(400, 'settings');
      if (Buffer.byteLength(JSON.stringify(body.settings)) > ACCOUNT_SETTINGS_MAX_BYTES) throw new HttpError(400, 'settings');
      settings = body.settings;
    }
    if (body.merit !== undefined) {
      if (typeof body.merit !== 'number' || !Number.isFinite(body.merit) || body.merit < 0) throw new HttpError(400, 'merit');
      merit = Math.floor(body.merit);
    }
    if (body.progress !== undefined) {
      const p = body.progress;
      if (!isPlainObject(p)) throw new HttpError(400, 'progress');
      const entries = Object.entries(p);
      if (entries.length > PROGRESS_MAX_KEYS || Buffer.byteLength(JSON.stringify(p)) > ACCOUNT_SETTINGS_MAX_BYTES) throw new HttpError(400, 'progress');
      for (const [k, v] of entries) if (!PROGRESS_KEY_RE.test(k) || typeof v !== 'number' || !Number.isFinite(v)) throw new HttpError(400, 'progress');
      progress = Object.fromEntries(entries) as Record<string, number>; // (own keys only: '__proto__' stays a plain key)
    }
    const account = await withLock(`acct:${s.account.id}`, async () => {
      const a = await loadAccount(s.account.id); // (fresh, inside the lock: two saves at once don't undo each other)
      if (!a) throw new HttpError(401, 'auth');
      if (name !== undefined) a.name = name;
      if (color !== undefined) a.color = color;
      if (settings !== undefined) a.settings = settings;
      if (progress !== undefined) a.progress = progress; // (the whole record: the client sends all it has)
      if (merit !== undefined) a.merit = Math.max(a.merit, Math.min(merit, a.merit + MERIT_STEP_MAX, Number.MAX_SAFE_INTEGER));
      a.updated = Date.now();
      await saveJson(`acct:${a.id}`, a);
      return a;
    });
    const pub = toPublic(account);
    opts.onAccountChange?.(pub);
    reply(res, 200, { account: pub });
  }

  /** The link from the sign-up mail: { token } → the address is confirmed, and this browser signed in to it. */
  async function verify(req: http.IncomingMessage, res: http.ServerResponse) {
    if (!allow(`verify-ip:${opts.ipOf(req)}`, 20)) throw new HttpError(429, 'slow');
    const body = await readJson(req);
    if (!tokenOk(body.token)) throw new HttpError(400, 'expired');
    const key = `verify:${sha256(body.token)}`;
    // Single use: the first opening confirms the address and signs in. Opened again (clicked twice, opened in the mail
    // app and then the browser, or first by a mail system's link scanner), it only says the address is confirmed:
    // no sign-in. Likewise for an account confirmed some other way (another of its links, a reset).
    const account = await withLock(key, async () => {
      const t = await loadJson<StoredToken>(key);
      if (!t || typeof t.acct !== 'string') throw new HttpError(400, 'expired'); // (unknown, or spent before links were kept: '')
      const first = !t.used;
      const confirmed = await withLock(`acct:${t.acct}`, async () => {
        const a = await loadAccount(t.acct);
        if (!a || !a.pw) throw new HttpError(400, 'expired');
        if (a.verified) return null; // (already confirmed)
        if (!first || !(t.exp > Date.now())) throw new HttpError(400, 'expired');
        a.verified = true;
        a.updated = Date.now();
        await saveJson(`acct:${a.id}`, a);
        return a;
      });
      // spent only now the account is saved (before, a failed save left the link spent and the address unconfirmed)
      if (first) await saveJson(key, { ...t, used: true }, ttlTo(t.exp, 7 * DAY_S));
      return confirmed;
    });
    if (!account) return reply(res, 200, { already: true });
    const pub = toPublic(account);
    opts.onAccountChange?.(pub);
    await signInAs(req, res, account);
    reply(res, 200, { account: pub });
  }

  /** Mail the confirmation link again (signed in, a password account, not yet confirmed). */
  async function resend(req: http.IncomingMessage, res: http.ServerResponse) {
    const s = await sessionOf(req);
    if (!s) throw new HttpError(401, 'auth');
    const body = await readJson(req);
    const a = s.account;
    if (!a.pw || a.verified) return reply(res, 200, {}); // (nothing to confirm)
    if (!mailAllowed(a.id)) throw new HttpError(429, 'slow');
    await mailVerify(req, a, body.lang);
    reply(res, 200, {});
  }

  /** "Forgot my password": { email } → always the same empty answer, at once; the account holding that address (a
   * password one, or a Google one: the link proves the mailbox is theirs, and sets it a password) is mailed a reset
   * link (limited per address and per visitor, silently). */
  async function forgot(req: http.IncomingMessage, res: http.ServerResponse) {
    const ip = opts.ipOf(req);
    const body = await readJson(req);
    forgotSeen.asked++;
    if (!(await human(req, body.turnstile, body.noCheck === true, 'forgot'))) throw (forgotSeen.robot++, new HttpError(400, 'bot')); // (says nothing about the address)
    const email = cleanEmail(body.email);
    // Too many asks, from here or for this address: said ("too many tries"), not dropped in silence behind "we've sent a
    // link" as before. Counted the same whether the address has an account or not, so it tells nothing of that.
    if (email && (!allow(`forgot-ip:${ip}`, 10, 3600_000) || !allow(`forgot-email:${email}`, 5, 3600_000))) // (5 an hour an address, none a day: asked)
      throw (forgotSeen.limited++, new HttpError(429, 'slow'));
    reply(res, 200, {}); // (before any lookup: neither the answer nor its timing tells whether the address has an account)
    if (!email) return;
    try {
      const id = await store.load(`acct-email:${email}`);
      const a = id ? await loadAccount(id) : null;
      if (!a || a.email !== email) return void forgotSeen.noAccount++;
      forgotSeen.mailed++;
      const token = await newToken('reset', { acct: a.id, exp: Date.now() + RESET_MS, epoch: a.epoch });
      const m = resetMail(mailLang(body.lang), `${linkOrigin(req)}/?reset=${token}`);
      await sendMail(email, m.subject, m.html, m.text);
    } catch (e) {
      console.warn('[auth] forgot failed:', (e as Error).message); // (never the address)
    }
  }

  /**
   * Localhost play only: a verified dummy account so 点灯 / flags work without real sign-up mail.
   *
   * Never on the live server: it answers 404 on Render, in a production run, or with the shared store (DEV_LOGIN),
   * and elsewhere the caller must be on this machine by the socket's own address. Not by `ipOf`: that
   * reads the address from headers a proxy sets (cf-connecting-ip, x-forwarded-for), which anyone calling the server
   * directly can write themselves: "127.0.0.1" in a header was a way in to a verified account for anybody.
   */
  const DEV_LOGIN = !process.env.RENDER && process.env.NODE_ENV !== 'production' && !process.env.UPSTASH_REDIS_REST_URL;
  const DEV_EMAIL = 'dev@localhost';
  const isLoopbackIp = (ip: string | undefined) => {
    const s = (ip ?? '').replace(/^::ffff:/i, '').toLowerCase();
    return s === '127.0.0.1' || s === '::1';
  };
  /** Come through a proxy (one on the same machine makes everyone's address this machine's): never the dev sign-in.
   * (Vite's own proxy, in a local run, adds no such header.) */
  const proxied = (req: http.IncomingMessage) => ['x-forwarded-for', 'forwarded', 'x-real-ip', 'cf-connecting-ip'].some((h) => req.headers[h] !== undefined);
  async function devLogin(req: http.IncomingMessage, res: http.ServerResponse) {
    if (!DEV_LOGIN || !isLoopbackIp(req.socket.remoteAddress) || proxied(req)) throw new HttpError(404, 'off');
    if (!allow(`dev-login:${opts.ipOf(req)}`, 20)) throw new HttpError(429, 'slow');
    const account = await withLock(`email:${DEV_EMAIL}`, async () => {
      const held = await store.load(`acct-email:${DEV_EMAIL}`);
      if (held) {
        const a = await loadAccount(held);
        if (a) {
          if (!a.verified) {
            a.verified = true;
            a.updated = Date.now();
            await saveJson(`acct:${a.id}`, a);
          }
          return a;
        }
      }
      const a = await newAccount({ email: DEV_EMAIL, pw: null, google: null, name: 'Local Dev', color: DEFAULT_COLOR });
      a.verified = true;
      a.updated = Date.now();
      await saveJson(`acct:${a.id}`, a);
      await store.save(`acct-email:${DEV_EMAIL}`, a.id);
      return a;
    });
    await endSession(req);
    await startSession(req, res, account);
    reply(res, 200, { account: toPublic(account) });
  }

  /** The link from the reset mail: { token, password } → the new password is set (a Google account's first one: it then
   * has both ways in), every other session of the account ends, the address counts as confirmed (they read its mail),
   * and this browser is signed in. */
  async function reset(req: http.IncomingMessage, res: http.ServerResponse) {
    if (!allow(`reset-ip:${opts.ipOf(req)}`, 10)) throw new HttpError(429, 'slow');
    const body = await readJson(req);
    if (!tokenOk(body.token)) throw new HttpError(400, 'expired');
    if (!passwordOk(body.password)) throw new HttpError(400, 'password');
    const password = body.password, key = `reset:${sha256(body.token)}`;
    const account = await withLock(key, async () => {
      const t = await loadJson<StoredToken>(key);
      if (!t) throw new HttpError(400, 'expired'); // (unknown, or used: '')
      if (typeof t.acct !== 'string' || !(t.exp > Date.now())) {
        await store.save(key, '');
        throw new HttpError(400, 'expired');
      }
      return withLock(`acct:${t.acct}`, async () => {
        const a = await loadAccount(t.acct);
        if (!a || t.epoch !== a.epoch) { // (a reset, or a Google sign-in taking an unconfirmed address, since it was mailed has spent it)
          await store.save(key, '');
          throw new HttpError(400, 'expired');
        }
        a.pw = await hashPassword(password); // (a failure here, e.g. 'slow', leaves the link good for another try)
        a.epoch += 1;
        a.verified = true;
        a.updated = Date.now();
        await saveJson(`acct:${a.id}`, a);
        await store.save(key, '');
        return a;
      });
    });
    opts.onSessionsEnded?.(account.id);
    const pub = toPublic(account);
    opts.onAccountChange?.(pub);
    await endSession(req); // (whatever this browser had: that account's old session, or another's)
    await startSession(req, res, account);
    reply(res, 200, { account: pub });
  }

  type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>;
  const routes = new Map<string, [method: string, fn: Handler]>([
    ['/api/auth/config', ['GET', async (_req, res) => reply(res, 200, { google: GOOGLE_CLIENT_ID, mail: mailConfigured(), turnstile: TURNSTILE_SECRET ? TURNSTILE_SITE_KEY : null })]],
    ['/api/auth/me', ['GET', me]],
    ['/api/auth/signup', ['POST', signup]],
    ['/api/auth/login', ['POST', login]],
    ['/api/auth/google', ['POST', google]],
    ['/api/auth/google/return', ['POST', googleReturn]],
    ['/api/auth/logout', ['POST', logout]],
    ['/api/auth/verify', ['POST', verify]],
    ['/api/auth/resend', ['POST', resend]],
    ['/api/auth/forgot', ['POST', forgot]],
    ['/api/auth/reset', ['POST', reset]],
    ['/api/auth/dev', ['POST', devLogin]], // (answers 404 anywhere but a dev run on this machine: see DEV_LOGIN)
    ['/api/account', ['PUT', update]],
  ]);

  return {
    /** Is this request one of ours? (then pass it to `handle`) */
    owns(req: http.IncomingMessage) {
      const p = (req.url ?? '').split('?')[0];
      return p.startsWith('/api/auth/') || p === '/api/account';
    },
    async handle(req: http.IncomingMessage, res: http.ServerResponse) {
      const p = (req.url ?? '').split('?')[0], method = req.method ?? 'GET';
      try {
        const route = routes.get(p);
        if (!route) throw new HttpError(404, 'not found');
        const [want, fn] = route;
        if (method !== want) throw new HttpError(405, 'method');
        // Anything that changes state must come from our own page (CSRF); only GETs may come without an Origin. (Google's
        // return comes from Google's site, but changes nothing: it only hands the credential back to our page.)
        if (method !== 'GET' && p !== '/api/auth/google/return' && !sameOrigin(req)) throw new HttpError(403, 'origin');
        await fn(req, res);
      } catch (e) {
        if (e instanceof HttpError) {
          if (e.status === 413) res.setHeader('connection', 'close');
          reply(res, e.status, { error: e.code });
        } else {
          console.warn(`[auth] ${method} ${p} failed:`, (e as Error).message); // (never the body, cookie or token)
          reply(res, 500, { error: 'server' });
        }
      }
    },
    /**
     * The gardens' side of an account, for the game (the seed hut, planting): `change` gets its merit (raised first to
     * `merit`, what the player's own page says it has earned: by the rule every save of it goes by), what it has spent
     * and the seeds it holds, and changes the last two; false: nothing is saved. Returns the purse as it is after (null:
     * no such account, or the store failed).
     */
    async purse(id: string, merit: number | null, change: (a: { merit: number; spent: number; seeds: Record<string, number> }) => boolean) {
      try {
        return await withLock(`acct:${id}`, async () => {
          const a = await loadAccount(id);
          if (!a) return null;
          const before = a.merit;
          if (merit !== null && Number.isFinite(merit) && merit >= 0) a.merit = Math.max(a.merit, Math.min(Math.floor(merit), a.merit + MERIT_STEP_MAX, Number.MAX_SAFE_INTEGER));
          const view = { merit: a.merit, spent: a.spent ?? 0, seeds: { ...(a.seeds ?? {}) } };
          if (change(view)) {
            a.spent = Math.max(0, Math.floor(view.spent));
            a.seeds = Object.fromEntries(Object.entries(view.seeds).filter(([, n]) => n > 0));
            a.updated = Date.now();
            await saveJson(`acct:${a.id}`, a);
          } else a.merit = before;
          return { spent: a.spent ?? 0, seeds: a.seeds ?? {} };
        });
      } catch (e) {
        console.warn('[auth] purse change failed:', (e as Error).message);
        return null;
      }
    },
    /** The banned accounts (an admin's list, /api/bans): who, when, and the id to lift it by. Reads every account: slow, rare. */
    async banned() {
      const ids = (await store.keys('acct:')).map((k) => k.slice('acct:'.length)).filter((id) => ID_RE.test(id));
      const out: { id: string; name: string; at: number }[] = [];
      for (let i = 0; i < ids.length; i += 20)
        for (const a of await Promise.all(ids.slice(i, i + 20).map((id) => loadJson<StoredAccount>(`acct:${id}`).catch(() => null))))
          if (a?.banned) out.push({ id: a.id, name: a.name, at: a.banned });
      return out.sort((a, b) => b.at - a.at);
    },
    /** Ban an account (`on`), or lift its ban: banned, it can't be signed in to and its sessions are ended (its sockets carry on as guests). False: no such account. */
    async ban(id: string, on = true) {
      try {
        const done = await withLock(`acct:${id}`, async () => {
          const a = await loadAccount(id);
          if (!a) return false;
          if (on) (a.banned = Date.now()), (a.epoch = (a.epoch ?? 0) + 1);
          else delete a.banned;
          a.updated = Date.now();
          await saveJson(`acct:${a.id}`, a);
          return true;
        });
        if (done && on) opts.onSessionsEnded?.(id);
        return done;
      } catch (e) {
        console.warn('[auth] ban failed:', (e as Error).message);
        return false;
      }
    },
    /** For the WebSocket upgrade: the account behind its cookie, if the socket was opened from our own page. */
    async upgradeSession(req: http.IncomingMessage): Promise<AuthSession | null> {
      if (!tokenOf(req)) return null;
      if (req.headers.origin && !sameOrigin(req)) return null; // another site's page: it gets a guest socket
      if (!allow(`upgrade-ip:${opts.ipOf(req)}`, LOOKUPS_PER_IP_MIN)) return null;
      // (the store failing a moment: asked once more, or the socket is a guest's while its page shows the account)
      for (let tries = 1; ; tries++) {
        try {
          const s = await sessionOf(req);
          return s ? { account: toPublic(s.account), sessHash: s.sessHash } : null;
        } catch (e) {
          if (tries < 2 && !(e instanceof HttpError)) { await new Promise((r) => setTimeout(r, 400)); continue; }
          console.warn('[auth] session lookup for a socket failed:', (e as Error).message);
          return null;
        }
      }
    },
  };
}
