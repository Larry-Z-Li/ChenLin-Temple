import * as THREE from 'three';
import { phoneTier } from '../config/device';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { queueLoad } from '../core/loadQueue';
import { modelLoader } from '../core/modelLoader';
import { chipKeeps } from '../core/phoneMemory';
import { DEITIES, type DeityId } from '../config/deities';
import { HALLS, hallHalf, hallYaw } from '../config/layout';
import { THEME } from '../config/theme';
import { assetUrl, ownServerUrl } from '../content/manifest';
import { box, mat } from './materials';
import { flightShows, flightView, hallAt, interiorLayer, viewInto } from '../core/interiorCull';
import { glowTexture } from '../core/textures';
import { nightGlow } from '../world/nightGlow';
import { isStatueLit, statueRig, type StatueRig } from './statueLight';

let gltfLoader: GLTFLoader | null = null;
/** (made on first use: by then the renderer exists, for the KTX2 textures: see core/modelLoader) */
const gltf = { load: (...a: Parameters<GLTFLoader['load']>) => (gltfLoader ??= modelLoader()).load(...a) };
/** Each model file fetched once however many statues show it (the four Buddhas on the stupa are in their halls too). */
const fetched = new Map<string, Promise<GLTF>>();
/**
 * A model's points as headOf and addAtFeet read them (every third and every seventh, in the mesh's own frame), taken
 * as it arrives. On a phone its geometry is let go once the graphics chip has it (chipKeeps: some 55 MB of statues a
 * phone held twice, 4 to 6 MB each); a second statue showing the same model reads these instead, the same points.
 */
const samples = new WeakMap<THREE.BufferGeometry, { by3: Float32Array; by7: Float32Array }>();
function sampleOf(geo: THREE.BufferGeometry) {
  let s = samples.get(geo);
  if (s) return s;
  const p = geo.attributes.position, v = new THREE.Vector3();
  const take = (step: number) => {
    const out = new Float32Array(Math.ceil(p.count / step) * 3);
    for (let i = 0, k = 0; i < p.count; i += step, k += 3) v.fromBufferAttribute(p, i), (out[k] = v.x), (out[k + 1] = v.y), (out[k + 2] = v.z);
    return out;
  };
  samples.set(geo, (s = { by3: take(3), by7: take(7) }));
  return s;
}
/** Read once it's in: its points kept (above), and on a phone its geometry let go once sent (core/phoneMemory.ts). */
function arrivedModel(g: GLTF) {
  g.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.attributes.position) return;
    sampleOf(m.geometry);
    chipKeeps(m.geometry);
  });
  return g;
}
/**
 * Load a model in its turn (after what you see first; two at a time: see loadQueue). Each caller gets its own copy of the
 * scene (sharing the geometry and materials), the fetched one kept as it came.
 */
const loader = {
  load(url: string, onLoad: (g: GLTF) => void, _p?: unknown, onError?: (e: unknown) => void) {
    let p = fetched.get(url);
    if (!p) fetched.set(url, (p = new Promise<GLTF>((resolve, reject) => queueLoad(() => new Promise<void>((done) => {
      const fail = (e: unknown) => (reject(e), done());
      gltf.load(url, (g) => (resolve(arrivedModel(g)), done()), undefined, (e) => { // (from the CDN and it failed: our own server)
        const own = ownServerUrl(url);
        if (own) gltf.load(own, (g) => (resolve(arrivedModel(g)), done()), undefined, fail);
        else fail(e);
      });
    })))));
    p.then((g) => onLoad({ ...g, scene: g.scene.clone(true) }), (e) => {
      // (forgotten a minute later, so a next try fetches it again: kept, one bad moment on the network left that statue
      // bare for the visit, and every half-second's retry only met the same failure)
      setTimeout(() => fetched.get(url) === p && fetched.delete(url), 60_000);
      onError?.(e);
    });
  },
};

/**
 * An altar position for one deity. No figure is drawn in code: until a model is provided
 * in /assets/models/index.json this is a plain plinth (the name plate on the altar identifies it).
 * glTF models face +Z by convention, which is south here, so no rotation is needed.
 */
