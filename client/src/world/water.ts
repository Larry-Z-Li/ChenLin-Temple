import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BASIN, FALLS_GARDEN, FALLS_GARDEN_OFF, FALLS_POND, PLAY_RADIUS, POND, RIVERS, caveFallsAt, fallsPondReach } from '../config/layout';
import type { WorldContext } from '../core/context';
import { mulberry32, range, smoothstep } from '../core/math';
import { colourGlowMaterial, haloPoints, nightGlow, whiteColors } from './nightGlow';
import { scattered } from './vegetation';
import { riverFrame, riverHalfWidth, riverLength } from './stream';
import { allBridges, inBridge } from './bridgePlan';
import { POND_LEVEL, riverEndMeets, riverEndPool, riverLevelAt, riverMouth, riverMouthPool, terrainHeight, waterLevel } from './terrain';

const WATER_Y = POND_LEVEL;

/** The pond's lily pads and lotus flowers (pads, glowing petals, seed pods), shared with the rivers' quiet stretches. */
let kit: ReturnType<typeof makeLotusKit> | null = null;
function makeLotusKit() {
  const padGeo = new THREE.CircleGeometry(0.55, 14, 0.3, Math.PI * 2 - 0.45).rotateX(-Math.PI / 2); // a disc with a notch
  // (only centimetres over the water: from far off the depth buffer can't tell them apart and the water would draw
  // over them, so the pads are always drawn a step nearer than they are)
  const padMat = new THREE.MeshStandardMaterial({ color: 0x3f7f3a, roughness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  const petals: THREE.BufferGeometry[] = []; // two rings of petals
  for (let ring = 0; ring < 2; ring++) {
    const count = ring ? 8 : 6, tilt = ring ? 0.9 : 0.45, len = ring ? 0.26 : 0.22;
    for (let k = 0; k < count; k++) {
      const g = new THREE.SphereGeometry(0.09, 5, 3).scale(0.55, 1, 0.3).translate(0, len / 2, 0);
      g.rotateX(tilt).rotateY((k / count) * Math.PI * 2 + ring * 0.3);
      petals.push(g.toNonIndexed());
    }
  }
  const flowerGeo = whiteColors(mergeGeometries(petals));
  const flowerMat = colourGlowMaterial({ roughness: 0.5 }, (n) => 0.04 + 0.85 * n); // the flowers glow softly after dark, each in its own colour
  const podGeo = new THREE.CylinderGeometry(0.05, 0.035, 0.05, 8).translate(0, 0.08, 0);
  const podMat = new THREE.MeshStandardMaterial({ color: 0xe5c74a, roughness: 0.6, emissive: 0xffc040, emissiveIntensity: 0 });
  nightGlow.track((n) => (podMat.emissiveIntensity = 0.9 * n));
  return { padGeo, padMat, flowerGeo, flowerMat, podGeo, podMat, pink: new THREE.Color(0xf29bb8), white: new THREE.Color(0xfdf3f3) };
}
const lotusKit = () => (kit ??= makeLotusKit());

export function buildPond(ctx: WorldContext) {
  const rng = mulberry32(777);
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(POND.radius + 0.2, 64).rotateX(-Math.PI / 2), // (out to the shore stones, not over the rivers' mouths)
    new THREE.MeshStandardMaterial({ color: 0x3a7f84, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.72 }), // clear enough to see the koi
  );
  water.position.set(POND.x, WATER_Y, POND.z);
  water.receiveShadow = true;
  ctx.scene.add(water);
  // Keep people out of the water: a ring of colliders with a gap in the east where the pavilion walkway starts.
  const R = POND.radius - 0.8;
  for (let a = 0; a < Math.PI * 2; a += 0.9 / R) {
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.16) continue;
    ctx.collisions.addCircle(POND.x + Math.cos(a) * R, POND.z + Math.sin(a) * R, 0.6);
  }

  // Shore stones (with a gap where the stream flows in from the west)
  const stoneGeo = new THREE.DodecahedronGeometry(0.6, 0);
  const n = 70;
  const stones = new THREE.InstancedMesh(stoneGeo, new THREE.MeshStandardMaterial({ color: 0x8d8a80, roughness: 1, flatShading: true }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  let used = 0;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + range(rng, -0.03, 0.03), r = POND.radius + range(rng, -0.6, 0.4);
    if (Math.abs(a - Math.PI) < 0.16 || Math.abs(a - Math.PI / 2) < 0.18 || a < 0.14 || a > Math.PI * 2 - 0.14) continue; // stream mouth, river outlet, pavilion walkway
    const x = POND.x + Math.cos(a) * r, z = POND.z + Math.sin(a) * r, s = range(rng, 0.5, 1.2);
    stones.setMatrixAt(used++, m.compose(new THREE.Vector3(x, terrainHeight(x, z) - 0.1, z), q.setFromEuler(e.set(rng(), rng() * 6, rng())), new THREE.Vector3(s * 1.3, s * 0.6, s)));
  }
  stones.count = used;
  stones.castShadow = stones.receiveShadow = true;
  ctx.scene.add(stones);

  // Lotus pads
  const K = lotusKit();
  const padCount = 70;
  const pads = new THREE.InstancedMesh(K.padGeo, K.padMat, padCount);
  const up = new THREE.Vector3(0, 1, 0);
  const padPos: THREE.Vector3[] = [];
  for (let i = 0; i < padCount; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (POND.radius - 2);
    const p = new THREE.Vector3(POND.x + Math.cos(a) * r, WATER_Y + 0.02, POND.z + Math.sin(a) * r);
    padPos.push(p);
    const s = range(rng, 0.7, 1.6);
    pads.setMatrixAt(i, m.compose(p, q.setFromAxisAngle(up, rng() * 6), new THREE.Vector3(s, 1, s)));
  }
  ctx.scene.add(pads);

  // Lotus flowers: two rings of petals + seed pod, sitting on some pads.
  const flowerCount = 30;
  const flowers = new THREE.InstancedMesh(K.flowerGeo, K.flowerMat, flowerCount);
  const pods = new THREE.InstancedMesh(K.podGeo, K.podMat, flowerCount);
  const pink = K.pink, whiteC = K.white;
  const haloPos: number[] = [], haloCol: number[] = [];
  for (let i = 0; i < flowerCount; i++) {
    const p = padPos[i * 2].clone().add(new THREE.Vector3(0, 0.03, 0));
    const s = range(rng, 2.0, 2.7);
    m.compose(p, q.setFromAxisAngle(up, rng() * 6), new THREE.Vector3(s, s, s));
    flowers.setMatrixAt(i, m);
    pods.setMatrixAt(i, m);
    const c = rng() < 0.65 ? pink : whiteC;
    flowers.setColorAt(i, c);
    haloPos.push(p.x, p.y + 0.25, p.z);
    haloCol.push(c.r, c.g * 0.9, c.b);
  }
  ctx.scene.add(flowers, pods, haloPoints(haloPos, haloCol, 1.6, 0.55));

  buildWaterLanterns(ctx, K.flowerGeo);
}

/**
 * The falls garden's lotus pond: still water to its rim (its inlet falls in over rocks on the uphill side, its spill
 * leaves over another row: buildStream), thick with pads and lotus round its edges and open in the middle for the
 * koi; no one walks into it. Its shore's boulders and plants are the garden's (fallsGarden.ts).
 */
export function buildFallsPond(ctx: WorldContext) {
  if (FALLS_GARDEN_OFF.pond) return; // (taken out)
  const P = FALLS_POND, L = FALLS_GARDEN.pond, rng = mulberry32(3391), K = lotusKit();
  /** A point of the pond in the world: `r` m from its middle toward `a` (the falls' frame; its outline: fallsPondReach). */
  const at = (a: number, r: number) => caveFallsAt(L.lx + Math.cos(a) * r, L.lz + Math.sin(a) * r);
  // the water: a fan out to its outline (a little under the bank all round)
  const N = 72, pos: number[] = [0, 0, 0], idx: number[] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, [x, z] = at(a, fallsPondReach(a) + 0.25);
    pos.push(x - P.x, 0, z - P.z);
    idx.push(0, 1 + ((i + 1) % N), 1 + i);
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  if ((geo.attributes.normal as THREE.BufferAttribute).getY(0) < 0) geo.setIndex(idx.map((_, i) => idx[i - (i % 3) + [0, 2, 1][i % 3]])), geo.computeVertexNormals(); // (facing up, whichever way the frame is turned)
  const water = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x2f6f70, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.78 }));
  water.position.set(P.x, P.level, P.z);
  water.receiveShadow = true;
  ctx.scene.add(water);
  for (let a = 0; a < Math.PI * 2; a += 0.9 / (P.r - 0.6)) ctx.collisions.addCircle(...at(a, fallsPondReach(a) - 0.6), 0.6);
  // pads in drifts round the edge (clear of the white water under the inlet and at the spill), a lotus on every third
  const [ix, iz] = caveFallsAt(...FALLS_GARDEN.inlet[FALLS_GARDEN.inlet.length - 1]), [ox, oz] = caveFallsAt(...FALLS_GARDEN.outlet[0]);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const padMs: THREE.Matrix4[] = [], spots: THREE.Vector3[] = [];
  for (let c = 0; c < 13; c++) {
    const ca = rng() * Math.PI * 2, cr = 0.5 + rng() * 0.34, n = 8 + Math.floor(rng() * 8);
    for (let k = 0; k < n; k++) {
      const a = ca + (rng() - 0.5) * 0.9, reach = fallsPondReach(a), r = Math.min(reach - 1.0, cr * reach + (rng() - 0.5) * 3.2), [x, z] = at(a, r);
      if (Math.hypot(x - ix, z - iz) < 3.2 || Math.hypot(x - ox, z - oz) < 2.6) continue;
      const p = new THREE.Vector3(x, P.level + 0.02, z), s = range(rng, 0.7, 1.6);
      padMs.push(new THREE.Matrix4().compose(p, q.setFromAxisAngle(up, rng() * 6), new THREE.Vector3(s, 1, s)));
      if (k % 3 === 0) spots.push(p);
    }
  }
  const pads = new THREE.InstancedMesh(K.padGeo, K.padMat, padMs.length);
  padMs.forEach((pm, i) => pads.setMatrixAt(i, pm));
  pads.receiveShadow = true;
  const flowers = new THREE.InstancedMesh(K.flowerGeo, K.flowerMat, spots.length), pods = new THREE.InstancedMesh(K.podGeo, K.podMat, spots.length);
  const haloPos: number[] = [], haloCol: number[] = [];
  spots.forEach((p, i) => {
    const s = range(rng, 2.2, 3.0), c = rng() < 0.7 ? K.pink : K.white;
    m.compose(p.clone().setY(p.y + 0.03), q.setFromAxisAngle(up, rng() * 6), new THREE.Vector3(s, s, s));
    flowers.setMatrixAt(i, m);
    pods.setMatrixAt(i, m);
    flowers.setColorAt(i, c);
    haloPos.push(p.x, p.y + 0.28, p.z);
    haloCol.push(c.r, c.g * 0.9, c.b);
  });
  ctx.scene.add(pads, flowers, pods, haloPoints(haloPos, haloCol, 1.6, 0.55));
}

