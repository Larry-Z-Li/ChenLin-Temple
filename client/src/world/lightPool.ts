import * as THREE from 'three';
import { chipKeepsCanvas } from '../core/phoneMemory';
import { BASIN, BODHI_BELL, GREAT_STUPA, hallBay, hallHalf, HALLS, MOUNTAIN_GATE, PAGODAS, PLATFORM_H, STUPA_RIDGE } from '../config/layout';
import type { WorldContext } from '../core/context';
import { damp, smoothstep } from '../core/math';
import { litThroughDoorway } from '../core/interiorCull';
import { nightGlow } from './nightGlow';

/**
 * Lamps that actually light things.
 *
 * Outdoors, every lamp's light is painted into one "night light map" covering the valley; every
 * standard material adds it (times its own colour) near the ground after dusk. So a lamp lights the
 * path, the walls, the trees and the people around it the same from anywhere, and any number of
 * lamps costs one texture lookup. Hall interiors are masked out of the map (light doesn't come
 * through walls) and lit instead by a small pool of real PointLights given to the halls nearest you.
 */
export interface Lamp {
  x: number;
  y: number;
  z: number;
  color: number;
  /** Real-light intensity (indoor lamps); mutable, e.g. a lantern wall that brightens as it fills. */
  intensity: number;
  /** Reach in metres. */
  range: number;
  decay?: number;
  /** Inside a hall: a real light, on day and night. Otherwise painted into the night light map. */
  indoor?: boolean;
  /** Standing near the ground (path lamps, stone lanterns): a stronger, tighter pool than hanging ones. */
  ground?: boolean;
  /** A hall's own lamp: painted into its hall (day and night, kept within its walls), never a real light, so a hall
   * looks the same from any distance (real lights go only to the nearest few, and would switch on as you came near). */
  hallLight?: boolean;
  /** Painted flat into the map, never one of the stacked lamps (in 3D): the mountain walk's, out round the valley. */
  flat?: boolean;
}

const lamps: Lamp[] = [];

export function addLamp(l: Lamp) {
  lamps.push(l);
  return l;
}

/** Register a lamp at an object's world position (works inside turned halls). */
export function addLampAt(obj: THREE.Object3D, l: Omit<Lamp, 'x' | 'y' | 'z'>, offset = new THREE.Vector3()) {
  obj.updateWorldMatrix(true, false);
  const p = obj.localToWorld(offset.clone());
  return addLamp({ ...l, x: p.x, y: p.y, z: p.z });
}

// ---------------------------------------------------------------------------------------------
// The night light map (outdoor lamps)

const SIZE = 2048;
const HALF = STUPA_RIDGE.rMax + 30; // the valley and the ridge walk
/** Ground heights under the lamps are stored in a second map (metres, half floats; −H_LO where no lamp reaches) so light stays near the ground anywhere. */
const H_LO = 50;
const box = new THREE.Vector4(BASIN.x - HALF, BASIN.z - HALF, HALF * 2, HALF * 2);
const NIGHT = {
  nightLightMap: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) as THREE.Texture },
  nightBox: { value: box },
  nightHeightMap: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) as THREE.Texture },
  nightLevel: { value: 0 },
  // Stacked lamps (flights of stairs one over another): lit in 3D, by a small volume instead of the top-down map.
  nightVolume: { value: new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1) as THREE.Texture },
  nightVolMin: { value: new THREE.Vector3() },
  nightVolInv: { value: new THREE.Vector3() }, // (zero: an empty box, nothing inside it)
};
NIGHT.nightVolume.value.needsUpdate = true;
NIGHT.nightLightMap.value.needsUpdate = true;
nightGlow.track((n) => (NIGHT.nightLevel.value = smoothstep(0.15, 0.6, n)));

/** Every MeshStandardMaterial (and Physical) picks up the lamplight; materials with their own onBeforeCompile opt out. */
/**
 * The lamplight patch itself, for a material with its own onBeforeCompile to call first (the ground's: see
 * groundDetail), since that replaces the one every MeshStandardMaterial gets from its prototype below.
 */