export function buildStatueSlot(id: DeityId, x: number, y: number, z: number, modelFile?: string, sizeK = 1, haloFile?: string, footFile?: string) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.name = `statue-${id}`;

  const own = DEITIES[id].base !== undefined; // (its own lotus in the model: no plinth, it stands where it's put)
  if (!own) {
    const plinth = new THREE.Group();
    // (2.5 m wide, 1.8 deep, asked wider than its 1.7 × 1.5: in a hall each deity has 4.4 m of altar, its water bowls 1.15 m before the middle)
    plinth.add(box(2.5, 0.35, 1.8, mat(THEME.altar, { roughness: 0.6 })));
    plinth.add(box(2.3, 0.08, 1.6, mat(THEME.altarTrim, { metalness: 0.7, roughness: 0.35 }), 0, 0.35));
    g.add(plinth);
  }

  if (modelFile) {
    // A light copy (…lod.glb: ~25 000 triangles, small textures) for anything but close up, the full model within LOD_NEAR
    // metres; the light one is fetched first (all the statues' before any full one), so statues appear sooner
    const lod = new THREE.LOD();
    g.add(lod);
    const rig = statueRig(g); // (its own key light and shadows, if it stands in a hall: see statueLight.ts)
    let first = true;
    const arrived = (model: THREE.Object3D, near: boolean) => {
      // fit to target height, centre on the plinth, rest the base on its top
      const bbox = new THREE.Box3().setFromObject(model);
      const size = bbox.getSize(new THREE.Vector3());
      model.scale.setScalar((DEITIES[id].height * sizeK) / Math.max(size.y, 1e-3));
      bbox.setFromObject(model);
      const c = bbox.getCenter(new THREE.Vector3());
      model.position.set(-c.x, (own ? 0 : 0.43) - bbox.min.y, -c.z);
      model.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; // (both copies: past LOD_NEAR the light one casts it, at a fraction of the cost)
      });
      lod.addLevel(model, near ? 0 : slot.near);
      if (toHallLayer(model)) rig.light(model);
      if (!first) return;
      first = false;
      // where its brow is (the head's middle, and a hair above it; its front), for the cultivation's light: heads sit at
      // a different height on each deity, so it is read off the model as the aura's motes are, never taken as a fraction of its height
      const hd = headOf(g, model, id);
      g.userData.brow = { y: hd.top - 0.09 * hd.H + 0.02 * hd.H, z: hd.front - 0.015 * hd.H };
      addAura(g, model, id);
      if (haloFile) addHalo(g, model, haloFile, HALO_NUDGE[id], HALO_BODY[id], rig);
      if (footFile) addAtFeet(g, model, footFile, FOOT_AT[id], rig);
    };
    // the light copy now; the full one only when you come near (see updateStatueDetail), and let go again when you're far
    const slot: Slot = { g, lod, url: assetUrl('models', modelFile), full: null, loading: false, at: null, near: LOD_NEAR, keep: false, arrived, rig, light: null, layer: -1 };
    slots.push(slot);
    const light = () => loader.load(assetUrl('models', modelFile.replace(/\.glb$/, '.lod.glb')), (gltf) => arrived(gltf.scene, false), undefined, () => ((slot.keep = true), loadFull(slot))); // (none for this one: the full model, always)
    // On a phone not yet: only when you come within LIGHT_LOAD of it (updateStatueDetail). Thirty light copies, their
    // halos and what stands at their feet are some 80 MB of geometry, all fetched and unpacked while the visitor is
    // still flying in: with the rest of the valley arriving too, iPhones ran out of graphics memory before landing
    // (the reports: over a hundred in two days, most in WeChat's browser, already on low graphics).
    if (PHONE) slot.light = light;
    else light();
  }
  return g;
}

/** Within this many metres a statue is its full model; further off, its light copy. (In a hall, further: see nearOf.) */
const LOD_NEAR = 20;
/**
 * A statue in a hall is its full model from this far before the hall's entrance, so it's whole by the time you look in
 * at the door (at 20 m from the statue it was still its light copy from the doorway, and the full one began arriving
 * as you walked up the steps). CAMERA_BACK: the distance is the camera's, which trails you by this much at the most
 * usual zoom. LEAD: fetched this much sooner than it's shown, for the time it takes to arrive.
 */
