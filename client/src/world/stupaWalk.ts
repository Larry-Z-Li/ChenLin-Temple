import { BASIN, PLAY_RADIUS, STUPA_RIDGE, WATERFALL, caveFallsLocal } from '../config/layout';
import { inFallsPatch, occupied } from './caveFalls';
import { lerp, mulberry32, range, smoothstep } from '../core/math';
import { ridgePlan, type RidgeStupa } from './ridgeWalk';
import { nearestRiver, riverHalfWidth } from './stream';
import { coarseHeightAt, riverLevelAt, terrainHeight } from './terrain';

/**
 * 一百零八塔's walk: the way round the mountains past the hundred and eight chörtens, walked on.
 *
 * The chörtens: the ridge walk's fifteen (ridgeWalk.ts, the start screen's) and the rest in two rings round the valley,
 * each on a knoll (stupas.ts draws them; their places are planned here, with the walk). The walk: from each to the next
 * along both rings, from the inner ring's ends on to the ridge walk's and up to the outer ring, the ridge walk itself,
 * and two ways up from the valley's edge where the mountainside is gentlest.
 *
 * Each stretch is found across the hill, not straight up it: a search over the ground in 3 m squares for the shortest
 * way that climbs no steeper than AIM (a slope steeper than that costs as if it were many times as long, so where the
 * hill is steep the way zigzags across it), off the chörtens' platforms and the waterfall's gorge, over a stream on a
 * slab. Smoothed, it's laid as a tread two metres wide, level across, on the ground or a hand above it (never under the
 * ground as drawn: terrain.ts coarseHeightAt), and its rise smoothed along it and kept under STEEP by raising it where
 * the ground dips: a low stone wall shows under its edge where it stands proud of the hill (stupas.ts). The hill
 * itself isn't cut. And the chörtens were placed with the walk in mind: a knoll much higher or lower than the last one's
 * counts against it (a climb the way would have to zigzag far for), so they keep to a walkable string.
 *
 * Off the valley's floor (PLAY_RADIUS), a walker stays on the tread (localPlayer.ts stayOnWalk); the ground there is the
 * tread's (stupas.ts adds it to the ground); trees, rocks and flowers keep off it (zones.ts builtSince).
 */

/** The chörten's size, metres per design unit (stupas.ts: modelled in design units, scaled to STUPA_H metres tall). */
export const STUPA_H = 9.9, STUPA_TOP = 12.3, STUPA_NORM = STUPA_H / STUPA_TOP;
/** Half the walk's tread, m (two metres wide). */
export const WALK_HALF = 1.0;
/** The steepest the tread rises (rise over run), and what the search aims to keep under. */
const STEEP = 0.34, AIM = 0.26;
/**
 * How much a chörten's height off the last one's (beyond what a walk between them climbs at AIM) counts against its
 * place. (2: at 0.7, the walk had 627 m of wall over 3 m high; at 2, 474, and 300 m less walk.)
 */
const CLIMB_W = 2;
/** Room round a way's ends for the search: a share of its length, and metres for each metre it climbs (to zigzag in). */
const BOX = { share: 0.45, perClimb: 2, max: 60 };
/** The tread's height smoothed along it: a moving average over ±k points, `passes` times (±6 m: an even climb). */
const SMOOTH = { k: 4, passes: 3 };
/** The tread's points, this far apart along it, m. */
const STEP = 1.5;

const RING = { total: 108, inner: [318, 372], outer: [412, 466], gap: 32, ownGap: 28, seed: 1080 };

export interface MountainStupa {
  x: number; z: number; y: number; yaw: number; s: number;
  /** Above the ridge walk, in the west: built in full on a phone too. */
  west: boolean;
  /** `lo`: the lowest ground under its platform; `half`: the platform's half width; `raised`: it stands on one. */
  lo: number; half: number; raised: boolean;
  /** Where the walk passes it: `out` m in front of its middle (behind it, if less than nothing), from `side` m to its left to as far to its right. */
  out: number; side: number;
}

/** A point of the tread: where, its height, and the way across it (a unit vector). */
/** A point of the tread: where, its middle's height, its way across (n), and its tilt across (`t`: its rise a metre toward n). */
export interface WalkPoint { x: number; z: number; y: number; nx: number; nz: number; t: number }
export interface WalkChain {
  pts: WalkPoint[];
  /** Lamps on posts along it (the ridge walk has its own lights: lanterns.ts). */
  lamps: boolean;
  closed: boolean;
}

export interface StupaWalkPlan {
  stupas: MountainStupa[];
  inner: MountainStupa[];
  outer: MountainStupa[];
  /** Each to the next along its own ring (the outer closed), and the inner ring's ends to the ridge walk's chörtens: the flags' lines. */
  strings: [{ x: number; z: number; y: number; s: number }, { x: number; z: number; y: number; s: number }][];
  chains: WalkChain[];
}

/** A ridge walk chörten where it stands: on its level terrace, on the highest ground under it (the stone foundation covers any edge). */
export function ridgeStupaY(p: RidgeStupa) {
  let y = terrainHeight(p.x, p.z);
  for (let k = 0; k < 12; k++) y = Math.max(y, terrainHeight(p.x + Math.cos(k * 0.5236) * 3.1 * p.s, p.z + Math.sin(k * 0.5236) * 3.1 * p.s));
  return y + 0.05;
}

let plan: StupaWalkPlan | null = null;

export function stupaWalkPlan(): StupaWalkPlan {
  if (plan) return plan;
  const stupas = placeStupas();
  const chains = planWalk(stupas);
  plan = { ...stupas, chains };
  index(chains);
  return plan;
}

