/**
 * Dev page (npm run dev → http://localhost:5173/helpdesk-mocks.html): four looks for the 說明台 (help desk) that
 * stands before a great prayer wheel, side by side, each in front of a stand-in drum. Drag to look round; the button
 * switches to night, when each desk's own small lamp lights its text.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { helpMark } from '../buildings/lecterns';
import { drumTexture } from '../buildings/prayerWheels';
import { THEME } from '../config/theme';
import { canvasTexture, glowTexture, stoneTexture } from '../core/textures';

const TITLE = '大轉經輪';
const LINES = ['每轉一圈，如誦輪中萬遍真言', '登階排隊 · 快速連按轉輪 · 按 Q 下輪', '順時針而轉，功德無量'];
const SERIF = '"Noto Serif TC", "Songti TC", serif';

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
const hemi = new THREE.HemisphereLight(0xdcecff, 0x6b6250, 1.3);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.position.set(-8, 14, 10);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(2048);
Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 8, bottom: -8, near: 1, far: 50 });
scene.add(hemi, sun);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
camera.position.set(0, 2.6, 7.2);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.9, 0);
controls.enableDamping = true;

// the paving, and behind each desk a stand-in for the wheel's drum (the mantra in gold on red)
const paveTex = stoneTexture();
paveTex.wrapS = paveTex.wrapT = THREE.RepeatWrapping;
paveTex.repeat.set(10, 4);
const pave = new THREE.Mesh(new THREE.PlaneGeometry(30, 12).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: paveTex, color: THEME.pavedStone, roughness: 0.95 }));
pave.receiveShadow = true;
scene.add(pave);
const drumMat = new THREE.MeshStandardMaterial({ map: drumTexture(), metalness: 0.4, roughness: 0.45 });
const gold = new THREE.MeshStandardMaterial({ color: THEME.goldLeaf, metalness: 0.75, roughness: 0.35 });

// a lamp per desk, lit at night (its glow, and a small real light on the text)
const lamps: { light: THREE.PointLight; glow: THREE.Sprite }[] = [];
const lamp = (g: THREE.Group, x: number, y: number, z: number) => {
  const light = new THREE.PointLight(0xffd9a8, 0, 3.2, 1.6);
  light.position.set(x, y, z);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffcf8a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.position.set(x, y, z);
  glow.scale.setScalar(0.5);
  g.add(light, glow);
  lamps.push({ light, glow });
};

/** The explanation, horizontal (a plaque or a page) or vertical (a hanging board), in gold on a dark ground or ink on paper. */
function textTex(w: number, h: number, opts: { bg: string; ink: string; title: string; vertical?: boolean; border?: string }) {
  return canvasTexture(w, h, (g) => {
    g.fillStyle = opts.bg;
    g.fillRect(0, 0, w, h);
    if (opts.border) {
      g.strokeStyle = opts.border;
      g.lineWidth = w * 0.012;
      g.strokeRect(w * 0.03, h * 0.03, w * 0.94, h * 0.94);
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (opts.vertical) {
      g.fillStyle = opts.title;
      g.font = `700 ${w * 0.16}px ${SERIF}`;
      [...TITLE].forEach((ch, i) => g.fillText(ch, w * 0.72, h * (0.14 + i * 0.13)));
      g.fillStyle = opts.ink;
      g.font = `500 ${w * 0.075}px ${SERIF}`;
      LINES.forEach((line, c) => [...line.replace(/[ ·，]/g, '')].slice(0, 14).forEach((ch, i) => g.fillText(ch, w * (0.46 - c * 0.15), h * (0.1 + i * 0.06))));
    } else {
      g.fillStyle = opts.title;
      g.font = `700 ${h * 0.2}px ${SERIF}`;
      g.fillText(TITLE, w / 2, h * 0.24);
      g.fillStyle = opts.ink;
      g.font = `500 ${h * 0.085}px ${SERIF}`;
      LINES.forEach((line, i) => g.fillText(line, w / 2, h * (0.5 + i * 0.15), w * 0.9));
    }
  });
}

/**
 * A huge question mark floating over a desk (where to ask): a glowing gold hook, stem and dot, about a metre tall,
 * bobbing and slowly turning, with a soft halo; it reads from across the court, by day or night.
 */
const marks: THREE.Group[] = [];
function questionMark() {
  const m = helpMark(); // (the game's own badge: see buildings/lecterns.ts)
  m.position.set(0, 2.25, 0);
  marks.push(m);
  return m;
}

const designs: { group: THREE.Group; name: string; note: string }[] = [];
const place = (name: string, note: string, build: (g: THREE.Group) => void) => {
  const g = new THREE.Group();
  build(g);
  g.traverse((o) => ((o as THREE.Mesh).isMesh && ((o.castShadow = true), (o.receiveShadow = true))));
  designs.push({ group: g, name, note });
};

// 1. 石座說明台: a waist-high stone pedestal, its top tilted toward you, a bronze plaque in gold
place('石座說明台', 'stone lectern', (g) => {
  const stone = new THREE.MeshStandardMaterial({ map: stoneTexture(), color: 0xb9b2a5, roughness: 0.95 });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.12, 0.55).translate(0, 0.06, 0), stone));
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.86, 0.36).translate(0, 0.55, 0), stone));
  const top = new THREE.Group();
  top.position.set(0, 1.0, 0);
  top.rotation.x = -0.52;
  top.add(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.07, 0.62), stone));
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.52).rotateX(-Math.PI / 2).translate(0, 0.037, 0), new THREE.MeshStandardMaterial({ map: textTex(1024, 650, { bg: '#2b2118', ink: '#d9b86a', title: '#f0d58a', border: '#a8823a' }), metalness: 0.5, roughness: 0.45 }));
  top.add(plaque);
  g.add(top);
  lamp(g, 0, 1.55, 0.35);
  g.add(questionMark());
});

