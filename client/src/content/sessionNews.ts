import { allSessions, nextSitting, sittings, type LiveSession } from '../../../shared/rooms';
import { getLocale, t, type I18nKey } from '../i18n';

/**
 * The live sessions still to come (shared/rooms.ts allSessions: those in the code and those added on the server) as Temple News lines, the soonest first, in your
 * language and your own time: "Every Saturday, 7:30 PM PST — Marīcī practice · Shrine of Marīcī (about 60 min)", or a
 * one-time one's date. One that's over drops off by itself. (The news boards and the news panel put them first.)
 */
export function sessionLines(now = Date.now()): string[] {
  const lang = getLocale();
  const time = new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  const date = new Intl.DateTimeFormat(lang, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  const day = new Intl.DateTimeFormat(lang, { weekday: 'long' });
  const list = typeof Intl.ListFormat === 'function' ? new Intl.ListFormat(lang, { type: 'conjunction' }) : null;
  return allSessions().map((s) => ({ s, next: nextSitting(s, now) }))
    .filter((x): x is { s: LiveSession; next: NonNullable<typeof x.next> } => !!x.next)
    .sort((a, b) => a.next.start - b.next.start)
    .map(({ s, next }) => {
      let when = date.format(next.start);
      if (!('once' in s)) { // its days of the week, as they fall in your own time (three weeks of it, a day skipped now and then notwithstanding)
        const days = [...new Map(sittings(s, next.start, next.start + 21 * 86_400_000).map((x) => [new Date(x.start).getDay(), x.start] as const)).entries()]
          .sort((a, b) => a[0] - b[0]) // (in the week's order: Wednesday and Saturday)
          .map(([, at]) => day.format(at));
        when = t('news.weekly', { days: list ? list.format(days) : days.join(', '), time: time.format(next.start) });
      }
      return t('news.session', { when, title: s.title[lang] ?? s.title.en, hall: t(`hall.${s.hall}` as I18nKey), min: String(s.minutes) });
    });
}
