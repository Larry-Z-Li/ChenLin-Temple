/**
 * Dev page (http://localhost:5173/bridge-mocks-2.html): a second round of footbridge looks over one stretch of river,
 * today's first, then a moon bridge, a red timber arch and a pavilion bridge. Drag to look round; the button switches to night.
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
const SPAN = W + 3; // bridge length, bank to bank
const lamps: THREE.PointLight[] = [];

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

// glowing lanterns (night only): a lit paper body, an additive halo sprite and a small light, like the game's halos
const haloTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d') as CanvasRenderingContext2D;
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,230,170,1)');
  gr.addColorStop(0.25, 'rgba(255,170,80,0.55)');
  gr.addColorStop(1, 'rgba(255,120,40,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const glows: { mat: THREE.MeshStandardMaterial; halo: THREE.Sprite; light: THREE.PointLight }[] = [];
const stoneRed = 0x9e2a1e, stoneGold = 0xf2c75a;
const redM = new THREE.MeshStandardMaterial({ color: stoneRed, roughness: 0.45 });
const goldM = new THREE.MeshStandardMaterial({ color: stoneGold, metalness: 0.7, roughness: 0.35 });
const paleStone = new THREE.MeshStandardMaterial({ map: stoneTexture(), color: 0xb9b2a5, roughness: 0.95 });
const whiteStone = new THREE.MeshStandardMaterial({ map: stoneTexture(), color: 0xe9e5dc, roughness: 0.9 });
const tileM = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.7, flatShading: true, side: THREE.DoubleSide });
const box = (g: THREE.Group, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
};
/** A post with a gold cap and a glowing lantern on top, its base at (x, y0, z). */
function lanternPost(g: THREE.Group, x: number, y0: number, z: number) {
  box(g, redM, 0.14, 1.5, 0.14, x, y0 + 0.75, z);
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 8).translate(x, y0 + 1.53, z), goldM));
  const mat = new THREE.MeshStandardMaterial({ color: 0xd8321c, emissive: 0xff6a20, emissiveIntensity: 0.15, roughness: 0.6 });
  const ly = y0 + 1.82;
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.36, 10, 1).translate(x, ly, z), mat));
  g.add(new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.14, 10).translate(x, ly + 0.25, z), goldM));
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.05, 10).translate(x, ly - 0.2, z), goldM));
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: 0xffb060, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
  halo.position.set(x, ly, z);
  halo.scale.setScalar(2);
  const light = new THREE.PointLight(0xff8a50, 0, 8, 1.6);
  light.position.set(x, ly, z);
  g.add(halo, light);
  glows.push({ mat, halo, light });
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

