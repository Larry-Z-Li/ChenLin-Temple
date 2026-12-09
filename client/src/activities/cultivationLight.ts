import * as THREE from 'three';
import { glowTexture } from '../core/textures';

const BEAM_VERT = /* glsl */ `
  uniform vec3 uA, uB; uniform float uW, uPulse;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = mix(uA, uB, uv.y);
    vec3 side = normalize(cross(normalize(uB - uA), cameraPosition - p));
    float w = uW * (0.8 + 0.35 * uPulse) * mix(0.55, 1.0, uv.y); // (finer at the brow it leaves, wider where it lands)
    p += side * (uv.x - 0.5) * 2.0 * w;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const BEAM_FRAG = /* glsl */ `
  uniform float uTime, uLen, uFade, uPulse;
  varying vec2 vUv;
  void main() {
    float x = abs(vUv.x - 0.5) * 2.0;
    float core = exp(-x * x * 16.0);
    float halo = exp(-x * x * 3.2);
    float flow = 0.55 + 0.45 * sin(vUv.y * uLen * 2.4 - uTime * 7.0);
    float flow2 = 0.5 + 0.5 * sin(vUv.y * uLen * 6.1 - uTime * 12.0 + 1.7);
    float ends = smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.93, vUv.y);
    float a = (core * (0.7 + 0.18 * flow) + halo * (0.2 + 0.08 * flow2)) * (0.65 + 0.35 * uPulse) * ends * uFade; // (its ripple kept low, asked: it had flickered)
    gl_FragColor = vec4(vec3(1.0, 0.985, 0.95) * a, a);
  }`;
const MOTE_VERT = /* glsl */ `
  attribute float aSeed;
  uniform vec3 uA, uB; uniform float uTime, uDpr, uW, uFade;
  varying float vA;
  void main() {
    float sp = 0.16 + 0.14 * fract(aSeed * 5.7);
    float t = fract(aSeed + uTime * sp);
    vec3 dir = normalize(uB - uA);
    vec3 side = normalize(cross(dir, cameraPosition - mix(uA, uB, 0.5)));
    vec3 up = cross(side, dir);
    float ang = aSeed * 97.0, r = (0.3 + 0.7 * fract(aSeed * 3.3)) * uW * 1.1;
    vec3 p = mix(uA, uB, t) + (side * cos(ang) + up * sin(ang)) * r;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    float e = sin(3.14159 * t);
    vA = e * uFade;
    gl_PointSize = (5.0 + 9.0 * fract(aSeed * 11.0)) * uDpr * (0.6 + 0.4 * e);
  }`;
const MOTE_FRAG = /* glsl */ `
  varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = pow(clamp(1.0 - d * 2.0, 0.0, 1.0), 1.6) * vA;
    gl_FragColor = vec4(vec3(1.0, 0.98, 0.93) * a, a);
  }`;

const add = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false } as const;

/**
 * The light of the cultivation, in the real hall: a pulsing, flowing line of white light from the deity's brow to yours (a
 * shader ribbon, a few motes drifting along it, a glow at each end); once it has come on fully, a finer stream of it runs
 * on down inside you from your brow to your navel and rests there, glowing (seen through the body: nothing hides it), and
 * a red dot is lit there, at the life gate.
 * Five draw calls, no textures of its own beyond the shared glow. `set` puts its ends where the two brows are, `setBelly`
 * the navel; `update` runs its pulse and takes its brightness (0 → 1).
 */
export class CultivationLight {
  readonly group = new THREE.Group();
  private time = 0;
  private uniforms = {
    uTime: { value: 0 }, uDpr: { value: Math.min(window.devicePixelRatio || 1, 2.5) },
    uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3(0, 0, 1) },
    uW: { value: 0.09 }, uLen: { value: 1 }, uFade: { value: 0 }, uPulse: { value: 1 },
  };
  /** The stream down inside you: its own ends and width, the rest as the beam's. */
  private down = {
    uTime: { value: 0 }, uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3(0, -1, 0) },
    uW: { value: 0.05 }, uLen: { value: 1 }, uFade: { value: 0 }, uPulse: { value: 1 },
  };
  private belly = new THREE.Vector3();
  private hasBelly = false;
  /** How far down it has run (0 → 1), from when the beam is full on. */
  private descend = 0;
  private outGlow: THREE.Sprite; private inGlow: THREE.Sprite; private bellyGlow: THREE.Sprite;
  /** The life gate (命門) at the navel: a red dot, its bright heart and a soft red halo, lit as the stream comes to rest there. */
  private flame: THREE.Sprite; private flameCore: THREE.Sprite; private lifeHalo: THREE.Sprite;
  /** Round all of you as you kneel, once the light is on (not your brow alone: asked); hidden by you where you stand before it. */
  private bodyGlow: THREE.Sprite;
  private bodyH = 0;
  /** From the star over you down to your brow (setSky): a finer beam of the same light, motes running down it, a glow where it leaves. */
  private sky = {
    uTime: { value: 0 }, uDpr: { value: Math.min(window.devicePixelRatio || 1, 2.5) }, uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3(0, -1, 0) },
    uW: { value: 0.07 }, uLen: { value: 1 }, uFade: { value: 0 }, uPulse: { value: 1 },
  };
  private hasSky = false;
  private skyGlow: THREE.Sprite;
  private disposables: { dispose(): void }[] = [];

  constructor() {
    const g = this.group;
    const bg = new THREE.PlaneGeometry(1, 1);
    const bm = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, ...add, depthTest: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(bg, bm);
    beam.frustumCulled = false;
    beam.renderOrder = 10;
    g.add(beam);
    const dm = new THREE.ShaderMaterial({ uniforms: this.down, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, ...add, depthTest: false, side: THREE.DoubleSide });
    const downBeam = new THREE.Mesh(bg, dm);
    downBeam.frustumCulled = false;
    downBeam.renderOrder = 10;
    g.add(downBeam);
    this.disposables.push(dm);
    const M = 70, ms = new Float32Array(M), mp = new Float32Array(M * 3);
    for (let i = 0; i < M; i++) ms[i] = (i + Math.random() * 0.8) / M;
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
    mg.setAttribute('aSeed', new THREE.BufferAttribute(ms, 1));
    const mm = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG, ...add, depthTest: false });
    const motes = new THREE.Points(mg, mm);
    motes.frustumCulled = false;
    motes.renderOrder = 11;
    g.add(motes);
    const mkGlow = (depthTest = false) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffffff, ...add, depthTest, opacity: 0, fog: false }));
      sp.renderOrder = 12;
      g.add(sp);
      this.disposables.push(sp.material);
      return sp;
    };
    this.outGlow = mkGlow();
    this.inGlow = mkGlow();
    this.bellyGlow = mkGlow();
    this.flame = mkGlow();
    this.flame.material.color.set(0xff1e10);
    this.flame.material.blending = THREE.NormalBlending; // (laid over the glow, not added to it: added, red on white light came out white, and it couldn't be seen)
    this.flame.renderOrder = 13;
    this.lifeHalo = mkGlow();
    this.lifeHalo.material.color.set(0xff3a20);
    this.lifeHalo.renderOrder = 12;
    this.flameCore = mkGlow();
    this.flameCore.material.color.set(0xffd7a8);
    this.flameCore.renderOrder = 14;
    this.bodyGlow = mkGlow(true);
    this.bodyGlow.material.color.set(0xfff0d8);
    this.bodyGlow.renderOrder = 9;
    const sm = new THREE.ShaderMaterial({ uniforms: this.sky, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, ...add, depthTest: false, side: THREE.DoubleSide });
    const skyBeam = new THREE.Mesh(bg, sm);
    skyBeam.frustumCulled = false;
    skyBeam.renderOrder = 10;
    const S = 26, ss = new Float32Array(S), sp = new Float32Array(S * 3);
    for (let i = 0; i < S; i++) ss[i] = (i + Math.random() * 0.8) / S;
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    sg.setAttribute('aSeed', new THREE.BufferAttribute(ss, 1));
    const smm = new THREE.ShaderMaterial({ uniforms: this.sky, vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG, ...add, depthTest: false });
    const skyMotes = new THREE.Points(sg, smm);
    skyMotes.frustumCulled = false;
    skyMotes.renderOrder = 11;
    g.add(skyBeam, skyMotes);
    this.skyGlow = mkGlow();
    this.skyGlow.material.color.set(0xe6ecff);
    this.disposables.push(bg, bm, mg, mm, sm, sg, smm);
    g.visible = false;
  }

  /** The deity's brow `a` and yours `b`, in the world. */
  set(a: THREE.Vector3, b: THREE.Vector3) {
    this.uniforms.uA.value.copy(a);
    this.uniforms.uB.value.copy(b);
    this.uniforms.uLen.value = a.distanceTo(b);
    this.outGlow.position.copy(a);
    this.inGlow.position.copy(b);
  }

  /** The star over you (in the world): the light comes straight down from it into your brow (call after `set`). */
  setSky(star: THREE.Vector3) {
    this.sky.uA.value.copy(star);
    this.sky.uB.value.copy(this.uniforms.uB.value);
    this.sky.uLen.value = star.distanceTo(this.uniforms.uB.value);
    this.skyGlow.position.copy(star);
    this.hasSky = true;
  }

  /** Your body's middle (in the world) and its height as you kneel: the glow round all of you. */
  setBody(c: THREE.Vector3, h: number) {
    this.bodyGlow.position.copy(c);
    this.bodyH = h;
  }

  /** Your navel (in the world): where the stream down from your brow comes to rest. */
  setBelly(c: THREE.Vector3) {
    this.belly.copy(c);
    this.hasBelly = true;
  }

  update(dt: number, fade: number) {
    this.group.visible = fade > 0.001;
    if (!this.group.visible) return;
    this.time += dt;
    const u = this.uniforms;
    u.uTime.value = this.time;
    const pulse = 0.5 + 0.1 * Math.sin(this.time * 1.6) + 0.02 * Math.sin(this.time * 4.1); // (a slow, shallow breath: 0.38–0.62, asked steadier; it had swung 0–1)
    u.uPulse.value = pulse;
    u.uFade.value = fade;
    this.outGlow.material.opacity = fade * (0.3 + 0.2 * pulse); // (about half what it was: asked, too bright in the void)
    this.inGlow.material.opacity = fade * (0.27 + 0.2 * pulse);
    this.outGlow.scale.setScalar(0.72 + 0.25 * pulse); // (the brows' glows smaller too: asked, too bright)
    this.inGlow.scale.setScalar(0.6 + 0.25 * pulse);
    // down inside you: it sets off once the beam is full on, takes a couple of seconds to reach the navel, and rests there
    // (on the way out it stays where it got to, fading with the rest)
    if (fade > 0.97) this.descend = Math.min(1, this.descend + dt / 2.2);
    else if (fade < 0.02) this.descend = 0;
    const k = this.hasBelly ? this.descend * this.descend * (3 - 2 * this.descend) : 0, d = this.down;
    d.uTime.value = this.time;
    d.uPulse.value = pulse;
    d.uA.value.copy(u.uB.value);
    d.uB.value.lerpVectors(u.uB.value, this.belly, Math.max(0.02, k));
    d.uLen.value = d.uA.value.distanceTo(d.uB.value);
    d.uFade.value = k > 0.01 ? fade : 0;
    this.bellyGlow.position.copy(d.uB.value); // (its head as it runs down, then the navel's glow)
    const dot = this.hasBelly ? Math.min(1, Math.max(0, (k - 0.8) / 0.2)) : 0;
    this.bellyGlow.material.opacity = k > 0.01 ? fade * (0.22 + 0.22 * k) * (0.7 + 0.3 * pulse) * (1 - 0.55 * dot) : 0; // (stepping back as the red dot is lit, so it reads)
    this.bellyGlow.scale.setScalar(0.45 + 0.35 * k + 0.2 * pulse);
    // the life gate: a red dot on the navel, a bright warm heart in it and a soft red halo round it, breathing a little,
    // lit as the stream arrives (asked a red dot; the small orange flame there before was too small and washed white)
    const lit = this.hasBelly ? fade * Math.min(1, Math.max(0, (k - 0.8) / 0.2)) : 0, t = this.time;
    const r = 0.085 * (1 + 0.07 * Math.sin(t * 2.3) + 0.03 * Math.sin(t * 7.1));
    this.flame.visible = this.flameCore.visible = this.lifeHalo.visible = lit > 0.01;
    this.flame.position.copy(this.belly);
    this.flame.scale.setScalar(r);
    this.flame.material.opacity = 0.95 * lit;
    this.flameCore.position.copy(this.belly);
    this.flameCore.scale.setScalar(r * 0.38);
    this.flameCore.material.opacity = 0.9 * lit;
    this.lifeHalo.position.copy(this.belly);
    this.lifeHalo.scale.setScalar(r * 3.2);
    this.lifeHalo.material.opacity = 0.32 * lit * (0.8 + 0.2 * pulse);
    const sk = this.sky;
    sk.uTime.value = this.time;
    sk.uPulse.value = pulse;
    sk.uFade.value = this.hasSky ? fade : 0;
    this.skyGlow.visible = this.hasSky;
    this.skyGlow.material.opacity = fade * (0.22 + 0.14 * pulse);
    this.skyGlow.scale.setScalar(0.6 + 0.18 * pulse); // (a glow round the star the light leaves)
    this.bodyGlow.material.opacity = this.bodyH ? fade * (0.17 + 0.05 * pulse) : 0; // (half what it was: asked, the glow round you less)
    this.bodyGlow.scale.setScalar(this.bodyH * (1.9 + 0.12 * pulse));
  }

  dispose() {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
  }
}
