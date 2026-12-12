// 寺院消息 notices posted by hand, without a push: kept by the server (POST /api/news with the admin key: server/src/index.ts),
// read by every page (GET /api/news: client/src/content/announcements.ts), shown first on the news boards and in their card.

/** Text in one language, or several (shown in yours; else Chinese, else English, else whichever there is). */
export type Texts = string | Record<string, string>;

export interface Announcement {
  id: string;
  title: Texts;
  /** An event's start and end (ISO, with its offset: 2026-12-12T17:30:00-08:00). Shown in your own time, and in `tz`'s. */
  start?: string;
  end?: string;
  /** The zone it was set in (IANA: America/Los_Angeles). */
  tz?: string;
  /** Where: a hall's id (zangmi), shown by its name. With a start, that hall's room opens for it (shared/rooms.ts
   * noticeSitting): from 20 minutes before, on Zoom account A, or `zoom`'s; 'none', no room (an event with no meeting). */
  hall?: string;
  zoom?: 'B' | 'none';
  /** The longer text, folded under its title till opened (line breaks kept). */
  body?: Texts;
  /** Posted (ms). */
  at: number;
}

export const NEWS_MAX = 20, NEWS_TITLE_MAX = 200, NEWS_BODY_MAX = 6000;
/** After an event: shown till a day past its end (or, without one, its start), then it drops off by itself. */
export const NEWS_AFTER_MS = 24 * 3600_000;

export function pickText(t: Texts | undefined, lang: string): string {
  if (!t) return '';
  if (typeof t === 'string') return t;
  const base = lang.split('-')[0];
  return t[lang] ?? (base === 'zh' ? t['zh-Hant'] ?? t['zh-Hans'] ?? t.zh : undefined) ?? t['zh-Hans'] ?? t['zh-Hant'] ?? t.zh ?? t.en ?? Object.values(t)[0] ?? '';
}

/** An event that's over (a notice without a time stays till it's taken down). */
export function announcementOver(a: Announcement, now = Date.now()): boolean {
  const end = Date.parse(a.end ?? a.start ?? '');
  return Number.isFinite(end) && now > end + NEWS_AFTER_MS;
}