/** Lotus-shaped candle lanterns (放水燈) drifting slowly around the pond. */
function buildWaterLanterns(ctx: WorldContext, flowerGeo: THREE.BufferGeometry) {
  const rng = mulberry32(4242);
  const N = 12;
  const COLS = [0xffb3c8, 0xfff0e0, 0xffd27a, 0xff8fa8];
  const blooms = new THREE.InstancedMesh(flowerGeo, colourGlowMaterial({ roughness: 0.6 }, (n) => 0.25 + 1.3 * n), N);
  const bases = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.17, 0.05, 10), new THREE.MeshStandardMaterial({ color: 0x3f7f3a, roughness: 0.7 }), N);
  blooms.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bases.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  blooms.frustumCulled = bases.frustumCulled = false;
  const boats = Array.from({ length: N }, (_, i) => {
    blooms.setColorAt(i, new THREE.Color(COLS[i % COLS.length]));
    return { r: range(rng, 3, POND.radius - 3), a: 0, a0: rng() * 6, amp: range(rng, 1.8, 2.5), w: range(rng, 0.012, 0.03) * (rng() < 0.5 ? -1 : 1), wob: rng() * 6, spin: range(rng, -0.2, 0.2) };
  });
  // A bright candle core and a wide soft halo for each.
  const corePos = new Float32Array(N * 3), haloPos = new Float32Array(N * 3);
  const cores = haloPoints([...corePos], new Array(N * 3).fill(0).map((_, i) => [1, 0.85, 0.55][i % 3]), 0.35, 1, 0.55);
  const halos = haloPoints([...haloPos], new Array(N * 3).fill(0).map((_, i) => [1, 0.75, 0.45][i % 3]), 2.4, 0.6);
  ctx.scene.add(blooms, bases, cores, halos);
  cores.frustumCulled = halos.frustumCulled = false;

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(2.1, 2.1, 2.1), one = new THREE.Vector3(1, 1, 1);
  ctx.updaters.push((_dt, time) => {
    const cp = cores.geometry.attributes.position as THREE.BufferAttribute, hp = halos.geometry.attributes.position as THREE.BufferAttribute;
    boats.forEach((b, i) => {
      b.a = Math.PI + b.amp * Math.sin(time * b.w + b.a0); // drift back and forth, never under the pavilion (east)
      const r = b.r + Math.sin(time * 0.05 + b.wob) * 1.5;
      const x = POND.x + Math.cos(b.a) * r, z = POND.z + Math.sin(b.a) * r, y = WATER_Y + 0.02 + Math.sin(time * 1.1 + b.wob) * 0.012;
      q.setFromEuler(e.set(Math.sin(time * 0.9 + b.wob) * 0.04, b.wob + time * b.spin, Math.cos(time * 0.8 + b.wob) * 0.04));
      bases.setMatrixAt(i, m.compose(p.set(x, y, z), q, one));
      blooms.setMatrixAt(i, m.compose(p.set(x, y + 0.02, z), q, s));
      cp.setXYZ(i, x, y + 0.3, z);
      hp.setXYZ(i, x, y + 0.35, z);
    });
    blooms.instanceMatrix.needsUpdate = bases.instanceMatrix.needsUpdate = true;
    cp.needsUpdate = hp.needsUpdate = true;
  });
}

