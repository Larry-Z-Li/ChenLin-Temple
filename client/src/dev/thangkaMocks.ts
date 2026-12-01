/**
 * Dev page (npm run dev → http://localhost:5173/thangka-mocks.html): one hall's side-wall thangkas
 * (開門觀音殿 · guanyin) fitted to wall slots with aspect preserved — same as hall.ts.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { brocadePanel } from '../buildings/brocade';
import { buildThangka } from '../buildings/thangka';
import { HALLS } from '../config/layout';
import { loadThangkas, type ThangkaEntry } from '../content/manifest';

const HALL_ID = 'guanyin';
const def = HALLS.find((h) => h.id === HALL_ID)!;
const T = 0.4;
const hw = def.width / 2;
const depth = def.depth;
const back = -depth / 2;
const front = depth / 2;
const H = def.wallHeight;
const muralN = def.thangkas;
const muralInset = 0.2;
const slotW = (depth - muralInset * 2) / muralN;
const slotH = H - 0.3;

const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const dayBg = new THREE.Color(0xb9b4a6), nightBg = new THREE.Color(0x0d1220);
scene.background = dayBg.clone();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const hemi = new THREE.HemisphereLight(0xfff1dc, 0x5a4330, 1.0);
const sun = new THREE.DirectionalLight(0xfff0d8, 1.6);
sun.position.set(6, 14, 10);
const lamp = new THREE.PointLight(0xffb866, 0, 40, 1.4);
lamp.position.set(0, 5, 0);
scene.add(hemi, sun, lamp);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

const plaster = new THREE.MeshStandardMaterial({ color: 0xefe6d2, roughness: 0.95 });
const wood = new THREE.MeshStandardMaterial({ color: 0x8c8678, roughness: 0.95 });
scene.add(new THREE.Mesh(new THREE.PlaneGeometry(def.width + 4, depth + 4).rotateX(-Math.PI / 2), wood));
scene.add(new THREE.Mesh(new THREE.PlaneGeometry(def.width, H).translate(0, H / 2, back + T / 2), plaster));
scene.add(new THREE.Mesh(new THREE.PlaneGeometry(depth, H).rotateY(Math.PI / 2).translate(-hw + T / 2, H / 2, 0), plaster));
scene.add(new THREE.Mesh(new THREE.PlaneGeometry(depth, H).rotateY(-Math.PI / 2).translate(hw - T / 2, H / 2, 0), plaster));
{
  const westPaper = brocadePanel(depth + 0.02, H);
  westPaper.position.set(-hw + T / 2 + 0.045, H / 2, 0);
  westPaper.rotation.y = Math.PI / 2;
  const eastPaper = brocadePanel(depth + 0.02, H);
  eastPaper.position.set(hw - T / 2 - 0.045, H / 2, 0);
  eastPaper.rotation.y = -Math.PI / 2;
  scene.add(westPaper, eastPaper);
}

const pick = (t: ThangkaEntry['title'], lang: 'zh-Hant' | 'en') => {
  if (!t) return '';
  if (typeof t === 'string') return t;
  return t[lang] || t.en || t['zh-Hant'] || Object.values(t)[0] || '';
};

const all = await loadThangkas();
const pool = all.filter((e) => !e.hall || e.hall === HALL_ID);
let k = 0;
const next = () => (pool.length ? pool[k++ % pool.length] : null);
const thangkaZs = Array.from({ length: muralN }, (_, i) => back + muralInset + (i + 0.5) * slotW);

type Slot = { entry: ThangkaEntry | null; side: '西' | '東'; pos: THREE.Vector3 };
const slots: Slot[] = [];
for (const tz of thangkaZs) {
  const westEntry = next();
  if (westEntry) {
    const west = buildThangka(westEntry, slotW * 0.92, slotH);
    west.position.set(-hw + T / 2 + 0.06, H / 2, tz);
    west.rotation.y = Math.PI / 2;
    scene.add(west);
    slots.push({ entry: westEntry, side: '西', pos: new THREE.Vector3(-hw + 1.4, 1.2, tz) });
  }
  const eastEntry = next();
  if (eastEntry) {
    const east = buildThangka(eastEntry, slotW * 0.92, slotH);
    east.position.set(hw - T / 2 - 0.06, H / 2, tz);
    east.rotation.y = -Math.PI / 2;
    scene.add(east);
    slots.push({ entry: eastEntry, side: '東', pos: new THREE.Vector3(hw - 1.4, 1.2, tz) });
  }
}

const nameTags: HTMLElement[] = [];
const tagAt: THREE.Vector3[] = [];
slots.forEach((s) => {
  const tag = document.createElement('div');
  tag.className = 'tag';
  const zh = pick(s.entry?.title, 'zh-Hant') || '空白';
  const en = pick(s.entry?.title, 'en') || 'blank';
  tag.innerHTML = `${s.side} · ${zh}<small>${en}<br>${s.entry?.file || '—'}</small>`;
  document.body.append(tag);
  nameTags.push(tag);
  tagAt.push(s.pos);
});

(document.getElementById('caption') as HTMLElement).textContent =
  `開門觀音殿 · guanyin — fit wall slot, keep aspect (${slotW.toFixed(1)} × ${slotH.toFixed(1)} m)`;
document.title = `唐卡 · guanyin (${pool.length})`;

let view = -1;
const setView = () => {
  if (view < 0) {
    camera.position.set(0, 3.4, front + 10);
    controls.target.set(0, H * 0.45, 0);
  } else {
    const p = tagAt[view];
    const inward = Math.sign(p.x) * -1 || 1;
    camera.position.set(p.x + inward * 5.5, H * 0.45, p.z);
    controls.target.set(p.x - inward * 0.4, H * 0.45, p.z);
  }
  (document.getElementById('next') as HTMLButtonElement).textContent =
    view < 0 ? '下一幅 · next ▸' : `${view + 1}/${slots.length} · next ▸`;
};
(document.getElementById('next') as HTMLButtonElement).onclick = () => {
  view = view + 1 >= slots.length ? 0 : view + 1;
  setView();
};
(document.getElementById('all') as HTMLButtonElement).onclick = () => {
  view = -1;
  setView();
};
setView();

let night = false;
const toggle = document.getElementById('night') as HTMLButtonElement;
toggle.onclick = () => {
  night = !night;
  toggle.textContent = night ? '日 · day' : '夜 · night';
  scene.background = night ? nightBg.clone() : dayBg.clone();
  hemi.intensity = night ? 0.12 : 1.0;
  sun.intensity = night ? 0.12 : 1.6;
  lamp.intensity = night ? 60 : 0;
  scene.environmentIntensity = night ? 0.08 : 0.55;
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
