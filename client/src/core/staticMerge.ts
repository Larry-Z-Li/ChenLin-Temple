import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { chipKeeps, leanGeometry, slimGeometry } from './phoneMemory';
import { applyNightLight } from '../world/lightPool';
import { surfaceDetail } from './surfaceDetail';

/**
 * Static batching: the buildings are made of thousands of small meshes, and every mesh costs a draw
 * call. Once the world is built, meshes that never move are merged: one mesh per material per
 * building (a root with many pieces), or per ~96 m patch for scattered small things, so what's
 * off-screen is still culled. Anything flagged
 * `userData.dynamic` (with its children) is left alone, as are instanced meshes, sprites, lines,
 * transparent materials and the `skip` set. Merged originals leave the scene, except camera
 * blockers, which stay as invisible raycast targets.
 *
 * Plain-coloured materials (no textures, no glow, no shader tweaks of their own) are folded together:
 * their colour is baked into vertex colours, and their roughness and metalness into each vertex too
 * (`finish`), so a white wall, a red column and a gold trim become one mesh whatever their sheen
 * (only how they're drawn keeps them apart: flat shading, both sides, a depth offset). Each kept its
 * own sheen exactly; folded by finish, a building's plain parts were a dozen meshes (draw calls).
 */
export function mergeStatic(
  scene: THREE.Scene,
  roots: THREE.Object3D[],
  opts: { skip: Set<THREE.Object3D>; keepForRaycast: Set<THREE.Object3D>; /** Never merge across these (e.g. a hall's inside and outside). */ zone?: (m: THREE.Mesh) => number },
) {
  const CELL = 160; // (bigger squares, fewer pieces: each piece is a draw call, which phones pay for dearly)
  const found: { m: THREE.Mesh; root: THREE.Object3D }[] = [];
  const perRoot = new Map<THREE.Object3D, number>();
  const visit = (o: THREE.Object3D, root: THREE.Object3D) => {
    if (o.userData.dynamic || opts.skip.has(o)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && mergeable(m)) {
      found.push({ m, root });
      perRoot.set(root, (perRoot.get(root) ?? 0) + 1);
    }
    for (const c of o.children) visit(c, root);
  };
  for (const r of roots) {
    r.updateWorldMatrix(true, true);
    visit(r, r);
  }
  const keyOf = (m: THREE.Mesh, where: string) => `${matKey(m.material as THREE.Material)}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}|${where}|${opts.zone?.(m) ?? 0}`;
  const cellOf = (m: THREE.Mesh) => {
    const p = new THREE.Vector3().setFromMatrixPosition(m.matrixWorld);
    return `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
  };
  const groups = new Map<string, THREE.Mesh[]>();
  const rootOf = new Map<THREE.Mesh, THREE.Object3D>();
  for (const { m, root } of found) {
    rootOf.set(m, root);
    const key = keyOf(m, (perRoot.get(root) ?? 0) >= 20 ? root.uuid : cellOf(m));
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(m);
  }
  // a lone piece of a big root (one of a finish in that building) joins the others of its finish in its 160 m cell instead
  for (const [key, meshes] of [...groups]) {
    if (meshes.length !== 1 || (perRoot.get(rootOf.get(meshes[0])!) ?? 0) < 20) continue;
    groups.delete(key);
    const k2 = keyOf(meshes[0], 'cell:' + cellOf(meshes[0]));
    (groups.get(k2) ?? groups.set(k2, []).get(k2)!).push(meshes[0]);
  }
  const touched = new Set<THREE.Object3D>();

  let before = 0, after = 0;
  for (const meshes of groups.values()) {
    before += meshes.length;
    if (meshes.length < 2) {
      after += meshes.length;
      continue;
    }
    const first = meshes[0].material as THREE.MeshStandardMaterial;
    const baked = isPlain(first);
    const mat = baked ? plainMaterial(first) : first;
    let merged: THREE.BufferGeometry | null = null;
    try {
      merged = mergeGeometries(meshes.map((m) => prep(m, baked || !!first.vertexColors, baked ? (m.material as THREE.MeshStandardMaterial).color : null, m.matrixWorld, baked)), false);
    } catch {
      merged = null;
    }
    if (!merged) {
      after += meshes.length;
      continue;
    }
    if (leanGeometry()) slimGeometry(merged, baked); // (a phone: its normals and colours kept small, core/phoneMemory.ts)
    chipKeeps(merged); // (and the page's copy let go once the chip has it)
    const out = new THREE.Mesh(merged, mat);
    out.castShadow = meshes[0].castShadow;
    out.receiveShadow = meshes[0].receiveShadow;
    out.name = 'merged';
    if (import.meta.env.DEV) {
      // (for the GPU monitor: what it was made of, most pieces first)
      const n = new Map<string, number>();
      for (const m of meshes) {
        let a: THREE.Object3D | null = m;
        while (a && !a.userData.from) a = a.parent;
        const from = a?.userData.from ?? '?';
        n.set(from, (n.get(from) ?? 0) + 1);
      }
      const list = [...n].sort((a, b) => b[1] - a[1]);
      out.userData.from = list.slice(0, 3).map(([f, c]) => `${f} ×${c}`).join(', ') + (list.length > 3 ? ` +${list.length - 3} more` : '');
    }
    scene.add(out);
    after++;
    for (const m of meshes) {
      if (opts.keepForRaycast.has(m)) (m.visible = false), (m.userData.raycastOnly = true); // (the camera's to bump into, never drawn: core/drawDistance.ts leaves it be)
      else {
        if (m.parent) touched.add(m.parent);
        m.removeFromParent();
      }
    }
  }
  // Groups the merge emptied leave too (bottom-up), unless something else holds them
  for (const g of touched) {
    let o: THREE.Object3D | null = g;
    while (o && o.parent && o.type === 'Group' && !o.children.length && !o.userData.dynamic && !opts.skip.has(o) && !roots.includes(o) && !o.animations?.length) {
      const up: THREE.Object3D = o.parent;
      o.removeFromParent();
      o = up;
    }
  }
  return { before, after };
}

/** A flat-coloured standard material whose colour can live in the vertices instead. */
function isPlain(mat: THREE.Material): boolean {
  const m = mat as THREE.MeshStandardMaterial;
  return (
    m.type === 'MeshStandardMaterial' && !Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile') && !m.userData.live &&
    !m.map && !m.emissiveMap && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.alphaMap && !m.aoMap && !m.envMap &&
    m.emissive.r + m.emissive.g + m.emissive.b === 0 && m.opacity === 1
  );
}

/** Plain materials group by how they're drawn (shading, sides, depth offset: their sheen goes in the vertices); others by identity. */
function matKey(mat: THREE.Material) {
  if (!isPlain(mat)) return mat.uuid;
  const m = mat as THREE.MeshStandardMaterial;
  return `plain:${m.flatShading ? 1 : 0}:${m.side}:${m.polygonOffset ? `${m.polygonOffsetFactor}/${m.polygonOffsetUnits}` : 0}`;
}

const plainMats = new Map<string, THREE.MeshStandardMaterial>();
function plainMaterial(like: THREE.MeshStandardMaterial) {
  const k = matKey(like);
  let m = plainMats.get(k);
  if (!m) plainMats.set(k, (m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: like.flatShading, side: like.side, polygonOffset: like.polygonOffset, polygonOffsetFactor: like.polygonOffsetFactor, polygonOffsetUnits: like.polygonOffsetUnits })));
  if (!m.userData.detailed) { // (worn paint, stone and plaster: a few percent of variation, worked out in the shader: core/surfaceDetail.ts)
    m.userData.detailed = true;
    m.onBeforeCompile = (sh) => {
      applyNightLight(sh); // (the lamplight patch every standard material gets, kept)
      surfaceDetail(sh);
      // each vertex's own roughness and metalness (`finish`, its piece's material's), in place of the material's one
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 finish;\nvarying vec2 vFinish;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvFinish = finish;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vFinish;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;');
    };
    const base = THREE.MeshStandardMaterial.prototype.customProgramCacheKey;
    m.customProgramCacheKey = function (this: THREE.Material) { return `${base.call(this)}|detail|finish`; };
  }
  return m;
}

function mergeable(m: THREE.Mesh, matrix = m.matrixWorld) {
  const mat = m.material;
  if (Array.isArray(mat) || !mat || mat.transparent || !mat.visible || !m.visible) return false;
  if (!m.geometry.attributes.position || Object.keys(m.geometry.morphAttributes).length) return false;
  return matrix.determinant() > 0; // mirrored meshes would turn inside out once baked
}

/**
 * For things that move as a whole or in parts (a swaying lantern, a deer's legs/neck/head): within
 * each node, its leaf meshes that share a finish become one mesh in that node's own space — the
 * node can still move; the pieces never moved relative to it anyway.
 */
export function mergeRigid(root: THREE.Object3D) {
  const nodes: THREE.Object3D[] = [];
  root.traverse((o) => o.children.length && nodes.push(o));
  let saved = 0;
  for (const node of nodes) {
    const groups = new Map<string, THREE.Mesh[]>();
    for (const c of node.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh || m.children.length || (m as THREE.InstancedMesh).isInstancedMesh || m.userData.dynamic) continue;
      m.updateMatrix();
      if (!mergeable(m, m.matrix)) continue;
      const key = `${matKey(m.material as THREE.Material)}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}`;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(m);
    }
    for (const meshes of groups.values()) {
      if (meshes.length < 2) continue;
      const first = meshes[0].material as THREE.MeshStandardMaterial, baked = isPlain(first);
      let geo: THREE.BufferGeometry | null = null;
      try {
        geo = mergeGeometries(meshes.map((m) => prep(m, baked || !!first.vertexColors, baked ? (m.material as THREE.MeshStandardMaterial).color : null, m.matrix, baked)), false);
      } catch {
        geo = null;
      }
      if (!geo) continue;
      if (leanGeometry()) slimGeometry(geo, baked);
      chipKeeps(geo);
      const out = new THREE.Mesh(geo, baked ? plainMaterial(first) : first);
      out.castShadow = meshes[0].castShadow;
      out.receiveShadow = meshes[0].receiveShadow;
      node.add(out);
      for (const m of meshes) m.removeFromParent();
      saved += meshes.length - 1;
    }
  }
  return saved;
}

/**
 * World-space copy with a uniform set of attributes (position, normal, uv, and colour if wanted).
 * `tint` multiplies the colour in (a plain material's colour, baked into its vertices); `finish`: its material's
 * roughness and metalness in each vertex too (a byte each), for a plain material's merged mesh (plainMaterial).
 */
function prep(m: THREE.Mesh, color: boolean, tint: THREE.Color | null = null, matrix = m.matrixWorld, finish = false) {
  const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
  src.applyMatrix4(matrix);
  if (!src.attributes.normal) src.computeVertexNormals();
  const n = src.attributes.position.count;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', src.attributes.position);
  g.setAttribute('normal', src.attributes.normal);
  g.setAttribute('uv', src.attributes.uv ?? new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  if (color) {
    const c = (m.material as THREE.MeshStandardMaterial).vertexColors ? src.attributes.color : undefined;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = c ? c.getX(i) : 1, gg = c ? c.getY(i) : 1, b = c ? c.getZ(i) : 1;
      arr.set(tint ? [r * tint.r, gg * tint.g, b * tint.b] : [r, gg, b], i * 3);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
  }
  if (finish) {
    const mat = m.material as THREE.MeshStandardMaterial, f = new Uint8Array(n * 2);
    const r = Math.round(Math.min(1, Math.max(0, mat.roughness)) * 255), mt = Math.round(Math.min(1, Math.max(0, mat.metalness)) * 255);
    for (let i = 0; i < n; i++) (f[i * 2] = r), (f[i * 2 + 1] = mt);
    g.setAttribute('finish', new THREE.BufferAttribute(f, 2, true));
  }
  return g;
}
