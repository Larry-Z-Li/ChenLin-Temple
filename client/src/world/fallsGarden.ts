import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { stoneLanternParts } from '../buildings/decorations';
import { box, cylinder, mat } from '../buildings/materials';
import { BRIDGE_APPROACH, CAVE_FALLS, FALLS_GARDEN, FALLS_GARDEN_OFF, FOOTPATHS, poolRugs, POOL_RUGS, STREAM, caveFallsAt, caveFallsLocal, fallsPondDist, fallsPondReach, onFallsPatio, onPoolRugs } from '../config/layout';
import { THEME } from '../config/theme';
import { assetUrl, ownServerUrl } from '../content/manifest';
import type { WorldContext } from '../core/context';
import { mulberry32, noise2, pick, range } from '../core/math';
import { modelLoader } from '../core/modelLoader';
import { canvasTexture, glowTexture } from '../core/textures';
import { allBridges, bridgePoint, inBridge } from './bridgePlan';
import { buildFlowerBeds, type FlowerBed, type FlowerKind } from './flowerBeds';
import { groundShadow } from './groundShadows';
import { addLamp } from './lightPool';
import { nightGlow } from './nightGlow';
import { nearestRiver, riverHalfWidth } from './stream';
import { FALLS_SAND_LEVEL, riverLevelAt } from './terrain';
import { distToPolyline } from './zones';
import { FIRE_PIT, LOOKOUT_PATIOS, screeSpots } from './fallsLookout';
import { CUSHION_SEAT_Y, roundCushions } from '../buildings/cushion';
import { HALL_FLOOR, patioHall } from '../buildings/patioHall';

/**
 * 瀑布花園, planted and furnished (its ground and water are terrain.ts and water.ts; its plan, config/layout.ts
 * FALLS_GARDEN). All of it in the falls' own frame (x across, right as you face the falls from the valley; z toward the
 * valley), under one root turned to it:
 *
 *  - rockwork: boulders round the lotus pond's rim, heaped where its inlet falls in and where it spills, along the
 *    channels and the stream, and studding the statue's mound;
 *  - stepping stones: from the footpath by a six-sided pavilion on the stream's bank to the roofed bridge, over it and
 *    round the pond, across the spill on flat stones, to the raked sand and its bench and up to the statue's steps;
 *  - the statue's mound: stone steps up its ramp, a paved top and a plinth (the statue itself is a model, set on it),
 *    stone lanterns beside the plinth;
 *  - 觀瀑臺: a long paved terrace before the falls' pool, roofed over (an open timber gallery under a hipped tile roof),
 *    ten meditation mats in a row on it, facing the fall (each a seat);
 *  - 枯山水: a round bed of raked sand (lines drawn across it, rings round its three rock islands and its rim), kerbed;
 *  - cloud-pruned pines, red maples and cherries, set by hand; clipped shrubs in drifts everywhere between (a fifth of
 *    them azaleas in flower), reeds at the water, and beds of iris, azalea, camellia, hydrangea and peony (flowerBeds.ts).
 *
 * Taken out again since (FALLS_GARDEN_OFF, config/layout.ts): the pond, the sand, the paths, the trees, the shrubs and
 * the flower beds. Each is still drawn here, its random numbers taken and its room kept, so what stands doesn't move;
 * it's only not put down.
 *
 * Cost: one instanced mesh a kind (two rock shapes, pebbles, stepping stones, shrubs, reeds, lanterns and their windows,
 * their blossom, the two trees' wood and leaves), the stonework folded into the world's by the static merge, one 512 px
 * texture (the sand), and the flower beds' meshes: some 110 thousand triangles when you stand in it, on every device and
 * graphics level (the reeds and grass tufts are left out on low; the shrubs, blossom, pebbles and reeds go by distance).
 */

type P2 = [number, number];
type P3 = [number, number, number];
const G = FALLS_GARDEN, OFF = FALLS_GARDEN_OFF, YAW = CAVE_FALLS.yaw, TAU = Math.PI * 2;
const W = (lx: number, lz: number) => caveFallsAt(lx, lz);
const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
const WHITE = new THREE.Color(1, 1, 1);

/** Instances gathered one at a time (in the falls' frame), then made one mesh. */
class Batch {
  readonly ms: THREE.Matrix4[] = [];
  readonly cs: THREE.Color[] = [];
  add(x: number, y: number, z: number, yaw: number, sx: number, sy = sx, sz = sx, colour = WHITE, tilt: P2 = [0, 0]) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt[0], yaw, tilt[1], 'YXZ'));
    this.ms.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)));
    this.cs.push(colour);
  }
  build(root: THREE.Object3D, name: string, geo: THREE.BufferGeometry, material: THREE.Material, o: { cast?: boolean; reach?: number; plain?: boolean } = {}) {
    if (!this.ms.length) return null;
    const mesh = new THREE.InstancedMesh(geo, material, this.ms.length);
    this.ms.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      if (!o.plain) mesh.setColorAt(i, this.cs[i]);
    });
    mesh.name = name;
    mesh.castShadow = !!o.cast;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    if (o.reach) mesh.userData.drawDist = o.reach;
    root.add(mesh);
    return mesh;
  }
}

// ---------------------------------------------------------------- shapes

/**
 * The boulders as real ones: four mossy rocks from a photo scan (Poly Haven's rock_moss_set_01, CC0), each cut down in
 * Blender to 300 triangles (and to 110 for the small ones) with the scan's colour, surface and crevices baked onto it
 * as pictures (scripts/bake-rocks.py; models/garden-rocks.glb: meshes rock0..3 and rock0s..3s, one material,
 * its textures kept compressed on the GPU: some 3 MB of graphics memory in all). They take the places, turns and sizes
 * of the plain boulders and pebbles `plain` built from `batches` and `pebbles`, which stay until the model arrives, and
 * for good if it doesn't.
 */
function scannedRocks(root: THREE.Object3D, batches: Batch[], pebbles: Batch, plain: (THREE.InstancedMesh | null)[]) {
  const url = assetUrl('models', 'garden-rocks.glb');
  const swap = (gltf: GLTF) => {
    const shapes = new Map<string, THREE.Mesh>();
    gltf.scene.traverse((o) => (o as THREE.Mesh).isMesh && shapes.set(o.name, o as THREE.Mesh));
    const material = shapes.get('rock0')?.material as THREE.MeshStandardMaterial | undefined;
    if (!material || shapes.size < 8) return console.warn('[falls garden] garden-rocks.glb: not the rocks expected');
    material.side = THREE.FrontSide;
    const lists = new Map<string, { m: THREE.Matrix4; c: THREE.Color }[]>(), size = new THREE.Vector3(), hsl = { h: 0, s: 0, l: 0 };
    [...batches, pebbles].forEach((b, bi) => b.ms.forEach((m, i) => {
      size.setFromMatrixScale(m);
      const name = b === pebbles ? `rock${i & 3}s` : `rock${bi * 2 + (i & 1)}${Math.max(size.x, size.z) < 0.78 ? 's' : ''}`;
      // (the scan brings its own colours: of the plain boulder's, only how light it was, and a greener cast for a mossy one)
      b.cs[i].getHSL(hsl);
      const c = (hsl.h > 0.2 ? new THREE.Color(0.84, 1, 0.74) : new THREE.Color(1, 1, 1)).multiplyScalar(0.92 + (hsl.l - 0.29) * 3.2);
      (lists.get(name) ?? lists.set(name, []).get(name)!).push({ m, c });
    }));
    let tris = 0;
    for (const [name, list] of lists) {
      const geo = shapes.get(name)!.geometry, mesh = new THREE.InstancedMesh(geo, material, list.length);
      list.forEach(({ m, c }, i) => (mesh.setMatrixAt(i, m), mesh.setColorAt(i, c)));
      mesh.name = `falls-garden-${name}`;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      root.add(mesh);
      tris += ((geo.index?.count ?? geo.attributes.position.count) / 3) * list.length;
    }
    for (const p of plain) p && (root.remove(p), p.geometry.dispose());
    if (import.meta.env.DEV) console.info(`[falls garden] scanned rocks: ${[...lists].map(([n, l]) => `${n} ×${l.length}`).join(', ')}: ${Math.round(tris / 1000)}k triangles`);
  };
  modelLoader().load(url, swap, undefined, (e) => {
    const own = ownServerUrl(url); // (from the CDN and it failed: our own server)
    if (own) modelLoader().load(own, swap, undefined, (e2) => console.warn('[falls garden] could not load garden-rocks.glb', e2));
    else console.warn('[falls garden] could not load garden-rocks.glb', e);
  });
}

/** A limb along `pts`, `r0` thick at its foot and `r1` at its tip. */
function limb(pts: P3[], r0: number, r1: number, seg = 5, sides = 5) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, seg, 1, sides, false), p = g.attributes.position as THREE.BufferAttribute;
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, c);
    const k = r0 + (r1 - r0) * (i / seg);
    for (let j = 0; j <= sides; j++) {
      const n = i * (sides + 1) + j;
      v.fromBufferAttribute(p, n).sub(c).multiplyScalar(k).add(c);
      p.setXYZ(n, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}
const blob = (x: number, y: number, z: number, r: number, flat: number) => new THREE.IcosahedronGeometry(r, 1).scale(1, flat, 1).translate(x, y, z);

/** 造型松: a pine pruned into clouds: a leaning trunk, a short branch out to each flat pad of needles. */
function cloudPine() {
  const pads: [number, number, number, number][] = [[1.25, 1.85, 0.25, 1.0], [-1.05, 2.55, -0.3, 1.1], [1.0, 3.3, -0.55, 0.92], [-0.5, 3.8, 0.65, 0.88], [0.3, 4.5, 0.1, 1.12]];
  const from: P3[] = [[0.22, 1.45, 0.02], [0.04, 2.15, -0.1], [0.38, 2.95, 0], [0.38, 3.45, 0.05]];
  const wood = [limb([[0, -0.4, 0], [0.28, 1.1, 0.05], [0.02, 2.2, -0.12], [0.42, 3.2, 0.02], [0.28, 4.35, 0.1]], 0.21, 0.07, 8)];
  from.forEach((f, i) => {
    const [x, y, z] = pads[i];
    wood.push(limb([f, [(f[0] + x) / 2, (f[1] + y) / 2 + 0.08, (f[2] + z) / 2], [x * 0.9, y - 0.05, z * 0.9]], 0.075, 0.035, 2, 4));
  });
  return { wood: merge(wood), leaf: merge(pads.map(([x, y, z, r]) => blob(x, y, z, r, 0.4))) };
}

/** 紅葉/櫻: a garden tree: a short trunk parting into four limbs, a low wide crown in layers. */
function spreadingTree() {
  const tips: P3[] = [[1.0, 2.3, 0.25], [-0.95, 2.35, -0.4], [0.15, 2.3, 1.0], [-0.2, 2.5, -1.0]];
  const wood = [limb([[0, -0.4, 0], [0.05, 0.6, 0], [0, 1.15, 0.02]], 0.2, 0.15, 3)];
  for (const [x, y, z] of tips) wood.push(limb([[0, 1.05, 0], [x * 0.55, 1.05 + (y - 1.05) * 0.55, z * 0.55], [x, y, z]], 0.12, 0.05, 3, 4));
  const crown: [number, number, number, number][] = [[0, 3.0, 0, 1.45], [1.25, 2.65, 0.3, 1.15], [-1.2, 2.7, -0.45, 1.2], [0.2, 2.6, 1.25, 1.05], [-0.3, 2.65, -1.25, 1.05], [0.35, 3.85, -0.1, 1.05], [-0.65, 3.55, 0.55, 0.85], [0.75, 3.45, -0.75, 0.8]];
  return { wood: merge(wood), leaf: merge(crown.map(([x, y, z, r]) => blob(x, y, z, r, 0.72))) };
}

/** A boulder: a ball pushed about, flattish (as world/rocks.ts). */
function boulder(seed: number) {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.26 * (noise2(x * 1.4 + seed * 7, z * 1.4 + y) - 0.5) * 2;
    p.setXYZ(i, x * k, y * k * (0.62 + seed * 0.1), z * k * (0.85 + seed * 0.1));
  }
  g.computeVertexNormals();
  return g;
}

