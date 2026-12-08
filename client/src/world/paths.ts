import * as THREE from 'three';
import { caveFallsLocal, FOOTPATH_HALF, bridgeEndOf, bridgeDir, DRAGON_POOL, FOOTPATHS, GARDEN_ROUNDS, GARDEN_WALK_STOPS, GARDEN_WALKS, GREAT_WHEELS, HALL_LECTERNS, HALL_WHEELS, HALLS, hallHalf, PAGODAS, PAVED, POND, POND_PAVILION, type Rect, WAYMARKS } from '../config/layout';
import type { WorldContext } from '../core/context';
import { mulberry32, type Rng } from '../core/math';
import { canvasTexture } from '../core/textures';
import { chipKeeps } from '../core/phoneMemory';
import { nearestRiver, riverHalfWidth } from './stream';
import { allBridges, bridgeSpurs } from './bridgePlan';
import { coarseHeightAt, terrainHeight } from './terrain';
import { patchOwn } from './caveFalls';

/**
 * The ground as drawn: the terrain mesh's own triangles, but over the waterfall's finer patch of ground (the mesh sunk out
 * of sight under it, from the falls out across the meadow to world x ≈ −163) the land itself, as the patch draws it (the
 * waterfall's path had been laid on the sunk mesh there, out of sight under the grass).
 */
function drawnHeight(x: number, z: number) {
  const c = coarseHeightAt(x, z), [lx, lz] = caveFallsLocal(x, z), k = patchOwn(lx, lz);
  return k > 0 ? c + (terrainHeight(x, z) - c) * k : c;
}

/**
 * 石板路 and 踏石: the footpaths (FOOTPATHS) laid in flagstones, and stepping stones out from them to the prayer wheels.
 *
 * The flagstones are irregular cut slabs: one Voronoi mosaic over every path at once (seeds in rows of three and two
 * along each, a path's seeds left out where an earlier one is already laid, so where paths join the slabs simply run
 * on), each cell pulled in to leave a joint of grass, squared off at the path's edges and free ends, and clipped where
 * it meets paving, a hall, a bridge or water. Cheap: each slab is one flat polygon a few cm over the ground as drawn
 * (no sides or chamfers: from standing height a 4 cm rise doesn't show), its colour in its vertices with a speckle over
 * all; slabs ~0.7 m across, so ~4 triangles a slab; one mesh per 160 m square (frustum- and distance-culled, and the
 * static merge's own square, so it leaves them be), stepping stones in the same meshes.
 *
 * The flower garden's and the orchard's walks (GARDEN_WALKS) are laid in the same mosaic, each its own width, with
 * flagstone rounds on them (GARDEN_ROUNDS: slabs in rings, squared to the circle where no walk runs on out of it), and
 * stop square at the garden pool's rim and the moon gate's panel (GARDEN_WALK_STOPS).
 *
 * FOOTPATH_HALF is half the footpaths' width; zones.ts keeps trees, flowers and grass tufts off them and the garden
 * walks (and off the stepping stones) through their centre lines and nearSteppingStone.
 */
export { FOOTPATH_HALF };
const H = FOOTPATH_HALF, STEP = 0.4;
type P2 = [number, number];

// ---------------------------------------------------------------- the paths' centre lines
interface Line {
  x: number[]; z: number[]; tx: number[]; tz: number[];
  len: number; ds: number;
  /** Half its width. */
  h: number;
  /** Samples on a bend tighter than 4 m. */
  tight: boolean[];
  /** At each end: the way into a structure the path ends against (a bridge, the pond's walkway), or null. */
  into: (P2 | null)[];
  /** At each end: nothing else there (not on another path), so the slabs are squared off across it. */
  free: boolean[];
  /**
   * At each end: how far its stones run on past it (m). Where two legs meet end to end at about a right angle (a sharp
   * turn, or a walk leaving square), each runs on by its half width, so the corner's outside is paved square.
   */
  ext: number[];
}

/** The ends of the footbridges and the pond walkway, and which way the structure lies from there. */
const structureEnds = (): { p: P2; into: P2 }[] => [
  ...allBridges().flatMap((b) => {
    const a: P2 = bridgeDir(b);
    return [{ p: bridgeEndOf(b, -1), into: a }, { p: bridgeEndOf(b, 1), into: [-a[0], -a[1]] as P2 }];
  }),
  { p: [POND_PAVILION.walkX1, POND.z], into: [-1, 0] },
];

let LINES: Line[] | null = null;
const GC = 4, PAD = 4.5; // (grid of the centre lines' segments: distances up to PAD are exact)
const segGrid = new Map<number, number[]>();
const gkey = (ix: number, iz: number) => (ix + 4096) * 8192 + (iz + 4096);

