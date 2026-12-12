import * as THREE from 'three';
import { DEITIES, SIDE_STATUES, type DeityId } from '../config/deities';
import { HALLS, hallHalf } from '../config/layout';
import type { Seat } from '../core/context';
import { clamp, damp, dampAngle } from '../core/math';
import { LOCALES, getLocale, onLocaleChange, t } from '../i18n';
import { Avatar } from '../player/avatar';
import { CultivationLight } from './cultivationLight';
import { h } from '../ui/dom';
import { STAR_ABOVE, VoidWorld, lotusUnder, preloadLotusSeat } from './voidWorld';

/** The orbit's limits: round the front of the statue only, never behind the altar, down to the floor or up to the roof. */
const AZ_MAX = 1.05, EL_MIN = 0.02, EL_MAX = 0.3, R_MIN = 2.6, R_MAX = 5.2;
/** The long descriptions (25 deities × 3 paragraphs), a file a language, fetched the first time a panel opens. */
type Texts = Record<string, string[]>;
const TEXTS: Record<string, () => Promise<Texts>> = {
  'zh-Hant': () => import('../i18n/deityText/zh-Hant').then((m) => m.default),
  'zh-Hans': () => import('../i18n/deityText/zh-Hans').then((m) => m.default),
  ja: () => import('../i18n/deityText/ja').then((m) => m.default),
  ko: () => import('../i18n/deityText/ko').then((m) => m.default),
  vi: () => import('../i18n/deityText/vi').then((m) => m.default),
  th: () => import('../i18n/deityText/th').then((m) => m.default),
  en: () => import('../i18n/deityText/en').then((m) => m.default),
};
const loadTexts = (lang: string) => (TEXTS[lang] ?? TEXTS.en)().catch(() => TEXTS.en());

/** The cultivation: you kneel before the deity, the line from your brow up to its brow climbing 30° (the distance is whatever that takes, 2 to 4.5 m). */
const RISE = Math.PI / 6, REACH_MIN = 2, REACH_MAX = 4.5, CLEAR = 3.0; // (CLEAR: the altars' own come 3.1 to 3.8 m from their fronts: unchanged)
/** Where the brow sits on a statue (fractions of its height, and how far forward of its middle), and on the kneeling figure (m). */
const BROW_Y = 0.86, BROW_FWD = 0.1;
/** A statue's height above the altar and the plinth under it (hall.ts, statue.ts): a fifth larger than listed on a 0.43 m
 * plinth, or one with its own throne (時輪金剛) as listed, on none. */
const frameOf = (id: DeityId) => (DEITIES[id].base !== undefined ? { hgt: DEITIES[id].height, plinth: 0 } : { hgt: DEITIES[id].height * 1.2, plinth: 0.43 });
/** Seconds of the opening (dark → figure → pan → light); the way out runs it backwards a little faster. */
const CULT_T = 5.4, EXIT_T = 3.2;
/** A hall's statues in the viewer's order: the altar's left to right as you face them, with one by the left wall before
 * them and one by the right wall after (SIDE_STATUES: 東密殿's Kūkai, asked: "pan to kukai too"). */
const statuesOf = (hallId: string): DeityId[] => {
  const side = (s: 1 | -1) => SIDE_STATUES.filter((x) => x.hall === hallId && x.side === s).map((x) => x.id);
  return [...side(-1), ...(HALLS.find((x) => x.id === hallId)?.deities ?? []), ...side(1)];
};
const ease = (x: number) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };

const _p = new THREE.Vector3(), _from = new THREE.Vector3(), _to = new THREE.Vector3(), _side = new THREE.Vector3();

/**
 * Seated on a hall's cushion, E pans the camera in to the deities on the altar: it starts on the centre one; drag to
 * orbit it (wheel / pinch to come nearer or go further), the arrows (or ← → / A D) move to the next one along the altar.
 * E, Esc or the ✕ go back to the seat. Nothing here touches the seat itself: standing up is still the seat bar's button
 * and Esc from the seat.
 */
