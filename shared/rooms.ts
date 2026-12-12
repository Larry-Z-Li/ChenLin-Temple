import { DEFAULT_TEMPLE_TZ } from './protocol';
import { HALL_IDS } from './ids';
import { pickText, type Announcement } from './news';

/**
 * Live sessions: an online meeting (Zoom) at a set time in a hall, that those sitting on that hall's cushions join from
 * there. The Join button is nowhere till EARLY_MIN minutes before a session starts, and then only on a cushion in its
 * hall; it stays till AFTER_MIN after the session's planned end, the host's meeting over or not (past that, while it's
 * still going on, till it ends: OVERRUN_MIN after the planned end at most). Each one is also in the Temple News (client/src/content/news.ts). The server says which
 * halls are open (server/src/index.ts: hallsOpen) and gives the pass to Zoom; this list is the schedule both go by.
 *
 * Times are the temple's (America/Los_Angeles: DEFAULT_TEMPLE_TZ), as the sessions are planned; everyone sees them in
 * their own time.
 *
 * The list here is for sessions kept in the code. Others are added, changed and taken down on the server with the admin
 * key, no push (POST /api/sessions: server/src/index.ts), and go by the same rules (allSessions: both). A notice on the
 * news boards (shared/news.ts, posted the same way) that gives a hall and a time opens that hall's room too, for that
 * one time: noticeSitting.
 *
 *   { id: 'marici-sat', hall: 'baosheng', zoom: 'A', minutes: 60, weekly: [6], at: '19:30', title: { en: 'Marīcī practice', 'zh-Hant': '摩利支天共修', … } }
 *   { id: 'medicine-1214', hall: 'dongmi', zoom: 'A', minutes: 90, once: '2026-12-14 10:00', title: { … } }
 */
export const LIVE_SESSIONS: LiveSession[] = [];

export type LiveSession = {
  /** Short, unique, unchanging. */
  id: string;
  /** The hall it's held in (the id its cushions carry: 'baosheng', 'guanyin', …). */
  hall: string;
  /** Whose Zoom meeting it is (the server's ZOOM_<account>_* settings). */
  zoom: 'A' | 'B';
  /** Its name, in each language (English the fallback). */
  title: Record<string, string> & { en: string };
  /** How long it's planned to run (minutes). */
  minutes: number;
} & (
  /** Once: 'YYYY-MM-DD HH:MM', temple time. */
  | { once: string }
  /** Every week on these days (0 Sunday … 6 Saturday) at `at` ('HH:MM', temple time); `from` / `until` ('YYYY-MM-DD',
   * both days included) where it starts and stops, `skip` the days it isn't held. */
  | { weekly: number[]; at: string; from?: string; until?: string; skip?: string[] }
);

/** Sessions added on the server (POST /api/sessions, no push): the server's own list, and what every page is sent. */
let posted: readonly LiveSession[] = [];
export const setPostedSessions = (list: readonly LiveSession[]) => void (posted = list);
/** Every session: those in the code (LIVE_SESSIONS), then those added on the server. */
export const allSessions = (): readonly LiveSession[] => (posted.length ? [...LIVE_SESSIONS, ...posted] : LIVE_SESSIONS);

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/, YMD = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, LANG = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;
/**
 * A session as sent to the server (or kept by it), checked: the session, or what's wrong with it, in words.
 *   { "id": "marici-sat", "hall": "baosheng", "minutes": 60, "weekly": [6], "at": "19:30", "title": { "en": "Marīcī practice", "zh-Hant": "摩利支天共修" } }
 *   { "id": "medicine-1214", "hall": "dongmi", "minutes": 90, "once": "2026-12-14 10:00", "title": "藥師佛共修", "zoom": "B" }
 * zoom "A" if not said, minutes 60; weekly may also have from / until ('YYYY-MM-DD') and skip (days not held).
 */
