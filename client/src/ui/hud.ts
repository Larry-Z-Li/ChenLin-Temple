import type { Flower, Fruit } from '../../../shared/protocol';
import { leavingOnPurpose } from '../config/device';
import { fpsCapNow, graphicsLevel, isTouchDevice, saveSettings, settings } from '../config/settings';
import { zoomReloadReason } from '../config/zoomCrumb';
import { FRUIT_TYPES } from '../config/theme';
import { LOCALES, getLocale, onLocaleChange, setLocale, t, type I18nKey } from '../i18n';
import type { NetStatus } from '../net/netClient';
import { refreshSky } from '../world/sky';
import { isTreeSeed, type Seed } from '../../../shared/garden';
import { flowerColour } from '../world/flowerBeds';
import { account } from './account';
import { h, scrollFade } from './dom';
import { icon } from './icons';
import { confirmRestart, confirmSignOut } from './confirm';
/** On the live site, not this computer's copy (localhost or the local network). */
const LIVE = typeof location !== 'undefined' && !/^(localhost|127\.|192\.168\.|10\.|\[::1\])/.test(location.hostname);

export type Focus = 'none' | 'beads' | 'sutra' | 'prostrate';
export type SeatAction = 'beads' | 'sutra' | 'prostrate' | 'stand';

export interface HudCallbacks {
  onMusic(on: boolean): void;
  onSeatAction(action: SeatAction): void;
  /** Beads or a sutra while standing. */
  onStandAction(action: 'beads' | 'sutra' | 'prostrate'): void;
  onChants(): void;
  /** The hotbar's fast travel: the map, to tap a place on and fly there. */
  onFastTravel(): void;
  onMap(): void;
  /** Tapping the interaction prompt = pressing E (touch-friendly; tap repeatedly for wheels). */
  onPrompt(): void;
  /** The great prayer wheel's "get off" button (Q on a keyboard). */
  onWheelOff(): void;
  /** The "Q · Circle the stupa" hint, tapped. */
  onCircle?(): void;
  /** One of the three offer buttons at a hall's table (fruit, flowers, water). */
  onOffer?(kind: 'fruit' | 'flower' | 'water' | 'perfume'): void;
  onBow(): void;
  onBeadStep(dir: 1 | -1): void;
  onGraphics(): void;
}

export class Hud {
  readonly root: HTMLElement;
  private status: HTMLElement;
  private prompt: HTMLElement;
  /** Under the gold "tap fast" button: a little speedometer of how many taps a second we're making. */
  private mashMeter: HTMLElement;
  private mashNum: HTMLElement;
  private mashTaps: number[] = [];
  private mashRateShown = -1;
  private mashFill: Element | null = null;
  private offerBar: HTMLElement;
  private offerBtns: { el: HTMLButtonElement; n: HTMLElement }[] = [];
  private offersShown = '';
  private wheelOff: HTMLElement;
  private standPrompt: HTMLElement;
  private circleHint: HTMLElement;
  private info: HTMLElement;
  private toasts: HTMLElement;
  private seatBar: HTMLElement;
  private seatBtns: Record<string, HTMLButtonElement> = {};
  private standBtns: Record<string, HTMLButtonElement> = {};
  private musicBtn: HTMLButtonElement;
  private help: HTMLElement;
  private settingsPanel: HTMLElement;
  private gfxBtns: Record<'high' | 'medium' | 'low', HTMLButtonElement>;
  private fpsBtns: Record<'on' | 'off', HTMLElement>;
  private compassBtns: Record<'on' | 'off', HTMLElement>;
  private avatarBtns: Record<'on' | 'off', HTMLElement>;
  private capBtns: [number, HTMLElement][] = [];
  private fpsMain = h('span');
  private fpsWhy = h('span', { class: 'fps-why' });
  private fpsEl = h('div', { class: 'fps hidden' }, this.fpsMain, this.fpsWhy);
  private todBtns: Record<'temple' | 'day' | 'night', HTMLButtonElement>;
  private inventory: HTMLElement;
  private bag!: HTMLElement;
  private bagBtn!: HTMLButtonElement;
  private bagN!: HTMLElement;
  private beadBtns: HTMLElement;
  private lastStatus: { s: NetStatus; n: number } = { s: 'connecting', n: 0 };

