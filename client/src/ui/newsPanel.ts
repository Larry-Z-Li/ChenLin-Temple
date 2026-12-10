import { TEMPLE_NEWS } from '../content/news';
import { sessionLines } from '../content/sessionNews';
import { getLocale, onLocaleChange, t } from '../i18n';
import { buddhistYear, buddhistYearText, lunarDate, lunarText, upcomingBuddhistDays } from '../content/buddhistCalendar';
import { h } from './dom';

/**
 * 寺院消息, opened at a news board (buildings/newsBoards.ts), in two tabs. News: the live sessions to come first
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
  }

  private setTab(k: 'news' | 'calendar') {
    this.tab = k;
    this.render();
    this.body.scrollTop = 0;
  }

  private render() {
    this.tabs.news.classList.toggle('active', this.tab === 'news');
    this.tabs.calendar.classList.toggle('active', this.tab === 'calendar');
    if (this.tab === 'calendar') return this.renderCalendar();
    const lang = getLocale(), fmt = new Intl.DateTimeFormat(lang, { month: 'long', day: 'numeric', timeZone: 'UTC' }), live = sessionLines();
    this.title.textContent = t('news.title');
    if (!TEMPLE_NEWS.length && !live.length) return this.body.replaceChildren(h('p', { class: 'news-empty' }, t('news.empty')));
    this.body.replaceChildren(
      // the live sessions to come first (shared/rooms.ts), how to join under them
      ...(live.length ? [h('section', { class: 'entry-log-day' }, h('h3', { class: 'entry-log-date' }, t('news.sessions')), h('ul', {}, ...live.map((x) => h('li', {}, x))), h('p', { class: 'news-note' }, t('news.sessionsNote')))] : []),
      ...TEMPLE_NEWS.map((d) => {
        const [y, m, day] = d.date.split('-').map(Number);
        return h('section', { class: 'entry-log-day' }, h('h3', { class: 'entry-log-date' }, fmt.format(Date.UTC(y, m - 1, day))), h('ul', {}, ...(d.items[lang] ?? d.items.en).map((x) => h('li', {}, x))));
      }),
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
    if (open) (this.tab = 'news'), this.render(), (this.body.scrollTop = 0); // (a board is its news first)
    this.el.classList.toggle('hidden', !open);
  }

  toggle() {
    this.show(!this.isOpen);
  }
}
