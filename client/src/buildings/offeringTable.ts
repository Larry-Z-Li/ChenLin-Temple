import * as THREE from 'three';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { hallAt, nearHall } from '../core/interiorCull';
import { glowTexture } from '../core/textures';
import { box, cylinder, mat } from './materials';

/**
 * Long offering table: incense bowl + stack of incense, candles, and empty fruit plates.
 * The future incense / fruit-offering features attach to `ctx.offeringTables`.
 */
export function buildOfferingTable(ctx: WorldContext, hallId: string, x: number, floorY: number, z: number, length: number) {
  const g = new THREE.Group();
  // (a hall's table is 20 cm deeper at the back, for its raised row of trays; the front, where people kneel, stays put)
  const tiered = length >= 4.5, H = 0.85, D = tiered ? 1.1 : 0.9, zc = tiered ? z - 0.1 : z;
  const wood = mat(THEME.table, { roughness: 0.55 });
  g.add(box(length, 0.08, D, wood, x, floorY + H - 0.08, zc));
  g.add(box(length - 0.3, H - 0.08, D - 0.25, mat(0x4a2214, { roughness: 0.6 }), x, floorY, zc));
  g.add(box(length + 0.02, 0.12, D + 0.02, mat(THEME.altarTrim, { metalness: 0.6, roughness: 0.4 }), x, floorY + H - 0.2, zc));
  ctx.collisions.addBoxCentered(x, zc, length + 0.1, D + 0.1);

  const top = floorY + H;
  const bronze = mat(THEME.bronze, { metalness: 0.8, roughness: 0.35 });

  // Incense bowl (centre) filled with ash: wide enough for many people's sticks
  g.add(cylinder(0.42, 0.3, 0.3, bronze, x, top, z, 24));
  g.add(cylinder(0.39, 0.39, 0.01, mat(0xb9b3a6, { roughness: 1 }), x, top + 0.26, z, 24));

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
  stack.position.set(x + 0.62, top, z);
  g.add(stack);

  // Altar candles at both ends, plus a small lighting candle right beside the incense.
  const flames: THREE.Sprite[] = [];
  const candleXs = [x - (length / 2 - 0.35), x + (length / 2 - 0.35)];
  if (length >= 3) candleXs.push(x + 0.98); // short tables light from the end candle, already close by
  for (const cx of candleXs) {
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
  const TIER_R = 0.24, TIER_PILE = [...ring(0.16, 0, 7), ...ring(0.095, 0.08, 4, 0.45)]; // (11 a tier, 33 a stand)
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
  // along the front, as many as the table has room for: a stand every metre or so either side of the middle (the incense
  // bowl, the incense and the lighting candle), the outermost clear of the end candles…
  const s0 = 1.4, s1 = length / 2 - 0.78;
  if (s1 >= s0 - 1e-6) {
    const k = Math.floor((s1 - s0) / 1.2) + 1;
    for (let i = 0; i < k; i++) {
      const d = k === 1 ? s0 : s0 + ((s1 - s0) * i) / (k - 1);
      stand(x - d, z + 0.08);
      stand(x + d, z + 0.08);
    }
  }
  // …and (a hall's) two more in a row behind, either side of the bowl, clear of the candles on the front line
  if (tiered) for (const dx of [-0.95, 0.95]) stand(x + dx, z - 0.42);

  ctx.offeringTables.push({ hallId, x, y: top, z, length, slots, bowl: { x, y: top + 0.27, z, r: 0.36 } });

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
