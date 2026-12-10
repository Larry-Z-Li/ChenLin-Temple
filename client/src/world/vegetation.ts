import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ridgePlan } from './ridgeWalk';
import { inBand } from './stupaWalk';
import { BASIN, BODHI_TREE, CHERRY_GROVE, PLAZA, spreadPoint, ALMOND_TREES, TREE_PLOT_SPOTS } from '../config/layout';
import { ORCHARD_COLS, ORCHARD_ROWS } from '../../../shared/ids';
import { type FruitType } from '../config/theme';
import type { WorldContext } from '../core/context';
import { mulberry32, pick, range, type Rng } from '../core/math';
import { plantedTerrainHeight, terrainHeight } from './terrain';
import { buildOrchardGrounds } from './orchardGrounds';
import { basinDist, builtSince, inStreamVista, isReserved as reservedNow } from './zones';
import { plantedAnswers } from './plantingRecord';

/** The scatter's question, where no answer is kept as the valley was planted (plantingRecord.ts); what's built since is left out after the drawing. */
const isReserved = (x: number, z: number, margin?: number, includeOrchard?: boolean) => reservedNow(x, z, margin, includeOrchard, true);
/** How far the ground leans from level (0 flat, 1 a wall), as the valley was planted on it. */
function tilt(x: number, z: number, e = 3) {
  const gx = (plantedTerrainHeight(x + e, z) - plantedTerrainHeight(x - e, z)) / (2 * e), gz = (plantedTerrainHeight(x, z + e) - plantedTerrainHeight(x, z - e)) / (2 * e);
  return 1 - 1 / Math.sqrt(1 + gx * gx + gz * gz);
}

// ---------- Instancing helper ----------

interface Part { geo: THREE.BufferGeometry; mat: THREE.Material; tint?: boolean; shadow?: boolean }

class Species {
  private matrices: THREE.Matrix4[] = [];
  private tints: THREE.Color[] = [];
  constructor(private parts: Part[]) {}

  add(x: number, y: number, z: number, scale: number, rotY: number, tint = new THREE.Color(1, 1, 1)) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
      new THREE.Vector3(scale, scale, scale),
    );
    this.matrices.push(m);
    this.tints.push(tint);
  }

  /**
   * One instanced mesh per part per 180 m tile (not one across the whole valley): each tile has its own bounds, so
   * the trees behind you, or beyond the draw distance (see drawDistance), aren't drawn at all.
   */
  build(scene: THREE.Scene) {
    if (!this.matrices.length) return;
    const TILE = 180, tiles = new Map<string, number[]>(), p0 = new THREE.Vector3();
    this.matrices.forEach((m, i) => {
      p0.setFromMatrixPosition(m);
      const key = `${Math.floor(p0.x / TILE)},${Math.floor(p0.z / TILE)}`;
      (tiles.get(key) ?? tiles.set(key, []).get(key)!).push(i);
    });
    for (const idx of tiles.values())
      for (const p of this.parts) {
        const mesh = new THREE.InstancedMesh(p.geo, p.mat, idx.length);
        idx.forEach((j, i) => {
          mesh.setMatrixAt(i, this.matrices[j]);
          if (p.tint) mesh.setColorAt(i, this.tints[j]);
        });
        mesh.castShadow = p.shadow ?? true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        scene.add(mesh);
      }
  }
}

const flat = (color: number, rough = 0.9) => new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true });
const white = () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true });

function merge(parts: THREE.BufferGeometry[]) {
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, s = 1) => g.scale(s, s, s).translate(x, y, z);

// ---------- Tree shapes ----------

const trunkGeo = (h = 2.4, r = 0.18) => new THREE.CylinderGeometry(r * 0.65, r, h, 6, 1, true).translate(0, h / 2, 0); // (open at both ends: the caps are in the ground and in the leaves)
const BARK = flat(0x5a3d26);

function pine() {
  return new Species([
    { geo: trunkGeo(2.2, 0.2), mat: BARK },
    {
      geo: merge([
        new THREE.ConeGeometry(1.6, 2.6, 7).translate(0, 2.6, 0),
        new THREE.ConeGeometry(1.25, 2.2, 7).translate(0, 3.9, 0),
        new THREE.ConeGeometry(0.85, 1.8, 7).translate(0, 5.0, 0),
      ]),
      mat: white(),
      tint: true,
    },
  ]);
}

