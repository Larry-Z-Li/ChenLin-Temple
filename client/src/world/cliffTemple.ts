import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAVE_FALLS, caveFallsAt, caveFallsLocal } from '../config/layout';
import type { WorldContext } from '../core/context';
import { clamp, lerp, mulberry32, noise2, smoothstep } from '../core/math';
import { CUSHION_SEAT_Y, roundCushions } from '../buildings/cushion';
import { addLamp } from './lightPool';
import type * as CliffTempleModule from './cliffTemple';
import { nightGlow } from './nightGlow';
import { nameBoard } from '../buildings/signs';
import { getLocale, t } from '../i18n';
import { aroundHoles, BACK_RAISE, CIRCLE_R, CIRCLE_YELLOW, dzongKit, EAVE_OUT, IN, type Face, HOUSE_EAVE, RED_STRIPE, STRIPE_RED, UPPER_ROW_H, HOUSE_UPPER_WALL, NORTH_HOUSE, NORTH_PATH, NORTH_TEMPLE, WING_DROP, ntIn, ntOut } from './cliffTempleDzong';
import { firstTexture } from '../core/loadQueue';
import { assetUrl } from '../content/manifest';

/**
 * 崖寺, a Bhutanese cliff temple on the gorge's east (right-hand) wall, in the falls' own frame (x across, z toward
 * the valley), after the cliffside monasteries of Bhutan, but plainer:
 *
 *  - the platform: a level terrace (y 31) brought out of the wall, its front and sides rock faces falling away to the
 *    gorge floor (the terrain's own: terrain.ts calls cliffTempleGround), paved, with a timber railing round its edge;
 *  - three buildings on it, white walls under a red-brown band (kemar) with gold medallions: the main temple (two
 *    storeys, two tiers of red roof), the tower (tall, three tiers of gold roof) and the wing (a red hip roof);
 *    a tall flag pole in the courtyard, butter lamps at the doors;
 *  - the zigzag stair: four flights of stone steps from the gorge floor, turning on landings, walled on its open side
 *    (as the lookouts' cliff stair: fallsLookout.ts), cut into the rock on the other;
 *  - the overhang: a mass of rock standing out from the cliff over the buildings (the terrain can't overhang, so it
 *    is a mesh of its own, shaded like the cliff).
 * People walk the platform and the stair on the terrain's ground; the gorge's plants and the valley's scatter keep off.
 */
/** The platform's top (falls' frame): its sides, its back (inside the wall; the rock stands behind it) and its level. */
export const PLATFORM = { x0: 50, x1: 78, zb: -29, zf: -12.5, y: 31 } as const;
/**
 * Behind the tower (asked for at world -243.8, 37.8, -65.8: a door out of the tower's back, a path on, and a temple of
 * 20 by 10 m at its end, long north–south, since turned 30 degrees: cliffTempleDzong.ts): a terrace cut level into the
 * rock at the wing's floor height (`y`), its walls sheer, and the bay between the tower's back and the cliff (`bay`)
 * filled up to it. The terrace (COURT) runs from the bay's side (`x0`, from `z0` to `z1`) round the turned temple and
 * its path; on its east the rock rim, a few metres on the gorge. Floored in flagstones.
 */
export const TERRACE = { x0: 80.5, z0: -28, z1: -13.6, y: 37 + BACK_RAISE, bay: { x0: 76.8, x1: 80.5, z0: -29.4, z1: -12.3 } } as const;
/**
 * The terrace's outline (falls' frame, x, z; convex, counter-clockwise going round in x then z): what holds the bay's
 * side, the path and the temple's plinth with room round it (1.8 m on its west, 2 at its door end, 1.6 at its north
 * end, 0.9 on the east, where the rim falls away).
 */
const COURT: [number, number][] = (() => {
  const N = NORTH_TEMPLE, T = TERRACE, w = NORTH_PATH.half + 1, ps: [number, number][] = [[T.x0, T.z0], [T.x0, T.z1]];
  for (const [x, z] of [[N.x0 - 2, N.z0 - 1.8], [NORTH_HOUSE.x1 + 1.6, N.z0 - 1.8], [NORTH_HOUSE.x1 + 1.6, N.z1 + 0.9], [N.x0 - 2, N.z1 + 0.9]]) ps.push(ntOut(x, z)); // (on past the temple's north end round the house there, NORTH_HOUSE)
  for (const [x, z] of NORTH_PATH.pts) for (const o of [-w, w]) if (x > T.x0 + 0.5) ps.push([x, z + o]);
  // the hull (monotone chain), then cut to the bay's side
  ps.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], hi: [number, number][] = [];
  for (const p of ps) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of [...ps].reverse()) { while (hi.length > 1 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  return clipHalf([...lo.slice(0, -1), ...hi.slice(0, -1)], 1, 0, -T.x0);
})();
/** A convex polygon (x, z) cut to where a x + b z + c >= 0. */
function clipHalf(poly: [number, number][], a: number, b: number, c: number): [number, number][] {
  const out: [number, number][] = [], f = (p: [number, number]) => a * p[0] + b * p[1] + c;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], fp = f(p), fq = f(q);
    if (fp >= 0) out.push(p);
    if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out;
}
/** COURT's edges as half-planes (a x + b z + c >= 0 inside, a, b of unit length). */
const COURT_SIDES = COURT.map((p, i) => {
  const q = COURT[(i + 1) % COURT.length], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz), a = -dz / l, b = dx / l;
  return { a, b, c: -(a * p[0] + b * p[1]), p, q };
});
/** The terrace and its bay, a box round them (falls' frame). */
const COURT_BOX = { x0: TERRACE.bay.x0, x1: Math.max(...COURT.map((p) => p[0])), z0: Math.min(TERRACE.bay.z0, ...COURT.map((p) => p[1])), z1: Math.max(TERRACE.bay.z1, ...COURT.map((p) => p[1])) };
/** How far (lx, lz) is outside the terrace and its bay (0 on them). */
const terraceOut = (lx: number, lz: number) => {
  const B = TERRACE.bay, bay = Math.hypot(Math.max(B.x0 - lx, 0, lx - B.x1), Math.max(B.z0 - lz, 0, lz - B.z1));
  if (bay === 0 || COURT_SIDES.every((e) => e.a * lx + e.b * lz + e.c >= 0)) return 0;
  let d = bay;
  for (const { p, q } of COURT_SIDES) {
    const dx = q[0] - p[0], dz = q[1] - p[1], t = clamp(((lx - p[0]) * dx + (lz - p[1]) * dz) / (dx * dx + dz * dz), 0, 1);
    d = Math.min(d, Math.hypot(lx - p[0] - dx * t, lz - p[1] - dz * t));
  }
  return d;
};
/** On the turned temple's plinth, its step, or its path (and the landing at the tower's door): the ground's height there, or null. */
function northTempleTop(lx: number, lz: number): number | null {
  const N = NORTH_TEMPLE, [x, z] = ntIn(lx, lz), W = NORTH_PATH, L = W.landing;
  if (x > N.x0 && x < N.x1 && z > N.z0 && z < N.z1) return N.top;
  { const H = NORTH_HOUSE; if (x > H.x0 && x < H.x1 && z > H.z0 && z < H.z1) return H.top; if (Math.abs(z - (H.walls.z0 + H.walls.z1) / 2) < 1.4 && x > H.x0 - 0.5 && x <= H.x0) return N.step.top; } // (the step at its door, in its west side)
  if (Math.abs(z - N.path.cz) < N.path.half && x > N.step.x0 && x <= N.x0) return N.step.top;
  if (lx > L.x0 && lx < L.x1 && lz > L.z0 && lz < L.z1) return L.top;
  let d = Infinity;
  for (let i = 1; i < W.pts.length; i++) {
    const p = W.pts[i - 1], q = W.pts[i], dx = q[0] - p[0], dz = q[1] - p[1], t = clamp(((lx - p[0]) * dx + (lz - p[1]) * dz) / (dx * dx + dz * dz), 0, 1);
    d = Math.min(d, Math.hypot(lx - p[0] - dx * t, lz - p[1] - dz * t));
  }
  return d < W.half ? W.top : null;
}
/** The walkway: a ledge out from the platform's front along the house's side wall, from the yard to the side door (57.1, -13.3). */
const LEDGE = { x0: 50, x1: 58.5, z0: -12.5, z1: -10, y: 31.17 };
/** The stair's way up, point by point (falls' frame x, z; world y): flights that rise between two points, landings that don't. */
const WAY: [number, number, number][] = [
  [44, 3.5, 2.2], [33, 0.5, 9.0], // flight 1 (west)
  [32, -3, 9.0], // landing
  [44.5, -6, 16.2], // flight 2 (east)
  [45.5, -9.5, 16.2],
  [34, -12, 23.6], // flight 3 (west)
  [33.5, -15.2, 23.6],
  [49, -14.2, 31], // flight 4 (east), into the platform
  [51.5, -13.5, 31], [52, -19, 31], // and across to the courtyard
];
const HALF = 1.1;
/** The stone flights' treads and landings stand this far over the ground shaped under them (m): never level with it (the grass-green ground showed through the treads, and a landing z-fought with it). */
const LIFT = 0.1;
/** Which of the stair's pieces (SEGS) are stone steps on a shallow ledge of the cliff, and which hang in timber on its face. */
const STONE_SEGS = [6, 7, 8];
const HUNG_SEGS = new Set([0, 1, 2, 3, 4, 5]);
/**
 * The landings where the stair turns back (falls' frame): wide pads, not strips (asked for: the pivot was too cramped, at the
 * third landing and then the first; the second, on the east, asked at world −229.1, 16.2, −35.0), about 3.4 m by 6.5 m, the
 * edge on the flights' ends their inner one (`out`: the side away from it, −1 west, 1 east); `mouth`: the short piece of
 * parapet on the inner edge between the two flights' mouths (z from, to).
 */
const PADS = [
  { seg: 1, x0: 29.6, x1: 33, z0: -4.6, z1: 1.9, mouth: [-2, -0.75], out: -1 },
  { seg: 3, x0: 44.5, x1: 47.9, z0: -11.1, z1: -4.4, mouth: [-8.3, -7.2], out: 1 },
  { seg: 5, x0: 30.7, x1: 34, z0: -16.9, z1: -10.5, mouth: [-14.1, -13.1], out: -1 },
] as const;
const padOf = (i: number) => PADS.find((p) => p.seg === i);
/** How far the rock is opened west of the platform's edge (m) at `lz`: a ragged bay by the stair's arrival (asked for at world -239, 31, -37). */
const openW = (lz: number) => 2.2 * smoothstep(-25, -23, lz) * (1 - smoothstep(-16.5, -14.8, lz)) * (0.75 + 0.25 * nz(lz * 0.6, 7));
const SEGS = WAY.slice(0, -1).map(([ax, az, ay], i) => {
  const [bx, bz, by] = WAY[i + 1], len = Math.hypot(bx - ax, bz - az);
  return { ax, az, ay, bx, bz, by, len, ux: (bx - ax) / len, uz: (bz - az) / len, rise: by - ay };
});
const WAY_BOX = { x0: 26, x1: 56, z0: -30, z1: 8 };
const nz = (x: number, y: number) => noise2(x, y) * 2 - 1;
/** A face of rock below a level top, `e` m out past its edge, to its foot `run` m out: 1 on the top, 0 at the foot. */
const fall = (e: number, run: number, p = 1.9) => (1 - clamp(e / run, 0, 1)) ** p;

/** Each piece's distance from the stair's edge at a point (under 0 on it) and its walking height there. */
function wayAt(lx: number, lz: number, i: number) {
  const g = SEGS[i], k = clamp((lx - g.ax) * g.ux + (lz - g.az) * g.uz, 0, g.len);
  return { edge: Math.hypot(lx - g.ax - g.ux * k, lz - g.az - g.uz * k) - HALF, y: g.ay + g.rise * (k / g.len) + (g.rise ? 0.07 : 0), k }; // (a hair over the ramp: the player stands on the middle of a tread's rise)
}
/** The nearest piece: its distance from the stair's edge and its walking height. */
function nearWay(lx: number, lz: number) {
  let best = wayAt(lx, lz, 0), at = 0;
  for (let i = 1; i < SEGS.length; i++) { const w = wayAt(lx, lz, i); if (w.edge < best.edge) (best = w), (at = i); }
  return { ...best, i: at };
}

/**
 * The ground (`h`, world y) as the temple shapes it: the platform level over its top (cut down into the wall behind,
 * built up before it), its front and sides rock falling to the floor (standing out in buttresses, back in bays); the
 * stair on a flank of rock built up under it (each flight's level carried out and down at a steep angle, the flights'
 * flanks running together) and cut sheer into the wall where that stands higher.
 */
