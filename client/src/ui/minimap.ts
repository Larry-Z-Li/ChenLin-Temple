import type * as THREE from 'three';
import { t } from '../i18n';
import { h } from './dom';
import { TRAVEL_SPOTS, travelOpen, type TravelSpot } from '../config/layout';
import { drawTempleMap, mapProjector } from './mapDraw';
import { labelSpots } from './mapStyles';

/** Small round map in the corner (south-up). Click it for the big map. */
export class Minimap {
  readonly el: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private size = 200;
  private dpr = Math.min(3, window.devicePixelRatio || 1);

  constructor(parent: HTMLElement, onClick: () => void) {
    this.el = h('canvas', { class: 'minimap', onclick: onClick }) as HTMLCanvasElement;
    this.el.width = this.el.height = this.size * this.dpr;
    this.g = this.el.getContext('2d')!;
    parent.append(this.el);
    // Phones get a round map button here instead (CSS shows one or the other).
    parent.append(h('button', { class: 'minimap-btn', i18n: 'hud.map', onclick: onClick }));
  }

  private title = '';
  private drawnAt = -1e9;
  private mx = 0;
  private mz = 0;
  private myaw = 0;
  private pts: number[] = [];

  draw(me: THREE.Vector3, myYaw: number, others: { x: number; z: number }[]) {
    const title = t('hud.map');
    if (title !== this.title) this.el.title = this.title = title; // (only when the language changes)
    // Repaint only when something moved (or once a second, for anything else the map shows).
    const now = performance.now(), pts = this.pts;
    let same = now - this.drawnAt < 1000 && Math.abs(me.x - this.mx) < 0.1 && Math.abs(me.z - this.mz) < 0.1 && Math.abs(myYaw - this.myaw) < 0.01 && pts.length === others.length * 2;
    for (let i = 0; same && i < others.length; i++) same = Math.abs(others[i].x - pts[i * 2]) < 0.1 && Math.abs(others[i].z - pts[i * 2 + 1]) < 0.1;
    if (same) return;
    this.drawnAt = now; this.mx = me.x; this.mz = me.z; this.myaw = myYaw;
    pts.length = others.length * 2;
    others.forEach((o, i) => ((pts[i * 2] = o.x), (pts[i * 2 + 1] = o.z)));
    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.size, this.size);
    drawTempleMap(g, this.size, { me: { x: me.x, z: me.z, yaw: myYaw }, others });
  }
}

/** Full-screen temple map: tap a place name to fly there (opened from the minimap, M, or the map board). */
export class BigMap {
  readonly el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private title: HTMLElement;
  isOpen = false;
  private hovered: TravelSpot | null = null;
  onTravel: (spot: TravelSpot) => void = () => {};

  constructor(parent: HTMLElement) {
    this.canvas = h('canvas', { class: 'bigmap-canvas' }) as HTMLCanvasElement;
    this.g = this.canvas.getContext('2d')!;
    this.title = h('div', { class: 'bigmap-title', i18n: 'map.travelTitle' });
    this.el = h(
      'div',
      { class: 'bigmap hidden', onclick: (e: MouseEvent) => e.target === this.el && this.show(false) },
      h('div', { class: 'bigmap-card' }, this.title, this.canvas, h('button', { class: 'icon-btn bigmap-close', i18nTitle: 'map.close', onclick: () => this.show(false) }, '✕')),
    );
    this.canvas.style.cursor = 'pointer';
    this.canvas.addEventListener('pointermove', (e) => (this.hovered = this.spotAt(e)));
    this.canvas.addEventListener('click', (e) => {
      const spot = this.spotAt(e);
      if (!spot) return;
      this.show(false);
      this.onTravel(spot);
    });
    parent.append(this.el);
  }

  show(open: boolean) {
    this.isOpen = open;
    this.hovered = null;
    this.title.dataset.i18n = 'map.travelTitle';
    this.title.textContent = t('map.travelTitle');
    this.el.classList.toggle('hidden', !open);
  }

  toggle() {
    this.show(!this.isOpen);
  }

  /**
   * The destination nearest the pointer (within a finger's width). Measured to its name plaque, where it has one: the
   * plaque is what lights up and what people press, and some stand apart from their place (the waterfall's 24 m in
   * from the falls, clear of the compass; the pagodas' a little out from theirs). Measured to the place itself, a press
   * on the waterfall's plaque did nothing, and the spot that did was off beside it. Anywhere on a plaque's box counts
   * (a long name in English or Vietnamese runs well past a finger's width from its middle).
   */
  private spotAt(e: MouseEvent | PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    const { X, Y } = mapProjector(r.width);
    const px = e.clientX - r.left, py = e.clientY - r.top;
    let best: TravelSpot | null = null, bd = Math.max(22, r.width * 0.04), onBox = false;
    const W = r.width, slack = 4;
    for (const s of TRAVEL_SPOTS) {
      if (!travelOpen(s)) continue; // (a testers' place: not for this visitor)
      const spot = labelSpots.get(s.nameKey), at = spot ?? s.at, b = spot?.box;
      const d = Math.hypot(X(at.x) - px, Y(at.z) - py);
      const inBox = !!b && px >= b[0] * W - slack && px <= b[2] * W + slack && py >= b[1] * W - slack && py <= b[3] * W + slack;
      // (on a plaque beats near one; between two plaques, or two places, the nearer)
      if (inBox ? !onBox || d < bd : !onBox && d < bd) [best, bd, onBox] = [s, d, inBox];
    }
    return best;
  }

  draw(me: THREE.Vector3, myYaw: number, others: { x: number; z: number }[]) {
    if (!this.isOpen) return;
    const css = Math.floor(Math.min(window.innerHeight * 0.8, window.innerWidth * 0.9 - 32));
    const dpr = Math.min(3, window.devicePixelRatio || 1); // (phones are 3×: draw at their full sharpness)
    if (this.canvas.width !== css * dpr) {
      this.canvas.width = this.canvas.height = css * dpr;
      this.canvas.style.width = this.canvas.style.height = `${css}px`;
    }
    const g = this.g;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, css, css);
    drawTempleMap(g, css, { me: { x: me.x, z: me.z, yaw: myYaw }, others, labels: true, travel: { spots: TRAVEL_SPOTS, hovered: this.hovered } });
  }
}
