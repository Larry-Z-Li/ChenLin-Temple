import * as THREE from 'three';

/**
 * The shade things cast on what they stand against: darker in the corner where a wall meets the floor, under a table,
 * round a cushion's foot, between a pillar and its base, in the gaps of a bookshelf, under the eaves. (Ambient
 * occlusion, worked out from the picture's own depth, each frame.)
 *
 * Without it nothing sat on anything. The sun's shadows fall outdoors and by day; in a hall, and everywhere after
 * dark, the light is even from every side (the sky's, the lamps'), and even light gives a table the same face all
 * round and the same floor under it as beside it. Visitors called it flat: the statues first, then the tables, the
 * stands, the cushions, the halls' edges and pillars, the bookshelves.
 *
 * How: the scene is drawn into a picture of our own instead of straight to the screen (the same picture: drawn as
 * for the screen, colours and all), which leaves its depth to read. From the depth, at the picture's own size, each point's shade:
 * how much of the half-sphere over its surface is taken up by what's near it (within RADIUS). Smoothed, keeping to
 * edges, and multiplied onto the picture as it goes to the screen, each dot taking the shade of what's at its own
 * depth.
 *
 * On high graphics on a computer: it costs a second full-size picture's memory and a few passes over half of it,
 * which phones don't have to spare.
 */

/** How far round a point is looked at (m), and how dark full shade goes. */
const RADIUS = 0.35, STRENGTH = 0.55; // (a wider reach laid broad grey smudges on the wall behind every lamp cup and shelf)
const SAMPLES = 20;

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

/** What every pass that reads depth shares: the depth as a distance in front of the eye, and the place it's the depth of. */
const DEPTH = /* glsl */ `
uniform sampler2D tDepth;
uniform float uNear;
uniform float uFar;
uniform vec2 uProj;
uniform vec2 uSize;
uniform float uRefH; // (the picture's height at the sharpness it's made at when it can be: see fit)
varying vec2 vUv;
/** The middle of the depth picture's dot that \`uv\` falls in. (The half-size passes' own dots sit exactly on the corners
 * of four of its dots: read there, which of the four comes back is rounding's choice, row by row, and the surface's
 * slope came out wrong on whole rows: stripes right across the floor.) */
vec2 dot0( vec2 uv ) { return ( floor( uv * uSize ) + 0.5 ) / uSize; }
float eyeZ( vec2 uv ) { // (metres in front of the eye)
	float d = texture2D( tDepth, dot0( uv ) ).x;
	return ( uNear * uFar ) / ( uFar - d * ( uFar - uNear ) );
}
vec3 eyePos( vec2 uv, float z ) { return vec3( ( uv * 2.0 - 1.0 ) * z / uProj, -z ); }`;

