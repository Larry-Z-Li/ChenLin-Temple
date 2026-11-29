import * as THREE from 'three';
import { BRIDGE_APPROACH } from '../config/layout';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { allBridges, bridgePoint, inBridge, BRIDGE_HALF_WIDTH } from '../world/bridgePlan';
import { haloPoints, nightGlow } from '../world/nightGlow';
import { addLamp } from '../world/lightPool';
import { box, cylinder, mat } from './materials';

/**
 * 亭橋, the pavilion bridge: a flat stone deck on piers with low parapets, and at its middle an open pavilion: four red
 * columns on plinths, seat rails between them, a dark-tiled hip roof with upturned corners, a ridge and gold tips. A stone
 * wedge leads up at each end. Each is ~1.2k triangles, every piece a plain-coloured mesh the static merge folds into the
 * world's (shadows only from the deck, columns and roof). Two small paper lanterns hang under the eaves and glow at night
 * (a painted pool on the ground each, and one halo point each, all in a single draw).
 *
 * Built along the group's local X (rotated by the bridge's yaw), its local y = 0 at the deck's top.
 */
const DECK_W = 2.4, DECK_T = 0.3, RISE = 0.5;
const ROOF = { ax: 2.8, az: 2.6, hr: 1.15, lift: 0.45, r0: 0.12, m: 14 };