export function parseSession(o: unknown): LiveSession | string {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return 'a JSON object, please';
  const b = o as Record<string, unknown>;
  if (typeof b.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(b.id)) return 'id: a short name of a-z, 0-9 and -';
  if (typeof b.hall !== 'string' || !(HALL_IDS as readonly string[]).includes(b.hall)) return `hall: one of ${HALL_IDS.join(', ')}`;
  const zoom = b.zoom ?? 'A', minutes = Number(b.minutes ?? 60);
  if (zoom !== 'A' && zoom !== 'B') return 'zoom: "A" or "B"';
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 600) return 'minutes: a whole number, 5 to 600';
  let title: LiveSession['title'];
  if (typeof b.title === 'string' && b.title.trim()) title = { en: b.title.trim().slice(0, 120) };
  else if (b.title && typeof b.title === 'object' && !Array.isArray(b.title)) {
    const t = Object.fromEntries(Object.entries(b.title).filter(([k, v]) => LANG.test(k) && typeof v === 'string' && v.trim()).map(([k, v]) => [k, (v as string).trim().slice(0, 120)]));
    const first = Object.values(t)[0];
    if (!first) return 'title: a string, or one per language ({"en": "…", "zh-Hant": "…"})';
    title = { ...t, en: t.en ?? first };
  } else return 'title: a string, or one per language ({"en": "…", "zh-Hant": "…"})';
  const base = { id: b.id, hall: b.hall, zoom, minutes, title } as const;
  if (b.once !== undefined) {
    if (typeof b.once !== 'string' || !YMD.test(b.once.slice(0, 10)) || b.once[10] !== ' ' || !HHMM.test(b.once.slice(11))) return 'once: "YYYY-MM-DD HH:MM", temple time (Los Angeles)';
    return { ...base, once: b.once };
  }
  const days = b.weekly;
  if (!Array.isArray(days) || !days.length || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return 'once ("YYYY-MM-DD HH:MM"), or weekly: days 0 (Sunday) to 6 (Saturday), e.g. [6]';
  if (typeof b.at !== 'string' || !HHMM.test(b.at)) return 'at: "HH:MM", temple time (Los Angeles)';
  for (const k of ['from', 'until'] as const) if (b[k] !== undefined && (typeof b[k] !== 'string' || !YMD.test(b[k] as string))) return `${k}: "YYYY-MM-DD"`;
  if (b.skip !== undefined && (!Array.isArray(b.skip) || b.skip.length > 200 || b.skip.some((d) => typeof d !== 'string' || !YMD.test(d)))) return 'skip: ["YYYY-MM-DD", …]';
  return {
    ...base, weekly: [...new Set(days as number[])].sort(), at: b.at,
    ...(b.from ? { from: b.from as string } : {}), ...(b.until ? { until: b.until as string } : {}), ...(b.skip ? { skip: b.skip as string[] } : {}),
  };
}

/** The Join button shows this long before a session starts. */
export const EARLY_MIN = 20;
/** And stays this long after its planned end (whether its meeting's still going on or not: asked 2026-12-11). */
export const AFTER_MIN = 60;
/** A session whose Zoom meeting is still going on then stays open till that ends, this long after its planned end at most. */
export const OVERRUN_MIN = 120;
export const SESSION_TZ = DEFAULT_TEMPLE_TZ;

/** What joining takes, from the server: a real Zoom meeting (its number, passcode, a short-lived signature for Zoom's
 * Meeting SDK, and its invite link, if set, for phones), or the mock (no Zoom keys on the server). */
export type RoomJoin = { mock: true } | { zoom: { signature: string; meetingNumber: string; password: string; joinUrl?: string } };

/** One time a session is held: when it starts and when it's planned to end (ms). */
export type Sitting = { session: LiveSession; start: number; end: number };