export function applyNightLight(shader: THREE.WebGLProgramParametersWithUniforms) {
  nightLight(shader);
}
// Floodlights are fixed once buildFloodlights has run, so they are baked into the shader source as constants
// (no uniform uploads per material switch, no list limit, and the hall test loops only over the halls).
const floods: Flood[] = [];
let floodGen = 0;
const gf = (x: number) => {
  const t = String(Math.fround(x));
  return /[.e]/.test(t) ? t : t + '.0';
};
const gv4 = (a: number, b: number, c: number, d: number) => `vec4( ${gf(a)}, ${gf(b)}, ${gf(c)}, ${gf(d)} )`;
const gv3 = (a: number, b: number, c: number) => `vec3( ${gf(a)}, ${gf(b)}, ${gf(c)} )`;
function garr(type: string, name: string, items: string[]) {
  return `const ${type} ${name}[ ${items.length} ] = ${type}[ ${items.length} ]( ${items.join(', ')} );`;
}
const hallsOf = () => floods.filter((f) => f.ix && f.ix > 0);
function floodConsts() {
  if (!floods.length) return '';
  const halls = hallsOf();
  return [
    garr('vec4', 'floodA', floods.map((f) => gv4(f.x, f.z, f.hx, f.hz))),
    garr('vec4', 'floodB', floods.map((f) => gv4(f.base, f.top, f.strength, 0))),
    garr('vec3', 'floodC', floods.map((f) => { const c = new THREE.Color(f.color); return gv3(c.r, c.g, c.b); })),
    garr('vec4', 'floodD', floods.map((f) => gv4(f.ix ?? 0, f.iz ?? 0, 0, 0))),
    halls.length ? garr('vec4', 'hallA', halls.map((f) => gv4(f.x, f.z, f.ix!, f.iz!))) : '',
    halls.length ? garr('float', 'hallTop', halls.map((f) => gf(f.top - 6.9))) : '',
    // the raised middle of a two-tier hall's ceiling: its half-extents and how high the inside reaches there
    halls.length ? garr('vec3', 'hallBay', halls.map((f) => gv3(f.bx ?? 0, f.bz ?? 0, f.btop ?? f.top - 6.9))) : '',
  ].join('\n');
}
/** Inside a hall (its walls' inner faces too): no outdoor map light, and the hall's own lamplight, in one pass over the halls. */
function hallLoop() {
  const n = hallsOf().length;
  if (!n) return '';
  return `for ( int i = 0; i < ${n}; i ++ ) {
		vec2 fd = vNightWorld.xz - hallA[ i ].xy, q = abs( fd ) - hallA[ i ].zw;
		vec2 qb = abs( fd ) - hallBay[ i ].xy;
		if ( q.x > 0.15 || q.y > 0.15 || vNightWorld.y > ( qb.x < 0.15 && qb.y < 0.15 ? hallBay[ i ].z : hallTop[ i ] ) ) continue;
		nightInHall = true;
		// A pool of lamplight, brightest in the middle and falling off toward the walls and corners; faces that look into
		// the hall catch it fully, the rest less; gently: 1.0 in the middle easing to 0.75 at the corners.
		float hk = clamp( length( fd / max( hallA[ i ].zw, vec2( 1.0 ) ) ) * 0.7071, 0.0, 1.0 );
		float k = 1.0 - 0.25 * hk * hk;
		vec3 hallN = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
		float face = abs( hallN.y ) > 0.5 ? 1.0 : mix( 0.85, 1.0, clamp( dot( hallN.xz, - normalize( fd + vec2( 1e-4 ) ) ), 0.0, 1.0 ) );
		hallGlow += vec3( 1.0, 0.84, 0.62 ) * ( k * face );
	}`;
}
/** Floodlights: the outside of a building washed from projectors at its foot, fading upward. */
function floodLoop() {
  if (!floods.length) return '';
  return `if ( nightLevel > 0.001 ) {
		vec3 nightN = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
		for ( int i = 0; i < ${floods.length}; i ++ ) {
			vec2 fd = vNightWorld.xz - floodA[ i ].xy;
			if ( abs( fd.x ) > floodA[ i ].z || abs( fd.y ) > floodA[ i ].w ) continue;
			if ( vNightWorld.y < floodB[ i ].x - 0.5 || vNightWorld.y > floodB[ i ].y ) continue;
			if ( abs( fd.x ) < floodD[ i ].x && abs( fd.y ) < floodD[ i ].y ) continue; // inside the walls
			float out1 = dot( nightN.xz, normalize( fd + vec2( 1e-4 ) ) );
			float up = clamp( ( vNightWorld.y - floodB[ i ].x ) / max( 1.0, floodB[ i ].y - floodB[ i ].x ), 0.0, 1.0 );
			totalEmissiveRadiance += diffuseColor.rgb * floodC[ i ] * ( smoothstep( 0.0, 0.5, out1 ) * mix( 1.0, 0.35, up ) * floodB[ i ].z * nightLevel );
		}
	}`;
}
// (programs compiled before the floodlights existed are rebuilt on their next needsUpdate)
THREE.MeshStandardMaterial.prototype.customProgramCacheKey = function () {
  return `${this.onBeforeCompile.toString()}|fl${floodGen}`;
};

