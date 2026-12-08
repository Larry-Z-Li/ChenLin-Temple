import * as THREE from 'three';
import { ABBOT, BASIN, DORM, FLOWER_GARDEN, HALLS, ORCHARD, PAGODAS, PERFUME_HUT, POND, SEED_HUT, FLAG_TABLES, hallYaw } from '../config/layout';
import { graphicsLevel, isTouchDevice } from '../config/settings';
import { phoneTier } from '../config/device';
import type { WorldContext } from '../core/context';
import { perchesFound } from '../core/phoneMemory';
import { lighting } from './sky';

/**
 * Small birds (swallow / sparrow sized) that wheel over the temple by day and sometimes settle on the roofs.
 *
 * - One InstancedMesh (12 triangles a bird, no shadows, no textures). The wings flap in the vertex shader from a
 *   per-instance (phase, flap, fold) attribute, so the CPU only writes a matrix and three floats a bird.
 * - Loose flocks follow a wandering centre over the halls, courtyards, orchard and gardens; a few single darters fly
 *   low. Steering is by acceleration limits toward moving targets, so paths are smooth; they bank into turns, and
 *   flap in bursts between glides.
 * - Perches are found once, by dropping rays onto the real, built roofs (ridges of the halls and huts, the eaves of
 *   the halls and the pagodas), a few rays a frame, so a bird sits on the tiles whatever the roof's shape.
 * - By dusk every bird settles on a roof (or flies off the rim when the roofs are full); none fly at night. They
 *   come back at dawn. Nothing is drawn or worked out while `suspend()` is true (the cultivation void, indoors) or
 *   the camera is far from the grounds.
 *
 * Count (bird instances flying at once): see birdCount().
 */

const N_MAX = 56;
const S = 1.7; // (a bird's size over the model below: 0.22 m long, 0.4 m across the wings, ×1.7)
const OFF = 0, FLY = 1, LAND = 2, PERCH = 3, LEAVE = 4;

/** How many birds this device and graphics level get. Desktop: 56 high, 44 medium, 24 low. Phones and tablets on a
 * touch screen: 22 high / medium, 14 low; a weak phone (device.ts) 12 on high / medium, 8 on low. */
export function birdCount(): number {
  const lv = graphicsLevel();
  if (!isTouchDevice) return lv === 'high' ? 56 : lv === 'medium' ? 44 : 24;
  if (phoneTier === 'weak') return lv === 'low' ? 8 : 12;
  return lv === 'low' ? 14 : 22;
}

function birdGeometry() {
  const P: number[] = [], C: number[] = [], W: number[] = [];
  const dark = [0.1, 0.1, 0.12], side = [0.3, 0.3, 0.32], belly = [0.74, 0.72, 0.66], tip = [0.2, 0.2, 0.24];
  const tri = (a: number[], b: number[], c: number[], wa = 0, wb = 0, wc = 0, ca = dark, cb = dark, cc = dark) => {
    P.push(...a, ...b, ...c);
    C.push(...ca, ...cb, ...cc);
    W.push(wa, wb, wc);
  };
  // body: a bipyramid from beak to tail (forward is +z), darker above, a pale belly
  const N = [0, 0, 0.11], T = [0, 0, -0.13], B = [0, 0.028, 0.02], U = [0, -0.03, 0.01], L = [0.03, 0, 0.02], R = [-0.03, 0, 0.02];
  tri(N, R, B, 0, 0, 0, dark, side, dark); tri(N, B, L, 0, 0, 0, dark, dark, side);
  tri(N, L, U, 0, 0, 0, dark, side, belly); tri(N, U, R, 0, 0, 0, dark, belly, side);
  tri(T, B, R, 0, 0, 0, tip, dark, side); tri(T, L, B, 0, 0, 0, tip, side, dark);
  tri(T, U, L, 0, 0, 0, tip, belly, side); tri(T, R, U, 0, 0, 0, tip, side, belly);
  // wings: a root, a leading tip and a trailing edge, one each side (the flap swings the outer points: weight 1 at the tip)
  for (const s of [1, -1]) {
    const rf = [s * 0.025, 0.004, 0.06], rr = [s * 0.025, 0.004, -0.06], tp = [s * 0.21, 0.004, -0.045], tm = [s * 0.11, 0.004, -0.06];
    tri(rf, tp, tm, 0, 1, 0.55, dark, tip, dark);
    tri(rf, tm, rr, 0, 0.55, 0, dark, dark, dark);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(W, 1));
  g.computeVertexNormals();
  return g;
}

interface Perch { x: number; y: number; z: number; dx: number; dz: number; b: number; occ: number }
interface Spec { x: number; z: number; dx: number; dz: number; ts: number[]; half: number; /** the ridge (lets the sample be 3 rays) or an eave */ minRise: number; maxRise: number; b: number; lat?: number; off?: [number, number] }

