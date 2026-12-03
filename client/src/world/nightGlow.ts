import * as THREE from 'three';
import { glowTexture } from '../core/textures';

type NightFn = (night: number) => void;
const tracked: NightFn[] = [];
/** The lamps' own bodies (lantern shells, lit windows, glowing paper): out of the fog after dark (see update). */
type Foggable = THREE.Material & { fog: boolean };
const lampBodies: Foggable[] = [];
let lampsClear = false;

/** Shared materials for things that glow more after dark (updated once per frame by the sky). */
export const nightGlow = {
  lanternBody: new THREE.MeshStandardMaterial({ color: 0xc8231c, roughness: 0.6, emissive: 0xff3a1a, emissiveIntensity: 0.35 }),
  lanternHalo: new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff7a40, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
  stoneWindow: new THREE.MeshStandardMaterial({ color: 0xffd08a, emissive: 0xffb54a, emissiveIntensity: 0.9 }),
  stoneHalo: new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffc070, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
  /** Warm paper of path lanterns and palace lanterns. */
  paper: new THREE.MeshStandardMaterial({ color: 0xfff0d6, roughness: 0.8, emissive: 0xffc27a, emissiveIntensity: 0.3 }),
  /** Run `fn(night)` every frame with the current darkness (0 = day, 1 = night). */
  track(fn: NightFn) {
    tracked.push(fn);
  },
  /** A material that glows after dark: by night it's drawn clear of the fog, like the lights of a city seen from afar. */
  lamp<M extends Foggable>(m: M): M {
    lampBodies.push(m);
    return m;
  },
  /** Whether the lamps are drawn clear of the fog now (night): the shaders built behind the loading screen are this way's. */
  get clear() {
    return lampsClear;
  },
  /**
   * Both versions of the lamps' shaders (fogged by day, clear of the fog by night) are built up front: `ask` is run with
   * the lamps as by night (`clear`) or by day, then they're put back as they are, before anything is drawn. Switching
   * later just picks the other one (three keeps every version a material has used), so dusk and dawn don't freeze it.
   */
  asIf(clear: boolean, ask: () => void) {
    const set = (c: boolean) => { for (const m of [this.lanternBody, this.stoneWindow, this.paper, ...lampBodies]) if (m.fog === c) (m.fog = !c), (m.needsUpdate = true); };
    set(clear);
    try { ask(); } finally { set(lampsClear); }
  },
  update(night: number) {
    // after dark every lamp shines through the fog, however far (by day they're fogged like everything else); the
    // switch recompiles their shaders, so it happens only as night falls or lifts
    const clear = night > 0.45;
    if (clear !== lampsClear) {
      lampsClear = clear;
      for (const m of [this.lanternBody, this.stoneWindow, this.paper, ...lampBodies]) (m.fog = !clear), (m.needsUpdate = true);
    }
    this.lanternBody.emissiveIntensity = 0.35 + 1.4 * night;
    // The round halos round lanterns, lamps and stone lantern windows are gone: a flat disc of light hung in the air
    // round every lamp read as a sticker, not as light (visitors said so). The lamps' own glow is in their bodies and
    // their light on the ground; on high graphics the picture's own glow (core/ambientShade.ts) bleeds soft light.
    this.lanternHalo.opacity = 0;
    this.lanternHalo.visible = false;
    this.stoneWindow.emissiveIntensity = 0.9 + 2.2 * night;
    this.stoneHalo.opacity = 0;
    this.stoneHalo.visible = false;
    this.paper.emissiveIntensity = 0.3 + 1.6 * night;
    for (const fn of tracked) fn(night);
  },
};

/** A material that gives light (a lamp's body: lantern shells, flames, glowing paper, lit windows): never culled by
 * distance with a hall's interior (see interiorCull), so lit halls glow from anywhere. */
export function isLampMaterial(m: THREE.Material | THREE.Material[] | undefined) {
  const one = Array.isArray(m) ? m[0] : m;
  return !!one && (one === nightGlow.lanternBody || one === nightGlow.paper || one === nightGlow.stoneWindow || lampBodies.includes(one as never));
}

/**
 * Lit material whose glow takes each vertex/instance colour, so one InstancedMesh can hold
 * lanterns of many colours that each shine in their own colour. The geometry needs a `color`
 * attribute (white is fine; the instance colour tints it).
 */
export function colourGlowMaterial(params: THREE.MeshStandardMaterialParameters, glow: (night: number) => number) {
  const m = nightGlow.lamp(new THREE.MeshStandardMaterial({ ...params, vertexColors: true, emissive: 0xffffff }));
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;');
  };
  m.customProgramCacheKey = () => 'colourGlow';
  nightGlow.track((n) => (m.emissiveIntensity = glow(n)));
  m.emissiveIntensity = glow(0);
  return m;
}

/** Give a geometry an all-white `color` attribute (for vertex-coloured materials). */
export function whiteColors(geo: THREE.BufferGeometry) {
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3));
  return geo;
}

/**
 * Soft additive halos (one draw call) at the given points, fading in after dark.
 * `size` is the halo diameter in metres; `day` is the opacity kept in daylight (e.g. indoor lamps). Only `flame` ones
 * are drawn now: the glow of a lit lamp cup. (The wide discs round lanterns and path lamps read as stickers hung in
 * the air, and went; with them, by mistake, went the lamps' flames' glow: a lit cup looked unlit.)
 */
export function haloPoints(positions: number[], colors: number[], size: number, max = 0.7, day = 0, flame = false) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({ map: glowTexture(), size, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: day, depthWrite: false, blending: THREE.AdditiveBlending });
  const points = new THREE.Points(geo, mat);
  if (flame) { // (a small flame's own glow: a lit lamp cup on a hall's shelves. These stay)
    nightGlow.track((n) => {
      mat.opacity = day + (max - day) * n;
      points.visible = mat.opacity > 0.01;
    });
    return points;
  }
  points.visible = false; // (a lantern's or a path lamp's: not drawn any more, see nightGlow.update. Kept, so whatever adds one needn't change)
  mat.opacity = 0;
  return points;
}
