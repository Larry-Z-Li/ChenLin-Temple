import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, cylinder, mat } from '../buildings/materials';
import {
  BASIN, NEWS_BOARDS, BENCHES, BODHI_TREE, BRIDGE_APPROACH, FLAG_LINES, FOOT_BRIDGES, FOOTPATHS, hallHalf, HALLS, LANTERN_CANOPY, LANTERN_STRINGS, PAGODAS, PATH_LIGHT_RUNS, PAVED, POND, POND_LIGHT_RING, STONE_LANTERNS, STUPA_COURT, WAYMARKS,
} from '../config/layout';
import { stupaStelePlaces } from '../buildings/stupaSteles';
import { FOOTPATH_HALF, footpathCorners, footpathDist } from './paths';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { mulberry32 } from '../core/math';
import { colourGlowMaterial, haloPoints, nightGlow, whiteColors } from './nightGlow';
import { addLamp } from './lightPool';
import { bridgePoint } from './bridgePlan';
import { ridgePlan } from './ridgeWalk';
import { walkLanternSpots } from './stupaWalk';
import { glowTexture } from '../core/textures';
import { nearestRiver } from './stream';
import { scattered } from './vegetation';

/** Lotus-lantern colours: pink, red, orange, yellow, green, blue, violet, white. */
export const LOTUS_COLOURS = [0xff6fa5, 0xe8343a, 0xff8a2a, 0xffd23f, 0x5ccf6a, 0x4a8cff, 0xa066e0, 0xfff1e0];

const BODY_Y = -0.42; // lantern body centre below its hook

/** Paint every vertex of a geometry one colour. */
function paint(geo: THREE.BufferGeometry, hex: number) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Round lotus lantern: a paper globe covered in upturned petals (tinted per instance). Origin at the hook. */
function lotusBodyGeometry() {
  const parts: THREE.BufferGeometry[] = [new THREE.SphereGeometry(0.19, 10, 6).scale(1, 0.85, 1).translate(0, BODY_Y, 0)];
  const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), d = new THREE.Vector3();
  for (const [el, n, off] of [[-0.45, 10, 0], [0.05, 11, 0.3], [0.55, 8, 0.1]]) {
    for (let k = 0; k < n; k++) {
      const az = (k / n) * Math.PI * 2 + off, tilt = el + 0.5;
      d.set(Math.cos(tilt) * Math.cos(az), Math.sin(tilt), Math.cos(tilt) * Math.sin(az));
      const petal = new THREE.ConeGeometry(0.05, 0.13, 5, 1, true).translate(0, 0.065, 0).applyQuaternion(q.setFromUnitVectors(up, d));
      parts.push(petal.translate(0.19 * Math.cos(el) * Math.cos(az), BODY_Y + 0.16 * Math.sin(el), 0.19 * Math.cos(el) * Math.sin(az)));
    }
  }
  return whiteColors(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p))));
}

/** Cord, green leaves under the bloom and a paper wish tag hanging below. */
function lotusTrimGeometry() {
  const parts = [paint(new THREE.CylinderGeometry(0.006, 0.006, 0.26, 4).translate(0, -0.13, 0), 0x2a1a10)];
  for (let k = 0; k < 6; k++) {
    const leaf = new THREE.SphereGeometry(0.08, 5, 3).scale(1, 0.22, 0.55).translate(0.13, 0, 0).rotateZ(-0.4).rotateY((k / 6) * Math.PI * 2).translate(0, BODY_Y - 0.12, 0);
    parts.push(paint(leaf, 0x3f8a3a));
  }
  parts.push(paint(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 3).translate(0, BODY_Y - 0.22, 0), 0x2a1a10));
  parts.push(paint(new THREE.BoxGeometry(0.07, 0.28, 0.004).translate(0, BODY_Y - 0.42, 0), 0xf6f1e4));
  return mergeGeometries(parts);
}

/** One sagging string between a and b: line segments into `lines`, hook points returned (ends excluded). */
function string(a: THREE.Vector3, b: THREE.Vector3, sag: number, spacing: number, lines: number[]) {
  const at = (t: number) => new THREE.Vector3().lerpVectors(a, b, t).setY(a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t));
  const n = Math.max(2, Math.round(a.distanceTo(b) / spacing));
  const seg = n * 2;
  for (let j = 0; j < seg; j++) lines.push(...at(j / seg).toArray(), ...at((j + 1) / seg).toArray());
  return Array.from({ length: n - 1 }, (_, j) => at((j + 1) / n));
}

