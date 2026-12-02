import * as THREE from 'three';
import type { WorldContext } from '../core/context';
import { softShadowMaterial } from '../core/textures';

interface Spot { x: number; y: number; z: number; w: number; d: number; yaw: number; always: boolean }
const spots: Spot[] = [];

/**
 * A soft shadow on the ground under a small standing thing (a bench, a lectern, a direction sign, a prayer wheel's
 * stand): `w` across and `d` deep, turned by `yaw`, at the height the thing stands at. Called by whatever builds the
 * thing; all of them are drawn at once (buildGroundShadows).
 */
export function groundShadow(x: number, y: number, z: number, w: number, d = w, yaw = 0, always = false) {
  spots.push({ x, y, z, w, d, yaw, always });
}

/**
 * The soft shadows asked for with groundShadow: dark rounds lying on the ground under small things, there by day and
 * by night. The sun's shadows don't do for these. At night there's only the moon, and by a path lamp not even that (a
 * lamp's light casts none); by day a sign's post is two dots of the sun's map wide. So a bench after dark stood on
 * the grass with nothing under it. One instanced mesh, a few hundred flat squares.
 *
 * On high and medium graphics; not on low (it's one of ctx.detailMeshes), where there are no shadows at all. Nor where
 * the picture has its own shade in every corner and under every foot (core/ambientShade.ts: high graphics on a
 * computer): there these rounds were a second, cruder shadow under the same thing, and the game puts them away.
 *
 * Except those asked for `always` (a hall's cushions): low, flat things whose shade the picture's own can't hold far
 * off. Seen from across a hall the strip of floor under a cushion's rim is a dot or two tall, and the shade there
 * smoothed away: the near cushions sat in shadow and the far ones on nothing. Theirs is a second, fainter mesh, kept.
 */
export function buildGroundShadows(ctx: WorldContext): THREE.Object3D | null {
  const kept = spots.filter((s) => s.always), rest = spots.filter((s) => !s.always);
  spots.length = 0;
  if (kept.length) lay(ctx, kept, 0.4, 'ground-shadows-kept');
  return rest.length ? lay(ctx, rest, 0.5, 'ground-shadows') : null;
}

function lay(ctx: WorldContext, spots: Spot[], strength: number, name: string) {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), softShadowMaterial(strength), spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), turn = new THREE.Quaternion(), n = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), size = new THREE.Vector3();
  const h = (x: number, z: number) => ctx.ground.heightAt(x, z);
  spots.forEach((s, i) => {
    // laid to the ground's lie (on a bank a level square would stand clear of it on one side and sink in on the other),
    // unless the thing stands on something built there (paving, a plinth: level)
    const e = 0.5, onGround = Math.abs(h(s.x, s.z) - s.y) < 0.05;
    if (onGround) n.set(h(s.x - e, s.z) - h(s.x + e, s.z), 2 * e, h(s.x, s.z - e) - h(s.x, s.z + e)).normalize();
    else n.copy(up);
    q.setFromUnitVectors(up, n).multiply(turn.setFromAxisAngle(up, s.yaw));
    mesh.setMatrixAt(i, m.compose(at.set(s.x, s.y + 0.025, s.z), q, size.set(s.w, 1, s.d)));
  });
  mesh.name = name;
  mesh.frustumCulled = false; // (they lie all over the map)
  mesh.userData.dynamic = true; // (never merged)
  mesh.renderOrder = 1;
  ctx.scene.add(mesh);
  ctx.detailMeshes.push(mesh);
  return mesh;
}