function nightLight(shader: THREE.WebGLProgramParametersWithUniforms) {
  Object.assign(shader.uniforms, NIGHT);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vNightWorld;')
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
	vec4 nightW = vec4( transformed, 1.0 );
	#ifdef USE_BATCHING
		nightW = batchingMatrix * nightW;
	#endif
	#ifdef USE_INSTANCING
		nightW = instanceMatrix * nightW;
	#endif
	vNightWorld = ( modelMatrix * nightW ).xyz;`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec3 vNightWorld;
uniform sampler2D nightLightMap;
uniform vec4 nightBox;
uniform sampler2D nightHeightMap;
uniform float nightLevel;
uniform sampler3D nightVolume;
uniform vec3 nightVolMin;
uniform vec3 nightVolInv;
${floodConsts()}`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
	vec2 nightUv = ( vNightWorld.xz - nightBox.xy ) / nightBox.zw;
	// inside a hall (the walls' inner faces too) the outdoor lamps' painted light never reaches: it is blurred across the
	// wall by the map's filtering, which streaked the front wall's inner face in bands under the lanterns outside the door
	bool nightInHall = false;
	vec3 hallGlow = vec3( 0.0 );
	${hallLoop()}
	if ( ! nightInHall && nightLevel > 0.001 ) {
		// rock walls and other steep faces take about half the light a floor does
		vec3 nightWN = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
		float nightSteep = mix( 0.55, 1.0, clamp( nightWN.y, 0.0, 1.0 ) );
		if ( nightUv.x > 0.0 && nightUv.y > 0.0 && nightUv.x < 1.0 && nightUv.y < 1.0 ) {
			vec2 nightHt = texture2D( nightHeightMap, nightUv ).rg;
			// lamplight stays near the ground under it (from the lowest lamp's to the highest's there): not up a cliff over
			// them, nor down one under them
			float nightBase = nightHt.r, nightSp = nightHt.g;
			float nightH = ( 1.0 - smoothstep( 3.0 + nightSp, 9.0 + nightSp, vNightWorld.y - nightBase ) ) * ( 1.0 - smoothstep( 6.0 + nightSp, 16.0 + nightSp, nightBase - vNightWorld.y ) );
			totalEmissiveRadiance += diffuseColor.rgb * texture2D( nightLightMap, nightUv ).rgb * ( nightLevel * nightH * 1.3 * nightSteep );
		}
		// the stacked lamps' light, in 3D: read a little off the surface along its normal, so a face turned from a lamp reads further from it
		vec3 nightVu = ( vNightWorld + nightWN * 0.5 - nightVolMin ) * nightVolInv;
		if ( nightVu.x > 0.0 && nightVu.y > 0.0 && nightVu.z > 0.0 && nightVu.x < 1.0 && nightVu.y < 1.0 && nightVu.z < 1.0 ) {
			totalEmissiveRadiance += diffuseColor.rgb * texture( nightVolume, nightVu ).rgb * ( nightLevel * 1.3 * nightSteep );
		}
	}
	totalEmissiveRadiance += diffuseColor.rgb * hallGlow * mix( 0.7, 1.0, nightLevel );
	${floodLoop()}`,
    );
}
THREE.MeshStandardMaterial.prototype.onBeforeCompile = nightLight;

const baseOf = (l: Lamp) => l.y - (l.ground ? 1 : 4.5);
/** Lamps whose light the top-down map can't place: a short-reach lamp with another over or under it (flights of a stair up a cliff). */
function stackedLamps() {
  const out = lamps.filter((l) => !l.indoor && !l.flat), set = new Set<Lamp>();
  for (const a of out) {
    if (a.range > 8) continue;
    for (const b of out) {
      if (b === a || b.range > 10) continue;
      if (Math.hypot(a.x - b.x, a.z - b.z) < 0.8 * (a.range + b.range) && Math.abs(baseOf(a) - baseOf(b)) > 3.5) { set.add(a); break; }
    }
  }
  return set;
}
const VOL_MAX = 600000;
/** Splat the stacked lamps into a 3D volume (RGBA8, about 1 m cells; coarser if the box is big). */
function buildNightVolume(set: Set<Lamp>) {
  if (!set.size) return;
  const reach = (l: Lamp) => l.range * 0.85;
  const boxOf = (ls: Lamp[]) => {
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = lo.clone().negate();
    for (const l of ls) {
      const R = reach(l);
      lo.min(new THREE.Vector3(l.x - R, l.y - R, l.z - R));
      hi.max(new THREE.Vector3(l.x + R, l.y + R, l.z + R));
    }
    return { lo, hi, size: hi.clone().sub(lo) };
  };
  const cellOf = (size: THREE.Vector3) => {
    let cell = 1;
    while (Math.ceil(size.x / cell) * Math.ceil(size.y / cell) * Math.ceil(size.z / cell) > VOL_MAX) cell *= 1.05;
    return cell;
  };
  let ls = [...set];
  // lamps in a far-off corner of the world would stretch the box (a coarse cell for all): keep the biggest group (lamps within 60 m of one another)
  if (cellOf(boxOf(ls).size) > 1.25) {
    const group = new Map<Lamp, number>();
    let best: Lamp[] = [];
    for (const l of ls) {
      if (group.has(l)) continue;
      const g = [l], q = [l];
      group.set(l, group.size);
      while (q.length) {
        const p = q.pop()!;
        for (const m of ls) if (!group.has(m) && Math.hypot(m.x - p.x, m.y - p.y, m.z - p.z) < 60) { group.set(m, 0); g.push(m); q.push(m); }
      }
      if (g.length > best.length) best = g;
    }
    for (const l of ls) if (!best.includes(l)) set.delete(l); // (back to the 2D map)
    ls = best;
  }
  const { lo, hi, size } = boxOf(ls);
  const cell = cellOf(size);
  const nx = Math.ceil(size.x / cell), ny = Math.ceil(size.y / cell), nz = Math.ceil(size.z / cell);
  size.set(nx * cell, ny * cell, nz * cell);
  const acc = new Float32Array(nx * ny * nz * 3), c = new THREE.Color();
  for (const l of ls) {
    const R = reach(l), a = l.ground ? 0.65 : 0.4;
    c.setHex(l.color);
    const i0 = Math.max(0, Math.floor((l.x - R - lo.x) / cell)), i1 = Math.min(nx - 1, Math.ceil((l.x + R - lo.x) / cell));
    const j0 = Math.max(0, Math.floor((l.y - R - lo.y) / cell)), j1 = Math.min(ny - 1, Math.ceil((l.y + R - lo.y) / cell));
    const k0 = Math.max(0, Math.floor((l.z - R - lo.z) / cell)), k1 = Math.min(nz - 1, Math.ceil((l.z + R - lo.z) / cell));
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(lo.x + (i + 0.5) * cell - l.x, lo.y + (j + 0.5) * cell - l.y, lo.z + (k + 0.5) * cell - l.z) / R;
      if (d >= 1) continue;
      const w = a * (d < 0.3 ? 1 - (0.45 * d) / 0.3 : 0.55 * (1 - (d - 0.3) / 0.7)), o = ((k * ny + j) * nx + i) * 3;
      acc[o] += c.r * w; acc[o + 1] += c.g * w; acc[o + 2] += c.b * w;
    }
  }
  const data = new Uint8Array(nx * ny * nz * 4);
  for (let t = 0; t < nx * ny * nz; t++) for (let q = 0; q < 3; q++) data[t * 4 + q] = Math.round(Math.min(1, acc[t * 3 + q]) * 255);
  const tex = new THREE.Data3DTexture(data, nx, ny, nz);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  NIGHT.nightVolume.value = tex;
  NIGHT.nightVolMin.value.copy(lo);
  NIGHT.nightVolInv.value.set(1 / size.x, 1 / size.y, 1 / size.z);
  if (import.meta.env.DEV) {
    const r = (v: THREE.Vector3) => v.toArray().map((n) => Math.round(n)).join(',');
    console.log(`[night volume] ${ls.length} of ${lamps.filter((l) => !l.indoor).length} outdoor lamps stacked; box ${r(lo)} .. ${r(hi)}; cell ${cell.toFixed(2)} m; ${nx}x${ny}x${nz} = ${((nx * ny * nz * 4) / 1e6).toFixed(2)} MB`);
  }
}

/** Paint every outdoor lamp into the night light map. Call once all lamps are registered. */
export function buildNightLights() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, SIZE, SIZE);
  // The ground's height under the lamps: at each texel the lamps' heights there, each weighed by how much of its light
  // falls there (so it runs smoothly from one lamp's to the next). Where lamps stand one over another (terraces and
  // stairs up a cliff), each lights its own level and the faces near it: the last lamp's height used to win, in hard
  // circles, and the light was cut off a terrace above a lamp below it (or lit a whole cliff face) in hard rings.
  // (and how far apart their heights are there: the lit band reaches from the lowest's to the highest's, so with lamps
  // on a terrace and on another over it, both are lit alike, and the cliff between)
  const HN = SIZE / 4, wsum = new Float32Array(HN * HN), hsum = new Float32Array(HN * HN), h2sum = new Float32Array(HN * HN);
  const px = SIZE / box.z;
  const X = (x: number) => (x - box.x) * px, Y = (z: number) => (z - box.y) * px;
  g.globalCompositeOperation = 'lighter';
  const c = new THREE.Color();
  const stacked = stackedLamps();
  buildNightVolume(stacked);
  for (const l of lamps) {
    if (l.indoor || stacked.has(l)) continue;
    const r = l.range * (l.ground ? 1 : 1.15) * px, a = l.ground ? 0.65 : 0.4;
    c.setHex(l.color);
    const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
    const grad = g.createRadialGradient(X(l.x), Y(l.z), 0, X(l.x), Y(l.z), r);
    grad.addColorStop(0, `rgba(${rgb},${a})`);
    grad.addColorStop(0.3, `rgba(${rgb},${a * 0.55})`);
    grad.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grad;
    g.fillRect(X(l.x) - r, Y(l.z) - r, r * 2, r * 2);
    // the ground height there (lamps stand on the ground, or hang a few metres above it), weighed as its light falls off
    const base = l.y - (l.ground ? 1 : 4.5), hx = X(l.x) / 4, hy = Y(l.z) / 4, hr = r / 4 + 0.5;
    for (let j = Math.max(0, Math.floor(hy - hr)); j <= Math.min(HN - 1, Math.ceil(hy + hr)); j++) {
      for (let i = Math.max(0, Math.floor(hx - hr)); i <= Math.min(HN - 1, Math.ceil(hx + hr)); i++) {
        const d = Math.hypot(i + 0.5 - hx, j + 0.5 - hy) / hr;
        if (d >= 1) continue;
        const w = a * (d < 0.3 ? 1 - (0.45 * d) / 0.3 : 0.55 * (1 - (d - 0.3) / 0.7)) + 1e-4;
        wsum[j * HN + i] += w;
        hsum[j * HN + i] += w * base;
        h2sum[j * HN + i] += w * base * base;
      }
    }
  }
  const hdata = new Uint16Array(HN * HN * 2);
  for (let k = 0; k < HN * HN; k++) {
    const mean = wsum[k] > 0 ? hsum[k] / wsum[k] : -H_LO, spread = wsum[k] > 0 ? Math.sqrt(Math.max(0, h2sum[k] / wsum[k] - mean * mean)) : 0;
    hdata[k * 2] = THREE.DataUtils.toHalfFloat(mean);
    hdata[k * 2 + 1] = THREE.DataUtils.toHalfFloat(Math.min(30, spread * 1.3)); // (a little over one deviation: out to the lamps at the ends)
  }
  // Light doesn't come through hall walls: the interiors have their own lamps.
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#000';
  for (const h of HALLS) {
    const [ex, ez] = hallHalf(h);
    g.fillRect(X(h.x - ex + 0.25), Y(h.z - ez + 0.25), (ex * 2 - 0.5) * px, (ez * 2 - 0.5) * px);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false; // canvas rows run along +z
  tex.colorSpace = THREE.NoColorSpace;
  // (always read at full detail: from afar the GPU would otherwise use its blurred mipmaps, where each lamp's small pool
  // of light is averaged away into the dark round it, so the lamplight faded out with distance)
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  NIGHT.nightLightMap.value = chipKeepsCanvas(tex); // (drawn once: on a phone the canvas goes once sent, 16 MB)
  const htex = new THREE.DataTexture(hdata, HN, HN, THREE.RGFormat, THREE.HalfFloatType); // (rows along +z, as the light map's; r: the height, g: the spread)
  htex.colorSpace = THREE.NoColorSpace;
  htex.magFilter = htex.minFilter = THREE.LinearFilter; // (smooth between texels: a height in metres)
  htex.generateMipmaps = false;
  htex.needsUpdate = true;
  NIGHT.nightHeightMap.value = htex;
}

// ---------------------------------------------------------------------------------------------
// Floodlights on the buildings

interface Flood { x: number; z: number; hx: number; hz: number; base: number; top: number; strength: number; color: number; ix?: number; iz?: number; bx?: number; bz?: number; btop?: number }

function addFlood(f: Flood) {
  floods.push(f);
  floodGen++;
}

/** Floodlights on the halls, pagodas, great stupa and gate, with the projector fixtures at their feet. */
export function buildFloodlights(ctx: WorldContext) {
  const fixtures: [number, number][] = [];
  const corners = (x: number, z: number, hx: number, hz: number) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => fixtures.push([x + sx * hx, z + sz * hz]));
  for (const h of HALLS) {
    const [ex, ez] = hallHalf(h), bay = hallBay(h);
    addFlood({ x: h.x, z: h.z, hx: ex + 3.2, hz: ez + 3.2, base: 0, top: PLATFORM_H + h.wallHeight + 7, strength: 1.0, color: 0xffd6a0, ix: ex - 0.25, iz: ez - 0.25, ...(bay && { bx: bay.bx, bz: bay.bz, btop: PLATFORM_H + h.wallHeight + bay.rise + 0.1 }) }); // (the lit front of a hall at night, the same from any distance and on any graphics)
    corners(h.x, h.z, ex + 2.3, ez + 2.3);
  }
  const s = GREAT_STUPA, sy = ctx.ground.heightAt(s.x, s.z);
  addFlood({ x: s.x, z: s.z, hx: s.base / 2 + 1, hz: s.base / 2 + 1, base: sy, top: sy + s.height + 1, strength: 0.2, color: 0xfff0dc }); // soft: the stupa has its own uplights
  for (let k = 0; k < 8; k++) fixtures.push([s.x + Math.cos((k * Math.PI) / 4 + 0.39) * (s.base / 2 + 0.6), s.z + Math.sin((k * Math.PI) / 4 + 0.39) * (s.base / 2 + 0.6)]);
  for (const p of PAGODAS) {
    const py = ctx.ground.heightAt(p.x, p.z), r = p.stories ? 5.5 : 7;
    addFlood({ x: p.x, z: p.z, hx: r + 1, hz: r + 1, base: py, top: py + p.height + 1, strength: 0.55, color: 0xffdcae });
    corners(p.x, p.z, r, r);
  }
  const by = ctx.ground.heightAt(BODHI_BELL.x, BODHI_BELL.z);
  addFlood({ x: BODHI_BELL.x, z: BODHI_BELL.z, hx: 4, hz: 3.5, base: by, top: by + 6.5, strength: 0.55, color: 0xffd6a0 });
  corners(BODHI_BELL.x, BODHI_BELL.z, 3.3, 2.8);
  const g = MOUNTAIN_GATE;
  addFlood({ x: g.x, z: g.z, hx: g.width / 2 + 1.5, hz: 2.2, base: 0, top: g.height + 1.5, strength: 0.6, color: 0xffd6a0 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) fixtures.push([g.x + sx * (g.width / 2 - 0.6), g.z + sz * 1.6]);

  void fixtures; // (no projector housings drawn: the light just washes up the walls)
}

// ---------------------------------------------------------------------------------------------
// Real lights for the hall interiors nearest you

interface Slot { light: THREE.PointLight; lamp: Lamp | null; leaving: boolean }

/**
 * Who gets the real lights. Each one switched on is worked out at every lit dot of the screen, whatever it lights:
 * eight of them were on standing anywhere in the courts round the stupa (the great wheels' pavilion lamps, 18 m reach,
 * taken on from 54 m off), and inside a hall all eight went to the wheels outside its walls. So:
 *  - a lamp in a hall (a lantern wall): while you're in that hall or within HALL_NEAR m of its walls;
 *  - any other (the wheels' pavilions, the cliff temple): while you're inside a hall, only one whose light could fall
 *    on what you see out through a doorway (core/interiorCull.ts litThroughDoorway: its walls hide all the others
 *    light; off for every one of them, the lit pavilion seen through the door at night went dark, and its lamps came
 *    on as you stepped out); and within two of its reaches (`OUT_REACHES`), not three (the pavilion's lamps' own
 *    glows show from further, as every lamp's do).
 */
const HALL_NEAR = 6, IN_REACHES = 3, OUT_REACHES = 2;
/** Each lamp's hall (its bounds), or null for lamps in no hall (huts, the cave, the pagodas): found once. */
const lampHall = new WeakMap<Lamp, { x: number; z: number; ex: number; ez: number } | null>();
function hallOf(l: Lamp) {
  let h = lampHall.get(l);
  if (h === undefined) {
    const def = HALLS.find((d) => { const [ex, ez] = hallHalf(d); return Math.abs(l.x - d.x) < ex && Math.abs(l.z - d.z) < ez; });
    h = def ? { x: def.x, z: def.z, ex: hallHalf(def)[0], ez: hallHalf(def)[1] } : null;
    lampHall.set(l, h);
  }
  return h;
}
/** May the lamp have a real light, you at `at` (`inHall`: inside some hall's walls)? See HALL_NEAR. */
function lampMayLight(l: Lamp, at: THREE.Vector3, inHall: boolean) {
  const h = hallOf(l);
  if (!h) return !inHall || litThroughDoorway(at, l.x, l.z, l.range);
  const dx = Math.max(0, Math.abs(at.x - h.x) - h.ex), dz = Math.max(0, Math.abs(at.z - h.z) - h.ez);
  return dx * dx + dz * dz < HALL_NEAR * HALL_NEAR;
}
/** Is `at` inside a hall's walls? */
function insideAHall(at: THREE.Vector3) {
  return HALLS.some((d) => { const [ex, ez] = hallHalf(d); return Math.abs(at.x - d.x) < ex - 0.3 && Math.abs(at.z - d.z) < ez - 0.3; });
}

export class LightPool {
  private slots: Slot[] = [];
  private active: number;
  private night = 0;
  private acc = 1;
  /** Whether the real lights are switched on at all: only while some slot holds a lamp (an idle PointLight still costs every fragment). */
  private on = false;
  private idle = 0;

  constructor(scene: THREE.Scene, private max: number, active = max) {
    for (let i = 0; i < max; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 1, 2);
      light.castShadow = false;
      scene.add(light);
      this.slots.push({ light, lamp: null, leaving: false });
    }
    this.active = active;
    this.setActive(active);
    nightGlow.track((n) => (this.night = n));
  }

  /** Fewer real lights on low graphics (changing the count recompiles shaders once). */
  setActive(n: number) {
    this.active = Math.max(0, Math.min(this.max, n));
    this.slots.forEach((s, i) => {
      s.light.visible = this.on && i < this.active;
      if (i >= this.active) [s.lamp, s.light.intensity] = [null, 0];
    });
  }

  private setOn(on: boolean) {
    this.on = on;
    this.idle = 0;
    this.slots.forEach((s, i) => (s.light.visible = on && i < this.active));
  }

  /** Whether the real lights are switched on now (the shaders built behind the loading screen are this way's). */
  get isOn() {
    return this.on;
  }
  /** `ask` run with the lights shown on (or off), then as they were: for building that variant's shaders, a lot at a time,
   * with nothing drawn in between (so the other variant is built with the temple on screen, and neither switch hitches). */
  asIf(on: boolean, ask: () => void) {
    const was = this.slots.map((s) => s.light.visible);
    this.slots.forEach((s, i) => (s.light.visible = on && i < this.active));
    try { ask(); } finally { this.slots.forEach((s, i) => (s.light.visible = was[i])); }
  }

  /** `ask` run as if `n` real lights were in use (the count low or high graphics keep, see setActive), then as it was:
   * for building that level's shaders ahead, with nothing drawn in between and no lamp let go. */
  asIfActive(n: number, ask: () => void) {
    const was = this.slots.map((s) => s.light.visible);
    this.slots.forEach((s, i) => (s.light.visible = this.on && i < n));
    try { ask(); } finally { this.slots.forEach((s, i) => (s.light.visible = was[i])); }
  }

  private level(l: Lamp) {
    return l.intensity * (1 + 0.9 * this.night); // lamplight carries further after dark
  }

  update(dt: number, at: THREE.Vector3) {
    const slots = this.slots.slice(0, this.active);
    if ((this.acc += dt) > 0.25) {
      this.acc = 0;
      const inHall = insideAHall(at);
      const want = lamps
        .filter((l) => l.indoor && !l.hallLight && this.level(l) > 0.01 && lampMayLight(l, at, inHall))
        .map((l) => ({ l, s: Math.hypot(l.x - at.x, l.y - at.y, l.z - at.z) / l.range }))
        .filter((c) => c.s < (hallOf(c.l) ? IN_REACHES : OUT_REACHES))
        .sort((a, b) => a.s - b.s)
        .slice(0, slots.length)
        .map((c) => c.l);
      const chosen = new Set(want);
      for (const s of slots) s.leaving = !!s.lamp && !chosen.has(s.lamp);
      const held = new Set(slots.map((s) => s.lamp));
      for (const l of want) {
        if (held.has(l)) continue;
        // A free light, else the dimmest one already fading out (e.g. right after fast travel).
        const free = slots.find((s) => !s.lamp) ?? slots.filter((s) => s.leaving).sort((a, b) => a.light.intensity - b.light.intensity)[0];
        if (!free) break;
        free.lamp = l;
        free.leaving = false;
        free.light.position.set(l.x, l.y, l.z);
        free.light.color.setHex(l.color);
        free.light.distance = l.range;
        free.light.decay = l.decay ?? 2;
        free.light.intensity = 0;
        if (!this.on) this.setOn(true);
      }
    }
    for (const s of slots) {
      if (!s.lamp) continue;
      const target = s.leaving ? 0 : this.level(s.lamp);
      s.light.intensity = damp(s.light.intensity, target, 6, dt);
      if (s.leaving && s.light.intensity < 0.02) [s.lamp, s.leaving, s.light.intensity] = [null, false, 0];
    }
    if (this.on) {
      // all the real lights go off together a few seconds after the last lamp is let go
      this.idle = slots.some((s) => s.lamp) ? 0 : this.idle + dt;
      if (this.idle > 3) this.setOn(false);
    }
  }
}
