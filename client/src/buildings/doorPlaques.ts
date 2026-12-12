import * as THREE from 'three';
import { assetUrl, ownServerUrl, type DoorMantraCatalog, type DoorMantraVariant } from '../content/manifest';
import { pictureCap } from '../core/phoneMemory';
import type { I18nKey } from '../i18n/locales/en';
import { mat } from './materials';

/**
 * Door plaques from /assets/plaques/index.json (setDoorMantraCatalog before halls are built):
 * - lintel 门槛咒牌: flat banners inside above hall doors (hall.ts)
 * - flanking 十相自在: shaped cutouts either side of the front door (時輪金剛殿)
 */
const ASPECT = 498 / 581; // (kalachakra-symbol.webp width / height; outline drawn in that square)
/** The photo's bottom rows are the plaque's lit lower edge, not its face: the outline stops this far up (of its height). */
const FOOT = 0.03;
/** The plaque's right half, top to foot (FOOT), in pairs: across from its middle (0 to 0.5 of its width), up from its foot (0 to 1 of its height). */
const HALF = [
  0, 1, 0.0342, 0.9914, 0.0624, 0.9828, 0.0956, 0.9741, 0.1288, 0.9655, 0.1549, 0.9569, 0.1791, 0.9483, 0.2002,
  0.9397, 0.2173, 0.931, 0.2334, 0.9224, 0.2485, 0.9138, 0.2586, 0.9052, 0.2676, 0.8966, 0.2767, 0.8879, 0.2847,
  0.8793, 0.2907, 0.8707, 0.2988, 0.8621, 0.3038, 0.8534, 0.3089, 0.8448, 0.3149, 0.8362, 0.328, 0.8276, 0.3491,
  0.819, 0.3652, 0.8103, 0.3783, 0.8017, 0.3893, 0.7931, 0.4004, 0.7845, 0.4095, 0.7759, 0.4175, 0.7672, 0.4245,
  0.7586, 0.4316, 0.75, 0.4376, 0.7414, 0.4427, 0.7328, 0.4467, 0.7241, 0.4517, 0.7155, 0.4557, 0.7069, 0.4588,
  0.6983, 0.4618, 0.6897, 0.4638, 0.681, 0.4658, 0.6724, 0.4678, 0.6638, 0.4688, 0.6552, 0.4688, 0.6466, 0.4698,
  0.6379, 0.4698, 0.6293, 0.4698, 0.6207, 0.4698, 0.6121, 0.4698, 0.6034, 0.4688, 0.5948, 0.4688, 0.5862, 0.4688,
  0.5776, 0.4668, 0.569, 0.4668, 0.5603, 0.4658, 0.5517, 0.4648, 0.5431, 0.4638, 0.5345, 0.4618, 0.5259, 0.4608,
  0.5172, 0.4598, 0.5086, 0.4577, 0.5, 0.4567, 0.4914, 0.4547, 0.4828, 0.4537, 0.4741, 0.4517, 0.4655, 0.4497,
  0.4569, 0.4477, 0.4483, 0.4457, 0.4397, 0.4437, 0.431, 0.4416, 0.4224, 0.4396, 0.4138, 0.4376, 0.4052, 0.4356,
  0.3966, 0.4326, 0.3879, 0.4306, 0.3793, 0.4286, 0.3707, 0.4258, 0.3621, 0.4228, 0.3534, 0.4198, 0.3448, 0.4165,
  0.3362, 0.4142, 0.3276, 0.4128, 0.319, 0.4122, 0.3103, 0.4131, 0.3017, 0.417, 0.2931, 0.4252, 0.2845, 0.4378,
  0.2759, 0.4532, 0.2672, 0.4682, 0.2586, 0.4799, 0.25, 0.4878, 0.2414, 0.4919, 0.2328, 0.4938, 0.2241, 0.4946,
  0.2155, 0.4946, 0.2069, 0.4938, 0.1983, 0.4921, 0.1897, 0.4896, 0.181, 0.4863, 0.1724, 0.4826, 0.1638, 0.4785,
  0.1552, 0.4741, 0.1466, 0.4692, 0.1379, 0.4638, 0.1293, 0.4579, 0.1207, 0.4515, 0.1121, 0.4449, 0.1034, 0.4385,
  0.0948, 0.4323, 0.0862, 0.4264, 0.0776, 0.4195, 0.069, 0.4103, 0.0603, 0.398, 0.0517, 0.3837, 0.0431, 0.3699,
  0.0345, 0.351, 0.03,
];

export type DoorMantraId = string;

/** Fallback if /assets/plaques/index.json failed to load. */
const FALLBACK: DoorMantraCatalog = {
  default: 'zhoupai',
  variants: {
    zhoupai: { file: 'doorway-mantra-zhoupai.webp', aspect: 3.225, nameKey: 'plaque.doorwayMantra' },
    kalachakra: {
      file: 'kalachakra-symbol.webp',
      aspect: 0.857,
      nameKey: 'plaque.kalachakra',
      hang: 'flanking',
    },
  },
  halls: { shilun: { frontDoorMantra: 'zhoupai', flanking: 'kalachakra' } },
};

let catalog: DoorMantraCatalog = FALLBACK;

/** Install the plaques/index.json catalog (call once before halls are built). */
export function setDoorMantraCatalog(data: DoorMantraCatalog) {
  catalog = data?.variants && Object.keys(data.variants).length ? data : FALLBACK;
}