// ---------------------------------------------------------------------------------------------
// The chörtens

type Spots = Omit<StupaWalkPlan, 'chains'>;

function placeStupas(): Spots {
  const rng = mulberry32(RING.seed), own = ridgePlan().stupas, count = RING.total - own.length;
  const clear = (x: number, z: number) => {
    if (Math.hypot(x - WATERFALL.x, z - WATERFALL.z) < 40 || nearestRiver(x, z).d < 18) return false;
    const [lx, lz] = caveFallsLocal(x, z);
    return !(Math.hypot(lx, lz + 20) < 60 && occupied(lx, lz, 8));
  };
  const spots: MountainStupa[] = [];
  /** Room for one here: a good gap from every other, and from the ridge walk's own. */
  const room = (x: number, z: number) => spots.every((o) => Math.hypot(o.x - x, o.z - z) >= RING.gap) && own.every((o) => Math.hypot(o.x - x, o.z - z) >= RING.ownGap);
  /** How far the ground falls across a platform's width here, m. */
  const relief = (x: number, z: number) => {
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 8; k++) { const h = terrainHeight(x + Math.cos(k * 0.785) * 5.5, z + Math.sin(k * 0.785) * 5.5); (lo = Math.min(lo, h)), (hi = Math.max(hi, h)); }
    return hi - lo;
  };
  // The inner ring runs from the ridge walk's last chörten round the south, east and north to its first (the walk's own
  // are that ring's west): from where its fifteen end, not where they might have gone (STUPA_RIDGE.bearingTo), so no
  // stretch of mountain is left between them. The outer one all the way round. So many to each as its length, evenly
  // along it, each on the best knoll of its band near its own bearing (the string wandering in and out as the ridges do).
  const bearing = (p: { x: number; z: number }) => Math.atan2(p.x - BASIN.x, p.z - BASIN.z);
  const PAD = 0.05, mid = (b: number[]) => (b[0] + b[1]) / 2, ownFrom = bearing(own[0]), ownTo = bearing(own[own.length - 1]);
  const innerFrom = ownTo + PAD, innerArc = Math.PI * 2 - (ownTo - ownFrom) - 2 * PAD;
  const nInner = Math.round((count * innerArc * mid(RING.inner)) / (innerArc * mid(RING.inner) + Math.PI * 2 * mid(RING.outer)));
  const string = (n: number, from: number, arc: number, [r0, r1]: number[], outer: boolean, first: { x: number; z: number } | null) => {
    const step = arc / n, list: MountainStupa[] = [];
    let prev: number | null = null, last = first ? { x: first.x, z: first.z, h: terrainHeight(first.x, first.z) } : null;
    for (let i = 0; i < n; i++) {
      const az0 = from + (i + 0.5) * step;
      for (let tries = 0; tries < 40; tries++) {
        const az = az0 + (tries ? range(rng, -0.42, 0.42) : range(rng, -0.14, 0.14)) * step;
        const at = (r: number): [number, number] => [BASIN.x + Math.sin(az) * r, BASIN.z + Math.cos(az) * r];
        let best = -Infinity, bestR = r0;
        for (let r = r0; r <= r1; r += 3) {
          const p = at(r);
          if (!clear(...p) || !room(...p)) continue;
          // (the best knoll: the highest, the general rise outward discounted, and the flatter the better: less concrete
          // under it; and not far above or below the last one, beyond what a walk between them climbs at AIM: walkable)
          const h = terrainHeight(...p), climb = last ? Math.max(0, Math.abs(h - last.h) - AIM * Math.hypot(p[0] - last.x, p[1] - last.z)) : 0;
          const score = h - 0.3 * r - 1.6 * relief(...p) - CLIMB_W * climb;
          if (score > best) (best = score), (bestR = r);
        }
        if (best === -Infinity) continue;
        let r: number = Math.min(r1, Math.max(r0, prev === null || tries ? bestR : lerp(prev, bestR, 0.6) + range(rng, -5, 5)));
        if (!clear(...at(r)) || !room(...at(r)) || relief(...at(r)) > relief(...at(bestR)) + 2.5) r = bestR; // (not off its knoll onto a cliff)
        if (relief(...at(r)) > 6 && tries < 30) continue; // (a cliff's edge: somewhere else near)
        const [x, z] = at(r), s = range(rng, 1.15, 1.45), b = Math.atan2(Math.sin(az), Math.cos(az));
        const p: MountainStupa = { x, z, y: 0, yaw: Math.atan2(BASIN.x - x, BASIN.z - z) + range(rng, -0.2, 0.2), s, west: outer && b > STUPA_RIDGE.bearingFrom - 0.08 && b < STUPA_RIDGE.bearingTo + 0.08, lo: 0, half: 0, raised: false, out: 0, side: 0 };
        spots.push(p), list.push(p);
        prev = r;
        last = { x, z, h: terrainHeight(x, z) };
        break;
      }
    }
    return list;
  };
  const inner = string(nInner, innerFrom, innerArc, RING.inner, false, own[own.length - 1]), outer = string(count - nInner, -Math.PI, Math.PI * 2, RING.outer, true, null);
  // Where each stands. On a steep slope the lowest ground under it left its uphill side in the hill (a gorge's wall
  // swallowed half of one): there it stands on a platform of concrete instead, level with the highest ground under its
  // walls, so nothing of it is buried, the concrete going down to the lowest ground under the platform.
  for (const p of spots) {
    const { x, z, s } = p, cy = Math.cos(p.yaw), sy = Math.sin(p.yaw);
    let y = Infinity;
    for (let k = 0; k < 8; k++) y = Math.min(y, terrainHeight(x + Math.cos(k * 0.785) * 2.6 * s, z + Math.sin(k * 0.785) * 2.6 * s));
    y += 1.2 * s;
    p.half = 3.35 * STUPA_NORM * s + 1.1;
    let hi = terrainHeight(x, z);
    p.lo = hi;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const at = (k: number) => terrainHeight(x + (u * cy + v * sy) * k, z + (-u * sy + v * cy) * k);
      hi = Math.max(hi, at(3.05 * STUPA_NORM * s)); // (under the body's walls)
      p.lo = Math.min(p.lo, at(p.half));
    }
    p.raised = hi + 0.25 > y;
    p.y = p.raised ? hi + 0.25 : y;
    // the walk passes along its platform's edge, on the side whose ground is nearer the level it stands at (the higher,
    // for one on a platform): mostly behind it, the hill rising from the valley
    p.out = p.half + 0.3 + WALK_HALF;
    p.side = p.half + 1.7;
    const level = (v: number) => [-1, 0, 1].reduce((sum, k) => sum + terrainHeight(...front(p, k * p.side * 0.6, v)), 0) / 3;
    if (Math.abs(level(-p.out) - p.y) < Math.abs(level(p.out) - p.y) - 0.3) p.out = -p.out;
  }
  const ridgeSpot = (p: RidgeStupa) => ({ x: p.x, z: p.z, y: ridgeStupaY(p), s: p.s });
  const strings: Spots['strings'] = [...inner.slice(1).map((p, i): Spots['strings'][number] => [inner[i], p]), ...outer.map((p, i): Spots['strings'][number] => [p, outer[(i + 1) % outer.length]])];
  if (inner.length) strings.push([ridgeSpot(own[own.length - 1]), inner[0]], [inner[inner.length - 1], ridgeSpot(own[0])]);
  return { stupas: spots, inner, outer, strings };
}

