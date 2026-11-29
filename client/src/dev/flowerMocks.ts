/**
 * Dev page (npm run dev → http://localhost:5173/flower-mocks.html): the flower-bed library (world/flowerBeds). Top: a
 * bed of each kind, the low ones in front, the tall behind, seen from walking height; bottom: a mixed border planted in
 * drifts. "orbit view" for a free camera. Stats: plants, triangles, draws, and triangles a plant per kind.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { WorldContext } from '../core/context';
import { buildFlowerBeds, flowerTriangles, type FlowerBed, type FlowerKind } from '../world/flowerBeds';

const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbcd6ea);
scene.fog = new THREE.FogExp2(0xbcd6ea, 0.0019);
scene.add(new THREE.HemisphereLight(0xdcecff, 0x55703a, 1.1));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.8);
sun.position.set(-14, 22, 12);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(2048);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 80 });
sun.shadow.bias = -0.0004;
scene.add(sun);

// lawn, soil, stone kerbs
const lawn = new THREE.Mesh(new THREE.PlaneGeometry(120, 120).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6f9a45, roughness: 1 }));
lawn.receiveShadow = true;
scene.add(lawn);
const soilMat = new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }), kerbMat = new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 0.9 });
function bedGround(b: FlowerBed) {
  const g = new THREE.Group();
  const soil = new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.d).rotateX(-Math.PI / 2), soilMat);
  soil.position.y = 0.006;
  soil.receiveShadow = true;
  g.add(soil);
  for (const [w, d, x, z] of [[b.w + 0.24, 0.12, 0, b.d / 2 + 0.06], [b.w + 0.24, 0.12, 0, -b.d / 2 - 0.06], [0.12, b.d, b.w / 2 + 0.06, 0], [0.12, b.d, -b.w / 2 - 0.06, 0]]) {
    const k = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), kerbMat);
    k.position.set(x, 0.06, z);
    k.castShadow = k.receiveShadow = true;
    g.add(k);
  }
  g.position.set(b.x, 0, b.z);
  g.rotation.y = b.yaw ?? 0;
  scene.add(g);
}

// a bed of each kind (low in front, tall behind), and a mixed border further on
const FRONT: FlowerKind[] = ['marigold', 'lotusLily', 'lavender', 'azalea', 'chrysanthemum'];
const BACK: FlowerKind[] = ['iris', 'peony', 'cosmos', 'hydrangea', 'camellia'];
const beds: FlowerBed[] = [];
FRONT.forEach((k, i) => beds.push({ x: (i - 2) * 3.2, z: 0, w: 2.4, d: 2.2, kinds: [k] }));
BACK.forEach((k, i) => beds.push({ x: (i - 2) * 3.2, z: -3.4, w: 2.4, d: 2.6, kinds: [k] }));
const MIXED: FlowerBed = { x: 0, z: 14, w: 15, d: 3.4, yaw: 0, kinds: ['camellia', 'hydrangea', 'peony', 'iris', 'cosmos', 'lavender', 'chrysanthemum', 'azalea', 'marigold'] };
beds.push(MIXED, { x: 0, z: 17.3, w: 15, d: 1.0, kinds: ['lotusLily', 'marigold'] });
beds.forEach(bedGround);

const updaters: WorldContext['updaters'] = [];
const ctx = { scene, ground: { heightAt: () => 0 }, updaters, detailMeshes: [] } as unknown as WorldContext;
const garden = buildFlowerBeds(ctx, beds);
const st = garden.userData.stats as { plants: number; triangles: number; draws: number };
const per = [...FRONT, ...BACK].map((k) => `${k} ${flowerTriangles(k)}`).join(', ');
console.info(`[flowers] ${st.plants} plants, ${st.triangles} triangles, ${st.draws} draws, on ${beds.reduce((s, b) => s + b.w * b.d, 0).toFixed(0)} m²; triangles a plant: ${per}`);
(document.getElementById('stats') as HTMLElement).textContent = `${st.plants} plants · ${(st.triangles / 1000).toFixed(0)}k tris · ${st.draws} draws`;

// cameras: walking height, top strip on the single beds, bottom strip on the border
const topCam = new THREE.PerspectiveCamera(36, 1, 0.1, 300), lowCam = new THREE.PerspectiveCamera(30, 1, 0.1, 300);
topCam.position.set(0, 1.75, 6.4);
topCam.lookAt(0, 0.25, -1.4);
lowCam.position.set(-3, 1.65, 22.6);
lowCam.lookAt(1, 0.3, 14.5);
const orbit = new THREE.PerspectiveCamera(45, 1, 0.1, 300);
orbit.position.set(0, 7, 14);
const controls = new OrbitControls(orbit, canvas);
controls.target.set(0, 0.4, 5);
controls.enableDamping = true;
let split = true;
const viewBtn = document.getElementById('view') as HTMLButtonElement;
viewBtn.onclick = () => {
  split = !split;
  viewBtn.textContent = split ? 'orbit view ▸' : 'walking views ▸';
};

const tags = [...FRONT, ...BACK].map((k, i) => {
  const el = document.createElement('div');
  el.className = 'tag';
  el.innerHTML = `${k}<small>${flowerTriangles(k)} tris</small>`;
  document.body.appendChild(el);
  return { el, at: new THREE.Vector3(beds[i].x, i < 5 ? 1.0 : 1.55, beds[i].z) };
});

const clock = new THREE.Clock();
let frames = 0;
function frame() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  const t = clock.getElapsedTime();
  updaters.forEach((u) => u(0.016, t));
  renderer.setScissorTest(split);
  if (split) {
    const hh = Math.floor(h * 0.56), lh = h - hh;
    for (const [cam, y, ch] of [[topCam, lh, hh], [lowCam, 0, lh]] as [THREE.PerspectiveCamera, number, number][]) {
      cam.aspect = w / ch;
      cam.updateProjectionMatrix();
      renderer.setViewport(0, y, w, ch);
      renderer.setScissor(0, y, w, ch);
      renderer.render(scene, cam);
    }
    const p = new THREE.Vector3();
    for (const tg of tags) {
      p.copy(tg.at).project(topCam);
      tg.el.style.display = '';
      tg.el.style.left = `${((p.x + 1) / 2) * w}px`;
      tg.el.style.top = `${((1 - p.y) / 2) * hh}px`;
    }
  } else {
    controls.update();
    orbit.aspect = w / h;
    orbit.updateProjectionMatrix();
    renderer.setViewport(0, 0, w, h);
    renderer.render(scene, orbit);
    for (const tg of tags) tg.el.style.display = 'none';
  }
  if (++frames === 3) (window as unknown as { __ready: boolean }).__ready = true;
  requestAnimationFrame(frame);
}
frame();