  constructor(parent: HTMLElement, private cb: HudCallbacks) {
    this.status = h('div', { class: 'status' });
    this.musicBtn = h('button', { class: 'icon-btn', i18nTitle: 'hud.music', onclick: () => this.toggleMusic() });

    const close = (fn: () => void) => h('button', { class: 'icon-btn', i18nTitle: 'common.close', onclick: fn }, '✕');
    this.help = h(
      'div',
      { class: 'panel help hidden' },
      h('div', { class: 'panel-head' }, h('div', { class: 'panel-title', i18n: 'help.title' }), close(() => this.toggleHelp(false))),
      h('ul', { class: 'help-list' }, ...(['help.move', 'help.run', 'help.look', 'help.lectern', 'help.flags', 'help.touch'] as I18nKey[]).map((k) => h('li', { i18n: k }))),
    );

    // Settings: graphics, volumes, language.
    const lang = h('select', { class: 'lang-select', i18nTitle: 'hud.language' }, ...Object.entries(LOCALES).map(([code, l]) => h('option', { value: code, selected: code === getLocale() }, l.label)));
    lang.addEventListener('change', () => {
      settings.lang = lang.value;
      settings.langChosen = true;
      saveSettings();
      void setLocale(lang.value);
    });
    const slider = (key: 'musicVolume' | 'sfxVolume') => {
      const el = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: String(settings[key]) }) as HTMLInputElement;
      el.addEventListener('input', () => {
        settings[key] = Number(el.value);
        saveSettings();
      });
      return el;
    };
    const gfx = (level: 'high' | 'medium' | 'low', key: I18nKey) =>
      h('button', { class: 'seg-btn', i18n: key, onclick: () => {
        settings.graphics = level;
        saveSettings();
        this.renderGraphics();
        cb.onGraphics();
      } });
    this.gfxBtns = { high: gfx('high', 'settings.high'), medium: gfx('medium', 'settings.medium'), low: gfx('low', 'settings.low') };
    const tod = (v: 'temple' | 'day' | 'night', key: I18nKey) =>
      h('button', { class: 'seg-btn', i18n: key, onclick: () => {
        settings.timeOfDay = v;
        saveSettings();
        this.renderTimeOfDay();
        refreshSky();
      } });
    this.todBtns = { temple: tod('temple', 'settings.templeTime'), day: tod('day', 'settings.alwaysDay'), night: tod('night', 'settings.alwaysNight') };
    const fps = (on: boolean, key: I18nKey) =>
      h('button', { class: 'seg-btn', i18n: key, onclick: () => {
        settings.showFps = on;
        saveSettings();
        this.renderFps();
      } });
    this.fpsBtns = { on: fps(true, 'settings.show'), off: fps(false, 'settings.hide') };
    // the compass when standing still (off unless turned on)
    const compass = (on: boolean, key: I18nKey) =>
      h('button', { class: 'seg-btn', i18n: key, onclick: () => {
        settings.showCompass = on;
        saveSettings();
        this.renderFps();
      } });
    this.compassBtns = { on: compass(true, 'settings.show'), off: compass(false, 'settings.hide') };
    // a local run only: your own figure drawn or not
    const figure = (on: boolean, key: I18nKey) =>
      h('button', { class: 'seg-btn', i18n: key, onclick: () => {
        settings.showAvatar = on;
        saveSettings();
        this.renderFps();
      } });
    this.avatarBtns = { on: figure(true, 'settings.show'), off: figure(false, 'settings.hide') };
    // the frame-rate cap: 30, 60, 120, or none (till one is picked, the device's: 30 on a weak phone, else 60)
    this.capBtns = [30, 60, 120, 0].map((v) => [v, h('button', { class: 'seg-btn', ...(v ? {} : { i18n: 'settings.noLimit' }), onclick: () => {
      settings.fpsCap = v;
      settings.fpsCapChosen = true;
      saveSettings();
      this.renderFpsCap();
    } }, v ? String(v) : '')] as [number, HTMLElement]);
    // Account: who you're signed in as (with Sign out), or a guest (signing in is on the start screen only).
    const acctInfo = h('span', { class: 'account-who' });
    const acctBtn = h('button', { class: 'seg-btn account-btn', type: 'button' });
    const resendBtn = account.resendButton('seg-btn account-btn');
    const renderAcct = () => {
      const a = account.current;
      acctInfo.textContent = a ? t('account.signedInAs', { name: a.name }) + (a.email ? ` · ${a.email}` : a.google ? ' · Google' : '') + (account.unverified ? ` · ${t('account.unverified')}` : '') : t('account.guestHere');
      resendBtn.hidden = !account.unverified;
      acctBtn.textContent = t('account.signOut');
      acctBtn.hidden = !a;
    };
    // (signed out in the temple: back to the start page, to come in again as a guest or someone else; on the start page
    // itself its account row just changes)
    acctBtn.addEventListener('click', () => account.current && confirmSignOut(() => void account.signOut().then(() => document.body.classList.contains('intro') || location.reload())));
    renderAcct();
    account.onChange(renderAcct);
    onLocaleChange(renderAcct);
    const row = (label: I18nKey, ...ctl: HTMLElement[]) => h('label', { class: 'setting-row' }, h('span', { i18n: label }), ...ctl);
    // Bugs & suggestions: a few words, sent with where things stand (the build, the server, where you are, the device).
    const bugText = h('textarea', { class: 'bug-text', maxlength: '1000', rows: '3', 'data-i18n-placeholder': 'bug.placeholder' }) as HTMLTextAreaElement;
    bugText.placeholder = t('bug.placeholder');
    onLocaleChange(() => (bugText.placeholder = t('bug.placeholder')));
    const bugNote = h('span', { class: 'bug-note', role: 'status' });
    const bugSend = h('button', { class: 'seg-btn account-btn', type: 'button', i18n: 'bug.send' }) as HTMLButtonElement;
    bugText.addEventListener('input', () => (bugNote.textContent = ''));
    bugSend.addEventListener('click', () => {
      const text = bugText.value.trim();
      if (!text) return bugText.focus();
      bugSend.disabled = true;
      void this.sendBug(text)
        .then((ok) => {
          bugNote.textContent = t(ok ? 'bug.thanks' : 'bug.failed');
          if (ok) bugText.value = '';
          bugSend.disabled = false;
        });
    });
    this.settingsPanel = h(
      'div',
      { class: 'panel settings hidden' },
      h('div', { class: 'panel-head' }, h('div', { class: 'panel-title', i18n: 'hud.settings' }), close(() => this.toggleSettings(false))),
      h(
        'div',
        { class: 'settings-body' },
        row('settings.graphics', h('div', { class: 'seg' }, this.gfxBtns.high, this.gfxBtns.medium, this.gfxBtns.low)),
        row('settings.timeOfDay', h('div', { class: 'seg' }, this.todBtns.temple, this.todBtns.day, this.todBtns.night)),
        row('settings.fps', h('div', { class: 'seg' }, this.fpsBtns.on, this.fpsBtns.off)),
        row('settings.compass', h('div', { class: 'seg' }, this.compassBtns.on, this.compassBtns.off)),
        ...(import.meta.env.DEV ? [row('settings.avatar', h('div', { class: 'seg' }, this.avatarBtns.on, this.avatarBtns.off))] : []), // (a local run only)
        row('settings.fpsCap', h('div', { class: 'seg' }, ...this.capBtns.map(([, b]) => b))),
        row('settings.ambientVolume', slider('musicVolume')),
        row('settings.effectsVolume', slider('sfxVolume')),
        row('hud.language', lang),
        h('div', { class: 'setting-row account-row' }, h('span', { i18n: 'account.title' }), h('div', { class: 'seg' }, resendBtn, acctBtn), acctInfo),
        h('div', { class: 'setting-row bug-row' }, h('span', { i18n: 'bug.title' }), h('div', { class: 'seg' }, bugSend), bugText, bugNote),
        // Back to the start menu (in the temple only: the start page is where it goes). The page is loaded afresh, as
        // signing out does: you leave the temple, and come in again by name, robe, hall and server.
        h('div', { class: 'setting-row start-menu-row' }, h('span', { i18n: 'settings.startMenu' }), h('div', { class: 'seg' }, h('button', { class: 'seg-btn account-btn', type: 'button', i18n: 'settings.toStartMenu', onclick: () => confirmRestart() }))),
      ),
    );
    // (a phone on its side: both taller than the screen, scrolled; a dark fade at the bottom while there's more below, asked)
    scrollFade(this.settingsPanel, this.settingsPanel.querySelector<HTMLElement>('.settings-body')!);
    scrollFade(this.help, this.help.querySelector<HTMLElement>('.help-list')!);

    const top = h(
      'header',
      { class: 'topbar' },
      h('div', { class: 'brand' }, h('div', { class: 'title', i18n: 'app.title' }), this.status, this.fpsEl),
      h(
        'div',
        { class: 'row' },
        this.musicBtn,
        h('button', { class: 'icon-btn', i18nTitle: 'hud.settings', onclick: () => this.toggleSettings() }, icon('gear') as unknown as Node),
        h('button', { class: 'icon-btn', i18nTitle: 'hud.help', onclick: () => this.toggleHelp() }, icon('help') as unknown as Node),
        h('button', { class: 'icon-btn restart-btn', i18nTitle: 'hud.restart', onclick: () => confirmRestart() }, icon('refresh') as unknown as Node), // (once landed: hidden on the start page)
      ),
    );

    this.info = h('div', { class: 'info hidden' });
    this.prompt = h('button', { class: 'prompt hidden', onclick: () => cb.onPrompt() });
    // A touch counts the moment it lands, and is spent there (no click after it, so nothing counts twice): quick taps on
    // the gold "tap fast" button, left to the browser, zoomed the page or picked out its words (asked 2026-12-11).
    this.prompt.addEventListener('touchstart', (e) => { e.preventDefault(); cb.onPrompt(); }, { passive: false });
    // (an arc filling gold up to ten taps a second, the count in it rounded up, and the unit under it)
    const dial = h('div', { class: 'mm-dial' });
    dial.innerHTML = '<svg viewBox="0 0 76 42" aria-hidden="true"><path class="mm-track" d="M8 38 A30 30 0 0 1 68 38" pathLength="100"/><path class="mm-fill" d="M8 38 A30 30 0 0 1 68 38" pathLength="100"/></svg>';
    this.mashNum = h('b', { class: 'mm-num' }, '0');
    this.mashMeter = h('div', { class: 'mash-meter hidden', 'aria-hidden': 'true' }, dial, this.mashNum, h('span', { class: 'mm-unit', i18n: 'mash.rate' }));
    // Before a hall's offering table: offer fruit, offer flowers, offer water (G, H, J on a keyboard), each with how
    // much of it you carry; one you've none of is dimmed, and says where to get it when pressed.
    this.offerBar = h('div', { class: 'offer-bar hidden' }, ...([['fruit', 'offer.btnFruit', 'G'], ['flower', 'offer.btnFlowers', 'H'], ['water', 'offer.btnWater', 'J'], ['perfume', 'offer.btnPerfume', 'K']] as const).map(([kind, key, k]) => {
      const n = h('span', { class: 'offer-n' });
      const el = h('button', { class: 'offer-btn', onclick: () => cb.onOffer?.(kind) }, h('kbd', {}, k), h('span', { i18n: key }), n) as HTMLButtonElement;
      this.offerBtns.push({ el, n });
      return el;
    }));
    // seated on a hall cushion: a second button beside the gold "View the deity" one (Q), to stand up (E)
    this.standPrompt = h('button', { class: 'prompt seat-stand hidden', onclick: () => cb.onSeatAction('stand') }, h('kbd', {}, 'E'), h('span', { i18n: 'seat.stand' }));
    this.wheelOff = h('button', { class: 'prompt wheel-off hidden', onclick: () => cb.onWheelOff() }, h('kbd', {}, 'Q'), h('span', { i18n: 'prompt.gwOff' })); // (red: the way off, apart from the gold "mash E")
    this.circleHint = h('button', { class: 'prompt circle-hint hidden', onclick: () => cb.onCircle?.() }, h('kbd', {}, 'Q'), h('span', { i18n: 'prompt.circle' })); // (a small hint in the stupa court; E stays the incense's)
    onLocaleChange(() => this.centrePair()); // (the pair's words, and so their widths, change)
    addEventListener('resize', () => document.body.classList.contains('mashing') && this.placeMeter());
    this.toasts = h('div', { class: 'toasts' });

    // a line icon over its label (by mouse or touch: no number keys)
    const mk = (action: SeatAction, label: I18nKey, ico: string = action) => {
      const b = h('button', { class: 'seat-btn', onclick: () => cb.onSeatAction(action) }, icon(ico) as unknown as Node, h('span', { i18n: label }));
      this.seatBtns[action] = b;
      return b;
    };
    // Seated: a bow, prostrations, beads, chants, sutras, stand up (in the standing bar's order).
    this.seatBar = h(
      'nav',
      { class: 'seatbar hidden' },
      h('button', { class: 'seat-btn', onclick: () => cb.onBow() }, icon('bow') as unknown as Node, h('span', { i18n: 'bow.button' })),
      mk('prostrate', 'seat.prostrate'),
      mk('beads', 'seat.beads'),
      (this.chantBtns[0] = h('button', { class: 'seat-btn', onclick: () => cb.onChants() }, icon('chant') as unknown as Node, h('span', { i18n: 'hud.chants' })) as HTMLButtonElement),
      mk('sutra', 'seat.sutras'),
      mk('stand', 'seat.stand'),
    );
    this.beadBtns = h(
      'div',
      { class: 'bead-btns hidden' },
      h('button', { class: 'icon-btn big', i18nTitle: 'beads.prev', onclick: () => cb.onBeadStep(-1) }, '◀'),
      h('button', { class: 'icon-btn big', i18nTitle: 'beads.next', onclick: () => cb.onBeadStep(1) }, '▶'),
    );
    // What's carried (fruit, flowers, seeds, water, an almond, perfume): a panel of its own, opened from the hotbar
    // (they were chips standing over the corner of the view: with seeds too, more than a phone has room for).
    this.inventory = h('div', { class: 'bag-list' });
    this.bag = h('aside', { class: 'panel bag-panel hidden' },
      h('div', { class: 'panel-head' }, h('div', { class: 'panel-title', i18n: 'hud.inventory' }), close(() => this.toggleBag(false))),
      this.inventory,
    );
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.toggleBag(false); });
    // Standing: bow, prostrations, beads, chants, sutras, fast travel (the map: the same one M, the minimap and the map board open).
    // each with a line icon over its label (the label a span of its own: a locale change rewrites only that)
    const act = (name: string, key: I18nKey, onclick: () => void) => h('button', { class: 'icon-btn', onclick }, icon(name) as unknown as Node, h('span', { i18n: key })) as HTMLButtonElement;
    this.standBtns.prostrate = act('prostrate', 'seat.prostrate', () => cb.onStandAction('prostrate'));
    this.standBtns.beads = act('beads', 'seat.beads', () => cb.onStandAction('beads'));
    this.standBtns.sutra = act('sutra', 'seat.sutras', () => cb.onStandAction('sutra'));
    const quick = h(
      'div',
      { class: 'quick-actions' },
      act('bow', 'bow.button', () => cb.onBow()),
      this.standBtns.prostrate,
      this.standBtns.beads,
      (this.chantBtns[1] = act('chant', 'hud.chants', () => cb.onChants())),
      this.standBtns.sutra,
      (this.bagBtn = act('bag', 'hud.inventory', () => this.toggleBag())),
      act('cloud', 'hud.fastTravel', () => cb.onFastTravel()),
    );
    this.bagBtn.append((this.bagN = h('b', { class: 'bag-n hidden' })));

    // 功德: rank and merit. Folded to start with on a portrait phone; it stays in view (above them) while other menus are open.
    let meritOpen = !(isTouchDevice && matchMedia('(orientation: portrait)').matches);
    this.meritN = h('b', {}, '0');
    this.merit = h(
      'div',
      { class: `merit${meritOpen ? ' open' : ''}` },
      h('button', { class: 'merit-toggle', 'aria-expanded': String(meritOpen), onclick: () => {
        meritOpen = !meritOpen;
        this.merit.classList.toggle('open', meritOpen);
        this.merit.firstElementChild!.setAttribute('aria-expanded', String(meritOpen));
      } }, h('span', { i18n: 'merit.title' }), h('span', { class: 'merit-caret', 'aria-hidden': 'true' })),
      h('div', { class: 'merit-body' },
        h('div', { class: 'merit-row' }, h('span', { i18n: 'merit.rank' }), h('b', { i18n: 'merit.novice' })),
        h('div', { class: 'merit-row' }, h('span', { i18n: 'merit.merit' }), this.meritN),
      ),
    );

    this.root = h('div', { class: 'hud' }, top, this.info, this.prompt, this.mashMeter, this.standPrompt, this.offerBar, this.wheelOff, this.circleHint, this.seatBar, this.beadBtns, this.bag, quick, this.toasts, this.help, this.settingsPanel);
    parent.append(this.root, this.merit); // the drawer outside the HUD layer, so it can sit over the menus' backdrops
    this.renderMusic();
    this.renderFps();
    this.renderFpsCap();
    this.renderGraphics();
    this.renderTimeOfDay();
    this.setStatus('connecting', 0);
  }

  private toggleMusic() {
    this.cb.onMusic(!settings.musicOn);
    this.renderMusic();
  }

  renderMusic(available = true) {
    this.musicBtn.replaceChildren(icon(settings.musicOn ? 'music' : 'musicOff'));
    this.musicBtn.classList.toggle('off', !settings.musicOn);
    this.musicBtn.title = available ? t('hud.music') : t('hud.noAmbient');
  }

  /** Settings changed under us (the account's came in): show them. */
  syncSettings() {
    this.renderGraphics();
    this.renderTimeOfDay();
    this.renderFps();
    this.renderFpsCap();
    this.renderMusic();
  }

  private renderFpsCap() {
    const cap = fpsCapNow();
    for (const [v, b] of this.capBtns) b.classList.toggle('active', cap === v);
  }

  private renderFps() {
    this.fpsBtns.on.classList.toggle('active', settings.showFps);
    this.fpsBtns.off.classList.toggle('active', !settings.showFps);
    this.fpsEl.classList.toggle('hidden', !settings.showFps);
    this.compassBtns.on.classList.toggle('active', settings.showCompass);
    this.compassBtns.off.classList.toggle('active', !settings.showCompass);
    this.avatarBtns.on.classList.toggle('active', settings.showAvatar);
    this.avatarBtns.off.classList.toggle('active', !settings.showAvatar);
  }

  /** The frame-rate line (only shown when turned on). */
  /** The 梵唄 buttons (seated bar, standing row): lit while a chant is playing. */
  private chantBtns: HTMLButtonElement[] = [];
  setChantPlaying(on: boolean) {
    for (const b of this.chantBtns) b.classList.toggle('chant-on', on);
  }

  private merit!: HTMLElement;
  private meritN!: HTMLElement;
  /** The merit shown. */
  setMerit(n: number) {
    this.meritN.textContent = String(n);
  }

  /** "+n" pops up just beside the 功德 drawer, then slides into it and fades; the total there updates as it lands. */
  meritPop(n: number, total: number) {
    const r = this.merit.getBoundingClientRect();
    if (!r.width) return this.setMerit(total); // not on screen (the opening flight): just count it
    const open = this.merit.classList.contains('open');
    const edge = Math.max(0, r.right); // folded: only its tab shows at the screen's edge
    const n_ = this.meritN.getBoundingClientRect();
    const y = open ? n_.top + n_.height / 2 : r.top + 22;
    const pop = h('div', { class: 'merit-pop' }, `+${n}`);
    this.merit.after(pop);
    const x1 = open ? n_.left + n_.width / 2 : edge - 22, x0 = edge + 40 + pop.offsetWidth / 2; // a little clear of the drawer
    const at = (x: number, y: number, s: number) => `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${s})`;
    const phone = document.body.classList.contains('touch'), lift = phone ? 1 : -1, slide = phone ? 22 : 0;
    const a = pop.animate(
      [
        // (a phone: out low and to the side, a diagonal down from the drawer, asked; up, it rose into the names at the screen's top)
        { transform: at(x0 + 6, y + lift * 6, 0.5), opacity: 0 },
        { transform: at(x0 + slide, y + lift * 34, 1.15), opacity: 1, offset: 0.12 },
        { transform: at(x0 + slide * 1.4, y + lift * 44, 1), opacity: 1, offset: 0.72, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)' },
        { transform: at(x1, y, 0.6), opacity: 0 },
      ],
      { duration: 2400, fill: 'forwards' },
    );
    a.onfinish = () => {
      pop.remove();
      this.setMerit(total);
      this.merit.classList.remove('bump');
      void this.merit.offsetWidth; // restart the glow
      this.merit.classList.add('bump');
    };
  }

  /** `work`: ms of the game's own work per frame (its code and handing the scene to the GPU): near 16 is too much for 60. */
  setFps(fps: number, draws: number, pixelRatio?: number, work?: number, tail = '', why = '') {
    if (!settings.showFps) return;
    this.fpsMain.textContent = `${Math.round(fps)} fps · ${draws} draws${pixelRatio ? ` · ${pixelRatio.toFixed(2).replace(/\.?0+$/, '')}×` : ''}${work !== undefined ? ` · ${work.toFixed(1)} ms` : ''}${tail}`;
    if (LIVE) why = ''; // (on the live site the readout keeps to its figures: what a drop was put down to is for here, asked; still logged and sent in)
    if (this.fpsWhy.textContent !== why) this.fpsWhy.textContent = why; // (`tail`: the graphics chip's time and the cap in force; `why`: what a drop is put down to, see core/frameLog.ts)
  }

  renderGraphics() {
    const level = graphicsLevel();
    this.gfxBtns.high.classList.toggle('active', level === 'high');
    this.gfxBtns.medium.classList.toggle('active', level === 'medium');
    this.gfxBtns.low.classList.toggle('active', level === 'low');
  }

  private renderTimeOfDay() {
    this.todBtns.temple.classList.toggle('active', settings.timeOfDay === 'temple');
    this.todBtns.day.classList.toggle('active', settings.timeOfDay === 'day');
    this.todBtns.night.classList.toggle('active', settings.timeOfDay === 'night');
  }

  toggleHelp(v?: boolean) {
    this.help.classList.toggle('hidden', v === undefined ? undefined : !v);
    if (this.helpOpen) this.toggleSettings(false);
  }

  toggleSettings(v?: boolean) {
    this.settingsPanel.classList.toggle('hidden', v === undefined ? undefined : !v);
    if (!this.settingsPanel.classList.contains('hidden')) this.help.classList.add('hidden');
  }

  get helpOpen() {
    return !this.help.classList.contains('hidden');
  }

  get settingsOpen() {
    return !this.settingsPanel.classList.contains('hidden');
  }

  /** Which server this is (shown with the headcount); 0 = not known yet. */
  private worldNo = 0;
  setWorld(w: number) {
    this.worldNo = w;
    this.setStatus(this.lastStatus.s, this.lastStatus.n);
  }

  setStatus(s: NetStatus, n: number) {
    this.lastStatus = { s, n };
    this.status.textContent = s === 'online' ? (this.worldNo ? t('hud.onlineWorld', { w: this.worldNo, n }) : t('hud.online', { n })) : s === 'offline' ? t('hud.offline') : t('hud.connecting');
    this.status.dataset.state = s;
  }

  refreshText() {
    this.setStatus(this.lastStatus.s, this.lastStatus.n);
    this.renderMusic();
    this.renderInventory(); // (the chips' names)
  }

  setPrompt(text: string | null, busy = false, mash = false, key = 'E', label = false, gold = false) {
    const was = this.prompt.classList.contains('hidden');
    if (!text) {
      this.mashMeter.classList.add('hidden');
      document.body.classList.remove('mashing');
      return void (was || (this.prompt.classList.add('hidden'), this.centrePair())); // (E beside it re-centred alone)
    }
    this.prompt.classList.remove('hidden');
    this.prompt.classList.toggle('busy', busy && !label);
    this.prompt.classList.toggle('mash', mash); // (the great wheel's: gold)
    if (mash && !document.body.classList.contains('mashing')) this.placeMeter();
    this.mashMeter.classList.toggle('hidden', !mash);
    document.body.classList.toggle('mashing', mash); // (the button raised over its meter)
    this.prompt.classList.toggle('gold', gold); // (the deity viewer's: yellow)
    this.prompt.classList.toggle('label', label); // name-only (thangka / mural): no E key
    if (this.prompt.dataset.text === `${busy}|${label}|${key}|${text}`) return void (was && this.centrePair()); // avoid rebuilding every frame (keeps taps reliable)
    this.prompt.dataset.text = `${busy}|${label}|${key}|${text}`;
    this.prompt.replaceChildren(...(busy || label ? [] : [h('kbd', {}, key)]), h('span', {}, text));
    this.centrePair();
  }

  /** The Stand up (E) button beside the prompt: the two side by side, centred together. */
  setStandPrompt(v: boolean) {
    this.standPrompt.classList.toggle('hidden', !v);
    document.body.classList.toggle('prompt-pair', v);
    this.centrePair();
  }

  /**
   * The pair centred as one: the gap between them stood in the screen's middle, so the wider (观瞻圣像 beside 起身)
   * leant them off it, and off the live session's pill above. Each moved by half the difference of their widths.
   */
  private centrePair() {
    requestAnimationFrame(() => {
      const q = this.prompt.offsetWidth, d = document.body.classList.contains('prompt-pair') ? (q - this.standPrompt.offsetWidth) / 2 - (q ? 0 : 6) : 0; // (E alone, Q put away in a Zoom meeting: no gap)
      document.body.style.setProperty('--pair-shift', `${Math.round(d)}px`);
    });
  }

  /** The three offer buttons: what you carry of each (shown before a hall's table), or null to put them away. */
  setOffers(o: { fruit: number; flowers: number; water: number; perfume: number } | null) {
    const key = o ? `${o.fruit}|${o.flowers}|${o.water}|${o.perfume}` : '';
    if (key === this.offersShown) return; // (asked every frame: only a change touches the page)
    this.offersShown = key;
    this.offerBar.classList.toggle('hidden', !o);
    if (!o) return;
    [o.fruit, o.flowers, o.water, o.perfume].forEach((n, i) => {
      this.offerBtns[i].el.classList.toggle('none', !n);
      this.offerBtns[i].n.textContent = n > 1 ? `×${n}` : '';
    });
  }

  private wheelOffSpan: HTMLSpanElement | null = null;
  /** The great wheel's "mash" button: glowing brighter the faster you press (0 … 1). */
  private mashShown = '';
  setMash(level: number) {
    this.tickMashMeter();
    const v = level.toFixed(2);
    if (v === this.mashShown) return; // (a style write every frame makes the page restyle every frame)
    this.mashShown = v;
    this.prompt.style.setProperty('--mash', v);
  }

  /**
   * Where the meter and the buttons over it go (as it shows, and on a resize while it shows): the meter 8 px under the
   * gold button, the button where it always is unless the meter would then be in the hotbar (taller than it looks: an
   * icon over each label; two rows in a narrow window), then raised to clear it; the red way-off button over the button.
   */
  private placeMeter() {
    const b = document.body, was = b.classList.contains('mashing');
    b.classList.remove('mashing'); // (the buttons' own places, to start from)
    const px = (el: Element) => parseFloat(getComputedStyle(el).bottom) || 0;
    const bar = this.root.querySelector('.quick-actions')?.getBoundingClientRect();
    const barTop = bar && bar.height ? innerHeight - bar.top : 0;
    const p = Math.max(px(this.prompt), barTop + 8 + 52 + 8), q = Math.max(px(this.wheelOff), p + 52);
    b.style.setProperty('--mm-b', `${Math.round(p - 60)}px`);
    b.style.setProperty('--mm-p', `${Math.round(p)}px`);
    b.style.setProperty('--mm-q', `${Math.round(q)}px`);
    if (was) b.classList.add('mashing');
  }

  /**
   * The meter's count: taps a second over the last 1.5 s, from the gaps between them (so a steady five reads 5, not 4 or 6
   * as a plain count in a window would), falling away once you stop (never more than one over the time since the last),
   * rounded up. Asked every frame the button shows; the page touched only when the number changes.
   */
  private tickMashMeter() {
    const now = performance.now(), taps = this.mashTaps;
    while (taps.length && now - taps[0] > 1500) taps.shift();
    const n = taps.length, last = taps[n - 1] ?? 0;
    const rate = n === 0 ? 0 : n === 1 ? 1 : Math.min((n - 1) / Math.max(0.001, (last - taps[0]) / 1000), 1 / Math.max(0.001, (now - last) / 1000), 15);
    const shown = Math.ceil(rate - 1e-6);
    if (shown === this.mashRateShown) return;
    this.mashRateShown = shown;
    this.mashNum.textContent = String(shown);
    ((this.mashFill ??= this.mashMeter.querySelector('.mm-fill')) as SVGElement | null)?.style.setProperty('stroke-dashoffset', String(100 - 100 * Math.min(1, shown / 10)));
  }

  /** …and a bounce for each press. */
  bumpMash() {
    this.mashTaps.push(performance.now());
    // (the Web Animations API restarts it without forcing a layout, as toggling a class would)
    this.prompt.animate(
      [{ transform: 'translateX(-50%) scale(1)' }, { transform: 'translateX(-50%) scale(1.14)', offset: 0.4 }, { transform: 'translateX(-50%) scale(1)' }],
      { duration: 180, easing: 'ease-out' },
    );
  }

  /** The great prayer wheel: a button to get off (or leave the queue), Q on a keyboard. */
  setWheelOff(on: boolean, key: 'prompt.gwOff' | 'prompt.circleOff' = 'prompt.gwOff') {
    this.wheelOff.classList.toggle('hidden', !on);
    const s = (this.wheelOffSpan ??= this.wheelOff.querySelector('span'));
    if (s && s.dataset.i18n !== key) (s.dataset.i18n = key), (s.textContent = t(key));
  }

  /** The court's "Q · Circle the stupa" hint. */
  setCircleHint(on: boolean) {
    this.circleHint.classList.toggle('hidden', !on);
  }

  private infoText = '';
  setInfo(text: string | null) {
    this.info.classList.toggle('hidden', !text);
    if (text && text !== this.infoText) this.info.textContent = this.infoText = text; // (not rewritten every frame)
  }

  /** Seat bar: cushions offer beads, sutras and prostrations; benches offer beads and sutras. null hides it. */
  showSeatBar(kind: 'cushion' | 'bench' | null) {
    this.seatBar.classList.toggle('hidden', !kind);
    document.body.classList.toggle('seated', !!kind); // phones: no joystick or map button over the bar
    this.seatBtns.prostrate.classList.toggle('hidden', kind === 'bench');
    if (!kind) this.showBeadButtons(false);
  }

  showBeadButtons(v: boolean) {
    this.beadBtns.classList.toggle('hidden', !v);
  }

  /** Light up the buttons for what's in hand (beads and a sutra can be on together). */
  setSeatState(active: Focus[]) {
    for (const [k, b] of Object.entries(this.seatBtns)) b.classList.toggle('active', active.includes(k as Focus));
    for (const [k, b] of Object.entries(this.standBtns)) b.classList.toggle('active', active.includes(k as Focus));
  }

  /** What's carried: fruit, flowers (each grouped by kind) and a bowl of water. */
  private carried: { fruits: Fruit[]; flowers: Flower[]; water: number; almond: number; perfumes: Flower[]; seeds: Partial<Record<Seed, number>> } = { fruits: [], flowers: [], water: 0, almond: 0, perfumes: [], seeds: {} };
  /**
   * A menu of things to choose from (which fruit, flower or bottle to offer at a hall's table): a button each, "Offer
   * all" when asked for, a close button. `pick` gets the one pressed ('all', or null for closed). `title` null: put away.
   */
  private choice: HTMLElement | null = null;
  choose(title: string | null, items: { key: string; name: string; colour: number; n: number }[] = [], all = false, pick: (key: string | null) => void = () => {}) {
    this.choice?.remove();
    this.choice = null;
    if (title === null) return;
    const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
    this.choice = h('aside', { class: 'panel bag-panel choice-panel' },
      h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, title), h('button', { class: 'icon-btn', i18nTitle: 'common.close', onclick: () => pick(null) }, '✕')),
      h('div', { class: 'bag-list' },
        h('div', { class: 'bag-row' }, ...items.map((it) => h('button', { class: 'fruit-chip choice-chip', onclick: () => pick(it.key) }, h('span', { class: 'fruit-dot', style: `background:${hex(it.colour)}` }), `${it.name} ×${it.n}`))),
        ...(all ? [h('button', { class: 'seed-buy choice-all', onclick: () => pick('all') }, t('offer.all'))] : [])),
    );
    this.root.append(this.choice);
  }
  /** The inventory panel (the hotbar's bag): open, shut, or the other. */
  toggleBag(v?: boolean) {
    const open = v ?? this.bag.classList.contains('hidden');
    this.bag.classList.toggle('hidden', !open);
    this.bagBtn.classList.toggle('active', open);
  }
  /** The seeds held (bought at the seed hut: activities/garden.ts). */
  setSeeds(seeds: Partial<Record<Seed, number>>) {
    this.carried.seeds = seeds;
    this.renderInventory();
  }
  /** The water chip's "pour it out?" is open. */
  private askPour = false;
  private askPourTimer = 0;
  /** The water chip's "Pour out" pressed. */
  onPourWater: () => void = () => {};

  /** Fruit being carried. */
  setInventory(fruits: Fruit[]) {
    this.carried.fruits = fruits;
    this.renderInventory();
  }

  /** Flowers being carried. */
  setFlowers(flowers: Flower[]) {
    this.carried.flowers = flowers;
    this.renderInventory();
  }

  /** Bowls of water being carried (0 or 1). */
  setWater(n: number) {
    if (n === this.carried.water) return;
    this.carried.water = n;
    if (!n) this.askPour = false;
    this.renderInventory();
  }

  /** An almond in the hand (0 or 1: for the perfume hut), and bottles of perfume carried. */
  setPerfume(almond: number, perfumes: Flower[]) {
    this.carried.almond = almond;
    this.carried.perfumes = perfumes;
    this.renderInventory();
  }
  /** "Discard" pressed on something in the inventory, and confirmed: one of it goes (the game tells the server). */
  onDiscard: (what: 'fruit' | 'flower' | 'almond' | 'perfume' | 'seed', kind?: string) => void = () => {};
  /** The inventory item whose "Discard this?" is open (`<what>:<kind>`). */
  private askDrop: string | null = null;
  private askDropTimer = 0;

  private renderInventory() {
    const { fruits, flowers, water, almond, perfumes, seeds } = this.carried;
    const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
    const btn = 'font:inherit;font-size:13px;color:inherit;cursor:pointer;';
    // Each thing carried is a button: press it and it asks "Discard …?" (Discard / Keep; left unanswered, put away).
    const chip = (name: string, colour: number, n: number, what: 'fruit' | 'flower' | 'almond' | 'perfume' | 'seed', kind?: string) => {
      const key = `${what}:${kind ?? ''}`, dot = h('span', { class: 'fruit-dot', style: `background:${hex(colour)}` });
      const shut = () => ((this.askDrop = null), this.renderInventory());
      if (this.askDrop === key) return h('span', { class: 'fruit-chip', style: 'flex-wrap:wrap;row-gap:4px;border-radius:14px' }, dot, t('bag.discardAsk', { item: name }),
        h('button', { class: 'fruit-chip', style: `${btn}padding:2px 10px`, onclick: () => (shut(), this.onDiscard(what, kind)) }, t('bag.discard')),
        h('button', { class: 'fruit-chip', style: `${btn}padding:2px 10px`, onclick: shut }, t('water.keep')));
      return h('button', { class: 'fruit-chip', style: btn, title: t('bag.discardAsk', { item: name }), onclick: () => {
        this.askDrop = key;
        this.renderInventory();
        clearTimeout(this.askDropTimer);
        this.askDropTimer = window.setTimeout(() => this.askDrop === key && shut(), 6000);
      } }, dot, `${name} ×${n}`);
    };
    const group = <K extends string>(list: K[]) => {
      const counts = new Map<K, number>();
      for (const k of list) counts.set(k, (counts.get(k) ?? 0) + 1);
      return [...counts];
    };
    const held = (Object.entries(seeds) as [Seed, number][]).filter(([, n]) => n > 0);
    const seedChip = (sd: Seed, n: number) => (sd === 'almond' ? chip(t('fruit.almond'), 0x9aa56f, n, 'seed', sd) : isTreeSeed(sd) ? chip(t(FRUIT_TYPES[sd].nameKey as I18nKey), FRUIT_TYPES[sd].color, n, 'seed', sd) : chip(t(`flower.${sd}` as I18nKey), flowerColour(sd), n, 'seed', sd));
    const sections: [I18nKey, HTMLElement[]][] = [
      ['bag.fruit', group(fruits).map(([f, n]) => chip(t(FRUIT_TYPES[f].nameKey as I18nKey), FRUIT_TYPES[f].color, n, 'fruit', f))],
      ['bag.flowers', group(flowers).map(([f, n]) => chip(t(`flower.${f}` as I18nKey), flowerColour(f), n, 'flower', f))],
      ['bag.seeds', held.map(([sd, n]) => seedChip(sd, n))],
      // (a bottle is its flower's: named for it, and its colour)
      ['perfume.chip', group(perfumes).map(([f, n]) => chip(t('perfume.named', { flower: t(`flower.${f}` as I18nKey) }), flowerColour(f), n, 'perfume', f))],
    ];
    const chips: HTMLElement[] = [];
    if (almond) chips.push(chip(t('almond.chip'), 0x9aa56f, almond, 'almond'));
    if (water) {
      // the bowl of water: press it to pour the water out (asked first)
      const btn = 'font:inherit;font-size:13px;color:inherit;cursor:pointer;';
      const dot = h('span', { class: 'fruit-dot', style: 'background:#6fb8d8;box-shadow:0 0 0 2px #d4af37' });
      chips.push(this.askPour
        ? h('span', { class: 'fruit-chip', style: 'flex-wrap:wrap;row-gap:4px;border-radius:14px' }, dot, t('water.pourAsk'), // (wraps under the question on a narrow phone)
          h('button', { class: 'fruit-chip', style: `${btn}padding:2px 10px`, onclick: () => ((this.askPour = false), this.renderInventory(), this.onPourWater()) }, t('water.pour')),
          h('button', { class: 'fruit-chip', style: `${btn}padding:2px 10px`, onclick: () => ((this.askPour = false), this.renderInventory()) }, t('water.keep')))
        : h('button', { class: 'fruit-chip', style: btn, title: t('water.pourAsk'), onclick: () => {
          this.askPour = true;
          this.renderInventory();
          clearTimeout(this.askPourTimer);
          this.askPourTimer = window.setTimeout(() => this.askPour && ((this.askPour = false), this.renderInventory()), 6000); // (left unanswered: put away)
        } }, dot, water > 1 ? `${t('water.chip')} ×${water}` : t('water.chip')));
    }
    sections.push(['bag.other', chips]);
    const rows = sections.filter(([, list]) => list.length).flatMap(([title, list]) => [h('div', { class: 'bag-group', i18n: title }), h('div', { class: 'bag-row' }, ...list)]);
    this.inventory.replaceChildren(...(rows.length ? rows : [h('div', { class: 'bag-empty', i18n: 'bag.empty' })]));
    // on the hotbar's button: how many things are in the hands (seeds wait in the bag: not counted)
    const n = fruits.length + flowers.length + water + almond + perfumes.length;
    this.bagN.textContent = String(n);
    this.bagN.classList.toggle('hidden', n === 0);
  }

  /** The banner up top announcing an update (counting down to it), or null to take it down. */
  private notice: { el: HTMLElement; text: HTMLElement; at: number; timer: number } | null = null;
  get noticeOpen() {
    return !!this.notice;
  }
  setUpdateNotice(inMs: number | null) {
    if (this.notice) clearInterval(this.notice.timer), this.notice.el.remove(), (this.notice = null);
    if (inMs === null || inMs <= 0) return;
    const text = h('span', { class: 'notice-text' });
    const close = h('button', { class: 'notice-close', 'aria-label': t('notice.close'), title: t('notice.close'), onclick: () => this.setUpdateNotice(null) }, '×');
    const el = h('div', { class: 'notice-banner', role: 'status' }, text, close);
    document.body.appendChild(el);
    const at = Date.now() + inMs;
    const tick = () => {
      const left = Math.max(0, Math.ceil((at - Date.now()) / 1000));
      text.textContent = left ? t('notice.update', { t: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` }) : t('notice.updating');
    };
    tick();
    this.notice = { el, text, at, timer: window.setInterval(tick, 1000) };
  }

  /**
   * The temple has been updated under this tab: a banner counting down, then a reload (at once if the tab is hidden;
   * never while a wish is being written, so nothing typed is lost). "Reload now" skips the wait.
   */
  private reloading = false;
  /** Run just before the update's reload (the game keeps where you stand, to put you back there). */
  beforeReload: () => void = () => {};
  /** Where things stand, sent with a bug report (which server, where you are): game.ts fills it in. */
  bugContext: () => Record<string, string | number> = () => ({});
  /** Send a bug report (Settings' box, or one the game files itself), with the build, phone, language and place. */
  sendBug(text: string): Promise<boolean> {
    let place: Record<string, string | number> = {};
    try { place = this.bugContext(); } catch { /* (the game half-broken: the report still goes) */ }
    const ctx = { build: typeof __BUILD__ === 'string' ? __BUILD__ : 'dev', lang: getLocale(), screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`, ua: navigator.userAgent, ...place };
    return fetch('/api/bug', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, ctx }), keepalive: true })
      .then((r) => r.ok, () => false);
  }
  /** A problem the game ran into by itself (an error, the graphics lost): sent in like a report, at most 3 a visit. */
  reportProblem(text: string) {
    if (++this.problemsSent > 3) return;
    void this.sendBug(text.slice(0, 1000));
  }
  private problemsSent = 0;
  reloadForUpdate() {
    if (this.reloading) return;
    this.reloading = true;
    const reload = () => {
      zoomReloadReason('an update, the page reloaded');
      this.beforeReload();
      leavingOnPurpose();
      location.reload();
    };
    const text = h('span', { class: 'notice-text' });
    const now = h('button', { class: 'notice-reload', onclick: reload }, t('notice.reloadNow'));
    document.body.appendChild(h('div', { class: 'notice-banner', role: 'status' }, text, now));
    let left = 20;
    const writing = () => !!document.querySelector('.wish-overlay:not(.hidden)');
    // (in a meeting: not thrown out of it by an update; reloaded once it's left, or by the button. Zoom's sound goes on in
    // a page in the background too: not then either)
    const meeting = () => !!document.querySelector('.meet:not(.hidden)');
    const tick = () => {
      if (document.hidden && !writing() && !meeting()) return reload();
      text.textContent = meeting() ? t('notice.reloadAfterMeeting') : t('notice.reload', { s: String(Math.max(0, left)) });
      if (left-- <= 0 && !writing() && !meeting()) reload();
    };
    tick();
    setInterval(tick, 1000);
  }

  /** The last toast of each `key` (see toast), and when it went up. */
  private keyedToasts = new Map<string, { el: HTMLElement; at: number }>();
  /**
   * A word to the player, for a few seconds. `key`: toasts of one key that come within a second of each other are one
   * message, a line each (a fruit picked off someone's tree: what you picked, and the merit its planter will receive).
   */
  toast(msg: string, ms = 2800, warn = false, key?: string) {
    const last = key ? this.keyedToasts.get(key) : undefined;
    if (last && performance.now() - last.at < 1000 && last.el.isConnected && !last.el.classList.contains('out')) {
      last.el.append(h('br'), msg);
      return;
    }
    // (every one stays half as long again as it was asked to, and none under five seconds: they went before they were read)
    ms = Math.max(5000, Math.round(ms * 1.5));
    const el = h('div', { class: warn ? 'toast warn' : 'toast' }, msg); // (`warn`: in red: a warning from the temple's keepers)
    if (key) this.keyedToasts.set(key, { el, at: performance.now() });
    this.toasts.append(el);
    setTimeout(() => el.classList.add('out'), ms);
    setTimeout(() => el.remove(), ms + 600);
  }
}