/** The hip roof's geometry: a concave slope with its four corners flung up (as dev/bridgeMocks2.ts), flat-shaded quads. */
function roofGeometry() {
  const { ax, az, hr, lift, r0, m } = ROOF, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= m; i++)
    for (let j = 0; j <= m; j++) {
      const x = -ax + (2 * ax * i) / m, z = -az + (2 * az * j) / m, tx = Math.abs(x) / ax, tz = Math.abs(z) / az;
      const tt = Math.min(1, Math.max(0, (Math.max(tx, tz) - r0) / (1 - r0)));
      pos.push(x, hr * (1 - tt) ** 1.8 + lift * (tx * tz) ** 3, z);
    }
  for (let i = 0; i < m; i++)
    for (let j = 0; j < m; j++) {
      const a = i * (m + 1) + j, b = a + 1, c = a + m + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** A wedge: its top edge at the deck's end (height `hi`), sloping down BRIDGE_APPROACH to `lo` at the toe; `w` wide, sides closed (6 triangles). `dir` = which end (+1: towards +X). */
function wedgeGeometry(hi: number, lo: number, w: number, dir: 1 | -1) {
  const a = BRIDGE_APPROACH * dir, h = w / 2, bot = lo - 0.05;
  // vertices: 0-1 the top at the deck's end (z -h, +h), 2-3 the toe, 4-5 the end's foot, 6-7 the toe's foot
  const p = [0, hi, -h, 0, hi, h, a, lo, -h, a, lo, h, 0, bot, -h, 0, bot, h, a, bot, -h, a, bot, h];
  const tris = [0, 1, 3, 0, 3, 2, 0, 2, 6, 0, 6, 4, 1, 7, 3, 1, 5, 7];
  if (dir < 0) for (let i = 0; i < tris.length; i += 3) [tris[i + 1], tris[i + 2]] = [tris[i + 2], tris[i + 1]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(tris);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

export function buildFootBridges(ctx: WorldContext) {
  const stone = mat(0xb9b2a5, { roughness: 0.95 }), red = mat(THEME.column, { roughness: 0.5 });
  const gold = mat(THEME.goldLeaf, { metalness: 0.7, roughness: 0.35 }), tile = mat(0x3a3f46, { roughness: 0.7, flatShading: true });
  const ceiling = mat(0x6b4a2e, { roughness: 0.85 }), dark = mat(0x8d8a80, { roughness: 1 });
  const roofGeo = roofGeometry();
  const haloPos: number[] = [], haloCol: number[] = [];
  let tris = 0;

  for (const b of allBridges()) {
    const L = b.length, half = L / 2, hw = BRIDGE_HALF_WIDTH;
    // ground at the two toes; the deck stands RISE above the higher
    const toe = ([-1, 1] as const).map((e) => ctx.ground.heightAt(...bridgePoint(b, e * (half + BRIDGE_APPROACH), 0)));
    const top = Math.max(toe[0], toe[1], 0) + RISE;
    const g = new THREE.Group();
    g.position.set(b.x, top, b.z);
    g.rotation.y = b.yaw;
    const add = (...o: THREE.Mesh[]) => g.add(...o);
    const lowShadow = (m: THREE.Mesh) => ((m.castShadow = false), m);

    // the deck, on four piers (down into the water and the banks)
    add(box(L, DECK_T, DECK_W, stone, 0, -DECK_T, 0));
    for (const x of [-half + 0.5, -L / 4 - 0.2, L / 4 + 0.2, half - 0.5]) add(lowShadow(box(0.9, 1.7, 2.0, stone, x, -DECK_T - 1.6, 0)));
    // the low parapets either side of the pavilion, with posts and caps
    const run = half - 1.8;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const z = sz * 1.12;
        add(lowShadow(box(run, 0.3, 0.14, stone, sx * (1.8 + run / 2), 0, z)));
        for (let x = 1.9; x < half - 0.2; x += 1.3) add(lowShadow(box(0.2, 0.5, 0.2, stone, sx * x, 0, z)), lowShadow(box(0.26, 0.1, 0.26, stone, sx * x, 0.5, z)));
      }
    // approach wedges at each end
    for (const e of [-1, 1] as const) {
      const lo = toe[e < 0 ? 0 : 1] - top;
      const w = new THREE.Mesh(wedgeGeometry(0, lo, DECK_W, e), dark);
      w.position.x = e * half;
      w.receiveShadow = true;
      add(w);
    }

    // the pavilion: floor, plinths, columns, beams, seat rails
    add(box(3.4, 0.16, 2.9, stone, 0, 0, 0));
    const fy = 0.16, colH = 2.5;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        add(lowShadow(box(0.3, 0.14, 0.3, stone, sx * 1.35, fy, sz * 1.3)));
        add(cylinder(0.1, 0.11, colH, red, sx * 1.35, fy + 0.14, sz * 1.3, 8));
      }
    const beamY = fy + 0.14 + colH;
    for (const sz of [-1, 1]) {
      add(lowShadow(box(3.0, 0.2, 0.18, red, 0, beamY, sz * 1.3)));
      add(lowShadow(box(2.7, 0.07, 0.07, red, 0, fy + 0.95, sz * 1.3)), lowShadow(box(2.7, 0.07, 0.07, red, 0, fy + 0.5, sz * 1.3)));
      add(lowShadow(box(2.7, 0.06, 0.4, red, 0, fy + 0.4, sz * 1.15)), lowShadow(box(2.7, 0.05, 0.1, gold, 0, beamY - 0.12, sz * 1.3)));
    }
    for (const sx of [-1, 1]) add(lowShadow(box(0.18, 0.2, 2.8, red, sx * 1.35, beamY, 0)));
    // the roof: a ceiling under it, the curved hip, ridge, finial and the four gold tips
    const roofY = beamY + 0.2;
    add(box(2 * ROOF.ax, 0.08, 2 * ROOF.az, ceiling, 0, roofY - 0.08, 0));
    const roof = new THREE.Mesh(roofGeo, tile);
    roof.position.y = roofY;
    roof.castShadow = roof.receiveShadow = true;
    add(roof);
    add(lowShadow(box(0.7, 0.14, 0.5, tile, 0, roofY + ROOF.hr - 0.05, 0)));
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 6), gold);
    finial.position.set(0, roofY + ROOF.hr + 0.3, 0);
    add(finial);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 6), gold);
        tip.position.set(sx * (ROOF.ax - 0.06), roofY + ROOF.lift + 0.12, sz * (ROOF.az - 0.06));
        add(tip);
      }

    // two paper lanterns under the eaves (the beams across), glowing at night
    for (const sx of [-1, 1]) {
      const ly = beamY - 0.62;
      add(lowShadow(box(0.025, 0.3, 0.025, dark, sx * 1.35, beamY - 0.3, 0)));
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.3, 8), nightGlow.paper);
      body.position.set(sx * 1.35, ly + 0.15, 0);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.1, 8), gold);
      cap.position.set(sx * 1.35, ly + 0.35, 0);
      add(body, cap);
      const [wx, wz] = bridgePoint(b, sx * 1.35, 0);
      haloPos.push(wx, top + ly + 0.15, wz);
      haloCol.push(1, 0.78, 0.45);
      addLamp({ x: wx, y: top + 1, z: wz, color: 0xffc27a, intensity: 0, range: 6.5, ground: true }); // (its pool on the deck and banks, painted)
    }

    ctx.scene.add(g);
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) tris += ((o as THREE.Mesh).geometry.index ? (o as THREE.Mesh).geometry.index!.count : (o as THREE.Mesh).geometry.attributes.position.count) / 3; });

    // walking: the deck, and the wedges up to it
    const reach = half + BRIDGE_APPROACH;
    const corners = [[-reach, -hw], [-reach, hw], [reach, -hw], [reach, hw]].map(([u, v]) => bridgePoint(b, u, v));
    ctx.ground.addSurface(
      Math.min(...corners.map((c) => c[0])), Math.max(...corners.map((c) => c[0])), Math.min(...corners.map((c) => c[1])), Math.max(...corners.map((c) => c[1])),
      (x, z) => {
        const { u, v } = inBridge(b, x, z), au = Math.abs(u);
        if (Math.abs(v) > hw || au > reach) return null;
        if (au <= half) return top;
        return top + (toe[u < 0 ? 0 : 1] - top) * ((au - half) / BRIDGE_APPROACH);
      },
    );
    // solid: the parapets and the pavilion's seat rails (a line of posts down each side), the columns
    for (let u = -half; u <= half + 0.01; u += 0.4) for (const s of [-1, 1]) {
      const [cx, cz] = bridgePoint(b, u, s * 1.3);
      ctx.collisions.addCircle(cx, cz, 0.2);
    }
  }

  if (haloPos.length) ctx.scene.add(haloPoints(haloPos, haloCol, 1.9, 0.55));
  if (import.meta.env.DEV) console.info(`[bridges] ${allBridges().length} pavilion bridges, ~${Math.round(tris / allBridges().length)} triangles each`);
}