function broadleaf() {
  return new Species([
    { geo: trunkGeo(2.6, 0.22), mat: BARK },
    {
      geo: merge([
        at(new THREE.IcosahedronGeometry(1.6, 0), 0, 3.4, 0),
        at(new THREE.IcosahedronGeometry(1.15, 0), 0.9, 3.9, 0.4),
        at(new THREE.IcosahedronGeometry(1.1, 0), -0.8, 3.7, -0.5),
        at(new THREE.IcosahedronGeometry(0.9, 0), 0.1, 4.6, -0.2),
      ]),
      mat: white(),
      tint: true,
    },
  ]);
}

function cypress() {
  return new Species([
    { geo: trunkGeo(1.2, 0.15), mat: BARK },
    { geo: new THREE.CylinderGeometry(0.15, 0.85, 5.4, 7).translate(0, 3.6, 0), mat: white(), tint: true },
  ]);
}

function bamboo() {
  const stalks: THREE.BufferGeometry[] = [], leaves: THREE.BufferGeometry[] = [];
  const rng = mulberry32(99);
  for (let i = 0; i < 9; i++) {
    const x = range(rng, -0.8, 0.8), z = range(rng, -0.8, 0.8), h = range(rng, 5, 7.5);
    stalks.push(new THREE.CylinderGeometry(0.045, 0.06, h, 5).translate(x, h / 2, z));
    leaves.push(at(new THREE.IcosahedronGeometry(0.55, 0), x, h - 0.3, z));
    leaves.push(at(new THREE.IcosahedronGeometry(0.4, 0), x + 0.3, h - 1.1, z - 0.2));
  }
  return new Species([
    { geo: merge(stalks), mat: flat(0x9bb55a), shadow: false },
    { geo: merge(leaves), mat: flat(0x6f9e3c) },
  ]);
}

function bush() {
  return new Species([{ geo: new THREE.IcosahedronGeometry(0.8, 0).scale(1.2, 0.75, 1.2).translate(0, 0.45, 0), mat: white(), tint: true }]);
}

// ---------- Public builders ----------

const GREENS = [0x4f7f37, 0x5d8f3c, 0x3f6e33, 0x6f9a45, 0x557d3a].map((c) => new THREE.Color(c));
const PINE_GREENS = [0x2f5a32, 0x3a6838, 0x2a4f2e].map((c) => new THREE.Color(c));
const BLOSSOM = [0xf4b6c8, 0xf7c9d6, 0xeea3bb].map((c) => new THREE.Color(c));
const MAPLE = [0xc8452c, 0xd8742a, 0xb83a30].map((c) => new THREE.Color(c));

export interface FruitSpot {
  id: string;
  type: FruitType;
  position: THREE.Vector3;
  /** Instance index within the per-type mesh (hide by scaling to 0 when picked). */
  index: number;
}

export interface Orchard {
  /** One InstancedMesh per fruit type. */
  meshes: Record<FruitType, THREE.InstancedMesh>;
  trees: { x: number; z: number; type: FruitType; spots: FruitSpot[] }[];
}

