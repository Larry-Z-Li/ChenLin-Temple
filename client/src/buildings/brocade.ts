import * as THREE from 'three';
import { assetUrl } from '../content/manifest';
import { firstTexture } from '../core/loadQueue';

/** Mustard-gold floral brocade tile size in metres (one repeat of the wallpaper). */
const TILE = 1.6;

let sharedMat: THREE.MeshStandardMaterial | null = null;

function brocadeMaterial() {
  if (sharedMat) return sharedMat;
  const map = firstTexture(assetUrl('walls', 'brocade-mustard.webp'));
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  sharedMat = new THREE.MeshStandardMaterial({ map, color: 0xffffff, roughness: 0.78, metalness: 0.04 });
  return sharedMat;
}

/**
 * Inner-face brocade wallpaper for a hall side wall: a flat panel facing into the room (+Z local),
 * tiled so the floral pattern repeats every ~TILE m. Caller sets position/rotation onto west/east.
 * UVs are scaled on the geometry so one shared texture works for every panel size.
 */
export function brocadePanel(width: number, height: number) {
  const geo = new THREE.PlaneGeometry(width, height);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * width) / TILE, (uv.getY(i) * height) / TILE);
  uv.needsUpdate = true;
  const panel = new THREE.Mesh(geo, brocadeMaterial());
  panel.userData.dynamic = true; // keep out of static merge (shared mat + custom UVs)
  return panel;
}
