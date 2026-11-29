import * as THREE from 'three';
import { box, cylinder, mat } from '../buildings/materials';
import { surface } from '../buildings/surfaces';
import { plaster } from '../buildings/plaster';
import { DRAGON_POOL, DRAGON_SPRING, GREAT_STUPA, ORCHARD_SIGN, PICNIC_TABLES, POND_PAVILION, STUPA_COURT, STUPA_RING } from '../config/layout';
import { buildWaymarks } from '../buildings/waymark';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lanePoint } from '../activities/circleWalk';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { mulberry32, range } from '../core/math';
import { canvasTexture } from '../core/textures';
import { inscription, onLocaleChange, t } from '../i18n';
import { lightStupaBase, smallStupa, stupaHalo } from '../buildings/stupas';
import { addLamp } from './lightPool';
import { buildStatueSlot } from '../buildings/statue';
import { ridgePlan } from './ridgeWalk';
import { DRAGON_LEVEL } from './terrain';
import { buildPaths } from './paths';
import { buildFootBridges } from '../buildings/footBridge';

const ROCK = new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 1, flatShading: true });

/** Garden rooms: the rock garden, the bamboo path, the tea corner and the pond pavilion. */
export function buildGardens(ctx: WorldContext, models: Record<string, string>) {
  buildFootpaths(ctx);
  buildPavilion(ctx);
  buildFootBridges(ctx);
  buildPicnicTables(ctx);
  buildOrchardSign(ctx);
  buildWaymarks(ctx);
  buildStupaCourt(ctx, models);
  buildDragonPool(ctx);
  buildDragonSpring(ctx);
}

/**
 * 萬佛塔 and its court: a white-walled square with a gate in each side and a pavilion on each corner;
 * the great stupa on a two-step platform in the middle, Vairocana's altar at its south face.
 */
