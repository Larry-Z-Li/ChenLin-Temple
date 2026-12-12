/**
 * Dev page (npm run dev → http://localhost:5173/hall-mocks.html?hall=chengjiu):
 * one real hall interior via buildHall. Default 成就苑; ?hall=… & optional ?lang=…, ?view=outside for its front, ?lod=light for the statues' light copies,
 * ?flowers=N for N flowers in the table's vases, ?table=d,h for an eye on the table (d m in front, h m above its top),
 * ?cam=x,y,z,tx,ty,tz for an eye and its target placed from the table
 * Deity name buttons open the cultivation-scoped 梵唄 list for that statue.
 * A 經文 button opens the sutra shelf (same SutraReader as the game).
 * 觀看… dropdown opens hung thangkas / doorway mantras full-screen (same as E in-game).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ChantPanel } from '../activities/chantPanel';
import { HallLanterns } from '../activities/hallLanterns';
import type { LanternBlessing } from '../activities/lanternBlessing';
import { SutraReader } from '../activities/sutraReader';
import { ChantPlayer } from '../audio/chantPlayer';
import { buildHall } from '../buildings/hall';
import { updateStatueDetail } from '../buildings/statue';
import { updateThangkas } from '../buildings/thangka';
import { DEITIES } from '../config/deities';
import { HALLS } from '../config/layout';
import { assetUrl, loadDoorMantras, loadModelMap, loadThangkas } from '../content/manifest';
import {
  doorMantraForHall,
  doorMantraNameKey,
  doorMantraSrc,
  doorPlaquesFlankingForHall,
  setDoorMantraCatalog,
} from '../buildings/doorPlaques';
import type { WorldContext } from '../core/context';
import { CollisionWorld } from '../core/collisions';
import { Ground } from '../core/ground';
import { InteractionSystem } from '../core/interaction';
import { initModelLoading } from '../core/modelLoader';
import { DEFAULT_LOCALE, getLocale, localized, LOCALES, onLocaleChange, setLocale, t, type I18nKey } from '../i18n';
import type { NetClient } from '../net/netClient';
import type { LocalPlayer } from '../player/localPlayer';
import type { Hud } from '../ui/hud';
import { closeThangka, showThangka, thangkaShown } from '../ui/thangkaView';
import '../styles.css';
import { FLOWERS, MAX_FLOWERS_PER_HALL } from '../../../shared/protocol';
import { vaseBouquets } from '../world/flowerBeds';

const params = new URLSearchParams(location.search);
const hallId = params.get('hall') || 'chengjiu';
const langParam = params.get('lang');
await setLocale(langParam && LOCALES[langParam] ? langParam : DEFAULT_LOCALE);

const base = HALLS.find((h) => h.id === hallId);
if (!base) throw new Error(`unknown hall "${hallId}"`);
/** Same hall at the origin so the mock camera stays simple. */
const def = { ...base, x: 0, z: 0 };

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

const [models, thangkas, doorMantras] = await Promise.all([loadModelMap(), loadThangkas(), loadDoorMantras()]);
setDoorMantraCatalog(doorMantras);
buildHall(ctx, def, models, thangkas);
// ?flowers=N: the table's vases with N flowers in them, filled as the game fills them (?flowers=240: a full table)
const flowerCount = Math.min(MAX_FLOWERS_PER_HALL, Number(params.get('flowers')) || 0), vases = ctx.offeringTables[0]?.vases;
if (flowerCount && vases) for (const m of vaseBouquets(vases, Array.from({ length: flowerCount }, (_, i) => ({ flower: FLOWERS[i % 9], vase: i })))) scene.add(m);

// 光明燈 walls (visual only — no net / wish UI). Placed at the mock origin with the hall.
if (def.kind === 'hall') {
  const net = { on() {} } as unknown as NetClient;
  const blessing = { holder: () => null } as unknown as LanternBlessing;
  new HallLanterns(ctx, net, {} as Hud, {} as LocalPlayer, document.createElement('div'), 'mock', def.id, blessing, { x: 0, z: 0 });
}