/**
 * Colourful lotus lanterns: a canopy over the approach, strings along the courtyard and
 * lanterns hanging in the Bodhi tree. Plus low paper lanterns along the paths and around the pond.
 */
export function buildLanterns(ctx: WorldContext) {
  const rng = mulberry32(2025);
  const hooks: THREE.Vector3[] = [];
  const lines: number[] = [];
  const red = mat(THEME.column, { roughness: 0.55 });
  const gold = mat(THEME.goldLeaf, { metalness: 0.75, roughness: 0.3 });

  // ---- Canopy over the approach ----
  const c = LANTERN_CANOPY;
  const yTop = ctx.ground.heightAt(0, (c.z0 + c.z1) / 2) + c.height;
  for (const s of [-1, 1]) {
    const x = s * c.x;
    for (let i = 0; i < c.posts; i++) {
      const z = c.z0 + (i * (c.z1 - c.z0)) / (c.posts - 1), y0 = ctx.ground.heightAt(x, z);
      ctx.scene.add(box(0.5, 0.25, 0.5, mat(0x9a958a, { roughness: 0.95 }), x, y0, z));
      ctx.scene.add(cylinder(0.11, 0.13, yTop - y0, red, x, y0, z, 10));
      ctx.scene.add(cylinder(0.15, 0.15, 0.1, gold, x, yTop, z, 10));
      ctx.collisions.addCircle(x, z, 0.3);
    }
    ctx.scene.add(box(0.16, 0.2, c.z1 - c.z0 + 0.4, red, x, yTop - 0.2, (c.z0 + c.z1) / 2));
  }
  for (let z = c.z0 + 0.8; z <= c.z1 - 0.79; z += c.wireSpacing) {
    hooks.push(...string(new THREE.Vector3(-c.x, yTop - 0.15, z), new THREE.Vector3(c.x, yTop - 0.15, z), 0.35, c.lanternSpacing, lines));
  }

  // ---- Strings along the courtyard ----
  for (const [a, b] of LANTERN_STRINGS) {
    for (const [px, pz, ph] of [a, b]) {
      const y0 = ctx.ground.heightAt(px, pz);
      ctx.scene.add(cylinder(0.09, 0.11, ph + 0.15, red, px, y0, pz, 8), cylinder(0.12, 0.12, 0.08, gold, px, y0 + ph + 0.15, pz, 8));
      ctx.collisions.addCircle(px, pz, 0.2);
    }
    const A = new THREE.Vector3(a[0], ctx.ground.heightAt(a[0], a[1]) + a[2], a[1]);
    const B = new THREE.Vector3(b[0], ctx.ground.heightAt(b[0], b[1]) + b[2], b[1]);
    hooks.push(...string(A, B, A.distanceTo(B) * 0.045, 1.6, lines));
  }

  // ---- Hanging in the Bodhi tree ----
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + rng() * 0.3, r = 1.7 + rng() * 1.9;
    const x = BODHI_TREE.x + Math.cos(a) * r, z = BODHI_TREE.z + Math.sin(a) * r;
    const y = ctx.ground.heightAt(x, z) + 4.5 + rng() * 0.6;
    hooks.push(new THREE.Vector3(x, y, z));
    lines.push(x, y, z, x, y + 2.2, z); // cord up into the leaves
  }

  const wires = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)), new THREE.LineBasicMaterial({ color: 0x3a2c22 }));
  ctx.scene.add(wires);

  // ---- The lanterns themselves ----
  const bodyGeo = lotusBodyGeometry(), trimGeo = lotusTrimGeometry();
  const bodyMat = colourGlowMaterial({ roughness: 0.65 }, (k) => 0.14 + 1.15 * k), trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  // one pair of meshes per 64 m square (real bounds, so those behind you aren't drawn); the halos below stay in one
  // Points that is never culled, so every lantern still glows from anywhere
  const SQUARE = 64, squares = new Map<string, number[]>();
  hooks.forEach((h, i) => {
    const k = `${Math.floor(h.x / SQUARE)},${Math.floor(h.z / SQUARE)}`;
    (squares.get(k) ?? squares.set(k, []).get(k)!).push(i);
  });
  const sets = [...squares.values()].map((list) => {
    const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, list.length), trims = new THREE.InstancedMesh(trimGeo, trimMat, list.length);
    bodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    trims.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    bodies.userData.drawDist = trims.userData.drawDist = 150;
    return { list, bodies, trims };
  });
  const haloPos: number[] = [], haloCol: number[] = [];
  const col = new THREE.Color(), white = new THREE.Color(1, 1, 1);
  let last = -1;
  const slot: [number, number][] = []; // (set, index within it) of each hook
  sets.forEach((st, si) => st.list.forEach((h, k) => (slot[h] = [si, k])));
  const phases = hooks.map((h, i) => {
    let pick = Math.floor(rng() * LOTUS_COLOURS.length);
    if (pick === last) pick = (pick + 1 + Math.floor(rng() * 3)) % LOTUS_COLOURS.length;
    last = pick;
    sets[slot[i][0]].bodies.setColorAt(slot[i][1], col.setHex(LOTUS_COLOURS[pick]));
    if (i % 3 === 0) addLamp({ x: h.x, y: h.y + BODY_Y, z: h.z, color: LOTUS_COLOURS[pick], intensity: 8, range: 10, decay: 1.5 });
    haloPos.push(h.x, h.y + BODY_Y, h.z);
    col.lerp(white, 0.25);
    haloCol.push(col.r, col.g, col.b);
    return rng() * Math.PI * 2;
  });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  const place = (time: number) => {
    for (const st of sets) {
      if (time > 0 && !st.bodies.visible && !st.trims.visible) continue; // (too far to be drawn, see drawDistance: no sway to work out; back in reach, it's placed within a 30th of a second)
      st.list.forEach((i, k) => {
        const ph = phases[i];
        q.setFromEuler(e.set(Math.sin(time * 1.3 + ph) * 0.05, ph, Math.sin(time * 1.05 + ph * 1.7) * 0.06));
        m.compose(hooks[i], q, one);
        st.bodies.setMatrixAt(k, m);
        st.trims.setMatrixAt(k, m);
      });
      st.bodies.instanceMatrix.needsUpdate = st.trims.instanceMatrix.needsUpdate = true;
    }
  };
  place(0);
  for (const st of sets) {
    st.bodies.computeBoundingSphere();
    st.trims.computeBoundingSphere(); // (hangs a metre or so below its hook; the sway is a few centimetres)
    for (const im of [st.bodies, st.trims]) im.boundingSphere!.radius += 0.3;
    ctx.scene.add(st.bodies, st.trims);
  }
  ctx.scene.add(haloPoints(haloPos, haloCol, 1.5, 0.6));

  let lastSway = -1;
  ctx.updaters.push((_dt, time) => {
    if (time - lastSway < 1 / 30) return; // (a gentle sway: 30 times a second is plenty)
    lastSway = time;
    place(time);
  });

  buildPathLights(ctx);
}