export const doorMantraVariant = (id: DoorMantraId): DoorMantraVariant | undefined => catalog.variants[id];

/** Which lintel variant hangs above a hall door (`frontDoorMantra` or `backDoorMantra`). */
export function doorMantraForHall(hallId: string, which: 'frontDoorMantra' | 'backDoorMantra'): DoorMantraId {
  const entry = catalog.halls[hallId];
  const id = (which === 'backDoorMantra' ? entry?.backDoorMantra : entry?.frontDoorMantra) ?? entry?.frontDoorMantra ?? catalog.default;
  return catalog.variants[id] ? id : catalog.default;
}

/** Shaped flanking plaques either side of the front door (`halls.*.flanking` in index.json). */
export function doorPlaquesFlankingForHall(hallId: string): DoorMantraId | null {
  const id = catalog.halls[hallId]?.flanking;
  return id && catalog.variants[id] ? id : null;
}

const flankingTextures = new Map<string, THREE.Texture>();
const flankingTexture = (id: DoorMantraId) => {
  let tex = flankingTextures.get(id);
  if (tex) return tex;
  const v = catalog.variants[id];
  const file = v?.file ?? 'kalachakra-symbol.webp';
  const img = new Image();
  tex = new THREE.Texture(img);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  flankingTextures.set(id, tex);
  img.crossOrigin = 'anonymous';
  const mobileFile = pictureCap() ? file.replace(/(\.[^.]+)$/, '-mobile$1') : null;
  let triedFull = !mobileFile;
  img.onload = () => (tex!.needsUpdate = true);
  img.onerror = () => {
    const own = ownServerUrl(img.src);
    if (own && img.src !== own) img.src = own;
    else if (!triedFull) { triedFull = true; img.src = assetUrl('plaques', file); }
  };
  img.src = assetUrl('plaques', mobileFile ?? file);
  return tex;
};

/**
 * One flanking plaque `w` wide (its height from the picture), `depth` thick: its back on z = 0, its foot's middle at
 * x = y = 0. Cutout outline matches kalachakra-symbol.webp (十相自在).
 */
export function doorPlaque(id: DoorMantraId, w: number, depth = 0.05): THREE.Mesh {
  const shape = new THREE.Shape(), n = HALF.length / 2;
  // (drawn in the picture's own 0–1 square, so the extrusion's face takes those as its texture coordinates; then sized)
  for (let i = 0; i < n; i++) i ? shape.lineTo(0.5 + HALF[2 * i], HALF[2 * i + 1]) : shape.moveTo(0.5 + HALF[0], HALF[1]);
  for (let i = n - 1; i > 0; i--) shape.lineTo(0.5 - HALF[2 * i], HALF[2 * i + 1]);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  geo.scale(w, w / ASPECT, 1).translate(-w / 2, (-FOOT * w) / ASPECT, 0); // (its foot on y = 0)
  geo.computeVertexNormals();
  const face = new THREE.MeshStandardMaterial({ map: flankingTexture(id), roughness: 0.5 });
  const edge = mat(0x4a2216, { roughness: 0.6 }); // (the wood of its border, round its edge)
  return new THREE.Mesh(geo, [face, edge]);
}
/** Its height for a given width. */
export const doorPlaqueHeight = (w: number) => (w / ASPECT) * (1 - FOOT);

const textures = new Map<string, THREE.Texture>();
const mantraTexture = (id: DoorMantraId) => {
  let tex = textures.get(id);
  if (tex) return tex;
  const v = catalog.variants[id] ?? catalog.variants[catalog.default];
  if (!v) return new THREE.Texture();
  const img = new Image();
  tex = new THREE.Texture(img);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  textures.set(id, tex);
  img.crossOrigin = 'anonymous';
  const mobileFile = pictureCap() ? v.file.replace(/(\.[^.]+)$/, '-mobile$1') : null;
  let triedFull = !mobileFile;
  img.onload = () => (tex!.needsUpdate = true);
  img.onerror = () => {
    const own = ownServerUrl(img.src);
    if (own && img.src !== own) img.src = own;
    else if (!triedFull) { triedFull = true; img.src = assetUrl('plaques', v.file); }
  };
  img.src = assetUrl('plaques', mobileFile ?? v.file);
  return tex;
};

/**
 * One doorway mantra `w` wide (height from that variant's picture): flat face, back on z = 0, centred at the origin.
 * Hung inside above hall doors (hall.ts).
 */
export function doorMantra(id: DoorMantraId, w: number): THREE.Mesh {
  const v = catalog.variants[id] ?? catalog.variants[catalog.default];
  const aspect = v?.aspect || 3.225;
  const h = w / aspect;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({
      map: mantraTexture(id),
      roughness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

/** Full-size asset URL for the E viewer (desktop webp). */
export const doorMantraSrc = (id: DoorMantraId) => {
  const v = catalog.variants[id] ?? catalog.variants[catalog.default];
  return assetUrl('plaques', v?.file ?? 'doorway-mantra-zhoupai.webp');
};

/** Localized title key for the E prompt / viewer. */
export const doorMantraNameKey = (id: DoorMantraId): I18nKey => {
  const v = catalog.variants[id] ?? catalog.variants[catalog.default];
  return (v?.nameKey ?? 'plaque.doorwayMantra') as I18nKey;
};
