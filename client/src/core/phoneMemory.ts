import type * as THREE from 'three';
import { BufferAttribute } from 'three';
import { graphicsLevel, isTouchDevice } from '../config/settings';

/**
 * Memory on a phone on low graphics. Every picture kept to 512 pixels on its longer side. Phones on low ran out of memory flying in
 * and landing (some 250 MB sent to the graphics chip by then, two thirds of it pictures: signs, boards, wood and plaster,
 * steles, statues; iPhone 12-14 above all), while a phone on low draws the whole screen at about 390 by 660: a picture
 * larger than 512 shows no more there than one of 512. Three ways in, all from the one cap:
 *  - the renderer's largest picture lowered to it, so three makes any larger one smaller as it sends it (pictures and
 *    canvases alike, and a canvas drawn again later just the same);
 *  - a compressed (KTX2) picture's larger sizes dropped as it's loaded (three won't shrink those: it sends what's there);
 *  - the signs' and boards' canvases (core/textures.ts canvasTexture, buildings/signs.ts) drawn small to begin with, so
 *    the page holds the small one too, not a large one beside it (their lettering sharper so than made smaller after).
 * And the static merge's geometry kept lean (slimGeometry, below): the rest of what a phone held.
 * Decided once, at the start: the level chosen then (High tried later on in the visit keeps them so till the next load).
 *
 * A phone on medium or high keeps them to 1024: its screen is some 1170 pixels across at most, so a picture filling it
 * shows all of 1024, and the statues' 2048 pictures, a quarter of the memory each at 1024, were what an iPhone on High
 * ran out of (the reports). Computers keep every picture as made.
 */
export const PHONE_LOW_PICTURE = 512;
export const PHONE_PICTURE = 1024;
let decided: number | null = null;
/** (worked out at its first asking, as the temple's built: after the start's own changes to the level, a crash's drop to low among them) */
const capNow = () => (decided ??= !isTouchDevice ? 0 : graphicsLevel() === 'low' ? PHONE_LOW_PICTURE : PHONE_PICTURE);

/** The largest a picture is kept here (its longer side), or 0: as made. */
export function pictureCap() {
  return capNow();
}

/** The renderer: told its largest picture is the cap (it shrinks larger ones as it sends them). */
export function capRendererPictures(renderer: THREE.WebGLRenderer) {
  const cap = capNow();
  if (cap) renderer.capabilities.maxTextureSize = Math.min(renderer.capabilities.maxTextureSize, cap);
}

/** A compressed picture just loaded: its sizes above the cap dropped (the largest kept is the first at or under it). */
export function trimCompressed(t: THREE.Texture) {
  const ct = t as THREE.CompressedTexture, cap = capNow();
  if (!cap || !ct.isCompressedTexture || !ct.mipmaps || ct.mipmaps.length < 2) return;
  let n = 0;
  while (n < ct.mipmaps.length - 1 && Math.max(ct.mipmaps[n].width, ct.mipmaps[n].height) > cap) n++;
  if (!n) return;
  ct.mipmaps = ct.mipmaps.slice(n);
  const im = ct.image as { width: number; height: number };
  im.width = ct.mipmaps[0].width;
  im.height = ct.mipmaps[0].height;
}

/** How much smaller to draw a canvas of this size (1: as asked). */
export function canvasScale(w: number, h: number) {
  const m = Math.max(w, h), cap = capNow();
  return cap && m > cap ? cap / m : 1;
}

/** A phone on low (the pictures kept smallest). */
export function lowPhone() {
  return capNow() === PHONE_LOW_PICTURE;
}

/** Any phone: the static merge's geometry kept lean (slimGeometry: nothing to be seen by it, the surfaces' wear going by
 * where a point is, not its picture coordinates; a third of the merged temple's memory). Once only low phones. */
export function leanGeometry() {
  return isTouchDevice;
}

/**
 * One of the static merge's geometries (core/staticMerge.ts), on a phone: its normals kept as bytes and its
 * colours as 16-bit numbers, not 32-bit floats (a quarter and half the memory: no difference to be seen, the normals
 * good to a degree and the colours to a 65 000th), and, where its material has no picture (the plain ones baked into
 * vertex colours), its picture coordinates dropped (all zeros, kept only to merge alike). The merge makes these
 * afresh and nothing else uses them, so nothing reads them as floats after. A third of the merged temple's memory, on
 * the graphics chip and in the page both.
 */
export function slimGeometry(g: THREE.BufferGeometry, noPictures: boolean) {
  const n = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (n && n.array instanceof Float32Array && n.itemSize === 3) {
    const src = n.array, out = new Int8Array(src.length);
    for (let i = 0; i < src.length; i++) out[i] = Math.round(Math.max(-1, Math.min(1, src[i])) * 127);
    g.setAttribute('normal', new BufferAttribute(out, 3, true));
  }
  const c = g.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (c && c.array instanceof Float32Array) {
    const src = c.array;
    let ok = true;
    for (let i = 0; i < src.length; i++) if (!(src[i] >= 0 && src[i] <= 1)) { ok = false; break; } // (only what a 0-1 number holds)
    if (ok) {
      const out = new Uint16Array(src.length);
      for (let i = 0; i < src.length; i++) out[i] = Math.round(src[i] * 65535);
      g.setAttribute('color', new BufferAttribute(out, c.itemSize, true));
    }
  }
  if (noPictures && g.getAttribute('uv')) g.deleteAttribute('uv');
}
