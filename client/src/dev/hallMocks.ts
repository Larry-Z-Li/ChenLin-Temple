/**
 * Dev page (npm run dev → http://localhost:5173/thangka-mocks.html?hall=chengjiu):
 * one real hall interior via buildHall (no layout copy). Default 成就苑; ?hall=dongmi etc.
 * (Replaces the old side-wall-only thangka mock.)
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildHall } from '../buildings/hall';
import { HALLS, PLATFORM_H } from '../config/layout';
import { loadModelMap, loadThangkas } from '../content/manifest';
import type { WorldContext } from '../core/context';
import { CollisionWorld } from '../core/collisions';
import { Ground } from '../core/ground';
import { InteractionSystem } from '../core/interaction';
import { initModelLoading } from '../core/modelLoader';
import { t, type I18nKey } from '../i18n';

const hallId = new URLSearchParams(location.search).get('hall') || 'chengjiu';
const base = HALLS.find((h) => h.id === hallId);
if (!base) throw new Error(`unknown hall "${hallId}"`);
/** Same hall at the origin so the mock camera stays simple. */
const def = { ...base, x: 0, z: 0 };
const hallName = t(def.nameKey as I18nKey);

const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
initModelLoading(renderer);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const dayBg = new THREE.Color(0xb9b4a6), nightBg = new THREE.Color(0x0d1220);
scene.background = dayBg.clone();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const hemi = new THREE.HemisphereLight(0xfff1dc, 0x5a4330, 1.0);
const sun = new THREE.DirectionalLight(0xfff0d8, 1.4);
sun.position.set(6, 14, 10);
const fill = new THREE.PointLight(0xffb866, 0, 50, 1.4);
fill.position.set(0, 5, def.depth * 0.15);
scene.add(hemi, sun, fill);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

const ctx: WorldContext = {
  scene,
  collisions: new CollisionWorld(),
  ground: new Ground(),
  interactions: new InteractionSystem(),
  cameraBlockers: [],
  seats: new Map(),
  offeringTables: [],
  instruments: [],
  updaters: [],
  detailMeshes: [],
};

const [models, thangkas] = await Promise.all([loadModelMap(), loadThangkas()]);
buildHall(ctx, def, models, thangkas);

(document.getElementById('caption') as HTMLElement).textContent = `${hallName} · ${def.id} (buildHall)`;
document.title = `殿內 · ${hallName}`;

const hd = def.depth / 2;
const lookAltar = () => {
  camera.position.set(0, PLATFORM_H + 1.6, hd * 0.35);
  controls.target.set(0, PLATFORM_H + 1.5, -hd + 3);
};
const lookDoor = () => {
  camera.position.set(0, 3.2, hd + 8);
  controls.target.set(0, def.wallHeight * 0.4, 0);
};
lookAltar();

(document.getElementById('altar') as HTMLButtonElement).onclick = lookAltar;
(document.getElementById('door') as HTMLButtonElement).onclick = lookDoor;

let night = false;
const toggle = document.getElementById('night') as HTMLButtonElement;
toggle.onclick = () => {
  night = !night;
  toggle.textContent = night ? '日 · day' : '夜 · night';
  scene.background = night ? nightBg.clone() : dayBg.clone();
  hemi.intensity = night ? 0.12 : 1.0;
  sun.intensity = night ? 0.1 : 1.4;
  fill.intensity = night ? 40 : 0;
  scene.environmentIntensity = night ? 0.08 : 0.55;
};

const resize = () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

let last = performance.now();
renderer.setAnimationLoop((t) => {
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  const time = t * 0.001;
  for (const u of ctx.updaters) u(dt, time);
  controls.update();
  renderer.render(scene, camera);
});
