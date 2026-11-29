import * as THREE from 'three';
import { assetUrl } from '../content/manifest';
import { firstTexture } from '../core/loadQueue';
import { applyNightLight } from '../world/lightPool';

/**
 * The walls' plaster (Poly Haven's "Painted Plaster Wall", CC0: see assets/walls/CREDITS.md), mapped by world position
 * rather than the meshes' own UVs, so every wall, whatever its size and however it's merged, shows it at the same scale:
 * one repeat every TILE metres, on whichever face of the box or gable it is.
 */
const TILE = 2;
let tex: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture } | null = null;
const mats = new Map<THREE.Side, THREE.MeshStandardMaterial>();

function textures() {
  if (tex) return tex;
  const load = (file: string, colour: boolean) => {
    const t = firstTexture(assetUrl('walls', file));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return (tex = { map: load('plaster-diff.jpg', true), normalMap: load('plaster-nor.jpg', false), roughnessMap: load('plaster-rough.jpg', false) });
}

/** A chunk of three's standard shader, reading its texture at the world-mapped coordinate instead of the mesh's UV. */
const worldUv = (chunk: string) => THREE.ShaderChunk[chunk as keyof typeof THREE.ShaderChunk].replace(/v(Map|NormalMap|RoughnessMap)Uv/g, 'plUv');

/** The plaster for walls and gables (`side`: DoubleSide for the gables' thin panels). */
export function plaster(side: THREE.Side = THREE.FrontSide) {
  let m = mats.get(side);
  if (m) return m;
  // tinted so the plaster averages today's wall colour (THEME.wall, 0xefe6d2): the photo averages a mid grey
  // (170, 163, 159), so it's lifted about 2x in linear light, a touch warmer
  const color = new THREE.Color().setRGB(2.147, 2.161, 1.859, THREE.LinearSRGBColorSpace);
  m = new THREE.MeshStandardMaterial({ color, roughness: 1, side, ...textures() });
  m.onBeforeCompile = (sh) => {
    applyNightLight(sh); // (this replaces the lamplight patch every standard material gets: keep it)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlW;\nvarying vec3 vPlN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n\tvPlW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n\tvPlN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlW;\nvarying vec3 vPlN;')
      .replace('void main() {', `void main() {\n\tvec3 plA = abs(vPlN);\n\tvec2 plUv = (plA.y > 0.7 ? vPlW.xz : plA.x > plA.z ? vPlW.zy : vPlW.xy) / ${TILE.toFixed(1)};`)
      .replace('#include <map_fragment>', worldUv('map_fragment'))
      .replace('#include <roughnessmap_fragment>', worldUv('roughnessmap_fragment'))
      .replace('#include <normal_fragment_begin>', worldUv('normal_fragment_begin'))
      .replace('#include <normal_fragment_maps>', worldUv('normal_fragment_maps'));
  };
  mats.set(side, m);
  return m;
}
