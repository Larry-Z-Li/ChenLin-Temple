/**
 * Dev page (npm run dev → http://localhost:5173/texture-mocks.html): photo-based material candidates next to today's
 * look, one material at a time. Paving: three 6×6 m patches; plaster: three 5×4 m wall sections between red columns;
 * wood: post-and-beam frames; platform: stone block with steps; roof: curved tile slopes; floor: hall floor patches; wheel floor: great-wheel plinth top. Drag to look round; "next view" cycles the camera; the other button switches to night.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { roofTexture } from '../buildings/japaneseRoof';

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
scene.add(hemi, sun, sun.target);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 150).rotateX(-Math.PI / 2).translate(0, 0, -30), new THREE.MeshStandardMaterial({ color: 0x5f8f3e, roughness: 1 }));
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

const secStart = [scene.children.length];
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

// ---------------------------------------------------------------- UV helpers (world-scaled UVs, so every texture uses repeat 1)
/** Per-vertex UV edit; `face` is the BoxGeometry face index (px,nx,py,ny,pz,nz) or 0 for other geometries. */
function editUV(g: THREE.BufferGeometry, boxFaces: boolean, f: (u: number, v: number, face: number) => [number, number]) {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = f(uv.getX(i), uv.getY(i), boxFaces ? Math.floor(i / 4) : 0);
    uv.setXY(i, u, v);
  }
  return g;
}
/** Box with UVs in metres / `metres` per texture repeat; `swap` turns the texture 90° (grain along V instead of U). */
function worldBox(w: number, h: number, d: number, metres: number, swap = false) {
  const sizes: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // u,v extents per face
  return editUV(new THREE.BoxGeometry(w, h, d), true, (u, v, f) => {
    const [su, sv] = sizes[f];
    return swap ? [(v * sv) / metres, (u * su) / metres] : [(u * su) / metres, (v * sv) / metres];
  });
}
/** Column: grain must run up the shaft. `grainAlongU` textures (dark_wood) get their UVs swapped so U runs along the height. */
function worldColumn(r0: number, r1: number, h: number, metres: number, grainAlongU: boolean) {
  const circ = 2 * Math.PI * ((r0 + r1) / 2);
  return editUV(new THREE.CylinderGeometry(r0, r1, h, 24), false, (u, v) => (grainAlongU ? [(v * h) / metres, (u * circ) / metres] : [(u * circ) / metres, (v * h) / metres]));
}
const withTint = (m: THREE.MeshStandardMaterial, r: number, g: number, b: number) => (m.color.setRGB(r, g, b), m);

secStart.push(scene.children.length);
// ---------------------------------------------------------------- C: dark Zen wood (post-and-beam frames on stone plinths)
const CZ = -24;
const plinthStone = new THREE.MeshStandardMaterial({ color: 0xb8b2a6, roughness: 0.9 });
const flatCol = new THREE.MeshStandardMaterial({ color: 0x5a3b26, roughness: 0.6 });
const flatBeam = new THREE.MeshStandardMaterial({ color: 0x3f2a1c, roughness: 0.6 });
// dark_wood grain runs along U (horizontal), fine_grained_wood along V (vertical); tints pull both toward 0x5a3b26.
const woods: { name: string; note: string; col: THREE.Material; beam: THREE.Material; alongU: boolean }[] = [
  { name: 'today', note: 'flat 0x5a3b26 columns / 0x3f2a1c beam, roughness 0.6', col: flatCol, beam: flatBeam, alongU: false },
  { name: 'Dark Wood', note: 'Poly Haven · dark_wood · CC0 · tint ×(0.95,1.5,1.7)', col: withTint(photoMat('dark_wood', 1, 1), 0.95, 1.5, 1.7), beam: withTint(photoMat('dark_wood', 1, 1), 0.65, 1.0, 1.15), alongU: true },
  { name: 'Fine Grained Wood', note: 'Poly Haven · fine_grained_wood · CC0 · tint ×(1.5,1.4,1.3)', col: withTint(photoMat('fine_grained_wood', 1, 1), 1.5, 1.4, 1.3), beam: withTint(photoMat('fine_grained_wood', 1, 1), 1.05, 1.0, 0.9), alongU: false },
];
woods.forEach((w, i) => {
  const x = (i - 1) * 7.5;
  const photo = i > 0;
  for (const s of [-1, 1]) {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 0.9), plinthStone);
    plinth.position.set(x + s * 1.8, 0.15, CZ);
    const col = new THREE.Mesh(photo ? worldColumn(0.3, 0.3, 3.5, 1.5, w.alongU) : new THREE.CylinderGeometry(0.3, 0.3, 3.5, 24), w.col);
    col.position.set(x + s * 1.8, 0.3 + 1.75, CZ);
    for (const o of [plinth, col]) { o.castShadow = o.receiveShadow = true; scene.add(o); }
  }
  // beam runs along X: along-grain = X, so fine_grained (grain along V) needs the swap, dark_wood (along U) doesn't
  const beam = new THREE.Mesh(photo ? worldBox(4.5, 0.45, 0.35, 1.5, !w.alongU) : new THREE.BoxGeometry(4.5, 0.45, 0.35), w.beam);
  beam.position.set(x, 3.8 + 0.225, CZ);
  beam.castShadow = beam.receiveShadow = true;
  scene.add(beam);
  person(x + 0.6, CZ + 1.4, 0);
  addTag(2, x, 4.9, CZ, w.name, w.note);
  lamp(x, 2.4, CZ + 2, 16);
});