const SHADE = /* glsl */ `
${DEPTH}
uniform vec2 uTexel;
uniform float uRadius;
void main() {
	vec2 at = dot0( vUv );
	float z = eyeZ( at );
	if ( z > 90.0 ) { gl_FragColor = vec4( 1.0 ); return; } // (far off, and the sky: none)
	vec3 p = eyePos( at, z );
	// which way the surface faces, from its neighbours' depths (on each axis, the neighbour nearer in depth: the other may be across an edge)
	vec2 dx = vec2( uTexel.x, 0.0 ), dy = vec2( 0.0, uTexel.y );
	vec3 px1 = eyePos( at + dx, eyeZ( at + dx ) ), px0 = eyePos( at - dx, eyeZ( at - dx ) );
	vec3 py1 = eyePos( at + dy, eyeZ( at + dy ) ), py0 = eyePos( at - dy, eyeZ( at - dy ) );
	vec3 ex = abs( px1.z - p.z ) < abs( p.z - px0.z ) ? px1 - p : p - px0;
	vec3 ey = abs( py1.z - p.z ) < abs( p.z - py0.z ) ? py1 - p : p - py0;
	vec3 n = normalize( cross( ex, ey ) );
	// the radius on the picture (as a share of its height): nothing to look at when it's under a dot or two
	float r = uRadius * uProj.y * 0.5 / z;
	if ( r < uTexel.y * 1.5 ) { gl_FragColor = vec4( 1.0 ); return; }
	// (never more than some forty dots of the picture: close to a wall the same reach covers a great patch of the screen,
	// every look round lands far from the last, and the graphics chip crawls: 48 frames a second fell to 15 walking into a hall)
	// So close to, the reach itself is shorter, by as much: the forty dots are then all the shade looks at, and with the
	// full reach every one of them counted as near: seen close, a statue's arms each wore a broad dark band on whatever
	// was behind them, darker the closer the view came. Now the shade keeps its width on the screen and gets finer.
	// (Ninety-six dots now, not forty: at forty the reach began to shrink some five metres off, so in a hall, where
	// every wall is nearer than that, the band of shade in a corner grew and thinned with each step: the edges moving.
	// At ninety-six it keeps its full width down to a couple of metres.)
	// (The dots counted at the picture's full sharpness, whatever it's drawn at now: counted at its own, the reach grew
	// as the game softened the picture to keep its pace, turning or walking, and came back as it sharpened again, and
	// the broad grey smudges on the wall behind the lamp cups and shelves came and went with it.)
	float cap = 96.0 / uRefH, reach = uRadius * min( 1.0, cap / r );
	r = min( r, cap );
	// The same looks round from every dot, in a fixed spread (a sunflower's: the golden angle, evenly over the disc).
	// No turn of its own for each dot: any pattern tied to the screen's dots stays put while the scene moves under it,
	// and along outlines, where it can't be smoothed out, it crawled as you walked: shade on the edges moving.
	float aspect = uTexel.x / uTexel.y, r2 = reach * reach, sum = 0.0, proud = ( 0.03 + 0.001 * z ) * reach / uRadius;
	for ( int i = 0; i < ${SAMPLES}; i ++ ) {
		float a = sqrt( ( float( i ) + 0.5 ) / ${SAMPLES}.0 ), ang = float( i ) * 2.3999632;
		vec2 uv = dot0( at + vec2( cos( ang ) * aspect, sin( ang ) ) * r * a );
		vec3 v = eyePos( uv, eyeZ( uv ) ) - p;
		// (what stands less than a few centimetres proud of the surface casts none: a carpet's seams, a floor's boards
		// drew dark lines right across a hall; and what's a finger away counts for no more than what's a hand away)
		float vv = dot( v, v ), vn = dot( v, n ) - proud, f = max( r2 - vv, 0.0 );
		sum += f * f * f * max( vn / ( 0.05 + vv ), 0.0 );
	}
	float shade = max( 0.0, 1.0 - sum * 9.0 / ( r2 * r2 * r2 * ${SAMPLES}.0 ) );
	// Lighter close to the eye. A corner seen from two or three metres is many dots wide and takes the shade at its
	// full strength, where the same corner a few metres on, a dot or two wide, is smoothed half away: so the steps of a
	// bridge under your feet wore dark bands and the steps ahead none. Under half strength at 2 m, full from 8 m.
	shade = mix( 1.0, shade, mix( 0.45, 1.0, smoothstep( 2.0, 8.0, z ) ) );
	gl_FragColor = vec4( mix( shade, 1.0, smoothstep( 45.0, 85.0, z ) ) ); // (fading out with distance)
}`;

/**
 * Smoothing, one way at a time (across, then down): nine of its neighbours, the nearer more, none across an edge. An
 * edge is a jump from the surface's own slope, not from its own depth: a wall or a step seen aslant falls away in
 * depth dot by dot, and judged by depth alone it counted as all edges and was never smoothed (a comb of dark teeth
 * along the foot of every wall, pier and step).
 */
