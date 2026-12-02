/**
 * Dev page (npm run dev → http://localhost:5173/meditation-mocks.html): two candidate 冥想區 looks side by side —
 * an enclosed garden court (月洞門 · pool · cushions) and a small 禅堂 (hall with interior mats). Drag to look;
 * 1 / 2 or the buttons jump to each; night softens the light.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { box, cylinder, mat } from '../buildings/materials';
import { zenHall } from './templeMocks';

const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const daySky = new THREE.Color(0xc9d9e4), nightSky = new THREE.Color(0x0d1220);
scene.background = daySky.clone();
scene.fog = new THREE.Fog(0xc9d9e4, 28, 70);

const hemi = new THREE.HemisphereLight(0xdcecff, 0x6b6250, 1.15);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
sun.position.set(-12, 18, 14);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(2048);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 14, bottom: -10, near: 2, far: 60 });
scene.add(hemi, sun);

const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
camera.position.set(0, 9, 28);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 1.2, 0);
controls.enableDamping = true;

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(80, 40).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x7a8f62, roughness: 1 }),
);
ground.receiveShadow = true;
scene.add(ground);

const wood = mat(0x5a3b26);
const darkWood = mat(0x3a2418);
const plaster = mat(0xefe9dc);
const stone = mat(0x9a958a, { roughness: 0.95 });
const tiles = mat(0x3d3a36, { roughness: 0.75 });
const waterM = new THREE.MeshStandardMaterial({ color: 0x24444c, roughness: 0.12, metalness: 0.15 });
const cloth = mat(0x6e2a22, { roughness: 0.95 });
const zafu = mat(0x2f3a5a, { roughness: 0.9 });
const gravel = mat(0xe4e0d4, { roughness: 1 });
const bamboo = mat(0x5f7a45, { roughness: 0.9 });

function cushion(g: THREE.Group, x: number, y: number, z: number, yaw: number) {
  const m = new THREE.Group();
  m.position.set(x, y, z);
  m.rotation.y = yaw;
  m.add(box(0.9, 0.04, 0.9, darkWood, 0, 0, 0), box(0.84, 0.035, 0.84, cloth, 0, 0.035, 0), cylinder(0.21, 0.23, 0.13, zafu, 0, 0.07, -0.08, 16));
  g.add(m);
}

function stoneLantern(g: THREE.Group, x: number, y: number, z: number) {
  g.add(
    cylinder(0.28, 0.32, 0.18, stone, x, y, z, 10),
    box(0.22, 0.7, 0.22, stone, x, y + 0.18, z),
    box(0.42, 0.08, 0.42, stone, x, y + 0.88, z),
    box(0.34, 0.28, 0.34, stone, x, y + 0.96, z),
    box(0.5, 0.06, 0.5, stone, x, y + 1.24, z),
  );
  const glow = new THREE.PointLight(0xffd9a8, 0, 4, 1.8);
  glow.position.set(x, y + 1.1, z);
  g.add(glow);
  return glow;
}

function bambooClump(g: THREE.Group, x: number, z: number, n = 7) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, r = 0.15 + (i % 3) * 0.08;
    const h = 2.2 + (i % 4) * 0.35;
    g.add(cylinder(0.035, 0.04, h, bamboo, x + Math.cos(a) * r, 0, z + Math.sin(a) * r, 6));
  }
}

/** Enclosed meditation garden: moon gate, pool, cushions, gravel, soft planting. */
function buildGardenCourt() {
  const g = new THREE.Group();
  const W = 14, D = 12;
  // gravel court
  g.add(box(W, 0.04, D, gravel, 0, -0.02, 0));
  // low walls
  const wall = (w: number, d: number, x: number, z: number) => {
    g.add(box(w, 0.28, d, stone, x, 0, z), box(w - 0.06, 0.42, d - 0.06, plaster, x, 0.28, z), box(w + 0.08, 0.07, d + 0.08, tiles, x, 0.7, z));
  };
  wall(W + 0.4, 0.4, 0, -D / 2); // north
  wall(W + 0.4, 0.4, 0, D / 2); // south
  wall(0.4, D + 0.4, W / 2, 0); // east
  // west wall split for moon gate
  wall(0.4, 4.2, -W / 2, -3.5);
  wall(0.4, 4.2, -W / 2, 3.5);
  // moon gate panel
  {
    const PANEL_W = 4.2, PANEL_H = 3.2, R = 1.35;
    const shape = new THREE.Shape();
    shape.moveTo(-PANEL_W / 2, 0);
    shape.lineTo(PANEL_W / 2, 0);
    shape.lineTo(PANEL_W / 2, PANEL_H - 0.45);
    shape.quadraticCurveTo(0, PANEL_H + 0.15, -PANEL_W / 2, PANEL_H - 0.45);
    shape.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, R + 0.05, R, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const body = new THREE.ExtrudeGeometry(shape, { depth: 0.38, bevelEnabled: false, curveSegments: 36 }).translate(0, 0, -0.19);
    const panel = new THREE.Mesh(body, plaster);
    panel.rotation.y = Math.PI / 2;
    panel.position.set(-W / 2, 0, 0);
    panel.castShadow = panel.receiveShadow = true;
    g.add(panel);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R, 0.07, 8, 40), stone);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(-W / 2, R + 0.05, 0);
    g.add(ring);
  }
  // round pool + lantern
  const poolR = 1.7;
  const rim = new THREE.Mesh(
    new THREE.LatheGeometry([[poolR, 0], [poolR + 0.38, 0], [poolR + 0.38, 0.32], [poolR, 0.32], [poolR, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 32),
    stone,
  );
  rim.position.set(0.6, 0, -0.4);
  rim.castShadow = rim.receiveShadow = true;
  const water = new THREE.Mesh(new THREE.CircleGeometry(poolR, 32).rotateX(-Math.PI / 2), waterM);
  water.position.set(0.6, 0.22, -0.4);
  g.add(rim, water, cylinder(0.42, 0.48, 0.22, stone, 0.6, 0, -0.4, 12));
  const lamp = stoneLantern(g, 0.6, 0.22, -0.4);
  // path from moon gate to pool
  g.add(box(1.8, 0.05, 5.5, stone, -3.2, 0.01, 0));
  g.add(box(4.5, 0.05, 1.6, stone, 0.2, 0.01, 0));
  // cushions in an arc facing the pool
  for (let i = 0; i < 5; i++) {
    const t = (i - 2) / 2;
    const x = 0.6 + Math.sin(t * 0.55) * 3.4;
    const z = -0.4 + Math.cos(t * 0.55) * 3.4;
    const yaw = Math.atan2(0.6 - x, -0.4 - z);
    cushion(g, x, 0.04, z, yaw);
  }
  bambooClump(g, 5.2, -4.2);
  bambooClump(g, 4.8, 4.0, 5);
  bambooClump(g, -5.0, -4.5, 6);
  // small plaque
  g.add(box(0.08, 0.7, 0.55, wood, -W / 2 + 0.35, 1.1, 2.4));
  return { group: g, lamp };
}

/** Small 禅堂: zen exterior + open front so the empty hall and mats read clearly. */
function buildZendo() {
  const g = new THREE.Group();
  const hall = zenHall();
  hall.scale.setScalar(0.92);
  g.add(hall);

  // cut the front wall open visually: interior platform + mats facing the back wall
  const floor = box(8.6, 0.08, 6.6, wood, 0, 0.62, 0.1);
  g.add(floor);
  // back wall altar strip (almost empty)
  g.add(box(3.2, 0.12, 0.7, darkWood, 0, 0.7, -2.7));
  g.add(cylinder(0.12, 0.14, 0.35, mat(0xc9a227, { metalness: 0.4, roughness: 0.45 }), 0, 0.82, -2.7, 12)); // small bowl
  // shoji-ish side glow panels
  const paper = mat(0xf4efe4, { roughness: 0.95, transparent: true, opacity: 0.92 });
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.4), paper);
    p.position.set(s * 4.55, 2.0, 0.2);
    p.rotation.y = s * (Math.PI / 2);
    g.add(p);
  }
  // two rows of cushions facing the altar (backs to the entrance)
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 1.55;
      const z = 0.4 + row * 1.55;
      cushion(g, x, 0.7, z, Math.PI); // face −Z toward altar
    }
  }
  // soft interior light
  const warm = new THREE.PointLight(0xffe2b8, 0, 10, 1.4);
  warm.position.set(0, 3.2, 0);
  g.add(warm);
  return { group: g, lamp: warm };
}

