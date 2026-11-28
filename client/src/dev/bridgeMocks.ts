/**
 * Dev page (npm run dev → http://localhost:5173/bridge-mocks.html): looks for the footbridges over the rivers, side by
 * side over one stretch of river, today's first. Drag to look round; the button switches to night.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { THEME } from '../config/theme';
import { stoneTexture } from '../core/textures';

// ---------------------------------------------------------------- scene
const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const sky = new THREE.Color(0xc9d9e4), nightSky = new THREE.Color(0x0d1220);
scene.background = sky.clone();
const hemi = new THREE.HemisphereLight(0xdcecff, 0x55703a, 1.3);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.position.set(-20, 30, 22);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(2048);
Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 20, bottom: -20, near: 1, far: 120 });
scene.add(hemi, sun);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.5, 0);
controls.enableDamping = true;

// one stretch of river along X (the bridges cross it along Z): grassy banks, stone edges, water below
const W = 9, LEN = 100; // river width, scene length
const grass = new THREE.MeshStandardMaterial({ color: 0x5f8a3e, roughness: 0.95 });
const edgeTex = stoneTexture();
edgeTex.wrapS = edgeTex.wrapT = THREE.RepeatWrapping;
edgeTex.repeat.set(40, 1);
const edge = new THREE.MeshStandardMaterial({ map: edgeTex, color: 0xa39d90, roughness: 0.95 });
for (const s of [-1, 1]) {
  const bank = new THREE.Mesh(new THREE.BoxGeometry(LEN, 1, 14).translate(0, -0.5, s * (W / 2 + 7)), grass);
  bank.receiveShadow = true;
  scene.add(bank, new THREE.Mesh(new THREE.BoxGeometry(LEN, 1.2, 0.6).translate(0, -0.5, s * (W / 2 + 0.3)), edge));
}
scene.add(new THREE.Mesh(new THREE.BoxGeometry(LEN, 0.2, W).translate(0, -1.3, 0), new THREE.MeshStandardMaterial({ color: 0x3a4a3a, roughness: 1 })));
const water = new THREE.Mesh(new THREE.PlaneGeometry(LEN, W).rotateX(-Math.PI / 2).translate(0, -0.55, 0), new THREE.MeshStandardMaterial({ color: 0x4f7f8c, roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.88 }));
scene.add(water);

const red = new THREE.MeshStandardMaterial({ color: THEME.column, roughness: 0.5 });
const gold = new THREE.MeshStandardMaterial({ color: THEME.goldLeaf, metalness: 0.75, roughness: 0.35 });
const wood = new THREE.MeshStandardMaterial({ color: 0x7a5434, roughness: 0.8 });
const stone = new THREE.MeshStandardMaterial({ map: stoneTexture(), color: 0xc2bcb0, roughness: 0.95 });
const roofMat = new THREE.MeshStandardMaterial({ color: THEME.roof, roughness: 0.75, flatShading: true, side: THREE.DoubleSide });
const SPAN = W + 3; // bridge length, bank to bank
const lamps: THREE.PointLight[] = [];
const addLantern = (g: THREE.Group, x: number, y: number, z: number) => {
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10).scale(1, 1.15, 1), new THREE.MeshStandardMaterial({ color: 0xc8231c, emissive: 0xff3a1a, emissiveIntensity: 0.3 }));
  body.position.set(x, y, z);
  const light = new THREE.PointLight(0xff8a50, 0, 7, 1.6);
  light.position.set(x, y, z);
  g.add(body, light);
  lamps.push(light);
};

/** A box from a to b (a beam, a rail or a deck plank), w wide (across) and h tall. */
function beam(g: THREE.Group, m: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, w: number, h: number) {
  const len = a.distanceTo(b), mesh = new THREE.Mesh(new THREE.BoxGeometry(len, h, w), m);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.rotation.set(0, 0, Math.atan2(b.y - a.y, b.x - a.x));
  g.add(mesh);
  return mesh;
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Built along X from -SPAN/2 to SPAN/2 (then turned to cross the river), its deck's height at x given by `rise`. */
function rails(g: THREE.Group, rise: (x: number) => number, width: number, postEvery: number, railM: THREE.Material, cap: (x: number, y: number, z: number) => void) {
  const n = Math.max(4, Math.round(SPAN / postEvery));
  for (const s of [-1, 1]) {
    const z = s * (width / 2 - 0.06);
    for (let i = 0; i <= n; i++) {
      const x = -SPAN / 2 + (i * SPAN) / n, y = rise(x);
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.95, 8).translate(x, y + 0.47, z), railM));
      cap(x, y + 0.95, z);
    }
    for (let i = 0; i < n * 3; i++) { // the top and middle rails, following the deck's curve
      const x0 = -SPAN / 2 + (i * SPAN) / (n * 3), x1 = -SPAN / 2 + ((i + 1) * SPAN) / (n * 3);
      beam(g, railM, V(x0, rise(x0) + 0.85, z), V(x1, rise(x1) + 0.85, z), 0.08, 0.08);
      beam(g, railM, V(x0, rise(x0) + 0.45, z), V(x1, rise(x1) + 0.45, z), 0.05, 0.05);
    }
  }
}
/** A deck of planks following `rise`. */
function deck(g: THREE.Group, rise: (x: number) => number, width: number, m: THREE.Material, n = 24) {
  for (let i = 0; i < n; i++) {
    const x0 = -SPAN / 2 + (i * SPAN) / n, x1 = -SPAN / 2 + ((i + 1) * SPAN) / n;
    beam(g, m, V(x0, rise(x0), 0), V(x1, rise(x1), 0), width, 0.14);
  }
}

