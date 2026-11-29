import * as THREE from 'three';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { hallAt, nearHall } from '../core/interiorCull';
import { glowTexture } from '../core/textures';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, cylinder, mat } from './materials';

/** Every hall's table is this size (m). */
export const TABLE_LENGTH = 7.2;
const VASE_H = 0.4;
let vaseGeo: THREE.BufferGeometry | null = null;
/** A celadon baluster vase (foot, round belly, narrow neck, flared lip), standing on y = 0. */
function vaseGeometry() {
  if (vaseGeo) return vaseGeo;
  const pts = [[0.001, 0], [0.04, 0], [0.046, 0.02], [0.05, 0.035], [0.07, 0.08], [0.09, 0.15], [0.088, 0.21], [0.065, 0.28], [0.04, 0.33], [0.036, 0.36], [0.05, 0.4], [0.042, 0.4], [0.03, 0.36], [0.03, 0.3]].map(([r, y]) => new THREE.Vector2(r, y));
  return (vaseGeo = new THREE.LatheGeometry(pts, 14));
}


/**
 * Long offering table: incense bowl + stack of incense, candles, and empty fruit plates.
 * The future incense / fruit-offering features attach to `ctx.offeringTables`.
 */
export function buildOfferingTable(ctx: WorldContext, hallId: string, x: number, floorY: number, z: number, length = TABLE_LENGTH) {
  const g = new THREE.Group();
  // (the table is 20 cm deeper at the back, for its raised row of racks and vases; the front, where people kneel, stays put)
  const H = 0.85, D = 1.1, zc = z - 0.1;
  const wood = mat(THEME.table, { roughness: 0.55 });
  g.add(box(length, 0.08, D, wood, x, floorY + H - 0.08, zc));
  g.add(box(length - 0.3, H - 0.08, D - 0.25, mat(0x4a2214, { roughness: 0.6 }), x, floorY, zc));
  g.add(box(length + 0.02, 0.12, D + 0.02, mat(THEME.altarTrim, { metalness: 0.6, roughness: 0.4 }), x, floorY + H - 0.2, zc));
  ctx.collisions.addBoxCentered(x, zc, length + 0.1, D + 0.1);

  const top = floorY + H;
  const bronze = mat(THEME.bronze, { metalness: 0.8, roughness: 0.35 });

  // Incense bowl (front centre) filled with ash: wide enough for many people's sticks
  const bz = z + 0.1;
  g.add(cylinder(0.34, 0.25, 0.3, bronze, x, top, bz, 24));
  g.add(cylinder(0.31, 0.31, 0.01, mat(0xb9b3a6, { roughness: 1 }), x, top + 0.26, bz, 24));

  // Stack of ready incense sticks in a holder, beside the bowl
  const stack = new THREE.Group();
  stack.add(cylinder(0.07, 0.07, 0.12, bronze, 0, 0, 0, 10));
  const stickMat = mat(0x9c4a2a, { roughness: 0.9 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, r = 0.03 + (i % 3) * 0.012;
    const s = cylinder(0.005, 0.005, 0.38, stickMat, Math.cos(a) * r, 0.05, Math.sin(a) * r, 4);
    s.castShadow = false;
    stack.add(s);
  }
  stack.position.set(x + 0.43, top, z + 0.24); // (between the bowl and the right 供水 stand, clear of its bowls)
  g.add(stack);

  // Altar candles at both ends
  const flames: THREE.Sprite[] = [];
  for (const cx of [x - (length / 2 - 0.2), x + (length / 2 - 0.2)]) {
    g.add(cylinder(0.12, 0.14, 0.06, bronze, cx, top, z, 12));
    g.add(cylinder(0.05, 0.05, 0.3, mat(0xf4ead2, { roughness: 0.6 }), cx, top + 0.06, z, 10));
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffb347, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    flame.position.set(cx, top + 0.42, z);
    flame.scale.set(0.12, 0.2, 1);
    g.add(flame);
    flames.push(flame);
  }

  // Fruit offerings go on three-tier stands: three white porcelain plates of one size on a gold rod, a ring on top to lift
  // it by, the fruit round each tier in a ring clear of the rod (13 cm of fruit under 26 cm between tiers)
  const slots: { x: number; y: number; z: number; pile?: number[][] }[] = [];
  const porcelain = mat(0xf4f1ea, { roughness: 0.22 }), gold = mat(THEME.goldLeaf, { metalness: 0.85, roughness: 0.28 });
  const ring = (r: number, y: number, n: number, a0 = 0) => Array.from({ length: n }, (_, i) => [Math.cos(a0 + (i / n) * Math.PI * 2) * r, y, Math.sin(a0 + (i / n) * Math.PI * 2) * r]);
  // (bigger plates: 20 a tier in three rings, 60 a stand, 240 a table = MAX_FRUIT_PER_HALL)
  const TIER_R = 0.27, TIER_PILE = [...ring(0.205, 0, 11), ...ring(0.13, 0.07, 7, 0.3), ...ring(0.085, 0.135, 2, 1.0)];
  const stand = (tx: number, tz: number) => {
    g.add(cylinder(0.012, 0.012, 0.72, gold, tx, top, tz, 8)); // the rod
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 16), gold); // the ring on top
    handle.position.set(tx, top + 0.77, tz);
    g.add(handle);
    for (const ty of [0, 0.26, 0.52]) {
      g.add(cylinder(TIER_R, TIER_R * 0.82, 0.035, porcelain, tx, top + ty, tz, 24)); // a shallow dish
      g.add(cylinder(0.022, 0.022, 0.02, gold, tx, top + ty + 0.03, tz, 8)); // its collar on the rod
      slots.push({ x: tx, y: top + ty + 0.035, z: tz, pile: TIER_PILE });
    }
  };
  // Left to right: candle [stand stand] [4 vases] [供水 stand] bowl [供水 stand] [4 vases] [stand stand] candle: the fruit
  // and vases measured in from the ends, the water stands out from the middle
  const end = length / 2;
  for (const s of [-1, 1]) for (const d of [0.72, 1.3]) stand(x + s * (end - d), z + 0.08); // (the plates clear the candles and each other)

  // Eight vases, two rows of two each side of the middle, empty (flowers come from the flower beds)
  const vases: { x: number; y: number; z: number }[] = [];
  const vg: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const row: { x: number; y: number; z: number }[] = [];
    for (const dz of [-0.42, -0.12]) for (const d of [1.88, 2.1]) row.push({ x: x + s * (end - d), y: top + VASE_H, z: z + dz });
    row.sort((a, b) => a.x - b.x);
    for (const v of row) { vg.push(vaseGeometry().clone().translate(v.x, top, v.z)); vases.push(v); }
  }
  vases.sort((a, b) => a.x - b.x || a.z - b.z);
  const vaseMesh = new THREE.Mesh(mergeGeometries(vg)!, mat(0x8fb8a4, { roughness: 0.22, metalness: 0.05 }));
  vaseMesh.castShadow = false;
  vaseMesh.receiveShadow = true;
  g.add(vaseMesh);

  // Two 供水 stands, one each side of the incense bowl: five red-lacquer steps rising to the back of the table, gilt
  // edges, a row of 5 offering bowls a step: 25 a stand, 50 in all (MAX_WATER_PER_HALL). The tiers are listed step by
  // step, left stand then right, so the bowls fill both stands' front steps first (offerings.ts: RACK_ROW a tier).
  const lacquer = mat(0x9c1f17, { roughness: 0.35 });
  const rackTiers: { y: number; z: number; x0: number; x1: number }[] = [];
  const RW = 0.78, TD = 0.14, RZ = z + 0.05, RX = 0.84;
  for (let i = 0; i < 5; i++)
    for (const s of [-1, 1]) {
      const h = 0.1 * (i + 1), tz = RZ - TD * (i + 0.5), ty = top + h, cx = x + s * RX;
      g.add(box(RW, h, TD, lacquer, cx, top, tz, false));
      g.add(box(RW + 0.02, 0.012, TD + 0.01, gold, cx, ty - 0.004, tz, false)); // gilt top edge
      g.add(box(RW + 0.02, 0.025, 0.008, gold, cx, ty - 0.03, tz + TD / 2, false)); // gilt band on the front
      rackTiers.push({ y: ty, z: tz, x0: cx - RW / 2 + 0.09, x1: cx + RW / 2 - 0.09 });
    }

  ctx.offeringTables.push({
    hallId, x, y: top, z, length, slots, bowl: { x, y: top + 0.27, z: bz, r: 0.28 }, vases,
    waterRack: { x, y: top, z: RZ - TD * 2.5, tiers: rackTiers },
  });

  let layer = -1;
  const at = new THREE.Vector3();
  ctx.updaters.push((_dt, time) => {
    if (layer <= 0) { flames[0].getWorldPosition(at); layer = hallAt(at.x, at.z) || -1; } // (the hall's layer, once the world is built)
    if (layer > 0 && !nearHall(layer, 50)) return; // too far to see them flicker
    flames.forEach((f, i) => {
      const k = 1 + 0.12 * Math.sin(time * 13 + i * 2.1) + 0.06 * Math.sin(time * 29 + i);
      f.scale.set(0.12 * k, 0.21 * k, 1);
    });
  });
  return g;
}
