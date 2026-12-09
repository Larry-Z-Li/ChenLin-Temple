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
/**
 * How far the right wing (the hanging temple) stands below where it was first built. It was let down 1 m, then 3.3 to
 * line up with the house; now it's back up, its first floor on the balcony's level (asked at world −228.7, 47.0, −53.4:
 * its first floor matching the porch), and taller (WING_H), its roof still level with the house's.
 */
export const WING_DROP = 0;
/** The house's upper floor (cliffTemple.ts: the house's y1, its upper storey's foot): the balcony's deck, and its doors into the house and the wing. */
export const HOUSE_UPPER = 31 + 0.3 + 4 + 1.1 + 0.8;
/** The house's upper storey's wall (1.9 m first; 5 m taller, asked at world −241.3, 47.0, −44.7: the front three buildings 5 m taller), and the foot of its roofs over the band on it. */
export const HOUSE_UPPER_WALL = 1.9 + 5;
export const HOUSE_EAVE = HOUSE_UPPER + HOUSE_UPPER_WALL + 1.0;
/**
 * A red stripe round the front buildings (the house's upper storey, the wing, the tower) at one height, through the
 * row of windows over the balcony's level, narrower than they are (asked at world −223.7, 41.3, −51.2: across the
 * whole complex). Its foot and top (m).
 */
export const RED_STRIPE = [HOUSE_UPPER + 4.0, HOUSE_UPPER + 3.6 + 2.8] as const; // (thicker, up to the windows' heads, the taller ones' now: asked twice; 0.9 m first, then to 42.7)
export const STRIPE_RED = 0xa8402c;
/** The circles on the red bands: their radius (1 m, then "not that big", then 10% smaller) and the yellow ones' colour. */
export const CIRCLE_R = 0.72;
export const CIRCLE_YELLOW = 0xf2c12e;
/** How far the front buildings' roofs (the house's, the wing's, the tower's lowest tier) reach out past their walls: further, asked (1.2 m first). */
export const EAVE_OUT = 2.0;
/** The house's roof's height over its walls' corners (its eaves reach further now): where the gyaltshen and the pinnacles there stand. */
export const ROOF_CORNER_Y = HOUSE_UPPER + HOUSE_UPPER_WALL + 1.0 + 0.6;
/** The windows in the row over the balcony's level, round the complex: their height (taller, asked: 1.7 m first, 1.5 by the balcony). */
export const UPPER_ROW_H = 2.8;
/** How much taller the tower is than first built (asked with the house: 5 m; then 1.5 more, asked at world −240.4, 63.6, −61.9). */
export const TOWER_TALLER = 5 + 1.5;
/**
 * The temple behind the tower (asked for: 20 by 10 m, long north–south, at the end of a path from a new door in the
 * tower's back), on the terrace cut into the rock there (cliffTemple.ts's TERRACE), falls' frame, as drawn before it
 * was turned (NT_TURN): its stone plinth (`x0..x1`, `z0..z1`, its top), the walls' foot inside it (20 by 10), the
 * terrace's flagstones' top (`floor`), the path's start at the tower's door (`x0`, `cz`; its half-width and top), and
 * the step up onto the plinth.
 */
/**
 * How far everything behind the tower stands over where it was first built (the terrace, its path, the temple and the
 * house on it): raised to the tower's back door at its new height (asked at world −244.6, 46.8, −66.6: the entrance at
 * this level, the path level to it, the walls below covered with terrain, the two temples behind level with it).
 */
export const BACK_RAISE = 9.7;
export const NORTH_TEMPLE = {
  // (1 m nearer the tower than first built, a 2 m crevice between it and the house past it: asked at world −240.8, 57.2, −83.5)
  x0: 86.6, x1: 107.4, z0: -26.2, z1: -15.4, top: 37.6 + BACK_RAISE, walls: { x0: 87, x1: 107, z0: -25.8, z1: -15.8 }, floor: 37.06 + BACK_RAISE,
  path: { x0: 77.5, cz: -20.8, half: 1.3, top: 37.14 + BACK_RAISE }, step: { x0: 86.1, x1: 86.6, top: 37.37 + BACK_RAISE },
} as const;
/**
 * The house past the temple's north end (asked for at world −239.9, 50.2, −96.3: 10 by 10 m, a metre on from it, a
 * little taller), as drawn like the temple and turned with it: its plinth (a metre from the temple's), its walls' foot
 * (10 by 10), how high its walls stand, and its door's step (on its west side, the terrace's walk).
 */
export const NORTH_HOUSE = {
  // (2 m further north than first built: a 4 m crevice between it and the temple, asked at world −236.1, 64.9, −100.9)
  x0: 111.4, x1: 122.2, z0: -26.2, z1: -15.4, top: 37.6 + BACK_RAISE, walls: { x0: 111.8, x1: 121.8, z0: -25.8, z1: -15.8 }, hw: 10.0, // (3 m taller than first built, asked at world −235.6, 55.9, −98.5)
  /** Its west section, joined on (asked for there: 10 m on, on its west, the hill's side, standing 3 m higher, as tall): on a level cut into the hill at `ground`, its podium's top `top`. */
  wing: { z0: -36.2, walls: { z0: -35.8, z1: -25.8 }, top: 40.6 + BACK_RAISE, ground: 40 + BACK_RAISE },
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
  /** A circle that stands only between two heights (a room's walls up a storey, a stair's rail). */
  ring: (lx: number, lz: number, r: number, band: readonly [number, number]) => void;
  /** Ground to walk on over a box of the frame (`f`: its height there, or null), a layer (a floor over another) or not. */
  floorAt: (x0: number, x1: number, z0: number, z1: number, f: (lx: number, lz: number) => number | null, layer: boolean) => void;
  /** An indoor lamp at a point of the frame. */
  lamp: (lx: number, y: number, lz: number, intensity?: number, range?: number) => void;
  /** Cushions to sit on, registered as seats: their middles (frame x, floor y, frame z), all facing `face` (the frame's angle, 0 = +z). */
  cushions: (at: [number, number, number][], face: number) => void;
}
/** An opening through a wall, on its face: along it `u0..u1`, up `y0..y1`. */
export type Hole = [u0: number, u1: number, y0: number, y1: number];
/**
 * A wall face (falls' frame, or the house's): its normal axis, its sign, the wall's coordinate at its top, and how far it
 * leans out lower down. `open`: whether a window or door at (u, y) on it opens into a room (then it's built open, its
 * opening kept in `holes` for the wall to be built round).
 */
export interface Face { ax: 'x' | 'z'; s: 1 | -1; at: number; lean?: (y: number) => number; open?: (u: number, y: number) => boolean; holes?: Hole[] }
/**
 * Pieces of a rectangle (`u0..u1` by `y0..y1`) round the holes through it: in bands between the holes' heights, the
 * stretches of each band no hole covers. (`left`/`right`: the rectangle's ends at a height, where they lean.)
 */
export function aroundHoles(u0: number, u1: number, y0: number, y1: number, holes: Hole[]): [number, number, number, number][] {
  const hs = holes.filter((h) => h[1] > u0 && h[0] < u1 && h[3] > y0 && h[2] < y1).map((h): Hole => [Math.max(u0, h[0]), Math.min(u1, h[1]), Math.max(y0, h[2]), Math.min(y1, h[3])]);
  const ys = [...new Set([y0, y1, ...hs.flatMap((h) => [h[2], h[3]])])].sort((a, b) => a - b), out: [number, number, number, number][] = [];
  for (let i = 0; i < ys.length - 1; i++) {
    const ya = ys[i], yb = ys[i + 1];
    if (yb - ya < 1e-4) continue;
    const cut = hs.filter((h) => h[2] <= ya + 1e-6 && h[3] >= yb - 1e-6).sort((a, b) => a[0] - b[0]);
    let u = u0;
    for (const h of cut) { if (h[0] > u + 1e-4) out.push([u, h[0], ya, yb]); u = Math.max(u, h[1]); }
    if (u1 > u + 1e-4) out.push([u, u1, ya, yb]);
  }
  return out;
}

