import * as THREE from 'three';
import { GLOW_MARK } from '../core/ambientShade';
import { nightGlow } from '../world/nightGlow';

/**
 * A light of their own for the statues in the halls, with their own shadows.
 *
 * In a hall nothing lit a statue from any one side: the roof keeps the sun off it (on high graphics its shadow does; on
 * the others the sun came straight through the roof, from wherever it stood, behind the figure as often as not), and
 * what's left is the sky's even light and the lamps'. A figure lit evenly from everywhere has no light side and no
 * dark one, no shadow under its chin or its hands: visitors said the statues looked flat, and they did.
 *
 * So each statue in a hall is lit as a statue is: a key light from in front, above and to one side, the same for all
 * of them, and its even light turned down so the side away from the key falls off. And the key casts the statue's own
 * shadows on it: the figure is drawn once, as the key sees it, into a small depth picture (when its model arrives, or
 * changes: not every frame), and the statue's own shader reads that. Nothing else in the temple pays for it: no light
 * is added to the scene, no other shader changes, and it's there on every graphics setting (it isn't the sun's
 * shadows, which low and medium go without). The sun and moon are left out of these statues' lighting altogether.
 */

/** Where the key stands, in the statue's own frame (+x its left, +y up, +z the way it faces). */
const KEY_FROM = new THREE.Vector3(0.3, 0.6, 1.0).normalize(); // (well in front: from higher up and aside, the face and front fell into shade)
/** Where the glow behind the figure is from it, in the statue's own frame: behind, and a little above. */
const GLOW_FROM = new THREE.Vector3(0, 0.35, -1).normalize();
/** The key's light by day and after dark (warmer then, as the hall's lamps are; nearly as strong: the statue is what the hall is lit for). */
const KEY_DAY = new THREE.Color(1.0, 0.96, 0.9).multiplyScalar(2.4), KEY_NIGHT = new THREE.Color(1.0, 0.88, 0.72).multiplyScalar(2.5);
/** How much of the even light the statues keep (the rest is what the key's shadows are dark against). */
const AMBIENT_DAY = 0.72, AMBIENT_NIGHT = 0.9;
/** After dark the sky gives a hall next to nothing, and the side away from the key went murky: the lamps' fill, on every side. */
const FILL_NIGHT = new THREE.Color(0.34, 0.29, 0.22);
/**
 * The figure's own glow (uKeyRim, by its old name): a warm light from within the statue, a little stronger after dark,
 * so the body glows rather than the wall behind it. With the hall's glow (core/ambientShade.ts) its brightest parts
 * bleed a little soft light. (Turned up 2.2× on 2026-12-09: the deities wanted more glow, the gold kept; mock A of five.)
 */
const RIM_DAY = new THREE.Color(1.0, 0.84, 0.55).multiplyScalar(0.92), RIM_NIGHT = new THREE.Color(1.0, 0.8, 0.5).multiplyScalar(1.54); // (gold: strong enough to read as the figure's own light, not just good lighting)
const shared = { uKeyColour: { value: KEY_DAY.clone() }, uKeyAmbient: { value: AMBIENT_DAY }, uKeyFill: { value: new THREE.Color(0, 0, 0) }, uKeyRim: { value: RIM_DAY.clone() } };
nightGlow.track((night) => {
  shared.uKeyColour.value.copy(KEY_DAY).lerp(KEY_NIGHT, night);
  shared.uKeyAmbient.value = AMBIENT_DAY + (AMBIENT_NIGHT - AMBIENT_DAY) * night;
  shared.uKeyFill.value.copy(FILL_NIGHT).multiplyScalar(night);
  // (breathing slowly, as the motes round it drift: a twelve-second swell)
  shared.uKeyRim.value.copy(RIM_DAY).lerp(RIM_NIGHT, night).multiplyScalar(0.88 + 0.12 * Math.sin(performance.now() / 1000 * 0.52));
});

/** The standard material's lights, without the sun and moon (three r170's text: if it changes, they simply stay in). */
const LIGHTS_NO_SUN = THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0');
const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

export interface StatueRig {
  /** Light what's under `o` (a model just arrived: the figure, its halo, what stands at its feet) with this statue's key, and draw its shadows afresh. */
  light(o: THREE.Object3D): void;
  /** Its shadows are to be drawn again (a model of it came or went; `freed`: its full model went, and the larger picture of its shadows with it). */
  redraw(freed?: boolean): void;
}
interface Rig extends StatueRig { g: THREE.Object3D; uniforms: Record<string, THREE.IUniform>; target: THREE.WebGLRenderTarget | null; dirty: boolean; at: THREE.Vector3 | null }
const rigs: Rig[] = [];