const PITCH = 22;
const designs = [
  {
    name: '花園庭院 · Garden court',
    note: '月洞門 · pool · cushions · hush of walls',
    x: -PITCH / 2,
    build: buildGardenCourt,
    cam: new THREE.Vector3(-PITCH / 2 - 2, 6.5, 14),
    look: new THREE.Vector3(-PITCH / 2, 1.0, 0),
  },
  {
    name: '禅堂 · Meditation hall',
    note: 'empty hall · mats · soft light · one focus',
    x: PITCH / 2,
    build: buildZendo,
    cam: new THREE.Vector3(PITCH / 2 + 3, 5.5, 16),
    look: new THREE.Vector3(PITCH / 2, 1.6, 0),
  },
];

const nightLamps: THREE.PointLight[] = [];
const nameTags: HTMLElement[] = [];
const tagAt: THREE.Vector3[] = [];

designs.forEach((d) => {
  const { group, lamp } = d.build();
  group.position.x = d.x;
  scene.add(group);
  nightLamps.push(lamp);
  const tag = document.createElement('div');
  tag.className = 'tag';
  tag.innerHTML = `${d.name}<small>${d.note}</small>`;
  document.body.append(tag);
  nameTags.push(tag);
  tagAt.push(new THREE.Vector3(d.x, 0.05, 7.2));
});

