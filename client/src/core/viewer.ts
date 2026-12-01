import * as THREE from 'three';

/** Where the camera is, as of this frame (set by the game's loop before the updaters run): for those that needn't
 * animate what's too far off to see. */
export const viewer = new THREE.Vector3();

/** `x, y, z` further than `r` metres from the camera. */
export const farFromViewer = (x: number, y: number, z: number, r: number) => (x - viewer.x) ** 2 + (y - viewer.y) ** 2 + (z - viewer.z) ** 2 > r * r;
