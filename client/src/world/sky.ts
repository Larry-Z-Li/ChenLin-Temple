import { BASIN } from '../config/layout';
import * as THREE from 'three';
import { buildSkyChart, twinkleStars } from './skyChart';
import { buildSkyClouds } from './skyClouds';
import { buildMilkyWay } from './milkyWay';
import { DEFAULT_TEMPLE_TZ } from '../../../shared/protocol';
import { settings } from '../config/settings';
import { lerp, mulberry32, smoothstep } from '../core/math';
import { glowTexture } from '../core/textures';
import { firstTexture } from '../core/loadQueue';
import { assetUrl } from '../content/manifest';
import { nightGlow } from './nightGlow';

/** Shared lighting state read by other systems (lantern glow, birdsong vs crickets). */
export const lighting = { daylight: 1, night: 0 };

let templeTz = DEFAULT_TEMPLE_TZ;
/** Use the server's time zone so everyone shares the temple's day (and offerings reset at its midnight). */
export function setTempleTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    templeTz = tz;
  } catch {
    /* keep default */
  }
}

/** The temple's date, 'YYYY-MM-DD' (its days run midnight to midnight in its time zone, as the server counts them). */
export function templeDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: templeTz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

let debugHours: number | null = null;
let refresh = true;
/** Development: force a time of day (null = follow the clock). */
export const setDebugHours = (h: number | null) => {
  debugHours = h;
  refresh = true;
};
/** Re-read the clock / setting on the next frame (e.g. after toggling "Always day"). */
export const refreshSky = () => (refresh = true);

/** Hours (0–24, fractional) at the temple right now. */
export function templeHours(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: templeTz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get('hour') + get('minute') / 60;
}

const ALWAYS_DAY_HOURS = 14.5;
/** "Always night": late evening, the stars and the 28 mansions out, the lamps lit. */
const ALWAYS_NIGHT_HOURS = 22; // a gentle afternoon

/** Sun path: rises in the east (+X), crosses the southern sky (+Z), sets in the west. */
function sunDirection(h: number, out: THREE.Vector3) {
  const th = ((h - 6) / 12) * Math.PI; // 0 at 06:00, π at 18:00
  return out.set(Math.cos(th), Math.sin(th) * 0.85, 0.35 + Math.sin(th) * 0.45).normalize();
}

const C = (hex: number) => new THREE.Color(hex);

/** The sun's face: a round white disc, its edge soft over a pixel or two. (It had a rim a hair darker, as the sun's limb
 * is, and a warm face: in the white of its glare it read as a darker disc ringed in a lighter one, "like a nipple".) */