let night = false;
document.getElementById('night')!.onclick = () => {
  night = !night;
  scene.background = (night ? nightSky : daySky).clone();
  if (scene.fog) (scene.fog as THREE.Fog).color.copy(scene.background as THREE.Color);
  hemi.intensity = night ? 0.25 : 1.15;
  sun.intensity = night ? 0.15 : 2.4;
  for (const l of nightLamps) l.intensity = night ? (l.distance > 6 ? 1.1 : 0.85) : 0;
};

let view = -1;
const setView = (v: number) => {
  view = v;
  if (v < 0) {
    camera.position.set(0, 9, 28);
    controls.target.set(0, 1.2, 0);
  } else {
    const d = designs[v];
    camera.position.copy(d.cam);
    controls.target.copy(d.look);
  }
  controls.update();
};
document.getElementById('overview')!.onclick = () => setView(-1);
document.getElementById('garden')!.onclick = () => setView(0);
document.getElementById('zendo')!.onclick = () => setView(1);
addEventListener('keydown', (e) => {
  if (e.key === '0' || e.key === 'Escape') setView(-1);
  if (e.key === '1') setView(0);
  if (e.key === '2') setView(1);
});

const ndc = new THREE.Vector3();
function placeTags() {
  const { clientWidth: w, clientHeight: h } = renderer.domElement;
  nameTags.forEach((tag, i) => {
    ndc.copy(tagAt[i]).project(camera);
    const on = ndc.z < 1;
    tag.style.display = on ? 'block' : 'none';
    if (!on) return;
    tag.style.left = `${(ndc.x * 0.5 + 0.5) * w}px`;
    tag.style.top = `${(-ndc.y * 0.5 + 0.5) * h + 10}px`;
  });
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
for (const l of nightLamps) l.intensity = 0;

(function frame() {
  requestAnimationFrame(frame);
  controls.update();
  placeTags();
  renderer.render(scene, camera);
})();
