import * as THREE from 'three';
import { THEME } from '../config/theme';
import { mat } from './materials';

/** Plump round kneeling cushion (蒲團), base at y = 0: the halls' (hall.ts), and the falls' seats. */
export const CUSHION_PROFILE = [[0, 0], [0.44, 0], [0.49, 0.04], [0.5, 0.1], [0.485, 0.16], [0.44, 0.205], [0.3, 0.228], [0, 0.235]] as const;
/** How high a sitter sits on one, over its foot. */
export const CUSHION_SEAT_Y = 0.17;

/**
 * The halls' round cushions out of doors (the falls' cave and balconies, the fire pit): one at each point of `at` (in the
 * parent's frame, the middle of its foot), `size` across of the halls' metre. Two instanced meshes: the cushions, and
 * the gold rings round their tops. (Were a flat square mat with a plain drum on it: they looked cheap beside the halls'.)
 */
export function roundCushions(at: readonly (readonly [number, number, number])[], size = 0.85) {
  const body = new THREE.InstancedMesh(new THREE.LatheGeometry(CUSHION_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 24), mat(THEME.cushion, { roughness: 0.95 }), at.length);
  const ring = new THREE.InstancedMesh(new THREE.TorusGeometry(0.3, 0.018, 6, 24).rotateX(Math.PI / 2), mat(THEME.cushionTop, { roughness: 0.7 }), at.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(size, 1, size), p = new THREE.Vector3();
  at.forEach(([x, y, z], i) => {
    body.setMatrixAt(i, m.compose(p.set(x, y, z), q, s));
    ring.setMatrixAt(i, m.compose(p.set(x, y + 0.222, z), q, s));
  });
  body.castShadow = true;
  body.receiveShadow = ring.receiveShadow = true;
  const g = new THREE.Group();
  g.add(body, ring);
  return g;
}
