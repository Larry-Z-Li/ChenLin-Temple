import * as THREE from 'three';
import { isLampMaterial } from '../world/nightGlow';
import { HALLS, hallHalf, hallYaw, PLATFORM_H } from '../config/layout';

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
  // its doorways' middles, each with the way it looks out (front, and back if it has one)
  const yaw = hallYaw(h), nx = Math.sin(yaw), nz = Math.cos(yaw), doors = [{ x: h.x + (nx * h.depth) / 2, z: h.z + (nz * h.depth) / 2, nx, nz }];
  if (h.backDoor) doors.push({ x: h.x - (nx * h.depth) / 2, z: h.z - (nz * h.depth) / 2, nx: -nx, nz: -nz });
  // (its doorways' openings, for seeing out: the front door 5 m wide (7 in a hall over 40 m), a back door 4; a lamp hall's
  // open back, and a shrine, never shut away)
  const fdHalf = (h.width > 40 ? 7 : 5) / 2 + 0.2, open = h.kind === 'hall' && !h.lamps;
  const gaps = doors.map((d, j) => ({ ...d, half: j === 0 ? fdHalf : 2.2 }));
  return { x: h.x, z: h.z, ex, ez, top: PLATFORM_H + h.wallHeight + 0.05, layer: i + 1, reach: FAR_SEEN[h.id] ?? 1, doors, gaps, open };
});
/**
 * From in front of a doorway, within VIEW_M of it and VIEW_DEG of straight on, you see into the hall: its inside is
 * drawn (and its statues are their full models: buildings/statue.ts), however far that is past the distance all round.
 * From the plaza 60 m before the front hall, or the court 40 m before a gate hall, they were bare or their light copies.
 */
const VIEW_M = 90, VIEW_COS = Math.cos((50 * Math.PI) / 180), DOOR_Y = PLATFORM_H + 2;
/** The doorway through which the point (the camera) sees into this hall (its layer number): its middle and the way it
 * looks out (nx, nz); null if none. */
export function viewThrough(layer: number, p: THREE.Vector3) {
  const z = zones[layer - 1];
  if (!z) return null;
  for (const d of z.doors) {
    const vx = p.x - d.x, vy = p.y - DOOR_Y, vz = p.z - d.z, along = vx * d.nx + vz * d.nz;
    if (along <= 0) continue;
    const d2 = vx * vx + vy * vy + vz * vz;
    if (d2 < VIEW_M * VIEW_M && along > VIEW_COS * Math.sqrt(d2)) return d; // (height counts: from high above, no view in)
  }
  return null;
}
/** Is the point (the camera) where it sees into this hall (its layer number) through a doorway? */
export const viewInto = (layer: number, p: THREE.Vector3) => viewThrough(layer, p) !== null;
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

/** Is the hall's inside drawn with the camera at `p`: near it (on the map: its height doesn't count), or seeing in at a doorway. */
function seenFrom(z: (typeof zones)[number], p: THREE.Vector3, scale: number) {
  const d = NEAR * scale * z.reach, dx = Math.max(0, Math.abs(p.x - z.x) - z.ex), dz = Math.max(0, Math.abs(p.z - z.z) - z.ez);
  return dx * dx + dz * dz < d * d || viewInto(z.layer, p);
}
/**
 * On the cloud (fast travel, the flight in): what its rider will see on landing. The halls flown over on the way have
 * their insides left out: from up there only their roofs show, yet within reach of each (on the map) its altar, statues
 * and paintings were drawn and fetched, hall after hall, all the way across. The halls seen from where it lands have
 * theirs drawn from the start, and sent to the graphics chip on the way (GradualReveal.warm): there on arrival, not
 * all arriving at once then. null on foot.
 */
