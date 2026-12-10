import type * as THREE from 'three';
import { getLocale, onLocaleChange, t } from '../i18n';
import { h } from './dom';
import { TRAVEL_SPOTS, travelAccess, travelOpen, type TravelSpot } from '../config/layout';
import { drawTempleMap, mapProjector } from './mapDraw';
import { drawStyledLabels, drawStyledMap, labelSpots, labelZoom } from './mapStyles';
import { walkArrival } from '../world/stupaWalk';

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

/** How far in the big map goes (a phone's map is small, its names smaller: in, the halls and their names come apart). */
const ZOOM_MAX = 4;
/** The sharp picture reaches this far past each side of the view (of its width): a drag shows sharp map, not a blur. */
const OVER = 0.25;
/** Room round the map's circle for the mountain marks (CSS px a side; styles.css .bigmap-ring, the same). */
const RING_PAD = 26;
/** A mountain: two peaks, snow on the higher. */
const MOUNTAIN_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M1.5 20 9 6.5l4.2 7.4L16 9.8 22.5 20z" fill="currentColor"/><path d="M9 6.5 6.9 10.3l1.5-.8.9 1.1 1-1.2 1.4.9z" fill="#fff6e6"/></svg>';
/** The four marks: where each sits round the map (south up: the south on top, the east on the left) and its way. */
const MOUNTAIN_WAYS = [
  { side: 'top', key: 'map.mountainS', dx: 0, dz: 1 },
  { side: 'bottom', key: 'map.mountainN', dx: 0, dz: -1 },
  { side: 'left', key: 'map.mountainE', dx: 1, dz: 0 },
  { side: 'right', key: 'map.mountainW', dx: -1, dz: 0 },
] as const;
type Spots = typeof labelSpots;
type Marks = { me: { x: number; z: number; yaw: number }; others: { x: number; z: number }[] };

/**
 * Full-screen temple map: tap a place name to fly there (opened from the minimap, M, or the map board). It zooms: two
 * fingers pinch it in and out, one drags it about when zoomed, a double tap off the names goes in twice as far there
 * (at the most, back out); on a computer the wheel, a drag, a double click; and − + in its lower corners on both.
 */
