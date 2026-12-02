import * as THREE from 'three';
import {
  ABBOT, BASIN, BODHI_BELL, BODHI_TREE, BRIDGE_APPROACH, CAVE_FALLS, DORM, DRAGON_POOL, DRAGON_SPRING, FOOT_BRIDGES, FOOTPATHS, GREAT_WHEELS, hallHalf, HALLS,
  MOUNTAIN_GATE, ORCHARD_AS_PLANNED, PAGODAS, PAVED, PLAY_RADIUS, POND, POND_PAVILION, RIVERS, STUPA_COURT, bridgeDir, bridgeEndOf, type FootBridge, type Rect,
} from '../config/layout';
import { nearestOn, nearestRiver, riverFrame, riverHalfWidth, riverLength } from './stream';
import { terrainHeight } from './terrain';

/**
 * Every footbridge: the hand-placed ones on the paths (FOOT_BRIDGES) and more along the streams, one roughly every
 * 60-80 m of stream (never within 35 m of another), each across a straight, level stretch clear of buildings, paving,
 * pools and the like, square to the flow, its deck as long as the water is wide plus a margin each side. A bridge with
 * a footpath within 25 m gets a spur to it: flagstones (short) or stepping stones (longer). All planned from the layout
 * alone (no scene), so the builders, colliders, keep-outs, paths and minimap read the same list.
 */
export type { FootBridge };
/** Half the deck's width (m): the walkable strip. */
export const BRIDGE_HALF_WIDTH = 1.15;

const MIN_GAP = 35, SPUR_MAX = 25, SPUR_FLAG = 12;
const rects = (r: Rect, m: number) => (x: number, z: number) => x > r.minX - m && x < r.maxX + m && z > r.minZ - m && z < r.maxZ + m;
const HALL_BOXES = HALLS.map((h) => { const [ex, ez] = hallHalf(h); return { minX: h.x - ex, maxX: h.x + ex, minZ: h.z - ez, maxZ: h.z + ez }; });

/** Somewhere a bridge (or its spur) shouldn't be: halls, paving, courts, pools, the pagodas, the great wheels, the falls and so on. */
function reserved(x: number, z: number, m: number) {
  if (Math.hypot(x - BASIN.x, z - BASIN.z) > PLAY_RADIUS - 14) return true;
  for (const r of HALL_BOXES) if (rects(r, 12 + m)(x, z)) return true;
  for (const r of PAVED) if (rects(r, 5 + m)(x, z)) return true;
  if (rects(ORCHARD_AS_PLANNED, 4 + m)(x, z) || rects(DORM, 8 + m)(x, z)) return true;
  if (Math.hypot(x - POND.x, z - POND.z) < POND.radius + 10 + m) return true;
  if (Math.hypot(x - DRAGON_POOL.x, z - DRAGON_POOL.z) < DRAGON_POOL.r + 8 + m || Math.hypot(x - DRAGON_SPRING.x, z - DRAGON_SPRING.z) < 8 + m) return true;
  if (Math.hypot(x - CAVE_FALLS.x, z - CAVE_FALLS.z) < 80 + m) return true;
  if (Math.abs(x - STUPA_COURT.x) < STUPA_COURT.half + 12 + m && Math.abs(z - STUPA_COURT.z) < STUPA_COURT.half + 12 + m) return true;
  for (const p of PAGODAS) if (Math.hypot(x - p.x, z - p.z) < 18 + m) return true;
  for (const w of GREAT_WHEELS) if (Math.abs(x - w.x) < w.reach + 6 + m && Math.abs(z - w.z) < w.reach + 6 + m) return true;
  if (Math.hypot(x - ABBOT.x, z - ABBOT.z) < 14 + m || Math.hypot(x - BODHI_TREE.x, z - BODHI_TREE.z) < 9 + m || Math.hypot(x - BODHI_BELL.x, z - BODHI_BELL.z) < 8 + m) return true;
  if (Math.abs(x - MOUNTAIN_GATE.x) < MOUNTAIN_GATE.width + 6 + m && Math.abs(z - MOUNTAIN_GATE.z) < 8 + m) return true;
  if (x > POND_PAVILION.walkX0 - 8 && x < POND_PAVILION.walkX1 + 4 && Math.abs(z - POND.z) < 9) return true;
  return false;
}

export interface BridgeSpurs {
  /** Flagstone paths (like FOOTPATHS): from a bridge's end to the nearest path. */
  flag: [number, number][][];
  /** Stepping stones: from the path's edge (S) bowing through C to the bridge's end (E). */
  stones: { S: [number, number]; C: [number, number]; E: [number, number] }[];
}

let PLAN: { bridges: FootBridge[]; spurs: BridgeSpurs } | null = null;