/** The key light for one statue (`g`: the statue's group, on its plinth). */
export function statueRig(g: THREE.Object3D): StatueRig {
  const uniforms = { uKeyMap: { value: null as THREE.Texture | null }, uKeyMatrix: { value: new THREE.Matrix4() }, uKeyDir: { value: new THREE.Vector3(0, 1, 0) }, uKeyBack: { value: new THREE.Vector3(0, 0, -1) }, uKeyOn: { value: 0 }, uKeyTexel: { value: 1 / 256 }, ...shared };
  const rig: Rig = {
    g, uniforms, target: null, dirty: false, at: null,
    light(o) {
      o.traverse((c) => {
        const mesh = c as THREE.Mesh, m = mesh.material as THREE.MeshStandardMaterial;
        if (!mesh.isMesh || Array.isArray(m) || !m?.isMeshStandardMaterial || m.transparent || m.userData.statueLit) return;
        mesh.material = lit(m, uniforms); // (its own: the model's materials are shared by every statue showing that model)
      });
      rig.dirty = true;
    },
    redraw(freed) {
      rig.dirty = true;
      if (!freed || !rig.target || rig.target.width <= 256) return;
      // (not kept for a statue you've walked away from: a megabyte each, thirty statues; it's lit without shadows till
      // the smaller picture is drawn, which is at once if you're still near)
      rig.target.dispose();
      rig.target = null;
      uniforms.uKeyOn.value = 0;
      uniforms.uKeyMap.value = null;
    },
  };
  rigs.push(rig);
  return rig;
}

function lit(from: THREE.MeshStandardMaterial, uniforms: Record<string, THREE.IUniform>) {
  const m = from.clone();
  m.userData.statueLit = true;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, { uGlowMark: GLOW_MARK });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uKeyMatrix;\nvarying vec3 vKeyPos;')
      .replace('#include <project_vertex>', `#include <project_vertex>
	{
		vec4 keyWorld = modelMatrix * vec4( transformed, 1.0 );
		keyWorld.xyz += normalize( mat3( modelMatrix ) * objectNormal ) * 0.014; // (a little off the surface, so it doesn't shade itself)
		vKeyPos = ( uKeyMatrix * keyWorld ).xyz;
	}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uKeyMap;
uniform vec3 uKeyDir;
uniform vec3 uKeyBack;
uniform vec3 uKeyColour;
uniform float uKeyOn;
uniform float uKeyAmbient;
uniform vec3 uKeyFill;
uniform vec3 uKeyRim;
uniform float uKeyTexel;
uniform float uGlowMark;
varying vec3 vKeyPos;`)
      .replace('#include <lights_fragment_begin>', LIGHTS_NO_SUN)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
	{
		// the key's shadow: is this point as near the key as anything the key sees there? (nine looks, for a soft edge)
		float keyLit = 1.0;
		if ( uKeyOn > 0.5 && vKeyPos.x > 0.0 && vKeyPos.x < 1.0 && vKeyPos.y > 0.0 && vKeyPos.y < 1.0 && vKeyPos.z < 1.0 ) {
			keyLit = 0.0;
			for ( int kx = -1; kx <= 1; kx ++ ) for ( int ky = -1; ky <= 1; ky ++ )
				keyLit += step( vKeyPos.z - 0.0035, unpackRGBAToDepth( texture2D( uKeyMap, vKeyPos.xy + vec2( float( kx ), float( ky ) ) * uKeyTexel * 1.4 ) ) );
			keyLit /= 9.0;
		}
		IncidentLight keyLight;
		keyLight.direction = normalize( ( viewMatrix * vec4( uKeyDir, 0.0 ) ).xyz );
		keyLight.color = uKeyColour * keyLit;
		keyLight.visible = true;
		RE_Direct( keyLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * uKeyAmbient + uKeyFill * material.diffuseColor;
		// The body's own glow: warm, as if from within, strongest where the figure faces you. (It was a gold rim round
		// the figure's edges, lit from the glow behind it: the back and the edges shone and the front stayed dark.)
		totalEmissiveRadiance += uKeyRim * material.diffuseColor * ( 0.55 + 0.45 * saturate( dot( geometryNormal, geometryViewDir ) ) );
	}`)
      // …and, where the picture has a glow (core/ambientShade.ts), the figure is marked as giving light: it glows as a lamp does
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
#ifdef OPAQUE
	gl_FragColor.a = 1.0 - uGlowMark;
#endif`);
  };
  m.customProgramCacheKey = () => 'statueLit2';
  return m;
}