const designs: { group: THREE.Group; name: string; note: string }[] = [];
const place = (name: string, note: string, build: (g: THREE.Group) => void) => {
  const inner = new THREE.Group();
  build(inner);
  inner.rotation.y = Math.PI / 2; // (built along X: turn to cross the river, which runs along X)
  const g = new THREE.Group();
  g.add(inner);
  g.traverse((o) => ((o as THREE.Mesh).isMesh && ((o.castShadow = true), (o.receiveShadow = true))));
  designs.push({ group: g, name, note });
};

// 1. today's: a flat timber deck, red posts and rails, gold caps, on stone abutments
place('現在 · 平板木橋', "today's flat footbridge", (g) => {
  const flat = () => 0.35;
  deck(g, flat, 2.4, wood, 1);
  rails(g, flat, 2.4, 2.6, red, (x, y, z) => g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 8).translate(x, y, z), gold)));
  for (const s of [-1, 1]) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.2, 2.2).translate(s * (SPAN / 2 - 0.3), -0.3, 0), stone));
});

// 2. 太鼓橋: a steep red-lacquered drum bridge, its rails with gold onion finials (擬宝珠)
place('太鼓橋 · 朱塗', 'red arched drum bridge', (g) => {
  const rise = (x: number) => 0.3 + 2.2 * Math.cos((x / SPAN) * Math.PI) ** 1.4;
  deck(g, rise, 2.2, new THREE.MeshStandardMaterial({ color: 0x6e3a22, roughness: 0.75 }), 30);
  for (let i = 0; i <= 8; i++) { // the arch's red beams underneath
    const x0 = -SPAN / 2 + (i * SPAN) / 9, x1 = -SPAN / 2 + ((i + 1) * SPAN) / 9;
    for (const s of [-1, 1]) beam(g, red, V(x0, rise(x0) - 0.25, s * 0.95), V(x1, rise(x1) - 0.25, s * 0.95), 0.2, 0.3);
  }
  rails(g, rise, 2.2, 1.8, red, (x, y, z) => {
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10).scale(1, 0.9, 1).translate(x, y + 0.08, z), gold));
    g.add(new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 10).translate(x, y + 0.22, z), gold));
  });
  for (const s of [-1, 1]) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.2, 2.4).translate(s * (SPAN / 2 - 0.4), -0.3, 0), stone));
  addLantern(g, 0, rise(0) + 1.5, 1.2);
});

// 3. 石拱橋: a single stone arch, a gentle hump, a stone balustrade with lotus-topped posts
place('石拱橋 · 蓮柱', 'stone arch, lotus balusters', (g) => {
  const rise = (x: number) => 0.3 + 1.1 * Math.cos((x / SPAN) * Math.PI);
  const shape = new THREE.Shape();
  shape.moveTo(-SPAN / 2, -1.2);
  for (let i = 0; i <= 24; i++) { const x = -SPAN / 2 + (i * SPAN) / 24; shape.lineTo(x, rise(x) - 0.1); }
  shape.lineTo(SPAN / 2, -1.2);
  shape.lineTo(W / 2, -1.2);
  shape.absarc(0, -1.2, W / 2, 0, Math.PI, false); // (the arch, its foot at the water)
  shape.lineTo(-SPAN / 2, -1.2);
  const body = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 2.6, bevelEnabled: false, curveSegments: 24 }).translate(0, 0, -1.3), stone);
  g.add(body);
  deck(g, rise, 2.4, new THREE.MeshStandardMaterial({ map: stoneTexture(), color: 0xb7b0a2, roughness: 0.95 }), 24);
  rails(g, rise, 2.5, 1.7, stone, (x, y, z) => {
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8).scale(1, 1.3, 1).translate(x, y + 0.08, z), stone));
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; g.add(new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4).scale(0.6, 1.4, 0.4).translate(x + Math.cos(a) * 0.09, y + 0.02, z + Math.sin(a) * 0.09), stone)); }
  });
  addLantern(g, -SPAN / 2 + 0.8, 1.6, 1.4);
  addLantern(g, SPAN / 2 - 0.8, 1.6, -1.4);
});

