import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAVE_FALLS, FALLS_GARDEN, caveFallsAt } from '../config/layout';
import type { WorldContext } from '../core/context';
import { clamp, lerp, mulberry32, smoothstep } from '../core/math';

/**
 * 觀瀑台, the lookouts under the gorge's west wall (left, facing the falls from the valley), in the falls' own frame
 * (x across, z toward the valley):
 *
 *  - the lookout: a level terrace along the cliff's foot, from the slope's shoulder to the pool's edge, `deep` m out
 *    from the cliff at `level`; a flight of stone steps up its front from the gorge's floor; a low kerb round its edge;
 *  - the upper terrace (UPPER): higher up the hill to the west, jutting `deep` m out from it, and on along the hill's
 *    wall (south, in the world), its back following the wall; kerbed round;
 *  - the cliff stair (CLIFF_STAIR) between them: from the lookout's back by the fall, cut into the wall and built up
 *    against it, climbing west to the upper terrace's east end, walled on its open side.
 *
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
export const CLIFF_STAIR = { t: -2.6, half: 1.1, s0: 14.5, s1: -2.6, steps: 48 } as const;
/** The pool's middle (caveFalls.ts POOL), and how far from it the lookout's top keeps (its right end rounds off). */
const POOL_MID = [-0.8, -6.5], POOL_CLEAR = 11.8;

/** Metres along a frame's line (`s`) and out from it (`t`). */
const toFrame = (F: Frame, lx: number, lz: number) => { const dx = lx - F.x0, dz = lz - F.z0; return { s: dx * F.ux + dz * F.uz, t: -dx * F.uz + dz * F.ux }; };
/** A point of a frame (`s` along, `t` out) in the falls' frame. */
const fromFrame = (F: Frame, s: number, t: number): [number, number] => [F.x0 + s * F.ux - t * F.uz, F.z0 + s * F.uz + t * F.ux];
/** A point of the lookout's frame in the falls' frame. */
export const lookoutPoint = (s: number, t: number) => fromFrame(LOOKOUT, s, t);
const poolDist = (lx: number, lz: number) => Math.hypot(lx - POOL_MID[0], lz - POOL_MID[1]);

/**
 * The garden's patio (its gallery of mats under a roof: fallsGarden.ts builds them), copied onto the lookouts, facing
 * the park: on the lookout before the cliff stair's wall (where it was asked for, world (−216, 32), a little out from
 * the wall), and on the upper terrace, west of the cliff stair's head. Their middles and the way they face.
 */