/**
 * River water, lit like the pond (dark at night, catching the moon, the sun and the lanterns): teal in the middle and
 * clear at the edges over the bed, a gentle drift of light and ripple downstream, the sky at grazing angles, and white
 * water below each weir. Per vertex: aRiverUv (across 0…1, metres downstream), aFoam (white water), aFade (ends).
 */
/** The rivers' water, one material for them all (and the waterfall's pool). */
let shared: ReturnType<typeof riverWater> | null = null;
export const riverWaterMaterial = () => (shared ??= riverWater()).mat;
function riverWater() {
  const uniforms = { uTime: { value: 0 }, uSky: { value: new THREE.Color() }, uShallow: { value: new THREE.Color(0x6fae9f) }, uDeep: { value: new THREE.Color(0x2c7880) } };
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.12, metalness: 0.1, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aRiverUv; attribute float aFoam; attribute float aFade;
        varying vec2 vRiverUv; varying float vFoam; varying float vFade; varying vec3 vRiverW;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRiverUv = aRiverUv; vFoam = aFoam; vFade = aFade; vRiverW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform vec3 uSky, uShallow, uDeep;
        varying vec2 vRiverUv; varying float vFoam; varying float vFade; varying vec3 vRiverW;
        float rhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float rnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(rhash(i), rhash(i + vec2(1.0, 0.0)), f.x), mix(rhash(i + vec2(0.0, 1.0)), rhash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
        float across = (vRiverUv.x - 0.5) * 2.0, edgeD = 1.0 - abs(across);
        float depth = smoothstep(0.0, 0.85, edgeD);
        float t = uTime * 0.45 * (1.0 + vFoam * 1.5);
        vec2 p = vec2(across * 2.1, (vRiverUv.y - t) * 0.6);
        float n1 = rnoise(p + 3.1), n2 = rnoise(p * vec2(2.4, 2.0) + vec2(9.0, 0.0));
        float c1 = pow(1.0 - abs(rnoise(p * 2.2 + vec2(0.0, uTime * 0.12)) * 2.0 - 1.0), 8.0);
        float c2 = pow(1.0 - abs(rnoise(p * 2.9 + vec2(4.0, -uTime * 0.16)) * 2.0 - 1.0), 8.0);
        float caustic = (c1 + c2) * 0.1 * depth;
        float streak = smoothstep(0.62, 0.88, n1 * 0.6 + n2 * 0.4) * 0.2;
        float white = vFoam * (0.2 + 0.8 * smoothstep(0.42, 0.8, n2 * 0.7 + rnoise(p * vec2(5.0, 2.4)) * 0.6)); // (broken white water, the stream showing through it: not a white sheet)
        vec3 V = normalize(cameraPosition - vRiverW);
        float riverFres = pow(1.0 - clamp(V.y + (n1 - 0.5) * 0.1, 0.0, 1.0), 3.0);
        vec3 wcol = mix(uShallow, uDeep, depth) + caustic;
        wcol = mix(wcol, vec3(0.92), clamp(white + streak * 0.6, 0.0, 1.0));
        float wa = mix(0.3, 0.8, depth);
        wa = mix(wa, 0.95, clamp(white + streak * 0.4 + riverFres * 0.5, 0.0, 1.0));
        wa *= smoothstep(0.0, 0.08, edgeD) * vFade;
        vec4 diffuseColor = vec4(wcol, wa * opacity);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uSky * riverFres * 0.55 * (1.0 - clamp(white, 0.0, 1.0)); // the sky, mirrored at a slant`);
  };
  return { mat, uniforms };
}

