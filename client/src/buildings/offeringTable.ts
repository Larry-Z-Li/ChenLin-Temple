import * as THREE from 'three';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { hallAt, nearHall } from '../core/interiorCull';
import { glowTexture } from '../core/textures';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { waterChaliceKit } from '../activities/waterTable';
import { PERFUME_PER_TRAY, PERFUME_TRAYS, WATER_CHALICES } from '../../../shared/protocol';
import { box, cylinder, mat } from './materials';

/** Every hall's table is this size (m). (It was 7.2: lengthened 1.8 m, the candles, fruit stands and vases moving out with its ends, for the two big perfume trays either side of the incense bowl.) */
export const TABLE_LENGTH = 9;
/** A bottle of perfume on the table's trays stands this many times the size it's made (activities/perfumeKit.ts: 9 cm): seen from where one kneels, the bottles were specks. */
export const PERFUME_ON_TABLE = 2;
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
  // (the table is 30 cm deeper at the back, for its vases and the step the water chalices stand on; the front, where
  // people kneel, stays put)
  const H = 0.85, D = 1.2, zc = z - 0.15;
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
  stack.position.set(x + 0.47, top, z + 0.26); // (beside the bowl, in front of the chalices' step)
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
  // Left to right: candle [stand stand] [12 vases] tray, bowl, the seven chalices behind it, tray [12 vases] [stand stand]
  // candle: the fruit and vases measured in from the ends
  const end = length / 2;
  for (const s of [-1, 1]) for (const d of [0.72, 1.3]) stand(x + s * (end - d), z + 0.08); // (the plates clear the candles and each other)

  // Twenty-four vases (VASES), twelve each side between the fruit stands and the perfume tray: four across and three
  // deep, the middle row on a red-lacquer step and the back row on a higher one (like the chalices'), so the back bunches
  // show over the front ones from where one kneels. Empty here: flowers come from the flower beds (offerings.ts).
  const lacquer = mat(0x9c1f17, { roughness: 0.35 });
  const vases: { x: number; y: number; z: number }[] = [];
  const vg: THREE.BufferGeometry[] = [];
  const VASE_D = [1.8, 2.1, 2.4, 2.7], VASE_ROWS = [{ dz: 0.02, h: 0 }, { dz: -0.27, h: 0.1 }, { dz: -0.55, h: 0.2 }]; // (in from the ends; 30 cm apart: a full bunch is ~26 cm across)
  for (const s of [-1, 1]) {
    const cx = x + s * (end - (VASE_D[0] + VASE_D[3]) / 2), w = VASE_D[3] - VASE_D[0] + 0.28;
    for (const r of VASE_ROWS) {
      if (r.h) { // the step under this row, running to the table's back edge
        const back = zc - D / 2 + 0.04, front = z + r.dz + 0.14;
        g.add(box(w, r.h, front - back, lacquer, cx, top, (front + back) / 2, false));
        g.add(box(w + 0.02, 0.012, 0.01, gold, cx, top + r.h - 0.012, front, false)); // gilt front edge
      }
      for (const d of VASE_D) {
        const v = { x: x + s * (end - d), y: top + r.h + VASE_H, z: z + r.dz };
        vg.push(vaseGeometry().clone().translate(v.x, top + r.h, v.z));
        vases.push(v);
      }
    }
  }
  vases.sort((a, b) => a.x - b.x || a.z - b.z);
  const vaseMesh = new THREE.Mesh(mergeGeometries(vg)!, mat(0x8fb8a4, { roughness: 0.22, metalness: 0.05 }));
  vaseMesh.castShadow = false;
  vaseMesh.receiveShadow = true;
  g.add(vaseMesh);

  // 供水: seven gilt chalices in a row behind the incense bowl, on a low red-lacquer step with gilt edges (so they stand
  // clear of the bowl, seen from the front). Empty here: their water is the hall's (offerings.ts), a fifth fuller for
  // every jug poured along them.
  const STEP_W = 1.96, STEP_D = 0.24, STEP_H = 0.2, STEP_Z = z - 0.5, GAP = 0.28; // (the chalices 23 cm across: 28 cm apart, clear of the bowl in front and the vases either side)
  g.add(box(STEP_W, STEP_H, STEP_D, lacquer, x, top, STEP_Z, false));
  g.add(box(STEP_W + 0.02, 0.012, STEP_D + 0.01, gold, x, top + STEP_H - 0.004, STEP_Z, false)); // gilt top edge
  g.add(box(STEP_W + 0.02, 0.025, 0.008, gold, x, top + STEP_H - 0.03, STEP_Z + STEP_D / 2, false)); // gilt band on the front
  const kit = waterChaliceKit(), chalices: { x: number; y: number; z: number }[] = [], cups: THREE.BufferGeometry[] = [];
  for (let i = 0; i < WATER_CHALICES; i++) {
    const c = { x: x + (i - (WATER_CHALICES - 1) / 2) * GAP, y: top + STEP_H + 0.008, z: STEP_Z };
    chalices.push(c);
    cups.push(kit.cup.clone().translate(c.x, c.y, c.z));
  }
  const cupMesh = new THREE.Mesh(mergeGeometries(cups)!, kit.gold);
  cupMesh.castShadow = false;
  g.add(cupMesh);

  // 香水: two trays for bottles of perfume, one each side of the incense bowl (between it and the vases): red lacquer
  // with a gilt rim, twenty places to a tray, five across and four deep, filled from the front left. Big trays for big
  // bottles (PERFUME_ON_TABLE): a metre across, most of the table's depth.
  const perfume: { x: number; y: number; z: number }[] = [];
  const PITCH = 0.085 * PERFUME_ON_TABLE, COLS = 5, ROWS = PERFUME_PER_TRAY / COLS;
  const TRAY_W = COLS * PITCH + 0.1, TRAY_D = ROWS * PITCH + 0.1, TRAY_X = 0.62 + TRAY_W / 2, TRAY_Z = z + 0.02;
  for (let tray = 0; tray < PERFUME_TRAYS; tray++) {
    const tx = x + (tray === 0 ? -1 : 1) * TRAY_X;
    g.add(box(TRAY_W, 0.024, TRAY_D, lacquer, tx, top, TRAY_Z, false));
    for (const s of [-1, 1]) {
      g.add(box(TRAY_W + 0.03, 0.045, 0.018, gold, tx, top, TRAY_Z + s * (TRAY_D / 2), false));
      g.add(box(0.018, 0.045, TRAY_D + 0.03, gold, tx + s * (TRAY_W / 2), top, TRAY_Z, false));
    }
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) perfume.push({ x: tx + (c - (COLS - 1) / 2) * PITCH, y: top + 0.024, z: TRAY_Z + TRAY_D / 2 - 0.05 - PITCH / 2 - r * PITCH });
  }

  ctx.offeringTables.push({
    hallId, x, y: top, z, length, slots, bowl: { x, y: top + 0.27, z: bz, r: 0.28 }, vases, chalices, perfume,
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