export const LOOKOUT_PATIOS = [
  { id: 'lookout-patio', ...((([lx, lz]) => ({ lx, lz }))(lookoutPoint(6.7, 3.4))), face: Math.atan2(-LOOKOUT.uz, LOOKOUT.ux) },
  { id: 'upper-patio', lx: -42.6, lz: 1.2, face: Math.atan2(-1.5, 15.5) },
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
  { a: lookoutPoint(13.1, 3.4), b: lookoutPoint(14.8, 3.4), w: 1.6, y: LOOKOUT.level }, // (from its end, round to the cliff stair's foot)
  { a: lookoutPoint(15.6, 4.2), b: lookoutPoint(15.6, -1.5), w: 1.6, y: LOOKOUT.level },
  { a: lookoutPoint(16.4, -2.6), b: lookoutPoint(14.55, -2.6), w: 2.2, y: LOOKOUT.level },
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

/** The cliff stair's ramp (world y) `s` m along the lookout: just under each tread's upper edge, so under all of it. */
function cliffRamp(s: number) {
  const C = CLIFF_STAIR, rise = (UPPER.level - LOOKOUT.level) / C.steps, tread = (C.s0 - C.s1) / C.steps;
  return clamp(LOOKOUT.level + ((C.s0 - s) / tread) * rise - 0.03, LOOKOUT.level, UPPER.level);
}
/** How much of the way along the cliff stair's span `s` is (1 over it, easing off past its ends). */
const cliffSpan = (s: number) => smoothstep(CLIFF_STAIR.s1 - 2, CLIFF_STAIR.s1, s) * (1 - smoothstep(CLIFF_STAIR.s0 + 2.4, CLIFF_STAIR.s0 + 4, s));

/**
 * The ground (`h`, world y) as the lookouts shape it: each level over its top, its faces dropping steeply, the
 * hill standing behind (only the scree at its foot is levelled); the steps' ramps.
 */
export function lookoutGround(lx: number, lz: number, h: number) {
  const L = LOOKOUT, S = L.stair, C = CLIFF_STAIR, U = UPPER;
  let y = h;
  const { s, t } = toFrame(L, lx, lz);
  if (s > -4 && s < L.len + 2 && t > -6 && t < L.deep + S.run + 1.5) {
    // the lookout: behind its back line the cliff stands (where the stair climbs along it, behind the stair)
    const edge = lerp(0.5, C.t + C.half, cliffSpan(s));
    const keep = smoothstep(8.3, 10, h) * (1 - smoothstep(edge - 2, edge, t));
    const w = smoothstep(-4, 0, s) * (1 - smoothstep(L.len, L.len + 2, s)) * smoothstep(-4, -2.5, t) * (1 - smoothstep(L.deep, L.deep + 2, t)) * smoothstep(POOL_CLEAR - 2, POOL_CLEAR, poolDist(lx, lz));
    y = lerp(y, lerp(L.level, y, keep), w);
    const a = t - L.deep, c = Math.abs(s - S.s);
    if (a > -1 && c < S.half + 1.2) { // (its steps' ramp, just under each tread's back edge (so under all of it), out under their side walls)
      const rise = (L.level - S.foot) / S.steps, tread = S.run / S.steps;
      const ramp = Math.min(L.level, S.foot + (S.steps - a / tread) * rise - 0.03);
      y = Math.max(y, lerp(y, ramp, 1 - smoothstep(S.half + 0.45, S.half + 0.8, c)));
    }
  }
  const u = lx > -71 && lx < -26 && lz > -11 && lz < 14 ? upperFrame(lx, lz) : null;
  if (u && u.s > -2.5 && u.s < UPPER_LEN + 2.5 && u.t > -4 && u.t < U.deep + 2.5) { // the upper terrace
    const keep = smoothstep(U.level + 0.3, U.level + 2, y) * (1 - smoothstep(-1.5, 0.5, u.t));
    const w = smoothstep(-2.5, 0, u.s) * (1 - smoothstep(UPPER_LEN, UPPER_LEN + 2.5, u.s)) * smoothstep(-4, -2.5, u.t) * (1 - smoothstep(U.deep, U.deep + 2.5, u.t));
    y = lerp(y, lerp(U.level, y, keep), w);
  }
  const across = t - C.t;
  if (s > C.s1 - 3 && s < C.s0 + 3.5 && across > -C.half - 3 && across < 4) { // the cliff stair, and the way in at its foot
    const ramp = cliffRamp(s), behind = across < 0;
    // (behind: built up, a bank; cut in, a sheer wall. In front, dropping inside its wall's thickness, so none shows through)
    const [near, reach] = behind ? [C.half + 0.35, C.half + (y < ramp ? 3 : 0.8)] : [C.half + 0.05, C.half + 0.3];
    let w = (1 - smoothstep(near, reach, Math.abs(across))) * smoothstep(C.s1 - 2.5, C.s1 - 0.5, s) * (1 - smoothstep(C.s0 + 2.4, C.s0 + 2.9, s));
    // (at its foot, a way cut through to the lookout's top)
    const foot = smoothstep(C.s0 - 0.6, C.s0 - 0.2, s) * (1 - smoothstep(C.s0 + 2.4, C.s0 + 2.9, s)) * (1 - smoothstep(C.half + 0.35, C.half + 0.8, -across)) * (1 - smoothstep(2.6, 3.6, across));
    w = Math.max(w, foot);
    y = lerp(y, ramp, w);
  }
  return y;
}

/** On any of their ground (tops, faces, steps), give or take `margin` m: plants keep off. */
export function onLookout(lx: number, lz: number, margin = 0) {
  const L = LOOKOUT, S = L.stair, C = CLIFF_STAIR, U = UPPER, { s, t } = toFrame(L, lx, lz);
  if (t > L.deep && Math.abs(s - S.s) < S.half + 1.2 + margin && t < L.deep + S.run + 0.5 + margin) return true;
  if (s > -3 - margin && s < L.len + 2 + margin && t > -2 - margin && t < L.deep + 2 + margin && poolDist(lx, lz) > POOL_CLEAR - 2 - margin) return true;
  if (s > C.s1 - 2.5 - margin && s < C.s0 + 2.9 + margin && t - C.t > -C.half - 3 - margin && t - C.t < C.half + 1 + margin) return true;
  if (lx < -72 - margin || lx > -25 + margin || lz < -12 - margin || lz > 15 + margin) return false;
  const u = upperFrame(lx, lz);
  return u.s > -2.5 - margin && u.s < UPPER_LEN + 2.5 + margin && u.t > -2 - margin && u.t < U.deep + 2.5 + margin;
}
/** On one of their level tops, inside the kerb (where grass may grow). */
export function onLookoutTop(lx: number, lz: number) {
  const L = LOOKOUT, U = UPPER, { s, t } = toFrame(L, lx, lz), u = upperFrame(lx, lz);
  if (paved(lx, lz, 0.3)) return false; // (not under the patios, nor on the walks)
  if (u.s > 0.5 && u.s < UPPER_LEN - 0.5 && u.t > -1 && u.t < U.deep - 0.6) return true;
  return s > -3 && s < L.len + 2 && t > -1.2 && t < L.deep - 0.6 && poolDist(lx, lz) > POOL_CLEAR + 0.6 && !(s > CLIFF_STAIR.s1 - 1 && s < CLIFF_STAIR.s0 + 3 && t < CLIFF_STAIR.t + CLIFF_STAIR.half + 0.8);
}
/** On (or by, `margin`) one of the flights of steps. */
function onSteps(lx: number, lz: number, margin: number) {
  const L = LOOKOUT, S = L.stair, C = CLIFF_STAIR, { s, t } = toFrame(L, lx, lz);
  return (t > L.deep - 0.6 && Math.abs(s - S.s) < S.half + margin && t < L.deep + S.run + 0.6) || (s > C.s1 - 1.5 && s < C.s0 + 1.2 && Math.abs(t - C.t) < C.half + margin);
}

/** Inside the cliff stair's retaining wall (its parapet keeps people in: circles of its own). */
function inCliffWall(lx: number, lz: number) {
  const C = CLIFF_STAIR, { s, t } = toFrame(LOOKOUT, lx, lz);
  return s > C.s1 - 0.5 && s < C.s0 + 0.5 && t - C.t > C.half - 0.2 && t - C.t < C.half + 1.4;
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
  const L = LOOKOUT, S = L.stair, C = CLIFF_STAIR, U = UPPER, rng = mulberry32(4471);
  const gy = (lx: number, lz: number) => ctx.ground.heightAt(...caveFallsAt(lx, lz));
  const circle = (lx: number, lz: number, r: number) => ctx.collisions.addCircle(...caveFallsAt(lx, lz), r);

  // ---- the circles: the gorge's own, but where the lookouts reshaped the ground; there, from the ground as it is
  for (const [lx, lz, r] of gorgeCircles) if (r > 1 || !onLookout(lx, lz)) circle(lx, lz, r);
  const e = 0.8;
  for (let lx = -72; lx <= -6; lx += e) for (let lz = -14; lz <= 22; lz += e) {
    if (!onLookout(lx, lz)) continue;
    const y0 = gy(lx, lz);
    for (const [dx, dz] of [[e, 0], [0, e]]) {
      const y1 = gy(lx + dx, lz + dz), mx = lx + dx / 2, mz = lz + dz / 2;
      if (Math.abs(y1 - y0) < 1.2 || Math.min(y0, y1) > U.level + 3 || onSteps(mx, mz, -0.2) || inCliffWall(mx, mz)) continue;
      circle(mx, mz, 0.5);
    }
  }

  // ---- the stones (one mesh, each block its own shade), built in each one's frame
  const parts: THREE.BufferGeometry[] = [], col = new THREE.Color();
  const put = (g: THREE.BufferGeometry, F: Frame, shade = 1) => {
    g.applyMatrix4(new THREE.Matrix4().set(F.ux, 0, -F.uz, F.x0, 0, 1, 0, 0, F.uz, 0, F.ux, F.z0, 0, 0, 0, 1)); // ((s, y, t) to the falls' frame)
    const n = g.attributes.position.count, c = new Float32Array(n * 3);
    col.set(0x9a9285).multiplyScalar(shade * (0.88 + rng() * 0.18)); // (the gorge's own stairs' stone, a shade lighter, each block its own)
    for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.deleteAttribute('uv'); // (untextured: all the pieces alike, to merge)
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  /** A block `w` along s, `h` high, `d` along t, at (s, y, t), turned `yaw` in its frame; `shear`: its top rising with t. */
  const block = (F: Frame, w: number, h: number, d: number, s: number, y: number, t: number, yaw = 0, shade = 1, shear = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (shear) g.applyMatrix4(new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, shear, 0, 0, 0, 1, 0, 0, 0, 0, 1));
    put(g.rotateY(yaw).translate(s, y, t), F, shade);
  };
  /** A kerb along points (s, t) of a frame, at `level`, with circles to keep people inside it; gaps where steps come up. */
  const kerb = (F: Frame, pts: [number, number][], level: number) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [s0, t0] = pts[i], [s1, t1] = pts[i + 1], sm = (s0 + s1) / 2, tm = (t0 + t1) / 2;
      if (onSteps(...fromFrame(F, sm, tm), 0.5)) continue;
      const len = Math.hypot(s1 - s0, t1 - t0), h = 0.42 + rng() * 0.06;
      block(F, len + 0.04, h + 0.3, 0.36, sm, level + h / 2 - 0.15, tm, -Math.atan2(t1 - t0, s1 - s0)); // (its length along the edge)
      for (let k = 0; k < 2; k++) circle(...fromFrame(F, s0 + ((s1 - s0) * (k + 0.5)) / 2, t0 + ((t1 - t0) * (k + 0.5)) / 2), 0.32);
    }
  };

  // the steps up the lookout's front: the top one level with it, the bottom one a riser off the floor
  {
    const rise = (L.level - S.foot) / S.steps, tread = S.run / S.steps;
    for (let j = 0; j < S.steps; j++) {
      const top = S.foot + (S.steps - j) * rise, deep = rise + 0.4;
      block(L, S.half * 2, deep, tread + 0.03, S.s, top - deep / 2, L.deep + (j + 0.5) * tread);
    }
    // their side walls: a sloping coping a little above the steps, down from the kerb to the floor
    const slope = (L.level - S.foot) / S.run, wallH = 4; // (deep enough to stand on the floor beside its lower half)
    for (const side of [-1, 1]) {
      const s = S.s + side * (S.half + 0.22), mid = L.deep + S.run / 2;
      block(L, 0.44, wallH, S.run + 0.2, s, (L.level + S.foot) / 2 + 0.38 - wallH / 2, mid, 0, 0.92, -slope);
      block(L, 0.52, 0.12, S.run + 0.2, s, (L.level + S.foot) / 2 + 0.44, mid, 0, 1.05, -slope); // (its coping)
      block(L, 0.6, 0.62, 0.6, s, S.foot + 0.25, L.deep + S.run + 0.1, 0, 0.95); // (a newel at the foot)
    }
  }
  // the cliff stair: its steps (the bottom one a riser off the lookout, the top one level with the upper terrace)
  {
    const rise = (U.level - L.level) / C.steps, tread = (C.s0 - C.s1) / C.steps;
    for (let j = 0; j < C.steps; j++) {
      const top = L.level + (j + 1) * rise, deep = rise + 0.4;
      block(L, tread + 0.03, deep, C.half * 2, C.s0 - (j + 0.5) * tread, top - deep / 2, C.t);
    }
    // on its open side: a retaining wall from the lookout's top up to the steps (thick enough to hold the ground's edge
    // inside it), and on it a parapet a little above the steps, with its coping
    /** A slab from s `a` to `b`, t `t0` to `t1`, from `bottom(s)` up to `top(s)` (straight between its ends). */
    const slab = (a: number, b: number, t0: number, t1: number, bottom: (s: number) => number, top: (s: number) => number, shade: number) => {
      const g = new THREE.BoxGeometry(b - a, 1, t1 - t0), p = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) { const s = p.getX(i) + (a + b) / 2; p.setXYZ(i, s, p.getY(i) > 0 ? top(s) : bottom(s), p.getZ(i) + (t0 + t1) / 2); }
      g.computeVertexNormals();
      put(g, L, shade);
    };
    const a = C.s1, b = C.s0 + 0.3, inner = C.t + C.half, ramp = (s: number) => cliffRamp(Math.max(C.s1, Math.min(C.s0, s)));
    const base = () => L.level - 0.4;
    slab(a, b, inner, inner + 1.25, base, (s) => ramp(s) - 0.02, 0.62); // (dark: the mortar between the stones facing it)
    { // its face: coursed stones, each its own shade, the courses breaking joint, cut off under the steps' line
      const pos: number[] = [], cols: number[] = [], t = inner + 1.27, top = (s: number) => ramp(s) - 0.04, gap = 0.035;
      let row = 0;
      for (let y0 = L.level - 0.3; y0 < U.level; y0 += 0.5, row++) {
        for (let x0 = a - (row % 2 ? 0.55 : 0); x0 < b; ) {
          const w = 0.8 + rng() * 0.6, x1 = Math.min(b, x0 + w), s0 = Math.max(a, x0), y1 = y0 + 0.5, shade = 0.8 + rng() * 0.3;
          x0 = x1;
          if (y0 >= Math.max(top(s0), top(x1))) continue;
          const yb = y0 + gap, ya = Math.max(yb, Math.min(y1 - gap, top(s0 + gap))), yc = Math.max(yb, Math.min(y1 - gap, top(x1 - gap)));
          const xa = s0 + gap, xc = x1 - gap;
          pos.push(xa, yb, t, xc, yb, t, xc, yc, t, xa, yb, t, xc, yc, t, xa, ya, t);
          col.set(0x9a9285).multiplyScalar(shade);
          for (let k = 0; k < 6; k++) cols.push(col.r, col.g, col.b);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      g.applyMatrix4(new THREE.Matrix4().set(L.ux, 0, -L.uz, L.x0, 0, 1, 0, 0, L.uz, 0, L.ux, L.z0, 0, 0, 0, 1));
      g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      parts.push(g);
    }
    slab(a, b, inner + 0.02, inner + 0.44, base, (s) => ramp(s) + 0.5, 0.95);
    slab(a - 0.05, b + 0.05, inner - 0.04, inner + 0.5, (s) => ramp(s) + 0.48, (s) => ramp(s) + 0.6, 1.06); // (the coping)
    slab(a, b + 0.05, inner + 0.85, inner + 1.34, (s) => ramp(s) - 0.16, (s) => ramp(s) + 0.02, 1.02); // (and along the wall's outer edge, over the top course)
    for (let s = C.s1; s <= C.s0; s += 0.5) circle(...lookoutPoint(s, inner + 0.23), 0.3);
  }
  // the kerbs: round the lookout's top, and the upper terrace's (its west end, its front, its east end)
  kerb(L, rim(), L.level);
  const UL = UPPER_LEN, falls: Frame = { x0: 0, z0: 0, ux: 1, uz: 0 }; // (the upper terrace's kerb: points in the falls' own frame)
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
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  mesh.position.set(CAVE_FALLS.x, 0, CAVE_FALLS.z);
  mesh.rotation.y = CAVE_FALLS.yaw;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'falls-lookout';
  ctx.scene.add(mesh);
}
