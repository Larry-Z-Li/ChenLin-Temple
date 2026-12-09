import * as THREE from 'three';
import { glowTexture } from '../core/textures';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { assetUrl } from '../content/manifest';
import { modelLoader } from '../core/modelLoader';

/** The lotus throne (the Kalachakra statue's own, made small): as it was made, 1.9 m across and 0.425 tall; drawn 0.85 of that (1.6 m across: asked bigger, from 1.05), its top 0.19 above the seat's foot (the figure is placed 0.17 up);
 * there's no floor in the void, so the bigger seat hangs lower rather than lifting you. */
const SEAT_H = 0.425, SEAT_SCALE = 0.85, SEAT_TOP = 0.19;
/** Where the seat's underside is, for a seat whose foot is at `y` (the light pooled under it goes there). */
export const lotusUnder = (y: number) => y + SEAT_TOP - SEAT_H * SEAT_SCALE;
let seat: Promise<THREE.Object3D> | null = null;
/** The lotus throne's model, fetched once (also ahead of time, as the deity's view opens: preloadLotusSeat). */
const seatModel = () => (seat ??= new Promise<THREE.Object3D>((ok, no) => modelLoader().load(assetUrl('models', 'lotus-seat.glb'), (g: GLTF) => ok(g.scene), undefined, no)).catch((e) => ((seat = null), Promise.reject(e))));
export const preloadLotusSeat = () => void seatModel().catch(() => {});

/** The star over you in the void: this far over the top of your head, and its size (metres, its rays and halo included). */
export const STAR_ABOVE = 3;
const STAR_SIZE = 1.3;
const STAR_VERT = /* glsl */ `
  attribute float aSize, aPhase; attribute vec3 aColor;
  uniform float uTime, uFade, uHalfH;
  varying vec3 vColor; varying float vA;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float tw = 0.86 + 0.14 * sin(uTime * (0.8 + aPhase) + aPhase * 7.0);
    vColor = aColor; vA = uFade * tw;
    gl_PointSize = aSize * projectionMatrix[1][1] * uHalfH / -mv.z * (0.94 + 0.06 * tw);
  }`;
const STAR_FRAG = /* glsl */ `
  uniform sampler2D map; varying vec3 vColor; varying float vA;
  void main() { gl_FragColor = vec4(vColor, texture2D(map, gl_PointCoord).a * vA); }`;
/** A star: a bright point in a soft halo, with four long fine rays and four short ones between (white; tinted per star). */
function starTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.05, 'rgba(255,255,255,0.95)'); r.addColorStop(0.14, 'rgba(255,255,255,0.4)');
  r.addColorStop(0.38, 'rgba(255,255,255,0.09)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'lighter';
  for (const [turn, reach, alpha] of [[0, 60, 0.8], [Math.PI / 2, 60, 0.8], [Math.PI / 4, 30, 0.4], [-Math.PI / 4, 30, 0.4]] as const) {
    g.save();
    g.translate(64, 64);
    g.rotate(turn);
    const l = g.createLinearGradient(-reach, 0, reach, 0);
    l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(0.5, `rgba(255,255,255,${alpha})`); l.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = l;
    g.fillRect(-reach, -1.5, reach * 2, 3);
    g.restore();
  }
  return new THREE.CanvasTexture(c);
}

