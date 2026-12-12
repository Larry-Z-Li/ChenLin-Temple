import { announcementOver, pickText, type Announcement } from '../../../shared/news';
import { parseSession, setPostedSessions, type LiveSession } from '../../../shared/rooms';
import { getLocale, t, type I18nKey } from '../i18n';

/**
 * The notices posted by hand (shared/news.ts: POST /api/news, no push), as the news boards (buildings/newsBoards.ts) and
 * their card (ui/newsPanel.ts) show them, first, above the live sessions. Asked for at boot, every ten minutes and as a
 * card opens (at most every half minute): an ETag, so a 304 with nothing in it while nothing's changed. The live sessions
 * added on the server (POST /api/sessions, no push) come with them, into shared/rooms.ts (setPostedSessions).
 */
let list: Announcement[] = [], sessions: LiveSession[] = [], askedAt = -Infinity, asking: Promise<void> | null = null;
const listeners: (() => void)[] = [];
/** Told when the notices change (or the sessions added on the server). */
export const onAnnouncements = (fn: () => void) => void listeners.push(fn);

export function refreshAnnouncements(maxAgeMs = 30_000): Promise<void> {
  if (asking) return asking;
  if (performance.now() - askedAt < maxAgeMs) return Promise.resolve();
  askedAt = performance.now();
  asking = fetch('/api/news', { cache: 'no-cache' })
    .then((r) => (r.ok ? (r.json() as Promise<{ news?: Announcement[]; sessions?: unknown[] }>) : null))
    .then((j) => {
      if (!j || !Array.isArray(j.news)) return;
      const was = JSON.stringify([list, sessions]);
      list = j.news;
      sessions = (Array.isArray(j.sessions) ? j.sessions : []).flatMap((o) => { const x = parseSession(o); return typeof x === 'string' ? [] : [x]; });
      setPostedSessions(sessions);
      if (JSON.stringify([list, sessions]) !== was) for (const f of listeners) f();
    })
    .catch(() => {})
    .finally(() => void (asking = null));
  return asking;
}

/** Those still up: events by their start, the soonest first, then the rest, the newest first. */
export function announcementsNow(now = Date.now()) {
  const at = (a: Announcement) => Date.parse(a.start ?? '') || Infinity;
  return list.filter((a) => !announcementOver(a, now)).sort((a, b) => at(a) - at(b) || b.at - a.at);
}

/** A few zones by their city, as the notices name them (else the zone's own long name). */
const CITY: Record<string, Partial<Record<string, string>> & { en: string }> = {
  'America/Los_Angeles': { en: 'Los Angeles', 'zh-Hant': '洛杉磯', 'zh-Hans': '洛杉矶', ja: 'ロサンゼルス', ko: '로스앤젤레스', th: 'ลอสแองเจลิส' },
  'America/New_York': { en: 'New York', 'zh-Hant': '紐約', 'zh-Hans': '纽约', ja: 'ニューヨーク', ko: '뉴욕', th: 'นิวยอร์ก' },
  'Asia/Shanghai': { en: 'Beijing', 'zh-Hant': '北京', 'zh-Hans': '北京', ja: '北京', ko: '베이징', vi: 'Bắc Kinh', th: 'ปักกิ่ง' },
  'Asia/Taipei': { en: 'Taipei', 'zh-Hant': '台北', 'zh-Hans': '台北', ja: '台北', ko: '타이베이', vi: 'Đài Bắc', th: 'ไทเป' },
  'Asia/Hong_Kong': { en: 'Hong Kong', 'zh-Hant': '香港', 'zh-Hans': '香港', ja: '香港', ko: '홍콩', vi: 'Hồng Kông', th: 'ฮ่องกง' },
  'Asia/Singapore': { en: 'Singapore', 'zh-Hant': '新加坡', 'zh-Hans': '新加坡', ja: 'シンガポール', ko: '싱가포르', th: 'สิงคโปร์' },
  'Asia/Tokyo': { en: 'Tokyo', 'zh-Hant': '東京', 'zh-Hans': '东京', ja: '東京', ko: '도쿄', vi: 'Tokyo', th: 'โตเกียว' },
};

/** Its time: in the zone it was set in (by its city: "洛杉矶：…"), then in yours if that's another; none if it has no time. */
export function announcementWhen(a: Announcement, lang = getLocale()): string[] {
  const s = Date.parse(a.start ?? ''), e = Date.parse(a.end ?? '');
  if (!Number.isFinite(s)) return [];
  const span = (timeZone: string | undefined, timeZoneName?: 'short' | 'long') => {
    const f = new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone, timeZoneName, ...(lang.startsWith('zh') ? { hour12: true } : {}) }); // (Chinese: 下午5:30, as notices are written, not 17:30)
    return Number.isFinite(e) && e > s && typeof f.formatRange === 'function' ? f.formatRange(s, e) : f.format(s);
  };
  let mine: string | undefined;
  try { mine = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { mine = undefined; }
  if (!a.tz) return [span(undefined, 'short')];
  const city = CITY[a.tz], there = city ? t('news.inCity', { city: city[lang] ?? city.en, when: span(a.tz) }) : span(a.tz, 'long');
  const same = !mine || mine === a.tz || span(mine) === span(a.tz); // (another name for the same clock: once is enough)
  return same ? [there] : [there, t('news.yourTime', { when: span(mine, 'short') })];
}

/** Where it is ("地点：西密苑"), if it says. */
export function announcementWhere(a: Announcement): string {
  if (!a.hall) return '';
  const key = `hall.${a.hall}` as I18nKey, name = t(key);
  return name === key ? '' : t('news.where', { hall: name });
}

export const announcementTitle = (a: Announcement, lang = getLocale()) => pickText(a.title, lang);
export const announcementBody = (a: Announcement, lang = getLocale()) => pickText(a.body, lang);
