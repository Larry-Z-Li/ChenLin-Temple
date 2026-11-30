/**
 * Dev page (npm run dev → http://localhost:5173/halo-mocks.html): looks for the halos (光背) behind the statues, six
 * designs on six copies of the Amitabha model, side by side. Drag to look round; the button switches to night.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { initModelLoading, modelLoader } from '../core/modelLoader';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// ---------------------------------------------------------------- scene
const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
initModelLoading(renderer); // (the models' KTX2 textures)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const sky = new THREE.Color(0xc9d9e4), nightSky = new THREE.Color(0x0d1220);
scene.background = sky.clone();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.6;
const hemi = new THREE.HemisphereLight(0xdcecff, 0x55703a, 1.0);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
sun.position.set(-10, 18, 22);
scene.add(hemi, sun);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
camera.position.set(0, 5.2, 19);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 2.3, 0);
controls.enableDamping = true;

scene.add(new THREE.Mesh(new THREE.PlaneGeometry(80, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8c8678, roughness: 1 })));

// ---------------------------------------------------------------- materials
const gold = new THREE.MeshStandardMaterial({ color: 0xf2c75a, metalness: 0.7, roughness: 0.3, emissive: 0xffa930, emissiveIntensity: 0.05, side: THREE.DoubleSide });
const plinthMat = new THREE.MeshStandardMaterial({ color: 0x6b1f1a, roughness: 0.6 });
const glowMats: THREE.MeshBasicMaterial[] = [];

// ---------------------------------------------------------------- halo geometry helpers (all in metres)
/** Extrude a shape `d` deep with its front face at z = 0 (the halo grows backwards, away from the viewer). */
function extrude(shape: THREE.Shape, d: number, bevel = 0.012) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 24 });
  return g.translate(0, 0, -d);
}
const mesh = (g: THREE.BufferGeometry, m: THREE.Material = gold) => new THREE.Mesh(g, m);
function discShape(r: number, hole = 0) {
  const s = new THREE.Shape();
  s.absarc(0, 0, r, 0, Math.PI * 2, false);
  if (hole > 0) { const h = new THREE.Path(); h.absarc(0, 0, hole, 0, Math.PI * 2, true); s.holes.push(h); }
  return s;
}
/** Teardrop outline (pointed top, round bottom) from y = 0 to H, half-width W, as counter-clockwise points. */
function teardrop(W: number, H: number, n = 64) {
  const w = (u: number) => W * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.72)), 0.85);
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= n; i++) { const u = (1 - Math.cos((Math.PI * i) / n)) / 2; pts.push(new THREE.Vector2(w(u), u * H)); }
  for (let i = n - 1; i >= 1; i--) { const u = (1 - Math.cos((Math.PI * i) / n)) / 2; pts.push(new THREE.Vector2(-w(u), u * H)); }
  return pts;
}
/** An outline scaled about its middle (for the inset rings). */
const inset = (pts: THREE.Vector2[], k: number, cy: number) => pts.map((p) => new THREE.Vector2(p.x * k, cy + (p.y - cy) * k));
function band(outer: THREE.Vector2[], inner: THREE.Vector2[]) {
  const s = new THREE.Shape(outer);
  s.holes.push(new THREE.Path([...inner].reverse()));
  return s;
}

// ---------------------------------------------------------------- the six halos
/** Each builds into a group whose origin is the centre of the head's halo, front face at z = 0; H is the statue's height. */
type Ctx = { H: number; headR: number; bodyDz: number; headY: number; bodyBottom: number };

function headDisc(r: number, hole = 0) {
  const g = new THREE.Group();
  g.add(mesh(extrude(discShape(r * 0.93, hole), 0.04, 0.008)));
  const rim = new THREE.Shape(); // the thin raised rim
  rim.absarc(0, 0, r, 0, Math.PI * 2, false);
  const hh = new THREE.Path(); hh.absarc(0, 0, r * 0.93, 0, Math.PI * 2, true); rim.holes.push(hh);
  const m = mesh(extrude(rim, 0.07, 0.008));
  m.position.z = 0.01;
  g.add(m);
  return g;
}

function plain({ headR }: Ctx) {
  const g = headDisc(headR);
  const inner = mesh(extrude(band(discShape(headR * 0.7, headR * 0.66).extractPoints(48).shape, discShape(headR * 0.66).extractPoints(48).shape), 0.05, 0.004));
  inner.position.z = 0.015;
  g.add(inner);
  return g;
}

