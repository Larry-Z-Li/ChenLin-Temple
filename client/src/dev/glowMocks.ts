/**
 * Dev page (http://localhost:5173/glow-mocks.html): six looks for the light round a deity statue, side by side on six
 * copies of the Amitabha model. The button switches to night. Everything is cheap: sprites, Points, one shader term.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { initModelLoading, modelLoader } from '../core/modelLoader';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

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
camera.position.set(0, 4.2, 20);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 1.5, 0);
controls.enableDamping = true;
scene.add(new THREE.Mesh(new THREE.PlaneGeometry(80, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8c8678, roughness: 1 })));

const gold = new THREE.MeshStandardMaterial({ color: 0xf2c75a, metalness: 0.7, roughness: 0.3, emissive: 0xffa930, emissiveIntensity: 0.05, side: THREE.DoubleSide });
const plinthMat = new THREE.MeshStandardMaterial({ color: 0x6b1f1a, roughness: 0.6 });
const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m);

// night factor 0 (day) .. 1 (night), eased
let night = false, nk = 0;
const rimUniform = { value: 0.25 };

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** The game's glowTexture (core/textures.ts). */
const glowTex = canvasTex(64, 64, (g) => {
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,240,200,0.8)');
  grd.addColorStop(1, 'rgba(255,220,150,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
});
/** Fan of tapered rays fading outwards. */
const rayTex = canvasTex(512, 512, (g) => {
  g.translate(256, 256);
  const n = 24;
  for (let i = 0; i < n; i++) {
    const long = i % 2 === 0, len = long ? 250 : 170, w = long ? 0.11 : 0.07;
    g.save();
    g.rotate((i / n) * Math.PI * 2 + 0.1 * (i % 3));
    const grd = g.createLinearGradient(40, 0, len, 0);
    grd.addColorStop(0, 'rgba(255,225,150,0.75)');
    grd.addColorStop(1, 'rgba(255,200,110,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(40, -len * w * 0.25); g.lineTo(len, 0); g.lineTo(40, len * w * 0.25);
    g.closePath(); g.fill();
    g.restore();
  }
  const core = g.createRadialGradient(0, 0, 0, 0, 0, 120);
  core.addColorStop(0, 'rgba(255,225,150,0.45)'); core.addColorStop(1, 'rgba(255,200,110,0)');
  g.fillStyle = core; g.fillRect(-256, -256, 512, 512);
});
/** Ring (peak at 0.62 of radius) with soft falloff. */
const ringTex = canvasTex(256, 256, (g) => {
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, 'rgba(255,215,140,0.25)');
  grd.addColorStop(0.5, 'rgba(255,215,140,0.3)');
  grd.addColorStop(0.62, 'rgba(255,240,190,0.9)');
  grd.addColorStop(0.75, 'rgba(255,205,120,0.25)');
  grd.addColorStop(1, 'rgba(255,190,100,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
});

const additive = (map: THREE.Texture | null, opacity: number, color = 0xffd98a) =>
  new THREE.SpriteMaterial({ map, color, transparent: true, opacity, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });

// ---------------------------------------------------------------- designs
type Ctx = { g: THREE.Group; m: THREE.Object3D; H: number; hx: number; headY: number; headR: number; back: number; top: number; z: number; phase: number };
/** Each design adds its things to ctx.g and returns a per-frame update (t seconds, n night 0..1). */
type Design = { name: string; note: string; build: (c: Ctx) => (t: number, n: number) => void };

const designs: Design[] = [
  {
    name: '今天', note: 'today: head glow',
    build({ g, H, hx, top, z, phase }) {
      const head = new THREE.Vector3(hx, top - 0.09 * H, z), behind = 0.08 * H, size = H * 0.95;
      const mat = additive(glowTex, 0.18);
      const glow = new THREE.Sprite(mat), w = new THREE.Vector3(), toEye = new THREE.Vector3(), headW = new THREE.Vector3(), inv = new THREE.Matrix4();
      glow.position.copy(head);
      glow.scale.setScalar(size);
      let ready = false, base = 0.18;
      glow.onBeforeRender = (_r, _s, camera) => {
        if (!ready) { g.updateWorldMatrix(true, false); headW.copy(head).applyMatrix4(g.matrixWorld); inv.copy(g.matrixWorld).invert(); ready = true; }
        toEye.setFromMatrixPosition(camera.matrixWorld).sub(headW).normalize();
        glow.position.copy(w.copy(headW).addScaledVector(toEye, -behind)).applyMatrix4(inv);
        const breath = Math.sin((performance.now() / 1000) * 1.25 + phase);
        mat.opacity = base * (0.72 + 0.28 * breath);
        glow.scale.setScalar(size * (1 + 0.07 * breath));
        glow.updateMatrixWorld();
      };
      g.add(glow);
      return (_t, n) => { base = 0.18 + 0.22 * n; };
    },
  },
  {
    name: '身光', note: 'body aura',
    build({ g, H, hx, back, phase }) {
      const mat = additive(glowTex, 0.12, 0xffcf80);
      const s = new THREE.Sprite(mat);
      s.position.set(hx, H * 0.5, back - 0.15);
      g.add(s);
      return (t, n) => {
        const b = Math.sin(t * 0.8 + phase);
        mat.opacity = (0.12 + 0.2 * n) * (0.8 + 0.2 * b);
        s.scale.set(H * 0.85 * (1 + 0.03 * b), H * 1.3 * (1 + 0.03 * b), 1);
      };
    },
  },
  {
    name: '光環', note: 'ring of light',
    build({ g, hx, headY, headR, back, phase }) {
      const grp = new THREE.Group();
      grp.position.set(hx, headY, back - 0.06);
      const R = headR * 1.1;
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xffeab0, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      grp.add(mesh(new THREE.TorusGeometry(R, 0.018, 8, 80), ringMat));
      const bloom = additive(ringTex, 0.5, 0xffffff);
      const bs = new THREE.Sprite(bloom);
      bs.scale.setScalar(R * 2 / 0.62 * 1.0);
      bs.position.z = -0.01;
      const inner = additive(glowTex, 0.14);
      const is = new THREE.Sprite(inner);
      is.scale.setScalar(R * 1.8);
      is.position.z = -0.02;
      grp.add(bs, is);
      g.add(grp);
      return (t, n) => {
        const b = Math.sin(t * 1.0 + phase);
        ringMat.opacity = (0.35 + 0.5 * n) * (0.88 + 0.12 * b);
        bloom.opacity = (0.28 + 0.4 * n) * (0.85 + 0.15 * b);
        inner.opacity = (0.08 + 0.16 * n) * (0.85 + 0.15 * b);
      };
    },
  },
  {
    name: '放光', note: 'radiating rays',
    build({ g, hx, headY, headR, back, phase }) {
      const mat = new THREE.MeshBasicMaterial({ map: rayTex, color: 0xffffff, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      const p = mesh(new THREE.PlaneGeometry(headR * 6.4, headR * 6.4), mat);
      p.position.set(hx, headY, back - 0.08);
      const core = additive(glowTex, 0.1);
      const cs = new THREE.Sprite(core);
      cs.scale.setScalar(headR * 3);
      cs.position.set(hx, headY, back - 0.1);
      g.add(p, cs);
      return (t, n) => {
        p.rotation.z = -t * (Math.PI * 2) / 90; // one turn in 90 s
        mat.opacity = (0.2 + 0.4 * n) * (0.88 + 0.12 * Math.sin(t * 0.9 + phase));
        core.opacity = 0.08 + 0.12 * n;
      };
    },
  },
  {
    name: '金邊', note: 'rim light',
    build({ m }) {
      const seen = new Map<THREE.Material, THREE.Material>();
      m.traverse((o) => {
        const me = o as THREE.Mesh;
        if (!me.isMesh) return;
        const mats = (Array.isArray(me.material) ? me.material : [me.material]).map((src) => {
          let c = seen.get(src);
          if (!c) {
            c = src.clone();
            c.onBeforeCompile = (sh) => {
              sh.uniforms.uRim = rimUniform;
              sh.fragmentShader = 'uniform float uRim;\n' + sh.fragmentShader.replace(
                '#include <opaque_fragment>',
                'outgoingLight += vec3(1.0, 0.72, 0.28) * pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), 3.0) * uRim;\n#include <opaque_fragment>',
              );
            };
            c.customProgramCacheKey = () => 'rim';
            seen.set(src, c);
          }
          return c;
        });
        me.material = Array.isArray(me.material) ? mats : mats[0];
      });
      return (_t, n) => { rimUniform.value = 0.3 + 1.7 * n; };
    },
  },
  {
    name: '光塵', note: 'light motes',
    build({ g, H, hx, top, z, phase }) {
      const N = 48, pos = new Float32Array(N * 3), seed: number[][] = [];
      for (let i = 0; i < N; i++) seed.push([Math.random() * 6.28, 0.25 + Math.random() * 0.45, Math.random(), 0.04 + Math.random() * 0.05]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.PointsMaterial({ map: glowTex, color: 0xffd27a, size: 0.14, sizeAttenuation: true, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      const head = additive(glowTex, 0.06);
      const hs = new THREE.Sprite(head);
      hs.scale.setScalar(H * 0.6);
      hs.position.set(hx, top - 0.09 * H, z - 0.25);
      g.add(pts, hs);
      return (t, n) => {
        for (let i = 0; i < N; i++) {
          const [a, r, ph, sp] = seed[i], u = (ph + t * sp / H * 1.2) % 1;
          const ang = a + t * 0.15;
          pos[i * 3] = hx + Math.cos(ang) * r * H * 0.55 * (1 - 0.3 * u);
          pos[i * 3 + 1] = u * H * 1.1;
          pos[i * 3 + 2] = z + Math.sin(ang) * r * H * 0.4;
        }
        geo.attributes.position.needsUpdate = true;
        mat.opacity = 0.35 + 0.5 * n;
        head.opacity = (0.05 + 0.1 * n) * (0.85 + 0.15 * Math.sin(t * 1.25 + phase));
      };
    },
  },
];

// ---------------------------------------------------------------- statues
const SPACING = 5, STATUE_H = 3.2, PLINTH_TOP = 0.35;
const model = await modelLoader().loadAsync('/assets/models/amitabha.lod.glb');
const nameTags: HTMLElement[] = [], tagAt: THREE.Vector3[] = [], updaters: ((t: number, n: number) => void)[] = [];

designs.forEach((d, i) => {
  const x = (i - (designs.length - 1) / 2) * SPACING;
  const root = new THREE.Group();
  root.position.x = x;
  root.add(
    mesh(new THREE.BoxGeometry(1.7, 0.35, 1.5).translate(0, 0.175, 0), plinthMat),
    mesh(new THREE.BoxGeometry(1.76, 0.04, 1.56).translate(0, PLINTH_TOP + 0.02, 0), gold),
  );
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
  let back = Infinity, front = -Infinity;
  for (const q of pts) if (Math.abs(q.x - cx) < 0.08 * H && q.y > top - 0.16 * H) { back = Math.min(back, q.z); front = Math.max(front, q.z); }
  // head by proportion (the baked laurel ring is the highest thing on the centre line)
  let sx = 0, sn = 0;
  for (const q of pts) if (Math.abs(q.y - 0.78 * H) < 0.03 * H && Math.abs(q.x - cx) < 0.1 * H) { sx += q.x; sn++; }
  const hx = sn ? sx / sn : cx;
  updaters.push(d.build({ g, m, H, hx, headY: 0.78 * H, headR: 0.2 * H, back, top, z: (back + front) / 2, phase: i * 1.7 }));

  scene.add(root);
  const tag = document.createElement('div');
  tag.className = 'tag';
  tag.innerHTML = `${i + 1}. ${d.name}<small>${d.note}</small>`;
  document.body.append(tag);
  nameTags.push(tag);
  tagAt.push(new THREE.Vector3(x, -0.05, 1.0));
});

// ---------------------------------------------------------------- day / night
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
};

if (new URLSearchParams(location.search).has('night')) toggle.click(); // (?night opens at night)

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
  nk += ((night ? 1 : 0) - nk) * 0.15;
  const t = performance.now() / 1000;
  for (const u of updaters) u(t, nk);
  tagAt.forEach((p, i) => {
    v.copy(p).project(camera);
    nameTags[i].style.left = `${((v.x + 1) / 2) * innerWidth}px`;
    nameTags[i].style.top = `${((1 - v.y) / 2) * innerHeight}px`;
    nameTags[i].style.display = v.z < 1 ? '' : 'none';
  });
  renderer.render(scene, camera);
});
