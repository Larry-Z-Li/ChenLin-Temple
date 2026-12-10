import type { Announcement } from '../../../shared/news';
import { announcementBody, announcementsNow, announcementTitle, announcementWhen, announcementWhere, onAnnouncements, refreshAnnouncements } from '../content/announcements';
import { TEMPLE_NEWS } from '../content/news';
import { sessionLines } from '../content/sessionNews';
import { getLocale, onLocaleChange, t } from '../i18n';
import { buddhistYear, buddhistYearText, lunarDate, lunarText, upcomingBuddhistDays } from '../content/buddhistCalendar';
import { h } from './dom';

/**
 * 寺院消息, opened at a news board (buildings/newsBoards.ts), in two tabs. News: the notices posted by hand first, each
 * its time, its hall and its text folded under it (content/announcements.ts), the live sessions to come next
 * (content/sessionNews.ts), then the temple's news, all of it, a day at a time, newest first (content/news.ts; "no news
 * yet" while there's neither). Calendar: today, by the Gregorian calendar and the Buddhist (the Buddhist Era's year and
 * the lunar date), and the Buddhist holidays of the next sixty days, each its date both ways and how far off
 * (content/buddhistCalendar.ts). In a card over the game; ✕, Esc, E again or a click beside it closes it.
 */
export class NewsPanel {
  readonly el: HTMLElement;
  private title: HTMLElement;
  private body: HTMLElement;
  private tabs: { news: HTMLButtonElement; calendar: HTMLButtonElement };
  private tab: 'news' | 'calendar' = 'news';
  /** The notice opened from the list (its id), shown on its own page in the card; null: the list. */
  private notice: string | null = null;
  isOpen = false;