// 2. 月橋: a high, round white-stone arch (a near-semicircle, so with its reflection it reads as a full moon), steps up and down
place('月橋 · 白石', 'moon bridge, white stone', (g) => {
  const R = 3.9, CY = -0.55, H = 4.1, hw = 1.2;
  const h = (x: number) => 0.1 + (H - 0.1) * Math.cos(((Math.PI / 2) * x) / (SPAN / 2)) ** 1.3;
  const shape = new THREE.Shape();
  shape.moveTo(-SPAN / 2, -1.2);
  for (let i = 0; i <= 48; i++) { const x = -SPAN / 2 + (i * SPAN) / 48; shape.lineTo(x, h(x) - 0.3); }
  shape.lineTo(SPAN / 2, -1.2);
  shape.lineTo(R, -1.2);
  shape.lineTo(R, CY);
  shape.absarc(0, CY, R, 0, Math.PI, false); // (the round opening, its feet at the water)
  shape.lineTo(-R, -1.2);
  g.add(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 2.5, bevelEnabled: false, curveSegments: 48 }).translate(0, 0, -1.25), whiteStone));
  const n = 36, dx = SPAN / n; // the steps: one tread to each slice
  for (let i = 0; i < n; i++) {
    const xm = -SPAN / 2 + (i + 0.5) * dx;
    box(g, whiteStone, dx + 0.01, 0.4, 2 * hw, xm, h(xm) - 0.2, 0);
  }
  const P = 13;
  for (const s of [-1, 1]) {
    const z = s * (hw + 0.05);
    for (let i = 0; i <= P - 1; i++) { // the posts: square, a little ball on a plinth cap
      const x = -SPAN / 2 + (i * SPAN) / (P - 1), y = h(x);
      box(g, whiteStone, 0.2, 1.0, 0.2, x, y + 0.45, z);
      box(g, whiteStone, 0.26, 0.06, 0.26, x, y + 0.97, z);
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8).translate(x, y + 1.08, z), whiteStone));
    }
    for (let i = 0; i < P - 1; i++) { // the balustrade panels and the top rail between them
      const x0 = -SPAN / 2 + (i * SPAN) / (P - 1), x1 = -SPAN / 2 + ((i + 1) * SPAN) / (P - 1);
      beam(g, whiteStone, V(x0, h(x0) + 0.4, z), V(x1, h(x1) + 0.4, z), 0.1, 0.5);
      beam(g, whiteStone, V(x0, h(x0) + 0.76, z), V(x1, h(x1) + 0.76, z), 0.16, 0.1);
    }
  }
});

// 3. 朱欄木拱橋: a gentle timber arch with red-lacquered rails, gold post caps and a lantern on a post at each end
place('朱欄木拱橋 · 紅', 'red timber arch, lanterns', (g) => {
  const rise = (x: number) => 0.35 + 1.1 * Math.cos((x / SPAN) * Math.PI);
  deck(g, rise, 2.2, new THREE.MeshStandardMaterial({ color: 0x7a5434, roughness: 0.8 }), 30);
  for (let i = 0; i < 12; i++) { // the curved timber ribs under the deck
    const x0 = -SPAN / 2 + (i * SPAN) / 12, x1 = -SPAN / 2 + ((i + 1) * SPAN) / 12;
    for (const s of [-1, 1]) beam(g, redM, V(x0, rise(x0) - 0.3, s * 0.9), V(x1, rise(x1) - 0.3, s * 0.9), 0.22, 0.34);
  }
  for (let i = 0; i <= 6; i++) for (const s of [-1, 1]) { // struts between the ribs and the deck
    const x = -SPAN / 2 + (i * SPAN) / 6;
    box(g, redM, 0.1, 0.3, 0.1, x, rise(x) - 0.08, s * 0.9);
  }
  rails(g, rise, 2.2, 1.8, redM, (x, y, z) => {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 10).translate(x, y + 0.02, z), goldM));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8).translate(x, y + 0.09, z), goldM));
  });
  for (const s of [-1, 1]) {
    box(g, paleStone, 0.8, 1.2, 2.4, s * (SPAN / 2 - 0.4), -0.3, 0);
    lanternPost(g, s * (SPAN / 2 - 0.45), rise(s * (SPAN / 2 - 0.45)), s * 1.3);
    lanternPost(g, s * (SPAN / 2 - 0.45), rise(s * (SPAN / 2 - 0.45)), -s * 1.3);
  }
});

