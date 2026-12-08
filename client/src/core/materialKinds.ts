import * as THREE from 'three';

/**
 * One material drawn on plain meshes and on instanced (or skinned) ones made three.js work its shader out afresh at
 * every switch between them (its parameters, a cache-key string), hundreds of times a second: a good part of the page's
 * garbage, and so of the pauses to clear it away (measured at the gate, 2026-12-07; the shadow pass's one depth material
 * did the same). So each kind of mesh but the plain one draws with a stand-in: an object whose prototype IS the material
 * (every colour, map, opacity read through to it, live, and changed with it), which three.js keeps a compiled state of
 * its own for. Plain meshes keep the material itself (game.ts finds the rivers by theirs). Only materials with no
 * onBeforeCompile of their own: a patch of its own may keep the shader it made, which a second compile would take over.
 */
const done = new WeakSet<THREE.Object3D>();
const standIns = new WeakMap<THREE.Material, Map<string, THREE.Material>>();
const depths = new Map<string, THREE.MeshDepthMaterial>();

const kindOf = (o: THREE.Mesh) => {
  const im = o as THREE.InstancedMesh;
  return (im.isInstancedMesh ? (im.instanceColor ? 'ic' : 'i') : '') + ((o as THREE.SkinnedMesh).isSkinnedMesh ? 's' : '');
};

function standIn(m: THREE.Material, kind: string): THREE.Material {
  if (Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile') || Object.getPrototypeOf(m) instanceof THREE.Material && standIns.has(Object.getPrototypeOf(m))) return m;
  let by = standIns.get(m);
  if (!by) standIns.set(m, (by = new Map()));
  let v = by.get(kind);
  if (!v) {
    v = Object.create(m) as THREE.Material;
    (v as unknown as { _listeners: unknown })._listeners = undefined; // (its own dispose listeners, not the material's)
    by.set(kind, v);
  }
  return v;
}

/** Give the meshes under `root` not seen before their kind's stand-ins (cheap: call it every few seconds). */
export function splitMaterialKinds(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || done.has(o)) return;
    done.add(o);
    const kind = kindOf(mesh);
    if (!kind) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (Array.isArray(mesh.material)) mesh.material = mesh.material.map((m) => standIn(m, kind));
    else mesh.material = standIn(mesh.material, kind);
    // the shadow pass: a depth material of its own for this kind (unless the material needs the pass's own cut-out
    // copy, for its alpha, or the mesh already has one)
    if (mesh.castShadow && mesh.customDepthMaterial === undefined && !mats.some((m) => m.alphaTest > 0 || (m as THREE.MeshStandardMaterial).displacementMap || m.clippingPlanes?.length)) {
      let d = depths.get(kind);
      if (!d) depths.set(kind, (d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })));
      mesh.customDepthMaterial = d;
    }
  });
}