/** Weirs: how high the water backs up behind each, and how far below it the water runs white. */
const WEIR_RUN = 1.3;

/**
 * The rivers as flowing ribbons laid on their carved channels, always running downhill (see waterLevel). Where one
 * really falls, a row of rocks crosses it: the water held level behind, spilling over in a short white fall and
 * running foamy for a few metres below; the same where it runs into or out of a pool. None under a bridge.
 */
export function buildStream(ctx: WorldContext) {
  const { mat, uniforms } = (shared ??= riverWater());
  const stone = new THREE.DodecahedronGeometry(1, 0);
  const rng = mulberry32(911);
  const bridges = allBridges().map((b) => [b.x, b.z]);
  // Pebbles on the streambeds in the valley (seen through the clear water at the edges): one draw for them all.
  const pebbleMats: THREE.Matrix4[] = [], pebbleCols: THREE.Color[] = [];
  let pebbleN = 0;
  const pebbleTones = [0x7a7468, 0x8a8273, 0x625f57, 0x6e6759, 0x938c7d];
  // (declared before the river loop below fills them)
  const lilyPads: THREE.Matrix4[] = [], lotuses: { m: THREE.Matrix4; c: THREE.Color; p: THREE.Vector3 }[] = [];
  const rockMats: THREE.Matrix4[] = [], rockCols: THREE.Color[] = [];
  const rockTone = new THREE.Color(0x7a7872), mossTone = new THREE.Color(0x5d7246);
  for (const river of RIVERS) {
    const L = riverLength(river);
    const N = Math.ceil(L / (river.falls ? 0.5 : 1));
    // along the river: where it is, across which way, how wide, and the water's natural level
    const S = Array.from({ length: N + 1 }, (_, i) => {
      const s = (i / N) * L, f = riverFrame(river, s), wl = waterLevel(river, s);
      return { s, x: f.x, z: f.z, nx: f.nx, nz: f.nz, half: riverHalfWidth(river, s), wl, y: wl, foam: 0 };
    });
    // the weirs: only where the river really falls (0.3 m or more over 10 m), the water held level behind a row of
    // rocks and spilling over it
    const weirs: number[] = [], back = (i: number) => S.findIndex((o) => o.s >= S[i].s - 10);
    let lastS = -Infinity;
    S.forEach((q, i) => {
      if (q.s < 15 || q.s > L - 15 || q.s - lastS < 20 || bridges.some(([bx, bz]) => Math.hypot(q.x - bx, q.z - bz) < 9)) return; // clear of the ends and bridges
      if (S[back(i)].wl - q.wl >= 0.3) weirs.push(i), (lastS = q.s);
    });
    // a row of rocks across the channel and into both banks, their tops about the water (it runs between and over them)
    // (at a pool, along its rim: the ring of stones round it carried on across the river's mouth)
    function sill(q: (typeof S)[number], level: number, pool: { x: number; z: number; r: number } | null = null) {
      const W = q.half + 1.3, rq = new THREE.Quaternion(), re = new THREE.Euler();
      for (let d = -W; d <= W; d += 0.5 + rng() * 0.4) {
        const r = 0.3 + rng() * 0.32, along = (rng() - 0.5) * 0.6;
        let x = q.x + q.nx * d - q.nz * along, z = q.z + q.nz * d + q.nx * along;
        if (pool) { const k = (pool.r + along * 0.5) / Math.hypot(x - pool.x, z - pool.z); (x = pool.x + (x - pool.x) * k), (z = pool.z + (z - pool.z) * k); }
        const y = Math.abs(d) < q.half ? level + 0.02 + (rng() - 0.5) * 0.14 - r * 0.6 : terrainHeight(x, z) + r * 0.1;
        rockMats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), rq.setFromEuler(re.set(rng() * 3, rng() * 6, rng() * 3)), new THREE.Vector3(r * (1 + rng() * 0.4), r * (0.75 + rng() * 0.3), r)));
        rockCols.push(rockTone.clone().lerp(mossTone, rng() < 0.4 ? 0.4 + rng() * 0.3 : 0).multiplyScalar(0.85 + rng() * 0.3));
      }
    }
    for (const w of weirs) {
      const q = S[w], level = S[back(w)].wl;
      for (let i = back(w); i <= w; i++) S[i].y = Math.max(S[i].y, level); // (held level behind it, not rising)
      for (const o of S) o.foam = Math.max(o.foam, smoothstep(-0.2, 0.4, o.s - q.s) * (1 - smoothstep(WEIR_RUN, WEIR_RUN + 4.5, o.s - q.s)) * (1 - 0.5 * smoothstep(0.8, WEIR_RUN + 1.5, o.s - q.s))); // (whitest under the rocks, thinning as it runs on)
      sill(q, level);
    }
    // Where it runs into a pool the water falls into it over a row of rocks MOUTH m from its end, and where it leaves
    // one it spills out over a row the same way (the channel steps down there: see waterLevel); the seam between the
    // two waters is lost in the white water and the rocks.
    const lips: number[] = [], lipAt: number[] = [];
    const m1 = riverMouth(river, 1), m0 = riverMouth(river, 0);
    if (m1 !== null) {
      const w = S.findIndex((o) => o.s > L - m1) - 1, q = S[w];
      sill(q, q.wl, riverMouthPool(river, 1)), lips.push(q.s), lipAt.push(w);
    }
    if (m0 !== null) {
      const w = S.findIndex((o) => o.s > m0) - 1, q = S[w];
      sill(q, q.wl, riverMouthPool(river, 0)), lips.push(q.s), lipAt.push(w);
    }
    // (over each lip a fall, not a ramp: a point just past it, already down)
    const drops = new Set(weirs);
    const R = S.flatMap((q, i) => {
      const n = S[i + 1];
      if (!drops.has(i) || !n) return [q];
      const t = 0.2 / (n.s - q.s), at = (a: number, b: number) => a + (b - a) * t;
      return [q, { ...n, s: at(q.s, n.s), x: at(q.x, n.x), z: at(q.z, n.z), half: at(q.half, n.half), wl: at(q.wl, n.wl) }];
    });
    // the water: its edges tucked just under the banks (wider where it's backed up, as it climbs them)
    // where an end runs into the pond or another river it fades into it; the falls stream fades in from its pool
    const fadeIn = river.falls || riverEndMeets(river, 0) !== null, fadeOut = riverEndMeets(river, 1) !== null;
    const pos: number[] = [], uv: number[] = [], foam: number[] = [], fade: number[] = [], idx: number[] = [];
    // By a pool's mouth the water steps along the pool's rim (see riverLevelAt), aslant, white where it falls: finer
    // there, so the step is crisp.
    const P0 = riverMouthPool(river, 0), P1 = riverMouthPool(river, 1), zone = (s: number) => (m0 !== null && s < m0 + 6) || (m1 !== null && s > L - m1 - 6);
    const RR = R.flatMap((q, i) => {
      const n = R[i + 1];
      if (!n || !zone(q.s)) return [q];
      const k = Math.max(1, Math.ceil((n.s - q.s) / 0.2));
      return Array.from({ length: k }, (_, j) => { const t = j / k, at = (a: number, b: number) => a + (b - a) * t; return { ...q, s: at(q.s, n.s), x: at(q.x, n.x), z: at(q.z, n.z), nx: at(q.nx, n.nx), nz: at(q.nz, n.nz), half: at(q.half, n.half), wl: at(q.wl, n.wl), y: at(q.y, n.y), foam: at(q.foam, n.foam) }; });
    });
    const mouthFoam = (x: number, z: number) => {
      let f = 0;
      if (P1) f = Math.max(f, 0.9 * (1 - smoothstep(P1.r - 0.4, P1.r + 0.1, Math.hypot(x - P1.x, z - P1.z))));
      if (P0) { const d = Math.hypot(x - P0.x, z - P0.z); f = Math.max(f, smoothstep(P0.r - 0.1, P0.r + 0.4, d) * (1 - smoothstep(P0.r + 1.3, P0.r + 5.8, d))); }
      return f;
    };
    RR.forEach((q, i) => {
      const half = q.half + 0.3 + (q.y - q.wl) * 2.6;
      const f = (fadeIn ? smoothstep(0, 2, q.s) : 1) * (fadeOut ? smoothstep(0, 2, L - q.s) : 1);
      for (const side of [1, -1]) {
        const x = q.x + side * q.nx * half, z = q.z + side * q.nz * half, inZone = zone(q.s);
        pos.push(x, inZone ? riverLevelAt(river, q.s, x, z) : q.y, z);
        foam.push(inZone ? Math.max(q.foam, mouthFoam(x, z)) : q.foam);
      }
      uv.push(0, q.s, 1, q.s);
      fade.push(f, f);
      if (i < RR.length - 1) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aRiverUv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('aFoam', new THREE.Float32BufferAttribute(foam, 1));
    geo.setAttribute('aFade', new THREE.Float32BufferAttribute(fade, 1));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    if ((geo.attributes.normal as THREE.BufferAttribute).getY(0) < 0) geo.setIndex(idx.reverse()), geo.computeVertexNormals(); // facing up, for the light
    pebbles(river, L);
    rocks(river, L, [...weirs.map((w) => S[w].s), ...lips]);
    lilies(S, L, riverEndMeets(river, 0) !== null, riverEndMeets(river, 1) !== null);
    const ribbon = new THREE.Mesh(geo, mat);
    ribbon.frustumCulled = false; // long and thin: its bounds would cull it wrongly at times
    ctx.scene.add(ribbon);
  }

  function pebbles(river: (typeof RIVERS)[number], L: number) {
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    const skip0 = riverEndMeets(river, 0) !== null ? 15 : 0, skip1 = riverEndMeets(river, 1) !== null ? 15 : 0; // not where it opens into the pond
    for (let s = skip0; s < L - skip1; s += 0.6) {
      const f = riverFrame(river, s);
      if (Math.hypot(f.x - BASIN.x, f.z - BASIN.z) > PLAY_RADIUS + 15) continue;
      const hw = riverHalfWidth(river, s);
      for (let k = 0; k < 2; k++) {
        const d = (rng() * 2 - 1) * hw * 0.7, along = rng() * 0.45, x = f.x + f.nx * d - f.nz * along, z = f.z + f.nz * d + f.nx * along, r = 0.06 + rng() * rng() * 0.16;
        pebbleMats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, terrainHeight(x, z) + r * 0.25, z), q.setFromEuler(e.set(rng() * 0.4, rng() * 6, rng() * 0.4)), new THREE.Vector3(r * 1.3, r * 0.5, r)));
        pebbleCols.push(new THREE.Color(pebbleTones[Math.floor(rng() * pebbleTones.length)]).multiplyScalar(0.85 + rng() * 0.3));
        pebbleN++;
      }
    }
  }

  // Boulders: along the banks (some mossy), and a few standing in the current, their tops out of the water.
  function rocks(river: (typeof RIVERS)[number], L: number, weirAt: number[]) {
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    const skip0 = riverEndMeets(river, 0) !== null ? 15 : 6, skip1 = riverEndMeets(river, 1) !== null ? 15 : 6;
    const put = (x: number, y: number, z: number, r: number, mossy: boolean) => {
      rockMats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rng() * 3, rng() * 6, rng() * 3)), new THREE.Vector3(r * (1 + rng() * 0.4), r * (0.7 + rng() * 0.3), r)));
      rockCols.push(rockTone.clone().lerp(mossTone, mossy ? 0.5 + rng() * 0.3 : 0).multiplyScalar(0.85 + rng() * 0.3));
    };
    for (let s = skip0; s < L - skip1; s += 2.5 + rng() * 3) {
      const f = riverFrame(river, s);
      if (Math.hypot(f.x - BASIN.x, f.z - BASIN.z) > PLAY_RADIUS + 15 || weirAt.some((w) => Math.abs(w - s) < 3) || bridges.some(([bx, bz]) => Math.hypot(f.x - bx, f.z - bz) < 9)) continue;
      const hw = riverHalfWidth(river, s);
      if (rng() < 0.55) { // on a bank, half sunk in it
        const d = (rng() < 0.5 ? -1 : 1) * (hw + 0.3 + rng() * 1.9), x = f.x + f.nx * d, z = f.z + f.nz * d, r = 0.22 + rng() * rng() * 0.6;
        put(x, terrainHeight(x, z) + r * 0.15, z, r, rng() < 0.35);
      }
      if (rng() < 0.16) { // in the stream, standing a little proud of the water
        const d = (rng() * 2 - 1) * hw * 0.55, x = f.x + f.nx * d, z = f.z + f.nz * d, r = 0.3 + rng() * 0.25;
        put(x, waterLevel(river, s) + 0.08 + rng() * 0.12 - r * 0.6, z, r, rng() < 0.5);
      }
    }
    // where it runs into a pool (or out of one), a scatter of rocks across the mouth, in the water and on both banks,
    // so the river's water and the pool's meet among stones rather than at a line
    const mouth = (s: number) => {
      const f = riverFrame(river, s), hw = riverHalfWidth(river, s), wl = waterLevel(river, Math.min(L, Math.max(0, s)));
      for (let k = 0; k < 11; k++) {
        const d = (k / 10 * 2 - 1) * (hw + 1.8) + (rng() - 0.5) * 0.7, along = (rng() - 0.5) * 3.2;
        const x = f.x + f.nx * d - f.nz * along, z = f.z + f.nz * d + f.nx * along, r = 0.3 + rng() * 0.5;
        const wet = Math.abs(d) < hw;
        if (wet && rng() < 0.35) continue; // gaps for the water to run through
        put(x, wet ? wl + 0.1 + rng() * 0.1 - r * 0.55 : terrainHeight(x, z) + r * 0.15, z, r, rng() < 0.4);
      }
    };
    // (only where it runs into another river: at a pool, its lip's row of rocks lies along the pool's ring of stones)
    if (riverEndMeets(river, 0) !== null && riverEndPool(river, 0) === null) mouth(1.2);
    if (riverEndMeets(river, 1) !== null && riverEndPool(river, 1) === null) mouth(L - 1.2);
  }

  // Lily pads in clusters by the edges of quiet water (never in the white water), a lotus on a few.
  function lilies(S: { s: number; x: number; z: number; nx: number; nz: number; half: number; y: number; foam: number }[], L: number, end0: boolean, end1: boolean) {
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), step = L / (S.length - 1);
    for (let s = end0 ? 15 : 6; s < L - (end1 ? 15 : 6); s += 3 + rng() * 4.5) {
      const o = S[Math.round(s / step)];
      if (rng() > 0.92 || o.foam > 0.02 || Math.hypot(o.x - BASIN.x, o.z - BASIN.z) > PLAY_RADIUS + 15 || bridges.some(([bx, bz]) => Math.hypot(o.x - bx, o.z - bz) < 7)) continue;
      const side = rng() < 0.5 ? -1 : 1, n = 3 + Math.floor(rng() * 4), flowers = rng() < 0.7 ? 1 + Math.floor(rng() * 2) : 0;
      for (let k = 0; k < n; k++) {
        const d = side * o.half * (0.4 + rng() * 0.45), along = (rng() - 0.5) * 2.2, sc = 0.9 + rng() * 0.6;
        const p = new THREE.Vector3(o.x + o.nx * d - o.nz * along, o.y + 0.04, o.z + o.nz * d + o.nx * along); // (clear of the water's surface)
        lilyPads.push(new THREE.Matrix4().compose(p, q.setFromAxisAngle(up, rng() * 6), new THREE.Vector3(sc, 1, sc)));
        if (k < flowers) {
          const fs = 1.9 + rng() * 0.6;
          lotuses.push({ m: new THREE.Matrix4().compose(p.clone().setY(p.y + 0.02), q.setFromAxisAngle(up, rng() * 6), new THREE.Vector3(fs, fs, fs)), c: rng() < 0.65 ? lotusKit().pink : lotusKit().white, p });
        }
      }
    }
  }

  // (valley-wide instanced meshes are never culled: split into 64 m squares that cull by view and distance)
  if (pebbleN) ctx.scene.add(scattered(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }), pebbleMats.slice(0, pebbleN), pebbleCols, 60, { receive: true }));

  if (lilyPads.length) {
    const K = lotusKit();
    ctx.scene.add(scattered(K.padGeo, K.padMat, lilyPads, null, 120, { receive: true }));
    if (lotuses.length) {
      const hp: number[] = [], hc: number[] = [];
      lotuses.forEach((l) => {
        hp.push(l.p.x, l.p.y + 0.25, l.p.z);
        hc.push(l.c.r, l.c.g * 0.9, l.c.b);
      });
      const ms = lotuses.map((l) => l.m), cs = lotuses.map((l) => l.c);
      ctx.scene.add(scattered(K.flowerGeo, K.flowerMat, ms, cs, 120), scattered(K.podGeo, K.podMat, ms, null, 120), haloPoints(hp, hc, 1.6, 0.55));
    }
  }
  if (rockMats.length) ctx.scene.add(scattered(stone, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), rockMats, rockCols, 150, { cast: true, receive: true }));

  const fog = ctx.scene.fog as THREE.FogExp2 | null;
  ctx.updaters.push((_, time) => {
    uniforms.uTime.value = time;
    if (fog) uniforms.uSky.value.copy(fog.color); // what the water mirrors at a slant: the sky low down, day or night
  });
}

