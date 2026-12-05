import * as THREE from 'three';
import { isLampMaterial } from '../world/nightGlow';
import { HALLS, hallHalf, PLATFORM_H } from '../config/layout';

/**
 * Hall interiors (altars, statues, cushions, furnishings, lanterns) are much of what's left to draw,
 * and from outside, a little way off, you only glimpse them through the door. Everything wholly
 * inside a hall's walls goes on that hall's own render layer, which the camera drops at a distance
 * (shadows follow the camera's layers, so those go too).
 */
/** Halls whose insides show from further off (×3): the front hall at the entrance and the two southern corner halls. */
const FAR_SEEN: Record<string, number> = { baosheng: 3, dizang: 3, xukongzang: 3 };

const zones = HALLS.map((h, i) => {
  const [ex, ez] = hallHalf(h);
  // up to the top of the walls: the roofs (and a two-tier hall's upper storey, which sits inside the
  // walls' outline) are outside, and must never be hidden with the interior
  return { x: h.x, z: h.z, ex, ez, top: PLATFORM_H + h.wallHeight + 0.05, layer: i + 1, reach: FAR_SEEN[h.id] ?? 1 };
});
/** Walls are 0.4 m thick and centred on the hall's edge; anything past their inner face is outside. */
const INNER = 0.25;

/** The hall (its layer number) whose inside the point (x, z) is in, or 0. */
export function hallAt(x: number, z: number) {
  for (const h of zones) if (Math.abs(x - h.x) < h.ex - INNER && Math.abs(z - h.z) < h.ez - INNER) return h.layer;
  return 0;
}
/** Interiors show within this distance of a hall's walls (doubled on high graphics). */
const NEAR = 28;

const box = new THREE.Box3();
const pt = new THREE.Vector3();

/** The hall (layer number) that `o` sits wholly inside, or 0. World matrices must be current. */
export function interiorLayer(o: THREE.Object3D): number {
  const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
  if ((o as THREE.InstancedMesh).isInstancedMesh) {
    const im = o as THREE.InstancedMesh;
    if (!im.boundingBox) im.computeBoundingBox();
    box.copy(im.boundingBox!).applyMatrix4(o.matrixWorld);
  } else if ((o as THREE.Sprite).isSprite) {
    box.setFromPoints([pt.setFromMatrixPosition(o.matrixWorld)]);
  } else if (g?.attributes?.position && ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine)) {
    if (!g.boundingBox) g.computeBoundingBox();
    box.copy(g.boundingBox!).applyMatrix4(o.matrixWorld);
  } else return 0;
  if (box.isEmpty()) return 0; // (nothing in it yet, e.g. an instanced mesh still to be filled: an empty box is "inside" every hall)
  for (const z of zones) {
    const ix = z.ex - INNER, iz = z.ez - INNER;
    if (box.max.y <= z.top && box.min.x >= z.x - ix && box.max.x <= z.x + ix && box.min.z >= z.z - iz && box.max.z <= z.z + iz) return z.layer;
  }
  return 0;
}

/** A glow (a sprite or points drawn additively: a lamp's halo): light, not a thing, so never hidden by distance. */
export const isGlow = (o: THREE.Object3D) => ((o as THREE.Sprite).isSprite || (o as THREE.Points).isPoints) && ((o as THREE.Sprite).material as THREE.Material)?.blending === THREE.AdditiveBlending;

/**
 * Once the world is built (and merged): put every interior thing on its hall's layer. `skip` holds
 * things that wander (deer, cats) — they must not vanish with a hall they happened to start in.
 */
export function assignInteriors(scene: THREE.Scene, skip: Set<THREE.Object3D>) {
  scene.updateMatrixWorld(true);
  let n = 0;
  // (something can name its hall: `userData.interiorAt = [x, z]`, it and all within it; e.g. a lantern wall hung
  // right against the hall's back wall, whose bounds would otherwise touch the wall and count as outdoors)
  const visit = (o: THREE.Object3D, forced = 0) => {
    if (skip.has(o) || (o as THREE.Light).isLight) return;
    if (isGlow(o) && !o.userData.indoor) return; // (a valley lamp's glow stays drawn from afar; an altar flame marked `userData.indoor` goes on its hall's layer, through the doors and windows: one draw, no mesh)
    if ((o as THREE.Mesh).isMesh && isLampMaterial((o as THREE.Mesh).material)) return; // (and the lamp itself: lights are always on)
    const at = o.userData.interiorAt as [number, number] | undefined, f = at ? hallAt(at[0], at[1]) : forced;
    const k = f || interiorLayer(o);
    if (k) (o.layers.set(k), n++);
    for (const c of o.children) visit(c, f);
  };
  visit(scene);
  return n;
}

/** Each frame: show the interiors of halls the camera is near or inside. `scale` widens the distance. */
export function updateInteriors(camera: THREE.Camera, scale: number) {
  const p = camera.position;
  camPos.copy(p);
  for (const z of zones) {
    const d = NEAR * scale * z.reach, dx = Math.max(0, Math.abs(p.x - z.x) - z.ex), dz = Math.max(0, Math.abs(p.z - z.z) - z.ez);
    const on = dx * dx + dz * dz < d * d;
    shown[z.layer] = on;
    if (on) camera.layers.enable(z.layer);
    else camera.layers.disable(z.layer);
  }
}

const shown: boolean[] = [];
const camPos = new THREE.Vector3(1e9, 0, 1e9);
/** Is the camera within `range` m of the hall's walls (layer number from hallAt)? For animating things hung outside it. */
export function nearHall(layer: number, range = 60) {
  const z = zones[layer - 1];
  if (!z) return true;
  const dx = Math.max(0, Math.abs(camPos.x - z.x) - z.ex), dz = Math.max(0, Math.abs(camPos.z - z.z) - z.ez);
  return dx * dx + dz * dz < range * range;
}
/** Is the hall's interior (its layer number, from hallAt) currently drawn? Gate per-frame interior animation on this. */
export const interiorShown = (layer: number) => layer === 0 || shown[layer] !== false;