secStart.push(scene.children.length);
// ---------------------------------------------------------------- D: hall platform stone (6×1.2×4 block + three steps 0.4 tall, 0.7 deep, 2.5 wide)
const DZ = -48;
const stoneMats: { name: string; note: string; dir?: string }[] = [
  { name: 'today', note: 'flat colour 0xb8b2a6, roughness 0.95' },
  { name: 'Japanese Stone Wall', note: 'Poly Haven · japanese_stone_wall · CC0 · 2 m / repeat', dir: 'japanese_stone_wall' },
  { name: 'Monastery Stone Floor', note: 'Poly Haven · monastery_stone_floor · CC0 · 2 m / repeat', dir: 'monastery_stone_floor' },
];
stoneMats.forEach((p, i) => {
  const x = (i - 1) * 8.5;
  const mat = p.dir ? photoMat(p.dir, 1, 1) : new THREE.MeshStandardMaterial({ color: 0xb8b2a6, roughness: 0.95 });
  const box = (w: number, h: number, d: number, cx: number, cy: number, cz: number) => {
    const m = new THREE.Mesh(p.dir ? worldBox(w, h, d, 2) : new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(cx, cy, cz);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  };
  box(6, 1.2, 4, x, 0.6, DZ);
  // steps, front of the platform is +z; k=0 is the lowest/outermost
  for (let k = 0; k < 3; k++) {
    const h = 0.4 * (k + 1), d = 0.7;
    if (k === 2) break; // the third riser is the platform edge itself (top 1.2 m), so two loose steps + platform = three rises of 0.4
    box(2.5, h, d, x, h / 2, DZ + 2 + d * (2 - k) - d / 2);
  }
  person(x + 2.2, DZ + 3.2);
  addTag(3, x, 2.0, DZ + 2, p.name, p.note);
  lamp(x, 2.6, DZ + 3.4, 16);
});

secStart.push(scene.children.length);
// ---------------------------------------------------------------- E: roof (6 m wide × ~4 m plan, curved pitched slope, UVs like japaneseRoof.ts: u along the eave, v up the slope, courses horizontal)
const RZ = -72, RH = 4.64, RD = 4; // ridge height, plan depth (ridge z = RZ-2, eave z = RZ+2)
const ry = (d: number) => RH - 0.75 * d + 0.06 * d * d; // steep at the ridge, flaring out at the eave
function slopeGeo(mu: number, mv: number) {
  const N = 24, pos: number[] = [], uv: number[] = [], idx: number[] = [], arc: number[] = [0];
  for (let i = 1; i <= N; i++) arc.push(arc[i - 1] + Math.hypot(RD / N, ry((RD * i) / N) - ry((RD * (i - 1)) / N)));
  for (let i = 0; i <= N; i++) for (const x of [-3, 3]) { pos.push(x, ry((RD * i) / N), -RD / 2 + (RD * i) / N); uv.push(x / mu, (arc[N] - arc[i]) / mv); }
  for (let i = 0; i < N; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const roofPhoto = (dir: string, r: number, g: number, b: number) => {
  const mat = photoMat(dir, 1, 1);
  mat.color.setRGB(r, g, b);
  mat.side = THREE.DoubleSide;
  return mat;
};
const roofs: { name: string; note: string; mat: THREE.MeshStandardMaterial; mu: number; mv: number }[] = [
  { name: 'today', note: "roofTexture('tile', 0x5a5752), 0.38 × 0.5 m / repeat", mat: new THREE.MeshStandardMaterial({ map: roofTexture('tile', 0x5a5752), roughness: 0.75, side: THREE.DoubleSide }), mu: 0.38, mv: 0.5 },
  { name: 'Grey Roof Tiles', note: 'Poly Haven · grey_roof_tiles · CC0 · 2.4 m / repeat · tint ×(0.55,0.6,0.7)', mat: roofPhoto('grey_roof_tiles', 0.55, 0.6, 0.7), mu: 2.4, mv: 2.4 },
  { name: 'Ceramic Roof 01', note: 'Poly Haven · ceramic_roof_01 · CC0 · 2.2 m / repeat · tint ×(0.3,0.4,0.7)', mat: roofPhoto('ceramic_roof_01', 0.3, 0.4, 0.7), mu: 2.2, mv: 2.2 },
];
const roofCap = new THREE.MeshStandardMaterial({ color: 0x3a3834, roughness: 0.8 });
const roofWood = new THREE.MeshStandardMaterial({ color: 0x3f2a1c, roughness: 0.6 });
roofs.forEach((r, i) => {
  const x = (i - 1) * 8;
  const add = (o: THREE.Mesh) => { o.castShadow = o.receiveShadow = true; scene.add(o); return o; };
  add(new THREE.Mesh(slopeGeo(r.mu, r.mv).translate(x, 0, RZ), r.mat));
  const ridge = add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 6.2, 16).rotateZ(Math.PI / 2), roofCap));
  ridge.position.set(x, RH + 0.04, RZ - 2.05);
  add(new THREE.Mesh(new THREE.BoxGeometry(6, 0.26, 0.12), roofWood)).position.set(x, ry(RD) - 0.14, RZ + 2.02);
  const shape = new THREE.Shape();
  shape.moveTo(-RD / 2, RH - 0.06);
  for (let k = 1; k <= 12; k++) shape.lineTo(-RD / 2 + (RD * k) / 12, ry((RD * k) / 12) - 0.06);
  shape.lineTo(RD / 2, 2.2);
  shape.lineTo(-RD / 2, 2.2);
  add(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(3, 0, 0), roofWood)).position.set(x, 0, RZ);
  for (const s of [-1, 1]) {
    const post = add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 2.5, 16), redCol));
    post.position.set(x + s * 2.5, 1.25, RZ + 1.6);
  }
  person(x + 1.2, RZ + 3);
  addTag(4, x, RH + 1.2, RZ, r.name, r.note);
  lamp(x, 2.4, RZ + 3.2, 16);
});