function lines(): Line[] {
  if (LINES) return LINES;
  const v = new THREE.Vector3(), t = new THREE.Vector3();
  const defs = [...[...FOOTPATHS, ...bridgeSpurs().flag].map((pts) => ({ pts, half: H })), ...GARDEN_WALKS]; // (the garden's last: the rest laid as ever)
  LINES = defs.filter((d) => d.pts.length >= 2).map(({ pts: p, half }) => {
    const curve = new THREE.CatmullRomCurve3(p.map(([x, z]) => new THREE.Vector3(x, 0, z))); // (as the path lights and the old ribbons)
    const len = curve.getLength(), n = Math.max(2, Math.ceil(len / STEP) + 1), L: Line = { x: [], z: [], tx: [], tz: [], len, ds: len / (n - 1), h: half, tight: [], into: [null, null], free: [true, true], ext: [0, 0] };
    for (let i = 0; i < n; i++) {
      curve.getPointAt(i / (n - 1), v);
      curve.getTangentAt(i / (n - 1), t);
      const tl = Math.hypot(t.x, t.z) || 1;
      L.x.push(v.x), L.z.push(v.z), L.tx.push(t.x / tl), L.tz.push(t.z / tl);
    }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), turn = Math.acos(Math.min(1, L.tx[a] * L.tx[b] + L.tz[a] * L.tz[b]));
      L.tight.push(turn / ((b - a) * L.ds) > 0.25);
    }
    [0, n - 1].forEach((i, k) => (L.into[k] = structureEnds().find((e) => Math.hypot(e.p[0] - L.x[i], e.p[1] - L.z[i]) < 0.05)?.into ?? null));
    return L;
  });
  LINES.forEach((L, li) => {
    for (let i = 0; i + 1 < L.x.length; i++) {
      const x0 = Math.floor((Math.min(L.x[i], L.x[i + 1]) - PAD) / GC), x1 = Math.floor((Math.max(L.x[i], L.x[i + 1]) + PAD) / GC);
      const z0 = Math.floor((Math.min(L.z[i], L.z[i + 1]) - PAD) / GC), z1 = Math.floor((Math.max(L.z[i], L.z[i + 1]) + PAD) / GC);
      for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) {
        const k = gkey(a, b);
        (segGrid.get(k) ?? segGrid.set(k, []).get(k)!).push(li * 100000 + i);
      }
    }
  });
  for (const [li, L] of LINES.entries()) [0, L.x.length - 1].forEach((i, k) => {
    const o = nearest(L.x[i], L.z[i], li);
    L.free[k] = o.d > o.h && !inRound(L.x[i], L.z[i], 0); // (not on another path, nor in a round)
  });
  for (const [li, L] of LINES.entries()) [0, L.x.length - 1].forEach((i, k) => {
    const ix = k ? -L.tx[i] : L.tx[i], iz = k ? -L.tz[i] : L.tz[i]; // (into it from this end)
    LINES!.forEach((M, lj) => {
      if (lj === li) return;
      [0, M.x.length - 1].forEach((j, q) => {
        if (Math.hypot(M.x[j] - L.x[i], M.z[j] - L.z[i]) > 0.5) return;
        if (Math.abs(ix * (q ? -M.tx[j] : M.tx[j]) + iz * (q ? -M.tz[j] : M.tz[j])) < 0.5) L.ext[k] = Math.max(L.ext[k], M.h); // (60°–120° apart)
      });
    });
  });
  return LINES;
}

interface Near { d: number; li: number; s: number; x: number; z: number; tx: number; tz: number; h: number }
const NONE: Near = { d: Infinity, li: -1, s: 0, x: 0, z: 0, tx: 1, tz: 0, h: 0 };
/** The nearest point on the paths' centre lines within PAD (`skip`: not on that path; `before`: only paths laid before it). */
function nearest(x: number, z: number, skip = -1, before = Infinity): Near {
  const ls = lines(), list = segGrid.get(gkey(Math.floor(x / GC), Math.floor(z / GC)));
  let best = NONE;
  if (list) for (const e of list) {
    const li = Math.floor(e / 100000), i = e % 100000;
    if (li === skip || li >= before) continue;
    const near = onSegment(ls[li], i, x, z);
    if (near.d < best.d) best = near;
  }
  return best;
}
function onSegment(L: Line, i: number, x: number, z: number): Near {
  const ax = L.x[i], az = L.z[i], dx = L.x[i + 1] - ax, dz = L.z[i + 1] - az, l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * t, pz = az + dz * t;
  return { d: Math.hypot(x - px, z - pz), li: LINES!.indexOf(L), s: (i + t) * L.ds, x: px, z: pz, tx: L.tx[i], tz: L.tz[i], h: L.h };
}
/**
 * Whether (x, z) lies on the stones of the path `o` was measured to (within its half width less `m`). Not past its end: a
 * path's stones stop square there (or run on by its `ext`), so a way leaving from its end, or running on past it, lays its
 * own there (taken for round, that half disc was left bare: the holes in the road).
 */
function covers(o: Near, x: number, z: number, m: number) {
  if (o.d >= o.h - m) return false;
  const L = LINES![o.li];
  for (const k of [0, 1]) {
    if (k ? o.s < L.len - 0.02 : o.s > 0.02) continue;
    const i = k ? L.x.length - 1 : 0, ox = k ? L.tx[i] : -L.tx[i], oz = k ? L.tz[i] : -L.tz[i]; // (out of it at this end)
    const dx = x - L.x[i], dz = z - L.z[i];
    return dx * ox + dz * oz < L.ext[k] - 0.05 && Math.abs(dz * ox - dx * oz) < o.h - m;
  }
  return true;
}
/** A point and direction on a path, s metres along it; past its ends, on along its ends' directions. */
function frameX(L: Line, s: number) {
  const f = frame(L, s), over = s < 0 ? s : s > L.len ? s - L.len : 0;
  return over ? { ...f, x: f.x + f.tx * over, z: f.z + f.tz * over } : f;
}
/** Distance from (x, z) to the nearest path's centre line (Infinity beyond 4.5 m). For zones.ts. */
export function footpathDist(x: number, z: number) {
  return nearest(x, z).d;
}

/**
 * The corners where the footpaths meet or cross (three ways or more): a spot in each corner between the ways out,
 * clear of every path's stones, for world/lanterns.ts to stand a lamp on. Where a way runs straight on past a path
 * that meets it, the straight side gets two, so a crossing and a meeting both have four. Not the gardens' walks
 * (they light their own).
 */