function buildStupaCourt(ctx: WorldContext, models: Record<string, string>) {
  const { x: cx, z: cz, half, gate } = STUPA_COURT;
  const y = ctx.ground.heightAt(cx, cz);
  const wallMat = plaster(), baseMat = mat(THEME.wallBase, { roughness: 0.8 });
  const tiles = mat(THEME.roof, { roughness: 0.75 }), red = mat(THEME.column, { roughness: 0.55 }), gold = mat(THEME.goldLeaf, { metalness: 0.75, roughness: 0.3 });
  const H = 3.2, T = 0.7;
  const wall = (horizontal: boolean, at: number, from: number, to: number) => {
    const len = to - from, mid = (from + to) / 2;
    const [x, z, w, d] = horizontal ? [mid, at, len, T] : [at, mid, T, len];
    ctx.scene.add(box(w, H, d, wallMat, x, y, z), box(w + 0.06, 0.8, d + 0.06, baseMat, x, y, z), box(w + (horizontal ? 0 : 0.7), 0.22, d + (horizontal ? 0.7 : 0), tiles, x, y + H, z));
    ctx.collisions.addBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2);
  };
  for (const s of [-1, 1]) {
    wall(true, cz + s * half, cx - half, cx - gate / 2);
    wall(true, cz + s * half, cx + gate / 2, cx + half);
    wall(false, cx + s * half, cz - half, cz - gate / 2);
    wall(false, cx + s * half, cz + gate / 2, cz + half);
  }
  // Gateways: two red posts and a little tiled roof over each opening.
  const gateway = (x: number, z: number, alongX: boolean) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    if (!alongX) g.rotation.y = Math.PI / 2;
    ctx.scene.add(g);
    for (const s of [-1, 1]) g.add(cylinder(0.2, 0.22, 4.2, red, s * (gate / 2 + 0.1), 0, 0, 10));
    g.add(box(gate + 1.2, 0.5, 0.9, mat(THEME.beam, { roughness: 0.6 }), 0, 3.9, 0));
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, gate + 2.6, 4).rotateZ(Math.PI / 2).scale(1, 0.42, 1), mat(THEME.roof, { roughness: 0.75, flatShading: true }));
    roof.position.y = 4.85;
    g.add(roof);
  };
  gateway(cx, cz - half, true);
  gateway(cx, cz + half, true);
  gateway(cx - half, cz, false);
  gateway(cx + half, cz, false);
  // Corner pavilions
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const px = cx + sx * half, pz = cz + sz * half;
      ctx.scene.add(box(4.2, 0.4, 4.2, surface('stone', THEME.platformStone), px, y, pz));
      for (const [ox, oz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) ctx.scene.add(cylinder(0.14, 0.15, 3.4, red, px + ox, y + 0.4, pz + oz, 8));
      const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.8, 4, 1).rotateY(Math.PI / 4), mat(THEME.roof, { roughness: 0.75, flatShading: true }));
      roof.position.set(px, y + 4.7, pz);
      ctx.scene.add(roof);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), gold);
      tip.position.set(px, y + 5.7, pz);
      ctx.scene.add(tip);
      ctx.collisions.addBoxCentered(px, pz, 4.2, 4.2);
    }

  // The great stupa on its stepped platform
  const S = GREAT_STUPA, b = S.base;
  ctx.scene.add(box(b, 1.2, b, surface('stone', THEME.platformStone), S.x, y, S.z));
  ctx.scene.add(box(b - 5, 1.0, b - 5, mat(0xe9e4d8, { roughness: 0.9 }), S.x, y + 1.2, S.z));
  ctx.scene.add(box(b - 4.6, 0.12, b - 4.6, gold, S.x, y + 2.15, S.z));
  const st = smallStupa(S.height, { uplit: true });
  st.position.set(S.x, y + 2.27, S.z); // on the gilded top of the platform
  ctx.scene.add(st);
  lightStupaBase(st); // projectors round its foot light it up after dark
  ctx.scene.add(...stupaHalo(st, S.height)); // it glows
  addLamp({ x: S.x, y: y + 4.5, z: S.z, color: 0xffd9a8, intensity: 0, range: 26 }); // and gives off light: a wide warm wash over the court round it (painted: free)
  ctx.collisions.addBoxCentered(S.x, S.z, b + 0.4, b + 0.4);
  buildStupaRing(ctx, S.x, S.z, y + 0.071); // (on the court's paving: its slabs' tops, see decor.ts)
  // The four Buddhas of the directions on the ledge round the stupa, each before the middle window of its own side and
  // facing out that way (Vairocana, the fifth, is the stupa itself, at the centre): Akshobhya east, Ratnasambhava south,
  // Amitabha west, Amoghasiddhi north
  const ledge = y + 2.27, r = (b - 5) / 2 - 1.5; // (on the gilded top, its plinth clear of the edge and of the body's foot)
  for (const [id, yaw] of [['akshobhya', Math.PI / 2], ['ratnasambhava', 0], ['amitabha', -Math.PI / 2], ['amoghasiddhi', Math.PI]] as const) {
    const st = buildStatueSlot(id, S.x + Math.sin(yaw) * r, ledge, S.z + Math.cos(yaw) * r, models[id]);
    st.rotation.y = yaw;
    ctx.scene.add(st);
  }
}

/**
 * 欄柱 and the red carpet: brass stanchions with yellow silk ropes round the stupa (STUPA_RING), an opening in the
 * middle of each side, and the walk inside them carpeted red (edged in gold) up to the platform. The posts and ropes
 * are solid, so you go in and out by the openings.
 */