const ENTRANCE = 10, CAMERA_BACK = 8, LEAD = 12;
/** How near the camera a statue standing at `p` becomes its full model: in a hall, from ENTRANCE before its door. */
function nearOf(p: THREE.Vector3) {
  for (const h of HALLS) {
    const [ex, ez] = hallHalf(h);
    if (Math.abs(p.x - h.x) >= ex || Math.abs(p.z - h.z) >= ez) continue;
    const yaw = hallYaw(h), doorX = h.x + (Math.sin(yaw) * h.depth) / 2, doorZ = h.z + (Math.cos(yaw) * h.depth) / 2; // (the middle of its front wall)
    return Math.max(LOD_NEAR, Math.hypot(doorX - p.x, doorZ - p.z) + ENTRANCE + CAMERA_BACK);
  }
  return LOD_NEAR;
}
/**
 * Full models are big (2048-pixel textures: ~25 MB each once decoded), and there are some thirty statues: all loaded at
 * once, a phone ran out of memory and the page kept crashing. So a statue's full model is fetched only when the camera
 * comes within NEAR_LOAD of it, and let go (freed) past FAR_DROP; its light copy (~1 MB) stays.
 */
const NEAR_LOAD = 28, FAR_DROP = 55;
/** On a phone a statue's light copy is fetched only within this many metres of it (a hall or two's worth at a time, as you walk the temple). */
const LIGHT_LOAD = 85;
/** And never more than this many full models at once (the nearest), in a big hall or the model gallery: on a phone, the
 * three nearest (their textures KTX2, kept compressed: three cost what one unpacked JPEG-textured model did). */
