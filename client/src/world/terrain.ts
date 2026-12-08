import * as THREE from 'three';
import { BASIN, FOOTPATH_HALF, FOOTPATHS, HALLS, PAVED, hallHalf, CAVE_FALLS, DRAGON_POOL, FALLS_GARDEN, FALLS_GARDEN_OFF, FALLS_LIFT, FALLS_POND, POND, TERRAIN_SIZE, caveFallsAt, caveFallsLocal, fallsPondDist } from '../config/layout';
import { fbm, lerp, noise2, smoothstep } from '../core/math';
import { shapeRidge } from './ridgeWalk';
import { groundDetail } from './groundDetail';
import { chipKeeps } from '../core/phoneMemory';
import { lookoutGround, onLookout, onLookoutTop } from './fallsLookout';
import { cliffTempleGround, onCliffTemple, onCliffTempleTop } from './cliffTemple';
import { footprint as caveFallsFootprint, landAt as caveFallsLand, patchSink, POOL_LEVEL as FALLS_POOL_LEVEL } from './caveFalls';
import { RIVERS, type RiverDef } from '../config/layout';
import { asPlanted, nearestOn, nearestOnStream, nearestRiver, nearestRiverNow, nearStream, riverFrame, riverHalfWidth, riverLength } from './stream';

/**
 * Valley floor is flat; the ring of mountains rises beyond BASIN.radius.
 * Mountains are lower to the south so the view behind the spawn opens into a distant valley.
 */
export function terrainHeight(x: number, z: number) {
  const base = baseHeight(x, z), q = nearestRiverNow(x, z);
  const hw = riverHalfWidth(q.def, q.s);
  return q.d < hw + BANK_OUT ? bankHeight(q.d, hw, riverLevelAt(q.def, q.s, x, z), base) : base;
}

/**
 * The land as the valley was planted on it: before the falls were raised and their garden dug. The scatter of trees and
 * rocks decides by this ground (how steep, how high), so that the garden moved none of them (zones.ts builtSince);
 * what it plants stands on the ground as it is.
 */
export function plantedTerrainHeight(x: number, z: number) {
  asPlanted.on = true;
  try { return terrainHeight(x, z); } finally { asPlanted.on = false; }
}

/** The land before the rivers' own banks are cut into it (the valley, the ridge terrace, the swales and the ravine). */
function baseHeight(x: number, z: number) {
  return shapeRidge(x, z, rawTerrainHeight(x, z));
}

// ---- river banks ----
/** The lotus pond's water surface (y). */
export const POND_LEVEL = -0.45;

/** The dragon pool's water (y): a step below the release pond, as the brook runs down from one to the other. */
export const DRAGON_LEVEL = -0.86;
/** The level of the pool a river's end lies in (just under its water, so the river tucks beneath), or null. */
export function riverEndPool(def: RiverDef, end: 0 | 1): number | null {
  if (def.falls && !end) return CAVE_FALLS.y - (asPlanted.on ? FALLS_LIFT : 0) + FALLS_POOL_LEVEL; // (out of the waterfall's pool)
  const f = riverFrame(def, end ? riverLength(def) : 0);
  if (def.garden) return Math.hypot(f.x - FALLS_POND.x, f.z - FALLS_POND.z) < FALLS_POND.r + 3 ? FALLS_POND.level - 0.03 : null;
  if (Math.hypot(f.x - POND.x, f.z - POND.z) < POND.radius + 3) return POND_LEVEL - 0.03;
  if (Math.hypot(f.x - DRAGON_POOL.x, f.z - DRAGON_POOL.z) < DRAGON_POOL.r + 3) return DRAGON_LEVEL - 0.03;
  return null;
}
/** The pool a river's end lies in (not the waterfall's): its middle, and the radius its ring of stones runs at. */
const mouthPools = new Map<string, { x: number; z: number; r: number } | null>(), mouths = new Map<string, number | null>();
export function riverMouthPool(def: RiverDef, end: 0 | 1): { x: number; z: number; r: number } | null {
  const key = def.id + end;
  if (!mouthPools.has(key)) mouthPools.set(key, findMouthPool(def, end));
  return mouthPools.get(key)!;
}
function findMouthPool(def: RiverDef, end: 0 | 1): { x: number; z: number; r: number } | null {
  if (def.falls && !end) return null;
  const f = riverFrame(def, end ? riverLength(def) : 0);
  if (def.garden) return Math.hypot(f.x - FALLS_POND.x, f.z - FALLS_POND.z) < FALLS_POND.r + 3 ? { x: FALLS_POND.x, z: FALLS_POND.z, r: FALLS_POND.r } : null;
  if (Math.hypot(f.x - POND.x, f.z - POND.z) < POND.radius + 3) return { x: POND.x, z: POND.z, r: POND.radius };
  if (Math.hypot(f.x - DRAGON_POOL.x, f.z - DRAGON_POOL.z) < DRAGON_POOL.r + 3) return { x: DRAGON_POOL.x, z: DRAGON_POOL.z, r: DRAGON_POOL.r + 0.6 };
  return null;
}
/** How far from its end a river crosses its pool's rim (where it steps over a row of rocks on the ring), or null. */
export function riverMouth(def: RiverDef, end: 0 | 1): number | null {
  const key = def.id + end;
  if (!mouths.has(key)) mouths.set(key, findMouth(def, end));
  return mouths.get(key)!;
}
function findMouth(def: RiverDef, end: 0 | 1): number | null {
  const P = riverMouthPool(def, end);
  if (!P) return null;
  const L = riverLength(def);
  for (let d = 0; d < 30; d += 0.25) { const f = riverFrame(def, end ? L - d : d); if (Math.hypot(f.x - P.x, f.z - P.z) >= P.r) return d; }
  return MOUTH;
}
/** Where a river's end runs into a pool or into another river, the level it meets there; null for an end that meets nothing. */
export function riverEndMeets(def: RiverDef, end: 0 | 1): number | null {
  const p = riverEndPool(def, end);
  if (p !== null) return p;
  const f = riverFrame(def, end ? riverLength(def) : 0);
  for (const o of RIVERS) {
    if (o === def || (asPlanted.on && o.garden)) continue;
    const q = nearestOn(o, f.x, f.z);
    if (q.d < 4) return waterLevel(o, q.s) - 0.01;
  }
  return null;
}
/** Where a river runs into or out of a pool it steps over a row of rocks this far (m) from its end, falling this much. */
export const MOUTH = 3, MOUTH_STEP = 0.2;
/** Banks reach this far beyond the water's edge (m); the grass stands this high above the water. */
export const BANK_OUT = 3.2;
const FREEBOARD = 0.45, DEPTH = 0.45;

