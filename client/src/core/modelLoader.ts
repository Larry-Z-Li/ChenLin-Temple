import type * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { trimCompressed } from './phoneMemory';

/**
 * The models' loader: their textures may be KTX2 (scripts/ktx2-model.mjs: kept compressed on the GPU, ASTC on phones and
 * BC7 on computers, a quarter the memory of JPEGs unpacked to pixels) and their geometry meshopt-compressed. The KTX2
 * transcoder (public/basis/, from three's examples) is set up once the renderer exists: it picks what this GPU keeps.
 */
let ktx2: KTX2Loader | null = null;
export function initModelLoading(renderer: THREE.WebGLRenderer) {
  if (ktx2) return;
  const k = (ktx2 = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer));
  // (a phone on low: each picture's sizes over 512 dropped as it comes, core/phoneMemory.ts; what GLTFLoader asks for comes through load)
  const load = k.load.bind(k);
  k.load = (url, onLoad, onProgress, onError) => load(url, (t) => { trimCompressed(t); onLoad?.(t); }, onProgress, onError);
}
export function modelLoader() {
  const l = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  if (ktx2) l.setKTX2Loader(ktx2);
  return l;
}
