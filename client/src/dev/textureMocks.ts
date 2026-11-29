/**
 * Dev page (npm run dev → http://localhost:5173/texture-mocks.html): photo-based material candidates next to today's
 * look, one material at a time. Paving: three 6×6 m patches; plaster: three 5×4 m wall sections between red columns.
 * Drag to look round; "paving ⇄ plaster" flies the camera; the other button switches to night.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const sky = new THREE.Color(0xc9d9e4), nightSky = new THREE.Color(0x0d1220);
scene.background = sky.clone();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.6;
const hemi = new THREE.HemisphereLight(0xdcecff, 0x55703a, 1.0);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
sun.position.set(-12, 20, 16);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 70 });
sun.shadow.bias = -0.0004;
scene.add(hemi, sun);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 80).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5f8f3e, roughness: 1 }));
ground.receiveShadow = true;
scene.add(ground);

// ---------------------------------------------------------------- textures
const loader = new THREE.TextureLoader();
const maxAniso = renderer.capabilities.getMaxAnisotropy();
function load(url: string, srgb: boolean, rx: number, ry: number) {
  const t = loader.load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = Math.min(8, maxAniso);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** Exactly core/textures.ts stoneTexture(): 4×4 slabs, brick-offset rows, mid-grey joints (seeded so it doesn't change per reload). */
function todayStone() {
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#a49e90';
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const o = y % 2 ? 32 : 0;
      const v = 150 + Math.floor(rnd() * 30);
      g.fillStyle = `rgb(${v},${v - 4},${v - 14})`;
      g.fillRect(x * 64 + o + 2, y * 64 + 2, 60, 60);
      g.fillRect(x * 64 + o - 256 + 2, y * 64 + 2, 60, 60);
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = Math.min(8, maxAniso);
  return t;
}
const BASE = '/assets/texture-mocks/';
function photoMat(dir: string, rx: number, ry: number, tint = 0xffffff) {
  return new THREE.MeshStandardMaterial({
    color: tint,
    map: load(`${BASE}${dir}/diff.jpg`, true, rx, ry),
    normalMap: load(`${BASE}${dir}/nor_gl.jpg`, false, rx, ry),
    roughnessMap: load(`${BASE}${dir}/rough.jpg`, false, rx, ry),
    roughness: 1,
  });
}

// ---------------------------------------------------------------- shared bits
const tags: { el: HTMLElement; at: THREE.Vector3; view: number }[] = [];
function addTag(view: number, x: number, y: number, z: number, name: string, note: string) {
  const el = document.createElement('div');
  el.className = 'tag';
  el.innerHTML = `${name}<small>${note}</small>`;
  document.body.append(el);
  tags.push({ el, at: new THREE.Vector3(x, y, z), view });
}
const capMat = new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 0.8 });
function person(x: number, z: number, y = 0) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 1.2, 6, 14), capMat); // ≈1.7 m
  m.position.set(x, y + 0.85, z);
  m.castShadow = true;
  scene.add(m);
}
const nightLamps: THREE.PointLight[] = [];
function lamp(x: number, y: number, z: number, intensity: number) {
  const l = new THREE.PointLight(0xffb868, 0, 16, 2);
  l.position.set(x, y, z);
  l.userData.on = intensity;
  scene.add(l);
  nightLamps.push(l);
}

// ---------------------------------------------------------------- A: paving (6×6 m patches, 7 cm proud like decor.ts)
const PZ = 4; // patch centre z
const paving: [string, string, THREE.MeshStandardMaterial][] = [
  ['today', 'stoneTexture(), tint a8a294', new THREE.MeshStandardMaterial({ map: todayStone(), color: 0xa8a294, roughness: 0.95 })],
  ['Stone Tiles', 'Poly Haven · stone_tiles · CC0', photoMat('stone_tiles', 6 / 1.5, 6 / 1.5)],
  ['Large Grey Tiles', 'Poly Haven · large_grey_tiles · CC0', photoMat('large_grey_tiles', 6 / 2, 6 / 2)],
];
(paving[0][2].map as THREE.Texture).repeat.set(2, 2);
paving.forEach(([name, note, m], i) => {
  const x = (i - 1) * 7.5;
  const slab = new THREE.Mesh(new THREE.BoxGeometry(6, 0.1, 6), m);
  slab.position.set(x, 0.02, PZ);
  slab.receiveShadow = true;
  scene.add(slab);
  person(x + 1.5, PZ - 1, 0.07);
  addTag(0, x, 0.1, PZ + 3.2, name, note);
});
lamp(-3.75, 2.2, PZ - 3.5, 22);
lamp(3.75, 2.2, PZ - 3.5, 22);