/** The water's natural level along a river, metre by metre: below the lowest grass beside it, smoothed along it. */
function naturalLevels(def: RiverDef) {
  const L = riverLength(def), n = Math.ceil(L) + 1, raw = new Float32Array(n), t = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const f = riverFrame(def, i), hw = riverHalfWidth(def, i) + 1.2;
    // (a garden channel, inside its pond's rim: the pond's own hollow isn't the channel's ground)
    if (def.garden && Math.hypot(f.x - FALLS_POND.x, f.z - FALLS_POND.z) < FALLS_POND.r + 1) { raw[i] = Infinity; continue; }
    raw[i] = Math.min(baseHeight(f.x, f.z), baseHeight(f.x + f.nx * hw, f.z + f.nz * hw), baseHeight(f.x - f.nx * hw, f.z - f.nz * hw)) - FREEBOARD;
  }
  for (let i = 0; i < n; i++) { // the lowest nearby (so no bank is ever under water), then averaged (so it runs smoothly)
    let lo = Infinity;
    for (let k = Math.max(0, i - 4); k <= Math.min(n - 1, i + 4); k++) lo = Math.min(lo, raw[k]);
    t[i] = lo;
  }
  const sm = Float32Array.from(t);
  for (let i = 0; i < n; i++) {
    let a = 0, c = 0;
    for (let k = Math.max(0, i - 5); k <= Math.min(n - 1, i + 5); k++) if (t[k] < Infinity) (a += t[k]), c++;
    sm[i] = c ? Math.min(t[i], a / c) : Infinity;
  }
  return sm;
}
/**
 * Every river's level, metre by metre, worked out for them all at once (upstream first), so water only ever runs
 * downhill: from the pool it leaves (over a row of rocks MOUTH m on, a step lower; the waterfall's stream straight
 * out), never rising, to a step above the pool it runs into (falling into it over rocks MOUTH m from its end). Where
 * a river runs into another's side, the two meet at the lower of their levels, the other easing down to it.
 */