/** In a chörten's own frame: `u` m to its right, `v` m out in front of it (the valley's side). */
const front = (p: { x: number; z: number; yaw: number }, u: number, v: number): [number, number] => [p.x + Math.cos(p.yaw) * u + Math.sin(p.yaw) * v, p.z - Math.sin(p.yaw) * u + Math.cos(p.yaw) * v];

// ---------------------------------------------------------------------------------------------
// The walk

type P = [number, number];

/** What the search finds at (x, z): 0 open ground, 1 a stream (crossed on a slab, at a cost), 2 no way (a platform, the gorge). */
function ground(spots: MountainStupa[], own: RidgeStupa[]) {
  return (x: number, z: number) => {
    if (Math.hypot(x - WATERFALL.x, z - WATERFALL.z) < 34) return 2;
    const [lx, lz] = caveFallsLocal(x, z);
    if (Math.hypot(lx, lz + 20) < 70 && occupied(lx, lz, 3)) return 2;
    for (const p of spots) {
      const dx = x - p.x, dz = z - p.z;
      if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue;
      const u = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw), v = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw), k = p.half + WALK_HALF + 0.2;
      if (Math.abs(u) < k && Math.abs(v) < k) return 2;
    }
    for (const p of own) if (Math.hypot(x - p.x, z - p.z) < 4.6 * p.s) return 2;
    const q = nearestRiver(x, z);
    return q.d < riverHalfWidth(q.def, q.s) + 1.5 ? 1 : 0;
  };
}

/** Moves on the search's squares: the eight neighbours and the knight's eight (so the way can run at more angles than 45°). */
const MOVES: [number, number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]].map(([a, b]) => [a, b, Math.hypot(a, b)]);
const SQ = 3;

/**
 * The way from `a` to `b` across the hill (A* over SQ-metre squares in a box round the two): the shortest, a climb
 * steeper than AIM costing as if many times as long, a stream crossing as if 6 m more. Null if there's none.
 */