secStart.push(scene.children.length);
// ---------------------------------------------------------------- F: hall floor (5×5 m patch, dark wood wall strip behind, kneeling cushion, person)
const FZ = -96;
const floors: { name: string; note: string; mat: THREE.MeshStandardMaterial; m?: number }[] = [
  { name: 'today', note: 'flat colour 0x8a5a36 (THEME.floor), roughness 0.8', mat: new THREE.MeshStandardMaterial({ color: 0x8a5a36, roughness: 0.8 }) },
  { name: 'Dark Wooden Planks', note: 'Poly Haven · dark_wooden_planks · CC0 · 1.5 m / repeat · tint ×(1.8,1.3,0.9)', mat: withTint(photoMat('dark_wooden_planks', 1, 1), 1.8, 1.3, 0.9), m: 1.5 },
  { name: 'Tatami Mat', note: 'Poly Haven · tatami_mat · CC0 · 1.8 m / repeat (mats 0.9 × 1.8 m)', mat: photoMat('tatami_mat', 1, 1), m: 1.8 },
];
const cushionRed = new THREE.MeshStandardMaterial({ color: 0xb8402e, roughness: 0.85 });
const cushionGold = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.5 });
floors.forEach((f, i) => {
  const x = (i - 1) * 6.5;
  const slab = new THREE.Mesh(f.m ? worldBox(5, 0.1, 5, f.m) : new THREE.BoxGeometry(5, 0.1, 5), f.mat);
  slab.position.set(x, 0.05, FZ);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(5, 2.4, 0.2), roofWood);
  wall.position.set(x, 1.3, FZ - 2.6);
  const cush = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.6), cushionRed);
  cush.position.set(x - 1, 0.16, FZ + 0.2);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.46), cushionGold);
  top.position.set(x - 1, 0.235, FZ + 0.2);
  for (const o of [slab, wall, cush, top]) { o.castShadow = o.receiveShadow = true; scene.add(o); }
  person(x + 1.2, FZ + 0.6, 0.1);
  addTag(5, x, 2.9, FZ - 2.4, f.name, f.note);
  lamp(x, 2.2, FZ + 1.2, 16);
});