const SKY_VERT = /* glsl */ `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SKY_FRAG = /* glsl */ `
  uniform float uOpacity; varying vec3 vDir;
  void main() {
    float y = normalize(vDir).y;
    vec3 deep = vec3(0.012, 0.012, 0.05), band = vec3(0.07, 0.05, 0.22), top = vec3(0.0, 0.0, 0.012);
    vec3 c = mix(band, top, smoothstep(-0.15, 0.85, y));
    c = mix(c, deep, smoothstep(-0.2, -0.9, y));
    gl_FragColor = vec4(c, uOpacity);
  }`;

/**
 * The other dimension the cultivation happens in: a scene of its own (the camera is the world's) holding a deep indigo sky,
 * three shells of stars that drift at their own speeds (so the camera's pan shows parallax), a few faint nebula clouds, a
 * soft glow under each figure, and a clone of the statue (it shares the real one's geometry and materials). Drawn by game.ts
 * over the world while it dissolves, and alone once it has gone.
 */
export class VoidWorld {
  readonly scene = new THREE.Scene();
  private disposables: { dispose(): void }[] = [];
  private fades: { m: THREE.Material & { opacity: number }; max: number }[] = [];
  private sky: THREE.Mesh;
  private skyU = { uOpacity: { value: 0 } };
  private shells: THREE.Points[] = [];
  private haze: THREE.Sprite[] = [];
  private clone: THREE.Object3D | null = null;
  /** The lotus the figure sits on (its parts fade with it): the drawn one until the model comes, then the model. */
  private lotus: THREE.Mesh[] = [];
  private seatA = 0;
  private gone = false;
  private key = new THREE.DirectionalLight(0xffe6c8, 3.2);
  private rim = new THREE.DirectionalLight(0x6a7cff, 0.9);
  private center = new THREE.Vector3();
  private glow = new THREE.PointLight(0xffd9a0, 40, 14, 2);
  private time = 0;
  /** The big bright star over you (addStar): its uniforms, and the wide soft glow round it. */
  private starU = { uTime: { value: 0 }, uFade: { value: 0 }, uHalfH: { value: 400 }, map: { value: null as THREE.Texture | null } };
  private starGlow: THREE.SpriteMaterial | null = null;

  constructor(env: THREE.Texture | null) {
    const sc = this.scene;
    if (env) (sc.environment = env), (sc.environmentIntensity = 1.5); // (the world's sky map: the statue's gold and metal take their look from it; at night the world's is turned down, this is not)
    sc.add(new THREE.HemisphereLight(0x9aa4ff, 0x20182e, 1.1), this.key, this.rim, this.glow);
    const sg = new THREE.SphereGeometry(500, 24, 16), sm = new THREE.ShaderMaterial({ uniforms: this.skyU, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, transparent: true, depthWrite: false }); // (depth-tested: a transparent thing is drawn after every opaque one whatever its renderOrder, so untested it painted over the statue, and the stars, which are tested, left a black figure)
    this.sky = new THREE.Mesh(sg, sm);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    sc.add(this.sky);
    this.disposables.push(sg, sm);
    // stars: near, middle and far shells (sized in pixels, so a far one isn't a speck)
    const touch = document.body.classList.contains('touch');
    const shells: [number, number, number, number, number][] = [[touch ? 200 : 320, 14, 34, 3.6, 0.012], [touch ? 420 : 750, 34, 80, 2.5, 0.006], [touch ? 700 : 1400, 80, 200, 1.7, 0.002], [touch ? 600 : 1200, 200, 320, 1.2, 0.001]]; // (asked more: ~2,900 on desktop, ~1,900 on phones; one draw a shell)
    for (const [n, r0, r1, px, speed] of shells) {
      const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), c = new THREE.Color();
      for (let i = 0; i < n; i++) {
        const u = Math.random() * 2 - 1, a = Math.random() * 6.2832, r = r0 + Math.random() * (r1 - r0), q = Math.sqrt(1 - u * u);
        pos.set([Math.cos(a) * q * r, u * r, Math.sin(a) * q * r], i * 3);
        const k = Math.random();
        c.setHSL(k < 0.7 ? 0.62 : k < 0.9 ? 0.1 : 0.85, 0.5, 0.72 + Math.random() * 0.25);
        col.set([c.r, c.g, c.b], i * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const m = new THREE.PointsMaterial({ size: px, sizeAttenuation: false, map: glowTexture(), vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
      const p = new THREE.Points(g, m);
      p.frustumCulled = false;
      p.userData.speed = speed;
      this.shells.push(p);
      sc.add(p);
      this.disposables.push(g, m);
      this.fades.push({ m, max: 1 });
    }
    // faint nebula haze: big tinted glows far out (a soft glow stretched wide reads as cloud)
    const hazes: [number, number, number, number, number][] = [[0x4a3cff, 150, -60, 30, 0.16], [0xb04aa0, 160, 100, 20, 0.1], [0x2a8cc8, 140, -120, -60, 0.1], [0x6a4cd8, 190, 40, -150, 0.13], [0x3a5cff, 170, -140, 110, 0.1]];
    for (const [color, size, x, z, max] of hazes) {
      const m = new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
      const sp = new THREE.Sprite(m);
      sp.scale.set(size, size * 0.7, 1);
      sp.position.set(x, 10 + (x + z) * 0.1, z);
      this.haze.push(sp);
      sc.add(sp);
      this.disposables.push(m);
      this.fades.push({ m, max });
    }
  }

  /**
   * A lotus seat under the seated figure, its base at `y` (asked for in place of the hall's cushion): a gold base, two
   * rings of petals, pale pink, the outer ones leaning out wide and the inner ones more upright, and the seed pod in the
   * middle, gold, as wide as the crossed legs, that the figure sits on (its top 0.19 up: the figure is placed 0.17 up, as on
   * the cushion), the petals all below its rim.
   */
  addLotus(x: number, y: number, z: number) {
    const gold = new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.65, roughness: 0.35, emissive: 0x1a1204, transparent: true });
    const lathe = (pts: number[][]) => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), 32);
    const base = lathe([[0, 0], [0.46, 0], [0.5, 0.02], [0.47, 0.042], [0.42, 0.055], [0, 0.055]]);
    const pod = lathe([[0, 0.06], [0.33, 0.06], [0.375, 0.12], [0.37, 0.17], [0.32, 0.19], [0, 0.195]]); // (as wide as the crossed legs)
    // a petal: an egg drawn to a point at its tip and cupped, its foot at the origin, `len` long
    const petal = (w: number, len: number, lean: number, ring: number, h: number, at: number) => {
      const g = new THREE.SphereGeometry(1, 12, 10), pos = g.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i), up = Math.max(0, py);
        const nx = px * (1 - 0.55 * up ** 1.4);
        pos.setXYZ(i, nx * w, (py + 1) * 0.5 * len, pz * 0.02 - 0.6 * w * nx * nx); // (its edges curled in, toward the middle)
      }
      g.computeVertexNormals();
      return g.rotateX(lean).translate(0, h, ring).rotateY(at);
    };
    const ring = (n: number, w: number, len: number, lean: number, r: number, h: number, turn: number) =>
      mergeGeometries(Array.from({ length: n }, (_, i) => petal(w, len, lean, r, h, ((i + turn) / n) * Math.PI * 2)));
    // (the petals under the seat's level, round the pod: the legs rest on the pod, not among them)
    const outer = ring(18, 0.072, 0.23, 1.12, 0.37, 0.035, 0), inner = ring(16, 0.068, 0.2, 0.72, 0.3, 0.055, 0.5);
    const pink = new THREE.MeshStandardMaterial({ color: 0xec9fb4, roughness: 0.55, emissive: 0x3a1622, side: THREE.DoubleSide, transparent: true });
    const pale = new THREE.MeshStandardMaterial({ color: 0xf6c6d3, roughness: 0.5, emissive: 0x3a2228, side: THREE.DoubleSide, transparent: true });
    const parts = [new THREE.Mesh(base, gold), new THREE.Mesh(outer, pink), new THREE.Mesh(inner, pale), new THREE.Mesh(pod, gold)];
    const g = new THREE.Group();
    g.add(...parts);
    const k = SEAT_SCALE / 0.55; // (drawn at the size the model first had; grown with it, its top kept where you sit)
    g.scale.setScalar(k);
    g.position.set(x, y + 0.195 * (1 - k), z);
    this.scene.add(g);
    this.lotus = parts;
    this.disposables.push(base, pod, outer, inner, gold, pink, pale);
    // the lotus throne itself (assets/models/lotus-seat.glb: the Kalachakra statue's own, made small): in place of the
    // drawn one once it has come, its gold top where the figure sits
    seatModel().then((src) => {
      if (this.gone) return;
      const m = src.clone(true), own: THREE.Mesh[] = [];
      m.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const c = (mesh.material as THREE.Material).clone(); // (its own, to fade)
        c.transparent = true;
        mesh.material = c;
        this.disposables.push(c);
        own.push(mesh);
      });
      m.scale.setScalar(SEAT_SCALE);
      m.position.set(x, lotusUnder(y), z); // (its top where the drawn seed pod's is)
      this.scene.add(m);
      g.visible = false;
      this.lotus = own;
      this.setSeat(this.seatA);
    }, () => {}); // (not come: the drawn one stays)
  }

  /**
   * One big bright star at `at` (asked in place of the Big Dipper): a point sized in metres, with its rays, slowly
   * twinkling, and a wide soft glow round it. The light comes down from it into your brow (cultivationLight.ts: setSky).
   */
  addStar(at: THREE.Vector3) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([at.x, at.y, at.z], 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute([STAR_SIZE], 1));
    g.setAttribute('aPhase', new THREE.Float32BufferAttribute([0.3], 1));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute([1, 0.97, 0.9], 3));
    const tex = starTexture();
    this.starU.map.value = tex;
    const m = new THREE.ShaderMaterial({ uniforms: this.starU, vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const star = new THREE.Points(g, m);
    star.frustumCulled = false;
    star.renderOrder = 5;
    const half = new THREE.Vector2();
    star.onBeforeRender = (r) => void (this.starU.uHalfH.value = r.getDrawingBufferSize(half).y / 2);
    const gm = (this.starGlow = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xdfe6ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    const glow = new THREE.Sprite(gm);
    glow.position.copy(at);
    glow.scale.setScalar(STAR_SIZE * 2.6);
    glow.renderOrder = 4;
    this.scene.add(glow, star);
    this.disposables.push(g, m, tex, gm);
  }

  /** A clone of the real statue where it stands (geometry and materials shared: nothing of it is disposed here). */
  addStatue(src: THREE.Object3D) {
    src.updateWorldMatrix(true, false);
    const c = (this.clone = src.clone(true));
    c.matrixAutoUpdate = false;
    c.matrix.copy(src.matrixWorld);
    c.matrixWorldNeedsUpdate = true;
    c.visible = false;
    this.scene.add(c);
  }

  /** Where it all is: the picture's middle (stars and haze centre on it), the two feet, which way they face; a soft glow under each. */
  setStage(focus: THREE.Vector3, deityFoot: THREE.Vector3, hgt: number, kneelFoot: THREE.Vector3, yaw: number) {
    this.center.copy(focus);
    for (const o of this.haze) o.position.add(focus);
    this.sky.position.copy(focus);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    this.key.position.set(focus.x + fx * 6 - fz * 5, focus.y + 8, focus.z + fz * 6 + fx * 5);
    this.key.target.position.copy(focus);
    this.rim.position.set(focus.x - fx * 6 + fz * 4, focus.y + 3, focus.z - fz * 6 - fx * 4);
    this.rim.target.position.copy(focus);
    this.scene.add(this.key.target, this.rim.target);
    this.glow.position.set(deityFoot.x + fx * 2.2, deityFoot.y + hgt * 0.7, deityFoot.z + fz * 2.2); // (a warm light close in front, so the gold glows gently)
    const pool = (at: THREE.Vector3, r: number, color: number, max: number) => {
      const m = new THREE.MeshBasicMaterial({ map: glowTexture(), color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
      const g = new THREE.PlaneGeometry(1, 1), mesh = new THREE.Mesh(g, m);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.copy(at);
      mesh.scale.set(r * 2, r * 2, 1);
      this.scene.add(mesh);
      this.disposables.push(m, g);
      this.fades.push({ m, max });
    };
    pool(deityFoot, Math.max(2.2, hgt * 0.8), 0xb8c4ff, 0.5);
    pool(kneelFoot, 1.5, 0x9aa8ff, 0.45);
  }

  /** The lotus comes and goes with the figure on it. */
  setSeat(a: number) {
    this.seatA = a;
    for (const m of this.lotus) ((m.material as THREE.Material).opacity = a, (m.visible = a > 0.01));
  }

  /** `k` 0 → 1: how much of the void has come in (the sky, the stars, the glows; the statue clone shows throughout). */
  update(dt: number, k: number) {
    this.time += dt;
    this.skyU.uOpacity.value = k;
    const tw = 0.9 + 0.1 * Math.sin(this.time * 1.3);
    this.fades.forEach((f, i) => (f.m.opacity = k * f.max * (i < 3 ? tw : 1)));
    // the star comes in after the sky (a little behind it), twinkling
    this.starU.uTime.value = this.time;
    this.starU.uFade.value = k * k;
    if (this.starGlow) this.starGlow.opacity = 0.35 * k * k * (0.9 + 0.1 * Math.sin(this.time * 0.9));
    for (const s of this.shells) {
      s.rotation.y += dt * s.userData.speed;
      s.position.copy(this.center);
    }
    if (this.clone) this.clone.visible = k > 0.001; // (from the first moment: the sky comes in over the whole world, the real statue too, and it dimmed for half a second before its copy showed; the copy stands exactly on it)
  }

  dispose() {
    this.gone = true;
    this.scene.clear();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.clone = null;
  }
}
