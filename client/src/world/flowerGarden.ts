import * as THREE from 'three';
import { box, cylinder, mat } from '../buildings/materials';
import { plaster } from '../buildings/plaster';
import { surface } from '../buildings/surfaces';
import { FLOWER_GARDEN as G, FLOWER_GARDEN_GATES } from '../config/layout';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { textTexture } from '../core/textures';
import { inscription, onLocaleChange, t } from '../i18n';
import { buildFlowerBeds, type FlowerBed, type FlowerPlant } from './flowerBeds';
import { addLamp } from './lightPool';
import { haloPoints, nightGlow } from './nightGlow';

const WALL_H = 0.6, WALL_T = 0.4;
const PANEL_W = 5, PANEL_H = 3.5, MOON_R = 1.5; // the moon gate's panel and opening

/**
 * 花園: a low plaster-and-stone walled garden north of the orchard. Two flagstone walks cross at a round pool, meeting its
 * rim (GARDEN_WALKS: world/paths.ts lays them with the footpaths; the stone lantern in the pool is a STONE_LANTERNS entry,
 * the two benches at the walks' ends BENCHES entries: each built with the rest of theirs), a moon gate (月洞門) in the west
 * wall faces the walk in from the bridge and a plain gate in the south wall looks onto the orchard. Eight planting beds
 * with low stone edging; path lights glow after dark. Returns its plants in flower (`<bed>:<plant>` ids), to pick.
 */