function solveLevels() {
  const out = new Map<RiverDef, Float32Array>();
  for (const def of RIVERS) {
    if (asPlanted.on && def.garden) continue;
    const lv = naturalLevels(def), n = lv.length, from = riverEndPool(def, 0), to = riverEndPool(def, 1);
    const m0 = riverMouth(def, 0) ?? MOUTH, m1 = riverMouth(def, 1) ?? MOUTH; // (the steps lie on the pools' rims)
    if (def.garden && from === null) { // a channel led off another river: level with it where it leaves, all the way to the rocks it falls over
      const f = riverFrame(def, 0);
      for (const o of RIVERS) {
        const q = o === def || !out.has(o) ? null : nearestOn(o, f.x, f.z);
        if (!q || q.d >= 4) continue;
        const m = out.get(o)!;
        lv.fill(m[Math.min(m.length - 1, Math.round(q.s))] - 0.01);
        break;
      }
    }
    if (from !== null) for (let i = 0; i < n; i++) { // (out of the pool's basin, where the land is low, at the pool's level)
      const below = def.falls ? from : i <= m0 ? from : from - (def.drop ?? MOUTH_STEP);
      lv[i] = i <= (def.garden ? m0 + 2 : 14) ? below : Math.min(lv[i], below);
    }
    for (let i = 1; i < n; i++) lv[i] = Math.min(lv[i], lv[i - 1]);
    if (to !== null) for (let i = 0; i < n; i++) lv[i] = i > n - 1 - m1 ? to : Math.max(lv[i], to + MOUTH_STEP);
    out.set(def, lv);
  }
  for (const def of RIVERS) {
    if (!out.has(def) || riverEndPool(def, 1) !== null) continue;
    const lv = out.get(def)!, n = lv.length, f = riverFrame(def, riverLength(def));
    for (const o of RIVERS) {
      const q = o === def || !out.has(o) ? null : nearestOn(o, f.x, f.z);
      if (!q || q.d >= 4) continue;
      const m = out.get(o)!, j = Math.min(m.length - 1, Math.round(q.s)), a = lv[n - 1], w = m[j];
      if (a < w) { const j0 = Math.max(0, j - 20), w0 = m[j0]; for (let i = j0; i < m.length; i++) m[i] = Math.min(m[i], i >= j ? a : w0 + (a - w0) * ((i - j0) / (j - j0 || 1))); }
      else for (let i = Math.max(0, n - 16); i < n; i++) lv[i] = Math.min(lv[i], lv[i] + (w - lv[i]) * ((i - (n - 16)) / 15));
      break;
    }
  }
  return out;
}
/**
 * The water's level at a point by a river: as waterLevel, but where it runs into or out of a pool the step lies along
 * the pool's rim (aslant across the river, as the rim crosses it), not straight across.
 */
export function riverLevelAt(def: RiverDef, s: number, x: number, z: number) {
  const L = riverLength(def);
  for (const end of [0, 1] as const) {
    const m = riverMouth(def, end);
    if (m === null || (end ? L - s : s) > m + riverHalfWidth(def, s) + 3) continue;
    const P = riverMouthPool(def, end)!, inside = 1 - smoothstep(P.r - 0.15, P.r + 0.15, Math.hypot(x - P.x, z - P.z));
    const pool = waterLevel(def, end ? L : 0), river = waterLevel(def, end ? L - m - 0.6 : m + 0.6);
    return river + (pool - river) * inside;
  }
  return waterLevel(def, s);
}
let levels: Map<RiverDef, Float32Array> | null = null, levelsPlanted: Map<RiverDef, Float32Array> | null = null;
/** The water's level `s` m along a river. */
export function waterLevel(def: RiverDef, s: number) {
  const t = (asPlanted.on ? (levelsPlanted ??= solveLevels()) : (levels ??= solveLevels())).get(def)!;
  const i = Math.max(0, Math.min(t.length - 1, s)), i0 = Math.floor(i), i1 = Math.min(t.length - 1, i0 + 1);
  return t[i0] + (t[i1] - t[i0]) * (i - i0);
}

/**
 * Across a river, `d` m from its middle: a rounded bed under the water, a bank rising from just under the water's
 * edge to a lip above it, then easing up into the grass (`base`) by BANK_OUT beyond the edge.
 */
function bankHeight(d: number, hw: number, wl: number, base: number) {
  const bed = wl - DEPTH, edge = wl - 0.06, lip = Math.min(wl + 0.38, base);
  if (d < hw) return bed + (edge - bed) * smoothstep(hw * 0.45, hw, d);
  if (d < hw + 1.3) return edge + (lip - edge) * smoothstep(hw, hw + 1.3, d);
  return lip + (base - lip) * smoothstep(hw + 1.3, hw + BANK_OUT, d);
}

const SEG = 240, CELL = TERRAIN_SIZE / SEG, K = 5, FINE = CELL / K;
/** The terrain mesh's own vertex height: the land, sunk out of sight under the cave waterfall's finer patch. */
const meshHeight = (x: number, z: number) => {
  const h = terrainHeight(x, z), [cx, cz] = caveFallsLocal(x, z);
  return h - patchSink(cx, cz, h, (a, b) => terrainHeight(...caveFallsAt(a, b)));
};
/**
 * The mesh's squares along the rivers are drawn K×K finer, so the banks and beds are carved into the terrain itself
 * (one mesh, one surface: nothing laid over it to show a seam).
 */