function buildStupaRing(ctx: WorldContext, cx: number, cz: number, y: number) {
  const R = STUPA_RING, h = R.half, a = h - R.corner, arc = (Math.PI / 2) * R.corner, side = 2 * a + arc;
  // the posts: each quarter runs from one side's opening, round the corner, to the next side's
  const posts: THREE.Vector3[][] = [];
  for (let q = 0; q < 4; q++) {
    const s0 = q * side + a + R.opening / 2, s1 = (q + 1) * side + a - R.opening / 2, n = Math.max(1, Math.round((s1 - s0) / R.spacing));
    posts.push(Array.from({ length: n + 1 }, (_, i) => {
      const p = lanePoint(h, s0 + ((s1 - s0) * i) / n);
      return new THREE.Vector3(cx + p.x, y, cz + p.z);
    }));
  }
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.8, roughness: 0.32 });
  const rope = new THREE.MeshStandardMaterial({ color: 0xe8b830, roughness: 0.55, metalness: 0.1 }); // (yellow silk)
  const post = mergeGeometries([
    new THREE.CylinderGeometry(0.16, 0.18, 0.04, 14).translate(0, 0.02, 0), // weighted foot
    new THREE.CylinderGeometry(0.026, 0.026, 0.86, 10).translate(0, 0.47, 0),
    new THREE.CylinderGeometry(0.05, 0.035, 0.04, 10).translate(0, 0.9, 0), // the rope's cup
    new THREE.SphereGeometry(0.05, 10, 8).translate(0, 0.95, 0),
  ]);
  const postGeos: THREE.BufferGeometry[] = [], ropeGeos: THREE.BufferGeometry[] = [];
  for (const run of posts) {
    run.forEach((p, i) => {
      postGeos.push(post.clone().translate(p.x, p.y, p.z));
      ctx.collisions.addCircle(p.x, p.z, 0.2);
      const n = run[i + 1];
      if (!n) return;
      // the rope between this post and the next: hung from the cups, sagging in the middle
      const pts = Array.from({ length: 7 }, (_, k) => {
        const u = k / 6;
        return new THREE.Vector3().lerpVectors(p, n, u).setY(y + 0.88 - 0.16 * 4 * u * (1 - u));
      });
      ropeGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.02, 5));
      const len = p.distanceTo(n), steps = Math.ceil(len / 0.45);
      for (let k = 1; k < steps; k++) ctx.collisions.addCircle(p.x + ((n.x - p.x) * k) / steps, p.z + ((n.z - p.z) * k) / steps, 0.13);
    });
  }
  const postMesh = new THREE.Mesh(mergeGeometries(postGeos), brass), ropeMesh = new THREE.Mesh(mergeGeometries(ropeGeos), rope);
  postMesh.castShadow = ropeMesh.castShadow = true;
  postMesh.receiveShadow = ropeMesh.receiveShadow = true;
  ctx.scene.add(postMesh, ropeMesh);

  // the red carpet from the platform's foot out to just inside the posts, gold at both edges
  const ring = (out: number, inn: number) => {
    const shape = new THREE.Shape(), N = 160;
    for (let i = 0; i <= N; i++) {
      const p = lanePoint(out, (i / N) * (8 * (out - R.corner) + 2 * Math.PI * R.corner));
      if (i === 0) shape.moveTo(p.x, p.z);
      else shape.lineTo(p.x, p.z);
    }
    const hole = new THREE.Path();
    hole.moveTo(-inn, -inn);
    hole.lineTo(-inn, inn);
    hole.lineTo(inn, inn);
    hole.lineTo(inn, -inn);
    hole.closePath();
    shape.holes.push(hole);
    return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2); // (lying flat, facing up; the shape is symmetric, so its y → −z doesn't matter)
  };
  const platformHalf = GREAT_STUPA.base / 2;
  const gold = new THREE.Mesh(ring(h - 0.3, platformHalf - 0.02), new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.4, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
  const red = new THREE.Mesh(ring(h - 0.5, platformHalf + 0.15), new THREE.MeshStandardMaterial({ color: 0x8a1c1c, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  gold.position.set(cx, y + 0.008, cz);
  red.position.set(cx, y + 0.014, cz);
  gold.receiveShadow = red.receiveShadow = true;
  ctx.scene.add(gold, red);
}

/** 泰山龍池: a small round pool with a stone rim and a tall Taishan rock rising from the back. */
function buildDragonPool(ctx: WorldContext) {
  const { x, z, r } = DRAGON_POOL;
  const y = ctx.ground.heightAt(x, z); // (the bed is sunk about a metre; the water stands at the rivers' level)
  const water = new THREE.Mesh(new THREE.CircleGeometry(r + 0.5, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a7f84, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.8 }));
  water.position.set(x, DRAGON_LEVEL, z);
  ctx.scene.add(water);
  const rng = mulberry32(5150);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    if (Math.abs(Math.sin(a)) < 0.3 && Math.abs(Math.cos(a)) > 0.9) continue; // the brook comes in from the west and the outflow leaves to the east
    rock(ctx, x + Math.cos(a) * (r + 0.6), z + Math.sin(a) * (r + 0.6), range(rng, 0.45, 0.75), rng);
  }
  const taishan = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 1), ROCK);
  taishan.scale.set(1.6, 3.6, 1.2);
  taishan.rotation.set(0.1, 0.6, -0.08);
  taishan.position.set(x + 0.6, y + 2.6, z - r * 0.55);
  taishan.castShadow = true;
  ctx.scene.add(taishan);
  ctx.collisions.addCircle(x, z, r + 0.4);
}

