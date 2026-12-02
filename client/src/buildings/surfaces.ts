import * as THREE from 'three';
import { assetUrl } from '../content/manifest';
import { firstTexture } from '../core/loadQueue';
import { applyNightLight } from '../world/lightPool';
import { isTouchDevice } from '../config/settings';

/**
 * Photo surfaces (Poly Haven, CC0: see assets/walls and assets/surfaces CREDITS.md) mapped by world position rather than
 * the meshes' own UVs, so every piece, whatever its size and however it's merged or instanced, shows the photo at the
 * same scale on whichever face it is. Each is tinted so it averages the flat colour it replaces: the look stays the
 * same from afar, with the grain and texture up close.
 */
type Kind = 'plaster' | 'darkWood' | 'stone' | 'planks';
const SETS: Record<Kind, { folder: string; base: string; tile: number; avg: [number, number, number] }> = {
  // (avg: the photo's average colour, sRGB 0-255, measured once, so a tint can bring it to any target colour)
  plaster: { folder: 'walls', base: 'plaster', tile: 2, avg: [170, 163, 159] },
  darkWood: { folder: 'surfaces', base: 'dark-wood', tile: 1.2, avg: [93, 43, 24] },
  stone: { folder: 'surfaces', base: 'japanese-stone-wall', tile: 2.2, avg: [124, 120, 111] },
  planks: { folder: 'surfaces', base: 'dark-planks', tile: 1.5, avg: [83, 74, 62] }, // (the halls' floors)
};
/** Which way wood grain runs on upright faces: 'along' as the photo (horizontal: beams, boards), 'up' (columns, posts). */
type Grain = 'along' | 'up';

const textures = new Map<Kind, { map: THREE.Texture; normalMap?: THREE.Texture; roughnessMap?: THREE.Texture }>();
function texturesOf(kind: Kind) {
  let t = textures.get(kind);
  if (t) return t;
  const { folder, base } = SETS[kind];
  const load = (file: string, colour: boolean) => {
    const tex = firstTexture(assetUrl(folder, file));
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    if (colour) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  // On a phone the photo alone, without its relief and roughness pictures: those two are 11 MB of graphics memory a
  // surface (43 MB for the four), on screens where their grain hardly shows; phones ran out of memory flying in.
  textures.set(kind, (t = isTouchDevice ? { map: load(`${base}-diff.jpg`, true) } : { map: load(`${base}-diff.jpg`, true), normalMap: load(`${base}-nor.jpg`, false), roughnessMap: load(`${base}-rough.jpg`, false) }));
  return t;
}

const toLinear = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
/** The tint that brings the photo's average to `target` (in linear light: so above 1 where the photo is darker). */
function tintFor(kind: Kind, target: number) {
  const avg = SETS[kind].avg, t = [(target >> 16) & 255, (target >> 8) & 255, target & 255];
  return new THREE.Color().setRGB(...(t.map((c, i) => toLinear(c) / toLinear(avg[i])) as [number, number, number]), THREE.LinearSRGBColorSpace);
}

/** A chunk of three's standard shader, reading its texture at the world-mapped coordinate instead of the mesh's UV. */
const worldUv = (chunk: string) => THREE.ShaderChunk[chunk as keyof typeof THREE.ShaderChunk].replace(/v(Map|NormalMap|RoughnessMap)Uv/g, 'plUv');

const mats = new Map<string, THREE.MeshStandardMaterial>();
/**
 * The photo surface `kind`, tinted to average `target` (the flat colour it replaces). `grain`: on upright faces, run the
 * photo's horizontal along (beams, boards) or up (columns, posts). `turn`: on level faces, run it along z instead of x
 * (floor planks parallel to the back wall of a hall facing east or west). `side`: DoubleSide for thin panels (gables).
 */
export function surface(kind: Kind, target: number, opts: { grain?: Grain; side?: THREE.Side; roughness?: number; turn?: boolean } = {}) {
  const grain = opts.grain ?? 'along', side = opts.side ?? THREE.FrontSide, turn = !!opts.turn, key = `${kind}|${target}|${grain}|${side}|${opts.roughness ?? 1}|${turn}`;
  let m = mats.get(key);
  if (m) return m;
  m = new THREE.MeshStandardMaterial({ color: tintFor(kind, target), roughness: opts.roughness ?? 1, side, ...texturesOf(kind) });
  const tile = SETS[kind].tile.toFixed(2);
  // upright faces: the photo's u along the wall and v up it; 'up' turns it a quarter, so its horizontal runs up
  const upright = grain === 'up' ? 'vec2(vPlW.y, h)' : 'vec2(h, vPlW.y)';
  m.onBeforeCompile = (sh) => {
    applyNightLight(sh); // (this replaces the lamplight patch every standard material gets: keep it)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlW;\nvarying vec3 vPlN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
	#ifdef USE_INSTANCING
	vPlW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
	vPlN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
	#else
	vPlW = (modelMatrix * vec4(transformed, 1.0)).xyz;
	vPlN = normalize(mat3(modelMatrix) * objectNormal);
	#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlW;\nvarying vec3 vPlN;')
      .replace('void main() {', `void main() {
	vec3 plA = abs(vPlN);
	float h = plA.x > plA.z ? vPlW.z : vPlW.x;
	vec2 plUv = (plA.y > 0.7 ? vPlW.${turn ? 'zx' : 'xz'} : ${upright}) / ${tile};`)
      .replace('#include <map_fragment>', worldUv('map_fragment'))
      .replace('#include <roughnessmap_fragment>', worldUv('roughnessmap_fragment'))
      .replace('#include <normal_fragment_begin>', worldUv('normal_fragment_begin'))
      .replace('#include <normal_fragment_maps>', worldUv('normal_fragment_maps'));
  };
  // (three tells shaders apart by the text of onBeforeCompile, the same for every surface: the kind, grain and tile it
  // bakes in must be part of the key too, or they'd all share the first one's)
  const base = THREE.MeshStandardMaterial.prototype.customProgramCacheKey;
  m.customProgramCacheKey = function (this: THREE.Material) {
    return `${base.call(this)}|surface:${kind}|${grain}|${tile}|${turn}`;
  };
  mats.set(key, m);
  return m;
}