export class DeityViewer {
  active = false;
  private seat: Seat | null = null;
  private ids: DeityId[] = [];
  private index = 0;
  /** 0 → 1 as the camera pans in (and back to 0 on the way out). */
  private k = 0;
  private az = 0; // (round the statue from the front, in the hall's frame)
  private el = 0.1;
  private r = 4.2;
  private tAz = 0; private tEl = 0.1; private tR = 4.2;
  private look = new THREE.Vector3();
  private base = new THREE.Vector3(); // (the statue's foot)
  private haveLook = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private shown = '';
  private root: HTMLElement;
  /** The < > either side of the name in the viewer's card. */
  private cardPrev: HTMLButtonElement;
  private cardNext: HTMLButtonElement;
  private nameEl: HTMLElement;
  private dots: HTMLElement;
  private touch = false;
  private descPanel: HTMLElement;
  private descTitle: HTMLElement;
  private descSub: HTMLElement;
  private descBody: HTMLElement;
  private exitBtn: HTMLButtonElement;
  /** How to cultivate: shown once the void has come in, each time (Begin, Enter or Space puts it away). */
  private guide: HTMLElement;
  private guideShown = false;
  /** The cultivation's bottom bar: Chants (scoped to this deity's folder) and the way out. */
  private cultBar: HTMLElement;
  /** Opens or shuts the chants list (game.ts sets it). */
  onChants: (() => void) | null = null;
  /** Cultivation fully ended (game.ts: shut the chant list if it was open). */
  onLeaveCult: (() => void) | null = null;
  /** The prayer beads, from the cultivation's bottom bar (game.ts: the seat's own, so the count carries on); `toggle` says whether they're out now. */
  beads: { toggle: () => boolean; step: (d: 1 | -1) => void; label: () => string } | null = null;
  private beadsOn = false;
  private beadBar: HTMLElement;
  private beadText: HTMLElement;
  private beadLabel = '';
  private mainBtn: HTMLButtonElement;
  private descOpen = false;
  /** The cultivation: 'in' the opening (dark, the figure, the pan, the light), 'run' looping, 'back' the same undone. */
  private cult: 'off' | 'in' | 'run' | 'back' = 'off';
  private cp = 0; // (seconds into the opening: everything below is a function of it, so the way out is the way in reversed)
  private pan = 0;
  /** Cultivating, once the camera has come round to the side: your own turn of it round the picture (drag), up or down, and nearer or further (wheel, pinch); and where it's heading. */
  private cAz = 0; private cEl = 0; private cZ = 1; private tcAz = 0; private tcEl = 0; private tcZ = 1;
  private get orbiting() { return (this.cult === 'in' || this.cult === 'run') && this.pan >= 0.999; }
  private ep = 0; // (seconds into the way out)
  private figA = 0; private beamA = 0;
  private from = { dark: 0, fig: 0, beam: 0, pan: 0 };
  private fig: Avatar | null = null;
  /** The kneeling figure's own copies of its materials (its glow set on them, never on yours or a shared one's). */
  private figMats: THREE.Material[] = [];
  private light: CultivationLight | null = null;
  /** The void the cultivation happens in: its own scene (game.ts draws it over, then instead of, the world). */
  private void: VoidWorld | null = null;
  private voidK = 0;
  /** The side view: the middle of the picture, the way the camera stands off from it, and what it must hold. */
  private focus = new THREE.Vector3();
  private sideDir = new THREE.Vector3();
  private halfW = 3; private halfH = 2.5;
  /** How far the camera can stand off from `focus` before it meets the hall's wall, and the lens it started with (widened to fit when the wall is near). */
  private room = 12;
  private fov0 = 0;
  private zhNames: Record<string, string> | null = null;
  get cultivating() { return this.cult !== 'off'; }
  /** The altar deity currently in view (null when the viewer is shut). */
  get focusedDeity(): DeityId | null {
    return this.active ? this.ids[this.index] ?? null : null;
  }
  /** The void scene to draw over the world (null when the cultivation isn't under way), and whether it covers the world entirely. */
  get voidScene() { return this.void && this.voidK > 0.001 ? this.void.scene : null; }
  get worldHidden() { return this.voidK >= 0.999; }