function headBody({ H, headR, bodyDz, headY, bodyBottom }: Ctx) {
  const g = new THREE.Group();
  g.add(headDisc(headR * 0.9));
  const bh = headY + H * 0.2 - bodyBottom, W = H * 0.4;
  const base = teardrop(W, bh), cy = bh * 0.42;
  const body = new THREE.Group();
  body.position.set(0, bodyBottom - headY, -bodyDz);
  for (const [a, b, dz, d] of [[1, 0.93, 0, 0.05], [0.86, 0.8, 0.03, 0.05], [0.72, 0.68, 0.06, 0.05]] as const) {
    const m = mesh(extrude(band(inset(base, a, cy), inset(base, b, cy)), d, 0.006));
    m.position.z = dz;
    body.add(m);
  }
  const fill = mesh(extrude(new THREE.Shape(inset(base, 0.68, cy)), 0.03, 0), new THREE.MeshStandardMaterial({ color: 0xf2c75a, metalness: 0.5, roughness: 0.45, emissive: 0xffa930, emissiveIntensity: 0.03, side: THREE.DoubleSide }));
  fill.position.z = -0.03;
  body.add(fill);
  g.add(body);
  return g;
}

function flame({ H, headR, bodyDz, headY, bodyBottom }: Ctx) {
  const g = new THREE.Group();
  g.add(headDisc(headR * 0.9));
  const bh = headY + H * 0.16 - bodyBottom, W = H * 0.34;
  const base = teardrop(W, bh, 120), cy = bh * 0.42, n = base.length;
  const tongues = 22, A = H * 0.085, outer: THREE.Vector2[] = [];
  for (let i = 0; i < n; i++) {
    const p = base[i], q = base[(i + 1) % n], o = base[(i + n - 1) % n];
    const t = q.clone().sub(o).normalize(), nrm = new THREE.Vector2(t.y, -t.x);
    const s = (i / n) * tongues, f = Math.abs(Math.sin(Math.PI * s));
    const hgt = A * Math.pow(1 - f, 1.6) * (0.55 + 0.45 * Math.min(1, p.y / (bh * 0.5) + 0.3));
    outer.push(p.clone().addScaledVector(nrm, hgt).addScaledVector(t, hgt * 0.5)); // tongues lean along the edge, like flames
  }
  const body = new THREE.Group();
  body.position.set(0, bodyBottom - headY, -bodyDz);
  body.add(mesh(extrude(band(outer, inset(base, 0.8, cy)), 0.05, 0.006)));
  const ring = mesh(extrude(band(inset(base, 0.74, cy), inset(base, 0.68, cy)), 0.05, 0.005));
  ring.position.z = 0.025;
  body.add(ring);
  g.add(body);
  return g;
}

function rays({ headR }: Ctx) {
  const g = new THREE.Group(), n = 40;
  const hub = mesh(extrude(discShape(headR * 0.5), 0.05, 0.008));
  g.add(hub);
  for (let i = 0; i < n; i++) {
    const long = i % 2 === 0, r0 = headR * 0.6, len = headR * (long ? 1.75 : 1.2), w = headR * (long ? 0.035 : 0.028);
    const s = new THREE.Shape([new THREE.Vector2(r0, -w), new THREE.Vector2(r0 + len, -w * 0.15), new THREE.Vector2(r0 + len, w * 0.15), new THREE.Vector2(r0, w)]);
    const m = mesh(extrude(s, 0.03, 0.004));
    m.rotation.z = (i / n) * Math.PI * 2;
    m.position.z = 0.01;
    g.add(m);
  }
  return g;
}

function petals({ headR }: Ctx) {
  const g = new THREE.Group();
  g.add(headDisc(headR * 0.78));
  const petal = (len: number, w: number) => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.bezierCurveTo(w * 1.5, len * 0.2, w * 1.1, len * 0.7, 0, len);
    s.bezierCurveTo(-w * 1.1, len * 0.7, -w * 1.5, len * 0.2, 0, 0);
    return extrude(s, 0.035, 0.006);
  };
  const ring = (n: number, r0: number, len: number, w: number, phase: number, dz: number) => {
    const geo = petal(len, w);
    for (let i = 0; i < n; i++) {
      const m = mesh(geo), a = phase + (i / n) * Math.PI * 2;
      m.rotation.z = a - Math.PI / 2;
      m.position.set(Math.cos(a) * r0, Math.sin(a) * r0, dz);
      g.add(m);
    }
  };
  ring(16, headR * 0.74, headR * 0.5, headR * 0.17, 0, -0.03); // back row, offset
  ring(16, headR * 0.74, headR * 0.42, headR * 0.15, Math.PI / 16, 0.0);
  const eye = mesh(extrude(discShape(headR * 0.5), 0.02, 0.004));
  eye.position.z = 0.055;
  g.add(eye);
  return g;
}

