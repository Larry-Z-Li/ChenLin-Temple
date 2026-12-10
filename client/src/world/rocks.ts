import * as THREE from 'three';
import { BASIN } from '../config/layout';
import type { WorldContext } from '../core/context';
import { mulberry32, noise2 } from '../core/math';
import { asPlanted, nearestRiver } from './stream';
import { plantedTerrainHeight, terrainHeight } from './terrain';
import { scattered } from './vegetation';
import { builtSince, isReserved as reservedNow } from './zones';
import { inBand } from './stupaWalk';
import { plantedAnswers } from './plantingRecord';

/** The scatter's question, where no answer is kept as the valley was planted (plantingRecord.ts); what's built since is left out after the drawing. */
const isReserved = (x: number, z: number, margin?: number) => reservedNow(x, z, margin, true, true);
/** The nearest river the valley was planted with (not the falls garden's channels, dug since). */
function plantedRiverDist(x: number, z: number) {
  asPlanted.on = true;
  try { return nearestRiver(x, z).d; } finally { asPlanted.on = false; }
}

/**
 * Boulders and outcrops over the land: thick on the mountainsides and the steep ground, scattered sparsely over the
 * meadows, in clusters rather than evenly. A few shapes, instanced, half sunk into the ground.
 */
export function buildRocks(ctx: WorldContext) {
  const rng = mulberry32(51);
  const shapes = [0, 1, 2].map((s) => {
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.24 * (noise2(x * 1.4 + s * 7, z * 1.4 + y) - 0.5) * 2;
      p.setXYZ(i, x * k, y * k * (0.55 + s * 0.12), z * k * (0.8 + s * 0.15)); // flattish, each its own way
    }
    g.computeVertexNormals();
    return g;
  });
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
  const per: THREE.Matrix4[][] = [[], [], []], cols: THREE.Color[][] = [[], [], []];
  const d = new THREE.Object3D();
  const planted = plantedAnswers('rocks'); // (every yes or no as the valley was planted: plantingRecord.ts)
  /** `margin`: kept off the ground as it is now by that much (what's built since the valley was planted). */
  const put = (x: number, z: number, size: number, margin: number) => {
    const e = 1.5, y = terrainHeight(x, z);
    const slope = Math.hypot(terrainHeight(x + e, z) - terrainHeight(x - e, z), terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
    d.position.set(x, y - size * 0.3, z);
    d.rotation.set((rng() - 0.5) * 0.4 + slope * 0.3, rng() * Math.PI * 2, (rng() - 0.5) * 0.4);
    d.scale.setScalar(size);
    d.updateMatrix();
    const s = Math.floor(rng() * 3), colour = new THREE.Color().setHSL(0.09 + rng() * 0.04, 0.06 + rng() * 0.05, 0.2 + rng() * 0.08);
    if (builtSince(x, z, 2) || reservedNow(x, z, margin)) return; // (drawn and counted, as it always was; not put down)
    if (size > 0.5 && inBand(x, z)) ctx.collisions.addCircle(x, z, size * 0.7); // (up between the walks round the hundred and eight, where people go: solid)
    per[s].push(d.matrix.clone());
    cols[s].push(colour);
  };
  let placed = 0;
  for (let t = 0; t < 30000 && placed < 350; t++) {
    const a = rng() * Math.PI * 2, r = 60 + Math.sqrt(rng()) * 400, x = BASIN.x + Math.sin(a) * r, z = BASIN.z + Math.cos(a) * r;
    const cluster = noise2(x * 0.018, z * 0.018); // rocks gather in some places, not others
    // (how steep, by the ground as the valley was planted on it: raising the falls moved no rock, see zones.ts builtSince)
    let slope: number | undefined;
    const steep = () => (slope ??= Math.hypot(plantedTerrainHeight(x + 2, z) - plantedTerrainHeight(x - 2, z), plantedTerrainHeight(x, z + 2) - plantedTerrainHeight(x, z - 2)) / 4);
    const mountain = r > BASIN.radius - 5;
    const roll = rng();
    if (planted.ask(() => roll > (mountain ? 0.08 + Math.min(0.4, steep() * 0.5) : 0.008) * Math.max(0, cluster * 1.8 - 0.55))) continue;
    if (planted.ask(() => isReserved(x, z, 3) || plantedRiverDist(x, z) < 6)) continue;
    const size = (mountain ? 0.6 + rng() * rng() * 3.2 : 0.35 + rng() * 0.8) * (1 + steep() * 0.4);
    put(x, z, size, 3);
    placed++;
    // a few smaller ones tumbled round the big ones
    if (planted.ask(() => size > 2.2)) for (let k = 0; k < 2; k++) { const b = rng() * 6.28, q = size * (1.3 + rng()); if (planted.ask(() => !isReserved(x + Math.cos(b) * q, z + Math.sin(b) * q, 2))) put(x + Math.cos(b) * q, z + Math.sin(b) * q, size * (0.25 + rng() * 0.3), 2); }
  }
  planted.done();
  // (one mesh per 64 m square, so the rocks behind you and far off aren't drawn)
  per.forEach((ms, s) => ms.length && ctx.scene.add(scattered(shapes[s], mat, ms, cols[s], 200, { receive: true })));
}
