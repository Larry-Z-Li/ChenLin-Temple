import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAVE_FALLS, FALLS_GARDEN, caveFallsAt, caveFallsLocal } from '../config/layout';
import type { WorldContext } from '../core/context';
import { clamp, lerp, mulberry32, noise2, smoothstep } from '../core/math';
import { shedRoofTop } from '../buildings/patioHall';
import { addLamp } from './lightPool';
import { nightGlow } from './nightGlow';
import { chipKeeps } from '../core/phoneMemory';

/**
 * 觀瀑台, the lookouts under the gorge's west wall (left, facing the falls from the valley), in the falls' own frame
 * (x across, z toward the valley):
 *
 *  - the lookout: a level terrace along the cliff's foot, from the slope's shoulder to the pool's edge, `deep` m out
 *    from the cliff at `level`; a flight of stone steps up its front from the gorge's floor; a low kerb round its edge;
 *  - the upper terrace (UPPER): higher up the hill to the west, jutting `deep` m out from it, and on along the hill's
 *    wall (south, in the world), its back following the wall; kerbed round;
 *  - the cliff stair (CLIFF_STAIR) between them: a hanging timber stair (CLIFF, as the others below), from the
 *    lookout's back by the fall, cut into the wall and hung out over it, climbing west to the upper terrace's east end;
 *  - the cliff patio (CLIFF_NICHE): a niche cut into the wall 32 m up, over the cliff stair's foot, a patio in it; and
 *    the hanging stair (HANG, 懸空棧道) up to it from the upper terrace: planks on beams let into the rock, climbing
 *    the wall eastward, cut into it where it stands out and out over the drop where it falls back, railed.
 *
 * Their faces are rock rather than walls: sheer here and leaning back there, in buttresses and bays, a scree apron
 * at the foot (strewn with boulders: fallsGarden.ts, screeSpots), rounded at the corners.
 * Their ground is the terrain's (terrain.ts calls lookoutGround), so people walk them like anywhere else; the gorge's
 * plants keep off them (caveFalls.ts), and so does the valley's scatter (zones.ts builtSince).
 */
interface Frame { x0: number; z0: number; ux: number; uz: number }
export const LOOKOUT = {
  /** Its back line, at the cliff's foot: from here (its left end), along (ux, uz) toward the fall, `len` m. */
  x0: -28.5, z0: 2, ux: 15 / Math.hypot(15, 10), uz: -10 / Math.hypot(15, 10), len: 18.5,
  /** How far out from the back line its top runs, and its height (world y). */
  deep: 8, level: 8,
  /** The steps: `s` m along its front, `half` m either side, down `run` m to the floor at `foot` (world y). */
  stair: { s: 9, half: 1.3, steps: 22, run: 7.7, foot: 3 },
} as const;
/**
 * The upper terrace: its back line, where the hill's wall stands at its level, from its far (south) end to its east
 * end by the cliff stair's head; `deep` m out from it.
 */
export const UPPER = { back: [[-66, -0.2], [-60, -0.8], [-56, -2.0], [-52, -3.4], [-47, -4.2], [-42.5, -3.3], [-31.5, -2.7]] as readonly [number, number][], deep: 8.5, level: 19 };
/** Its back line's pieces (from, direction, length, how far along it they start), and its length. */
const UPPER_SEGS = UPPER.back.slice(0, -1).map(([ax, az], i) => {
  const [bx, bz] = UPPER.back[i + 1], len = Math.hypot(bx - ax, bz - az);
  return { ax, az, ux: (bx - ax) / len, uz: (bz - az) / len, len, at: 0 };
});
UPPER_SEGS.forEach((g, i) => (g.at = i ? UPPER_SEGS[i - 1].at + UPPER_SEGS[i - 1].len : 0));
const UPPER_LEN = UPPER_SEGS[UPPER_SEGS.length - 1].at + UPPER_SEGS[UPPER_SEGS.length - 1].len;
/** Metres along the upper terrace's back line (`s`, on past its ends) and out from it (`t`, under 0: into the hill). */
function upperFrame(lx: number, lz: number) {
  let d2 = Infinity, s = 0, t = 0;
  UPPER_SEGS.forEach((g, i) => {
    const a = (lx - g.ax) * g.ux + (lz - g.az) * g.uz, c = -(lx - g.ax) * g.uz + (lz - g.az) * g.ux;
    const p = Math.max(i === 0 ? -Infinity : 0, Math.min(i === UPPER_SEGS.length - 1 ? Infinity : g.len, a));
    const e = (a - p) ** 2 + c * c;
    if (e < d2) (d2 = e), (s = g.at + p), (t = Math.sign(c) * Math.sqrt(e));
  });
  return { s, t };
}
/** A point `s` along the upper terrace's back line and `t` out from it (the line's direction eased round its bends). */
function upperPoint(s: number, t: number): [number, number] {
  const at = (q: number) => UPPER_SEGS.find((g) => q < g.at + g.len) ?? UPPER_SEGS[UPPER_SEGS.length - 1];
  const g = at(s), p = s - g.at, nx = [-1.5, 0, 1.5].reduce((sum, d) => sum - at(s + d).uz, 0), nz = [-1.5, 0, 1.5].reduce((sum, d) => sum + at(s + d).ux, 0), n = Math.hypot(nx, nz);
  return [g.ax + g.ux * p + (nx / n) * t, g.az + g.uz * p + (nz / n) * t];
}
/** The stair between them, in the lookout's frame: along `t`, `half` m either side, from `s0` (its foot) to `s1` (its top). */
export const CLIFF_STAIR = { t: -2.6, half: 1.1, s0: 14.5, s1: -2.6 } as const;
/** The pool's middle (caveFalls.ts POOL), and how far from it the lookout's top keeps (its right end rounds off). */
const POOL_MID = [-0.8, -6.5], POOL_CLEAR = 11.8;
/** Metres along a frame's line (`s`) and out from it (`t`). */
const toFrame = (F: Frame, lx: number, lz: number) => { const dx = lx - F.x0, dz = lz - F.z0; return { s: dx * F.ux + dz * F.uz, t: -dx * F.uz + dz * F.ux }; };
/** A point of a frame (`s` along, `t` out) in the falls' frame. */
const fromFrame = (F: Frame, s: number, t: number): [number, number] => [F.x0 + s * F.ux - t * F.uz, F.z0 + s * F.uz + t * F.ux];
/** A point of the lookout's frame in the falls' frame. */
export const lookoutPoint = (s: number, t: number) => fromFrame(LOOKOUT, s, t);
/**
 * The niche cut into the wall for the cliff patio (asked for at world (−223, 32, 30): there it would have stood in
 * the air over the cliff stair, and the hung patio below now stands nearly there; so it is set back into the rock,
 * behind the hung patio's ledge and over it, its deck out over the back of the hung patio's roof): its middle (falls'
 * frame), the way it faces (as the hung patio, out over the park), half its length, how far it reaches back and
 * forward of its middle (forward: to its deck's edge), and its floor. Cut down level into the rock; built up to it
 * under the patio where the rock fell short.
 */
export const CLIFF_NICHE = { ...((([lx, lz]) => ({ lx, lz }))(lookoutPoint(13.17, -11.4))), face: Math.atan2(-LOOKOUT.uz, LOOKOUT.ux), half: 7.6, back: 3, front: 4.95, level: 37 }; // (its floor over the hung patio's high roof, and its deck clear of it)
/** The patio's floor in it (fallsGarden.ts: the ground's height under it, and a step), and its deck's: level with it. */
const NICHE_TOP = CLIFF_NICHE.level + 0.24;
/**
 * Its deck: timber on beams let into the rock, out over the drop before the patio (it was cramped), from the patio's
 * front (`v0`) to the niche's front, from `u0` (where the hanging stair comes onto it) to its east end.
 */
const NICHE_DECK = { u0: -7.45, v0: FALLS_GARDEN.patio.deep / 2 + 0.1 } as const;
/** Metres along the niche (`u`) and out from its middle (`v`). */
const nicheFrame = (lx: number, lz: number) => { const N = CLIFF_NICHE, dx = lx - N.lx, dz = lz - N.lz, c = Math.cos(N.face), f = Math.sin(N.face); return { u: dx * c - dz * f, v: dx * f + dz * c }; };
/** How far outside the niche (0 inside it; its corners rounded). */
const nicheOut = (lx: number, lz: number) => { const N = CLIFF_NICHE, { u, v } = nicheFrame(lx, lz); return Math.hypot(Math.max(0, Math.abs(u) - N.half), Math.max(0, -N.back - v, v - N.front)); };
/** On the niche's deck (or the patio's paving behind it), give or take `m`. */
const onNicheDeck = (lx: number, lz: number, m = 0) => { const { u, v } = nicheFrame(lx, lz); return u > NICHE_DECK.u0 - m && u < CLIFF_NICHE.half + m && v > -FALLS_GARDEN.patio.deep / 2 - m && v < CLIFF_NICHE.front + m; };
/**
 * The hung patio (asked for at world (−222, 27.2, 28.5)): on a ledge cut into the cliff over the cliff stair (`u0`…`u1`
 * along, `v0`…`v1` out about its middle, level at `level`), and before it a timber deck out over the cliff stair to
 * `deck`, on joists let into the ledge's face and braces back to the rock below, railed. In the lookout's frame,
 * facing as the lookout's patio. (Asked for some five metres further out: there it stood in the air, and rock can't
 * stand out over the cliff stair; the deck reaches out over it instead.) The deck is a layer (Ground.addSurface's
 * `layer`): people on the cliff stair walk under it.
 */
