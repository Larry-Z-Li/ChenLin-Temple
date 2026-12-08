import type * as THREE from 'three';
import { BufferAttribute, type InterleavedBuffer, type InterleavedBufferAttribute } from 'three';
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

/** A compressed picture just loaded: its sizes above the cap (the phone's, or the one given) dropped (the largest kept is the first at or under it). */
export function trimCompressed(t: THREE.Texture, cap = capNow()) {
  const ct = t as THREE.CompressedTexture;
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

/**
 * A piece of the merged world, on a phone: once the graphics chip has it, the page's own copy is let go. The page kept
 * every point of the temple twice (its own arrays, and the chip's copy of them): some 100 MB an iPhone's browser counted
 * against the page, and killed it for, walking the temple. The merged world never changes and is never sent again (a
 * lost graphics context reloads the page: game.ts), so only two things read the page's copy after it's sent: the
 * frustum's bounds (worked out here, before) and the birds, finding their perches on the built roofs by casting rays at
 * them over their first minutes (world/birds.ts): the copies go once they have (perchesFound). Left empty, not null:
 * anything that did read one later finds nothing there, and goes on.
 */
type Sent = BufferAttribute | InterleavedBuffer;
const sent = new Set<Sent>();
let perched = false, letGo = 0;
const empty = (a: Sent) => {
  const C = a.array.constructor as new (n: number) => THREE.TypedArray;
  letGo += a.array.byteLength;
  a.array = new C(0);
};
export function chipKeeps<G extends THREE.BufferGeometry>(g: G): G {
  if (!isTouchDevice) return g;
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (!g.boundingBox) g.computeBoundingBox();
  // (an interleaved attribute's buffer is what the chip is sent, once for every attribute in it: the models' packed
  // positions and normals, 6 and 3 bytes a point in strides of 8 and 4, are each one of those)
  const bufs = new Set<Sent>();
  for (const a of [...Object.values(g.attributes), g.index]) {
    if (!a) continue;
    const il = a as InterleavedBufferAttribute;
    bufs.add(il.isInterleavedBufferAttribute ? il.data : (a as BufferAttribute));
  }
  // (three's InterleavedBuffer has onUpload as BufferAttribute does; its types leave it out)
  for (const b of bufs) (b as BufferAttribute).onUpload(function (this: Sent) { if (perched) empty(this); else sent.add(this); });
  return g;
}
/**
 * A canvas drawn for good (or drawn again only until `settled` says it's done: a sign's font, a picture coming in): on a
 * phone, its pixels let go once the chip has them. Held twice before (the page's copy and the chip's): some 80 MB of the
 * 106 MB of canvases a phone kept, the night light map alone 16. Not for one drawn again later: it would come out blank.
 * The graphics given back after a loss reload the page (game.ts), as for the geometry: nothing left to send again.
 */
export function chipKeepsCanvas<T extends THREE.Texture>(tex: T, settled: () => boolean = () => true): T {
  if (!isTouchDevice) return tex;
  const before = tex.onUpdate;
  tex.onUpdate = () => {
    before?.call(tex);
    const c = tex.image as HTMLCanvasElement | undefined;
    if (!c || typeof c.getContext !== 'function' || !c.width || !settled()) return;
    letGo += c.width * c.height * 4;
    c.width = c.height = 0;
  };
  return tex;
}

/**
 * A compressed (KTX2) picture just loaded: on a phone, its data let go once the chip has it. The page kept each one
 * twice (the transcoded sizes, and the chip's copy of them): some 20 MB of the statues', bells' and steles' pictures.
 * Three makes copies of one picture for the materials that use it with other settings (the model loader does, for a
 * picture used two ways), each sent to the chip by itself from the same data: so the data goes only once every copy
 * made has been sent. A copy never drawn keeps it, as before. Not for one sent again later (a lost graphics context
 * reloads the page; a statue let go is fetched afresh: buildings/statue.ts).
 */
export function chipKeepsCompressed<T extends THREE.Texture>(tex: T): T {
  const ct = tex as unknown as THREE.CompressedTexture;
  if (!isTouchDevice || !ct.isCompressedTexture || !ct.mipmaps?.length) return tex;
  const mips = ct.mipmaps as { data?: ArrayBufferView }[], waiting = new Set<THREE.Texture>();
  let gone = false;
  const keep = (t: THREE.Texture) => {
    waiting.add(t);
    const before = t.onUpdate, clone = t.clone;
    t.onUpdate = () => {
      before?.call(t);
      waiting.delete(t);
      if (waiting.size || gone) return;
      gone = true;
      for (const m of mips) if (m.data && m.data.byteLength) (letGo += m.data.byteLength), (m.data = new Uint8Array(0));
    };
    t.clone = function (this: THREE.Texture) {
      const c = clone.call(this);
      if (!gone) keep(c); // (made after it's gone: as it came, nothing to wait for)
      return c;
    } as typeof t.clone;
  };
  keep(tex);
  return tex;
}

/** The birds have found their perches: what the chip has of the merged world is the only copy from here on. */
export function perchesFound() {
  perched = true;
  sent.forEach(empty);
  sent.clear();
}
/** How much of the page's copy of the world has been let go (bytes; 0 on a computer): it can't be sent to the chip again. */
export const worldLetGo = () => letGo;