export function buildBirds(ctx: WorldContext, camera: THREE.Camera, suspend: () => boolean) {
  const geo = birdGeometry();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aFlap;\nattribute float aWing;')
      .replace('#include <begin_vertex>', `
        vec3 transformed = position;
        float fl = sin(aFlap.x) * aFlap.y;
        transformed.y += aWing * (fl * 0.16 - 0.025 * (1.0 - aFlap.y));
        transformed.x = mix(transformed.x, sign(transformed.x) * 0.03, clamp(aFlap.z * aWing * 0.9, 0.0, 1.0));
        transformed.z -= aFlap.z * aWing * 0.05;`);
  };
  mat.customProgramCacheKey = () => 'birds-flap';
  const mesh = new THREE.InstancedMesh(geo, mat, N_MAX);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const flapAttr = new THREE.InstancedBufferAttribute(new Float32Array(N_MAX * 3), 3);
  flapAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aFlap', flapAttr);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.count = 0;
  mesh.visible = false;
  mesh.renderOrder = 2;
  const tints = [[1, 1, 1], [1.25, 1.1, 0.95], [0.9, 0.95, 1.15], [1.4, 1.2, 1.0]];
  const col = new THREE.Color();
  for (let i = 0; i < N_MAX; i++) { const t = tints[i % tints.length]; mesh.setColorAt(i, col.setRGB(t[0], t[1], t[2])); }
  const zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < N_MAX; i++) mesh.setMatrixAt(i, zeroM); // (a bird not yet flying is drawn at no size, not at the origin)
  ctx.scene.add(mesh);

  // ---------- where birds go: landmarks, and what to keep above ----------
  const lm: number[] = []; // x, z pairs
  for (const h of HALLS) lm.push(h.x, h.z);
  for (const p of PAGODAS) lm.push(p.x, p.z);
  lm.push(POND.x, POND.z, ABBOT.x, ABBOT.z, (DORM.minX + DORM.maxX) / 2, (DORM.minZ + DORM.maxZ) / 2, PERFUME_HUT.x, PERFUME_HUT.z, SEED_HUT.x, SEED_HUT.z);
  lm.push((ORCHARD.minX + ORCHARD.maxX) / 2, (ORCHARD.minZ + ORCHARD.maxZ) / 2, (FLOWER_GARDEN.minX + FLOWER_GARDEN.maxX) / 2, (FLOWER_GARDEN.minZ + FLOWER_GARDEN.maxZ) / 2);
  for (const t of FLAG_TABLES) lm.push(t.x, t.z);
  lm.push(0, 10, 0, 120, 0, -90, -60, 100, 60, 100);
  const NLM = lm.length / 2;

  // Things to fly over: halls (boxes) and pagodas (circles), with the height to clear (refined once their roofs are sampled)
  const ob = { x: [] as number[], z: [] as number[], ex: [] as number[], ez: [] as number[], r: [] as number[], top: [] as number[] };
  const obHall: number[] = []; // building index → its obstacle (or -1)
  const specs: Spec[] = [];

  const addSpec = (s: Spec) => specs.push(s);

  // Halls: ridge along the hall's own x (turned by its facing), plus the eaves front and back.
  HALLS.forEach((h) => {
    const yaw = hallYaw(h), c = Math.cos(yaw), s = Math.sin(yaw);
    const shrine = h.kind === 'shrine', eave = shrine ? 1.6 : 2.4;
    const two = h.roofTiers === 2;
    const W = (two ? h.width * 0.74 : h.width) + eave * 2, D = (two ? h.depth * 0.62 : h.depth) + eave * 2;
    const xr = W / 2 - (0.55 * D) / 2;
    const g = ctx.ground.heightAt(h.x, h.z);
    const bi = specs.length;
    const [ex, ez] = yaw === 0 || Math.abs(Math.abs(yaw) - Math.PI) < 0.01 ? [h.width / 2, h.depth / 2] : [h.depth / 2, h.width / 2];
    ob.x.push(h.x); ob.z.push(h.z); ob.ex.push(ex + 3.5); ob.ez.push(ez + 3.5); ob.r.push(0);
    ob.top.push(g + h.wallHeight + 0.4 * (h.depth + 4.8) + (two ? 7 : 3));
    obHall.push(ob.x.length - 1);
    addSpec({ x: h.x, z: h.z, dx: c, dz: -s, ts: [-0.78 * xr, -0.3 * xr, 0.3 * xr, 0.78 * xr], half: 0.4, minRise: h.wallHeight + 1.5, maxRise: h.wallHeight + 16, b: bi });
    // eaves: the near and far edges of the lowest roof, a little in from its corners
    const We = h.width + eave * 2, De = h.depth + eave * 2, ez0 = De / 2 - 0.55;
    for (const side of [-1, 1]) {
      const px = h.x + side * ez0 * s, pz = h.z + side * ez0 * c; // (local z → world)
      addSpec({ x: px, z: pz, dx: c, dz: -s, ts: [-0.28 * We, 0.28 * We], half: 0.4, minRise: h.wallHeight - 1.2, maxRise: h.wallHeight + 3.6, b: bi });
    }
  });
  // Pagodas: three points round each story's eave.
  for (const p of PAGODAS) {
    if (!p.stories) continue;
    const g = ctx.ground.heightAt(p.x, p.z), n = p.stories, r0 = p.height * 0.15, r1 = r0 * 0.55, storyH = (p.height - 1 - 2.4) / n;
    ob.x.push(p.x); ob.z.push(p.z); ob.ex.push(0); ob.ez.push(0); ob.r.push(r0 * 1.5 + 2.5); ob.top.push(g + p.height + 2.5);
    for (let i = 0; i < n; i++) {
      const r = r0 + (r1 - r0) * (i / Math.max(1, n - 1)), yb = 1 + i * storyH, wallH = storyH * 0.7;
      for (let k = 0; k < 3; k++) {
        const a = (k * 2 * Math.PI) / 3 + i * 1.3, rho = r * 1.44;
        addSpec({ x: p.x + Math.cos(a) * rho, z: p.z + Math.sin(a) * rho, dx: -Math.sin(a), dz: Math.cos(a), ts: [0], half: 0.4, minRise: yb + wallH - 0.15, maxRise: yb + wallH + storyH * 0.3 + 0.25, b: 1000 + PAGODAS.indexOf(p) * 10 + i });
      }
    }
  }
  // Huts: along the ridge of each bark roof (hojoRoof: ridge half-length W/2 − 0.3 D), a bird or two.
  const hut = (x: number, z: number, yaw: number, W: number, D: number, zoff = 0) => {
    const c = Math.cos(yaw), s = Math.sin(yaw), xr = W / 2 - 0.3 * D;
    addSpec({ x: x + zoff * s, z: z + zoff * c, dx: c, dz: -s, ts: xr > 2.5 ? [-0.7 * xr, 0, 0.7 * xr] : [-0.5 * xr, 0.5 * xr], half: 0.4, minRise: 2, maxRise: 9, b: specs.length });
  };
  for (const t of FLAG_TABLES) if (t.hut) hut(t.x, t.z, t.yaw, 6.4, 6.0);
  hut(PERFUME_HUT.x, PERFUME_HUT.z, PERFUME_HUT.yaw, 6.4, 6.0);
  hut(SEED_HUT.x, SEED_HUT.z, SEED_HUT.yaw, 4.7, 4.1);
  { const d = DORM, w = d.wing;
    hut((d.minX + d.maxX) / 2, d.minZ + w / 2, 0, d.maxX - d.minX + 2.2, w + 2.2);
    hut((d.minX + d.maxX) / 2, d.maxZ - w / 2, Math.PI, d.maxX - d.minX + 2.2, w + 2.2);
    hut(d.maxX - w / 2, (d.minZ + d.maxZ) / 2, -Math.PI / 2, d.maxZ - d.minZ - 2 * w - 0.4 + 2.2, w + 2.2); }
  const NOB = ob.x.length;

  // ---------- perches, found by raycasting the built roofs, a few rays a frame ----------
  const MAXP = 256;
  const perches: Perch[] = [];
  let specI = 0, ptI = 0, sampling = false;
  let cand: { mesh: THREE.Mesh; box: THREE.Box3 }[] = [];
  const rc = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 90);
  rc.layers.enableAll();
  const hits: THREE.Intersection[] = [];
  const ro = new THREE.Vector3();
  const topAt = (x: number, z: number, g: number): number => {
    ro.set(x, g + 45, z);
    rc.set(ro, rc.ray.direction);
    hits.length = 0;
    for (const c of cand) {
      if (x < c.box.min.x || x > c.box.max.x || z < c.box.min.z || z > c.box.max.z) continue;
      c.mesh.raycast(rc, hits);
    }
    let best = -Infinity;
    for (const h of hits) if (h.point.y > best) best = h.point.y;
    return best;
  };
  const gatherMeshes = () => {
    ctx.scene.updateMatrixWorld(true);
    const tmp = new THREE.Box3();
    ctx.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m === (mesh as unknown as THREE.Mesh) || (m as THREE.InstancedMesh).isInstancedMesh || !m.geometry?.attributes?.position) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      tmp.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
      if (tmp.max.y - tmp.min.y < 1.5) return; // (the ground and paving lie flat)
      if (tmp.max.x - tmp.min.x > 380 && tmp.max.z - tmp.min.z > 380) return; // (the terrain)
      cand.push({ mesh: m, box: tmp.clone() });
    });
  };
  const sampleOne = () => {
    const sp = specs[specI];
    const t = sp.ts[ptI];
    const x = sp.x + sp.dx * t, z = sp.z + sp.dz * t, g = ctx.ground.heightAt(sp.x, sp.z);
    const y = topAt(x, z, g);
    const rise = y - g;
    if (y > -1e8 && rise >= sp.minRise && rise <= sp.maxRise && perches.length < MAXP) {
      // a perch only where the surface is level along the line the bird sits on (not a post, a sign, a finial)
      const ya = topAt(x + sp.dx * sp.half, z + sp.dz * sp.half, g), yb = topAt(x - sp.dx * sp.half, z - sp.dz * sp.half, g);
      if (Math.abs(ya - y) < 0.14 && Math.abs(yb - y) < 0.14) perches.push({ x, y, z, dx: sp.dx, dz: sp.dz, b: sp.b, occ: -1 });
    }
    if (++ptI >= sp.ts.length) { ptI = 0; specI++; }
  };
  const sampleSome = () => {
    if (!sampling) { sampling = true; gatherMeshes(); }
    const t0 = performance.now();
    do sampleOne(); while (specI < specs.length && performance.now() - t0 < 1.5);
    if (specI >= specs.length) {
      cand = [];
      // the height to clear over each hall: its highest perch (halls are the first obstacles, in order)
      HALLS.forEach((h, o) => {
        let top = 0;
        for (const p of perches) if (Math.abs(p.x - h.x) < h.width / 2 + 6 && Math.abs(p.z - h.z) < h.width / 2 + 6) top = Math.max(top, p.y + 1.6);
        if (top > 0) ob.top[o] = top;
      });
      perchesReady = true;
      perchesFound(); // (the roofs' geometry isn't read again: a phone lets its copy go, core/phoneMemory.ts)
      if (import.meta.env.DEV) console.info(`[birds] ${perches.length} perches on ${new Set(perches.map((p) => p.b)).size} roof groups`);
    }
  };
  let perchesReady = false;

  // ---------- flocks ----------
  const NF = 8; // 0..3 darters, 4..7 loose flocks
  const fcx = new Float32Array(NF), fcy = new Float32Array(NF), fcz = new Float32Array(NF);
  const ftx = new Float32Array(NF), fty = new Float32Array(NF), ftz = new Float32Array(NF);
  const fvx = new Float32Array(NF), fvz = new Float32Array(NF), ft = new Float32Array(NF);
  const fspd = new Float32Array(NF), fmin = new Float32Array(NF), fmax = new Float32Array(NF);
  const rnd = Math.random;
  const retarget = (f: number) => {
    const k = (rnd() * NLM) | 0;
    let x = lm[k * 2] + (rnd() - 0.5) * (f < 4 ? 40 : 26), z = lm[k * 2 + 1] + (rnd() - 0.5) * (f < 4 ? 40 : 26);
    const dx = x - BASIN.x, dz = z - BASIN.z, d = Math.hypot(dx, dz);
    if (d > 200) { x = BASIN.x + (dx / d) * 200; z = BASIN.z + (dz / d) * 200; }
    ftx[f] = x; ftz[f] = z;
    fty[f] = ctx.ground.heightAt(x, z) + fmin[f] + rnd() * (fmax[f] - fmin[f]);
    ft[f] = (f < 4 ? 5 : 16) + rnd() * (f < 4 ? 5 : 20);
  };
  for (let f = 0; f < NF; f++) {
    const dart = f < 4;
    fmin[f] = dart ? 4.5 : 10; fmax[f] = dart ? 9 : 28; fspd[f] = dart ? 10.5 : 6.5;
    retarget(f);
    fcx[f] = ftx[f] + (rnd() - 0.5) * 30; fcz[f] = ftz[f] + (rnd() - 0.5) * 30; fcy[f] = fty[f];
  }

  // ---------- birds ----------
  const A = (n = N_MAX) => new Float32Array(n);
  const px = A(), py = A(), pz = A(), vx = A(), vy = A(), vz = A();
  const yaw = A(), pitch = A(), roll = A(), yawRate = A(), phase = A(), flapAmt = A(), fold = A();
  const cruise = A(), rate = A(), offA = A(), offW = A(), offR = A(), offH = A(), gnd = A();
  const flapT = A(), timer = A(), idleT = A(), head = A(), headTo = A(), hopS = A(), hopFrom = A(), hopTo = A(), hopT = A(), shuffleT = A(), roostDelay = A(), landT = A(), baseYaw = A();
  const state = new Uint8Array(N_MAX), flapping = new Uint8Array(N_MAX), flock = new Uint8Array(N_MAX), perch = new Int16Array(N_MAX);
  const singles = isTouchDevice ? 2 : 4, nLoose = isTouchDevice ? 2 : 4;
  for (let i = 0; i < N_MAX; i++) {
    flock[i] = i < singles ? i : 4 + ((i - singles) % nLoose);
    cruise[i] = (i < singles ? 9.5 : 7.5) + rnd() * 2;
    rate[i] = 13 + rnd() * 5;
    offA[i] = rnd() * 6.28; offW[i] = (0.35 + rnd() * 0.45) * (rnd() < 0.5 ? -1 : 1);
    offR[i] = i < singles ? 0 : 3 + rnd() * 7; offH[i] = (rnd() - 0.5) * 6;
    perch[i] = -1; timer[i] = rnd() * 4; state[i] = OFF; flapT[i] = rnd();
  }
  let firstT = 5, active = 0, awake = lighting.daylight > 0.45, firstSpawn = awake, bootRoost = !awake;
  let nextPerch = 6 + rnd() * 6, lvlT = 0, frame = 0;
  let sleepingPrev = !awake;

  const m4 = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0), q = new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, 'YXZ');
  const pos = new THREE.Vector3(), sc = new THREE.Vector3(S, S, S);
  const wrap = (a: number) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);
  const lerpAng = (a: number, b: number, k: number) => { let d = b - a; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI; return a + d * k; };

  const freePerch = (i: number) => { const p = perch[i]; if (p >= 0 && perches[p].occ === i) perches[p].occ = -1; perch[i] = -1; };
  const takePerch = (i: number, p: number) => { perches[p].occ = i; perch[i] = p; };
  const spawnAt = (i: number, x: number, y: number, z: number, heading: number) => {
    px[i] = x; py[i] = y; pz[i] = z;
    const s = cruise[i];
    vx[i] = Math.sin(heading) * s; vz[i] = Math.cos(heading) * s; vy[i] = 0;
    yaw[i] = heading; pitch[i] = 0; roll[i] = 0; yawRate[i] = 0; flapAmt[i] = 1; fold[i] = 0; flapping[i] = 1; flapT[i] = 0.5 + rnd();
    state[i] = FLY;
    landT[i] = 0;
  };
  const startFromRim = (i: number) => {
    const a = rnd() * 6.283, r = 235;
    const x = BASIN.x + Math.cos(a) * r, z = BASIN.z + Math.sin(a) * r;
    spawnAt(i, x, ctx.ground.heightAt(x, z) + 22, z, Math.atan2(BASIN.x - x, BASIN.z - z) + (rnd() - 0.5) * 0.6);
  };
  const startNearLandmark = (i: number) => {
    const k = (rnd() * NLM) | 0, f = flock[i];
    const x = lm[k * 2] + (rnd() - 0.5) * 30, z = lm[k * 2 + 1] + (rnd() - 0.5) * 30;
    spawnAt(i, x, ctx.ground.heightAt(x, z) + fmin[f] + rnd() * (fmax[f] - fmin[f]), z, rnd() * 6.283);
  };
  const sitDown = (i: number, p: number) => {
    const pc = perches[p];
    takePerch(i, p);
    state[i] = PERCH;
    px[i] = pc.x; py[i] = pc.y; pz[i] = pc.z; vx[i] = vy[i] = vz[i] = 0;
    baseYaw[i] = Math.atan2(pc.dx, pc.dz) + (rnd() < 0.5 ? 0 : Math.PI);
    yaw[i] = baseYaw[i]; pitch[i] = 0.12; roll[i] = 0; flapAmt[i] = 0; fold[i] = 1;
    hopS[i] = 0; head[i] = headTo[i] = 0; hopT[i] = 0; shuffleT[i] = 0; idleT[i] = 1 + rnd() * 3;
    timer[i] = awake ? 10 + rnd() * 30 : 1e9;
  };
  const nearestFree = (x: number, z: number, near: number): number => {
    let best = -1, bd = Infinity;
    for (let p = 0; p < perches.length; p++) {
      if (perches[p].occ >= 0) continue;
      const d = (perches[p].x - x) ** 2 + (perches[p].z - z) ** 2 + rnd() * near;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  };
  const randomFree = (): number => {
    const n = perches.length;
    if (!n) return -1;
    const s0 = (rnd() * n) | 0;
    for (let k = 0; k < n; k++) { const p = (s0 + k) % n; if (perches[p].occ < 0) return p; }
    return -1;
  };
  const sendLand = (i: number, p: number) => {
    takePerch(i, p);
    state[i] = LAND;
    landT[i] = 0;
  };
  const takeOff = (i: number) => {
    const pc = perch[i] >= 0 ? perches[perch[i]] : null;
    freePerch(i);
    state[i] = FLY;
    const h = yaw[i];
    vx[i] = Math.sin(h) * 2.5; vz[i] = Math.cos(h) * 2.5; vy[i] = 3.2;
    flapAmt[i] = 1; fold[i] = 0.5; flapping[i] = 1; flapT[i] = 1.4 + rnd(); landT[i] = 0;
    if (pc) { px[i] = pc.x + pc.dx * hopS[i]; pz[i] = pc.z + pc.dz * hopS[i]; }
  };

  const speedLimit = 1.6;
  const write = (i: number) => {
    if (state[i] === OFF) { mesh.setMatrixAt(i, zero); return; }
    const bob = Math.sin(phase[i]) * 0.03 * flapAmt[i];
    pos.set(px[i], py[i] + bob + (state[i] === PERCH ? 0.045 : 0), pz[i]);
    eu.set(-pitch[i], yaw[i], roll[i]);
    q.setFromEuler(eu);
    mesh.setMatrixAt(i, m4.compose(pos, q, sc));
    const o = i * 3;
    flapAttr.array[o] = phase[i]; flapAttr.array[o + 1] = flapAmt[i]; flapAttr.array[o + 2] = fold[i];
  };

  ctx.updaters.push((dt0) => {
    frame++;
    const hide = suspend() || Math.hypot(camera.position.x - BASIN.x, camera.position.z - BASIN.z) > 310;
    if (hide) { if (mesh.visible) mesh.visible = false; return; }
    const dt = Math.min(dt0, 0.05);
    if (dt <= 0) return;

    if (sampling === false || !perchesReady) {
      if (specI < specs.length && (frame > 90 || sampling)) sampleSome();
    }

    // device and graphics level: how many may fly (looked at about once a second)
    lvlT -= dt;
    if (lvlT <= 0) {
      lvlT = 1;
      const want = Math.min(N_MAX, birdCount());
      if (want !== active) {
        for (let i = want; i < active; i++) { freePerch(i); state[i] = OFF; mesh.setMatrixAt(i, zero); }
        for (let i = active; i < want; i++) { state[i] = OFF; timer[i] = firstSpawn ? 0 : rnd() * 8; }
        active = want;
        mesh.count = active;
      }
    }

    // day and night, with a margin so dusk and dawn don't flicker
    const day = lighting.daylight;
    if (awake && day < 0.35) awake = false;
    else if (!awake && day > 0.5) awake = true;
    if (awake !== sleepingPrev) {
      sleepingPrev = awake;
      for (let i = 0; i < active; i++) {
        if (!awake) { if (state[i] === FLY || state[i] === LAND) roostDelay[i] = rnd() * 45; if (state[i] === PERCH) timer[i] = 1e9; }
        else if (state[i] === PERCH) timer[i] = rnd() * 40;
        else if (state[i] === LEAVE) state[i] = FLY;
      }
      if (awake) for (let i = 0; i < active; i++) if (state[i] === OFF) timer[i] = rnd() * 40;
    }

    // flocks' centres
    for (let f = 0; f < NF; f++) {
      ft[f] -= dt;
      const dx = ftx[f] - fcx[f], dz = ftz[f] - fcz[f], d = Math.hypot(dx, dz);
      if (ft[f] <= 0 || d < 8) retarget(f);
      const wvx = d > 0.1 ? (dx / d) * fspd[f] : 0, wvz = d > 0.1 ? (dz / d) * fspd[f] : 0;
      const k = Math.min(1, dt * 1.2);
      fvx[f] += (wvx - fvx[f]) * k; fvz[f] += (wvz - fvz[f]) * k;
      fcx[f] += fvx[f] * dt; fcz[f] += fvz[f] * dt;
      fcy[f] += (fty[f] - fcy[f]) * Math.min(1, dt * 0.35);
    }

    // sometimes a bird, or two or three of a flock, glide down to a roof
    nextPerch -= dt;
    if (nextPerch <= 0) {
      nextPerch = 4 + rnd() * 9;
      if (awake && perchesReady) {
        let sitting = 0;
        for (let i = 0; i < active; i++) if (state[i] === PERCH || state[i] === LAND) sitting++;
        if (sitting < Math.ceil(active * 0.3)) {
          const f = 4 + ((rnd() * nLoose) | 0), want = rnd() < 0.15 ? 3 : rnd() < 0.5 ? 2 : 1;
          const p0 = randomFree();
          if (p0 >= 0) {
            let got = 0;
            for (let i0 = 0, i = (rnd() * active) | 0; i0 < active && got < want; i0++, i = (i + 1) % active) {
              if (state[i] !== FLY || (flock[i] !== f && want > 1) || roostDelay[i] > 0) continue;
              let p = p0;
              if (got > 0) { // the next one beside it, on the same roof
                p = -1;
                let bd = Infinity;
                for (let k = 0; k < perches.length; k++) {
                  if (perches[k].occ >= 0 || perches[k].b !== perches[p0].b) continue;
                  const d = (perches[k].x - perches[p0].x) ** 2 + (perches[k].z - perches[p0].z) ** 2 + rnd() * 6;
                  if (d < bd) { bd = d; p = k; }
                }
                if (p < 0) break;
              }
              sendLand(i, p);
              got++;
            }
          }
        }
      }
    }

    let any = false;
    const sleeping = !awake;
    for (let i = 0; i < active; i++) {
      const st = state[i];
      if (st === OFF) {
        if (awake) {
          timer[i] -= dt;
          if (timer[i] <= 0) {
            if (firstSpawn) startNearLandmark(i); else startFromRim(i);
          }
        } else if (bootRoost && perchesReady) {
          const p = randomFree();
          if (p >= 0) sitDown(i, p);
        }
        if (state[i] === OFF) continue;
      }
      any = true;
      if ((i + frame) % 6 === 0) gnd[i] = ctx.ground.heightAt(px[i], pz[i]);

      if (state[i] === PERCH) {
        if (awake) { timer[i] -= dt; if (timer[i] <= 0) { takeOff(i); } }
        if (state[i] === PERCH) {
          const pc = perches[perch[i]];
          idleT[i] -= dt;
          if (idleT[i] <= 0) {
            const r = rnd();
            idleT[i] = 1 + rnd() * 3.5;
            if (r < 0.45) headTo[i] = (rnd() - 0.5) * 1.7;
            else if (r < 0.72) {
              const to = Math.max(-0.3, Math.min(0.3, hopS[i] + (rnd() < 0.5 ? -0.28 : 0.28)));
              if (to !== hopS[i]) { hopFrom[i] = hopS[i]; hopTo[i] = to; hopT[i] = 0.001; headTo[i] = 0; baseYaw[i] = lerpAng(baseYaw[i], Math.atan2(pc.dx * Math.sign(to - hopS[i]), pc.dz * Math.sign(to - hopS[i])), 1); }
            } else if (r < 0.88) shuffleT[i] = 0.001;
            else headTo[i] = 0;
          }
          head[i] += (headTo[i] - head[i]) * Math.min(1, dt * 7);
          let hop = 0;
          if (hopT[i] > 0) {
            hopT[i] += dt;
            const u = Math.min(1, hopT[i] / 0.26), e = u * u * (3 - 2 * u);
            hopS[i] = hopFrom[i] + (hopTo[i] - hopFrom[i]) * e;
            hop = Math.sin(Math.PI * u) * 0.11;
            flapAmt[i] = 0.8 * Math.sin(Math.PI * u); fold[i] = 1 - 0.7 * Math.sin(Math.PI * u); phase[i] += dt * 40;
            if (u >= 1) { hopT[i] = 0; flapAmt[i] = 0; fold[i] = 1; }
          } else if (shuffleT[i] > 0) {
            shuffleT[i] += dt;
            const u = Math.min(1, shuffleT[i] / 0.7), s = Math.sin(Math.PI * u);
            fold[i] = 1 - 0.55 * s; flapAmt[i] = 0.3 * s; phase[i] += dt * 28;
            if (u >= 1) { shuffleT[i] = 0; flapAmt[i] = 0; fold[i] = 1; }
          }
          px[i] = pc.x + pc.dx * hopS[i]; pz[i] = pc.z + pc.dz * hopS[i]; py[i] = pc.y + hop;
          yaw[i] = baseYaw[i] + head[i];
          pitch[i] = 0.12;
          roll[i] = 0;
          write(i);
          continue;
        }
      }

      // ---- flying (and gliding in to land) ----
      const f = flock[i];
      let dvx = 0, dvy = 0, dvz = 0;
      let maxA = 11;
      if (state[i] === LAND) {
        const pc = perches[perch[i]];
        landT[i] += dt;
        const dx = pc.x - px[i], dz = pc.z - pz[i], dy = pc.y + 0.05 - py[i], d = Math.hypot(dx, dy, dz);
        if (landT[i] > 30 && d > 1) { freePerch(i); state[i] = FLY; continue; } // (couldn't get there: carry on)
        const lift = Math.min(3.2, d * 0.42), want = Math.max(1.4, Math.min(cruise[i], d * 0.9));
        const tx = dx, ty = dy + lift * (d > 0.8 ? 1 : 0), tz = dz, tl = Math.hypot(tx, ty, tz) || 1;
        dvx = (tx / tl) * want; dvy = (ty / tl) * want; dvz = (tz / tl) * want;
        maxA = 9;
        if (d < 0.55) { // the last stretch: settle onto it
          const k = 1 - Math.exp(-9 * dt);
          px[i] += dx * k; py[i] += dy * k; pz[i] += dz * k;
          vx[i] *= 1 - Math.min(1, 6 * dt); vy[i] *= 1 - Math.min(1, 6 * dt); vz[i] *= 1 - Math.min(1, 6 * dt);
          const bY = Math.atan2(pc.dx, pc.dz), alt = Math.abs(wrap(yaw[i] - bY)) < Math.PI / 2 ? bY : bY + Math.PI;
          yaw[i] = lerpAng(yaw[i], alt, 1 - Math.exp(-6 * dt));
          pitch[i] += (0.12 - pitch[i]) * (1 - Math.exp(-6 * dt)); roll[i] *= 1 - Math.min(1, 6 * dt);
          flapAmt[i] += (0.9 - flapAmt[i]) * Math.min(1, 6 * dt); fold[i] *= 1 - Math.min(1, 4 * dt);
          phase[i] += dt * rate[i] * 1.4;
          if (d < 0.04 && Math.abs(vx[i]) + Math.abs(vz[i]) < 0.5) { sitDown(i, perch[i]); if (sleeping) timer[i] = 1e9; }
          write(i);
          continue;
        }
      } else if (state[i] === LEAVE) {
        const dx = px[i] - BASIN.x, dz = pz[i] - BASIN.z, d = Math.hypot(dx, dz) || 1;
        dvx = (dx / d) * cruise[i] * 1.2; dvz = (dz / d) * cruise[i] * 1.2; dvy = 1.5;
        if (d > 250) { state[i] = OFF; timer[i] = 1e9; mesh.setMatrixAt(i, zero); continue; }
      } else {
        const R = offR[i];
        offA[i] += offW[i] * dt;
        const a = offA[i], w = offW[i];
        const Px = fcx[f] + Math.cos(a) * R, Pz = fcz[f] + Math.sin(a) * R;
        const g = gnd[i] || ctx.ground.heightAt(px[i], pz[i]);
        const Py = Math.max(fcy[f] + offH[i] + (R > 0 ? Math.sin(a * 0.7 + i) * 1.5 : 0), g + fmin[f]);
        const ex = Px - px[i], ez = Pz - pz[i], far = Math.hypot(ex, ez);
        dvx = fvx[f] - Math.sin(a) * R * w + ex * 0.8; dvz = fvz[f] + Math.cos(a) * R * w + ez * 0.8;
        let hs = Math.hypot(dvx, dvz);
        const top = cruise[i] * (far > 25 ? 1.55 : 1.15);
        if (hs > top) { dvx *= top / hs; dvz *= top / hs; }
        else if (hs < 4) { const hd = Math.hypot(vx[i], vz[i]) || 1; dvx = (hs > 0.3 ? dvx / hs : vx[i] / hd) * 4; dvz = (hs > 0.3 ? dvz / hs : vz[i] / hd) * 4; }
        hs = Math.hypot(dvx, dvz);
        dvy = Math.max(-3.2, Math.min(4, (Py - py[i]) * 0.8));
        // stay above the halls and pagodas, looking a moment ahead
        const lx = px[i] + vx[i] * 0.9, lz = pz[i] + vz[i] * 0.9;
        for (let o = 0; o < NOB; o++) {
          const inside = ob.r[o] > 0 ? Math.hypot(lx - ob.x[o], lz - ob.z[o]) < ob.r[o] : Math.abs(lx - ob.x[o]) < ob.ex[o] && Math.abs(lz - ob.z[o]) < ob.ez[o];
          if (inside && py[i] < ob.top[o] + 1) dvy = Math.max(dvy, 4.2);
        }
        // at dusk: find a roof (or leave if they're all taken)
        if (sleeping) {
          roostDelay[i] -= dt;
          if (roostDelay[i] <= 0 && state[i] === FLY) {
            const p = perchesReady ? nearestFree(px[i], pz[i], 900) : -1;
            if (p >= 0) { sendLand(i, p); continue; }
            state[i] = LEAVE;
          }
        } else if (roostDelay[i] > 0) roostDelay[i] = 0;
      }

      // steer: accelerate toward the wanted velocity, with a limit (so paths are smooth)
      let ax = dvx - vx[i], ay = dvy - vy[i], az = dvz - vz[i];
      const al = Math.hypot(ax, ay, az), lim = maxA * dt;
      if (al > lim) { const s = lim / al; ax *= s; ay *= s; az *= s; }
      vx[i] += ax; vy[i] += ay; vz[i] += az;
      const hs = Math.hypot(vx[i], vz[i]);
      if (hs > cruise[i] * speedLimit) { vx[i] *= (cruise[i] * speedLimit) / hs; vz[i] *= (cruise[i] * speedLimit) / hs; }
      px[i] += vx[i] * dt; py[i] += vy[i] * dt; pz[i] += vz[i] * dt;

      // heading, bank and pitch follow the motion
      if (hs > 0.8) {
        const h = Math.atan2(vx[i], vz[i]), d = wrap(h - yaw[i]);
        yawRate[i] += (d / dt - yawRate[i]) * Math.min(1, dt * 5);
        yaw[i] = lerpAng(yaw[i], h, 1 - Math.exp(-9 * dt));
      }
      const bank = Math.max(-0.85, Math.min(0.85, -Math.atan((yawRate[i] * hs) / 9.8) * 0.9));
      roll[i] += (bank - roll[i]) * Math.min(1, dt * 5);
      const pt = Math.max(-0.6, Math.min(0.6, Math.atan2(vy[i], Math.max(hs, 1)) * 0.8));
      pitch[i] += (pt - pitch[i]) * Math.min(1, dt * 5);

      // wings: bursts of flapping between glides; always flapping to climb, take off or flare
      flapT[i] -= dt;
      if (flapT[i] <= 0) { flapping[i] = flapping[i] ? 0 : 1; flapT[i] = flapping[i] ? 0.45 + rnd() * 0.7 : 0.4 + rnd() * 1.2; }
      const need = dvy > 1.2 || state[i] === LAND || hs < 5 || state[i] === LEAVE ? 1 : 0;
      const target = flapping[i] || need ? 1 : 0.05;
      flapAmt[i] += (target - flapAmt[i]) * Math.min(1, dt * 9);
      fold[i] += (0 - fold[i]) * Math.min(1, dt * 8);
      phase[i] += dt * rate[i] * (0.4 + 0.6 * flapAmt[i]) * 1.0 * (1 + (state[i] === LAND ? 0.2 : 0));
      write(i);
    }
    if (awake && firstSpawn && (firstT -= dt) <= 0) firstSpawn = false;
    if (!awake && perchesReady) bootRoost = false;
    mesh.visible = any;
    if (any) { mesh.instanceMatrix.needsUpdate = true; flapAttr.needsUpdate = true; }
  });

  if (import.meta.env.DEV) Object.assign(window, { __birds: { perches, state, px, py, pz, mesh, specs, sampleAll: () => { while (specI < specs.length) sampleSome(); }, sit: (i: number, p: number) => { if (state[i] === OFF) { state[i] = FLY; } sitDown(i, p); }, count: () => active } });
}
