import { sanitizeName } from '../../../shared/protocol';
import { unlockAudio } from '../audio/sfx';
import { saveSettings, settings } from '../config/settings';
import { AVATAR_COLORS } from '../config/theme';
import { onLocaleChange, t } from '../i18n';
import { assetUrl } from '../content/manifest';
import { account } from './account';
import { h } from './dom';
import { QIMEN_FROM } from '../buildings/nineSyllables';
import { playQimenWarp } from './qimenWarp';

/**
 * The entry panel (left, over a grey tint on the mountain intro): the temple's name and motto, then your name
 * and robe colour. `onRobe` recolours the pacing monk as you choose; `done` resolves on Enter (the
 * click that also unlocks audio). Enter stays disabled until `ready()` — the world is still loading.
 */
/** `onGo` runs inside the click that enters, so anything it starts may make sound (browsers allow that only from a click). */
export function showEntry(parent: HTMLElement, onRobe: (color: string) => void, onGo?: () => void) {
  let resolve!: (v: { name: string; color: string; hall?: string }) => void;
  const done = new Promise<{ name: string; color: string; hall?: string }>((r) => (resolve = r));
  const name = h('input', { class: 'text-input', maxlength: '20', value: settings.name, 'data-i18n-placeholder': 'entry.namePlaceholder', autocomplete: 'nickname' }) as HTMLInputElement;
  name.placeholder = t('entry.namePlaceholder');
  let color = settings.color;
  const swatches = h(
    'div',
    { class: 'swatches' },
    ...AVATAR_COLORS.map((c) => {
      const b = h('button', { class: `swatch${c === color ? ' active' : ''}`, style: `background:${c}`, 'aria-label': c });
      b.addEventListener('click', () => {
        color = c;
        swatches.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('active', s === b));
        onRobe(c);
      });
      return b;
    }),
  );
  // Optional sign-in: "Sign in" under the robe, or who you are signed in as. Signing in fills the name and robe.
  const acct = h('div', { class: 'entry-account' });
  const personIcon = () => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'entry-signin-ico');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
    return svg;
  };
  const renderAcct = () => {
    const a = account.current;
    if (!a) {
      acct.replaceChildren(h('button', { class: 'entry-signin', type: 'button', onclick: () => account.openPanel() }, personIcon(), h('span', { i18n: 'account.signInUp' })));
      return;
    }
    const chip = h('div', { class: 'entry-chip' },
      h('span', { class: 'entry-chip-dot', style: `background:${a.color || color}` }),
      h('span', { class: 'entry-chip-who' },
        h('span', { class: 'entry-chip-name', title: a.email ?? a.name }, h('span', { class: 'entry-chip-label' }, t('account.signedInLabel')), h('span', { class: 'entry-chip-email' }, a.email ?? a.name)), // (the account is its email, shown whole; the name is just what you're called inside)
        ...(account.unverified ? [h('span', { class: 'entry-chip-warn' }, t('account.unverified') + ' · ', h('button', { class: 'entry-link', type: 'button', i18n: 'account.resend', onclick: () => void account.resend() }))] : [])),
      h('button', { class: 'entry-chip-out', type: 'button', i18n: 'account.signOut', onclick: () => void account.signOut() }),
    );
    acct.replaceChildren(chip);
  };
  renderAcct();
  account.onChange((a, kind) => {
    renderAcct();
    if (a && kind !== 'update') {
      name.value = settings.name;
      color = settings.color;
      swatches.querySelectorAll('.swatch').forEach((s, i) => s.classList.toggle('active', AVATAR_COLORS[i] === color));
      onRobe(color);
    }
  });
  void account.refresh();
  const enter = h('button', { class: 'entry-go', disabled: true }, h('span', { i18n: 'entry.enter' }), h('span', { class: 'entry-arrow' }, '→')) as HTMLButtonElement;
  // 佛家奇門: the 九字 tunnel, then on to qimen.one (no flight; it doesn't wait for the temple to load either).
  const foQimen = h('button', { class: 'entry-go' }, h('span', { i18n: 'entry.foQimen' }), h('span', { class: 'entry-arrow' }, '→')) as HTMLButtonElement;
  // Or fly straight to one of the gate halls instead of the front gate.
  const hallBtns = ([['caishen', 'entry.hallCaishen'], ['yangsheng', 'entry.hallYangsheng'], ['guanyin', 'entry.hallGuanyin'], ['guoxue', 'entry.hallGuoxue']] as const).map(([id, key]) => {
    const b = h('button', { class: 'entry-hall', disabled: true, i18n: key }) as HTMLButtonElement;
    b.addEventListener('click', () => go(id));
    return b;
  });
  // One 4-column grid: the two gold buttons each span 2 cols so their edges match the halls.
  const cta = h('div', { class: 'entry-cta' }, enter, foQimen, ...hallBtns);
  // When the temple is at its limit: the way in greys out (佛家奇門 goes elsewhere, so it stays).
  const fullNote = h('div', { class: 'entry-full hidden', role: 'status', i18n: 'entry.full' });
  let loaded = false, full = false;
  const sync = () => {
    const off = !loaded || full;
    enter.disabled = off;
    hallBtns.forEach((b) => (b.disabled = off));
    fullNote.classList.toggle('hidden', !full);
  };
  const panel = h(
    'div',
    { class: 'entry-panel' },
    h('div', { class: 'entry-kicker', i18n: 'entry.kicker' }),
    // the title, with the Buddha seal stamped beside it (as on the loading screen)
    h('div', { class: 'entry-titlerow' }, h('h1', { class: 'entry-title', i18n: 'app.title' }), h('img', { class: 'entry-seal', src: assetUrl('brand', 'seal.svg'), alt: '' })),
    h('div', { class: 'entry-sub', i18n: 'app.subtitle' }),
    h('label', { class: 'entry-field' }, h('span', { i18n: 'entry.name' }), name),
    h('div', { class: 'entry-field' }, h('span', { i18n: 'entry.robe' }), swatches),
    acct,
    cta,
    fullNote,
    h('div', { class: 'entry-hint', i18n: 'entry.hint' }),
  );
  const overlay = h('div', { class: 'entry' }, panel);
  parent.append(overlay);
  // The account row (sign-in button or signed-in bar) is exactly as wide as the buttons under it, whatever their labels.
  const fitAccount = () => {
    const bs = [enter, foQimen, ...hallBtns].filter((b) => b.offsetParent);
    if (!bs.length) return;
    const rs = bs.map((b) => b.getBoundingClientRect());
    acct.style.width = `${Math.round(Math.max(...rs.map((r) => r.right)) - Math.min(...rs.map((r) => r.left)))}px`;
  };
  requestAnimationFrame(fitAccount);
  void document.fonts?.ready.then(fitAccount);
  addEventListener('resize', fitAccount);
  onLocaleChange(() => requestAnimationFrame(fitAccount));

  let ready = false;
  const go = (hall?: string) => {
    if (!ready || full) return;
    unlockAudio();
    onGo?.();
    settings.name = sanitizeName(name.value || name.placeholder);
    settings.color = color;
    saveSettings();
    // The grey tint lifts first, then he sets off.
    ready = false;
    overlay.classList.add('out');
    setTimeout(() => {
      overlay.remove();
      resolve({ name: settings.name, color, hall });
    }, 1000);
  };
  enter.addEventListener('click', () => go());
  foQimen.addEventListener('click', () => {
    foQimen.disabled = true;
    void playQimenWarp().then(() => location.assign(`https://qimen.one/?from=${QIMEN_FROM}`));
  });
  addEventListener('pageshow', (e) => e.persisted && (foQimen.disabled = false)); // back again: the button works again
  name.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  return {
    done,
    ready() {
      ready = true;
      loaded = true;
      sync();
    },
    /** Gone without a choice (back after an update's reload: see ui/resume.ts). */
    dismiss() {
      ready = false;
      overlay.remove();
    },
    /** The headcount reached the limit (or came back under it). */
    setFull(v: boolean) {
      full = v;
      sync();
    },
  };
}
