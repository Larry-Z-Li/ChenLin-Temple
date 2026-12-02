import * as THREE from 'three';

/**
 * The temple's colour grade: what every material's colour goes through on its way to the screen, after the film tone
 * curve (ACES, as before).
 *
 * The valley looked like a toy: lime grass, candy-bright trees and paint-box reds, everything at full strength. So:
 * the greens are held back the most, and turned from lime toward a leaf green; every other colour a little; the light
 * a touch warmer and the shade a touch cooler, as late-afternoon light is. Gentle on purpose: the temple's own red,
 * gold and white stay what they were.
 *
 * Done inside the tone curve every material already runs (three's custom tone mapping), so it costs a few sums a dot
 * and nothing else, and it's the same on every device and every graphics setting. What isn't tone-mapped (the sky, the
 * glows) isn't graded either, as it wasn't toned before: the horizon still meets the sky in the fog's colour.
 */
const GRADE = /* glsl */ `
vec3 CustomToneMapping( vec3 color ) {
	color = ACESFilmicToneMapping( color );
	float lum = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
	// how green it is (0: not at all; 1: nothing but green), and how much of that green is lime (red in it)
	float green = clamp( ( color.g - max( color.r, color.b ) ) / max( color.g, 1e-4 ), 0.0, 1.0 );
	float lime = green * clamp( color.r / max( color.g, 1e-4 ), 0.0, 1.0 );
	color.r -= 0.22 * lime * color.r; // (lime toward leaf green)
	color.b += 0.06 * green * color.g;
	color = mix( vec3( lum ), color, 0.94 - 0.26 * green );
	// warmer in the light, cooler in the shade
	color *= mix( vec3( 0.965, 0.985, 1.04 ), vec3( 1.035, 1.0, 0.95 ), smoothstep( 0.04, 0.55, lum ) );
	return saturate( color );
}`;

/** Grade the renderer's output (call once, before any shader is built). `off`: as before, the film curve alone. */
export function useColourGrade(renderer: THREE.WebGLRenderer, off = false) {
  if (off) return void (renderer.toneMapping = THREE.ACESFilmicToneMapping);
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment, plain = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  if (!chunk.includes(plain)) return void (renderer.toneMapping = THREE.ACESFilmicToneMapping); // (three's text changed: the film curve alone)
  THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(plain, GRADE);
  renderer.toneMapping = THREE.CustomToneMapping;
}