// ---------------------------------------------------------------- B: plaster walls (5 m × 4 m between red columns, stone base)
const WZ = -9;
const baseStone = new THREE.MeshStandardMaterial({ color: 0xb8b2a6, roughness: 0.9 });
const redCol = new THREE.MeshStandardMaterial({ color: 0xa3291f, roughness: 0.55 });
const plaster: [string, string, THREE.MeshStandardMaterial][] = [
  ['today', 'flat colour 0xefe6d2, roughness 0.9', new THREE.MeshStandardMaterial({ color: 0xefe6d2, roughness: 0.9 })],
  ['White Plaster 02', 'Poly Haven · white_plaster_02 · CC0', photoMat('white_plaster_02', 5 / 2, 4 / 2, 0xfff4e0)],
  ['Painted Plaster Wall', 'Poly Haven · painted_plaster_wall · CC0', photoMat('painted_plaster_wall', 5 / 2, 4 / 2, 0xfff4e0)],
];
plaster.forEach(([name, note, m], i) => {
  const x = (i - 1) * 8.5;
  const wall = new THREE.Mesh(new THREE.BoxGeometry(5, 4, 0.3), m);
  wall.position.set(x, 2, WZ);
  const base = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.7, 0.4), baseStone);
  base.position.set(x, 0.35, WZ);
  for (const o of [wall, base]) { o.castShadow = o.receiveShadow = true; scene.add(o); }
  for (const s of [-1, 1]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 4.4, 20), redCol);
    col.position.set(x + s * 2.8, 2.2, WZ + 0.1);
    col.castShadow = col.receiveShadow = true;
    scene.add(col);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 0.9), baseStone);
    plinth.position.set(x + s * 2.8, 0.15, WZ + 0.1);
    plinth.receiveShadow = true;
    scene.add(plinth);
  }
  person(x + 1.2, WZ + 2.2);
  addTag(1, x, 5.3, WZ + 0.2, name, note);
  lamp(x, 2.4, WZ + 1.6, 16);
});

// ---------------------------------------------------------------- views, day / night
const views = [
  { pos: new THREE.Vector3(0, 9, 21), target: new THREE.Vector3(0, 0, 2) },
  { pos: new THREE.Vector3(0, 3.2, 8), target: new THREE.Vector3(0, 2, WZ) },
];
let view = 0;
const setView = (v: number) => { view = v; camera.position.copy(views[v].pos); controls.target.copy(views[v].target); };
setView(0);
(document.getElementById('view') as HTMLButtonElement).onclick = () => setView(1 - view);

let night = false;
const toggle = document.getElementById('night') as HTMLButtonElement;
toggle.onclick = () => {
  night = !night;
  toggle.textContent = night ? '日 · day' : '夜 · night';
  scene.background = night ? nightSky.clone() : sky.clone();
  hemi.intensity = night ? 0.18 : 1.0;
  sun.intensity = night ? 0.3 : 2.2;
  sun.color.set(night ? 0x9fb4ff : 0xfff0d8);
  scene.environmentIntensity = night ? 0.12 : 0.6;
  for (const l of nightLamps) l.intensity = night ? (l.userData.on as number) : 0;
};

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
(window as unknown as { __setView: (v: number) => void; __night: () => void }).__setView = setView;
(window as unknown as { __night: () => void }).__night = () => toggle.click();

const v = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  controls.update();
  for (const t of tags) {
    v.copy(t.at).project(camera);
    const vis = t.view === view && v.z < 1;
    t.el.style.display = vis ? '' : 'none';
    if (vis) { t.el.style.left = `${((v.x + 1) / 2) * innerWidth}px`; t.el.style.top = `${((1 - v.y) / 2) * innerHeight}px`; }
  }
  renderer.render(scene, camera);
});