  constructor(parent: HTMLElement) {
    this.title = h('div', { class: 'news-title' });
    this.body = h('div', { class: 'news-body' });
    const tab = (k: 'news' | 'calendar', key: 'news.tabNews' | 'news.tabCalendar') => h('button', { class: 'seg-btn', i18n: key, onclick: () => this.setTab(k) }) as HTMLButtonElement;
    this.tabs = { news: tab('news', 'news.tabNews'), calendar: tab('calendar', 'news.tabCalendar') };
    this.el = h(
      'div',
      { class: 'news hidden', onclick: (e: MouseEvent) => e.target === this.el && this.show(false) },
      h('div', { class: 'news-card', role: 'dialog' }, this.title, h('button', { class: 'icon-btn news-close', i18nTitle: 'common.close', onclick: () => this.show(false) }, '✕'), h('div', { class: 'news-tabs' }, h('div', { class: 'seg' }, this.tabs.news, this.tabs.calendar)), this.body),
    );
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation()); // (nothing reaches the game underneath)
    parent.append(this.el);
    onLocaleChange(() => this.isOpen && this.render());
    onAnnouncements(() => this.isOpen && this.tab === 'news' && this.render());
  }

  private setTab(k: 'news' | 'calendar') {
    this.tab = k;
    this.notice = null;
    this.render();
    this.body.scrollTop = 0;
  }

  private render() {
    this.tabs.news.classList.toggle('active', this.tab === 'news');
    this.tabs.calendar.classList.toggle('active', this.tab === 'calendar');
    if (this.tab === 'calendar') return this.renderCalendar();
    const open = this.notice ? announcementsNow().find((a) => a.id === this.notice) : undefined;
    if (open) return this.renderNotice(open);
    this.notice = null; // (taken down, or over, while it was open: back to the list)
    const lang = getLocale(), fmt = new Intl.DateTimeFormat(lang, { month: 'long', day: 'numeric', timeZone: 'UTC' }), live = sessionLines(), notes = announcementsNow();
    this.title.textContent = t('news.title');
    if (!TEMPLE_NEWS.length && !live.length && !notes.length) return this.body.replaceChildren(h('p', { class: 'news-empty' }, t('news.empty')));
    this.body.replaceChildren(
      // the notices first, each its title, when and where: pressed, it opens on a page of its own (its whole text)
      ...notes.map((a) => {
        const where = announcementWhere(a), more = !!announcementBody(a, lang);
        const head = [
          h('span', { class: 'news-notice-title' }, announcementTitle(a, lang)),
          ...announcementWhen(a, lang).map((w) => h('span', { class: 'news-when' }, w)),
          ...(where ? [h('span', { class: 'news-when' }, where)] : []),
        ];
        return h('section', { class: 'entry-log-day news-notice' }, more
          ? h('button', { class: 'news-notice-btn', type: 'button', onclick: () => this.openNotice(a.id) }, h('span', { class: 'news-notice-text' }, ...head), h('span', { class: 'news-notice-go', 'aria-hidden': 'true' }, '›'))
          : h('div', { class: 'news-notice-text' }, ...head));
      }),
      // then the live sessions to come (shared/rooms.ts), how to join under them
      ...(live.length ? [h('section', { class: 'entry-log-day' }, h('h3', { class: 'entry-log-date' }, t('news.sessions')), h('ul', {}, ...live.map((x) => h('li', {}, x))), h('p', { class: 'news-note' }, t('news.sessionsNote')))] : []),
      ...TEMPLE_NEWS.map((d) => {
        const [y, m, day] = d.date.split('-').map(Number);
        return h('section', { class: 'entry-log-day' }, h('h3', { class: 'entry-log-date' }, fmt.format(Date.UTC(y, m - 1, day))), h('ul', {}, ...(d.items[lang] ?? d.items.en).map((x) => h('li', {}, x))));
      }),
    );
  }

  private openNotice(id: string | null) {
    this.notice = id;
    this.render();
    this.body.scrollTop = 0;
  }

  /** A notice on its own page: back to the list, its title, when and where, and all its text. */
  private renderNotice(a: Announcement) {
    const lang = getLocale(), where = announcementWhere(a);
    this.title.textContent = t('news.title');
    this.body.replaceChildren(
      h('button', { class: 'news-back', type: 'button', onclick: () => this.openNotice(null) }, h('span', { 'aria-hidden': 'true' }, '‹'), t('news.back')),
      h('section', { class: 'news-notice-page' },
        h('h3', { class: 'news-notice-title' }, announcementTitle(a, lang)),
        ...announcementWhen(a, lang).map((w) => h('p', { class: 'news-when' }, w)),
        ...(where ? [h('p', { class: 'news-when' }, where)] : []),
        h('div', { class: 'news-text' }, announcementBody(a, lang))),
    );
  }

  /** Today both ways, then the holidays of the next sixty days (the day you're in, by your own clock). */
  private renderCalendar() {
    const lang = getLocale(), now = new Date(), y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
    const full = new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeZone: 'UTC' }), short = new Intl.DateTimeFormat(lang, { month: 'long', day: 'numeric', weekday: 'short', timeZone: 'UTC' });
    const utc = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm - 1, dd, 12));
    const name = (n: Record<string, string>) => n[lang] ?? n.en;
    this.title.textContent = t('cal.title');
    const today = lunarDate(y, m, d), soon = upcomingBuddhistDays(y, m, d, 60) ?? [];
    const away = (k: number) => (k === 0 ? t('cal.isToday') : k === 1 ? t('cal.tomorrow') : t('cal.inDays', { n: k }));
    const row = (label: string, value: string) => h('div', { class: 'cal-row' }, h('span', { class: 'cal-label' }, label), h('span', { class: 'cal-value' }, value));
    this.body.replaceChildren(
      h('section', { class: 'entry-log-day cal-today' },
        h('h3', { class: 'entry-log-date' }, t('cal.today')),
        row(t('cal.gregorian'), full.format(utc(y, m, d))),
        row(t('cal.buddhist'), [buddhistYearText(buddhistYear(y, m, lang, today), lang), today && lunarText(today, lang)].filter(Boolean).join(' · ')),
        ...soon.filter((u) => u.away === 0).map((u) => h('p', { class: 'cal-now' }, name(u.day.name))),
      ),
      h('section', { class: 'entry-log-day' },
        h('h3', { class: 'entry-log-date' }, t('cal.upcoming')),
        soon.length
          ? h('ul', { class: 'cal-list' }, ...soon.map((u) => {
            const l = lunarDate(u.y, u.m, u.d);
            return h('li', { class: u.away === 0 ? 'cal-day today' : 'cal-day' },
              h('div', { class: 'cal-day-head' }, h('span', { class: 'cal-day-name' }, name(u.day.name)), h('span', { class: 'cal-away' }, away(u.away))),
              h('div', { class: 'cal-day-date' }, [short.format(utc(u.y, u.m, u.d)), l && lunarText(l, lang)].filter(Boolean).join(' · ')));
          }))
          : h('p', { class: 'news-empty' }, t('cal.none')),
      ),
    );
  }

  show(open: boolean) {
    this.isOpen = open;
    if (open) (this.tab = 'news'), (this.notice = null), this.render(), (this.body.scrollTop = 0), void refreshAnnouncements(); // (a board is its news first; any notice new since, in as it comes)
    this.el.classList.toggle('hidden', !open);
  }

  toggle() {
    this.show(!this.isOpen);
  }
}