  constructor(private scene: THREE.Scene, uiEl: HTMLElement, dom: HTMLElement, private onClose: (seat: Seat) => void, private avatar: Avatar) {
    this.descTitle = h('div', { class: 'dv-desc-title' });
    this.descSub = h('div', { class: 'dv-desc-sub' });
    this.descBody = h('div', { class: 'dv-desc-body' });
    this.descPanel = h('div', { class: 'dv-desc hidden' },
      h('button', { class: 'dv-desc-close', i18nTitle: 'deity.view.close', onclick: () => this.showDesc(false) }, '✕'),
      h('div', { class: 'dv-desc-head' }, this.descTitle, this.descSub, h('div', { class: 'dv-orn' }, h('span', {}, '❖'))),
      this.descBody);
    this.exitBtn = h('button', { class: 'dv-exit', i18n: 'deity.view.exitCult', onclick: () => this.exitCult() });
    this.cultBar = h('div', { class: 'dv-cultbar hidden' },
      h('button', { class: 'dv-exit dv-how', i18n: 'deity.cult.howTitle', onclick: () => this.showGuide(!this.guideOpen) }),
      h('button', { class: 'dv-exit', i18n: 'deity.cult.descBtn', onclick: () => this.showDesc(!this.descOpen) }),
      h('button', { class: 'dv-exit', i18n: 'seat.beads', onclick: () => this.toggleBeads() }),
      h('button', { class: 'dv-exit dv-chants', i18n: 'hud.chants', onclick: () => this.onChants?.() }), this.exitBtn);
    this.beadText = h('div', { class: 'dv-beadcount' });
    this.beadBar = h('div', { class: 'dv-beadbar hidden' },
      h('button', { class: 'icon-btn big', i18nTitle: 'beads.prev', onclick: () => this.beads?.step(-1) }, '◀'), this.beadText,
      h('button', { class: 'icon-btn big', i18nTitle: 'beads.next', onclick: () => this.beads?.step(1) }, '▶'));
    this.guide = h('div', { class: 'dv-guide hidden' },
      h('div', { class: 'dv-guide-title', i18n: 'deity.cult.howTitle' }),
      h('ol', { class: 'dv-guide-steps' }, h('li', { i18n: 'deity.cult.step1' }), h('li', { i18n: 'deity.cult.step2' }), h('li', { i18n: 'deity.cult.step3' })),
      h('button', { class: 'dv-btn dv-main dv-guide-ok', i18n: 'deity.cult.begin', onclick: () => this.showGuide(false) }));
    this.cardPrev = h('button', { class: 'dv-cnav', i18nTitle: 'deity.view.prev', onclick: () => this.nav(-1) }, '<') as HTMLButtonElement;
    this.cardNext = h('button', { class: 'dv-cnav', i18nTitle: 'deity.view.next', onclick: () => this.nav(1) }, '>') as HTMLButtonElement;
    this.nameEl = h('div', { class: 'dv-name' });
    this.dots = h('div', { class: 'dv-dots' });
    this.root = h('div', { class: 'deity-viewer hidden' },
      h('button', { class: 'icon-btn dv-close', i18nTitle: 'deity.view.close', onclick: () => this.close() }, '✕'),
      h('div', { class: 'dv-card' }, h('div', { class: 'dv-namerow' }, this.cardPrev, this.nameEl, this.cardNext), this.dots,
        h('div', { class: 'dv-actions' },
          h('button', { class: 'dv-btn', onclick: () => this.showDesc(true) }, h('kbd', {}, 'R'), h('span', { i18n: 'deity.view.desc' })),
          (this.mainBtn = h('button', { class: 'dv-btn dv-main', onclick: () => this.enterCult() }, h('kbd', {}, 'Q'), h('span', { i18n: 'deity.view.cultivate' })) as HTMLButtonElement)),
        h('button', { class: 'dv-btn dv-back', onclick: () => this.back() }, h('kbd', {}, 'E'), h('span', { i18n: 'deity.view.close' }))),
      this.descPanel, this.guide, this.cultBar, this.beadBar);
    uiEl.append(this.root);
    onLocaleChange(() => ((this.shown = ''), this.render()));

    dom.addEventListener('pointerdown', (e) => {
      if (!this.active || (this.cult !== 'off' && !this.orbiting)) return;
      if (e.isPrimary) this.pointers.clear(); // (the first finger down: forget any whose lift never came)
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.pinch = this.spread();
    });
    dom.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!this.active || !p || (this.cult !== 'off' && !this.orbiting)) return;
      const orb = this.cult !== 'off';
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size >= 2) {
        const d = this.spread();
        if (this.pinch > 0 && d > 0) {
          if (orb) this.tcZ = clamp(this.tcZ * (this.pinch / d), 0.6, 1.6);
          else this.tR = clamp(this.tR * (this.pinch / d), R_MIN, R_MAX);
        }
        this.pinch = d;
        return;
      }
      if (orb) {
        this.tcAz -= dx * 0.006; // (all the way round, if you like)
        this.tcEl = clamp(this.tcEl + dy * 0.004, -0.35, 0.9);
        return;
      }
      this.tAz = clamp(this.tAz - dx * 0.006, -AZ_MAX, AZ_MAX);
      this.tEl = clamp(this.tEl + dy * 0.004, EL_MIN, EL_MAX);
    });
    const end = (e: PointerEvent) => (this.pointers.delete(e.pointerId), (this.pinch = 0));
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
    dom.addEventListener('lostpointercapture', end);
    dom.addEventListener('wheel', (e) => {
      if (!this.active) return;
      const f = e.deltaY > 0 ? 1.1 : 0.91;
      if (this.orbiting) this.tcZ = clamp(this.tcZ * f, 0.6, 1.6);
      else if (this.cult === 'off') this.tR = clamp(this.tR * f, R_MIN, R_MAX);
    }, { passive: true });
  }

  /** What E or Esc does in the menu: the description panel if it's open, else the viewer. */
  private back() {
    if (this.cult !== 'off') return;
    if (this.descOpen) this.showDesc(false);
    else this.close();
  }

  private spread() {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  /** A hall cushion with deities before it can view them. */
  canView(seat: Seat | null) {
    if (!seat || seat.kind !== 'cushion' || !seat.hallId) return false;
    return (HALLS.find((x) => x.id === seat.hallId)?.deities.length ?? 0) > 0;
  }

  /** Sat down or stood up (kept for seatSession: nothing to show outside the viewer now). */
  setSeat(_seat: Seat | null) {}

  /** A < > press in the viewer's card: the next deity along. */
  private nav(d: number) {
    if (this.cult !== 'off') return;
    if (this.active) return this.step(d);
  }

  /** Pan in to the centre deity. False (and nothing changes) if this seat has none to show. */
  open(seat: Seat) {
    if (this.active || !this.canView(seat)) return false;
    preloadLotusSeat(); // (the void's lotus throne, ready before a cultivation begins)
    this.ids = statuesOf(seat.hallId!);
    this.seat = seat;
    this.index = Math.floor((this.ids.length - 1) / 2);
    this.touch = document.body.classList.contains('touch');
    this.active = true;
    this.haveLook = false;
    this.az = this.tAz = 0;
    this.el = this.tEl = 0.1;
    this.focusStatue();
    this.r = this.tR;
    this.yawNow = this.front;
    this.root.classList.remove('hidden');
    document.body.classList.add('deity-view');
    this.render();
    return true;
  }

  close() {
    if (!this.active || this.cult !== 'off') return;
    this.showDesc(false);
    this.active = false;
    this.pointers.clear();
    this.root.classList.add('hidden');
    document.body.classList.remove('deity-view');
    if (this.seat) this.onClose(this.seat);
  }

  /** The seat went (stood up, a reconnect): leave at once. */
  abort() {
    this.endCult();
    this.showDesc(false);
    if (!this.active) return;
    this.active = false;
    this.k = 0;
    this.seat = null;
    this.root.classList.add('hidden');
    document.body.classList.remove('deity-view');
  }

  private step(d: number) {
    const i = this.index + d;
    if (i < 0 || i >= this.ids.length) return;
    this.index = i;
    this.tAz = this.tEl = 0;
    this.tEl = 0.1;
    this.focusStatue();
    this.render();
    if (this.descOpen) this.showDesc(true);
  }

  /** Where this statue stands (the one nearest the seat, if two halls hold the same deity) and how far back to stand. */
  private focusStatue() {
    const id = this.ids[this.index], seat = this.seat!;
    let best: THREE.Object3D | null = null, bd = Infinity;
    this.scene.traverse((o) => {
      if (o.name !== `statue-${id}`) return;
      o.getWorldPosition(_p);
      const d = (_p.x - seat.x) ** 2 + (_p.z - seat.z) ** 2;
      if (d < bd) [best, bd] = [o, d];
    });
    this.statue = best;
    // (the way it faces: the altar's toward the cushions, as you sit; one by a side wall (SIDE_STATUES) into the hall, its own)
    this.front = seat.yaw;
    if (best && !HALLS.find((x) => x.id === seat.hallId)?.deities.includes(id)) { (best as THREE.Object3D).getWorldDirection(_p); this.front = Math.atan2(_p.x, _p.z); }
    const { hgt, plinth } = frameOf(id);
    if (best) (best as THREE.Object3D).getWorldPosition(this.base);
    else this.base.set(seat.x - Math.sin(seat.yaw) * 6, seat.y, seat.z - Math.cos(seat.yaw) * 6);
    // (a tenth of its height below its middle: the name card covers the screen's foot, and aimed at its middle it sat low: asked)
    _to.set(this.base.x, this.base.y + plinth + hgt * 0.4, this.base.z);
    if (!this.haveLook) this.look.copy(_to);
    this.lookGoal.copy(_to);
    this.haveLook = true;
    this.tR = clamp(hgt * 1.25, 3.6, 4.8);
  }
  private lookGoal = new THREE.Vector3();
  private statue: THREE.Object3D | null = null;
  /** The way the statue in view faces (a yaw, as the seat's): the orbit and the cultivation's figure are set round it. */
  private front = 0;
  /** ... and the way the camera's orbit faces now, turning to it as smoothly as the look moves: it turned at once, and
   * on to Kūkai by the side wall the camera was thrown round the altar's statue before it slid over ("doesn't pan well"). */
  private yawNow = 0;

  private render() {
    if (!this.active) return;
    const id = this.ids[this.index], n = this.ids.length;
    const key = `${id}|${this.index}|${this.touch}`;
    if (key === this.shown) return;
    this.shown = key;
    this.nameEl.textContent = t(DEITIES[id].nameKey as never);
    this.dots.replaceChildren(...this.ids.map((_, i) => h('span', { class: i === this.index ? 'on' : '' })));
    this.dots.classList.toggle('hidden', n < 2);
    this.cardPrev.disabled = this.index === 0;
    this.cardNext.disabled = this.index === n - 1;
  }

  /** Keys while seated; true if used. */
  handleKey(e: KeyboardEvent) {
    if (!this.active) return false;
    // (Q opens the view from the cushion: seatSession, before this)
    if (this.cult !== 'off') { // cultivating: Q or Esc closes the description if it's open, else leaves; ← → the beads
      if (this.guideOpen && (e.code === 'Enter' || e.code === 'Space')) return !e.repeat && this.showGuide(false), true;
      if (this.descOpen && (e.code === 'KeyQ' || e.code === 'Escape')) return !e.repeat && this.showDesc(false), true;
      if (this.beadsOn && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) return this.beads?.step(e.code === 'ArrowRight' ? 1 : -1), true;
      return (e.code === 'KeyQ' || e.code === 'Escape') && !e.repeat && this.exitCult(), true;
    }
    // The menu (its buttons show these keys): R the description, Q into cultivation, E (or Esc) back a step: the
    // description shut if it's open, else back to the cushion (and E again stands you up)
    if (e.code === 'KeyR') return !e.repeat && this.showDesc(!this.descOpen), true;
    if (e.code === 'KeyQ') return !e.repeat && this.enterCult(), true;
    if (e.code === 'KeyE' || e.code === 'Escape') return !e.repeat && this.back(), true;
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') return !e.repeat && this.step(-1), true;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') return !e.repeat && this.step(1), true;
    return false;
  }

  /** After the camera rig has placed the camera: blend to the statue's view (and back, on leaving); cultivating, on round to the side. */
  applyCamera(camera: THREE.PerspectiveCamera, dt: number) {
    this.tickCult(dt);
    if (this.active && this.cult === 'off') this.mainBtn.disabled = !this.statue?.userData.brow; // (until the model has arrived and its brow is measured: statue.ts)
    if (this.beadsOn && this.beads) { const l = this.beads.label(); if (l !== this.beadLabel) this.beadText.textContent = this.beadLabel = l; }
    const goal = this.active ? 1 : 0;
    if (this.k === goal && !this.active) return;
    this.k = clamp(this.k + (goal ? dt : -dt) / 1.1, 0, 1);
    this.az = damp(this.az, this.tAz, 9, dt);
    this.el = damp(this.el, this.tEl, 9, dt);
    this.r = damp(this.r, this.tR, 7, dt);
    this.cAz = damp(this.cAz, this.tcAz, 9, dt);
    this.cEl = damp(this.cEl, this.tcEl, 9, dt);
    this.cZ = damp(this.cZ, this.tcZ, 7, dt);
    this.look.x = damp(this.look.x, this.lookGoal.x, 4, dt);
    this.look.y = damp(this.look.y, this.lookGoal.y, 4, dt);
    this.look.z = damp(this.look.z, this.lookGoal.z, 4, dt);
    this.yawNow = dampAngle(this.yawNow, this.front, 4, dt);
    if (this.k <= 0) return;
    const yaw = this.seat ? this.yawNow : 0, a = yaw + this.az, ce = Math.cos(this.el);
    _from.set(this.look.x + Math.sin(a) * ce * this.r, this.look.y + Math.sin(this.el) * this.r, this.look.z + Math.cos(a) * ce * this.r);
    const e = this.k * this.k * (3 - 2 * this.k);
    camera.position.lerp(_from, e);
    _to.set(this.seat ? this.seat.x : 0, (this.seat?.y ?? 0) + 1, this.seat ? this.seat.z : 0).lerp(this.look, e);
    if (this.pan > 0) {
      // (on round to the side view between you: the picture's middle, stood off far enough to hold the deity and you; the
      // wall of the hall stops it, and then the lens widens instead)
      if (!this.fov0) this.fov0 = camera.fov;
      const tv0 = Math.tan((this.fov0 * Math.PI) / 360), th0 = tv0 * camera.aspect;
      const want = Math.max(this.halfW / th0, this.halfH / tv0) * 1.08, dist = Math.min(want, this.room);
      const tv = Math.max(this.halfW / (dist * camera.aspect), this.halfH / dist) * 1.08;
      const fov = want > dist ? Math.min(80, (2 * Math.atan(tv) * 180) / Math.PI) : this.fov0;
      camera.fov = this.fov0 + (fov - this.fov0) * this.pan;
      camera.updateProjectionMatrix();
      const sway = 0.03 * Math.sin(performance.now() / 4200) * this.pan;
      _side.copy(this.sideDir).multiplyScalar(dist).add(this.focus);
      _side.x += sway * dist * this.sideDir.z; _side.z -= sway * dist * this.sideDir.x;
      _side.y += dist * 0.08; // (a little above, to look over the offering table)
      if (this.cAz || this.cEl || this.cZ !== 1) { // (turned round the picture's middle by your drag: and on the way out, back round from there)
        const vx = _side.x - this.focus.x, vy = _side.y - this.focus.y, vz = _side.z - this.focus.z, hr = Math.hypot(vx, vz);
        const a = Math.atan2(vx, vz) + this.cAz, el = clamp(Math.atan2(vy, hr) + this.cEl, -0.3, 1.05), R = Math.hypot(hr, vy) * this.cZ;
        _side.set(this.focus.x + Math.sin(a) * Math.cos(el) * R, this.focus.y + Math.sin(el) * R, this.focus.z + Math.cos(a) * Math.cos(el) * R);
      }
      // (round the picture's middle on an arc, not straight across: the way in and the way out both swing)
      const cx = this.look.x + (this.focus.x - this.look.x) * this.pan, cz = this.look.z + (this.focus.z - this.look.z) * this.pan;
      const a0 = Math.atan2(camera.position.x - cx, camera.position.z - cz), a1 = Math.atan2(_side.x - cx, _side.z - cz);
      const r0 = Math.hypot(camera.position.x - cx, camera.position.z - cz), r1 = Math.hypot(_side.x - cx, _side.z - cz);
      let da = a1 - a0;
      da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI;
      const aa = a0 + da * this.pan, rr = r0 + (r1 - r0) * this.pan;
      camera.position.set(cx + Math.sin(aa) * rr, camera.position.y + (_side.y - camera.position.y) * this.pan, cz + Math.cos(aa) * rr);
      _to.lerp(this.focus, this.pan);
    } else if (this.fov0) {
      camera.fov = this.fov0;
      camera.updateProjectionMatrix();
      this.fov0 = 0;
    }
    camera.lookAt(_to);
  }

  // ---- the beads (cultivating) ----

  private toggleBeads(on = !this.beadsOn) {
    if (on === this.beadsOn || !this.beads) return;
    this.beadsOn = this.beads.toggle();
    this.beadBar.classList.toggle('hidden', !this.beadsOn);
    this.beadLabel = '';
  }

  // ---- the description panel ----

  private async showDesc(on: boolean) {
    this.descOpen = on && this.active;
    this.descPanel.classList.toggle('hidden', !this.descOpen);
    if (!this.descOpen) return;
    this.showGuide(false); // (one card at a time)
    const id = this.ids[this.index], lang = getLocale();
    this.descTitle.textContent = t(DEITIES[id].nameKey as never);
    this.descSub.textContent = '';
    this.descBody.replaceChildren(h('p', { class: 'dv-loading', i18n: 'deity.view.loading' }));
    // (the Chinese name under the title, in the languages that don't write it already)
    if (!/^zh/.test(lang)) (this.zhNames ? Promise.resolve(this.zhNames) : LOCALES['zh-Hant'].load().then((d) => (this.zhNames = d as Record<string, string>))).then((d) => { if (this.ids[this.index] === id) this.descSub.textContent = d[DEITIES[id].nameKey] ?? ''; }).catch(() => {});
    const texts = await loadTexts(lang);
    if (!this.descOpen || this.ids[this.index] !== id) return;
    const ps = texts[id] ?? (await TEXTS.en())[id] ?? [];
    this.descBody.replaceChildren(...ps.map((x) => h('p', {}, x)));
    this.descBody.scrollTop = 0;
  }

  // ---- the cultivation ----

  private enterCult() {
    if (!this.active || this.cult !== 'off' || !this.statue?.userData.brow) return;
    this.showDesc(false);
    this.buildCult();
    this.cult = 'in';
    this.cp = 0;
    this.guideShown = false;
    document.body.classList.add('cultivating');
    this.cultBar.classList.remove('hidden');
  }

  private exitCult() {
    if (this.cult === 'off' || this.cult === 'back') return;
    this.cult = 'back';
    this.ep = 0;
    this.from = { dark: this.voidK, fig: this.figA, beam: this.beamA, pan: this.pan };
    this.tAz = 0; this.tEl = 0.1; // (the way out ends on the front view, centred on the deity)
    this.cultBar.classList.add('hidden');
    this.showGuide(false);
    this.showDesc(false);
    this.toggleBeads(false); // (put away on the way out)
  }

  /** Put everything back at once (the seat went, or the world was reset). */
  private endCult() {
    if (this.cult === 'off') return;
    this.cult = 'off';
    this.cp = this.pan = 0;
    this.cAz = this.cEl = this.tcAz = this.tcEl = 0; this.cZ = this.tcZ = 1;
    this.fig?.dispose();
    this.fig = null;
    for (const m of this.figMats) m.dispose();
    this.figMats = [];
    this.light?.dispose();
    this.light = null;
    this.void?.dispose();
    this.void = null;
    this.voidK = 0;
    document.body.classList.remove('cultivating');
    this.cultBar.classList.add('hidden');
    this.showGuide(false);
    this.toggleBeads(false);
    this.beadsOn = false;
    this.beadBar.classList.add('hidden');
    this.onLeaveCult?.();
  }

  private get guideOpen() { return !this.guide.classList.contains('hidden'); }
  private showGuide(v: boolean) {
    this.guide.classList.toggle('hidden', !v);
    if (v && this.descOpen) this.showDesc(false); // (one card at a time)
  }

  /**
   * Everything of the cultivation is a function of `cp`, the seconds into it: the surroundings go dark (0 → 1.5), a figure
   * like you fades in kneeling before the deity (0.4 → 1.6; you yourself stay on your cushion), the camera pans round to the
   * side (1.7 → 4.6), the light comes on (4.4 → 5.4). The way out counts it down, so it runs in the reverse order.
   */
  private tickCult(dt: number) {
    if (this.cult === 'off') return;
    let dark: number, figA: number, beam: number;
    if (this.cult === 'back') {
      // (the way out is its own: the light dies, the figure fades, the camera swings round to the front of the deity over EXIT_T
      // while the void dissolves back into the hall in the last stretch)
      this.ep += dt;
      if (this.ep >= EXIT_T) return this.endCult();
      const f = this.from, e = this.ep;
      beam = f.beam * (1 - ease(e / 0.6));
      figA = f.fig * (1 - ease(e / 0.9));
      this.pan = f.pan * (1 - ease(e / (EXIT_T - 0.1)));
      dark = f.dark * (1 - ease((e - 1.3) / 1.6));
    } else {
      this.cp = Math.min(CULT_T, this.cp + dt);
      if (this.cult === 'in' && this.cp >= CULT_T) this.cult = 'run';
      if (!this.guideShown && this.cp >= 4.7) (this.guideShown = true), this.showGuide(true); // (once the camera has panned round to the side: 1.7 → 4.6 s)
      const cp = this.cp;
      dark = ease(cp / 1.5); figA = ease((cp - 1.3) / 1.1); beam = ease(cp - 4.4);
      this.pan = ease((cp - 1.7) / 2.9);
    }
    this.figA = figA; this.beamA = beam;
    this.void?.setSeat(figA);
    this.voidK = dark;
    this.void?.update(dt, dark);
    if (this.fig) {
      this.fig.update(dt, 0);
      this.fig.root.visible = figA > 0.01;
      // (all of you lit from within as the light comes on, its slow breath in it: not your brow alone, asked)
      const lit = beam * (0.3 + 0.04 * Math.sin(performance.now() / 625)); // (the figure's own glow: 0.5 before, asked less)
      for (const x of this.figMats) {
        x.opacity = figA;
        const s = x as THREE.MeshStandardMaterial;
        if (s.isMeshStandardMaterial) s.emissiveIntensity = lit;
      }
    }
    this.light?.update(dt, beam);
  }

  /** The figure kneeling before the deity, the light between the two brows, and the side view's frame, worked out on the real statue. */
  private buildCult() {
    const id = this.ids[this.index], seat = this.seat!;
    const { hgt, plinth } = frameOf(id), fx = Math.sin(this.front), fz = Math.cos(this.front); // (from the statue out to the seat: out of its front)
    // (the brow measured on the model when it loaded: statue.ts; until then a fraction of its height, which is a guess)
    const brow = this.statue?.userData.brow as { y: number; z: number } | undefined;
    const fwd = brow ? brow.z : BROW_FWD * hgt, floor = seat.y - 0.17; // (the rug the cushions lie on: hall.ts)
    // (in the void you sit higher, level with the deity's base (asked for: on the hall's floor you sat far below it), on a lotus, its glow with you)
    const up = Math.max(floor + 0.6, this.base.y);
    const browY = this.base.y + (brow ? brow.y : plinth + BROW_Y * hgt);
    // (you, as you sit in the hall: cross-legged on your cushion, the same pose; your brow measured on the figure once it has settled)
    const fig = (this.fig = new Avatar(this.avatar.robeColor));
    fig.anim = 'cross';
    fig.root.position.set(0, up + 0.17, 0);
    fig.root.rotation.y = this.front;
    for (let i = 0; i < 6; i++) fig.update(0.3, 0);
    fig.root.updateMatrixWorld(true);
    const hd = (fig as unknown as { head: THREE.Object3D }).head.getWorldPosition(new THREE.Vector3());
    // (the crossed legs' middle, from where you're placed: the lotus is centred on them, not on your hips behind them)
    const legs = (fig as unknown as { joints: Record<'lThigh' | 'rThigh', THREE.Object3D> }).joints;
    const lap = new THREE.Box3().setFromObject(legs.lThigh).union(new THREE.Box3().setFromObject(legs.rThigh)).getCenter(new THREE.Vector3());
    const pBrowY = hd.y + 0.2;
    let reach = clamp((browY - pBrowY) / Math.tan(RISE), REACH_MIN, REACH_MAX); // (the brows' horizontal distance)
    // (and never nearer than CLEAR to the statue's front, its knees or lap, measured on the model: one hardly above you, as
    // Kūkai on his table, met the 30° at 2 m and you sat almost in his lap, "too close"; the altar's are further than this)
    if (this.statue) {
      let ahead = 0;
      const corner = new THREE.Vector3(), box = new THREE.Box3();
      this.statue.updateWorldMatrix(true, true);
      this.statue.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.geometry) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        box.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
        for (let c = 0; c < 8; c++) {
          corner.set(c & 1 ? box.max.x : box.min.x, 0, c & 4 ? box.max.z : box.min.z);
          ahead = Math.max(ahead, (corner.x - this.base.x) * fx + (corner.z - this.base.z) * fz);
        }
      });
      reach = Math.min(REACH_MAX, Math.max(reach, ahead + CLEAR - fwd - 0.07));
    }
    const kx = this.base.x + fx * (fwd + reach + 0.07), kz = this.base.z + fz * (fwd + reach + 0.07);
    fig.root.position.set(kx, up + 0.17, kz); // (facing the altar, as you do)
    // (its materials its own copies, so its fading and glow never touch yours or anything sharing one)
    const own = (x: THREE.Material) => {
      const c = x.clone();
      c.transparent = true;
      c.opacity = 0;
      const s = c as THREE.MeshStandardMaterial;
      if (s.isMeshStandardMaterial) s.emissive.set(0xffe9c4), (s.emissiveIntensity = 0);
      this.figMats.push(c);
      return c;
    };
    fig.root.traverse((o) => {
      const mesh = o as THREE.Mesh, m = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (m) mesh.material = Array.isArray(m) ? m.map(own) : own(m);
    });
    fig.root.visible = false;
    const vw = (this.void = new VoidWorld(this.scene.environment));
    vw.scene.add(fig.root);
    vw.addLotus(kx + lap.x, up, kz + lap.z); // (a lotus seat in the void, in place of the hall's cushion)
    this.light = new CultivationLight();
    this.light.set(new THREE.Vector3(this.base.x + fx * fwd, browY, this.base.z + fz * fwd), new THREE.Vector3(kx - fx * 0.07, pBrowY, kz - fz * 0.07));
    { // (the navel: a third of the way up from your hips to your brow, a little in front of your middle; the stream runs down to it)
      const hips = (fig as unknown as { hips: THREE.Object3D }).hips.getWorldPosition(new THREE.Vector3());
      this.light.setBelly(new THREE.Vector3(kx - fx * 0.06, hips.y + (pBrowY - hips.y) * 0.3, kz - fz * 0.06));
      const foot = up + 0.17;
      this.light.setBody(new THREE.Vector3(kx, (foot + pBrowY + 0.12) / 2, kz), pBrowY + 0.12 - foot);
    }
    vw.scene.add(this.light.group);
    // one big bright star 3 m over your head, right over your brow; the light comes straight down from it into your brow
    // (asked: a star in place of the Big Dipper, its light into your forehead)
    const statueTop = this.base.y + plinth + hgt;
    const over = new THREE.Vector3(kx - fx * 0.07, pBrowY + 0.12 + STAR_ABOVE, kz - fz * 0.07);
    vw.addStar(over);
    this.light.setSky(over);
    // the picture: from the statue's far side to just past you, the floor to above the statue's head; seen from the side that puts the deity on the left
    const half = hgt * 0.34, span = fwd + reach + 0.07 + half + 0.5, top = statueTop + 0.3, lo = Math.min(up, this.base.y) - 0.1; // (the Dipper high above is out of this frame: asked to keep the camera as it was)
    const c = span / 2 - half;
    this.focus.set(this.base.x + fx * c, (top + lo) / 2, this.base.z + fz * c);
    this.sideDir.set(-fz, 0, fx);
    // (the wall behind the camera: how far it can stand off to that side and stay in the hall)
    const hall = HALLS.find((x) => x.id === seat.hallId);
    this.room = 14;
    if (hall) {
      const [ex, ez] = hallHalf(hall), sx = this.sideDir.x, sz = this.sideDir.z;
      const tx = Math.abs(sx) > 1e-3 ? ((sx > 0 ? hall.x + ex : hall.x - ex) - this.focus.x) / sx : Infinity;
      const tz = Math.abs(sz) > 1e-3 ? ((sz > 0 ? hall.z + ez : hall.z - ez) - this.focus.z) / sz : Infinity;
      this.room = Math.max(3.5, Math.min(tx, tz) - 0.9);
    }
    if (this.statue) vw.addStatue(this.statue);
    vw.setStage(this.focus, new THREE.Vector3(this.base.x, this.base.y + 0.02, this.base.z), hgt, new THREE.Vector3(kx + lap.x, lotusUnder(up) - 0.01, kz + lap.z), this.front);
    this.halfW = span / 2;
    this.halfH = (top - lo) / 2;
  }
}