const altarBtn = document.getElementById('altar') as HTMLButtonElement;
const doorBtn = document.getElementById('door') as HTMLButtonElement;
const nightBtn = document.getElementById('night') as HTMLButtonElement;
const viewArtSel = document.getElementById('viewArt') as HTMLSelectElement;
const langSel = document.getElementById('lang') as HTMLSelectElement;
const chantsEl = document.getElementById('chants') as HTMLElement;
const hallsEl = document.getElementById('halls') as HTMLElement;
const uiEl = document.getElementById('ui') as HTMLElement;

const chants = new ChantPlayer();
const chantPanel = new ChantPanel(uiEl, chants);
const sutra = new SutraReader(uiEl);
void chants.init();
addEventListener('keydown', (e) => {
  if (e.code !== 'Escape' && e.code !== 'KeyE') return;
  if (thangkaShown()) {
    e.preventDefault();
    closeThangka();
    return;
  }
  if (e.code !== 'Escape') return;
  if (sutra.isOpen) {
    e.preventDefault();
    void sutra.show(false);
    return;
  }
  if (chantPanel.isOpen) {
    e.preventDefault();
    chantPanel.show(false);
  }
});

langSel.replaceChildren(
  ...Object.entries(LOCALES).map(([code, { label }]) => {
    const o = document.createElement('option');
    o.value = code;
    o.textContent = label;
    return o;
  }),
);

const hrefFor = (id: string) => {
  const q = new URLSearchParams({ hall: id, lang: getLocale() });
  return `?${q}`;
};

/** Options for the 觀看 dropdown: this hall's hung thangkas + doorway / flanking plaques. */
type ViewArtItem = { value: string; label: string; src: string; title: string };

const hallViewArt = (): ViewArtItem[] => {
  const items: ViewArtItem[] = [];
  const hung = thangkas
    .filter((e) => e.hall === def.id && e.slot != null)
    .sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
  for (const e of hung) {
    const title = localized(e.title) || t('prompt.thangka');
    items.push({
      value: `thangka:${e.slot}:${e.file}`,
      label: `${t('prompt.thangka')} · ${title}`,
      src: assetUrl('thangkas', e.file),
      title,
    });
  }
  const doors: ('frontDoorMantra' | 'backDoorMantra')[] = ['frontDoorMantra'];
  if (def.backDoor) doors.push('backDoorMantra');
  for (const which of doors) {
    const id = doorMantraForHall(def.id, which);
    const title = t(doorMantraNameKey(id));
    const doorLabel = which === 'backDoorMantra'
      ? (getLocale().startsWith('zh') ? '後門' : 'Back door')
      : (getLocale().startsWith('zh') ? '前門' : 'Front door');
    items.push({
      value: `mantra:${which}:${id}`,
      label: `${doorLabel} · ${title}`,
      src: doorMantraSrc(id),
      title,
    });
  }
  const flanking = doorPlaquesFlankingForHall(def.id);
  if (flanking) {
    const title = t(doorMantraNameKey(flanking));
    items.push({
      value: `flanking:${flanking}`,
      label: `${getLocale().startsWith('zh') ? '門旁' : 'Beside door'} · ${title}`,
      src: doorMantraSrc(flanking),
      title,
    });
  }
  return items;
};

