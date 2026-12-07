import { onLocaleChange, t } from '../i18n';
import { h } from './dom';

/**
 * "Add to Home Screen" (asked): the temple as an icon on a phone's home screen, opened without the browser's bars.
 * Android and computers (Chrome, Edge): the browser offers it (beforeinstallprompt, kept here), and the button asks
 * with it: one tap, then the browser's own box. An iPhone or iPad has no such thing a page may call: the button says
 * how (Share, then Add to Home Screen). Not shown once it's on the home screen (opened from there), nor on a computer
 * whose browser doesn't offer it.
 */
type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
let offer: InstallEvent | null = null;
let installed = false;
const buttons = new Set<HTMLElement>();
const ua = navigator.userAgent;
const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const android = /Android/i.test(ua);
const onHome = () => installed || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const can = () => !onHome() && (!!offer || ios || android);
const sync = () => buttons.forEach((b) => b.classList.toggle('hidden', !can()));

addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e as InstallEvent; sync(); }); // (its own little banner not shown: ours asks)
addEventListener('appinstalled', () => { installed = true; offer = null; sync(); });

/** How, in words (an iPhone; an Android browser that hasn't offered it): a card with a Close. */
function say() {
  const close = () => overlay.remove();
  const overlay = h('div', { class: 'wish-overlay account-overlay install-overlay', onclick: (e: MouseEvent) => e.target === overlay && close() },
    h('div', { class: 'wish-card account-card', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'wish-heading' }, t('install.title')),
      h('p', { class: 'install-how' }, t(ios ? 'install.ios' : 'install.android')),
      h('div', { class: 'wish-actions' }, h('button', { class: 'pill-btn', onclick: close }, t('common.close')))));
  (document.getElementById('ui') ?? document.body).append(overlay);
}

async function add() {
  if (!offer) return say();
  const o = offer;
  offer = null; // (it may be asked with once)
  try { await o.prompt(); await o.userChoice; } catch { /* (put away) */ }
  sync();
}

/** The button, classed `cls`: hidden where there's nothing it can do. */
export function installButton(cls: string) {
  const label = h('span', {}, t('install.add'));
  const b = h('button', { class: cls, type: 'button', onclick: () => void add() }, label);
  onLocaleChange(() => (label.textContent = t('install.add')));
  buttons.add(b);
  sync();
  return b;
}