let fineCells: Uint8Array | null = null;
function isFine(i: number, j: number) {
  if (i < 0 || j < 0 || i >= SEG || j >= SEG) return false;
  if (!fineCells) {
    fineCells = new Uint8Array(SEG * SEG);
    for (let a = 0; a < SEG; a++) for (let b = 0; b < SEG; b++) {
      const x = (a + 0.5) * CELL - TERRAIN_SIZE / 2, z = (b + 0.5) * CELL - TERRAIN_SIZE / 2, q = nearestRiver(x, z);
      if (q.d < riverHalfWidth(q.def, q.s) + BANK_OUT + 1 + CELL * 0.71) fineCells[a * SEG + b] = 1;
    }
  }
  return fineCells[i * SEG + j] === 1;
}
const latX = (I: number) => I * FINE - TERRAIN_SIZE / 2;
/**
 * The height of the mesh at a point of the fine lattice. On the edge of a fine square next to a plain one, it lies on
 * that square's straight edge (so there's no crack between them).
 */
function latticeHeight(I: number, J: number) {
  const oi = I % K === 0, oj = J % K === 0;
  if (oi && !oj) {
    const j = Math.floor(J / K);
    if (!isFine(I / K - 1, j) || !isFine(I / K, j)) return lerp(meshHeight(latX(I), latX(j * K)), meshHeight(latX(I), latX(j * K + K)), (J - j * K) / K);
  } else if (oj && !oi) {
    const i = Math.floor(I / K);
    if (!isFine(i, J / K - 1) || !isFine(i, J / K)) return lerp(meshHeight(latX(i * K), latX(J)), meshHeight(latX(i * K + K), latX(J)), (I - i * K) / K);
  }
  return meshHeight(latX(I), latX(J));
}
/**
 * The terrain mesh's surface exactly as drawn (its triangles, not the smooth function), so the waterfall's finer
 * patch of ground can meet it edge to edge without a crack.
 */
export function coarseHeightAt(x: number, z: number) {
  const fx = (x + TERRAIN_SIZE / 2) / CELL, fz = (z + TERRAIN_SIZE / 2) / CELL, ix = Math.floor(fx), iz = Math.floor(fz);
  const fine = isFine(ix, iz), st = fine ? 1 : K;
  const gx = fine ? (x + TERRAIN_SIZE / 2) / FINE : fx * K, gz = fine ? (z + TERRAIN_SIZE / 2) / FINE : fz * K;
  const I = fine ? Math.floor(gx) : ix * K, J = fine ? Math.floor(gz) : iz * K, u = (gx - I) / st, v = (gz - J) / st;
  const H = (a: number, b: number) => latticeHeight(a, b);
  const a = H(I, J), b = H(I, J + st), d = H(I + st, J); // (each square split a-b-d, b-c-d)
  if (u + v <= 1) return a + (d - a) * u + (b - a) * v;
  const c = H(I + st, J + st);
  return c + (b - c) * (1 - u) + (d - c) * (1 - v);
}

/**
 * By a river: damp grass, a bare earthen bank here and there (in places the grass runs right down to the water), wet
 * pebbles at the edge, a pebbly bed under the water. Laid over the ground's own colour, and gone a few metres off.
 */
const dampGrass = new THREE.Color(0x4d7034), bankEarth = new THREE.Color(0x76694a), pebble = new THREE.Color(0x8f8877), bedTone = new THREE.Color(0x5c5844);
export function riverBankTint(x: number, y: number, z: number, c: THREE.Color) {
  const q = nearestRiverNow(x, z), hw = riverHalfWidth(q.def, q.s); // (read before anything else asks: riverFrame and riverLevelAt don't)
  if (q.d > hw + 3.2) return c;
  const f = riverFrame(q.def, q.s), side = (x - f.x) * f.nx + (z - f.z) * f.nz > 0, wl = riverLevelAt(q.def, q.s, x, z);
  const above = y - wl + (noise2(x * 0.9, z * 0.9) - 0.5) * 0.3 + (noise2(x * 0.23, z * 0.23) - 0.5) * 0.4;
  const bare = 0.25 + 0.75 * smoothstep(0.3, 0.7, noise2(q.s * 0.045, side ? 3.7 : 9.1));
  const near = 1 - smoothstep(hw + 1, hw + 3, q.d);
  c.lerp(dampGrass, (1 - smoothstep(0.1, 0.6, above)) * 0.18 * near);
  c.lerp(bankEarth, (1 - smoothstep(0.05, 0.3 * bare + 0.05, above)) * bare * (0.55 + 0.35 * noise2(x * 2.3, z * 2.3)) * near);
  c.lerp(pebble, (1 - smoothstep(0, 0.12, Math.abs(above - 0.03))) * 0.55 * near);
  if (above < 0) c.lerp(bedTone, smoothstep(0, -0.2, above)).lerp(pebble, noise2(x * 4.1, z * 4.1) * 0.35);
  return c.multiplyScalar(1 + (noise2(x * 3.3, z * 3.3) - 0.5) * 0.24 * near);
}