export function footpathCorners(): P2[] {
  const ls = lines(), n = FOOTPATHS.length + bridgeSpurs().flag.length; // (the gardens' walks come after these)
  // where they meet: a path's end on another, or two crossing
  const hubs: { x: number; z: number; k: number }[] = [];
  for (let li = 0; li < n; li++) {
    const L = ls[li];
    for (let i = 0; i < L.x.length; i++) {
      const o = nearest(L.x[i], L.z[i], li, n);
      if (o.d >= (i === 0 || i === L.x.length - 1 ? o.h : STEP * 0.6)) continue;
      const hub = hubs.find((c) => Math.hypot(c.x - o.x, c.z - o.z) < 3);
      if (hub) (hub.x = (hub.x * hub.k + o.x) / (hub.k + 1)), (hub.z = (hub.z * hub.k + o.z) / (hub.k + 1)), hub.k++;
      else hubs.push({ x: o.x, z: o.z, k: 1 });
    }
  }
  const out: P2[] = [], clear = H + 0.85, TAU = Math.PI * 2;
  for (const c of hubs) {
    // the ways out: along each path through it, 3 m on either way (where it goes on that far)
    const arms: number[] = [];
    for (let li = 0; li < n; li++) {
      const L = ls[li];
      let bi = -1, bd = Infinity;
      for (let i = 0; i < L.x.length; i++) { const d = Math.hypot(L.x[i] - c.x, L.z[i] - c.z); if (d < bd) (bd = d), (bi = i); }
      if (bd > L.h + 0.8) continue;
      for (const dir of [-1, 1]) {
        const j = Math.max(0, Math.min(L.x.length - 1, bi + dir * Math.round(3 / L.ds)));
        if (Math.hypot(L.x[j] - c.x, L.z[j] - c.z) < 1.5) continue;
        const a = Math.atan2(L.z[j] - c.z, L.x[j] - c.x);
        if (!arms.some((b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.5)) arms.push(a);
      }
    }
    if (arms.length < 3) continue;
    arms.sort((a, b) => a - b);
    arms.forEach((a, i) => {
      const gap = ((i + 1 < arms.length ? arms[i + 1] : arms[0] + TAU) - a + TAU) % TAU, m = Math.max(1, Math.round(gap / (Math.PI / 2)));
      for (let j = 0; j < m; j++) {
        const t = a + (gap * (j + 0.5)) / m, half = Math.max(0.45, Math.min(Math.PI / 2, gap / m / 2));
        for (let d = clear / Math.sin(half), tries = 0; tries < 10; d += 0.3, tries++) {
          const x = c.x + Math.cos(t) * d, z = c.z + Math.sin(t) * d;
          if (nearest(x, z).d < clear || WAYMARKS.some((w) => Math.hypot(x - w.x, z - w.z) < 1.6)) continue; // (further out past a signpost in its corner)
          out.push([x, z]);
          break;
        }
      }
    });
  }
  return out;
}
/** A point and direction on a path, s metres along it. */
function frame(L: Line, s: number) {
  const f = Math.max(0, Math.min(L.x.length - 1.0001, s / L.ds)), i = Math.floor(f), k = f - i;
  const tx = L.tx[i] + (L.tx[i + 1] - L.tx[i]) * k, tz = L.tz[i] + (L.tz[i + 1] - L.tz[i]) * k, tl = Math.hypot(tx, tz) || 1;
  return { x: L.x[i] + (L.x[i + 1] - L.x[i]) * k, z: L.z[i] + (L.z[i + 1] - L.z[i]) * k, tx: tx / tl, tz: tz / tl };
}
const nearTight = (L: Line, s: number) => {
  const i0 = Math.max(0, Math.floor((s - 1.6) / L.ds)), i1 = Math.min(L.x.length - 1, Math.ceil((s + 1.6) / L.ds));
  for (let i = i0; i <= i1; i++) if (L.tight[i]) return true;
  return false;
};

// ---------------------------------------------------------------- what the stones keep clear of
/** A hall's walls and platform, and its front steps (the paths end at their foot). */
const HALL_RECTS: Rect[] = HALLS.flatMap((h) => {
  const [ex, ez] = hallHalf(h), m = 0.8, sw = h.kind === 'shrine' ? 2.2 : 3.6, st = 3.7; // (porch + steps: layout.ts STAIRS)
  const body = { minX: h.x - ex - m, maxX: h.x + ex + m, minZ: h.z - ez - m, maxZ: h.z + ez + m };
  const steps = h.facing === 'east' ? { minX: h.x + ex, maxX: h.x + ex + st, minZ: h.z - sw, maxZ: h.z + sw }
    : h.facing === 'west' ? { minX: h.x - ex - st, maxX: h.x - ex, minZ: h.z - sw, maxZ: h.z + sw }
    : h.facing === 'north' ? { minX: h.x - sw, maxX: h.x + sw, minZ: h.z - ez - st, maxZ: h.z - ez }
    : { minX: h.x - sw, maxX: h.x + sw, minZ: h.z + ez, maxZ: h.z + ez + st };
  return [body, steps];
});
// (the pagodas' bases too: 多寶塔's square platform, 14 m, and the storied ones' octagonal bases, see buildings/pagodas.ts)
const PAGODA_SQUARES: Rect[] = PAGODAS.filter((p) => !p.stories).map((p) => ({ minX: p.x - 7.3, maxX: p.x + 7.3, minZ: p.z - 7.3, maxZ: p.z + 7.3 }));
const RECTS: Rect[] = [...PAVED, ...HALL_RECTS, ...PAGODA_SQUARES, ...GARDEN_WALK_STOPS.rects];
const POOLS = [
  { x: POND.x, z: POND.z, r: POND.radius + 0.6 }, { x: DRAGON_POOL.x, z: DRAGON_POOL.z, r: DRAGON_POOL.r + 1 },
  ...PAGODAS.filter((p) => p.stories).map((p) => ({ x: p.x, z: p.z, r: p.height * 0.15 + 2.1 + 0.3 })),
];
/** The garden's rounds; and the solid round things its slabs run right up to: the pool's rim, the gate tree's bed (a round's hole). */
const ROUNDS = GARDEN_ROUNDS;
const DISCS = [...GARDEN_WALK_STOPS.discs, ...ROUNDS.filter((r) => r.hole > 0).map((r) => ({ x: r.x, z: r.z, r: r.hole }))];
const inRound = (x: number, z: number, m: number) => ROUNDS.some((r) => Math.hypot(x - r.x, z - r.z) < r.r + m);
const inDisc = (x: number, z: number, m: number) => DISCS.some((d) => Math.hypot(x - d.x, z - d.z) < d.r + m);
const inRect = (x: number, z: number, r: Rect, m: number) => x > r.minX - m && x < r.maxX + m && z > r.minZ - m && z < r.maxZ + m;
const blocked = (x: number, z: number, m: number) => RECTS.some((r) => inRect(x, z, r, m));
function inWater(x: number, z: number, m: number) {
  const q = nearestRiver(x, z);
  return q.d < riverHalfWidth(q.def, q.s) + m || POOLS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + m);
}
/** The great wheels' plinths and four stairs, and the help lecterns at the stairs' feet (as lecterns.ts places them). */
const GREAT_LECTERNS = GREAT_WHEELS.flatMap((w) => [0, 1, 2, 3].map((s) => {
  const psi = (s * Math.PI) / 2, dx = Math.sin(psi), dz = -Math.cos(psi), r = w.half + 2.4, lat = 3.0;
  return { x: w.x + dx * r + dz * lat, z: w.z + dz * r - dx * lat };
}));
const onGreatWheel = (x: number, z: number) => GREAT_WHEELS.some((w) => {
  const ax = Math.abs(x - w.x), az = Math.abs(z - w.z);
  return Math.max(ax, az) < w.half + 0.4 || (Math.min(ax, az) < 2.3 && Math.max(ax, az) < w.half + 2.1);
});

