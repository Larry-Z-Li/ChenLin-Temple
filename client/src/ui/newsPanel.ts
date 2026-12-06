import { TEMPLE_NEWS } from '../content/news';
import { sessionLines } from '../content/sessionNews';
import { getLocale, onLocaleChange, t } from '../i18n';
import { h } from './dom';

/**
 * 寺院消息, opened at a news board (buildings/newsBoards.ts): the live sessions to come first (content/sessionNews.ts),
 * then the temple's news, all of it, a day at a time, newest first (content/news.ts; "no news yet" while there's
 * neither), in a card over the game. ✕, Esc, E again or a click beside it closes it.
 */
export class NewsPanel {
  readonly el: HTMLElement;
  private title: HTMLElement;
  private body: HTMLElement;
  isOpen = false;

  constructor(parent: HTMLElement) {
    this.title = h('div', { class: 'news-title' });
    this.body = h('div', { class: 'news-body' });
    this.el = h(
      'div',
      { class: 'news hidden', onclick: (e: MouseEvent) => e.target === this.el && this.show(false) },
      h('div', { class: 'news-card', role: 'dialog' }, this.title, h('button', { class: 'icon-btn news-close', i18nTitle: 'common.close', onclick: () => this.show(false) }, '✕'), this.body),
    );
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation()); // (nothing reaches the game underneath)
    parent.append(this.el);
    onLocaleChange(() => this.isOpen && this.render());
  }

  private render() {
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

  show(open: boolean) {
    this.isOpen = open;
    if (open) this.render(), (this.body.scrollTop = 0);
    this.el.classList.toggle('hidden', !open);
  }

  toggle() {
    this.show(!this.isOpen);
  }
}