function plan() {
  if (PLAN) return PLAN;
  const bridges: FootBridge[] = [...FOOT_BRIDGES];
  const near = (x: number, z: number, d: number) =>
    bridges.some((b) => Math.hypot(b.x - x, b.z - z) < d);
  const tangent = (def: (typeof RIVERS)[number], s: number) => {
    const a = riverFrame(def, s - 6), b = riverFrame(def, s + 6), l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return [(b.x - a.x) / l, (b.z - a.z) / l];
  };
  for (const def of RIVERS) {
    if (def.falls) continue; // (the cave stream: its one crossing is in FOOT_BRIDGES; the falls' rock and stairs)
    const L = riverLength(def);
    const marks = FOOT_BRIDGES.map((b) => nearestOn(def, b.x, b.z)).filter((q) => q.d < 6).map((q) => q.s).sort((a, b) => a - b);
    let prev = 0, k = 0;
    for (let s = 18; s < L - 18; s += 2.5) {
      for (const m of marks) if (m <= s) prev = Math.max(prev, m);
      if (s - prev < 62 + ((k * 7) % 5) * 4) continue; // (60-80 m apart, a little uneven)
      const f = riverFrame(def, s), [tx, tz] = tangent(def, s);
      // straight: the flow 6 m either side agrees with itself
      const a = riverFrame(def, s - 7), b = riverFrame(def, s + 7);
      const l1 = Math.hypot(f.x - a.x, f.z - a.z) || 1, l2 = Math.hypot(b.x - f.x, b.z - f.z) || 1;
      if (((f.x - a.x) * (b.x - f.x) + (f.z - a.z) * (b.z - f.z)) / (l1 * l2) < 0.97) continue;
      let hw = 0;
      for (let d = -5; d <= 5; d += 2.5) hw = Math.max(hw, riverHalfWidth(def, s + d));
      const length = Math.ceil((2 * hw + 3.6) * 2) / 2;
      const nx = -tz, nz = tx, yaw = Math.atan2(-nz, nx), cand: FootBridge = { x: f.x, z: f.z, yaw, length };
      if (near(f.x, f.z, MIN_GAP)) continue;
      const half = length / 2 + BRIDGE_APPROACH;
      if ([-1, 0, 1].some((e) => reserved(f.x + nx * half * e, f.z + nz * half * e, 0))) continue;
      // level banks: both ends at about the same height, and flat enough beyond them for the approach
      const h = [-1, 1].map((e) => terrainHeight(f.x + nx * half * e, f.z + nz * half * e));
      const edge = [-1, 1].map((e) => [-1.1, 1.1].map((w) => terrainHeight(f.x + nx * half * e - nz * w, f.z + nz * half * e + nx * w)));
      const out = [-1, 1].map((e) => terrainHeight(f.x + nx * (half + 2) * e, f.z + nz * (half + 2) * e));
      if (Math.abs(h[0] - h[1]) > 0.35 || Math.max(...h) > 1.5 || edge.some(([p, q]) => Math.abs(p - q) > 0.3) || out.some((o, i) => Math.abs(o - h[i]) > 0.7)) continue;
      // each end clear of any other water
      if ([-1, 1].some((e) => { const q = nearestRiver(f.x + nx * half * e, f.z + nz * half * e); return q.d < riverHalfWidth(q.def, q.s) + 0.8; })) continue;
      bridges.push(cand);
      prev = s;
      k++;
    }
  }

  // spurs to the nearest footpath
  const samples: [number, number][] = [];
  for (const p of FOOTPATHS) {
    if (p.length < 2) continue;
    const curve = new THREE.CatmullRomCurve3(p.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    for (const v of curve.getSpacedPoints(Math.max(2, Math.ceil(curve.getLength())))) samples.push([v.x, v.z]);
  }
  const spurs: BridgeSpurs = { flag: [], stones: [] };
  for (const b of bridges.slice(FOOT_BRIDGES.length)) {
    let best: { e: [number, number]; p: [number, number]; d: number } | null = null;
    for (const side of [-1, 1] as const) {
      const e = bridgeEndOf(b, side);
      for (const p of samples) {
        const d = Math.hypot(p[0] - e[0], p[1] - e[1]);
        if (!best || d < best.d) best = { e, p, d };
      }
    }
    if (!best || best.d > SPUR_MAX || best.d < 2.5) continue;
    const { e, p, d } = best;
    // clear all the way: no water, no halls or paving, no other bridge's deck
    let clear = true;
    for (let t = 0.1; t < 1 && clear; t += 0.1) {
      const x = e[0] + (p[0] - e[0]) * t, z = e[1] + (p[1] - e[1]) * t, q = nearestRiver(x, z);
      if (q.d < riverHalfWidth(q.def, q.s) + 1.6 || reserved(x, z, -6) || bridges.some((o) => o !== b && Math.hypot(o.x - x, o.z - z) < o.length / 2 + 2)) clear = false;
    }
    if (!clear) continue;
    if (d <= SPUR_FLAG) spurs.flag.push([e, p]);
    else {
      const ux = (e[0] - p[0]) / d, uz = (e[1] - p[1]) / d, S: [number, number] = [p[0] + ux * 1.4, p[1] + uz * 1.4];
      const mx = (S[0] + e[0]) / 2, mz = (S[1] + e[1]) / 2, bow = Math.hypot(e[0] - S[0], e[1] - S[1]) * 0.12;
      spurs.stones.push({ S, C: [mx - uz * bow, mz + ux * bow], E: e });
    }
  }
  return (PLAN = { bridges, spurs });
}

/** Every footbridge in the park. */
export const allBridges = () => plan().bridges;
export const bridgeSpurs = () => plan().spurs;

/** A world point in a bridge's own frame: `u` along it (the way across), `v` across it. */
export function inBridge(b: FootBridge, x: number, z: number) {
  const [dx, dz] = bridgeDir(b), ox = x - b.x, oz = z - b.z;
  return { u: ox * dx + oz * dz, v: oz * dx - ox * dz };
}
/** A bridge's own point (u along, v across) in the world. */
export function bridgePoint(b: FootBridge, u: number, v: number): [number, number] {
  const [dx, dz] = bridgeDir(b);
  return [b.x + u * dx - v * dz, b.z + u * dz + v * dx];
}