const PHONE = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 900;
/** Full statues held at once: a computer 12; a phone by how able it is (config/device.ts: weak 1, mid 3, strong 5). */
const MAX_FULL = !PHONE ? 12 : phoneTier === 'weak' ? 1 : phoneTier === 'strong' ? 5 : 3;
interface Slot { /** A phone's: fetch the light copy (once: then null). */ light: (() => void) | null; /** Its hall's layer (core/interiorCull.ts), 0 outdoors; −1 not yet known. */ layer: number; g: THREE.Group; lod: THREE.LOD; url: string; full: THREE.Object3D | null; loading: boolean; at: THREE.Vector3 | null; /** How near the camera it's its full model. */ near: number; keep: boolean; arrived: (m: THREE.Object3D, near: boolean) => void; rig: StatueRig }
const slots: Slot[] = [];
/** How many statues hold each full model now (it's freed when none does). */
const holders = new Map<string, number>();
/** How many statue slots currently hold a full model (for crash breadcrumbs). */
export function fullStatueCount() {
  return slots.reduce((n, s) => n + (s.full ? 1 : 0), 0);
}
function loadFull(s: Slot) {
  s.loading = true;
  loader.load(s.url, (gltf) => {
    s.loading = false;
    if (s.full) return;
    s.full = gltf.scene;
    holders.set(s.url, (holders.get(s.url) ?? 0) + 1);
    s.arrived(gltf.scene, true);
  }, undefined, (err) => ((s.loading = false), console.warn(`[statue] could not load ${s.url}`, err)));
}
function dropFull(s: Slot) {
  const m = s.full!;
  s.full = null;
  const i = s.lod.levels.findIndex((l) => l.object === m);
  if (i >= 0) s.lod.levels.splice(i, 1);
  s.lod.remove(m);
  // (the light copy shown again: hidden while the full one was, and three's LOD switches only between two or more, so
  // with one left it stayed hidden: walking out of a hall's doorway view and back, the altar stood empty till the full
  // one had come again, and on a busy connection that was long)
  for (const l of s.lod.levels) l.object.visible = true;
  s.rig.redraw(true); // (its shadows from the light copy again, in a smaller picture)
  const n = (holders.get(s.url) ?? 1) - 1;
  if (n > 0) {
    // (another statue still shows this model: only this one's own lit materials go, not what they share)
    m.traverse((o) => { const mt = (o as THREE.Mesh).material as THREE.Material | undefined; if (mt && !Array.isArray(mt) && isStatueLit(mt)) mt.dispose(); });
    return void holders.set(s.url, n);
  }
  holders.delete(s.url);
  fetched.delete(s.url); // (and the kept original: its geometry and textures are the same ones)
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const mt of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const v of Object.values(mt)) if ((v as THREE.Texture | null)?.isTexture) (v as THREE.Texture).dispose();
      mt.dispose();
    }
  });
}
let detailT = 0;
/** Each frame (it looks twice a second): full models in for the statues near the camera, out for those far from it. */
export function updateStatueDetail(dt: number, camera: THREE.Vector3) {
  if ((detailT -= dt) > 0) return;
  detailT = 0.5;
  // (on the cloud: by where it lands, not where it is: the statues of the halls seen from there fetched on the way, none
  // of those flown over; one is let go only once it's far from both)
  const eye = flightView()?.eye ?? camera;
  const near = slots.map((s) => {
    if (!s.at) { // (once, the world built and placed)
      s.g.updateWorldMatrix(true, false);
      s.at = s.g.getWorldPosition(new THREE.Vector3());
      s.near = nearOf(s.at);
      for (const l of s.lod.levels) if (l.distance > 0) l.distance = s.near; // (a light copy that arrived before this)
      s.layer = hallAt(s.at.x, s.at.z);
    }
    // seen into its hall through a doorway (or from inside it): its full model, however far (core/interiorCull.ts viewInto)
    const view = s.layer > 0 && (flightShows(s.layer) ?? (hallAt(camera.x, camera.z) === s.layer || viewInto(s.layer, camera)));
    for (const l of s.lod.levels) if (l.distance > 0) l.distance = view ? 1e9 : s.near;
    return { s, d: s.at.distanceTo(eye), far: Math.min(s.at.distanceTo(eye), s.at.distanceTo(camera)), view };
  }).sort((a, b) => (a.view !== b.view ? (a.view ? -1 : 1) : a.d - b.d)); // (those in view first: a phone holds only a few)
  near.forEach(({ s, d, far, view }, rank) => {
    if (s.light && (d < LIGHT_LOAD || view)) s.light(), (s.light = null);
    const load = view ? Infinity : s.near > LOD_NEAR ? s.near + LEAD : NEAR_LOAD;
    if (d < load && rank < MAX_FULL && !s.full && !s.loading) loadFull(s);
    else if (((!view && far > Math.max(FAR_DROP, load + 14)) || rank >= MAX_FULL + 2) && s.full && !s.keep) dropFull(s); // (a little slack in the count: no flicker at its edge)
  });
}

/** A soft gold glow at a statue's head (brighter after dark): a glow only, it lights nothing. */
/**
 * Where a statue's head is, in its own frame (`g`'s): the highest point near its centre line (so a staff or a raised
 * hand held out to one side doesn't count, nor the lotus seat's width), and the head's middle front to back.
 */
/**
 * Where each deity's head is, its middle as a fraction of the statue's height, read off the models' silhouettes (their
 * baked halo discs, body auras and tall crowns fool a search for the highest point: on most the glow sat ~10% high).
 * One not listed (Ksitigarbha, whose halo was set by eye on that search) keeps the search.
 */