// ---------------------------------------------------------------------------------------------

/**
 * Spots for the path lanterns, kept clear of benches, stone lanterns, poles, stairs and the cloud, and off the paths'
 * stones: where paths meet or cross, one in each of the four corners (first, so the rest give way to them); along
 * them, out on the grass beside.
 */
function pathLightSpots() {
  const spots: [number, number][] = [...footpathCorners()];
  for (const r of PATH_LIGHT_RUNS) {
    const [x0, z0] = r.from, [x1, z1] = r.to;
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / r.step);
    for (let i = 0; i <= n; i++) spots.push([x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n]);
  }
  const skipAngles = [0, Math.PI, ...[0.75, 1.57, 2.3, 3.95, 4.71, 5.5]]; // the east path, the stream mouth, the benches
  for (let i = 0; i < POND_LIGHT_RING.count; i++) {
    const a = (i / POND_LIGHT_RING.count) * Math.PI * 2 + 0.14;
    if (skipAngles.some((s) => Math.abs(Math.atan2(Math.sin(a - s), Math.cos(a - s))) < 0.2)) continue;
    spots.push([POND.x + Math.cos(a) * POND_LIGHT_RING.radius, POND.z + Math.sin(a) * POND_LIGHT_RING.radius]);
  }
  // More along the winding footpaths (alternating sides), at the footbridges and in front of the pagodas.
  for (const path of FOOTPATHS) {
    if (path.length < 2) continue;
    const curve = new THREE.CatmullRomCurve3(path.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    const len = curve.getLength(), p = new THREE.Vector3(), tg = new THREE.Vector3();
    for (let d = 4, k = 0; d < len - 3; d += 9, k++) {
      curve.getPointAt(d / len, p);
      curve.getTangentAt(d / len, tg);
      const side = k % 2 ? 1 : -1, off = FOOTPATH_HALF + 0.95; // (on the grass beside the stones)
      spots.push([p.x - tg.z * off * side, p.z + tg.x * off * side]);
    }
  }
  // Both edges of the paved walks (not the plaza or the court itself), every 9 m.
  for (const r of PAVED) {
    const w = r.maxX - r.minX, d = r.maxZ - r.minZ;
    if (Math.min(w, d) > 8 || Math.max(w, d) < 8) continue;
    const alongX = w > d, len = Math.max(w, d), n = Math.max(1, Math.round((len - 4) / 9));
    for (let i = 0; i <= n; i++) {
      const t = 2 + ((len - 4) * i) / n;
      for (const side of [-0.9, 0.9]) {
        if (alongX) spots.push([r.minX + t, side < 0 ? r.minZ + side : r.maxZ + side]);
        else spots.push([side < 0 ? r.minX + side : r.maxX + side, r.minZ + t]);
      }
    }
  }
  // Up the mountain: along the ridge walk, on the stupas' side.
  const ridge = ridgePlan().samples;
  for (let i = 2; i < ridge.length - 2; i += 5) spots.push([ridge[i].x + ridge[i].nx * 1.8, ridge[i].z + ridge[i].nz * 1.8]); // (clear of its tread: stupaWalk.ts)
  spots.push(...walkLanternSpots()); // (and the same all along the hundred and eight's walk, round the mountains)
  for (const b of FOOT_BRIDGES)
    for (const e of [-1, 1] as const) spots.push(bridgePoint(b, e * (b.length / 2 + BRIDGE_APPROACH + 0.9), e * 1.7));
  for (const pg of PAGODAS) {
    const dx = STUPA_COURT.x - pg.x, dz = STUPA_COURT.z - pg.z, l = Math.hypot(dx, dz) || 1, r = pg.stories ? 8.5 : 10;
    for (const s of [-1, 1]) spots.push([pg.x + (dx / l) * r - (dz / l) * 2.6 * s, pg.z + (dz / l) * r + (dx / l) * 2.6 * s]);
  }
  const poles = FLAG_LINES.flat().filter((p) => p.pole), steles = stupaStelePlaces().map((p) => [p.x, p.z]);
  const kept: [number, number][] = [];
  return spots.filter(([x, z]) => {
    if (kept.some(([kx, kz]) => Math.hypot(x - kx, z - kz) < 3.5)) return false;
    if (Math.abs(x - STUPA_COURT.x) < STUPA_COURT.half + 1.2 && Math.abs(z - STUPA_COURT.z) < STUPA_COURT.half + 1.2) return false; // the court's walls
    if (PAVED.some((r) => x > r.minX + 0.3 && x < r.maxX - 0.3 && z > r.minZ + 0.3 && z < r.maxZ - 0.3)) return false; // not out on the paving
    if (nearestRiver(x, z).d < 2.2 || Math.hypot(x - POND.x, z - POND.z) < POND.radius + 1) return false;
    if (STONE_LANTERNS.some(([lx, lz]) => Math.hypot(x - lx, z - lz) < 1.8)) return false;
    if (BENCHES.some((b) => Math.hypot(x - b.x, z - b.z) < 1.9)) return false;
    if (footpathDist(x, z) < FOOTPATH_HALF + 0.75) return false; // (not out on a path's stones: where another meets it)
    if (WAYMARKS.some((w) => Math.hypot(x - w.x, z - w.z) < 1.4)) return false;
    if (steles.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 2.8)) return false;
    if (NEWS_BOARDS.some((b) => { const dx = x - b.x, dz = z - b.z; return Math.abs(dx * Math.cos(b.yaw) - dz * Math.sin(b.yaw)) < 2.4 && Math.abs(dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw)) < 1.3; })) return false; // (not in a news board: under its roof, a little before and behind it)
    if (poles.some((p) => Math.hypot(x - p.x, z - p.z) < 1.2)) return false;
    for (const h of HALLS) {
      const [ex, ez] = hallHalf(h);
      if (Math.abs(x - h.x) < ex + 4.5 && Math.abs(z - h.z) < ez + 4.5) return false; // the hall, its porch and stairs
    }
    kept.push([x, z]);
    return true;
  });
}

