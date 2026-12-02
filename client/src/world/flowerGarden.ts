import * as THREE from 'three';
import { box, cylinder, mat } from '../buildings/materials';
import { plaster } from '../buildings/plaster';
import { surface } from '../buildings/surfaces';
import { FLOWER_GARDEN as G, FLOWER_GARDEN_GATES, FLOWER_PLOT_BEDS, FLOWER_PLOT_SPOTS } from '../config/layout';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { waterfallTexture } from '../core/textures';
import { farFromViewer } from '../core/viewer';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { nameBoard } from '../buildings/signs';
import { mulberry32 } from '../core/math';
import { t } from '../i18n';
import { addLamp } from './lightPool';
import { haloPoints, nightGlow } from './nightGlow';

const WALL_H = 0.6, WALL_T = 0.4;
const PANEL_W = 5, PANEL_H = 4.5, MOON_R = 1.5; // the moon gate's panel (its shoulders 0.5 m lower: the top is arched) and opening

/**
 * A moon gate (月洞門) in a wall running north–south, at (x, z): a tall white panel (MOON_GATE_W along the wall) with a
 * round opening lined in stone, the garden's `name` on a board over it (both faces), and a tiled cap that follows the
 * panel's arched top. (The cap was a flat slab across the arch, half sunk in it and half in the air; the stone ring was
 * thinner than the wall, so buried in it.) Both gardens' west gates are one.
 */
export const MOON_GATE_W = PANEL_W;
export function buildMoonGate(ctx: WorldContext, x: number, z: number, name: () => string, tone: 'blue' | 'lacquer', { plain, rimStone, tiles }: { plain: THREE.Material; rimStone: THREE.Material; tiles: THREE.Material }) {
  const yw = ctx.ground.heightAt(x, z) - 0.25, cy = MOON_R + 0.05, SH = PANEL_H - 0.5, CROWN = PANEL_H + 0.1; // (shoulders; the arch's control point)
  const shape = new THREE.Shape();
  shape.moveTo(-PANEL_W / 2, 0);
  shape.lineTo(PANEL_W / 2, 0);
  shape.lineTo(PANEL_W / 2, SH);
  shape.quadraticCurveTo(0, CROWN, -PANEL_W / 2, SH); // (a gently arched top)
  shape.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, cy, MOON_R, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const across = (m: THREE.Mesh) => { // (drawn with x along the wall, extruded through it: turned to stand in the west wall)
    m.rotation.y = -Math.PI / 2;
    m.position.set(x, yw, z);
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  const panel = across(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: WALL_T, bevelEnabled: false, curveSegments: 40 }).translate(0, 0, -WALL_T / 2), plain));
  // the cap: a band of tile along the arch, a hand wider than the wall each side and past its ends, a ridge roll on top
  const band = (lift: number, thick: number, over: number, deep: number) => {
    const sh = new THREE.Shape(), x1 = PANEL_W / 2 + over;
    sh.moveTo(-x1, SH + lift);
    sh.quadraticCurveTo(0, CROWN + lift, x1, SH + lift);
    sh.lineTo(x1, SH + lift + thick);
    sh.quadraticCurveTo(0, CROWN + lift + thick, -x1, SH + lift + thick);
    sh.closePath();
    return new THREE.ExtrudeGeometry(sh, { depth: deep, bevelEnabled: false, curveSegments: 28 }).translate(0, 0, -deep / 2);
  };
  const cap = across(new THREE.Mesh(band(-0.01, 0.09, 0.12, WALL_T + 0.3), tiles));
  const ridge = across(new THREE.Mesh(band(0.08, 0.07, 0.06, 0.16), tiles));
  // the opening's stone surround: proud of both faces, lining the opening
  const ringShape = new THREE.Shape();
  ringShape.absarc(0, cy, MOON_R + 0.2, 0, Math.PI * 2, false);
  const inner = new THREE.Path();
  inner.absarc(0, cy, MOON_R - 0.04, 0, Math.PI * 2, true);
  ringShape.holes.push(inner);
  const ring = across(new THREE.Mesh(new THREE.ExtrudeGeometry(ringShape, { depth: WALL_T + 0.12, bevelEnabled: false, curveSegments: 48 }).translate(0, 0, -(WALL_T + 0.12) / 2), rimStone));
  ctx.scene.add(panel, cap, ridge, ring, box(WALL_T + 0.1, 0.3, 1.8, rimStone, x, yw, z)); // (a threshold stone under the opening)
  // 花園, over the opening: outside (to those coming from the bridge) and inside
  for (const side of [-1, 1]) {
    const board = nameBoard(name, { w: 1.7, h: 0.5, tone });
    board.rotation.y = (side * Math.PI) / 2;
    board.position.set(x + side * (WALL_T / 2 + 0.035), yw + cy + MOON_R + 0.62, z);
    ctx.scene.add(board);
  }
  // The solid parts either side of the opening.
  const open = 0.9;
  ctx.collisions.addBox(x - WALL_T / 2, x + WALL_T / 2, z - PANEL_W / 2, z - open);
  ctx.collisions.addBox(x - WALL_T / 2, x + WALL_T / 2, z + open, z + PANEL_W / 2);
}