const SMOOTH = /* glsl */ `
${DEPTH}
uniform sampler2D tShade;
uniform vec2 uStep;
void main() {
	float z = eyeZ( vUv ), sum = 0.0, weight = 0.0;
	float zl = eyeZ( vUv - uStep ), zr = eyeZ( vUv + uStep );
	float slope = abs( zr - z ) < abs( z - zl ) ? zr - z : z - zl; // (the nearer side's: the other may be across an edge)
	// Far off, smoothed over less: the shade's whole reach is then only a few dots of the picture, and smoothed over
	// nine it was spread away to nothing. A bridge's steps had shade in their corners near you and none a few steps
	// on, coming in as you walked up to them. (By the reach's size on the picture: all nine dots' width from 24 dots up.)
	float narrow = clamp( ${RADIUS.toFixed(2)} * uProj.y * 0.5 / z * uRefH / 24.0, 0.3, 1.0 ); // (counted at full sharpness too: see the shade's cap)
	for ( int i = -4; i <= 4; i ++ ) {
		vec2 uv = vUv + float( i ) * narrow * uStep;
		float g = exp( - float( i * i ) / 8.0 );
		float w = g * max( 0.0, 1.0 - abs( eyeZ( uv ) - z - float( i ) * narrow * slope ) * 6.0 / ( 0.3 + 0.06 * z ) ) + 0.0001 * g;
		sum += texture2D( tShade, uv ).r * w;
		weight += w;
	}
	gl_FragColor = vec4( sum / weight );
}`;

/**
 * How much a body that gives light of its own (a deity's statue: buildings/statueLight.ts) puts into the glow, whatever
 * its brightness: its material writes one less this as its alpha while the picture is drawn here (0 otherwise: straight
 * to the screen, alpha must stay 1). So the deities glow as lamps do: soft light off the whole figure, from the figure.
 */
export const GLOW_MARK = { value: 0 };
const BODY_GLOW = 0.9;
/** The glow's share at full strength: its near, tight part and its far, wide one. */
const GLOW_NEAR = 0.5, GLOW_FAR = 0.6;

/** Onto the picture, dot for dot (the shade is worked out at the picture's own size), with the glow. */
const ONTO = /* glsl */ `
${DEPTH}
uniform sampler2D tScene;
uniform sampler2D tShade;
uniform vec2 uHalf;
uniform float uStrength;
uniform float uOnly;
uniform sampler2D tGlowNear;
uniform sampler2D tGlowFar;
uniform float uGlow;
void main() {
	float shade = texture2D( tShade, vUv ).r;
	if ( uHalf.x < uSize.x - 0.5 ) { // (worked out at half size: of the four round this dot, those at its depth, blended, never switched)
		float z = eyeZ( vUv ), sum = 0.0, weight = 0.0;
		vec2 hp = vUv * uHalf - 0.5, f = fract( hp ), base = ( floor( hp ) + 0.5 ) / uHalf;
		for ( int j = 0; j < 2; j ++ ) for ( int i = 0; i < 2; i ++ ) {
			vec2 uv = base + vec2( float( i ), float( j ) ) / uHalf;
			float t = abs( eyeZ( uv ) - z ) / ( 0.05 + 0.02 * z );
			float w = ( i == 0 ? 1.0 - f.x : f.x ) * ( j == 0 ? 1.0 - f.y : f.y ) / ( 0.01 + t * t );
			sum += texture2D( tShade, uv ).r * w;
			weight += w;
		}
		shade = sum / max( weight, 1e-6 );
	}
	shade = mix( 1.0, shade, uStrength );
	vec4 sc4 = texture2D( tScene, vUv );
	vec3 sc = sc4.rgb;
	// A light isn't in shade, nor what it lights close by: a lamp's flame down in its cup, the shelf round a lit
	// lamp. (Shaded like anything else in a corner, a shelf of lit butter lamps came out darker than an empty one.)
	shade = mix( shade, 1.0, smoothstep( 0.93, 1.0, max( sc.r, max( sc.g, sc.b ) ) ) );
	vec3 g = vec3( 0.0 );
	if ( uGlow > 0.0 ) {
		vec3 near = texture2D( tGlowNear, vUv ).rgb;
		shade = mix( shade, 1.0, smoothstep( 0.02, 0.3, max( near.r, max( near.g, near.b ) ) ) );
		g = ( near * ${GLOW_NEAR} + texture2D( tGlowFar, vUv ).rgb * ${GLOW_FAR} ) * uGlow;
		// (on a figure that gives the light, less of it: the light is seen round the figure, as an aura off it, and the
		// figure keeps its colours and its carving instead of washing out)
		g *= 1.0 - 0.6 * clamp( ( 1.0 - sc4.a ) / ${BODY_GLOW.toFixed(2)}, 0.0, 1.0 );
	}
	vec3 c = mix( sc, vec3( 1.0 ), uOnly ) * shade;
	c = 1.0 - ( 1.0 - c ) * ( 1.0 - min( g, vec3( 1.0 ) ) ); // (the glow laid on as light is: brightening toward white, never past it)
	gl_FragColor = vec4( c, 1.0 );
}`;