// ---------------------------------------------------------------- polygons (x, z)
/** The part of a convex polygon where a·x + b·z ≤ c. */
function clip(poly: P2[], a: number, b: number, c: number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], dp = a * p[0] + b * p[1] - c, dq = a * q[0] + b * q[1] - c;
    if (dp <= 0) out.push(p);
    if (dp <= 0 !== dq <= 0) out.push([p[0] + ((q[0] - p[0]) * dp) / (dp - dq), p[1] + ((q[1] - p[1]) * dp) / (dp - dq)]);
  }
  return out;
}
/** Kept inside a circle (or outside it, `out`): cut along its tangents where the polygon crosses it furthest, a few times over. */
function toCircle(poly: P2[], cx: number, cz: number, r: number, out = false): P2[] {
  for (let pass = 0; pass < 4 && poly.length >= 3; pass++) {
    let k = -1, worst = 0.005;
    poly.forEach(([x, z], i) => {
      const over = out ? r - Math.hypot(x - cx, z - cz) : Math.hypot(x - cx, z - cz) - r;
      if (over > worst) (worst = over), (k = i);
    });
    if (k < 0) break;
    const d = Math.hypot(poly[k][0] - cx, poly[k][1] - cz) || 1, nx = (poly[k][0] - cx) / d, nz = (poly[k][1] - cz) / d, c = nx * cx + nz * cz + r;
    poly = out ? clip(poly, -nx, -nz, -c) : clip(poly, nx, nz, c);
  }
  return poly;
}
const signedArea = (poly: P2[]) => poly.reduce((a, p, i) => { const q = poly[(i + 1) % poly.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const centroid = (poly: P2[]): P2 => [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length];
/** Clear of the paving, halls, pools and the garden's stops: gone if mostly on them, else cut along the edge it's beside. */
function clearOf(poly: P2[]): P2[] | null {
  const G = 0.03;
  for (const r of RECTS) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of poly) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (z0 = Math.min(z0, z)), (z1 = Math.max(z1, z));
    if (x1 < r.minX - G || x0 > r.maxX + G || z1 < r.minZ - G || z0 > r.maxZ + G) continue;
    const [cx, cz] = centroid(poly), out = [r.minX - cx, cx - r.maxX, r.minZ - cz, cz - r.maxZ], k = out.indexOf(Math.max(...out));
    if (out[k] <= 0) return null;
    poly = k === 0 ? clip(poly, 1, 0, r.minX - G) : k === 1 ? clip(poly, -1, 0, -(r.maxX + G)) : k === 2 ? clip(poly, 0, 1, r.minZ - G) : clip(poly, 0, -1, -(r.maxZ + G));
    if (poly.length < 3) return null;
  }
  for (const p of POOLS) {
    const [cx, cz] = centroid(poly), d = Math.hypot(cx - p.x, cz - p.z);
    if (d < p.r) return null;
    if (d > p.r + 1.5) continue;
    const nx = (cx - p.x) / d, nz = (cz - p.z) / d;
    poly = clip(poly, -nx, -nz, -(nx * p.x + nz * p.z + p.r));
    if (poly.length < 3) return null;
  }
  for (const c of DISCS) {
    const [cx, cz] = centroid(poly), d = Math.hypot(cx - c.x, cz - c.z);
    if (d < c.r) return null;
    if (d > c.r + 1.5) continue;
    poly = toCircle(poly, c.x, c.z, c.r + 0.02, true);
    if (poly.length < 3) return null;
  }
  return poly;
}

// ---------------------------------------------------------------- the flagstones
/** A slab's seed: on path `li`, `s` along it, or (li -1) in round `ri`. */
interface Seed { x: number; z: number; li: number; s: number; ghost: boolean; ri?: number }
const SG = 2; // (seed grid: a slab is never more than R0 from its seed, so only seeds within 2·R0 shape it)
const R0 = 0.95, GAP = 0.055;

/** The slabs' outlines (x, z), one mosaic over all the paths. */
function flagstones(rng: Rng): P2[][] {
  const ls = lines(), seeds: Seed[] = [], grid = new Map<number, Seed[]>();
  const put = (sd: Seed) => {
    seeds.push(sd);
    const k = gkey(Math.floor(sd.x / SG), Math.floor(sd.z / SG));
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(sd);
  };
  const around = (x: number, z: number) => {
    const ix = Math.floor(x / SG), iz = Math.floor(z / SG), out: Seed[] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) out.push(...(grid.get(gkey(ix + a, iz + b)) ?? []));
    return out;
  };
  const crowded = (x: number, z: number, r: number) => around(x, z).some((o) => Math.hypot(o.x - x, o.z - z) < r);

  // seeds in rows across each path, alternately three and two on 2.2 m of width; a wider footpath more of them, the slabs
  // staying their size (4.5 m: six and five) · the gardens' walks as ever
  const across = (L: Line) => (L.h === H ? Math.max(3, Math.round((3 * H) / 1.1)) : 3);
  ls.forEach((L, li) => {
    const most = across(L);
    const [e0, e1] = L.ext; // (on past a square corner)
    for (let row = 0, s = 0.25 - e0; s < L.len - 0.1 + e1; row++, s += 0.56 + rng() * 0.14) {
      const n = row % 2 ? most - 1 : most;
      for (let k = 0; k < n; k++) {
        const ss = Math.min(L.len - 0.05 + e1, Math.max(0.05 - e0, s + (rng() - 0.5) * 0.2)), u = -L.h + (2 * L.h * (k + 0.5)) / n + (rng() - 0.5) * (0.5 / n);
        const f = frameX(L, ss), x = f.x - f.tz * u, z = f.z + f.tx * u, o = nearest(x, z, -1, li);
        if (blocked(x, z, 0.05) || (o.li >= 0 && covers(o, x, z, 0.08)) || crowded(x, z, 0.36) || inRound(x, z, -0.08) || inDisc(x, z, 0.05)) continue; // (paving, halls, an earlier path or a round laid there)
        put({ x, z, li, s: ss, ghost: inWater(x, z, 0.8) }); // (in the water: none, but it bounds its neighbours)
      }
    }
  });
  // ghosts just outside both edges, evenly spaced along the edge itself (round a bend's outside they'd spread): they
  // bound the edge slabs where they aren't simply clipped to the edge (by a junction or a tight bend)
  ls.forEach((L, li) => {
    for (const side of [-1, 1]) {
      let acc = 0, px = 0, pz = 0;
      for (let i = 0; i < L.x.length; i++) {
        const u = side * (L.h + 0.3), x = L.x[i] - L.tz[i] * u, z = L.z[i] + L.tx[i] * u;
        if (i) acc += Math.hypot(x - px, z - pz);
        (px = x), (pz = z);
        if (i && acc < 0.5) continue;
        acc = 0;
        const o = nearest(x, z);
        if (o.d < o.h + 0.12 || crowded(x, z, 0.3) || inRound(x, z, 0.12) || inDisc(x, z, 0)) continue;
        put({ x, z, li, s: i * L.ds, ghost: true });
      }
    }
    for (const k of [0, 1]) { // (round a square corner's run-on: along its sides and across its end)
      const e = L.ext[k];
      if (!e) continue;
      const pts: [number, number][] = [];
      for (let d = 0.5; d < e + 0.01; d += 0.5) pts.push([d, -(L.h + 0.3)], [d, L.h + 0.3]);
      for (let u = -(L.h + 0.3); u < L.h + 0.31; u += 0.5) pts.push([e + 0.3, u]);
      for (const [d, u] of pts) {
        const f = frameX(L, k ? L.len + d : -d), x = f.x - f.tz * u, z = f.z + f.tx * u, o = nearest(x, z);
        if (o.d < o.h + 0.12 || crowded(x, z, 0.3) || inRound(x, z, 0.12) || inDisc(x, z, 0)) continue;
        put({ x, z, li, s: k ? L.len : 0, ghost: true });
      }
    }
  });
  // the garden's rounds: rings of seeds out from the middle (or its hole), each ring turned at random; ghosts round the
  // rim where no walk runs on out of it (their own random numbers: the paths' slabs come out as before)
  const rr = mulberry32(5813);
  ROUNDS.forEach((R, ri) => {
    const r0 = R.hole ? R.hole + 0.32 : 0, r1 = R.r - 0.3, n = Math.max(1, Math.round((r1 - r0) / 0.62));
    const radii = Array.from({ length: n + (R.hole ? 1 : 0) }, (_, k) => r0 + ((r1 - r0) * (R.hole ? k : k + 1)) / n);
    if (!R.hole) radii.unshift(0);
    for (const rho of radii) {
      const m = rho < 0.01 ? 1 : Math.max(5, Math.round((2 * Math.PI * rho) / 0.68)), ph = rr() * Math.PI * 2;
      for (let k = 0; k < m; k++) {
        const a = ph + ((k + (rr() - 0.5) * 0.3) * Math.PI * 2) / m, d = rho + (m > 1 ? (rr() - 0.5) * 0.08 : 0);
        const x = R.x + Math.cos(a) * d, z = R.z + Math.sin(a) * d;
        if (blocked(x, z, 0.05) || inDisc(x, z, 0.05) || crowded(x, z, 0.3)) continue;
        put({ x, z, li: -1, ri, s: 0, ghost: false });
      }
    }
  });
  ROUNDS.forEach((R) => {
    const rho = R.r + 0.3, m = Math.ceil((2 * Math.PI * rho) / 0.5);
    for (let k = 0; k < m; k++) {
      const a = (k / m) * Math.PI * 2, x = R.x + Math.cos(a) * rho, z = R.z + Math.sin(a) * rho, o = nearest(x, z);
      if (o.d < o.h + 0.12 || inRound(x, z, 0.12) || inDisc(x, z, 0) || crowded(x, z, 0.3)) continue;
      put({ x, z, li: -1, s: 0, ghost: true });
    }
  });

  const oct: P2[] = Array.from({ length: 8 }, (_, k) => [Math.cos(((k + 0.5) * Math.PI) / 4) * R0, Math.sin(((k + 0.5) * Math.PI) / 4) * R0]);
  const slabs: P2[][] = [];
  for (const a of seeds) {
    if (a.ghost) continue;
    let poly: P2[] = oct.map(([dx, dz]) => [a.x + dx, a.z + dz]);
    for (const b of around(a.x, a.z)) {
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (b === a || d > 2 * R0 + GAP) continue;
      poly = clip(poly, dx, dz, (dx * (a.x + b.x)) / 2 + (dz * (a.z + b.z)) / 2 - (GAP / 2) * d);
      if (poly.length < 3) break;
    }
    if (poly.length < 3) continue;
    if (a.li < 0) {
      // a round's: squared to its circle, but where a walk runs on out of it
      const R = ROUNDS[a.ri!], o = nearest(a.x, a.z);
      if (o.d > o.h + 0.15) poly = toCircle(poly, R.x, R.z, R.r - rr() * 0.03);
    } else {
      const L = ls[a.li], f = frame(L, a.s), o = nearest(a.x, a.z, a.li);
      // away from junctions, rounds and tight bends: squared to the path's own edges (a little uneven)
      if (o.d > o.h + 1.6 && !nearTight(L, a.s) && !inRound(a.x, a.z, 0.3)) {
        const e = L.h - rng() * 0.05, nx = -f.tz, nz = f.tx, c = nx * f.x + nz * f.z;
        poly = clip(clip(poly, nx, nz, c + e), -nx, -nz, -c + e);
      }
      // a free end: squared off across the path (or along the end of the bridge or walkway it meets)
      for (const k of [0, 1]) {
        if (!L.free[k] || (k ? L.len - a.s : a.s) > 1.8 || poly.length < 3) continue;
        const i = k ? L.x.length - 1 : 0, e = L.into[k] ?? (k ? [L.tx[i], L.tz[i]] : [-L.tx[i], -L.tz[i]]);
        poly = clip(poly, e[0], e[1], e[0] * L.x[i] + e[1] * L.z[i] - 0.02);
      }
    }
    const kept = poly.length >= 3 ? clearOf(poly) : null;
    if (!kept || Math.abs(signedArea(kept)) < 0.045) continue;
    const [cx, cz] = centroid(kept);
    if (!inWater(cx, cz, 0.4)) slabs.push(kept);
  }
  return slabs;
}

