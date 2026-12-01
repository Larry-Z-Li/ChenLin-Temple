import * as THREE from 'three';
import { assetUrl, type ThangkaEntry } from '../content/manifest';

const loader = new THREE.TextureLoader();

/**
 * Flat thangka on the wall — no rollers or mount.
 * Sized to the largest rectangle that fits in `slotW` × `slotH` while keeping the image's aspect ratio
 * (nothing cropped or stretched). Origin at the panel centre, facing +Z.
 */
export function buildThangka(entry: ThangkaEntry | null, slotW: number, slotH: number) {
  // Start with a slot-filling plane; once the image loads we shrink to its aspect inside the slot.
  const mat = new THREE.MeshStandardMaterial({ color: 0xe9dfc6, roughness: 0.85 });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  panel.scale.set(slotW, slotH, 1);
  panel.userData.dynamic = true;
  panel.position.z = 0.03;

  if (entry) {
    loader.load(
      assetUrl('thangkas', entry.file),
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        const img = tex.image as { width: number; height: number };
        const aspect = img.width / Math.max(1, img.height);
        // Contain: largest size inside the wall slot that keeps the painting's proportions.
        let w = slotW, h = slotH;
        if (aspect > slotW / slotH) h = slotW / aspect;
        else w = slotH * aspect;
        panel.scale.set(w, h, 1);
        mat.map = tex;
        mat.color.set(0xffffff);
        mat.needsUpdate = true;
      },
      undefined,
      () => console.warn(`[thangka] could not load ${entry.file}`),
    );
  }
  return panel;
}