/**
 * (25 m up, a metre and a half west of where it first stood: as asked; room to walk round the hall, a wide deck
 * before it. East of the cliff stair's foot the cliff stands further out: there the ledge reaches out on the rock as
 * far as the deck's front (`deckU1` on), and the deck ends against it.)
 */
const HUNG = { s: 11.67, t: -6.75, level: 25, u0: -8.6, u1: 8.2, v0: -2.75, v1: 2.45, deck: 5.6, deckU1: 6.6 } as const; // (deckU1 6.6, the rock's face 1.6 m past the cliff stair's last tread: it stood 0.8 m past, too narrow a way onto it, asked at world −223.4, 9.3, 25.8)
/** How far outside the hung patio's ledge (0 on it): its middle, and its east end out on the rock as far as the deck's front. */
const hungLedgeOut = (u: number, v: number) => {
  const H = HUNG, a = Math.hypot(Math.max(0, H.u0 - u, u - H.u1), Math.max(0, H.v0 - v, v - H.v1));
  return Math.min(a, Math.hypot(Math.max(0, H.deckU1 - u, u - H.u1), Math.max(0, H.v0 - v, v - H.deck)));
};
/** On the hung patio's ledge or its deck, give or take `m`. */
const onHungLedge = (lx: number, lz: number, m = 0) => { const { s, t } = toFrame(LOOKOUT, lx, lz), u = s - HUNG.s, v = t - HUNG.t; return hungLedgeOut(u, v) < m || onHungDeck(lx, lz, m); };
/** On (or under) its deck, give or take `m`. */
function onHungDeck(lx: number, lz: number, m = 0) { const { s, t } = toFrame(LOOKOUT, lx, lz), u = s - HUNG.s, v = t - HUNG.t; return u > HUNG.u0 - m && u < HUNG.deckU1 + m && v > HUNG.v1 - 0.05 - m && v < HUNG.deck + m; }

/**
 * 懸空棧道, a hanging stair: its centre line (falls' frame) through `pts`; `half` its half width; from `from` (world y)
 * up to `to`, climbing until its point `top`, then level. `carve`: cut into the wall where the rock stands higher (a
 * ledge, a sheer wall behind); `layer`: a layer over other ground (Ground.addSurface's `layer`), its railings' circles
 * only at its height.
 */
function hangStair(def: { pts: [number, number][]; top: number; half: number; from: number; to: number; carve: boolean; layer: boolean }) {
  const curve = new THREE.CatmullRomCurve3(def.pts.map(([x, z]) => new THREE.Vector3(x, 0, z))), len = curve.getLength();
  const N = Math.round(len / 0.13), P = curve.getSpacedPoints(N), da = len / N;
  let bi = 0, bd = Infinity;
  P.forEach((p, i) => { const d = Math.hypot(p.x - def.pts[def.top][0], p.z - def.pts[def.top][1]); if (d < bd) (bd = d), (bi = i); });
  /** How far along it the climb ends, its steps, and each one's rise and tread. */
  const climb = bi * da, steps = Math.round((def.to - def.from) / 0.19), rise = (def.to - def.from) / steps, tread = climb / steps;
  const box = P.reduce((b, p) => [Math.min(b[0], p.x), Math.max(b[1], p.x), Math.min(b[2], p.z), Math.max(b[3], p.z)], [Infinity, -Infinity, Infinity, -Infinity]);
  return {
    ...def, P, N, len, da, climb, steps, rise, tread, box,
    /** Its walking height `a` m along it: just under each tread's front edge (so under all of it), level past the climb. */
    ramp: (a: number) => clamp(def.from + (a / tread) * rise - 0.03, def.from, def.to),
    /** Its tread's top `a` m along: on the climb each step's own, then level. */
    treadTop: (a: number) => (a >= climb ? def.to : def.from + Math.min(steps, Math.floor(a / tread) + 1) * rise),
    /** The nearest point on its centre line: how far from it (`d`, plus outward: the left of its way up), and how far along (`a`). */
    near(lx: number, lz: number) {
      if (lx < box[0] - 3 || lx > box[1] + 3 || lz < box[2] - 3 || lz > box[3] + 3) return null;
      let bd = Infinity, bi = 0, bk = 0;
      for (let i = 0; i < N; i++) {
        const p = P[i];
        if (Math.abs(lx - p.x) > bd + 0.3 || Math.abs(lz - p.z) > bd + 0.3) continue; // (its pieces are 0.13 m long)
        const q = P[i + 1], ex = q.x - p.x, ez = q.z - p.z, l2 = ex * ex + ez * ez;
        const k = clamp(((lx - p.x) * ex + (lz - p.z) * ez) / l2, 0, 1), d = Math.hypot(lx - p.x - ex * k, lz - p.z - ez * k);
        if (d < bd) (bd = d), (bi = i), (bk = k);
      }
      const p = P[bi], q = P[bi + 1], ex = q.x - p.x, ez = q.z - p.z;
      return { d: bd * (Math.sign(-(lx - p.x) * ez + (lz - p.z) * ex) || 1), a: (bi + bk) * da };
    },
    /** A point `a` m along its centre line, and its direction there. */
    at(a: number) {
      const k = clamp(a / da, 0, N - 1e-6), i = Math.floor(k), f = k - i, p = P[i], q = P[i + 1], l = Math.hypot(q.x - p.x, q.z - p.z);
      return { x: lerp(p.x, q.x, f), z: lerp(p.z, q.z, f), tx: (q.x - p.x) / l, tz: (q.z - p.z) / l };
    },
  };
}
/**
 * The cliff patio's: from the upper terrace's back, behind its fire pit, up the wall (its inner edge about where the
 * wall stands at its height: cut into it, or out over the drop where it falls back) to the niche's deck's west end,
 * over the back of the hung patio's ledge (a layer: those on the ledge walk under its end).
 */
const HANG = hangStair({ pts: [[-57, -1.3], [-52, -4.3], [-46, -7], [-42, -7.9], [-38, -7.6], [-34.5, -7.9], [-32, -8.85], [-29.8, -8.55], [-27.89, -8.03]], top: 6, half: 0.75, from: UPPER.level, to: NICHE_TOP, carve: true, layer: true });
/** The hung patio's: from the upper terrace's east end, by its back, up the wall eastward (cut into it) to its ledge's west end. */
const HANG2 = hangStair({ pts: ([[-7.5, -10.6], [-4, -10.1], [-0.8, -9.2], [1.8, -8.0], [HUNG.s + HUNG.u0 + 0.3, HUNG.t]] as [number, number][]).map(([s, t]) => fromFrame(LOOKOUT, s, t)), top: 4, half: 0.75, from: UPPER.level, to: HUNG.level, carve: true, layer: true });
/**
 * The lookout's front stair, hanging (懸空棧道): the stone steps and their walls are gone; timber treads on stringers and
 * beams, braced back to the rock and set on legs where it is clear, from the floor (`foot`) up to the lookout's top,
 * railed, its lanterns strung between iron posts as before. A layer: people on the floor walk under it.
 */
const FRONT = hangStair({ pts: ([[LOOKOUT.stair.s, LOOKOUT.deep + LOOKOUT.stair.run + 0.2], [LOOKOUT.stair.s, LOOKOUT.deep + 4.6], [LOOKOUT.stair.s, LOOKOUT.deep + 0.6], [LOOKOUT.stair.s, LOOKOUT.deep - 0.4]] as [number, number][]).map(([s, t]) => lookoutPoint(s, t)), top: 2, half: 1.1, from: LOOKOUT.stair.foot, to: LOOKOUT.level + 0.07, carve: false, layer: true }); // (its landing's planks on the lookout's grass, not level with it: the grass showed through them, asked at world −212.6, 8, 26.1)
/**
 * The cliff stair, hanging too (the stone stair, its retaining wall and its bank are gone): from the lookout's top by
 * the fall (`s0` + 1.7, level with the walk there) up along the cliff, cut into it where it stands out and out over the
 * drop where it falls back, to the upper terrace's east end (`s1`, a little flat on past it), railed, lanterns strung.
 * A layer: people on the lookout below walk under it.
 */
const CLIFF = hangStair({ pts: ([[CLIFF_STAIR.s0 + 1.7, CLIFF_STAIR.t], [8, CLIFF_STAIR.t], [3, CLIFF_STAIR.t], [CLIFF_STAIR.s1, CLIFF_STAIR.t], [CLIFF_STAIR.s1 - 0.6, CLIFF_STAIR.t]] as [number, number][]).map(([s, t]) => lookoutPoint(s, t)), top: 3, half: CLIFF_STAIR.half, from: LOOKOUT.level, to: UPPER.level, carve: true, layer: true });
const HANGS = [HANG, HANG2, FRONT, CLIFF];

/** Value noise, −1…1. */
const nz = (x: number, y: number) => noise2(x, y) * 2 - 1;
/**
 * A face of rock below a level top, `e` m out past its edge, to its foot `run` m out: steepest at the top, easing to
 * a scree apron at the foot (`p` 2: sheer, then a long apron; nearer 1: a steady slope); 1 on the top, 0 at the foot.
 */
const fall = (e: number, run: number, p = 2) => (1 - clamp(e / run, 0, 1)) ** p;
/**
 * The upper terrace's face: how far out its foot lies, `q` along it (round its west end and on along its front), and
 * how far it stands out (a buttress) or back (a bay) `e` m down it from its edge (none at the edge: the kerb's line).
 */