const DAY = 86_400_000, MIN = 60_000;
let fmt: Intl.DateTimeFormat | null = null;
/** How far the temple's clock is ahead of UTC at instant `t` (ms; negative in California). */
function tzOffset(t: number) {
  fmt ??= new Intl.DateTimeFormat('en-US', { timeZone: SESSION_TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const p: Record<string, number> = {};
  for (const x of fmt.formatToParts(t)) if (x.type !== 'literal') p[x.type] = Number(x.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}
/** The instant the temple's clocks show this day (ms of its midnight, as if UTC) and time ('HH:MM'). */
function templeTime(day: number, hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number), wall = day + h * 3_600_000 + m * MIN;
  return wall - tzOffset(wall - tzOffset(wall)); // (asked again at the first guess: right across a change to or from summer time)
}
const dayOf = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const ymdOf = (day: number) => new Date(day).toISOString().slice(0, 10);

/** The times `s` is held that overlap [from, to] (ms), in order. */
export function sittings(s: LiveSession, from: number, to: number): Sitting[] {
  const len = s.minutes * MIN, out: Sitting[] = [];
  if ('once' in s) {
    const [d, at] = s.once.split(' '), start = templeTime(dayOf(d), at);
    if (start <= to && start + len >= from) out.push({ session: s, start, end: start + len });
    return out;
  }
  const first = Math.max(Math.floor(from / DAY) * DAY - DAY, s.from ? dayOf(s.from) : -Infinity);
  const last = Math.min(Math.floor(to / DAY) * DAY + DAY, s.until ? dayOf(s.until) : Infinity);
  for (let day = first; day <= last; day += DAY) {
    if (!s.weekly.includes(new Date(day).getUTCDay()) || s.skip?.includes(ymdOf(day))) continue;
    const start = templeTime(day, s.at);
    if (start <= to && start + len >= from) out.push({ session: s, start, end: start + len });
  }
  return out;
}

/** Whether a sitting's room is open at `now` (see openSitting). */
export const sittingOpen = (x: Sitting, now: number, live: (zoom: LiveSession['zoom']) => boolean) =>
  now >= x.start - EARLY_MIN * MIN && (now < x.end + AFTER_MIN * MIN || (now < x.end + OVERRUN_MIN * MIN && live(x.session.zoom)));

/**
 * The session open in `hall` at `now`, if one is: from EARLY_MIN before it starts to AFTER_MIN past its planned end,
 * or past that while `live(its Zoom account)` says its meeting's still going on (OVERRUN_MIN past the end at most). `extra`: sittings not on
 * the list (the board's notices: noticeSitting), looked at after it.
 */
export function openSitting(hall: string, now: number, live: (zoom: LiveSession['zoom']) => boolean = () => false, extra: readonly Sitting[] = []): Sitting | null {
  for (const s of allSessions()) {
    if (s.hall !== hall) continue;
    for (const x of sittings(s, now - OVERRUN_MIN * MIN, now + EARLY_MIN * MIN)) if (sittingOpen(x, now, live)) return x;
  }
  for (const x of extra) if (x.session.hall === hall && sittingOpen(x, now, live)) return x;
  return null;
}

/** A notice without an end: its room is planned for this long. */
export const NOTICE_MINUTES = 120;
/**
 * A news-board notice that gives a hall and a start (shared/news.ts) as a sitting in that hall: its room opens EARLY_MIN
 * before the start, till AFTER_MIN past its end (NOTICE_MINUTES after the start without one), on Zoom account A unless it says B;
 * none for a notice that says `zoom: 'none'` (an event with no meeting), or that has no hall or no start.
 */
export function noticeSitting(a: Announcement): Sitting | null {
  const start = Date.parse(a.start ?? ''), e = Date.parse(a.end ?? '');
  if (!a.hall || !Number.isFinite(start) || a.zoom === 'none') return null;
  const end = Number.isFinite(e) && e > start ? e : start + NOTICE_MINUTES * MIN;
  const title = typeof a.title === 'string' ? { en: a.title } : { ...a.title, en: pickText(a.title, 'en') };
  const session: LiveSession = { id: `news-${a.id}`, hall: a.hall, zoom: a.zoom === 'B' ? 'B' : 'A', title, minutes: Math.round((end - start) / MIN), once: a.start ?? '' };
  return { session, start, end };
}

/** The next time `s` is held that hasn't ended yet (null: none to come). */
export function nextSitting(s: LiveSession, now: number): Sitting | null {
  if ('once' in s) return sittings(s, now, Infinity)[0] ?? null;
  const from = Math.max(now, s.from ? dayOf(s.from) - DAY : now);
  return sittings(s, from, from + 8 * DAY).find((x) => x.end > now) ?? null;
}

/** The halls that have sessions. */
export const sessionHalls = () => [...new Set(allSessions().map((s) => s.hall))];