let flight: { eye: THREE.Vector3; yaw: number; on: boolean[] } | null = null;
let lastScale = 2;
/** While the camera is lower than this over a hall's walls' top, the take-off's first moment, its inside stays as it was. */
const LOW_M = 6;
/** The cloud sets off for (x, z), the ground there at `y`, to stand facing `yaw` (null: landed). */
export function setFlight(dest: { x: number; y: number; z: number; yaw: number } | null) {
  if (!dest) return void (flight = null);
  // (the camera on landing: behind the rider, a little above: player/cameraRig.ts, at walking distance)
  const eye = new THREE.Vector3(dest.x + Math.sin(dest.yaw) * 6, dest.y + 3.2, dest.z + Math.cos(dest.yaw) * 6), on: boolean[] = [];
  for (const z of zones) on[z.layer] = seenFrom(z, eye, lastScale);
  flight = { eye, yaw: dest.yaw, on };
}
/** On the cloud: where the camera will be on landing, and which way it will look (null on foot). */
export const flightView = () => flight;
/** On the cloud: is this hall's inside (its layer) seen from where it lands? null on foot. */
export const flightShows = (layer: number) => (flight ? flight.on[layer] === true : null);
/** On the cloud: the layers to draw ahead. The plain one (the lights are on it: the same lights, so the same shaders as the screen's) and the insides seen from the landing, with their halls' outsides. */
export function flightLayers() {
  let m = 1;
  if (flight) for (const z of zones) if (flight.on[z.layer]) m |= (1 << z.layer) | (1 << (NEAR_BASE + z.layer));
  return m;
}