/** The glow's start: the picture's brightest, by its brightest channel (a red lantern is bright, though red is dark to the eye). */
const BRIGHT = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 uTexel;
uniform float uFrom;
varying vec2 vUv;
void main() {
	vec3 c = ( texture2D( tScene, vUv + uTexel * vec2( -1.0, -1.0 ) ).rgb + texture2D( tScene, vUv + uTexel * vec2( 1.0, -1.0 ) ).rgb
		+ texture2D( tScene, vUv + uTexel * vec2( -1.0, 1.0 ) ).rgb + texture2D( tScene, vUv + uTexel * vec2( 1.0, 1.0 ) ).rgb ) * 0.25;
	// (only what's at or near the top of the scale: lamps, lanterns, flames; a white wall in lamplight stops short of it)
	// (and whatever marks itself as giving light, by an alpha under 1: a deity's body, statueLight.ts; all else writes 1)
	float mark = 1.0 - ( texture2D( tScene, vUv + uTexel * vec2( -1.0, -1.0 ) ).a + texture2D( tScene, vUv + uTexel * vec2( 1.0, -1.0 ) ).a
		+ texture2D( tScene, vUv + uTexel * vec2( -1.0, 1.0 ) ).a + texture2D( tScene, vUv + uTexel * vec2( 1.0, 1.0 ) ).a ) * 0.25;
	float top = max( c.r, max( c.g, c.b ) );
	vec3 body = mix( c, vec3( 1.0, 0.84, 0.56 ) * top, 0.4 ) * clamp( mark, 0.0, 1.0 ); // (its light a little golden, whatever the figure's colours)
	gl_FragColor = vec4( max( c * smoothstep( uFrom, uFrom + 0.06, top ), body ), 1.0 );
}`;

/** The glow spread, one way at a time. */
const SPREAD = /* glsl */ `
uniform sampler2D tIn;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
	vec3 sum = vec3( 0.0 );
	float weight = 0.0;
	for ( int i = -4; i <= 4; i ++ ) {
		float w = exp( - float( i * i ) / 8.0 );
		sum += texture2D( tIn, vUv + float( i ) * uStep ).rgb * w;
		weight += w;
	}
	gl_FragColor = vec4( sum / weight, 1.0 );
}`;

export class AmbientShade {
  /** On: draw through it. Off: straight to the screen, as before (and its pictures are let go). */
  enabled = false;
  /** A phone's: the scene's picture smoothed less (two samples a dot, not four: half the memory) and the shade always worked out at half size. */
  lite = false;
  /**
   * The glow round what's brightest, 0 to 1 (the game sets it to how dark it is: lamps and lanterns bleed soft light
   * into the dark round them; by day nothing does, and its passes aren't run). On wherever the shade is.
   */
  glow = 0;
  private scene: THREE.WebGLRenderTarget | null = null;
  /**
   * The screen made without smoothing of its own (a computer that began on High: game.ts). With the shade on, its
   * picture is smoothed already and laid on the screen in one flat pass: the screen's own smoothing, four samples a dot
   * written and averaged every frame, did nothing there but take ~66 MB of graphics memory and much of the chip's
   * traffic (on a 1080p screen). Where edges are drawn to the screen (the shade off; the cultivation's void over the
   * world), they're drawn into `stand`, a smoothed picture its size, copied onto it after (present): the same edges.
   */
  plainScreen = false;
  private stand: THREE.WebGLRenderTarget | null = null;
  private standAt = 0;
  private pending: THREE.WebGLRenderTarget | null = null;
  private half: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  private quarter: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  private eighth: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  private bright = this.pass(BRIGHT, { tScene: { value: null }, uTexel: { value: new THREE.Vector2() }, uFrom: { value: 0.935 } });
  private spread = [0, 1, 2, 3].map(() => this.pass(SPREAD, { tIn: { value: null }, uStep: { value: new THREE.Vector2() } }));
  private size = new THREE.Vector2();
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private stage = new THREE.Scene();
  private eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private depthUniforms = { tDepth: { value: null as THREE.Texture | null }, uNear: { value: 0.1 }, uFar: { value: 1000 }, uProj: { value: new THREE.Vector2(1, 1) }, uSize: { value: new THREE.Vector2(1, 1) }, uRefH: { value: 1 } };
  private shade = this.pass(SHADE, { ...this.depthUniforms, uTexel: { value: new THREE.Vector2() }, uRadius: { value: RADIUS } });
  private across = this.pass(SMOOTH, { ...this.depthUniforms, tShade: { value: null }, uStep: { value: new THREE.Vector2() } });
  private down = this.pass(SMOOTH, { ...this.depthUniforms, tShade: { value: null }, uStep: { value: new THREE.Vector2() } });
  private onto = this.pass(ONTO, { ...this.depthUniforms, tScene: { value: null }, tShade: { value: null }, uHalf: { value: new THREE.Vector2() }, uStrength: { value: STRENGTH }, uOnly: { value: 0 }, tGlowNear: { value: null }, tGlowFar: { value: null }, uGlow: { value: 0 } });
  /**
   * Water's surface, in the depth only (world/water.ts: the rivers' water is see-through and leaves the depth alone):
   * without it the shade was worked out on the river bed under it, and the banks' foot showed through the water as
   * dark smudges either side of every river.
   */
  private surfaces = new THREE.Scene();
  private surfaceOf = new Map<THREE.Mesh, THREE.Mesh>();
  private depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
  /** A local run's look at the shade alone, on white. */
  set only(on: boolean) { this.onto.uniforms.uOnly.value = on ? 1 : 0; }

  constructor(private renderer: THREE.WebGLRenderer) {
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  /** See-through surfaces whose depth the shade should go by, not what's seen through them (the rivers' water). */
  addSurfaces(meshes: THREE.Mesh[]) {
    for (const m of meshes) {
      if (this.surfaceOf.has(m)) continue;
      const proxy = new THREE.Mesh(m.geometry, this.depthOnly);
      proxy.matrixAutoUpdate = false;
      proxy.frustumCulled = m.frustumCulled;
      this.surfaceOf.set(m, proxy);
      this.surfaces.add(proxy);
    }
  }

  private pass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
    return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
  }

  private release() {
    this.scene?.depthTexture?.dispose();
    this.scene?.dispose();
    for (const t of [...(this.half ?? []), ...(this.quarter ?? []), ...(this.eighth ?? [])]) t.dispose();
    this.scene = this.half = this.quarter = this.eighth = null;
  }

  /** The pictures, at the screen's size now (it changes: the window, and the sharpness the game settles on). */
  private fit() {
    const { renderer, size } = this, w = renderer.domElement.width, h = renderer.domElement.height;
    if (this.scene && size.x === w && size.y === h) return;
    this.release();
    size.set(w, h);
    // The scene's own picture, drawn exactly as the screen is: the tone and the screen's colours put in by each
    // material as it's drawn (three does that only for the screen, and for a headset's picture: so it's marked as
    // one), so what's see-through blends as it always has. Smoothed edges, as the screen's were.
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.scene = new THREE.WebGLRenderTarget(w, h, { samples: Math.min(this.lite ? 2 : 4, renderer.capabilities.maxSamples), depthTexture: depth, generateMipmaps: false });
    (this.scene as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    this.scene.texture.colorSpace = THREE.SRGBColorSpace;
    // (and kept as plain bytes: left to itself three stores a screen-coloured picture in a format the graphics chip
    // converts again on writing, and gives its smoothed copy another, which can't be copied into the first)
    this.scene.texture.internalFormat = 'RGBA8';
    // At the screen's own size while that's a million dots or so (worked out at half, a dot's shade came from whichever
    // of four dots it fell on, and along outlines that changed with every small move of the view). Past that, at half:
    // on a large window or a sharp screen the full size was the dearest thing in the frame, and its dots are small
    // enough there that the halving hardly shows.
    const k = this.lite || w * h > 1.1e6 ? 0.5 : 1;
    const hw = Math.ceil(w * k), hh = Math.ceil(h * k), opts = { depthBuffer: false, generateMipmaps: false, format: THREE.RedFormat } as const;
    this.half = [new THREE.WebGLRenderTarget(hw, hh, opts), new THREE.WebGLRenderTarget(hw, hh, opts)];
    const qw = Math.ceil(w / 4), qh = Math.ceil(h / 4), ew = Math.ceil(w / 8), eh = Math.ceil(h / 8), colour = { depthBuffer: false, generateMipmaps: false } as const;
    this.quarter = [new THREE.WebGLRenderTarget(qw, qh, colour), new THREE.WebGLRenderTarget(qw, qh, colour)];
    this.eighth = [new THREE.WebGLRenderTarget(ew, eh, colour), new THREE.WebGLRenderTarget(ew, eh, colour)];
    this.bright.uniforms.uTexel.value.set(1 / w, 1 / h);
    // (across and down at a quarter, then across and down at an eighth, each step a texel and a half: a wide, soft spread)
    this.spread[0].uniforms.uStep.value.set(1.5 / qw, 0);
    this.spread[1].uniforms.uStep.value.set(0, 1.5 / qh);
    this.spread[2].uniforms.uStep.value.set(1.5 / ew, 0);
    this.spread[3].uniforms.uStep.value.set(0, 1.5 / eh);
    this.onto.uniforms.tGlowNear.value = this.quarter[0].texture;
    this.onto.uniforms.tGlowFar.value = this.eighth[1].texture;
    this.shade.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.depthUniforms.uSize.value.set(w, h);
    // the height it's drawn at, sharpest (game.ts: up to 2 dots a CSS pixel): what the shade's reach is counted in, so it
    // looks the same at every step the game takes down and back up
    this.depthUniforms.uRefH.value = (renderer.domElement.clientHeight || h) * Math.min(devicePixelRatio || 1, 2);
    this.across.uniforms.uStep.value.set(1 / hw, 0);
    this.down.uniforms.uStep.value.set(0, 1 / hh);
    this.onto.uniforms.uHalf.value.set(hw, hh);
  }

  private draw(material: THREE.ShaderMaterial, into: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.renderer.setRenderTarget(into);
    this.renderer.render(this.stage, this.eye);
  }

  private standIn() {
    const { renderer } = this, w = renderer.domElement.width, h = renderer.domElement.height;
    if (!this.stand || this.stand.width !== w || this.stand.height !== h) {
      this.stand?.dispose();
      this.stand = new THREE.WebGLRenderTarget(w, h, { samples: Math.min(4, renderer.capabilities.maxSamples), generateMipmaps: false });
      (this.stand as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true; // (drawn as the screen is: see fit)
      this.stand.texture.colorSpace = THREE.SRGBColorSpace;
      this.stand.texture.internalFormat = 'RGBA8';
    }
    this.standAt = performance.now();
    return this.stand;
  }

  /**
   * Where this frame is drawn: the screen (null), or the smoothed stand-in for it when the screen has no smoothing and
   * edges will be drawn on it (`overlay`: more to be drawn over the scene after). present() puts it on the screen.
   */
  target(overlay: boolean) {
    return (this.pending = this.plainScreen && (overlay || !this.enabled) ? this.standIn() : null);
  }

  /** The frame onto the screen, if it was drawn into the stand-in (three has made its smoothed copy already). */
  present() {
    const out = this.pending, { renderer } = this;
    this.pending = null;
    if (!out) {
      if (this.stand && performance.now() - this.standAt > 5000) (this.stand.dispose(), (this.stand = null)); // (unused a while: let go)
      return;
    }
    const gl = renderer.getContext() as WebGL2RenderingContext, fb = (renderer.properties.get(out) as { __webglFramebuffer?: WebGLFramebuffer }).__webglFramebuffer;
    renderer.setRenderTarget(null);
    if (!fb) return;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, out.width, out.height, 0, 0, out.width, out.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); // (as three's state has it)
  }

  /** Draw the scene to the screen (or its stand-in: see target), with its shade (or plainly, when it's off). */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, overlay = false) {
    const { renderer } = this, out = this.target(overlay);
    if (!this.enabled) {
      if (this.scene) this.release();
      GLOW_MARK.value = 0;
      renderer.setRenderTarget(out);
      return renderer.render(scene, camera);
    }
    this.fit();
    const target = this.scene!, [a, b] = this.half!;
    renderer.setRenderTarget(target);
    GLOW_MARK.value = BODY_GLOW;
    renderer.render(scene, camera);
    GLOW_MARK.value = 0;
    const info = renderer.info.render, calls = info.calls, triangles = info.triangles; // (the scene's count, kept: the passes below aren't it)
    if (this.surfaceOf.size) {
      for (const [m, proxy] of this.surfaceOf) {
        proxy.visible = m.visible && m.layers.test(camera.layers) && !!m.parent;
        if (proxy.visible) (proxy.matrix.copy(m.matrixWorld), proxy.matrixWorld.copy(m.matrixWorld));
      }
      const clear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(this.surfaces, camera);
      renderer.autoClear = clear;
    }
    const d = this.depthUniforms;
    d.tDepth.value = target.depthTexture;
    d.uNear.value = camera.near;
    d.uFar.value = camera.far;
    d.uProj.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
    this.draw(this.shade, a);
    this.across.uniforms.tShade.value = a.texture;
    this.draw(this.across, b);
    this.down.uniforms.tShade.value = b.texture;
    this.draw(this.down, a);
    const glow = Math.min(1, Math.max(0, this.glow));
    this.onto.uniforms.uGlow.value = glow > 0.01 ? glow : 0;
    if (glow > 0.01) {
      const [q0, q1] = this.quarter!, [e0, e1] = this.eighth!;
      this.bright.uniforms.tScene.value = target.texture;
      this.draw(this.bright, q0);
      this.spread[0].uniforms.tIn.value = q0.texture;
      this.draw(this.spread[0], q1);
      this.spread[1].uniforms.tIn.value = q1.texture;
      this.draw(this.spread[1], q0); // (the near glow)
      this.spread[2].uniforms.tIn.value = q0.texture;
      this.draw(this.spread[2], e0);
      this.spread[3].uniforms.tIn.value = e0.texture;
      this.draw(this.spread[3], e1); // (the far glow)
    }
    this.onto.uniforms.tScene.value = target.texture;
    this.onto.uniforms.tShade.value = a.texture;
    this.draw(this.onto, out);
    info.calls = calls;
    info.triangles = triangles;
  }
}
