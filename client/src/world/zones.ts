import { hallHalf, NEWS_BOARDS, FALLS_GARDEN, FALLS_GARDEN_OFF, fallsPondDist, inFallsGarden, onFallsPatio, FLAG_LECTERNS, FLAG_POLES_TAKEN_DOWN, GREAT_WHEELS, HALL_LECTERNS, HALL_WHEELS, STUPA_LECTERNS, ABBOT, BASIN, BENCHES, BENCHES_PLANTED, FLOWER_GARDEN_PLANTED, BODHI_BELL, BODHI_TREE, DORM, DRAGON_POOL, DRAGON_SPRING, FLOWER_GARDEN, FOOTPATHS, GARDEN_LECTERN, GARDEN_PLANTED, GARDEN_ROUNDS, GARDEN_WALKS, SEED_HUT, MAP_BOARD, PAGODAS, PICNIC_TABLES, PICNIC_TABLES_PLANTED, POND_PAVILION, FLAG_TABLES, STUPA_COURT, FLAG_LINES, HALLS, INCENSE_BURNER, LANTERN_CANOPY, MOUNTAIN_GATE, ORCHARD_AS_PLANNED, ORCHARD_GROUNDS, PAVED, POND, STELE, STONE_LANTERNS, WATER_TABLES, WHEEL_ROWS, caveFallsLocal, type Rect, PERFUME_HUT, onPoolRugs } from '../config/layout';
import { FOOTPATH_HALF, nearSteppingStone } from './paths';
import { allBridges, bridgeSpurs, inBridge } from './bridgePlan';
import { occupied } from './caveFalls';
import { onLookout, onLookoutTop } from './fallsLookout';
import { onCliffTemple } from './cliffTemple';
import { smoothstep } from '../core/math';
import { onRidgeTerrace } from './ridgeWalk';
import { onStupaWalk } from './stupaWalk';
import { asPlanted as plantedRivers, nearestOnStream, nearestRiver, nearStream } from './stream';

const POLES = [...FLAG_LINES.flat().filter((a) => a.pole), ...FLAG_POLES_TAKEN_DOWN]; // (with those taken down: the valley was planted round them)

const inRect = (x: number, z: number, r: Rect, m: number) => x >= r.minX - m && x <= r.maxX + m && z >= r.minZ - m && z <= r.maxZ + m;

/** True if (x,z) is reserved for buildings, paths, water etc. — keep vegetation out. */
/** The cave waterfall's rock, pool and stairs (with a margin). */
function caveFallsTaken(x: number, z: number, margin: number) {
  const [lx, lz] = caveFallsLocal(x, z);
  return Math.hypot(lx, lz + 20) < 60 && occupied(lx, lz, margin);
}

/** How far the nearest river is (`planted`: of those the valley was planted with: not the falls garden's channels). */
function riverDist(x: number, z: number, planted: boolean) {
  if (!planted) return nearestRiver(x, z).d;
  plantedRivers.on = true;
  try { return nearestRiver(x, z).d; } finally { plantedRivers.on = false; }
}
/** In the falls garden: its pond, its channels, the raked sand and the statue's mound (where no grass grows). */
export function fallsGardenTaken(x: number, z: number, margin = 0) {
  if (!inFallsGarden(x, z, 2)) return false;
  const [lx, lz] = caveFallsLocal(x, z), G = FALLS_GARDEN;
  if (!FALLS_GARDEN_OFF.pond && fallsPondDist(lx, lz) < G.pond.r + 0.8 + margin) return true;
  if (!FALLS_GARDEN_OFF.sand && Math.hypot(lx - G.sand.lx, lz - G.sand.lz) < G.sand.r + 0.5 + margin) return true;
  if (!FALLS_GARDEN_OFF.mound && Math.hypot(lx - G.mound.lx, lz - G.mound.lz) < G.mound.top + 0.6 + margin) return true;
  if (Math.hypot(lx - G.gazebo.lx, lz - G.gazebo.lz) < G.gazebo.r + 0.6 + margin) return true;
  if (onFallsPatio(lx, lz, 0.5 + margin)) return true;
  const q = nearestRiver(x, z);
  return !!q.def.garden && q.d < q.def.halfWidth + 0.9 + margin;
}

