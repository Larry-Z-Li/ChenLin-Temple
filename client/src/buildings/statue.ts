import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { queueLoad } from '../core/loadQueue';
import { DEITIES, type DeityId } from '../config/deities';
import { THEME } from '../config/theme';
import { assetUrl, ownServerUrl } from '../content/manifest';
import { box, mat } from './materials';
import { interiorLayer } from '../core/interiorCull';
import { glowTexture } from '../core/textures';
import { nightGlow } from '../world/nightGlow';

const gltf = new GLTFLoader();
/** Each model file fetched once however many statues show it (the four Buddhas on the stupa are in their halls too). */
const fetched = new Map<string, Promise<GLTF>>();
/**
 * Load a model in its turn (after what you see first; two at a time: see loadQueue). Each caller gets its own copy of the
 * scene (sharing the geometry and materials), the fetched one kept as it came.
 */
const loader = {
  load(url: string, onLoad: (g: GLTF) => void, _p?: unknown, onError?: (e: unknown) => void) {
    let p = fetched.get(url);
    if (!p) fetched.set(url, (p = new Promise<GLTF>((resolve, reject) => queueLoad(() => new Promise<void>((done) => {
      const fail = (e: unknown) => (reject(e), done());
      gltf.load(url, (g) => (resolve(g), done()), undefined, (e) => { // (from the CDN and it failed: our own server)
        const own = ownServerUrl(url);
        if (own) gltf.load(own, (g) => (resolve(g), done()), undefined, fail);
        else fail(e);
      });
    })))));
    p.then((g) => onLoad({ ...g, scene: g.scene.clone(true) }), (e) => onError?.(e));
  },
};

/**
 * An altar position for one deity. No figure is drawn in code: until a model is provided
 * in /assets/models/index.json this is a plain plinth (the name plate on the altar identifies it).
 * glTF models face +Z by convention, which is south here, so no rotation is needed.
 */
export function buildStatueSlot(id: DeityId, x: number, y: number, z: number, modelFile?: string, sizeK = 1, haloFile?: string) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.name = `statue-${id}`;

  const plinth = new THREE.Group();
  plinth.add(box(1.7, 0.35, 1.5, mat(THEME.altar, { roughness: 0.6 })));
  plinth.add(box(1.5, 0.08, 1.3, mat(THEME.altarTrim, { metalness: 0.7, roughness: 0.35 }), 0, 0.35));
  g.add(plinth);

  if (modelFile) {
    // A light copy (…lod.glb: ~25 000 triangles, small textures) for anything but close up, the full model within LOD_NEAR
    // metres; the light one is fetched first (all the statues' before any full one), so statues appear sooner
    const lod = new THREE.LOD();
    g.add(lod);
    let first = true;
    const arrived = (model: THREE.Object3D, near: boolean) => {
      // fit to target height, centre on the plinth, rest the base on its top
      const bbox = new THREE.Box3().setFromObject(model);
      const size = bbox.getSize(new THREE.Vector3());
      model.scale.setScalar((DEITIES[id].height * sizeK) / Math.max(size.y, 1e-3));
      bbox.setFromObject(model);
      const c = bbox.getCenter(new THREE.Vector3());
      model.position.set(-c.x, 0.43 - bbox.min.y, -c.z);
      model.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; // (both copies: past LOD_NEAR the light one casts it, at a fraction of the cost)
      });
      lod.addLevel(model, near ? 0 : LOD_NEAR);
      toHallLayer(model);
      if (!first) return;
      first = false;
      addHeadGlow(g, model);
      if (haloFile) addHalo(g, model, haloFile, HALO_NUDGE[id]);
    };
    loader.load(assetUrl('models', modelFile.replace(/\.glb$/, '.lod.glb')), (gltf) => arrived(gltf.scene, false), undefined, () => {}); // (none for this one: the full model alone)
    setTimeout(() => loader.load(assetUrl('models', modelFile), (gltf) => arrived(gltf.scene, true), undefined, (err) => console.warn(`[statue] could not load ${modelFile}`, err)), 0);
  }
  return g;
}

/** Within this many metres a statue is its full model; further off, its light copy. */
const LOD_NEAR = 12;

/** A soft gold glow at a statue's head (brighter after dark): a glow only, it lights nothing. */
/**
 * Where a statue's head is, in its own frame (`g`'s): the highest point near its centre line (so a staff or a raised
 * hand held out to one side doesn't count, nor the lotus seat's width), and the head's middle front to back.
 */
