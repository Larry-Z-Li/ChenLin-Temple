import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STUPA_COURT } from '../config/layout';
import { assetUrl, ownServerUrl } from '../content/manifest';
import type { WorldContext } from '../core/context';
import { cullFar } from '../core/farCull';
import { modelLoader } from '../core/modelLoader';

/**
 * The south gate's, as you come up to it: on your right, just out from the wall (asked for at world (7.4, 46), then
 * a step to the left, toward the gate: 1.1 m clear of its roof's end). The gate's stone lanterns stand beyond them
 * (config/layout.ts STONE_LANTERNS), path lamps 2.8 m off at least (world/lanterns.ts).
 */
const SOUTH = { x: 5.9, z: 46 };

/** Where the eight stand, a pair at each gate (one each side of it), and which way they face (the model's front, its +z, toward the way in). */
export function stupaStelePlaces() {
  const { x: cx, z: cz } = STUPA_COURT, oz = SOUTH.z - cz;
  return [0, 1, 2, 3].flatMap((k) => [1, -1].map((side) => {
    const a = (k * Math.PI) / 2, ox = side * (SOUTH.x - cx);
    return { x: cx + ox * Math.cos(a) + oz * Math.sin(a), z: cz - ox * Math.sin(a) + oz * Math.cos(a), yaw: a };
  }));
}

/**
 * The stupa's name, 尊勝和平滿願寶塔, on a stele borne by a dragon-turtle (贔屭), 5 m tall, a pair at each of its court's
 * four gates, one each side: the south gate's right-hand one where it was asked for, its twin mirrored across the gate,
 * the other gates' the same, turned round the court, all facing the way in. A model (Meshy AI's, 1.75 million triangles) made small in Blender: 20 000 triangles, its colour and carving baked
 * onto it (scripts/bake-stele.py; models/stupa-stele.glb, its textures kept compressed on the GPU). One model, eight
 * copies, each drawn within 80 m (160 on high). It comes when it has downloaded; on all devices and graphics levels.
 */
export function buildStupaSteles(ctx: WorldContext) {
  const spots = stupaStelePlaces().map(({ x, z, yaw }) => {
    const y = Math.min(...[[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([dx, dz]) => ctx.ground.heightAt(x + dx, z + dz))) - 0.05; // (its plinth's foot on the lowest of the ground under it)
    ctx.collisions.addCircle(x, z, 1.35);
    return { x, y, z, yaw };
  });
  const url = assetUrl('models', 'stupa-stele.glb');
  const place = (gltf: GLTF) => {
    let mesh: THREE.Mesh | undefined;
    gltf.scene.traverse((o) => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
    if (!mesh) return console.warn('[stele] stupa-stele.glb: no mesh in it');
    (mesh.material as THREE.Material).side = THREE.FrontSide;
    for (const s of spots) {
      const m = new THREE.Mesh(mesh.geometry, mesh.material);
      m.name = 'stupa-stele';
      m.position.set(s.x, s.y, s.z);
      m.rotation.y = s.yaw;
      m.castShadow = m.receiveShadow = true;
      m.updateMatrixWorld(true);
      m.matrixAutoUpdate = false;
      ctx.scene.add(m);
      cullFar(m, 80, m.position.clone());
    }
  };
  modelLoader().load(url, place, undefined, (e) => {
    const own = ownServerUrl(url); // (from the CDN and it failed: our own server)
    if (own) modelLoader().load(own, place, undefined, (e2) => console.warn('[stele] could not load stupa-stele.glb', e2));
    else console.warn('[stele] could not load stupa-stele.glb', e);
  });
}