/** The ground's colour at a point: meadow greens → forest → rock on steep or high ground; mud in hollows. */
const meadow = new THREE.Color(0x6a9a42), meadowDry = new THREE.Color(0x87a64c), forest = new THREE.Color(0x3f6b33);
const rock = new THREE.Color(0x7d7a70), mud = new THREE.Color(0x5b5038);
const wornGrass = new THREE.Color(0xa7a560), lushGrass = new THREE.Color(0x4f8a45);
let WEAR_SEGS: Float32Array | null = null;
/** 0 … 1: how trodden the grass is at a point: along the footpaths' edges, round the paved courts and at the halls' feet. */
function wearAt(x: number, z: number) {
  if (!WEAR_SEGS) {
    const s: number[] = [];
    for (const p of FOOTPATHS) for (let i = 0; i + 1 < p.length; i++) s.push(p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]);
    WEAR_SEGS = new Float32Array(s);
  }
  let d = 99;
  const S = WEAR_SEGS;
  for (let i = 0; i < S.length; i += 4) {
    const ax = S[i], az = S[i + 1], dx = S[i + 2] - ax, dz = S[i + 3] - az;
    if (x < Math.min(ax, ax + dx) - 5 || x > Math.max(ax, ax + dx) + 5 || z < Math.min(az, az + dz) - 5 || z > Math.max(az, az + dz) + 5) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t) - FOOTPATH_HALF); // (from the path's edge)
  }
  let w = 1 - smoothstep(0.2, 3.6, d);
  for (const r of PAVED) w = Math.max(w, 0.9 * (1 - smoothstep(0.3, 3.2, Math.hypot(Math.max(r.minX - x, 0, x - r.maxX), Math.max(r.minZ - z, 0, z - r.maxZ)))));
  for (const h of HALLS) {
    const [ex, ez] = hallHalf(h);
    w = Math.max(w, 0.8 * (1 - smoothstep(1, 5.5, Math.hypot(Math.max(Math.abs(x - h.x) - ex, 0), Math.max(Math.abs(z - h.z) - ez, 0)))));
  }
  return w * (0.55 + 0.45 * noise2(x * 0.7, z * 0.7)); // (ragged, not a ruled band)
}

export function groundColour(x: number, y: number, z: number, slope: number, c: THREE.Color) {
  const n = noise2(x * 0.04, z * 0.04);
  c.copy(meadow).lerp(meadowDry, n * 0.6);
  // (the park: lusher by the water and in the swales, trodden pale along the paths; the hills' own colour is kept)
  const low = 1 - smoothstep(3, 12, y), flat = 1 - smoothstep(0.1, 0.3, slope);
  if (low * flat > 0) {
    const pd = Math.hypot(x - POND.x, z - POND.z) - POND.radius;
    c.lerp(lushGrass, low * flat * 0.55 * (1 - smoothstep(2, 20, pd)));
    c.lerp(wornGrass, low * flat * 0.7 * wearAt(x, z));
  }
  c.lerp(forest, smoothstep(4, 40, y));
  c.lerp(rock, smoothstep(0.25, 0.55, slope) * 0.85 + smoothstep(90, 160, y) * 0.5);
  // (mud only under the pools' water; dry ground round them stays grass)
  if ((y < POND_LEVEL && Math.hypot(x - POND.x, z - POND.z) < POND.radius + 0.3) || (y < DRAGON_LEVEL && Math.hypot(x - DRAGON_POOL.x, z - DRAGON_POOL.z) < DRAGON_POOL.r + 0.6))
    c.lerp(mud, smoothstep(0, 0.6, (Math.hypot(x - POND.x, z - POND.z) < POND.radius + 0.3 ? POND_LEVEL : DRAGON_LEVEL) - y));
  if (!FALLS_GARDEN_OFF.pond && y < FALLS_POND.level && Math.hypot(x - FALLS_POND.x, z - FALLS_POND.z) < FALLS_POND.r * 1.3) c.lerp(mud, smoothstep(0, 0.6, FALLS_POND.level - y)); // (under its water: wherever its outline runs)
  return c;
}

// ---- the falls garden's ground (all in the falls' own frame: x across, z toward the valley) ----
/**
 * How far below the falls' own level the open ground lies: nothing at the gorge's mouth, all of FALLS_LIFT where the
 * meadow is the valley's again, falling away between (so the stream runs down through the garden).
 */