export function buildVegetation(ctx: WorldContext) {
  const rng = mulberry32(20261117);
  const planted = plantedAnswers('trees'); // (every yes or no as the valley was planted: plantingRecord.ts)
  const broad = broadleaf(); // (cherry and maple are the same shape, tinted per tree: one species, not three)
  const sp = { pine: pine(), broad, cypress: cypress(), cherry: broad, maple: broad, bamboo: bamboo(), bush: bush() };

  /** `margin`: a scattered tree's, kept off the ground as it is now by that much (what's built since it was planted). */
  const place = (s: Species, x: number, z: number, scale: number, tint?: THREE.Color, collide = true, margin?: number) => {
    const turn = rng() * Math.PI * 2;
    if (builtSince(x, z, 3) || (margin != null && reservedNow(x, z, margin))) return; // (drawn, as it always was; not planted)
    s.add(x, terrainHeight(x, z) - 0.1, z, scale, turn, tint);
    if (collide && (basinDist(x, z) < BASIN.radius + 15 || inBand(x, z))) ctx.collisions.addCircle(x, z, 0.35 * scale, false, true); // (and up between the walks round the hundred and eight, where people go now: stupaWalk.ts)
  };

  // Forest ring at the foot of the mountains, thinning up the slopes.
  for (let i = 0; i < 3000; i++) {
    const a = rng() * Math.PI * 2;
    const r = BASIN.radius - 18 + Math.pow(rng(), 1.4) * 170;
    const x = BASIN.x + Math.sin(a) * r, z = BASIN.z + Math.cos(a) * r;
    if (planted.ask(() => isReserved(x, z, 3) || inStreamVista(x, z))) continue;
    // not on the rock (steep, or high up), by the ground as the valley was planted on it: raising the falls moved no tree, see zones.ts builtSince
    const steep = 0.2 + rng() * 0.06;
    if (planted.ask(() => tilt(x, z) > steep)) continue;
    const high = 100 + rng() * 30;
    if (planted.ask(() => plantedTerrainHeight(x, z) > high)) continue;
    const roll = rng();
    if (roll < 0.5) place(sp.pine, x, z, range(rng, 0.9, 1.7), pick(rng, PINE_GREENS), true, 3);
    else if (roll < 0.75) place(sp.broad, x, z, range(rng, 0.9, 1.5), pick(rng, GREENS), true, 3);
    else if (roll < 0.9) place(sp.cypress, x, z, range(rng, 0.8, 1.3), pick(rng, PINE_GREENS), true, 3);
    else place(sp.maple, x, z, range(rng, 0.9, 1.3), pick(rng, MAPLE), true, 3);
  }

  // Scattered meadow trees and bushes inside the valley.
  for (let i = 0; i < 950; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (BASIN.radius - 12);
    const x = BASIN.x + Math.sin(a) * r, z = BASIN.z + Math.cos(a) * r;
    if (planted.ask(() => isReserved(x, z, 4) || inStreamVista(x, z))) continue;
    const roll = rng();
    if (roll < 0.3) place(sp.cherry, x, z, range(rng, 0.8, 1.1), pick(rng, BLOSSOM), true, 4);
    else if (roll < 0.45) place(sp.maple, x, z, range(rng, 0.8, 1.1), pick(rng, MAPLE), true, 4);
    else if (roll < 0.65) place(sp.broad, x, z, range(rng, 0.8, 1.2), pick(rng, GREENS), true, 4);
    else place(sp.bush, x, z, range(rng, 0.7, 1.4), pick(rng, GREENS), false, 4);
  }

  // Rows of trees down the plaza's east side (as on the site plan; the sand garden is on the west).
  for (const z of [-10, -4, 2, 8].map((d) => PLAZA.z + d))
    for (const x of [12, 20]) place(Math.abs(x) === 12 ? sp.cherry : sp.broad, x, z, Math.abs(x) === 12 ? 0.95 : 1.1, Math.abs(x) === 12 ? pick(rng, BLOSSOM) : pick(rng, GREENS));

  // 櫻花樹林: the cherry grove at the back.
  for (let k = 0; k < 70; k++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * CHERRY_GROVE.r;
    const x = CHERRY_GROVE.x + Math.cos(a) * r, z = CHERRY_GROVE.z + Math.sin(a) * r;
    if (planted.ask(() => isReserved(x, z, 1.2) || basinDist(x, z) > BASIN.radius - 3)) continue;
    place(sp.cherry, x, z, range(rng, 0.85, 1.2), pick(rng, BLOSSOM), true, 1.2);
  }

  // Groves in the open lawns so there's greenery between the buildings, as on the plan.
  const GROVES: [number, number][] = [
    [-40, 86], [40, 88], [-30, -78], [30, -78], [-82, -8], [-90, 56], [92, 52], [70, -64],
    [-48, -66], [-100, 20], [102, -30], [-30, 108], [32, 112], [-58, 92], [60, 96], [-76, -40],
    [-20, -30], [20, -30], [-25, 50], [25, 50], [-75, 30], [75, 30], [0, -75], [-40, 120], [40, 120],
  ].map(([x, z]) => spreadPoint(x, z));
  for (const [gx, gz] of GROVES)
    for (let k = 0; k < 8; k++) {
      const x = gx + range(rng, -8, 8), z = gz + range(rng, -8, 8);
      if (planted.ask(() => isReserved(x, z, 2.5) || inStreamVista(x, z))) continue;
      const roll = rng();
      if (roll < 0.3) place(sp.cherry, x, z, range(rng, 0.8, 1.15), pick(rng, BLOSSOM), true, 2.5);
      else if (roll < 0.45) place(sp.maple, x, z, range(rng, 0.8, 1.15), pick(rng, MAPLE), true, 2.5);
      else if (roll < 0.75) place(sp.broad, x, z, range(rng, 0.85, 1.3), pick(rng, GREENS), true, 2.5);
      else if (roll < 0.9) place(sp.pine, x, z, range(rng, 0.8, 1.2), pick(rng, PINE_GREENS), true, 2.5);
      else place(sp.bush, x, z, range(rng, 0.8, 1.3), pick(rng, GREENS), false, 2.5);
    }

  // Bamboo clumps behind Chengjiu Court and by the abbot's quarters.
  for (const [gx, gz] of [[-30, -70], [30, -70], [-74, -68]].map(([x, z]) => spreadPoint(x, z))) for (let k = 0; k < 6; k++) {
    const x = gx + range(rng, -6, 6), z = gz + range(rng, -4, 4);
    if (planted.ask(() => !isReserved(x, z, 0.5))) place(sp.bamboo, x, z, range(rng, 0.9, 1.2), undefined, true, 0.5);
  }
  planted.done();

  // Bodhi tree (large broadleaf) beside the Wenchang pagoda.
  place(sp.broad, BODHI_TREE.x, BODHI_TREE.z, 2.4, new THREE.Color(0x4d8a3a));

  // The mountain walk: shrubs along both edges (low near the walk, so the view from it stays open)
  // and the odd small pine or cypress well up the bank, behind where the entry camera rides (~9 m up).
  const ridge = ridgePlan();
  for (let i = 0; i < ridge.samples.length; i += 2) {
    const s = ridge.samples[i];
    const at = (o: number): [number, number] => [s.x + s.nx * o, s.z + s.nz * o];
    if (rng() < 0.7) place(sp.bush, ...at(-range(rng, 2.6, 4.2)), range(rng, 0.7, 1.2), pick(rng, GREENS), false);
    if (rng() < 0.25) place(rng() < 0.5 ? sp.cypress : sp.pine, ...at(-range(rng, 18, 26)), range(rng, 0.7, 1.0), pick(rng, PINE_GREENS), false);
    const [vx, vz] = at(range(rng, 2.8, 3.6));
    if (rng() < 0.5 && !ridge.stupas.some((st) => Math.hypot(st.x - vx, st.z - vz) < 5)) place(sp.bush, vx, vz, range(rng, 0.6, 1.0), pick(rng, GREENS), false);
  }

  new Set(Object.values(sp)).forEach((s) => s.build(ctx.scene));

  const orchard = buildOrchard(ctx, rng);
  buildFlowers(ctx, rng);
  return { orchard, almonds: buildAlmonds(ctx) };
}