function lightRing({ headR }: Ctx) {
  const g = new THREE.Group();
  const mk = (color: number, op: number) => { const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }); glowMats.push(m); return m; };
  const R = headR * 1.1;
  g.add(mesh(new THREE.TorusGeometry(R, 0.022, 8, 72), mk(0xfff0c0, 0.95)));
  // the soft light round the ring: a radial gradient peaking at the ring, on a plane
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d')!, grad = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  const k = 1 / 1.45; // (ring at R, the plane reaches 1.45 R)
  grad.addColorStop(0, 'rgba(255,200,110,0.10)');
  grad.addColorStop(k * 0.8, 'rgba(255,205,120,0.28)');
  grad.addColorStop(k, 'rgba(255,225,160,0.75)');
  grad.addColorStop(k * 1.12, 'rgba(255,200,110,0.22)');
  grad.addColorStop(1, 'rgba(255,190,100,0)');
  x.fillStyle = grad;
  x.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const halo = mesh(new THREE.PlaneGeometry(R * 2.9, R * 2.9), new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  halo.position.z = -0.01;
  g.add(halo);
  glowMats.push(halo.material as THREE.MeshBasicMaterial);
  return g;
}

const designs = [
  { name: '頭光', note: 'plain head halo', build: plain },
  { name: '頭光身光', note: 'head + body halo', build: headBody },
  { name: '火焰光背', note: 'flame halo', build: flame },
  { name: '放光', note: 'radiating rays', build: rays },
  { name: '蓮瓣光', note: 'lotus-petal halo', build: petals },
  { name: '光輪', note: 'light ring', build: lightRing },
];

// ---------------------------------------------------------------- statues
const SPACING = 5, STATUE_H = 3.2, PLINTH_TOP = 0.35;
const model = await modelLoader().loadAsync('/assets/models/amitabha.lod.glb');
const nameTags: HTMLElement[] = [];
const tagAt: THREE.Vector3[] = [];

designs.forEach((d, i) => {
  const x = (i - (designs.length - 1) / 2) * SPACING;
  const root = new THREE.Group();
  root.position.x = x;
  root.add(
    mesh(new THREE.BoxGeometry(1.7, 0.35, 1.5).translate(0, 0.175, 0), plinthMat),
    mesh(new THREE.BoxGeometry(1.76, 0.04, 1.56).translate(0, PLINTH_TOP + 0.02, 0), gold),
  );
  // the statue: scaled to 3.2 m, standing on the plinth
  const g = new THREE.Group();
  const m = model.scene.clone(true);
  const box = new THREE.Box3().setFromObject(m);
  m.scale.setScalar(STATUE_H / (box.max.y - box.min.y));
  box.setFromObject(m);
  const c = box.getCenter(new THREE.Vector3());
  m.position.set(-c.x, -box.min.y, -c.z);
  g.add(m);
  g.position.y = PLINTH_TOP + 0.04;
  root.add(g);
  g.updateMatrixWorld(true);

  // the head: the highest point near the centre line (as statue.ts's addHalo finds it)
  const toG = new THREE.Matrix4(), inv = g.matrixWorld.clone().invert(), v = new THREE.Vector3(), pts: THREE.Vector3[] = [], gb = new THREE.Box3();
  m.traverse((o) => {
    const me = o as THREE.Mesh;
    if (!me.isMesh) return;
    toG.multiplyMatrices(inv, me.matrixWorld);
    const p = me.geometry.attributes.position;
    for (let k = 0; k < p.count; k += 3) { v.fromBufferAttribute(p, k).applyMatrix4(toG); gb.expandByPoint(v); pts.push(v.clone()); }
  });
  const H = gb.max.y - gb.min.y, cx = (gb.min.x + gb.max.x) / 2;
  let top = -Infinity;
  for (const q of pts) if (Math.abs(q.x - cx) < 0.06 * H && q.y > top) top = q.y;
  let back = Infinity;
  for (const q of pts) if (Math.abs(q.x - cx) < 0.08 * H && q.y > top - 0.16 * H) back = Math.min(back, q.z);
  // (the model carries a thin laurel ring of its own round the head, which is the highest thing on the centre line, so the
  // head is placed by proportion instead: its middle at 0.78 of the height, x from the points of that band)
  void top;
  let sx = 0, sn = 0;
  for (const q of pts) if (Math.abs(q.y - 0.78 * H) < 0.03 * H && Math.abs(q.x - cx) < 0.1 * H) { sx += q.x; sn++; }
  const hx = sn ? sx / sn : cx, headR = 0.2 * H, headY = 0.78 * H;
  const halo = d.build({ H, headR, headY, bodyBottom: gb.min.y + 0.12 * H, bodyDz: Math.max(0, back - gb.min.z) + 0.1 });
  halo.position.set(hx, headY, back - 0.04);
  g.add(halo);

  scene.add(root);
  const tag = document.createElement('div');
  tag.className = 'tag';
  tag.innerHTML = `${i + 1}. ${d.name}<small>${d.note}</small>`;
  document.body.append(tag);
  nameTags.push(tag);
  tagAt.push(new THREE.Vector3(x, -0.05, 1.0));
});

// ---------------------------------------------------------------- day / night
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
  gold.emissiveIntensity = night ? 0.7 : 0.05;
  for (const m of glowMats) m.opacity = night ? 1 : 0.8;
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
