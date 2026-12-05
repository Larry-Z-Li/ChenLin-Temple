/**
 * Dev page (npm run dev → http://localhost:5173/waymark-mocks.html):
 * annotated map of layout WAYMARKS + the 3D post for each place.
 * ?lang=en|zh-Hant.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { makeWaymark, waymarkArmText } from '../buildings/waymark';
import { WAYMARKS } from '../config/layout';
import { setLocale } from '../i18n';
import { drawTempleMap, mapProjector } from '../ui/mapDraw';

const q = new URLSearchParams(location.search);
const lang = q.get('lang') === 'en' ? 'en' : 'zh-Hant';
await setLocale(lang);
document.querySelectorAll<HTMLButtonElement>('.bar [data-lang]').forEach((b) => {
  b.classList.toggle('on', b.dataset.lang === lang);
  b.addEventListener('click', () => (location.search = `?lang=${b.dataset.lang}`));
});

const NAMES: Record<string, { en: string; zh: string }> = {
  'xukongzang-fork': { en: 'Xukongzang fork (SE loop)', zh: '虛空藏分岔' },
  'dizang-fork': { en: 'Dizang fork (SW loop)', zh: '地藏分岔' },
  'caishen-fork': { en: 'Caishen fork (NE)', zh: '財神分岔' },
  'guanyin-fork': { en: 'Guanyin fork (NW)', zh: '觀音分岔' },
  'court-n': { en: 'Stupa court · north', zh: '塔院北' },
};

function spotName(id: string) {
  const n = NAMES[id];
  return n ? (lang === 'en' ? n.en : n.zh) : id;
}

function spotSummary(arms: typeof WAYMARKS[number]['arms']) {
  return arms.map((a) => waymarkArmText(a)).join(' · ');
}

// ---------- map annotation ----------
{
  const c = document.getElementById('waymarks-map') as HTMLCanvasElement;
  const g = c.getContext('2d')!;
  const W = c.width;
  g.fillStyle = '#2a2420';
  g.fillRect(0, 0, W, W);
  drawTempleMap(g, W, { labels: true });
  const { X, Y, k } = mapProjector(W);
  WAYMARKS.forEach((w, i) => {
    const px = X(w.x), py = Y(w.z), r = 5 * k;
    g.beginPath();
    g.arc(px, py, r, 0, Math.PI * 2);
    g.fillStyle = '#c0392b';
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 1.2 * k;
    g.stroke();
    g.fillStyle = '#fff';
    g.font = `700 ${Math.round(7 * k)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(i + 1), px, py + 0.4);
  });
  const legend = document.getElementById('waymarks-legend')!;
  WAYMARKS.forEach((w, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<b>${i + 1}</b><span>${spotName(w.id)}<small>${spotSummary(w.arms)} · (${w.x}, ${w.z})</small></span>`;
    legend.append(li);
  });
}

// ---------- 3D posts ----------
const wrap = document.getElementById('scene-wrap')!;
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfd8cf);
scene.add(new THREE.HemisphereLight(0xf2f6ff, 0x6b6250, 1.5));
const sun = new THREE.DirectionalLight(0xfff2dc, 2.4);
sun.position.set(4, 10, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 8, bottom: -4 });
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(28, 12).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xb9b4a6, roughness: 1 }));
ground.receiveShadow = true;
scene.add(ground);
scene.add(new THREE.Mesh(new THREE.BoxGeometry(26, 0.04, 2.2).translate(0, 0.02, 0), new THREE.MeshStandardMaterial({ color: 0x9a958a, flatShading: true })));

const tags: { el: HTMLDivElement; g: THREE.Group }[] = [];
WAYMARKS.forEach((spot, i) => {
  const g = makeWaymark(spot.arms);
  g.position.set((i - (WAYMARKS.length - 1) / 2) * 6.2, 0, 0);
  scene.add(g);
  const el = document.createElement('div');
  el.className = 'tag';
  el.innerHTML = `${i + 1}. ${spotName(spot.id)}<small>${spotSummary(spot.arms)}</small>`;
  wrap.append(el);
  tags.push({ el, g });
});

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.enablePan = true;
controls.screenSpacePanning = true;
controls.minDistance = 4;
controls.maxDistance = 48;
controls.maxPolarAngle = Math.PI * 0.49;
canvas.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });

function resetView() {
  camera.position.set(0, 4.2, 18);
  controls.target.set(0, 1.15, 0);
  controls.update();
}
resetView();
document.getElementById('reset-view')?.addEventListener('click', resetView);

const v = new THREE.Vector3();
function placeTags() {
  const rect = wrap.getBoundingClientRect();
  for (const { el, g } of tags) {
    v.set(g.position.x, 3.7, g.position.z).project(camera);
    const onScreen = v.z <= 1 && Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.15;
    el.style.left = `${(v.x * 0.5 + 0.5) * rect.width}px`;
    el.style.top = `${(-v.y * 0.5 + 0.5) * rect.height}px`;
    el.style.display = onScreen ? '' : 'none';
  }
}

function resize() {
  const { clientWidth: w, clientHeight: h } = wrap;
  if (w < 2 || h < 2) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
requestAnimationFrame(() => requestAnimationFrame(resize));
resize();

renderer.setAnimationLoop(() => {
  controls.update();
  placeTags();
  renderer.render(scene, camera);
});
