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
const TONES = [C.RED, C.RED, C.RED];
/** How far the right wing and its balcony were let down from where they were first built (asked at world −233.1, 46.2, −54.7: lower). */
export const WING_DROP = 1; // (the painted frames: red, blue and green once; all red now, as asked)
/**
 * The temple behind the tower (asked for: 20 by 10 m, long north–south, at the end of a path from a new door in the
 * tower's back), on the terrace cut into the rock there (cliffTemple.ts's TERRACE), falls' frame, as drawn before it
 * was turned (NT_TURN): its stone plinth (`x0..x1`, `z0..z1`, its top), the walls' foot inside it (20 by 10), the
 * terrace's flagstones' top (`floor`), the path's start at the tower's door (`x0`, `cz`; its half-width and top), and
 * the step up onto the plinth.
 */
export const NORTH_TEMPLE = {
  x0: 87.6, x1: 108.4, z0: -26.2, z1: -15.4, top: 37.6, walls: { x0: 88, x1: 108, z0: -25.8, z1: -15.8 }, floor: 37.06,
  path: { x0: 77.5, cz: -20.8, half: 1.3, top: 37.14 }, step: { x0: 87.1, x1: 87.6, top: 37.37 },
} as const;
/**
 * The house past the temple's north end (asked for at world −239.9, 50.2, −96.3: 10 by 10 m, a metre on from it, a
 * little taller), as drawn like the temple and turned with it: its plinth (a metre from the temple's), its walls' foot
 * (10 by 10), how high its walls stand, and its door's step (on its west side, the terrace's walk).
 */
export const NORTH_HOUSE = {
  x0: 109.4, x1: 120.2, z0: -26.2, z1: -15.4, top: 37.6, walls: { x0: 109.8, x1: 119.8, z0: -25.8, z1: -15.8 }, hw: 10.0, // (3 m taller than first built, asked at world −235.6, 55.9, −98.5)
  /** Its west section, joined on (asked for there: 10 m on, on its west, the hill's side, standing 3 m higher, as tall): on a level cut into the hill at `ground`, its podium's top `top`. */
  wing: { z0: -36.2, walls: { z0: -35.8, z1: -25.8 }, top: 40.6, ground: 40 },
} as const;
/**
 * The temple turned 30° clockwise, seen from above, about its middle (asked for): its north end toward the valley,
 * its door to the south-west. (About its middle: the rock rim on its east falls to the gorge a few metres on, so
 * turned about its door or the path it would have stood out over the drop.)
 */
export const NT_TURN = { cx: 98, cz: -20.8, deg: 30 } as const;
const NT_C = Math.cos((NT_TURN.deg * Math.PI) / 180), NT_S = Math.sin((NT_TURN.deg * Math.PI) / 180);
/** From the temple as drawn (NORTH_TEMPLE's numbers) to where it stands, turned. */
export const ntOut = (x: number, z: number): [number, number] => { const dx = x - NT_TURN.cx, dz = z - NT_TURN.cz; return [NT_TURN.cx + NT_C * dx - NT_S * dz, NT_TURN.cz + NT_S * dx + NT_C * dz]; };
/** And back: where a point is in the temple as drawn. */
export const ntIn = (x: number, z: number): [number, number] => { const dx = x - NT_TURN.cx, dz = z - NT_TURN.cz; return [NT_TURN.cx + NT_C * dx + NT_S * dz, NT_TURN.cz - NT_S * dx + NT_C * dz]; };
/** The same turn for geometry built as drawn. */
const NT_MATRIX = new THREE.Matrix4().makeTranslation(NT_TURN.cx, 0, NT_TURN.cz)
  .multiply(new THREE.Matrix4().makeRotationY((-NT_TURN.deg * Math.PI) / 180)).multiply(new THREE.Matrix4().makeTranslation(-NT_TURN.cx, 0, -NT_TURN.cz));
/**
 * The path from the tower's door to the temple's step, now the door looks south-west: a landing at the tower's door
 * (`landing`, square to the tower), the path leaving it north-west, straight, then sweeping round to the right
 * (radius `r`) to meet the step square on. `pts`: along its middle, about every 0.25 m.
 */