const upperRun = (q: number) => 5.5 + 4 * (0.5 + 0.5 * nz(q * 0.19 + 3.1, 1.7));
const upperBay = (q: number, e: number) => 1.8 * nz(q * 0.33 + 8.2, e * 0.22 + 4.4) * smoothstep(0, 3.5, e);
/** The lookout's front face, likewise (lower: five metres or so). */
const lowerRun = (s: number) => 1.4 + 1.2 * (0.5 + 0.5 * nz(s * 0.23 + 1.3, 6.1));
const lowerBay = (s: number, e: number) => 0.6 * nz(s * 0.41 + 5.7, e * 0.3 + 2.2) * smoothstep(0, 1.5, e);

const poolDist = (lx: number, lz: number) => Math.hypot(lx - POOL_MID[0], lz - POOL_MID[1]);

/**
 * The garden's patio (its gallery of mats under a roof: fallsGarden.ts builds them), copied onto the lookouts, facing
 * the park: on the lookout before the cliff stair's wall (where it was asked for, world (−216, 32), a little out from
 * the wall), and on the upper terrace, west of the cliff stair's head. Their middles and the way they face.
 */
export const LOOKOUT_PATIOS = [
  { id: 'lookout-patio', ...((([lx, lz]) => ({ lx, lz }))(lookoutPoint(6.7, 3.4))), face: Math.atan2(-LOOKOUT.uz, LOOKOUT.ux) },
  { id: 'upper-patio', lx: -42.6, lz: 1.2, face: Math.atan2(-1.5, 15.5) },
  { id: 'cliff-patio', lx: CLIFF_NICHE.lx, lz: CLIFF_NICHE.lz, face: CLIFF_NICHE.face }, // (in its niche, 34.5 m up)
  { id: 'hung-patio', ...((([lx, lz]) => ({ lx, lz }))(lookoutPoint(HUNG.s, HUNG.t))), face: Math.atan2(-LOOKOUT.uz, LOOKOUT.ux) }, // (on its ledge over the cliff stair)
];
/**
 * A fire pit on the upper terrace's far (south) part, where it was asked for (world (−209.5, 67.5)): a long hearth
 * (`len` by `wide`) lying along the terrace, on a paved floor (`floor`, along by across), six cushions round it, two
 * along each side and one at each end (fallsGarden.ts builds it). `face`: the way its +z looks, out toward the park.
 */
export const FIRE_PIT = { lx: -58.06, lz: 3.02, face: Math.atan2(1.2, 4), len: 2.6, wide: 1.3, floor: [6.4, 5] as const };
/** Paved walks (falls' frame, from `a` to `b`, `w` wide, at `y`): the steps' heads to the patios, and the patio below to the cliff stair's foot. */
const WALKS: { a: [number, number]; b: [number, number]; w: number; y: number }[] = [
  { a: lookoutPoint(9, 7.6), b: lookoutPoint(9, 5.0), w: 2.4, y: LOOKOUT.level }, // (the floor's steps to the patio's front)
  // (the walk from its end round to the cliff stair's foot, and the two on from there in past the foot and under its
  // lowest treads, taken up: grass all the way to the stair, as asked at world −223.4, 25.8)
  { a: [-32.3, 1.35], b: [-36.1, 1.75], w: 1.8, y: UPPER.level }, // (the cliff stair's head to the patio above)
];
/** Under a patio (with its eaves), or on a walk, give or take `m`. */
function paved(lx: number, lz: number, m: number) {
  const P = FALLS_GARDEN.patio;
  for (const q of LOOKOUT_PATIOS) {
    const dx = lx - q.lx, dz = lz - q.lz, tf = Math.sin(q.face), tc = Math.cos(q.face);
    if (Math.abs(dx * tc - dz * tf) < P.len / 2 + 1 + m && Math.abs(dx * tf + dz * tc) < P.deep / 2 + 1 + m) return true;
  }
  { // (the fire pit's floor)
    const F = FIRE_PIT, dx = lx - F.lx, dz = lz - F.lz, tf = Math.sin(F.face), tc = Math.cos(F.face);
    if (Math.abs(dx * tc - dz * tf) < F.floor[0] / 2 + m && Math.abs(dx * tf + dz * tc) < F.floor[1] / 2 + m) return true;
  }
  return WALKS.some(({ a, b, w }) => {
    const ex = b[0] - a[0], ez = b[1] - a[1], k = Math.max(0, Math.min(1, ((lx - a[0]) * ex + (lz - a[1]) * ez) / (ex * ex + ez * ez)));
    return Math.hypot(lx - a[0] - ex * k, lz - a[1] - ez * k) < w / 2 + m;
  });
}

/**
 * The ground (`h`, world y) as the lookouts shape it: each level over its top, its faces rock (sheer at the top, a
 * scree apron at the foot, standing out and falling back along it), the hill standing behind (only the scree at its
 * foot is levelled); the steps' ramps; the niche, and the ledge cut for the hanging stair.
 */
export function lookoutGround(lx: number, lz: number, h: number) {
  const L = LOOKOUT, S = L.stair, C = CLIFF_STAIR, U = UPPER;
  let y = h;
  const { s, t } = toFrame(L, lx, lz);
  if (s > -4 && s < L.len + 2 && t > -6 && t < L.deep + S.run + 1.5) {
    // the lookout: behind its back line the cliff stands 
    const edge = 0.5;
    const keep = smoothstep(8.3, 10, h) * (1 - smoothstep(edge - 2, edge, t));
    // (its front a face of rock; sheer by the steps, where their side walls stand against it)
    const e = t - L.deep, front = e <= 0 ? 1 : fall(e - lowerBay(s, e), lowerRun(s)); // (the stair before it hangs over the rock: no ramp, no sheer face)
    const w = smoothstep(-4, 0, s) * (1 - smoothstep(L.len, L.len + 2, s)) * smoothstep(-4, -2.5, t) * front * smoothstep(POOL_CLEAR - 2, POOL_CLEAR, poolDist(lx, lz));
    y = lerp(y, lerp(L.level, y, keep), w);
  }
  const u = lx > -84 && lx < -26 && lz > -11 && lz < 26 ? upperFrame(lx, lz) : null;
  if (u && u.s > -12 && u.s < UPPER_LEN + 2.5 && u.t > -4 && u.t < U.deep + 12) { // the upper terrace
    const keep = smoothstep(U.level + 0.3, U.level + 2, y) * (1 - smoothstep(-1.5, 0.5, u.t));
    // (its front and west end a face of rock, rounded round the corner between them: how far out past the top, and
    // where along the face, round the end and on along the front. Its east end meets the cliff stair's head)
    const e = Math.hypot(Math.max(0, -u.s), Math.max(0, u.t - U.deep)), q = Math.max(0, u.s) - (U.deep - clamp(u.t, -4, U.deep));
    const face = e <= 0 ? 1 : fall(e - upperBay(q, e), upperRun(q), 1.2); // (leaning back, some 70°: it stood sheer, a wall)
    const w = (1 - smoothstep(UPPER_LEN, UPPER_LEN + 2.5, u.s)) * smoothstep(-4, -2.5, u.t) * face;
    y = lerp(y, lerp(U.level, y, keep), w);
  }
  { // the way in at the cliff stair's foot: a level way cut through to the lookout's top
    const across = t - C.t;
    const foot = smoothstep(C.s0 - 0.6, C.s0 - 0.2, s) * (1 - smoothstep(C.s0 + 4.4, C.s0 + 4.9, s)) /* (3 m level past its last tread) */ * (1 - smoothstep(C.half + 0.35, C.half + 0.8, -across)) * (1 - smoothstep(2.6, 3.6, across));
    y = lerp(y, L.level, foot);
  }
  { // the hung patio's ledge: level, cut down into the rock where it stood higher, built up where it fell short; its edges sheer
    const e = hungLedgeOut(s - HUNG.s, t - HUNG.t);
    if (e < 0.45) y = lerp(HUNG.level, y, smoothstep(0, 0.45, e));
  }
  const out = nicheOut(lx, lz);
  if (out < 1) { // the niche (and under its deck): cut down level into the rock, its walls sheer; under the patio, built up to it
    y = Math.min(y, lerp(CLIFF_NICHE.level, y, smoothstep(0, 0.6, out)));
    const P = FALLS_GARDEN.patio, { u: nu, v: nv } = nicheFrame(lx, lz);
    if (Math.abs(nu) < P.len / 2 + 0.1 && Math.abs(nv) < P.deep / 2 + 0.1) y = Math.max(y, CLIFF_NICHE.level);
  }
  for (const H of HANGS) {
    if (!H.carve) continue;
    const hg = H.near(lx, lz);
    if (hg && Math.abs(hg.d) < H.half + 1) { // the ledge for a hanging stair, where the rock stands higher than it (a sheer wall behind)
      const floor = Math.max(H.from, H.ramp(hg.a) - 0.15);
      const off = hg.d < 0 ? smoothstep(H.half + 0.3, H.half + 0.9, -hg.d) : smoothstep(H.half + 0.1, H.half + 0.5, hg.d);
      y = Math.min(y, lerp(floor, y, off));
    }
  }
  return y;
}