/**
 * Ground taken by what's been built since the valley was planted: the perfume hut, and the orchard's walled grounds as
 * they are now (a seventh row of trees; the east wall further out). Its own question, apart from isReserved's, because
 * of how the valley is planted: trees, rocks, flowers and grass are scattered from one run of random numbers each, and a
 * place refused takes fewer numbers than a place taken, so reserving one more plot moves every tree drawn after it,
 * all over the valley. So the scatters play back their answers as the valley was planted (plantingRecord.ts), draw what
 * they always drew, and only then leave out what stands on ground built on since (this, and whatever isReserved holds
 * now: a hall, a path, a stream led another way).
 */
export function builtSince(x: number, z: number, margin = 1.5, orchard = true) {
  if (onStupaWalk(x, z, margin)) return true; // (the walk round the hundred and eight, and its ways up: stupaWalk.ts)
  if (Math.abs(x - PERFUME_HUT.x) < PERFUME_HUT.reach + margin && Math.abs(z - PERFUME_HUT.z) < PERFUME_HUT.reach + margin) return true; // (the perfume hut)
  if (Math.abs(x - SEED_HUT.x) < SEED_HUT.reach + margin && Math.abs(z - SEED_HUT.z) < SEED_HUT.reach + margin) return true; // (the seed hut)
  if (Math.hypot(x - GARDEN_LECTERN.x, z - GARDEN_LECTERN.z) < 1 + margin) return true; // (the gardens' lectern)
  for (const b of NEWS_BOARDS) if (Math.abs(x - b.x) < 1.8 + margin && Math.abs(z - b.z) < 1.8 + margin) return true; // (the news boards)
  for (const t of PICNIC_TABLES) if (!PICNIC_TABLES_PLANTED.includes(t) && Math.hypot(x - t.x, z - t.z) < 2.2 + margin) return true; // (a picnic table moved since)
  if (inRect(x, z, { minX: FLOWER_GARDEN.minX, maxX: FLOWER_GARDEN.maxX, minZ: FLOWER_GARDEN.minZ, maxZ: FLOWER_GARDEN_PLANTED.minZ }, Math.min(margin, 2) + 0.5)) return true; // (the flower garden's north part)
  if (inRect(x, z, { minX: FLOWER_GARDEN_PLANTED.maxX, maxX: FLOWER_GARDEN.maxX, minZ: FLOWER_GARDEN.minZ, maxZ: FLOWER_GARDEN.maxZ }, Math.min(margin, 2) + 0.5)) return true; // (and its east part: the third column of beds)
  // the falls garden: its trees, shrubs, rocks and flowers are its own, planted by hand (fallsGarden.ts); the meadow's
  // grass (`orchard` false: the grass's question) still grows on its lawns, off its water, sand and stones
  if (orchard ? inFallsGarden(x, z, Math.min(margin, 3)) : fallsGardenTaken(x, z, margin)) return true;
  if (onPoolRugs(...caveFallsLocal(x, z), Math.min(margin, 0.6))) return true; // (the carpets round the waterfall's pool: no grass through them)
  // the lookouts under the gorge's west wall, their stairs and the upper terrace (fallsLookout.ts): raised and cut since;
  // the grass keeps to their tops
  { const [lx, lz] = caveFallsLocal(x, z); if (lx > -88 && lx < -4 && lz > -18 && lz < 34 && (orchard ? onLookout(lx, lz, Math.min(margin, 3)) : onLookout(lx, lz, 0.5) && !onLookoutTop(lx, lz))) return true; }
  { const [lx, lz] = caveFallsLocal(x, z); if (lx > 20 && lx < 122 && lz > -40 && lz < 24 && onCliffTemple(lx, lz, Math.min(margin, 3))) return true; } // (the cliff temple on the gorge's east wall, its stair and its rock: cliffTemple.ts)
  const g = ORCHARD_GROUNDS;
  return orchard && inRect(x, z, { minX: g.west, maxX: g.east, minZ: g.north, maxZ: g.south }, Math.min(margin, 2)); // (the orchard, wall to wall, and a little outside)
}
/**
 * `asPlanted`: roughly as the valley was planted, not counting what builtSince lists (the scatters' question once their
 * kept answers run out: plantingRecord.ts). Otherwise all of it.
 */