secStart.push(scene.children.length);
// ---------------------------------------------------------------- G: great-wheel plinth top (stoneTexture + stoneBox UVs of greatWheelModel.ts: 4 m × 2 m per repeat), 6×6 m with a step down at the front
const GZ = -120;
function stoneBoxToday(w: number, h: number, d: number) {
  const geo = new THREE.BoxGeometry(w, h, d), uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const faces: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, (uv.getX(k) * faces[f][0]) / 4, (uv.getY(k) * faces[f][1]) / 2); }
  return geo;
}
const todayWheelStone = new THREE.MeshStandardMaterial({ map: todayStone(), roughness: 0.95 });
const wheelStones: { name: string; note: string; mat: THREE.MeshStandardMaterial; photo: boolean }[] = [
  { name: 'today', note: 'stoneTexture() on stoneBox, 4 × 2 m / repeat, roughness 0.95', mat: todayWheelStone, photo: false },
  { name: 'Japanese Stone Wall', note: 'Poly Haven · japanese_stone_wall · CC0 · 2 m / repeat · tint ×(1.6,1.6,1.8)', mat: withTint(photoMat('japanese_stone_wall', 1, 1), 1.6, 1.6, 1.8), photo: true },
  { name: 'Monastery Stone Floor', note: 'Poly Haven · monastery_stone_floor · CC0 · 2 m / repeat · tint ×(2.4,2.9,3.2)', mat: withTint(photoMat('monastery_stone_floor', 1, 1), 2.4, 2.9, 3.2), photo: true },
];
wheelStones.forEach((w, i) => {
  const x = (i - 1) * 7.5;
  const box = (bw: number, bh: number, bd: number, cx: number, cy: number, cz: number) => {
    const m = new THREE.Mesh(w.photo ? worldBox(bw, bh, bd, 2) : stoneBoxToday(bw, bh, bd), w.mat);
    m.position.set(cx, cy, cz);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  };
  box(6, 0.6, 6, x, 0.3, GZ);
  box(6, 0.3, 1.2, x, 0.15, GZ + 3.6); // step down at the front
  person(x + 1.5, GZ + 0.8, 0.6);
  addTag(6, x, 1.6, GZ + 3, w.name, w.note);
  lamp(x, 2.4, GZ + 2.5, 16);
});