// 2. 經案: a low red-lacquer reading table, gold at the corners, an open folded book on it
place('紅漆經案', 'lacquer scripture table', (g) => {
  const lacquer = new THREE.MeshStandardMaterial({ color: 0x8e1d17, roughness: 0.35, metalness: 0.05 });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.6).translate(0, 0.78, 0), lacquer));
  for (const [x, z] of [[-0.5, -0.25], [0.5, -0.25], [-0.5, 0.25], [0.5, 0.25]]) {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.78, 0.07).translate(x, 0.39, z), lacquer));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.1).translate(x, 0.82, z), gold)); // (the corner fittings)
  }
  g.add(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.05, 0.05).translate(0, 0.62, -0.25), lacquer), new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.05, 0.05).translate(0, 0.62, 0.25), lacquer));
  const pageTex = textTex(1024, 512, { bg: '#f1e6cb', ink: '#3a2416', title: '#7a1f16' });
  for (const s of [-1, 1]) { // the two halves of the open book, each its half of the page
    const tex = pageTex.clone();
    tex.repeat.set(0.5, 1);
    tex.offset.set(s < 0 ? 0 : 0.5, 0);
    tex.needsUpdate = true;
    const half = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42).rotateX(-Math.PI / 2).translate((s * 0.42) / 2, 0, 0), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    const cover = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.012, 0.44).translate((s * 0.44) / 2, -0.008, 0), new THREE.MeshStandardMaterial({ color: 0x24305a, roughness: 0.8 }));
    const leaf = new THREE.Group();
    leaf.add(cover, half);
    leaf.position.set(0, 0.84, 0);
    leaf.rotation.set(-0.18, 0, -s * 0.12);
    g.add(leaf);
  }
  lamp(g, 0.45, 1.05, 0.1);
});

// 3. 告示牌: an upright board on two posts under a little tiled roof, the text written top to bottom
place('告示牌', 'roofed notice board', (g) => {
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a2214, roughness: 0.6 });
  for (const s of [-1, 1]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.0, 10).translate(s * 0.55, 1.0, 0), wood));
  g.add(new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.15, 0.05).translate(0, 1.2, -0.01), wood));
  g.add(new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.05).translate(0, 1.2, 0.017), new THREE.MeshStandardMaterial({ map: textTex(600, 700, { bg: '#efe3c8', ink: '#3a2416', title: '#7a1f16', vertical: true, border: '#7a1f16' }), roughness: 0.8 })));
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 1.4, 4).rotateZ(Math.PI / 2).scale(1, 0.45, 1).translate(0, 1.95, 0), new THREE.MeshStandardMaterial({ color: THEME.roof, roughness: 0.75, flatShading: true }));
  g.add(roof);
  lamp(g, 0, 1.78, 0.25);
});