/** On any of their ground (tops, faces, steps), give or take `margin` m: plants keep off. */
export function onLookout(lx: number, lz: number, margin = 0) {
  const L = LOOKOUT, S = L.stair, C = CLIFF_STAIR, U = UPPER, { s, t } = toFrame(L, lx, lz);
  if (t > L.deep && Math.abs(s - S.s) < S.half + 1.2 + margin && t < L.deep + S.run + 0.5 + margin) return true;
  if (s > -3 - margin && s < L.len + 2 + margin && t > -2 - margin && t < L.deep + 3.5 + margin && poolDist(lx, lz) > POOL_CLEAR - 2 - margin) return true;
  if (s > C.s1 - 2.5 - margin && s < C.s0 + 4.9 + margin && t - C.t > -C.half - 3 - margin && t - C.t < C.half + 1 + margin) return true;
  if (nicheOut(lx, lz) < 1 + margin || onHungLedge(lx, lz, 0.6 + margin)) return true;
  for (const H of HANGS) { const hg = H.near(lx, lz); if (hg && Math.abs(hg.d) < H.half + 1.2 + margin) return true; }
  if (lx < -84 - margin || lx > -25 + margin || lz < -12 - margin || lz > 26 + margin) return false;
  const u = upperFrame(lx, lz);
  return u.s > -11.5 - margin && u.s < UPPER_LEN + 2.5 + margin && u.t > -2 - margin && u.t < U.deep + 11.5 + margin;
}
/**
 * Where boulders lie fallen at the foot of the upper terrace's face (round its west end and along its front), with
 * their sizes: the big ones furthest out, at the scree's foot (falls' frame: x, z, size). Not by the hanging stair,
 * the cliff stair or the lookout below. (fallsGarden.ts sets them down, off its own paths.)
 */
export function screeSpots(): [number, number, number][] {
  const U = UPPER, r = mulberry32(6203), out: [number, number, number][] = [];
  for (let q = -U.deep + 1; q < UPPER_LEN - 4; q += 1.1 + r() * 1.6) {
    const run = upperRun(q), e = run * (0.5 + r() * 0.55), size = 0.35 + (e / run) * 0.75 * (0.5 + r() * 0.8);
    const [lx, lz] = q < 0 ? upperPoint(-e, U.deep + q) : upperPoint(q, U.deep + e + upperBay(q, e) * 0.5);
    const { s, t } = toFrame(LOOKOUT, lx, lz), hg = HANG.near(lx, lz);
    if ((hg && Math.abs(hg.d) < HANG.half + 2) || (s > -6 && s < LOOKOUT.len + 2 && t > -6 && t < LOOKOUT.deep + 6) || paved(lx, lz, 1)) continue;
    out.push([lx, lz, size]);
  }
  return out;
}

/** On one of their level tops, inside the kerb (where grass may grow). */
export function onLookoutTop(lx: number, lz: number) {
  const L = LOOKOUT, U = UPPER, { s, t } = toFrame(L, lx, lz), u = upperFrame(lx, lz);
  if (paved(lx, lz, 0.3)) return false; // (not under the patios, nor on the walks)
  if (u.s > 0.5 && u.s < UPPER_LEN - 0.5 && u.t > -1 && u.t < U.deep - 0.6) return true;
  return s > -3 && s < L.len + 2 && t > -1.2 && t < L.deep - 0.6 && poolDist(lx, lz) > POOL_CLEAR + 0.6 && !(() => { const hg = CLIFF.near(lx, lz); return !!hg && Math.abs(hg.d) < CLIFF.half + 0.8; })();
}
/** On (or by, `margin`) the lookout's front flight (hanging now: its floor's mouth). */
function onSteps(lx: number, lz: number, margin: number) {
  const L = LOOKOUT, S = L.stair, { s, t } = toFrame(L, lx, lz);
  return t > L.deep - 0.6 && Math.abs(s - S.s) < S.half + margin && t < L.deep + S.run + 0.6;
}

/** The lookout's top's edge (its front, then round its right end by the pool), as points (s, t) a metre or so apart. */
function rim(): [number, number][] {
  const L = LOOKOUT, out: [number, number][] = [], t = L.deep - 0.3, r = POOL_CLEAR + 0.2;
  const far = (s: number) => poolDist(...lookoutPoint(s, t)) < r;
  let s = 0.6;
  for (; s < L.len && !far(s); s += 0.25) if (out.length === 0 || s - out[out.length - 1][0] >= 1) out.push([s, t]);
  const [x1, z1] = lookoutPoint(s, t);
  let ang = Math.atan2(z1 - POOL_MID[1], x1 - POOL_MID[0]);
  for (let k = 0; k < 40; k++) { // (round the pool, on a circle about it, back toward the cliff: turned the other way, it ran on out over the pool in the air)
    ang += 1 / r;
    const f = toFrame(L, POOL_MID[0] + Math.cos(ang) * r, POOL_MID[1] + Math.sin(ang) * r);
    if (f.t < 0.4 || f.s > L.len) break;
    out.push([f.s, f.t]);
  }
  return out;
}
/** A line a metre or so a piece: from `a` to `b` (s, t). */
function line(a: [number, number], b: [number, number]): [number, number][] {
  const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1])));
  return Array.from({ length: n + 1 }, (_, i) => [lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)] as [number, number]);
}

/**
 * Their stones (the steps, the stairs' walls, the kerbs) and the circles that keep people off their faces and inside
 * their kerbs, in place of the gorge's own there (`gorgeCircles`, caveFalls.ts colliders: all added here).
 */