function headOf(g: THREE.Group, model: THREE.Object3D) {
  g.updateMatrixWorld(true);
  const toG = new THREE.Matrix4(), inv = g.matrixWorld.clone().invert(), v = new THREE.Vector3(), pts: THREE.Vector3[] = [];
  const box = new THREE.Box3();
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    toG.multiplyMatrices(inv, m.matrixWorld);
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 3) { v.fromBufferAttribute(p, i).applyMatrix4(toG); box.expandByPoint(v); pts.push(v.clone()); }
  });
  const H = box.max.y - box.min.y, cx = (box.min.x + box.max.x) / 2;
  let top = -Infinity;
  for (const q of pts) if (Math.abs(q.x - cx) < 0.06 * H && q.y > top) top = q.y;
  let back = Infinity, front = -Infinity;
  for (const q of pts) if (Math.abs(q.x - cx) < 0.08 * H && q.y > top - 0.16 * H) (back = Math.min(back, q.z)), (front = Math.max(front, q.z));
  return { H, cx, top, back, z: (back + front) / 2 };
}

/**
 * A soft gold glow round a statue's head, breathing slowly (brighter after dark): a glow only, it lights nothing. It
 * sits just behind the head as you see it, from whichever side, so the head hides its middle and it shines out round
 * the head (in the head's middle, the head hid the bright part and only a faint rim showed).
 */
function addHeadGlow(g: THREE.Group, model: THREE.Object3D) {
  const { H, cx, top, z } = headOf(g, model);
  const head = new THREE.Vector3(cx, top - 0.09 * H, z), behind = 0.08 * H, size = H * 0.95;
  let base = 0.18;
  const mat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd98a, transparent: true, opacity: base, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
  nightGlow.track((n) => (base = 0.18 + 0.22 * n));
  const glow = new THREE.Sprite(mat), phase = Math.random() * Math.PI * 2, w = new THREE.Vector3(), toEye = new THREE.Vector3();
  glow.position.copy(head);
  glow.scale.setScalar(size);
  glow.onBeforeRender = (_r, _s, camera) => {
    w.copy(head);
    g.localToWorld(w);
    toEye.setFromMatrixPosition(camera.matrixWorld).sub(w).normalize();
    glow.position.copy(g.worldToLocal(w.addScaledVector(toEye, -behind)));
    const breath = Math.sin((performance.now() / 1000) * 1.25 + phase); // (about every 5 s)
    mat.opacity = base * (0.72 + 0.28 * breath);
    glow.scale.setScalar(size * (1 + 0.07 * breath));
    glow.updateMatrixWorld();
  };
  g.add(glow);
}

/**
 * A halo (its own model, a disc facing +Z) hung behind the statue's head: the head found as the highest point near the
 * statue's centre line (so a staff held out to one side doesn't count), the halo centred near the top of the head and
 * almost half the statue's height across.
 */
/** Small per-statue shifts to a halo (m, in the statue's own frame: +x is its left, +y up, +z toward you). */
const HALO_NUDGE: Partial<Record<DeityId, [number, number, number]>> = { ksitigarbha: [0.076, 0.076, 0] }; // (3 inches to his left, 3 up)
function addHalo(g: THREE.Group, model: THREE.Object3D, haloFile: string, nudge: [number, number, number] = [0, 0, 0]) {
  const { H, cx, top, back } = headOf(g, model);
  loader.load(
    assetUrl('models', haloFile),
    (gltf) => {
      const halo = gltf.scene, hb = new THREE.Box3().setFromObject(halo), hs = hb.getSize(new THREE.Vector3());
      const k = (0.44 * H) / Math.max(hs.y, 1e-3);
      halo.scale.setScalar(k);
      hb.setFromObject(halo);
      const hc = hb.getCenter(new THREE.Vector3());
      halo.position.set(cx - hc.x + nudge[0], top - 0.02 * H - hc.y + nudge[1], back - 0.02 * H - hb.max.z + nudge[2]);
      halo.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
      g.add(halo);
      toHallLayer(halo);
    },
    undefined,
    (err) => console.warn(`[statue] could not load ${haloFile}`, err),
  );
}

/**
 * A model that arrives after the world was built: onto the render layer of the hall it stands in (if any), like the
 * rest of that hall's inside, so it is only drawn when you're near or in the hall (see core/interiorCull).
 */
function toHallLayer(o: THREE.Object3D) {
  o.updateWorldMatrix(true, true);
  o.traverse((c) => { const k = interiorLayer(c); if (k) c.layers.set(k); });
}