/** 清澈龍泉: a square stone spring basin with a bamboo spout under a little wooden frame. */
function buildDragonSpring(ctx: WorldContext) {
  const { x, z } = DRAGON_SPRING;
  const y = ctx.ground.heightAt(x, z);
  const stone = mat(0x9a958a, { roughness: 1, flatShading: true }), wood = mat(0x6b4a2a, { roughness: 0.8 });
  ctx.scene.add(box(2.6, 0.6, 2.6, stone, x, y, z), box(2.1, 0.02, 2.1, mat(0x6fb3c4, { roughness: 0.05 }), x, y + 0.55, z));
  for (const s of [-1, 1]) ctx.scene.add(box(0.14, 2.4, 0.14, wood, x + s * 1.5, y, z - 1.5));
  ctx.scene.add(box(3.4, 0.14, 0.2, wood, x, y + 2.3, z - 1.5));
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 3.8, 3).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.4, 1), mat(THEME.roof, { roughness: 0.75, flatShading: true }));
  roof.position.set(x, y + 2.65, z - 1.5);
  ctx.scene.add(roof);
  const spout = cylinder(0.04, 0.04, 1.0, mat(0x8fa04a, { roughness: 0.6 }), 0, 0, 0, 6);
  spout.rotation.x = Math.PI / 2 - 0.3;
  spout.position.set(x, y + 1.0, z - 1.1);
  ctx.scene.add(spout);
  ctx.collisions.addBoxCentered(x, z, 2.7, 2.7);
}

/** Wooden picnic tables with a bench each side; each bench seats two. */
function buildPicnicTables(ctx: WorldContext) {
  const wood = mat(0x8a6038, { roughness: 0.8 });
  PICNIC_TABLES.forEach((tb, i) => {
    const y = ctx.ground.heightAt(tb.x, tb.z);
    const g = new THREE.Group();
    g.position.set(tb.x, y, tb.z);
    g.rotation.y = tb.yaw;
    ctx.scene.add(g);
    g.add(box(1.9, 0.07, 0.85, wood, 0, 0.72, 0)); // top
    for (const s of [-1, 1]) {
      g.add(box(0.08, 0.72, 0.08, wood, s * 0.75, 0, 0)); // legs
      g.add(box(1.9, 0.06, 0.32, wood, 0, 0.42, s * 0.72)); // bench seats
      g.add(box(0.08, 0.42, 1.6, wood, s * 0.75, 0, 0)); // A-frame foot
    }
    g.traverse((o) => (o.castShadow = o.receiveShadow = true));
    ctx.collisions.addCircle(tb.x, tb.z, 0.75);
    // seats: two per bench, facing the table
    const ax = Math.cos(tb.yaw), az = -Math.sin(tb.yaw); // table's local +X in world
    const fx = Math.sin(tb.yaw), fz = Math.cos(tb.yaw); // local +Z in world
    [-1, 1].forEach((side) =>
      [-0.45, 0.45].forEach((along, k) => {
        const id = `picnic-${i}-${side > 0 ? 'b' : 'a'}${k}`;
        const x = tb.x + ax * along + fx * side * 0.75, z = tb.z + az * along + fz * side * 0.75;
        const face = tb.yaw + (side > 0 ? Math.PI : 0); // sitter faces the table
        ctx.seats.set(id, { id, kind: 'bench', x, y, z, yaw: face + Math.PI, exit: [fx * side * 0.7, fz * side * 0.7], occupiedBy: null });
      }),
    );
  });
}

/** Two-step stone wall along x (horizontal) or z at `at`, from → to; solid to walk into. */
export function steppedWall(ctx: WorldContext, horizontal: boolean, at: number, from: number, to: number, y: number) {
  const len = to - from, mid = (from + to) / 2;
  const [x, z, w, d] = horizontal ? [mid, at, len, 0] : [at, mid, 0, len];
  ctx.scene.add(box(w + 0.8, 0.3, d + 0.8, mat(0x9a958a, { roughness: 1 }), x, y, z), box(w + 0.42, 0.62, d + 0.42, mat(0x8d8a80, { roughness: 1 }), x, y, z));
  ctx.collisions.addBox(x - (w + 0.8) / 2, x + (w + 0.8) / 2, z - (d + 0.8) / 2, z + (d + 0.8) / 2);
}