export function fallsSag(lx: number, lz: number) {
  return FALLS_LIFT * smoothstep(16, 62, Math.hypot(lx * 0.9, Math.max(0, lz - 4)));
}
/** The garden's open ground (y) before anything is shaped on it. */
const gardenSlope = (lx: number, lz: number) => CAVE_FALLS.y - fallsSag(lx, lz);
/** The level of the raked sand's bed (y): the slope's own height at its middle. */
export const FALLS_SAND_LEVEL = gardenSlope(FALLS_GARDEN.sand.lx, FALLS_GARDEN.sand.lz);
/**
 * The garden's shaping of that ground (`h`): the lotus pond's level shore and its hollow, cut into the slope above it
 * (a rocky bank its inlet falls down) and banked up below (its spill falls down the outside); the statue's mound, with
 * a ramp up the side it faces for its steps; the sand's level bed.
 */
function gardenGround(lx: number, lz: number, h: number) {
  const G = FALLS_GARDEN, P = G.pond;
  let dx = lx - P.lx, dz = lz - P.lz, d = fallsPondDist(lx, lz); // (from its middle, by its own outline: P.r at its rim)
  if (!FALLS_GARDEN_OFF.pond && d < P.r + 7) { // (the pond taken out: none of this)
    const shore = P.level + 0.42, up = smoothstep(0.55, 0.92, -dz / (Math.hypot(dx, dz) || 1)); // (1: on the uphill side, where the inlet comes down)
    h = lerp(h, shore, 1 - smoothstep(P.r + lerp(2, -0.2, up), P.r + lerp(6.5, 1.2, up), d));
    // (rockwork heaped round the inlet's lip, to hold its water till it falls)
    const [ix, iz] = G.inlet[G.inlet.length - 2], id = Math.hypot(lx - ix, lz - iz);
    h += 0.55 * Math.exp(-(id * id) / (2 * 2.2 * 2.2)) * smoothstep(P.r - 0.5, P.r + 0.4, d);
    h -= (shore - (P.level - 1.1)) * (1 - smoothstep(P.r - 2.6, P.r + 1.2, d)); // (its hollow: the waterline just inside the rim)
  }
  const M = G.mound;
  (dx = lx - M.lx), (dz = lz - M.lz), (d = Math.hypot(dx, dz));
  if (!FALLS_GARDEN_OFF.mound && d < M.r + 1.5) { // (the mound taken out: none of this)
    const s = Math.sin(M.yaw), c = Math.cos(M.yaw), along = dx * s + dz * c, across = Math.abs(dx * c - dz * s);
    const bump = M.h * (1 - smoothstep(M.top, M.r, d));
    const ramp = M.h * (1 - Math.min(1, Math.max(0, (along - M.top) / (M.r + 1 - M.top))));
    h += lerp(bump, Math.max(bump, ramp), along > 0 ? 1 - smoothstep(1.0, 1.9, across) : 0);
  }
  const S = G.sand;
  d = Math.hypot(lx - S.lx, lz - S.lz);
  if (!FALLS_GARDEN_OFF.sand && d < S.r + 3.5) h = lerp(h, FALLS_SAND_LEVEL, 1 - smoothstep(S.r + 0.6, S.r + 3.5, d));
  return h;
}