/** Low wooden path lanterns (行燈) with paper sides that glow warmly at night. */
function buildPathLights(ctx: WorldContext) {
  const spots = pathLightSpots();
  const wood = 0x3a2416;
  const frameGeo = mergeGeometries([
    paint(new THREE.BoxGeometry(0.09, 0.5, 0.09).translate(0, 0.25, 0), wood),
    paint(new THREE.BoxGeometry(0.32, 0.04, 0.32).translate(0, 0.52, 0), wood),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => paint(new THREE.BoxGeometry(0.028, 0.4, 0.028).translate(sx * 0.125, 0.74, sz * 0.125), wood)),
    paint(new THREE.BoxGeometry(0.3, 0.03, 0.3).translate(0, 0.95, 0), wood),
    paint(new THREE.ConeGeometry(0.27, 0.13, 4).rotateY(Math.PI / 4).translate(0, 1.03, 0), 0x2f3338),
    paint(new THREE.SphereGeometry(0.03, 6, 4).translate(0, 1.11, 0), THEME.goldLeaf),
  ]);
  const paperGeo = new THREE.BoxGeometry(0.24, 0.38, 0.24).translate(0, 0.74, 0);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const haloPos: number[] = [], haloCol: number[] = [], mats: THREE.Matrix4[] = [];
  const far: number[] = [];
  spots.forEach(([x, z]) => {
    const yy = ctx.ground.heightAt(x, z), hill = Math.hypot(x - BASIN.x, z - BASIN.z) > BASIN.radius + 20;
    m.compose(p.set(x, yy, z), q.setFromAxisAngle(up, (x * 7 + z * 3) % 1.5), one);
    mats.push(m.clone());
    haloPos.push(x, yy + 0.74, z);
    haloCol.push(1, 0.78, 0.5);
    if (hill) far.push(x, yy + 0.8, z);
    // (up on the mountains: a lamp on the map of the night's light as any other, but never one of the stacked lamps
    // done in 3D: one over another on a zigzag, they'd have stretched that box across the valley, and the cliff stair's
    // light, which needs it, gone coarse)
    addLamp({ x, y: yy + 0.74, z, color: 0xffc48a, intensity: 4, range: 6.5, decay: 1.6, ground: true, flat: hill });
    ctx.collisions.addCircle(x, z, 0.22);
  });
  if (far.length) ctx.scene.add(farLampPoints(far));
  // (squares of 64 m, no shadows; the halos are one Points, drawn from anywhere, so each lamp still glows from afar)
  ctx.scene.add(scattered(frameGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), mats, null, 150), scattered(paperGeo, nightGlow.paper, mats, null, 150), haloPoints(haloPos, haloCol, 1.9, 0.6));
}

/**
 * The mountain walks' lanterns seen from afar after dark: a point of light at each, never smaller than a few pixels, so
 * the walks read from the valley as strings of lights round the mountains. Near (where the lantern itself is drawn,
 * within its 150 m) there's none: the lantern's own paper glows. One draw for them all.
 */
function farLampPoints(at: number[]) {
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  const m = new THREE.PointsMaterial({ map: glowTexture(), color: 0xffd08a, size: 1.7, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vNear;')
      .replace('if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );', 'if ( isPerspective ) gl_PointSize = clamp( gl_PointSize * ( scale / - mvPosition.z ), 3.2, 46.0 );\n\tvNear = smoothstep( 120.0, 160.0, - mvPosition.z );');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vNear;')
      .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\n\tdiffuseColor.a *= vNear;');
  };
  m.customProgramCacheKey = () => 'farLampPoints';
  const points = new THREE.Points(g, m);
  points.name = 'mountain-walk-lamps';
  points.visible = false;
  points.frustumCulled = false; // (its bounds the whole valley's)
  nightGlow.track((n) => {
    m.opacity = 0.95 * n;
    points.visible = n > 0.02;
  });
  return points;
}