export const NORTH_PATH = (() => {
  const P = NORTH_TEMPLE.path, landing = { x0: P.x0, x1: P.x0 + 2.8, z0: P.cz - 1.4, z1: P.cz + 1.4, top: P.top + 0.01 };
  const a0: [number, number] = [(landing.x0 + landing.x1) / 2, P.cz], end = ntOut(NORTH_TEMPLE.step.x0, P.cz), dx = end[0] - a0[0], dz = end[1] - a0[1];
  // a heading of `al` west of north, a length `L`, then a right turn of radius `r` through al + 30 degrees: solved for r with al chosen
  const al = (55 * Math.PI) / 180, ca = Math.cos(al), sa = Math.sin(al), A = NT_C - ca, B = NT_S + sa; // (the arc's own run: r * (B, -A) in x, z)
  const r = (dx * sa + dz * ca) / (B * sa - A * ca), L = (dx - r * B) / ca;
  const pts: [number, number][] = [], step = 0.25, arcLen = r * (al + (NT_TURN.deg * Math.PI) / 180);
  const n1 = Math.max(1, Math.round(L / step)), n2 = Math.max(2, Math.round(arcLen / step));
  for (let i = 0; i <= n1; i++) pts.push([a0[0] + (ca * L * i) / n1, a0[1] - (sa * L * i) / n1]);
  const s0 = pts[pts.length - 1], cx = s0[0] + r * sa, cz = s0[1] + r * ca; // (the arc's centre: to the right of the heading)
  for (let i = 1; i <= n2; i++) { const h = -al + ((al + (NT_TURN.deg * Math.PI) / 180) * i) / n2; pts.push([cx + r * Math.sin(h), cz - r * Math.cos(h)]); } // (heading h: the point r back from the centre, square to it)
  return { pts, half: P.half, top: P.top, landing, r };
})();

