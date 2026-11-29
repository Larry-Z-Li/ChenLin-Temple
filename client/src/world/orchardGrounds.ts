import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, cylinder, mat } from '../buildings/materials';
import { plaster } from '../buildings/plaster';
import { surface } from '../buildings/surfaces';
import { FLOWER_GARDEN as G, FLOWER_GARDEN_GATES, GARDEN_FORK, GARDEN_WALKS, ORCHARD_GROUNDS as OG } from '../config/layout';
import { FRUIT_TYPES, THEME, type FruitType } from '../config/theme';
import type { WorldContext } from '../core/context';
import { mulberry32, range } from '../core/math';
import { buildFlowerBeds, type FlowerBed } from './flowerBeds';
import { addLamp } from './lightPool';
import { haloPoints, nightGlow } from './nightGlow';

const WALL_H = 0.6, WALL_T = 0.4; // (the flower garden's wall)
const { bedR: BED_R, ringW: RING_W } = OG; // the trees' beds: mulch, and the stone ring round it
const { border: BORDER, eastBorder: EAST_BORDER, northBorder: NORTH_BORDER } = OG; // the borders' depths (east: flowers only, narrow; north: under the garden's wall)
const HEDGE = 0.6; // the west and south borders: a low flowering hedge against the wall, flowers in front

export interface OrchardTree { x: number; z: number; type: FruitType }

/**
 * The orchard's grounds, so it and the flower garden read as one walled garden: the garden's low stone-and-plaster wall
 * with its tiled coping carried on round the orchard's west, south and east sides (the garden's own south wall closes it
 * on the north, its south gate opening straight in) and a gate in the west wall beside the orchard sign facing the
 * bridge. Inside, each tree stands in a round mulch bed in a low stone ring, the gate's tree with a pair of stone
 * lanterns either side. The walks are flagstones as the footpaths are (GARDEN_WALKS, GARDEN_ROUNDS: world/paths.ts lays
 * them): from the bridge forking to the west gate and the garden's moon gate, the cross walk along the first alley to a
 * bench at the east wall, the long walk down the middle alley to a bench at the south wall, a round at each of the
 * orchard's path lanterns on them and one round the gate's tree. Flower borders (stone-edged, buildFlowerBeds) run along
 * the walls; baskets of picked fruit, a ladder against a tree and a few windfalls under the trees.
 *
 * Built inside the static build (merged with the garden's walls: the same materials); the borders' flowers are one
 * instanced set (12 draws). Uses its own random numbers, never the vegetation's (its sequence places the flowers and
 * grass after the orchard).
 */
