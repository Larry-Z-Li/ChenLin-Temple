import type * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { chipKeepsCompressed, pictureCap, trimCompressed } from './phoneMemory';
import { phoneModelUrl } from '../content/manifest';
import { bootLoad } from './loadQueue';

/**
 * The models' loader: their textures may be KTX2 (scripts/ktx2-model.mjs: kept compressed on the GPU, ASTC on phones and
 * BC7 on computers, a quarter the memory of JPEGs unpacked to pixels) and their geometry meshopt-compressed. The KTX2
 * transcoder (public/basis/, from three's examples) is set up once the renderer exists: it picks what this GPU keeps.
 */
let ktx2: KTX2Loader | null = null;
let loadAsMade: KTX2Loader['load'] | null = null;
let keepsCompressed = false, chipMax = 0;
export function initModelLoading(renderer: THREE.WebGLRenderer) {
  if (ktx2) return;
  // (its transcoder from the CDN, as everything else: half a megabyte every first visit, sent by our own server till
  // then, whose bandwidth is billed; from there only if the CDN's copy fails, once for every model waiting on it)
  const own = `${import.meta.env.BASE_URL}basis/`;
  const k = (ktx2 = new KTX2Loader().setTranscoderPath(__BASIS_CDN__ || own).detectSupport(renderer));
  if (__BASIS_CDN__) {
    const init = k.init.bind(k);
    let again: Promise<void> | null = null;
    k.init = () => init().catch(() => (again ??= ((k as unknown as { transcoderPending: unknown }).transcoderPending = null, k.setTranscoderPath(own), init())));
  }
  // (a phone on low: each picture's sizes over 512 dropped as it comes, core/phoneMemory.ts; what GLTFLoader asks for comes through load)
  const load = (loadAsMade = k.load.bind(k));
  const e = renderer.extensions, gl = renderer.getContext();
  keepsCompressed = e.has('WEBGL_compressed_texture_astc') || e.has('EXT_texture_compression_bptc') || e.has('WEBGL_compressed_texture_etc') || e.has('WEBGL_compressed_texture_s3tc');
  chipMax = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number; // (the chip's own limit: the renderer's is lowered on a phone, core/phoneMemory.ts)
  k.load = (url, onLoad, onProgress, onError) => load(url, (t) => { trimCompressed(t); onLoad?.(chipKeepsCompressed(t)); }, onProgress, onError);
}
/**
 * One KTX2 picture by itself, at the size it was made: not trimmed to a phone's picture cap as the models' are (the one
 * picture worth more there, the night sky's), only to what the chip can hold. Null where the chip keeps none of the
 * compressed kinds: unpacked to plain pixels it would take four times the memory, the very thing it's for.
 */
export function loadCompressedPicture(url: string): Promise<THREE.CompressedTexture> | null {
  const load = loadAsMade;
  if (!load || !keepsCompressed) return null;
  return new Promise((res, rej) => load(url, (t) => { trimCompressed(t, chipMax); res(chipKeepsCompressed(t)); }, undefined, rej));
}
export function modelLoader() {
  const l = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  if (ktx2) l.setKTX2Loader(ktx2);
  // A model once built, its file is let go. GLTFLoader hands back its parser with the model, and the parser keeps the
  // whole file as fetched (its packed geometry, its pictures as KTX2 files) and every piece unpacked from it, for as
  // long as anything holds what it handed back: the statues' cache does, for the visit. Some 200 MB of the page's memory
  // with the temple's statues in, none of it used again (the geometry and the pictures built from it are the model's
  // own): what an iPhone's browser killed the page for, walking the temple (the reports: no graphics lost first).
  const parse = l.parse.bind(l);
  l.parse = (data, path, onLoad, onError) => parse(data, path, (gltf) => {
    const p = gltf.parser as unknown as { cache?: { removeAll(): void }; extensions?: object; plugins?: object; json?: object } | null;
    try {
      p?.cache?.removeAll();
      if (p) p.extensions = {}, p.plugins = {}, p.json = {}; // (the file's body is its binary extension's; each plugin holds the parser)
    } catch { /* (a parser of another shape, a later three: only not let go) */ }
    (gltf as { parser: unknown }).parser = null;
    onLoad(gltf);
  }, onError);
  // A phone asks for the model's phone copy first (content/manifest.ts phoneModelUrl: its pictures only as large as it
  // keeps them), the model itself if that isn't there; a caller's own fallback (our own server) after both.
  const load = l.load.bind(l);
  l.load = (url, onLoadAs, onProgress, onErrorAs) => {
    // (counted while the loading screen is up: it waits for the models asked for: core/loadQueue.ts bootLoads)
    const end = bootLoad();
    const onLoad = (g: Parameters<typeof onLoadAs>[0]) => (end(), onLoadAs(g)), onError = (e: unknown) => (end(), onErrorAs?.(e));
    const phone = phoneModelUrl(url, pictureCap());
    if (!phone) return load(url, onLoad, onProgress, onError);
    load(phone, onLoad, onProgress, () => load(url, onLoad, onProgress, onError));
  };
  return l;
}