/** A clipped shrub: a low dome of three rings and a crown (40 triangles), a little uneven; no underside (it stands on the ground). */
function shrubGeometry() {
  const N = 8, rings: P2[] = [[1, -0.06], [0.92, 0.38], [0.58, 0.74]], pos: number[] = [];
  const V = (k: number, i: number): P3 => {
    const [r, y] = rings[k], a = ((i % N) / N) * TAU + k * 0.39, j = 1 + 0.2 * (noise2(Math.cos(a) * 2 + k * 3.1, Math.sin(a) * 2 + 5) - 0.5) * 2;
    return [Math.cos(a) * r * j, y * (k ? j : 1), Math.sin(a) * r * j];
  };
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < 2; k++) pos.push(...V(k, i), ...V(k + 1, i), ...V(k, i + 1), ...V(k, i + 1), ...V(k + 1, i), ...V(k + 1, i + 1));
    pos.push(...V(2, i), 0.03, 0.9, -0.02, ...V(2, i + 1));
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** A shrub in flower: fourteen florets lying on its dome (low four-sided points: 56 triangles), set over the same dome. */
function blossomGeometry() {
  const rng = mulberry32(417), parts: THREE.BufferGeometry[] = [], up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU + rng() * 0.5, e = 0.15 + ((i * 5) % 14) / 14 * 1.2 + rng() * 0.1, x = Math.cos(a) * Math.cos(e), y = Math.sin(e) * 0.86 + 0.02, z = Math.sin(a) * Math.cos(e);
    parts.push(new THREE.ConeGeometry(0.15 + rng() * 0.08, 0.09, 4, 1, true).rotateY(rng() * 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, n.set(x, y, z).normalize())).translate(x * 1.0, y + 0.03, z * 1.0));
  }
  return merge(parts);
}

/** A stepping slab: a flat stone of no regular shape. */
function slabGeometry() {
  const R = [1.0, 0.86, 1.06, 0.9, 1.02, 0.84, 0.96], A = [0, 0.95, 1.8, 2.75, 3.6, 4.5, 5.45], pos: number[] = [];
  const at = (i: number, y: number): P3 => [Math.cos(A[i % 7]) * R[i % 7] * (y < 0 ? 1.06 : 1), y, Math.sin(A[i % 7]) * R[i % 7] * (y < 0 ? 1.06 : 1)];
  for (let i = 0; i < 7; i++) {
    pos.push(0, 0.06, 0, ...at(i + 1, 0.06), ...at(i, 0.06)); // the top
    pos.push(...at(i, 0.06), ...at(i + 1, 0.06), ...at(i, -0.1), ...at(i + 1, 0.06), ...at(i + 1, -0.1), ...at(i, -0.1)); // its edge
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * A woven rug, seen from above: a field (red, or indigo for the second), a border of the other colour with a gold
 * running pattern, a medallion in the middle and quarter ones in the corners, the wool's grain, and a fringe at each end.
 */
function rugTexture(k: number) {
  const W = 288, H = 192, field = k ? '#25345a' : '#8f2b23', band = k ? '#8f2b23' : '#25345a', gold = '#c9a04a', cream = '#e8dcc0', rng = mulberry32(731 + k);
  const t = canvasTexture(W, H, (g) => {
    g.fillStyle = cream;
    g.fillRect(0, 0, W, H);
    for (let y = 2; y < H; y += 4) { g.fillStyle = '#d6c8a6'; g.fillRect(0, y, 10, 1.5); g.fillRect(W - 10, y, 10, 1.5); } // (the fringe)
    const x0 = 12, x1 = W - 12;
    g.fillStyle = band;
    g.fillRect(x0, 0, x1 - x0, H);
    g.fillStyle = gold; // (the border's running pattern: little diamonds)
    for (let x = x0 + 10; x < x1 - 6; x += 14) for (const y of [9, H - 9]) { g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x + 4, y); g.lineTo(x, y + 4); g.lineTo(x - 4, y); g.fill(); }
    for (let y = 22; y < H - 18; y += 14) for (const x of [x0 + 9, x1 - 9]) { g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x + 4, y); g.lineTo(x, y + 4); g.lineTo(x - 4, y); g.fill(); }
    g.strokeStyle = cream;
    g.lineWidth = 2;
    g.strokeRect(x0 + 18, 18, x1 - x0 - 36, H - 36);
    g.fillStyle = field;
    g.fillRect(x0 + 20, 20, x1 - x0 - 40, H - 40);
    const medallion = (cx: number, cy: number, rx: number, ry: number) => {
      for (const [f, col] of [[1, gold], [0.82, band], [0.5, cream], [0.3, band]] as const) {
        g.fillStyle = col;
        g.beginPath(); g.moveTo(cx, cy - ry * f); g.lineTo(cx + rx * f, cy); g.lineTo(cx, cy + ry * f); g.lineTo(cx - rx * f, cy); g.closePath(); g.fill();
      }
    };
    g.save();
    g.beginPath(); g.rect(x0 + 20, 20, x1 - x0 - 40, H - 40); g.clip();
    medallion(W / 2, H / 2, 62, 46);
    for (const [cx, cy] of [[x0 + 20, 20], [x1 - 20, 20], [x0 + 20, H - 20], [x1 - 20, H - 20]]) medallion(cx, cy, 34, 26);
    g.restore();
    for (let i = 0; i < 2600; i++) { // (the wool: a speckle of lighter and darker knots)
      g.fillStyle = rng() < 0.5 ? 'rgba(0,0,0,0.09)' : 'rgba(255,240,210,0.07)';
      g.fillRect(rng() * W, rng() * H, 1.5, 1.5);
    }
  });
  t.anisotropy = 8;
  return t;
}

/** A six-sided roof: a hollow slope from its peak (`hr` up) out to the eaves (`R` to a corner), the corners flung up by `lift`. */
function hexRoof(R: number, hr: number, lift: number, m = 6, k = 4) {
  const pos: number[] = [];
  const P = (i: number, u: number, t: number): P3 => {
    const a0 = (i / 6) * TAU, a1 = ((i + 1) / 6) * TAU, r = (0.05 + 0.95 * t) * R;
    return [(Math.sin(a0) + (Math.sin(a1) - Math.sin(a0)) * u) * r, hr * (1 - t) ** 1.7 + lift * (t * Math.abs(2 * u - 1)) ** 3, (Math.cos(a0) + (Math.cos(a1) - Math.cos(a0)) * u) * r];
  };
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < m; j++)
      for (let q = 0; q < k; q++) {
        const a = P(i, q / k, j / m), b = P(i, (q + 1) / k, j / m), c = P(i, q / k, (j + 1) / m), d = P(i, (q + 1) / k, (j + 1) / m);
        pos.push(...a, ...c, ...b, ...b, ...c, ...d);
      }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** The raked sand, seen from above (`r` m to its rim; `islands`: its rocks' places from its middle and their reach, m). */
function sandTexture(r: number, islands: [number, number, number][]) {
  const S = 512, k = S / (2 * r), GAP = 11, SAND = '#d9d1bd';
  const rng = mulberry32(88);
  return canvasTexture(S, S, (g) => {
    g.fillStyle = SAND;
    g.fillRect(0, 0, S, S);
    // a groove: its shadowed side and, beside it, its lit one
    const groove = (path: () => void) => {
      g.lineWidth = 2.4;
      g.strokeStyle = 'rgba(122,108,86,0.5)';
      path();
      g.stroke();
      g.save();
      g.translate(1.7, 1.7);
      g.lineWidth = 1.3;
      g.strokeStyle = 'rgba(255,251,238,0.6)';
      path();
      g.stroke();
      g.restore();
    };
    for (let y = 5; y < S; y += GAP)
      groove(() => {
        g.beginPath();
        for (let x = 0; x <= S; x += 16) {
          const yy = y + Math.sin(x * 0.011 + y * 0.02) * 2.2;
          if (x) g.lineTo(x, yy);
          else g.moveTo(x, yy);
        }
      });
    for (const [ix, iz, ir] of islands) {
      const cx = (ix / (2 * r) + 0.5) * S, cy = (iz / (2 * r) + 0.5) * S, R0 = ir * k, rings = 4;
      g.fillStyle = SAND;
      g.beginPath();
      g.arc(cx, cy, R0 + rings * GAP + 3, 0, TAU);
      g.fill();
      for (let n = 0; n < rings; n++) groove(() => (g.beginPath(), g.arc(cx, cy, R0 + 6 + n * GAP, 0, TAU)));
    }
    // the rim: three rings following it
    g.lineWidth = 3 * GAP + 8;
    g.strokeStyle = SAND;
    g.beginPath();
    g.arc(S / 2, S / 2, S / 2 - (3 * GAP + 8) / 2, 0, TAU);
    g.stroke();
    for (let n = 0; n < 3; n++) groove(() => (g.beginPath(), g.arc(S / 2, S / 2, S / 2 - 7 - n * GAP, 0, TAU)));
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = rng() < 0.5 ? 'rgba(96,84,62,0.13)' : 'rgba(255,252,240,0.2)';
      g.fillRect(rng() * S, rng() * S, 1.6, 1.6);
    }
  });
}

/** Points every `step` m along a smooth line through `pts`, with the line's left-hand normal at each. */
function along(pts: P2[], step: number) {
  if (pts.length < 2) return [];
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  const n = Math.max(1, Math.round(curve.getLength() / step)), p = new THREE.Vector3(), t = new THREE.Vector3();
  return Array.from({ length: n + 1 }, (_, i) => {
    curve.getPointAt(i / n, p);
    curve.getTangentAt(i / n, t);
    const l = Math.hypot(t.x, t.z) || 1;
    return { x: p.x, z: p.z, tx: t.x / l, tz: t.z / l, nx: -t.z / l, nz: t.x / l };
  });
}

// ---------------------------------------------------------------- the garden

