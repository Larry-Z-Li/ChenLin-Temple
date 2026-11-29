import * as THREE from 'three';

/**
 * Clouds: soft puffs across the whole sky, overhead too, drifting on one wind — each 50–80% see-through
 * (opacity 0.2–0.5) by day, warmer at dawn and dusk; moonlit blue-grey and fainter by night. Flat, lying level
 * in the sky (fixed, so they don't turn as you look round; seen near the horizon they're thin, as clouds are).
 * Near the edge of their disc they fade out, and come back in on the far side.
 */
const COUNT = 36, R = 980;
const WIND = new THREE.Vector2(1, 0.35).normalize();

/** A puff of cloud: overlapping soft white blobs, flatter underneath. */
function puffTexture(seed: number) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 9; i++) {
    const x = 50 + rnd() * 156, y = 58 + rnd() * 26 - Math.abs(x - 128) * 0.12, r = 24 + rnd() * 30;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.55, 'rgba(255,255,255,0.6)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildSkyClouds(scene: THREE.Scene) {
  const textures = [puffTexture(7), puffTexture(19), puffTexture(31)];
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  type Cloud = { x: number; z: number; y: number; opacity: number; speed: number; w: number; d: number; rot: number; set: number; slot: number };
  const clouds: Cloud[] = Array.from({ length: COUNT }, (_, i) => {
    const w = 260 + rnd() * 260, d = w * (0.5 + rnd() * 0.2), rot = rnd() * Math.PI * 2;
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * R; // spread evenly over the disc
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, y: 150 + rnd() * 130, opacity: 0.2 + rnd() * 0.3, speed: 2.5 + rnd() * 3, w, d, rot, set: i % textures.length, slot: 0 };
  });
  // one instanced mesh per puff texture (three draws, not thirty-six), each cloud's own see-through-ness an instance
  // attribute; the higher (farther) ones first, so they overlap as sheets seen from below should
  const mat = (map: THREE.Texture) => {
    const m = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aOpa;\nvarying float vOpa;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOpa = aOpa;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vOpa;').replace('#include <opaque_fragment>', 'diffuseColor.a *= vOpa;\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'skyCloud';
    return m;
  };
  const sets = textures.map((t, si) => {
    const mine = clouds.filter((c) => c.set === si).sort((p, q) => q.y - p.y);
    mine.forEach((c, k) => (c.slot = k));
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2); // level, facing down
    const opa = new THREE.InstancedBufferAttribute(new Float32Array(mine.length), 1);
    opa.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aOpa', opa);
    const mesh = new THREE.InstancedMesh(geo, mat(t), mine.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; // (they drift over the whole sky)
    mesh.renderOrder = -0.4; // over the sky, under everything else
    scene.add(mesh);
    return { mesh, opa };
  });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  const warm = new THREE.Color(1, 0.82, 0.68), white = new THREE.Color(1, 1, 1), moonlit = new THREE.Color(0.12, 0.15, 0.24), tint = new THREE.Color();
  return {
    /** `day` 0 (night: moonlit, fainter) … 1 (day); `dusk` 0 … 1 near sunrise and sunset (warms them). */
    update(dt: number, day: number, dusk: number) {
      tint.copy(moonlit).lerp(white, day).lerp(warm, dusk * 0.8);
      const fade = day + (1 - day) * 0.4; // fainter by night
      for (const c of clouds) {
        const set = sets[c.set];
        c.x += WIND.x * c.speed * dt; // drifting on the wind
        c.z += WIND.y * c.speed * dt;
        let r = Math.hypot(c.x, c.z);
        if (r > R) { // gone over the far edge (faded out): back in at the near edge, still faded
          c.x = (-c.x / r) * (R - 0.5);
          c.z = (-c.z / r) * (R - 0.5);
          r = R - 0.5;
        }
        set.mesh.setMatrixAt(c.slot, m4.compose(pos.set(c.x, c.y, c.z), q.setFromAxisAngle(up, c.rot), scl.set(c.w, 1, c.d)));
        const edge = Math.min(1, (R - r) / 160); // fade near the rim of the disc
        set.opa.setX(c.slot, c.opacity * fade * Math.max(0, edge));
      }
      for (const s of sets) {
        s.mesh.instanceMatrix.needsUpdate = s.opa.needsUpdate = true;
        (s.mesh.material as THREE.MeshBasicMaterial).color.copy(tint);
      }
    },
  };
}
