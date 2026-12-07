/**
 * Whatever scrolls and has more below shows a dark fade over its bottom edge, gone at its end (asked: on every scroller).
 * The class `more-below` goes on the scroller itself; styles.css draws the fade (a strip stuck to its bottom edge, let out
 * over its padding by the --fade-* lengths set here). Looked at when it's scrolled, when the window's resized, and a
 * little after anything's pressed (a panel opened, its text come in): no watching of the whole page, which the game
 * changes every frame.
 * (Help and settings: dom.ts scrollFade, on their panels. The description of a deity: its own, a mask. A long lectern
 * card: its Close stuck at the foot, faded already. The meeting: meetingPanel.ts.)
 */
const SCROLLERS = '.news-body, .list, .sutra-body, .entry, .entry-log-body, .wish-card:not(.lectern-card), .wishlist, .hall-card, .garden-list, .bag-list, .dv-guide';

function look(e: HTMLElement) {
  const more = e.clientHeight > 0 && e.scrollHeight - e.scrollTop - e.clientHeight > 8;
  if (more && !e.classList.contains('more-below')) {
    const s = getComputedStyle(e);
    e.style.setProperty('--fade-b', s.paddingBottom);
    e.style.setProperty('--fade-l', s.paddingLeft);
    e.style.setProperty('--fade-r', s.paddingRight);
  }
  e.classList.toggle('more-below', more);
}

export function watchScrollFades() {
  const all = () => { for (const e of document.querySelectorAll<HTMLElement>(SCROLLERS)) look(e); };
  let timers: number[] = [];
  const soon = () => {
    timers.forEach(clearTimeout);
    timers = [160, 700, 1800].map((ms) => window.setTimeout(all, ms)); // (opened; its words set; a text fetched)
  };
  document.addEventListener('scroll', (ev) => { const at = ev.target; if (at instanceof HTMLElement && at.matches(SCROLLERS)) look(at); }, { capture: true, passive: true });
  for (const ev of ['pointerup', 'keyup', 'resize', 'orientationchange'] as const) addEventListener(ev, soon, { passive: true });
  soon();
}
