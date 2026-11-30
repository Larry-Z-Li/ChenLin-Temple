/**
 * Dev page (npm run dev → http://localhost:5173/stand-mocks.html): four designs for the ALTAR TABLE the deities stand on
 * in a hall (today's red box, then a Chinese Sumeru platform, a Japanese black-lacquer altar, a dressed offering table),
 * each 8.8 × 2.6 m, top at 1.2 m, with two statues on today's plinths and seven water bowls before each. Procedural,
 * merged per material, metres throughout. Drag to look round; buttons: overview / next altar / night.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { initModelLoading, modelLoader } from '../core/modelLoader';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { lacquerAltar } from '../buildings/altar';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------- scene
const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
initModelLoading(renderer); // (the models' KTX2 textures)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const dayBg = new THREE.Color(0x3a2a1e), nightBg = new THREE.Color(0x07080f);
scene.background = dayBg.clone();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.7;
const hemi = new THREE.HemisphereLight(0xfff1dc, 0x5a4330, 1.0);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.0);
sun.position.set(-6, 14, 14);
const lamp = new THREE.PointLight(0xffb866, 0, 40, 1.4);
lamp.position.set(0, 6, 8);
scene.add(hemi, sun, lamp);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
camera.position.set(0, 8, 36);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 2.2, 0);
controls.enableDamping = true;

// hall: dark wood floor, plain back wall
function woodTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    const l = 20 + Math.random() * 8;
    g.fillStyle = `hsl(24, 35%, ${l}%)`;
    g.fillRect(0, i * 32, 256, 31);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, i * 32 + 31, 256, 1);
    for (let k = 0; k < 14; k++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; g.fillRect(0, i * 32 + Math.random() * 30, 256, 1); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 5);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
scene.add(new THREE.Mesh(new THREE.PlaneGeometry(70, 24).rotateX(-Math.PI / 2).translate(0, 0, 8), new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.55 })));
scene.add(new THREE.Mesh(new THREE.PlaneGeometry(70, 14).translate(0, 7, -3.2), new THREE.MeshStandardMaterial({ color: 0xcfc3ad, roughness: 0.95 })));

// ---------------------------------------------------------------- materials
const mat = (color: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide, ...o });
const gold = mat(0xd4af37, { metalness: 0.75, roughness: 0.3, emissive: 0xffa930, emissiveIntensity: 0.04 });
const stone = mat(0xb8b2a6, { roughness: 0.85 });
const red = mat(0xa3291f, { roughness: 0.4 });
const lacquer = mat(0x7a2418, { roughness: 0.55 }); // today's altar and plinth red
const trim = mat(0xc9a24a, { metalness: 0.7, roughness: 0.35 });
const wood = mat(0x3a1c10, { roughness: 0.5 });
const woodLight = mat(0x6a3a1c, { roughness: 0.5 });
const silk = mat(0xb3121b, { roughness: 0.7 });
const water = mat(0x9fd3e8, { roughness: 0.1 });
const goldMats = [gold, trim];

// ---------------------------------------------------------------- geometry kit
/** Collects geometries per material and merges each set into one mesh. */
class Parts {
  private by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
    const q = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));
    const c = g.index ? g.toNonIndexed() : g.clone();
    if (!c.attributes.normal) c.computeVertexNormals();
    c.applyMatrix4(q);
    for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal') c.deleteAttribute(k);
    (this.by.get(m) ?? this.by.set(m, []).get(m)!).push(c);
    return this;
  }
  /** A box sitting on y (bottom) centred in x/z. */
  box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) { return this.add(new THREE.BoxGeometry(w, h, d), m, x, y + h / 2, z); }
  build() {
    const g = new THREE.Group();
    for (const [m, gs] of this.by) {
      const me = new THREE.Mesh(mergeGeometries(gs)!, m);
      me.castShadow = me.receiveShadow = true;
      g.add(me);
    }
    return g;
  }
}
const triCount = (o: THREE.Object3D) => { let n = 0; o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; }); return Math.round(n); };

