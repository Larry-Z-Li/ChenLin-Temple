import * as THREE from 'three';
import { assetUrl, type ThangkaEntry } from '../content/manifest';
import { isTouchDevice } from '../config/settings';
import { applyNightLight } from '../world/lightPool';
import { box, cylinder, mat } from './materials';

const loader = new THREE.TextureLoader();
/** On a phone a painting is drawn at most this many pixels on its long side (a scroll 2.3 m tall needs no more; the
 * full 1280 × 1900 is some 13 MB of graphics memory each). */
const PHONE_MAX_PX = 768;
/** One texture a painting, however many scrolls show it (each loaded its own copy). */
const paintings = new Map<string, Promise<THREE.Texture>>();
function painting(file: string) {
  let p = paintings.get(file);
  if (!p) {
    p = new Promise<THREE.Texture>((resolve, reject) => loader.load(assetUrl('thangkas', file), resolve, undefined, reject)).then((tex) => {
      const img = tex.image as HTMLImageElement;
      const k = PHONE_MAX_PX / Math.max(img.width, img.height);
      if (isTouchDevice && k < 1) {
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        tex.dispose();
        tex = new THREE.CanvasTexture(c);
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      return tex;
    });
    p.catch(() => paintings.delete(file)); // (failed: the next scroll to want it tries again)
    paintings.set(file, p);
  }
  return p;
}

/**
 * A hanging scroll mount: brocade border, silk panel, top & bottom rods.
 * The panel is blank silk until its painting (from /assets/thangkas/index.json) arrives, set in the silk at its own
 * proportions.
 * Built facing +Z; the caller rotates it onto a wall.
 * `lightScale`: <1 for slots 1–2 — scales real scene lighting (hemi/sun/env/points). Painted hall glow alone
 * made no visible difference; wash there is from frontal scene lights.
 */
export function buildThangka(entry: ThangkaEntry | null, width = 1.5, height = 2.3, lightScale = 1) {
  const g = new THREE.Group();
  const k = width / 1.5, border = 0.16 * k; // (the mount and rods in proportion: a 1.5 m scroll's)
  // (box() is placed by its foot: each from its bottom edge, the frame from the bottom rod up to the top one, the mount
  // centred on the painting. Placed by their middles, both stood half their height above the rods and the painting.)
  g.add(box(width + border * 2, height + border * 2.6, 0.03, mat(0x7a1f1f, { roughness: 0.7 }), 0, -(height + border * 2.6)));
  // Layers ~8 mm apart (frame, mount, painting) so they don't flicker into each other from across a hall.
  g.add(box(width + border, height + border, 0.035, mat(0x2b4c8c, { roughness: 0.7 }), 0, -(height + border) - border * 0.3, 0.006));

  const panelMat = new THREE.MeshStandardMaterial({ color: 0xe9dfc6, roughness: 0.85, envMapIntensity: lightScale < 1 ? 0 : 1 });
  if (lightScale !== 1) {
    const scale = lightScale;
    // Instance onBeforeCompile replaces the prototype patch — keep applyNightLight, then dim real lighting.
    panelMat.onBeforeCompile = (sh) => {
      applyNightLight(sh);
      sh.uniforms.uThangkaLight = { value: scale };
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uThangkaLight;')
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
	reflectedLight.directDiffuse *= uThangkaLight;
	reflectedLight.indirectDiffuse *= uThangkaLight;
	reflectedLight.directSpecular *= uThangkaLight * 0.25;
	reflectedLight.indirectSpecular *= 0.0;`,
        )
        .replace(
          /totalEmissiveRadiance \+= diffuseColor\.rgb \* hallGlow \* mix\( 0\.7, 1\.0, nightLevel \);/,
          'totalEmissiveRadiance += diffuseColor.rgb * hallGlow * mix( 0.7, 1.0, nightLevel ) * uThangkaLight;',
        );
    };
    panelMat.customProgramCacheKey = () => `thangkaLight${scale}`;
  }
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(width, height), panelMat);
  panel.userData.dynamic = true; // its image (and size) arrive later: kept out of static merging
  panel.position.set(0, -height / 2 - border * 0.8, 0.032);
  g.add(panel);

  const rodMat = mat(0xc9a24a, { metalness: 0.6, roughness: 0.4 });
  const top = cylinder(0.035 * k, 0.035 * k, width + border * 3, rodMat, 0, 0, 0.02, 8);
  top.rotation.z = Math.PI / 2;
  top.position.y = 0.02;
  const bottom = top.clone();
  bottom.position.y = -(height + border * 2.6);
  g.add(top, bottom);

  if (entry) {
    painting(entry.file).then(
      (tex) => {
        // Letterbox inside the frame to preserve the image's aspect ratio.
        const img = tex.image as { width: number; height: number };
        const aspect = img.width / img.height, frame = width / height;
        panel.scale.set(aspect < frame ? aspect / frame : 1, aspect < frame ? 1 : frame / aspect, 1);
        panelMat.map = tex;
        panelMat.color.set(0xffffff);
        panelMat.needsUpdate = true;
      },
      () => console.warn(`[thangka] could not load ${entry.file}`), // (the scroll stays blank silk)
    );
  }
  return g;
}
