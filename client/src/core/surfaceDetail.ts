import * as THREE from 'three';

/**
 * Detail in the flat colours: what the static merge folds into vertex colours (red pillars and rails, beams, eaves,
 * bridges, the stupa's white, cushions, tables) was one colour edge to edge, and up close read as painted cardboard.
 * Now each such surface varies a little, as worn paint, stone and plaster do: broad patches over a metre or two,
 * finer mottling over a hand, a faint grain running up and down (rain and age run down a wall; wood grain up a post),
 * and up close a fine speckle (faded out with distance, before it could shimmer). A few percent each, worked out in
 * the shader from where the surface is in the world (the lamplight patch's own varying), so no picture is kept for
 * it: no memory at all, and the same on every piece however it was merged.
 *
 * On high and medium graphics (a uniform: on low the shader skips it).
 */
const DETAIL = { value: 1 };
export const setSurfaceDetail = (on: boolean) => void (DETAIL.value = on ? 1 : 0);

const NOISE = /* glsl */ `
uniform float uDetail;
float sdHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float sdNoise( vec3 x ) {
	vec3 i = floor( x ), f = fract( x );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( sdHash( i ), sdHash( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ), mix( sdHash( i + vec3( 0.0, 1.0, 0.0 ) ), sdHash( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ), f.y ),
		mix( mix( sdHash( i + vec3( 0.0, 0.0, 1.0 ) ), sdHash( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ), mix( sdHash( i + vec3( 0.0, 1.0, 1.0 ) ), sdHash( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ), f.y ), f.z );
}`;

const APPLY = /* glsl */ `
	if ( uDetail > 0.0 ) {
		vec3 sdP = vNightWorld;
		float sdNear = 1.0 - smoothstep( 6.0, 26.0, length( vViewPosition ) );
		float sd = ( sdNoise( sdP * 0.6 ) - 0.5 ) * 0.12 // patches
			+ ( sdNoise( sdP * 3.1 + 17.0 ) - 0.5 ) * 0.08 // mottling
			+ ( sdNoise( vec3( sdP.x * 9.0, sdP.y * 0.7, sdP.z * 9.0 ) + 41.0 ) - 0.5 ) * 0.07 // streaks and grain, up and down
			+ ( sdNoise( sdP * 23.0 + 5.0 ) - 0.5 ) * 0.06 * sdNear; // speckle, close to
		diffuseColor.rgb *= 1.0 + sd * uDetail;
	}`;

/** Add the detail to a standard material's shader (after the lamplight patch, whose world position it reads). */
export function surfaceDetail(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.uniforms.uDetail = DETAIL;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${NOISE}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${APPLY}`);
}

/**
 * The relief of the halls' roof tiles, matching their painted pattern (japaneseRoof.ts roofTexture 'tile'): across, a
 * flat pan then a round cover tile; down, each course's lip. Painted only into the colour, the tiles caught no light
 * and a roof was one dark sheet; with it, the sun and the sky's light run along every row.
 */
let tileNormal: THREE.Texture | null = null;
export function roofTileNormal() {
  if (tileNormal) return tileNormal;
  const N = 64, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!, img = g.createImageData(N, N);
  const height = (u: number) => { // across a pan and its cover tile, 0…1
    const cover = (u - 0.6) / 0.24;
    if (Math.abs(cover) < 1) return 0.35 + 0.65 * Math.sqrt(1 - cover * cover);
    const pan = (u < 0.36 ? u + 1 - 0.84 : u - 0.84) / 0.52; // (the pan between one cover and the next)
    return 0.12 * (1 - Math.cos(Math.max(0, Math.min(1, pan)) * Math.PI * 2)) * 0.5;
  };
  const lip = (v: number) => { const d = (v - 0.1) / 0.06; return Math.abs(d) < 1 ? Math.cos((d * Math.PI) / 2) : 0; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, e = 1 / N;
    const hx = (height(u + e) - height(u - e)) / (2 * e), hy = ((lip(v + e) - lip(v - e)) / (2 * e)) * 0.35;
    const n = new THREE.Vector3(-hx * 0.18, -hy * 0.18, 1).normalize();
    const i = (y * N + x) * 4;
    img.data[i] = Math.round((n.x * 0.5 + 0.5) * 255);
    img.data[i + 1] = Math.round((n.y * 0.5 + 0.5) * 255);
    img.data[i + 2] = Math.round((n.z * 0.5 + 0.5) * 255);
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = (tileNormal = new THREE.CanvasTexture(c));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