/** A flat pointed petal (ogee outline, width w, length h) in the XY plane, base at the origin, pointing +Y. */
function petalShape(w: number, h: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.bezierCurveTo(-w * 0.62, h * 0.45, -w * 0.18, h * 0.72, 0, h);
  s.bezierCurveTo(w * 0.18, h * 0.72, w * 0.62, h * 0.45, w / 2, 0);
  s.lineTo(-w / 2, 0);
  return new THREE.ShapeGeometry(s, 4);
}
const AW = 8.8, AD = 2.6, TOP = 1.2; // altar footprint and the height the plinths stand on
type Altar = { obj: THREE.Object3D };

// ---------------------------------------------------------------- 0. today
function today(): Altar {
  const p = new Parts();
  p.box(AW, 1.1, AD, lacquer).box(AW + 0.2, 0.1, AD + 0.2, trim, 0, 1.1);
  return { obj: p.build() };
}

// ---------------------------------------------------------------- 1. 須彌壇, Chinese masonry
function sumeru(): Altar {
  const p = new Parts();
  /** A band of lotus petals round three sides + front (all four), `up` = 仰蓮 (rising), else 覆蓮 (hanging). */
  const petals = (y: number, W2: number, D2: number, up: boolean) => {
    const outer = petalShape(0.2, 0.17), inner = petalShape(0.11, 0.1);
    for (const ry of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) {
      const front = ry === 0 || ry === Math.PI, half = (front ? D2 : W2) / 2 + 0.01, run = front ? W2 : D2, n = Math.floor((run - 0.1) / 0.2);
      for (let i = 0; i < n; i++) {
        const lx = (i - (n - 1) / 2) * (run / n), c = Math.cos(ry), s = Math.sin(ry);
        const px = lx * c + half * s, pz = -lx * s + half * c, rz = up ? 0 : Math.PI, tilt = up ? 0.25 : -0.25;
        p.add(outer, stone, px, y, pz, tilt, ry, rz);
        p.add(inner, red, px + s * 0.006, y + (up ? 0.02 : -0.02), pz + c * 0.006, tilt, ry, rz);
      }
    }
  };
  // 圭腳 foot slab, 下枋, a gilt line, then the 覆蓮 band on a red-banded body
  p.box(AW, 0.12, AD, stone).box(AW - 0.1, 0.1, AD - 0.1, stone, 0, 0.12).box(AW - 0.08, 0.03, AD - 0.08, trim, 0, 0.22);
  p.box(AW - 0.24, 0.2, AD - 0.24, stone, 0, 0.25);
  petals(0.45, AW - 0.24, AD - 0.24, false);
  p.box(AW - 0.2, 0.04, AD - 0.2, trim, 0, 0.45).box(AW - 0.36, 0.04, AD - 0.36, stone, 0, 0.49);
  // 束腰 waist (recessed): stone core, gilt-framed red niches between small corner/intermediate posts
  const wW = AW - 0.62, wD = AD - 0.62, wy = 0.53, wh = 0.32, fz = wD / 2, fx = wW / 2;
  p.box(wW, wh, wD, stone, 0, wy);
  const nF = 8, pitch = wW / nF;
  for (let i = 0; i <= nF; i++) for (const sz of [-1, 1]) p.box(0.1, wh + 0.02, 0.1, i % 2 ? trim : stone, -fx + i * pitch, wy - 0.01, sz * fz);
  for (const sx of [-1, 1]) p.box(0.1, wh + 0.02, 0.1, trim, sx * fx, wy - 0.01, 0);
  const rose = new THREE.CircleGeometry(0.06, 8);
  const niche = (x: number, z: number, ry: number, w: number) => {
    const c = Math.cos(ry), s = Math.sin(ry), nx = (d: number) => x + s * d, nz = (d: number) => z + c * d;
    p.add(new THREE.BoxGeometry(w + 0.04, wh - 0.06, 0.02), trim, nx(0.012), wy + wh / 2, nz(0.012), 0, ry);
    p.add(new THREE.BoxGeometry(w - 0.04, wh - 0.14, 0.03), red, nx(0.02), wy + wh / 2, nz(0.02), 0, ry);
    p.add(rose, trim, nx(0.037), wy + wh / 2, nz(0.037), 0, ry);
  };
  for (let i = 0; i < nF; i++) for (const sz of [-1, 1]) niche(-fx + (i + 0.5) * pitch, sz * fz, sz > 0 ? 0 : Math.PI, pitch - 0.14);
  for (const sx of [-1, 1]) for (const k of [-1, 1]) niche(sx * fx, k * 0.5, sx > 0 ? Math.PI / 2 : -Math.PI / 2, 0.7);
  // upper moulding and the 仰蓮 band
  p.box(AW - 0.36, 0.04, AD - 0.36, stone, 0, wy + wh).box(AW - 0.2, 0.04, AD - 0.2, trim, 0, wy + wh + 0.04);
  p.box(AW - 0.24, 0.17, AD - 0.24, stone, 0, wy + wh + 0.08);
  petals(wy + wh + 0.08, AW - 0.24, AD - 0.24, true);
  // top slab with a gilt edge
  p.box(AW, 0.07, AD, stone, 0, TOP - 0.1).box(AW + 0.04, 0.03, AD + 0.04, trim, 0, TOP - 0.03);
  return { obj: p.build() };
}

