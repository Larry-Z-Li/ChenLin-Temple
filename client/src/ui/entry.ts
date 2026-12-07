import { WORLDS, sanitizeName } from '../../../shared/protocol';
import { unlockAudio } from '../audio/sfx';
import { saveSettings, settings } from '../config/settings';
import { AVATAR_COLORS } from '../config/theme';
import { getLocale, onLocaleChange, t } from '../i18n';
import { CHANGELOG } from '../content/changelog';
import { assetUrl } from '../content/manifest';
import { account } from './account';
import { openProfile } from './profile';
import { h } from './dom';
import { installButton } from './install';
import { QIMEN_FROM } from '../buildings/nineSyllables';
import { playQimenWarp } from './qimenWarp';

/**
 * The entry panel (left, over a grey tint on the mountain intro): the temple's name and motto, then your name
 * and robe colour. `onRobe` recolours the pacing monk as you choose; `done` resolves on Enter (the
 * click that also unlocks audio). Enter stays disabled until `ready()` — the world is still loading.
 */
/** One server's headcount (as /api/status lists them). */
export interface WorldInfo { present: number; max: number; full: boolean }

/** `onGo` runs inside the click that enters, so anything it starts may make sound (browsers allow that only from a click). `onWorld`: a server was picked. */
export function showEntry(parent: HTMLElement, onRobe: (color: string) => void, onGo?: () => void, onWorld?: (n: number) => void) {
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
      h('span', { class: 'entry-chip-btns' }, // (on a phone, a row of their own under the address: it stays whole on one line)
        h('button', { class: 'entry-chip-out', type: 'button', i18n: 'profile.open', onclick: () => openProfile() }),
        h('button', { class: 'entry-chip-out', type: 'button', i18n: 'account.signOut', onclick: () => void account.signOut() })),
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
  // Server: a button under the account row, opening a menu of the WORLDS with their headcounts (a full one can't be picked, unless it's yours).
  let worlds: WorldInfo[] = [], chosen = 1, menuOpen = false;
  const serverBtn = h('button', { class: 'entry-server-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }) as HTMLButtonElement;
  const serverMenu = h('div', { class: 'entry-server-menu hidden', role: 'menu' });
  const server = h('div', { class: 'entry-server' }, serverBtn, serverMenu);
  const count = (n: number) => (worlds[n - 1] ? `${worlds[n - 1].present}/${worlds[n - 1].max}` : '');
  const items: HTMLButtonElement[] = [];
  const renderServer = () => {
    serverBtn.replaceChildren(h('span', { class: 'entry-server-name' }, t('entry.server', { n: chosen })), h('span', { class: 'entry-server-count' }, count(chosen)), h('span', { class: 'entry-server-caret', 'aria-hidden': 'true' }));
    serverMenu.setAttribute('aria-label', t('entry.serverPick'));
    items.length = 0;
    serverMenu.replaceChildren(...Array.from({ length: WORLDS }, (_, i) => {
      const n = i + 1, w = worlds[i], b = h('button', { class: `entry-server-item${n === chosen ? ' on' : ''}`, type: 'button', role: 'menuitemradio', 'aria-checked': String(n === chosen) },
        h('span', { class: 'entry-server-name' }, t('entry.server', { n })),
        h('span', { class: `entry-server-count${w?.full ? ' full' : ''}` }, w?.full ? t('entry.serverFull') : count(n))) as HTMLButtonElement;
      b.disabled = !!w?.full && n !== chosen;
      b.addEventListener('click', () => {
        setMenu(false);
        if (n !== chosen) onWorld?.(n);
      });
      items.push(b);
      return b;
    }));
  };
  const setMenu = (open: boolean, focus = true) => {
    menuOpen = open;
    serverBtn.setAttribute('aria-expanded', String(open));
    serverMenu.classList.toggle('hidden', !open);
    if (open) {
      // (the panel sits at the bottom on a portrait phone: open upward when there's no room below)
      serverMenu.classList.remove('up');
      serverMenu.classList.toggle('up', serverBtn.getBoundingClientRect().bottom + serverMenu.offsetHeight + 12 > innerHeight);
    }
    if (open) (items.find((b) => b.classList.contains('on')) ?? items[0])?.focus();
    else if (focus && serverMenu.contains(document.activeElement)) serverBtn.focus();
  };
  serverBtn.addEventListener('click', () => setMenu(!menuOpen));
  server.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menuOpen) { e.preventDefault(); setMenu(false); return; }
    const k = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!k) return;
    e.preventDefault();
    if (!menuOpen) return setMenu(true);
    const on = items.filter((b) => !b.disabled), at = on.indexOf(document.activeElement as HTMLButtonElement);
    on[(at + k + on.length) % on.length]?.focus();
  });
  document.addEventListener('pointerdown', (e) => menuOpen && !server.contains(e.target as Node) && setMenu(false, false));
  renderServer();
  onLocaleChange(() => (renderServer(), sync()));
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
  const fullNote = h('div', { class: 'entry-full hidden', role: 'status' });
  let loaded = false, full = false;
  const sync = () => {
    const off = !loaded || full;
    enter.disabled = off;
    hallBtns.forEach((b) => (b.disabled = off));
    fullNote.classList.toggle('hidden', !full);
    // (your server is full while others have room: say which, and that the menu has the rest)
    fullNote.textContent = worlds.length && worlds[chosen - 1]?.full && worlds.some((w) => !w.full) ? t('entry.fullServer', { n: chosen }) : t('entry.full');
  };
  const panel = h(
    'div',
    { class: 'entry-panel' },
    h('div', { class: 'entry-kicker', i18n: 'entry.kicker' }),
    // the title, with the Buddha seal stamped beside it (as on the loading screen)
    h('div', { class: 'entry-titlerow' }, h('h1', { class: 'entry-title', i18n: 'app.title' }), h('img', { class: 'entry-seal', src: assetUrl('brand', 'seal.svg'), alt: '' })),
    h('div', { class: 'entry-sub', i18n: 'app.subtitle' }),
    h('label', { class: 'entry-field entry-name' }, h('span', { i18n: 'entry.name' }), name),
    h('div', { class: 'entry-field entry-robe' }, h('span', { i18n: 'entry.robe' }), swatches),
    h('div', { class: 'entry-acctgroup' }, acct, server),
    cta,
    fullNote,
    h('div', { class: 'entry-hint', i18n: 'entry.hint' }),
  );
  // 最新更新: what's new, a day at a time (content/changelog.ts): open on the right of a wide screen; on a phone or a
  // narrow window, a pill under the top bar's buttons that opens it
  const logBody = h('div', { class: 'entry-log-body' });
  const logHead = h('button', { class: 'entry-log-head', type: 'button', 'aria-expanded': 'false' }, h('span', { i18n: 'entry.log' }), h('span', { class: 'entry-log-caret', 'aria-hidden': 'true' })) as HTMLButtonElement;
  const log = h('aside', { class: 'entry-log' }, logHead, logBody);
  const renderLog = () => {
    const lang = getLocale(), fmt = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', timeZone: 'UTC' });
    logBody.replaceChildren(...CHANGELOG.map((d) => {
      const [y, m, day] = d.date.split('-').map(Number);
      return h('section', { class: 'entry-log-day' }, h('h3', { class: 'entry-log-date' }, fmt.format(Date.UTC(y, m - 1, day))), h('ul', {}, ...(d.items[lang] ?? d.items.en).map((x) => h('li', {}, x))));
    }));
  };
  const narrow = matchMedia('(max-width: 980px), (max-height: 520px)');
  const setLog = (open: boolean) => (log.classList.toggle('open', open), logHead.setAttribute('aria-expanded', String(open)));
  setLog(!narrow.matches);
  narrow.addEventListener('change', () => setLog(!narrow.matches)); // (a window narrowed past it folds it away; widened, it opens)
  logHead.addEventListener('click', () => setLog(!log.classList.contains('open')));
  renderLog();
  onLocaleChange(renderLog);
  // Add to Home Screen: a gold button in the start page's top left corner (asked), hidden where it can do nothing:
  // under the server's line (asked; where that line ends told to the style sheet)
  const install = installButton('entry-install');
  const overlay = h('div', { class: 'entry' }, panel, log, install);
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => brandWidth()) : null;
  let brandSeen: Element | null = null;
  const brandWidth = () => {
    const brand = document.querySelector('.topbar .brand');
    if (brand && brand !== brandSeen) ro?.observe((brandSeen = brand)); // (made after this page is: watched from when it's there, its line's length changing with the server and the language)
    overlay.style.setProperty('--brand-b', `${Math.round(brand?.getBoundingClientRect().bottom ?? 28)}px`); // (where the server's line ends: the button's under it)
  };
  ro?.observe(install);
  addEventListener('resize', brandWidth);
  const brandWait = window.setInterval(() => { brandWidth(); if (brandSeen || !overlay.isConnected) clearInterval(brandWait); }, 700); // (the top bar's made once the temple has loaded: looked for till it's there)
  brandWidth();
  parent.append(overlay);
  // The account and server rows (sign-in button or signed-in bar, and the server button) are exactly as wide as the buttons under it, whatever their labels.
  const acctGroup = server.parentElement!;
  const fitAccount = () => {
    const bs = [enter, foQimen, ...hallBtns].filter((b) => b.offsetParent);
    if (!bs.length) return;
    const rs = bs.map((b) => b.getBoundingClientRect());
    acctGroup.style.width = `${Math.round(Math.max(...rs.map((r) => r.right)) - Math.min(...rs.map((r) => r.left)))}px`;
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
    /** The servers' headcounts, and which one is yours. */
    setWorlds(list: WorldInfo[], mine: number) {
      worlds = list;
      chosen = mine;
      renderServer();
      sync();
      if (menuOpen) setMenu(true);
    },
    /** The headcount reached the limit (or came back under it). */
    setFull(v: boolean) {
      full = v;
      sync();
    },
  };
}