/** The ground before the ridge terrace is cut into it (what the stupa ridge is planned on). */
export function rawTerrainHeight(x: number, z: number) {
  const dx = x - BASIN.x, dz = z - BASIN.z;
  const r = Math.hypot(dx, dz);
  let h = 0;

  // Gentle meadow undulation near the rim (buildings are well inside this).
  h += smoothstep(BASIN.radius - 4, BASIN.radius + 8, r) * (noise2(x * 0.06, z * 0.06) - 0.3) * 1.2;

  // Mountains
  const az = Math.atan2(dx, dz); // 0 = south
  const southOpen = 1 - 0.55 * Math.exp(-(az * az) / 0.22);
  const ridge = fbm(x * 0.0065 + 3.1, z * 0.0065 - 7.7, 5);
  const rise = smoothstep(BASIN.radius - 5, BASIN.radius + 95, r);
  h += rise * southOpen * (18 + 120 * ridge * ridge + 30 * ridge);
  h += Math.max(0, r - (BASIN.radius + 95)) * 0.32 * southOpen;

  // Stream from the waterfall down to the pond: a ravine through the western slope
  // (so the falls are visible from the valley), then a shallow swale across the valley floor.
  if (nearStream(x, z)) {
    const q = nearestOnStream(x, z);
    const ravine = 1 - smoothstep(18, 46, q.s);
    const w = 4.5 + ravine * 8;
    const bed = 7.5 * (1 - smoothstep(0, 44, q.s)) - 0.35;
    const k = Math.exp(-(q.d * q.d) / (2 * w * w)) * smoothstep(-6, 0, q.behind);
    if (k > 0.001) h = lerp(h, Math.min(h, bed + noise2(x * 0.1, z * 0.1) * 0.4 * ravine), k);
  }

  // The other rivers: a shallow swale on the valley floor; outside it, a gorge whose bed climbs
  // upstream (water comes down into the valley) or drops downstream (water leaves it).
  const q = nearestRiverNow(x, z); // (all read in the next lines, before anything asks again)
  if (!q.def.falls && !q.def.garden && q.d < 40) { // (the garden's channels are cut by their banks alone)
    const R0 = BASIN.radius - 8;
    const out = Math.max(0, Math.hypot(q.px - BASIN.x, q.pz - BASIN.z) - R0);
    const bed = -0.35 + out * (q.s < q.len * 0.5 ? 0.16 : -0.05);
    const w = 3.6 + smoothstep(0, 45, out) * 9;
    const k = Math.exp(-(q.d * q.d) / (2 * w * w));
    if (k > 0.001) h = lerp(h, Math.min(h, bed + noise2(x * 0.1, z * 0.1) * 0.3 * smoothstep(0, 30, out)), k);
  }

  // The cave waterfall (洞瀑): a gorge cut into the mountain front, its pool, stairs and ledge (see caveFalls.ts)
  const [cx, cz] = caveFallsLocal(x, z), fw = caveFallsFootprint(cx, cz);
  if (fw > 0) {
    // (the falls stand FALLS_LIFT higher than the meadow did; the open ground below them falls away to it: fallsSag)
    const L = caveFallsLand(cx, cz), y = CAVE_FALLS.y - (asPlanted.on ? FALLS_LIFT : fallsSag(cx, cz)) + L.y;
    h = lerp(h, lerp(Math.max(h, y), y, L.cut), fw);
    if (!asPlanted.on && cz > 6) h = lerp(h, gardenGround(cx, cz, h), fw);
    if (!asPlanted.on) h = lookoutGround(cx, cz, h); // (觀瀑台, under the west wall: fallsLookout.ts)
    if (!asPlanted.on) h = cliffTempleGround(cx, cz, h); // (崖寺, a platform and stair on the east wall: cliffTemple.ts)
  }

  // Lotus pond depression
  const pd = Math.hypot(x - POND.x, z - POND.z);
  if (pd < POND.radius + 3) h -= 1.3 * (1 - smoothstep(POND.radius - 5, POND.radius + 3, pd));

  // Dragon pool basin: a flat bed under its water (the brook runs in, its outflow out)
  const dd = Math.hypot(x - DRAGON_POOL.x, z - DRAGON_POOL.z);
  if (dd < DRAGON_POOL.r + 1.5) h = lerp(h, Math.min(h, DRAGON_LEVEL - 0.8), 1 - smoothstep(DRAGON_POOL.r - 0.8, DRAGON_POOL.r + 1.5, dd));

  return h;
}

export function buildTerrain(scene: THREE.Scene) {
  // One mesh: plain squares, and K×K finer ones along the rivers (their banks carved in it); see isFine.
  const W = SEG * K + 1, verts = new Map<number, number>(), pos: number[] = [], lat: number[] = [], idx: number[] = [];
  const V = (I: number, J: number) => {
    const key = I * W + J;
    let v = verts.get(key);
    if (v === undefined) verts.set(key, (v = pos.length / 3)), pos.push(latX(I), latticeHeight(I, J), latX(J)), lat.push(I, J);
    return v;
  };
  const quad = (I: number, J: number, st: number) => { const a = V(I, J), b = V(I, J + st), c = V(I + st, J + st), d = V(I + st, J); idx.push(a, b, d, b, c, d); };
  for (let i = 0; i < SEG; i++) for (let j = 0; j < SEG; j++) {
    if (!isFine(i, j)) quad(i * K, j * K, K);
    else for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) quad(i * K + a, j * K + b, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  if ((geo.attributes.normal as THREE.BufferAttribute).getY(0) < 0) geo.setIndex(idx.reverse()), geo.computeVertexNormals(); // face up

  // Vertex colours: meadow greens → forest → rock on steep / high ground, and the rivers' banks. Read from the land
  // itself, not the mesh (sunk out of sight under the waterfall's patch).
  const n = pos.length / 3, colors = new Float32Array(n * 3), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], z = pos[i * 3 + 2], y = terrainHeight(x, z), e = lat[i * 2] % K || lat[i * 2 + 1] % K ? 1 : 2;
    const gx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e), gz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
    riverBankTint(x, y, z, groundColour(x, y, z, 1 - 1 / Math.sqrt(1 + gx * gx + gz * gz), c));
    // (the rock the lookouts and the cliff temple are cut from: their faces, ledges and stairs' cuttings rock all over,
    // only their level tops grass. Sampled here and there on a sheer face, its ledges and cuttings came out meadow
    // green, smeared down the rock between them)
    const [fx, fz] = caveFallsLocal(x, z);
    if (fx > -90 && fx < 90 && fz > -40 && fz < 30 && ((onLookout(fx, fz) && !onLookoutTop(fx, fz)) || (onCliffTemple(fx, fz) && !onCliffTempleTop(fx, fz)))) c.lerp(rock, 0.85);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  chipKeeps(geo); // (nothing reads its points after: the ground's height is terrainHeight's, not a ray's; a phone lets its page copy go once drawn, core/phoneMemory.ts)
  const mesh = new THREE.Mesh(geo, groundDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })));
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