export function buildOrchardGrounds(ctx: WorldContext, trees: OrchardTree[]) {
  if (!trees.length) return;
  const h = (x: number, z: number) => ctx.ground.heightAt(x, z);
  const rng = mulberry32(51723);
  const rimStone = surface('stone', THEME.platformStone), plain = plaster();
  const tiles = mat(THEME.roof, { roughness: 0.75 });

  // ---- the plan (ORCHARD_GROUNDS): the trees' grid, the walls round it, the walks along its alleys
  const uniq = (v: number[]) => [...new Set(v.map((a) => Math.round(a * 1000) / 1000))].sort((a, b) => a - b);
  const xs = uniq(trees.map((t) => t.x)), zs = uniq(trees.map((t) => t.z));
  const { west: WX, east: EX, north: NZ, south: SZ, walkZ, alleyX, face } = OG; // (walls: west, east, north (the garden's south wall), south)
  const gateZ = walkZ; // (the west gate opens onto the cross walk)
  const wFront = WX + face + BORDER, eFront = EX - face - EAST_BORDER, sFront = SZ - face - BORDER, nBack = NZ + face, nFront = nBack + NORTH_BORDER;
  const gateX = FLOWER_GARDEN_GATES.south.x;
  const lanterns: [number, number][] = [[gateX - 3.4, NZ + 1.05], [gateX + 3.4, NZ + 1.05]]; // either side of the garden's south gate
  const benchE = { x: eFront - 0.75, z: walkZ, face: -Math.PI / 2 }; // facing west, down the cross walk to the gate
  const benchS = { x: alleyX, z: sFront - 0.75, face: Math.PI }; // facing north, up the long walk
  const treeAt = (col: number, row: number) => trees.find((t) => Math.abs(t.x - xs[Math.min(col, xs.length - 1)]) < 0.01 && Math.abs(t.z - zs[Math.min(row, zs.length - 1)]) < 0.01) ?? trees[0];
  const nearestTree = (x: number, z: number) => trees.reduce((a, t) => (Math.hypot(t.x - x, t.z - z) < Math.hypot(a.x - x, a.z - z) ? t : a));

  /** A mesh of world-placed geometry, its origin moved to the middle (where the static merge and the culling see it). */
  const placed = (geo: THREE.BufferGeometry, m: THREE.Material, cast = false) => {
    geo.computeBoundingBox();
    const c = geo.boundingBox!.getCenter(new THREE.Vector3());
    const mesh = new THREE.Mesh(geo.translate(-c.x, -c.y, -c.z), m);
    mesh.position.copy(c);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    ctx.scene.add(mesh);
    return mesh;
  };

  // What the grounds' beds and borders cover, to clear the valley's own scatter off them: see the end. (The walks are
  // kept clear by zones.ts, as the footpaths are.)
  const cover = { rects: [] as number[][], discs: [] as number[][] };

  // ---- the trees' beds: a low stone ring, a dome of dark mulch inside it
  const ringProfile = [[BED_R, -0.05], [BED_R + RING_W, -0.05], [BED_R + RING_W, 0.1], [BED_R + RING_W - 0.05, 0.14], [BED_R + 0.03, 0.14], [BED_R, 0.1], [BED_R, -0.05]].map(([r, y]) => new THREE.Vector2(r, y));
  const rings: THREE.BufferGeometry[] = [], mulch: THREE.BufferGeometry[] = [];
  const soil = [0x3b2a1d, 0x4a3524, 0x55402c, 0x2f2218].map((c) => new THREE.Color(c));
  for (const t of trees) {
    const y = h(t.x, t.z);
    cover.discs.push([t.x, t.z, BED_R + RING_W]);
    rings.push(new THREE.LatheGeometry(ringProfile, 26).translate(t.x, y, t.z));
    // fan: centre, two rings out to the stone; a little lumpy, each facet its own shade of soil
    const R = [0, 0.55, BED_R + 0.02], SEG = 16, pos: number[] = [], col: number[] = [];
    const pt = (ri: number, k: number) => {
      const a = (k / SEG) * Math.PI * 2 + ri * 0.2, r = R[ri];
      const x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r;
      return [x, h(x, z) + (ri === 0 ? 0.095 : ri === 1 ? 0.08 : 0.05) + (((k % SEG) * 7 + ri * 3) % 5) * 0.004, z];
    };
    const tri = (a: number[], b: number[], c: number[]) => {
      pos.push(...a, ...c, ...b); // (wound to face up)
      const s = soil[Math.floor(rng() * soil.length)];
      for (let i = 0; i < 3; i++) col.push(s.r, s.g, s.b);
    };
    for (let k = 0; k < SEG; k++) {
      tri(pt(0, 0), pt(1, k), pt(1, k + 1));
      tri(pt(1, k), pt(2, k), pt(2, k + 1));
      tri(pt(1, k), pt(2, k + 1), pt(1, k + 1));
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    mulch.push(g);
  }
  placed(mergeGeometries(rings), rimStone);
  placed(mergeGeometries(mulch), mat(0xffffff, { vertexColors: true, roughness: 1, flatShading: true }));

  // ---- the walls: stone course, plaster, tiled coping in 3 m lengths following the ground (the garden's own wall)
  const wallRun = (ax: number, az: number, bx: number, bz: number) => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / 3)), alongX = Math.abs(bx - ax) > Math.abs(bz - az);
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, l = len / n + (i < n - 1 ? 0.02 : 0.4);
      const yb = Math.min(h(x0, z0), h(x1, z1), h(cx, cz)) - 0.25;
      const [w, d] = alongX ? [l, WALL_T] : [WALL_T, l];
      ctx.scene.add(
        box(w + 0.04, 0.25 + 0.28, d + 0.04, rimStone, cx, yb, cz),
        box(w, WALL_H - 0.28 + 0.25, d, plain, cx, yb + 0.53, cz),
        box(w + (alongX ? 0 : 0.14), 0.07, d + (alongX ? 0.14 : 0), tiles, cx, yb + 0.25 + WALL_H, cz),
      );
    }
    ctx.collisions.addBox(Math.min(ax, bx) - (alongX ? 0 : WALL_T / 2), Math.max(ax, bx) + (alongX ? 0 : WALL_T / 2), Math.min(az, bz) - (alongX ? WALL_T / 2 : 0), Math.max(az, bz) + (alongX ? WALL_T / 2 : 0));
  };
  wallRun(WX, NZ, G.minX, NZ); // north-west: the garden's south wall carried on to the orchard's corner
  wallRun(WX, NZ, WX, gateZ - 1.55); // west, either side of the gate
  wallRun(WX, gateZ + 1.55, WX, SZ);
  wallRun(WX, SZ, EX, SZ); // south
  wallRun(EX, NZ, EX, SZ); // east: the garden's east wall carried on
  // the west gate: two stone posts with a tiled cap (the garden's south gate)
  for (const s of [-1, 1]) {
    const z = gateZ + s * 1.3, y = h(WX, z) - 0.2;
    ctx.scene.add(box(0.42, 1.85, 0.42, rimStone, WX, y, z), box(0.62, 0.08, 0.62, tiles, WX, y + 1.85, z), cylinder(0, 0.2, 0.22, tiles, WX, y + 1.93, z, 4));
    ctx.collisions.addBox(WX - 0.22, WX + 0.22, z - 0.22, z + 0.22);
  }

  // ---- flower borders along the walls, edged in low stone (in front; the wall behind)
  const bed = (x0: number, x1: number, z0: number, z1: number, kinds: FlowerBed['kinds'], density = 0.85): FlowerBed => ({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, kinds, density });
  const wBack = WX + face, eBack = EX - face, sBack = SZ - face, gap0 = gateZ - 1.85, gap1 = gateZ + 1.85;
  const lw = lanterns[0][0] - 0.6, le = lanterns[1][0] + 0.6;
  const beds: FlowerBed[] = [
    bed(wBack, wBack + HEDGE, nBack, gap0, ['azalea', 'hydrangea'], 0.8), bed(wBack + HEDGE, wFront, nBack, gap0, ['lavender', 'marigold']), // west, by the gate
    bed(wBack, wBack + HEDGE, gap1, sBack, ['azalea', 'hydrangea'], 0.8), bed(wBack + HEDGE, wFront, gap1, sBack, ['lavender', 'marigold', 'cosmos']),
    bed(wFront, eFront, sBack - HEDGE, sBack, ['hydrangea', 'azalea'], 0.8), bed(wFront, eFront, sFront, sBack - HEDGE, ['cosmos', 'chrysanthemum', 'marigold']), // south
    bed(eFront, eBack, nBack, sBack, ['chrysanthemum', 'lavender', 'cosmos'], 0.9), // east
    bed(wFront, lw, nBack, nFront, ['marigold', 'lavender']), // north, under the garden's wall
    bed(le, eFront, nBack, nFront, ['marigold', 'chrysanthemum']),
  ];
  buildFlowerBeds(ctx, beds);
  for (const b of beds) cover.rects.push([b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2]);
  const kerbs: [number, number, number, number][] = [ // x, z, w (along x), d (along z): on the borders' open edges
    [wFront, (nFront + gap0) / 2, 0.16, gap0 - nFront], [wFront, (gap1 + sFront) / 2, 0.16, sFront - gap1],
    [(wBack + wFront) / 2, gap0, wFront - wBack + 0.16, 0.16], [(wBack + wFront) / 2, gap1, wFront - wBack + 0.16, 0.16], // the gate's ends
    [eFront, (nFront + sFront) / 2, 0.16, sFront - nFront],
    [(wFront + eFront) / 2, sFront, eFront - wFront + 0.16, 0.16],
    [(wFront + lw) / 2, nFront, lw - wFront + 0.16, 0.16], [(le + eFront) / 2, nFront, eFront - le + 0.16, 0.16],
    [lw, (nBack + nFront) / 2, 0.16, nFront - nBack], [le, (nBack + nFront) / 2, 0.16, nFront - nBack], // the lanterns' ends
  ];
  for (const [x, z, w, d] of kerbs) {
    const alongX = w > d, len = alongX ? w : d, n = Math.max(1, Math.ceil(len / 2.5)); // (a few pieces, each following the ground)
    for (let i = 0; i < n; i++) {
      const c = -len / 2 + (i + 0.5) * (len / n), cx = alongX ? x + c : x, cz = alongX ? z : z + c;
      ctx.scene.add(box(alongX ? len / n + 0.02 : w, 0.3, alongX ? d : len / n + 0.02, rimStone, cx, h(cx, cz) - 0.12, cz));
    }
  }

  // ---- lights: two stone lanterns where the garden opens into the orchard; low stone path lights (the garden's) at
  // the west gate, the fork and the benches. (The orchard's own path lanterns stand in the walks' rounds.)
  const stoneGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.3, 0.34, 0.14, 6).translate(0, 0.07, 0),
    new THREE.CylinderGeometry(0.11, 0.13, 0.75, 6).translate(0, 0.14 + 0.375, 0),
    new THREE.CylinderGeometry(0.3, 0.26, 0.1, 6).translate(0, 0.94, 0),
    new THREE.BoxGeometry(0.36, 0.34, 0.36).translate(0, 1.16, 0),
    new THREE.ConeGeometry(0.44, 0.32, 6).translate(0, 1.49, 0),
    new THREE.SphereGeometry(0.07, 8, 6).translate(0, 1.7, 0),
  ].map((g) => (g.index ? g.toNonIndexed() : g)));
  const windowGeo = new THREE.BoxGeometry(0.372, 0.2, 0.372).translate(0, 1.16, 0);
  const lanternStone = mat(0xa29d91, { roughness: 1, flatShading: true }); // (the stone lanterns')
  const bigHalo: number[] = [], bigCol: number[] = [];
  for (const [x, z] of lanterns) {
    const y = h(x, z), s = new THREE.Mesh(stoneGeo, lanternStone), w = new THREE.Mesh(windowGeo, nightGlow.stoneWindow);
    s.position.set(x, y, z);
    w.position.set(x, y, z);
    s.castShadow = s.receiveShadow = true;
    ctx.scene.add(s, w);
    ctx.collisions.addCircle(x, z, 0.35);
    addLamp({ x, y: y + 1.16, z, color: 0xffc070, intensity: 6, range: 8, decay: 1.6, ground: true });
    bigHalo.push(x, y + 1.16, z);
    bigCol.push(1, 0.753, 0.439);
  }
  ctx.scene.add(haloPoints(bigHalo, bigCol, 2.2, 0.6));

  // the fork's light: in the crook between the two walks from the bridge (GARDEN_WALKS' first two), where it clears both
  const { x: Fx, z: Fz, ux } = GARDEN_FORK;
  const forkWalks = GARDEN_WALKS.slice(0, 2).map((w) => {
    const c = new THREE.CatmullRomCurve3(w.pts.map(([x, z]) => new THREE.Vector3(x, 0, z))); // (as paths.ts lays them)
    return { pts: c.getSpacedPoints(Math.ceil(c.getLength() / 0.4)), half: w.half };
  });
  let fork: [number, number] = [Fx + 4 * ux, Fz];
  for (let d = 1.5; d < 6; d += 0.25) {
    const x = Fx + d * ux;
    if (forkWalks.every((w) => w.pts.every((p) => Math.hypot(p.x - x, p.z - Fz) > w.half + 0.6))) {
      fork = [x + 0.4 * ux, Fz];
      break;
    }
  }
  const pathLights: [number, number][] = [[WX - 1.4, gateZ + 2.6], fork, [benchE.x, walkZ - 1.95], [alleyX + 2, benchS.z]];
  const haloPos: number[] = [], haloCol: number[] = [];
  for (const [x, z] of pathLights) {
    const y = h(x, z);
    ctx.scene.add(
      box(0.16, 0.5, 0.16, rimStone, x, y, z),
      box(0.26, 0.34, 0.26, nightGlow.paper, x, y + 0.5, z, false),
      box(0.36, 0.05, 0.36, tiles, x, y + 0.84, z, false),
      cylinder(0, 0.2, 0.12, tiles, x, y + 0.89, z, 4),
    );
    ctx.collisions.addCircle(x, z, 0.2);
    addLamp({ x, y: y + 0.67, z, color: 0xffc48a, intensity: 4, range: 6.5, decay: 1.6, ground: true });
    haloPos.push(x, y + 0.67, z);
    haloCol.push(1, 0.78, 0.5);
  }
  ctx.scene.add(haloPoints(haloPos, haloCol, 1.9, 0.6));

  // ---- benches (the park's: stone legs, a wooden seat and back), one at each walk's end looking back along it
  const bx = (w: number, hh: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, hh, d).translate(x, y + hh / 2, z);
  const legGeo = mergeGeometries([bx(0.18, 0.42, 0.46, -0.78, 0, 0), bx(0.18, 0.42, 0.46, 0.78, 0, 0)]);
  const seatGeo = mergeGeometries([bx(2, 0.07, 0.5, 0, 0.42, 0.02), bx(0.08, 0.5, 0.06, -0.78, 0.49, -0.22), bx(0.08, 0.5, 0.06, 0.78, 0.49, -0.22), bx(2, 0.16, 0.04, 0, 0.72, -0.24), bx(2, 0.1, 0.04, 0, 0.9, -0.24)]);
  const benchWood = surface('darkWood', THEME.wood);
  [benchE, benchS].forEach((b, i) => {
    const y = h(b.x, b.z);
    for (const [geo, m] of [[legGeo, rimStone], [seatGeo, benchWood]] as const) {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(b.x, y, b.z);
      mesh.rotation.y = b.face;
      mesh.castShadow = mesh.receiveShadow = true;
      ctx.scene.add(mesh);
    }
    const ax = Math.cos(b.face), az = -Math.sin(b.face), fx = Math.sin(b.face), fz = Math.cos(b.face);
    for (const s of [-0.55, 0.55]) ctx.collisions.addCircle(b.x + ax * s, b.z + az * s, 0.45);
    [-0.5, 0.5].forEach((s, k) => {
      const id = `orchard-bench-${i}-${k}`;
      ctx.seats.set(id, { id, kind: 'bench', x: b.x + ax * s - fx * 0.05, y, z: b.z + az * s - fz * 0.05, yaw: b.face + Math.PI, exit: [fx * 0.8, fz * 0.8], occupiedBy: null });
    });
  });

  // ---- harvest: baskets of picked fruit by the trees and the benches, a ladder against a tree, windfalls in the beds
  const wicker: THREE.BufferGeometry[] = [], fruit = new Map<FruitType, THREE.BufferGeometry[]>();
  const addFruit = (type: FruitType, g: THREE.BufferGeometry) => (fruit.get(type) ?? fruit.set(type, []).get(type)!).push(g.index ? g.toNonIndexed() : g);
  const ladderTree = treeAt(1, 3), harvestTree = treeAt(1, 0);
  const baskets: [number, number][] = [
    [harvestTree.x + 2.0, harvestTree.z + 1.1], [harvestTree.x + 2.4, harvestTree.z + 0.4],
    [ladderTree.x + 1.55, ladderTree.z + 1.25],
    [alleyX - 2, benchS.z], [benchE.x, walkZ + 1.95],
  ];
  const ball = new THREE.IcosahedronGeometry(0.075, 1);
  for (const [x, z] of baskets) {
    const y = h(x, z), turn = rng() * Math.PI, type = nearestTree(x, z).type;
    const at = (g: THREE.BufferGeometry) => wicker.push((g.index ? g.toNonIndexed() : g).rotateY(turn).translate(x, y, z));
    at(new THREE.CylinderGeometry(0.26, 0.2, 0.26, 12, 1, true).translate(0, 0.13, 0));
    at(new THREE.CircleGeometry(0.2, 12).rotateX(-Math.PI / 2).translate(0, 0.012, 0));
    at(new THREE.TorusGeometry(0.26, 0.022, 4, 16).rotateX(Math.PI / 2).translate(0, 0.26, 0));
    at(new THREE.TorusGeometry(0.19, 0.014, 3, 10, Math.PI).translate(0, 0.26, 0)); // the handle
    const heap: [number, number, number][] = [[0, 0.27, 0], ...Array.from({ length: 6 }, (_, k): [number, number, number] => [Math.cos(k * 1.047) * 0.13, 0.225, Math.sin(k * 1.047) * 0.13])];
    for (const [fx, fy, fz] of heap) addFruit(type, ball.clone().translate(x + fx, y + fy, z + fz));
    ctx.collisions.addCircle(x, z, 0.3);
  }
  // windfalls: one or two in each bed
  const windfall = new THREE.SphereGeometry(0.11, 8, 6).scale(1, 0.85, 1);
  for (const t of trees) {
    const n = rng() < 0.55 ? 1 : 2;
    for (let k = 0; k < n; k++) {
      const a = rng() * Math.PI * 2, r = range(rng, 0.45, 0.9), x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r;
      addFruit(t.type, windfall.clone().translate(x, h(x, z) + 0.165, z));
    }
  }
  placed(mergeGeometries(wicker), mat(0x9c6b38, { roughness: 0.95, side: THREE.DoubleSide }), true);
  for (const [type, list] of fruit) placed(mergeGeometries(list), mat(FRUIT_TYPES[type].color, { roughness: 0.5 }));
  // the ladder: leaning in from the long walk's side, its top in the leaves
  {
    const t = ladderTree, foot: [number, number] = [t.x + 1.5 * Math.sign(alleyX - t.x || 1), t.z], L = 3.0, lean = Math.asin(0.9 / L);
    const parts = [bx(0.055, L, 0.045, -0.2, 0, 0), bx(0.055, L, 0.045, 0.2, 0, 0)];
    for (let y = 0.32; y < L - 0.2; y += 0.36) parts.push(bx(0.42, 0.035, 0.035, 0, y, 0));
    const yaw = Math.atan2(-(t.x - foot[0]), -(t.z - foot[1])); // (its local -z toward the trunk)
    const ladder = new THREE.Mesh(mergeGeometries(parts).rotateX(-lean), surface('darkWood', 0x7a5a3a, { grain: 'up' }));
    ladder.position.set(foot[0], h(...foot) - 0.03, foot[1]);
    ladder.rotation.y = yaw;
    ladder.castShadow = ladder.receiveShadow = true;
    ctx.scene.add(ladder);
    ctx.collisions.addCircle(foot[0], foot[1], 0.25);
  }

  // ---- the valley's scatter (grass tufts, wild flowers: placed after this, where the orchard isn't reserved for them)
  // cleared off the beds and borders on the first frame, so no weeds stand in the mulch or among the borders
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const grow = (x: number, z: number, r: number) => ((x0 = Math.min(x0, x - r)), (x1 = Math.max(x1, x + r)), (z0 = Math.min(z0, z - r)), (z1 = Math.max(z1, z + r)));
  for (const [a, b, c, d] of cover.rects) grow(a, c, 0), grow(b, d, 0);
  for (const [x, z, r] of cover.discs) grow(x, z, r);
  const M = 0.12; // (a tuft's spread)
  const covered = (x: number, z: number) =>
    cover.rects.some(([a, b, c, d]) => x > a - M && x < b + M && z > c - M && z < d + M) ||
    cover.discs.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r + M);
  let cleared = false;
  ctx.updaters.push(() => {
    if (cleared) return;
    cleared = true;
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), none = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const root of ctx.detailMeshes) root.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (!im.isInstancedMesh || im.userData.dynamic) return;
      im.updateWorldMatrix(true, false);
      let hit = false;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, m);
        p.setFromMatrixPosition(m).applyMatrix4(im.matrixWorld);
        if (p.x < x0 - M || p.x > x1 + M || p.z < z0 - M || p.z > z1 + M || !covered(p.x, p.z)) continue;
        im.setMatrixAt(i, none);
        hit = true;
      }
      if (hit) im.instanceMatrix.needsUpdate = true;
    });
  });
}