// ---------------------------------------------------------------- the stepping stones
export interface SteppingStone { x: number; z: number; dx: number; dz: number; rs: number; ru: number; h: number }
let STONES: SteppingStone[] | null = null;
const stoneGrid = new Map<number, SteppingStone[]>();

/**
 * 踏石 out to the prayer wheels: to the foot of each great wheel's stairs that faces a path within 9 m (ending on the
 * stair's line, where the queue stands), and to each hall wheel's pavilion from the nearest path or paving. A stride
 * apart, alternately a little left and right, on a gentle curve; none on a path, the paving, a hall's steps, a wheel's
 * plinth or stairs, a help lectern or the water.
 */
export function steppingStones(): SteppingStone[] {
  if (STONES) return STONES;
  const ls = lines(), rng = mulberry32(4471), stones: SteppingStone[] = [];
  /** Where to set off from: just off the nearest path's edge, or the paving's. */
  const startFor = (px: number, pz: number): P2 => {
    let best: P2 = [Infinity, Infinity], bd = Infinity;
    ls.forEach((L) => {
      for (let i = 0; i + 1 < L.x.length; i++) {
        const q = onSegment(L, i, px, pz);
        if (q.d > bd + L.h + 0.3) continue;
        const lo = L.free[0] ? 0.9 : 0, hi = L.free[1] ? L.len - 0.9 : L.len; // (not round a free end: that's the steps or a bridge)
        const f = frame(L, Math.min(hi, Math.max(lo, q.s))), nx = -f.tz, nz = f.tx, side = (px - f.x) * nx + (pz - f.z) * nz >= 0 ? 1 : -1;
        const S: P2 = [f.x + nx * side * (L.h + 0.22), f.z + nz * side * (L.h + 0.22)], d = Math.hypot(S[0] - px, S[1] - pz);
        if (d < bd) (bd = d), (best = S);
      }
    });
    for (const r of PAVED) {
      const cx = Math.max(r.minX, Math.min(r.maxX, px)), cz = Math.max(r.minZ, Math.min(r.maxZ, pz)), d = Math.hypot(px - cx, pz - cz);
      if (d < 1e-6) continue;
      const S: P2 = [cx + ((px - cx) / d) * 0.25, cz + ((pz - cz) / d) * 0.25], ds = Math.hypot(S[0] - px, S[1] - pz);
      if (ds < bd) (bd = ds), (best = S);
    }
    return best;
  };
  const trails: { S: P2; C: P2; E: P2 }[] = [];
  for (const w of GREAT_WHEELS)
    for (let s = 0; s < 4; s++) {
      const psi = (s * Math.PI) / 2, dx = Math.sin(psi), dz = -Math.cos(psi), E: P2 = [w.x + dx * (w.half + 2.6), w.z + dz * (w.half + 2.6)];
      const S = startFor(E[0], E[1]), gap = Math.hypot(S[0] - E[0], S[1] - E[1]);
      if (gap > 9) continue; // (only the stairs that face a path)
      trails.push({ S, E, C: [E[0] + dx * gap * 0.5, E[1] + dz * gap * 0.5] }); // (arriving square to the stairs)
    }
  for (const hw of HALL_WHEELS) {
    const S = startFor(hw.x, hw.z), d = Math.hypot(S[0] - hw.x, S[1] - hw.z), E: P2 = [hw.x + ((S[0] - hw.x) / d) * 1.3, hw.z + ((S[1] - hw.z) / d) * 1.3];
    const hall = HALLS.reduce((a, b) => (Math.hypot(b.x - hw.x, b.z - hw.z) < Math.hypot(a.x - hw.x, a.z - hw.z) ? b : a));
    const mx = (S[0] + E[0]) / 2, mz = (S[1] + E[1]) / 2, len = Math.hypot(E[0] - S[0], E[1] - S[1]);
    let px = -(E[1] - S[1]) / (len || 1), pz = (E[0] - S[0]) / (len || 1);
    if (px * (mx - hall.x) + pz * (mz - hall.z) < 0) (px = -px), (pz = -pz); // (bowing away from the hall and its steps)
    trails.push({ S, E, C: [mx + px * len * 0.15, mz + pz * len * 0.15] });
  }

  for (const sp of bridgeSpurs().stones) trails.push(sp); // (and the longer bridge spurs, from the path's edge out to the bridge's end)

  const wheelBases = HALL_WHEELS.map((w) => ({ x: w.x, z: w.z })), lecterns = [...HALL_LECTERNS, ...GREAT_LECTERNS];
  const ok = (x: number, z: number) => {
    const p = nearest(x, z);
    return p.d > p.h + 0.3 && !inRound(x, z, 0.3) && !inDisc(x, z, 0.2) && !blocked(x, z, 0.2) && !onGreatWheel(x, z) && !inWater(x, z, 0.6) &&
      wheelBases.every((w) => Math.hypot(x - w.x, z - w.z) > 1.05) && lecterns.every((l) => Math.hypot(x - l.x, z - l.z) > 0.8) &&
      stones.every((o) => Math.hypot(x - o.x, z - o.z) > 0.5);
  };
  for (const { S, C, E } of trails) {
    // the curve, measured along
    const pts: P2[] = [], acc: number[] = [0];
    for (let i = 0; i <= 48; i++) {
      const t = i / 48, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
      pts.push([a * S[0] + b * C[0] + c * E[0], a * S[1] + b * C[1] + c * E[1]]);
      if (i) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    const total = acc[48];
    // from the wheel back toward the path, a stride apart (so one lies right at the wheel)
    for (let d = total, k = 0; d >= 0.4; d -= 0.62 + rng() * 0.08, k++) {
      let i = 1;
      while (i < 48 && acc[i] < d) i++;
      const f = (d - acc[i - 1]) / (acc[i] - acc[i - 1] || 1), x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, z = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f;
      const tl = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) || 1, tx = (pts[i][0] - pts[i - 1][0]) / tl, tz = (pts[i][1] - pts[i - 1][1]) / tl;
      const lat = k ? (k % 2 ? 1 : -1) * (0.07 + rng() * 0.06) : 0, yaw = (rng() - 0.5) * 0.5, c = Math.cos(yaw), s = Math.sin(yaw);
      const sx = x - tz * lat, sz = z + tx * lat;
      if (ok(sx, sz)) stones.push({ x: sx, z: sz, dx: tx * c - tz * s, dz: tz * c + tx * s, rs: 0.21 + rng() * 0.04, ru: 0.26 + rng() * 0.06, h: 0.035 + rng() * 0.015 });
    }
  }
  for (const st of stones) {
    const k = gkey(Math.floor(st.x / GC), Math.floor(st.z / GC));
    (stoneGrid.get(k) ?? stoneGrid.set(k, []).get(k)!).push(st);
  }
  return (STONES = stones);
}
/** Is a stepping stone within r of (x, z) (r up to 4)? For zones.ts. */
export function nearSteppingStone(x: number, z: number, r: number) {
  steppingStones();
  const ix = Math.floor(x / GC), iz = Math.floor(z / GC);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of stoneGrid.get(gkey(ix + a, iz + b)) ?? []) if (Math.hypot(s.x - x, s.z - z) < r) return true;
  return false;
}