export function buildFlowerGarden(ctx: WorldContext): { plants: FlowerPlant[] } {
  const { minX, maxX, minZ, maxZ, axisX, axisZ, pathHalf } = G;
  const h = (x: number, z: number) => ctx.ground.heightAt(x, z);
  const rimStone = surface('stone', THEME.platformStone), plain = plaster();
  const tiles = mat(THEME.roof, { roughness: 0.75 });

  // ---- the round pool: a stone rim (the lantern stands in the middle), dark water
  const y0 = h(axisX, axisZ);
  const rim = new THREE.Mesh(new THREE.LatheGeometry([[G.poolR, 0], [G.poolR + 0.42, 0], [G.poolR + 0.42, 0.4], [G.poolR, 0.4], [G.poolR, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 36), rimStone);
  rim.position.set(axisX, y0 - 0.02, axisZ);
  rim.castShadow = rim.receiveShadow = true;
  const water = new THREE.Mesh(new THREE.CircleGeometry(G.poolR + 0.02, 36).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x24444c, roughness: 0.12, metalness: 0.15 }));
  water.position.set(axisX, y0 + 0.27, axisZ);
  const island = cylinder(0.5, 0.56, 0.3, rimStone, axisX, y0, axisZ, 12); // (the lantern's plinth, just under the water)
  ctx.scene.add(rim, water, island);
  ctx.collisions.addCircle(axisX, axisZ, G.poolR + 0.42);

  // ---- low walls: stone course, plaster, tiled coping (3 m lengths following the ground)
  const wallRun = (ax: number, az: number, bx: number, bz: number) => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / 3)), alongX = Math.abs(bx - ax) > Math.abs(bz - az);
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, l = len / n + (i < n - 1 ? 0.02 : 0.4);
      const yb = Math.min(h(x0, z0), h(x1, z1), h(cx, cz)) - 0.25;
      const [w, d] = alongX ? [l, WALL_T] : [WALL_T, l];
      ctx.scene.add(
        box(w + 0.04, 0.25 + 0.28, d + 0.04, rimStone, cx, yb, cz), // stone course (from below the ground up to 0.28 m)
        box(w, WALL_H - 0.28 + 0.25, d, plain, cx, yb + 0.53, cz),
        box(w + (alongX ? 0 : 0.14), 0.07, d + (alongX ? 0.14 : 0), tiles, cx, yb + 0.25 + WALL_H, cz), // coping
      );
    }
    ctx.collisions.addBox(Math.min(ax, bx) - (alongX ? 0 : WALL_T / 2), Math.max(ax, bx) + (alongX ? 0 : WALL_T / 2), Math.min(az, bz) - (alongX ? WALL_T / 2 : 0), Math.max(az, bz) + (alongX ? WALL_T / 2 : 0));
  };
  const gateZ = FLOWER_GARDEN_GATES.west.z, gateX = FLOWER_GARDEN_GATES.south.x;
  wallRun(minX, minZ, maxX, minZ); // north
  wallRun(maxX, minZ, maxX, maxZ); // east
  wallRun(minX, minZ, minX, gateZ - PANEL_W / 2); // west, either side of the moon gate
  wallRun(minX, gateZ + PANEL_W / 2, minX, maxZ);
  wallRun(minX, maxZ, gateX - 1.55, maxZ); // south, either side of the gate
  wallRun(gateX + 1.55, maxZ, maxX, maxZ);

  // ---- the moon gate: a tall white panel in the west wall with a round opening, a stone ring and a tiled coping
  {
    const yw = h(minX, gateZ) - 0.25, cy = MOON_R + 0.05;
    const shape = new THREE.Shape();
    shape.moveTo(-PANEL_W / 2, 0);
    shape.lineTo(PANEL_W / 2, 0);
    shape.lineTo(PANEL_W / 2, PANEL_H - 0.5);
    shape.quadraticCurveTo(0, PANEL_H + 0.1, -PANEL_W / 2, PANEL_H - 0.5); // (a gently arched coping line)
    shape.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, cy, MOON_R, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const body = new THREE.ExtrudeGeometry(shape, { depth: WALL_T, bevelEnabled: false, curveSegments: 40 }).translate(0, 0, -WALL_T / 2);
    const panel = new THREE.Mesh(body, plain);
    panel.rotation.y = -Math.PI / 2; // (the panel's local x runs along the wall, z)
    panel.position.set(minX, yw, gateZ);
    panel.castShadow = panel.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(MOON_R + 0.06, 0.09, 8, 48), rimStone);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(minX, yw + cy, gateZ);
    ring.castShadow = true;
    const coping = new THREE.Mesh(new THREE.BoxGeometry(WALL_T + 0.24, 0.1, PANEL_W + 0.2), tiles);
    coping.position.set(minX, yw + PANEL_H - 0.28, gateZ);
    ctx.scene.add(panel, ring, coping, box(WALL_T + 0.1, 0.3, 1.8, rimStone, minX, yw, gateZ)); // (a threshold stone under the opening)
    // Name plaque on the coping (百草花園): navy board, gold lettering, faces the walk in from the west.
    const plaqueW = 2.6, plaqueH = 0.5;
    const plaqueMat = new THREE.MeshStandardMaterial({ roughness: 0.6 });
    const drawPlaque = () => {
      plaqueMat.map?.dispose();
      plaqueMat.map = textTexture(inscription(t('sign.flowerGarden')), { bg: '#1d2b4a', color: '#e8c76a', border: '#c9a24a', w: 1024, h: 192 });
      plaqueMat.needsUpdate = true;
    };
    drawPlaque();
    onLocaleChange(drawPlaque);
    const plaque = new THREE.Group();
    plaque.add(box(0.12, plaqueH, plaqueW, mat(0x1d2b4a), 0, 0, 0, false));
    // West-facing plane: flip U so glyphs aren't mirrored (scale.x = -1 would mirror 花 etc.).
    const faceGeo = new THREE.PlaneGeometry(plaqueW, plaqueH);
    const uv = faceGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    const face = new THREE.Mesh(faceGeo, plaqueMat);
    face.rotation.y = -Math.PI / 2; // (west face: toward the approach)
    face.position.set(-0.07, plaqueH / 2, 0);
    plaque.add(face);
    plaque.position.set(minX, yw + PANEL_H - 0.23, gateZ);
    ctx.scene.add(plaque);
    // The solid parts either side of the opening.
    const open = 0.9;
    ctx.collisions.addBox(minX - WALL_T / 2, minX + WALL_T / 2, gateZ - PANEL_W / 2, gateZ - open);
    ctx.collisions.addBox(minX - WALL_T / 2, minX + WALL_T / 2, gateZ + open, gateZ + PANEL_W / 2);
  }

  // ---- the south gate: two stone posts with a tiled cap, toward the orchard
  for (const s of [-1, 1]) {
    const x = gateX + s * 1.3, y = h(x, maxZ) - 0.2;
    ctx.scene.add(
      box(0.42, 1.85, 0.42, rimStone, x, y, maxZ),
      box(0.62, 0.08, 0.62, tiles, x, y + 1.85, maxZ),
      cylinder(0, 0.2, 0.22, tiles, x, y + 1.93, maxZ, 4),
    );
    ctx.collisions.addBox(x - 0.22, x + 0.22, maxZ - 0.22, maxZ + 0.22);
  }

  // ---- beds, each edged in low stone; tall at the back (north), low at the front, shrubs along the walls
  const wx0 = minX + 1.2, wx1 = axisX - 1.4, ex0 = axisX + 1.4, ex1 = maxX - 1.2; // west / east columns
  const bed = (x0: number, x1: number, z0: number, z1: number, kinds: FlowerBed['kinds'], density?: number): FlowerBed => ({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, kinds, density });
  const nTop = minZ + 1.2, nStrip = nTop + 2.2, nBot = axisZ - pathHalf - 0.3; // north half: wall shrubs, then the main bed
  const sTop = axisZ + pathHalf + 0.3, sStrip = maxZ - 1.2 - 1.9, sBot = maxZ - 1.2;
  const beds: FlowerBed[] = [
    bed(wx0, wx1, nTop, nStrip, ['camellia', 'azalea']),
    bed(ex0, ex1, nTop, nStrip, ['hydrangea', 'azalea']),
    bed(wx0, wx1, nStrip, nBot, ['peony', 'iris', 'lavender']),
    bed(ex0, ex1, nStrip, nBot, ['chrysanthemum', 'cosmos', 'marigold']),
    bed(wx0, wx1, sTop, sStrip, ['iris', 'marigold']), // (no water lilies: on dry soil they read as pads lying in the dirt)
    bed(ex0, ex1, sTop, sStrip, ['cosmos', 'marigold', 'lavender']),
    bed(wx0, wx1, sStrip, sBot, ['camellia', 'hydrangea']),
    bed(ex0, ex1, sStrip, sBot, ['azalea', 'camellia']),
  ];
  const edgeRows: [number, number, number, number][] = []; // x, z, w, d
  for (const b of beds) {
    const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2;
    edgeRows.push([b.x, z0, b.w + 0.16, 0.16], [b.x, z1, b.w + 0.16, 0.16], [x0, b.z, 0.16, b.d], [x1, b.z, 0.16, b.d]);
  }
  for (const [x, z, w, d] of edgeRows) {
    // (a few pieces so each follows the ground)
    const alongX = w > d, len = alongX ? w : d, n = Math.max(1, Math.ceil(len / 2.5));
    for (let i = 0; i < n; i++) {
      const c = -len / 2 + (i + 0.5) * (len / n), cx = alongX ? x + c : x, cz = alongX ? z : z + c;
      ctx.scene.add(box(alongX ? len / n + 0.02 : w, 0.3, alongX ? d : len / n + 0.02, rimStone, cx, h(cx, cz) - 0.12, cz));
    }
  }
  const plants: FlowerPlant[] = [];
  buildFlowerBeds(ctx, beds, plants); // (the beds' order is the ids' first half: append new beds at the end)

  // ---- path lights: low stone posts with a paper lantern, glowing after dark (lamp + halo, as the path lanterns)
  const spots: [number, number][] = [
    [axisX - 1.2, axisZ - 8], [axisX + 1.2, axisZ + 8], [axisX + 1.2, axisZ - 8], [axisX - 1.2, axisZ + 8],
    [axisX - 8, axisZ - 1.2], [axisX + 8, axisZ + 1.2], [axisX + 8, axisZ - 1.2], [axisX - 8, axisZ + 1.2],
    [minX - 1.6, gateZ - 2.6], [minX - 1.6, gateZ + 2.6],
  ];
  const haloPos: number[] = [], haloCol: number[] = [];
  for (const [x, z] of spots) {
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
  return { plants };
}