const HEAD_AT: Partial<Record<DeityId, number>> = {
  akshobhya: 0.82, amitabha: 0.8, amoghasiddhi: 0.82, ratnasambhava: 0.83, vairocana: 0.81, samantabhadra: 0.8,
  akashagarbha: 0.78, cintamanicakra: 0.68, avalokiteshvara: 0.86, cundi: 0.76, sarvanivarana: 0.78, manjushri: 0.8, daikokuten: 0.86,
};
function headOf(g: THREE.Group, model: THREE.Object3D, id?: DeityId, bodyFrom = 0) {
  g.updateMatrixWorld(true);
  const toG = new THREE.Matrix4(), inv = g.matrixWorld.clone().invert(), v = new THREE.Vector3(), pts: THREE.Vector3[] = [];
  const box = new THREE.Box3();
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    toG.multiplyMatrices(inv, m.matrixWorld);
    const p = sampleOf(m.geometry).by3; // (every third point: kept, the geometry may be let go by now)
    for (let k = 0; k < p.length; k += 3) { v.fromArray(p, k).applyMatrix4(toG); box.expandByPoint(v); pts.push(v.clone()); }
  });
  const H = box.max.y - box.min.y, cx = (box.min.x + box.max.x) / 2;
  let top = -Infinity;
  for (const q of pts) if (Math.abs(q.x - cx) < 0.06 * H && q.y > top) top = q.y;
  const at = id ? HEAD_AT[id] : undefined;
  if (at !== undefined) top = box.min.y + (at + 0.09) * H; // (so `top − 0.09 H`, the head's middle, falls where it is)
  let back = Infinity, front = -Infinity;
  for (const q of pts) if (Math.abs(q.x - cx) < 0.08 * H && q.y > top - 0.16 * H) (back = Math.min(back, q.z)), (front = Math.max(front, q.z));
  // (the back of the figure itself, above `bodyFrom` of its height: his rock can reach further back than he does)
  let bodyRear = Infinity;
  for (const q of pts) if (q.y > box.min.y + bodyFrom * H) bodyRear = Math.min(bodyRear, q.z);
  return { H, cx, top, back, front, z: (back + front) / 2, bottom: box.min.y, rear: box.min.z, bodyRear: Math.min(bodyRear, box.max.z) };
}

/**
 * A deity's light, three parts together (chosen from dev/glowMocks.ts): 身光, a soft oval aura behind the whole figure;
 * 放光, soft rays fanning from behind the head, turning once every two minutes; 光塵, golden motes drifting up round it.
 * Faint by day, warmer after dark, breathing slowly. Cheap: one sprite, one quad and one Points each, the motes moved by
 * the GPU from a shared clock (no per-frame work), on the statue's hall layer when it stands in a hall.
 */
