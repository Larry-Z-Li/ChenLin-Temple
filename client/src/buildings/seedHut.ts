import * as THREE from 'three';
import { SEED_HUT } from '../config/layout';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { inscription, t } from '../i18n';
import { addLamp } from '../world/lightPool';
import { buildRedLantern } from './hall';
import { hojoRoof } from './hut';
import { box, cylinder, mat } from './materials';
import { nameBoard } from './signs';
import { surface } from './surfaces';

/**
 * 種子舖, the seed hut (SEED_HUT): a small stall against the flower garden's wall, north of the moon gate: four posts
 * and a bark roof (the huts' own), a plank back with shelves of seed jars and packets, a counter across the front with
 * a tray of seeds in its compartments and a pot of seedlings at each end, sacks of seed standing open before it, its
 * name on a big board over the roof. Seeds for the two gardens are bought here with merit (activities/garden.ts: E at the
 * counter).
 */
export function buildSeedHut(ctx: WorldContext) {
  const { x, z, yaw } = SEED_HUT;
  const c = Math.round(Math.cos(yaw)), s = Math.round(Math.sin(yaw));
  const toWorld = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  let hi = -Infinity, lo = Infinity;
  for (const lx of [-1.7, 0, 1.7]) for (const lz of [-1.4, 0, 1.6]) { const h = ctx.ground.heightAt(...toWorld(lx, lz)); hi = Math.max(hi, h); lo = Math.min(lo, h); }
  const PLH = 0.22, Hh = 2.3, PX = 1.45, PZ = 1.1;
  const g = new THREE.Group();
  g.position.set(x, hi, z);
  g.rotation.y = yaw;
  ctx.scene.add(g);
  const stone = surface('stone', THEME.platformStone), dark = mat(0x4a3424, { roughness: 0.7 }), wood = mat(0x8a6038, { roughness: 0.8 }), plank = surface('planks', 0x9a744a);

  // plinth, floor, posts, beams, roof
  g.add(box(3.5, PLH + (hi - lo), 2.9, stone, 0, -(hi - lo), 0), box(3.2, 0.03, 2.6, mat(0x8a5a36, { roughness: 0.85 }), 0, PLH, 0));
  for (const [px, pz] of [[-PX, -PZ], [PX, -PZ], [-PX, PZ], [PX, PZ]]) g.add(cylinder(0.09, 0.11, Hh, dark, px, PLH, pz, 10));
  const beamY = PLH + Hh - 0.26;
  g.add(box(3.3, 0.26, 0.22, dark, 0, beamY, -PZ), box(3.3, 0.26, 0.22, dark, 0, beamY, PZ), box(0.22, 0.26, 2.5, dark, -PX, beamY, 0), box(0.22, 0.26, 2.5, dark, PX, beamY, 0));
  const ridgeTop = hojoRoof(g, 4.7, 4.1, 1.35, PLH + Hh, 0);

  // the back: planks between the posts, three shelves of jars and packets
  g.add(box(2.9, 2.0, 0.06, plank, 0, PLH, -PZ + 0.02), box(0.06, 1.1, 2.1, plank, -PX + 0.02, PLH, 0), box(0.06, 1.1, 2.1, plank, PX - 0.02, PLH, 0));
  const jarGlass = mat(0xd8e4dc, { roughness: 0.15, metalness: 0.1 }), lid = mat(0x6b4526, { roughness: 0.7 });
  const SEEDS = [0x2a2018, 0xc9a56d, 0x6b4a2a, 0x9a3a26, 0xe0c890, 0x3f3a30, 0x7a6a3a, 0xb8842a];
  const PACKETS = [0xf4a3b8, 0xf2c230, 0x8a6cc8, 0xf08a12, 0x6f8fe0, 0xd8297a, 0xc0162c, 0x5aa85e, 0xf28c1e, 0xc8312b];
  [0.75, 1.2, 1.65].forEach((sy, row) => {
    g.add(box(2.7, 0.04, 0.3, dark, 0, PLH + sy, -PZ + 0.2));
    for (let k = 0; k < 9; k++) {
      const lx = -1.2 + k * 0.3, top = PLH + sy + 0.04;
      if ((k + row) % 3 === 0) { // a pair of seed packets, leaning on the planks
        for (const [dx, col] of [[-0.06, PACKETS[(k + row * 3) % PACKETS.length]], [0.07, PACKETS[(k * 2 + row + 4) % PACKETS.length]]] as const) {
          const p = box(0.1, 0.15, 0.012, mat(0xefe6d2, { roughness: 0.9 }), lx + dx, top, -PZ + 0.13);
          p.rotation.x = -0.18;
          g.add(p, box(0.1, 0.05, 0.014, mat(col, { roughness: 0.8 }), lx + dx, top + 0.085, -PZ + 0.118));
        }
      } else { // a jar of seed
        const fill = 0.1 + ((k * 7 + row * 3) % 4) * 0.02;
        g.add(cylinder(0.062, 0.062, 0.17, jarGlass, lx, top, -PZ + 0.2, 10), cylinder(0.055, 0.055, fill, mat(SEEDS[(k + row * 5) % SEEDS.length], { roughness: 0.9 }), lx, top + 0.005, -PZ + 0.2, 10), cylinder(0.066, 0.066, 0.025, lid, lx, top + 0.17, -PZ + 0.2, 10));
      }
    }
  });

  // the counter across the front: a tray of seeds in compartments, a scoop, a pot of seedlings at each end
  const CZ = 0.72, CH = 0.84, CW = 2.75, CD = 0.52, top = PLH + CH;
  g.add(box(CW - 0.1, CH - 0.06, CD - 0.1, wood, 0, PLH, CZ), box(CW, 0.06, CD, dark, 0, top - 0.06, CZ));
  g.add(box(1.24, 0.03, 0.4, dark, 0, top, CZ));
  for (let i = 0; i <= 6; i++) g.add(box(0.016, 0.06, 0.4, wood, -0.6 + i * 0.2, top, CZ));
  for (const dz of [-0.2, 0, 0.2]) g.add(box(1.216, 0.06, 0.016, wood, 0, top, CZ + dz));
  for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) g.add(box(0.18, 0.018 + ((i + j) % 3) * 0.008, 0.18, mat(SEEDS[(i * 2 + j) % SEEDS.length], { roughness: 1 }), -0.5 + i * 0.2, top + 0.028, CZ - 0.1 + j * 0.2, false));
  const scoop = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.03, 0.09, 8, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), mat(0xb9a074, { roughness: 0.6, side: THREE.DoubleSide }));
  scoop.position.set(0.82, top + 0.03, CZ + 0.05);
  scoop.rotation.y = 0.5;
  g.add(scoop);
  const terracotta = mat(0xb5613a, { roughness: 0.9 }), sprout = mat(0x5aa04a, { roughness: 0.8, flatShading: true });
  for (const sx of [-1, 1]) {
    const px = sx * (CW / 2 - 0.17);
    g.add(cylinder(0.075, 0.1, 0.13, terracotta, px, top, CZ, 10), cylinder(0.092, 0.092, 0.012, mat(0x33251a, { roughness: 1 }), px, top + 0.122, CZ, 10));
    for (let k = 0; k < 5; k++) {
      const a = k * 1.26 + sx, leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 0).scale(1, 0.5, 0.6), sprout);
      leaf.position.set(px + Math.cos(a) * 0.045, top + 0.17 + (k % 2) * 0.03, CZ + Math.sin(a) * 0.045);
      leaf.rotation.set(0.5, a, 0.4);
      g.add(cylinder(0.006, 0.006, 0.06 + (k % 2) * 0.03, sprout, px + Math.cos(a) * 0.03, top + 0.12, CZ + Math.sin(a) * 0.03, 4), leaf);
    }
  }

  // sacks of seed standing open before the counter, their necks rolled down
  const burlap = mat(0xb39a6b, { roughness: 1, flatShading: true });
  const sackGeo = new THREE.LatheGeometry([[0, 0], [0.2, 0], [0.26, 0.12], [0.25, 0.34], [0.21, 0.44], [0.24, 0.47], [0.24, 0.5], [0.19, 0.5], [0.19, 0.44], [0, 0.44]].map(([r, y]) => new THREE.Vector2(r, y)), 9);
  const sacks: [number, number, number][] = [[-1.42, 1.72, 0], [-0.98, 1.86, 3], [1.36, 1.74, 6]];
  for (const [lx, lz, k] of sacks) {
    const y = ctx.ground.heightAt(...toWorld(lx, lz)) - hi, sack = new THREE.Mesh(sackGeo, burlap);
    sack.position.set(lx, y - 0.02, lz);
    sack.rotation.y = k;
    sack.castShadow = sack.receiveShadow = true;
    g.add(sack, cylinder(0.19, 0.19, 0.02, mat(SEEDS[(k + 1) % SEEDS.length], { roughness: 1 }), lx, y + 0.425, lz, 9));
    const [wx, wz] = toWorld(lx, lz);
    ctx.collisions.addCircle(wx, wz, 0.3);
  }

  // Its name on a big board over the roof, on two poles from the ridge, lettered on both faces (as the perfume hut's
  // is: read from the walk and from the bridge). It was a small board under the front eave, lost in the roof's shade.
  const bw = 3.6, bh = 1.15, by = ridgeTop + 0.45 + bh / 2;
  for (const px of [-0.95, 0.95]) g.add(cylinder(0.06, 0.075, by - bh / 2 - 0.06 - ridgeTop + 0.05, dark, px, ridgeTop - 0.02, 0, 8));
  const board = nameBoard(() => inscription(t('seed.hut')), { w: bw + 0.12, h: bh + 0.12, tone: 'wood', twoFaced: true, texW: 1024, texH: 340 });
  board.position.y = by;
  g.add(board);
  // a red lantern at each front corner
  for (const sx of [-1, 1]) {
    const l = buildRedLantern(0.3, false);
    l.scale.setScalar(0.65);
    l.position.set(sx * 1.85, PLH + Hh + 0.02, 1.75);
    g.add(l);
    const [wx, wz] = toWorld(sx * 1.85, 1.75);
    addLamp({ x: wx, y: hi + PLH + Hh - 0.6, z: wz, color: 0xff9a60, intensity: 1.4, range: 6, decay: 1.4 });
  }
  const [ax, az] = toWorld(-1.75, -1.45), [bx, bz] = toWorld(1.75, CZ + CD / 2 + 0.04);
  ctx.collisions.addBox(Math.min(ax, bx), Math.max(ax, bx), Math.min(az, bz), Math.max(az, bz));
}
