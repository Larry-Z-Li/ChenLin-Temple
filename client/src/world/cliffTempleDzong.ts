import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAVE_FALLS } from '../config/layout';
import type { WorldContext } from '../core/context';
import { lerp } from '../core/math';

/**
 * The cliff temple's Bhutanese architecture (dzong / lhakhang), original, in the spirit of the cliffside monasteries:
 * battered whitewashed walls on stone, the kemar band with gold medallions, rabsel window bays (painted frames,
 * trefoil heads, lattice), stepped bracket cornices, dark shingle roofs with gold ridge ornaments, a hanging timber
 * balcony on stout cantilevered beams. Everything is merged static geometry (vertex colours, no textures, no per-frame cost):
 * it all goes through the temple's one merged mesh via `put`.
 */
export const C = {
  WHITE: 0xece6d8, MAROON: 0x7a2c20, GOLD: 0xd6a21e, BROWN: 0x5b3a24, TIMBER: 0x7d3d26, STONE: 0x9a9285, DARK: 0x1d1815, RED: 0xa8402c,
  ROOF: 0x3b3e43, BLUE: 0x2a5a9a, GREEN: 0x2f7a4a, DOOR: 0x3a2316,
};
const TONES = [C.RED, C.BLUE, C.GREEN];

type Put = (g: THREE.BufferGeometry, base: number, shade?: number) => void;
type BoxF = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, base: number, shade?: number) => void;
export interface Kit {
  ctx: WorldContext; put: Put; box: BoxF; circle: (lx: number, lz: number, r: number) => void; gy: (lx: number, lz: number) => number;
  frus: (cx: number, cz: number, y: number, h: number, wb: number, db: number, wt: number, dt: number, base: number) => void;
}
/** A wall face (falls' frame, or the house's): its normal axis, its sign, the wall's coordinate at its top, and how far it leans out lower down. */
export interface Face { ax: 'x' | 'z'; s: 1 | -1; at: number; lean?: (y: number) => number }