// ---------------------------------------------------------------- building them
const STONE_LO = new THREE.Color(0x75716a), STONE_HI = new THREE.Color(0x8d887e);
const stoneColour = (r: Rng, min = 0) => STONE_LO.clone().lerp(STONE_HI, min + (1 - min) * r()).offsetHSL((r() - 0.5) * 0.02, (r() - 0.5) * 0.04, (r() - 0.5) * 0.03);
const CELL = 160; // (the static merge's squares)

/** Triangles for one 160 m square: positions (world), normals, colours. */
class Batch {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  push(p: number[], n: number[], c: THREE.Color) {
    this.pos.push(...p);
    this.nrm.push(...n);
    this.col.push(c.r, c.g, c.b);
  }
}

/** The flagstone footpaths and the stepping stones, in the static world (call within staticBuild). */
export function buildPaths(ctx: WorldContext) {
  const t0 = performance.now(), rng = mulberry32(2207), batches = new Map<string, Batch>();
  const batch = (x: number, z: number) => {
    const k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    return batches.get(k) ?? batches.set(k, new Batch()).get(k)!;
  };

  // slabs: a flat polygon each, on the ground as drawn (the plane of three samples of it), 3.5–5.5 cm up, a little tilted
  const slabs = flagstones(rng), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let slabTris = 0;
  for (let poly of slabs) {
    if (signedArea(poly) > 0) poly = poly.slice().reverse(); // (so the fan faces up)
    const [cx, cz] = centroid(poly), y0 = drawnHeight(cx, cz), gx = (drawnHeight(cx + 0.3, cz) - y0) / 0.3 + (rng() - 0.5) * 0.04, gz = (drawnHeight(cx, cz + 0.3) - y0) / 0.3 + (rng() - 0.5) * 0.04;
    const up = y0 + 0.035 + rng() * 0.02, col = stoneColour(rng), b = batch(cx, cz);
    const P = poly.map(([x, z]) => [x, up + gx * (x - cx) + gz * (z - cz), z]);
    n.crossVectors(e1.set(P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]), e2.set(P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2])).normalize();
    for (let i = 1; i < P.length - 1; i++) for (const v of [P[0], P[i], P[i + 1]]) b.push(v, [n.x, n.y, n.z], col);
    slabTris += P.length - 2;
  }

  // stepping stones: a low dome on a wobbly outline, each vertex on the ground (8 sides: 40 triangles)
  const stones = steppingStones(), SEG = 8, RINGS: P2[] = [[0, 0.006], [0.68, 0], [1, -0.022], [0.93, -0.075]]; // [radius, height from the top]
  for (const st of stones) {
    const wob = [2, 3].map((k) => [k, 0.03 + rng() * 0.05, rng() * 6.283]), pos: number[] = [], idx: number[] = [];
    RINGS.forEach(([f, dy], ri) => {
      for (let j = 0; j < (ri ? SEG : 1); j++) {
        const a = (j / SEG) * Math.PI * 2, rr = f * (1 + wob.reduce((s, [k, amp, ph]) => s + amp * Math.cos(k * a + ph), 0));
        const ls = Math.cos(a) * st.rs * rr, lu = Math.sin(a) * st.ru * rr, x = st.x + st.dx * ls - st.dz * lu, z = st.z + st.dz * ls + st.dx * lu;
        pos.push(x, drawnHeight(x, z) + st.h + dy, z);
      }
    });
    for (let j = 0; j < SEG; j++) idx.push(0, 1 + ((j + 1) % SEG), 1 + j);
    for (let ri = 1; ri < RINGS.length - 1; ri++) {
      const a0 = 1 + (ri - 1) * SEG, b0 = a0 + SEG;
      for (let j = 0; j < SEG; j++) {
        const j1 = (j + 1) % SEG;
        idx.push(a0 + j, b0 + j1, b0 + j, a0 + j, a0 + j1, b0 + j1);
      }
    }
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals(); // (smooth: a rounded stone)
    const nr = geo.getAttribute('normal'), col = stoneColour(rng, 0.45), b = batch(st.x, st.z);
    for (const i of idx) b.push([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], [nr.getX(i), nr.getY(i), nr.getZ(i)], col);
  }

  // one mesh per square, its origin at the square's middle (so the static merge and the culling see where it is)
  const speckle = canvasTexture(128, 128, (g) => {
    g.fillStyle = '#eeebe5';
    g.fillRect(0, 0, 128, 128);
    const r = mulberry32(3);
    for (let i = 0; i < 1400; i++) {
      const v = (196 + r() * 59) | 0;
      g.fillStyle = `rgb(${v},${v - 2},${v - 7})`;
      g.fillRect(r() * 128, r() * 128, 1 + r() * 1.6, 1 + r() * 1.6);
    }
  });
  speckle.wrapS = speckle.wrapT = THREE.RepeatWrapping;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, map: speckle, roughness: 0.92 });
  let meshes = 0, tris = 0;
  for (const [key, b] of batches) {
    const [ix, iz] = key.split(',').map(Number), ox = (ix + 0.5) * CELL, oz = (iz + 0.5) * CELL, count = b.pos.length / 3;
    const pos = new Float32Array(b.pos), uv = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      (uv[i * 2] = pos[i * 3] * 0.7), (uv[i * 2 + 1] = pos[i * 3 + 2] * 0.7); // (the speckle laid flat on the world)
      (pos[i * 3] -= ox), (pos[i * 3 + 2] -= oz);
    }
    const geo = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(pos, 3))
      .setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3))
      .setAttribute('uv', new THREE.BufferAttribute(uv, 2))
      .setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    chipKeeps(geo); // (a phone lets its page copy go once drawn: core/phoneMemory.ts)
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(ox, 0, oz);
    mesh.receiveShadow = true; // (too low to cast one worth drawing)
    mesh.name = 'footpaths';
    ctx.scene.add(mesh);
    meshes++, (tris += count / 3);
  }
  if (import.meta.env.DEV) console.info(`[paths] ${slabs.length} flagstones (${slabTris} triangles), ${stones.length} stepping stones (${tris - slabTris}), ${meshes} meshes, ${Math.round(performance.now() - t0)} ms`);
}