/**
 * 杏仁樹: the tree garden's first row of almond trees (ALMOND_TREES): the orchard's pruned shape under a pale
 * blossom, hung with almonds in their green hulls. They're always there to pick (one in the hand at a time: the server's
 * count), so none is taken off the tree. Their own random numbers: the valley's planting stays as it was.
 */
function buildAlmonds(ctx: WorldContext): { x: number; z: number }[] {
  if (!ALMOND_TREES.length) return []; // (none stand by themselves now: almond trees are planted from seed, activities/garden.ts)
  const rng = mulberry32(60417);
  const trees = new Species([
    { geo: fruitTreeWood(), mat: BARK },
    { geo: new THREE.IcosahedronGeometry(1.5, 1).scale(1, 0.85, 1).translate(0, 2.6, 0), mat: white(), tint: true },
  ]);
  const BLOSSOM = [0xf3dfe2, 0xf0d6dc, 0xf6e7e6, 0xecd3d6].map((c) => new THREE.Color(c));
  const at: THREE.Vector3[] = [];
  for (const { x, z } of ALMOND_TREES) {
    const y = terrainHeight(x, z);
    trees.add(x, y, z, 1, rng() * 6, pick(rng, BLOSSOM));
    ctx.collisions.addCircle(x, z, 0.3, false, true);
    for (let k = 0; k < 9; k++) {
      const a = rng() * Math.PI * 2, e = range(rng, -0.4, 0.5);
      at.push(new THREE.Vector3(x + Math.cos(a) * Math.cos(e) * 1.45, y + 2.55 + Math.sin(e) * 1.2, z + Math.sin(a) * Math.cos(e) * 1.45));
    }
  }
  trees.build(ctx.scene);
  // the almonds: small pointed hulls, grey-green, each hanging its own way
  const nuts = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 8, 6).scale(0.8, 1.35, 0.72), new THREE.MeshStandardMaterial({ color: 0x9aa56f, roughness: 0.8 }), at.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  at.forEach((p, i) => nuts.setMatrixAt(i, m.compose(p, q.setFromEuler(e.set((rng() - 0.5) * 0.7, rng() * 6.28, (rng() - 0.5) * 0.7)), one)));
  nuts.castShadow = true;
  nuts.name = 'almonds';
  ctx.scene.add(nuts);
  return ALMOND_TREES.map((t) => ({ ...t }));
}

