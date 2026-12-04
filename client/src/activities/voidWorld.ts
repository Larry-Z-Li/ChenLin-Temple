import * as THREE from 'three';
import { glowTexture } from '../core/textures';
import { THEME } from '../config/theme';
import { CUSHION_PROFILE } from '../buildings/cushion';
import { mat } from '../buildings/materials';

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
  private cushion: THREE.Mesh[] = [];
  private key = new THREE.DirectionalLight(0xffe6c8, 3.2);
  private rim = new THREE.DirectionalLight(0x6a7cff, 0.9);
  private center = new THREE.Vector3();
  private glow = new THREE.PointLight(0xffd9a0, 40, 14, 2);
  private time = 0;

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

  /** The hall's own cushion (the same profile, colours and gold ring) under the seated figure; its base at `y`. */
  addCushion(x: number, y: number, z: number) {
    const body = new THREE.Mesh(new THREE.LatheGeometry(CUSHION_PROFILE.map(([r, h]) => new THREE.Vector2(r, h)), 28), mat(THEME.cushion, { roughness: 0.95 }).clone());
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.018, 6, 28).rotateX(Math.PI / 2), mat(THEME.cushionTop, { roughness: 0.7 }).clone());
    ring.position.y = 0.222;
    const g = new THREE.Group();
    g.add(body, ring);
    g.position.set(x, y, z);
    this.scene.add(g);
    this.cushion = [body, ring];
    for (const m of this.cushion) (m.material as THREE.Material).transparent = true;
    this.disposables.push(body.geometry, ring.geometry, body.material as THREE.Material, ring.material as THREE.Material);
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

  /** The cushion comes and goes with the figure on it. */
  setCushion(a: number) {
    for (const m of this.cushion) ((m.material as THREE.Material).opacity = a, (m.visible = a > 0.01));
  }

  /** `k` 0 → 1: how much of the void has come in (the sky, the stars, the glows; the statue clone shows throughout). */
  update(dt: number, k: number) {
    this.time += dt;
    this.skyU.uOpacity.value = k;
    const tw = 0.9 + 0.1 * Math.sin(this.time * 1.3);
    this.fades.forEach((f, i) => (f.m.opacity = k * f.max * (i < 3 ? tw : 1)));
    for (const s of this.shells) {
      s.rotation.y += dt * s.userData.speed;
      s.position.copy(this.center);
    }
    if (this.clone) this.clone.visible = k > 0.001; // (from the first moment: the sky comes in over the whole world, the real statue too, and it dimmed for half a second before its copy showed; the copy stands exactly on it)
  }

  dispose() {
    this.scene.clear();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.clone = null;
  }
}