// 4. 廊橋: a flat deck on stone piers under a long roof, red pillars, benches along the sides
place('廊橋 · 有頂', 'covered bridge', (g) => {
  const flat = () => 0.5;
  deck(g, flat, 2.8, wood, 1);
  for (const x of [-SPAN / 4, 0, SPAN / 4]) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.6, 2.4).translate(x, -0.75, 0), stone));
  const n = 6;
  for (let i = 0; i <= n; i++) for (const s of [-1, 1]) {
    const x = -SPAN / 2 + 0.3 + (i * (SPAN - 0.6)) / n;
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 2.4, 10).translate(x, 0.5 + 1.2, s * 1.3), red));
  }
  for (const s of [-1, 1]) {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(SPAN, 0.16, 0.16).translate(0, 2.95, s * 1.3), red));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(SPAN - 0.6, 0.06, 0.4).translate(0, 0.95, s * 1.05), wood)); // (benches)
    g.add(new THREE.Mesh(new THREE.BoxGeometry(SPAN - 0.6, 0.06, 0.06).translate(0, 1.35, s * 1.32), red));
  }
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, SPAN + 1.2, 4, 1, false).rotateZ(Math.PI / 2).rotateX(Math.PI / 4).scale(1, 0.55, 1.45).translate(0, 3.55, 0), roofMat);
  g.add(roof);
  for (const x of [-SPAN / 4, SPAN / 4]) addLantern(g, x, 2.5, 0);
});

// 5. 九曲橋: a low zigzag of stone slabs, close over the water, with a low stone kerb
place('九曲橋 · 石板', 'zigzag stone bridge', (g) => {
  const pts = [V(-SPAN / 2, 0, 0), V(-SPAN / 4, 0, 1.4), V(0, 0, -1.4), V(SPAN / 4, 0, 1.4), V(SPAN / 2, 0, 0)];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z), ang = Math.atan2(b.z - a.z, b.x - a.x);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(len + 0.5, 0.18, 1.8), new THREE.MeshStandardMaterial({ map: stoneTexture(), color: 0xc9c2b4, roughness: 0.95 }));
    slab.position.set((a.x + b.x) / 2, 0.05, (a.z + b.z) / 2);
    slab.rotation.y = -ang;
    g.add(slab);
    for (const s of [-1, 1]) {
      const kerb = new THREE.Mesh(new THREE.BoxGeometry(len + 0.3, 0.28, 0.14), stone);
      kerb.position.set((a.x + b.x) / 2 - Math.sin(ang) * s * 0.85, 0.28, (a.z + b.z) / 2 + Math.cos(ang) * s * 0.85);
      kerb.rotation.y = -ang;
      g.add(kerb);
    }
    const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 1.2, 10).translate(b.x, -0.6, b.z), stone);
    if (i < pts.length - 2) g.add(pier);
  }
  addLantern(g, 0, 1.0, -1.4);
});

// along the river, each over its own stretch, with a name tag
const tags: HTMLElement[] = [];
designs.forEach((d, i) => {
  d.group.position.set((i - (designs.length - 1) / 2) * 17, 0, 0);
  scene.add(d.group);
  const tag = document.createElement('div');
  tag.className = 'tag';
  tag.innerHTML = `${i + 1}. ${d.name}<small>${d.note}</small>`;
  document.body.append(tag);
  tags.push(tag);
});
camera.position.set(0, 22, 46);

// day / night
let night = false;
const toggle = document.getElementById('night') as HTMLButtonElement;
toggle.onclick = () => {
  night = !night;
  toggle.textContent = night ? '日 · day' : '夜 · night';
  scene.background = night ? nightSky.clone() : sky.clone();
  hemi.intensity = night ? 0.18 : 1.3;
  sun.intensity = night ? 0.25 : 2.6;
  sun.color.set(night ? 0x9fb4ff : 0xfff0d8);
  for (const l of lamps) l.intensity = night ? 6 : 0;
};

const v = new THREE.Vector3();
const resize = () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
  designs.forEach((d, i) => {
    v.set(d.group.position.x, -0.5, W / 2 + 2.5).project(camera);
    tags[i].style.left = `${((v.x + 1) / 2) * innerWidth}px`;
    tags[i].style.top = `${((1 - v.y) / 2) * innerHeight}px`;
    tags[i].style.display = v.z < 1 ? '' : 'none';
  });
});