/** A pruned fruit tree's wood: a short trunk opening into three limbs up into the crown (an open-centre tree). */
function fruitTreeWood() {
  const limbs = [0, 1, 2].map((k) =>
    new THREE.CylinderGeometry(0.05, 0.085, 0.8, 5, 1, true).translate(0, 0.4, 0).rotateZ(0.62).rotateY((k * Math.PI * 2) / 3 + 0.3).translate(0, 0.92, 0),
  );
  return merge([trunkGeo(1.0, 0.16), new THREE.IcosahedronGeometry(0.12, 0).scale(1, 0.8, 1).translate(0, 0.98, 0), ...limbs]); // (a knot where they part, over the trunk's open top)
}

/** A pruned fruit tree's parts (its wood, its crown and their materials: the crown tinted a tree), for the tree garden's planted trees (activities/garden.ts). */
export const fruitTreeParts = () => ({ wood: fruitTreeWood(), bark: BARK, crown: new THREE.IcosahedronGeometry(1.5, 1).scale(1, 0.85, 1).translate(0, 2.6, 0), leaf: white(), greens: GREENS });

/**
 * The tree garden's grounds (its trees are planted by the people now: activities/garden.ts grows them in its plots).
 * The orchard that stood here had 24 trees of nine fruit: the valley's random numbers are still drawn for them, so the
 * wild flowers and grass scattered after it fall where they always did.
 */
function buildOrchard(ctx: WorldContext, rng: Rng): Orchard {
  for (let tree = 0; tree < ORCHARD_ROWS * ORCHARD_COLS; tree++) {
    rng(), pick(rng, GREENS);
    for (let k = 0; k < 9; k++) rng(), range(rng, -0.4, 0.6);
  }
  buildOrchardGrounds(ctx, TREE_PLOT_SPOTS, ALMOND_TREES); // (walls, walks, beds, borders: its own random numbers, so `rng` runs on as before)
  return { meshes: {} as Orchard['meshes'], trees: [] };
}