// 4. 亭橋: a flat stone bridge on piers with a small open pavilion at its middle (four red columns, a curved hip roof)
place('亭橋 · 中亭', 'pavilion bridge', (g) => {
  const D = 0.5;
  box(g, paleStone, SPAN, 0.3, 2.4, 0, D - 0.15, 0);
  for (const x of [-SPAN / 2 + 0.5, -SPAN / 4 - 0.2, SPAN / 4 + 0.2, SPAN / 2 - 0.5]) box(g, paleStone, 0.9, 1.5, 2.0, x, -0.5, 0);
  for (const sx of [-1, 1]) for (const z of [-1.12, 1.12]) { // the low parapets, kerb and posts, either side of the pavilion
    box(g, paleStone, SPAN / 2 - 1.8, 0.3, 0.14, sx * (SPAN / 4 + 0.9), D + 0.15, z);
    for (let k = 0; k < 4; k++) {
      const x = sx * (1.9 + k * 1.3);
      box(g, paleStone, 0.2, 0.5, 0.2, x, D + 0.25, z);
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6).translate(x, D + 0.55, z), paleStone));
    }
  }
  box(g, paleStone, 3.4, 0.16, 2.9, 0, D + 0.08, 0); // the pavilion's floor
  const fy = D + 0.16, colH = 2.5;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(g, paleStone, 0.3, 0.14, 0.3, sx * 1.35, fy + 0.07, sz * 1.3);
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, colH, 12).translate(sx * 1.35, fy + 0.14 + colH / 2, sz * 1.3), redM));
  }
  const top = fy + 0.14 + colH;
  for (const sz of [-1, 1]) {
    box(g, redM, 3.0, 0.2, 0.18, 0, top + 0.1, sz * 1.3); // the beams along the bridge
    box(g, redM, 2.7, 0.07, 0.07, 0, fy + 0.95, sz * 1.3); // the seat rails between the columns
    box(g, redM, 2.7, 0.07, 0.07, 0, fy + 0.5, sz * 1.3);
    box(g, redM, 2.7, 0.06, 0.4, 0, fy + 0.4, sz * 1.15);
    box(g, goldM, 2.7, 0.05, 0.1, 0, top - 0.12, sz * 1.3);
  }
  for (const sx of [-1, 1]) box(g, redM, 0.18, 0.2, 2.8, sx * 1.35, top + 0.1, 0); // the beams across
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, goldM, 0.3, 0.12, 0.3, sx * 1.35, top + 0.26, sz * 1.3); // (cap blocks)
  // the hip roof: dark tiles, a concave slope and the four corners flung up
  const ax = 2.8, az = 2.6, Hr = 1.15, lift = 0.45, r0 = 0.12, m = 22;
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= m; i++) for (let j = 0; j <= m; j++) {
    const x = -ax + (2 * ax * i) / m, z = -az + (2 * az * j) / m;
    const tx = Math.abs(x) / ax, tz = Math.abs(z) / az;
    const tt = Math.min(1, Math.max(0, (Math.max(tx, tz) - r0) / (1 - r0)));
    pos.push(x, Hr * (1 - tt) ** 1.8 + lift * (tx * tz) ** 3, z);
  }
  for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) {
    const a = i * (m + 1) + j, b = a + 1, c = a + m + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  rg.setIndex(idx);
  const roofGeo = rg.toNonIndexed();
  roofGeo.computeVertexNormals();
  const roofY = top + 0.2;
  const roof = new THREE.Mesh(roofGeo, tileM);
  roof.position.y = roofY;
  g.add(roof);
  box(g, tileM, 0.7, 0.14, 0.5, 0, roofY + Hr + 0.05, 0); // the ridge
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8).translate(0, roofY + Hr + 0.24, 0), goldM));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 8).translate(sx * (ax - 0.06), roofY + lift + 0.12, sz * (az - 0.06)), goldM));
});

// along the river, each over its own stretch, with a name tag
const tags: HTMLElement[] = [];
designs.forEach((d, i) => {
  d.group.position.set((i - (designs.length - 1) / 2) * 14, 0, 0);
  scene.add(d.group);
  const tag = document.createElement('div');
  tag.className = 'tag';
  tag.innerHTML = `${i + 1}. ${d.name}<small>${d.note}</small>`;
  document.body.append(tag);
  tags.push(tag);
});
camera.position.set(0, 17, 45);
controls.target.set(0, 1.5, 0);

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
  for (const o of glows) { o.mat.emissiveIntensity = night ? 2.2 : 0.15; o.halo.material.opacity = night ? 0.95 : 0; o.light.intensity = night ? 5 : 0; }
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
