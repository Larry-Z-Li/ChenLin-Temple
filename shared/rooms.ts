import { DEFAULT_TEMPLE_TZ } from './protocol';

/**
 * Live sessions: an online meeting (Zoom) at a set time in a hall, that those sitting on that hall's cushions join from
 * there. The Join button is nowhere till EARLY_MIN minutes before a session starts, and then only on a cushion in its
 * hall; it goes when the session's planned time is up (or, while its Zoom meeting is still going on then, when that
 * ends, OVERRUN_MIN at most). Each one is also in the Temple News (client/src/content/news.ts). The server says which
 * halls are open (server/src/index.ts: hallsOpen) and gives the pass to Zoom; this list is the schedule both go by.
 *
 * Times are the temple's (America/Los_Angeles: DEFAULT_TEMPLE_TZ), as the sessions are planned; everyone sees them in
 * their own time.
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

/** The Join button shows this long before a session starts. */
export const EARLY_MIN = 20;
/** A session whose Zoom meeting is still going on at its planned end stays open till that ends, this long at most. */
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

/**
 * The session open in `hall` at `now`, if one is: from EARLY_MIN before it starts to its planned end, or past that
 * while `live(its Zoom account)` says its meeting's still going on (OVERRUN_MIN at most).
 */
export function openSitting(hall: string, now: number, live: (zoom: LiveSession['zoom']) => boolean = () => false): Sitting | null {
  for (const s of LIVE_SESSIONS) {
    if (s.hall !== hall) continue;
    for (const x of sittings(s, now - OVERRUN_MIN * MIN, now + EARLY_MIN * MIN))
      if (now >= x.start - EARLY_MIN * MIN && (now < x.end || (now < x.end + OVERRUN_MIN * MIN && live(s.zoom)))) return x;
  }
  return null;
}

/** The next time `s` is held that hasn't ended yet (null: none to come). */
export function nextSitting(s: LiveSession, now: number): Sitting | null {
  if ('once' in s) return sittings(s, now, Infinity)[0] ?? null;
  const from = Math.max(now, s.from ? dayOf(s.from) - DAY : now);
  return sittings(s, from, from + 8 * DAY).find((x) => x.end > now) ?? null;
}

/** The halls that have sessions. */
export const sessionHalls = () => [...new Set(LIVE_SESSIONS.map((s) => s.hall))];