type Put = (g: THREE.BufferGeometry, base: number, shade?: number) => void;
type BoxF = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, base: number, shade?: number) => void;
export interface Kit {
  ctx: WorldContext; put: Put; box: BoxF; circle: (lx: number, lz: number, r: number) => void; gy: (lx: number, lz: number) => number;
  frus: (cx: number, cz: number, y: number, h: number, wb: number, db: number, wt: number, dt: number, base: number) => void;
  /** While set, everything put, every circle and height asked is moved by it first (the north temple, built as drawn, then turned). */
  frame: { m: THREE.Matrix4 | null };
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
    const o = 0.56, cols = [RED, RED, RED, GOLD]; // (the bracket tips: red with every fourth gold; there was blue and green, all red now, as asked)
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
  /** A gold roof's eave lip, a deeper gold (so a gold roof's edge and its tiers read apart). */
  const GOLD_EDGE = 0xa8761a;
  /** A low-pitched roof with wide eaves over a rectangle (its band's outer size, base at `y`), dark (or `col`), its edge trimmed in gold; the ridge runs along the longer side. Returns the ridge's top. */
  const roofHip = (cx: number, cz: number, y: number, w: number, d: number, h: number, col = ROOF) => {
    const e = 1.2, trim = col === ROOF ? GOLD : GOLD_EDGE;
    frus(cx, cz, y, 0.3, w + 2 * e, d + 2 * e, w + 1.1, d + 1.1, col);
    const long = Math.max(w, d), short = Math.min(w, d), wt = w >= d ? long - short + 0.7 : 0.7, dt = w >= d ? 0.7 : long - short + 0.7;
    frus(cx, cz, y + 0.28, h, w + 1.1, d + 1.1, wt, dt, col);
    const eo = e + 0.04;
    box(cx - w / 2 - eo, cx + w / 2 + eo, y, y + 0.08, cz - d / 2 - eo, cz - d / 2 - eo + 0.1, trim);
    box(cx - w / 2 - eo, cx + w / 2 + eo, y, y + 0.08, cz + d / 2 + eo - 0.1, cz + d / 2 + eo, trim);
    box(cx - w / 2 - eo, cx - w / 2 - eo + 0.1, y, y + 0.08, cz - d / 2 - eo, cz + d / 2 + eo, trim);
    box(cx + w / 2 + eo - 0.1, cx + w / 2 + eo, y, y + 0.08, cz - d / 2 - eo, cz + d / 2 + eo, trim);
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
  const keepOut = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    blockers.push(k.frame.m ? g.applyMatrix4(k.frame.m) : g);
  };
  /**
   * A slab along a line of points (`mid`, x, z), from `o0` to `o1` out from it (positive: on its right, going along),
   * `y0..y1`: a curved strip with its top, sides and ends (a path's stones, its kerbs).
   */
  const strip = (mid: [number, number][], o0: number, o1: number, y0: number, y1: number, col: number, shade = 1) => {
    const n = mid.length, A: THREE.Vector3[] = [], B: THREE.Vector3[] = [], pos: number[] = [];
    if (n < 2) return;
    for (let i = 0; i < n; i++) {
      const a = mid[Math.max(0, i - 1)], b = mid[Math.min(n - 1, i + 1)], tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1, nx = -tz / l, nz = tx / l;
      A.push(new THREE.Vector3(mid[i][0] + nx * o0, 0, mid[i][1] + nz * o0)); B.push(new THREE.Vector3(mid[i][0] + nx * o1, 0, mid[i][1] + nz * o1));
    }
    const up = (v: THREE.Vector3, y: number) => v.clone().setY(y), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    const tri = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, want: THREE.Vector3) => {
      const flip = e1.subVectors(q, p).cross(e2.subVectors(r, p)).dot(want) < 0;
      for (const v of flip ? [p, r, q] : [p, q, r]) pos.push(v.x, v.y, v.z);
    };
    const quad = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, t: THREE.Vector3, want: THREE.Vector3) => { tri(p, q, r, want); tri(p, r, t, want); };
    const UP = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n - 1; i++) {
      quad(up(A[i], y1), up(B[i], y1), up(B[i + 1], y1), up(A[i + 1], y1), UP);
      quad(up(A[i], y0), up(A[i + 1], y0), up(A[i + 1], y1), up(A[i], y1), A[i].clone().sub(B[i]));
      quad(up(B[i], y0), up(B[i + 1], y0), up(B[i + 1], y1), up(B[i], y1), B[i].clone().sub(A[i]));
    }
    const ends: [number, number, number][] = [[0, 0, 1], [n - 1, n - 1, n - 2]];
    for (const [i, a, b] of ends) {
      const out = new THREE.Vector3(mid[a][0] - mid[b][0], 0, mid[a][1] - mid[b][1]);
      quad(up(A[i], y0), up(B[i], y0), up(B[i], y1), up(A[i], y1), out);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    put(g, col, shade);
  };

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

    // ---- the tall block (the tower), behind the house: four floors of rabsel under a kemar, three tiers of gold roof over it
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
      // (the back, the world's north: its foot buried to the terrace behind it, 37 m; the middle bay a door out onto it,
      // asked for: the slits that were under the terrace's level gone)
      [-25.4, -20.8, -16.2].forEach((u, i) => { if (u === NORTH_TEMPLE.path.cz) door(b.E, u, NORTH_TEMPLE.floor, 1.7, 3.0, RED); else rabsel(b.E, u, 38.4, 1.4, 1.5, TONES[(i + 1) % 3]); rabsel(b.E, u, 42.3, 1.4, 1.7, TONES[(i + 2) % 3]); });
      cornice(cx, cz, w + 0.16, d + 0.16, b.top);
      // its roof (asked for, after a photo of the cliffside temples' golden roofs: three gold eaves, and taller, room for
      // windows): three tiers of gold, a storey with windows under each of the upper two, a gold finial on top. It was one dark hip roof.
      /** A tier: its eave's lip (deeper gold) out `e` m round a `w0` by `d0` band at `y`, and its gold slope up `h` m to `wt` by `dt`. Returns its top. */
      const eaves = (y: number, w0: number, d0: number, e: number, h: number, wt: number, dt: number) => {
        frus(cx, cz, y, 0.26, w0 + 2 * e, d0 + 2 * e, w0 + 2 * e - 0.25, d0 + 2 * e - 0.25, GOLD_EDGE);
        frus(cx, cz, y + 0.24, h, w0 + 2 * e - 0.25, d0 + 2 * e - 0.25, wt, dt, GOLD);
        return y + 0.24 + h;
      };
      const y1 = eaves(b.top, w + 0.16, d + 0.16, 1.2, 1.0, 5.6, 9.0);
      const s2 = block(cx, cz, 5.0, 8.4, y1, 1.6, 0.5); // (the first storey up: three windows each long side, two at each end)
      for (const f of [s2.W, s2.E]) for (const u of [cz - 2.6, cz, cz + 2.6]) smallWin(f, u, y1 + 0.3, RED);
      for (const f of [s2.S, s2.N]) for (const u of [cx - 1.2, cx + 1.2]) smallWin(f, u, y1 + 0.3, RED);
      medals(s2.S, cx - 2.1, cx + 2.1, s2.band);
      medals(s2.W, cz - 3.8, cz + 3.8, s2.band);
      medals(s2.E, cz - 3.8, cz + 3.8, s2.band);
      cornice(cx, cz, 5.16, 8.56, s2.top);
      const y2 = eaves(s2.top, 5.16, 8.56, 1.0, 0.85, 3.6, 4.0);
      const s3 = block(cx, cz, 3.0, 3.4, y2, 1.45, 0.4); // (the lantern on top: a window each side)
      for (const f of [s3.W, s3.E]) smallWin(f, cz, y2 + 0.16, RED);
      for (const f of [s3.S, s3.N]) smallWin(f, cx, y2 + 0.16, RED);
      const y3 = eaves(s3.top, 3.16, 3.56, 0.85, 1.35, 0.4, 0.4);
      put(new THREE.CylinderGeometry(0.5, 0.28, 0.24, 10).translate(cx, y3 + 0.02, cz), GOLD); // (the finial: a lotus, a vase, a spire)
      pinnacle(cx, y3 + 0.12, cz, 1.9);
      keepOut(cx - w / 2 - 0.9, cx + w / 2 + 0.9, y0, y3 + 2.8, cz - d / 2 - 0.9, cz + d / 2 + 0.9);
      // out of the walls (the west side is the house's)
      for (let x = cx - w / 2 + 0.4; x <= cx + w / 2 + 0.5; x += 0.8) { circle(x, cz - d / 2 - 0.75, 0.45); circle(x, cz + d / 2 + 0.8, 0.45); }
      for (let z = cz - d / 2; z <= cz + d / 2; z += 0.8) circle(cx + w / 2 + 0.8, z, 0.45);
    }

    // ---- the right wing (a red roof): reaches out over the drop, joined to the tall block behind it and to the house's roofs (no slot between)
    {
      const cx = 66.75, w = 11.5, z0 = -17.2, z1 = -2.8, cz = (z0 + z1) / 2, d = z1 - z0, dn = WING_DROP, yb = 37.2 - dn, hw = 5.2, hb = 1.0;
      frus(cx, cz, 35.6 - dn, 1.6, w + 1.3, d + 1.3, w + 0.5, d + 0.5, STONE);
      const b = block(cx, cz, w, d, yb, hw, hb);
      medals(b.W, z0 + 3.4, z1 - 0.8, b.band);
      medals(b.S, cx - w / 2 + 0.8, cx + w / 2 - 0.8, b.band);
      medals(b.E, -14 + 0.8, z1 - 0.8, b.band);
      [63.3, 66.75, 70.2].forEach((u, i) => { rabsel(b.S, u, 38.3 - dn, 1.5, 1.7, TONES[i % 3]); smallWin(b.S, u, 40.9 - dn, TONES[(i + 1) % 3]); });
      [-11.2, -6.6].forEach((u, i) => { rabsel(b.E, u, 38.3 - dn, 1.5, 1.7, TONES[(i + 1) % 3]); smallWin(b.E, u, 40.9 - dn, TONES[i % 3]); });
      door(b.W, -9.6, 37.3 - dn, 1.6, 3.1, RED);
      [-12.6, -6.4].forEach((u, i) => rabsel(b.W, u, 38.3 - dn, 1.4, 1.7, TONES[(i + 2) % 3]));
      cornice(cx, cz, w + 0.16, d + 0.16, b.top);
      const r = roofHip(cx, cz, b.top, w + 0.16, d + 0.16, 2.0, 0xa8352a); // (red, the house's roofs' red, its lip a deep gold: asked for; it was gold, and dark before that)
      const ridge = (r.dt - 0.7) / 2;
      pinnacle(cx, r.top - 0.05, cz + ridge, 1);
      pinnacle(cx, r.top - 0.05, cz - ridge, 1);
      put(new THREE.CylinderGeometry(0.07, 0.09, 1.2, 6).translate(cx, r.top + 0.55, cz), GOLD);
      put(new THREE.SphereGeometry(0.25, 8, 6).translate(cx, r.top + 1.1, cz), GOLD, 1.05);
      keepOut(cx - w / 2 - 1.4, cx + w / 2 + 1.4, 35.2 - dn, r.top + 1.5, z0 - 0.5, z1 + 1.4);
      // the podium: stone from the platform up under the wing's back, its front the rock's own
      box(60.5, 73, 30.3, 35.8 - dn, -13.4, -11.6, STONE, 0.88);
      box(60.5, 73, 35.8 - dn, 37.4 - dn, -13.4, -11.6, STONE, 1.0);
      for (let z = -13.5; z <= -11.9; z += 0.5) circle(60.1, z, 0.4);
      // the front third out over the drop on stout timber beams let into the rock, with struts
      for (const x of [62.2, 65.0, 67.8, 70.6]) {
        box(x - 0.26, x + 0.26, 34.95 - dn, 35.6 - dn, -9.0, -2.4, TIMBER);
        const fz = -5.2, fy = Math.min(gy(x, fz), 34.6 - dn) - 0.8, tz = -2.6, ty = 35.0 - dn, L = Math.hypot(ty - fy, tz - fz);
        put(new THREE.BoxGeometry(0.36, L, 0.36).rotateX(Math.atan2(tz - fz, ty - fy)).translate(x, (fy + ty) / 2, (fz + tz) / 2), TIMBER, 0.9);
      }
    }

    // ---- the balcony: a timber deck out from the house's upper floor, half over the drop, on three stout beams (two braced back to the wall); railed. Not walkable (nothing reaches it).
    {
      const bx0 = 54.6, bx1 = 60.9, bz0 = -14.4, bz1 = -5.5, by = 37.3 - WING_DROP; // (1 m lower with the wing, its door onto it: asked; lower still and it sits on the side door's penthouse under it)
      box(bx0, bx1, by - 0.35, by, bz0, bz1, TIMBER, 1.08);
      for (let x = bx0 + 0.55; x < bx1 - 0.2; x += 0.6) box(x - 0.01, x + 0.01, by, by + 0.012, bz0, bz1, C.BROWN, 0.8);
      box(bx0 - 0.1, bx1, by - 0.7, by - 0.35, bz0, bz1 + 0.1, RED);
      box(bx0 - 0.12, bx1, by - 0.74, by - 0.7, bz0, bz1 + 0.12, GOLD);
      for (const x of [55.3, 58.0, 60.2]) box(x - 0.25, x + 0.25, by - 1.1, by - 0.7, -14.0, bz1 + 0.6, TIMBER);
      for (const x of [55.3, 60.2]) {
        const fz = -13.45, fy = 33.5 - WING_DROP, tz = -9.4, ty = by - 1.05, L = Math.hypot(ty - fy, tz - fz);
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

    // ---- behind the tower, on the terrace cut into the rock: the path from the tower's back door, and the temple at its end
    // (asked for: a path of 10 m, a temple of 20 by 10 m long north–south; then turned 30 degrees clockwise about its
    // middle, so the path, now about 14 m, swings out to the north-west and round to its door). Seen from outside for
    // now: its door shut, no hall inside.
    {
      const N = NORTH_TEMPLE, P = N.path, Wl = N.walls, fl = N.floor, W = NORTH_PATH, pts = W.pts;
      // the landing at the tower's door, square to the tower
      const Ld = W.landing;
      box(Ld.x0, Ld.x1, fl - 0.1, Ld.top, Ld.z0, Ld.z1, 0xb9b0a0, 1.06);
      // the path: dressed slabs a hand over the flagstones, about 1.2 m each along its curve, kerbs either side (from
      // where it leaves the landing)
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const total = cum[cum.length - 1];
      const at = (sv: number): [number, number] => {
        let i = 1;
        while (i < pts.length - 1 && cum[i] < sv) i++;
        const f = (sv - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
        return [lerp(pts[i - 1][0], pts[i][0], f), lerp(pts[i - 1][1], pts[i][1], f)];
      };
      const span = (s0: number, s1: number) => [at(s0), ...pts.filter((_, i) => cum[i] > s0 + 0.01 && cum[i] < s1 - 0.01), at(s1)];
      const ns = Math.round(total / 1.2);
      for (let i = 0; i < ns; i++) strip(span((total * i) / ns + 0.02, (total * (i + 1)) / ns - 0.02), -(W.half - 0.2), W.half - 0.2, fl - 0.1, W.top, 0xb9b0a0, i % 2 ? 0.95 : 1.03);
      const kerb = span(1.1, total);
      strip(kerb, W.half - 0.2, W.half, fl - 0.1, W.top + 0.06, STONE, 0.9);
      strip(kerb, -W.half, -(W.half - 0.2), fl - 0.1, W.top + 0.06, STONE, 0.9);
      // the rest as drawn, long north–south, turned by the kit's frame: the step up onto the plinth, the plinth, the
      // temple, the circles round its walls and the camera's box
      k.frame.m = NT_MATRIX;
      box(N.step.x0, N.step.x1 + 0.05, fl - 0.1, N.step.top, P.cz - P.half, P.cz + P.half, STONE, 0.96);
      // the plinth: dressed stone, its top course a shade lighter
      box(N.x0, N.x1, fl - 0.2, N.top - 0.1, N.z0, N.z1, STONE, 0.9);
      box(N.x0 - 0.04, N.x1 + 0.04, N.top - 0.1, N.top, N.z0 - 0.04, N.z1 + 0.04, STONE, 1.05);
      // the walls: battered whitewash, the kemar band; two storeys of windows
      const hw = 6.2, hb = 1.0, bt = BATTER * hw, cx = (Wl.x0 + Wl.x1) / 2, cz = (Wl.z0 + Wl.z1) / 2, w = Wl.x1 - Wl.x0 - 2 * bt, d = Wl.z1 - Wl.z0 - 2 * bt, yb = N.top;
      const b = block(cx, cz, w, d, yb, hw, hb), lo = yb + 1.3, hi = yb + 3.9;
      door(b.W, cz, yb, 2.0, 3.2, RED); // (its front, to the path and the tower: the door, shut)
      for (const u of [cz - 2.7, cz + 2.7]) smallWin(b.W, u, lo, RED);
      for (const u of [cz - 2.9, cz, cz + 2.9]) rabsel(b.W, u, hi, 1.4, 1.5, RED);
      for (const u of [cz - 2.6, cz + 2.6]) smallWin(b.E, u, lo, RED);
      for (const u of [cz - 2.9, cz, cz + 2.9]) rabsel(b.E, u, hi, 1.4, 1.5, RED);
      for (const f of [b.S, b.N]) for (const u of [-7.2, -3.6, 0, 3.6, 7.2]) { smallWin(f, cx + u, lo, RED); rabsel(f, cx + u, hi, 1.5, 1.6, RED); }
      medals(b.W, cz - d / 2 + 0.7, cz + d / 2 - 0.7, b.band);
      medals(b.E, cz - d / 2 + 0.7, cz + d / 2 - 0.7, b.band);
      medals(b.S, cx - w / 2 + 0.7, cx + w / 2 - 0.7, b.band);
      medals(b.N, cx - w / 2 + 0.7, cx + w / 2 - 0.7, b.band);
      cornice(cx, cz, w + 0.16, d + 0.16, b.top);
      // its roof: red, like the house's and the wing's, gold at the ridge's ends, and on the ridge a little lantern storey
      // under a gold roof and spire (the serto)
      const r = roofHip(cx, cz, b.top, w + 0.16, d + 0.16, 2.4, 0xa8352a), ridge = (r.wt - 0.7) / 2;
      for (const s of [-1, 1]) pinnacle(cx + s * ridge, r.top - 0.05, cz, 1);
      box(cx - 1.25, cx + 1.25, r.top - 0.9, r.top + 0.75, cz - 1.25, cz + 1.25, WHITE);
      box(cx - 1.33, cx + 1.33, r.top + 0.75, r.top + 1.05, cz - 1.33, cz + 1.33, MAROON);
      for (const f of [{ ax: 'x', s: -1, at: cx - 1.25 }, { ax: 'x', s: 1, at: cx + 1.25 }, { ax: 'z', s: -1, at: cz - 1.25 }, { ax: 'z', s: 1, at: cz + 1.25 }] as Face[]) fbox(f, (f.ax === 'z' ? cx : cz) - 0.35, (f.ax === 'z' ? cx : cz) + 0.35, r.top - 0.1, r.top + 0.55, 0, 0.04, DARK);
      frus(cx, cz, r.top + 1.05, 0.2, 3.6, 3.6, 3.4, 3.4, GOLD_EDGE);
      frus(cx, cz, r.top + 1.23, 1.0, 3.4, 3.4, 0.3, 0.3, GOLD);
      pinnacle(cx, r.top + 2.15, cz, 1.2);
      keepOut(cx - w / 2 - 0.9, cx + w / 2 + 0.9, fl, r.top + 3.5, cz - d / 2 - 0.9, cz + d / 2 + 0.9);
      // nobody walks into its walls (the door is shut): circles round their foot
      for (let x = Wl.x0; x <= Wl.x1 + 0.01; x += 0.8) { circle(x, Wl.z0 - 0.45, 0.45); circle(x, Wl.z1 + 0.45, 0.45); }
      for (let z = Wl.z0; z <= Wl.z1 + 0.01; z += 0.8) { circle(Wl.x0 - 0.45, z, 0.45); circle(Wl.x1 + 0.45, z, 0.45); }
      // the house past its north end (NORTH_HOUSE), built as the temple is: the plinth, battered whitewash under the
      // kemar, two rows of windows each side (a row of slits low, rabsel over them), a red roof (square, so it rises to
      // a point) and on it the lantern storey under a gold roof and spire; its door, shut, to the walk on its west
      {
        const H = NORTH_HOUSE, Hw = H.walls, bt2 = BATTER * H.hw, hx = (Hw.x0 + Hw.x1) / 2, hz = (Hw.z0 + Hw.z1) / 2, w2 = Hw.x1 - Hw.x0 - 2 * bt2, d2 = Hw.z1 - Hw.z0 - 2 * bt2;
        box(H.x0, H.x1, fl - 0.2, H.top - 0.1, H.z0, H.z1, STONE, 0.9);
        box(H.x0 - 0.04, H.x1 + 0.04, H.top - 0.1, H.top, H.z0 - 0.04, H.z1 + 0.04, STONE, 1.05);
        box(H.x1 - 0.05, H.x1 + 0.5, fl - 0.1, N.step.top, hz - 1.4, hz + 1.4, STONE, 0.96); // (the step up at its door)
        const b2 = block(hx, hz, w2, d2, H.top, H.hw, 1.0), lo2 = H.top + 1.3, hi2 = H.top + 4.2, top2 = H.top + 7.4;
        // (its west face is the west section's: no windows there; its door, shut, on its north end, the terrace's room there)
        door(b2.E, hz, H.top, 2.0, 3.2, RED);
        for (const u of [hz - 2.7, hz + 2.7]) smallWin(b2.E, u, lo2, RED);
        for (const f of [b2.S, b2.W]) for (const u of [-2.7, 0, 2.7]) smallWin(f, (f.ax === 'z' ? hx : hz) + u, lo2, RED);
        for (const f of [b2.S, b2.W, b2.E]) for (const u of [-2.9, 0, 2.9]) { rabsel(f, (f.ax === 'z' ? hx : hz) + u, hi2, 1.4, 1.6, RED); rabsel(f, (f.ax === 'z' ? hx : hz) + u, top2, 1.4, 1.7, RED); }
        medals(b2.S, hx - w2 / 2 + 0.7, hx + w2 / 2 - 0.7, b2.band);
        for (const f of [b2.W, b2.E]) medals(f, hz - d2 / 2 + 0.7, hz + d2 / 2 - 0.7, b2.band);
        cornice(hx, hz, w2 + 0.16, d2 + 0.16, b2.top);
        const r2 = roofHip(hx, hz, b2.top, w2 + 0.16, d2 + 0.16, 2.6, 0xa8352a);
        box(hx - 1.25, hx + 1.25, r2.top - 0.9, r2.top + 0.75, hz - 1.25, hz + 1.25, WHITE);
        box(hx - 1.33, hx + 1.33, r2.top + 0.75, r2.top + 1.05, hz - 1.33, hz + 1.33, MAROON);
        for (const f of [{ ax: 'x', s: -1, at: hx - 1.25 }, { ax: 'x', s: 1, at: hx + 1.25 }, { ax: 'z', s: -1, at: hz - 1.25 }, { ax: 'z', s: 1, at: hz + 1.25 }] as Face[]) fbox(f, (f.ax === 'z' ? hx : hz) - 0.35, (f.ax === 'z' ? hx : hz) + 0.35, r2.top - 0.1, r2.top + 0.55, 0, 0.04, DARK);
        frus(hx, hz, r2.top + 1.05, 0.2, 3.6, 3.6, 3.4, 3.4, GOLD_EDGE);
        frus(hx, hz, r2.top + 1.23, 1.0, 3.4, 3.4, 0.3, 0.3, GOLD);
        pinnacle(hx, r2.top + 2.15, hz, 1.2);
        keepOut(hx - w2 / 2 - 0.9, hx + w2 / 2 + 0.9, fl, r2.top + 3.5, hz - d2 / 2 - 0.9, hz + d2 / 2 + 0.9);
        for (let x = Hw.x0; x <= Hw.x1 + 0.01; x += 0.8) { circle(x, Hw.z0 - 0.45, 0.45); circle(x, Hw.z1 + 0.45, 0.45); }
        for (let z = Hw.z0; z <= Hw.z1 + 0.01; z += 0.8) { circle(Hw.x0 - 0.45, z, 0.45); circle(Hw.x1 + 0.45, z, 0.45); }
        // its west section: a stone podium from the terrace up to 3 m over the house's floor, on a level cut into the hill
        // (cliffTemple.ts), and on it walls as tall as the house's, three rows of windows on its three open sides, its own
        // red roof (to a point, a gold finial on it), 3 m over the house's
        {
          const G = H.wing, gz = (G.walls.z0 + G.walls.z1) / 2, gd = G.walls.z1 - G.walls.z0 - 2 * bt2;
          box(H.x0, H.x1, fl - 0.2, G.top - 0.1, G.z0, Hw.z0 + 0.05, STONE, 0.9);
          box(H.x0 - 0.04, H.x1 + 0.04, G.top - 0.1, G.top, G.z0 - 0.04, Hw.z0 + 0.05, STONE, 1.05);
          const b3 = block(hx, gz, w2, gd, G.top, H.hw, 1.0);
          for (const f of [b3.N, b3.W, b3.E]) for (const u of [-2.7, 0, 2.7]) smallWin(f, (f.ax === 'z' ? hx : gz) + u, G.top + 1.3, RED);
          for (const f of [b3.N, b3.W, b3.E]) for (const u of [-2.9, 0, 2.9]) { rabsel(f, (f.ax === 'z' ? hx : gz) + u, G.top + 4.2, 1.4, 1.6, RED); rabsel(f, (f.ax === 'z' ? hx : gz) + u, G.top + 7.4, 1.4, 1.7, RED); }
          medals(b3.N, hx - w2 / 2 + 0.7, hx + w2 / 2 - 0.7, b3.band);
          for (const f of [b3.W, b3.E]) medals(f, gz - gd / 2 + 0.7, gz + gd / 2 - 0.7, b3.band);
          cornice(hx, gz, w2 + 0.16, gd + 0.16, b3.top);
          const r3 = roofHip(hx, gz, b3.top, w2 + 0.16, gd + 0.16, 2.6, 0xa8352a);
          put(new THREE.CylinderGeometry(0.5, 0.28, 0.24, 10).translate(hx, r3.top - 0.02, gz), GOLD);
          pinnacle(hx, r3.top + 0.08, gz, 1.3);
          keepOut(hx - w2 / 2 - 0.9, hx + w2 / 2 + 0.9, fl, r3.top + 2.5, gz - gd / 2 - 0.9, Hw.z0);
          for (let x = H.x0; x <= H.x1 + 0.01; x += 0.8) circle(x, G.z0 - 0.45, 0.45);
          for (let z = G.z0; z <= Hw.z0; z += 0.8) { circle(H.x0 - 0.45, z, 0.45); circle(H.x1 + 0.45, z, 0.45); }
        }
      }
      k.frame.m = null;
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