export function dzongKit(k: Kit) {
  const { ctx, put, box, frus, circle, gy } = k;
  const { WHITE, MAROON, GOLD, BROWN, TIMBER, STONE, DARK, RED, ROOF } = C;
  const BATTER = 0.035; // (a wall's lean in, per metre of height, each side)

  /** A box on a face: along it `u0..u1`, up `y0..y1`, out `n0..n1` from the wall's surface at that height. */
  const fbox = (f: Face, u0: number, u1: number, y0: number, y1: number, n0: number, n1: number, col: number, shade = 1) => {
    const l = f.lean ? f.lean(y0) : 0, a = f.at + f.s * (n0 + l), b = f.at + f.s * (n1 + l), lo = Math.min(a, b), hi = Math.max(a, b);
    if (f.ax === 'z') box(u0, u1, y0, y1, lo, hi, col, shade); else box(lo, hi, y0, y1, u0, u1, col, shade);
  };
  /** A disc on a face (axis along the normal). */
  const fcyl = (f: Face, u: number, y: number, n: number, r: number, thick: number, col: number, seg = 8) => {
    const l = f.lean ? f.lean(y) : 0, p = f.at + f.s * (n + l), g = new THREE.CylinderGeometry(r, r, thick, seg);
    if (f.ax === 'z') put(g.rotateX(Math.PI / 2).translate(u, y, p), col); else put(g.rotateZ(Math.PI / 2).translate(p, y, u), col);
  };
  const medals = (f: Face, u0: number, u1: number, y: number) => {
    const n = Math.max(1, Math.floor((u1 - u0) / 0.95));
    for (let i = 0; i < n; i++) { const u = u0 + ((i + 0.5) * (u1 - u0)) / n; fcyl(f, u, y, 0.1, 0.19, 0.07, GOLD, 8); fcyl(f, u, y, 0.14, 0.09, 0.05, RED, 6); }
  };

  /** A rabsel: a projecting timber window bay, painted jambs and head in `tone`, gold trim, a little pent eave, dark lattice opening; a trefoil head if tall enough. */
  const rabsel = (f: Face, u: number, y: number, w = 1.4, h = 1.5, tone = RED, trefoil = h >= 1.4) => {
    const hw = w / 2, d = 0.5, top = trefoil ? y + h - 0.72 : y + h - 0.3;
    fbox(f, u - hw - 0.14, u + hw + 0.14, y - 0.16, y, -0.08, d + 0.1, BROWN);
    fbox(f, u - hw, u + hw, y, y + h, -0.08, d, BROWN);
    fbox(f, u - hw + 0.16, u + hw - 0.16, y + 0.16, top, d, d + 0.03, DARK);
    for (const o of [-w / 6, w / 6]) fbox(f, u + o - 0.02, u + o + 0.02, y + 0.16, top, d + 0.03, d + 0.06, TIMBER);
    if (trefoil) {
      fbox(f, u - hw + 0.16, u + hw - 0.16, top, y + h - 0.2, d, d + 0.03, WHITE, 0.95);
      fcyl(f, u, y + h - 0.42, d + 0.04, 0.2, 0.04, DARK, 8);
      for (const o of [-1, 1]) fcyl(f, u + o * 0.27, y + h - 0.55, d + 0.04, 0.15, 0.04, DARK, 8);
    }
    for (const o of [-1, 1]) fbox(f, u + o * (hw - 0.08) - 0.08, u + o * (hw - 0.08) + 0.08, y + 0.08, y + h - 0.12, d, d + 0.08, tone);
    fbox(f, u - hw - 0.04, u + hw + 0.04, y + h - 0.2, y + h, d, d + 0.1, tone);
    fbox(f, u - hw - 0.08, u + hw + 0.08, y + h, y + h + 0.07, -0.05, d + 0.14, GOLD);
    fbox(f, u - hw - 0.26, u + hw + 0.26, y + h + 0.07, y + h + 0.2, -0.05, d + 0.4, C.DOOR);
  };
  /** A small framed window (a slit with a painted frame and gold lintel). */
  const smallWin = (f: Face, u: number, y: number, tone = RED) => {
    fbox(f, u - 0.42, u + 0.42, y - 0.08, y + 1.08, -0.06, 0.08, tone);
    fbox(f, u - 0.27, u + 0.27, y, y + 0.9, 0.07, 0.1, DARK);
    fbox(f, u - 0.46, u + 0.46, y + 1.08, y + 1.16, -0.06, 0.14, GOLD);
  };
  /** A door: painted frame (`tone`), dark leaf with gold rings, gold lintel and a pent eave. */
  const door = (f: Face, u: number, y: number, w: number, h: number, tone = RED) => {
    const hw = w / 2;
    fbox(f, u - hw - 0.2, u + hw + 0.2, y, y + h + 0.22, -0.08, 0.14, tone);
    fbox(f, u - hw, u + hw, y, y + h, 0.14, 0.2, C.DOOR);
    fbox(f, u - 0.02, u + 0.02, y, y + h, 0.2, 0.22, DARK);
    for (const o of [-1, 1]) fcyl(f, u + o * 0.2, y + h * 0.42, 0.23, 0.1, 0.05, GOLD, 8);
    fbox(f, u - hw - 0.26, u + hw + 0.26, y + h + 0.22, y + h + 0.3, -0.08, 0.2, GOLD);
    fbox(f, u - hw - 0.5, u + hw + 0.5, y + h + 0.3, y + h + 0.44, -0.08, 0.95, C.DOOR);
  };

  /** The stepped bracket cornice under a roof's eaves round a rectangle (its band's outer size `w` x `d`, top at `y`): bracket tips in painted colours. */
  const cornice = (cx: number, cz: number, w: number, d: number, y: number) => {
    const o = 0.56, cols = [C.BLUE, RED, C.GREEN, GOLD];
    box(cx - w / 2 - o, cx + w / 2 + o, y - 0.16, y, cz - d / 2 - o, cz + d / 2 + o, RED);
    box(cx - w / 2 - o - 0.03, cx + w / 2 + o + 0.03, y - 0.21, y - 0.16, cz - d / 2 - o - 0.03, cz + d / 2 + o + 0.03, GOLD);
    const tier = (step: number, out: number, y0: number, y1: number, half: number, phase: number) => {
      let i = phase;
      for (let u = -w / 2 + 0.35; u <= w / 2 - 0.3; u += step, i++) for (const s of [-1, 1]) box(cx + u - half, cx + u + half, y0, y1, s > 0 ? cz + d / 2 - 0.04 : cz - d / 2 - out, s > 0 ? cz + d / 2 + out : cz - d / 2 + 0.04, cols[(i + (s > 0 ? 0 : 1)) % 4]);
      for (let u = -d / 2 + 0.35; u <= d / 2 - 0.3; u += step, i++) for (const s of [-1, 1]) box(s > 0 ? cx + w / 2 - 0.04 : cx - w / 2 - out, s > 0 ? cx + w / 2 + out : cx - w / 2 + 0.04, y0, y1, cz + u - half, cz + u + half, cols[(i + (s > 0 ? 2 : 3)) % 4]);
    };
    tier(0.62, 0.34, y - 0.38, y - 0.21, 0.13, 0);
    tier(1.24, 0.5, y - 0.6, y - 0.38, 0.17, 1);
  };
  /** A low-pitched dark roof with wide eaves over a rectangle (its band's outer size, base at `y`), gold edge trim; the ridge runs along the longer side. Returns the ridge's top. */
  const roofHip = (cx: number, cz: number, y: number, w: number, d: number, h: number) => {
    const e = 1.2;
    frus(cx, cz, y, 0.3, w + 2 * e, d + 2 * e, w + 1.1, d + 1.1, ROOF);
    const long = Math.max(w, d), short = Math.min(w, d), wt = w >= d ? long - short + 0.7 : 0.7, dt = w >= d ? 0.7 : long - short + 0.7;
    frus(cx, cz, y + 0.28, h, w + 1.1, d + 1.1, wt, dt, ROOF);
    const eo = e + 0.04;
    box(cx - w / 2 - eo, cx + w / 2 + eo, y, y + 0.08, cz - d / 2 - eo, cz - d / 2 - eo + 0.1, GOLD);
    box(cx - w / 2 - eo, cx + w / 2 + eo, y, y + 0.08, cz + d / 2 + eo - 0.1, cz + d / 2 + eo, GOLD);
    box(cx - w / 2 - eo, cx - w / 2 - eo + 0.1, y, y + 0.08, cz - d / 2 - eo, cz + d / 2 + eo, GOLD);
    box(cx + w / 2 + eo - 0.1, cx + w / 2 + eo, y, y + 0.08, cz - d / 2 - eo, cz + d / 2 + eo, GOLD);
    return { top: y + 0.28 + h, wt, dt };
  };
  /** A gold roof ornament: a lotus disc, a vase and a spire. */
  const pinnacle = (x: number, y: number, z: number, s = 1) => {
    put(new THREE.CylinderGeometry(0.2 * s, 0.26 * s, 0.22 * s, 8).translate(x, y + 0.11 * s, z), GOLD);
    put(new THREE.SphereGeometry(0.24 * s, 8, 6).translate(x, y + 0.42 * s, z), GOLD, 1.05);
    put(new THREE.CylinderGeometry(0, 0.13 * s, 0.7 * s, 6).translate(x, y + 0.9 * s, z), GOLD, 1.1);
  };
  /** A gyaltshen (victory banner): a gold drum, a white-draped cylinder, a gold dome and spire. */
  const gyaltshen = (x: number, y: number, z: number) => {
    put(new THREE.CylinderGeometry(0.34, 0.4, 0.4, 8).translate(x, y + 0.2, z), GOLD);
    put(new THREE.CylinderGeometry(0.28, 0.3, 1.0, 8).translate(x, y + 0.9, z), 0xefe8d8);
    put(new THREE.CylinderGeometry(0.31, 0.31, 0.1, 8).translate(x, y + 1.45, z), GOLD);
    put(new THREE.SphereGeometry(0.26, 8, 6).translate(x, y + 1.62, z), GOLD, 1.05);
    put(new THREE.CylinderGeometry(0, 0.1, 0.6, 6).translate(x, y + 2.1, z), GOLD, 1.1);
  };

  /** A battered whitewashed block with the kemar band on top; its faces (the top's size `w` by `d`) lean out lower down. Returns its faces and the band's top. */
  const block = (cx: number, cz: number, w: number, d: number, yb: number, hw: number, hb: number) => {
    const bt = BATTER * hw, yt = yb + hw, lean = (y: number) => Math.max(0, (bt * (yt - y)) / hw);
    frus(cx, cz, yb, hw, w + 2 * bt, d + 2 * bt, w, d, WHITE);
    box(cx - w / 2 - 0.08, cx + w / 2 + 0.08, yt, yt + hb, cz - d / 2 - 0.08, cz + d / 2 + 0.08, MAROON);
    box(cx - w / 2 - 0.11, cx + w / 2 + 0.11, yt, yt + 0.07, cz - d / 2 - 0.11, cz + d / 2 + 0.11, GOLD);
    box(cx - w / 2 - 0.11, cx + w / 2 + 0.11, yt + hb - 0.07, yt + hb, cz - d / 2 - 0.11, cz + d / 2 + 0.11, GOLD);
    const faces = {
      W: { ax: 'x', s: -1, at: cx - w / 2, lean } as Face, E: { ax: 'x', s: 1, at: cx + w / 2, lean } as Face,
      S: { ax: 'z', s: 1, at: cz + d / 2, lean } as Face, N: { ax: 'z', s: -1, at: cz - d / 2, lean } as Face,
      band: yt + hb / 2, top: yt + hb,
    };
    return faces;
  };

  /** A hidden box that keeps the camera out of a mass. */
  const blockers: THREE.BufferGeometry[] = [];
  const keepOut = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => blockers.push(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));

  const build = () => {
    const y0 = 31;
    // ---- the courtyard wall of the house: a niche of prayer wheels along its foot (the way from the stair's top to the side door stays clear: x 50..52.5)
    {
      const f: Face = { ax: 'x', s: -1, at: 53.5 }, u0 = -27.2, u1 = -19.8, y = 31.3;
      fbox(f, u0 - 0.3, u1 + 0.3, y, y + 1.9, 0, 0.04, DARK);
      fbox(f, u0 - 0.3, u1 + 0.3, y, y + 0.5, 0, 0.6, STONE, 0.9);
      fbox(f, u0 - 0.3, u1 + 0.3, y + 2.0, y + 2.18, -0.05, 0.85, RED);
      fbox(f, u0 - 0.36, u1 + 0.36, y + 2.18, y + 2.28, -0.05, 0.95, C.DOOR);
      const n = Math.round((u1 - u0) / 0.78);
      for (let i = 0; i <= n; i++) {
        const u = lerp(u0, u1, i / n);
        put(new THREE.CylinderGeometry(0.2, 0.2, 0.72, 10).translate(53.5 - 0.34, y + 0.5 + 0.55, u), GOLD, 0.95);
        put(new THREE.CylinderGeometry(0.21, 0.21, 0.06, 10).translate(53.5 - 0.34, y + 0.5 + 0.55 + 0.2, u), RED);
        put(new THREE.CylinderGeometry(0.035, 0.035, 1.3, 5).translate(53.5 - 0.34, y + 0.5 + 0.6, u), DARK);
      }
      for (let u = u0 - 0.2; u <= u1 + 0.25; u += 1.2) circle(53.0, u, 0.32);
    }
    // ---- the side door's penthouse and step (the house's own door, onto the walkway)
    {
      box(55.45, 58.75, 34.95, 35.12, -13.75, -12.35, C.DOOR);
      box(55.4, 58.8, 34.95, 35.0, -12.45, -12.35, GOLD);
      for (const x of [55.75, 58.45]) box(x - 0.12, x + 0.12, 34.55, 34.95, -13.6, -12.65, TIMBER);
      box(55.6, 58.6, 31.1, 31.32, -13.5, -12.62, STONE, 1.05);
    }

    // ---- the tall block (the tower), behind the house: four floors of rabsel under a kemar and a dark roof, a gold spire
    {
      const cx = 73.25, cz = -20.8, w = 7.7, d = 13.6, hw = 12.1, hb = 1.2, yw = 32.9;
      frus(cx, cz, y0, 1.9, w + 1.5, d + 1.5, w + 0.9, d + 0.9, STONE);
      box(cx - w / 2 - 0.55, cx + w / 2 + 0.55, yw - 0.25, yw, cz - d / 2 - 0.55, cz + d / 2 + 0.55, STONE, 0.82);
      const b = block(cx, cz, w, d, yw, hw, hb);
      medals(b.W, cz - d / 2 + 0.8, cz + d / 2 - 0.8, b.band);
      medals(b.E, cz - d / 2 + 0.8, cz + d / 2 - 0.8, b.band);
      medals(b.S, cx - w / 2 + 0.8, cx + w / 2 - 0.8, b.band);
      // windows by floor: slits at the foot, rabsel over them, tall trefoil rabsel at the top
      // (the west face stands over the house's roofs: the top row only)
      [-24.6, -20.8, -17.0].forEach((u, i) => rabsel(b.W, u, 42.3, 1.5, 1.7, TONES[i % 3]));
      [74.6, 76.3].forEach((u, i) => { smallWin(b.S, u, 34.9, TONES[i % 3]); rabsel(b.S, u, 38.4, 1.2, 1.5, TONES[(i + 1) % 3]); rabsel(b.S, u, 42.3, 1.2, 1.7, TONES[(i + 2) % 3]); });
      [-25.4, -20.8, -16.2].forEach((u, i) => { smallWin(b.E, u, 34.9, TONES[i % 3]); rabsel(b.E, u, 38.4, 1.4, 1.5, TONES[(i + 1) % 3]); rabsel(b.E, u, 42.3, 1.4, 1.7, TONES[(i + 2) % 3]); });
      cornice(cx, cz, w + 0.16, d + 0.16, b.top);
      const r = roofHip(cx, cz, b.top, w + 0.16, d + 0.16, 2.4);
      const ridge = (r.dt - 0.7) / 2;
      pinnacle(cx, r.top - 0.05, cz - ridge, 1);
      pinnacle(cx, r.top - 0.05, cz + ridge, 1);
      put(new THREE.CylinderGeometry(0.08, 0.1, 1.9, 6).translate(cx, r.top + 0.85, cz), GOLD);
      put(new THREE.SphereGeometry(0.3, 8, 6).translate(cx, r.top + 1.5, cz), GOLD, 1.05);
      put(new THREE.CylinderGeometry(0, 0.14, 0.7, 6).translate(cx, r.top + 2.2, cz), GOLD, 1.1);
      keepOut(cx - w / 2 - 0.9, cx + w / 2 + 0.9, y0, r.top + 2.6, cz - d / 2 - 0.9, cz + d / 2 + 0.9);
      // out of the walls (the west side is the house's)
      for (let x = cx - w / 2 + 0.4; x <= cx + w / 2 + 0.5; x += 0.8) { circle(x, cz - d / 2 - 0.75, 0.45); circle(x, cz + d / 2 + 0.8, 0.45); }
      for (let z = cz - d / 2; z <= cz + d / 2; z += 0.8) circle(cx + w / 2 + 0.8, z, 0.45);
    }

    // ---- the right wing: reaches out over the drop, joined to the tall block behind it and to the house's roofs (no slot between)
    {
      const cx = 66.75, w = 11.5, z0 = -17.2, z1 = -2.8, cz = (z0 + z1) / 2, d = z1 - z0, yb = 37.2, hw = 5.2, hb = 1.0;
      frus(cx, cz, 35.6, 1.6, w + 1.3, d + 1.3, w + 0.5, d + 0.5, STONE);
      const b = block(cx, cz, w, d, yb, hw, hb);
      medals(b.W, z0 + 3.4, z1 - 0.8, b.band);
      medals(b.S, cx - w / 2 + 0.8, cx + w / 2 - 0.8, b.band);
      medals(b.E, -14 + 0.8, z1 - 0.8, b.band);
      [63.3, 66.75, 70.2].forEach((u, i) => { rabsel(b.S, u, 38.3, 1.5, 1.7, TONES[i % 3]); smallWin(b.S, u, 40.9, TONES[(i + 1) % 3]); });
      [-11.2, -6.6].forEach((u, i) => { rabsel(b.E, u, 38.3, 1.5, 1.7, TONES[(i + 1) % 3]); smallWin(b.E, u, 40.9, TONES[i % 3]); });
      door(b.W, -9.6, 37.3, 1.6, 3.1, RED);
      [-12.6, -6.4].forEach((u, i) => rabsel(b.W, u, 38.3, 1.4, 1.7, TONES[(i + 2) % 3]));
      cornice(cx, cz, w + 0.16, d + 0.16, b.top);
      const r = roofHip(cx, cz, b.top, w + 0.16, d + 0.16, 2.0);
      const ridge = (r.dt - 0.7) / 2;
      pinnacle(cx, r.top - 0.05, cz + ridge, 1);
      pinnacle(cx, r.top - 0.05, cz - ridge, 1);
      put(new THREE.CylinderGeometry(0.07, 0.09, 1.2, 6).translate(cx, r.top + 0.55, cz), GOLD);
      put(new THREE.SphereGeometry(0.25, 8, 6).translate(cx, r.top + 1.1, cz), GOLD, 1.05);
      keepOut(cx - w / 2 - 1.4, cx + w / 2 + 1.4, 35.2, r.top + 1.5, z0 - 0.5, z1 + 1.4);
      // the podium: stone from the platform up under the wing's back, its front the rock's own
      box(60.5, 73, 30.3, 35.8, -13.4, -11.6, STONE, 0.88);
      box(60.5, 73, 35.8, 37.4, -13.4, -11.6, STONE, 1.0);
      for (let z = -13.5; z <= -11.9; z += 0.5) circle(60.1, z, 0.4);
      // the front third out over the drop on stout timber beams let into the rock, with struts
      for (const x of [62.2, 65.0, 67.8, 70.6]) {
        box(x - 0.26, x + 0.26, 34.95, 35.6, -9.0, -2.4, TIMBER);
        const fz = -5.2, fy = Math.min(gy(x, fz), 34.6) - 0.8, tz = -2.6, ty = 35.0, L = Math.hypot(ty - fy, tz - fz);
        put(new THREE.BoxGeometry(0.36, L, 0.36).rotateX(Math.atan2(tz - fz, ty - fy)).translate(x, (fy + ty) / 2, (fz + tz) / 2), TIMBER, 0.9);
      }
    }

    // ---- the balcony: a timber deck out from the house's upper floor, half over the drop, on three stout beams (two braced back to the wall); railed. Not walkable (nothing reaches it).
    {
      const bx0 = 54.6, bx1 = 60.9, bz0 = -14.4, bz1 = -5.5, by = 37.3;
      box(bx0, bx1, by - 0.35, by, bz0, bz1, TIMBER, 1.08);
      for (let x = bx0 + 0.55; x < bx1 - 0.2; x += 0.6) box(x - 0.01, x + 0.01, by, by + 0.012, bz0, bz1, C.BROWN, 0.8);
      box(bx0 - 0.1, bx1, by - 0.7, by - 0.35, bz0, bz1 + 0.1, RED);
      box(bx0 - 0.12, bx1, by - 0.74, by - 0.7, bz0, bz1 + 0.12, GOLD);
      for (const x of [55.3, 58.0, 60.2]) box(x - 0.25, x + 0.25, by - 1.1, by - 0.7, -14.0, bz1 + 0.6, TIMBER);
      for (const x of [55.3, 60.2]) {
        const fz = -13.45, fy = 33.5, tz = -9.4, ty = by - 1.05, L = Math.hypot(ty - fy, tz - fz);
        put(new THREE.BoxGeometry(0.34, L, 0.34).rotateX(Math.atan2(tz - fz, ty - fy)).translate(x, (fy + ty) / 2, (fz + tz) / 2), TIMBER, 0.9);
      }
      const brail = (ax: number, az: number, bx: number, bz: number) => {
        const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 1.9)), yaw = -Math.atan2(bz - az, bx - ax);
        for (let i = 0; i <= n; i++) { const x = lerp(ax, bx, i / n), z = lerp(az, bz, i / n); box(x - 0.08, x + 0.08, by, by + 1.15, z - 0.08, z + 0.08, TIMBER); put(new THREE.SphereGeometry(0.12, 6, 4).translate(x, by + 1.2, z), GOLD); }
        put(new THREE.BoxGeometry(len, 0.1, 0.14).rotateY(yaw).translate((ax + bx) / 2, by + 1.1, (az + bz) / 2), TIMBER);
        put(new THREE.BoxGeometry(len, 0.55, 0.05).rotateY(yaw).translate((ax + bx) / 2, by + 0.45, (az + bz) / 2), RED);
        put(new THREE.BoxGeometry(len, 0.05, 0.07).rotateY(yaw).translate((ax + bx) / 2, by + 0.75, (az + bz) / 2), GOLD);
      };
      brail(bx0 + 0.1, bz0 + 0.1, bx0 + 0.1, bz1 - 0.1);
      brail(bx0 + 0.1, bz1 - 0.1, bx1 - 0.05, bz1 - 0.1);
      // its door and windows in the house's upper wall (facing the valley)
      const hf: Face = { ax: 'z', s: 1, at: -14.35 };
      door(hf, 57.6, by, 1.5, 1.55, RED);
      for (const [u, i] of [[55.9, 0], [59.3, 1]] as const) rabsel(hf, u, by + 0.35, 1.1, 1.1, TONES[(i + 1) % 3], false);
    }

    // ---- gold ornaments on the main shrine's roof: a gyaltshen at each front corner of the lower golden roof, pinnacles at the back corners
    for (const z of [-27.1, -14.4]) gyaltshen(53.95, 40.25, z);
    for (const z of [-27.1, -14.4]) pinnacle(69.0, 40.1, z, 0.9);
  };

  /** The camera's hidden blockers for the new masses (one merged mesh). */
  const finish = () => {
    if (!blockers.length) return;
    const g = mergeGeometries(blockers);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    m.visible = false; m.userData.dynamic = true; m.name = 'cliff-temple-camera-dzong';
    m.position.set(CAVE_FALLS.x, 0, CAVE_FALLS.z); m.rotation.y = CAVE_FALLS.yaw;
    ctx.scene.add(m); m.updateMatrixWorld(); ctx.cameraBlockers.push(m);
  };
  return { rabsel, smallWin, cornice, build, finish };
}