const AURA = { time: { value: 0 }, at: -1, breath: 1 };
let auraMats: { aura: THREE.SpriteMaterial; rays: THREE.MeshBasicMaterial; motes: THREE.PointsMaterial } | null = null;
/** Advance the shared clock and breath, once a frame (from whichever aura is drawn first). */
const auraTick = () => {
  const now = performance.now();
  if (now === AURA.at) return;
  AURA.at = now;
  AURA.time.value = now / 1000;
  AURA.breath = 0.85 + 0.15 * Math.sin(AURA.time.value * 0.8);
  const n = nightLevel;
  auraMats!.aura.opacity = (0.17 + 0.28 * n) * AURA.breath;
  auraMats!.rays.opacity = (0.12 + 0.24 * n) * AURA.breath;
  auraMats!.motes.opacity = 0.4 + 0.5 * n;
};
let nightLevel = 0;
nightGlow.track((n) => (nightLevel = n));
/** Soft rays: broad and blurred, fewer than a starburst, with a warm core (drawn once). */
let softRays: THREE.Texture | null = null;
function softRayTexture() {
  if (softRays) return softRays;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.translate(128, 128);
  g.filter = 'blur(5px)';
  const n = 18;
  for (let i = 0; i < n; i++) {
    const len = i % 2 ? 92 : 122, w = i % 2 ? 0.16 : 0.22;
    g.save();
    g.rotate((i / n) * Math.PI * 2 + 0.12 * (i % 3));
    const grd = g.createLinearGradient(16, 0, len, 0);
    grd.addColorStop(0, 'rgba(255,225,150,0.5)');
    grd.addColorStop(1, 'rgba(255,200,110,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(16, -len * w * 0.5);
    g.lineTo(len, 0);
    g.lineTo(16, len * w * 0.5);
    g.closePath();
    g.fill();
    g.restore();
  }
  g.filter = 'none';
  const core = g.createRadialGradient(0, 0, 0, 0, 0, 60);
  core.addColorStop(0, 'rgba(255,225,150,0.4)');
  core.addColorStop(1, 'rgba(255,200,110,0)');
  g.fillStyle = core;
  g.fillRect(-128, -128, 256, 256);
  softRays = new THREE.CanvasTexture(c);
  softRays.colorSpace = THREE.SRGBColorSpace;
  return softRays;
}
function addAura(g: THREE.Group, model: THREE.Object3D, id: DeityId) {
  const { H, cx, top, back } = headOf(g, model, id);
  const bbox = new THREE.Box3().setFromObject(model).applyMatrix4(g.matrixWorld.clone().invert());
  auraMats ??= {
    aura: new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffcf80, transparent: true, opacity: 0.1, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
    rays: new THREE.MeshBasicMaterial({ map: softRayTexture(), transparent: true, opacity: 0.12, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    motes: (() => {
      const m = new THREE.PointsMaterial({ map: glowTexture(), color: 0xffd27a, size: 0.12, sizeAttenuation: true, transparent: true, opacity: 0.3, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
      // each mote rises round the figure on its own slow spiral, fading in at the foot and out at the top
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = AURA.time;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute vec4 seed;\nattribute float height;\nvarying float vFade;')
          .replace('#include <begin_vertex>', `float u = fract(seed.z + uTime * seed.w / height * 1.2), ang = seed.x + uTime * 0.15;
	vec3 transformed = vec3(position.x + cos(ang) * seed.y * height * 0.55 * (1.0 - 0.3 * u), position.y + u * height * 1.1, position.z + sin(ang) * seed.y * height * 0.4);
	vFade = sin(u * 3.14159);`);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vFade;')
          .replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.a *= vFade;');
      };
      m.customProgramCacheKey = () => 'deityMotes';
      return m;
    })(),
  };
  const glow = new THREE.Group();
  // (no aura or rays behind the figure any more: hung on the wall behind it, they lit its back and the wall, and with
  // the hall's glow they showed as bright slashes across the wall. The figure glows itself now: statueLight.ts)
  void top, void back;
  // 光塵: golden motes drifting up round the figure (moved by the GPU)
  const N = 96, geo = new THREE.BufferGeometry(), seeds = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) seeds.set([Math.random() * 6.28, 0.25 + Math.random() * 0.45, Math.random(), 0.04 + Math.random() * 0.05], i * 4);
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3).map((_, k) => (k % 3 === 0 ? cx : k % 3 === 1 ? bbox.min.y : (bbox.min.z + bbox.max.z) / 2)), 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  geo.setAttribute('height', new THREE.BufferAttribute(new Float32Array(N).fill(H), 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, bbox.min.y + H * 0.55, (bbox.min.z + bbox.max.z) / 2), H * 0.9);
  const motes = new THREE.Points(geo, auraMats.motes);
  motes.onBeforeRender = auraTick;
  motes.userData.indoor = true; // (in a hall: drawn with its inside, not from across the valley)
  glow.add(motes);
  g.add(glow);
  toHallLayer(glow);
}

/**
 * A halo (its own model, a disc facing +Z) hung behind the statue's head: the head found as the highest point near the
 * statue's centre line (so a staff held out to one side doesn't count), the halo centred near the top of the head and
 * almost half the statue's height across. Or, for a deity in HALO_BODY, an aureole behind the whole figure (光背: 不動明王's
 * flames), standing on the statue's base just behind it, that much taller than the statue.
 */
/** Small per-statue shifts to a halo (m, in the statue's own frame: +x is its left, +y up, +z toward you). */
const HALO_NUDGE: Partial<Record<DeityId, [number, number, number]>> = { ksitigarbha: [0.076, 0.076, 0] }; // (3 inches to his left, 3 up)
/** Halos behind the whole figure: how tall (× the statue's height: the flames rise over his head), and how far up the statue
 * they start (× its height: at his feet, on the top of his rock). */
const HALO_BODY: Partial<Record<DeityId, { tall: number; from: number }>> = { acala: { tall: 1.2, from: 0.2 } };
function addHalo(g: THREE.Group, model: THREE.Object3D, haloFile: string, nudge: [number, number, number] = [0, 0, 0], body?: { tall: number; from: number }, rig?: StatueRig) {
  const { H, cx, top, back, bottom, bodyRear } = headOf(g, model, undefined, body ? body.from + 0.08 : 0);
  loader.load(
    assetUrl('models', haloFile),
    (gltf) => {
      const halo = gltf.scene, hb = new THREE.Box3().setFromObject(halo), hs = hb.getSize(new THREE.Vector3());
      const k = ((body?.tall ?? 0.44) * H) / Math.max(hs.y, 1e-3);
      halo.scale.setScalar(k);
      hb.setFromObject(halo);
      const hc = hb.getCenter(new THREE.Vector3());
      // (from his feet, just behind his back: behind his rock as well, they stood 0.27 m off him (asked closer); their foot in the rock)
      if (body) halo.position.set(cx - hc.x + nudge[0], bottom + body.from * H - hb.min.y + nudge[1], bodyRear - 0.04 - hb.max.z + nudge[2]);
      else halo.position.set(cx - hc.x + nudge[0], top - 0.02 * H - hc.y + nudge[1], back - 0.02 * H - hb.max.z + nudge[2]);
      halo.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
      g.add(halo);
      if (toHallLayer(halo)) rig?.light(halo); // (the figure's shadow falls on it)
    },
    undefined,
    (err) => console.warn(`[statue] could not load ${haloFile}`, err),
  );
}

/** Where a feet decoration goes instead: this far from the statue's middle (m: x across, z out toward you, in the
 * statue's frame), on what its plinth stands on (the altar), facing out as made. Relative, so it moves with the hall. */
const FOOT_AT: Partial<Record<DeityId, { x: number; z: number }>> = { marici: { x: 1.9, z: 0.18 } }; // (her boar: to the right of her plinth as you face her, at world (−2.5, 116) where it was asked for, clear of the plinth since it grew to 2.5 m; it was at −1.2, 0.6)
/**
 * Something at a deity's feet, as a decoration (models/index.json "<id>.foot": Marīcī's boar), a quarter of the
 * statue's height long: lying across the front of the plinth before the statue's base (turned side-on if it was made
 * facing out), or, given `at` (FOOT_AT), there beside it on the altar (as it was made: facing out of the hall).
 */
function addAtFeet(g: THREE.Group, model: THREE.Object3D, file: string, at?: { x: number; z: number }, rig?: StatueRig) {
  const { H, cx, bottom } = headOf(g, model);
  const front = new THREE.Box3();
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert(), v = new THREE.Vector3(), toG = new THREE.Matrix4();
  model.traverse((o) => { // (the front of the statue's base: its lowest tenth)
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    toG.multiplyMatrices(inv, m.matrixWorld);
    const p = sampleOf(m.geometry).by7; // (every seventh: kept, as above)
    for (let k = 0; k < p.length; k += 3) if (v.fromArray(p, k).applyMatrix4(toG).y < bottom + 0.1 * H) front.expandByPoint(v);
  });
  loader.load(
    assetUrl('models', file),
    (gltf) => {
      const it = gltf.scene, b = new THREE.Box3().setFromObject(it), sz = b.getSize(new THREE.Vector3());
      if (!at && sz.z > sz.x) it.rotation.y = Math.PI / 2; // (made facing out: lie it across)
      b.setFromObject(it);
      b.getSize(v);
      it.scale.setScalar((0.26 * H) / Math.max(v.x, v.z, 1e-3)); // (its longest way across)
      b.setFromObject(it);
      const c = b.getCenter(new THREE.Vector3());
      if (at) it.position.set(at.x - c.x, -b.min.y, at.z - c.z); // (beside the plinth, on what it stands on)
      else it.position.set(cx - c.x, bottom - b.min.y, front.max.z + (b.max.z - b.min.z) / 2 - 0.04 - c.z);
      it.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
      g.add(it);
      if (toHallLayer(it)) rig?.light(it);
    },
    undefined,
    (err) => console.warn(`[statue] could not load ${file}`, err),
  );
}

/**
 * A model that arrives after the world was built: onto the render layer of the hall it stands in (if any), like the
 * rest of that hall's inside, so it is only drawn when you're near or in the hall (see core/interiorCull).
 */
function toHallLayer(o: THREE.Object3D) {
  o.updateWorldMatrix(true, true);
  // (inside a hall it casts no shadow either: the roof keeps the sun off it, so its shadow was drawn for nothing)
  let inside = false;
  o.traverse((c) => { const k = interiorLayer(c); if (k) (c.layers.set(k), (c.castShadow = false), (inside = true)); });
  return inside; // (true: it stands in a hall)
}