function route(a: P, b: P, what: (x: number, z: number) => number): P[] | null {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (d < 2 * SQ) return [a, b];
  const m = Math.min(BOX.max, Math.max(14, d * BOX.share + BOX.perClimb * Math.abs(terrainHeight(...b) - terrainHeight(...a)))), x0 = Math.min(a[0], b[0]) - m, z0 = Math.min(a[1], b[1]) - m;
  const W = Math.ceil((Math.abs(b[0] - a[0]) + 2 * m) / SQ) + 1, H = Math.ceil((Math.abs(b[1] - a[1]) + 2 * m) / SQ) + 1, N = W * H;
  const hgt = new Float32Array(N).fill(NaN), kind = new Int8Array(N).fill(-1), g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  const cx = (i: number) => x0 + (i % W) * SQ, cz = (i: number) => z0 + Math.floor(i / W) * SQ;
  const height = (i: number) => (Number.isNaN(hgt[i]) ? (hgt[i] = terrainHeight(cx(i), cz(i))) : hgt[i]);
  const cell = (p: P) => Math.round((p[1] - z0) / SQ) * W + Math.round((p[0] - x0) / SQ);
  const s = cell(a), t = cell(b), tx = cx(t), tz = cz(t);
  // a binary heap of squares by cost so far + the straight distance left
  const heap: number[] = [], key: number[] = [];
  const push = (i: number, k: number) => {
    let n = heap.length;
    heap.push(i), key.push(k);
    while (n > 0) { const up = (n - 1) >> 1; if (key[up] <= k) break; (heap[n] = heap[up]), (key[n] = key[up]), (n = up); }
    (heap[n] = i), (key[n] = k);
  };
  const pop = () => {
    const top = heap[0], li = heap.pop()!, lk = key.pop()!, len = heap.length;
    if (len) {
      let n = 0;
      for (;;) {
        let c = 2 * n + 1;
        if (c >= len) break;
        if (c + 1 < len && key[c + 1] < key[c]) c++;
        if (key[c] >= lk) break;
        (heap[n] = heap[c]), (key[n] = key[c]), (n = c);
      }
      (heap[n] = li), (key[n] = lk);
    }
    return top;
  };
  g[s] = 0;
  push(s, d);
  while (heap.length) {
    const i = pop();
    if (done[i]) continue;
    if (i === t) break;
    done[i] = 1;
    const ix = i % W, iz = (i - ix) / W, hi = height(i);
    for (const [dx, dz, len] of MOVES) {
      const jx = ix + dx, jz = iz + dz;
      if (jx < 0 || jz < 0 || jx >= W || jz >= H) continue;
      const j = jz * W + jx;
      if (done[j]) continue;
      if (kind[j] < 0) kind[j] = j === t ? 0 : what(cx(j), cz(j));
      if (kind[j] === 2) continue;
      const L = len * SQ, gr = Math.abs(height(j) - hi) / L;
      const cost = g[i] + L * (1 + 0.4 * gr + (gr > AIM ? 30 * (gr - AIM) : 0)) + (kind[j] === 1 ? 6 : 0);
      if (cost >= g[j]) continue;
      (g[j] = cost), (from[j] = i);
      push(j, cost + Math.hypot(cx(j) - tx, cz(j) - tz));
    }
  }
  if (from[t] < 0 && t !== s) return null;
  const pts: P[] = [], cum: number[] = [];
  for (let i = t; i >= 0 && i !== s; i = from[i]) pts.push([cx(i), cz(i)]), cum.push(g[i]);
  pts.push(a), cum.push(0);
  pts.reverse(), cum.reverse();
  pts[pts.length - 1] = b;
  // Pulled straight: from each corner, on to the farthest of the next ones that a straight line reaches for no more
  // than the squares' way there costs (its climb and its streams measured as the search measures them, on its own
  // squares' heights). The search's way zigzags from square to square, its points bunched at each kink, and the tread
  // laid on it climbed in jerks: now long straight legs, turned in curves (round), its points evenly spaced.
  const hAt = (x: number, z: number) => { // (the squares' heights, between them as a plane is)
    const fx = Math.max(0, Math.min(W - 1.001, (x - x0) / SQ)), fz = Math.max(0, Math.min(H - 1.001, (z - z0) / SQ)), ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i = iz * W + ix;
    return (height(i) * (1 - u) + height(i + 1) * u) * (1 - v) + (height(i + W) * (1 - u) + height(i + W + 1) * u) * v;
  };
  const kindAt = (x: number, z: number) => {
    const i = Math.max(0, Math.min(H - 1, Math.round((z - z0) / SQ))) * W + Math.max(0, Math.min(W - 1, Math.round((x - x0) / SQ)));
    if (kind[i] < 0) kind[i] = i === t || i === s ? 0 : what(cx(i), cz(i));
    return kind[i];
  };
  const straight = (p: P, q: P, budget: number) => {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.ceil(L / SQ)), l = L / n;
    let c = 0, h0 = hAt(p[0], p[1]);
    for (let k = 1; k <= n; k++) {
      const x = p[0] + ((q[0] - p[0]) * k) / n, z = p[1] + ((q[1] - p[1]) * k) / n, kd = kindAt(x, z);
      if (kd === 2) return false;
      const h = hAt(x, z), gr = Math.abs(h - h0) / l;
      c += l * (1 + 0.4 * gr + (gr > AIM ? 30 * (gr - AIM) : 0)) + (kd === 1 ? 6 / n : 0);
      if (c > budget) return false;
      h0 = h;
    }
    return true;
  };
  const out: P[] = [pts[0]];
  for (let i = 0; i < pts.length - 1;) {
    let j = i + 1;
    while (j + 1 < pts.length && straight(pts[i], pts[j + 1], (cum[j + 1] - cum[i]) * 1.02 + 1)) j++;
    out.push(pts[j]);
    i = j;
  }
  return out;
}

/**
 * Its corners turned in curves: each a curve from a point up to `r` m before it to one as far after (less on a short
 * leg), in steps of a metre or so. (Chaikin's corner cutting on long straight legs cut whole corners off, over
 * ground the search never looked at.)
 */