export class BigMap {
  readonly el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private title: HTMLElement;
  private zoomOut: HTMLButtonElement;
  isOpen = false;
  private hovered: TravelSpot | null = null;
  onTravel: (spot: TravelSpot) => void = () => {};
  /** The view: the S×S map drawn `z` times as big, its top-left corner at (x, y), in the canvas's CSS pixels. */
  private view = { z: 1, x: 0, y: 0 };
  private S = 0;
  private dpr = 1;
  private marks: Marks | null = null;
  /** The whole map at 1×, without its names (they're drawn over it each time, at the size the zoom wants). */
  private full: { c: HTMLCanvasElement; key: string } | null = null;
  /** What's in view and a margin around it (OVER), painted again sharp at its zoom (zoomed, the whole map at 1× is a blur). */
  private sharp: { c: HTMLCanvasElement; z: number; x: number; y: number } | null = null;
  /** Where the names were drawn last (what a press hits). */
  private spotsNow: Spots = new Map();
  /** What the last paint showed: the same again, and nothing is drawn (the map is open while the world goes on). */
  private shown = '';
  private quick = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; mx: number; my: number; z: number; x: number; y: number } | null = null;
  /** How far the finger or mouse has gone since it pressed; past a few pixels it's a drag (or a pinch), not a press. */
  private moved = 0;
  private dragged = false;
  private lastTap = { t: 0, x: 0, y: 0 };
  private settle = 0;
  private painting = 0;

  constructor(parent: HTMLElement) {
    this.canvas = h('canvas', { class: 'bigmap-canvas' }) as HTMLCanvasElement;
    this.g = this.canvas.getContext('2d')!;
    this.title = h('div', { class: 'bigmap-title', i18n: 'map.travelTitle' });
    const S = () => this.S;
    this.zoomOut = h('button', { class: 'icon-btn bigmap-zoom bigmap-zoom-out', i18nTitle: 'map.zoomOut', disabled: true, onclick: () => this.zoomAt(this.view.z / 2, S() / 2, S() / 2, true) }, '−') as HTMLButtonElement;
    const zoomIn = h('button', { class: 'icon-btn bigmap-zoom bigmap-zoom-in', i18nTitle: 'map.zoomIn', onclick: () => this.zoomAt(this.view.z * 2, S() / 2, S() / 2, true) }, '+');
    this.el = h(
      'div',
      { class: 'bigmap hidden', onclick: (e: MouseEvent) => e.target === this.el && this.show(false) },
      h('div', { class: 'bigmap-card' }, this.title, h('div', { class: 'bigmap-ring' }, this.canvas, ...MOUNTAIN_WAYS.map((w) => this.mountainMark(w))), this.zoomOut, zoomIn, h('button', { class: 'icon-btn bigmap-close', i18nTitle: 'map.close', onclick: () => this.show(false) }, '✕')),
    );
    const c = this.canvas, at = (e: { clientX: number; clientY: number }) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) (this.moved = 0), (this.dragged = false);
      if (this.pointers.size === 2) this.startPinch();
    });
    c.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return void (e.pointerType === 'mouse' && (this.hovered = this.spotAt(e)));
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      (p.x = e.clientX), (p.y = e.clientY);
      if (this.pinch) return this.movePinch();
      this.moved += Math.hypot(dx, dy);
      if (this.moved > 6) this.dragged = true;
      if (this.dragged) this.setView(this.view.z, this.view.x + dx, this.view.y + dy);
      else if (e.pointerType === 'mouse') this.hovered = this.spotAt(e);
    });
    const lift = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null; // (one finger left: it drags on from where it is)
    };
    c.addEventListener('pointerup', lift);
    c.addEventListener('pointercancel', lift);
    c.addEventListener('click', (e) => {
      if (this.dragged) return; // (a drag or a pinch, not a press)
      const spot = this.spotAt(e);
      if (spot) {
        this.show(false);
        this.onTravel(spot);
        return;
      }
      // twice on the map itself (not a name), quickly: in twice as far there, or, as far in as it goes, back out
      const now = performance.now(), [x, y] = at(e);
      if (now - this.lastTap.t < 380 && Math.hypot(x - this.lastTap.x, y - this.lastTap.y) < 30) {
        this.lastTap.t = 0;
        this.zoomAt(this.view.z >= ZOOM_MAX - 0.01 ? 1 : this.view.z * 2, x, y, true);
      } else this.lastTap = { t: now, x, y };
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [x, y] = at(e);
      this.zoomAt(this.view.z * Math.exp(-e.deltaY * (e.deltaMode ? 0.06 : e.ctrlKey ? 0.012 : 0.0025)), x, y); // (ctrl: a trackpad's pinch, in small steps)
    }, { passive: false });
    if (typeof document !== 'undefined') void document.fonts?.ready.then(() => this.repaintAll());
    onLocaleChange(() => this.repaintAll());
    parent.append(this.el);
  }

  /**
   * A mountain mark outside the circle, on the side it points to: pressed, flown (as to any place on the map) onto the
   * walk up on the mountains that way (world/stupaWalk.ts walkArrival).
   */
  private mountainMark(w: (typeof MOUNTAIN_WAYS)[number]) {
    const b = h('button', {
      class: `icon-btn bigmap-mountain bigmap-mountain-${w.side}`, i18nTitle: w.key,
      onclick: () => {
        const at = walkArrival(w.dx, w.dz);
        this.show(false);
        this.onTravel({ key: `mountain-${w.side}`, nameKey: w.key, at, arrive: at });
      },
    });
    b.innerHTML = MOUNTAIN_SVG;
    return b;
  }

  show(open: boolean) {
    this.isOpen = open;
    this.hovered = null;
    this.title.dataset.i18n = 'map.travelTitle';
    this.title.textContent = t('map.travelTitle');
    this.el.classList.toggle('hidden', !open);
    this.pointers.clear();
    this.pinch = null;
    this.view = { z: 1, x: 0, y: 0 }; // (opened, the whole temple again)
    this.zoomOut.disabled = true;
    this.canvas.classList.remove('zoomed');
    this.sharp = null; // (its picture let go while the map is shut)
    this.shown = '';
  }

  toggle() {
    this.show(!this.isOpen);
  }

  private repaintAll() {
    this.full = null;
    this.sharp = null;
    this.shown = '';
    if (this.isOpen) this.sharpen();
  }

  /** Zoom to `z` (within 1 and ZOOM_MAX), the point at (x, y) on the canvas staying where it is. */
  private zoomAt(z: number, x: number, y: number, now = false) {
    const v = this.view, nz = Math.min(ZOOM_MAX, Math.max(1, z)), ux = (x - v.x) / v.z, uy = (y - v.y) / v.z;
    this.setView(nz, x - ux * nz, y - uy * nz);
    if (now) this.sharpen(); // (a button or a double tap: one step, sharp at once, not after a blur)
  }

  private startPinch() {
    const [a, b] = [...this.pointers.values()], r = this.canvas.getBoundingClientRect(), v = this.view;
    this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top, z: v.z, x: v.x, y: v.y };
    this.dragged = true;
  }

  /** Two fingers: the map scaled by how far apart they've gone, the point that was between them still between them. */
  private movePinch() {
    const P = this.pinch!, [a, b] = [...this.pointers.values()], r = this.canvas.getBoundingClientRect();
    const z = Math.min(ZOOM_MAX, Math.max(1, (P.z * Math.hypot(a.x - b.x, a.y - b.y)) / P.d)), ux = (P.mx - P.x) / P.z, uy = (P.my - P.y) / P.z;
    this.setView(z, (a.x + b.x) / 2 - r.left - ux * z, (a.y + b.y) / 2 - r.top - uy * z);
  }

  /**
   * The view set (kept over the map: no paper past its edge), painted at the next frame, and sharp once it rests. Dragged
   * at one zoom, the sharp picture's margin shows as it comes into view; near its edge, it's painted again around the
   * view straight away (not only once the finger stops: what came in was the 1× map's blur, and sharp a moment later).
   */
  private setView(z: number, x: number, y: number) {
    const S = this.S, lo = S - S * z;
    this.view = { z, x: Math.min(0, Math.max(lo, x)), y: Math.min(0, Math.max(lo, y)) };
    this.zoomOut.disabled = z <= 1.001;
    this.canvas.classList.toggle('zoomed', z > 1.001);
    if (!this.painting) this.painting = requestAnimationFrame(() => ((this.painting = 0), this.paint()));
    clearTimeout(this.settle);
    this.settle = window.setTimeout(() => this.sharpen(), 160);
    const sh = this.sharp, v = this.view;
    if (sh && sh.z === z && !this.quick && Math.max(Math.abs(v.x - sh.x), Math.abs(v.y - sh.y)) > S * OVER * 0.45)
      this.quick = requestAnimationFrame(() => ((this.quick = 0), this.sharpen()));
  }

  /**
   * The destination nearest the pointer (within a finger's width). Measured to its name plaque, where it has one: the
   * plaque is what lights up and what people press, and some stand apart from their place (the waterfall's 24 m in
   * from the falls, clear of the compass; the pagodas' a little out from theirs). Measured to the place itself, a press
   * on the waterfall's plaque did nothing, and the spot that did was off beside it. Anywhere on a plaque's box counts
   * (a long name in English or Vietnamese runs well past a finger's width from its middle). Zoomed, the pointer is
   * taken back to the map as it lies at 1×, a finger's width with it.
   */
  private spotAt(e: MouseEvent | PointerEvent) {
    const r = this.canvas.getBoundingClientRect(), v = this.view, spots = this.spotsNow;
    const { X, Y } = mapProjector(r.width);
    const px = (e.clientX - r.left - v.x) / v.z, py = (e.clientY - r.top - v.y) / v.z;
    let best: TravelSpot | null = null, bd = Math.max(22, r.width * 0.04) / v.z, onBox = false;
    const W = r.width, slack = 4 / v.z;
    for (const s of TRAVEL_SPOTS) {
      if (!travelOpen(s)) continue; // (a testers' place: not for this visitor)
      const spot = spots.get(s.nameKey), at = spot ?? s.at, b = spot?.box;
      const d = Math.hypot(X(at.x) - px, Y(at.z) - py);
      const inBox = !!b && px >= b[0] * W - slack && px <= b[2] * W + slack && py >= b[1] * W - slack && py <= b[3] * W + slack;
      // (on a plaque beats near one; between two plaques, or two places, the nearer)
      if (inBox ? !onBox || d < bd : !onBox && d < bd) [best, bd, onBox] = [s, d, inBox];
    }
    return best;
  }

  draw(me: THREE.Vector3, myYaw: number, others: { x: number; z: number }[]) {
    if (!this.isOpen) return;
    // (on a phone on its side, room above it for the title on two lines and the card's edges: the map ran off the screen's foot)
    // (and room all round it for the mountain marks)
    const css = Math.floor(Math.min(window.innerHeight * 0.8, window.innerHeight - 106, window.innerWidth * 0.9 - 32) - 2 * RING_PAD);
    const dpr = Math.min(3, window.devicePixelRatio || 1); // (phones are 3×: draw at their full sharpness)
    if (this.canvas.width !== css * dpr) {
      this.canvas.width = this.canvas.height = css * dpr;
      this.canvas.style.width = this.canvas.style.height = `${css}px`;
      const k = this.S ? css / this.S : 1, v = this.view; // (turned on its side: the same view, in the new size)
      (this.S = css), (this.dpr = dpr), (this.sharp = null);
      this.setView(v.z, v.x * k, v.y * k);
    }
    this.marks = { me: { x: me.x, z: me.z, yaw: myYaw }, others };
    this.paint();
  }

  /** A picture of the map, names left off, in view `v` (the whole of it at 1×), with `pad` CSS px more on each side. */
  private render(v: { z: number; x: number; y: number }, pad = 0, c = document.createElement('canvas')) {
    const { S, dpr } = this;
    c.width = c.height = Math.round((S + 2 * pad) * dpr);
    const cg = c.getContext('2d')!;
    cg.setTransform(dpr * v.z, 0, 0, dpr * v.z, dpr * (v.x + pad), dpr * (v.y + pad));
    drawStyledMap(cg, S, 'garden', { labels: false });
    return c;
  }

  private paint() {
    if (!this.isOpen || !this.S) return;
    const { S, dpr, view: v, g, marks: m } = this, key = `${S}|${dpr}|${getLocale()}|${travelAccess.testers}`; // (the testers' places named for them only)
    if (this.full?.key !== key) (this.full = { c: this.render({ z: 1, x: 0, y: 0 }), key }), (this.shown = '');
    const sh = this.sharp, zoomed = !!sh && v.z > 1.001;
    // (nothing moved since: no paint. People about are counted to the decimetre, as on the small map)
    const at = m ? `${m.me.x.toFixed(1)},${m.me.z.toFixed(1)},${m.me.yaw.toFixed(2)},${m.others.map((o) => `${o.x.toFixed(1)},${o.z.toFixed(1)}`).join()}` : '';
    const shown = `${key}|${v.z},${v.x},${v.y}|${zoomed && `${sh!.z},${sh!.x},${sh!.y}`}|${this.hovered?.nameKey}|${at}`;
    if (shown === this.shown) return;
    this.shown = shown;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(dpr * v.z, 0, 0, dpr * v.z, dpr * v.x, dpr * v.y);
    g.drawImage(this.full.c, 0, 0, S, S);
    if (zoomed) { // (the sharp picture where it was left, moved and scaled as the view has been since)
      const r = v.z / sh!.z, pad = S * OVER, w = S + 2 * pad;
      g.setTransform(dpr * r, 0, 0, dpr * r, dpr * (v.x - (sh!.x + pad) * r), dpr * (v.y - (sh!.y + pad) * r));
      g.drawImage(sh!.c, 0, 0, w, w);
      g.setTransform(dpr * v.z, 0, 0, dpr * v.z, dpr * v.x, dpr * v.y);
    }
    // the names live, at this zoom's size: steady while it's dragged or pinched (in the pictures, they were the 1× map's
    // names blown up until the sharp picture came, and then smaller)
    labelZoom.z = v.z;
    try { drawStyledLabels(g, S, 'garden'); } finally { labelZoom.z = 1; }
    this.spotsNow = new Map(labelSpots);
    if (m) drawTempleMap(g, S, { ...m, bare: true, zoom: v.z, labels: true, travel: { spots: TRAVEL_SPOTS, hovered: this.hovered } });
  }

  /** Paint what's in view, and a margin round it, sharp at the zoom it's at (at 1× the whole map's own picture is). */
  private sharpen() {
    const v = this.view, sh = this.sharp;
    if (!this.isOpen || !this.S) return;
    if (v.z <= 1.001) this.sharp = null;
    else if (!sh || sh.z !== v.z || sh.x !== v.x || sh.y !== v.y) this.sharp = { c: this.render(v, this.S * OVER, sh?.c), ...v };
    this.paint();
  }
}
