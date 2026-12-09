import type * as THREE from 'three';

/**
 * Small moving things (deer, cats) stop being drawn beyond a distance: at that range they're a few
 * pixels, but each costs dozens of draw calls. Checked a few times a second.
 */
const items: { obj: THREE.Object3D; dist: number; at?: THREE.Vector3; keep?: (eye: THREE.Vector3) => boolean; hide?: () => boolean }[] = [];
let acc = 1;

/** `at`: a fixed point in the world to measure from (for something that doesn't move but sits inside a group).
 * `keep`: drawn from wherever this says, however far (a hall's statue, from where you see in through its doorway).
 * `hide`: not drawn while this says, however near (a hall's statue, its hall flown over on the cloud). */
export function cullFar(obj: THREE.Object3D, dist: number, at?: THREE.Vector3, keep?: (eye: THREE.Vector3) => boolean, hide?: () => boolean) {
  items.push({ obj, dist, at, keep, hide });
  obj.userData.wanders = true; // (the sun's kept shadows count it as moving from its first step: core/shadowCache.ts)
}

/** Everything registered (they wander, so other culling leaves them alone). */
export const farCulled = () => items.map((it) => it.obj);

/** `scale` widens the distances (e.g. 2 on high graphics). */
export function updateFarCull(dt: number, eye: THREE.Vector3, scale: number) {
  if ((acc += dt) < 0.3) return;
  acc = 0;
  for (const it of items) {
    const p = it.at ?? it.obj.position, d = it.dist * scale;
    it.obj.visible = !it.hide?.() && ((p.x - eye.x) ** 2 + (p.z - eye.z) ** 2 < d * d || !!it.keep?.(eye));
  }
}