function buildFlowers(ctx: WorldContext, rng: Rng) {
  const PALETTES = [
    [0xffffff, 0xfff4c2], [0xf7d348, 0xf2b134], [0xe85d75, 0xf29cb0], [0x9b6bd6, 0xb79be8],
    [0xd9381e, 0xf26b3a], [0x4f7bd9, 0x86a8f0], [0xf5a3c7, 0xffffff],
  ];
  const heads = [
    new THREE.CylinderGeometry(0.11, 0.06, 0.05, 6).translate(0, 0.32, 0), // daisy
    new THREE.ConeGeometry(0.07, 0.16, 5).rotateX(Math.PI).translate(0, 0.36, 0), // tulip
    new THREE.IcosahedronGeometry(0.07, 0).translate(0, 0.3, 0), // bell
  ];
  const lists: THREE.Matrix4[][] = heads.map(() => []);
  const colors: THREE.Color[][] = heads.map(() => []);
  const tufts: THREE.Matrix4[] = [];
  const tuftColors: THREE.Color[] = [];
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);

  const planted = plantedAnswers('flowers'); // (every yes or no as the valley was planted: plantingRecord.ts)
  /** `margin`: a scattered flower's, kept off the ground as it is now by that much (what's built since it was planted). */
  const addFlower = (x: number, z: number, palette: number[], shape: number, margin?: number) => {
    const y = terrainHeight(x, z);
    const s = range(rng, 0.8, 1.3), turn = rng() * 6, colour = pick(rng, palette), tuftTurn = rng() * 6, green = pick(rng, GREENS);
    if (builtSince(x, z, 0.4) || (margin != null && reservedNow(x, z, margin))) return; // (drawn, as it always was; not planted)
    lists[shape].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, turn), new THREE.Vector3(s, s, s)));
    colors[shape].push(new THREE.Color(colour));
    tufts.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, tuftTurn), new THREE.Vector3(s, s, s)));
    tuftColors.push(green);
  };

  // Natural-looking patches
  for (let p = 0; p < 600; p++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (BASIN.radius - 8);
    const cx = BASIN.x + Math.sin(a) * r, cz = BASIN.z + Math.cos(a) * r;
    if (planted.ask(() => isReserved(cx, cz, 1))) continue;
    const palette = pick(rng, PALETTES), shape = Math.floor(rng() * 3), n = 10 + Math.floor(rng() * 30);
    for (let i = 0; i < n; i++) {
      const x = cx + range(rng, -3, 3), z = cz + range(rng, -3, 3);
      if (planted.ask(() => !isReserved(x, z, 0.4))) addFlower(x, z, palette, shape, 0.4);
    }
  }
  // Wildflowers along both edges of the mountain walk
  {
    const S = ridgePlan().samples;
    let palette = pick(rng, PALETTES);
    for (let i = 0; i < S.length; i++) {
      if (i % 12 === 0) palette = pick(rng, PALETTES);
      for (const side of [-1, 1]) if (rng() < 0.6) {
        const o = side * range(rng, 1.0, 1.9);
        addFlower(S[i].x + S[i].nx * o + range(rng, -0.4, 0.4), S[i].z + S[i].nz * o + range(rng, -0.4, 0.4), palette, i % 3);
      }
    }
  }
  // Borders along the paved courtyard and approach
  for (let z = PLAZA.z - 13; z < PLAZA.z + 13; z += 0.7) for (const x of [-27.6, 27.6]) if (planted.ask(() => !isReserved(x + Math.sign(x) * 0.3, z, 0))) addFlower(x + Math.sign(x) * 0.3, z, pick(rng, PALETTES), 0);

  heads.forEach((geo, i) => {
    if (!lists[i].length) return;
    const g = scattered(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, flatShading: true }), lists[i], colors[i], 130);
    ctx.scene.add(g);
    ctx.detailMeshes.push(g);
  });

  // Leafy tufts under flowers + loose grass clumps everywhere
  for (let i = 0; i < 7500; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (BASIN.radius + 10);
    const x = BASIN.x + Math.sin(a) * r, z = BASIN.z + Math.cos(a) * r;
    if (planted.ask(() => isReserved(x, z, 0.3, false))) continue;
    const s = range(rng, 0.6, 1.4), turn = rng() * 6, tall = range(rng, 0.7, 1.4), green = pick(rng, GREENS);
    if (reservedNow(x, z, 0.3, false)) continue; // (drawn, as it always was; not on ground built on since. It grows in the orchard, as it did; not in the hut)
    tufts.push(new THREE.Matrix4().compose(new THREE.Vector3(x, terrainHeight(x, z), z), q.setFromAxisAngle(up, turn), new THREE.Vector3(s, s * tall, s)));
    tuftColors.push(green);
  }
  planted.done();
  // (open-ended: a cone's base faces down into the ground, never seen; without it, half the triangles)
  const tuftGeo = merge([
    new THREE.ConeGeometry(0.05, 0.4, 3, 1, true).translate(0, 0.2, 0),
    new THREE.ConeGeometry(0.05, 0.32, 3, 1, true).rotateZ(0.35).translate(0.06, 0.15, 0),
    new THREE.ConeGeometry(0.05, 0.32, 3, 1, true).rotateZ(-0.35).translate(-0.06, 0.15, 0.03),
  ]);
  const tuftGroup = scattered(tuftGeo, white(), tufts, tuftColors, 100);
  ctx.scene.add(tuftGroup);
  ctx.detailMeshes.push(tuftGroup);
}

/**
 * Small things strewn over the whole valley (flower heads, grass tufts), as one instanced mesh per 64 m square of the map,
 * in a group (low graphics hides the group whole): the squares behind you aren't drawn, and none beyond `reach` m
 * (drawDistance: a 0.4 m tuft is under a pixel tall well before that). As one mesh for the valley, every one of them was
 * drawn every frame wherever you looked.
 */
export function scattered(geo: THREE.BufferGeometry, mat: THREE.Material, at: THREE.Matrix4[], colors: THREE.Color[] | null, reach: number, shadows?: { cast?: boolean; receive?: boolean }) {
  const SQUARE = 128, squares = new Map<string, number[]>(), p = new THREE.Vector3();
  at.forEach((m, i) => {
    p.setFromMatrixPosition(m);
    const k = `${Math.floor(p.x / SQUARE)},${Math.floor(p.z / SQUARE)}`;
    (squares.get(k) ?? squares.set(k, []).get(k)!).push(i);
  });
  const g = new THREE.Group();
  for (const list of squares.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((i, k) => {
      mesh.setMatrixAt(k, at[i]);
      if (colors) mesh.setColorAt(k, colors[i]);
    });
    mesh.castShadow = !!shadows?.cast;
    mesh.receiveShadow = !!shadows?.receive;
    mesh.computeBoundingSphere();
    mesh.userData.drawDist = reach;
    g.add(mesh);
  }
  return g;
}