// 4. 蓮座銅牌: a round bronze plaque on a carved lotus plinth, the mantra round its rim
place('蓮座銅牌', 'bronze plaque on a lotus', (g) => {
  const bronze = new THREE.MeshStandardMaterial({ color: 0x6b5434, metalness: 0.75, roughness: 0.4 });
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.14, 24).translate(0, 0.07, 0), new THREE.MeshStandardMaterial({ map: stoneTexture(), color: 0xb9b2a5, roughness: 0.95 })));
  for (let i = 0; i < 12; i++) { // the lotus petals, two rows
    const a = (i / 12) * Math.PI * 2;
    const petal = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8).scale(0.7, 1.3, 0.35), gold);
    petal.position.set(Math.cos(a) * 0.26, 0.28, Math.sin(a) * 0.26);
    petal.rotation.set(0, -a + Math.PI / 2, 0.35);
    g.add(petal);
  }
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.6, 12).translate(0, 0.55, 0), bronze));
  const disc = new THREE.Group();
  disc.position.set(0, 1.12, 0);
  disc.rotation.x = -0.35;
  disc.add(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 40).rotateX(Math.PI / 2), bronze));
  const face = canvasTexture(1024, 1024, (c) => {
    c.fillStyle = '#3a2c1a';
    c.beginPath();
    c.arc(512, 512, 500, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#c9a24a';
    c.lineWidth = 10;
    c.beginPath();
    c.arc(512, 512, 430, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = '#e6c46e';
    c.font = `700 62px ${SERIF}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    [...'唵嘛呢叭咪吽唵嘛呢叭咪吽'].forEach((ch, i) => { const a = (i / 12) * Math.PI * 2 - Math.PI / 2; c.save(); c.translate(512 + Math.cos(a) * 468, 512 + Math.sin(a) * 468); c.rotate(a + Math.PI / 2); c.fillText(ch, 0, 0); c.restore(); });
    c.font = `700 120px ${SERIF}`;
    c.fillText(TITLE, 512, 380);
    c.font = `500 44px ${SERIF}`;
    LINES.forEach((line, i) => c.fillText(line, 512, 540 + i * 80, 720));
  });
  disc.add(new THREE.Mesh(new THREE.CircleGeometry(0.4, 40).translate(0, 0, 0.026), new THREE.MeshStandardMaterial({ map: face, metalness: 0.45, roughness: 0.5 })));
  g.add(disc);
  lamp(g, 0, 1.75, 0.35);
});

// in a row, each before its stand-in drum, with a name tag under it
const tags: HTMLElement[] = [];
designs.forEach((d, i) => {
  const x = (i - (designs.length - 1) / 2) * 3.4;
  d.group.position.set(x, 0, 0.6);
  scene.add(d.group);
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2.4, 40), [drumMat, gold, gold]);
  drum.position.set(x, 1.6, -2.2);
  drum.castShadow = true;
  scene.add(drum, new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.5, 0.4, 40).translate(x, 0.2, -2.2), new THREE.MeshStandardMaterial({ color: 0x9a958a, roughness: 0.9 })));
  const tag = document.createElement('div');
  tag.className = 'tag';
  tag.innerHTML = `${i + 1}. ${d.name}<small>${d.note}</small>`;
  document.body.append(tag);
  tags.push(tag);
});
camera.position.set(0, 3.2, 11);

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
  for (const l of lamps) (l.light.intensity = night ? 4 : 0), (l.glow.material.opacity = night ? 0.8 : 0);
};

const v = new THREE.Vector3();
const resize = () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const time = clock.getElapsedTime();
  for (const m of marks) {
    m.position.y = 2.25 + Math.sin(time * 1.6) * 0.08; // (a gentle bob)
  }
  controls.update();
  renderer.render(scene, camera);
  designs.forEach((d, i) => {
    v.copy(d.group.position).setY(-0.05).project(camera);
    tags[i].style.left = `${((v.x + 1) / 2) * innerWidth}px`;
    tags[i].style.top = `${((1 - v.y) / 2) * innerHeight + 8}px`;
    tags[i].style.display = v.z < 1 ? '' : 'none';
  });
});
