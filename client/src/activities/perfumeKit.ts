import * as THREE from 'three';

/**
 * A bottle of perfume (香水): a small round-shouldered glass bottle with a gilt collar and a ball stopper, 9 cm tall,
 * its foot at y = 0. On the shelves of the perfume hut, beside the mortar as it's filled, and on the two trays of a
 * hall's offering table. `glass` is tinted per bottle where it's instanced (the flower's colour); `gold`: collar and stopper.
 */
let kit: { glass: THREE.BufferGeometry; cap: THREE.BufferGeometry; glassMat: THREE.MeshStandardMaterial; goldMat: THREE.MeshStandardMaterial } | null = null;
export function perfumeBottleKit() {
  if (kit) return kit;
  const lathe = (pts: number[][], seg = 12) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  const glass = lathe([[0, 0], [0.02, 0], [0.024, 0.006], [0.025, 0.04], [0.02, 0.052], [0.009, 0.058], [0.008, 0.066], [0, 0.066]]);
  const collar = lathe([[0.0095, 0.062], [0.011, 0.064], [0.011, 0.07], [0.0095, 0.072], [0, 0.072]], 10);
  const stopper = new THREE.SphereGeometry(0.011, 10, 8).translate(0, 0.082, 0);
  const merged = new THREE.BufferGeometry();
  const parts = [collar, stopper].map((g) => (g.index ? g.toNonIndexed() : g));
  for (const name of ['position', 'normal']) {
    const n = parts.reduce((a, g) => a + g.getAttribute(name).array.length, 0), arr = new Float32Array(n);
    let at = 0;
    for (const g of parts) arr.set(g.getAttribute(name).array as Float32Array, at), (at += g.getAttribute(name).array.length);
    merged.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  merged.computeBoundingSphere();
  glass.deleteAttribute('uv');
  return (kit = {
    glass,
    cap: merged,
    glassMat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.82 }),
    goldMat: new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.8, roughness: 0.3 }),
  });
}

/** The colours perfume comes in on the trays and shelves (rose, amber, violet, pale green, honey): each bottle one of them, by its place. */
export const PERFUME_TINTS = [0xe9a6b8, 0xe6b566, 0xb9a3e0, 0xa9d6b0, 0xf0d48a].map((c) => new THREE.Color(c));
