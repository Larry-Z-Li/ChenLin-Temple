import { sanitizeName } from '../../../shared/protocol';
import { unlockAudio } from '../audio/sfx';
import { saveSettings, settings } from '../config/settings';
import { AVATAR_COLORS } from '../config/theme';
import { t } from '../i18n';
import { assetUrl } from '../content/manifest';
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
    cta,
    fullNote,
    h('div', { class: 'entry-hint', i18n: 'entry.hint' }),
  );
  const overlay = h('div', { class: 'entry' }, panel);
  parent.append(overlay);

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
    /** The headcount reached the limit (or came back under it). */
    setFull(v: boolean) {
      full = v;
      sync();
    },
  };
}
