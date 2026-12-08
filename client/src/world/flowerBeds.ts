import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FLOWERS_PER_VASE, type Flower } from '../../../shared/protocol';
import type { WorldContext } from '../core/context';
import { mulberry32, noise2, type Rng } from '../core/math';
import { applyNightLight } from './lightPool';

/**
 * 花園 flower beds: ten kinds of garden flower, each a small low-poly plant (some 60–400 triangles: petal fans,
 * jittered balls, blades) built once and instanced, one InstancedMesh per kind and part (blooms, foliage) for all the
 * beds near one another, so a whole garden is about twenty draws. Kinds grow in drifts (clumps with wavy edges, never
 * dotted about); colours vary within a kind (each drift leaning to one); every plant has its own size, turn and lean;
 * all of them bend in one wind in the vertex shader (the clouds' wind, see skyClouds; the prayer flags' rhythm).
 */
export type FlowerKind = Flower | 'lotusLily';

/**
 * A bed: centred on (x, z), `w` m along its own x by `d` m along its own z, turned by `yaw` (radians, as rotation.y).
 * `kinds` are planted in it in drifts. `density` scales each kind's own planting density (1, the default: about 6–8
 * plants a square metre of the small kinds, 1–2 of the shrubs). Plants keep 0.15 m (shrubs a little more) off its edges.
 */
export interface FlowerBed { x: number; z: number; w: number; d: number; yaw?: number; kinds: FlowerKind[]; density?: number }

// ---------------------------------------------------------------------------------------------------------------
// Wind: one shared clock, the clouds' direction

const WIND_TIME = { value: 0 };
const hooked = new WeakSet<WorldContext>();
const WIND_DIR = new THREE.Vector2(1, 0.35).normalize(); // (skyClouds' WIND: everything drifts and leans the same way)

/**
 * The bend: a slow gust rolling across the beds downwind, and each plant's own flutter (2.3 and 5.7 rad/s, the prayer
 * flags' rhythm) over it; the higher a vertex stands above its plant's foot the further it goes (as the square of its
 * height: stems bend, the crown stays put). `uSway` per kind: airy cosmos far, the shrubs hardly at all.
 */
const SWAY = /* glsl */ `
#ifdef USE_INSTANCING
	vec3 fwFoot = instanceMatrix[ 3 ].xyz;
	vec3 fwDir = normalize( transpose( mat3( instanceMatrix ) ) * vec3( ${WIND_DIR.x.toFixed(4)}, 0.0, ${WIND_DIR.y.toFixed(4)} ) );
	float fwW = dot( ( modelMatrix * vec4( fwFoot, 1.0 ) ).xz, vec2( ${WIND_DIR.x.toFixed(4)}, ${WIND_DIR.y.toFixed(4)} ) );
	float fwGust = 0.55 + 0.45 * sin( fwW * 0.35 - uWindTime * 1.1 ) * ( 0.6 + 0.4 * sin( fwW * 0.13 - uWindTime * 0.37 ) );
	float fwFlutter = 0.3 * sin( uWindTime * 2.3 + fwFoot.x * 3.7 + fwFoot.z * 2.9 ) + 0.12 * sin( uWindTime * 5.7 + fwFoot.z * 4.3 );
	float fwH = max( position.y, 0.0 );
	transformed += fwDir * ( uSway * fwH * fwH * ( fwGust + fwFlutter ) );
#endif
`;
/** Where on its plant a fragment is (before the sway, so the speckle stays put on it), offset per plant. */
const SPECK_VERTEX = /* glsl */ `
#ifdef USE_INSTANCING
	vFwSpot = position + instanceMatrix[ 3 ].xyz * 3.17;
#else
	vFwSpot = position;
#endif
`;
/**
 * Speckle: two octaves of value noise a few centimetres across darkening and lightening the colour, so a mound of
 * foliage reads as leaves and a mass of azalea or a pompom as florets, not smooth plastic (`uSpeck` per kind and part).
 */
const SPECK_FRAGMENT = /* glsl */ `
	if ( uSpeck > 0.0 ) {
		float fwN = fwNoise( vFwSpot * 28.0 ) * 0.65 + fwNoise( vFwSpot * 61.0 ) * 0.35;
		diffuseColor.rgb *= 1.0 + uSpeck * ( smoothstep( 0.2, 0.8, fwN ) - 0.6 );
	}
`;
const NOISE = /* glsl */ `
varying vec3 vFwSpot;
uniform float uSpeck;
float fwHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float fwNoise( vec3 x ) {
	vec3 i = floor( x ), f = fract( x );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( fwHash( i ), fwHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( fwHash( i + vec3( 0, 1, 0 ) ), fwHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		mix( mix( fwHash( i + vec3( 0, 0, 1 ) ), fwHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( fwHash( i + vec3( 0, 1, 1 ) ), fwHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
`;
/** Vertex colours times the plant's colour, except where `aFix` is 1 (a yellow heart, a brown trunk): those keep their own. */
const COLOR_VERTEX = THREE.ShaderChunk.color_vertex.replace('vColor.xyz *= instanceColor.xyz;', 'vColor.xyz *= mix( instanceColor.xyz, vec3( 1.0 ), aFix );');

function flowerMaterial(roughness: number, sway: number, speck: number) {
  const m = new THREE.MeshStandardMaterial({ roughness, metalness: 0, vertexColors: true, side: THREE.DoubleSide });
  const uSway = { value: sway }, uSpeck = { value: speck };
  m.onBeforeCompile = (sh) => {
    applyNightLight(sh); // (this replaces the lamplight patch every standard material gets: keep it)
    sh.uniforms.uWindTime = WIND_TIME;
    sh.uniforms.uSway = uSway;
    sh.uniforms.uSpeck = uSpeck;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform float uSway;\nattribute float aFix;\nvarying vec3 vFwSpot;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY}\n${SPECK_VERTEX}`)
      .replace('#include <color_vertex>', COLOR_VERTEX);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${SPECK_FRAGMENT}`);
  };
  // (every flower material compiles to the one program: the sway and speckle are uniforms, not baked in)
  const base = THREE.MeshStandardMaterial.prototype.customProgramCacheKey;
  m.customProgramCacheKey = function (this: THREE.Material) {
    return `${base.call(this)}|flowerBeds`;
  };
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// Geometry kit

type V3 = THREE.Vector3;
type Scale = number | [number, number, number];
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = v3(0, 1, 0);
const R = (rng: Rng, a: number, b: number) => a + (b - a) * rng();
const TAU = Math.PI * 2;
const sv = (s: Scale) => (typeof s === 'number' ? v3(s, s, s) : v3(...s));

/** At (x, y, z), turned by (rx, ry, rz) in 'YXZ' order (so ry, about the vertical, last), scaled. */
function mat(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s: Scale = 1) {
  return new THREE.Matrix4().compose(v3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), sv(s));
}
/** At `p`, its +y turned to `dir` (spun `spin` about it first), scaled. */
function facing(p: V3, dir: V3, spin = 0, s: Scale = 1) {
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin));
  return new THREE.Matrix4().compose(p, q, sv(s));
}
/** A leaf or petal (made along +z, face up) springing from `p` along `dir`, its face kept as near upward as it goes. */
function sprout(p: V3, dir: V3, s: Scale = 1) {
  const z = dir.clone().normalize();
  const y = UP.clone().addScaledVector(z, -z.y);
  if (y.lengthSq() < 1e-6) y.set(1, 0, 0);
  y.normalize();
  const x = y.clone().cross(z);
  return new THREE.Matrix4().makeBasis(x, y, z).scale(sv(s)).setPosition(p);
}
/** A radial petal: pointing out at angle `a` round the vertical, `pitch` above the horizontal, its foot `r0` out. */
const radial = (a: number, pitch: number, r0 = 0, y = 0, s: Scale = 1) => mat(Math.sin(a) * r0, y, Math.cos(a) * r0, -pitch, a, 0, s);