export function buildFallsLookout(ctx: WorldContext, gorgeCircles: [number, number, number][]) {
  const L = LOOKOUT, U = UPPER, rng = mulberry32(4471), falls: Frame = { x0: 0, z0: 0, ux: 1, uz: 0 };
  const gy = (lx: number, lz: number) => ctx.ground.heightAt(...caveFallsAt(lx, lz));
  const circle = (lx: number, lz: number, r: number) => ctx.collisions.addCircle(...caveFallsAt(lx, lz), r);

  // ---- the circles: the gorge's own, but where the lookouts reshaped the ground; there, from the ground as it is
  for (const [lx, lz, r] of gorgeCircles) if (r > 1 || !onLookout(lx, lz)) circle(lx, lz, r);
  const e = 0.8;
  /** By a hanging stair cut into the wall, in the niche, or on the hung patio's ledge (where their own edges keep people on them, and the rock's walls). */
  const byHang = (lx: number, lz: number) => nicheOut(lx, lz) < 1 || onHungLedge(lx, lz, 1) || HANGS.some((H) => { if (!H.carve) return false; const hg = H.near(lx, lz); return !!hg && Math.abs(hg.d) < H.half + 1.2; });
  /**
   * On the timber (the hanging stairs, the cliff patio's paving and its deck: their railings' circles keep people
   * on), at its height (`y`, the higher side's).
   */
  const onTimber = (lx: number, lz: number, y: number) => {
    const { u: nu, v: nv } = nicheFrame(lx, lz), P = FALLS_GARDEN.patio;
    if ((Math.abs(nu) < P.len / 2 + 0.15 && Math.abs(nv) < P.deep / 2 + 0.15) || onNicheDeck(lx, lz, 0.1)) return true;
    return HANGS.some((H) => { if (H === FRONT) return false; const hg = H.near(lx, lz); return !!hg && Math.abs(hg.d) < H.half + 0.3 && y > H.ramp(hg.a) - 1.5; });
  };
  for (let lx = -84; lx <= -6; lx += e) for (let lz = -24; lz <= 26; lz += e) {
    if (!onLookout(lx, lz)) continue;
    const y0 = gy(lx, lz);
    for (const [dx, dz] of [[e, 0], [0, e]]) {
      const y1 = gy(lx + dx, lz + dz), mx = lx + dx / 2, mz = lz + dz / 2, lo = Math.min(y0, y1), hi = Math.max(y0, y1);
      if (hi - lo < 1.2 || (lo > U.level + 3 && !byHang(mx, mz))) continue;
      { // (under a hanging stair: the rock's face keeps people off it below, never those up on its treads: the front stair,
        // and the cliff stair, where the hung patio's ledge face stood right across its treads from 12 m up to 23: no way up)
        let above: number | null = null;
        for (const H of HANGS) { const hg = H.near(mx, mz); if (hg && Math.abs(hg.d) < H.half + 0.25) above = Math.min(above ?? Infinity, H.ramp(hg.a)); }
        if (above !== null) { if (lo < above - 1.5) ctx.collisions.addCircle(...caveFallsAt(mx, mz), 0.5, false, false, [lo - 1, above - 1.2]); continue; }
      }
      if (onSteps(mx, mz, -0.2) || onTimber(mx, mz, hi)) continue;
      if (onHungDeck(mx, mz, 0.3)) { // (under the hung patio's deck, its ledge's face: only for those down on the cliff stair, never for those up on the ledge or deck)
        if (lo < HUNG.level - 3) ctx.collisions.addCircle(...caveFallsAt(mx, mz), 0.5, false, false, [lo - 1, HUNG.level - 2]);
        continue;
      }
      { // (the ledge's west end, where the hanging stair comes on: open only the stair's width; beside it the ledge's own railing)
        const { s: ms, t: mt } = toFrame(L, mx, mz), mu = ms - HUNG.s, mv = mt - HUNG.t;
        if (mu < HUNG.u0 + 0.8 && mu > HUNG.u0 - 1.6 && Math.abs(mv) < HANG2.half + 0.05) continue;
      }
      circle(mx, mz, 0.5);
    }
  }

  // ---- the stones (one mesh, each block its own shade), built in each one's frame
  const parts: THREE.BufferGeometry[] = [], col = new THREE.Color();
  const put = (g: THREE.BufferGeometry, F: Frame, shade = 1, base = 0x9a9285) => {
    g.applyMatrix4(new THREE.Matrix4().set(F.ux, 0, -F.uz, F.x0, 0, 1, 0, 0, F.uz, 0, F.ux, F.z0, 0, 0, 0, 1)); // ((s, y, t) to the falls' frame)
    const n = g.attributes.position.count, c = new Float32Array(n * 3);
    col.set(base).multiplyScalar(shade * (0.88 + rng() * 0.18)); // (the gorge's own stairs' stone, a shade lighter, each block its own)
    for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.deleteAttribute('uv'); // (untextured: all the pieces alike, to merge)
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  /** A block `w` along s, `h` high, `d` along t, at (s, y, t), turned `yaw` in its frame; `shear`: its top rising with t. */
  const block = (F: Frame, w: number, h: number, d: number, s: number, y: number, t: number, yaw = 0, shade = 1, shear = 0, base?: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (shear) g.applyMatrix4(new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, shear, 0, 0, 0, 1, 0, 0, 0, 0, 1));
    put(g.rotateY(yaw).translate(s, y, t), F, shade, base);
  };
  /** Within `m` m of the cliff stair's sides (its timber head comes up through the upper terrace's east end). */
  const byCliff = (lx: number, lz: number, m: number) => { const hg = CLIFF.near(lx, lz); return !!hg && Math.abs(hg.d) < CLIFF.half + m; };
  /**
   * A kerb along points (s, t) of a frame, at `level`, with circles to keep people inside it; gaps where steps come up
   * (the lookout's front stair; the cliff stair's head: the kerb stood across it, a wall at the top of the stair, world
   * -212.9, 19, 41.5).
   */
  const kerb = (F: Frame, pts: [number, number][], level: number) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [s0, t0] = pts[i], [s1, t1] = pts[i + 1], sm = (s0 + s1) / 2, tm = (t0 + t1) / 2;
      if (onSteps(...fromFrame(F, sm, tm), 0.5)) continue;
      const len = Math.hypot(s1 - s0, t1 - t0), h = 0.42 + rng() * 0.06;
      if (!byCliff(...fromFrame(F, sm, tm), 0.6)) block(F, len + 0.04, h + 0.3, 0.36, sm, level + h / 2 - 0.15, tm, -Math.atan2(t1 - t0, s1 - s0)); // (its length along the edge)
      for (let k = 0; k < 2; k++) { const [cx, cz] = fromFrame(F, s0 + ((s1 - s0) * (k + 0.5)) / 2, t0 + ((t1 - t0) * (k + 0.5)) / 2); if (!byCliff(cx, cz, 0.3)) circle(cx, cz, 0.32); }
    }
  };

  // the kerbs: round the lookout's top, and the upper terrace's (its west end, its front, its east end)
  kerb(L, rim(), L.level);
  const UL = UPPER_LEN; // (the upper terrace's kerb: points in the falls' own frame)
  kerb(falls, [...line([0.35, -0.6], [0.35, U.deep - 0.3]).slice(0, -1), ...line([0.35, U.deep - 0.3], [UL - 0.35, U.deep - 0.3]).slice(0, -1), ...line([UL - 0.35, U.deep - 0.3], [UL - 0.35, -0.6])].map(([s, t]) => upperPoint(s, t)), U.level);

  // the walks: slabs a metre or so long, two to a course, breaking joint, a shade lighter than the rest
  for (const { a, b, w, y } of WALKS) {
    const ex = b[0] - a[0], ez = b[1] - a[1], len = Math.hypot(ex, ez), yaw = -Math.atan2(ez, ex), n = Math.max(1, Math.round(len / 1.1)), d = len / n;
    for (const side of [-1, 1]) {
      const cuts = side < 0 ? Array.from({ length: n + 1 }, (_, i) => i * d) : [0, ...Array.from({ length: n }, (_, i) => (i + 0.5) * d), len];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const k0 = cuts[i], k1 = cuts[i + 1], c = (k0 + k1) / 2 / len;
        if (k1 - k0 < 0.15) continue;
        block(falls, k1 - k0 - 0.04, 0.1, w / 2 - 0.04, a[0] + ex * c - (ez / len) * side * (w / 4), y, a[1] + ez * c + (ex / len) * side * (w / 4), yaw, 1.14);
      }
    }
  }
  // the timber, all after the rest (so the stones' shades stay as they were): the hanging stairs, open treads of plank
  // on two stringers, on beams let into the rock (or, out over the air, beams across them), struts or braces back to
  // the rock under them, legs down where the slope is near; a timber railing on their open sides; and the decks, the
  // cliff patio's out before it and the hung patio's, planks on joists let into the rock, braced back to it below
  {
    const PLANK = 0x8a6a48, BEAM = 0x5e4129, RAIL = 0x9a5630, n = 0.07;
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    /** A timber from `a` to `b` (falls' frame, world y), `w` wide and `h` deep, its depth kept upright. */
    const beam = (a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, base: number) => {
      const f = b.clone().sub(a), len = f.length();
      if (len < 0.05) return;
      f.divideScalar(len);
      const side = new THREE.Vector3(0, 1, 0).cross(f);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      side.normalize();
      const up = f.clone().cross(side);
      const g = new THREE.BoxGeometry(w, h, len).applyMatrix4(new THREE.Matrix4().makeBasis(side, up, f)).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      put(g, falls, 1, base);
    };
    const under = (v: THREE.Vector3) => gy(v.x, v.z);
    /** Where a brace from `p`, back along (dx, dz) and down at 45°, meets the rock (null: not within `max` m along). */
    const meetRock = (p: THREE.Vector3, dx: number, dz: number, max: number) => {
      for (let k = 0.3; k <= max; k += 0.15) { const x = p.x + dx * k, z = p.z + dz * k, y = p.y - k; if (gy(x, z) >= y) return V(x, y, z); }
      return null;
    };
    const ring = (lx: number, lz: number, r: number, band?: readonly [number, number]) => ctx.collisions.addCircle(...caveFallsAt(lx, lz), r, false, false, band);
    /** A layer's floor (Ground.addSurface), over a box of the falls' frame. */
    const floor = (box: readonly number[], f: (lx: number, lz: number) => number | null, layer: boolean) => {
      const cs = [[box[0], box[2]], [box[1], box[2]], [box[0], box[3]], [box[1], box[3]]].map(([x, z]) => caveFallsAt(x, z));
      ctx.ground.addSurface(Math.min(...cs.map((c) => c[0])) - 2, Math.max(...cs.map((c) => c[0])) + 2, Math.min(...cs.map((c) => c[1])) - 2, Math.max(...cs.map((c) => c[1])) + 2, (x, z) => f(...caveFallsLocal(x, z)), false, layer);
    };
    /** A railing along points (each with its top, world y): posts at them, a top rail and a middle one between. */
    const railing = (pts: THREE.Vector3[]) => {
      pts.forEach((p, k) => {
        beam(V(p.x, p.y - 0.05, p.z), V(p.x, p.y + 1.02, p.z), 0.08, 0.08, RAIL);
        if (k) for (const h of [1, 0.5]) beam(V(pts[k - 1].x, pts[k - 1].y + h, pts[k - 1].z), V(p.x, p.y + h, p.z), 0.06, 0.07, RAIL);
      });
    };

    for (const H of HANGS) {
      const hw = H.half, band = (y: number) => (H.layer ? ([y - 1.5, y + 2.2] as const) : undefined);
      /** The point `d` m out from its centre line (plus: the left of its way up), `a` m along, at height `y`. */
      const at = (a: number, d: number, y: number) => { const p = H.at(a); return V(p.x - p.tz * d, y, p.z + p.tx * d); };
      const treads: number[] = []; // (the middles of its treads, along it)
      for (let j = 0; j < H.steps; j++) treads.push((j + 0.5) * H.tread);
      const flat = H.len - H.climb < 0.15 ? 0 : Math.ceil((H.len - H.climb) / 0.3);
      for (let j = 0; j < flat; j++) treads.push(H.climb + ((j + 0.5) * (H.len - H.climb)) / flat);
      treads.forEach((a, j) => {
        const p = H.at(a), deep = j < H.steps ? H.tread : (H.len - H.climb) / flat;
        block(falls, deep - 0.025, n, hw * 2, p.x, H.treadTop(a) - n / 2, p.z, Math.atan2(-p.tz, p.tx), 1, 0, PLANK);
      });
      // the stringers under its edges, a piece to every two treads
      for (const d of [-hw + 0.1, hw - 0.1]) for (let j = 0; j + 2 <= treads.length; j += 2) {
        const a0 = treads[j] - 0.12, a1 = treads[Math.min(treads.length - 1, j + 2)] - 0.12;
        beam(at(a0, d, H.treadTop(a0) - n - 0.09), at(a1, d, H.treadTop(a1) - n - 0.09), 0.1, 0.16, BEAM);
      }
      // the beams across (into the rock, where it's cut into the wall), and under each what holds it up
      for (let a = 0.5; a < H.len - 0.2; a += 1.3) {
        const top = H.treadTop(a) - n - 0.17;
        if (H.carve) {
          const gOut = under(at(a, hw + 0.1, 0)), gIn = under(at(a, -hw - 0.4, 0));
          beam(at(a, -hw - 0.7, top - 0.07), at(a, hw + 0.06, top - 0.07), 0.12, 0.14, BEAM);
          if (top - gOut < 0.4) continue; // (on the rock)
          if (gIn > top - 1.5) beam(at(a, hw - 0.05, top - 0.1), at(a, -hw - 0.45, top - 1.5), 0.1, 0.1, BEAM); // (a strut back to the wall)
          else if (top - under(at(a, 0, 0)) > 8.5) { // (too high over what's below for legs: a brace back down to the wall)
            const from = at(a, hw - 0.05, top - 0.1), dir = at(a, -1, 0).sub(at(a, 0, 0)).setY(0).normalize(), hit = meetRock(from, dir.x, dir.z, 9);
            if (hit) beam(from, hit, 0.12, 0.12, BEAM);
          } else for (const d of [-hw + 0.08, hw - 0.08]) { // (legs down to the slope)
            const g0 = under(at(a, d, 0));
            if (top - g0 > 0.4) beam(at(a, d, Math.max(g0 - 0.3, top - 9)), at(a, d, top), 0.12, 0.12, BEAM);
          }
          continue;
        }
        beam(at(a, -hw - 0.12, top - 0.07), at(a, hw + 0.12, top - 0.07), 0.12, 0.14, BEAM);
        const mid = at(a, 0, 0);
        if (top - under(mid) < 0.4) continue; // (on the rock)
        // a brace back to the rock on whichever side it stands higher; else legs, where nothing walks under them
        const side = under(at(a, -hw - 2, 0)) > under(at(a, hw + 2, 0)) ? -1 : 1, from = at(a, -side * (hw - 0.05), top - 0.1);
        const dir = at(a, side, 0).sub(at(a, 0, 0)).setY(0).normalize(), hit = meetRock(from, dir.x, dir.z, 9);
        if (hit) beam(from, hit, 0.12, 0.12, BEAM);
        else for (const d of [-hw + 0.08, hw - 0.08]) {
          const g0 = under(at(a, d, 0));
          if (top - g0 > 0.4 && top - g0 < 12) beam(at(a, d, g0 - 0.3), at(a, d, top), 0.12, 0.12, BEAM);
        }
      }
      // the railings: posts a metre or so apart; cut into the wall, on the wall's side only where the rock falls away
      // from it (and circles to keep people on, both sides; over the air, only at its own height)
      for (const side of [1, -1]) {
        const d = side * (hw - 0.05), posts = Math.round((H.len - 1.1) / 1.05), open = 0; // (railed all the way up both sides: no deck at its head to step off onto)
        let run: THREE.Vector3[] = [];
        for (let k = 0; k <= posts; k++) {
          const a = 1 + (k * (H.len - 1.1)) / posts, top = H.treadTop(a);
          if (a > H.len - 0.6 - open) continue;
          if (H.carve && side < 0 && top - under(at(a, side * (hw + 0.25), 0)) < 0.5) { railing(run), (run = []); continue; }
          run.push(at(a, d, top));
        }
        railing(run);
        for (let a = 1; a < H.len - 0.6 - open; a += 0.45) { // (a layer's on both sides all along: the ground's own circles don't hold those up on a layer)
          if (H.carve && !H.layer && side < 0 && H.treadTop(a) - under(at(a, side * (hw + 0.3), 0)) < 0.5) continue;
          const c = at(a, side * (hw + 0.12), 0);
          ring(c.x, c.z, 0.22, band(H.treadTop(a)));
        }
      }
      // to walk on: its treads (just under each one's front edge, as the stones' stairs)
      floor(H.box, (lx, lz) => { const hg = H.near(lx, lz); return hg && Math.abs(hg.d) < hw + 0.05 ? H.ramp(hg.a) + 0.02 : null; }, H.layer);
    }

    /**
     * A deck in frame `F` (its u along, v out), its top at `y`: planks along it from `u0` to `u1`, from `v0` to `v1`
     * out; joists out across it under them, every `step` m, from the rock behind (looked for up to `reach` m back) or
     * from `vIn`; braces back to the rock under its front edge (not where `clear` says no); railings round it (`rails`:
     * each a run of (u, v) points); a layer to walk on. `walk(u, v)`: on it.
     */
    const deck = (F: Frame, y: number, u0: number, u1: number, v0: number, v1: number, o: { step: number; vIn: number; reach: number; rails: { run: [number, number][]; lift?: number }[]; clear?: (lx: number, lz: number, y: number) => boolean; walk: (u: number, v: number) => boolean }) => {
      const P = (u: number, v: number, h: number) => { const [lx, lz] = fromFrame(F, u, v); return V(lx, h, lz); };
      const back = V(F.uz, 0, -F.ux); // (−v: toward the rock)
      for (let v = v0, row = 0; v < v1 - 0.05; v += 0.2, row++) { // (the planks, breaking joint)
        for (let u = u0 - (row % 3) * 1.2; u < u1; ) {
          const a = Math.max(u0, u), b = Math.min(u1, u + 3.6);
          if (b - a > 0.2) block(F, b - a - 0.02, n, Math.min(0.2, v1 - v) - 0.02, (a + b) / 2, y - n / 2, v + Math.min(0.2, v1 - v) / 2, 0, 1, 0, PLANK);
          u += 3.6;
        }
      }
      const joists = Math.max(2, Math.round((u1 - u0) / o.step));
      for (let k = 0; k <= joists; k++) {
        const u = lerp(u0 + 0.1, u1 - 0.1, k / joists), top = y - n - 0.11;
        let vb = o.vIn;
        for (let q = 0; q < o.reach; q += 0.2) if (under(P(u, v0 - q, 0)) > top - 0.1) { vb = v0 - q - 0.25; break; }
        beam(P(u, Math.min(vb, o.vIn), top), P(u, v1, top), 0.12, 0.2, BEAM);
        const from = P(u, v1 - 0.25, top - 0.12);
        if (top - under(P(u, v1 - 0.25, 0)) < 0.6) continue; // (on the rock)
        const hit = meetRock(from, back.x, back.z, 9);
        if (!hit) continue;
        let ok = true;
        for (let f = 0; f <= 1; f += 0.1) { const q = from.clone().lerp(hit, f); if (o.clear && !o.clear(q.x, q.z, q.y)) ok = false; }
        if (ok) beam(from, hit, 0.12, 0.12, BEAM);
      }
      block(F, u1 - u0, 0.22, 0.12, (u0 + u1) / 2, y - n - 0.11, v1 - 0.06, 0, 1, 0, BEAM); // (the rim along its front)
      for (const { run, lift = 0 } of o.rails) { // (`lift`: a run along a porch that stands that much over the deck: its railing stands on the porch)
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i + 1 < run.length; i++) {
          const [ua, va] = run[i], [ub, vb] = run[i + 1], m = Math.max(1, Math.round(Math.hypot(ub - ua, vb - va) / 1.1));
          for (let j = i ? 1 : 0; j <= m; j++) pts.push(P(lerp(ua, ub, j / m), lerp(va, vb, j / m), y + lift));
          for (let c = 0.2; c < Math.hypot(ub - ua, vb - va); c += 0.45) { const f = c / Math.hypot(ub - ua, vb - va), [lx, lz] = fromFrame(F, lerp(ua, ub, f), lerp(va, vb, f)); ring(lx, lz, 0.22, [y - 1, y + 3.4 + lift]); }
        }
        railing(pts);
      }
      const box = [[u0, v0], [u1, v0], [u0, v1], [u1, v1]].map(([u, v]) => fromFrame(F, u, v));
      floor([Math.min(...box.map((b) => b[0])), Math.max(...box.map((b) => b[0])), Math.min(...box.map((b) => b[1])), Math.max(...box.map((b) => b[1]))], (lx, lz) => {
        const { s: u, t: v } = toFrame(F, lx, lz);
        return o.walk(u, v) ? y : null;
      }, true);
    };
    { // the cliff patio's: from the patio's front out to the niche's front; in from its west end, the hanging stair
      const N = CLIFF_NICHE, NF: Frame = { x0: N.lx, z0: N.lz, ux: Math.cos(N.face), uz: -Math.sin(N.face) }, u0 = NICHE_DECK.u0, u1 = N.half, v0 = NICHE_DECK.v0, v1 = N.front;
      const P = FALLS_GARDEN.patio, hung = (lx: number, lz: number, y: number) => { // (no brace through the hung patio's roof under it)
        const { s, t } = toFrame(L, lx, lz), u = s - HUNG.s, v = t - HUNG.t, hd = P.deep / 2 + 0.9;
        return !(Math.abs(u) < P.len / 2 + 1 && Math.abs(v) < hd && y < HUNG.level + 0.24 + shedRoofTop(P.deep, clamp(v, -hd, hd)) + 0.5);
      };
      deck(NF, NICHE_TOP, u0, u1, v0 - 0.05, v1, {
        step: 1.2, vIn: v0 - 0.5, reach: 0, clear: hung,
        rails: [{ run: [[u0 + 0.06, 4.3], [u0 + 0.06, v1 - 0.06], [u1 - 0.06, v1 - 0.06], [u1 - 0.06, v0 + 0.05]] }], // (its west end open, where the hanging stair comes on)
        walk: (u, v) => u > u0 && u < u1 && v > v0 - 0.1 && v < v1,
      });
      // (asked for at world -222.3, 37, 38.6: between the hanging stair's railing, where it ends at its head, and the deck's
      // west railing there was an opening over the drop) a railing across it, from the stair's last post on, and its circles
      const H = HANG, posts = Math.round((H.len - 1.1) / 1.05), k = Math.floor(((H.len - 0.6 - 1) * posts) / (H.len - 1.1)), c = H.at(1 + (k * (H.len - 1.1)) / posts), d = H.half - 0.05;
      const [ex, ez] = [c.x - c.tz * d, c.z + c.tx * d], [sx, sz] = fromFrame(NF, u0 + 0.06, 4.3), gl = Math.hypot(sx - ex, sz - ez);
      const n2 = Math.max(1, Math.round(gl / 1.1)), pts: THREE.Vector3[] = [];
      for (let q = 0; q <= n2; q++) pts.push(V(lerp(ex, sx, q / n2), NICHE_TOP, lerp(ez, sz, q / n2)));
      railing(pts);
      for (let q = 0, m = Math.ceil(gl / 0.4); q <= m; q++) ring(lerp(ex, sx, q / m), lerp(ez, sz, q / m), 0.22, [NICHE_TOP - 1.5, NICHE_TOP + 2.2]);
      // (asked for at world -225.3, 37.6, 39.4: on the stair's other side, between its head and the patio's west end, the
      // rock cut away for the stair left a pit, and past it the drop, open from the deck's back edge and the patio's end) a
      // railing from the stair's other last post along the deck's back edge, then down the patio's west end to the niche's
      // back wall; beside the patio at its floor's height (0.6 m over the niche's), its posts run down to the rock
      /** Posts about 1.1 m apart from (ax, az) to (bx, bz), at height y. */
      const line = (ax: number, az: number, bx: number, bz: number, y: number) => { const m = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 1.1)), out: THREE.Vector3[] = []; for (let q = 0; q <= m; q++) out.push(V(lerp(ax, bx, q / m), y, lerp(az, bz, q / m))); return out; };
      const PF = CLIFF_NICHE.level + 0.6, uw = -P.len / 2 - 0.08, [kx, kz] = fromFrame(NF, uw, v0), [bx, bz] = fromFrame(NF, uw, -CLIFF_NICHE.back + 0.2);
      const deckRun = line(c.x + c.tz * d, c.z - c.tx * d, kx, kz, NICHE_TOP), sideRun = line(kx, kz, bx, bz, PF);
      railing(deckRun);
      railing(sideRun);
      for (const p of sideRun) beam(V(p.x, CLIFF_NICHE.level - 0.05, p.z), V(p.x, p.y, p.z), 0.08, 0.08, RAIL);
      for (const rl of [deckRun, sideRun]) for (let k = 1; k < rl.length; k++) {
        const a = rl[k - 1], b = rl[k], m = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4);
        for (let q = 0; q <= m; q++) ring(lerp(a.x, b.x, q / m), lerp(a.z, b.z, q / m), 0.22, [NICHE_TOP - 1.5, NICHE_TOP + 2.2]);
      }
    }
    { // the hung patio's: out from its ledge's face over the cliff stair, railed along its west end and front (its east end against the rock)
      const [hx, hz] = lookoutPoint(HUNG.s, HUNG.t), HF: Frame = { x0: hx, z0: hz, ux: L.ux, uz: L.uz }, u0 = HUNG.u0, u1 = HUNG.deckU1, v0 = HUNG.v1 - 0.05, v1 = HUNG.deck;
      deck(HF, HUNG.level, u0, u1, v0, v1, {
        step: 1.35, vIn: v0 - 0.3, reach: 2,
        rails: [{ run: [[u0 + 0.06, v0 + 0.05], [u0 + 0.06, v1 - 0.06], [u1, v1 - 0.06]] }],
        walk: (u, v) => u > u0 && u < u1 && v > v0 && v < v1,
      });
      // the ledge's own west end, either side of the hanging stair's mouth (asked for at world -219.1, 25, 38.8 and -219.6, 24.2,
      // 39.1: people stepped off beside the stair's top): a railing on to the deck's at its front, back to the rock behind; its circles
      const hy = HUNG.level, gap = HANG2.half + 0.08, ue = u0 + 0.06;
      for (const [va, vb] of [[gap, v0 + 0.05], [-gap, HUNG.v0 + 0.15]] as const) {
        const n2 = Math.max(1, Math.round(Math.abs(vb - va) / 1.1)), pts: THREE.Vector3[] = [];
        for (let q = 0; q <= n2; q++) { const [x, z] = fromFrame(HF, ue, lerp(va, vb, q / n2)); pts.push(V(x, hy, z)); }
        railing(pts);
        for (let q = 0; q <= Math.ceil(Math.abs(vb - va) / 0.4); q++) ring(...fromFrame(HF, ue, lerp(va, vb, q / Math.ceil(Math.abs(vb - va) / 0.4))), 0.24, [hy - 1.5, hy + 2.2]);
      }
      // (asked for at world -219.8, 24.8, 40.1: the hanging stair's outer railing stopped 0.6 m short of its head, the
      // ledge's own began a metre on, and between them the grass ran out to the drop) a railing across, from the stair's
      // last post on its outer side to the ledge railing's first, and its circles
      const H2 = HANG2, posts2 = Math.round((H2.len - 1.1) / 1.05), k2 = Math.floor(((H2.len - 0.6 - 1) * posts2) / (H2.len - 1.1)), c2 = H2.at(1 + (k2 * (H2.len - 1.1)) / posts2), d2 = H2.half - 0.05;
      const [ex2, ez2] = [c2.x - c2.tz * d2, c2.z + c2.tx * d2], [sx2, sz2] = fromFrame(HF, ue, gap), gl2 = Math.hypot(sx2 - ex2, sz2 - ez2);
      const n3 = Math.max(1, Math.round(gl2 / 1.1)), pts2: THREE.Vector3[] = [];
      for (let q = 0; q <= n3; q++) pts2.push(V(lerp(ex2, sx2, q / n3), hy, lerp(ez2, sz2, q / n3)));
      railing(pts2);
      for (let q = 0, m = Math.ceil(gl2 / 0.4); q <= m; q++) ring(lerp(ex2, sx2, q / m), lerp(ez2, sz2, q / m), 0.22, [hy - 1.5, hy + 2.2]);
    }

    // red paper lanterns (提灯) on the stairs' walls: on the rock beside the steps, every few metres where it stands high
    // enough, an iron bracket let into it, out over the steps, a lantern hung from its end; each lights its stretch after dark
    const IRON = 0x2b2622, globes: THREE.BufferGeometry[] = [];
    /** A lantern on the wall at (fx, fz) (the rock's face), its bracket reaching (dx, dz) out from it, over a tread at `y`. */
    /** A wall bracket as a string's anchor: its arm let into the rock at (fx, fz), out over the stair along (dx, dz), a rod up from its end to a ring (no lantern of its own: the strings carry them). */
    const bracketAnchor = (fx: number, fz: number, dx: number, dz: number, y: number) => {
      const yb = y + 2.45, w = V(fx - dx * 0.06, yb, fz - dz * 0.06), e = V(fx + dx * 0.55, yb, fz + dz * 0.55), top = y + HOOK - 0.05;
      beam(w, e, 0.045, 0.045, IRON);
      beam(V(w.x, yb - 0.32, w.z), V(fx + dx * 0.3, yb - 0.02, fz + dz * 0.3), 0.035, 0.035, IRON); // (its brace)
      beam(e, V(e.x, top, e.z), 0.03, 0.03, IRON);
      put(new THREE.TorusGeometry(0.05, 0.012, 5, 10).translate(e.x, top, e.z), falls, 1, IRON);
      return V(e.x, top, e.z);
    };
    /** A red paper lantern hung `drop` m under a cord's point (x, cordY, z). */
    const hungGlobe = (x: number, cordY: number, z: number, drop: number) => {
      const top = cordY - drop, cy = top - 0.2;
      beam(V(x, cordY, z), V(x, top, z), 0.015, 0.015, IRON);
      globes.push(new THREE.SphereGeometry(0.15, 10, 7).scale(1, 1.3, 1).translate(x, cy, z));
      block(falls, 0.17, 0.05, 0.17, x, cy + 0.2, z, 0, 1, 0, IRON);
      block(falls, 0.17, 0.05, 0.17, x, cy - 0.2, z, 0, 1, 0, IRON);
      return cy;
    };
    /** The point `d` m out from a hanging stair's centre line (plus: the left of its way up), `a` m along it. */
    const at3 = (H: typeof FRONT, a: number, d: number) => { const p = H.at(a); return { x: p.x - p.tz * d, z: p.z + p.tx * d }; };
    const HOOK = 3.1; // (a string's ends, over the tread under: lanterns under it stay over 2.2 m)
    type Node = { post: boolean; at: THREE.Vector3; tread: number };
    const tally: Record<string, { nodes: number; posts: number; segs: number; lanterns: number; brackets: number }> = {};
    /** An iron post (up from `base`, its arm `lean` in toward the stair) with a ring at its end for the string. */
    const anchorPost = (x: number, z: number, base: number, top: number, ix: number, iz: number) => {
      beam(V(x, base, z), V(x, top, z), 0.07, 0.07, IRON);
      const a = V(x + ix * 0.45, top, z + iz * 0.45);
      beam(V(x, top, z), a, 0.045, 0.045, IRON);
      beam(V(x + ix * 0.15, top - 0.35, z + iz * 0.15), V(x, top - 0.02, z), 0.03, 0.03, IRON); // (its brace)
      put(new THREE.TorusGeometry(0.05, 0.012, 5, 10).translate(a.x, top - 0.05, a.z), falls, 1, IRON);
      return V(a.x, top - 0.05, a.z);
    };
    /** Along a stair: its nodes in order (a wall bracket's lantern stays; elsewhere a post), a string between neighbours where one is a post, 3 lanterns on each. */
    const strings = (name: string, nodes: Node[]) => {
      const T = (tally[name] = { nodes: nodes.length, posts: nodes.filter((q) => q.post).length, segs: 0, lanterns: 0, brackets: nodes.filter((q) => !q.post).length });
      for (let i = 0; i + 1 < nodes.length; i++) {
        const A = nodes[i], B = nodes[i + 1];
        const len = A.at.distanceTo(B.at), sag = len * 0.05, pt = (f: number) => V(lerp(A.at.x, B.at.x, f), lerp(A.at.y, B.at.y, f) - 4 * sag * f * (1 - f), lerp(A.at.z, B.at.z, f));
        for (let k = 0; k < 10; k++) beam(pt(k / 10), pt((k + 1) / 10), 0.02, 0.02, IRON);
        for (const f of [0.25, 0.5, 0.75]) {
          const c = pt(f), h = c.y - lerp(A.tread, B.tread, f), cy = hungGlobe(c.x, c.y, c.z, clamp(h - 2.65, 0.06, 0.16));
          T.lanterns++;
          if (f === 0.5) { const [x, z] = caveFallsAt(c.x, c.z); addLamp({ x, y: cy, z, color: 0xff8a50, intensity: 4, range: 4, decay: 1.6 }); }
        }
        T.segs++;
      }
    };
    /** Along a stair: the face of the rock out from (px, pz) along (nx, nz) (between `d0` and `d1` m out), where it stands over `top`. */
    const face = (px: number, pz: number, nx: number, nz: number, d0: number, d1: number, top: number) => {
      for (let d = d0; d <= d1; d += 0.05) if (gy(px + nx * d, pz + nz * d) > top) return d;
      return null;
    };
    HANGS.forEach((H, hi) => { // the hanging stairs cut into the wall: their wall on their right, going up
      if (H === FRONT) return;
      const n = Math.max(1, Math.round((H.len - 0.6) / 3.5)), gap = (H.len - 0.6) / n, nodes: Node[] = [];
      for (let k = 0; k <= n; k++) {
        // (the first a way up the treads: a post at the very foot stood where people step on, narrowing the stair's mouth,
        // world (-223.4, 25.8) on the cliff stair, 2026-12-07)
        const a = k === 0 ? Math.min(1.6, gap * 0.5) : 0.3 + k * gap, p = H.at(a), y = H.treadTop(a), nx = p.tz, nz = -p.tx, d = face(p.x, p.z, nx, nz, H.half - 0.1, H.half + 2.2, y + 2.7);
        if (d !== null) nodes.push({ post: false, at: bracketAnchor(p.x + nx * d, p.z + nz * d, -nx, -nz, y), tread: y });
        else nodes.push({ post: true, at: anchorPost(p.x + nx * (H.half + 0.2), p.z + nz * (H.half + 0.2), y - 0.45, y + HOOK, -nx, -nz), tread: y });
      }
      strings(['HANG', 'HANG2', 'FRONT', 'CLIFF'][hi], nodes);
    });
    { // the lookout's front stair: an iron post on each side's railing line in turn, strings across it between them
      const H = FRONT, n = Math.max(1, Math.round((H.len - 0.6) / 3.5)), gap = (H.len - 0.6) / n, nodes: Node[] = [];
      for (let k = 0; k <= n; k++) {
        const a = 0.3 + k * gap, side = k % 2 ? 1 : -1, y = H.treadTop(a), p = H.at(a), c = at3(H, a, side * (H.half - 0.12));
        nodes.push({ post: true, at: anchorPost(c.x, c.z, y - 0.1, y + HOOK, side * p.tz, -side * p.tx), tread: y });
      }
      strings('front', nodes);
    }
    if (globes.length) {
      const m = new THREE.Mesh(mergeGeometries(globes), nightGlow.lanternBody); // (red paper, as the valley's red lanterns: glowing after dark)
      m.position.set(CAVE_FALLS.x, 0, CAVE_FALLS.z);
      m.rotation.y = CAVE_FALLS.yaw;
      m.name = 'falls-lookout-lanterns';
      ctx.scene.add(m);
    }
  }
  // ---- the camera's walls: flat and unseen, a little before the rock that stands over the terraces (the upper
  // terrace's back, the cliff patio's niche's back, the rock beside the cliff stair), leaning back as it does. Backed
  // against one, the camera stops on a flat face and slides along it; on the rock itself it stopped on every bump, and
  // wobbled in and out as you walked along. One-sided, facing out: from behind one (on the hanging stair, cut into the
  // rock) the camera passes through it.
  {
    const blank = new THREE.MeshBasicMaterial();
    /**
     * Along the foot of a face (points `pts`, falls' frame; the terrace on whichever side is lower), from 1 m over its
     * foot (`foot(i)`, world y, at each point) to `rise` m over it: just before its outermost rock at every height.
     */
    const camWall = (pts: [number, number][], foot: (i: number) => number, rise: number) => {
      const seg = pts.slice(0, -1).map((p, i) => { const q = pts[i + 1], ex = q[0] - p[0], ez = q[1] - p[1], l = Math.hypot(ex, ez); return { ux: ex / l, uz: ez / l, l }; });
      const m0 = seg[Math.floor(seg.length / 2)], p0 = pts[Math.floor(seg.length / 2)];
      const sgn = gy(p0[0] - m0.uz * 3, p0[1] + m0.ux * 3) < gy(p0[0] + m0.uz * 3, p0[1] - m0.ux * 3) ? 1 : -1; // (out: toward the lower side)
      const nrm = pts.map((_, i) => { const a = seg[Math.max(0, i - 1)], b = seg[Math.min(seg.length - 1, i)], x = -(a.uz + b.uz), z = a.ux + b.ux, l = Math.hypot(x, z); return [(sgn * x) / l, (sgn * z) / l]; });
      const found: { i: number; h: number; e: number }[] = []; // (how far out the rock stands, `h` m over the foot, along each piece)
      seg.forEach((g, i) => {
        for (let d = 0.2; d < g.l; d += 0.5) {
          const f = d / g.l, px = lerp(pts[i][0], pts[i + 1][0], f), pz = lerp(pts[i][1], pts[i + 1][1], f), nx = lerp(nrm[i][0], nrm[i + 1][0], f), nz = lerp(nrm[i][1], nrm[i + 1][1], f), y0 = lerp(foot(i), foot(i + 1), f);
          for (let h = 1.8; h <= rise; h += 0.8) for (let e = 4; e > -14; e -= 0.1) if (gy(px + nx * e, pz + nz * e) >= y0 + h) { found.push({ i, h, e }); break; } // (from over people's heads: the scree at a face's foot doesn't push it out)
        }
      });
      if (found.length < 4) return;
      const mh = found.reduce((a, q) => a + q.h, 0) / found.length, me = found.reduce((a, q) => a + q.e, 0) / found.length;
      const k = clamp(-found.reduce((a, q) => a + (q.h - mh) * (q.e - me), 0) / found.reduce((a, q) => a + (q.h - mh) ** 2, 0), 0, 1.5); // (its lean: back so far a metre up)
      const e0 = seg.map((_, i) => Math.max(-14, ...found.filter((q) => q.i === i).map((q) => q.e + k * q.h)) + 0.25);
      const ev = pts.map((_, i) => Math.max(e0[Math.max(0, i - 1)], e0[Math.min(seg.length - 1, i)])); // (shared at the joins: no step between pieces)
      const at = (i: number, h: number) => { const e = ev[i] - k * h; return new THREE.Vector3(pts[i][0] + nrm[i][0] * e, foot(i) + h, pts[i][1] + nrm[i][1] * e); };
      const pos: number[] = [], n = new THREE.Vector3();
      for (let i = 0; i + 1 < pts.length; i++) {
        const A = at(i, 1), B = at(i + 1, 1), C = at(i + 1, rise), D = at(i, rise);
        n.copy(B).sub(A).cross(C.clone().sub(A));
        const quad = n.x * nrm[i][0] + n.z * nrm[i][1] > 0 ? [A, B, C, A, C, D] : [A, C, B, A, D, C]; // (its face out)
        for (const v of quad) { const [x, z] = caveFallsAt(v.x, v.z); pos.push(x, v.y, z); }
      }
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeBoundingSphere();
      const wall = new THREE.Mesh(g, blank);
      wall.visible = false;
      wall.userData.dynamic = true; // (never merged, never drawn: only the camera's ray meets it)
      wall.name = 'falls-lookout-camera-wall';
      ctx.scene.add(wall);
      wall.updateMatrixWorld();
      ctx.cameraBlockers.push(wall);
    };
    camWall(U.back.map(([x, z]) => [x, z] as [number, number]), () => U.level, 14);
    { const N = CLIFF_NICHE, NF: Frame = { x0: N.lx, z0: N.lz, ux: Math.cos(N.face), uz: -Math.sin(N.face) }; camWall([-N.half, 0, N.half].map((u) => fromFrame(NF, u, -N.back)), () => N.level, 10); }
    { const [hx, hz] = lookoutPoint(HUNG.s, HUNG.t), HF: Frame = { x0: hx, z0: hz, ux: L.ux, uz: L.uz }; camWall([HUNG.u0, 0, HUNG.u1].map((u) => fromFrame(HF, u, HUNG.v0)), () => HUNG.level, 11); } // (the hung patio's ledge's back, up to under the niche's deck)
  }
  const mesh = new THREE.Mesh(chipKeeps(mergeGeometries(parts)), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })); // (the camera bumps into its own walls above, not this: a phone lets its page copy go once drawn, core/phoneMemory.ts)
  mesh.position.set(CAVE_FALLS.x, 0, CAVE_FALLS.z);
  mesh.rotation.y = CAVE_FALLS.yaw;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'falls-lookout';
  ctx.scene.add(mesh);
}