/** A statue's material that was made here (for whoever frees a model: these are its own, not the model's shared ones). */
export const isStatueLit = (m: THREE.Material) => !!m.userData.statueLit;

const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 10), stage = new THREE.Scene();
const box = new THREE.Box3(), ball = new THREE.Sphere(), was = new THREE.Color(), v = new THREE.Vector3();

/** Draw one statue as its key sees it: every solid part of it (the figure at the best detail it has, halo, plinth). */
function draw(renderer: THREE.WebGLRenderer, rig: Rig) {
  rig.dirty = false;
  rig.g.updateWorldMatrix(true, true);
  const meshes: THREE.Mesh[] = [];
  let full = false;
  const visit = (o: THREE.Object3D) => {
    const lod = o as THREE.LOD;
    if (lod.isLOD) {
      const best = [...lod.levels].sort((a, b) => a.distance - b.distance)[0];
      if (best) (full ||= best.distance === 0), visit(best.object);
      return;
    }
    const mesh = o as THREE.Mesh, m = mesh.material as THREE.MeshStandardMaterial;
    if (mesh.isMesh && !Array.isArray(m) && m?.isMeshStandardMaterial && !m.transparent) meshes.push(mesh);
    for (const c of o.children) visit(c);
  };
  visit(rig.g);
  if (!meshes.length) return;
  box.makeEmpty();
  for (const m of meshes) box.expandByObject(m);
  box.getBoundingSphere(ball);
  const dir = rig.uniforms.uKeyDir.value as THREE.Vector3;
  dir.copy(KEY_FROM).transformDirection(rig.g.matrixWorld);
  (rig.uniforms.uKeyBack.value as THREE.Vector3).copy(GLOW_FROM).transformDirection(rig.g.matrixWorld);
  cam.left = cam.bottom = -ball.radius;
  cam.right = cam.top = ball.radius;
  cam.far = ball.radius * 2 + 0.1;
  cam.position.copy(ball.center).addScaledVector(dir, ball.radius + 0.05);
  cam.up.set(0, 1, 0);
  cam.lookAt(ball.center);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  // (the full model's shadows finer than its light copy's: 1 MB of picture against a quarter)
  const size = full ? 512 : 256;
  if (rig.target?.width !== size) {
    rig.target?.dispose();
    rig.target = new THREE.WebGLRenderTarget(size, size, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
  }
  for (const m of meshes) {
    const proxy = new THREE.Mesh(m.geometry, depthMat);
    proxy.matrixAutoUpdate = false;
    proxy.matrix.copy(m.matrixWorld);
    proxy.frustumCulled = false;
    stage.add(proxy);
  }
  const target = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
  renderer.getClearColor(was);
  renderer.setRenderTarget(rig.target);
  renderer.setClearColor(0xffffff, 1); // (nothing there: as far as can be)
  renderer.clear();
  renderer.render(stage, cam);
  renderer.setRenderTarget(target);
  renderer.setClearColor(was, alpha);
  stage.clear();
  (rig.uniforms.uKeyMatrix.value as THREE.Matrix4).copy(BIAS).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
  rig.uniforms.uKeyMap.value = rig.target.texture;
  rig.uniforms.uKeyTexel.value = 1 / size;
  rig.uniforms.uKeyOn.value = 1;
}

/**
 * Each frame, before the picture is drawn: the nearest statue whose shadows are to be drawn (its model came or
 * changed), within `reach` metres, has them drawn. One a frame; none most frames.
 */
export function drawStatueShadows(renderer: THREE.WebGLRenderer, camera: THREE.Vector3, reach = 100) { // (100: a statue seen through a doorway from 90 m is whole: core/interiorCull.ts viewInto)
  let next: Rig | null = null, nearest = reach;
  for (const rig of rigs) {
    if (!rig.dirty) continue;
    rig.at ??= rig.g.getWorldPosition(new THREE.Vector3());
    const d = v.copy(rig.at).distanceTo(camera);
    if (d < nearest) (nearest = d), (next = rig);
  }
  if (next) draw(renderer, next);
}
