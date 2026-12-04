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

const EYE = 1.6;
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.92;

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

(document.getElementById('caption') as HTMLElement).textContent =
  `${hallName} · ${def.id} — arrows / WASD walk (no avatar)`;
document.title = `殿內 · ${hallName}`;

const hd = def.depth / 2;
/** First-person feet on the floor; yaw from the look direction (orbit still aims the view). */
let yaw = 0;
const placeEye = (x: number, z: number, lookX: number, lookZ: number) => {
  const y = ctx.ground.heightAt(x, z) + EYE;
  camera.position.set(x, y, z);
  yaw = Math.atan2(lookX - x, lookZ - z);
  controls.target.set(x + Math.sin(yaw) * 4, y, z + Math.cos(yaw) * 4);
  controls.update();
};
const lookAltar = () => placeEye(0, hd * 0.2, 0, -hd + 2);
const lookDoor = () => placeEye(0, hd - 1.5, 0, 0);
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

/** Arrow keys / WASD: walk the hall at eye height (no figure). ←→ turn, ↑↓ / WS forward-back, AD strafe. */
const held = new Set<string>();
const walkKey = (code: string) =>
  code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight' ||
  code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD';
addEventListener('keydown', (e) => {
  if (!walkKey(e.code) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  e.preventDefault();
  held.add(e.code);
});
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());

const resize = () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

const SPEED = 4.2, TURN = 1.8, RADIUS = 0.35;
const pos = { x: 0, z: 0, y: 0 };
let last = performance.now();
renderer.setAnimationLoop((t) => {
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  const time = t * 0.001;
  for (const u of ctx.updaters) u(dt, time);

  if (held.size) {
    // Keep yaw from the orbit look when the mouse moved; keys turn on top of that.
    const fromOrbit = Math.atan2(controls.target.x - camera.position.x, controls.target.z - camera.position.z);
    if (!held.has('ArrowLeft') && !held.has('ArrowRight')) yaw = fromOrbit;
    if (held.has('ArrowLeft')) yaw += TURN * dt;
    if (held.has('ArrowRight')) yaw -= TURN * dt;
    const s = Math.sin(yaw), c = Math.cos(yaw);
    let dx = 0, dz = 0;
    if (held.has('ArrowUp') || held.has('KeyW')) { dx += s; dz += c; }
    if (held.has('ArrowDown') || held.has('KeyS')) { dx -= s; dz -= c; }
    if (held.has('KeyA')) { dx += c; dz -= s; }
    if (held.has('KeyD')) { dx -= c; dz += s; }
    if (dx || dz) {
      const len = Math.hypot(dx, dz) || 1;
      pos.x = camera.position.x + (dx / len) * SPEED * dt;
      pos.z = camera.position.z + (dz / len) * SPEED * dt;
      ctx.collisions.resolve(pos, RADIUS);
      const y = ctx.ground.heightAt(pos.x, pos.z) + EYE;
      camera.position.set(pos.x, y, pos.z);
    }
    controls.target.set(camera.position.x + Math.sin(yaw) * 4, camera.position.y, camera.position.z + Math.cos(yaw) * 4);
  }

  controls.update();
  renderer.render(scene, camera);
});