function round(pts: P[], r = 5): P[] {
  if (pts.length < 3) return pts;
  const out: P[] = [pts[0]];
  for (let i = 1; i + 1 < pts.length; i++) {
    const [ux, uz] = pts[i - 1], [vx, vz] = pts[i], [wx, wz] = pts[i + 1];
    const a = Math.hypot(ux - vx, uz - vz), b = Math.hypot(wx - vx, wz - vz);
    if (a < 1e-6 || b < 1e-6) continue;
    const ra = Math.min(r, a * 0.45), rb = Math.min(r, b * 0.45);
    const p0: P = [vx + ((ux - vx) * ra) / a, vz + ((uz - vz) * ra) / a], p1: P = [vx + ((wx - vx) * rb) / b, vz + ((wz - vz) * rb) / b];
    const n = Math.max(2, Math.ceil((ra + rb) / 1.2));
    for (let k = 0; k <= n; k++) {
      const t = k / n, s = 1 - t;
      out.push([s * s * p0[0] + 2 * s * t * vx + t * t * p1[0], s * s * p0[1] + 2 * s * t * vz + t * t * p1[1]]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Corners cut (Chaikin's, twice), its two ends kept: a way that turns in curves, not in the search's squares. */
function smooth(pts: P[], times = 2) {
  let p = pts;
  for (let k = 0; k < times && p.length > 2; k++) {
    const q: P[] = [p[0]];
    for (let i = 0; i + 1 < p.length; i++) {
      const [ax, az] = p[i], [bx, bz] = p[i + 1];
      q.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

/** Points STEP apart along a line (its ends among them). */
function resample(pts: P[]): P[] {
  const out: P[] = [pts[0]];
  let carry = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az);
    let at = STEP - carry;
    for (; at <= len; at += STEP) out.push([ax + ((bx - ax) * at) / len, az + ((bz - az) * at) / len]);
    carry = len - (at - STEP);
  }
  const [lx, lz] = pts[pts.length - 1], [ex, ez] = out[out.length - 1];
  if (Math.hypot(lx - ex, lz - ez) > STEP * 0.4) out.push([lx, lz]);
  else out[out.length - 1] = [lx, lz];
  return out;
}

/** The most a tread tilts across (a rise of this a metre): with the hill, so it stands less proud of it downhill. */
const TILT = 0.2;
/** The ground at (x, z) as drawn and as walked, whichever's higher. */
const groundTop = (x: number, z: number) => Math.max(terrainHeight(x, z), coarseHeightAt(x, z));
/** Over a stream at (x, z): the slab's height (a level tread), else null. */
function slabAt(x: number, z: number) {
  const q = nearestRiver(x, z), hw = riverHalfWidth(q.def, q.s);
  return q.d < hw + 1.2 ? riverLevelAt(q.def, q.s, x, z) + 0.55 : null;
}

/**
 * A line of points made a tread: each with its way across, and a height that's never under the ground, rises
 * smoothly, and nowhere steeper than STEEP (only ever raised to get there: a hollow is bridged, never dug). `pin`: the
 * height an end must meet (where it joins another way), eased into over its last 8 m.
 */
function tread(line: P[], closed: boolean, pin: { start?: number; end?: number } = {}): WalkPoint[] {
  const n = line.length;
  const pts: WalkPoint[] = line.map(([x, z], i) => {
    const a = line[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = line[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
    return { x, z, y: 0, nx, nz, t: 0 };
  });
  const at = (i: number) => (closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i)));
  // the ground under each across it (its two edges and middle), and over a stream the slab's level
  const W = WALK_HALF;
  const under = pts.map((p) => [-W, 0, W].map((o) => groundTop(p.x + p.nx * o, p.z + p.nz * o)));
  const slab = pts.map((p) => slabAt(p.x, p.z));
  // its tilt: the hill's across it, at most TILT, eased along ±4.5 m (level over a stream, on its slab)
  const lean = pts.map((_, i) => (slab[i] !== null ? 0 : Math.max(-TILT, Math.min(TILT, (under[i][2] - under[i][0]) / (2 * W)))));
  pts.forEach((p, i) => {
    let sum = 0;
    for (let k = -3; k <= 3; k++) sum += lean[at(i + k)];
    p.t = sum / 7;
  });
  // the lowest its middle may be: no part of it under the ground, tilted as it is
  const floor = pts.map((p, i) => {
    const [r, m, l] = under[i];
    const f = Math.max(r + p.t * W, m, l - p.t * W);
    return (slab[i] !== null ? Math.max(f, slab[i]!) : f) + 0.06;
  });
  let y = floor.slice();
  for (let pass = 0; pass < SMOOTH.passes; pass++) { // (smoothed: a moving average, never below the ground)
    const src = y, K = SMOOTH.k;
    y = src.map((_, i) => {
      let sum = 0;
      for (let k = -K; k <= K; k++) sum += src[at(i + k)];
      return Math.max(floor[i], sum / (2 * K + 1));
    });
  }
  // (each point's distance from the one before it: a STEP, or less where the line turns)
  const gap = pts.map((p, i) => { const q = pts[at(i - 1)]; return Math.max(0.05, Math.hypot(p.x - q.x, p.z - q.z)); });
  const limit = () => { // (no steeper than STEEP either way: raised where it would drop faster, never lowered)
    for (let r = 0; r < (closed ? 2 : 1); r++) {
      for (let i = 1; i < n + (closed ? 1 : 0); i++) y[at(i)] = Math.max(y[at(i)], y[at(i - 1)] - STEEP * gap[at(i)]);
      for (let i = n - 2 + (closed ? 1 : 0); i >= 0; i--) y[at(i)] = Math.max(y[at(i)], y[at(i + 1)] - STEEP * gap[at(i + 1)]);
    }
  };
  limit();
  // (eased over a stretch long enough that the easing is no steeper than the tread may be: a way up meeting the ring
  // where the ring stands on a wall, say, rises to it)
  const ease = (end: number, i0: number, dir: 1 | -1) => {
    let L = 8;
    for (let k = 0; k < 4; k++) { // (how far the tread is from the pin where the easing ends, and so how long it must be)
      const j = Math.max(0, Math.min(n - 1, i0 + dir * Math.round(L / STEP)));
      L = Math.max(8, Math.min(60, (1.5 * Math.abs(end - y[j])) / (STEEP * 0.9)));
    }
    for (let k = 0; k * STEP < L && k < n; k++) { const i = i0 + dir * k; y[i] = lerp(end, y[i], smoothstep(0, L, k * STEP)); }
  };
  if (pin.start !== undefined) ease(pin.start, 0, 1);
  if (pin.end !== undefined) ease(pin.end, n - 1, -1);
  pts.forEach((p, i) => (p.y = y[i]));
  return pts;
}

/** The tread's height nearest (x, z) on a chain (where another way joins it). */
const heightOn = (c: WalkChain, x: number, z: number) => c.pts.reduce((b, p) => (Math.hypot(p.x - x, p.z - z) < Math.hypot(b.x - x, b.z - z) ? p : b)).y;

function planWalk(S: Spots): WalkChain[] {
  const ridge = ridgePlan(), own = ridge.stupas, what = ground(S.stupas, own), chains: WalkChain[] = [];
  // the ridge walk (the start screen's): its own path, curved through its points
  const rp = ridge.path;
  const ridgeChain: WalkChain = { pts: tread(resample(smooth(ridge.samples.map((q): P => [q.x, q.z]), 2)), false), lamps: false, closed: false }; // (along its terrace's own legs, their bends eased)
  chains.push(ridgeChain);
  /** The landing's end nearer (x, z), and its other. */
  const corners = (p: MountainStupa, x: number, z: number): [P, P] => {
    const a = front(p, -p.side, p.out), b = front(p, p.side, p.out);
    return Math.hypot(a[0] - x, a[1] - z) < Math.hypot(b[0] - x, b[1] - z) ? [a, b] : [b, a];
  };
  /** A string of chörtens walked past in turn, from `start` (a point) to `end`: lines, broken where no way is found. */
  const walkPast = (list: MountainStupa[], start: P | null, end: P | null, loop: boolean) => {
    const lines: P[][] = [];
    let cur: P[] = [], prev: P | null = start;
    if (loop && list.length) prev = corners(list[0], ...front(list[list.length - 1], 0, 0))[0];
    const go = (to: P) => {
      if (!prev) return void (cur = [to]);
      const way = route(prev, to, what);
      if (!way || way.length > 2 && pathLen(way) > 4 * Math.hypot(to[0] - prev[0], to[1] - prev[1]) + 30) { // (none, or round the far side of a mountain: broken here)
        if (cur.length > 1) lines.push(cur);
        cur = [to];
      } else cur.push(...way.slice(cur.length ? 1 : 0));
    };
    if (start) cur = [start];
    for (const p of list) {
      const [enter, leave] = corners(p, ...(prev ?? front(p, 0, 0)));
      go(enter);
      cur.push(leave); // (along the landing, beside its platform)
      prev = leave;
    }
    if (loop && list.length) go(corners(list[0], ...front(list[list.length - 1], 0, 0))[0]);
    else if (end) go(end);
    if (cur.length > 1) lines.push(cur);
    return lines;
  };
  const ridgeEnd = rp[rp.length - 1], ridgeStart = rp[0];
  // the inner ring, from the ridge walk's far end round to its near one
  const innerLines = walkPast(S.inner, ridgeEnd, ridgeStart, false);
  innerLines.forEach((l, k) => {
    const pin: { start?: number; end?: number } = {};
    if (k === 0) pin.start = heightOn(ridgeChain, ...ridgeEnd);
    if (k === innerLines.length - 1) pin.end = heightOn(ridgeChain, ...ridgeStart);
    chains.push({ pts: tread(resample(round(l)), false, pin), lamps: true, closed: false });
  });
  const innerChains = chains.slice(1);
  // the outer ring, all the way round (broken only where there's no way)
  const outerLines = walkPast(S.outer, null, null, true);
  const outerChains = outerLines.map((l): WalkChain => {
    const closed = outerLines.length === 1 && Math.hypot(l[0][0] - l[l.length - 1][0], l[0][1] - l[l.length - 1][1]) < 1;
    return { pts: tread(resample(round(closed ? l.slice(0, -1) : l)), closed), lamps: true, closed };
  });
  chains.push(...outerChains);
  const nearest = (cs: WalkChain[], x: number, z: number) => {
    let best: { c: WalkChain; p: WalkPoint; d: number } | null = null;
    for (const c of cs) for (const p of c.pts) { const d = Math.hypot(p.x - x, p.z - z); if (!best || d < best.d) best = { c, p, d }; }
    return best;
  };
  // from the inner ring's two ends up to the outer one
  for (const p of S.inner.length ? [S.inner[0], S.inner[S.inner.length - 1]] : []) {
    const a = nearest(innerChains, ...front(p, 0, 0)), o = nearest(outerChains, p.x, p.z);
    if (!a || !o) continue;
    const way = route([a.p.x, a.p.z], [o.p.x, o.p.z], what);
    if (way) chains.push({ pts: tread(resample(round(way)), false, { start: a.p.y, end: o.p.y }), lamps: true, closed: false });
  }
  measureBand([ridgeChain, ...innerChains], outerChains);
  // and two ways up from the valley: where the climb from the valley's edge to the inner ring is gentlest, well apart
  const rim = PLAY_RADIUS - 12, picks: { p: WalkPoint; az: number; grade: number }[] = [];
  for (const c of innerChains) for (let i = 0; i < c.pts.length; i += 6) {
    const p = c.pts[i], az = Math.atan2(p.x - BASIN.x, p.z - BASIN.z), r = Math.hypot(p.x - BASIN.x, p.z - BASIN.z);
    const gx = BASIN.x + Math.sin(az) * rim, gz = BASIN.z + Math.cos(az) * rim;
    if (what(gx, gz) !== 0) continue;
    picks.push({ p, az, grade: (p.y - terrainHeight(gx, gz)) / (r - rim) });
  }
  picks.sort((a, b) => a.grade - b.grade);
  const ups: typeof picks = [];
  for (const k of picks) if (ups.length < 2 && ups.every((u) => Math.abs(Math.atan2(Math.sin(u.az - k.az), Math.cos(u.az - k.az))) > 1.6)) ups.push(k);
  for (const u of ups) {
    const way = route([BASIN.x + Math.sin(u.az) * rim, BASIN.z + Math.cos(u.az) * rim], [u.p.x, u.p.z], what);
    if (way) chains.push({ pts: tread(resample(round(way)), false, { end: u.p.y }), lamps: true, closed: false });
  }
  return chains;
}

const pathLen = (pts: P[]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);

// ---------------------------------------------------------------------------------------------
// Where the walk is (an index of its stretches by 8 m squares)

const CELL = 8;
let cells = new Map<number, number[]>();
/** Every stretch: chain, and its first point's index. */
let segs: [WalkChain, number][] = [];
const cellKey = (i: number, j: number) => (i + 512) * 1024 + (j + 512);

function index(chains: WalkChain[]) {
  cells = new Map();
  segs = [];
  const reach = WALK_HALF + 4;
  for (const c of chains) {
    const n = c.pts.length;
    for (let i = 0; i < (c.closed ? n : n - 1); i++) {
      const a = c.pts[i], b = c.pts[(i + 1) % n], k = segs.push([c, i]) - 1;
      const i0 = Math.floor((Math.min(a.x, b.x) - reach) / CELL), i1 = Math.floor((Math.max(a.x, b.x) + reach) / CELL);
      const j0 = Math.floor((Math.min(a.z, b.z) - reach) / CELL), j1 = Math.floor((Math.max(a.z, b.z) + reach) / CELL);
      for (let ii = i0; ii <= i1; ii++) for (let jj = j0; jj <= j1; jj++) {
        const key = cellKey(ii, jj);
        (cells.get(key) ?? cells.set(key, []).get(key)!).push(k);
      }
    }
  }
}

/** The tread nearest (x, z) within 4 m of its edge: how far from its middle line, the point there, and the tread's height there (tilted: at x, z's side of it). Null if none. */
export function nearWalk(x: number, z: number) {
  if (!plan) return null; // (not planned yet: stupas.ts plans it, before the ground or the scatter ask)
  const list = cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!list) return null;
  let best = Infinity, bx = 0, bz = 0, by = 0;
  for (const k of list) {
    const [c, i] = segs[k], a = c.pts[i], b = c.pts[(i + 1) % c.pts.length];
    const ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2)), px = a.x + ex * t, pz = a.z + ez * t, d = Math.hypot(x - px, z - pz);
    if (d < best) {
      // (tilted across: the height at how far toward n it is, within the tread)
      const nx = a.nx + (b.nx - a.nx) * t, nz = a.nz + (b.nz - a.nz) * t, side = Math.max(-WALK_HALF, Math.min(WALK_HALF, (x - px) * nx + (z - pz) * nz));
      (best = d), (bx = px), (bz = pz), (by = a.y + (b.y - a.y) * t + (a.t + (b.t - a.t) * t) * side);
    }
  }
  return best <= WALK_HALF + 4 ? { d: best, x: bx, z: bz, y: by } : null;
}

/** The tread's height at (x, z), if it's on it (the ground there: stupas.ts gives it to the walkers). */
export function walkHeight(x: number, z: number) {
  const q = nearWalk(x, z);
  return q && q.d <= WALK_HALF + 0.15 ? q.y : null;
}

/** Within `margin` of the tread's edge (keep the scatter off: zones.ts builtSince). */
export function onStupaWalk(x: number, z: number, margin = 0) {
  const q = nearWalk(x, z);
  return !!q && q.d < WALK_HALF + margin;
}

/**
 * Off the valley's floor: back onto the tread if (x, z) has stepped off it (to its edge, a little in), or null if
 * there's no tread near (localPlayer.ts then keeps to the valley as before).
 */
export function stayOnWalk(x: number, z: number): [number, number] | null {
  const q = nearWalk(x, z);
  if (!q || q.d > WALK_HALF + 2.5) return null;
  const keep = WALK_HALF - 0.12;
  if (q.d <= keep) return [x, z];
  return [q.x + ((x - q.x) / q.d) * keep, q.z + ((z - q.z) / q.d) * keep];
}

// ---------------------------------------------------------------------------------------------
// Where a walker may go up there: anywhere between the two walks round the mountains (the inner: the ridge walk and
// the inner ring's; the outer ring's), and BAND_MARGIN past either, measured out from the valley's middle; below
// that, only on the ways up from the valley.

export const BAND_MARGIN = 5;
const BINS = 1440;
/** By bearing from the valley's middle (BINS of them): the inner walk's nearest reach, the outer walk's farthest, m. */
let bandIn: Float32Array | null = null, bandOut: Float32Array | null = null;
const binOf = (x: number, z: number) => ((Math.floor(((Math.atan2(x - BASIN.x, z - BASIN.z) + Math.PI) / (Math.PI * 2)) * BINS) % BINS) + BINS) % BINS;

function measureBand(inner: WalkChain[], outer: WalkChain[]) {
  const reach = (chains: WalkChain[], near: boolean) => {
    const r = new Float32Array(BINS).fill(NaN);
    for (const c of chains) for (const p of c.pts) {
      const b = binOf(p.x, p.z), d = Math.hypot(p.x - BASIN.x, p.z - BASIN.z);
      if (Number.isNaN(r[b]) || (near ? d < r[b] : d > r[b])) r[b] = d;
    }
    // (a bearing no point fell in: between its neighbours that have one, round the circle)
    const had = [...r.keys()].filter((b) => !Number.isNaN(r[b]));
    if (!had.length) return r;
    for (let k = 0; k < had.length; k++) {
      const a = had[k], b = had[(k + 1) % had.length], gap = (b - a + BINS) % BINS || BINS;
      for (let j = 1; j < gap; j++) r[(a + j) % BINS] = lerp(r[a], r[b], j / gap);
    }
    return r;
  };
  bandIn = reach(inner, true);
  bandOut = reach(outer, false);
}

/** Up between the two walks (or BAND_MARGIN past either) at (x, z). */
export function inBand(x: number, z: number) {
  if (!bandIn || !bandOut) return false;
  const b = binOf(x, z), r = Math.hypot(x - BASIN.x, z - BASIN.z);
  return r >= bandIn[b] - BAND_MARGIN && r <= bandOut[b] + BAND_MARGIN;
}

/**
 * Off the valley's floor (localPlayer.ts): where a walker at (x, z) may stand. Between the walks, where they are;
 * past the band's top or foot, back to it; on a way up from the valley, on its tread. Null: none of these near (the
 * valley's edge, then).
 */
export function mountainKeep(x: number, z: number): [number, number] | null {
  if (!bandIn || !bandOut) return null;
  const b = binOf(x, z), dx = x - BASIN.x, dz = z - BASIN.z, r = Math.hypot(dx, dz), lo = bandIn[b] - BAND_MARGIN, hi = bandOut[b] + BAND_MARGIN;
  if (r >= lo && r <= hi) return [x, z];
  const to = (R: number): [number, number] => [BASIN.x + (dx / r) * R, BASIN.z + (dz / r) * R];
  if (r > hi) return to(hi);
  const w = stayOnWalk(x, z);
  if (w) return w; // (on a way up)
  return r > lo - 2 ? to(lo) : null; // (stepped off the band's foot: back onto it)
}

/**
 * The ground up there, as walked: the tread's, on the walk; elsewhere the ground as drawn (the terrain's triangles:
 * walking off the walk, feet on what's seen). Null in the valley, under the waterfall's own finer ground, and away
 * from the walks (where nobody stands, and what's placed keeps to the smooth ground as it always has).
 */
export function mountainGround(x: number, z: number) {
  if (!bandIn) return null;
  const r = Math.hypot(x - BASIN.x, z - BASIN.z);
  if (r < BASIN.radius + 8 || inFallsPatch(...caveFallsLocal(x, z))) return null;
  const w = walkHeight(x, z);
  if (w !== null) return w;
  return inBand(x, z) ? coarseHeightAt(x, z) : null;
}

/**
 * Where the walk's lanterns stand: the ridge walk's own low wooden lanterns (world/lanterns.ts), the same on the rest of
 * the hundred and eight's walk, one every ten metres or so (as along the ridge), beside the tread on its uphill side
 * (on the hill, not at a wall's foot). The ridge's own are placed with the ridge (lanterns.ts), so not here.
 */
export function walkLanternSpots(): [number, number][] {
  const out: [number, number][] = [];
  for (const c of stupaWalkPlan().chains) {
    if (!c.lamps) continue;
    const P = c.pts, last = c.closed ? P.length : P.length - 1;
    let since = 5;
    for (let i = 1; i < last; i++) {
      if ((since += STEP) < 10) continue;
      since = 0;
      const p = P[i], o = WALK_HALF + 0.8, g = (side: number) => terrainHeight(p.x + p.nx * side * o, p.z + p.nz * side * o), side = g(1) > g(-1) ? 1 : -1;
      out.push([p.x + p.nx * side * o, p.z + p.nz * side * o]);
    }
  }
  return out;
}

/**
 * Where the big map's mountain marks land you (ui/minimap.ts): on the walk up on the mountains straight out from the
 * temple that way (`dx, dz`: east +x, south +z), the nearest of its ways across that line (not the ways up from the
 * valley: on the mountain), facing along it the way round the valley that keeps the temple on your right, as round a
 * stupa; where no way crosses within a few degrees, the walk's nearest point by bearing.
 */
export function walkArrival(dx: number, dz: number): { x: number; z: number; yaw: number } {
  const want = Math.atan2(dx, dz), up = BASIN.radius + 60;
  let best: WalkPoint | null = null, bestR = Infinity, near: WalkPoint | null = null, nearA = Infinity;
  for (const c of stupaWalkPlan().chains)
    for (const p of c.pts) {
      const r = Math.hypot(p.x - BASIN.x, p.z - BASIN.z);
      if (r < up) continue;
      const a = Math.abs(Math.atan2(Math.sin(Math.atan2(p.x - BASIN.x, p.z - BASIN.z) - want), Math.cos(Math.atan2(p.x - BASIN.x, p.z - BASIN.z) - want)));
      if (a < 0.05 && r < bestR) (best = p), (bestR = r);
      if (a < nearA) (near = p), (nearA = a);
    }
  const p = best ?? near!;
  // clockwise seen from above (north, east, south, west): at (x, z) from the middle, the way (−z, x)
  const cx = -(p.z - BASIN.z), cz = p.x - BASIN.x, s = -p.nz * cx + p.nx * cz >= 0 ? 1 : -1, tx = -p.nz * s, tz = p.nx * s;
  return { x: p.x, z: p.z, yaw: Math.atan2(-tx, -tz) };
}