/** Wooden signboard at the orchard entrance, facing the path from the courtyard (west). */
function buildOrchardSign(ctx: WorldContext) {
  const { x, z } = ORCHARD_SIGN;
  const g = new THREE.Group();
  g.position.set(x, ctx.ground.heightAt(x, z), z);
  g.rotation.y = -Math.PI / 2;
  ctx.scene.add(g);
  const wood = mat(0x4a2214, { roughness: 0.6 });
  for (const s of [-1, 1]) g.add(cylinder(0.06, 0.07, 2.1, wood, s * 0.85, 0, 0, 8));
  g.add(box(1.95, 0.9, 0.08, wood, 0, 1.0, -0.02));
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 2.3, 4).rotateZ(Math.PI / 2).scale(1, 0.4, 1), mat(THEME.roof, { roughness: 0.75, flatShading: true }));
  roof.position.set(0, 2.15, 0);
  g.add(roof);
  const face = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.78), face);
  panel.position.set(0, 1.45, 0.03);
  g.add(panel);
  const draw = () => {
    face.map?.dispose();
    face.map = canvasTexture(640, 278, (c) => {
      c.fillStyle = '#efe3c8';
      c.fillRect(0, 0, 640, 278);
      c.strokeStyle = '#7a1f16';
      c.lineWidth = 10;
      c.strokeRect(8, 8, 624, 262);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#7a1f16';
      c.font = '700 84px "Noto Serif TC", "Songti TC", serif';
      c.fillText(inscription(t('sign.orchard')), 320, 108, 590);
      c.fillStyle = '#3a2416';
      c.font = '500 40px "Noto Serif TC", "Songti TC", serif';
      c.fillText(inscription(t('sign.orchardSub')), 320, 205, 590);
    });
    face.needsUpdate = true;
  };
  draw();
  onLocaleChange(draw);
  ctx.collisions.addCircle(x, z, 0.5);
}

function rock(ctx: WorldContext, x: number, z: number, s: number, rng: () => number) {
  const m = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), ROCK);
  m.scale.set(s * range(rng, 0.9, 1.4), s * range(rng, 0.5, 0.9), s * range(rng, 0.8, 1.2));
  m.rotation.set(rng() * 0.4, rng() * 6, rng() * 0.4);
  m.position.set(x, ctx.ground.heightAt(x, z) + s * 0.2, z);
  m.castShadow = m.receiveShadow = true;
  ctx.scene.add(m);
  return m;
}

/** Gravel ribbons: the path winding through the bamboo, and the footpaths between places. */
function buildFootpaths(ctx: WorldContext) {
  buildPaths(ctx); // flagstones along FOOTPATHS and stepping stones to the prayer wheels (paths.ts)
}

function gravelRibbon(ctx: WorldContext, points: [number, number][], w: number) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const n = Math.ceil(curve.getLength() / 0.6);
  const pos: number[] = [], idx: number[] = [];
  const p = new THREE.Vector3(), tng = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    curve.getPointAt(i / n, p);
    curve.getTangentAt(i / n, tng);
    const nx = -tng.z, nz = tng.x;
    for (const s of [-1, 1]) {
      const x = p.x + nx * w * s, z = p.z + nz * w * s;
      pos.push(x, ctx.ground.heightAt(x, z) + 0.04, z);
    }
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const ribbon = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xbdb3a0, roughness: 1, side: THREE.DoubleSide }));
  ribbon.receiveShadow = true;
  ctx.scene.add(ribbon);
}