/** Rivers can't be walked into: a line of colliders down each channel, open only where a bridge crosses. */
export function buildRiverColliders(ctx: WorldContext) {
  // Leave the channel open beside each deck far enough that no collider reaches onto it
  // (deck half-width + collider radius + a walker's radius); the rails close the sides.
  const onBridge = (x: number, z: number, r: number) => {
    const across = 1.2 + r + 0.35;
    return allBridges().some((b) => {
      if (Math.hypot(x - b.x, z - b.z) > b.length / 2 + 4) return false;
      const { u, v } = inBridge(b, x, z);
      return Math.abs(u) < b.length / 2 + 0.3 && Math.abs(v) < across;
    });
  };
  const fords = FALLS_GARDEN.fords.filter((_, i) => i > 0 || !FALLS_GARDEN_OFF.pond).map(([lx, lz, r]) => [...caveFallsAt(lx, lz), r] as [number, number, number]); // (the spill's went with the pond)
  for (const river of RIVERS) {
    const curve = new THREE.CatmullRomCurve3(river.points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
    const L = riverLength(river), p = new THREE.Vector3();
    for (let s = 0; s <= L; s += 0.9) {
      curve.getPointAt(s / L, p);
      if (Math.hypot(p.x - BASIN.x, p.z - BASIN.z) > PLAY_RADIUS + 4) continue; // beyond the walkable valley
      if (Math.hypot(p.x - POND.x, p.z - POND.z) < POND.radius) continue; // the pond has its own rim
      if (river.garden && Math.hypot(p.x - FALLS_POND.x, p.z - FALLS_POND.z) < FALLS_POND.r) continue; // (so has the falls garden's)
      const r = river.halfWidth * 0.8;
      if (onBridge(p.x, p.z, r) || fords.some(([fx, fz, fr]) => Math.hypot(p.x - fx, p.z - fz) < fr + r)) continue; // (the garden's channels are stepped over on flat stones)
      ctx.collisions.addCircle(p.x, p.z, r);
    }
  }
}
