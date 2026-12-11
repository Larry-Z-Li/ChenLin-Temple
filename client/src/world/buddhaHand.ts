import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * 佛手 (Buddha's hand): not a ball like the other fruit but a rounded base with a ring of long fingers, splayed and
 * curling in at their tips. `r` is the round fruit's radius it stands in for (the whole is about twice that tall).
 * Hanging (a tree's): the base at the top, the fingers down; `upright` (on an offering plate): turned over, fingers up
 * as it's set on an altar, and its lowest point at y = -r, where a round fruit's would be.
 * About 500 points: drawn instanced, one geometry for every one of them.
 */
export function buddhaHandGeometry(r: number, upright = false): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(new THREE.SphereGeometry(r * 0.46, 9, 6).scale(1, 0.78, 1).translate(0, r * 0.5, 0)); // (the base, where the stalk was)
  const n = 11, rand = (i: number) => {
    const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  for (let i = 0; i < n; i++) {
    const inner = i >= 8; // (three in the middle, shorter, hanging nearly straight)
    const a = inner ? (i - 8) * 2.1 + 0.5 : (i / 8) * Math.PI * 2 + (rand(i) - 0.5) * 0.4;
    const splay = inner ? 0.12 + rand(i + 9) * 0.15 : 0.5 + rand(i + 3) * 0.35, len = r * (inner ? 1.0 + rand(i + 5) * 0.25 : 1.2 + rand(i + 7) * 0.35);
    const h = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), d = new THREE.Vector3(Math.sin(splay) * h.x, -Math.cos(splay), Math.sin(splay) * h.z);
    const start = new THREE.Vector3(h.x * r * (inner ? 0.08 : 0.24), r * 0.42, h.z * r * (inner ? 0.08 : 0.24));
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5, curl = inner ? 0.18 : 0.5; // (the tips curl back in, and up a little)
      pts.push(start.clone().addScaledVector(d, len * t).addScaledVector(h, -len * curl * t ** 2.4).add(new THREE.Vector3(0, len * curl * 0.45 * t ** 3, 0)));
    }
    const curve = new THREE.CatmullRomCurve3(pts), segs = 6, rad = 5, tube = new THREE.TubeGeometry(curve, segs, 1, rad, false);
    // tapered: thick at the base, closing at the tip (each ring drawn in toward its spine)
    const p = tube.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, w = r * (inner ? 0.17 : 0.21) * Math.sqrt(1 - t ** 3) * (0.88 + 0.12 * Math.sin(t * Math.PI)); // (thick to near the end, then a blunt round tip)
      curve.getPointAt(t, c);
      for (let j = 0; j <= rad; j++) {
        const idx = s * (rad + 1) + j;
        v.fromBufferAttribute(p, idx).sub(c).normalize().multiplyScalar(Math.max(w, r * 0.004)).add(c);
        p.setXYZ(idx, v.x, v.y, v.z);
      }
    }
    parts.push(tube);
  }
  const g = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  g.computeBoundingBox();
  const b = g.boundingBox!;
  if (upright) g.rotateX(Math.PI), g.computeBoundingBox(), g.translate(0, -r - g.boundingBox!.min.y, 0);
  else g.translate(0, -(b.min.y + b.max.y) / 2, 0); // (hanging: centred where a round fruit's middle would be)
  g.computeBoundingBox(), g.computeBoundingSphere();
  return g;
}