/**
 * 花園: a low plaster-and-stone walled garden north of the orchard. Two flagstone walks cross at a round pool, meeting its
 * rim (GARDEN_WALKS: world/paths.ts lays them with the footpaths; a fountain stands in the pool, where a stone lantern did,
 * the two benches at the walks' ends BENCHES entries: each built with the rest of theirs), a moon gate (月洞門) in the west
 * wall faces the walk in from the bridge (the garden's name over it) and a plain gate in the south wall opens into the
 * tree garden. Four beds of soil with low stone edging, a mound at each plot: the people plant them (activities/garden.ts
 * grows what they plant); path lights glow after dark.
 */
export function buildFlowerGarden(ctx: WorldContext) {
  const { minX, maxX, minZ, maxZ, axisX, axisZ } = G;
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
  ctx.scene.add(rim, water);
  // The fountain in the middle of it (a stone lantern stood here): a stem rising out of the pool, a wide bowl, a
  // narrower stem, a small bowl and a bud on top. Water wells in the top bowl, spills over its lip into the wide one,
  // and over that one's into the pool: two thin sheets of falling water, their streaks running down.
  const lathe = (pts: number[][], seg = 28) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  const stoneAt = (geo: THREE.BufferGeometry, y: number) => {
    const m = new THREE.Mesh(geo, rimStone);
    m.position.set(axisX, y0 + y, axisZ);
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  const LOW = 1.02, TOP = 1.72, LOW_R = 0.95, TOP_R = 0.5, POOL = 0.27; // the bowls' lips (height, radius), and the pool's water
  ctx.scene.add(
    stoneAt(lathe([[0, 0], [0.42, 0], [0.42, 0.12], [0.26, 0.2], [0.2, 0.5], [0.24, 0.78], [0.34, 0.86], [0, 0.86]], 16), 0), // the foot and lower stem
    stoneAt(lathe([[0, 0.84], [0.3, 0.84], [0.62, 0.9], [LOW_R - 0.04, LOW - 0.02], [LOW_R, LOW], [LOW_R - 0.05, LOW], [0.6, 0.95], [0, 0.93]]), 0), // the wide bowl
    stoneAt(lathe([[0, 0.93], [0.17, 0.93], [0.13, 1.2], [0.16, 1.5], [0.24, 1.58], [0, 1.58]], 14), 0), // the upper stem
    stoneAt(lathe([[0, 1.56], [0.2, 1.56], [0.36, 1.62], [TOP_R - 0.03, TOP - 0.02], [TOP_R, TOP], [TOP_R - 0.04, TOP], [0.32, 1.66], [0, 1.64]]), 0), // the small bowl
    stoneAt(lathe([[0, 1.64], [0.09, 1.64], [0.07, 1.78], [0.13, 1.9], [0.11, 2.02], [0, 2.14]], 12), 0), // the bud
  );
  const still = new THREE.MeshStandardMaterial({ color: 0x3c6f7c, roughness: 0.1, metalness: 0.15 });
  for (const [r, y] of [[LOW_R - 0.05, LOW - 0.015], [TOP_R - 0.04, TOP - 0.012]]) {
    const w = new THREE.Mesh(new THREE.CircleGeometry(r, 28).rotateX(-Math.PI / 2), still);
    w.position.set(axisX, y0 + y, axisZ);
    ctx.scene.add(w);
  }
  const streaks = waterfallTexture();
  streaks.repeat.set(5, 1);
  const falling = new THREE.MeshStandardMaterial({ map: streaks, color: 0xdff1f8, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, roughness: 0.2 });
  for (const [r, from, to] of [[TOP_R, TOP, LOW - 0.02], [LOW_R, LOW, POOL]]) {
    // (a sheet off the lip, falling a little outward; kept out of the static merge: its streaks move)
    const fall = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.005, r + 0.05, from - to, 32, 1, true), falling);
    fall.position.set(axisX, y0 + (from + to) / 2, axisZ);
    fall.userData.dynamic = true;
    ctx.scene.add(fall);
  }
  ctx.updaters.push((dt) => {
    if (farFromViewer(axisX, y0 + 1, axisZ, 60)) return; // (nobody near enough to see it run)
    streaks.offset.y = (streaks.offset.y + dt * 1.1) % 1;
  });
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

  // ---- the moon gate in the west wall, facing the walk in from the bridge
  buildMoonGate(ctx, minX, gateZ, () => t('map.flowerGarden'), 'blue', { plain, rimStone, tiles });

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

  // ---- four beds of turned soil, each edged in low stone: the people plant them (shared/garden.ts; FLOWER_PLOT_SPOTS:
  // a small mound at each plot, in rows). Nothing grows here by itself any more.
  const edgeRows: [number, number, number, number][] = []; // x, z, w, d
  const soilGeo: THREE.BufferGeometry[] = [];
  const earth = [0x4a3524, 0x4f3a28, 0x463222, 0x523c29].map((c) => new THREE.Color(c));
  const rng = mulberry32(88213);
  for (const b of FLOWER_PLOT_BEDS) {
    const bx = (b.minX + b.maxX) / 2, bz = (b.minZ + b.maxZ) / 2, bw = b.maxX - b.minX, bd = b.maxZ - b.minZ;
    edgeRows.push([bx, b.minZ, bw + 0.16, 0.16], [bx, b.maxZ, bw + 0.16, 0.16], [b.minX, bz, 0.16, bd], [b.maxX, bz, 0.16, bd]);
    // the soil: a sheet over the bed following the ground, a hand above it, each facet its own shade of earth
    const NX = 12, NZ = 10, pos: number[] = [], col: number[] = [];
    const pt = (i: number, j: number) => {
      const x = b.minX + (i / NX) * bw, z = b.minZ + (j / NZ) * bd;
      return [x, h(x, z) + 0.035 + (((i * 7 + j * 13) % 5) - 2) * 0.004, z];
    };
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
      for (const tri of [[pt(i, j), pt(i, j + 1), pt(i + 1, j)], [pt(i + 1, j), pt(i, j + 1), pt(i + 1, j + 1)]]) {
        const c = earth[Math.floor(rng() * earth.length)];
        for (const v of tri) pos.push(...v), col.push(c.r, c.g, c.b);
      }
    }
    soilGeo.push(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(col, 3)));
  }
  const soilMat = mat(0xffffff, { vertexColors: true, roughness: 1, flatShading: true });
  const soil = new THREE.Mesh(mergeGeometries(soilGeo), soilMat);
  soil.geometry.computeVertexNormals();
  soil.receiveShadow = true;
  ctx.scene.add(soil);
  // the plots' mounds: low, a little lumpy, darker than the bed
  const moundGeo = new THREE.SphereGeometry(0.36, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.24, 1);
  const mounds = FLOWER_PLOT_SPOTS.map(({ x, z }) => moundGeo.clone().rotateY(rng() * 6.28).scale(1, 0.8 + rng() * 0.5, 1).translate(x, h(x, z) + 0.03, z));
  const mound = new THREE.Mesh(mergeGeometries(mounds), mat(0x3a2a1d, { roughness: 1, flatShading: true }));
  mound.receiveShadow = true;
  ctx.scene.add(mound);
  for (const [x, z, w, d] of edgeRows) {
    // (a few pieces so each follows the ground)
    const alongX = w > d, len = alongX ? w : d, n = Math.max(1, Math.ceil(len / 2.5));
    for (let i = 0; i < n; i++) {
      const c = -len / 2 + (i + 0.5) * (len / n), cx = alongX ? x + c : x, cz = alongX ? z : z + c;
      ctx.scene.add(box(alongX ? len / n + 0.02 : w, 0.3, alongX ? d : len / n + 0.02, rimStone, cx, h(cx, cz) - 0.12, cz));
    }
  }
  // the valley's own grass tufts and wild flowers, cleared off the beds on the first frame (they're scattered after this)
  let cleared = false;
  ctx.updaters.push(() => {
    if (cleared) return;
    cleared = true;
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), none = new THREE.Matrix4().makeScale(0, 0, 0), M = 0.15;
    for (const root of ctx.detailMeshes) root.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (!im.isInstancedMesh || im.userData.dynamic) return;
      im.updateWorldMatrix(true, false);
      let hit = false;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, m);
        p.setFromMatrixPosition(m).applyMatrix4(im.matrixWorld);
        if (p.x < minX || p.x > maxX || p.z < minZ || p.z > maxZ) continue;
        if (!FLOWER_PLOT_BEDS.some((b) => p.x > b.minX - M && p.x < b.maxX + M && p.z > b.minZ - M && p.z < b.maxZ + M)) continue;
        im.setMatrixAt(i, none);
        hit = true;
      }
      if (hit) im.instanceMatrix.needsUpdate = true;
    });
  });

  // ---- path lights: low stone posts with a paper lantern, glowing after dark (lamp + halo, as the path lanterns)
  const spots: [number, number][] = [
    [axisX - 1.2, axisZ - 8], [axisX + 1.2, axisZ + 8], [axisX + 1.2, axisZ - 8], [axisX - 1.2, axisZ + 8],
    [axisX - 8, axisZ - 1.2], [axisX + 8, axisZ + 1.2], [axisX + 8, axisZ - 1.2], [axisX - 8, axisZ + 1.2],
    [minX - 1.6, gateZ - 2.6], [minX - 1.6, gateZ + 2.6],
    // the north part: either side of the walk up it, and on the strip of grass between the first beds and the new
    [axisX - 1.2, minZ + 6.5], [axisX + 1.2, minZ + 6.5], [axisX - 8, minZ + 13.6], [axisX + 8, minZ + 13.6],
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
}