const paintChrome = () => {
  const zh = getLocale().startsWith('zh');
  document.title = `${t(def.nameKey as I18nKey)} · ${def.id}`;
  altarBtn.textContent = zh ? '佛前' : 'Altar';
  doorBtn.textContent = zh ? '門口' : 'Door';
  nightBtn.textContent = night ? (zh ? '日' : 'Day') : (zh ? '夜' : 'Night');
  langSel.value = getLocale();
  const art = hallViewArt();
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = zh ? '觀看…' : 'View…';
  viewArtSel.replaceChildren(
    placeholder,
    ...art.map((item) => {
      const o = document.createElement('option');
      o.value = item.value;
      o.textContent = item.label;
      return o;
    }),
  );
  viewArtSel.hidden = art.length === 0;
  // Second row: 經文 + 「梵唄 · 聖號」 (deity-scoped chant list, same as cultivation).
  const sutraBtn = document.createElement('button');
  sutraBtn.type = 'button';
  sutraBtn.className = 'sutra-btn';
  sutraBtn.textContent = t('seat.sutras');
  sutraBtn.onclick = () => {
    if (chantPanel.isOpen) chantPanel.show(false);
    void sutra.show(!sutra.isOpen);
  };
  const chantLabel = t('hud.chants');
  chantsEl.replaceChildren(
    sutraBtn,
    ...def.deities.map((id) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${chantLabel} · ${t(DEITIES[id].nameKey as I18nKey)}`;
      b.onclick = () => {
        if (sutra.isOpen) void sutra.show(false);
        chantPanel.isOpen ? chantPanel.show(false) : chantPanel.showAllAt(id);
      };
      return b;
    }),
    viewArtSel,
  );
  hallsEl.replaceChildren(
    ...HALLS.filter((h) => h.kind === 'hall').map((h) => {
      const a = document.createElement('a');
      a.href = hrefFor(h.id);
      a.textContent = t(h.nameKey as I18nKey);
      if (h.id === def.id) a.className = 'current';
      return a;
    }),
  );
};

let night = false;
paintChrome();
onLocaleChange(paintChrome);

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
/** From the forecourt, 9 m out from the front wall (?view=outside): the front, its door and what hangs beside it. */
const lookOutside = () => placeEye(0, hd + 9, 0, hd);
if (params.get('view') === 'outside') lookOutside();
else lookAltar();
// ?table=d,h: the eye d m in front of the offering table and h m above its top, on it (?table=1.3,-0.05: kneeling at it)
const tv = params.get('table')?.split(',').map(Number), tb = ctx.offeringTables[0];
if (tv?.length === 2 && tb) {
  const dx = -tb.x, dz = hd * 0.2 - tb.z, l = Math.hypot(dx, dz) || 1;
  camera.position.set(tb.x + (dx / l) * tv[0], tb.y + tv[1], tb.z + (dz / l) * tv[0]);
  controls.target.set(tb.x, tb.y, tb.z);
  controls.update();
}
// ?cam=x,y,z,tx,ty,tz: the eye and what it looks at, in metres from the middle of the offering table's top
const cv = params.get('cam')?.split(',').map(Number);
if (cv?.length === 6 && tb) {
  camera.position.set(tb.x + cv[0], tb.y + cv[1], tb.z + cv[2]);
  controls.target.set(tb.x + cv[3], tb.y + cv[4], tb.z + cv[5]);
  controls.update();
}

altarBtn.onclick = lookAltar;
doorBtn.onclick = lookDoor;
viewArtSel.onchange = () => {
  const item = hallViewArt().find((a) => a.value === viewArtSel.value);
  viewArtSel.value = '';
  if (!item) return;
  if (sutra.isOpen) void sutra.show(false);
  if (chantPanel.isOpen) chantPanel.show(false);
  showThangka(item.src, item.title);
};
nightBtn.onclick = () => {
  night = !night;
  paintChrome();
  scene.background = night ? nightBg.clone() : dayBg.clone();
  hemi.intensity = night ? 0.12 : 1.0;
  sun.intensity = night ? 0.1 : 1.4;
  fill.intensity = night ? 40 : 0;
  scene.environmentIntensity = night ? 0.08 : 0.55;
};

langSel.onchange = async () => {
  const next = langSel.value;
  if (!LOCALES[next] || next === getLocale()) return;
  const url = new URL(location.href);
  url.searchParams.set('lang', next);
  history.replaceState(null, '', url);
  await setLocale(next);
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
  updateThangkas(dt, camera.position); // (same as game.ts: paintings load when the eye comes near)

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

  if (params.get('lod') !== 'light') updateStatueDetail(dt, camera.position); // (the full statues near, as in the game; ?lod=light keeps the light copies)
  controls.update();
  chants.update(dt);
  renderer.render(scene, camera);
});
