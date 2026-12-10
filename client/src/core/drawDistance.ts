import * as THREE from 'three';

/**
 * The world's things (buildings, trees, rocks, benches…) are drawn only within a fixed distance of the camera; the
 * lights (glows: sprites and points) aren't things and stay drawn from anywhere, so far off the temple is its lamps,
 * like a city at night. Each thing's world bounds are measured once; checked a few times a second.
 */
const items: { objs: THREE.Object3D[]; c: THREE.Vector3; r: number; max: number }[] = [];
let acc = 1;
/** Told where the camera is at each check (a few times a second): things drawn one way near and another far. */
const watchers: ((eye: THREE.Vector3) => void)[] = [];
export function onEyeCheck(fn: (eye: THREE.Vector3) => void) {
  watchers.push(fn);
}

/**
 * Take on everything already in the scene that stays put: meshes (instanced too) whose bounds are known, that aren't
 * huge (the ground, water and sky go on regardless), that manage their own visibility (frustumCulled off: things that
 * follow you about), that move (`userData.dynamic`) or that are culled elsewhere (`skip`: deer, cats). Things that only
 * turn or sway where they stand (`userData.inPlace`: prayer-wheel drums, hanging lanterns, wind bells, the help
 * badges) are taken on whole, by where they stand: their meshes hide together, their glows (sprites, points) never.
 */
export function registerDrawDistance(scene: THREE.Scene, skip: Set<THREE.Object3D>, roots: THREE.Object3D[]) {
  scene.updateMatrixWorld(true);
  const s = new THREE.Sphere(), box = new THREE.Box3();
  const add = (objs: THREE.Object3D[], sphere: THREE.Sphere, max: number) => {
    if (!(sphere.radius < 160) || !objs.length) return;
    items.push({ objs, c: sphere.center.clone(), r: sphere.radius, max });
  };
  const visit = (o: THREE.Object3D, moving: boolean) => {
    if (skip.has(o) || o.userData.raycastOnly) return; // (a wall merged, its original kept unseen for the camera to bump into: shown again by this, every hall's walls and ceilings were drawn twice)
    if (o.userData.inPlace) {
      const meshes: THREE.Object3D[] = [];
      o.traverse((c) => (c as THREE.Mesh).isMesh && meshes.push(c));
      box.setFromObject(o);
      if (!box.isEmpty()) add(meshes, box.getBoundingSphere(s), o.userData.drawDist ?? Infinity);
      return;
    }
    if (o.userData.dynamic && !o.userData.staysPut) moving = true; // (`staysPut`: kept out of merging, its look changing later, but never moving: a thangka's painting)
    const m = o as THREE.Mesh;
    if (!moving && m.isMesh && m.frustumCulled) {
      if ((m as THREE.InstancedMesh).isInstancedMesh) {
        const im = m as THREE.InstancedMesh;
        if (!im.boundingSphere) im.computeBoundingSphere();
        if (im.boundingSphere && im.count > 0) add([m], s.copy(im.boundingSphere).applyMatrix4(m.matrixWorld), m.userData.drawDist ?? Infinity);
      } else {
        const g = m.geometry;
        if (!g.boundingSphere) g.computeBoundingSphere();
        if (g.boundingSphere) add([m], s.copy(g.boundingSphere).applyMatrix4(m.matrixWorld), m.userData.drawDist ?? Infinity); // (`userData.drawDist`: its own nearer limit)
      }
    }
    for (const c of o.children) visit(c, moving);
  };
  // only the fixed world: what was built as scenery (`roots`) and the merged pieces made of it; never anything that
  // moves (you, other people, the cloud, the animals), whose bounds measured now would be wrong once it had moved
  for (const root of [...roots.filter((r) => r.parent === scene), ...scene.children.filter((c) => c.name === 'merged')]) visit(root, false);
  return items.length;
}

/**
 * Show what's within reach of `eye` (measured to its nearest edge), hide the rest. The reach scales with the thing's
 * size: small things (rails, lanterns, benches, props: a few pixels across from the far side of the valley, yet a draw
 * each) only within a quarter of `dist`, middling ones within about half, and the big shapes (halls, the stupa, trees,
 * the merged world) the whole way; so a view across the map still shows the whole temple, at far less cost.
 */
export function updateDrawDistance(dt: number, eye: THREE.Vector3, dist: number, all = false) {
  if ((acc += dt) < 0.25) return;
  acc = 0;
  for (const it of items) {
    const d = Math.hypot(it.c.x - eye.x, it.c.y - eye.y, it.c.z - eye.z) - it.r;
    // (`all`: everything, whatever its size or its own reach: the flight in from the ridge, where the whole site is in
    // view at once and things coming on one by one as you near them was the flight's give-away)
    const show = all || d < Math.min(it.max, dist * (it.r < 1.5 ? 0.25 : it.r < 6 ? 0.55 : 1));
    for (const o of it.objs) o.visible = show;
  }
  for (const w of watchers) w(eye);
}
