import * as THREE from 'three';
import { chipKeepsCanvas } from '../core/phoneMemory';
import { assetUrl, type ThangkaEntry } from '../content/manifest';
import { isTouchDevice } from '../config/settings';
import { applyNightLight } from '../world/lightPool';
import { box, cylinder, mat } from './materials';
import { hallAt, viewThrough } from '../core/interiorCull';

const loader = new THREE.TextureLoader();
/**
 * Computers: a painting fetched and unpacked off the page (an ImageBitmap, flipped as it's unpacked), so sending it to
 * the graphics chip is a plain copy. Sent as a photo it cost 25-90 ms a painting on the page (the browser converted,
 * and often unpacked again, the 700 × 1024 picture there and then): walking into a hall, several in one frame, the
 * spikes in the walk log of 2026-12-07. (Phones keep the photo: they shrink it through a canvas first, below.)
 */
const bitmaps = !isTouchDevice && typeof createImageBitmap === 'function' ? new THREE.ImageBitmapLoader().setCrossOrigin('anonymous').setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none' }) : null;
/** On a phone a painting is drawn at most this many pixels on its long side (a scroll 2.3 m tall needs no more; the
 * full 1280 × 1900 is some 13 MB of graphics memory each). */
const PHONE_MAX_PX = 768;
/** One texture a painting, however many scrolls show it (each loaded its own copy). */
const paintings = new Map<string, Promise<THREE.Texture>>();
function painting(file: string) {
  let p = paintings.get(file);
  if (!p && bitmaps) {
    p = new Promise<ImageBitmap>((resolve, reject) => bitmaps.load(assetUrl('thangkas', file), resolve, undefined, reject)).then((bmp) => {
      const tex = new THREE.Texture(bmp as unknown as HTMLImageElement);
      tex.flipY = false; // (flipped already)
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      tex.needsUpdate = true;
      return tex;
    });
    p.catch(() => paintings.delete(file));
    paintings.set(file, p);
  }
  if (!p) {
    p = new Promise<THREE.Texture>((resolve, reject) => loader.load(assetUrl('thangkas', file), resolve, undefined, reject)).then(async (tex) => {
      const img = tex.image as HTMLImageElement;
      // (unpacked now, off to the side: left to itself the browser unpacked the photo only when it was first sent to the
      // graphics chip, in the middle of a frame, ten or so at once walking into a hall: a frame of a tenth of a second)
      await img.decode?.().catch(() => {});
      const k = PHONE_MAX_PX / Math.max(img.width, img.height);
      if (isTouchDevice && k < 1) {
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        tex.dispose();
        tex = chipKeepsCanvas(new THREE.CanvasTexture(c)); // (drawn once: the canvas goes once sent)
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
 * Scrolls whose painting waits until the camera comes within NEAR m of them: loaded with the world, every hall's 100
 * would be in graphics memory at once (on a phone some 2 MB each, on a computer near 4), flying in and anywhere else.
 * Loaded once there, they stay on a computer (a painting is shared by the scrolls that show it). On a phone they're let
 * go again once the camera is FAR off and can't see them through a doorway (hung: below): kept, a phone that went
 * round the halls held every painting it had passed, some 3 MB each with its smaller sizes, a couple of hundred MB of
 * graphics memory, and lost its graphics a few minutes into a visit (the reports). Fetched again, from the browser's
 * cache, on coming back within NEAR.
 */
type Waiting = { at: THREE.Object3D; load: () => void; drop?: () => void; hall?: number; nx?: number; nz?: number };
const waiting: Waiting[] = [];
const hung: Waiting[] = [];
const NEAR = 36, FAR = 70;
/** Scrolls showing each painting now: none left, its texture is let go. */
const users = new Map<string, number>();
const seen = new THREE.Vector3();
let since = 0;
const facing = new THREE.Vector3();
/**
 * A few times a second: start the paintings the camera has come near, and those it sees through a hall's doorway on
 * the wall across from it, facing out through it (the back wall's from the front door, the front wall's from the back
 * one: core/interiorCull.ts viewThrough). From the plaza the front hall's inside showed through its door, its statues
 * whole, and the scrolls behind them blank silk. Those on the side walls still wait till you come near.
 */
export function updateThangkas(dt: number, eye: THREE.Vector3) {
  if (!waiting.length || (since += dt) < 0.4) return;
  since = 0;
  for (let i = waiting.length - 1; i >= 0; i--) {
    const w = waiting[i];
    w.at.getWorldPosition(seen);
    if (w.hall === undefined) { // (once: its hall, a step in from the wall it hangs on, and the way it faces)
      facing.set(0, 0, 1).transformDirection(w.at.matrixWorld);
      w.hall = hallAt(seen.x + facing.x * 0.6, seen.z + facing.z * 0.6);
      (w.nx = facing.x), (w.nz = facing.z);
    }
    if (seen.distanceToSquared(eye) > NEAR * NEAR) {
      const door = w.hall ? viewThrough(w.hall, eye) : null;
      if (!door || door.nx * w.nx! + door.nz * w.nz! < 0.7) continue;
    }
    const w2 = waiting.splice(i, 1)[0];
    w2.load();
    if (isTouchDevice && w2.drop) hung.push(w2);
  }
  // (a phone: those hung far off, and not seen through a doorway, let go and waiting again)
  for (let i = hung.length - 1; i >= 0; i--) {
    const w = hung[i];
    w.at.getWorldPosition(seen);
    if (seen.distanceToSquared(eye) < FAR * FAR) continue;
    const door = w.hall ? viewThrough(w.hall, eye) : null;
    if (door && door.nx * w.nx! + door.nz * w.nz! >= 0.7) continue;
    hung.splice(i, 1);
    w.drop!();
    waiting.push(w);
  }
}

/** One scroll fewer shows this painting: the last, and its texture goes (the chip's copy freed; fetched again when wanted). */
function letGoOf(file: string) {
  const n = (users.get(file) ?? 1) - 1;
  if (n > 0) return void users.set(file, n);
  users.delete(file);
  const p = paintings.get(file);
  paintings.delete(file);
  void p?.then((t) => t.dispose(), () => {});
}

/**
 * A hanging scroll mount: brocade border, silk panel, top & bottom rods.
 * The panel is blank silk until its painting (from /assets/thangkas/index.json) arrives, set in the silk at its own
 * proportions: fetched when the camera first comes near it (updateThangkas).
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
    // (on top of the prototype's key, world/lightPool.ts: it carries the flood lights' generation, so these are rebuilt with the rest when those change)
    panelMat.customProgramCacheKey = () => `thangkaLight${scale}|${THREE.MeshStandardMaterial.prototype.customProgramCacheKey.call(panelMat)}`;
  }
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(width, height), panelMat);
  panel.userData.dynamic = true; // its image (and size) arrive later: kept out of static merging
  panel.userData.staysPut = true; // (...but it doesn't move: hidden with distance like the rest, core/drawDistance.ts)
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
    let shown = false, wanted = false; // (its painting on the silk now; asked for and not let go since)
    waiting.push({
      at: panel,
      load: () => {
        wanted = true;
        users.set(entry.file, (users.get(entry.file) ?? 0) + 1);
        painting(entry.file).then(
          (tex) => {
            if (!wanted) return; // (let go again before it came)
            // Letterbox inside the frame to preserve the image's aspect ratio.
            const img = tex.image as { width: number; height: number };
            const aspect = img.width / img.height, frame = width / height;
            panel.scale.set(aspect < frame ? aspect / frame : 1, aspect < frame ? 1 : frame / aspect, 1);
            panelMat.map = tex;
            panelMat.color.set(0xffffff);
            panelMat.needsUpdate = true;
            shown = true;
          },
          () => console.warn(`[thangka] could not load ${entry.file}`), // (the scroll stays blank silk)
        );
      },
      drop: () => { // (a phone, far off: blank silk again, and the painting let go if no other scroll shows it)
        if (!wanted) return;
        wanted = false;
        if (shown) {
          panelMat.map = null;
          panelMat.color.set(0xe9dfc6);
          panelMat.needsUpdate = true;
          panel.scale.set(1, 1, 1);
          shown = false;
        }
        letGoOf(entry.file);
      },
    });
  }
  return g;
}