function sunFace() {
  const N = 128, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!, r = N * 0.47;
  const gr = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, r);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.92, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(N / 2, N / 2, r, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/**
 * The moon's phase today, 0…1: 0 new, ¼ first quarter, ½ full, ¾ last quarter. Counted from a known new moon
 * (6 Jan 2000, 18:14 UTC) by the mean month between new moons (29.53 days): within a day of the real one, the same for everyone.
 */
const SYNODIC_DAYS = 29.530588853, NEW_MOON_2000 = Date.UTC(2000, 0, 6, 18, 14);
export const moonPhase = (t = Date.now()) => ((((t - NEW_MOON_2000) / 86_400_000 / SYNODIC_DAYS) % 1) + 1) % 1;
/** How wide the moon is drawn (degrees: a little larger than the sun, so its face shows). */
const MOON_DEG = 3;
/** How wide the sun is drawn (degrees across: the true sun is half a degree, too small to see as a disc here), and how far off. */
const SUN_DEG = 2.4, SUN_AT = 1300;
const PALETTE = {
  day: { top: C(0x5d97d3), horizon: C(0xd7e6ee) },
  dusk: { top: C(0x4a5a8c), horizon: C(0xf0a070) },
  night: { top: C(0x02050d), horizon: C(0x08111f) }, // a dark-site sky: near-black blue, no glow
};

/**
 * The wide shadow: the sun's (or the moon's) shadows past the sharp near ones. The near shadow map covers a box 150 m
 * across slid ahead of you; past it nothing cast a shadow, so halls, trees and the stupa a little way off stood
 * shadowless on the grass, and shadows popped in as you came near. A second light (`wide` in buildSky), giving no light
 * of its own, keeps a coarser shadow map of a box 520 m across, drawn again only when you've gone a long way or the
 * sun has moved a degree; the sun's light takes its shadow from that map wherever the near one doesn't reach, fading
 * from one to the other near the near box's edge. High graphics only, as all the sun's shadows.
 *
 * Patched into three's lighting code (its text for the directional lights' shadows; if that ever changes, the patch
 * simply doesn't apply and things are as before): the first shadowed directional light, the sun, looks to the second.
 */
const WIDE_FROM = `		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif`;
const WIDE_TO = `		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		#if ( UNROLLED_LOOP_INDEX == 0 ) && ( NUM_DIR_LIGHT_SHADOWS > 1 )
		if ( directLight.visible && receiveShadow ) {
			vec3 wsNear = vDirectionalShadowCoord[ i ].xyz / vDirectionalShadowCoord[ i ].w;
			float wsIn = smoothstep( 0.0, 0.07, min( min( wsNear.x, 1.0 - wsNear.x ), min( wsNear.y, 1.0 - wsNear.y ) ) ) * step( wsNear.z, 1.0 );
			float wsShadow = wsIn > 0.0 ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
			if ( wsIn < 1.0 ) wsShadow = mix( getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] ), wsShadow, wsIn );
			directLight.color *= wsShadow;
		}
		#elif ( UNROLLED_LOOP_INDEX == 1 ) && ( NUM_DIR_LIGHT_SHADOWS > 1 )
		directLight.color = vec3( 0.0 ); // (the wide shadow's own light: none)
		#else
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		#endif`;
if (THREE.ShaderChunk.lights_fragment_begin.includes(WIDE_FROM)) THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(WIDE_FROM, WIDE_TO);

export function buildSky(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: PALETTE.day.top.clone() },
      horizon: { value: PALETTE.day.horizon.clone() },
      glowDir: { value: new THREE.Vector3(0, 1, 0) },
      glowColor: { value: new THREE.Color(1, 0.92, 0.75) },
      glowStrength: { value: 1 },
      glowTight: { value: 600 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w; // keep at far plane
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 horizon; uniform vec3 glowDir; uniform vec3 glowColor; uniform float glowStrength; uniform float glowTight;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizon, top, pow(h, 0.55));
        float s = max(dot(d, glowDir), 0.0);
        col += glowColor * glowStrength * (pow(s, glowTight) * 2.0 + pow(s, 12.0) * 0.18);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  // The far sky (the dome, the stars, the Milky Way, the mansions, the moon): kept centred on the camera (see `center`),
  // as if infinitely far, so the stars don't slide overhead as you walk about (fixed round the valley's middle, they
  // shifted ~10° from one side of the grounds to the other, like a planetarium's ceiling). The clouds stay where they are.
  const far = new THREE.Group();
  far.name = 'far-sky';
  scene.add(far);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), skyMat);
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  far.add(dome);

  // Image-based lighting from the daytime sky (dimmed at night).
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat.clone()));
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();

  const fog = new THREE.FogExp2(PALETTE.day.horizon.getHex(), 0.0019);
  scene.fog = fog;

  // Stars (upper sky) and the moon.
  const rng = mulberry32(7);
  const starPos: number[] = [], starCol: number[] = [], starSize: number[] = [];
  while (starPos.length < 1800 * 3) {
    const v = new THREE.Vector3(rng() * 2 - 1, rng(), rng() * 2 - 1);
    if (v.lengthSq() > 1 || v.y < 0.06) continue;
    v.normalize().multiplyScalar(1400);
    starPos.push(v.x, v.y, v.z);
    // mostly faint and small, a few brighter; a little blue or warm
    const k = rng() ** 2.5, b = 0.3 + k * 0.7, warm = rng() - 0.5;
    starCol.push(b * (1 + warm * 0.12), b, b * (1 - warm * 0.15));
    starSize.push(1.8 + k * 2.4);
  }
  const stars = twinkleStars(starPos, starCol, starSize.map((v) => v * 2), 0.34, 0.6); // twinkling, with now and then a glint (gentler than it first was: it was busy)
  far.add(stars.pts);
  let starTime = 0;
  const milky = buildMilkyWay(far); // a dark-sky night: the Milky Way and a dense field of faint stars
  const chart = buildSkyChart(far); // the 28 mansions and the Four Symbols, by night
  const clouds = buildSkyClouds(scene); // and by day, drifting clouds
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xeef2ff, transparent: true, opacity: 0, depthWrite: false, fog: false }));
  moon.scale.setScalar(90);
  far.add(moon);
  // The moon's face (assets/sky/moon.png), lit as a ball from the sun's side by its phase (moonPhase): a crescent, a half,
  // full; the waxing moon lit on its right, the waning on its left. Its dark part just shows against the night (earthshine)
  // and not at all by day; by day it's pale. It keeps the sun's path, later each day by the phase: the full moon rises as
  // the sun sets, the new one goes with the sun (and isn't seen). Drawn on every device and graphics level.
  const moonMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: firstTexture(assetUrl('sky', 'moon.png')) }, phase: { value: 0.5 }, opacity: { value: 0 }, dark: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform float phase; uniform float opacity; uniform float dark; varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        vec4 t = texture2D(map, vUv);
        float a = phase * 6.2831853;
        float lit = smoothstep(-0.03, 0.03, dot(vec3(p, sqrt(1.0 - r2)), vec3(sin(a), 0.0, -cos(a)))); // (the sun's side of the ball)
        gl_FragColor = vec4(t.rgb * mix(0.09, 1.0, lit), t.a * opacity * mix(dark, 1.0, lit));
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, fog: false,
  });
  const moonDisc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), moonMat);
  moonDisc.scale.setScalar(2 * 1300 * Math.tan(((MOON_DEG / 2) * Math.PI) / 180));
  moonDisc.renderOrder = -0.5; // (behind the clouds, as the sun)
  moonDisc.frustumCulled = false;
  moonDisc.name = 'moon-disc';
  far.add(moonDisc);
  let phase = moonPhase(), phaseAt = 0;
  const farAt = new THREE.Vector3();
  // The sun itself, where its light comes from (sunDirection: the same path every day, by the temple's clock): a white
  // disc high up, yellower and then red-orange as it nears the ridges, with a warm glow round it; behind the clouds
  // (nearer) and the mountains, so it rises and sets behind the ridges. Drawn on every device and graphics level.
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe2a8, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  // (added to what's behind it, as its glow is: always the brightest thing there, white in the white of its glare at day,
  // a gold-orange core in the orange at sunset; drawn over the sky, it could be darker than the glare round it)
  const sunDisc = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunFace(), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  sunDisc.scale.setScalar(2 * SUN_AT * Math.tan(((SUN_DEG / 2) * Math.PI) / 180) / 0.94); // (the face fills 94% of its picture)
  sunGlow.scale.setScalar(sunDisc.scale.x * 7);
  sunGlow.renderOrder = sunDisc.renderOrder = -0.5; // (after the dome, before anything else see-through: the clouds go over it)
  sunDisc.name = 'sun-disc';
  far.add(sunGlow, sunDisc);
  const sunLow = new THREE.Color(0xff7a3c), sunMid = new THREE.Color(0xffd08a), sunHigh = new THREE.Color(0xfff8ec);

  const hemi = new THREE.HemisphereLight(0xdcecff, 0x55703a, 1.1);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff0d8, 2.8);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(2048);
  const s = 75; // the shadow box is 150 m across, slid ahead of the camera (see follow)
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 400 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  // The wide shadow's light (see WIDE_TO above): no light of its own, a coarse shadow map 520 m across round you, drawn
  // again only when it must be (see follow). Added after the sun: the lighting code takes the first as the sun's own.
  const wide = new THREE.DirectionalLight(0xffffff, 0);
  wide.castShadow = true;
  wide.shadow.mapSize.setScalar(2048);
  const W = 260;
  Object.assign(wide.shadow.camera, { left: -W, right: W, top: W, bottom: -W, near: 1, far: 1100 });
  wide.shadow.bias = -0.0008;
  wide.shadow.normalBias = 0.25; // (a texel is a quarter of a metre: lifted that much off a surface, it doesn't shade itself)
  wide.shadow.autoUpdate = false;
  wide.shadow.needsUpdate = true;
  scene.add(wide, wide.target);
  const wideAt = new THREE.Vector3(), wideDir = new THREE.Vector3(), valley = new THREE.Vector3(BASIN.x, 0, BASIN.z);
  let wideSet = false;

  const sunDir = new THREE.Vector3(), moonDir = new THREE.Vector3(), lightDir = new THREE.Vector3(0, 1, 0);
  /**
   * Where the shadows are cast from: the light's direction, but moved on only once the sun (or moon) has gone a
   * quarter of a degree, about once a minute. Followed every second, as the clock is read, every shadow's edge was
   * drawn afresh on slightly different texels of the shadow map each second: shadow edges crawled and shimmered all the
   * time, standing still or walking. The light itself is the same, so nothing else changes.
   */
  const castDir = new THREE.Vector3(0, 1, 0);
  let castSet = false;
  const top = new THREE.Color(), horizon = new THREE.Color(), tmp = new THREE.Color();
  let hours = ALWAYS_DAY_HOURS, clockAcc = 99;

  /** `settled`: in the temple, the flight in over (the phone's Milky Way is fetched then, at night: world/milkyWay.ts). */
  function update(dt: number, settled = false) {
    clockAcc += dt;
    if (clockAcc > 1 || refresh) {
      clockAcc = 0;
      refresh = false;
      hours = debugHours ?? (settings.timeOfDay === 'day' ? ALWAYS_DAY_HOURS : settings.timeOfDay === 'night' ? ALWAYS_NIGHT_HOURS : templeHours());
    }
    sunDirection(hours, sunDir);
    if (performance.now() - phaseAt > 600_000) (phase = moonPhase()), (phaseAt = performance.now()); // (it changes by the day: read every ten minutes)
    sunDirection(hours - phase * 24, moonDir); // (the sun's own path, the phase's share of a day behind it)

    const daylight = smoothstep(-0.1, 0.22, sunDir.y);
    const dusk = Math.exp(-(((sunDir.y - 0.02) / 0.13) ** 2));
    clouds.update(dt, daylight, dusk);
    lighting.daylight = daylight;
    lighting.night = 1 - daylight;

    top.copy(PALETTE.night.top).lerp(PALETTE.day.top, daylight).lerp(PALETTE.dusk.top, dusk * 0.6);
    horizon.copy(PALETTE.night.horizon).lerp(PALETTE.day.horizon, daylight).lerp(PALETTE.dusk.horizon, dusk * 0.8);
    skyMat.uniforms.top.value.copy(top);
    skyMat.uniforms.horizon.value.copy(horizon);
    const sunUp = smoothstep(-0.03, 0.08, sunDir.y);
    skyMat.uniforms.glowDir.value.copy(sunUp > 0.02 ? sunDir : moonDir);
    skyMat.uniforms.glowColor.value.set(sunUp > 0.02 ? 0xffebbf : 0xc8d4ff);
    // (the bright spot round the sun hardly wider than its disc: at 600, as round the moon, it was white some 3.5° out, and
    // the sun white now, all of that read as the sun, "isn't THAT big"; the wide soft glow is the 12 term, unchanged)
    skyMat.uniforms.glowTight.value = sunUp > 0.02 ? 5000 : 600;
    skyMat.uniforms.glowStrength.value = sunUp > 0.02 ? sunUp : 0.28 * lighting.night * smoothstep(-0.03, 0.02, moonDir.y) * (0.3 + 0.7 * (1 - Math.cos(phase * Math.PI * 2)) / 2); // (the moon's glow where it is, by how much is lit)
    fog.color.copy(horizon);

    hemi.color.copy(tmp.set(0x3a5488)).lerp(C(0xdcecff), daylight);
    hemi.groundColor.copy(tmp.set(0x1a2418)).lerp(C(0x55703a), daylight);
    hemi.intensity = lerp(0.55, 1.1, daylight);

    // Sunlight by day (warmer when low), moonlight by night.
    if (sunUp > 0.02) {
      lightDir.copy(sunDir);
      sun.color.set(0xffa060).lerp(C(0xfff0d8), smoothstep(0.05, 0.4, sunDir.y));
      sun.intensity = 2.8 * sunUp;
    } else {
      // Moonlight: from the moon's side of the sky, but never from lower than about a third of the way up it, and
      // brought up from nothing as the sun sinks. The moon rises opposite the setting sun: at dusk and before dawn its
      // light came along the ground, lighting none of it and casting no shadow, so for an hour and more after sunset
      // nothing in the temple had one (benches, lecterns, signs: all of them cast, by a light that reached nothing).
      // And it came on at full strength the moment the sun's went out: walls facing it jumped.
      lightDir.set(moonDir.x, Math.max(moonDir.y, 0.5), moonDir.z).normalize();
      sun.color.set(0x9fb4ff);
      sun.intensity = 0.65 * lighting.night * smoothstep(0.02, 0.08, -sunDir.y);
    }
    scene.environmentIntensity = lerp(0.15, 0.55, daylight);
    starTime += dt;
    stars.update(smoothstep(0.35, 1, lighting.night), starTime);
    milky.update(smoothstep(0.35, 1, lighting.night), starTime, settled);
    chart.update(smoothstep(0.45, 1, lighting.night), starTime);
    // the moon: its glow as its lit share (none at new moon), its face over it; set below the horizon, gone
    const moonUp = smoothstep(-0.03, 0.02, moonDir.y), litShare = (1 - Math.cos(phase * Math.PI * 2)) / 2;
    (moon.material as THREE.SpriteMaterial).opacity = smoothstep(0.3, 1, lighting.night) * moonUp * litShare;
    // the sun: gone once it's wholly below the horizon (the ridges hide it sooner where they stand), red low down
    const shown = smoothstep(-0.025, 0.015, sunDir.y), high = smoothstep(0.02, 0.4, sunDir.y);
    sunDisc.visible = sunGlow.visible = shown > 0.001;
    if (sunDisc.visible) {
      sunDisc.position.copy(sunDir).multiplyScalar(SUN_AT);
      sunGlow.position.copy(sunDisc.position);
      const dm = sunDisc.material as THREE.SpriteMaterial, gm = sunGlow.material as THREE.SpriteMaterial;
      // (warm only near the horizon, white from some 9° up, as the sun looks: it was still mostly gold at 20°)
      const clear = smoothstep(-0.02, 0.16, sunDir.y);
      dm.color.copy(sunLow).lerp(sunMid, smoothstep(0, 0.5, clear)).lerp(sunHigh, smoothstep(0.4, 1, clear));
      dm.opacity = shown;
      gm.color.copy(dm.color);
      gm.opacity = shown * (0.2 + 0.3 * (1 - high)); // (a wider, warmer glow when it's low; high up, 0.2: at 0.32 its middle went white well past the disc)
    }
    moon.position.copy(moonDir).multiplyScalar(1300);
    moonDisc.visible = moonUp > 0.001;
    if (moonDisc.visible) {
      moonDisc.position.copy(moon.position);
      moonDisc.lookAt(far.getWorldPosition(farAt)); // (facing you: the far sky is centred on the camera)
      moonMat.uniforms.phase.value = phase;
      moonMat.uniforms.opacity.value = moonUp * lerp(0.4, 1, lighting.night); // (pale by day)
      moonMat.uniforms.dark.value = 0.85 * smoothstep(0.5, 1, lighting.night); // (its dark part against the night sky)
    }
    nightGlow.update(lighting.night);
  }

  /**
   * Shadow box follows the player, slid forward along `look` (the camera's direction) so it covers what's
   * on screen — from ~20 m behind you to ~130 m ahead — instead of wasting half of it behind the camera.
   */
  const boxAt = new THREE.Vector3(), lx = new THREE.Vector3(), ly = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function follow(p: THREE.Vector3, look?: THREE.Vector3, overValley = false) {
    if (!castSet || castDir.dot(lightDir) < 0.99999) { // (0.26°: see castDir)
      castSet = true;
      castDir.copy(lightDir);
    }
    let fx = 0, fz = 0;
    if (look) {
      const l = Math.hypot(look.x, look.z) || 1;
      [fx, fz] = [(look.x / l) * s * 0.75, (look.z / l) * s * 0.75];
    }
    // at your height, not sea level: up on the ridge the stupas beside you were above the box
    const c = boxAt.set(p.x + fx, p.y, p.z + fz);
    // Moved only by whole shadow-map texels as the sun sees it: moved by a fraction of one, every shadow's edge is drawn
    // afresh on other texels, and the shadows crawl and jump as you walk (they did, every 2 m). The sun's own frame:
    // looking down `castDir` (as the shadow camera does), x across, y up.
    lx.crossVectors(UP, castDir);
    if (lx.lengthSq() < 1e-8) lx.set(1, 0, 0);
    lx.normalize();
    ly.crossVectors(castDir, lx);
    // And moved on only in steps of about 2 m (a whole number of texels), along the sun's line 8 m: on a computer the
    // still things' shadows are kept and drawn again only when the box moves (core/shadowCache.ts); sliding a texel at
    // a time it moved every frame you walked. The box reaches 20 m behind you and 130 ahead, and its edge fades over
    // 10 m into the wide shadow: a step of 2 m there doesn't show.
    const texel = (2 * s) / sun.shadow.mapSize.x, step = Math.max(1, Math.round(2 / texel)) * texel, snap = (v: number, k: number) => Math.round(v / k) * k;
    const u = snap(c.dot(lx), step), v = snap(c.dot(ly), step), d = snap(c.dot(castDir), 8);
    sun.target.position.copy(lx).multiplyScalar(u).addScaledVector(ly, v).addScaledVector(castDir, d);
    sun.position.copy(sun.target.position).addScaledVector(castDir, 200);
    // The wide shadow: over the whole valley (its 520 m takes in all of the valley floor) while you're in it, and
    // (`overValley`) while you look down on it from the ridge and fly in: the temple below then has its shadows from
    // the first frame, where it used to be bare till you came within 260 m and they all came on at once. Out on the
    // slopes, round you. Drawn again when its middle has moved 50 m, or the sun (or moon) a degree.
    const w = overValley || Math.hypot(p.x - BASIN.x, p.z - BASIN.z) < 215 ? valley : p;
    if (!wideSet || wideAt.distanceToSquared(w) > 50 * 50 || wideDir.dot(castDir) < 0.99985) {
      wideSet = true;
      wideAt.copy(w);
      wideDir.copy(castDir);
      wide.target.position.copy(w);
      wide.position.copy(w).addScaledVector(castDir, 550);
      wide.shadow.needsUpdate = true;
    }
  }
  /** Keep the far sky round the camera (call once the camera is placed for the frame). */
  const center = (p: THREE.Vector3) => far.position.copy(p);
  return { sun, wide, follow, update, center };
}
