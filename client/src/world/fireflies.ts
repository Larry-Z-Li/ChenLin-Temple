import * as THREE from 'three';
import { BASIN, PLAY_RADIUS, POND, RIVERS } from '../config/layout';
import type { WorldContext } from '../core/context';
import { mulberry32 } from '../core/math';
import { nightGlow } from './nightGlow';
import { riverFrame, riverHalfWidth, riverLength } from './stream';
import { terrainHeight } from './terrain';

const VERT = /* glsl */ `
uniform float uTime;
uniform float uScale;
attribute vec4 seed; // phase, drift speed, drift radius, blink rate
varying float vGlow;
void main() {
  float t = uTime * seed.y + seed.x;
  // a slow wandering loop round its spot, rising and dipping a little
  vec3 p = position + vec3(sin(t) * seed.z + sin(t * 2.3 + 1.7) * 0.25, sin(t * 1.3 + seed.x * 2.0) * 0.35, cos(t * 0.8) * seed.z + cos(t * 1.9) * 0.25);
  // a firefly's flash: dark most of the time, a soft pulse every few seconds
  float b = sin(uTime * seed.w + seed.x * 6.2831);
  vGlow = 0.08 + 0.92 * pow(max(b, 0.0), 5.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.5, uScale * (0.5 + vGlow) / -mv.z);
}`;

const FRAG = /* glsl */ `
uniform float uNight;
varying float vGlow;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  float a = smoothstep(1.0, 0.0, r);
  a *= a;
  gl_FragColor = vec4(mix(vec3(0.75, 1.0, 0.35), vec3(1.0, 1.0, 0.8), smoothstep(0.35, 0.0, r)), a * vGlow * uNight);
}`;

/**
 * 螢火蟲: after dark, fireflies drift and blink low over the banks of the streams and round the release pond.
 * One Points for all of them, moved and blinked by the GPU from a shared clock; hidden by day.
 */
export function buildFireflies(ctx: WorldContext) {
  const rng = mulberry32(0x5eed41);
  const pos: number[] = [], seed: number[] = [];
  const add = (x: number, z: number) => {
    if (Math.hypot(x - BASIN.x, z - BASIN.z) > PLAY_RADIUS) return;
    pos.push(x, terrainHeight(x, z) + 0.5 + rng() * 1.3, z);
    seed.push(rng() * 100, 0.25 + rng() * 0.35, 0.4 + rng() * 0.9, 0.6 + rng() * 0.9);
  };
  // along every stream, a few over each bank every several metres
  for (const def of RIVERS) {
    const L = riverLength(def);
    for (let s = 3; s < L; s += 4 + rng() * 4) {
      const f = riverFrame(def, s), hw = riverHalfWidth(def, s);
      for (let k = rng() < 0.5 ? 1 : 2; k > 0; k--) {
        const side = rng() < 0.5 ? -1 : 1, off = hw + 0.6 + rng() * 3.5, along = (rng() - 0.5) * 3;
        add(f.x + f.nx * off * side - f.nz * along, f.z + f.nz * off * side + f.nx * along);
      }
    }
  }
  // round the release pond's shore
  for (let i = 0; i < 70; i++) {
    const a = rng() * Math.PI * 2, r = POND.radius + 0.8 + rng() * 5;
    add(POND.x + Math.cos(a) * r, POND.z + Math.sin(a) * r);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 4));
  const uniforms = { uTime: { value: 0 }, uNight: { value: 0 }, uScale: { value: 1 } };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const flies = new THREE.Points(geo, mat);
  flies.name = 'fireflies';
  flies.frustumCulled = false;
  flies.visible = false;
  flies.renderOrder = 2;
  ctx.scene.add(flies);
  nightGlow.track((n) => {
    const v = THREE.MathUtils.smoothstep(n, 0.35, 0.8);
    flies.visible = v > 0.01;
    if (!flies.visible) return;
    uniforms.uNight.value = v;
    uniforms.uTime.value = performance.now() / 1000;
  });
  const buf = new THREE.Vector2();
  flies.onBeforeRender = (renderer) => void (uniforms.uScale.value = renderer.getDrawingBufferSize(buf).y * 0.09); // (about 10 cm across at any resolution)
}