/** Inside colours: a dado of deep red, an ochre field, a maroon frieze; dark timber ceilings; floor boards. */
export const IN = { DADO: 0x6e1f18, FIELD: 0xb98a3c, CEIL: 0x3a2216, FLOOR: 0x6b4128, PILLAR: 0x8c2a1c } as const;
export function dzongKit(k: Kit) {
  const { ctx, put, box, frus, circle, gy } = k;
  const { WHITE, MAROON, GOLD, BROWN, TIMBER, STONE, DARK, RED, ROOF } = C;
  const BATTER = 0.035; // (a wall's lean in, per metre of height, each side)

  /**
   * A slab on a face: along it `u0..u1`, up `y0..y1`, through from `nIn(y)` to `nOut(y)` (out from the face's line), its
   * ends moved out by `eA(y)`, `eB(y)` (at a block's corners, following its walls' lean): a box, skewed to the lean.
   */
  const slab = (f: Face, u0: number, u1: number, y0: number, y1: number, nIn: (y: number) => number, nOut: (y: number) => number, col: number, eA?: (y: number) => number, eB?: (y: number) => number, shade = 1) => {
    const g = new THREE.BoxGeometry(1, 1, 1), p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) > 0 ? y1 : y0, n = p.getZ(i) > 0 ? nOut(y) : nIn(y), u = p.getX(i) > 0 ? u1 + (eB ? eB(y) : 0) : u0 - (eA ? eA(y) : 0), w = f.at + f.s * n;
      if (f.ax === 'z') p.setXYZ(i, u, y, w); else p.setXYZ(i, w, y, u);
    }
    if ((f.ax === 'z' ? f.s : -f.s) < 0) { const ix = g.index!; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, a); } } // (mirrored: wound back)
    g.computeVertexNormals();
    put(g, col, shade);
  };
  /** A wall on a face, built round the openings in it (its windows' and doors', or `holes`): slabs between them. */
  const wall = (f: Face, u0: number, u1: number, y0: number, y1: number, nIn: (y: number) => number, nOut: (y: number) => number, col: number, eA?: (y: number) => number, eB?: (y: number) => number, shade = 1, holes = f.holes ?? []) => {
    for (const [a, b, ya, yb] of aroundHoles(u0, u1, y0, y1, holes)) slab(f, a, b, ya, yb, nIn, nOut, col, a <= u0 + 1e-6 ? eA : undefined, b >= u1 - 1e-6 ? eB : undefined, shade);
  };
  /** A plain straight wall on a face, `t` thick inward from its line, round its openings. */
  const straight = (f: Face, u0: number, u1: number, y0: number, y1: number, t: number, col = WHITE) => wall(f, u0, u1, y0, y1, () => -t, () => 0, col);
  /**
   * A room's painted inside on a wall (its inner face `t` in from the face's line), round the openings: a deep red dado,
   * a gold line, the ochre field, a gold line, a maroon frieze under the ceiling.
   */
  const paint = (f: Face, u0: number, u1: number, y0: number, y1: number, t: number) => {
    const i = () => -t - 0.03, o = () => -t, dado = Math.min(y0 + 1.2, y1), fr = Math.max(dado + 0.1, y1 - 0.65);
    wall(f, u0, u1, y0, dado, i, o, IN.DADO);
    wall(f, u0, u1, dado, dado + 0.05, () => -t - 0.04, o, GOLD);
    wall(f, u0, u1, dado + 0.05, fr, i, o, IN.FIELD);
    wall(f, u0, u1, fr, fr + 0.05, () => -t - 0.04, o, GOLD);
    wall(f, u0, u1, fr + 0.05, y1, i, o, MAROON);
  };
  /** A slab level in x, z (a floor, a ceiling), `y0..y1`, round holes in it ([x0, x1, z0, z1]: a stairwell). */
  const level = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, col: number, holes: [number, number, number, number][] = [], shade = 1) => {
    for (const [a, b, za, zb] of aroundHoles(x0, x1, z0, z1, holes)) box(a, b, y0, y1, za, zb, col, shade);
  };
  /** A floor of boards (its top `y`) round holes. */
  const boards = (x0: number, x1: number, z0: number, z1: number, y: number, holes: [number, number, number, number][] = []) => level(x0, x1, z0, z1, y - 0.22, y, IN.FLOOR, holes);
  /** A ceiling under `y` (its timber, dark), round holes, with beams across it every `every` m along z (or x). */
  const ceiling = (x0: number, x1: number, z0: number, z1: number, y: number, holes: [number, number, number, number][] = [], alongZ = true, every = 2.4) => {
    level(x0, x1, z0, z1, y - 0.1, y, IN.CEIL, holes);
    const inHole = (x: number, z: number) => holes.some((h) => x > h[0] - 0.2 && x < h[1] + 0.2 && z > h[2] - 0.2 && z < h[3] + 0.2);
    if (alongZ) for (let z = z0 + every / 2; z < z1 - 0.3; z += every) { for (const [a, b] of aroundHoles(x0, x1, z - 0.13, z + 0.13, holes).map((r) => [r[0], r[1]])) if (!inHole((a + b) / 2, z)) box(a, b, y - 0.34, y - 0.1, z - 0.13, z + 0.13, TIMBER, 0.8); }
    else for (let x = x0 + every / 2; x < x1 - 0.3; x += every) { for (const [za, zb] of aroundHoles(z0, z1, x - 0.13, x + 0.13, holes.map((h) => [h[2], h[3], h[0], h[1]] as Hole)).map((r) => [r[0], r[1]])) if (!inHole(x, (za + zb) / 2)) box(x - 0.13, x + 0.13, y - 0.34, y - 0.1, za, zb, TIMBER, 0.8); }
  };
  /** A painted pillar from `y0` to `y1`: a stone base, red shaft with gold bands, a bracket capital (along x and z). */
  const pillar = (x: number, z: number, y0: number, y1: number) => {
    box(x - 0.34, x + 0.34, y0, y0 + 0.2, z - 0.34, z + 0.34, STONE, 0.9);
    put(new THREE.CylinderGeometry(0.22, 0.24, y1 - 0.62 - y0 - 0.2, 8).translate(x, (y0 + 0.2 + y1 - 0.62) / 2, z), IN.PILLAR);
    for (const yy of [y0 + 1.25, y1 - 0.7]) put(new THREE.CylinderGeometry(0.26, 0.26, 0.08, 8).translate(x, yy, z), GOLD);
    box(x - 0.26, x + 0.26, y1 - 0.62, y1 - 0.42, z - 0.75, z + 0.75, TIMBER);
    box(x - 0.75, x + 0.75, y1 - 0.42, y1 - 0.24, z - 0.26, z + 0.26, RED);
    box(x - 0.8, x + 0.8, y1 - 0.24, y1 - 0.2, z - 0.28, z + 0.28, GOLD);
  };
  /**
   * A gilt seated Buddha on a lotus throne, a halo behind, `s` times the ground hall's (about 1.2 m from the throne's foot
   * to the crown), its throne's foot at (x, y, z), facing `face` (0: +z).
   */
  const buddha = (x: number, y: number, z: number, s = 1, face = 0, col = GOLD) => {
    const at = (g: THREE.BufferGeometry, shade = 1) => put(g.scale(s, s, s).rotateY(face).translate(x, y, z), col, shade);
    at(new THREE.CylinderGeometry(0.75, 0.85, 0.22, 12).translate(0, 0.11, 0), 0.95);
    at(new THREE.CylinderGeometry(0.62, 0.7, 0.1, 12).translate(0, 0.27, 0), 1.1);
    at(new THREE.SphereGeometry(1, 10, 6).scale(0.72, 0.2, 0.5).translate(0, 0.42, 0));
    at(new THREE.SphereGeometry(1, 10, 8).scale(0.42, 0.55, 0.3).translate(0, 0.92, 0), 1.05);
    for (const sd of [-1, 1]) at(new THREE.CapsuleGeometry(0.1, 0.45, 3, 6).rotateZ(sd * 0.25).translate(sd * 0.52, 0.78, 0.12), 0.95);
    at(new THREE.SphereGeometry(0.27, 10, 8).translate(0, 1.7, 0), 1.1);
    at(new THREE.SphereGeometry(0.11, 6, 5).translate(0, 2.0, 0), 1.1);
    at(new THREE.CylinderGeometry(0.85, 0.85, 0.05, 16).rotateX(Math.PI / 2).translate(0, 1.45, -0.28), 1.2);
  };
  /** A row of circles from a to b, standing between two heights (`band`): a room's wall, a rail. */
  const fence = (ax: number, az: number, bx: number, bz: number, band: readonly [number, number], r = 0.14, to?: (x: number, z: number) => [number, number]) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.3));
    for (let q = 0; q <= n; q++) { const x = lerp(ax, bx, q / n), z = lerp(az, bz, q / n); if (to) k.ring(...to(x, z), r, band); else k.ring(x, z, r, band); }
  };
  /** A timber rod (a rail, a post, a beam) from a to b, `w` square. */
  const rod = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, col: number, shade = 1) => {
    const d = new THREE.Vector3(bx - ax, by - ay, bz - az), len = d.length();
    if (len < 0.02) return;
    const up = Math.abs(d.y) / len > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    put(new THREE.BoxGeometry(w, w, len).applyMatrix4(new THREE.Matrix4().lookAt(new THREE.Vector3(), d.normalize(), up)).translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), col, shade);
  };
  /** A railing from a to b at a floor's height (or rising from `ya` to `yb`): posts every 1.5 m or so, a rail and a mid rail. */
  const railing = (ax: number, az: number, bx: number, bz: number, ya: number, yb = ya) => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 1.5));
    for (let i = 0; i <= n; i++) { const x = lerp(ax, bx, i / n), z = lerp(az, bz, i / n), y = lerp(ya, yb, i / n); box(x - 0.05, x + 0.05, y, y + 0.95, z - 0.05, z + 0.05, TIMBER); put(new THREE.SphereGeometry(0.07, 6, 4).translate(x, y + 1.0, z), GOLD); }
    rod(ax, ya + 0.92, az, bx, yb + 0.92, bz, 0.08, RED);
    rod(ax, ya + 0.48, az, bx, yb + 0.48, bz, 0.05, TIMBER);
  };
  /** Circles round a rectangular room's inside (x0..x1, z0..z1) at a floor's height, its doorways (`gaps`: [side, from, to]; sides 'x0' 'x1' 'z0' 'z1') left open. */
  const roomFence = (x0: number, x1: number, z0: number, z1: number, y: number, gaps: [string, number, number][] = [], to?: (x: number, z: number) => [number, number]) => {
    const band = [y - 0.6, y + 2.6] as const, o = 0.1;
    const side = (key: string, a: number, b: number, at: (v: number) => [number, number]) => {
      const cuts = gaps.filter((g) => g[0] === key).sort((p, q) => p[1] - q[1]);
      let v = a;
      for (const [, g0, g1] of cuts) { if (g0 > v) { const [p, q] = at(v), [r, s] = at(g0); fence(p, q, r, s, band, 0.14, to); } v = Math.max(v, g1); }
      if (b > v) { const [p, q] = at(v), [r, s] = at(b); fence(p, q, r, s, band, 0.14, to); }
    };
    side('x0', z0, z1, (v) => [x0 - o, v]); side('x1', z0, z1, (v) => [x1 + o, v]);
    side('z0', x0, x1, (v) => [v, z0 - o]); side('z1', x0, x1, (v) => [v, z1 + o]);
  };
  /** A straight flight of steps up along z (`dir` +1 or -1) from `za` (its foot, floor `ya`) to the floor `yb`, `x0..x1` wide, solid to `base`; its run per step `run`. Returns its far end's z and a height function. */
  const flight = (x0: number, x1: number, za: number, dir: 1 | -1, ya: number, yb: number, base: number, run = 0.25, col = 0xe2dccd, nose = TIMBER) => { // (whitewashed masonry, timber treads)
    const n = Math.max(1, Math.round((yb - ya) / 0.2)), rise = (yb - ya) / n, zEnd = za + dir * n * run;
    // (the masonry one solid, its side a sawtooth: one shade, no stripe per step down its side; drawn in the shape's
    // plane as (−z, y), stood up along x)
    const sh = new THREE.Shape();
    sh.moveTo(-za, base);
    for (let i = 1; i <= n; i++) { const a = za + dir * (i - 1) * run, b = za + dir * i * run, top = ya + i * rise - 0.04; sh.lineTo(-a, top); sh.lineTo(-b, top); }
    sh.lineTo(-zEnd, base);
    put(new THREE.ExtrudeGeometry(sh, { depth: x1 - x0, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x0, 0, 0), col);
    for (let i = 1; i <= n; i++) {
      const a = za + dir * (i - 1) * run, b = za + dir * i * run, top = ya + i * rise;
      box(x0, x1, top - 0.04, top, Math.min(a, b), Math.max(a, b), nose, 0.95);
    }
    const at = (z: number) => { const i = Math.ceil((z - za) / (dir * run) - 1e-6); return i < 1 ? null : i > n ? null : ya + i * rise; };
    return { zEnd, n, rise, at };
  };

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
  // (open, when the face says a room is behind it: its bay a frame round the opening, no dark pane; the lattice's two
  // bars kept; the opening kept on the face for its wall to be built round)
  const isOpen = (f: Face, u: number, y: number) => !!f.open?.(u, y);
  const rabsel = (f: Face, u: number, y: number, w = 1.4, h = 1.5, tone = RED, trefoil = h >= 1.4) => {
    const hw = w / 2, d = 0.5, top = trefoil ? y + h - 0.72 : y + h - 0.3, open = isOpen(f, u, y + h / 2);
    fbox(f, u - hw - 0.14, u + hw + 0.14, y - 0.16, y, -0.08, d + 0.1, BROWN);
    if (open) {
      for (const [a, b] of [[u - hw, u - hw + 0.17], [u + hw - 0.17, u + hw]]) fbox(f, a, b, y, y + h, -0.08, d, BROWN); // (a centimetre into the opening, as a door's)
      fbox(f, u - hw + 0.16, u + hw - 0.16, y, y + 0.17, -0.08, d, BROWN);
      fbox(f, u - hw + 0.16, u + hw - 0.16, top - 0.01, y + h, -0.08, d, BROWN);
      fbox(f, u - hw + 0.16, u + hw - 0.16, (y + top) / 2 - 0.02, (y + top) / 2 + 0.02, d - 0.02, d + 0.02, TIMBER); // (a rail across the lattice)
      (f.holes ??= []).push([u - hw + 0.16, u + hw - 0.16, y + 0.16, top]);
    } else {
      fbox(f, u - hw, u + hw, y, y + h, -0.08, d, BROWN);
      fbox(f, u - hw + 0.16, u + hw - 0.16, y + 0.16, top, d, d + 0.03, DARK);
    }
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
    if (isOpen(f, u, y + 0.45)) {
      for (const [a, b] of [[u - 0.42, u - 0.26], [u + 0.26, u + 0.42]]) fbox(f, a, b, y - 0.08, y + 1.08, -0.06, 0.08, tone); // (a centimetre into the opening, as a door's)
      fbox(f, u - 0.27, u + 0.27, y - 0.08, y + 0.01, -0.06, 0.08, tone);
      fbox(f, u - 0.27, u + 0.27, y + 0.89, y + 1.08, -0.06, 0.08, tone);
      fbox(f, u - 0.015, u + 0.015, y, y + 0.9, -0.04, 0.04, TIMBER); // (a bar up the opening)
      (f.holes ??= []).push([u - 0.27, u + 0.27, y, y + 0.9]);
    } else {
      fbox(f, u - 0.42, u + 0.42, y - 0.08, y + 1.08, -0.06, 0.08, tone);
      fbox(f, u - 0.27, u + 0.27, y, y + 0.9, 0.07, 0.1, DARK);
    }
    fbox(f, u - 0.46, u + 0.46, y + 1.08, y + 1.16, -0.06, 0.14, GOLD);
  };
  /** A door: painted frame (`tone`), dark leaf with gold rings, gold lintel and a pent eave. */
  const door = (f: Face, u: number, y: number, w: number, h: number, tone = RED) => {
    const hw = w / 2;
    if (isOpen(f, u, y + h / 2)) { // (open: its frame round the opening, its two leaves standing open against the wall inside)
      // (each piece a centimetre into the opening: flush with the wall's cut edge, the two faces flickered)
      for (const [a, b] of [[u - hw - 0.2, u - hw + 0.01], [u + hw - 0.01, u + hw + 0.2]]) fbox(f, a, b, y, y + h + 0.22, -0.08, 0.14, tone);
      fbox(f, u - hw, u + hw, y + h - 0.01, y + h + 0.22, -0.08, 0.14, tone);
      (f.holes ??= []).push([u - hw, u + hw, y, y + h]);
    } else {
      fbox(f, u - hw - 0.2, u + hw + 0.2, y, y + h + 0.22, -0.08, 0.14, tone);
      fbox(f, u - hw, u + hw, y, y + h, 0.14, 0.2, C.DOOR);
      fbox(f, u - 0.02, u + 0.02, y, y + h, 0.2, 0.22, DARK);
      for (const o of [-1, 1]) fcyl(f, u + o * 0.2, y + h * 0.42, 0.23, 0.1, 0.05, GOLD, 8);
    }
    fbox(f, u - hw - 0.26, u + hw + 0.26, y + h + 0.22, y + h + 0.3, -0.08, 0.2, GOLD);
    fbox(f, u - hw - 0.5, u + hw + 0.5, y + h + 0.3, y + h + 0.44, -0.08, 0.95, C.DOOR);
  };

  /** The stepped bracket cornice under a roof's eaves round a rectangle (its band's outer size `w` x `d`, top at `y`): bracket tips in painted colours. */
  // (`holes`: openings through it, as level's: a stairwell rising through the storey it tops. Solid across, the ground
  // hall's cut its stairwell at head height, "the roof inside": asked at world −248.3, 35.0, −48.2)
  const cornice = (cx: number, cz: number, w: number, d: number, y: number, holes: [number, number, number, number][] = []) => {
    const o = 0.56, cols = [RED, RED, RED, GOLD]; // (the bracket tips: red with every fourth gold; there was blue and green, all red now, as asked)
    level(cx - w / 2 - o, cx + w / 2 + o, cz - d / 2 - o, cz + d / 2 + o, y - 0.16, y, RED, holes);
    level(cx - w / 2 - o - 0.03, cx + w / 2 + o + 0.03, cz - d / 2 - o - 0.03, cz + d / 2 + o + 0.03, y - 0.21, y - 0.16, GOLD, holes);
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
  /** A hip roof over a `w` by `d` top at `y`, `h` m high, its eaves `e` m out past the walls. */
  const roofHip = (cx: number, cz: number, y: number, w: number, d: number, h: number, col = ROOF, e = 1.2) => {
    const trim = col === ROOF ? GOLD : GOLD_EDGE, b = 2 * e - 1.3; // (the slope's foot, past the walls each way: 1.1 at the first eaves)
    frus(cx, cz, y, 0.3, w + 2 * e, d + 2 * e, w + b, d + b, col);
    const long = Math.max(w, d), short = Math.min(w, d), wt = w >= d ? long - short + 0.7 : 0.7, dt = w >= d ? 0.7 : long - short + 0.7;
    frus(cx, cz, y + 0.28, h, w + b, d + b, wt, dt, col);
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
  /**
   * `hollow` (its walls' thickness at the top): walls only, with rooms inside, built by `seal()` once its windows and doors
   * are in (round the openings of those that open into a room), its stripes with them; the walls' inner faces upright.
   */
  const block = (cx: number, cz: number, w: number, d: number, yb: number, hw: number, hb: number, wallCol = WHITE, hollow = 0, foot = 0) => {
    const bt = BATTER * hw, yt = yb + hw, lean = (y: number) => Math.max(0, (bt * (yt - y)) / hw);
    if (!hollow) frus(cx, cz, yb, hw, w + 2 * bt, d + 2 * bt, w, d, wallCol);
    box(cx - w / 2 - 0.08, cx + w / 2 + 0.08, yt, yt + hb, cz - d / 2 - 0.08, cz + d / 2 + 0.08, MAROON);
    box(cx - w / 2 - 0.11, cx + w / 2 + 0.11, yt, yt + 0.07, cz - d / 2 - 0.11, cz + d / 2 + 0.11, GOLD);
    box(cx - w / 2 - 0.11, cx + w / 2 + 0.11, yt + hb - 0.07, yt + hb, cz - d / 2 - 0.11, cz + d / 2 + 0.11, GOLD);
    const stripes: [number, number, number, number][] = [];
    const W = { ax: 'x', s: -1, at: cx - w / 2, lean } as Face, E = { ax: 'x', s: 1, at: cx + w / 2, lean } as Face;
    const S = { ax: 'z', s: 1, at: cz + d / 2, lean } as Face, N = { ax: 'z', s: -1, at: cz - d / 2, lean } as Face;
    const faces = {
      W, E, S, N, band: yt + hb / 2, top: yt + hb, yt, lean,
      /** The inside, past the walls' inner faces. */
      inner: { x0: cx - w / 2 + hollow, x1: cx + w / 2 - hollow, z0: cz - d / 2 + hollow, z1: cz + d / 2 - hollow },
      /** A stripe round the block's walls from y0 to y1, standing `out` m off them (they lean in going up). */
      stripe: (y0: number, y1: number, col: number, out = 0.03) => {
        if (hollow) stripes.push([y0, y1, col, out]);
        else frus(cx, cz, y0, y1 - y0, w + 2 * (lean(y0) + out), d + 2 * (lean(y0) + out), w + 2 * (lean(y1) + out), d + 2 * (lean(y1) + out), col);
      },
      /** A hollow block's walls and stripes, round its openings (after its windows and doors). The long sides (W, E) hold the corners. */
      seal: () => {
        if (!hollow) return;
        const nIn = () => -hollow;
        for (const f of [W, E]) wall(f, cz - d / 2, cz + d / 2, yb - foot, yt, nIn, lean, wallCol, lean, lean);
        for (const f of [S, N]) wall(f, cx - w / 2 + hollow, cx + w / 2 - hollow, yb - foot, yt, nIn, lean, wallCol);
        for (const [y0, y1, col, out] of stripes) {
          const o = (y: number) => lean(y) + out, i = (y: number) => lean(y) - 0.005;
          for (const f of [W, E]) wall(f, cz - d / 2, cz + d / 2, y0, y1, i, o, col, o, o);
          for (const f of [S, N]) wall(f, cx - w / 2, cx + w / 2, y0, y1, i, o, col, i, i);
        }
      },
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
    // (the niche of prayer wheels along the house's front wall's foot: taken out, asked at world −236.4, 32.9, −42.0)
    // ---- the side door's penthouse and step (the house's own door, onto the walkway)
    {
      box(55.45, 58.75, 34.95, 35.12, -13.75, -12.35, C.DOOR);
      box(55.4, 58.8, 34.95, 35.0, -12.45, -12.35, GOLD);
      for (const x of [55.75, 58.45]) box(x - 0.12, x + 0.12, 34.55, 34.95, -13.6, -12.65, TIMBER);
      box(55.6, 58.6, 31.1, 31.32, -13.5, -12.62, STONE, 1.05);
    }

    // ---- the tall block (the tower), behind the house: five floors of rabsel under a kemar, three tiers of gold roof over it
    {
      const cx = 73.25, cz = -20.8, w = 7.7, d = 13.6, hw = 12.1 + TOWER_TALLER, hb = 1.2, yw = 32.9; // (5 m taller: asked, with the house)
      frus(cx, cz, y0, 1.9, w + 1.5, d + 1.5, w + 0.9, d + 0.9, STONE);
      box(cx - w / 2 - 0.55, cx + w / 2 + 0.55, yw - 0.25, yw, cz - d / 2 - 0.55, cz + d / 2 + 0.55, STONE, 0.82);
      // (hollow: three rooms up it, one over another: the lowest through a doorway from the house's upper hall, the top one
      // through its back door onto the terrace; windows open into the top one)
      const b = block(cx, cz, w, d, yw, hw, hb, WHITE, 0.5), I = b.inner, YA = HOUSE_UPPER, YB = 42.0, YC = NORTH_TEMPLE.floor, BCEIL = 44.4;
      for (const f of [b.W, b.E, b.S]) f.open = (_u, y) => y > YC && y < b.yt;
      (b.W.holes ??= []).push([-26.65, -25.25, YA, YA + 2.5]); // (the doorway from the house's upper hall)
      b.stripe(RED_STRIPE[0], RED_STRIPE[1], STRIPE_RED); // (the red stripe round the complex)
      medals(b.W, cz - d / 2 + 0.8, cz + d / 2 - 0.8, b.band);
      medals(b.E, cz - d / 2 + 0.8, cz + d / 2 - 0.8, b.band);
      medals(b.S, cx - w / 2 + 0.8, cx + w / 2 - 0.8, b.band);
      // windows by floor: slits at the foot, rabsel over them, tall trefoil rabsel at the top
      // (the west face stands over the house's roofs: the top row only)
      const TOP = yw + hw - 4.6; // (the top row: midway between the row under it and the band)
      b.stripe(TOP + 1.6, TOP + 4.0, STRIPE_RED); // (a red band round it by its top windows (asked at world −241.2, 48.9, −56.4); moved 1.2 m higher, asked at −239.3, 48.0, −57.3)
      // (on it, over the house's roof: four white circles, two either side of the window, as on the house's front: asked at world −239.8, 50.1, −56.0)
      for (const u of [-26.15, -23.26, -18.34, -15.45]) fcyl(b.W, u, TOP + 2.8, 0.1, CIRCLE_R, 0.06, CIRCLE_YELLOW, 32); // (yellow, asked at world −237.8, 49.5, −57.2: white first)
      // (its side over the wing's roof, by the band: a tall gold-framed window in the middle, a yellow circle either side, asked at world −236.7, 48.7, −62.1)
      rabsel(b.S, cx, TOP, 1.5, 2.8, GOLD);
      for (const u of [70.82, 75.68]) fcyl(b.S, u, TOP + 2.8, 0.1, CIRCLE_R, 0.06, CIRCLE_YELLOW, 32);
      rabsel(b.W, cz, TOP, 1.5, 2.8, GOLD); // (its frame gold, not red: asked at world −243.7, 47.8, −56.3)
      // (over the house's roof, which comes up to some 45.4 against this face: one window, in the middle, taller (2.8 m, 1.7 before), asked at world −243.2, 48.9, −56.2; three before)
      [74.6, 76.3].forEach((u, i) => smallWin(b.S, u, 34.9, TONES[i % 3])); // (the rows at 38.4, 42.3 and the top taken out, asked at world −236.2, 38.4, 43.2 and 47.6, −63.6)
      // (the back, the world's north: its foot buried to the terrace behind it, raised to 46.8 now; the middle bay a door
      // out onto it, a window either side over the terrace's floor: the rows that were under its level gone)
      [-25.4, -20.8, -16.2].forEach((u, i) => { if (u === NORTH_TEMPLE.path.cz) door(b.E, u, NORTH_TEMPLE.floor, 1.7, 3.0, RED); else rabsel(b.E, u, NORTH_TEMPLE.floor + 0.9, 1.4, 1.7, TONES[i % 3]); });
      b.seal();
      // ---- inside (falls frame): the wing's corner walled off in the lower two rooms (Q1, Q2: the wing's roof and band
      // stand in it); room A on the house's upper floor's level, room B over it, a thick floor over that (the house's
      // and the wing's eaves run into it), room C at the terrace's level under the tower's band. Stairs up the east wall,
      // one flight over the other: A to B rising south, a landing, B to C rising north.
      {
        const WV = { x: 73.3, z: -17.95 }, inVoid = (x: number, z: number) => x < WV.x && z > WV.z;
        const AB: [number, number, number, number] = [75.3, I.x1, -18.15, -15.5], BC: [number, number, number, number] = [74.0, 75.3, -21.5, -15.8];
        const Q1: Face = { ax: 'z', s: 1, at: WV.z + 0.45 }, Q2: Face = { ax: 'x', s: -1, at: WV.x - 0.45 };
        straight(Q1, I.x0, WV.x, YA - 0.2, BCEIL, 0.45); straight(Q2, WV.z + 0.45, I.z1, YA - 0.2, BCEIL, 0.45);
        // floors and ceilings
        boards(I.x0, I.x1, I.z0, I.z1, YA);
        level(I.x0, I.x1, I.z0, I.z1, YB - 0.22, YB, IN.FLOOR, [AB]);
        for (const z of [-25.9, -23.5]) box(I.x0, I.x1, YB - 0.46, YB - 0.22, z - 0.12, z + 0.12, TIMBER, 0.8);
        for (const z of [-21.1, -18.7]) box(I.x0, 73.9, YB - 0.46, YB - 0.22, z - 0.12, z + 0.12, TIMBER, 0.8);
        level(I.x0, I.x1, I.z0, I.z1, BCEIL, BCEIL + 0.1, IN.CEIL, [BC]);
        level(I.x0, I.x1, I.z0, I.z1, BCEIL + 0.1, YC - 0.22, WHITE, [BC]);
        boards(I.x0, I.x1, I.z0, I.z1, YC, [BC]);
        ceiling(I.x0, I.x1, I.z0, I.z1, b.yt, [], true, 2.4);
        // painted walls, each room's
        const room = (y0: number, y1: number, full: boolean) => {
          paint(b.N, I.x0, I.x1, y0, y1, 0.5);
          paint(b.E, I.z0, I.z1, y0, y1, 0.5);
          paint(b.W, I.z0, full ? I.z1 : WV.z, y0, y1, 0.5);
          paint(b.S, full ? I.x0 : WV.x, I.x1, y0, y1, 0.5);
          if (!full) { paint(Q1, I.x0, WV.x, y0, y1, 0.45); paint(Q2, WV.z, I.z1, y0, y1, 0.45); }
        };
        room(YA, YB - 0.22, false); room(YB, BCEIL, false); room(YC, b.yt, true);
        // the stairs, railed on their open sides; the rail round the well at the top of each
        const sAB = flight(75.3, I.x1, -21.5, 1, YA, YB, YA), sBC = flight(74.0, 75.3, -15.5, -1, YB, YC, YB);
        railing(75.28, -21.4, 75.28, -15.6, YA + sAB.rise, YB);
        railing(74.02, -15.6, 74.02, -21.4, YB + sBC.rise, YC);
        railing(75.36, -18.2, I.x1, -18.2, YB);
        railing(74.02, -15.74, 75.28, -15.74, YC);
        railing(74.02, -21.4, 74.02, -15.74, YC); railing(75.28, -21.4, 75.28, -15.74, YC);
        // ground to walk on: room A (the tower's own floor), the stairs and the rooms over it (layers)
        k.floorAt(I.x0, I.x1, I.z0, I.z1, (x, z) => (inVoid(x, z) ? null : YA), false);
        k.floorAt(75.3, I.x1, -21.5, -15.5, (_x, z) => sAB.at(z), true);
        k.floorAt(74.0, 75.3, -21.5, -15.5, (_x, z) => sBC.at(z), true);
        k.floorAt(I.x0, I.x1, I.z0, I.z1, (x, z) => (inVoid(x, z) || (x > AB[0] && z > AB[2] && z < AB[3]) ? null : YB), true);
        k.floorAt(I.x0, I.x1 + 1.0, I.z0, I.z1, (x, z) => (x > I.x1 ? (z > -21.65 && z < -19.95 ? YC : null) : x > BC[0] && x < BC[1] && z > BC[2] && z < BC[3] ? null : YC), true);
        // circles: each room's walls (doorways open), the stairs' sides, the wells
        const bA = [YA - 0.6, YA + 2.6] as const, bB = [YB - 0.6, BCEIL + 0.2] as const, bC = [YC - 0.6, YC + 2.6] as const;
        for (const band of [bA, bB]) {
          fence(I.x0 - 0.1, I.z0, I.x0 - 0.1, band === bA ? -26.7 : WV.z, band); if (band === bA) fence(I.x0 - 0.1, -25.2, I.x0 - 0.1, WV.z, band);
          fence(I.x0, I.z0 - 0.1, I.x1, I.z0 - 0.1, band); fence(I.x1 + 0.1, I.z0, I.x1 + 0.1, I.z1, band); fence(WV.x, I.z1 + 0.1, I.x1, I.z1 + 0.1, band);
          fence(I.x0, WV.z + 0.1, WV.x, WV.z + 0.1, band); fence(WV.x - 0.1, WV.z, WV.x - 0.1, I.z1, band);
        }
        fence(I.x0 - 0.1, I.z0, I.x0 - 0.1, I.z1, bC); fence(I.x0, I.z0 - 0.1, I.x1, I.z0 - 0.1, bC); fence(I.x0, I.z1 + 0.1, I.x1, I.z1 + 0.1, bC);
        fence(I.x1 + 0.1, I.z0, I.x1 + 0.1, -21.75, bC); fence(I.x1 + 0.1, -19.85, I.x1 + 0.1, I.z1, bC);
        fence(75.3, -21.5, 75.3, -15.5, [YA - 0.3, YC + 0.25]); // (between the two flights, all the way up)
        fence(73.95, -21.5, 73.95, -15.5, [YB - 0.6, YC + 0.25]);
        fence(AB[0], AB[2] - 0.12, AB[1], AB[2] - 0.12, bB); // (room B: the well's end)
        fence(BC[0], -21.62, BC[1], -21.62, [YB - 0.6, BCEIL + 0.2]); // (room B: the upper flight's end)
        fence(BC[0], BC[3] + 0.12, BC[1], BC[3] + 0.12, bC); // (room C: the well's end)
        // room A: a great prayer wheel, turning; tiers of butter lamps along the north wall
        {
          const wx = 71.6, wz = -22.6;
          put(new THREE.CylinderGeometry(1.15, 1.25, 0.3, 16).translate(wx, YA + 0.15, wz), STONE, 0.95);
          put(new THREE.CylinderGeometry(0.06, 0.06, YB - 0.46 - YA - 0.3, 6).translate(wx, (YA + 0.3 + YB - 0.46) / 2, wz), GOLD);
          k.ring(wx, wz, 1.3, bA);
          const wheel = new THREE.Group(), g: THREE.BufferGeometry[] = [], col = new THREE.Color(), paint1 = (geo: THREE.BufferGeometry, c: number) => {
            const n = geo.attributes.position.count, a = new Float32Array(n * 3); col.set(c);
            for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
            geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); geo.deleteAttribute('uv'); g.push(geo.index ? geo.toNonIndexed() : geo);
          };
          paint1(new THREE.CylinderGeometry(0.92, 0.92, 2.3, 24).translate(0, 1.15 + 0.35, 0), RED);
          for (const yy of [0.42, 1.0, 2.0, 2.58]) paint1(new THREE.CylinderGeometry(0.95, 0.95, yy === 0.42 || yy === 2.58 ? 0.14 : 0.06, 24).translate(0, yy, 0), GOLD);
          paint1(new THREE.CylinderGeometry(0.4, 0.95, 0.3, 24).translate(0, 2.8, 0), GOLD);
          for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; paint1(new THREE.BoxGeometry(0.26, 0.6, 0.05).translate(0, 1.5, 0.93).rotateY(a), i % 2 ? GOLD : 0xece6d8); } // (the mantra's six syllables, twice round)
          const mesh = new THREE.Mesh(mergeGeometries(g), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 }));
          mesh.position.set(wx, YA + 0.3, wz);
          wheel.add(mesh);
          wheel.position.set(CAVE_FALLS.x, 0, CAVE_FALLS.z); wheel.rotation.y = CAVE_FALLS.yaw;
          wheel.name = 'cliff-temple-prayer-wheel'; wheel.userData.dynamic = true;
          ctx.scene.add(wheel);
          ctx.updaters.push((dt) => { mesh.rotation.y += dt * 0.5; }); // (turning clockwise seen from above, slowly: on every device and level)
          for (let t = 0; t < 3; t++) {
            const y = YA + 0.5 + t * 0.32, zz = I.z0 + 0.15 + (2 - t) * 0.22;
            box(71.4, 74.4, YA, y, I.z0, zz + 0.12, TIMBER, 0.9 - t * 0.04);
            for (let x = 71.55; x < 74.3; x += 0.24) { put(new THREE.CylinderGeometry(0.06, 0.04, 0.07, 6).translate(x, y + 0.035, zz), GOLD, 1.1); box(x - 0.012, x + 0.012, y + 0.07, y + 0.12, zz - 0.012, zz + 0.012, 0xffd48a, 1.6); }
          }
          fence(71.4, I.z0 + 0.95, 74.4, I.z0 + 0.95, bA);
          k.lamp(72.9, YA + 1.3, I.z0 + 0.9, 2.6, 9);
          k.lamp(74.5, YA + 3.2, -20.0, 1.4, 9);
        }
        // room B: a small shrine on the north wall, a gilt figure, cushions before it
        {
          box(70.6, 75.0, YB, YB + 0.7, I.z0, I.z0 + 1.0, RED);
          box(70.5, 75.1, YB + 0.7, YB + 0.75, I.z0, I.z0 + 1.05, GOLD);
          box(71.3, 74.3, YB + 1.3, BCEIL - 0.1, I.z0 + 0.01, I.z0 + 0.05, 0xd7a62b, 0.9);
          buddha(72.8, YB + 0.75, I.z0 + 0.55, 0.62);
          fence(70.6, I.z0 + 1.15, 75.0, I.z0 + 1.15, bB);
          k.cushions([[71.4, -24.6], [72.8, -24.6], [74.2, -24.6], [71.4, -23.2], [72.8, -23.2]].map(([x, z]): [number, number, number] => [x, YB + 0.01, z]), Math.PI);
          k.lamp(72.8, YB + 1.2, I.z0 + 1.3, 2.0, 8);
        }
        // room C: the chapel at the top, light from three sides: the altar on the north wall, a larger figure, cushions
        {
          box(70.4, 75.6, YC, YC + 0.24, I.z0, I.z0 + 2.0, IN.DADO);
          box(70.35, 75.65, YC + 0.24, YC + 0.28, I.z0, I.z0 + 2.05, GOLD, 0.9);
          box(71.0, 75.0, YC + 0.28, YC + 1.1, I.z0 + 0.15, I.z0 + 1.3, RED);
          box(70.9, 75.1, YC + 1.1, YC + 1.15, I.z0 + 0.1, I.z0 + 1.35, GOLD);
          box(70.9, 75.1, YC + 1.4, b.yt - 0.6, I.z0 + 0.01, I.z0 + 0.06, 0xd7a62b, 0.9);
          buddha(73.0, YC + 1.15, I.z0 + 0.72, 1.25);
          for (const sx of [71.0, 75.0]) { put(new THREE.CylinderGeometry(0.15, 0.09, 0.1, 8).translate(sx, YC + 0.33, I.z0 + 1.7), GOLD, 1.1); box(sx - 0.035, sx + 0.035, YC + 0.38, YC + 0.54, I.z0 + 1.665, I.z0 + 1.735, 0xffd48a, 1.6); }
          fence(70.4, I.z0 + 2.15, 75.6, I.z0 + 2.15, bC);
          k.cushions([-23.4, -22.1].flatMap((z) => [70.8, 72.0, 73.2].map((x): [number, number, number] => [x, YC + 0.01, z])), Math.PI);
          k.lamp(73.0, YC + 1.6, I.z0 + 2.2, 2.4, 10);
          k.lamp(72.4, b.yt - 1.2, -19.5, 1.4, 11);
        }
        // the camera: under room A, the walls (the two doorways open), the floors between (their wells open), the wing's
        // corner, and the tower over room C
        const around = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, holes: [number, number, number, number][]) => { for (const [a, bb, za, zb] of aroundHoles(x0, x1, z0, z1, holes)) keepOut(a, bb, y0, y1, za, zb); };
        const o0 = cx - w / 2 - 0.9, o1 = cx + w / 2 + 0.9, oz0 = cz - d / 2 - 0.9, oz1 = cz + d / 2 + 0.9;
        keepOut(o0, o1, y0, YA - 0.05, oz0, oz1);
        keepOut(o0, I.x0, YA - 0.05, b.yt, oz0, -26.65); keepOut(o0, I.x0, YA - 0.05, b.yt, -25.25, oz1); keepOut(o0, I.x0, YA + 2.5, b.yt, -26.65, -25.25);
        keepOut(I.x1, o1, YA - 0.05, b.yt, oz0, -21.65); keepOut(I.x1, o1, YA - 0.05, b.yt, -19.95, oz1); keepOut(I.x1, o1, YA - 0.05, YC, -21.65, -19.95); keepOut(I.x1, o1, YC + 3.0, b.yt, -21.65, -19.95);
        keepOut(I.x0, I.x1, YA - 0.05, b.yt, oz0, I.z0); keepOut(I.x0, I.x1, YA - 0.05, b.yt, I.z1, oz1);
        around(I.x0, I.x1, I.z0, I.z1, YB - 0.22, YB, [AB]);
        around(I.x0, I.x1, I.z0, I.z1, BCEIL, YC, [BC]);
        keepOut(I.x0, WV.x, YA - 0.05, BCEIL, WV.z, I.z1);
      }
      cornice(cx, cz, w + 0.16, d + 0.16, b.top);
      // its roof (asked for, after a photo of the cliffside temples' golden roofs: three gold eaves, and taller, room for
      // windows): three tiers of gold, a storey with windows under each of the upper two, a gold finial on top. It was one dark hip roof.
      /** A tier: its eave's lip (deeper gold) out `e` m round a `w0` by `d0` band at `y`, and its gold slope up `h` m to `wt` by `dt`. Returns its top. */
      const eaves = (y: number, w0: number, d0: number, e: number, h: number, wt: number, dt: number) => {
        frus(cx, cz, y, 0.26, w0 + 2 * e, d0 + 2 * e, w0 + 2 * e - 0.25, d0 + 2 * e - 0.25, GOLD_EDGE);
        frus(cx, cz, y + 0.24, h, w0 + 2 * e - 0.25, d0 + 2 * e - 0.25, wt, dt, GOLD);
        return y + 0.24 + h;
      };
      const y1 = eaves(b.top, w + 0.16, d + 0.16, EAVE_OUT, 1.35, 5.6, 9.0); // (its eaves further out, asked, as the house's and the wing's: 1.2 m, 1 m high, first)
      const s2 = block(cx, cz, 5.0, 8.4, y1, 1.6, 0.5, GOLD); // (the first storey up: three windows each long side, two at each end; its four walls gold, asked at world −239.5, 53.1, −59.7)
      for (const f of [s2.W, s2.E]) for (const u of [cz - 2.6, cz, cz + 2.6]) smallWin(f, u, y1 + 0.3, RED);
      for (const f of [s2.S, s2.N]) for (const u of [cx - 1.2, cx + 1.2]) smallWin(f, u, y1 + 0.3, RED);
      medals(s2.S, cx - 2.1, cx + 2.1, s2.band);
      medals(s2.W, cz - 3.8, cz + 3.8, s2.band);
      medals(s2.E, cz - 3.8, cz + 3.8, s2.band);
      cornice(cx, cz, 5.16, 8.56, s2.top);
      const y2 = eaves(s2.top, 5.16, 8.56, 1.0, 0.85, 3.6, 4.0);
      const s3 = block(cx, cz, 3.0, 3.4, y2, 1.45, 0.4, GOLD); // (the lantern on top: a window each side; gold too, asked at world −243.6, 56.9, −59.7)
      for (const f of [s3.W, s3.E]) smallWin(f, cz, y2 + 0.16, RED);
      for (const f of [s3.S, s3.N]) smallWin(f, cx, y2 + 0.16, RED);
      const y3 = eaves(s3.top, 3.16, 3.56, 0.85, 1.35, 0.4, 0.4);
      put(new THREE.CylinderGeometry(0.5, 0.28, 0.24, 10).translate(cx, y3 + 0.02, cz), GOLD); // (the finial: a lotus, a vase, a spire)
      pinnacle(cx, y3 + 0.12, cz, 1.9);
      keepOut(cx - w / 2 - 0.9, cx + w / 2 + 0.9, b.yt, y3 + 2.8, cz - d / 2 - 0.9, cz + d / 2 + 0.9); // (over room C: the rest of the tower's camera box is with its rooms, above)
      // out of the walls (the west side is the house's; the south, past the wing; the east, its door open)
      for (let x = cx - w / 2 + 0.4; x <= cx + w / 2 + 0.5; x += 0.8) { circle(x, cz - d / 2 - 0.75, 0.45); if (x > 72.6) circle(x, cz + d / 2 + 0.8, 0.45); }
      for (let z = cz - d / 2; z <= cz + d / 2; z += 0.8) if (Math.abs(z - NORTH_TEMPLE.path.cz) > 1.25) circle(cx + w / 2 + 0.8, z, 0.45);
    }

    // ---- the right wing (a red roof): reaches out over the drop, joined to the tall block behind it and to the house's roofs (no slot between)
    {
      const cx = 66.75, w = 11.5, z0 = -17.2, z1 = -2.8, cz = (z0 + z1) / 2, d = z1 - z0, dn = WING_DROP, yb = 37.2 - dn, hb = 1.0, hw = HOUSE_EAVE - hb - yb; // (its eaves at the house's: the two roofs one level, asked; 5.2 m of wall first)
      frus(cx, cz, 35.6 - dn, 1.58, w + 1.3, d + 1.3, w + 0.52, d + 0.52, STONE); // (its top a hand under the room's floor)
      // (hollow: a room inside, its windows open, its door from the balcony open)
      const b = block(cx, cz, w, d, yb, hw, hb, WHITE, 0.5, 0.2), R = { x0: cx - w / 2 + 0.5, x1: cx + w / 2 - 0.5, z0: -13.5, z1: z1 - 0.5 };
      for (const f of [b.W, b.E, b.S]) f.open = (_u, y) => y > yb && y < yb + hw;
      b.stripe(RED_STRIPE[0], RED_STRIPE[1], STRIPE_RED); // (the red stripe round the complex)
      medals(b.W, z0 + 3.4, z1 - 0.8, b.band);
      medals(b.S, cx - w / 2 + 0.8, cx + w / 2 - 0.8, b.band);
      medals(b.E, -14 + 0.8, z1 - 0.8, b.band);
      // (two rows of windows, the upper by the house's upper row; a third, small, under the band)
      rabsel(b.S, 66.75, HOUSE_UPPER + 3.6, 1.5, UPPER_ROW_H, TONES[2]); // (its lowest row on this, the valley side, taken out (asked at world −223.9, 38.4, −52.3); the row over it one window, in the middle, and a yellow circle on the red stripe either side where the others were: asked at −223.7, 41.8, −53.6)
      for (const u of [63.3, 70.2]) fcyl(b.S, u, (RED_STRIPE[0] + RED_STRIPE[1]) / 2, 0.1, CIRCLE_R, 0.06, CIRCLE_YELLOW, 32);
      [-11.2, -6.6].forEach((u, i) => { rabsel(b.E, u, 38.3 - dn, 1.5, 1.7, TONES[(i + 1) % 3]); rabsel(b.E, u, HOUSE_UPPER + 3.6, 1.5, UPPER_ROW_H, TONES[i % 3]); }); // (the small windows under the band gone: the row under them taller now, asked)
      door(b.W, -9.6, HOUSE_UPPER, 1.6, 3.1, RED); // (onto the balcony: its first floor's door, the balcony's level)
      [-12.6, -6.4].forEach((u, i) => { rabsel(b.W, u, 38.3 - dn, 1.4, 1.7, TONES[(i + 2) % 3]); rabsel(b.W, u, HOUSE_UPPER + 3.6, 1.4, UPPER_ROW_H, TONES[i % 3]); });
      // (on the red stripe here, over the balcony: two yellow circles, between the windows and past the second, asked at world −226.3, 41.8, −49.7)
      for (const u of [-9.5, -4.12]) fcyl(b.W, u, (RED_STRIPE[0] + RED_STRIPE[1]) / 2, 0.1, CIRCLE_R, 0.06, CIRCLE_YELLOW, 32);
      b.seal();
      // the room inside (the scripture hall): its walls painted, a wall across it on the tower's side (the house's corner
      // and the tower's beyond), boards, a timber ceiling; four pillars; the scriptures in pigeon-holed shelves along
      // that wall, each wrapped in cloth; a small altar under the valley window, a gilt Buddha on it; cushions facing it
      {
        const Y = yb, top = b.yt, Pn: Face = { ax: 'z', s: -1, at: R.z0 - 0.5 };
        straight(Pn, R.x0, R.x1, Y - 0.2, top, 0.5);
        paint(Pn, R.x0, R.x1, Y, top, 0.5);
        paint(b.W, R.z0, R.z1, Y, top, 0.5); paint(b.E, R.z0, R.z1, Y, top, 0.5); paint(b.S, R.x0, R.x1, Y, top, 0.5);
        boards(R.x0, R.x1, R.z0, R.z1, Y);
        ceiling(R.x0, R.x1, R.z0, R.z1, top, [], false, 2.6);
        const pil: [number, number][] = [[64.0, -10.4], [69.5, -10.4], [64.0, -5.9], [69.5, -5.9]];
        for (const [x, z] of pil) { pillar(x, z, Y, top); k.ring(x, z, 0.36, [Y - 0.6, Y + 2.6]); }
        const CLOTH = [0xd9a520, 0xa8402c, 0xc8642a, 0xd9a520, 0x7a2c20];
        for (const [a, bb] of [[62.0, 65.8], [67.7, 71.5]]) {
          const z0s = R.z0, z1s = R.z0 + 0.55, cols = 6, rows = 5, cw = (bb - a) / cols, rh = 0.46;
          box(a - 0.06, bb + 0.06, Y, Y + 0.18, z0s, z1s + 0.04, TIMBER, 0.85); // (its plinth)
          for (let i = 0; i <= cols; i++) box(a + i * cw - 0.03, a + i * cw + 0.03, Y + 0.18, Y + 0.18 + rows * rh + 0.06, z0s, z1s, BROWN);
          for (let j = 0; j <= rows; j++) box(a - 0.03, bb + 0.03, Y + 0.18 + j * rh, Y + 0.18 + j * rh + 0.04, z0s, z1s, BROWN);
          box(a - 0.1, bb + 0.1, Y + 0.24 + rows * rh, Y + 0.34 + rows * rh, z0s, z1s + 0.08, RED); // (a painted cornice)
          for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
            const x = a + (i + 0.5) * cw, yy = Y + 0.22 + j * rh, c = CLOTH[(i * 3 + j * 2) % CLOTH.length];
            box(x - cw / 2 + 0.07, x + cw / 2 - 0.07, yy, yy + 0.16, z0s + 0.05, z1s - 0.04, c, 0.95 + ((i + j) % 3) * 0.05); // (two volumes a hole, wrapped)
            box(x - cw / 2 + 0.07, x + cw / 2 - 0.07, yy + 0.16, yy + 0.3, z0s + 0.05, z1s - 0.06, CLOTH[(i + j * 3 + 1) % CLOTH.length], 0.9);
            box(x - 0.04, x + 0.04, yy + 0.3, yy + 0.33, z1s - 0.09, z1s - 0.04, 0xece6d8); // (a tag)
          }
          fence(a - 0.1, z1s + 0.12, bb + 0.1, z1s + 0.12, [Y - 0.6, Y + 2.6]);
        }
        // the altar under the valley window: a dais, the table, a gilt Buddha facing in, a lamp either side
        const ax = cx, az = R.z1;
        box(ax - 2.0, ax + 2.0, Y, Y + 0.22, az - 1.9, az, IN.DADO);
        box(ax - 2.08, ax + 2.08, Y + 0.22, Y + 0.26, az - 1.98, az, GOLD, 0.9);
        box(ax - 1.4, ax + 1.4, Y + 0.26, Y + 0.95, az - 1.3, az - 0.15, RED);
        box(ax - 1.5, ax + 1.5, Y + 0.95, Y + 1.0, az - 1.35, az - 0.1, GOLD);
        buddha(ax, Y + 1.0, az - 0.7, 1.1, Math.PI);
        for (const sx of [-1.75, 1.75]) {
          put(new THREE.CylinderGeometry(0.05, 0.06, 0.4, 6).translate(ax + sx, Y + 0.46, az - 0.9), GOLD);
          put(new THREE.CylinderGeometry(0.15, 0.09, 0.1, 8).translate(ax + sx, Y + 0.71, az - 0.9), GOLD, 1.1);
          box(ax + sx - 0.035, ax + sx + 0.035, Y + 0.76, Y + 0.92, az - 0.935, az - 0.865, 0xffd48a, 1.6);
        }
        fence(ax - 2.1, az - 2.05, ax + 2.1, az - 2.05, [Y - 0.6, Y + 2.6]);
        k.lamp(ax, Y + 1.3, az - 1.2, 2.4, 9);
        k.lamp(cx, top - 1.4, -9.0, 1.6, 11);
        k.cushions([-8.7, -7.2].flatMap((z) => [64.9, 66.0, 67.5, 68.6].map((x): [number, number, number] => [x, Y + 0.01, z])), 0);
        k.floorAt(R.x0, R.x1, R.z0, R.z1, () => Y, true);
        roomFence(R.x0, R.x1, R.z0, R.z1, Y, [['x0', -10.45, -8.75]]);
        // the camera: the walls (its door open), the wall across, the floor's mass and all over the ceiling
        const yw0 = Y - 2.0;
        keepOut(60.3, R.x0, yw0, top, z0 - 0.5, -10.4); keepOut(60.3, R.x0, yw0, top, -8.8, z1 + 0.5); keepOut(60.3, R.x0, Y + 3.1, top, -10.4, -8.8);
        keepOut(R.x1, cx + w / 2 + 0.5, yw0, top, z0 - 0.5, z1 + 0.5);
        keepOut(R.x0, R.x1, yw0, top, R.z1, z1 + 0.5);
        keepOut(R.x0, R.x1, yw0, top, z0 - 0.5, R.z0);
        keepOut(R.x0, R.x1, yw0, Y - 0.05, R.z0, R.z1);
      }
      cornice(cx, cz, w + 0.16, d + 0.16, b.top);
      const r = roofHip(cx, cz, b.top, w + 0.16, d + 0.16, 2.2, 0xa8352a, EAVE_OUT); // (red, the house's roofs' red, its lip a deep gold: asked for; it was gold, and dark before that)
      const ridge = (r.dt - 0.7) / 2;
      pinnacle(cx, r.top - 0.05, cz + ridge, 1);
      pinnacle(cx, r.top - 0.05, cz - ridge, 1);
      put(new THREE.CylinderGeometry(0.07, 0.09, 1.2, 6).translate(cx, r.top + 0.55, cz), GOLD);
      put(new THREE.SphereGeometry(0.25, 8, 6).translate(cx, r.top + 1.1, cz), GOLD, 1.05);
      keepOut(cx - w / 2 - EAVE_OUT - 0.2, cx + w / 2 + EAVE_OUT + 0.2, b.yt - 0.02, r.top + 1.5, z0 - 0.5, z1 + EAVE_OUT + 0.2); // (its roof: the room under it has its own, above)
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

    // ---- the balcony: a timber deck out from the house's upper floor, half over the drop, on three stout beams (two braced back to the wall); railed.
    {
      const bx0 = 54.6, bx1 = 60.9, bz0 = -14.4, bz1 = -5.5, by = HOUSE_UPPER; // (level with the house's upper floor and the wing's, a door onto it from each: asked, the balcony even)
      box(bx0, bx1, by - 0.35, by, bz0, bz1, TIMBER, 1.08);
      for (let x = bx0 + 0.55; x < bx1 - 0.2; x += 0.6) box(x - 0.01, x + 0.01, by, by + 0.012, bz0, bz1, C.BROWN, 0.8);
      box(bx0 - 0.1, bx1, by - 0.7, by - 0.35, bz0, bz1 + 0.1, RED);
      box(bx0 - 0.12, bx1, by - 0.74, by - 0.7, bz0, bz1 + 0.12, GOLD);
      for (const x of [55.3, 58.0, 60.2]) box(x - 0.25, x + 0.25, by - 1.1, by - 0.7, -14.0, bz1 + 0.6, TIMBER);
      for (const x of [55.3, 60.2]) {
        const fz = -13.45, fy = by - 3.8, tz = -9.4, ty = by - 1.05, L = Math.hypot(ty - fy, tz - fz);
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
      // (its door and windows in the house's upper wall: cliffTemple.ts, with the house's hall behind them)
      // walkable now (a door out onto it from the house's hall upstairs, and on into the wing): its deck a floor over the
      // courtyard, kept to by its rails, the house's wall and the wing's
      k.floorAt(bx0, bx1, bz0, bz1, (x, z) => (x > bx0 + 0.05 && z > -14.36 && z < bz1 - 0.05 ? by : null), true);
      k.floorAt(60.6, 61.8, -10.45, -8.75, () => by, true); // (the wing door's sill)
      const band = [by - 0.6, by + 2.6] as const;
      fence(bx0 + 0.1, -14.3, bx0 + 0.1, bz1 - 0.1, band);
      fence(bx0 + 0.1, bz1 - 0.1, bx1, bz1 - 0.1, band);
      fence(bx0, -14.25, 56.8, -14.25, band); fence(58.4, -14.25, bx1, -14.25, band); // (the house's wall, its door open)
      fence(60.75, -14.3, 60.75, -10.45, band); fence(60.75, -8.75, 60.75, bz1, band); // (the wing's, its door open)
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
      // the walls: battered whitewash, the kemar band; two storeys of windows. Hollow now: one tall hall inside (its door
      // open, its windows open), the assembly hall, its altar at the far (north) end
      const hw = 6.2, hb = 1.0, bt = BATTER * hw, cx = (Wl.x0 + Wl.x1) / 2, cz = (Wl.z0 + Wl.z1) / 2, w = Wl.x1 - Wl.x0 - 2 * bt, d = Wl.z1 - Wl.z0 - 2 * bt, yb = N.top;
      const b = block(cx, cz, w, d, yb, hw, hb, WHITE, 0.6), lo = yb + 1.3, hi = yb + 3.9, I = b.inner;
      for (const f of [b.W, b.E, b.S, b.N]) f.open = (_u, y) => y > yb && y < b.yt;
      door(b.W, cz, yb, 2.0, 3.2, RED); // (its front, to the path and the tower: the door)
      for (const u of [cz - 2.7, cz + 2.7]) smallWin(b.W, u, lo, RED);
      for (const u of [cz - 2.9, cz, cz + 2.9]) rabsel(b.W, u, hi, 1.4, 1.5, RED);
      // (none on its north end, across the crevice from the house: asked at world −237.3, 48.2, −94.4)
      for (const f of [b.S, b.N]) for (const u of [-7.2, -3.6, 0, 3.6, 7.2]) { smallWin(f, cx + u, lo, RED); rabsel(f, cx + u, hi, 1.5, 1.6, RED); }
      medals(b.W, cz - d / 2 + 0.7, cz + d / 2 - 0.7, b.band);
      medals(b.E, cz - d / 2 + 0.7, cz + d / 2 - 0.7, b.band);
      medals(b.S, cx - w / 2 + 0.7, cx + w / 2 - 0.7, b.band);
      medals(b.N, cx - w / 2 + 0.7, cx + w / 2 - 0.7, b.band);
      b.seal();
      {
        const Y = yb, top = b.yt, band = [Y - 0.6, Y + 2.6] as const;
        boards(I.x0, I.x1, I.z0, I.z1, Y + 0.02);
        ceiling(I.x0, I.x1, I.z0, I.z1, top, [], false, 2.4);
        paint(b.W, I.z0, I.z1, Y, top, 0.6); paint(b.E, I.z0, I.z1, Y, top, 0.6);
        paint(b.S, I.x0, I.x1, Y, top, 0.6); paint(b.N, I.x0, I.x1, Y, top, 0.6);
        // two rows of pillars down the hall, a red runner up its aisle from the door
        for (const x of [90.5, 93.5, 96.5, 99.5]) for (const z of [cz - 2.4, cz + 2.4]) { pillar(x, z, Y + 0.02, top); k.ring(x, z, 0.36, band); }
        box(I.x0 + 0.3, 102.4, Y + 0.02, Y + 0.035, cz - 0.55, cz + 0.55, RED);
        // the altar at the far end: a dais the width of the hall's nave, a long table, three gilt Buddhas (the middle one
        // larger) before a gold ground, an offering table before them with butter lamps
        box(102.6, I.x1, Y, Y + 0.35, cz - 3.6, cz + 3.6, IN.DADO);
        box(102.55, I.x1, Y + 0.35, Y + 0.39, cz - 3.65, cz + 3.65, GOLD, 0.9);
        box(104.5, I.x1 - 0.1, Y + 0.39, Y + 1.25, cz - 3.0, cz + 3.0, RED);
        box(104.4, I.x1 - 0.05, Y + 1.25, Y + 1.3, cz - 3.1, cz + 3.1, GOLD);
        box(I.x1 - 0.07, I.x1 - 0.01, Y + 1.5, top - 0.8, cz - 3.3, cz + 3.3, 0xd7a62b, 0.9);
        buddha(105.3, Y + 1.3, cz, 1.45, -Math.PI / 2);
        for (const z of [cz - 2.1, cz + 2.1]) buddha(105.3, Y + 1.3, z, 1.05, -Math.PI / 2);
        box(103.0, 103.9, Y + 0.39, Y + 1.05, cz - 1.8, cz + 1.8, RED, 0.9);
        box(102.95, 103.95, Y + 1.05, Y + 1.09, cz - 1.85, cz + 1.85, GOLD);
        for (let z = cz - 1.6; z <= cz + 1.61; z += 0.4) { put(new THREE.CylinderGeometry(0.07, 0.05, 0.08, 6).translate(103.45, Y + 1.13, z), GOLD, 1.1); box(103.43, 103.47, Y + 1.17, Y + 1.27, z - 0.02, z + 0.02, 0xffd48a, 1.6); }
        fence(102.45, cz - 3.7, 102.45, cz + 3.7, band); fence(102.6, cz - 3.75, I.x1, cz - 3.75, band); fence(102.6, cz + 3.75, I.x1, cz + 3.75, band);
        // painted scrolls between the windows on the long walls; a great drum by the door
        for (const x of [91.6, 95.2, 98.8]) for (const [z, s2] of [[I.z0, 1], [I.z1, -1]] as const) {
          const z0 = z + s2 * 0.03, zz = (o: number) => z0 + s2 * o;
          box(x - 0.75, x + 0.75, Y + 1.5, Y + 4.4, Math.min(zz(0), zz(0.03)), Math.max(zz(0), zz(0.03)), 0x2a5a9a);
          box(x - 0.6, x + 0.6, Y + 1.75, Y + 4.05, Math.min(zz(0.03), zz(0.05)), Math.max(zz(0.03), zz(0.05)), 0x8a3a1c);
          box(x - 0.42, x + 0.42, Y + 2.2, Y + 3.75, Math.min(zz(0.05), zz(0.06)), Math.max(zz(0.05), zz(0.06)), [0xd7a62b, 0x2f7a4a, 0xc8642a][Math.round(x) % 3], 0.95);
        }
        {
          const dx = 89.4, dzz = I.z0 + 1.3;
          for (const o of [-0.75, 0.75]) box(dx + o - 0.06, dx + o + 0.06, Y, Y + 1.5, dzz - 0.06, dzz + 0.06, TIMBER);
          put(new THREE.CylinderGeometry(0.62, 0.62, 0.5, 20).rotateZ(Math.PI / 2).translate(dx, Y + 1.2, dzz), RED);
          for (const o of [-0.26, 0.26]) put(new THREE.CylinderGeometry(0.63, 0.63, 0.04, 20).rotateZ(Math.PI / 2).translate(dx + o, Y + 1.2, dzz), GOLD);
          k.ring(dx, dzz, 0.8, band);
        }
        // cushions in rows between the pillars, facing the altar, the aisle up the middle left clear
        k.cushions([92.0, 95.0, 98.0, 101.0].flatMap((x) => [cz - 1.9, cz - 1.0, cz + 1.0, cz + 1.9].map((z): [number, number, number] => [x, Y + 0.03, z])), Math.PI / 2);
        k.lamp(103.6, Y + 1.6, cz, 2.8, 11);
        k.lamp(96.0, top - 1.4, cz, 1.8, 13);
        k.lamp(90.0, top - 1.8, cz, 1.2, 9);
        roomFence(I.x0, I.x1, I.z0, I.z1, Y, [['x0', cz - 1.05, cz + 1.05]]);
      }
      cornice(cx, cz, w + 0.16, d + 0.16, b.top);
      // its roof: red, like the house's and the wing's, gold at the ridge's ends, and on the ridge a little lantern storey
      // under a gold roof and spire (the serto)
      const r = roofHip(cx, cz, b.top, w + 0.16, d + 0.16, 2.8, 0xa8352a, EAVE_OUT), ridge = (r.wt - 0.7) / 2; // (its eaves out as far as the front buildings', asked: 1.2 m, 2.4 high, first)
      for (const s of [-1, 1]) pinnacle(cx + s * ridge, r.top - 0.05, cz, 1);
      box(cx - 1.25, cx + 1.25, r.top - 0.9, r.top + 0.75, cz - 1.25, cz + 1.25, GOLD); // (its four sides gold: asked at world −244.5, 56.6, −84.6)
      box(cx - 1.33, cx + 1.33, r.top + 0.75, r.top + 1.05, cz - 1.33, cz + 1.33, MAROON);
      for (const f of [{ ax: 'x', s: -1, at: cx - 1.25 }, { ax: 'x', s: 1, at: cx + 1.25 }, { ax: 'z', s: -1, at: cz - 1.25 }, { ax: 'z', s: 1, at: cz + 1.25 }] as Face[]) fbox(f, (f.ax === 'z' ? cx : cz) - 0.35, (f.ax === 'z' ? cx : cz) + 0.35, r.top - 0.1, r.top + 0.55, 0, 0.04, DARK);
      frus(cx, cz, r.top + 1.05, 0.2, 5.0, 5.0, 4.8, 4.8, GOLD_EDGE); // (its eave wider: 1.25 m out, asked at world −245.8, 57.0, −84.7; 0.55 first)
      frus(cx, cz, r.top + 1.23, 1.2, 4.8, 4.8, 0.3, 0.3, GOLD);
      pinnacle(cx, r.top + 2.15, cz, 1.2);
      // the camera: its walls (the door open), the roof over the hall
      {
        const o0 = cx - w / 2 - 0.9, o1 = cx + w / 2 + 0.9, oz0 = cz - d / 2 - 0.9, oz1 = cz + d / 2 + 0.9;
        keepOut(o0, I.x0, fl, b.yt, oz0, cz - 1.0); keepOut(o0, I.x0, fl, b.yt, cz + 1.0, oz1); keepOut(o0, I.x0, yb + 3.2, b.yt, cz - 1.0, cz + 1.0);
        keepOut(I.x1, o1, fl, b.yt, oz0, oz1); keepOut(I.x0, I.x1, fl, b.yt, oz0, I.z0); keepOut(I.x0, I.x1, fl, b.yt, I.z1, oz1);
        keepOut(o0, o1, b.yt - 0.02, r.top + 3.5, oz0, oz1);
      }
      // nobody walks into its walls: circles round their foot (its doorway open)
      for (let x = Wl.x0; x <= Wl.x1 + 0.01; x += 0.8) { circle(x, Wl.z0 - 0.45, 0.45); circle(x, Wl.z1 + 0.45, 0.45); }
      for (let z = Wl.z0; z <= Wl.z1 + 0.01; z += 0.8) { if (Math.abs(z - cz) > 1.3) circle(Wl.x0 - 0.45, z, 0.45); circle(Wl.x1 + 0.45, z, 0.45); }
      // the house past its north end (NORTH_HOUSE), built as the temple is: the plinth, battered whitewash under the
      // kemar, two rows of windows each side, a red roof (square, so it rises to a point) and on it the lantern storey
      // under a gold roof and spire; its door to the terrace's walk. Hollow: a tall hall with a gallery along its side
      // by the west section (a stair up to it), a doorway from the gallery into the west section
      {
        const H = NORTH_HOUSE, Hw = H.walls, bt2 = BATTER * H.hw, hx = (Hw.x0 + Hw.x1) / 2, hz = (Hw.z0 + Hw.z1) / 2, w2 = Hw.x1 - Hw.x0 - 2 * bt2, d2 = Hw.z1 - Hw.z0 - 2 * bt2;
        box(H.x0, H.x1, fl - 0.2, H.top - 0.1, H.z0, H.z1, STONE, 0.9);
        box(H.x0 - 0.04, H.x1 + 0.04, H.top - 0.1, H.top, H.z0 - 0.04, H.z1 + 0.04, STONE, 1.05);
        box(H.x0 - 0.5, H.x0 + 0.05, fl - 0.1, N.step.top, hz - 1.4, hz + 1.4, STONE, 0.96); // (the step up at its door)
        const b2 = block(hx, hz, w2, d2, H.top, H.hw, 1.0, WHITE, 0.6), hi2 = H.top + 4.2, top2 = H.top + 7.4, J = b2.inner, G = H.wing, GY = G.top;
        for (const f of [b2.S, b2.W, b2.E]) f.open = (_u, y) => y > H.top && y < b2.yt;
        door(b2.W, hz, H.top, 2.0, 3.2, RED); // (on its side across the crevice from the temple, off the walk between them: asked at world −239.4, 46.7, −98.4; it was on the far side, over the drop)
        // (no small windows beside its door: asked at world −234.6, 48.2, −105.2)
        // (none low on the valley side (asked at world −234.3, 48.7, −99.1), nor on its side across the crevice from the temple, under its roof (−237.3, 48.2, −94.4))
        for (const f of [b2.S, b2.W, b2.E]) for (const u of [-2.9, 0, 2.9]) { if (f !== b2.E && u === 0) rabsel(f, (f.ax === 'z' ? hx : hz) + u, hi2, 1.4, 1.6, RED); rabsel(f, (f.ax === 'z' ? hx : hz) + u, top2, 1.4, 1.7, RED); } // (its middle row on the valley side and the door's one window: asked at world −233.9, 51.4, −98.7 and −236.8, 51.6, −106.5)
        // (the doorway from the gallery into the west section, through both walls)
        (b2.N.holes ??= []).push([hx - 0.7, hx + 0.7, GY, GY + 2.5]);
        medals(b2.S, hx - w2 / 2 + 0.7, hx + w2 / 2 - 0.7, b2.band);
        for (const f of [b2.W, b2.E]) medals(f, hz - d2 / 2 + 0.7, hz + d2 / 2 - 0.7, b2.band);
        b2.seal();
        {
          const Y = H.top, top = b2.yt, band = [Y - 0.6, Y + 2.6] as const, gb = [GY - 0.6, GY + 2.6] as const, GZ = J.z0 + 2.85;
          boards(J.x0, J.x1, J.z0, J.z1, Y + 0.02);
          ceiling(J.x0, J.x1, J.z0, J.z1, top, [], true, 2.3);
          paint(b2.W, J.z0, J.z1, Y, top, 0.6); paint(b2.E, J.z0, J.z1, Y, top, 0.6); paint(b2.S, J.x0, J.x1, Y, top, 0.6); paint(b2.N, J.x0, J.x1, Y, top, 0.6);
          // the gallery along the north wall, on posts; the stair up the east wall to its end (the door's in the west)
          boards(J.x0, J.x1, J.z0, GZ, GY);
          const sg = flight(J.x1 - 1.25, J.x1, J.z1 - 1.1, -1, Y + 0.02, GY, Y); // (its foot a metre in from the south wall: room to step onto it)
          boards(J.x1 - 1.25, J.x1, GZ, sg.zEnd, GY);
          for (let x = J.x1 - 1.3; x >= J.x0 + 0.2; x -= 2.6) { put(new THREE.CylinderGeometry(0.13, 0.15, GY - 0.22 - Y, 8).translate(x, (Y + GY - 0.22) / 2, GZ - 0.2), IN.PILLAR); k.ring(x, GZ - 0.2, 0.25, band); }
          box(J.x0, J.x1, GY - 0.44, GY - 0.22, GZ - 0.34, GZ - 0.06, TIMBER, 0.85);
          railing(J.x1 - 1.19, J.z1 - 1.2, J.x1 - 1.19, sg.zEnd + 0.1, Y + 0.02 + sg.rise, GY);
          railing(J.x0 + 0.05, GZ + 0.03, J.x1 - 1.25, GZ + 0.03, GY);
          railing(J.x1 - 1.19, sg.zEnd, J.x1 - 1.19, GZ + 0.03, GY);
          // in the middle of the hall a sand mandala on a low round dais, cushions round it; the gallery's cushions look down
          {
            const mx = hx - 0.7, mz = hz + 1.3, MY = Y + 0.02; // (the floor's middle clear of the stair: a way round it from the door to the stair's foot)
            put(new THREE.CylinderGeometry(1.7, 1.8, 0.4, 24).translate(mx, MY + 0.2, mz), RED);
            put(new THREE.CylinderGeometry(1.75, 1.75, 0.04, 24).translate(mx, MY + 0.42, mz), GOLD);
            const rings: [number, number][] = [[1.45, 0x2a5a9a], [1.3, 0xece6d8], [1.15, 0xc8302c], [1.0, 0x2f7a4a], [0.85, 0xf2c230]];
            rings.forEach(([rr, c], i) => box(mx - rr, mx + rr, MY + 0.44 + i * 0.012, MY + 0.452 + i * 0.012, mz - rr, mz + rr, c)); // (its squares, nested: the palace's walls)
            put(new THREE.CylinderGeometry(0.6, 0.6, 0.02, 20).translate(mx, MY + 0.51, mz), 0x2a5a9a);
            put(new THREE.CylinderGeometry(0.32, 0.32, 0.02, 16).translate(mx, MY + 0.525, mz), 0xd6a21e);
            k.ring(mx, mz, 2.0, band);
            const around: [number, number, number][] = [];
            for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; around.push([mx + Math.sin(a) * 2.5, MY + 0.01, mz + Math.cos(a) * 2.5]); }
            for (const p of around) k.cushions([p], Math.atan2(mx - p[0], mz - p[2]));
            k.cushions([hx - 2.4, hx, hx + 2.4].map((x): [number, number, number] => [x, GY + 0.01, J.z0 + 1.3]), 0);
          }
          k.lamp(hx - 0.7, Y + 2.0, hz + 1.3, 2.2, 10);
          k.lamp(hx, top - 1.6, hz, 1.6, 12);
          // walking: the hall's floor is the plinth's (cliffTemple.ts); the stair, the gallery and the doorway's passage are
          // floors over it
          k.floorAt(J.x1 - 1.25, J.x1, GZ, J.z1, (_x, z) => (z <= sg.zEnd ? GY : sg.at(z)), true);
          k.floorAt(J.x0, J.x1, J.z0 - 2.0, GZ, (x, z) => (z >= J.z0 ? GY : x > hx - 0.7 && x < hx + 0.7 ? GY : null), true);
          roomFence(J.x0, J.x1, J.z0, J.z1, Y, [['x0', hz - 1.05, hz + 1.05]]);
          fence(J.x1 - 1.37, J.z1 - 1.15, J.x1 - 1.37, GZ, [Y - 0.6, GY + 2.6]); // (the stair's open side: rail, and nobody under it)
          fence(J.x1 - 1.25, sg.zEnd - 0.12, J.x1, sg.zEnd - 0.12, band); // (its top's solid end, under the landing)
          fence(J.x0, GZ + 0.12, J.x1 - 1.25, GZ + 0.12, [GY - 0.6, GY + 2.6]); // (the gallery's edge)
          fence(J.x0 - 0.1, J.z0, J.x0 - 0.1, GZ, gb); fence(J.x1 + 0.1, J.z0, J.x1 + 0.1, sg.zEnd, gb);
          fence(J.x0, J.z0 - 0.1, hx - 0.75, J.z0 - 0.1, gb); fence(hx + 0.75, J.z0 - 0.1, J.x1, J.z0 - 0.1, gb);
          fence(hx - 0.8, J.z0, hx - 0.8, J.z0 - 1.95, gb); fence(hx + 0.8, J.z0, hx + 0.8, J.z0 - 1.95, gb); // (the doorway's passage)
          // the camera: walls (the door open; the doorway to the west section open), the roof over
          const o0 = hx - w2 / 2 - 0.9, o1 = hx + w2 / 2 + 0.9, oz1 = hz + d2 / 2 + 0.9;
          keepOut(J.x1, o1, fl, top, J.z0 - 0.3, oz1); keepOut(o0, J.x0, fl, top, J.z0 - 0.3, hz - 1.0); keepOut(o0, J.x0, fl, top, hz + 1.0, oz1); keepOut(o0, J.x0, Y + 3.2, top, hz - 1.0, hz + 1.0);
          keepOut(J.x0, J.x1, fl, top, J.z1, oz1);
          keepOut(J.x0, hx - 0.7, fl, top, J.z0 - 1.9, J.z0); keepOut(hx + 0.7, J.x1, fl, top, J.z0 - 1.9, J.z0); keepOut(hx - 0.7, hx + 0.7, GY + 2.5, top, J.z0 - 1.9, J.z0); keepOut(hx - 0.7, hx + 0.7, fl, GY - 0.22, J.z0 - 1.9, J.z0); // (both buildings' walls between them)
          keepOut(o0, o1, top - 0.02, top + 8, J.z0 - 1.2, oz1);
        }
        cornice(hx, hz, w2 + 0.16, d2 + 0.16, b2.top);
        const r2 = roofHip(hx, hz, b2.top, w2 + 0.16, d2 + 0.16, 3.0, 0xa8352a, EAVE_OUT); // (further out too, asked)
        box(hx - 1.25, hx + 1.25, r2.top - 0.9, r2.top + 0.75, hz - 1.25, hz + 1.25, GOLD); // (its four sides gold: asked at world −238.2, 61.2, −99.4)
        box(hx - 1.33, hx + 1.33, r2.top + 0.75, r2.top + 1.05, hz - 1.33, hz + 1.33, MAROON);
        for (const f of [{ ax: 'x', s: -1, at: hx - 1.25 }, { ax: 'x', s: 1, at: hx + 1.25 }, { ax: 'z', s: -1, at: hz - 1.25 }, { ax: 'z', s: 1, at: hz + 1.25 }] as Face[]) fbox(f, (f.ax === 'z' ? hx : hz) - 0.35, (f.ax === 'z' ? hx : hz) + 0.35, r2.top - 0.1, r2.top + 0.55, 0, 0.04, DARK);
        frus(hx, hz, r2.top + 1.05, 0.2, 5.0, 5.0, 4.8, 4.8, GOLD_EDGE); // (its eave wider, as the temple's: asked at world −237.2, 61.5, −102.2)
        frus(hx, hz, r2.top + 1.23, 1.2, 4.8, 4.8, 0.3, 0.3, GOLD);
        pinnacle(hx, r2.top + 2.15, hz, 1.2);
        keepOut(hx - w2 / 2 - 0.9, hx + w2 / 2 + 0.9, b2.yt, r2.top + 3.5, hz - d2 / 2 - 0.9, hz + d2 / 2 + 0.9);
        for (let x = Hw.x0; x <= Hw.x1 + 0.01; x += 0.8) circle(x, Hw.z1 + 0.45, 0.45); // (none on its side joined to the west section: the doorway's way between them)
        for (let z = Hw.z0; z <= Hw.z1 + 0.01; z += 0.8) { if (Math.abs(z - hz) > 1.3) circle(Hw.x0 - 0.45, z, 0.45); circle(Hw.x1 + 0.45, z, 0.45); }
        // its west section: a stone podium from the terrace up to 3 m over the house's floor, on a level cut into the hill
        // (cliffTemple.ts), and on it walls as tall as the house's, three rows of windows on its three open sides, its own
        // red roof (to a point, a gold finial on it), 3 m over the house's. Hollow: one hall the walls' height, a great
        // gilt Buddha in it facing the doorway from the house's gallery
        {
          const gz = (G.walls.z0 + G.walls.z1) / 2, gd = G.walls.z1 - G.walls.z0 - 2 * bt2;
          box(H.x0, H.x1, fl - 0.2, G.top - 0.1, G.z0, Hw.z0 + 0.05, STONE, 0.9);
          box(H.x0 - 0.04, H.x1 + 0.04, G.top - 0.1, G.top, G.z0 - 0.04, Hw.z0 + 0.05, STONE, 1.05);
          const b3 = block(hx, gz, w2, gd, G.top, H.hw, 1.0, WHITE, 0.6), K = b3.inner;
          for (const f of [b3.N, b3.W, b3.E]) f.open = (_u, y) => y > G.top && y < b3.yt;
          (b3.S.holes ??= []).push([hx - 0.7, hx + 0.7, GY, GY + 2.5]);
          for (const f of [b3.N, b3.W, b3.E]) for (const u of [-2.7, 0, 2.7]) smallWin(f, (f.ax === 'z' ? hx : gz) + u, G.top + 1.3, RED);
          for (const f of [b3.N, b3.W, b3.E]) for (const u of [-2.9, 0, 2.9]) { rabsel(f, (f.ax === 'z' ? hx : gz) + u, G.top + 4.2, 1.4, 1.6, RED); rabsel(f, (f.ax === 'z' ? hx : gz) + u, G.top + 7.4, 1.4, 1.7, RED); }
          medals(b3.N, hx - w2 / 2 + 0.7, hx + w2 / 2 - 0.7, b3.band);
          for (const f of [b3.W, b3.E]) medals(f, gz - gd / 2 + 0.7, gz + gd / 2 - 0.7, b3.band);
          b3.seal();
          {
            const Y = GY, top = b3.yt, band = [Y - 0.6, Y + 2.6] as const;
            boards(K.x0, K.x1, K.z0, K.z1, Y + 0.02);
            ceiling(K.x0, K.x1, K.z0, K.z1, top, [], true, 2.3);
            paint(b3.W, K.z0, K.z1, Y, top, 0.6); paint(b3.E, K.z0, K.z1, Y, top, 0.6); paint(b3.S, K.x0, K.x1, Y, top, 0.6); paint(b3.N, K.x0, K.x1, Y, top, 0.6);
            // (the passage between the two buildings' walls, lined)
            // (inside the cut, not on its faces: flush with the walls' cut edges and the sill under it, they flickered)
            box(hx - 0.7, hx - 0.66, Y, Y + 2.5, K.z1, J.z0, RED); box(hx + 0.66, hx + 0.7, Y, Y + 2.5, K.z1, J.z0, RED);
            box(hx - 0.7, hx + 0.7, Y + 2.46, Y + 2.5, K.z1, J.z0, RED); box(hx - 0.7, hx + 0.7, Y - 0.22, Y + 0.01, K.z1, J.z0, IN.FLOOR);
            // the great Buddha: a plinth, the lotus throne, the figure three times the house's below, a gold ground behind
            const sz = K.z0 + 2.7;
            box(hx - 2.9, hx + 2.9, Y, Y + 0.6, K.z0, K.z0 + 5.3, IN.DADO);
            box(hx - 2.95, hx + 2.95, Y + 0.6, Y + 0.64, K.z0, K.z0 + 5.35, GOLD, 0.9);
            box(hx - 3.2, hx + 3.2, Y + 1.0, top - 0.9, K.z0 + 0.01, K.z0 + 0.07, 0xd7a62b, 0.85);
            buddha(hx, Y + 0.64, sz, 2.9, 0);
            for (const sx of [-2.4, 2.4]) { put(new THREE.CylinderGeometry(0.22, 0.12, 0.14, 8).translate(hx + sx, Y + 0.71, K.z0 + 4.9), GOLD, 1.1); box(hx + sx - 0.04, hx + sx + 0.04, Y + 0.78, Y + 0.98, K.z0 + 4.86, K.z0 + 4.94, 0xffd48a, 1.6); }
            fence(hx - 3.0, K.z0 + 5.5, hx + 3.0, K.z0 + 5.5, band);
            k.cushions([hx - 2.0, hx - 0.7, hx + 0.7, hx + 2.0].map((x): [number, number, number] => [x, Y + 0.03, K.z1 - 1.2]), Math.PI);
            k.lamp(hx, Y + 1.5, K.z0 + 5.6, 2.6, 10);
            k.lamp(hx, top - 2.0, gz, 1.8, 13);
            k.floorAt(K.x0, K.x1, K.z0, K.z1, () => Y, false);
            roomFence(K.x0, K.x1, K.z0, K.z1, Y, [['z1', hx - 0.75, hx + 0.75]]);
            keepOut(hx - w2 / 2 - 0.9, K.x0, fl, top, gz - gd / 2 - 0.9, Hw.z0); keepOut(K.x1, hx + w2 / 2 + 0.9, fl, top, gz - gd / 2 - 0.9, Hw.z0);
            keepOut(K.x0, K.x1, fl, top, gz - gd / 2 - 0.9, K.z0); keepOut(K.x0, K.x1, fl, Y - 0.05, K.z0, K.z1);
          }
          cornice(hx, gz, w2 + 0.16, gd + 0.16, b3.top);
          const r3 = roofHip(hx, gz, b3.top, w2 + 0.16, gd + 0.16, 3.0, 0xa8352a, EAVE_OUT); // (further out too, asked)
          put(new THREE.CylinderGeometry(0.5, 0.28, 0.24, 10).translate(hx, r3.top - 0.02, gz), GOLD);
          pinnacle(hx, r3.top + 0.08, gz, 1.3);
          keepOut(hx - w2 / 2 - 0.9, hx + w2 / 2 + 0.9, b3.yt - 0.02, r3.top + 2.5, gz - gd / 2 - 0.9, Hw.z0);
          for (let x = H.x0; x <= H.x1 + 0.01; x += 0.8) circle(x, G.z0 - 0.45, 0.45);
          for (let z = G.z0; z <= Hw.z0; z += 0.8) { circle(H.x0 - 0.45, z, 0.45); circle(H.x1 + 0.45, z, 0.45); }
        }
      }
      k.frame.m = null;
    }

    // ---- gold ornaments on the main shrine's roof: a gyaltshen at each front corner of the lower golden roof, pinnacles at the back corners
    for (const z of [-27.1, -14.4]) gyaltshen(53.95, ROOF_CORNER_Y, z); // (on the house's roof over its walls' corners: up with it)
    for (const z of [-27.1, -14.4]) pinnacle(69.0, ROOF_CORNER_Y, z, 0.9);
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
  return { rabsel, smallWin, door, cornice, roofHip, pinnacle, build, finish, slab, wall, straight, paint, level, boards, ceiling, pillar, fence, roomFence, flight, rod, railing, buddha };
}