/** Octagonal pavilion (亭) on the pond and the covered walkway out to it. */
function buildPavilion(ctx: WorldContext) {
  const P = POND_PAVILION, FLOOR = 0.2;
  const red = mat(THEME.column, { roughness: 0.55 });
  const deck = mat(0x7a5434, { roughness: 0.8 });
  const stone = surface('stone', THEME.platformStone);
  const tiles = mat(THEME.roof, { roughness: 0.75, flatShading: true, side: THREE.DoubleSide });
  const gold = mat(THEME.goldLeaf, { metalness: 0.75, roughness: 0.3 });

  // Walkway: deck on stone piers, posts both sides, low rails, gabled roof.
  const wx = (P.walkX0 + P.walkX1) / 2, wl = P.walkX1 - P.walkX0, wz = (P.walkZ0 + P.walkZ1) / 2, ww = P.walkZ1 - P.walkZ0;
  ctx.scene.add(box(wl, 0.12, ww, deck, wx, FLOOR - 0.11, wz)); // 1 cm above the pavilion's stone base where they meet
  for (let x = P.walkX0 + 0.4; x < P.walkX1; x += 2.2) ctx.scene.add(box(0.4, 0.8, ww - 0.4, stone, x, -0.7, wz));
  for (let x = P.walkX0 + 0.2; x <= P.walkX1; x += 1.6)
    for (const z of [P.walkZ0 + 0.1, P.walkZ1 - 0.1]) ctx.scene.add(cylinder(0.08, 0.09, 2.5, red, x, FLOOR, z, 8));
  for (const z of [P.walkZ0 + 0.1, P.walkZ1 - 0.1]) ctx.scene.add(box(wl, 0.08, 0.08, red, wx, FLOOR + 0.55, z));
  const gable = new THREE.Mesh(new THREE.CylinderGeometry(ww * 0.8, ww * 0.8, wl + 0.6, 3).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.45, 1), tiles);
  gable.position.set(wx, FLOOR + 2.5 + ww * 0.8 * 0.45 * 0.5, wz);
  gable.castShadow = true;
  ctx.scene.add(gable);
  ctx.ground.addPad(P.walkX0 - 0.2, P.walkX1, P.walkZ0, P.walkZ1, FLOOR);
  ctx.collisions.addBox(P.walkX0, P.walkX1, P.walkZ0 - 0.15, P.walkZ0 + 0.15);
  ctx.collisions.addBox(P.walkX0, P.walkX1, P.walkZ1 - 0.15, P.walkZ1 + 0.15);

  // Pavilion
  ctx.scene.add(cylinder(P.r + 0.3, P.r + 0.45, 0.85, stone, P.x, FLOOR - 0.85, P.z, 8));
  ctx.scene.add(cylinder(P.r + 0.15, P.r + 0.15, 0.06, deck, P.x, FLOOR - 0.04, P.z, 8));
  ctx.ground.addPad(P.x - P.r, P.x + P.r, P.z - P.r, P.z + P.r, FLOOR);
  const H = 2.7;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const cx = P.x + Math.cos(a) * P.r, cz = P.z + Math.sin(a) * P.r;
    ctx.scene.add(cylinder(0.11, 0.12, H, red, cx, FLOOR, cz, 10));
    // low bench-rail between columns, except the side facing the walkway (east)
    const a2 = a + Math.PI / 4, mid = a + Math.PI / 8;
    if (Math.abs(Math.atan2(Math.sin(mid), Math.cos(mid))) < 0.4) continue;
    const ex = P.x + Math.cos(a2) * P.r, ez = P.z + Math.sin(a2) * P.r;
    const rail = box(Math.hypot(ex - cx, ez - cz), 0.1, 0.32, red, (cx + ex) / 2, FLOOR + 0.42, (cz + ez) / 2);
    rail.rotation.y = -Math.atan2(ez - cz, ex - cx);
    ctx.scene.add(rail);
    for (let t = 0; t <= 1; t += 0.25) ctx.collisions.addCircle(cx + (ex - cx) * t, cz + (ez - cz) * t, 0.3);
  }
  ctx.scene.add(cylinder(P.r + 0.12, P.r + 0.12, 0.3, red, P.x, FLOOR + H - 0.1, P.z, 8));
  const roof = new THREE.Mesh(new THREE.ConeGeometry(P.r + 1.3, 1.9, 8, 1, true).rotateY(Math.PI / 8), tiles);
  roof.position.set(P.x, FLOOR + H + 0.95, P.z);
  roof.castShadow = true;
  ctx.scene.add(roof);
  ctx.scene.add(cylinder(0.06, 0.1, 0.5, gold, P.x, FLOOR + H + 1.8, P.z, 8));
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), gold);
  finial.position.set(P.x, FLOOR + H + 2.4, P.z);
  ctx.scene.add(finial);

  // A small stupa in the middle of the pavilion
  ctx.scene.add(cylinder(0.75, 0.8, 0.25, stone, P.x, FLOOR, P.z, 8));
  const st = smallStupa(1.9);
  st.position.set(P.x, FLOOR + 0.25, P.z);
  ctx.scene.add(st);
  ctx.collisions.addCircle(P.x, P.z, 0.85);
}

/**
 * A walking path along the mountain ridge, just uphill of the line of stupas (the entry
 * screen's monk paces on it). Returns its points.
 */
export function buildRidgePath(ctx: WorldContext): [number, number][] {
  const pts = ridgePlan().path;
  if (pts.length > 1) gravelRibbon(ctx, pts, 0.6);
  return pts;
}