/** Pieces of one plant part, each with its colour (times the plant's, unless `fix`) baked into vertex colours. */
class Parts {
  readonly list: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, tint: THREE.ColorRepresentation = 0xffffff, fix = 0) {
    const out = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m);
    const n = out.attributes.position.count, c = new THREE.Color(tint), src = out.getAttribute('color') as THREE.BufferAttribute | undefined;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = c.r * (src ? src.getX(i) : 1);
      col[i * 3 + 1] = c.g * (src ? src.getY(i) : 1);
      col[i * 3 + 2] = c.b * (src ? src.getZ(i) : 1);
    }
    for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal') out.deleteAttribute(k);
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setAttribute('aFix', new THREE.BufferAttribute(new Float32Array(n).fill(fix), 1));
    this.list.push(out);
    return this;
  }
  addParts(p: Parts, m: THREE.Matrix4) {
    for (const g of p.list) this.list.push(g.clone().applyMatrix4(m));
    return this;
  }
  build() {
    const g = this.list.length ? mergeGeometries(this.list) : new THREE.BufferGeometry();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Petal and leaf outlines: [across (-1…1 of the half width), along (0 foot … 1 tip)], and their triangles. */
type Shape = 'kite' | 'diamond' | 'wedge' | 'blade';
const SHAPES: Record<Shape, { v: [number, number][]; f: number[] }> = {
  kite: { v: [[0, 0], [-1, 0.45], [0, 0.45], [1, 0.45], [0, 1]], f: [0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 3] }, // a broad petal, its edges raised off the midrib (4 triangles)
  diamond: { v: [[0, 0], [-1, 0.42], [1, 0.42], [0, 1]], f: [0, 1, 2, 1, 3, 2] }, // folded along the middle (2)
  wedge: { v: [[0, 0], [-1, 1], [0, 0.84], [1, 1]], f: [0, 1, 2, 0, 2, 3] }, // a daisy's: broad, notched tip (2)
  blade: { v: [[-1, 0], [1, 0], [-0.75, 0.55], [0.75, 0.55], [0, 1]], f: [0, 1, 3, 0, 3, 2, 2, 3, 4] }, // a sword leaf (3)
};
interface PetalOpts { cup?: number; curl?: number; base?: number; tip?: number; jit?: number; rng?: Rng }

/**
 * A petal or leaf `L` long and `W` wide, its foot at the origin, running along +z, face up. `cup`: its edges raised
 * (of the half width); `curl`: its tip lifted (+) or drooping (−), of the length; shaded `base` → `tip` along it.
 */
function petal(shape: Shape, L: number, W: number, o: PetalOpts = {}) {
  const { v, f } = SHAPES[shape], pos: number[] = [], col: number[] = [];
  const b = o.base ?? 0.8, t1 = o.tip ?? 1.05;
  for (const [u, t] of v) {
    const j = o.rng && t > 0 ? (o.rng() - 0.5) * 2 * (o.jit ?? 0) : 0;
    pos.push((u * W) / 2, ((o.cup ?? 0) * Math.abs(u) * W) / 2 + (o.curl ?? 0) * L * t * t + j, t * L);
    const k = b + (t1 - b) * t;
    col.push(k, k, k);
  }
  return sheet(pos, col, f);
}

/** Triangles wound to face up (as laid out flat), smooth normals. */
function sheet(pos: number[], col: number[], f: number[]) {
  const idx = f.slice();
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
    const bx = pos[b * 3] - pos[a * 3], bz = pos[b * 3 + 2] - pos[a * 3 + 2], cx = pos[c * 3] - pos[a * 3], cz = pos[c * 3 + 2] - pos[a * 3 + 2];
    if (bz * cx - bx * cz < 0) [idx[i + 1], idx[i + 2]] = [c, b];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A round pad (lily pad, a daisy's heart): radius `r`, `segs` round, a notch cut out, rim `lip` and middle `dome` up (of r). */
function pad(r: number, segs: number, o: { notch?: boolean; lip?: number; dome?: number; centre?: number; rim?: number } = {}) {
  const pos = [0, (o.dome ?? 0) * r, 0], col = [o.centre ?? 0.85, o.centre ?? 0.85, o.centre ?? 0.85], f: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * TAU;
    pos.push(Math.sin(a) * r, (o.lip ?? 0) * r, Math.cos(a) * r);
    col.push(o.rim ?? 1, o.rim ?? 1, o.rim ?? 1);
    if (i < segs - 1 || !o.notch) f.push(0, 1 + i, 1 + ((i + 1) % segs));
  }
  return sheet(pos, col, f);
}

/**
 * An icosahedron (20 triangles) roughed up: its corners pushed in or out by `jit`, shaded darker below (`dark`) than
 * above (`light`), mottled, and (`hue`) the odd corner nudged warmer or bluer. Smooth, or `flat` (faceted foliage).
 */
function ball(rng: Rng, o: { jit?: number; dark?: number; light?: number; mottle?: number; hue?: number; flat?: boolean } = {}) {
  const g = new THREE.IcosahedronGeometry(1, 0);
  g.deleteAttribute('uv');
  const p = g.attributes.position as THREE.BufferAttribute, nrm = g.attributes.normal as THREE.BufferAttribute;
  const corners = new Map<string, number[]>(), col = new Float32Array(p.count * 3);
  const dark = o.dark ?? 0.7, light = o.light ?? 1.05;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let c = corners.get(key);
    if (!c) corners.set(key, (c = [1 + (rng() - 0.5) * 2 * (o.jit ?? 0), 1 + (rng() - 0.5) * 2 * (o.mottle ?? 0), (rng() - 0.5) * 2 * (o.hue ?? 0)]));
    p.setXYZ(i, x * c[0], y * c[0], z * c[0]);
    nrm.setXYZ(i, x, y, z); // (a sphere's own normals: round, not faceted)
    const k = (dark + (light - dark) * (y * 0.5 + 0.5)) * c[1];
    col.set([k * (1 + c[2]), k * (1 - Math.abs(c[2]) * 0.3), k * (1 - c[2])], i * 3);
  }
  if (o.flat) g.computeVertexNormals(); // (non-indexed: each face its own normal)
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** A bipyramid (8 triangles: a bud, a lavender spike), smooth, shaded up its length `lo` → `hi`. */
function spindle(lo = 0.7, hi = 1.08) {
  const g = new THREE.OctahedronGeometry(1, 0);
  g.deleteAttribute('uv');
  const p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    n.setXYZ(i, p.getX(i), p.getY(i), p.getZ(i));
    const k = lo + (hi - lo) * (p.getY(i) * 0.5 + 0.5);
    col.set([k, k, k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** A thin three-sided stem from `a` to `b` (6 triangles, open at the ends). */
function stem(a: V3, b: V3, r: number): [THREE.BufferGeometry, THREE.Matrix4] {
  const d = b.clone().sub(a), len = d.length();
  return [new THREE.CylinderGeometry(r * 0.7, r, len, 3, 1, true), facing(a.clone().add(b).multiplyScalar(0.5), d, 0)];
}
/** A sliver of stem along +y (1 triangle): for the many thin stems of a clump. */
function sliver(len: number, w: number) {
  return sheet([-w, 0, 0, w, 0, 0, 0, 0, len], [0.85, 0.85, 0.85, 0.85, 0.85, 0.85, 1, 1, 1], [0, 1, 2]).rotateX(-Math.PI / 2);
}

/** Balls of foliage, [centre, radius across, radius up]: for placing leaves and flowers on their surface. */
type Mound = [V3, number, number][];
/** A point on the mound's surface not buried in another of its balls, and its outward direction; `minY`: how far down. */
function onMound(m: Mound, rng: Rng, minY = -0.3) {
  for (let t = 0; t < 40; t++) {
    const k = Math.floor(rng() * m.length), [c, rx, ry] = m[k];
    const n = v3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
    if (n.lengthSq() > 1 || n.lengthSq() < 0.02) continue;
    n.normalize();
    if (n.y < minY) continue;
    const p = v3(c.x + n.x * rx, c.y + n.y * ry, c.z + n.z * rx);
    if (m.some(([c2, rx2, ry2], j) => j !== k && ((p.x - c2.x) / rx2) ** 2 + ((p.y - c2.y) / ry2) ** 2 + ((p.z - c2.z) / rx2) ** 2 < 0.8)) continue;
    return { p, n: v3(n.x / rx, n.y / ry, n.z / rx).normalize() };
  }
  const [c, , ry] = m[0];
  return { p: v3(c.x, c.y + ry, c.z), n: UP.clone() };
}
function moundBalls(leaf: Parts, m: Mound, rng: Rng, o: Parameters<typeof ball>[1]) {
  for (const [c, rx, ry] of m) leaf.add(ball(rng, o), mat(c.x, c.y, c.z, 0, rng() * TAU, 0, [rx, ry, rx]));
}
/** A random direction across `n` (for tilting things on a surface). */
function across(n: V3, rng: Rng) {
  const t = v3(1, 0, 0).cross(n);
  if (t.lengthSq() < 1e-4) t.set(0, 0, 1);
  return t.normalize().applyAxisAngle(n, rng() * TAU);
}

// ---------------------------------------------------------------------------------------------------------------
// The kinds. Each: its blooms (coloured per plant) and foliage (green per plant), in metres at scale 1, foot at the origin.

interface Plant { bloom: Parts; leaf: Parts }
const YELLOW = 0xf0c232, BARK = 0x5a3d26;

/** 牡丹: a leafy bush ~0.8 m, two big ruffled blooms (three rings of broad petals round a crumpled heart) and a bud. */
function peony(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts(), head = new Parts();
  const outer = [0, 1, 2].map(() => petal('kite', 0.088, 0.072, { cup: 0.55, curl: 0.3, base: 0.68, tip: 1.06, jit: 0.008, rng }));
  const mid = [0, 1].map(() => petal('kite', 0.068, 0.06, { cup: 0.65, curl: 0.18, base: 0.72, tip: 1.05, jit: 0.007, rng }));
  const inner = [petal('kite', 0.05, 0.046, { cup: 0.7, base: 0.82, tip: 1.08, jit: 0.005, rng })];
  ring(head, outer, 7, 0.22, 0.008, 0, rng);
  ring(head, mid, 6, 0.7, 0.006, 0.006, rng);
  ring(head, inner, 5, 1.1, 0.004, 0.012, rng);
  head.add(ball(rng, { jit: 0.28, dark: 0.8, light: 1.08 }), mat(0, 0.03, 0, 0, 0, 0, [0.032, 0.026, 0.032]));
  for (const [p, d, s] of [[v3(0.09, 0.8, 0.03), v3(0.3, 1, 0.1), 1.45], [v3(-0.12, 0.7, -0.08), v3(-0.4, 1, -0.28), 1.3]] as [V3, V3, number][]) {
    bloom.addParts(head, facing(p, d, rng() * TAU, s));
    leaf.add(...stem(v3(0.01, 0, 0), p.clone().addScaledVector(d.clone().normalize(), -0.01), 0.006));
  }
  const bud = v3(0.03, 0.62, -0.15);
  bloom.add(spindle(0.55, 0.9), mat(bud.x, bud.y + 0.012, bud.z, 0, 0, 0, [0.018, 0.026, 0.018]));
  leaf.add(...stem(v3(0, 0, 0), bud, 0.005));
  // the leaves: deeply cut, in threes, arching out all round from the crown, the low ones further out
  leaf.add(ball(rng, { jit: 0.2, dark: 0.45, light: 0.85, mottle: 0.12 }), mat(0, 0.28, 0, 0, rng() * TAU, 0, [0.19, 0.22, 0.19]));
  const lf = [0, 1].map(() => petal('kite', 0.18, 0.085, { cup: 0.3, curl: -0.3, base: 0.72, tip: 1.05, jit: 0.007, rng }));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + R(rng, -0.3, 0.3), y = R(rng, 0.14, 0.58), r0 = 0.05 + (0.58 - y) * 0.2, pitch = R(rng, 0.15, 0.55);
    for (const [da, s] of [[0, 1], [-0.62, 0.78], [0.62, 0.78]]) leaf.add(lf[i % 2], radial(a + da, pitch, r0, y, s * R(rng, 0.9, 1.1)));
  }
  return { bloom, leaf };
}

/** Petals `n` round, `pitch` up from the horizontal, their feet `r0` out and `y` up, in turn from `gs`. */
function ring(p: Parts, gs: THREE.BufferGeometry[], n: number, pitch: number, r0: number, y: number, rng: Rng, tint: THREE.ColorRepresentation = 0xffffff, fix = 0) {
  const ph = rng() * TAU;
  for (let k = 0; k < n; k++) {
    const a = ph + (k / n) * TAU + (rng() - 0.5) * (TAU / n) * 0.25;
    p.add(gs[k % gs.length], radial(a, pitch + (rng() - 0.5) * 0.25, r0, y, R(rng, 0.9, 1.1)), tint, fix);
  }
}

/** 菊: a mounded clump ~0.4 m, its top crowded with pompoms. */
function chrysanthemum(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts();
  const mound: Mound = [[v3(0, 0.2, 0), 0.19, 0.17]];
  moundBalls(leaf, mound, rng, { jit: 0.18, dark: 0.55, light: 0.95, mottle: 0.1 });
  const lf = petal('kite', 0.09, 0.05, { cup: 0.25, curl: -0.15, base: 0.75, tip: 1.05, jit: 0.005, rng });
  for (let i = 0; i < 8; i++) {
    const { p, n } = onMound(mound, rng, -0.5);
    leaf.add(lf, sprout(p.addScaledVector(n, -0.03), n.clone().add(v3(0, 0.25, 0)), R(rng, 0.85, 1.15)));
  }
  const pom = ball(rng, { jit: 0.24, dark: 0.68, light: 1.12, mottle: 0.12 });
  for (let i = 0; i < 6; i++) {
    const { p, n } = onMound(mound, rng, 0.45), s = R(rng, 0.85, 1.15);
    bloom.add(pom, facing(p.addScaledVector(n, 0.012), n, rng() * TAU, [0.045 * s, 0.033 * s, 0.045 * s]));
  }
  return { bloom, leaf };
}

/** 山茶: a glossy dark evergreen ~1.1 m, red or pink cups with a yellow boss of stamens dotted over it. */
function camellia(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts();
  const mound: Mound = [[v3(0, 0.44, 0), 0.34, 0.36], [v3(0.12, 0.7, 0.05), 0.27, 0.3], [v3(-0.12, 0.72, -0.07), 0.26, 0.29], [v3(0.02, 0.95, -0.02), 0.19, 0.2]];
  leaf.add(...stem(v3(0, 0, 0), v3(0, 0.2, 0), 0.025), BARK, 1);
  moundBalls(leaf, mound, rng, { jit: 0.14, dark: 0.6, light: 1.08, mottle: 0.16 });
  const lf = [0, 1].map(() => petal('kite', 0.1, 0.055, { cup: 0.35, curl: 0.1, base: 0.8, tip: 1.15, jit: 0.004, rng }));
  for (let i = 0; i < 22; i++) {
    const { p, n } = onMound(mound, rng, -0.35);
    leaf.add(lf[i % 2], sprout(p.addScaledVector(n, -0.02), n.clone().add(across(n, rng).multiplyScalar(0.5)).add(v3(0, 0.2, 0)), R(rng, 0.85, 1.15)));
  }
  const cup = new Parts();
  ring(cup, [0, 1].map(() => petal('kite', 0.054, 0.054, { cup: 0.55, curl: 0.2, base: 0.62, tip: 1.05, jit: 0.004, rng })), 5, 0.45, 0.004, 0, rng);
  cup.add(new THREE.ConeGeometry(0.015, 0.024, 5, 1, true), mat(0, 0.014, 0, Math.PI), YELLOW, 1);
  for (let i = 0; i < 9; i++) {
    const { p, n } = onMound(mound, rng, -0.15);
    bloom.addParts(cup, facing(p.addScaledVector(n, 0.014), n, rng() * TAU, R(rng, 1.1, 1.4)));
  }
  return { bloom, leaf };
}

/** 鳶尾: a fan of sword leaves ~0.6 m, two flags above (three drooping falls with a yellow signal, three standards) and a bud. */
function iris(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts();
  const blades = [0, 1].map(() => petal('blade', 1, 0.034, { curl: -0.06, base: 0.7, tip: 1.02 }));
  for (let i = 0; i < 7; i++) {
    const lean = (i / 6 - 0.5) * 0.8 + R(rng, -0.08, 0.08), L = R(rng, 0.42, 0.68) * (1 - Math.abs(lean) * 0.4);
    leaf.add(blades[i % 2], new THREE.Matrix4().makeTranslation((i / 6 - 0.5) * 0.06, 0, R(rng, -0.01, 0.01))
      .multiply(new THREE.Matrix4().makeRotationY(R(rng, -0.25, 0.25)))
      .multiply(new THREE.Matrix4().makeRotationZ(-lean))
      .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
      .multiply(new THREE.Matrix4().makeScale(1, 1, L)));
  }
  const flag = new Parts();
  const fall = petal('kite', 0.078, 0.05, { cup: 0.25, curl: -0.42, base: 0.5, tip: 0.95, jit: 0.004, rng });
  const std = petal('kite', 0.066, 0.042, { cup: 0.55, curl: -0.14, base: 0.75, tip: 1.14, jit: 0.004, rng });
  const signal = petal('diamond', 0.032, 0.012, { cup: 0.2, base: 1, tip: 0.9 });
  const ph = rng() * TAU;
  for (let k = 0; k < 3; k++) {
    const a = ph + (k / 3) * TAU;
    flag.add(fall, radial(a, -0.12, 0.006, 0));
    flag.add(signal, radial(a, -0.08, 0.008, 0.007), 0xf4d35e, 1);
    flag.add(std, radial(a + Math.PI / 3, 1.25, 0.004, 0.004));
  }
  const top1 = v3(0.02, 0.82, 0.01), top2 = v3(-0.045, 0.7, 0.02);
  bloom.addParts(flag, facing(top1, v3(0.1, 1, 0.05), rng() * TAU));
  bloom.addParts(flag, facing(top2, v3(-0.2, 1, 0.1), rng() * TAU, 0.92));
  leaf.add(...stem(v3(0.005, 0, 0), top1, 0.005));
  leaf.add(...stem(v3(-0.01, 0, 0.005), top2, 0.005));
  const bud = v3(0.03, 0.93, 0.012);
  leaf.add(...stem(top1, bud, 0.004));
  bloom.add(spindle(0.5, 0.85), facing(bud.clone().add(v3(0, 0.025, 0)), v3(0.08, 1, 0), 0, [0.011, 0.03, 0.011]));
  return { bloom, leaf };
}

/** 繡球: a leafy mound ~0.9 m, big mophead clusters of florets on top, blue to purple, mottled. */
function hydrangea(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts();
  const mound: Mound = [[v3(0, 0.36, 0), 0.32, 0.3], [v3(0.22, 0.3, 0.1), 0.27, 0.25], [v3(-0.2, 0.33, -0.09), 0.28, 0.26], [v3(0.02, 0.42, -0.2), 0.25, 0.23]];
  moundBalls(leaf, mound, rng, { jit: 0.14, dark: 0.55, light: 1.02, mottle: 0.16 });
  const lf = [0, 1].map(() => petal('kite', 0.14, 0.09, { cup: 0.3, curl: -0.22, base: 0.75, tip: 1.1, jit: 0.006, rng }));
  for (let i = 0; i < 18; i++) {
    const { p, n } = onMound(mound, rng, -0.45);
    leaf.add(lf[i % 2], sprout(p.addScaledVector(n, -0.03), n.clone().add(across(n, rng).multiplyScalar(0.4)), R(rng, 0.85, 1.15)));
  }
  const mop = new Parts(), floret = petal('diamond', 0.048, 0.048, { cup: 0.15, base: 1.05, tip: 0.9 }).translate(0, 0, -0.024);
  mop.add(ball(rng, { jit: 0.1, dark: 0.72, light: 1.08, mottle: 0.14, hue: 0.1 }), mat(0, 0, 0, 0, 0, 0, [0.12, 0.11, 0.12]));
  for (let i = 0; i < 8; i++) {
    const d = v3(rng() * 2 - 1, R(rng, -0.1, 1), rng() * 2 - 1).normalize();
    mop.add(floret, facing(v3(d.x * 0.122, d.y * 0.112, d.z * 0.122), d, rng() * TAU), new THREE.Color().setScalar(R(rng, 0.88, 1.1)));
  }
  for (let i = 0; i < 5; i++) {
    const { p, n } = onMound(mound, rng, 0.25);
    bloom.addParts(mop, facing(p.addScaledVector(n, 0.035), n, rng() * TAU, R(rng, 0.85, 1.12)));
  }
  return { bloom, leaf };
}

/** 杜鵑: a low spreading bush ~0.5 m, all but hidden under trusses of five-lobed flowers. */
function azalea(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts();
  const mound: Mound = [[v3(0, 0.22, 0), 0.3, 0.2], [v3(0.21, 0.18, 0.07), 0.26, 0.17], [v3(-0.19, 0.19, -0.1), 0.25, 0.17]];
  moundBalls(leaf, mound, rng, { jit: 0.16, dark: 0.5, light: 0.95, mottle: 0.12 });
  const lf = petal('kite', 0.06, 0.03, { cup: 0.3, curl: -0.1, base: 0.8, tip: 1.05, rng });
  for (let i = 0; i < 8; i++) {
    const { p, n } = onMound(mound, rng, -0.5);
    leaf.add(lf, sprout(p.addScaledVector(n, -0.015), n.clone().add(across(n, rng).multiplyScalar(0.5)), R(rng, 0.85, 1.15)));
  }
  // the mass of flowers: a mottled cap over the top of each ball, the green showing round the sides and through it
  const caps: Mound = mound.map(([c, rx, ry]) => [v3(c.x, c.y + ry * 0.3, c.z), rx * 0.9, ry * 0.82]);
  for (const [c, rx, ry] of caps) bloom.add(ball(rng, { jit: 0.24, dark: 0.55, light: 0.95, mottle: 0.25, hue: 0.05 }), mat(c.x, c.y, c.z, 0, rng() * TAU, 0, [rx, ry, rx]));
  const flower = new Parts();
  ring(flower, [0, 1].map(() => petal('diamond', 0.046, 0.04, { cup: 0.35, curl: 0.15, base: 0.7, tip: 1.12, jit: 0.002, rng })), 5, 0.4, 0.002, 0, rng);
  for (let i = 0; i < 7; i++) {
    const { p, n } = onMound(caps, rng, -0.2);
    for (let k = 0; k < 3; k++) {
      const off = across(n, rng).multiplyScalar(0.032), dir = n.clone().addScaledVector(off, 6);
      bloom.addParts(flower, facing(p.clone().add(off).addScaledVector(n, 0.005), dir, rng() * TAU, R(rng, 0.85, 1.15)));
    }
  }
  return { bloom, leaf };
}

/** Water lily: three notched pads lying flat, a pointed-petalled cup with a yellow heart among them (not every plant). */
function lotusLily(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts();
  const padG = [0, 1].map(() => pad(1, 9, { notch: true, lip: 0.1, centre: 0.8, rim: 1.06 }));
  const ph = rng() * TAU;
  for (let i = 0; i < 3; i++) {
    const a = ph + i * 2.1 + R(rng, -0.3, 0.3), r0 = R(rng, 0.05, 0.11), r = R(rng, 0.09, 0.13);
    leaf.add(padG[i % 2], mat(Math.sin(a) * r0, R(rng, 0.02, 0.035), Math.cos(a) * r0, R(rng, -0.05, 0.05), rng() * TAU, R(rng, -0.05, 0.05), r));
  }
  const y = 0.045;
  ring(bloom, [0, 1].map(() => petal('diamond', 0.085, 0.042, { cup: 0.45, curl: 0.14, base: 0.75, tip: 1.08, jit: 0.002, rng })), 8, 0.3, 0.008, y, rng);
  ring(bloom, [petal('diamond', 0.066, 0.034, { cup: 0.5, curl: 0.05, base: 0.82, tip: 1.1, rng })], 7, 0.85, 0.005, y + 0.008, rng);
  bloom.add(pad(0.02, 6, { dome: 0.5, centre: 1.1, rim: 0.9 }), mat(0, y + 0.01, 0), YELLOW, 1);
  return { bloom, leaf };
}

/** Cosmos: tall airy stems ~1 m with thread leaves, three open daisies (notched petals round a yellow heart). */
function cosmos(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts(), daisy = new Parts();
  ring(daisy, [0, 1].map(() => petal('wedge', 0.046, 0.03, { cup: 0.15, curl: 0.05, base: 0.6, tip: 1.02, jit: 0.002, rng })), 8, 0.1, 0.005, 0, rng);
  daisy.add(pad(0.014, 6, { dome: 0.55, centre: 1.1, rim: 0.85 }), mat(0, 0.002, 0), 0xe8b420, 1);
  const thread = petal('diamond', 0.1, 0.014, { curl: -0.12, base: 0.85, tip: 1.05 });
  const ph = rng() * TAU;
  for (let h = 0; h < 3; h++) {
    const a = ph + h * 2.1 + R(rng, -0.4, 0.4), rr = R(rng, 0.04, 0.13);
    const foot = v3(Math.sin(a) * 0.015, 0, Math.cos(a) * 0.015), top = v3(Math.sin(a) * rr, R(rng, 0.78, 1.05), Math.cos(a) * rr);
    leaf.add(...stem(foot, top, 0.0045));
    bloom.addParts(daisy, facing(top, v3(Math.sin(a) * R(rng, 0.3, 0.9), 1, Math.cos(a) * R(rng, 0.3, 0.9)), rng() * TAU, R(rng, 0.9, 1.1)));
    for (let k = 0; k < 4; k++) {
      const p = foot.clone().lerp(top, R(rng, 0.08, 0.6)), b = rng() * TAU;
      leaf.add(thread, sprout(p, v3(Math.sin(b), R(rng, 0.2, 0.8), Math.cos(b)), R(rng, 0.8, 1.2)));
    }
  }
  return { bloom, leaf };
}

/** Lavender: a grey-green clump ~0.5 m, a sheaf of thin stems each with a purple spike, leaning out. */
function lavender(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts();
  leaf.add(ball(rng, { jit: 0.22, dark: 0.45, light: 0.8, mottle: 0.12 }), mat(0, 0.055, 0, 0, rng() * TAU, 0, [0.095, 0.08, 0.095]));
  const needle = petal('diamond', 0.14, 0.014, { curl: 0.05, base: 0.75, tip: 1.05 });
  for (let i = 0; i < 10; i++) leaf.add(needle, radial((i / 10) * TAU + R(rng, -0.4, 0.4), R(rng, 0.5, 1.0), 0.04, R(rng, 0.03, 0.09)));
  const spike = spindle(0.68, 1.1), thin = sliver(1, 0.0035), ph = rng() * TAU;
  for (let i = 0; i < 12; i++) {
    const a = ph + (i / 12) * TAU + R(rng, -0.3, 0.3), e = R(rng, 0.05, 0.45), len = R(rng, 0.32, 0.48);
    const dir = v3(Math.sin(e) * Math.sin(a), Math.cos(e), Math.sin(e) * Math.cos(a)), foot = v3(Math.sin(a) * 0.02, 0.02, Math.cos(a) * 0.02);
    leaf.add(thin, facing(foot, dir, rng() * TAU, [1, len, 1]));
    bloom.add(spike, facing(foot.clone().addScaledVector(dir, len + 0.04), dir, rng() * TAU, [0.015, 0.05, 0.015]));
  }
  return { bloom, leaf };
}

/** Marigold: a low dark ferny mound ~0.25 m, three ruffled orange or yellow pompoms on it. */
function marigold(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts();
  leaf.add(ball(rng, { jit: 0.22, dark: 0.55, light: 0.95, mottle: 0.1 }), mat(0, 0.075, 0, 0, rng() * TAU, 0, [0.13, 0.085, 0.13]));
  const lf = petal('diamond', 0.085, 0.04, { cup: 0.25, curl: -0.15, base: 0.8, tip: 1.05 });
  for (let i = 0; i < 8; i++) leaf.add(lf, radial((i / 8) * TAU + R(rng, -0.4, 0.4), R(rng, 0.2, 0.45), 0.06, R(rng, 0.04, 0.1)));
  const pom = ball(rng, { jit: 0.26, dark: 0.72, light: 1.1, mottle: 0.15, hue: 0.05 }), ph = rng() * TAU;
  for (let i = 0; i < 3; i++) {
    const a = ph + i * 2.1 + R(rng, -0.4, 0.4), r0 = R(rng, 0.02, 0.07), s = R(rng, 0.85, 1.15);
    bloom.add(pom, facing(v3(Math.sin(a) * r0, R(rng, 0.16, 0.21), Math.cos(a) * r0), v3(Math.sin(a) * 0.3, 1, Math.cos(a) * 0.3), rng() * TAU, [0.042 * s, 0.03 * s, 0.042 * s]));
  }
  return { bloom, leaf };
}

// ---- 藥草, the medicinal herbs (grown from seed in the flower garden as the flowers are: shared/garden.ts)

/** Ginseng (人參): one stalk ~0.3 m, a whorl of four five-fingered leaves at its top, a head of red berries above them. */
function ginseng(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts();
  const top = v3(R(rng, -0.02, 0.02), R(rng, 0.24, 0.32), R(rng, -0.02, 0.02));
  leaf.add(...stem(v3(), top, 0.007));
  const leaflet = petal('kite', 0.12, 0.052, { cup: 0.12, curl: -0.1, base: 0.78, tip: 1.05 }), ph = rng() * TAU;
  for (let w = 0; w < 4; w++) {
    const a = ph + (w / 4) * TAU + R(rng, -0.2, 0.2), hub = top.clone().add(v3(Math.sin(a) * 0.085, 0.02, Math.cos(a) * 0.085));
    leaf.add(...stem(top, hub, 0.004));
    for (let k = -2; k <= 2; k++) leaf.add(leaflet, sprout(hub, v3(Math.sin(a + k * 0.55), R(rng, -0.05, 0.18), Math.cos(a + k * 0.55)), 1.1 - Math.abs(k) * 0.17));
  }
  const head = top.clone().add(v3(0, R(rng, 0.09, 0.13), 0));
  leaf.add(...stem(top, head, 0.004));
  const berry = ball(rng, { jit: 0.06, dark: 0.75, light: 1.2 });
  for (let i = 0; i < 9; i++) {
    const a = rng() * TAU, e = R(rng, -0.4, 1.3);
    bloom.add(berry, mat(head.x + Math.cos(e) * Math.sin(a) * 0.027, head.y + Math.sin(e) * 0.024, head.z + Math.cos(e) * Math.cos(a) * 0.027, 0, rng() * TAU, 0, 0.0135));
  }
  return { bloom, leaf };
}

/** Mint (薄荷): a bushy clump ~0.3 m of upright stems, leaves in pairs up each, a small pale spike on every tip. */
function mint(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts();
  const lf = petal('kite', 0.062, 0.038, { cup: 0.2, curl: -0.12, base: 0.72, tip: 1.05 }), spike = spindle(0.7, 1.08), ph = rng() * TAU;
  for (let s = 0; s < 7; s++) {
    const a = ph + (s / 7) * TAU + R(rng, -0.3, 0.3), r0 = s === 0 ? 0 : R(rng, 0.03, 0.09), hgt = R(rng, 0.2, 0.32);
    const foot = v3(Math.sin(a) * r0, 0, Math.cos(a) * r0), top = v3(Math.sin(a) * (r0 + 0.04), hgt, Math.cos(a) * (r0 + 0.04));
    leaf.add(...stem(foot, top, 0.004));
    for (let k = 1; k <= 4; k++) {
      const p = foot.clone().lerp(top, k / 4.4), b = a + k * 1.57 + R(rng, -0.3, 0.3);
      for (const side of [0, Math.PI]) leaf.add(lf, sprout(p, v3(Math.sin(b + side), 0.35, Math.cos(b + side)), R(rng, 0.8, 1.15)));
    }
    bloom.add(spike, facing(top.clone().add(v3(0, 0.022, 0)), v3(Math.sin(a) * 0.15, 1, Math.cos(a) * 0.15), rng() * TAU, [0.011, 0.036, 0.011]));
  }
  return { bloom, leaf };
}

/** Mugwort (艾草): grey-green and feathery, ~0.45 m: a few upright stems of cut leaves, small pale buds up their tips. */
function mugwort(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts();
  const frond = petal('diamond', 0.11, 0.024, { curl: -0.18, base: 0.78, tip: 1.06 }), bud = spindle(0.75, 1.05), ph = rng() * TAU;
  for (let s = 0; s < 5; s++) {
    const a = ph + (s / 5) * TAU + R(rng, -0.3, 0.3), r0 = R(rng, 0.01, 0.07), hgt = R(rng, 0.34, 0.5);
    const foot = v3(Math.sin(a) * r0, 0, Math.cos(a) * r0), top = v3(Math.sin(a) * (r0 + 0.07), hgt, Math.cos(a) * (r0 + 0.07));
    leaf.add(...stem(foot, top, 0.005));
    for (let k = 1; k <= 6; k++) {
      const p = foot.clone().lerp(top, k / 7), b = rng() * TAU;
      for (const j of [-0.45, 0, 0.45]) leaf.add(frond, sprout(p, v3(Math.sin(b + j), R(rng, 0.15, 0.5), Math.cos(b + j)), R(rng, 0.75, 1.1) * (1 - k * 0.07)));
    }
    for (let i = 0; i < 3; i++) bloom.add(bud, facing(top.clone().add(v3(R(rng, -0.012, 0.012), i * 0.024, R(rng, -0.012, 0.012))), v3(Math.sin(a) * 0.2, 1, Math.cos(a) * 0.2), rng() * TAU, [0.009, 0.024, 0.009]));
  }
  return { bloom, leaf };
}

/** Lingzhi (靈芝): three lacquer-red caps, pale at the rim, on short dark stalks out of a mossy stump. */
function lingzhi(rng: Rng): Plant {
  const bloom = new Parts(), leaf = new Parts();
  leaf.add(ball(rng, { jit: 0.2, dark: 0.5, light: 0.95, mottle: 0.15 }), mat(0, 0.03, 0, 0, rng() * TAU, 0, [0.11, 0.05, 0.09]));
  const cap = pad(1, 10, { dome: 0.32, centre: 0.8, rim: 1.25 }), under = pad(1, 10, { dome: -0.1, centre: 1.5, rim: 1.6 }), ph = rng() * TAU;
  for (let i = 0; i < 3; i++) {
    const a = ph + i * 2.1 + R(rng, -0.4, 0.4), r0 = R(rng, 0.03, 0.08), y = R(rng, 0.09, 0.2) - i * 0.02, r = R(rng, 0.065, 0.1) * (1 - i * 0.12);
    const foot = v3(Math.sin(a) * r0 * 0.4, 0.03, Math.cos(a) * r0 * 0.4), top = v3(Math.sin(a) * r0, y, Math.cos(a) * r0);
    leaf.add(...stem(foot, top, 0.011), 0x5a3a2a, 1);
    const lean = v3(Math.sin(a) * 0.35, 1, Math.cos(a) * 0.35), spin = rng() * TAU;
    bloom.add(cap, facing(top, lean, spin, [r, r, r * 0.8]));
    bloom.add(under, facing(top.clone().add(v3(0, -0.004, 0)), lean, spin, [r * 0.97, r, r * 0.78]), 0xe8d8b8, 1);
  }
  return { bloom, leaf };
}

interface Spec {
  build: (rng: Rng) => Plant;
  /** Plants a square metre at density 1. */
  dens: number;
  /** The plant's reach about its foot (spacing, how far off the bed's edge). */
  r: number;
  /** Most lean (radians). */
  tilt: number;
  /** How far the wind bends it (see SWAY). */
  sway: number;
  /** sRGB colours and how often each. */
  blooms: [number, number][];
  greens: number[];
  rough: [number, number];
  /** Speckle (blooms, foliage): see SPECK_FRAGMENT. */
  speck: [number, number];
  /** Shadows cast: none, the foliage, or the blooms too. */
  shadow: 0 | 1 | 2;
  /** How many plants are in flower (water lilies: not all). */
  flowering?: number;
  /** Drawn within this many metres (drawDistance). */
  reach: number;
}
const SPECS: Record<FlowerKind, Spec> = {
  peony: {
    build: peony, dens: 2, r: 0.32, tilt: 0.08, sway: 0.03, reach: 150, shadow: 0, rough: [0.62, 0.82], speck: [0.15, 0.35],
    blooms: [[0xf4a3b8, 3], [0xe0607e, 2], [0xfaf0ec, 2], [0xf8cdd5, 2], [0xc22a3a, 1.5], [0xd94b6a, 1]],
    greens: [0x4a7a3a, 0x557f3c, 0x3f6b35, 0x5a6c38],
  },
  chrysanthemum: {
    build: chrysanthemum, dens: 4.5, r: 0.22, tilt: 0.08, sway: 0.03, reach: 130, shadow: 0, rough: [0.7, 0.85], speck: [0.35, 0.45],
    blooms: [[0xf2c230, 3], [0xf5f1e6, 2.5], [0xc0702a, 2], [0x9e3a26, 1], [0xe8b4c0, 1], [0xe09a1e, 1.5]],
    greens: [0x3f6a36, 0x4a7040, 0x36603a],
  },
  camellia: {
    build: camellia, dens: 0.9, r: 0.45, tilt: 0.04, sway: 0.008, reach: 220, shadow: 1, rough: [0.55, 0.42], speck: [0.1, 0.5],
    blooms: [[0xc0162c, 3], [0xe86a8a, 2], [0xf3b8c4, 1.5], [0xf7f2ee, 1], [0xd43a5c, 1.5]],
    greens: [0x2a4f2c, 0x31592f, 0x264a29],
  },
  iris: {
    build: iris, dens: 6, r: 0.18, tilt: 0.1, sway: 0.05, reach: 140, shadow: 0, rough: [0.6, 0.8], speck: [0.1, 0.15],
    blooms: [[0x5a4fc4, 3], [0x4a2a8a, 2], [0x8f8ae0, 2], [0xeef0fa, 1], [0x7a4ab8, 1.5]],
    greens: [0x4e7a4a, 0x5a8550, 0x46704a],
  },
  hydrangea: {
    build: hydrangea, dens: 1.1, r: 0.5, tilt: 0.04, sway: 0.015, reach: 220, shadow: 2, rough: [0.75, 0.8], speck: [0.45, 0.5],
    blooms: [[0x6f8fe0, 3], [0x8b8fe6, 2], [0x9a6ad0, 2], [0xd48ac0, 1], [0x4a6ad0, 1.5]],
    greens: [0x4c7d3a, 0x5a8a40, 0x447034],
  },
  azalea: {
    build: azalea, dens: 1.8, r: 0.38, tilt: 0.05, sway: 0.012, reach: 200, shadow: 1, rough: [0.65, 0.7], speck: [0.6, 0.5],
    blooms: [[0xd8297a, 3], [0xf0609a, 2.5], [0xf6a0c0, 1.5], [0xf8eef2, 0.8], [0xe84a5a, 1], [0xb040a0, 1]],
    greens: [0x3a5e2e, 0x456a32, 0x34552a],
  },
  lotusLily: {
    build: lotusLily, dens: 6, r: 0.2, tilt: 0.03, sway: 0.02, reach: 120, shadow: 0, rough: [0.55, 0.5], speck: [0.05, 0.2], flowering: 0.7,
    blooms: [[0xf2a6c0, 3], [0xfaf6ee, 2.5], [0xf5e08a, 1], [0xe06a90, 1.5], [0xc8344e, 0.6]],
    greens: [0x4a7a36, 0x5a8a3c, 0x3e6e34],
  },
  cosmos: {
    build: cosmos, dens: 6, r: 0.18, tilt: 0.12, sway: 0.08, reach: 140, shadow: 0, rough: [0.6, 0.8], speck: [0, 0.15],
    blooms: [[0xf08cb8, 3], [0xd23a8a, 2], [0xf8f4f4, 2], [0xf8c8dc, 2], [0xb02040, 0.8]],
    greens: [0x5f9440, 0x6aa048, 0x568a3c],
  },
  lavender: {
    build: lavender, dens: 5, r: 0.21, tilt: 0.08, sway: 0.07, reach: 130, shadow: 0, rough: [0.75, 0.85], speck: [0.3, 0.35],
    blooms: [[0x8a6cc8, 3], [0x6a4cb0, 2], [0xa894d8, 1.5], [0x6a6ad0, 1]],
    greens: [0x7a8f6e, 0x869a76, 0x6e8466],
  },
  marigold: {
    build: marigold, dens: 7, r: 0.14, tilt: 0.08, sway: 0.03, reach: 120, shadow: 0, rough: [0.65, 0.85], speck: [0.4, 0.45],
    blooms: [[0xf08a12, 3], [0xf8c41a, 3], [0xe0620e, 2], [0xf4a81a, 2], [0xb8401a, 0.8]],
    greens: [0x355e2a, 0x3e6a30, 0x2f5426],
  },
  ginseng: {
    build: ginseng, dens: 5, r: 0.2, tilt: 0.06, sway: 0.04, reach: 120, shadow: 0, rough: [0.4, 0.8], speck: [0, 0.2],
    blooms: [[0xd0202a, 3], [0xb81a22, 1.5], [0xe03a2a, 1]],
    greens: [0x3f7a3a, 0x4a8540, 0x386e36],
  },
  mint: {
    build: mint, dens: 5, r: 0.2, tilt: 0.08, sway: 0.05, reach: 120, shadow: 0, rough: [0.7, 0.75], speck: [0.2, 0.3],
    blooms: [[0xcbb8e6, 3], [0xe6dcf2, 2], [0xb49ad8, 1]],
    greens: [0x4f9a55, 0x5aa85e, 0x458c50],
  },
  mugwort: {
    build: mugwort, dens: 4, r: 0.22, tilt: 0.1, sway: 0.07, reach: 130, shadow: 0, rough: [0.8, 0.85], speck: [0.3, 0.4],
    blooms: [[0xd8d2a0, 3], [0xc8c088, 2], [0xe4dfc0, 1]],
    greens: [0x7f9a78, 0x8aa482, 0x748e70],
  },
  lingzhi: {
    build: lingzhi, dens: 5, r: 0.2, tilt: 0.05, sway: 0.004, reach: 120, shadow: 0, rough: [0.3, 0.9], speck: [0.15, 0.4],
    blooms: [[0x9a2e1c, 3], [0x7a2416, 2], [0xb8501c, 1]],
    greens: [0x5e5a3a, 0x6a6440, 0x54523a],
  },
};

/** Each kind's two geometries and two materials, made once (whatever the number of gardens). */
const made = new Map<FlowerKind, { geo: [THREE.BufferGeometry, THREE.BufferGeometry]; mat: [THREE.Material, THREE.Material] }>();
function kindOf(kind: FlowerKind) {
  let k = made.get(kind);
  if (k) return k;
  const s = SPECS[kind], p = s.build(mulberry32(0xf10 + kind.length * 7919 + kind.charCodeAt(0) * 31));
  made.set(kind, (k = { geo: [p.bloom.build(), p.leaf.build()], mat: [flowerMaterial(s.rough[0], s.sway, s.speck[0]), flowerMaterial(s.rough[1], s.sway, s.speck[1])] }));
  return k;
}
/** Triangles in one plant of each kind (blooms + foliage). */
export function flowerTriangles(kind: FlowerKind) {
  const [a, b] = kindOf(kind).geo;
  return (a.attributes.position?.count ?? 0) / 3 + (b.attributes.position?.count ?? 0) / 3;
}

// ---------------------------------------------------------------------------------------------------------------
// Planting

interface Planted { id: string; kind: FlowerKind; group: number; m: THREE.Matrix4; bloom: THREE.Color | null; leaf: THREE.Color }

/**
 * A plant in flower, for picking: `id` is `<bed>:<plant>` (the bed's place in the list given, the plant's in its bed:
 * the planting is deterministic, so every client has the same ids), its blooms are instance `index` of `mesh`
 * (scale it to 0 to take them, back to `matrix` when they grow again; the foliage stays).
 */
export interface FlowerPlant { id: string; kind: FlowerKind; x: number; y: number; z: number; mesh: THREE.InstancedMesh; index: number; matrix: THREE.Matrix4 }

function weighted<T>(rng: Rng, list: [T, number][]) {
  let t = rng() * list.reduce((s, [, w]) => s + w, 0);
  for (const [v, w] of list) if ((t -= w) <= 0) return v;
  return list[list.length - 1][0];
}
/** A colour near `hex` (a little off in hue, saturation and lightness: no two plants quite the same). */
function nudge(rng: Rng, hex: number, h = 0.015, s = 0.06, l = 0.05) {
  const c = new THREE.Color(hex), hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL((hsl.h + (rng() - 0.5) * 2 * h + 1) % 1, THREE.MathUtils.clamp(hsl.s + (rng() - 0.5) * 2 * s, 0, 1), THREE.MathUtils.clamp(hsl.l + (rng() - 0.5) * 2 * l, 0.04, 0.97));
}
const EDGE = 0.15, DRIFT = 2.6; // m off the edges; m² a drift, about

/**
 * One bed: drifts (seeds spread over it, each a kind and a leading colour; a point belongs to the nearest seed, the
 * distances bent by noise so the edges wander), then each kind on a jittered grid at its own spacing in its drifts,
 * the big plants first, the small ones kept from crowding them.
 */
function plantBed(ctx: WorldContext, bed: FlowerBed, bedIndex: number, group: number, out: Planted[]) {
  const first = out.length;
  const kinds = [...new Set(bed.kinds)].filter((k) => SPECS[k]);
  if (!kinds.length || !(bed.w > 0) || !(bed.d > 0)) return;
  const rng = mulberry32(Math.round(bed.x * 73.1) * 92821 + Math.round(bed.z * 51.7) * 68917 + Math.round(bed.w * 13) * 31 + Math.round(bed.d * 17));
  const hw = bed.w / 2, hd = bed.d / 2, cy = Math.cos(bed.yaw ?? 0), sy = Math.sin(bed.yaw ?? 0);
  // drifts
  const seeds: { u: number; v: number; wt: number; kind: FlowerKind; lead: number }[] = [];
  const n = Math.max(kinds.length, Math.round((bed.w * bed.d) / DRIFT));
  const order = kinds.slice().sort(() => rng() - 0.5);
  for (let i = 0; i < n; i++) {
    let best = { u: 0, v: 0 }, bestD = -1;
    for (let t = 0; t < 10; t++) {
      const u = R(rng, -hw, hw), v = R(rng, -hd, hd), d = seeds.reduce((m, s) => Math.min(m, Math.hypot(s.u - u, s.v - v)), Infinity);
      if (d > bestD) (bestD = d), (best = { u, v });
    }
    const kind = i < order.length ? order[i] : order[Math.floor(rng() * order.length)];
    seeds.push({ ...best, wt: R(rng, 0.75, 1.3), kind, lead: Math.floor(rng() * 1e9) });
  }
  const ox = rng() * 100, oz = rng() * 100;
  const owner = (u: number, v: number) => {
    const wu = u + (noise2(u * 0.7 + ox, v * 0.7) - 0.5) * 1.3, wv = v + (noise2(u * 0.7, v * 0.7 + oz) - 0.5) * 1.3;
    let k = 0, bd = Infinity;
    seeds.forEach((s, i) => {
      const d = Math.hypot(s.u - wu, s.v - wv) / s.wt;
      if (d < bd) (bd = d), (k = i);
    });
    return k;
  };
  const placed: { u: number; v: number; r: number }[] = [];
  const q = new THREE.Quaternion(), qt = new THREE.Quaternion(), axis = v3();
  for (const kind of kinds.slice().sort((a, b) => SPECS[b].r - SPECS[a].r)) {
    const s = SPECS[kind], a = 1 / Math.sqrt(s.dens * Math.max(0.05, bed.density ?? 1));
    const margin = Math.max(EDGE, s.r * 0.5), mu = Math.max(0, hw - margin), mv = Math.max(0, hd - margin);
    const cu = Math.max(1, Math.round((2 * mu) / a)), cv = Math.max(1, Math.round((2 * mv) / a)), au = (2 * mu) / cu, av = (2 * mv) / cv;
    const lead = new Map<number, number>();
    for (let i = 0; i < cu; i++) for (let j = 0; j < cv; j++) {
      const u = THREE.MathUtils.clamp(-mu + (i + 0.5 + (rng() - 0.5) * 0.8) * au, -mu, mu), v = THREE.MathUtils.clamp(-mv + (j + 0.5 + (rng() - 0.5) * 0.8) * av, -mv, mv);
      const si = owner(u, v);
      if (seeds[si].kind !== kind) continue;
      if (placed.some((p) => Math.hypot(p.u - u, p.v - v) < (p.r + s.r) * 0.55)) continue;
      placed.push({ u, v, r: s.r });
      const x = bed.x + u * cy + v * sy, z = bed.z - u * sy + v * cy, y = ctx.ground.heightAt(x, z);
      const sc = R(rng, 0.82, 1.18), tilt = R(rng, 0, s.tilt), b = rng() * TAU;
      q.setFromAxisAngle(UP, rng() * TAU).premultiply(qt.setFromAxisAngle(axis.set(Math.cos(b), 0, Math.sin(b)), tilt));
      const m = new THREE.Matrix4().compose(v3(x, y - 0.015 * sc, z), q, v3(sc, sc * R(rng, 0.9, 1.1), sc));
      // each drift leans to one colour, the rest mixed in
      if (!lead.has(si)) lead.set(si, weighted(mulberry32(seeds[si].lead), s.blooms.map(([, w], k) => [k, w] as [number, number])));
      const hex = rng() < 0.6 ? s.blooms[lead.get(si)!][0] : weighted(rng, s.blooms);
      const flowering = rng() < (s.flowering ?? 1);
      out.push({ id: `${bedIndex}:${out.length - first}`, kind, group, m, bloom: flowering ? nudge(rng, hex) : null, leaf: nudge(rng, s.greens[Math.floor(rng() * s.greens.length)], 0.012, 0.05, 0.04) });
    }
  }
}

/** Beds within ~25 m of each other share their meshes (one garden: one set); far apart ones don't (drawn by distance). */
function groupBeds(beds: FlowerBed[]) {
  const parent = beds.map((_, i) => i), find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const reach = (b: FlowerBed) => Math.hypot(b.w, b.d) / 2;
  for (let i = 0; i < beds.length; i++) for (let j = i + 1; j < beds.length; j++)
    if (Math.hypot(beds[i].x - beds[j].x, beds[i].z - beds[j].z) - reach(beds[i]) - reach(beds[j]) < 25) parent[find(i)] = find(j);
  return beds.map((_, i) => find(i));
}

/**
 * Plant every bed (world coordinates; w along the bed's local x, d along z, turned by yaw); returns the root group it
 * added to ctx.scene. One InstancedMesh per kind and part (blooms, foliage) per garden (beds near together), each with
 * its bounds and `userData.drawDist`, so build it as fixed scenery (game.ts staticBuild) for the draw distance to take
 * it on. Stats in `userData.stats`: { plants, triangles, draws }. `plants`, if given, gets every plant in flower (for picking).
 */
export function buildFlowerBeds(ctx: WorldContext, beds: FlowerBed[], plants?: FlowerPlant[]): THREE.Group {
  const root = new THREE.Group();
  root.name = 'flowerBeds';
  if (!hooked.has(ctx)) {
    hooked.add(ctx);
    ctx.updaters.push(function flowerWind(_dt: number, time: number) {
      WIND_TIME.value = time;
    });
  }
  const groups = groupBeds(beds), planted: Planted[] = [];
  beds.forEach((b, i) => plantBed(ctx, b, i, groups[i], planted));
  const sets = new Map<string, Planted[]>();
  for (const p of planted) {
    const key = `${p.group}|${p.kind}`;
    (sets.get(key) ?? sets.set(key, []).get(key)!).push(p);
  }
  let triangles = 0, draws = 0;
  for (const list of sets.values()) {
    const kind = list[0].kind, s = SPECS[kind], k = kindOf(kind);
    for (const part of [0, 1] as const) {
      const which = part === 0 ? list.filter((p) => p.bloom) : list;
      if (!which.length || !k.geo[part].attributes.position) continue;
      const mesh = new THREE.InstancedMesh(k.geo[part], k.mat[part], which.length);
      which.forEach((p, i) => {
        mesh.setMatrixAt(i, p.m);
        mesh.setColorAt(i, part === 0 ? p.bloom! : p.leaf);
        if (part === 0 && plants) plants.push({ id: p.id, kind, x: p.m.elements[12], y: p.m.elements[13], z: p.m.elements[14], mesh, index: i, matrix: p.m });
      });
      mesh.name = `flowers-${kind}-${part === 0 ? 'blooms' : 'foliage'}`;
      mesh.castShadow = s.shadow > (part === 0 ? 1 : 0);
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      mesh.boundingSphere!.radius += 0.3; // (room for the sway)
      mesh.userData.drawDist = s.reach;
      root.add(mesh);
      triangles += (k.geo[part].attributes.position.count / 3) * which.length;
      draws++;
    }
  }
  root.userData.stats = { plants: planted.length, triangles: Math.round(triangles), draws };
  ctx.scene.add(root);
  return root;
}

/**
 * One kind's plants as two instanced meshes (blooms, foliage) with room for `capacity`, for plants that come and go
 * (the planted garden: activities/garden.ts sets their matrices, colours and count). Kept out of the static merge and
 * always drawn (their plants may stand anywhere). `colours`: the kind's bloom and leaf colours, to choose from.
 */
export function flowerInstances(ctx: WorldContext, kind: FlowerKind, capacity: number) {
  if (!hooked.has(ctx)) {
    hooked.add(ctx);
    ctx.updaters.push(function flowerWind(_dt: number, time: number) {
      WIND_TIME.value = time;
    });
  }
  const k = kindOf(kind), s = SPECS[kind], white = new THREE.Color(1, 1, 1);
  const meshes = ([0, 1] as const).map((part) => {
    const mesh = new THREE.InstancedMesh(k.geo[part], k.mat[part], capacity);
    mesh.setColorAt(0, white);
    mesh.count = 0;
    mesh.name = `planted-${kind}-${part === 0 ? 'blooms' : 'foliage'}`;
    mesh.castShadow = part === 1;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.userData.dynamic = true;
    return mesh;
  }) as [THREE.InstancedMesh, THREE.InstancedMesh];
  return { meshes, r: s.r, blooms: s.blooms.map(([c]) => c), greens: s.greens };
}

// ---------------------------------------------------------------------------------------------------------------
// Cut flowers: a bunch in a vase (the halls' offering tables)

/** A plant cut down to a vase's bunch: [across, up] (about 0.2 m across, 0.3 m out of the vase's mouth). */
const BOUQUET: Record<FlowerKind, [number, number]> = {
  peony: [0.28, 0.36], chrysanthemum: [0.5, 0.7], camellia: [0.26, 0.26], iris: [0.45, 0.33], hydrangea: [0.2, 0.36],
  azalea: [0.2, 0.55], lotusLily: [0.5, 1], cosmos: [0.6, 0.3], lavender: [0.45, 0.6], marigold: [0.65, 1.1],
  ginseng: [0.6, 0.75], mint: [0.6, 0.8], mugwort: [0.5, 0.55], lingzhi: [0.8, 1],
};
/** The kind's leading colour (its first and commonest bloom): the HUD's chip, and an offered bunch. */
export const flowerColour = (kind: FlowerKind) => SPECS[kind].blooms[0][0];
let bouquetMats: [THREE.Material, THREE.Material] | null = null;

/**
 * Bunches of cut flowers standing in vases, `at` each one's mouth (world): the garden's own plants, cut down to size,
 * coloured the kind's own and out of the wind. Two meshes for them all (blooms, leaves), drawn with the beds' shader (no
 * new program to compile); dispose their geometries when the bunches change.
 */
export function buildBouquets(items: { kind: FlowerKind; x: number; y: number; z: number; yaw?: number; bloomOnly?: boolean }[]): THREE.InstancedMesh[] {
  if (!items.length) return [];
  bouquetMats ??= [flowerMaterial(0.65, 0, 0.3), flowerMaterial(0.75, 0, 0.4)];
  const parts: THREE.BufferGeometry[][] = [[], []], tint = new THREE.Color(), q = new THREE.Quaternion(), m = new THREE.Matrix4();
  for (const it of items) {
    const k = kindOf(it.kind), [sa, su] = BOUQUET[it.kind], s = SPECS[it.kind];
    m.compose(v3(it.x, it.y - 0.03, it.z), q.setFromAxisAngle(UP, it.yaw ?? 0), v3(sa, su, sa)); // (the stems' feet down in the vase)
    for (const part of [0, 1] as const) {
      if (!k.geo[part].attributes.position || (part === 1 && it.bloomOnly)) continue; // (an outer stem in a full vase: blooms only)
      const g = k.geo[part].clone().applyMatrix4(m), col = g.getAttribute('color') as THREE.BufferAttribute, fix = g.getAttribute('aFix') as THREE.BufferAttribute;
      tint.set(part === 0 ? flowerColour(it.kind) : s.greens[0]);
      for (let i = 0; i < col.count; i++) if (!fix.getX(i)) col.setXYZ(i, col.getX(i) * tint.r, col.getY(i) * tint.g, col.getZ(i) * tint.b);
      parts[part].push(g);
    }
  }
  const white = new THREE.Color(1, 1, 1), one = new THREE.Matrix4();
  return ([0, 1] as const).filter((p) => parts[p].length).map((p) => {
    const geo = mergeGeometries(parts[p]);
    for (const g of parts[p]) g.dispose();
    geo.computeBoundingSphere();
    const mesh = new THREE.InstancedMesh(geo, bouquetMats![p], 1); // (one instance: the beds' instanced program, colours baked in)
    mesh.setMatrixAt(0, one);
    mesh.setColorAt(0, white);
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    mesh.name = p === 0 ? 'bouquets-blooms' : 'bouquets-leaves';
    return mesh;
  });
}

/** The bunches in a table's vases (activities/offerings.ts; dev/hallMocks.ts ?flowers=N), from each offered flower's spot. */
export function vaseBouquets(vases: { x: number; y: number; z: number }[], flowers: Iterable<{ flower: Flower; vase: number }>): THREE.InstancedMesh[] {
  // a flower's spot fills the vases round-robin: spot % vases = its vase, spot / vases = which stem in it (up to
  // FLOWERS_PER_VASE). The stems make a dome: one in the middle, then rings of 6, 10 and 13 further out and a little
  // lower, so a vase fills out into a full arrangement as people add to it. Past the first ring only the blooms are
  // drawn (the leaves are hidden among them anyway): a full hall stays cheap.
  const n = vases.length, RINGS = [1, 6, 10, 13], RADII = [0, 0.035, 0.07, 0.1];
  const items = [...flowers].filter((f) => f.vase < n * FLOWERS_PER_VASE).map((f) => {
    const v = vases[f.vase % n], stem = Math.floor(f.vase / n);
    let ring = 0, i = stem;
    while (ring < RINGS.length - 1 && i >= RINGS[ring]) (i -= RINGS[ring]), ring++;
    const a = (i / RINGS[ring]) * Math.PI * 2 + (f.vase % n) * 0.7 + ring * 0.4, r = RADII[ring];
    return { kind: f.flower, x: v.x + Math.cos(a) * r, y: v.y + 0.02 - ring * 0.02, z: v.z + Math.sin(a) * r, yaw: (f.vase % n) * 2.4 + stem * 1.3, bloomOnly: ring >= 2 };
  });
  return buildBouquets(items);
}