// ---------------------------------------------------------------- 2. 須弥壇, Japanese black lacquer
function koza(): Altar {
  return { obj: lacquerAltar(AW, TOP - 0.1, AD) };
}

// ---------------------------------------------------------------- 3. 供桌 with 桌圍
function table(): Altar {
  const p = new Parts();
  // top slab, edge moulding, a gilt line round it
  p.box(AW, 0.1, AD, wood, 0, TOP - 0.1).box(AW + 0.06, 0.03, AD + 0.06, woodLight, 0, TOP - 0.13).box(AW + 0.07, 0.012, AD + 0.07, trim, 0, TOP - 0.015);
  // carved aprons on the back and sides (the front is hidden by the cloth), with gilt roundels
  p.box(AW - 0.3, 0.22, 0.07, wood, 0, 0.88, -AD / 2 + 0.12);
  for (const sx of [-1, 1]) p.box(0.07, 0.22, AD - 0.3, wood, sx * (AW / 2 - 0.12), 0.88, 0);
  const rd = new THREE.RingGeometry(0.03, 0.065, 10, 1);
  for (let i = 0; i < 18; i++) p.add(rd, trim, -AW / 2 + 0.5 + (i * (AW - 1)) / 17, 0.99, -AD / 2 + 0.082);
  for (const sx of [-1, 1]) for (let i = 0; i < 6; i++) p.add(rd, trim, sx * (AW / 2 - 0.082), 0.99, -AD / 2 + 0.5 + (i * (AD - 1)) / 5, 0, Math.PI / 2);
  // curved legs (cabriole) with gilt feet
  const foot = new THREE.SphereGeometry(0.075, 8, 6);
  for (const lx of [-4.0, -1.35, 1.35, 4.0]) for (const lz of [-1.08, 1.08]) {
    const o = lx > 0 ? 1 : -1, curve = new THREE.CatmullRomCurve3([new THREE.Vector3(lx, 1.08, lz), new THREE.Vector3(lx + o * 0.05, 0.8, lz), new THREE.Vector3(lx + o * 0.15, 0.4, lz), new THREE.Vector3(lx + o * 0.1, 0.07, lz)]);
    p.add(new THREE.TubeGeometry(curve, 10, 0.06, 6), wood).add(foot, trim, lx + o * 0.1, 0.07, lz);
  }
  // 桌圍: the red silk front cloth, folds growing toward the hem, with gold embroidery that follows them
  const CZ = AD / 2 + 0.07, y0 = 0.2, y1 = 1.1, cw = AW - 0.1;
  const fold = (x: number, y: number) => (0.012 + 0.028 * (1 - (y - y0) / (y1 - y0))) * Math.sin(x * 7 + 0.4);
  const drape = (g: THREE.BufferGeometry, cx: number, cy: number, off: number, m: THREE.Material) => {
    g.translate(cx, cy, CZ);
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) a.setZ(i, CZ + fold(a.getX(i), a.getY(i)) + off);
    g.computeVertexNormals();
    p.add(g, m);
  };
  const strip = (x0: number, x1: number, ya: number, yb: number, off: number, m: THREE.Material) =>
    drape(new THREE.PlaneGeometry(x1 - x0, yb - ya, Math.max(1, Math.ceil((x1 - x0) / 0.07)), Math.max(1, Math.ceil((yb - ya) / 0.3))), (x0 + x1) / 2, (ya + yb) / 2, off, m);
  strip(-cw / 2, cw / 2, y0, y1, 0, silk);
  strip(-cw / 2, cw / 2, y1 - 0.12, y1 - 0.02, 0.012, trim); // top band
  strip(-cw / 2, cw / 2, y0 + 0.02, y0 + 0.12, 0.012, trim); // hem band
  strip(-cw / 2 + 0.05, -cw / 2 + 0.17, y0, y1, 0.012, trim);
  strip(cw / 2 - 0.17, cw / 2 - 0.05, y0, y1, 0.012, trim);
  strip(-cw / 2 + 0.25, cw / 2 - 0.25, y1 - 0.2, y1 - 0.18, 0.012, trim); // inner frame lines
  strip(-cw / 2 + 0.25, cw / 2 - 0.25, y0 + 0.2, y0 + 0.22, 0.012, trim);
  // roundel with a 卍 under each statue, and a small one between
  const cy = (y0 + y1) / 2 - 0.02;
  const roundel = (cx: number, r: number, swastika: boolean) => {
    drape(new THREE.RingGeometry(r * 0.88, r, 28, 1), cx, cy, 0.016, trim);
    drape(new THREE.RingGeometry(0.001, r * 0.8, 28, 4), cx, cy, 0.008, mat(0x8a0d14, { roughness: 0.7 }));
    if (!swastika) { drape(new THREE.RingGeometry(0.001, r * 0.45, 16, 3), cx, cy, 0.016, trim); return; }
    const t = r * 0.13, a = r * 0.5, bar = (w: number, h: number, x: number, y: number) => drape(new THREE.PlaneGeometry(w, h, Math.max(1, Math.ceil(w / 0.07)), Math.max(1, Math.ceil(h / 0.07))), cx + x, cy + y, 0.016, trim);
    bar(2 * a, t, 0, 0); bar(t, 2 * a, 0, 0);
    bar(a, t, -a / 2, a - t / 2 + 0.0); bar(t, a, a - t / 2, a / 2); bar(a, t, a / 2, -a + t / 2); bar(t, a, -a + t / 2, -a / 2); // the four hooked arms
  };
  roundel(-2.2, 0.38, true); roundel(2.2, 0.38, true); roundel(0, 0.2, false);
  // gold fringe along the hem
  const fr = new THREE.CylinderGeometry(0.006, 0.006, 0.07, 4);
  for (let i = 0; i < 86; i++) { const x = -cw / 2 + 0.05 + (i * (cw - 0.1)) / 85; p.add(fr, trim, x, y0 - 0.03, CZ + fold(x, y0)); }
  return { obj: p.build() };
}