export function buildFallsGarden(ctx: WorldContext) {
  const rng = mulberry32(73019);
  const root = new THREE.Group();
  root.name = 'falls-garden';
  root.position.set(CAVE_FALLS.x, 0, CAVE_FALLS.z);
  root.rotation.y = YAW;
  const gy = (lx: number, lz: number) => ctx.ground.heightAt(...W(lx, lz));
  /** Metres from the nearest water's edge (the stream's or a channel's; under 0: in it). */
  const waterEdge = (lx: number, lz: number) => {
    const q = nearestRiver(...W(lx, lz));
    return q.d - riverHalfWidth(q.def, q.s);
  };
  /** The falls' own ground (the gorge's mouth, the pool and its shore, the stairs' foot): the garden starts below it. */
  const occupied = (lx: number, lz: number, m = 0) => lz < 11 + m || Math.hypot(lx - 0.5, lz - 5) < 11.5 + m || (lx > 9 && lx < 18 && lz < 12.5 + m);
  const stone = mat(0xb9b2a5, { roughness: 0.95 }), paving = mat(0xa9a397, { roughness: 1 });
  const gold = mat(THEME.goldLeaf, { metalness: 0.7, roughness: 0.35 }), tile = mat(0x3a3f46, { roughness: 0.7, flatShading: true }); // (the bridge's own tiles)
  const wood = mat(THEME.wood, { roughness: 0.8 }), moss = mat(0x5f7d3a, { roughness: 1 });
  const piece = <T extends THREE.Object3D>(o: T, yaw = 0) => ((o.rotation.y = yaw), root.add(o), o);

  // ---- the plan (falls' frame)
  const P = G.pond, M = G.mound, S = G.sand, Z = G.gazebo, T = G.patio;
  const tf = Math.sin(T.face), tc = Math.cos(T.face);
  /** A point of the terrace: `u` m along it, `v` m toward the fall from its middle. */
  const terrace = (u: number, v: number): P2 => [T.lx + u * tc + v * tf, T.lz - u * tf + v * tc];
  const ms = Math.sin(M.yaw), mc = Math.cos(M.yaw);
  /** A point by the mound's ramp: `a` m out from the mound's middle along it, `c` m to its side. */
  const ramp = (a: number, c: number): P2 => [M.lx + ms * a + mc * c, M.lz + mc * a - ms * c];
  const bridge = allBridges().reduce((best, b) => { const [x, z] = W(22.2, 35.2); return Math.hypot(b.x - x, b.z - z) < Math.hypot(best.x - x, best.z - z) ? b : best; });
  const toe = (e: number): P2 => caveFallsLocal(...bridgePoint(bridge, e * (bridge.length / 2 + BRIDGE_APPROACH + 0.5), 0));
  const toes = [toe(-1), toe(1)].sort((a, b) => a[0] - b[0]); // (the island's end, then the far bank's)
  const side = (a: number, r: number): P2 => [Z.lx + Math.sin(a) * r, Z.lz + Math.cos(a) * r]; // (round the pavilion; 0: toward the valley)
  const OPEN = [Math.PI / 6, Math.PI / 2]; // (the pavilion's two open sides: toward the bridge, and toward the footpath)
  const ford = G.fords[0];
  const PATHS: P2[][] = [
    [[-6.5, 63], [-8.2, 57], [-10, 51], [-10.4, 45], [-10.2, 39.5], [-9.9, 34.5], ramp(8.4, 0)], // in from the valley, between the sand and the pond, to the statue's steps
    [toes[0], [16.6, 40.9], [14.2, 43.4], [ford[0], ford[1]], [9.6, 48.2], [5, 50.6], [-2, 51.4], [-7, 50.9], [-10, 51]], // the bridge, the ford, the pond's front
    [[27.5, 16.2], [24.6, 17.9], [22.2, 19.6], side(OPEN[1], 3.1)], // the footpath to the pavilion
    [side(OPEN[0], 3.1), [19.6, 26.0], [21.8, 28.9], toes[1]], // the pavilion to the bridge
    [[-10.3, 42], [-12.6, 39.6], [-15.5, 37.6], [S.lx - 0.6, S.lz - S.r - 1.5]], // off the path to the sand's bench
    [[-8.8, 30.6], [-7.3, 26.6], [-6.4, 23], terrace(0, -T.deep / 2 - 0.9)], // from the steps' foot up to the terrace
  ];
  const LINES = PATHS.map((p) => along(p, 1.12));
  const BENCHES: { at: P2; face: number }[] = [{ at: [S.lx - 2.6, S.lz - S.r - 1.7], face: 0 }, { at: [15.3, 35.0], face: -Math.PI / 2 }]; // (the sand's, at its back, looking over it; the pond's)
  // (the third and fourth, at the foot of the statue's steps (world (−187, 15)), taken out: kept in the list, so nothing
  // else in the garden moves, but not built: LANTERNS_GONE; so too the eight out on the lawn, LAWN_LANTERNS)
  const LAWN_LANTERNS = (i: number) => i >= 4 && i < 12;
  const LANTERNS: P2[] =[ramp(0.6, 2.25), ramp(0.6, -2.25), ramp(8.6, 1.9), ramp(8.6, -1.9), [-6.2, 47.6], [14.9, 40.4], [-23.5, 27.5], [20.9, 22.4], [-7.4, 58.6], [9.0, 51.6], [-24.6, 39.2], [10.6, 30.4], terrace(-T.len / 2 - 0.7, T.deep / 2 + 0.3), terrace(T.len / 2 + 0.7, T.deep / 2 + 0.3)]; // (the last two: the terrace's front corners, either side of its view)
  const ISLANDS: [number, number, number][] = [[-2.2, -1.2, 1.2], [2.2, 2.0, 0.9], [1.3, -3.1, 0.65]]; // (the sand's rocks: from its middle, and their reach)
  type Kind = 'pine' | 'maple' | 'cherry' | 'green';
  const TREES: { at: P2; kind: Kind; s: number; gone?: true }[] = [ // (`gone`: taken out, but kept here so nothing else in the garden moves: the draws stay the same)
    // the statue's: a great pine behind it, another at its shoulder, red maples either side
    { at: [-19.2, 19.6], kind: 'pine', s: 1.75 }, { at: [-22.6, 26.6], kind: 'maple', s: 1.45 }, { at: [-1.8, 23.2], kind: 'maple', s: 1.2 },
    // the left, framing it: big cherries and maples, nearer and nearer
    { at: [-29.5, 21.5], kind: 'cherry', s: 1.5 }, { at: [-31.5, 31.5], kind: 'maple', s: 1.65 }, { at: [-28.4, 38.6], kind: 'cherry', s: 1.85 }, { at: [-36.5, 43], kind: 'pine', s: 1.4 },
    { at: [-27.5, 51.5], kind: 'maple', s: 1.55 }, { at: [-36, 54], kind: 'cherry', s: 1.6 }, { at: [-19.5, 58.5], kind: 'maple', s: 1.25 }, { at: [-38.5, 30], kind: 'green', s: 1.5 },
    // round the pond: small leafy trees on its banks
    { at: [-8.2, 31.6], kind: 'green', s: 0.85, gone: true }, // (world (−184, 15.5): taken out)
    { at: [8.4, 26.2], kind: 'green', s: 0.9 }, { at: [-3.6, 27.6], kind: 'green', s: 0.75 }, { at: [16.4, 44.6], kind: 'green', s: 0.8 }, { at: [-1.5, 49.4], kind: 'green', s: 0.6 },
    // the far bank: cherries behind the pavilion, maples beyond the bridge, pines at the back
    { at: [22.6, 14.6], kind: 'cherry', s: 1.6 }, { at: [12.6, 23.6], kind: 'maple', s: 0.95 }, { at: [29.5, 23.5], kind: 'maple', s: 1.45 }, { at: [35.5, 30.5], kind: 'maple', s: 1.3 }, { at: [30, 34.5], kind: 'cherry', s: 1.35 },
    { at: [27.2, 17.6], kind: 'pine', s: 1.2 }, { at: [36.5, 39.5], kind: 'pine', s: 1.25 }, { at: [24.4, 45.6], kind: 'pine', s: 1.0 }, { at: [33, 46.5], kind: 'cherry', s: 1.2 },
    // the front
    { at: [21.5, 58.5], kind: 'maple', s: 1.3 }, { at: [30, 56], kind: 'green', s: 1.2 }, { at: [-17.2, 13.2], kind: 'cherry', s: 1.2 },
  ];
  interface LocalBed { lx: number; lz: number; w: number; d: number; yaw: number; kinds: FlowerKind[] }
  const rimBed = (deg: number, kinds: FlowerKind[], w = 4.5): LocalBed => {
    const a = (deg * Math.PI) / 180, r = fallsPondReach(a) + 1.5;
    return { lx: P.lx + Math.cos(a) * r, lz: P.lz + Math.sin(a) * r, w, d: 1.3, yaw: Math.PI / 2 - a, kinds };
  };
  const BEDS: LocalBed[] = [
    rimBed(205, ['iris']), rimBed(158, ['iris'], 4), rimBed(108, ['iris'], 4), rimBed(70, ['iris'], 3.6), rimBed(318, ['iris'], 3.6), rimBed(0, ['iris'], 3.6),
    { lx: ramp(7.2, 3.6)[0], lz: ramp(7.2, 3.6)[1], w: 3.4, d: 1.9, yaw: M.yaw - Math.PI / 2, kinds: ['azalea', 'peony'] },
    { lx: ramp(7.2, -3.6)[0], lz: ramp(7.2, -3.6)[1], w: 3.4, d: 1.9, yaw: M.yaw - Math.PI / 2, kinds: ['azalea', 'peony'] },
    { lx: 17.4, lz: 16.4, w: 4, d: 1.8, yaw: 0, kinds: ['hydrangea'] },
    { lx: 19.8, lz: 43.2, w: 3.4, d: 2, yaw: 0.6, kinds: ['hydrangea', 'camellia'] },
    { lx: 28.8, lz: 29.2, w: 3, d: 1.8, yaw: 0.5, kinds: ['hydrangea'] },
    { lx: -26.6, lz: 45.5, w: 2, d: 4.4, yaw: 0, kinds: ['peony', 'azalea'] },
    { lx: -18.5, lz: 52.6, w: 4.4, d: 1.7, yaw: 0, kinds: ['azalea', 'cosmos'] },
    { lx: -13.2, lz: 55.5, w: 1.9, d: 4.2, yaw: 0.25, kinds: ['azalea', 'peony'] },
    { lx: -3.6, lz: 56.2, w: 2, d: 4.2, yaw: 0.2, kinds: ['peony', 'lavender'] },
    { lx: 7.6, lz: 55.4, w: 4.4, d: 2, yaw: 0, kinds: ['hydrangea', 'lavender'] },
    { lx: 18, lz: 53.6, w: 3.6, d: 2, yaw: -0.2, kinds: ['hydrangea'] },
    { lx: -27.2, lz: 30.6, w: 3, d: 2, yaw: 0.4, kinds: ['camellia'] },
  ];

  // ---- what stands where: nothing is planted on any of it
  const footpaths = FOOTPATHS.map((p) => p.map(([x, z]) => caveFallsLocal(x, z))).filter((p) => p.some(([x, z]) => Math.hypot(x, z - 30) < 90));
  const lines = LINES.map((l) => l.map((q): P2 => [q.x, q.z]));
  const circles: [number, number, number][] = [
    [M.lx, M.lz, M.top + 0.3], [Z.lx, Z.lz, 3.1], [G.table.lx, G.table.lz, 2.3],
    ...BENCHES.map((b): [number, number, number] => [b.at[0], b.at[1], 1.5]), ...LANTERNS.map((l): [number, number, number] => [l[0], l[1], 0.65]),
    ...TREES.map((t): [number, number, number] => [t.at[0], t.at[1], 0.55]),
  ];
  /** The benches still there: the sand's (the first) and the pond's (the second) went with them. */
  const benchOn = (i: number) => !(i === 0 ? OFF.sand : OFF.pond);
  /** What still stands, for what grows (the rocks keep to all of `circles`: their places as they always were). */
  const standing: [number, number, number][] = [
    [M.lx, M.lz, M.top + 0.3], [Z.lx, Z.lz, 3.1], [G.table.lx, G.table.lz, 2.3],
    ...BENCHES.filter((_, i) => benchOn(i)).map((b): [number, number, number] => [b.at[0], b.at[1], 1.5]), ...LANTERNS.map((l): [number, number, number] => [l[0], l[1], 0.65]),
    ...(OFF.trees ? [] : TREES.map((t): [number, number, number] => [t.at[0], t.at[1], 0.55])),
  ];
  const clear = (lx: number, lz: number, m = 0) => {
    if (lz < 9.5 || occupied(lx, lz, m) || onFallsPatio(lx, lz, 0.9 + m, 2.2)) return false; // (and the terrace, and a strip before it: nothing between the mats and the fall)
    if ((!OFF.pond && fallsPondDist(lx, lz) < P.r + 0.35 + m) || (!OFF.sand && Math.hypot(lx - S.lx, lz - S.lz) < S.r + 0.55 + m)) return false;
    if (waterEdge(lx, lz) < 0.45 + m) return false;
    for (const [x, z, r] of standing) if (Math.hypot(lx - x, lz - z) < r + m) return false;
    { const dx = lx - M.lx, dz = lz - M.lz, a = dx * ms + dz * mc, c = Math.abs(dx * mc - dz * ms); if (a > 1.5 && a < 9 && c < 1.45 + m) return false; } // (the steps)
    { const { u, v } = inBridge(bridge, ...W(lx, lz)); if (Math.abs(u) < bridge.length / 2 + BRIDGE_APPROACH + 0.8 + m && Math.abs(v) < 1.9 + m) return false; }
    if (!OFF.paths) for (const l of lines) if (distToPolyline(l, lx, lz) < 0.8 + m) return false;
    for (const p of footpaths) if (distToPolyline(p, lx, lz) < 1.7 + m) return false;
    if (!OFF.beds) for (const b of BEDS) {
      const dx = lx - b.lx, dz = lz - b.lz, c = Math.cos(b.yaw), s = Math.sin(b.yaw);
      if (Math.abs(dx * c - dz * s) < b.w / 2 + 0.1 + m * 0.5 && Math.abs(dx * s + dz * c) < b.d / 2 + 0.1 + m * 0.5) return false;
    }
    return true;
  };

  // ---- the pavilion
  {
    const R = Z.r, post = R - 0.28, colH = 2.55, red = mat(0x9a5630, { roughness: 0.6 }); // (its posts and rails: oiled timber)
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 12; k++) { const h = gy(...side((k / 12) * TAU, R + 0.3)); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    const fy = hi + 0.2, g = new THREE.Group();
    g.position.set(Z.lx, fy, Z.lz);
    root.add(g);
    const add = <T extends THREE.Object3D>(o: T) => (g.add(o), o);
    add(cylinder(R + 0.3, R + 0.45, fy - lo + 0.5, stone, 0, lo - 0.5 - fy, 0, 6)).castShadow = false;
    add(cylinder(R + 0.05, R + 0.05, 0.07, paving, 0, -0.02, 0, 6)).castShadow = false;
    const corner = (k: number): P2 => [Math.sin((k / 6) * TAU) * post, Math.cos((k / 6) * TAU) * post];
    for (let k = 0; k < 6; k++) {
      const [x, z] = corner(k), [x1, z1] = corner(k + 1), len = Math.hypot(x1 - x, z1 - z), yaw = -Math.atan2(z1 - z, x1 - x), mid = ((k + 0.5) / 6) * TAU;
      add(box(0.3, 0.12, 0.3, stone, x, 0.05, z, false));
      add(cylinder(0.1, 0.11, colH, red, x, 0.17, z, 8));
      const beam = (w: number, h: number, d: number, m: THREE.Material, y: number, inset = 0) => {
        const b = add(box(w, h, d, m, (x + x1) / 2 - Math.sin(mid) * inset, y, (z + z1) / 2 - Math.cos(mid) * inset, false));
        b.rotation.y = yaw;
        return b;
      };
      beam(len + 0.2, 0.2, 0.17, red, 0.17 + colH - 0.2);
      beam(len - 0.2, 0.05, 0.1, gold, 0.17 + colH - 0.32);
      ctx.collisions.addCircle(...W(Z.lx + x, Z.lz + z), 0.2);
      if (OPEN.some((a) => Math.abs(Math.atan2(Math.sin(mid - a), Math.cos(mid - a))) < 0.2)) {
        const st = add(box(1.5, 0.14, 0.7, stone, Math.sin(mid) * (R + 0.55), -0.2, Math.cos(mid) * (R + 0.55), false)); // (a step down to the stones)
        st.rotation.y = yaw;
        continue;
      }
      // a seat rail on each closed side
      beam(len - 0.2, 0.07, 0.07, red, 0.17 + 0.86);
      beam(len - 0.2, 0.07, 0.07, red, 0.17 + 0.5);
      beam(len - 0.2, 0.06, 0.42, red, 0.17 + 0.36, 0.16);
      for (let t = 0.15; t < 1; t += 0.233) ctx.collisions.addCircle(...W(Z.lx + x + (x1 - x) * t, Z.lz + z + (z1 - z) * t), 0.28);
    }
    const roofY = 0.17 + colH;
    add(cylinder(R + 0.75, R + 0.75, 0.07, mat(0x6b4a2e, { roughness: 0.85 }), 0, roofY - 0.02, 0, 6)).castShadow = false;
    const roof = add(new THREE.Mesh(hexRoof(R + 1.15, 1.5, 0.5), tile));
    roof.position.y = roofY + 0.05;
    roof.castShadow = roof.receiveShadow = true;
    const finial = add(new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 6), gold));
    finial.position.y = roofY + 1.5 + 0.2;
    add(new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), gold)).position.y = roofY + 1.5 + 0.02;
    // a paper lantern hung under the roof's middle
    add(box(0.025, 0.42, 0.025, mat(0x3a3028), 0, roofY - 0.44, 0, false));
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.34, 8), nightGlow.paper)).position.y = roofY - 0.6;
    add(new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.1, 8), gold)).position.y = roofY - 0.38;
    const [wx, wz] = W(Z.lx, Z.lz);
    addLamp({ x: wx, y: fy + roofY - 0.6, z: wz, color: 0xffc27a, intensity: 7, range: 9, decay: 1.6 });
    ctx.ground.addSurface(wx - R - 0.4, wx + R + 0.4, wz - R - 0.4, wz + R + 0.4, (x, z) => (Math.hypot(x - wx, z - wz) < R + 0.15 ? fy + 0.05 : null));
  }

  // ---- 觀瀑臺: the terrace before the pool, a low stone platform, and on it a small long hall (patioHall.ts: open
  // along its long sides, its ends walled), eight cushions in a row in it facing the fall; and its copies on the
  // lookouts under the gorge's west wall, facing the park (fallsLookout.ts LOOKOUT_PATIOS): taller, under one slope of
  // roof rising over their fronts (`shed`), so those in them see the sky. (`hang`: a floor's height on a timber deck;
  // no stone under it, its floor and circles a layer over what is below)
  const patio = (T: { lx: number; lz: number; len: number; deep: number; face: number; hang?: number; shed?: boolean }, name: string) => {
    const tf = Math.sin(T.face), tc = Math.cos(T.face);
    /** A point of it: `u` m along it, `v` m toward the way it faces from its middle. */
    const terrace = (u: number, v: number): P2 => [T.lx + u * tc + v * tf, T.lz - u * tf + v * tc];
    const local = (lx: number, lz: number) => { const dx = lx - T.lx, dz = lz - T.lz; return { u: dx * tc - dz * tf, v: dx * tf + dz * tc }; };
    const onIt = (lx: number, lz: number, m: number) => { const { u, v } = local(lx, lz); return Math.abs(u) < T.len / 2 + m && Math.abs(v) < T.deep / 2 + m; };
    let lo = Infinity, hi = -Infinity;
    for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 1]) { const h = gy(...terrace((u * T.len) / 2, (v * T.deep) / 2)); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    const hung = T.hang !== undefined, top = T.hang ?? hi + 0.24, g = new THREE.Group();
    g.position.set(T.lx, top, T.lz);
    g.rotation.y = T.face; // (its own +z: toward the fall; its x: along it)
    root.add(g);
    if (!hung) { // its stone base, a pale slab over it, and a step down from it along each long side
      g.add(box(T.len + 0.3, top - lo + 0.5, T.deep + 0.3, stone, 0, lo - 0.5 - top - 0.05, 0), box(T.len + 0.1, 0.05, T.deep + 0.1, mat(0xb4aea2, { roughness: 1 }), 0, -0.05, 0, false));
      for (const s of [-1, 1]) g.add(box(T.len - 1.2, 0.13, 0.55, stone, 0, -0.24, s * (T.deep / 2 + 0.42), false)); // (a step along each long side)
    }
    const hall = patioHall(T.len, T.deep, gold, nightGlow.paper, T.shed);
    g.add(hall.group);
    ctx.cameraBlockers.push(hall.ceiling); // (the camera comes in under the eaves with you, not up through the tiles)
    // the cushions: the halls' round ones (蒲團, as the cave's), a seat each
    const rot = T.face + YAW, fx = Math.sin(rot), fz = Math.cos(rot), spots: [number, number, number][] = [];
    hall.seats.forEach(([u, v], i) => {
      spots.push([u, HALL_FLOOR, v]);
      const [wx, wz] = W(...terrace(u, v)), id = `${name}-mat-${i}`;
      ctx.seats.set(id, { id, kind: 'cushion', x: wx, y: top + HALL_FLOOR + CUSHION_SEAT_Y, z: wz, yaw: rot + Math.PI, exit: [-fx * 0.95, -fz * 0.95], occupiedBy: null });
    });
    g.add(roundCushions(spots));
    // to walk on: its floor and steps, the stone round them; its posts and railings' circles (hung: only at its height)
    const [wx, wz] = W(T.lx, T.lz), reach = Math.hypot(T.len, T.deep) / 2 + 1.5;
    ctx.ground.addSurface(wx - reach, wx + reach, wz - reach, wz + reach, (x, z) => {
      const [lx, lz] = caveFallsLocal(x, z), { u, v } = local(lx, lz), f = hall.floorAt(u, v);
      return f !== null ? top + f : !hung && onIt(lx, lz, 0.15) ? top : null;
    }, false, hung);
    const band = hung ? ([top - 1, top + 3.5] as const) : undefined;
    for (const [u, v] of hall.posts) ctx.collisions.addCircle(...W(...terrace(u, v)), 0.17, false, false, band);
    for (const [[ax, az], [bx, bz]] of hall.walls) {
      const len = Math.hypot(bx - ax, bz - az);
      for (let c = 0.1; c < len + 0.05; c += 0.4) ctx.collisions.addCircle(...W(...terrace(ax + ((bx - ax) * c) / len, az + ((bz - az) * c) / len)), 0.2, false, false, band);
    }
    for (const [u, y, v] of hall.lanterns) { const [lx, lz] = W(...terrace(u, v)); addLamp({ x: lx, y: top + y, z: lz, color: 0xffc27a, intensity: 7, range: 10, decay: 1.6 }); }
  };
  patio({ ...T, shed: true }, 'falls-terrace'); // (a niche hall now, as the lookouts': asked for at world -200.1, 5, 13.6)
  for (const p of LOOKOUT_PATIOS) patio({ ...p, len: T.len, deep: T.deep, shed: true }, p.id);

  // ---- the fire pit on the upper terrace (fallsLookout.ts FIRE_PIT): a long hearth of cut stone on a paved floor, logs
  // burning in it on a bed of ash and embers, sparks and a little smoke going up, its light on the ground after dark;
  // six cushions round it, facing the fire (two along each side, one at each end), a seat each. Day and night alike.
  // (its own random draws: the garden's stay as they were for everything built after it)
  {
    const F = FIRE_PIT, fr = mulberry32(5521), y0 = gy(F.lx, F.lz), tf = Math.sin(F.face), tc = Math.cos(F.face), g = new THREE.Group();
    /** A point of it: `u` m along it, `v` m out (toward the park) from its middle. */
    const at = (u: number, v: number): P2 => [F.lx + u * tc + v * tf, F.lz - u * tf + v * tc];
    g.position.set(F.lx, y0, F.lz);
    g.rotation.y = F.face; // (its x: along the terrace; its +z: out)
    root.add(g);
    // the floor: slabs in rows, breaking joint, in two greys, flush with the terrace's top
    const slabs = [paving, mat(0xb4aea2, { roughness: 1 })], [FL, FW] = F.floor, ROWS = 4, COLS = 6, dv = FW / ROWS, du = FL / COLS;
    for (let r = 0; r < ROWS; r++)
      for (let k = -1; k <= COLS; k++) {
        const u0 = Math.max(-FL / 2, -FL / 2 + (k + (r % 2 ? 0.5 : 0)) * du), u1 = Math.min(FL / 2, -FL / 2 + (k + 1 + (r % 2 ? 0.5 : 0)) * du);
        if (u1 - u0 > 0.2) g.add(box(u1 - u0 - 0.04, 0.08, dv - 0.04, slabs[(k + r + 8) % 2], (u0 + u1) / 2, -0.04, -FW / 2 + (r + 0.5) * dv, false));
      }
    // the hearth: walls of cut stone (three blocks a side, one an end), a coping round its top
    const hearth = [mat(0x8f887c, { roughness: 0.95 }), mat(0x9a9285, { roughness: 0.95 })], coping = mat(0xaaa396, { roughness: 0.9 });
    const L = F.len, Wd = F.wide, th = 0.24, wallH = 0.34;
    for (const sv of [-1, 1]) {
      for (let k = 0; k < 3; k++) g.add(box(L / 3 - 0.03, wallH, th, hearth[(k + (sv > 0 ? 1 : 0)) % 2], -L / 2 + (k + 0.5) * (L / 3), 0, sv * (Wd / 2 - th / 2)));
      g.add(box(th, wallH, Wd - 2 * th - 0.03, hearth[sv > 0 ? 0 : 1], sv * (L / 2 - th / 2), 0, 0));
      g.add(box(L + 0.08, 0.06, th + 0.08, coping, 0, wallH, sv * (Wd / 2 - th / 2)));
      g.add(box(th + 0.08, 0.06, Wd - 2 * th - 0.08, coping, sv * (L / 2 - th / 2), wallH, 0));
    }
    g.add(box(L - 2 * th, 0.12, Wd - 2 * th, mat(0x34302c, { roughness: 1 }), 0, 0, 0, false)); // (the bed of ash)
    // embers among the ash, glowing (they breathe: see below)
    const ember = new THREE.MeshStandardMaterial({ color: 0x2a1a12, roughness: 0.9, emissive: 0xff4a10, emissiveIntensity: 1.4 });
    const emberGeo = new THREE.DodecahedronGeometry(0.06, 0);
    for (let i = 0; i < 14; i++) {
      const e = new THREE.Mesh(emberGeo, ember);
      e.position.set(range(fr, -L / 2 + th + 0.1, L / 2 - th - 0.1), 0.12, range(fr, -Wd / 2 + th + 0.08, Wd / 2 - th - 0.08));
      e.scale.setScalar(range(fr, 0.6, 1.3));
      e.rotation.set(fr() * TAU, fr() * TAU, 0);
      g.add(e);
    }
    // the logs: two along it, two shorter leant across them
    const bark = mat(0x3a2a1f, { roughness: 0.95 });
    for (const [len, r, u, y, v, yaw, tilt] of [[1.5, 0.085, 0, 0.2, -0.13, 0.05, 0], [1.4, 0.08, 0.05, 0.2, 0.14, -0.06, 0], [0.8, 0.07, -0.3, 0.3, 0, 0.9, 0.25], [0.8, 0.07, 0.32, 0.3, 0, -0.8, -0.25]] as const) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, len, 7).rotateZ(Math.PI / 2), bark);
      log.position.set(u, y, v);
      log.rotation.set(0, yaw, tilt);
      log.castShadow = log.receiveShadow = true;
      g.add(log);
    }
    // the flames: soft tongues (the glow's texture, drawn tall), orange outside, yellow in the heart, never two alike
    const glow = glowTexture(), add = { map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
    const outer = nightGlow.lamp(new THREE.SpriteMaterial({ ...add, color: 0xff6a1c })), inner = nightGlow.lamp(new THREE.SpriteMaterial({ ...add, color: 0xffcf66 }));
    const tongues: { s: THREE.Sprite; u: number; w: number; h: number; f: number; p: number }[] = [];
    for (let i = 0; i < 11; i++) {
      const heart = i >= 7, u = heart ? -0.36 + (i - 7) * 0.24 : -0.66 + i * 0.22, s = new THREE.Sprite(heart ? inner : outer);
      s.renderOrder = heart ? 5 : 4;
      tongues.push({ s, u: u + range(fr, -0.04, 0.04), w: heart ? 0.24 : 0.4, h: heart ? 0.5 : range(fr, 0.7, 0.95), f: range(fr, 5, 9), p: fr() * TAU });
      g.add(s);
    }
    const haze = new THREE.Sprite(nightGlow.lamp(new THREE.SpriteMaterial({ ...add, color: 0xff7a2a, opacity: 0.35 })));
    haze.scale.set(3.2, 1.6, 1);
    haze.position.y = 0.45;
    g.add(haze);
    // sparks going up, and a little smoke
    const SPARKS = 18, sparkPos = new Float32Array(SPARKS * 3), sparks = Array.from({ length: SPARKS }, () => ({ u: 0, v: 0, age: fr() * 2, life: 1, rise: 1, p: 0 }));
    const sparkGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    sparkGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.5, 0), 3);
    const sparkPts = new THREE.Points(sparkGeo, nightGlow.lamp(new THREE.PointsMaterial({ color: 0xffb060, size: 0.05, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    g.add(sparkPts);
    const smokeMat = new THREE.SpriteMaterial({ map: glow, color: 0x8a8580, transparent: true, depthWrite: false, opacity: 0 });
    const smoke = Array.from({ length: 4 }, (_, i) => ({ s: new THREE.Sprite(smokeMat.clone()), age: i * 1.1 }));
    for (const m of smoke) g.add(m.s);
    ctx.updaters.push((dt, time) => {
      for (const q of tongues) {
        const k = 0.78 + 0.22 * Math.sin(time * q.f + q.p) + 0.1 * Math.sin(time * q.f * 2.3 + q.p * 1.7), h = q.h * k;
        q.s.scale.set(q.w * (0.9 + 0.15 * Math.sin(time * q.f * 0.7 + q.p)), h, 1);
        q.s.position.set(q.u + 0.03 * Math.sin(time * 3.1 + q.p), 0.22 + h / 2, 0.03 * Math.sin(time * 2.3 + q.p * 2));
      }
      haze.material.opacity = 0.3 + 0.06 * Math.sin(time * 7.3) + 0.04 * Math.sin(time * 13.1);
      ember.emissiveIntensity = 1.2 + 0.35 * Math.sin(time * 1.7) + 0.15 * Math.sin(time * 4.3);
      sparks.forEach((sp, i) => {
        if ((sp.age += dt) > sp.life) Object.assign(sp, { u: range(fr, -0.6, 0.6), v: range(fr, -0.2, 0.2), age: 0, life: range(fr, 1.1, 2.2), rise: range(fr, 0.7, 1.3), p: fr() * TAU });
        const a = sp.age;
        sparkPos.set([sp.u + 0.15 * Math.sin(a * 3 + sp.p), 0.4 + a * sp.rise, sp.v + 0.15 * Math.cos(a * 2.6 + sp.p)], i * 3);
      });
      sparkGeo.attributes.position.needsUpdate = true;
      for (const m of smoke) {
        const a = (m.age = (m.age + dt) % 4.4) / 4.4, sm = m.s.material as THREE.SpriteMaterial;
        m.s.position.set(0.25 * Math.sin(a * 3 + time * 0.2), 1.1 + a * 2.6, 0.2 * a);
        m.s.scale.setScalar(0.6 + a * 1.8);
        sm.opacity = 0.16 * Math.sin(a * Math.PI);
      }
    });
    const [wx, wz] = W(F.lx, F.lz);
    addLamp({ x: wx, y: y0 + 0.8, z: wz, color: 0xff8a3a, intensity: 8, range: 10, decay: 1.5, ground: true });
    for (const u of [-0.65, 0, 0.65]) ctx.collisions.addCircle(...W(...at(u, 0)), 0.75);
    // the cushions (as the patios'): two along each side, facing across it, and one at each end
    const spots: [number, number, number][] = [];
    ([[-0.65, -1.65], [0.65, -1.65], [-0.65, 1.65], [0.65, 1.65], [-2.3, 0], [2.3, 0]] as const).forEach(([u, v], i) => {
      spots.push([u, 0.04, v]);
      const rot = F.face + Math.atan2(v ? 0 : -Math.sign(u), v ? -Math.sign(v) : 0) + YAW, fx = Math.sin(rot), fz = Math.cos(rot); // (facing the fire)
      const [sx, sz] = W(...at(u, v)), id = `fire-pit-mat-${i}`;
      ctx.seats.set(id, { id, kind: 'cushion', x: sx, y: y0 + 0.04 + CUSHION_SEAT_Y, z: sz, yaw: rot + Math.PI, exit: [-fx * 0.95, -fz * 0.95], occupiedBy: null });
    });
    g.add(roundCushions(spots));
  }

  // ---- the statue's mound: its paved top, the plinth, the steps
  if (!OFF.mound) {
    const top = gy(M.lx, M.lz);
    piece(cylinder(M.top + 0.05, M.top + 0.2, 0.3, paving, M.lx, top - 0.24, M.lz, 14)).castShadow = false;
    piece(cylinder(1.5, 1.62, 0.26, stone, M.lx, top + 0.04, M.lz, 8), M.yaw + Math.PI / 8);
    piece(cylinder(1.18, 1.24, 0.3, stone, M.lx, top + 0.3, M.lz, 8), M.yaw + Math.PI / 8);
    piece(cylinder(1.3, 1.16, 0.09, paving, M.lx, top + 0.6, M.lz, 8), M.yaw + Math.PI / 8);
    ctx.collisions.addCircle(...W(M.lx, M.lz), 1.55);
    for (let a = 2.85; a < 8.2; a += 0.62) {
      const [x, z] = ramp(a, 0);
      piece(box(2.2, 0.36, 0.66, stone, x, gy(x, z) - 0.22, z, false), M.yaw);
    }
  }

  // ---- 枯山水: the sand, its moss islands and its bench; the pond's bench
  {
    if (!OFF.sand) {
      const sand = new THREE.Mesh(new THREE.CircleGeometry(S.r, 56).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: sandTexture(S.r, ISLANDS), roughness: 1 }));
      sand.position.set(S.lx, FALLS_SAND_LEVEL + 0.05, S.lz);
      sand.receiveShadow = true;
      sand.name = 'falls-garden-sand';
      root.add(sand);
      for (const [ix, iz, ir] of ISLANDS) piece(cylinder(ir * 0.82, ir, 0.12, moss, S.lx + ix, FALLS_SAND_LEVEL + 0.01, S.lz + iz, 11), ix).castShadow = false;
    }
    BENCHES.forEach((b, i) => {
      if (!benchOn(i)) return;
      const [lx, lz] = b.at, y = gy(lx, lz), g = new THREE.Group();
      g.position.set(lx, y, lz);
      g.rotation.y = b.face;
      root.add(g);
      for (const s of [-1, 1]) g.add(box(0.18, 0.42, 0.46, stone, s * 0.78, 0, 0), box(0.08, 0.5, 0.06, wood, s * 0.78, 0.49, -0.22, false));
      g.add(box(2.0, 0.07, 0.5, wood, 0, 0.42, 0.02), box(2.0, 0.16, 0.04, wood, 0, 0.72, -0.24, false), box(2.0, 0.1, 0.04, wood, 0, 0.9, -0.24, false));
      // (in the world: where it stands, the way it faces; two places to sit, as buildings/benches.ts)
      const [wx, wz] = W(lx, lz), face = b.face + YAW, ax = Math.cos(face), az = -Math.sin(face), fx = Math.sin(face), fz = Math.cos(face);
      groundShadow(wx, y, wz, 2.7, 1.4, face);
      for (const s of [-0.55, 0.55]) ctx.collisions.addCircle(wx + ax * s, wz + az * s, 0.45);
      [-0.5, 0.5].forEach((s, k) => {
        const id = `falls-bench-${i}-${k}`;
        ctx.seats.set(id, { id, kind: 'bench', x: wx + ax * s - fx * 0.05, y, z: wz + az * s - fz * 0.05, yaw: face + Math.PI, exit: [fx * 0.8, fz * 0.8], occupiedBy: null });
      });
    });
  }

  // ---- stone lanterns, lit after dark
  {
    const { stoneGeo, windowGeo, stoneMat } = stoneLanternParts(), stones = new Batch(), panes = new Batch(), LAMP = 1.55; // (garden lanterns: half as big again as the courtyards')
    const LANTERNS_GONE = new Set(OFF.mound ? [0, 1, 2, 3] : [2, 3]); // (0, 1: at the top of the statue's steps)
    for (const [i, [lx, lz]] of LANTERNS.entries()) {
      const y = gy(lx, lz) - 0.03, turn = rng() * TAU, [wx, wz] = W(lx, lz);
      if (LANTERNS_GONE.has(i) || LAWN_LANTERNS(i)) continue;
      stones.add(lx, y, lz, turn, LAMP);
      panes.add(lx, y, lz, turn, LAMP);
      ctx.collisions.addCircle(wx, wz, 0.5);
      addLamp({ x: wx, y: y + 1.16 * LAMP, z: wz, color: 0xffc070, intensity: 7, range: 9, decay: 1.6, ground: true });
    }
    stones.build(root, 'falls-garden-lanterns', stoneGeo, stoneMat, { cast: true, plain: true });
    panes.build(root, 'falls-garden-lantern-windows', windowGeo, nightGlow.stoneWindow, { plain: true });
  }

  // ---- rocks
  const placed: [number, number, number][] = []; // (rocks and shrubs set down: x, z, reach)
  const rocks = [new Batch(), new Batch()], pebbles = new Batch();
  const rockColour = (mossy = 0.22) => (rng() < mossy ? new THREE.Color().setHSL(0.24 + rng() * 0.05, 0.16 + rng() * 0.1, 0.27 + rng() * 0.07) : new THREE.Color().setHSL(0.09 + rng() * 0.05, 0.05 + rng() * 0.06, 0.25 + rng() * 0.11));
  /** On: the rocks drawn now belong to something taken out (OFF): drawn, their room kept, but not put down. */
  let ghost = false;
  const rock = (lx: number, lz: number, size: number, o: { sink?: number; solid?: boolean; mossy?: number; tall?: number } = {}) => {
    const y = gy(lx, lz), small = size < 0.42, tall = o.tall ?? 1;
    const batch = small ? pebbles : rocks[rng() < 0.5 ? 0 : 1], turn = rng() * TAU, sx = size * range(rng, 0.9, 1.25), sy = size * range(rng, 0.8, 1.1) * tall, sz = size * range(rng, 0.85, 1.15);
    const colour = rockColour(o.mossy), tilt: P2 = [(rng() - 0.5) * 0.3, (rng() - 0.5) * 0.3]; // (drawn in the order they always were)
    const down = !ghost && !onPoolRugs(lx, lz, size * 0.7); // (none on the carpets by the stream: drawn as ever, not put down)
    if (down) batch.add(lx, y - size * (o.sink ?? 0.26) * (small ? 0.4 : 1), lz, turn, sx, sy, sz, colour, tilt);
    if (down && size >= 0.8 && o.solid !== false) ctx.collisions.addCircle(...W(lx, lz), size * 0.6);
    placed.push([lx, lz, size * 0.85]);
  };
  /** A rock where it's allowed (off the paths and what stands), not on top of another. */
  const rockIf = (lx: number, lz: number, size: number, o?: Parameters<typeof rock>[3], inWater = false) => {
    if (lz < 9.5 || occupied(lx, lz, 0) || onFallsPatio(lx, lz, 0.6 + size * 0.6, 1.5)) return false;
    for (const [x, z, r] of circles) if (Math.hypot(lx - x, lz - z) < r + size * 0.5) return false;
    for (const l of lines) if (distToPolyline(l, lx, lz) < 0.7 + size * 0.7) return false;
    for (const p of footpaths) if (distToPolyline(p, lx, lz) < 1.5 + size * 0.6) return false;
    if (!inWater && waterEdge(lx, lz) < -0.15) return false;
    { const { u, v } = inBridge(bridge, ...W(lx, lz)); if (Math.abs(u) < bridge.length / 2 + BRIDGE_APPROACH + 0.6 && Math.abs(v) < 1.7 + size * 0.5) return false; }
    if (placed.some(([x, z, r]) => Math.hypot(x - lx, z - lz) < (r + size) * 0.55)) return false;
    rock(lx, lz, size, o);
    return true;
  };
  const inlet = G.inlet, outlet = G.outlet, lip = inlet[inlet.length - 2];
  const spill = ((q) => [q.x, q.z] as P2)(along(outlet, 0.25).find((q) => fallsPondDist(q.x, q.z) >= P.r - 0.2)!); // (where the spill crosses the rim)
  ghost = OFF.pond; // (the pond's: its rim, its inlet, its spill, its channels)
  // the pond's rim: boulders nearly all the way round, big ones in groups, the waterline running in and out between them
  for (let a = 0; a < TAU; a += 0.07) {
    const R = fallsPondReach(a), x = P.lx + Math.cos(a) * R, z = P.lz + Math.sin(a) * R;
    if (Math.hypot(x - lip[0], z - (P.lz - P.r)) < 2.6 || Math.hypot(x - spill[0], z - spill[1]) < 2.2) continue; // (the falls in and out: below)
    const n = noise2(Math.cos(a) * 2.3 + 5, Math.sin(a) * 2.3 + 9);
    if (n < 0.3) continue;
    const r = R + range(rng, -0.3, 0.6), size = range(rng, 0.42, 0.62 + Math.max(0, n - 0.4) * 2.6);
    rockIf(P.lx + Math.cos(a) * r, P.lz + Math.sin(a) * r, size, { solid: false, mossy: 0.4, tall: size > 0.9 ? 1.25 : 1 }, true);
    if (rng() < 0.6) rockIf(P.lx + Math.cos(a + 0.03) * (r + size * 1.1), P.lz + Math.sin(a + 0.03) * (r + size * 1.1), size * range(rng, 0.4, 0.75), { solid: false, mossy: 0.4 }, true);
  }
  // where the inlet falls in: big stones either side of the water, stepping down the bank, smaller ones heaped behind
  {
    const x0 = inlet[inlet.length - 1][0], z0 = P.lz - P.r;
    for (const [dz, off, size, tall] of [[-2.3, 2.0, 1.15, 1.2], [-1.0, 1.75, 1.3, 1.25], [0.25, 1.7, 1.0, 1], [1.2, 1.9, 0.7, 0.9]] as const)
      for (const s of [-1, 1]) rock(x0 + s * (off + range(rng, -0.1, 0.25)), z0 + dz + range(rng, -0.2, 0.2), size * range(rng, 0.85, 1.1), { tall, solid: false, sink: 0.3 });
    for (let k = 0; k < 14; k++) rockIf(x0 + (rng() < 0.5 ? -1 : 1) * range(rng, 2.6, 4.6), z0 + range(rng, -3.2, 1.6), range(rng, 0.3, 0.7), { solid: false }, true);
    for (const [dx, dz, size] of [[-0.35, -0.9, 0.42], [0.4, -0.2, 0.36], [-0.1, 0.6, 0.45]] as const) rock(x0 + dx, z0 + dz, size, { solid: false, sink: 0.5, mossy: 0 }); // (in the fall itself: the water breaks round them)
  }
  // where it spills: a row either side of the water down its fall
  {
    const dx = outlet[1][0] - spill[0], dz = outlet[1][1] - spill[1], l = Math.hypot(dx, dz), tx = dx / l, tz = dz / l;
    for (const [s, off, size] of [[-0.9, 1.75, 1.0], [0.5, 1.65, 1.15], [1.9, 1.7, 0.8], [3.2, 1.8, 0.6]] as const)
      for (const e of [-1, 1]) rock(spill[0] + tx * s - tz * e * off, spill[1] + tz * s + tx * e * off, size * range(rng, 0.85, 1.1), { solid: false, sink: 0.3 });
    for (let k = 0; k < 9; k++) rockIf(spill[0] + tx * range(rng, -1.5, 4.5) - tz * (rng() < 0.5 ? -1 : 1) * range(rng, 2.4, 3.8), spill[1] + tz * range(rng, -1.5, 4.5) + tx * (rng() < 0.5 ? -1 : 1) * range(rng, 2.4, 3.8), range(rng, 0.3, 0.6), { solid: false }, true);
  }
  // along the channels and the stream's banks
  const banks = (pts: P2[], step: number, chance: number, s0: number, s1: number) => {
    for (const q of along(pts, step))
      for (const e of [-1, 1]) {
        if (rng() > chance) continue;
        const size = range(rng, s0, s1), [wx, wz] = W(q.x, q.z), r = nearestRiver(wx, wz), off = riverHalfWidth(r.def, r.s) + size * 0.4 + range(rng, 0, 0.5);
        rockIf(q.x + q.nx * e * off + range(rng, -0.4, 0.4), q.z + q.nz * e * off + range(rng, -0.4, 0.4), size, { solid: false }, true);
      }
  };
  banks(inlet.slice(0, -1), 1.7, 0.55, 0.3, 0.62);
  banks(outlet.slice(1), 2.2, 0.5, 0.3, 0.7);
  const stream = STREAM.slice(0, 6).map(([x, z]) => caveFallsLocal(x, z)).filter(([, z]) => z < 62);
  ghost = false;
  banks(stream, 3.4, 0.5, 0.35, 0.95);
  // the statue's mound: a rockery: a wall of big stones round its shoulder, smaller ones up to its paved top and tumbled at its foot
  ghost = OFF.mound;
  {
    const onSteps = (x: number, z: number) => { const dx = x - M.lx, dz = z - M.lz, a = dx * ms + dz * mc; return a > 0 && Math.abs(dx * mc - dz * ms) < 1.7; };
    for (const [r, s0, s1, tall] of [[M.top + 1.5, 0.85, 1.25, 1.3], [M.top + 0.55, 0.45, 0.7, 1], [M.r - 0.9, 0.6, 1.0, 1.1], [M.r + 0.3, 0.35, 0.7, 1]] as const)
      for (let a = rng(); a < TAU; ) {
        const size = range(rng, s0, s1), x = M.lx + Math.cos(a) * (r + range(rng, -0.25, 0.25)), z = M.lz + Math.sin(a) * (r + range(rng, -0.25, 0.25));
        a += (size * 1.75) / r;
        if (onSteps(x, z) || rng() < 0.12) continue;
        rockIf(x, z, size, { mossy: 0.45, tall, sink: 0.32 });
      }
  }
  // the sand's rocks, and its kerb
  ghost = OFF.sand;
  ISLANDS.forEach(([ix, iz, ir], i) => {
    rock(S.lx + ix, S.lz + iz, ir * 0.72, { tall: i === 0 ? 1.55 : 1.05, sink: 0.2, mossy: 0.1 });
    for (let k = 0; k < (i === 2 ? 1 : 2); k++) { const a = rng() * TAU; rock(S.lx + ix + Math.cos(a) * ir * 0.72, S.lz + iz + Math.sin(a) * ir * 0.72, ir * range(rng, 0.25, 0.38), { sink: 0.2, mossy: 0.1 }); }
  });
  for (let a = 0; a < TAU; a += 0.108) rock(S.lx + Math.cos(a) * (S.r + 0.12), S.lz + Math.sin(a) * (S.r + 0.12), range(rng, 0.24, 0.33), { sink: 0.9, mossy: 0.08 });
  // (and no walking onto the raked sand: its kerb stops you, all the way round)
  if (!OFF.sand) for (let a = 0; a < TAU; a += 0.075) ctx.collisions.addCircle(...W(S.lx + Math.cos(a) * (S.r - 0.15), S.lz + Math.sin(a) * (S.r - 0.15)), 0.32);
  // by the ford, and a stone or two by each tree and lantern
  ghost = OFF.pond; // (the ford was the spill's)
  for (const [dx, dz] of [[2.0, -0.7], [-1.9, 1.0], [1.5, 2.1], [-1.3, -1.9]]) rockIf(ford[0] + dx, ford[1] + dz, range(rng, 0.4, 0.7), { solid: false }, true);
  ghost = OFF.trees;
  for (const t of TREES) for (let k = 0; k < 2; k++) if (rng() < 0.55) { const a = rng() * TAU, r = range(rng, 0.9, 1.6); rockIf(t.at[0] + Math.cos(a) * r, t.at[1] + Math.sin(a) * r, range(rng, 0.3, 0.75), { mossy: 0.4 }); }
  ghost = false;
  LANTERNS.forEach((l, i) => { ghost = (OFF.mound && i < 2) || LAWN_LANTERNS(i); if (rng() < 0.6) { const a = rng() * TAU; rockIf(l[0] + Math.cos(a) * 0.9, l[1] + Math.sin(a) * 0.9, range(rng, 0.25, 0.4), { solid: false }); } }); // (the two at the statue's steps' head gone with the mound)
  ghost = false;
  // the scree under the upper lookout's rock face: boulders fallen from it (fallsLookout.ts screeSpots), off the paths
  // and what stands. Their own random draws, and not counted among `placed`: all the garden's own stay as they were.
  {
    const sr = mulberry32(6211);
    for (const [lx, lz, size] of screeSpots()) {
      if (footpaths.some((p) => distToPolyline(p, lx, lz) < 1.4 + size * 0.6) || lines.some((l) => distToPolyline(l, lx, lz) < 0.7 + size * 0.7)) continue;
      if (circles.some(([x, z, r]) => Math.hypot(lx - x, lz - z) < r + size * 0.5) || placed.some(([x, z, r]) => Math.hypot(x - lx, z - lz) < (r + size) * 0.55)) continue;
      const batch = size < 0.42 ? pebbles : rocks[sr() < 0.5 ? 0 : 1], colour = new THREE.Color().setHSL(0.09 + sr() * 0.05, 0.05 + sr() * 0.06, 0.25 + sr() * 0.11);
      batch.add(lx, gy(lx, lz) - size * 0.3, lz, sr() * TAU, size * range(sr, 0.9, 1.3), size * range(sr, 0.6, 0.95), size * range(sr, 0.85, 1.2), colour, [(sr() - 0.5) * 0.4, (sr() - 0.5) * 0.4]);
      if (size >= 0.8) ctx.collisions.addCircle(...W(lx, lz), size * 0.6);
    }
  }
  {
    const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
    const plain = rocks.map((b, i) => b.build(root, `falls-garden-rocks-${i}`, boulder(i), rockMat, { cast: true }));
    plain.push(pebbles.build(root, 'falls-garden-pebbles', new THREE.DodecahedronGeometry(1, 0).scale(1, 0.7, 1), rockMat, { reach: 170 }));
    scannedRocks(root, rocks, pebbles, plain);
  }

  // ---- stepping stones, and the flat stones across the spill
  {
    const stones = new Batch(), GREY = [0xa9a498, 0x9d988c, 0xb3aea2, 0xa39d8f].map((c) => new THREE.Color(c));
    const [fwx, fwz] = W(ford[0], ford[1]), fq = nearestRiver(fwx, fwz), level = riverLevelAt(fq.def, fq.s, fwx, fwz) + 0.12;
    for (const line of LINES)
      for (const q of line) {
        if (waterEdge(q.x, q.z) < 0.25 || Math.hypot(q.x - Z.lx, q.z - Z.lz) < Z.r + 0.9 || onFallsPatio(q.x, q.z, 0.55)) continue;
        const o = range(rng, -0.16, 0.16), x = q.x + q.nx * o, z = q.z + q.nz * o, r = range(rng, 0.5, 0.62), e = range(rng, 1.05, 1.3);
        const turn = rng() * TAU, grey = pick(rng, GREY);
        if (!OFF.paths) stones.add(x, gy(x, z) + 0.02, z, turn, r * e, 1, r / e, grey); // (slabs laid across the way, each a little askew)
      }
    // the ford: four big flat stones in line with the path, their tops just out of the water
    const b = LINES[1], i = b.reduce((best, q, k) => (Math.hypot(q.x - ford[0], q.z - ford[1]) < Math.hypot(b[best].x - ford[0], b[best].z - ford[1]) ? k : best), 0), { tx, tz } = b[i];
    for (const s of [-1.65, -0.55, 0.55, 1.65]) {
      const turn = rng() * TAU, w = 0.58 * range(rng, 0.9, 1.1), d = 0.52 * range(rng, 0.9, 1.1), grey = pick(rng, GREY);
      if (!OFF.pond) stones.add(ford[0] + tx * s, level - 0.06 * 5, ford[1] + tz * s, turn, w, 5, d, grey);
    }
    const fa = W(ford[0] - tx * 2.4, ford[1] - tz * 2.4), fb = W(ford[0] + tx * 2.4, ford[1] + tz * 2.4);
    if (!OFF.pond) ctx.ground.addSurface(fwx - 3, fwx + 3, fwz - 3, fwz + 3, (x, z) => (distToPolyline([fa, fb], x, z) < 0.75 ? level : null));
    // and across the falls stream just below its pool: a walkway of wooden planks, square across the water from bank to
    // bank, its deck level a hand above the higher bank; laid across two stringers, on four posts standing in the water
    {
      const [cx, cz] = G.fords[1], [wx, wz] = W(cx, cz), q = nearestRiver(wx, wz), lv = riverLevelAt(q.def, q.s, wx, wz), hw = riverHalfWidth(q.def, q.s);
      const e = 0.3, dx = waterEdge(cx + e, cz) - waterEdge(cx - e, cz), dz = waterEdge(cx, cz + e) - waterEdge(cx, cz - e), l = Math.hypot(dx, dz) || 1;
      const ax = dx / l, az = dz / l; // (square across the stream: the way the distance from its middle grows)
      for (let k = 0; k < 20; k++) rng(); // (the draws of the stones that crossed here first: kept, so nothing after them in the garden moves)
      const len = 2 * (hw + 1.2), wide = 1.5, at = (s: number): P2 => [cx + ax * s, cz + az * s];
      const deck = Math.max(lv + 0.3, gy(...at(-len / 2)) + 0.1, gy(...at(len / 2)) + 0.1); // (its top)
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      g.rotation.y = Math.atan2(-az, ax); // (its own x: across the stream; z: along it)
      root.add(g);
      const planks = [mat(0x8a6845, { roughness: 0.9 }), mat(0x7d5e3e, { roughness: 0.9 })], dark = mat(0x5a4330, { roughness: 0.9 });
      const n = Math.round(len / 0.32);
      for (let i = 0; i < n; i++) g.add(box(0.28, 0.05, wide - (i % 3 === 1 ? 0.08 : 0), planks[i % 2], -len / 2 + (i + 0.5) * (len / n), deck - 0.05, (i % 3) * 0.02 - 0.02, false));
      for (const v of [-0.55, 0.55]) g.add(box(len - 0.1, 0.16, 0.12, dark, 0, deck - 0.21, v, false)); // (the stringers)
      for (const u of [-(hw - 0.25), hw - 0.25])
        for (const v of [-0.62, 0.62]) {
          const [px, pz] = [cx + ax * u - az * v, cz + az * u + ax * v], foot = Math.min(lv - 0.4, gy(px, pz) - 0.2);
          g.add(cylinder(0.07, 0.08, deck - 0.05 - foot, dark, u, foot, v, 6));
        }
      const a = W(...at(-len / 2)), b = W(...at(len / 2));
      ctx.ground.addSurface(wx - 4.5, wx + 4.5, wz - 4.5, wz + 4.5, (x, z) => (distToPolyline([a, b], x, z) < wide / 2 + 0.05 ? deck : null));
    }
    stones.build(root, 'falls-garden-stepping-stones', slabGeometry(), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), { reach: 260 });
  }

  // ---- trees
  {
    const PINE = [0x2f5a32, 0x3a6838, 0x2a4f2e, 0x34603a], MAPLE = [0xc4283a, 0xd23a3a, 0xb0222e, 0xd9502c, 0xc93a52], BLOSSOM = [0xf08db0, 0xf4a3c0, 0xee7fa6, 0xf7b6cd], LEAFY = [0x4f8a3a, 0x5d9a3f, 0x6aa346, 0x447c36];
    const pines = new Batch(), spread = new Batch();
    for (const t of TREES) {
      const [lx, lz] = t.at, y = gy(lx, lz), turn = rng() * TAU, tall = range(rng, 0.92, 1.1);
      const colour = new THREE.Color(pick(rng, t.kind === 'pine' ? PINE : t.kind === 'maple' ? MAPLE : t.kind === 'cherry' ? BLOSSOM : LEAFY));
      if (t.gone || OFF.trees) continue;
      (t.kind === 'pine' ? pines : spread).add(lx, y, lz, turn, t.s, t.s * tall * (t.kind === 'cherry' ? 1.12 : 1), t.s, colour);
      ctx.collisions.addCircle(...W(lx, lz), 0.3 * t.s, false, true);
    }
    const leaf = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
    const cp = cloudPine(), sp = spreadingTree();
    pines.build(root, 'falls-garden-pine-wood', cp.wood, mat(0x4a3324, { roughness: 0.9, flatShading: true }), { cast: true, plain: true });
    pines.build(root, 'falls-garden-pine-needles', cp.leaf, leaf, { cast: true });
    spread.build(root, 'falls-garden-tree-wood', sp.wood, mat(0x5a3d26, { roughness: 0.9, flatShading: true }), { cast: true, plain: true });
    spread.build(root, 'falls-garden-tree-crowns', sp.leaf, leaf, { cast: true });

    // ---- shrubs: clipped domes in drifts, a fifth of the drifts azaleas in flower (none while they're taken out)
    const shrubs = new Batch(), blossom = new Batch();
    if (!OFF.shrubs) {
      const GREENS = [0x4f7f37, 0x5d8f3c, 0x3f6e33, 0x6f9a45, 0x557d3a, 0x3d6a3a, 0x628a3e], AZALEA = [0xe86a9a, 0xf2a0bd, 0xd94f7a, 0xf6efec, 0xcf3f5a, 0xe98bb0, 0x8f7fd6, 0x7a8ee0, 0xa58be0, 0xf0c64a, 0xe86a9a, 0xf2a0bd];
      // (two in five of them taken out again, by a draw of their own: each still drawn and its room kept, so nothing else in
      // the garden moves, the rest left standing where they were)
      const thin = mulberry32(4040);
      const shrub = (lx: number, lz: number, s: number, bloom: number | null) => {
        if (!clear(lx, lz, 0.2 * s) || placed.some(([x, z, r]) => Math.hypot(x - lx, z - lz) < (r + s * 0.8) * 0.62)) return;
        const c = new THREE.Color(pick(rng, GREENS)).offsetHSL((rng() - 0.5) * 0.02, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.05);
        const y = gy(lx, lz), turn = rng() * TAU, sx = s * range(rng, 0.9, 1.2), sy = s * range(rng, 0.8, 1.15), sz = s * range(rng, 0.9, 1.2);
        const keep = thin() >= 0.4;
        if (keep) shrubs.add(lx, y, lz, turn, sx, sy, sz, c);
        if (bloom !== null) { const turn2 = rng() * TAU, bc = new THREE.Color(bloom).offsetHSL((rng() - 0.5) * 0.02, 0, (rng() - 0.5) * 0.06); if (keep) blossom.add(lx, y, lz, turn2, sx, sy, sz, bc); }
        placed.push([lx, lz, s * 0.8]);
      };
      /** A drift of them: `n` tried within `spreadR` m, sized `s0`…`s1` (a dome's reach, m); `flower`: the chance it's a drift in bloom (one colour). */
      const drift = (cx: number, cz: number, n: number, spreadR: number, s0 = 0.32, s1 = 0.62, flower = 0.25) => {
        const colour = rng() < flower ? pick(rng, AZALEA) : null;
        for (let k = 0; k < n; k++) {
          const a = rng() * TAU, r = Math.sqrt(rng()) * spreadR;
          shrub(cx + Math.cos(a) * r, cz + Math.sin(a) * r * 0.8, range(rng, s0, s1), colour !== null && rng() < 0.8 ? colour : null);
        }
      };
      // round the pond, between the rocks
      for (let a = 0.1; a < TAU; a += 0.22) { const r = fallsPondReach(a) + range(rng, 1.2, 3.2); drift(P.lx + Math.cos(a) * r, P.lz + Math.sin(a) * r, 3 + Math.floor(rng() * 4), 1.3, 0.3, 0.62, 0.35); }
      // either side of the stones
      LINES.forEach((line, li) => line.forEach((q, i) => {
        if (i % 2 !== li % 2) return;
        for (const e of [-1, 1]) if (rng() < 0.8) { const off = range(rng, 1.6, 2.8); drift(q.x + q.nx * e * off, q.z + q.nz * e * off, 3 + Math.floor(rng() * 4), 1.0, 0.28, 0.55, 0.4); }
      }));
      // the mound: thick behind the statue and down its sides, low by the steps
      for (let a = 0; a < TAU; a += 0.24) {
        const back = Math.cos(a - Math.atan2(-mc, -ms));
        drift(M.lx + Math.cos(a) * (M.r + range(rng, 0.6, 2.4)), M.lz + Math.sin(a) * (M.r + range(rng, 0.6, 2.4)), 4 + Math.floor(rng() * 3), 1.2, 0.35, back > 0.2 ? 0.95 : 0.6, 0.25);
      }
      for (let k = 0; k < 40; k++) { const a = rng() * TAU, r = range(rng, M.top + 0.9, M.r); shrub(M.lx + Math.cos(a) * r, M.lz + Math.sin(a) * r, range(rng, 0.26, 0.45), rng() < 0.4 ? pick(rng, AZALEA) : null); }
      // the sand: a hedge of domes round its back and sides (open at the front, where its bench looks in)
      for (let a = 0; a < TAU; a += 0.17) {
        if (Math.abs(Math.atan2(Math.sin(a - 0.9), Math.cos(a - 0.9))) < 0.8) continue;
        drift(S.lx + Math.cos(a) * (S.r + range(rng, 1.3, 2.6)), S.lz + Math.sin(a) * (S.r + range(rng, 1.3, 2.6)), 4, 1.0, 0.4, 0.8, 0.2);
      }
      // the channels' and the stream's banks
      for (const [pts, step, lo, hi] of [[inlet.slice(0, -1), 2.4, 1.6, 2.6], [outlet.slice(1), 3, 1.8, 3.2], [stream, 3.6, 2.6, 4.6]] as [P2[], number, number, number][])
        for (const q of along(pts, step)) for (const e of [-1, 1]) if (rng() < 0.7) drift(q.x + q.nx * e * range(rng, lo, hi), q.z + q.nz * e * range(rng, lo, hi), 3 + Math.floor(rng() * 3), 1.0, 0.28, 0.55, 0.3);
      // the pavilion, the bridge's ends, the benches' backs
      for (let a = 0; a < TAU; a += 0.5) drift(...side(a, Z.r + range(rng, 1.6, 2.8)), 4, 0.9, 0.35, 0.7, 0.35);
      for (const t of toes) drift(t[0], t[1], 10, 3.2, 0.3, 0.6, 0.35);
      for (const b of BENCHES) drift(b.at[0] - Math.sin(b.face) * 1.7, b.at[1] - Math.cos(b.face) * 1.7, 8, 1.6, 0.4, 0.8, 0.3);
      // big drifts at the garden's edges, and the ground between everything filled in: thick in patches, the moss left open between
      for (const [x, z, n] of [[-38, 37, 8], [-40.5, 46, 8], [-33, 57, 7], [-25, 60, 6], [-33.5, 24, 7], [-36.5, 17.5, 5], [-24, 14.5, 6], [-7, 61, 4], [6, 61, 4], [19, 57.5, 6], [28, 56.5, 5], [37.5, 44, 6], [39.5, 34, 5], [32, 19.5, 4], [-1, 21.5, 5], [10, 21, 3]] as [number, number, number][])
        drift(x, z, n + 4, 3, 0.55, 1.1, 0.2);
      for (let k = 0; k < 1050; k++) {
        const a = rng() * TAU, r = Math.sqrt(rng()), x = -3 + Math.cos(a) * r * 36, z = 36 + Math.sin(a) * r * 25;
        const n = noise2(x * 0.15 + 40, z * 0.15 + 7);
        if (n < 0.4) continue;
        drift(x, z, 2 + Math.floor(rng() * 3), 1.0, 0.26, 0.42 + (n - 0.4) * 0.7, 0.35);
      }
      for (const t of TREES) if (rng() < 0.75) drift(t.at[0] + range(rng, -1.6, 1.6), t.at[1] + range(rng, -1.6, 1.6), 4 + Math.floor(rng() * 3), 1.5, 0.3, 0.6, 0.3);
    }
    shrubs.build(root, 'falls-garden-shrubs', shrubGeometry(), leaf, { reach: 260 });
    blossom.build(root, 'falls-garden-blossom', blossomGeometry(), leaf, { reach: 170 });

    // ---- reeds at the water: the pond's rim, the channels, the stream
    const reeds = new Batch(), REED = [0x5c8a3a, 0x6b9a40, 0x4d7a36, 0x7aa548].map((c) => new THREE.Color(c));
    const reed = (lx: number, lz: number) => {
      if (lz < 10 || occupied(lx, lz, 0) || onFallsPatio(lx, lz, 0.6, 1.5) || (!OFF.paths && lines.some((l) => distToPolyline(l, lx, lz) < 0.7)) || placed.some(([x, z, r]) => Math.hypot(x - lx, z - lz) < r * 0.7)) return;
      const turn = rng() * TAU, sx = range(rng, 0.8, 1.3), sy = range(rng, 0.8, 1.5), sz = range(rng, 0.8, 1.3), c = pick(rng, REED);
      if (!onPoolRugs(lx, lz, 0.4)) reeds.add(lx, gy(lx, lz) - 0.03, lz, turn, sx, sy, sz, c);
    };
    if (!OFF.pond) for (let k = 0; k < 110; k++) { const a = rng() * TAU, r = fallsPondReach(a) + range(rng, -0.1, 0.9); reed(P.lx + Math.cos(a) * r, P.lz + Math.sin(a) * r); }
    for (const pts of [...(OFF.pond ? [] : [inlet.slice(0, -1), outlet.slice(1)]), stream])
      for (const q of along(pts, 1.5)) for (const e of [-1, 1]) if (rng() < 0.5) {
        const r = nearestRiver(...W(q.x, q.z)), off = riverHalfWidth(r.def, r.s) + range(rng, 0, 0.8);
        reed(q.x + q.nx * e * off, q.z + q.nz * e * off);
      }
    for (let k = 0; k < 900; k++) { // (and tall grass in tufts over the garden's ground, between the shrubs)
      const a = rng() * TAU, r = Math.sqrt(rng()), x = -3 + Math.cos(a) * r * 36, z = 36 + Math.sin(a) * r * 25;
      if (clear(x, z, 0) && !placed.some(([px, pz, pr]) => Math.hypot(px - x, pz - z) < pr * 0.8)) {
        const turn = rng() * TAU, sx = range(rng, 0.6, 1.0), sy = range(rng, 0.45, 0.9), sz = range(rng, 0.6, 1.0), c = pick(rng, REED);
        if (!onPoolRugs(x, z, 0.4)) reeds.add(x, gy(x, z) - 0.03, z, turn, sx, sy, sz, c);
      }
    }
    const blade = (lean: number, turn: number, h: number) => new THREE.ConeGeometry(0.05, h, 3, 1, true).translate(0, h / 2, 0).rotateZ(lean).rotateY(turn);
    const reedMesh = reeds.build(root, 'falls-garden-reeds', merge([blade(0, 0, 0.95), blade(0.3, 0.4, 0.8), blade(-0.28, 1.9, 0.85), blade(0.42, 3.4, 0.6), blade(-0.4, 4.6, 0.7)]), leaf, { reach: 130 });
    if (reedMesh) ctx.detailMeshes.push(reedMesh);
  }

  // ---- carpets round the waterfall's pool (config/layout.ts POOL_RUGS): woven rugs lying on the ground as it goes, a
  // cushion on each facing the water and the fall, a seat each. (No random numbers: the garden's stay as they were.)
  {
    const spots: [number, number, number][] = [];
    poolRugs().forEach((R, k) => {
      const tf = Math.sin(R.face), tc = Math.cos(R.face), at = (u: number, v: number): P2 => [R.lx + u * tc + v * tf, R.lz - u * tf + v * tc];
      const geo = new THREE.PlaneGeometry(POOL_RUGS.w, POOL_RUGS.d, 14, 9).rotateX(-Math.PI / 2), p = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) { // (each point of it on the ground under it, a finger's breadth up)
        const u = p.getX(i), v = p.getZ(i), [lx, lz] = at(u, v);
        p.setXYZ(i, lx, gy(lx, lz) + 0.025, lz);
      }
      geo.computeVertexNormals();
      const rug = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: rugTexture(k % 2), roughness: 1 }));
      rug.receiveShadow = true;
      root.add(rug);
      const [lx, lz] = at(0, 0.2), h = gy(lx, lz) + 0.03, rot = R.face + YAW, fx = Math.sin(rot), fz = Math.cos(rot), [wx, wz] = W(lx, lz), id = `river-mat-${k}`;
      spots.push([lx, h, lz]);
      ctx.seats.set(id, { id, kind: 'cushion', x: wx, y: h + CUSHION_SEAT_Y, z: wz, yaw: rot + Math.PI, exit: [-fx * 0.95, -fz * 0.95], occupiedBy: null });
    });
    root.add(roundCushions(spots));
  }

  ctx.scene.add(root);
  if (import.meta.env.DEV) {
    let tris = 0, things = 0;
    root.traverse((o) => { const m = o as THREE.InstancedMesh; if (m.isInstancedMesh) { tris += ((m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3) * m.count; things += m.count; } });
    console.info(`[falls garden] ${OFF.trees ? 0 : TREES.filter((t) => !t.gone).length} trees, ${things} instanced things in all (rocks, shrubs, stones, reeds, lanterns), ${Math.round(tris / 1000)}k triangles, ${OFF.beds ? 0 : BEDS.length} flower beds`);
  }

  // ---- flower beds (in the world: where each lies, and turned with the garden)
  const beds: FlowerBed[] = BEDS.map((b) => { const [x, z] = W(b.lx, b.lz); return { x, z, w: b.w, d: b.d, yaw: b.yaw + YAW, kinds: b.kinds }; });
  if (!OFF.beds) buildFlowerBeds(ctx, beds);
}