secStart.push(scene.children.length);
// ---------------------------------------------------------------- H: grass (20×20 m patches; today = terrain's meadow vertex colour + the grass part of groundDetail.ts; photos 2.5 m / repeat)
const GRZ = -150;
const gHash = `float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y); }`;
function lawnGeo(cx: number) {
  const g = new THREE.PlaneGeometry(20, 20, 80, 80).rotateX(-Math.PI / 2).translate(cx, 0.02, GRZ);
  const p = g.getAttribute('position') as THREE.BufferAttribute, col = new Float32Array(p.count * 3), c = new THREE.Color(), dry = new THREE.Color(0x87a64c), meadow = new THREE.Color(0x6a9a42);
  const h = (a: number, b: number) => { const f = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return f - Math.floor(f); };
  const vn = (x: number, z: number) => { const ix = Math.floor(x), iz = Math.floor(z); let fx = x - ix, fz = z - iz; fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz); return (h(ix, iz) * (1 - fx) + h(ix + 1, iz) * fx) * (1 - fz) + (h(ix, iz + 1) * (1 - fx) + h(ix + 1, iz + 1) * fx) * fz; };
  for (let i = 0; i < p.count; i++) { c.copy(meadow).lerp(dry, vn(p.getX(i) * 0.04, p.getZ(i) * 0.04) * 0.6); col.set([c.r, c.g, c.b], i * 3); } // groundColour(): meadow → meadowDry by noise
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
function todayGrass() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGW;\n${gHash}`).replace('#include <color_fragment>', `#include <color_fragment>
      { vec2 p = vGW.xz; float patches = gNoise(p * 0.06) * 0.6 + gNoise(p * 0.17 + 3.1) * 0.4; float fine = gNoise(p * 0.85);
        diffuseColor.rgb *= (0.95 + 0.1 * patches) * (0.95 + 0.1 * fine); }`);
  };
  return m;
}
/** Anti-tiling: blend a second sample of the colour map (rotated, ×0.37 scale, offset) into the first by low-frequency noise. */
function antiTile(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${gHash}`).replace('#include <map_fragment>', `
      vec4 sA = texture2D(map, vMapUv);
      vec4 sB = texture2D(map, mat2(0.8, 0.6, -0.6, 0.8) * vMapUv * 0.37 + 0.31);
      float aw = smoothstep(0.3, 0.7, gNoise(vMapUv * 0.35));
      diffuseColor *= mix(sA, sB, aw * 0.65);`);
  };
  m.customProgramCacheKey = () => 'antiTile';
  return m;
}
const grassMats: { name: string; note: string; mat: THREE.MeshStandardMaterial }[] = [
  { name: 'today', note: 'terrain meadow colour + groundDetail tufts', mat: todayGrass() },
  { name: 'Grass Ground', note: 'Poly Haven · grass_ground · CC0 · 2.5 m · tint ×(1.1,2.9,1.26) · anti-tiled', mat: antiTile(withTint(photoMat('grass_ground', 20 / 2.5, 20 / 2.5), 1.1, 2.9, 1.26)) },
  { name: 'Grass004 (ambientCG)', note: 'ambientCG · Grass004 · CC0 · 2.5 m · tint ×(1.2,1.9,1.4) · anti-tiled', mat: antiTile(withTint(photoMat('grass004', 20 / 2.5, 20 / 2.5), 1.2, 1.9, 1.4)) },
];
grassMats.forEach((g, i) => {
  const x = (i - 1) * 21;
  const patch = new THREE.Mesh(i === 0 ? lawnGeo(x) : new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2).translate(x, 0.02, GRZ), g.mat);
  patch.receiveShadow = true;
  scene.add(patch);
  person(x + 1.5, GRZ + 8);
  addTag(7, x, 0.2, GRZ + 9, g.name, g.note);
  lamp(x, 2.4, GRZ + 9, 22);
});

secStart.push(scene.children.length);
const sections = [0, 1, 2, 3, 4, 5, 6].map((i) => scene.children.slice(secStart[i], secStart[i + 1])); // each view hides the other sections so nothing blocks the camera

const views = [
  { pos: new THREE.Vector3(0, 9, 21), target: new THREE.Vector3(0, 0, 2) },
  { pos: new THREE.Vector3(0, 3.2, 8), target: new THREE.Vector3(0, 2, WZ) },
  { pos: new THREE.Vector3(0, 4.5, CZ + 22), target: new THREE.Vector3(0, 2, CZ) },
  { pos: new THREE.Vector3(0, 7, DZ + 25), target: new THREE.Vector3(0, 0.8, DZ + 1) },
  { pos: new THREE.Vector3(0, 5.5, RZ + 23), target: new THREE.Vector3(0, 3.2, RZ) },
  { pos: new THREE.Vector3(0, 9, FZ + 13), target: new THREE.Vector3(0, 0.5, FZ - 0.5) },
  { pos: new THREE.Vector3(0, 8, GZ + 20), target: new THREE.Vector3(0, 0.3, GZ + 0.5) },
  { pos: new THREE.Vector3(0, 17, GRZ + 46), target: new THREE.Vector3(0, 0, GRZ + 2) },
];
const viewNames = ['paving', 'plaster', 'wood', 'platform', 'roof', 'floor', 'wheel floor', 'grass'];
let view = 0;
const setView = (v: number) => { view = v; camera.position.copy(views[v].pos); controls.target.copy(views[v].target); sections.forEach((objs, i) => objs.forEach((o) => (o.visible = i === Math.max(0, v - 1)))); ground.visible = v !== 7; sun.target.position.copy(views[v].target); sun.position.set(-12, 20, 16).add(views[v].target); };
setView(0);
const viewLabel = document.getElementById('viewname') as HTMLElement;
const showView = () => { viewLabel.textContent = viewNames.map((n, i) => (i === view ? `[${n}]` : n)).join(' / '); };
showView();
(document.getElementById('view') as HTMLButtonElement).onclick = () => { setView((view + 1) % views.length); showView(); };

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
(window as unknown as { __setView: (v: number) => void; __night: () => void }).__setView = (v: number) => { setView(v); showView(); };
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