// ---------------------------------------------------------------- the page
const designs = [
  { name: '現狀 · Today', note: 'Red lacquer box with a gold slab (hall.ts)', build: today },
  { name: '須彌壇 · Chinese Sumeru platform', note: 'After the Buddha platforms of Foguang Temple East Hall and Ming–Qing halls: 束腰 waist niches, 仰覆蓮 bands', build: sumeru },
  { name: '須弥壇 · Japanese black-lacquer altar', note: 'After Chūson-ji Konjikidō, Byōdō-in, Tōdai-ji: 格狭間 openings, gilt fittings, 高欄 rail', build: koza },
  { name: '供桌 · Offering table with 桌圍', note: 'After Taiwanese / Hong Kong / southern Chinese temples: carved legs, red silk cloth, gold embroidery', build: table },
];
const PITCH = 10.6, STATUE_K = 1.2, SLOT = TOP + 0.1; // statues stand on small plinths 0.1 above the altar top (as in hall.ts)
const nameTags: HTMLElement[] = [];
const tagAt: THREE.Vector3[] = [];
const [cundi, avalo] = await Promise.all(['cundi', 'avalokiteshvara'].map((n) => modelLoader().loadAsync(`/assets/models/${n}.lod.glb`)));
const tris: number[] = [];
const plinthGeo = [new THREE.BoxGeometry(1.7, 0.35, 1.5).translate(0, 0.175, 0), new THREE.BoxGeometry(1.5, 0.08, 1.3).translate(0, 0.39, 0)];
const bowlGeo = new THREE.LatheGeometry([[0.0, 0], [0.04, 0], [0.075, 0.035], [0.078, 0.06], [0.068, 0.06], [0.0, 0.03]].map(([x, y]) => new THREE.Vector2(x, y)), 12);
const waterGeo = new THREE.CircleGeometry(0.066, 12).rotateX(-Math.PI / 2).translate(0, 0.045, 0);
const centres: number[] = [];