/** Each frame: show the interiors of halls the camera is near or inside, or sees into through a doorway. `scale` widens the distance. */
export function updateInteriors(camera: THREE.Camera, scale: number) {
  const p = camera.position;
  camPos.copy(p);
  lastScale = scale;
  for (const z of zones) {
    let on = seenFrom(z, p, scale);
    if (flight) on = flight.on[z.layer] || (on && p.y < z.top + LOW_M); // (on the cloud: those seen from the landing; one by the take-off only till the camera's up past its roof)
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

/*
 * Inside a hall with no doorway in sight, nothing outside it shows: its walls stand all round the view. Yet three draws
 * all that's in the view's direction, through the walls: inside the front hall facing its altar, 1,016 of 1,184 draws
 * a frame were things wholly outside it (the plaza, the other halls, the trees and hills beyond). So the still world
 * outside the halls goes on layers of its own, the camera dropping them while it's well inside a hall and none of its
 * doorways is in the view (from a little before one comes into it: back, and the sun's shadows with them, in the same
 * frame, the shadow map drawn again with them). What touches a hall (its own walls, roof, porch and steps, the big
 * merged pieces that span it) is on that hall's own outside layer, kept while in it. Only the world's still things,
 * from its build: you, other people, animals and all that's added later stay on the plain layer, always drawn.
 */
const NEAR_BASE = zones.length; // (hall k's outside: NEAR_BASE + k, after the halls' insides' layers 1..n)
const OUT_LAYER = 31;
if (NEAR_BASE + zones.length >= OUT_LAYER) throw new Error('interiorCull: too many halls for the layers');
/** What touches a hall: its box this far out past its walls (eaves, porch, steps). */
const NEAR_M = 2.5;
const OUTSIDE_BITS = zones.reduce((m, z) => m | (1 << (NEAR_BASE + z.layer)), 1 << OUT_LAYER);
/** The halls' insides' layers, together (a thing on one is a hall's inside). */
export const INSIDE_BITS = zones.reduce((m, z) => m | (1 << z.layer), 0);

function worldBox(o: THREE.Object3D): THREE.Box3 | null {
  const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
  if ((o as THREE.InstancedMesh).isInstancedMesh) {
    const im = o as THREE.InstancedMesh;
    if (!im.boundingBox) im.computeBoundingBox();
    box.copy(im.boundingBox!).applyMatrix4(o.matrixWorld);
  } else if ((o as THREE.Sprite).isSprite) {
    box.setFromPoints([pt.setFromMatrixPosition(o.matrixWorld)]).expandByScalar(Math.max(o.scale.x, o.scale.y));
  } else if (g?.attributes?.position && ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine)) {
    if (!g.boundingBox) g.computeBoundingBox();
    box.copy(g.boundingBox!).applyMatrix4(o.matrixWorld);
  } else return null;
  return box.isEmpty() || !Number.isFinite(box.min.x + box.max.x + box.min.z + box.max.z) ? null : box;
}

/**
 * Once the world is built, merged and its insides assigned: the still world's things (under `roots`) on the plain
 * layer go on the outside layers. `skip`: things that wander. Nothing marked `userData.dynamic` (it may travel).
 */
export function assignOutside(roots: THREE.Object3D[], skip: Set<THREE.Object3D>) {
  let n = 0;
  const visit = (o: THREE.Object3D) => {
    if (skip.has(o) || o.userData.dynamic || o.userData.wanders || (o as THREE.Light).isLight) return;
    if (o.layers.mask === 1 && !(o as THREE.Group).isGroup) {
      const b = worldBox(o);
      if (b) {
        let mask = 0;
        for (const z of zones) if (b.max.x >= z.x - z.ex - NEAR_M && b.min.x <= z.x + z.ex + NEAR_M && b.max.z >= z.z - z.ez - NEAR_M && b.min.z <= z.z + z.ez + NEAR_M) mask |= 1 << (NEAR_BASE + z.layer);
        o.layers.mask = mask || 1 << OUT_LAYER;
        n++;
      }
    }
    for (const c of o.children) visit(c);
  };
  for (const r of roots) visit(r);
  return n;
}

let shutIn = 0;
const frustum = new THREE.Frustum(), projView = new THREE.Matrix4(), gapBox = new THREE.Box3();

/**
 * You at `eye`, inside a hall's walls: could a lamp outside at (x, z), lighting `r` m round it, light anything you see
 * out through one of the hall's doorways? Seen from above: the lamp's circle against the wedge from you out through
 * each doorway (the doorway taken `spare` m wider each side: the camera stands a little off from you). True outside the
 * halls, and in one that's never shut away (a lamp hall's open back, a shrine).
 */
export function litThroughDoorway(eye: THREE.Vector3, x: number, z: number, r: number, spare = 3): boolean {
  const zn = zones.find((q) => Math.abs(eye.x - q.x) < q.ex && Math.abs(eye.z - q.z) < q.ez);
  if (!zn || !zn.open) return true;
  const lx = x - eye.x, lz = z - eye.z;
  for (const d of zn.gaps) {
    if ((x - d.x) * d.nx + (z - d.z) * d.nz < -r) continue; // (wholly on the hall's side of that wall)
    const ax = -d.nz, az = d.nx, w = d.half + spare;
    const ax1 = d.x + ax * w - eye.x, az1 = d.z + az * w - eye.z, ax2 = d.x - ax * w - eye.x, az2 = d.z - az * w - eye.z; // (to its two jambs)
    const turn = ax1 * az2 - az1 * ax2, c1 = ax1 * lz - az1 * lx, c2 = lx * az2 - lz * ax2;
    if (Math.abs(turn) < 1e-6) return true; // (standing in the doorway's own line: all of the outside)
    if (c1 * turn >= 0 && c2 * turn >= 0) return true; // (between the two: in the wedge)
    // (outside it: within its reach of either edge, out past you)
    const l1 = Math.hypot(ax1, az1) || 1, l2 = Math.hypot(ax2, az2) || 1;
    if ((Math.abs(c1) / l1 <= r && ax1 * lx + az1 * lz > -r * l1) || (Math.abs(c2) / l2 <= r && ax2 * lx + az2 * lz > -r * l2)) return true;
  }
  return false;
}
/** The view's margin round a doorway: the outside comes back while a doorway is still this far out of the view. */
const GAP_M = 1.2;
/**
 * Each frame, after the camera's placed (and after updateInteriors): in a hall with no doorway in view, the outside's
 * layers off (and the other halls' insides); else on. `allowed` false: always on. Whether that changed this frame (the
 * shadows are then drawn again this frame).
 */
export function updateOutside(camera: THREE.PerspectiveCamera, allowed: boolean): boolean {
  const p = camera.position;
  let k = 0;
  if (allowed) {
    for (const z of zones) {
      if (!z.open || Math.abs(p.x - z.x) > z.ex - INNER - 0.6 || Math.abs(p.z - z.z) > z.ez - INNER - 0.6 || p.y > z.top + 6 || p.y < PLATFORM_H - 0.5) continue;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      let seen = false;
      for (const d of z.gaps) {
        const ax = -d.nz, az = d.nx, w = d.half + GAP_M; // (along the wall)
        gapBox.makeEmpty();
        for (const sa of [-1, 1]) for (const sn of [-1, 1]) gapBox.expandByPoint(pt.set(d.x + ax * w * sa + d.nx * GAP_M * sn, PLATFORM_H - 1, d.z + az * w * sa + d.nz * GAP_M * sn));
        gapBox.max.y = PLATFORM_H + 3.9 + 1.5;
        if (frustum.intersectsBox(gapBox)) { seen = true; break; }
      }
      if (!seen) k = z.layer;
      break;
    }
  }
  const changed = k !== shutIn;
  shutIn = k;
  if (!k) camera.layers.mask |= OUTSIDE_BITS;
  else camera.layers.mask = (camera.layers.mask & ~OUTSIDE_BITS & ~(INSIDE_BITS & ~(1 << k))) | (1 << (NEAR_BASE + k)) | (1 << k);
  return changed;
}