export function isReserved(x: number, z: number, margin = 1.5, includeOrchard = true, asPlanted = false) {
  if (onRidgeTerrace(x, z)) return true;
  if (!asPlanted && builtSince(x, z, margin, includeOrchard)) return true;
  for (const h of HALLS) {
    // halls + stairs + porch (whichever way they face)
    const [ex, ez] = hallHalf(h);
    if (inRect(x, z, { minX: h.x - ex - 4, maxX: h.x + ex + 4, minZ: h.z - ez - 4, maxZ: h.z + ez + 4 }, margin)) return true;
  }
  for (const p of PAVED) if (inRect(x, z, p, margin)) return true;
  if (Math.hypot(x - POND.x, z - POND.z) < POND.radius + margin + 2) return true;
  for (const w of WATER_TABLES) if (Math.hypot(x - w.x, z - w.z) < 2 + margin) return true; // the water tables (取水) round the pond
  if (caveFallsTaken(x, z, margin)) return true;
  if (includeOrchard && inRect(x, z, ORCHARD_AS_PLANNED, margin + 2)) return true; // (its first six rows: the seventh is builtSince's)
  { const fg = asPlanted ? FLOWER_GARDEN_PLANTED : FLOWER_GARDEN; if (inRect(x, z, { minX: fg.minX - 4, maxX: fg.maxX, minZ: fg.minZ, maxZ: fg.maxZ + 3 }, margin + 1.5)) return true; } // the flower garden (and its way in from the bridge, the gap to the orchard)
  if (Math.hypot(x - BODHI_TREE.x, z - BODHI_TREE.z) < 6 + margin) return true;
  if (Math.hypot(x - BODHI_BELL.x, z - BODHI_BELL.z) < 4.5 + margin) return true;
  if (Math.abs(x - MOUNTAIN_GATE.x) < MOUNTAIN_GATE.width && Math.abs(z - MOUNTAIN_GATE.z) < 2 + margin) return true;
  for (const b of asPlanted ? BENCHES_PLANTED : BENCHES) if (Math.hypot(x - b.x, z - b.z) < 1.4 + margin * 0.5) return true;
  for (const p of POLES) if (Math.hypot(x - p.x, z - p.z) < 0.8 + margin * 0.5) return true;
  for (const [lx, lz] of STONE_LANTERNS) if (Math.hypot(x - lx, z - lz) < 0.9 + margin * 0.5) return true;
  if (Math.abs(x - MAP_BOARD.x) < 1.2 + margin && Math.abs(z - MAP_BOARD.z) < 2.2 + margin) return true;
  const sc = STUPA_COURT;
  if (Math.abs(x - sc.x) < sc.half + 2 + margin && Math.abs(z - sc.z) < sc.half + 2 + margin) return true;
  for (const p of PAGODAS) if (Math.hypot(x - p.x, z - p.z) < 8 + margin) return true;
  if (Math.hypot(x - ABBOT.x, z - ABBOT.z) < 8 + margin || inRect(x, z, DORM, margin + 1)) return true;
  if (Math.hypot(x - DRAGON_POOL.x, z - DRAGON_POOL.z) < DRAGON_POOL.r + 2.5 + margin || Math.hypot(x - DRAGON_SPRING.x, z - DRAGON_SPRING.z) < 3 + margin) return true;
  if (inRect(x, z, { minX: POND_PAVILION.walkX0 - 3, maxX: POND_PAVILION.walkX1, minZ: POND_PAVILION.z - 4, maxZ: POND_PAVILION.z + 4 }, margin)) return true;
  if (FOOTPATHS.some((p) => distToPolyline(p, x, z) < FOOTPATH_HALF + 0.6 + margin * 0.5)) return true;
  // the flower garden's and the orchard's walks and their rounds (flagstones too: paths.ts), the orchard's included
  // (as planted: the old orchard's, GARDEN_PLANTED)
  if ((asPlanted ? GARDEN_PLANTED.walks : GARDEN_WALKS).some((w) => distToPolyline(w.pts, x, z) < w.half + 0.6 + margin * 0.5)) return true;
  if ((asPlanted ? GARDEN_PLANTED.rounds : GARDEN_ROUNDS).some((r) => Math.hypot(x - r.x, z - r.z) < r.r + 0.6 + margin * 0.5)) return true;
  if (nearSteppingStone(x, z, Math.min(4, 0.6 + margin * 0.4))) return true;
  for (const t of FLAG_TABLES) if (Math.abs(x - t.x) < t.reach + margin && Math.abs(z - t.z) < t.reach + margin) return true; // (the tea hut and the open flag tables)
  for (const t of asPlanted ? PICNIC_TABLES_PLANTED : PICNIC_TABLES) if (Math.hypot(x - t.x, z - t.z) < 2.2 + margin) return true;
  for (const w of HALL_WHEELS) if (Math.hypot(x - w.x, z - w.z) < 1.4 + margin) return true;
  for (const l of STUPA_LECTERNS) if (Math.hypot(x - l.x, z - l.z) < 1 + margin) return true;
  for (const l of HALL_LECTERNS) if (Math.hypot(x - l.x, z - l.z) < 1 + margin) return true;
  for (const l of FLAG_LECTERNS) if (Math.hypot(x - l.x, z - l.z) < 1 + margin) return true;
  for (const b of allBridges()) {
    if (Math.hypot(x - b.x, z - b.z) > b.length / 2 + 6 + margin) continue;
    const { u, v } = inBridge(b, x, z); // (the deck, its approaches and the pavilion's eaves)
    if (Math.abs(u) < b.length / 2 + 2.2 + margin && Math.abs(v) < 3.6 + margin) return true;
  }
  for (const p of bridgeSpurs().flag) if (distToPolyline(p, x, z) < FOOTPATH_HALF + 0.6 + margin * 0.5) return true;
  const c = LANTERN_CANOPY;
  if (inRect(x, z, { minX: -c.x - 0.5, maxX: c.x + 0.5, minZ: c.z0 - 0.5, maxZ: c.z1 + 0.5 }, margin)) return true;
  if (Math.hypot(x - INCENSE_BURNER.x, z - INCENSE_BURNER.z) < 3 + margin || Math.hypot(x - STELE.x, z - STELE.z) < 1.5 + margin) return true;
  if (riverDist(x, z, asPlanted) < 2.8 + margin) return true;
  for (const w of GREAT_WHEELS) if (Math.abs(x - w.x) < w.reach + margin && Math.abs(z - w.z) < w.reach + margin) return true;
  for (const w of WHEEL_ROWS) {
    const z1 = w.zStart + (w.count - 1) * w.spacing;
    if (inRect(x, z, { minX: w.x - 1.5, maxX: w.x + 1.5, minZ: w.zStart - 1, maxZ: z1 + 1 }, margin)) return true;
  }
  return false;
}

/** Keep trees out of the sightline from the temple to the waterfall: along the stream, widening toward the falls. */
export function inStreamVista(x: number, z: number) {
  if (caveFallsTaken(x, z, 4)) return true; // the cave waterfall's rock and pool bring their own trees
  if (!nearStream(x, z)) return false;
  const q = nearestOnStream(x, z);
  return q.behind > -2 && q.d < 6 + 12 * (1 - smoothstep(10, 70, q.s));
}

export const basinDist = (x: number, z: number) => Math.hypot(x - BASIN.x, z - BASIN.z);

export function distToPolyline(pts: [number, number][], x: number, z: number) {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