export function cliffTempleGround(lx: number, lz: number, h: number) {
  const P = PLATFORM;
  let y = h;
  if (lx > P.x0 - 14 && lx < P.x1 + 14 && lz > P.zb - 4 && lz < P.zf + 16) {
    const dx = Math.max(P.x0 - openW(lz) - lx, 0, lx - P.x1), dz = Math.max(0, lz - P.zf), e = Math.hypot(dx, dz);
    if (e <= 0 && lz > P.zb) y = P.y;
    else {
      const run = 4 + 8 * (dz / (e + 1e-6)) + 2 * (0.5 + 0.5 * nz(lx * 0.2, lz * 0.2)), bay = 1.4 * nz(lx * 0.35 + 4, lz * 0.35 + 9) * smoothstep(0, 3, e);
      const keep = smoothstep(P.y + 0.3, P.y + 2, h) * (dx / (e + 1e-6)), // (rock stands on at the sides only: in front of the platform it falls away)
         face = e <= 0 ? 1 - smoothstep(0, 1.1, P.zb - lz) : fall(e - bay, run);
      y = lerp(h, lerp(P.y, h, e <= 0 ? 1 : keep), face);
    }
  }
  // the stair does not dig or build up the cliff: its stone flights stand on a shallow ledge just their width, the rest hang
  let tread = -Infinity; // (on a stone flight's own treads, off the pads: the cuts below never dig under them. They did, by the third
  // landing: flight 4's first steps stood over a hollow cut 1.5 m under them, and people walked in it, asked at world −234.9, 23.2, −24.5)
  if (lx > WAY_BOX.x0 && lx < WAY_BOX.x1 && lz > WAY_BOX.z0 && lz < WAY_BOX.z1) {
    let best = null as ReturnType<typeof wayAt> | null;
    for (const i of STONE_SEGS) { const w = wayAt(lx, lz, i); if (!best || w.edge < best.edge) best = w; }
    if (best && best.edge < 1.6) y = lerp(best.y, y, smoothstep(0.7, 1.35, best.edge)); // (the piece nearest the point shapes it: a landing's ledge doesn't bury the flight's last treads)
    if (best && best.edge < 0.3 && !PADS.some((p) => lx > p.x0 && lx < p.x1 && lz > p.z0 && lz < p.z1)) tread = y;
  }
  // the hung flights 2-4 and their landings need the rock clear of them (the third landing's rock stood 2 m up through its floor and parapet):
  // cut down to under their slab along their own width and a little beyond, easing back to the cliff by 2 m out
  if (lx > WAY_BOX.x0 && lx < WAY_BOX.x1 && lz > WAY_BOX.z0 && lz < WAY_BOX.z1) for (const i of [0, 1, 2, 3, 4, 5]) {
    const w = wayAt(lx, lz, i), under = w.y - (i ? 0.5 : 0.12); // (flight 1 keeps its natural ground: only what stands over its treads goes)
    if (w.edge < 2 && y > under) y = lerp(under, y, smoothstep(0.7, 2, w.edge));
  }
  // the turning landings' pads: the rock cleared under them and a little round them
  for (const PAD of PADS) if (lx > PAD.x0 - 3 && lx < PAD.x1 + 3 && lz > PAD.z0 - 3 && lz < PAD.z1 + 3) {
    const e = Math.hypot(Math.max(PAD.x0 - lx, 0, lx - PAD.x1), Math.max(PAD.z0 - lz, 0, lz - PAD.z1)), under = SEGS[PAD.seg].ay - 0.5;
    if (e < 2 && y > under) y = lerp(under, y, smoothstep(0.7, 2, e));
  }
  y = Math.max(y, tread);
  // MASSING MOCK: rock built up under the two new wings (flat top, steep noisy flanks), never over the platform's front strip
  for (const r of MOUNDS) {
    if (lx < r.x0 - 14 || lx > r.x1 + 14 || lz < r.z0 || lz > r.z1 + 14) continue;
    const dx = Math.max(r.x0 - lx, 0, lx - r.x1), dz = Math.max(0, lz - r.z1), e = Math.hypot(dx, dz);
    const run = 7 + 3 * (0.5 + 0.5 * nz(lx * 0.2, lz * 0.2)), bay = 1.2 * nz(lx * 0.35 + 4, lz * 0.35 + 9) * smoothstep(0, 3, e);
    y = Math.max(y, e <= 0 ? Math.max(h, r.top) : lerp(h, Math.max(h, r.top), fall(e - bay, run)));
  }
  // the rock that stood up past the terrace's east edge, along the temple (asked for at world −234.4, 39.6, −82.4: removed):
  // under the terrace's floor there, falling away to the gorge
  if (lx > COURT_BOX.x0 - 12 && lx < COURT_BOX.x1 + 12 && lz > COURT_BOX.z0 - 12 && lz < COURT_BOX.z1 + 16) {
    const [x, z] = ntIn(lx, lz), z0 = NORTH_TEMPLE.z1 + 0.9;
    const k = smoothstep(84, 88, x) * (1 - smoothstep(113, 116, x)) * smoothstep(z0 - 0.5, z0 + 0.3, z);
    if (k > 0 && terraceOut(lx, lz) > 0) y = Math.min(y, lerp(y, TERRACE.y - 0.6 - 0.9 * Math.max(0, z - z0), k));
  }
  // the level cut into the hill for the house's west section (NORTH_HOUSE.wing), 3 m over the terrace: under its podium
  // and a little round it, its walls sheer (built up where the ground fell short)
  if (lx > COURT_BOX.x0 && lx < COURT_BOX.x1 + 20 && lz > COURT_BOX.z0 - 24 && lz < COURT_BOX.z1 + 12) {
    const H = NORTH_HOUSE, G = H.wing, [x, z] = ntIn(lx, lz);
    const e = Math.hypot(Math.max(H.x0 - 0.9 - x, 0, x - H.x1 - 0.9), Math.max(G.z0 - 0.9 - z, 0, z - H.z0));
    if (e < 0.8) y = lerp(G.ground, y, smoothstep(0, 0.8, e));
  }
  // the terrace behind the tower: level; cut down into the rock where the hill stands higher (its walls sheer), and,
  // raised to the tower's back door (BACK_RAISE), built up where the ground lies lower: rock falling away from its edge
  // over what stood under it (asked: the walls below covered with terrain). Sheer still by the tower (its side windows
  // and the wing's stay clear), the fall widening from the bay's far side out.
  if (lx > COURT_BOX.x0 - 14 && lx < COURT_BOX.x1 + 14 && lz > COURT_BOX.z0 - 14 && lz < COURT_BOX.z1 + 16) {
    const e = terraceOut(lx, lz), T = TERRACE.y;
    if (e === 0 || y >= T) { if (e < 0.8) y = lerp(T, y, smoothstep(0, 0.8, e)); }
    else {
      const run = lerp(0.8, 7 + 3 * (0.5 + 0.5 * nz(lx * 0.2, lz * 0.2)), smoothstep(TERRACE.bay.x1, TERRACE.bay.x1 + 6, lx));
      const bay = 1.2 * nz(lx * 0.35 + 4, lz * 0.35 + 9) * smoothstep(0, 3, e) * smoothstep(TERRACE.bay.x1, TERRACE.bay.x1 + 6, lx);
      y = lerp(y, T, fall(Math.max(0, e - bay), run));
    }
  }
  // under the rooms in the tower and the wing (cliffTempleDzong.ts): the rock cut down under their floors (it stood up
  // through them), easing back up to the terrace behind the tower inside its east wall's thickness (76.6 to 77.1: the
  // drawn ground's squares are 0.6 m, so its slope stays in the wall); last, so the terrace's edge can't lift it again
  if (lx > 69.4 && lx < 77.9 && lz > -27.6 && lz < -14.0) y = Math.min(y, lerp(36.9, y, smoothstep(76.7, 77.1, lx)));
  if (lx > 61.2 && lx < 72.3 && lz > -13.8 && lz < -3.0) y = Math.min(y, 36.9);
  return y;
}
/** The rock under the new wings: [tall wing's platform extension east, right wing's mound]. */
const MOUNDS = [{ x0: 63, x1: 73.5, z0: -12.4, z1: -5.8, top: 37 - WING_DROP }];

/** On any of its ground (the platform and its faces, the stair and its flank), give or take `margin` m: plants keep off. */
export function onCliffTemple(lx: number, lz: number, margin = 0) {
  const P = PLATFORM;
  if (lx > P.x0 - 9 - margin && lx < P.x1 + 9 + margin && lz > P.zb - margin && lz < P.zf + 13 + margin) return true;
  if (lx > 50 - margin && lx < 97 + margin && lz > P.zb - margin && lz < 14 + margin) return true; // (the new wings' rock)
  if (terraceOut(lx, lz) < 3 + margin) return true; // (the terrace behind the tower, and its walls)
  { const H = NORTH_HOUSE, [x, z] = ntIn(lx, lz); if (x > H.x0 - 3 - margin && x < H.x1 + 3 + margin && z > H.wing.z0 - 3 - margin && z < H.z0 + margin) return true; } // (the cut for the house's west section)
  if (lx < WAY_BOX.x0 - margin || lx > WAY_BOX.x1 + margin || lz < WAY_BOX.z0 - margin || lz > WAY_BOX.z1 + margin) return false;
  return nearWay(lx, lz).edge < 5 + margin;
}
/** On the platform's top, or the stair's treads (not its flank): whatever stands there stands on built ground. */
export function onCliffTempleTop(lx: number, lz: number) {
  const P = PLATFORM;
  return (lx > P.x0 && lx < P.x1 && lz > P.zb && lz < P.zf) || terraceOut(lx, lz) <= 0 || (lx > WAY_BOX.x0 && lx < WAY_BOX.x1 && lz > WAY_BOX.z0 && lz < WAY_BOX.z1 && nearWay(lx, lz).edge < 0.4 && !STONE_SEGS.includes(nearWay(lx, lz).i));
}

// ---- colours: whitewash, the red-brown band, gold, timber, stone
const C_RED = 0xa8402c; // (the windows' painted frames: all red (there was blue and green too), as asked)
const WHITE = 0xece6d8, MAROON = 0x7a2c20, GOLD = 0xd6a21e, TIMBER = 0x7d3d26, STONE = 0x9a9285, RED = 0xa8402c;
/**
 * What lies a few centimetres off what's under it: the red bands round the walls (3 cm off the whitewash), the window
 * frames, the gold trims and medallions on the maroon band, the yellow circles, the roofs' gilt edges. Drawn in a mesh of
 * their own a step nearer (polygon offset): from far off (some 200 m and more) the depth buffer can't tell 3 cm apart and
 * they flickered into what's under them (asked 2026-12-11, "glitches from afar"). Close to, the step is under a millimetre.
 */
const OVERLAYS = new Set([RED, GOLD, CIRCLE_YELLOW, 0xa8761a /* (the gilt roof edges: cliffTempleDzong.ts GOLD_EDGE) */]);

/**
 * Builds the temple: its stones, walls and roofs in one vertex-coloured mesh (in the falls' frame, set on the world
 * like the lookouts'), the overhang's rock in another; the circles that keep people on the platform, the stair and
 * out of the walls; the lamps; the platform's paved floor as ground to stand on.
 */
/** The rock lip over the buildings: off (the user asked for the rock at world -242, 50, -41 removed: it was this). */
const OVERHANG = false;
/** The 'in renovation' barrier across the way to the stair's foot (施工中 / Under construction): set false to take it, its sign and its circles away. (Taken away: asked at world −216.3, 2.6, −35.1.) */
const CONSTRUCTION_BARRIER = true; // (back, "seal the front with under construction": only "flytest" goes through, core/collisions.ts addGate)
/** A lamp, unless the build is a live swap in local dev (the first build's lamps stay: a reload moves them). */
const poolLamp = (l: Parameters<typeof addLamp>[0]) => { if (!swapping) addLamp(l); };
let swapping = false;
export function buildCliffTemple(ctx: WorldContext) {
  const before = new Set(ctx.scene.children), nb = ctx.cameraBlockers.length, nu = ctx.updaters.length;
  buildNow(ctx);
  // (local dev: what this build put in the game, for the next saved edit to swap out)
  if (import.meta.hot) Object.assign(import.meta.hot.data, { ctx, objs: ctx.scene.children.filter((c) => !before.has(c)), blockers: ctx.cameraBlockers.slice(nb), updaters: ctx.updaters.slice(nu) });
}
/**
 * Local dev, an edit to this file or cliffTempleDzong.ts saved: the old buildings out of the game, the new ones in,
 * no reload (vite.config.ts). Its circles, walkable ground, lamps and the ground's shape (terrain.ts) stay as the page
 * first built them: changes to those show after a reload.
 */