/**
 * The skirt: a coarse ring of the same ground round the terrain's edge, so the flight in (the start screen's high
 * camera, the cloud ride down) never sees where the world ends. Purely visual: not a collision, not a raycast
 * target, and the game hides it once the player has landed. It runs out to SKIRT_HALF, past where the fog has
 * swallowed everything (FogExp2 0.0019 leaves ~0.5% of the ground at 1200 m, and the farthest edge of the ring
 * is >1100 m from the start camera on the ridge at its nearest, with the far plane at 3000).
 */
const SKIRT_HALF = 1950, SKIRT_RINGS = [540, 600, 700, 850, 1050, 1300, 1600, SKIRT_HALF], SKIRT_FINE = 240, SKIRT_COARSE = 40;
function skirtHeight(x: number, z: number) {
  const E = TERRAIN_SIZE / 2, cx = Math.max(-E, Math.min(E, x)), cz = Math.max(-E, Math.min(E, z));
  const d = Math.max(Math.abs(x), Math.abs(z)) - E, edge = terrainHeight(cx, cz), s = smoothstep(0, 260, d);
  // the edge's own height eased out into gently rolling hills that rise a little with distance
  const hills = 25 + 70 * fbm(x * 0.004 + 11.3, z * 0.004 - 4.1, 4) + d * 0.05;
  return edge * (1 - 0.5 * s) + hills * s * 0.9;
}
export function buildTerrainSkirt(scene: THREE.Scene) {
  const pos: number[] = [], idx: number[] = [], starts: number[] = [];
  const ringN = (k: number) => (k === 0 ? SKIRT_FINE : SKIRT_COARSE);
  SKIRT_RINGS.forEach((s, k) => {
    const n = ringN(k);
    starts.push(pos.length / 3);
    for (let p = 0; p < 4 * n; p++) {
      const side = Math.floor(p / n), t = ((p % n) / n) * 2 - 1;
      const x = side === 0 ? t * s : side === 1 ? s : side === 2 ? -t * s : -s, z = side === 0 ? -s : side === 1 ? t * s : side === 2 ? s : -t * s;
      pos.push(x, k === 0 ? terrainHeight(x, z) : skirtHeight(x, z), z);
    }
  });
  for (let k = 0; k + 1 < SKIRT_RINGS.length; k++) {
    const na = 4 * ringN(k), nb = 4 * ringN(k + 1), a0 = starts[k], b0 = starts[k + 1];
    const A = (i: number) => a0 + (((i % na) + na) % na), B = (j: number) => b0 + (j % nb);
    if (na === nb) {
      for (let i = 0; i < na; i++) idx.push(A(i), A(i + 1), B(i), A(i + 1), B(i + 1), B(i));
    } else {
      const m = na / nb, h = m >> 1; // each outer segment fans to m inner ones
      for (let j = 0; j < nb; j++) {
        for (let i = 0; i < m; i++) idx.push(A(j * m + i), A(j * m + i + 1), i < h ? B(j) : B(j + 1));
        idx.push(B(j), A(j * m + h), B(j + 1));
      }
    }
  }
  // face every triangle up
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ny = (pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]);
    if (ny < 0) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const n = pos.length / 3, colors = new Float32Array(n * 3), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], e = 6;
    const hf = i < SKIRT_FINE * 4 ? terrainHeight : skirtHeight;
    const gx = (hf(x + e, z) - hf(x - e, z)) / (2 * e), gz = (hf(x, z + e) - hf(x, z - e)) / (2 * e);
    groundColour(x, y, z, 1 - 1 / Math.sqrt(1 + gx * gx + gz * gz), c);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, groundDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })));
  mesh.name = 'terrainSkirt';
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}