designs.forEach((d, i) => {
  const x = (i - (designs.length - 1) / 2) * PITCH;
  centres.push(x);
  const root = new THREE.Group();
  root.position.set(x, 0, 0);
  const { obj } = d.build();
  root.add(obj);
  [[cundi, 3.4, -2.2], [avalo, 2.8, 2.2]].forEach(([gl, h, sx]) => {
    const slot = new THREE.Group();
    slot.position.set(sx as number, SLOT, -0.2);
    slot.add(new THREE.Mesh(plinthGeo[0], lacquer), new THREE.Mesh(plinthGeo[1], trim));
    const m = (gl as { scene: THREE.Object3D }).scene.clone(true);
    const box = new THREE.Box3().setFromObject(m);
    m.scale.setScalar(((h as number) * STATUE_K) / (box.max.y - box.min.y));
    box.setFromObject(m);
    const c = box.getCenter(new THREE.Vector3());
    m.position.set(-c.x, 0.43 - box.min.y, -c.z);
    slot.add(m);
    root.add(slot);
    for (let k = 0; k < 7; k++) {
      const b = new THREE.Mesh(bowlGeo, trim), w = new THREE.Mesh(waterGeo, water);
      b.position.set((sx as number) + (k - 3) * 0.27, SLOT, 0.95);
      w.position.copy(b.position);
      w.position.y += 0.0;
      root.add(b, w);
    }
  });
  scene.add(root);
  tris.push(triCount(obj));
  const tag = document.createElement('div');
  tag.className = 'tag';
  tag.innerHTML = `${d.name}<small>${d.note}</small><small>${tris[i].toLocaleString()} triangles (altar only) · 8.8 × 2.6 m, top ${TOP} m</small>`;
  document.body.append(tag);
  nameTags.push(tag);
  tagAt.push(new THREE.Vector3(x, -0.05, 1.8));
});
(window as unknown as { standTris: number[] }).standTris = tris;
document.title = `Altar Mocks ${tris.join('/')}`;

// ---------------------------------------------------------------- views
let view = -1; // -1 overview
const setView = () => {
  if (view < 0) { camera.position.set(0, 8, 36); controls.target.set(0, 2.4, 0); } else { camera.position.set(centres[view], 3.6, 12.5); controls.target.set(centres[view], 2.2, 0); }
  (document.getElementById('next') as HTMLButtonElement).textContent = view < 0 ? '下一座 · next ▸' : `${view + 1}/4 · next ▸`;
};
(document.getElementById('next') as HTMLButtonElement).onclick = () => { view = view + 1 >= designs.length ? 0 : view + 1; setView(); };
(document.getElementById('all') as HTMLButtonElement).onclick = () => { view = -1; setView(); };
setView();

// ---------------------------------------------------------------- day / night
let night = false;
const toggle = document.getElementById('night') as HTMLButtonElement;
toggle.onclick = () => {
  night = !night;
  toggle.textContent = night ? '日 · day' : '夜 · night';
  scene.background = night ? nightBg.clone() : dayBg.clone();
  hemi.intensity = night ? 0.12 : 1.0;
  sun.intensity = night ? 0.15 : 2.0;
  lamp.intensity = night ? 90 : 0;
  scene.environmentIntensity = night ? 0.1 : 0.7;
  for (const g of goldMats) g.emissiveIntensity = night ? 0.45 : 0.04;
};

const resize = () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();
const v = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  controls.update();
  tagAt.forEach((p, i) => {
    v.copy(p).project(camera);
    nameTags[i].style.left = `${((v.x + 1) / 2) * innerWidth}px`;
    nameTags[i].style.top = `${((1 - v.y) / 2) * innerHeight}px`;
    nameTags[i].style.display = v.z < 1 ? '' : 'none';
  });
  renderer.render(scene, camera);
});