export function hotSwap() {
  const d = import.meta.hot?.data as { ctx?: WorldContext; objs: THREE.Object3D[]; blockers: THREE.Object3D[]; updaters: unknown[] } | undefined;
  if (!d?.ctx) return;
  const ctx = d.ctx;
  for (const o of d.objs) {
    ctx.scene.remove(o);
    o.traverse((m) => { if ((m as THREE.Mesh).isMesh && !(m as THREE.Sprite).isSprite) (m as THREE.Mesh).geometry.dispose(); });
  }
  const drop = <T,>(list: T[], gone: unknown[]) => { for (const g of gone) { const i = list.indexOf(g as T); if (i >= 0) list.splice(i, 1); } };
  drop(ctx.cameraBlockers, d.blockers);
  drop(ctx.updaters, d.updaters);
  const ground = Object.create(ctx.ground) as WorldContext['ground'], collisions = Object.create(ctx.collisions) as WorldContext['collisions'];
  ground.addSurface = () => {};
  collisions.addCircle = () => {};
  swapping = true;
  try { buildCliffTemple({ ...ctx, ground, collisions }); } finally { swapping = false; }
  d.ctx = ctx;
  console.info('[cliff temple] swapped in live');
}
if (import.meta.hot) import.meta.hot.accept((m) => { if (m) (m as unknown as typeof CliffTempleModule).hotSwap(); });
function buildNow(ctx: WorldContext) {
  const P = PLATFORM, rng = mulberry32(5521), parts: THREE.BufferGeometry[] = [], over: THREE.BufferGeometry[] = [], col = new THREE.Color();
  // (the kit's frame: while set, what's built is moved by it first: the north temple, built as drawn, then turned)
  const frame = { m: null as THREE.Matrix4 | null }, fv = new THREE.Vector3();
  const inFrame = (lx: number, lz: number): [number, number] => (frame.m ? (fv.set(lx, 0, lz).applyMatrix4(frame.m), [fv.x, fv.z]) : [lx, lz]);
  const gy = (lx: number, lz: number) => ctx.ground.heightAt(...caveFallsAt(...inFrame(lx, lz)));
  const circle = (lx: number, lz: number, r: number) => ctx.collisions.addCircle(...caveFallsAt(...inFrame(lx, lz)), r);
  const put = (g: THREE.BufferGeometry, base: number, shade = 1) => {
    if (frame.m) g.applyMatrix4(frame.m);
    const n = g.attributes.position.count, c = new Float32Array(n * 3);
    col.set(base).multiplyScalar(shade * (0.93 + rng() * 0.1));
    for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.deleteAttribute('uv');
    (OVERLAYS.has(base) ? over : parts).push(g.index ? g.toNonIndexed() : g);
  };
  /** A box from corner to corner. */
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, base: number, shade = 1) =>
    put(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), base, shade);
  /** A hip roof or a tapering block: `wb` by `db` at `y`, `wt` by `dt` at `y + h`. */
  const frus = (cx: number, cz: number, y: number, h: number, wb: number, db: number, wt: number, dt: number, base: number, caps = true) => {
    const g = new THREE.BoxGeometry(wb, h, db), p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setXYZ(i, (p.getX(i) * wt) / wb, p.getY(i), (p.getZ(i) * dt) / db);
    if (!caps) { const ix = Array.from(g.index!.array); g.setIndex([...ix.slice(0, 12), ...ix.slice(24, 36)]); } // (its sloping sides only: the top and the bottom left out)
    g.computeVertexNormals();
    put(g.translate(cx, y + h / 2, cz), base);
  };
  const post = (x: number, y0: number, y1: number, z: number, r: number, base: number, seg = 6) => put(new THREE.CylinderGeometry(r, r, y1 - y0, seg).translate(x, (y0 + y1) / 2, z), base);
  /** A line of gold medallions on a face: along x at z (facing +z), or along z at x (facing ±x by `dir`). */
  const medallions = (a0: number, a1: number, y: number, fixed: number, alongX: boolean) => {
    const n = Math.max(1, Math.floor((a1 - a0) / 0.95));
    for (let i = 0; i < n; i++) {
      const a = a0 + ((i + 0.5) * (a1 - a0)) / n, g = new THREE.CylinderGeometry(0.17, 0.17, 0.07, 6);
      put(alongX ? g.rotateX(Math.PI / 2).translate(a, y, fixed) : g.rotateZ(Math.PI / 2).translate(fixed, y, a), GOLD);
    }
  };
  const ring = (lx: number, lz: number, r: number, band: readonly [number, number]) => ctx.collisions.addCircle(...caveFallsAt(...inFrame(lx, lz)), r, false, false, band);
  /** Ground over a box of the kit's frame (as drawn, if it's set): `f` gets the frame's x, z. */
  const floorAt = (x0: number, x1: number, z0: number, z1: number, f: (lx: number, lz: number) => number | null, layer: boolean) => {
    const c = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z]) => caveFallsAt(...inFrame(x, z))), inv = frame.m ? frame.m.clone().invert() : null, v = new THREE.Vector3();
    ctx.ground.addSurface(Math.min(...c.map((q) => q[0])), Math.max(...c.map((q) => q[0])), Math.min(...c.map((q) => q[1])), Math.max(...c.map((q) => q[1])), (x, z) => {
      let [lx, lz] = caveFallsLocal(x, z);
      if (inv) { v.set(lx, 0, lz).applyMatrix4(inv); lx = v.x; lz = v.z; }
      return lx >= x0 && lx <= x1 && lz >= z0 && lz <= z1 ? f(lx, lz) : null;
    }, false, layer);
  };
  const lamp = (lx: number, y: number, lz: number, intensity = 2.2, range = 9) => { const [x, z] = caveFallsAt(...inFrame(lx, lz)); poolLamp({ x, y, z, color: 0xffb868, intensity, range, decay: 1.5, indoor: true }); };
  let mats = 0; // (the cushions' seat ids, numbered on through the temple)
  const cushions = (at: [number, number, number][], face: number) => {
    const spots: [number, number, number][] = [];
    for (const [lx, y, lz] of at) {
      const [wx, wz] = caveFallsAt(...inFrame(lx, lz)), [ax, az] = caveFallsAt(...inFrame(lx + Math.sin(face), lz + Math.cos(face))), l = Math.hypot(ax - wx, az - wz), fx = (ax - wx) / l, fz = (az - wz) / l, id = `cliff-temple-mat-${mats++}`;
      spots.push([wx, y, wz]);
      ctx.seats.set(id, { id, kind: 'cushion', x: wx, y: y + CUSHION_SEAT_Y, z: wz, yaw: Math.atan2(fx, fz) + Math.PI, exit: [-fx * 0.95, -fz * 0.95], occupiedBy: null });
    }
    if (spots.length) ctx.scene.add(roundCushions(spots));
  };
  const dz = dzongKit({ ctx, put, box, frus, circle, gy, frame, ring, floorAt, lamp, cushions });
  const y0 = P.y;

  // ---- the platform: its floor of flagstones, a kerb of stone round its edge
  {
    const T = 2.3, y = y0 + 0.06;
    for (let ix = 0; ix * T < P.x1 - P.x0; ix++) for (let iz = 0; iz * T < P.zf - P.zb; iz++) {
      const xa = P.x0 + ix * T, xb = Math.min(P.x1, xa + T), za = P.zf - (iz + 1) * T, zb = Math.min(P.zf, za + T);
      if (xb - xa < 0.1) continue;
      const g = new THREE.PlaneGeometry(xb - xa - 0.05, zb - Math.max(za, P.zb) - 0.05).rotateX(-Math.PI / 2).translate((xa + xb) / 2, y, (Math.max(za, P.zb) + zb) / 2);
      put(g, 0xa9a194, (ix + iz) % 2 ? 0.9 : 1.04);
    }
    box(P.x0 - 0.2, P.x1 + 0.2, y0 - 0.5, y0 + 0.12, P.zf, P.zf + 0.4, STONE, 0.9); // (the front's kerb, the sides' on the same line)
    box(P.x0 - 0.4, P.x0, y0 - 0.5, y0 + 0.12, P.zb + 1.5, P.zf + 0.4, STONE, 0.9);
    box(P.x1, P.x1 + 0.4, y0 - 0.5, y0 + 0.12, P.zb + 1.5, P.zf + 0.4, STONE, 0.9);
    ctx.ground.addSurface(...(() => { const c = [[P.x0, P.zb], [P.x1, P.zb], [P.x0, P.zf], [P.x1, P.zf]].map(([x, z]) => caveFallsAt(x, z)); return [Math.min(...c.map((p) => p[0])), Math.max(...c.map((p) => p[0])), Math.min(...c.map((p) => p[1])), Math.max(...c.map((p) => p[1]))] as [number, number, number, number]; })(), (x, z) => {
      const [lx, lz] = ((s, c, dx, dz) => [dx * c - dz * s, dx * s + dz * c])(Math.sin(CAVE_FALLS.yaw), Math.cos(CAVE_FALLS.yaw), x - CAVE_FALLS.x, z - CAVE_FALLS.z);
      return lx > P.x0 && lx < P.x1 && lz > P.zb && lz < P.zf ? y0 + 0.06 : null;
    });
  }

  // ---- the terrace behind the tower (TERRACE, COURT): flagstones like the platform's, square to the tower, cut to its
  // outline; underfoot, they, the path, the step and the plinth of the temple at its end (cliffTempleDzong.ts); circles
  // round its edge, at the foot of its rock walls and along the rim on its east
  {
    const T = TERRACE, B = T.bay, N = NORTH_TEMPLE, y = N.floor, S = 2.3, sh = 0.025;
    const underPlinth = (x: number, z: number) => { const [u, v] = ntIn(x, z), H = NORTH_HOUSE; return (u > N.x0 + 0.1 && u < N.x1 - 0.1 && v > N.z0 + 0.1 && v < N.z1 - 0.1) || (u > H.x0 + 0.1 && u < H.x1 - 0.1 && v > H.wing.z0 + 0.1 && v < H.z1 - 0.1); };
    /** A flat stone, its outline convex. */
    const flat = (poly: [number, number][], shade: number) => {
      let a = 0;
      for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
      if (poly.length < 3 || Math.abs(a) < 0.02) return;
      const ring = a > 0 ? [...poly].reverse() : poly, pos: number[] = []; // (wound so that its face looks up)
      for (let i = 1; i < ring.length - 1; i++) for (const p of [ring[0], ring[i], ring[i + 1]]) pos.push(p[0], y, p[1]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      put(g, 0xa9a194, shade);
    };
    const iz0 = Math.floor((COURT_BOX.z0 - B.z0) / S), iz1 = Math.ceil((COURT_BOX.z1 - B.z0) / S);
    for (let ix = 0; B.x0 + ix * S < COURT_BOX.x1; ix++) for (let iz = iz0; iz < iz1; iz++) {
      const xa = B.x0 + ix * S, xb = xa + S, za = B.z0 + iz * S, zb = za + S, shade = ((ix + iz) & 1) ? 0.9 : 1.04;
      // (in the bay: trimmed to it; on the terrace: cut to its outline, and none all under the plinth)
      const x0c = Math.max(xa, B.x0), x1c = Math.min(xb, B.x1), z0c = Math.max(za, B.z0), z1c = Math.min(zb, B.z1);
      if (x1c - x0c > 0.1 && z1c - z0c > 0.1) put(new THREE.PlaneGeometry(x1c - x0c - 0.05, z1c - z0c - 0.05).rotateX(-Math.PI / 2).translate((x0c + x1c) / 2, y, (z0c + z1c) / 2), 0xa9a194, shade);
      if (xb <= T.x0) continue;
      const sq: [number, number][] = [[xa + sh, za + sh], [xb - sh, za + sh], [xb - sh, zb - sh], [xa + sh, zb - sh]];
      if (sq.every(([x, z]) => underPlinth(x, z))) continue;
      let poly = sq;
      for (const e of COURT_SIDES) if (poly.length) poly = clipHalf(poly, e.a, e.b, e.c);
      flat(poly, shade);
    }
    const cs = [[COURT_BOX.x0, COURT_BOX.z0], [COURT_BOX.x1, COURT_BOX.z0], [COURT_BOX.x0, COURT_BOX.z1], [COURT_BOX.x1, COURT_BOX.z1]].map(([x, z]) => caveFallsAt(x, z));
    ctx.ground.addSurface(Math.min(...cs.map((p) => p[0])), Math.max(...cs.map((p) => p[0])), Math.min(...cs.map((p) => p[1])), Math.max(...cs.map((p) => p[1])), (x, z) => {
      const [lx, lz] = caveFallsLocal(x, z);
      if (terraceOut(lx, lz) > 0) return null;
      return northTempleTop(lx, lz) ?? y;
    });
    // its edge: the bay's ends beside the tower (a drop to the platform's side strips, and the ground falling to the
    // cliff's front), the step in its width where the bay meets the terrace, and the terrace's own outline, 0.35 in
    const k = 0.35, edge = (ax: number, az: number, bx: number, bz: number) => { const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.6)); for (let q = 0; q <= n; q++) ring(lerp(ax, bx, q / n), lerp(az, bz, q / n), 0.42, [y - 1.5, y + 2.6]); }; // (at the terrace's height: the west section's hall, up on its own level, stands over its line)
    const tx = 77.3, bx1 = B.x1 - k;
    edge(tx, B.z0 + k, bx1, B.z0 + k);
    edge(bx1, B.z0 + k, bx1, T.z0 + k);
    edge(bx1, T.z1 - k, bx1, B.z1 - k);
    edge(bx1, B.z1 - k, tx, B.z1 - k);
    edge(tx, B.z1 - k, tx, -13.5); // (beside the tower's corners, out to its walls' foot)
    edge(tx, -28.1, tx, B.z0 + k);
    const n = COURT_SIDES.length, corner = (i: number): [number, number] => { // (where the edges either side of corner i meet, each moved k in)
      const e1 = COURT_SIDES[(i + n - 1) % n], e2 = COURT_SIDES[i], det = e1.a * e2.b - e2.a * e1.b, r1 = k - e1.c, r2 = k - e2.c;
      return Math.abs(det) < 1e-6 ? [e2.p[0] + e2.a * k, e2.p[1] + e2.b * k] : [(r1 * e2.b - r2 * e1.b) / det, (e1.a * r2 - e2.a * r1) / det];
    };
    COURT_SIDES.forEach((e, i) => {
      if (Math.abs(e.p[0] - T.x0) < 0.01 && Math.abs(e.q[0] - T.x0) < 0.01) return; // (the side open to the bay)
      const a = corner(i), b = corner((i + 1) % n);
      edge(a[0], a[1], b[0], b[1]);
      // a low stone parapet where the ground beyond falls away (on the east, where the rim is low: by the tower, and at
      // the temple's north-east corner), its coping a shade lighter
      const len = Math.hypot(e.q[0] - e.p[0], e.q[1] - e.p[1]), m = Math.max(1, Math.round(len / 0.6)), yaw = -Math.atan2(e.q[1] - e.p[1], e.q[0] - e.p[0]), seg = len / m;
      const mid = (j: number) => { const f = (j + 0.5) / m; return [lerp(e.p[0], e.q[0], f), lerp(e.p[1], e.q[1], f)] as const; };
      // (wanted where the rock beyond stands lower than a person: the gaps of a few stones between filled, and none in
      // runs of under four, so it reads as one wall, not stubs where the rim's height wobbles about the floor's)
      const want = Array.from({ length: m }, (_, j) => { const [px, pz] = mid(j); return gy(px - e.a * 1.2, pz - e.b * 1.2) < y + 1.2; });
      for (let j = 0; j < m; j++) if (!want[j]) { let r = j; while (r < m && !want[r]) r++; if (j > 0 && r < m && r - j <= 3) for (let q = j; q < r; q++) want[q] = true; j = r; }
      for (let j = 0; j < m; j++) if (want[j]) { let r = j; while (r < m && want[r]) r++; if (r - j < 4) for (let q = j; q < r; q++) want[q] = false; j = r; }
      for (let j = 0; j < m; j++) {
        if (!want[j]) continue;
        const [px, pz] = mid(j), cx = px + e.a * 0.17, cz = pz + e.b * 0.17;
        put(new THREE.BoxGeometry(seg + 0.01, 0.75, 0.34).rotateY(yaw).translate(cx, y + 0.375 - 0.1, cz), STONE, 0.92);
        put(new THREE.BoxGeometry(seg + 0.01, 0.07, 0.42).rotateY(yaw).translate(cx, y + 0.65 + 0.035, cz), STONE, 1.08);
      }
    });
  }

  // ---- the railing round the platform's open edges, with circles to keep people on: front, east side, west side (to the stair's way in)
  {
    const rail = (ax: number, az: number, bx: number, bz: number) => {
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 2.3)), yaw = -Math.atan2(bz - az, bx - ax);
      for (let i = 0; i <= n; i++) { const x = lerp(ax, bx, i / n), z = lerp(az, bz, i / n); post(x, y0, y0 + 1.1, z, 0.07, TIMBER); put(new THREE.SphereGeometry(0.11, 5, 4).translate(x, y0 + 1.14, z), GOLD); }
      for (const h of [0.5, 1.0]) put(new THREE.BoxGeometry(len, 0.07, 0.07).rotateY(yaw).translate((ax + bx) / 2, y0 + h, (az + bz) / 2), TIMBER);
      for (let k = 0; k <= len / 0.8; k++) ring(lerp(ax, bx, k / Math.max(1, len / 0.8)), lerp(az, bz, k / Math.max(1, len / 0.8)), 0.4, [y0 - 1.5, y0 + 2.6]); // (at the platform's height only: the tower's room over its east end)
    };
    rail(LEDGE.x1 + 0.1, P.zf - 0.1, P.x1 - 0.1, P.zf - 0.1); // (the front: from the ledge's end on)
    rail(P.x0 + 0.1, LEDGE.z1 - 0.1, LEDGE.x1 - 0.1, LEDGE.z1 - 0.1); // (the ledge's own: its outer edge and both ends)
    rail(LEDGE.x1 - 0.1, LEDGE.z1 - 0.1, LEDGE.x1 - 0.1, P.zf - 0.3);
    rail(P.x0 + 0.1, LEDGE.z1 - 0.1, P.x0 + 0.1, P.zf - 0.3);
    rail(P.x1 - 0.1, P.zf - 0.1, P.x1 - 0.1, P.zb + 5.5);
      }

  // ---- the house: one big building across the whole platform, its door open on the south side (falls' -x, where the
  // stair comes in) with a small yard before it. Outside: two storeys, whitewash under a maroon band with gold medallions,
  // timber window bays, two tiers of red roof and a gold finial. Inside (the ground storey only): a hall with painted
  // pillars, an altar and a gilt Buddha on the north wall, butter lamps, rows of cushions. Built facing +z about its own
  // middle, then turned to face -x.
  {
    const SD = 4.4, SDW = 1.2, SD0 = SD - SDW, SD1 = SD + SDW; // (the side door, house frame: 57.1 m on the falls' x)
    const W = 14.4, D = 16, T = 0.5, HW = 4, HB = 1.1, DH = 3, cx = 61.5, cz = -20.75, zf = D / 2, from = parts.length, fromOver = over.length;
    // (the hall's back 0.4 m further in than the wall's thickness: the tower's battered wall, its ledge and its footing's
    // stone lean that far into the house's back behind it, and stood through the painted wall at the altar)
    const ys = y0 + 0.3, ceil = ys + HW, zb = -D / 2 + T + 0.4, zi = zf - T, xi = W / 2 - T;
    const toF = (lx: number, lz: number): [number, number] => [cx - lz, cz + lx]; // (house frame to falls')
    const toW = (lx: number, lz: number) => caveFallsAt(...toF(lx, lz));
    const FACE = (() => { const c = Math.cos(CAVE_FALLS.yaw), s = Math.sin(CAVE_FALLS.yaw); return Math.atan2(c, -s); })(); // (falls' +x, north, in the world: the way the cushions face)
    const RED_WALL = 0x6e1f18, OCHRE = 0xb98a3c, CEIL = 0x3a2216;
    box(-W / 2 - 0.25, W / 2 + 0.25, y0, ys, -D / 2 - 0.2, zf + 0.25, STONE, 0.92); // (its stone plinth)
    // the stair up to the upper hall, and the stairwell it rises through (house frame): up the west wall from the
    // front, 29 steps, through the ceiling and the floor of the hall over it (the house's upper storey, hollow now, its
    // windows open; asked: the inside, floors and stairs, open windows, entrances)
    const y1 = ceil + HB + 0.8, w2 = W - 1.6, d2 = D - 1.2, T2 = 0.5, ux = w2 / 2 - T2, uz = d2 / 2 - T2, fl = ys + 0.06;
    const ST_X1 = -4.6, ST_Z0 = 6.4, WELL: [number, number, number, number] = [-ux, ST_X1, -0.85, 4.4];
    /** The wing's mass stands in the upper storey's corner on the balcony side, at the back: walled off, the hall an L. */
    const CORNER = { x: 3.05, z: 1.0 };
    // the walls of the ground storey, hollow, the doorway open
    box(-W / 2, W / 2, ys, ceil, -D / 2, zb, WHITE);
    box(-W / 2, -xi, ys, ceil, -D / 2, zf, WHITE);
    box(xi, W / 2, ys, ceil, -D / 2, SD0, WHITE); // (the side wall, a doorway in it: the walkway's entrance)
    box(xi, W / 2, ys, ceil, SD1, zf, WHITE);
    box(xi, W / 2, ys + DH, ceil, SD0, SD1, WHITE);
    // (the front: a plain wall but for five small windows, evenly spaced (asked at world −236.4, 32.9, −42.0: they were at
    // 0, ±3.6, ±5.4); open now, light through them into the hall)
    const GF: Face = { ax: 'z', s: 1, at: zf, open: () => true };
    [-5.4, -2.7, 0, 2.7, 5.4].forEach((o) => dz.smallWin(GF, o, ys + 1.9, C_RED));
    dz.straight(GF, -xi, xi, ys, ceil, T);
    dz.level(-W / 2 - 0.08, W / 2 + 0.08, -D / 2 - 0.08, zf + 0.08, ceil, ceil + HB, MAROON, [WELL]); // (the band, the stairwell through it)
    medallions(-W / 2 + 0.6, W / 2 - 0.6, ceil + HB / 2, zf + 0.11, true);
    medallions(-D / 2 + 0.6, zf - 0.6, ceil + HB / 2, -W / 2 - 0.11, false);
    medallions(-D / 2 + 0.6, zf - 0.6, ceil + HB / 2, W / 2 + 0.11, false);
    dz.cornice(0, 0, W + 0.16, D + 0.16, ceil + HB, [WELL]); // (the stairwell through it too)
    // the lower roof, between the storeys: out as far as the roofs' eaves (asked at world −236.6, 36.2, −41.6; 0.8 m
    // first); its slopes, and its top and underside round the stairwell
    frus(0, 0, ceil + HB, 0.8, W + 2 * EAVE_OUT, D + 2 * EAVE_OUT, W + 0.1, D + 0.1, MAROON, false);
    dz.level(-W / 2 - EAVE_OUT, W / 2 + EAVE_OUT, -D / 2 - EAVE_OUT, D / 2 + EAVE_OUT, ceil + HB, ceil + HB + 0.02, MAROON, [WELL]);
    dz.level(-W / 2 - 0.05, W / 2 + 0.05, -D / 2 - 0.05, D / 2 + 0.05, y1 - 0.02, y1, MAROON, [[-w2 / 2, w2 / 2, -d2 / 2, d2 / 2]]); // (round the upper storey, not under it: its floor's boards stand at y1 too)
    for (const s of [SD0, SD1]) box(W / 2 - 0.02, W / 2 + 0.1, ys, ys + DH + 0.15, s - 0.15, s + 0.15, RED); // (the side door's frame)
    box(W / 2 - 0.02, W / 2 + 0.1, ys + DH, ys + DH + 0.2, SD0 - 0.3, SD1 + 0.3, RED);
    box(W / 2 - 0.02, W / 2 + 0.22, ys + DH + 0.2, ys + DH + 0.38, SD0 - 0.45, SD1 + 0.45, GOLD);
    // the upper storey: white walls 0.5 m thick round a hall (5 m taller than first built, asked), the band, medallions
    // on its three faces; every window in it open
    const UW = HOUSE_UPPER_WALL, y2 = y1 + UW + 1.0;
    if (Math.abs(y2 - HOUSE_EAVE) > 1e-6) console.warn('[cliff temple] the house\'s eaves are not where the wing and banners take them to be');
    const open = (_u: number, y: number) => y > y1 - 0.1 && y < y1 + UW;
    const UF: Face = { ax: 'z', s: 1, at: d2 / 2, open }, UB: Face = { ax: 'z', s: -1, at: -d2 / 2, open }, UWf: Face = { ax: 'x', s: -1, at: -w2 / 2, open }, UE: Face = { ax: 'x', s: 1, at: w2 / 2, open };
    // (its front: four windows low, evenly spaced across the 12.8 m wall (asked at world −237.2, 37.6, −42.3), and over
    // the second and third a pair, trefoil-headed, high up the taller storey: two only, asked at world −237.9, 41.8, −40.6)
    [-4.8, -1.6, 1.6, 4.8].forEach((o) => dz.rabsel(UF, o, y1 + 0.5, 1.6, 1.2, C_RED, false));
    [-2.6, 2.6].forEach((o) => dz.rabsel(UF, o, y1 + 3.6, 1.6, UPPER_ROW_H, C_RED)); // (taller, asked; 1.7 m first)
    // (the far side, the world's west: two rows like the front's, so the taller wall isn't bare)
    [-4.4, -1.5, 1.5, 4.4].forEach((o) => { dz.rabsel(UWf, o, y1 + 0.5, 1.4, 1.2, C_RED, false); dz.rabsel(UWf, o, y1 + 3.6, 1.4, UPPER_ROW_H, C_RED); });
    // (the valley side: the door onto the balcony (a full door now the storey's taller; the low pair beside it taken out:
    // asked at world −233.4, 38.8, −43.7), a window either side up the wall (asked at world −235.1, 41.3, −44.5))
    dz.door(UE, 3.9, y1, 1.5, 2.5, RED);
    for (const u of [5.6, 2.2]) dz.rabsel(UE, u, y1 + 3.6, 1.1, UPPER_ROW_H, C_RED);
    (UB.holes ??= []).push([-ux, -ux + 1.4, y1, y1 + 2.5]); // (the back: a doorway into the tower's lowest room, behind)
    for (const f of [UF, UB]) dz.straight(f, -w2 / 2, w2 / 2, y1, y1 + UW, T2);
    for (const f of [UWf, UE]) dz.straight(f, -uz, uz, y1, y1 + UW, T2);
    // (the red stripe round the complex, cliffTempleDzong.ts: round it, round the windows through it)
    for (const f of [UF, UB]) dz.wall(f, -w2 / 2, w2 / 2, RED_STRIPE[0], RED_STRIPE[1], () => -0.005, () => 0.03, STRIPE_RED, () => 0.03, () => 0.03);
    for (const f of [UWf, UE]) dz.wall(f, -d2 / 2, d2 / 2, RED_STRIPE[0], RED_STRIPE[1], () => -0.005, () => 0.03, STRIPE_RED, () => -0.005, () => -0.005);
    // (on the stripe across its front: a white circle in each space beside its two tall windows, asked at world −236.9, 42.4, −41.9)
    for (const u of [-5.03, 0, 5.03]) {
      const z = d2 / 2 + 0.03, yc = (RED_STRIPE[0] + RED_STRIPE[1]) / 2;
      put(new THREE.CylinderGeometry(CIRCLE_R, CIRCLE_R, 0.06, 32).rotateX(Math.PI / 2).translate(u, yc, z + 0.03), WHITE); // (plain, white: asked (yellow for a while), at world −236.0, 42.9, −41.3)
    }
    box(-w2 / 2 - 0.08, w2 / 2 + 0.08, y1 + UW, y2, -d2 / 2 - 0.08, d2 / 2 + 0.08, MAROON);
    medallions(-w2 / 2 + 0.6, w2 / 2 - 0.6, y1 + UW + 0.5, d2 / 2 + 0.11, true);
    medallions(-d2 / 2 + 0.6, d2 / 2 - 0.6, y1 + UW + 0.5, -w2 / 2 - 0.11, false);
    medallions(-d2 / 2 + 0.6, d2 / 2 - 0.6, y1 + UW + 0.5, w2 / 2 + 0.11, false);
    dz.cornice(0, 0, w2 + 0.16, d2 + 0.16, y2);
    // its roof: one eave (asked at world −242.5, 48.2, −48.4; two tiers before, a windowed band between), red with a
    // gold lip like the wing's beside it, a pinnacle at each end of its ridge and a gold finial in the middle
    const ROOF_RED = 0xa8352a; // (red, asked for: it was gold; the wing's too, the tower's gold)
    const r = dz.roofHip(0, 0, y2, w2 + 0.16, d2 + 0.16, 2.2, ROOF_RED, EAVE_OUT), ridge = (r.dt - 0.7) / 2; // (its eaves further out: asked)
    for (const s of [-1, 1]) dz.pinnacle(0, r.top - 0.05, s * ridge, 1);
    post(0, r.top, r.top + 1.2, 0, 0.08, GOLD);
    put(new THREE.SphereGeometry(0.28, 8, 6).translate(0, r.top + 1.1, 0), GOLD);
    for (const s of [SD - 1.8, SD + 1.8]) {
      box(W / 2 + 0.35, W / 2 + 0.6, ys, ys + 0.8, s - 0.12, s + 0.12, GOLD); // (butter-lamp stands beside the side door)
      const [lx, lz] = toW(W / 2 + 0.5, s);
      poolLamp({ x: lx, y: y0 + 1.6, z: lz, color: 0xffb868, intensity: 0, range: 7, ground: true });
    }

    // ---- inside: floor, aisle, painted walls with a frieze, ceiling, beams
    box(-xi, xi, ys, ys + 0.06, zb, zi, TIMBER, 0.75);
    box(-1, 1, ys + 0.06, ys + 0.075, -5.5, zi, RED);
    const lining = (lo: number, hi: number, base: number, t = 0.04) => {
      box(-xi, xi, ys + lo, ys + hi, zb, zb + t, base);
      box(-xi, -xi + t, ys + lo, ys + hi, zb, zi, base);
      box(xi - t, xi, ys + lo, ys + hi, zb, SD0, base);
      box(xi - t, xi, ys + lo, ys + hi, SD1, zi, base);
      if (hi > DH) box(xi - t, xi, ys + Math.max(lo, DH), ys + hi, SD0, SD1, base);
      dz.wall(GF, -xi, xi, ys + lo, ys + hi, () => -T - t, () => -T, base); // (the front's, round its windows)
    };
    lining(0.06, 1.5, RED_WALL);
    lining(1.5, HW - 0.6, OCHRE);
    lining(HW - 0.6, HW, MAROON);
    lining(HW - 0.65, HW - 0.6, GOLD, 0.055); // (the gold lines a little proud of the bands they lie on: flush, they flickered)
    lining(1.45, 1.5, GOLD, 0.055);
    const fy = ys + HW - 0.3;
    medallions(-xi + 0.6, xi - 0.6, fy, zb + 0.06, true);
    medallions(zb + 0.6, zi - 0.6, fy, -xi + 0.06, false);
    medallions(zb + 0.6, zi - 0.6, fy, xi - 0.06, false);
    medallions(-xi + 0.6, xi - 0.6, fy, zi - 0.06, true);
    dz.level(-xi, xi, zb, zi, ceil - 0.08, ceil, CEIL, [WELL]);
    for (let z = zb + 1.5; z < zi; z += 3) for (const [a, b] of aroundHoles(-xi, xi, z - 0.18, z + 0.18, [WELL]).map((q) => [q[0], q[1]])) { box(a, b, ceil - 0.3, ceil - 0.08, z - 0.15, z + 0.15, TIMBER, 0.8); box(a, b, ceil - 0.34, ceil - 0.3, z - 0.18, z + 0.18, GOLD, 0.9); } // (across the stairwell: cut at its sides)
    // pillars with bracket capitals
    const pillars: [number, number][] = [];
    for (const px of [-3.8, 3.8]) for (const pz of [-4.6, -1.3, 2, 5.2]) pillars.push([px, pz]);
    for (const [px, pz] of pillars) {
      box(px - 0.38, px + 0.38, ys + 0.06, ys + 0.26, pz - 0.38, pz + 0.38, STONE, 0.9);
      post(px, ys + 0.26, ceil - 0.7, pz, 0.27, 0x8c2a1c, 8);
      post(px, ys + 1.3, ys + 1.38, pz, 0.3, GOLD, 8);
      post(px, ceil - 0.78, ceil - 0.7, pz, 0.3, GOLD, 8);
      box(px - 0.3, px + 0.3, ceil - 0.7, ceil - 0.48, pz - 0.85, pz + 0.85, TIMBER); // (the bracket along the hall)
      box(px - 0.85, px + 0.85, ceil - 0.48, ceil - 0.28, pz - 0.3, pz + 0.3, RED); // (and across it)
      box(px - 0.9, px + 0.9, ceil - 0.3, ceil - 0.26, pz - 0.32, pz + 0.32, GOLD);
    }
    // the altar on the north wall: a stepped dais, the table, a gilt Buddha on a lotus throne with a halo, butter lamps
    {
      box(-3.2, 3.2, ys + 0.06, ys + 0.28, zb, zb + 2.5, RED_WALL);
      box(-3.3, 3.3, ys + 0.28, ys + 0.32, zb, zb + 2.6, GOLD, 0.9);
      box(-2.5, 2.5, ys + 0.32, ys + 0.56, zb, zb + 1.8, OCHRE, 0.8);
      box(-2.2, 2.2, ys + 1.2, ceil - 0.7, zb + 0.04, zb + 0.1, 0xd7a62b, 0.9); // (the painted gold behind the figure)
      box(-1.9, 1.9, ys + 0.56, ys + 1.2, zb + 0.15, zb + 1.5, RED);
      box(-2.0, 2.0, ys + 1.2, ys + 1.26, zb + 0.1, zb + 1.55, GOLD);
      const bz = zb + 0.95, by = ys + 1.26;
      put(new THREE.CylinderGeometry(0.75, 0.85, 0.22, 12).translate(0, by + 0.11, bz), GOLD, 0.95); // (the lotus throne)
      put(new THREE.CylinderGeometry(0.62, 0.7, 0.1, 12).translate(0, by + 0.27, bz), GOLD, 1.1);
      put(new THREE.SphereGeometry(1, 10, 6).scale(0.72, 0.2, 0.5).translate(0, by + 0.42, bz), GOLD); // (crossed legs)
      put(new THREE.SphereGeometry(1, 10, 8).scale(0.42, 0.55, 0.3).translate(0, by + 0.92, bz), GOLD, 1.05); // (the body)
      for (const sd of [-1, 1]) put(new THREE.CapsuleGeometry(0.1, 0.45, 3, 6).rotateZ(sd * 0.25).translate(sd * 0.52, by + 0.78, bz + 0.12), GOLD, 0.95); // (the arms)
      put(new THREE.SphereGeometry(0.27, 10, 8).translate(0, by + 1.7, bz), GOLD, 1.1); // (the head)
      put(new THREE.SphereGeometry(0.11, 6, 5).translate(0, by + 2.0, bz), GOLD, 1.1);
      put(new THREE.CylinderGeometry(0.85, 0.85, 0.05, 16).rotateX(Math.PI / 2).translate(0, by + 1.45, bz - 0.28), GOLD, 1.2); // (the halo)
      for (const sx of [-2, 2]) { // (butter lamps flanking it)
        post(sx, ys + 0.56, ys + 0.9, zb + 1.0, 0.07, GOLD, 6);
        put(new THREE.CylinderGeometry(0.17, 0.1, 0.12, 8).translate(sx, ys + 0.96, zb + 1.0), GOLD, 1.1);
        box(sx - 0.04, sx + 0.04, ys + 1.02, ys + 1.2, zb + 0.96, zb + 1.04, 0xffd48a, 1.6);
        const [lx, lz] = toW(sx, zb + 1.0);
        poolLamp({ x: lx, y: ys + 1.3, z: lz, color: 0xffb868, intensity: 2.6, range: 9, decay: 1.5, indoor: true });
      }
      const [mx, mz] = toW(0, 0);
      poolLamp({ x: mx, y: ceil - 0.6, z: mz, color: 0xffc27a, intensity: 1.8, range: 11, decay: 1.5, indoor: true });
    }

    // ---- the stair: stone steps up the west wall, timber nosings, solid to the floor; the stair's wall side, past
    // its rail, filled up to the upper floor where it rises through the ceiling (the stairwell's west wall); the
    // stairwell's other two sides lined; a rail up the stair's open side and round the stairwell upstairs
    const st = dz.flight(-xi, ST_X1, ST_Z0, -1, fl, y1, ys);
    // (its linings a centimetre into the opening: flush with the ceiling's, the band's and the lower roof's cut faces, the
    // maroon showed through them in teeth, "the roof inside": asked at world −248.3, 35.0, −48.2)
    box(-xi, WELL[0] + 0.01, ys, y1 - 0.22, WELL[2], WELL[3], OCHRE);
    box(-xi, WELL[0] + 0.02, ys, ys + 1.2, WELL[3] - 0.02, WELL[3] + 0.02, RED_WALL); // (its dado at its foot, where the stair runs past it)
    box(ST_X1 - 0.01, ST_X1 + 0.04, ceil - 0.1, y1 - 0.22, WELL[2], WELL[3], OCHRE);
    box(WELL[0], ST_X1 + 0.04, ceil - 0.1, y1 - 0.22, WELL[3] - 0.01, WELL[3] + 0.04, OCHRE);
    dz.railing(ST_X1 - 0.06, ST_Z0 - 0.12, ST_X1 - 0.06, WELL[2] + 0.12, fl + st.rise, y1);
    dz.railing(ST_X1 + 0.06, WELL[2] + 0.06, ST_X1 + 0.06, WELL[3] + 0.06, y1);
    dz.railing(WELL[0] + 0.06, WELL[3] + 0.06, ST_X1 + 0.06, WELL[3] + 0.06, y1);

    // ---- upstairs, the shrine hall: boards, a timber ceiling with beams, the walls painted inside (a red dado, the
    // ochre field, a maroon frieze); the wing's corner walled off; two pillars; the altar on the back wall (the tower's
    // side): a stepped dais, the table, a gilt Buddha half as big again as the one below, the gold ground behind, butter
    // lamps; a painted scroll on the corner's wall; cushions facing the altar
    {
      const Y = y1, top = y1 + UW;
      dz.boards(-ux, ux, -uz, uz, Y, [WELL]);
      dz.ceiling(-ux, ux, -uz, uz, top, [], true, 2.3);
      dz.paint(UF, -ux, ux, Y, top, T2);
      dz.paint(UB, -ux, CORNER.x, Y, top, T2);
      dz.paint(UWf, -uz, uz, Y, top, T2);
      dz.paint(UE, CORNER.z, uz, Y, top, T2);
      const P1: Face = { ax: 'x', s: 1, at: CORNER.x + 0.5 }, P2: Face = { ax: 'z', s: -1, at: CORNER.z - 0.5 };
      dz.straight(P1, -uz, CORNER.z - 0.5, Y, top, 0.5); dz.paint(P1, -uz, CORNER.z, Y, top, 0.5);
      dz.straight(P2, CORNER.x, ux, Y, top, 0.5); dz.paint(P2, CORNER.x, ux, Y, top, 0.5);
      // (the back doorway's passage through to the tower: its sides, head and sill lined)
      const dx0 = -ux, dx1 = -ux + 1.4, pz = -uz - 1.5;
      // (inside the cut, not on its faces: flush with the walls' cut edges and the tower's wall under the sill, they flickered)
      box(dx0, dx0 + 0.04, Y, Y + 2.5, pz, -uz, RED); box(dx1 - 0.04, dx1, Y, Y + 2.5, pz, -uz, RED);
      box(dx0, dx1, Y + 2.46, Y + 2.5, pz, -uz, RED);
      box(dx0, dx1, Y - 0.22, Y + 0.01, pz, -uz, IN.FLOOR);
      for (const x of [dx0 - 0.2, dx1]) box(x, x + 0.2, Y, Y + 2.72, -uz - 0.02, -uz + 0.06, RED); // (its painted frame on the hall's side)
      box(dx0 - 0.2, dx1 + 0.2, Y + 2.5, Y + 2.72, -uz - 0.02, -uz + 0.06, RED);
      box(dx0 - 0.26, dx1 + 0.26, Y + 2.72, Y + 2.8, -uz - 0.02, -uz + 0.12, GOLD);
      for (const [px, pz2] of [[-2.4, -2.2], [1.6, -2.2], [-2.4, 3.6], [1.6, 3.6]] as const) dz.pillar(px, pz2, Y, top);
      const ax = -0.9, az = -uz;
      box(ax - 3, ax + 3, Y, Y + 0.25, az, az + 2.4, RED_WALL);
      box(ax - 3.1, ax + 3.1, Y + 0.25, Y + 0.29, az, az + 2.5, GOLD, 0.9);
      box(ax - 2.3, ax + 2.3, Y + 0.29, Y + 0.55, az, az + 1.7, OCHRE, 0.8);
      box(ax - 2.4, ax + 2.4, Y + 1.5, Y + 5.6, az + 0.01, az + 0.07, 0xd7a62b, 0.9);
      box(ax - 1.8, ax + 1.8, Y + 0.55, Y + 1.3, az + 0.15, az + 1.45, RED);
      box(ax - 1.9, ax + 1.9, Y + 1.3, Y + 1.36, az + 0.1, az + 1.5, GOLD);
      dz.buddha(ax, Y + 1.36, az + 0.85, 1.5);
      for (const sx of [ax - 2.2, ax + 2.2]) {
        post(sx, Y + 0.55, Y + 0.95, az + 1.0, 0.07, GOLD, 6);
        put(new THREE.CylinderGeometry(0.17, 0.1, 0.12, 8).translate(sx, Y + 1.01, az + 1.0), GOLD, 1.1);
        box(sx - 0.04, sx + 0.04, Y + 1.07, Y + 1.25, az + 0.96, az + 1.04, 0xffd48a, 1.6);
      }
      { const [lx, lz] = toW(ax, az + 1.2); poolLamp({ x: lx, y: Y + 1.5, z: lz, color: 0xffb868, intensity: 2.8, range: 10, decay: 1.5, indoor: true }); }
      { const [lx, lz] = toW(-0.4, 2.5); poolLamp({ x: lx, y: top - 1.2, z: lz, color: 0xffc27a, intensity: 1.8, range: 12, decay: 1.5, indoor: true }); }
      // (a painted scroll on the corner's wall, facing into the hall: a brocade border, the painting, a rod at its head)
      box(CORNER.x - 0.06, CORNER.x - 0.03, Y + 1.3, Y + 4.6, -4.6, -1.6, 0x2a5a9a);
      box(CORNER.x - 0.08, CORNER.x - 0.06, Y + 1.6, Y + 4.2, -4.3, -1.9, 0x8a3a1c);
      box(CORNER.x - 0.09, CORNER.x - 0.08, Y + 2.1, Y + 3.9, -3.9, -2.3, 0xd7a62b, 0.95);
      put(new THREE.CylinderGeometry(0.05, 0.05, 3.3, 6).rotateX(Math.PI / 2).translate(CORNER.x - 0.1, Y + 4.65, -3.1), GOLD);
    }

    for (const [list, i0] of [[parts, from], [over, fromOver]] as const) for (let i = i0; i < list.length; i++) list[i].rotateY(-Math.PI / 2).translate(cx, 0, cz); // (the door to falls' -x)

    // ---- circles: the walls (the doorway left open), the pillars, the altar: the ground storey's (only at its height,
    // under the rooms over it), then the stair's and the hall's upstairs
    const LOW = [y0 - 1.5, ys + 2.3] as const, UP = [y1 - 0.6, y1 + 2.6] as const;
    const wallC = (lx: number, lz: number, r: number) => ring(...toF(lx, lz), r, LOW);
    const fh = (ax: number, az: number, bx: number, bz: number, band: readonly [number, number]) => dz.fence(ax, az, bx, bz, band, 0.14, toF);
    for (let x = -W / 2 - 0.1; x <= W / 2 + 0.1; x += 0.8) wallC(x, zf - T / 2, 0.5);
    for (let x = -W / 2 - 0.1; x <= W / 2 + 0.1; x += 0.8) wallC(x, -D / 2 + T / 2, 0.45);
    for (let z = -D / 2; z <= zf; z += 0.8) { wallC(-W / 2 + T / 2, z, 0.45); if (Math.abs(z - SD) > SDW + 0.4) wallC(W / 2 - T / 2, z, 0.45); }
    for (const [px, pz] of pillars) wallC(px, pz, 0.38);
    for (let x = -2.4; x <= 2.41; x += 0.8) wallC(x, zb + 1.95, 0.4);
    // the stair: its open side (railed: nobody steps on or off it there, nobody walks in under it), its wall side where
    // the filled wall comes down to it, its foot's end (the space under it shut), and round the stairwell upstairs
    fh(ST_X1 + 0.12, ST_Z0 - 0.15, ST_X1 + 0.12, WELL[3], [fl - 0.9, ceil + 0.5]);
    fh(ST_X1 + 0.12, WELL[3], ST_X1 + 0.12, WELL[2], [fl - 0.9, UP[1]]);
    fh(-xi, WELL[3] + 0.12, WELL[0], WELL[3] + 0.12, [fl + 0.1, ceil + 0.5]);
    fh(WELL[0] - 0.12, WELL[3], WELL[0] - 0.12, WELL[2], [fl + 0.1, UP[1]]);
    fh(-xi, WELL[2] - 0.12, ST_X1, WELL[2] - 0.12, [fl - 0.9, fl + 2.0]);
    fh(WELL[0], WELL[3] + 0.12, ST_X1 + 0.12, WELL[3] + 0.12, UP);
    // upstairs: its walls (the balcony's door and the back doorway open), the corner's walls, the pillars, the altar
    fh(-ux - 0.1, -uz, -ux - 0.1, uz, UP);
    fh(-ux, uz + 0.1, ux, uz + 0.1, UP);
    fh(ux + 0.1, CORNER.z, ux + 0.1, 3.1, UP); fh(ux + 0.1, 4.7, ux + 0.1, uz, UP);
    fh(-ux + 1.45, -uz - 0.1, CORNER.x, -uz - 0.1, UP);
    fh(CORNER.x + 0.1, -uz, CORNER.x + 0.1, CORNER.z - 0.1, UP);
    fh(CORNER.x, CORNER.z - 0.1, ux, CORNER.z - 0.1, UP);
    fh(-ux - 0.1, -uz, -ux - 0.1, -uz - 1.5, UP); fh(-ux + 1.5, -uz, -ux + 1.5, -uz - 1.5, UP); // (the back doorway's passage)
    for (const [px, pz2] of [[-2.4, -2.2], [1.6, -2.2], [-2.4, 3.6], [1.6, 3.6]] as const) ring(...toF(px, pz2), 0.36, UP);
    fh(-3.9, -uz + 2.6, 2.1, -uz + 2.6, UP);

    // ---- the floor to walk on: inside, and through the doorway
    {
      const fx0 = cx - zf - 0.3, fx1 = cx - zb + 0.1, fz0 = cz - W / 2, fz1 = cz + W / 2;
      const c4 = [[fx0, fz0], [fx1, fz0], [fx0, fz1], [fx1, fz1]].map(([x, z]) => caveFallsAt(x, z));
      ctx.ground.addSurface(Math.min(...c4.map((q) => q[0])), Math.max(...c4.map((q) => q[0])), Math.min(...c4.map((q) => q[1])), Math.max(...c4.map((q) => q[1])), (x, z) => {
        const sn = Math.sin(CAVE_FALLS.yaw), cs = Math.cos(CAVE_FALLS.yaw), dx = x - CAVE_FALLS.x, dz = z - CAVE_FALLS.z, lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        const inside = lx > cx - zi && lx < cx - zb && lz > cz - xi && lz < cz + xi;
        const side = lx > cx - SD - SDW && lx < cx - SD + SDW && lz >= cz + xi - 0.01 && lz < cz + W / 2 + 0.6; // (through the side door's wall)
        return inside || side ? ys + 0.06 : null;
      });
      // the stair, and the upper floor (both over the hall: layers, there only for whoever's on them or stepping up onto them)
      const hFloor = (x0: number, x1: number, z0: number, z1: number, f: (hx: number, hz: number) => number | null) => floorAt(cx - z1, cx - z0, cz + x0, cz + x1, (lx, lz) => f(lz - cz, cx - lx), true);
      hFloor(-xi, ST_X1, WELL[2], ST_Z0, (_hx, hz) => st.at(hz));
      hFloor(-ux, ux + 0.7, -uz - 1.6, uz, (hx, hz) => {
        if (hx > -ux && hx < ux && hz > -uz && hz < uz) return (hx > CORNER.x && hz < CORNER.z) || (hx > WELL[0] - 0.01 && hx < WELL[1] && hz > WELL[2] && hz < WELL[3]) ? null : y1;
        if (hx >= ux - 0.01 && hz > 3.15 && hz < 4.65) return y1; // (the balcony door's sill)
        if (hz <= -uz + 0.01 && hx > -ux && hx < -ux + 1.4) return y1; // (the back doorway, through to the tower)
        return null;
      });
    }

    // ---- the cushions: three rows facing the altar, registered as seats
    {
      const spots: [number, number, number][] = [], fx = Math.sin(FACE), fz = Math.cos(FACE);
      for (const rz of [-1.2, 0.8, 2.8]) for (const rx of [-2.6, -1.3, 1.3, 2.6]) {
        const [wx, wz] = toW(rx, rz), id = `cliff-temple-mat-${mats++}`;
        spots.push([wx, ys + 0.075, wz]);
        ctx.seats.set(id, { id, kind: 'cushion', x: wx, y: ys + 0.075 + CUSHION_SEAT_Y, z: wz, yaw: FACE + Math.PI, exit: [-fx * 0.95, -fz * 0.95], occupiedBy: null });
      }
      ctx.scene.add(roundCushions(spots));
      // upstairs: two rows facing its altar
      cushions([-0.6, 1.0].flatMap((rz) => [-3.4, -2.0, -0.6, 0.8].map((rx): [number, number, number] => { const [lx, lz] = toF(rx, rz); return [lx, y1 + 0.01, lz]; })), Math.PI / 2);
    }

    // ---- the camera's blockers for the house: its walls (the doorway open: the camera comes in with you), and all
    // of it from the ceiling up (the upper storey, the roofs)
    {
      const bx = (x0: number, x1: number, yb: number, yt: number, z0: number, z1: number) => new THREE.BoxGeometry(x1 - x0, yt - yb, z1 - z0).translate((x0 + x1) / 2, (yb + yt) / 2, (z0 + z1) / 2);
      const F = (x0: number, x1: number, yb: number, yt: number, z0: number, z1: number) => bx(cx - z1, cx - z0, yb, yt, cz + x0, cz + x1); // (house-frame box into falls')
      // (between the storeys the stairwell open, and the upper storey's walls round its two doorways: the camera comes
      // up and through with you; its windows shut to it. The stair's mass in steps of a metre.)
      const around = (x0: number, x1: number, z0: number, z1: number, yb: number, yt: number, holes: [number, number, number, number][]) => aroundHoles(x0, x1, z0, z1, holes).map(([a, b, za, zb2]) => F(a, b, yb, yt, za, zb2));
      const wallBox = (u0: number, u1: number, holes: [number, number, number, number][], g: (a: number, b: number, ya: number, yb: number) => THREE.BufferGeometry) => aroundHoles(u0, u1, y1, y1 + UW, holes).map(([a, b, ya, yb]) => g(a, b, ya, yb));
      const gs = [
        F(-W / 2, W / 2, ys, ceil, -D / 2, zb), F(-W / 2, -xi, ys, ceil, -D / 2, zf), F(xi, W / 2, ys, ceil, -D / 2, SD0), F(xi, W / 2, ys, ceil, SD1, zf), F(xi, W / 2, ys + DH, ceil, SD0, SD1),
        F(-xi, xi, ys, ceil, zi, zf),
        ...around(-W / 2 - 0.3, W / 2 + 0.3, -D / 2 - 0.9, zf + 0.9, ceil - 0.02, y1, [WELL]),
        F(-w2 / 2, w2 / 2, y1, y1 + UW, uz, d2 / 2), F(-w2 / 2, -ux, y1, y1 + UW, -uz, uz),
        ...wallBox(-w2 / 2, w2 / 2, [[-ux, -ux + 1.4, y1, y1 + 2.5]], (a, b, ya, yb) => F(a, b, ya, yb, -d2 / 2, -uz)),
        ...wallBox(-uz, uz, [[3.15, 4.65, y1, y1 + 2.5]], (a, b, ya, yb) => F(ux, w2 / 2, ya, yb, a, b)),
        F(CORNER.x, CORNER.x + 0.5, y1, y1 + UW, -uz, CORNER.z - 0.5), F(CORNER.x, ux, y1, y1 + UW, CORNER.z - 0.5, CORNER.z),
        F(-W / 2 - 0.3, W / 2 + 0.3, y1 + UW - 0.02, y2 + 6, -D / 2 - 0.9, zf + 0.9),
        ...Array.from({ length: 7 }, (_, i) => F(-xi, ST_X1, ys, fl + st.rise * Math.max(1, Math.floor(i * 4) - 0.5), ST_Z0 - (i + 1) * 1.0, ST_Z0 - i * 1.0)),
      ];
      const g = mergeGeometries(gs);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      m.visible = false;
      m.userData.dynamic = true;
      m.name = 'cliff-temple-camera-house';
      m.position.set(CAVE_FALLS.x, 0, CAVE_FALLS.z);
      m.rotation.y = CAVE_FALLS.yaw;
      ctx.scene.add(m);
      m.updateMatrixWorld();
      ctx.cameraBlockers.push(m);
    }
  }

  // ---- the walkway ledge, and the Bhutanese blocks (tall tower, right wing over the drop, hanging balcony: cliffTempleDzong.ts)
  {
    // the walkway ledge: a stone slab, timber fascia and posts to the rock below; its ground surface
    {
      const L = LEDGE;
      box(L.x0, L.x1, L.y - 0.5, L.y, L.z0, L.z1, STONE, 1.05);
      box(L.x0, L.x1 + 0.1, L.y - 0.9, L.y - 0.5, L.z1 - 0.1, L.z1 + 0.1, TIMBER);
      for (const x of [51, 54, 57.2]) { const g = Math.min(gy(x, L.z1 - 0.3), L.y - 1.5); post(x, g - 0.5, L.y - 0.5, L.z1 - 0.3, 0.14, TIMBER); }
      const c = [[L.x0, L.z0], [L.x1, L.z0], [L.x0, L.z1], [L.x1, L.z1]].map(([x, z]) => caveFallsAt(x, z));
      ctx.ground.addSurface(Math.min(...c.map((q) => q[0])), Math.max(...c.map((q) => q[0])), Math.min(...c.map((q) => q[1])), Math.max(...c.map((q) => q[1])), (x, z) => {
        const sn = Math.sin(CAVE_FALLS.yaw), cs = Math.cos(CAVE_FALLS.yaw), dx = x - CAVE_FALLS.x, dz = z - CAVE_FALLS.z, lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        return lx > L.x0 && lx < L.x1 && lz > L.z0 - 0.3 && lz < L.z1 ? L.y : null;
      });
    }
  }
  dz.build();
  dz.finish();

  // ---- the flag pole in the courtyard: a tall slim pole, prayer flags hung on it, gold at the tip
  {
    const px = 51.0, pz = -15, ph = 13 + 5; // (0.4 m further out than first: clear of the lower roof's longer eave) // (5 m taller with the house)
    post(px, y0, y0 + ph, pz, 0.1, 0xe7e0d0, 6);
    put(new THREE.SphereGeometry(0.2, 6, 4).translate(px, y0 + ph + 0.15, pz), GOLD);
    // six prayer flags, the strings' own (the wind-horse print, blue, white, red, green, yellow, blue), tied on the pole
    // itself one above the other down its top half, each by its long edge, standing out sideways downwind and
    // fluttering (30 times a second, six flags: every device and level). Asked for: hung sideways on the pole, not
    // down from a cord to the house's roof; then bigger (0.54 by 0.9 m, eight of them, first), down to about 40 m.
    {
      const COLS = [0x2a6fd6, 0xf4f1e8, 0xc8302c, 0x2f9e4f, 0xf2c230].map((c) => new THREE.Color(c)), N = 6, SC = 2.7, H = 0.5 * SC, GAP = 0.12;
      const base = Array.from({ length: N }, (_, j) => ({ p: new THREE.Vector3(px, y0 + ph - 0.35 - j * (H + GAP), pz), phase: j * 1.9 }));
      const print = firstTexture(assetUrl('flags', 'lungta.jpg'));
      print.colorSpace = THREE.SRGBColorSpace;
      print.anisotropy = 4;
      // (the plane's inner edge on the pole's skin, its top at the tie)
      const flags = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.3, 0.5).translate(0.15 + 0.11 / SC, -0.25, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, map: print, roughness: 0.9, side: THREE.DoubleSide }), N);
      flags.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      base.forEach((_, i) => flags.setColorAt(i, COLS[i % COLS.length]));
      flags.frustumCulled = false;
      const grp = new THREE.Group();
      grp.add(flags);
      grp.position.set(CAVE_FALLS.x, 0, CAVE_FALLS.z);
      grp.rotation.y = CAVE_FALLS.yaw;
      grp.name = 'cliff-temple-pole-flags';
      grp.userData.dynamic = true;
      ctx.scene.add(grp);
      const yaw = new THREE.Quaternion(), roll = new THREE.Quaternion(), q = new THREE.Quaternion(), sv = new THREE.Vector3().setScalar(SC), mm = new THREE.Matrix4();
      const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), DOWNWIND = -Math.PI / 2; // (streaming toward the falls' +z: broadside to the courtyard)
      const flutter = (time: number) => {
        base.forEach((f, i) => { // (swinging about the pole in the gusts, the free edge dipping a little)
          yaw.setFromAxisAngle(Y, DOWNWIND + 0.35 * Math.sin(time * 2.3 + f.phase) + 0.14 * Math.sin(time * 5.9 + f.phase * 1.7));
          roll.setFromAxisAngle(Z, -0.1 + 0.07 * Math.sin(time * 3.1 + f.phase * 0.8));
          flags.setMatrixAt(i, mm.compose(f.p, q.copy(yaw).multiply(roll), sv));
        });
        flags.instanceMatrix.needsUpdate = true;
      };
      flutter(0);
      let last = -1;
      ctx.updaters.push((_dt, time) => {
        if (time - last < 1 / 30) return;
        last = time;
        flutter(time);
      });
    }
    circle(px, pz, 0.35);
  }

  // ---- the stair: stone flights on shallow ledges of the cliff (STONE_SEGS), the rest hung on its face (HUNG_SEGS), in stone too:
  // each flight on one beam, each landing on a beam let into the rock (or a pier) and small cross beams; parapeted; lanterns on iron wall brackets or on posts
  {
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const IRON = 0x2b2622;
    const beam = (a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, base: number, shade = 1) => {
      const d = new THREE.Vector3().subVectors(b, a), len = d.length();
      if (len < 0.03) return;
      const up = Math.abs(d.y) / len > 0.98 ? V(1, 0, 0) : V(0, 1, 0);
      const g = new THREE.BoxGeometry(w, h, len).applyMatrix4(new THREE.Matrix4().lookAt(V(0, 0, 0), d.clone().normalize(), up));
      put(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), base, shade);
    };
    const ring = (lx: number, lz: number, r: number, band?: readonly [number, number]) => ctx.collisions.addCircle(...caveFallsAt(lx, lz), r, false, false, band);
    type Seg = (typeof SEGS)[number];
    const yawOf = (g: Seg) => -Math.atan2(g.uz, g.ux);
    const at = (g: Seg, k: number, d: number): [number, number] => [g.ax + g.ux * k - g.uz * d, g.az + g.uz * k + g.ux * d];
    const nSteps = (g: Seg) => (g.rise ? Math.max(1, Math.round(g.rise / 0.19)) : 0);
    const ramp = (g: Seg, k: number) => g.ay + g.rise * (k / g.len);
    const rockSide = (g: Seg, k: number) => (gy(...at(g, k, 2.6)) > gy(...at(g, k, -2.6)) ? 1 : -1);
    /** How far out sideways (from its middle) the rock first stands as high as `y`, on side `s`: Infinity if not within 6 m. */
    const rockOut = (g: Seg, k: number, s: number, y: number) => { for (let t = HALF + 0.2; t < 6; t += 0.2) if (gy(...at(g, k, s * t)) >= y) return t; return Infinity; };
    const nodes: { x: number; y: number; z: number; wall: boolean; lx: number; ly: number; lz: number }[] = [];
    /**
     * How a hung landing is carried (asked for: the landings keep their small beams, a flight has one beam): its main beam under
     * it from end to end (`bw` wide), each end run on into the rock where the rock is near (within 6 m), else held up on a
     * stone pier from the ground under it (or, over too deep a drop for a pier, a strut back to the rock); and small cross
     * beams under its slab every 0.9 m, their ends showing past its edges. From a to b along its middle, `w` wide, its floor at `y`.
     */
    const carry = (ax: number, az: number, bx: number, bz: number, w: number, bw: number, y: number) => {
      const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len, yaw = -Math.atan2(uz, ux);
      const P = (k: number, d = 0): [number, number] => [ax + ux * k - uz * d, az + uz * k + ux * d];
      const yb = y - 0.68, top = yb + 0.31, bot = yb - 0.31;
      const into = (from: number, dir: number) => { for (let t = 0.2; t <= 6; t += 0.2) if (gy(...P(from + dir * t)) >= top) return t + 0.35; return null; };
      const e0 = into(0, -1), e1 = into(len, 1), [x0, z0] = P(-(e0 ?? 0.3)), [x1, z1] = P(len + (e1 ?? 0.3));
      beam(V(x0, yb, z0), V(x1, yb, z1), bw, 0.62, STONE, 0.8);
      for (const [k, free] of [[0.45, e0 === null], [len - 0.45, e1 === null]] as const) {
        if (!free) continue;
        const [px, pz] = P(k), ground = gy(px, pz), drop = bot - ground;
        if (drop < 0.3) continue;
        if (drop <= 14) { // a square stone pier, its foot sunk a little into the ground
          put(new THREE.BoxGeometry(0.8, drop + 0.5, 0.8).rotateY(yaw).translate(px, ground - 0.5 + (drop + 0.5) / 2, pz), STONE, 0.85);
          put(new THREE.BoxGeometry(1.05, 0.22, 1.05).rotateY(yaw).translate(px, bot - 0.11, pz), STONE, 0.95); // (its cap under the beam)
          ring(px, pz, 0.55);
        } else for (const sd of [1, -1]) { // too deep: a stone strut down to the rock beside it
          let hit: [number, number] | null = null;
          for (let t = 1; t <= 9 && !hit; t += 0.5) { const q = P(k, sd * t); if (gy(...q) >= bot - 3.5) hit = q; }
          if (hit) { beam(V(px, bot + 0.1, pz), V(hit[0], gy(...hit) - 0.3, hit[1]), 0.42, 0.42, STONE, 0.82); break; }
        }
      }
      const nb = Math.max(2, Math.round(len / 0.9));
      for (let q = 0; q < nb; q++) { const k = ((q + 0.5) * len) / nb, [qa, za] = P(k, -(w / 2 + 0.3)), [qb, zb] = P(k, w / 2 + 0.3); beam(V(qa, y - 0.56, za), V(qb, y - 0.56, zb), 0.26, 0.3, STONE, 0.86); }
    };

    SEGS.forEach((g, i) => {
      const lift = i >= SEGS.length - 2 ? 0 : LIFT; // (the last legs lie under the platform's flagstones: not lifted into them)
      const n = nSteps(g), mx = (g.ax + g.bx) / 2, mz = (g.az + g.bz) / 2, PAD = padOf(i);
      if (!HUNG_SEGS.has(i)) {
        if (n) {
          const r = g.rise / n, tr = g.len / n;
          for (let j = 0; j < n; j++) {
            const k = (j + 0.5) * tr, top = g.ay + (j + 1) * r + lift, deep = r + 0.5 + lift;
            put(new THREE.BoxGeometry(tr + 0.03, deep, HALF * 2).rotateY(yawOf(g)).translate(g.ax + g.ux * k, top - deep / 2, g.az + g.uz * k), STONE, 0.95);
          }
        } else if (i !== SEGS.length - 1) { // (the last leg lies wholly on the platform, under its flagstones: no stone of its own; the one before it a plain slab, no discs at its ends)
          put(new THREE.BoxGeometry(g.len + 0.01, 0.6, HALF * 2).rotateY(yawOf(g)).translate(mx, g.ay - 0.3 + lift, mz), STONE, 1.05);
        }
        // the kerb on each side where the rock falls away beside it (a sloped slab, the stair's rise along it)
        for (const side of [-1, 1]) {
          const nx = -g.uz * side, nz2 = g.ux * side, st = Math.max(1, Math.round(g.len / 1.4));
          for (let q = 0; q < st; q++) {
            const a0 = (q * g.len) / st, a1 = ((q + 1) * g.len) / st, am = (a0 + a1) / 2;
            const px = g.ax + g.ux * am + nx * (HALF + 0.9), pz = g.az + g.uz * am + nz2 * (HALF + 0.9);
            const yr = (a: number) => g.ay + g.rise * (a / g.len);
            if (gy(px, pz) > yr(am) - 0.5) continue; // (rock beside it: no kerb)
            const len = a1 - a0, geo = new THREE.BoxGeometry(len + 0.05, 1, 0.5), p = geo.attributes.position as THREE.BufferAttribute;
            for (let v = 0; v < p.count; v++) { const yy = yr(a0 + p.getX(v) + len / 2); p.setY(v, p.getY(v) > 0 ? yy + 0.5 : yy - 0.4); }
            geo.computeVertexNormals();
            put(geo.rotateY(yawOf(g)).translate(g.ax + g.ux * am + nx * (HALF + 0.25), 0, g.az + g.uz * am + nz2 * (HALF + 0.25)), STONE, 0.9);
          }
        }
      } else {
        // ---- a hung flight or landing, in stone (asked for: the hung parts stone like the rest): stone steps on a sloped slab,
        // carried by one stone beam under it (below), stone parapets
        if (PAD) {
          // a turning landing: a wide pad, carried on its beam and small beams (carry), a parapet round its outer side (west or
          // east), north and south, and the short piece on its inner side between the two flights' mouths
          const cxp = (PAD.x0 + PAD.x1) / 2, y = g.ay;
          box(PAD.x0, PAD.x1, y - 0.43, y - 0.03, PAD.z0, PAD.z1, STONE, 1.05);
          carry(cxp, PAD.z0, cxp, PAD.z1, PAD.x1 - PAD.x0, 1.5, y);
          const wall = (xa: number, xb: number, za: number, zb2: number) => {
            box(xa, xb, y - 0.1, y + 0.98, za, zb2, STONE, 0.92);
            const n2 = Math.max(1, Math.ceil(Math.hypot(xb - xa, zb2 - za) / 0.45));
            for (let q = 0; q <= n2; q++) ring(lerp(xa, xb, q / n2), lerp(za, zb2, q / n2), 0.22, [y - 1.5, y + 2.2]);
          };
          if (PAD.out < 0) wall(PAD.x0 - 0.24, PAD.x0, PAD.z0 - 0.24, PAD.z1 + 0.24); else wall(PAD.x1, PAD.x1 + 0.24, PAD.z0 - 0.24, PAD.z1 + 0.24);
          wall(PAD.x0, PAD.x1, PAD.z1, PAD.z1 + 0.24);
          wall(PAD.x0, PAD.x1, PAD.z0 - 0.24, PAD.z0);
          if (PAD.out < 0) wall(PAD.x1 - 0.24, PAD.x1, PAD.mouth[0], PAD.mouth[1]); else wall(PAD.x0, PAD.x0 + 0.24, PAD.mouth[0], PAD.mouth[1]);
          const cs = [[PAD.x0 - 1, PAD.z0 - 1], [PAD.x1 + 1, PAD.z0 - 1], [PAD.x0 - 1, PAD.z1 + 1], [PAD.x1 + 1, PAD.z1 + 1]].map(([x, z]) => caveFallsAt(x, z));
          ctx.ground.addSurface(Math.min(...cs.map((c) => c[0])), Math.max(...cs.map((c) => c[0])), Math.min(...cs.map((c) => c[1])), Math.max(...cs.map((c) => c[1])), (x, z) => {
            const [lx, lz] = caveFallsLocal(x, z);
            return lx > PAD.x0 && lx < PAD.x1 && lz > PAD.z0 && lz < PAD.z1 ? y + 0.02 : null;
          }, false, true);
        } else {
        if (n) {
          const r = g.rise / n, tr = g.len / n;
          for (let j = 0; j < n; j++) { const k = (j + 0.5) * tr, top = g.ay + (j + 1) * r, deep = r + 0.14; put(new THREE.BoxGeometry(tr + 0.03, deep, HALF * 2).rotateY(yawOf(g)).translate(g.ax + g.ux * k, top - deep / 2, g.az + g.uz * k), STONE, 0.95); }
        } else {
          put(new THREE.BoxGeometry(g.len + 0.01, 0.4, HALF * 2).rotateY(yawOf(g)).translate(mx, g.ay - 0.2, mz), STONE, 1.05);
          for (const [px, pz] of [[g.ax, g.az], [g.bx, g.bz]]) put(new THREE.CylinderGeometry(HALF, HALF, 0.4, 12).translate(px, g.ay - 0.2, pz), STONE, 1.05);
        }
        if (n) {
          // the one beam that carries a flight (asked for: one beam to a flight, no small supports): a stout stone beam under its whole
          // length, its ends let into the rock (run on 0.4 m past each end, into the cliff or the neighbouring piece)
          const [x0, z0] = at(g, -0.4, 0), [x1, z1] = at(g, g.len + 0.4, 0), dy = (0.4 / g.len) * g.rise;
          beam(V(x0, g.ay - 0.5 - dy, z0), V(x1, g.by - 0.5 + dy, z1), HALF * 2 - 0.2, 0.62, STONE, 0.8);
        } else carry(g.ax, g.az, g.bx, g.bz, HALF * 2, HALF * 2 - 0.2, g.ay); // a landing: its beam into the rock or on a pier, its small beams
        // the parapet on both sides: a low stone wall along the steps' line, circles at its own height only
        for (const side of [-1, 1]) {
          const nx = -g.uz * side, nz2 = g.ux * side, st = Math.max(1, Math.round(g.len / 1.4));
          for (let q = 0; q < st; q++) {
            const a0 = (q * g.len) / st, a1 = ((q + 1) * g.len) / st, am = (a0 + a1) / 2, len = a1 - a0;
            const geo = new THREE.BoxGeometry(len + 0.04, 1, 0.24), pa = geo.attributes.position as THREE.BufferAttribute;
            for (let v = 0; v < pa.count; v++) { const yy = ramp(g, a0 + pa.getX(v) + len / 2); pa.setY(v, pa.getY(v) > 0 ? yy + 0.98 : yy - 0.5); }
            geo.computeVertexNormals();
            put(geo.rotateY(yawOf(g)).translate(g.ax + g.ux * am + nx * (HALF + 0.05), 0, g.az + g.uz * am + nz2 * (HALF + 0.05)), STONE, 0.92);
          }
          for (let k = 0.1; k < g.len; k += 0.45) { const [x, z] = at(g, k, side * (HALF + 0.12)); ring(x, z, 0.22, [ramp(g, k) - 1.5, ramp(g, k) + 2.2]); }
        }
        // to walk on: a layer over the rock (people on the flight walk on its planks, not the cliff under them)
        const lx0 = Math.min(g.ax, g.bx) - HALF - 1, lx1 = Math.max(g.ax, g.bx) + HALF + 1, lz0 = Math.min(g.az, g.bz) - HALF - 1, lz1 = Math.max(g.az, g.bz) + HALF + 1;
        const cs = [[lx0, lz0], [lx1, lz0], [lx0, lz1], [lx1, lz1]].map(([x, z]) => caveFallsAt(x, z));
        ctx.ground.addSurface(Math.min(...cs.map((c) => c[0])), Math.max(...cs.map((c) => c[0])), Math.min(...cs.map((c) => c[1])), Math.max(...cs.map((c) => c[1])), (x, z) => {
          const [lx, lz] = caveFallsLocal(x, z), w = wayAt(lx, lz, i);
          return w.edge < 0.05 ? w.y + 0.02 : null;
        }, false, true);
        }
      }
      if (i >= SEGS.length - 2) return; // (the last legs are on the platform's floor)
      // ---- lamp stations: every 3.5 m (a hung landing: at its two anchors)
      if (PAD) { // a pad: a post on each outer corner of its parapet (out of the way), the one by the flight coming up first
        const za = Math.abs(g.az - PAD.z0) < Math.abs(g.az - PAD.z1) ? PAD.z0 : PAD.z1, zb = za === PAD.z0 ? PAD.z1 : PAD.z0, yl = g.ay + 2.2, cx = (PAD.x0 + PAD.x1) / 2, cz = (PAD.z0 + PAD.z1) / 2;
        for (const zc of [za, zb]) {
          const px = PAD.out < 0 ? PAD.x0 - 0.12 : PAD.x1 + 0.12, pz = zc + Math.sign(zc - cz) * 0.12, d = Math.hypot(cx - px, cz - pz), qx = px + ((cx - px) / d) * 0.5, qz = pz + ((cz - pz) / d) * 0.5;
          post(px, g.ay - 0.1, yl + 0.4, pz, 0.07, TIMBER);
          beam(V(px, yl + 0.35, pz), V(qx, yl + 0.35, qz), 0.05, 0.05, IRON);
          nodes.push({ x: px, y: yl + 0.35, z: pz, wall: false, lx: qx, ly: yl + 0.05, lz: qz });
        }
        return;
      }
      const ks: number[] = [];
      if (HUNG_SEGS.has(i) && !n) ks.push(0.45, g.len - 0.45);
      else { const c = Math.max(1, Math.round(g.len / 3.5)); for (let j = 0; j < c; j++) ks.push(((j + 0.5) * g.len) / c); }
      for (const k of ks) {
        const s = rockSide(g, k), yl = ramp(g, k) + 2.2, t = rockOut(g, k, s, yl);
        if (t <= 2.4) { // an iron arm let into the rock, the lantern hung from its end
          const [rx, rz] = at(g, k, s * t), [lx, lz] = at(g, k, s * (t - 0.75));
          beam(V(rx, yl + 0.2, rz), V(lx, yl + 0.2, lz), 0.07, 0.07, IRON);
          beam(V(rx, yl - 0.6, rz), V(lx, yl + 0.15, lz), 0.05, 0.05, IRON);
          box(rx - 0.12, rx + 0.12, yl - 0.1, yl + 0.5, rz - 0.12, rz + 0.12, IRON);
          nodes.push({ x: lx, y: yl + 0.2, z: lz, wall: true, lx, ly: yl - 0.25, lz });
        } else { // a post beside the rail, an arm over the path
          const [px, pz] = at(g, k, -s * (HALF + 0.12)), [qx, qz] = at(g, k, -s * (HALF - 0.35));
          post(px, ramp(g, k) - 0.3, yl + 0.4, pz, 0.07, TIMBER);
          beam(V(px, yl + 0.35, pz), V(qx, yl + 0.35, qz), 0.05, 0.05, IRON);
          nodes.push({ x: px, y: yl + 0.35, z: pz, wall: false, lx: qx, ly: yl + 0.05, lz: qz });
        }
      }
    });

    // ---- the lanterns: between neighbouring anchors (posts and wall arms) a rope with three, one lamp to a span; one on an anchor no rope reaches
    const globes: THREE.BufferGeometry[] = [];
    // (as the lookout's on the falls' west wall, asked: a round red paper lantern (nightGlow's, brighter after dark), an
    // iron cap over and under it, hung on a rod from the cord; they were square boxes under a dark cap)
    const lantern = (x: number, y: number, z: number, lamp: boolean) => {
      beam(V(x, y + 0.3, z), V(x, y + 0.2, z), 0.015, 0.015, IRON);
      globes.push(new THREE.SphereGeometry(0.15, 10, 7).scale(1, 1.3, 1).translate(x, y, z));
      for (const o of [0.2, -0.2]) box(x - 0.085, x + 0.085, y + o - 0.025, y + o + 0.025, z - 0.085, z + 0.085, IRON);
      if (lamp) { const [wx, wz] = caveFallsAt(x, z); poolLamp({ x: wx, y: y + 0.1, z: wz, color: 0xff8a50, intensity: 0, range: 6, ground: true }); }
    };
    const used = new Set<number>();
    for (let a = 0; a + 1 < nodes.length; a++) {
      const A = nodes[a], B = nodes[a + 1];
      if (Math.hypot(A.x - B.x, A.z - B.z) > 7.5 || Math.abs(A.y - B.y) > 4) continue; // (wall anchors and posts alike: asked for, every anchor strung, no run broken)
      used.add(a), used.add(a + 1);
      let last = V(A.x, A.y, A.z);
      for (let m = 1; m <= 8; m++) { // (the rope, sagging)
        const t = m / 8, p = V(lerp(A.x, B.x, t), lerp(A.y, B.y, t) - 0.45 * 4 * t * (1 - t), lerp(A.z, B.z, t));
        beam(last, p, 0.02, 0.02, IRON); // (a thin iron cord, as the lookout's)
        last = p;
      }
      for (const t of [0.25, 0.5, 0.75]) lantern(lerp(A.x, B.x, t), lerp(A.y, B.y, t) - 0.45 * 4 * t * (1 - t) - 0.3, lerp(A.z, B.z, t), t === 0.5);
    }
    nodes.forEach((N, a) => { if (!used.has(a)) lantern(N.lx, N.ly, N.lz, true); });
    const lm = new THREE.Mesh(mergeGeometries(globes), nightGlow.lanternBody);
    lm.position.set(CAVE_FALLS.x, 0, CAVE_FALLS.z);
    lm.rotation.y = CAVE_FALLS.yaw;
    lm.name = 'cliff-temple-stair-lanterns';
    ctx.scene.add(lm);
  }

  // ---- the barrier across the way to the stair's foot, with its sign (asked for at world -217, 2, -35): two posts and two rails across the
  // whole way, a board hung on them, and invisible circles along it
  if (CONSTRUCTION_BARRIER) {
    const f = SEGS[0], cx = f.ax - f.ux * 0.7, cz = f.az - f.uz * 0.7, tx = -f.uz, tz = f.ux, W = 5.4, H = W / 2; // (tangent across the way; the board faces back down it)
    const [wx0, wz0] = caveFallsAt(cx, cz), wy0 = gy(cx, cz), s = Math.sin(CAVE_FALLS.yaw), c = Math.cos(CAVE_FALLS.yaw);
    const nxl = -f.ux, nzl = -f.uz, fx = c * nxl + s * nzl, fz = -s * nxl + c * nzl; // (the facing, in the world)
    const grp = new THREE.Group();
    grp.position.set(wx0, wy0, wz0);
    grp.rotation.y = Math.atan2(fx, fz);
    grp.name = 'cliff-temple-barrier';
    const wood = new THREE.MeshStandardMaterial({ color: 0x7d4a2a, roughness: 0.85 }), paint = new THREE.MeshStandardMaterial({ color: 0xb8341f, roughness: 0.8 }), cream = new THREE.MeshStandardMaterial({ color: 0xe9dfc6, roughness: 0.8 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; o.userData.dynamic = true; grp.add(o); };
    for (const sd of [-1, 1]) {
      const [px, pz] = [cx + tx * sd * H, cz + tz * sd * H], dy = gy(px, pz) - wy0;
      add(new THREE.BoxGeometry(0.2, 1.7 + 0.6, 0.2), wood, sd * H, dy + 0.85 - 0.3 + 0.0, 0);
    }
    for (const [ry, m] of [[0.62, paint], [1.12, cream]] as const) {
      add(new THREE.BoxGeometry(W, 0.14, 0.08), m, 0, ry, 0.12);
      for (let k = 0; k < 9; k++) if (k % 2 === 0 && m === paint) add(new THREE.BoxGeometry(W / 9, 0.14, 0.09), cream, -W / 2 + (k + 0.5) * (W / 9), ry, 0.12);
    }
    const board = nameBoard(() => { const l = getLocale(); return /^(zh|ja)/.test(l) ? t('cliff.construction') : `施工中\n${t('cliff.construction')}`; }, { w: 2.5, h: 0.85, tone: 'wood', twoFaced: true, texW: 1024, texH: 348 }); // (a notice of today: read left to right, not reversed like a temple's 匾額)
    board.position.set(0, 0.88, 0.2);
    grp.add(board);
    ctx.scene.add(grp);
    // the circles: across it, post to post, and no further (they ran on from its ends over the open grass, an invisible wall
    // there: taken away, asked 2026-12-11)
    for (let d = -H; d <= H + 1e-6; d += 0.5) ctx.collisions.addGate(...caveFallsAt(...inFrame(cx + tx * d, cz + tz * d)), 0.45);
  }

  // ---- the stone flights' fence: circles down both sides of every stone flight and landing (0.35 m past the stone) and round
  // the turns between stone pieces, so nobody steps off onto the rock; (the hung flights' are banded circles, above)
  {
    const R = HALF + 0.35, near = (lx: number, lz: number) => nearWay(lx, lz).edge >= 0.3 && lx < P.x0 + 0.2;
    const fence = (lx: number, lz: number) => { if (near(lx, lz)) circle(lx, lz, 0.42); };
    SEGS.forEach((g, i) => {
      if (HUNG_SEGS.has(i)) return;
      const n = Math.max(1, Math.ceil(g.len / 0.7));
      for (const side of [-1, 1]) for (let q = 0; q <= n; q++) {
        const a = (q * g.len) / n;
        fence(g.ax + g.ux * a - g.uz * side * R, g.az + g.uz * a + g.ux * side * R);
      }
    });
    for (let i = 1; i < WAY.length - 1; i++) if (!HUNG_SEGS.has(i - 1) && !HUNG_SEGS.has(i)) for (let t = 0; t < 16; t++) fence(WAY[i][0] + Math.cos((t * Math.PI) / 8) * R, WAY[i][1] + Math.sin((t * Math.PI) / 8) * R);
    // (the platform's west edge, north of the stair's mouth: the rock falls away there and the railing stops short of it)
    for (let z = P.zb + 0.3; z <= P.zf; z += 0.7) if (Math.abs(z + 14) > R + 0.2 && openW(z) < 0.3) circle(P.x0 - 0.05, z, 0.42);
  }

  // ---- circles on the steep rock round the stair and the platform's faces (not on the stair, nor the platform's top): one to a 0.8 m square
  {
    const e = 0.8;
    for (let lx = WAY_BOX.x0; lx <= P.x1 + 10; lx += e) for (let lz = P.zb; lz <= 16; lz += e) {
      if (!onCliffTemple(lx, lz) || onCliffTempleTop(lx, lz) || (lx < WAY_BOX.x1 && lz < WAY_BOX.z1 && nearWay(lx, lz).edge < 1.1)) continue;
      const y0g = gy(lx, lz);
      if (y0g > P.y - 1.5 || y0g >= 24) continue;
      const sl = Math.max(Math.abs(gy(lx + e / 2, lz) - gy(lx - e / 2, lz)), Math.abs(gy(lx, lz + e / 2) - gy(lx, lz - e / 2))) / (e / 2) / 2;
      if (sl >= 0.45) circle(lx, lz, 0.65);
    }
  }

  // ---- the camera's blockers (never drawn): a skin 0.4 m over the rock round the stair and platform (the ray from the
  // head meets it before the camera is in the stone)
  {
    const cell = 0.8, x0 = WAY_BOX.x0 - 2, z0 = P.zb - 4, nxc = Math.ceil((P.x1 + 10 - x0) / cell), nzc = Math.ceil((16 - z0) / cell), pos: number[] = [];
    const V = (lx: number, lz: number): [number, number, number] => { const [x, z] = caveFallsAt(lx, lz); return [x, gy(lx, lz) + 0.4, z]; };
    for (let i = 0; i < nxc; i++) for (let j = 0; j < nzc; j++) {
      const ax = x0 + i * cell, az = z0 + j * cell, mx = ax + cell / 2, mz = az + cell / 2;
      if (!onCliffTemple(mx, mz) || (mx > P.x0 + 0.5 && mx < P.x1 - 0.5 && mz > P.zb + 0.5 && mz < P.zf - 0.5) || nearWay(mx, mz).edge < 0.2) continue; // (not the platform's top, nor the treads)
      const a = V(ax, az), b = V(ax + cell, az), c = V(ax + cell, az + cell), d = V(ax, az + cell);
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
    const blocker = (g: THREE.BufferGeometry, name: string) => {
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      m.visible = false;
      m.userData.dynamic = true;
      m.name = name;
      ctx.scene.add(m);
      m.updateMatrixWorld();
      ctx.cameraBlockers.push(m);
      return m;
    };
    if (pos.length) blocker(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)), 'cliff-temple-camera-skin');
  }

  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
  mesh.position.set(CAVE_FALLS.x, 0, CAVE_FALLS.z);
  mesh.rotation.y = CAVE_FALLS.yaw;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'cliff-temple';
  if (over.length) { // (the overlays, a step nearer: OVERLAYS)
    const om = new THREE.Mesh(mergeGeometries(over), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    om.castShadow = om.receiveShadow = true;
    om.name = 'cliff-temple-overlays';
    mesh.add(om);
  }
  ctx.scene.add(mesh);

  // ---- the overhang: the cliff's top run on out over the buildings as a lip of rock: its back buried in the face
  // (the cliff stands 52–54 m a metre behind the platform's back), its top a little under the cliff's edge, so it reads
  // as the cliff jutting, not a stone set on it; its underside 46–48 m, clear of the tower's finial (some 45 m)
  if (OVERHANG) {
    const g = new THREE.BoxGeometry(18, 5, 13, 16, 4, 8), p = g.attributes.position as THREE.BufferAttribute, cx = 54, cy = 51, cz = -25;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), front = clamp((z + 6.5) / 13, 0, 1); // (0 at the back, 1 at the lip)
      const wob = (nz(x * 0.35 + 3, z * 0.4 + y * 0.3) * 1.5 + nz(x * 1.1, z * 1.1 + 5) * 0.6) * (0.25 + front * 0.75);
      // (rounded toward the lip, its underside sagging out to it, ragged along its edge)
      p.setXYZ(i, x * (1 - 0.4 * front * front) + wob * 0.7, y - z * 0.06 - front * front * 1.6 * (y < 0 ? 1 : 0.4) + wob * (y < 0 ? 1.1 : 0.6), z + wob * 0.8);
    }
    g.translate(cx, cy, cz);
    const ng = g.toNonIndexed(), pos = ng.attributes.position as THREE.BufferAttribute, cols = new Float32Array(pos.count * 3);
    ng.computeVertexNormals();
    for (let i = 0; i < pos.count; i++) {
      const under = ng.attributes.normal.getY(i) < -0.3 ? 0.72 : 1, v = 0.82 + nz(pos.getX(i) * 0.6, pos.getZ(i) * 0.6 + pos.getY(i) * 0.5) * 0.18;
      col.set(0x7b7d7b).multiplyScalar(under * v); // (the cliff's own grey)
      cols.set([col.r, col.g, col.b], i * 3);
    }
    ng.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    ng.deleteAttribute('uv');
    const rock = new THREE.Mesh(ng, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
    rock.position.copy(mesh.position);
    rock.rotation.y = mesh.rotation.y;
    rock.castShadow = rock.receiveShadow = true;
    rock.name = 'cliff-temple-overhang';
    ctx.scene.add(rock);
    rock.updateMatrixWorld();
    ctx.cameraBlockers.push(rock); // (the camera stays out from under the overhang's rock)
  }
}
