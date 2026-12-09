import * as THREE from 'three';
import { firstTexture, queueLoad } from '../core/loadQueue';
import { loadCompressedPicture } from '../core/modelLoader';
import { mulberry32 } from '../core/math';
import { twinkleStars } from './skyChart';
import { assetUrl, ownServerUrl } from '../content/manifest';
import { graphicsLevel, isTouchDevice } from '../config/settings';

/**
 * A dark-sky night: the Milky Way (ESO's all-sky panorama, wrapped round the sky) and a field of faint twinkling
 * stars over the whole sky. Two draws; both sit behind the land and
 * fade in with the night.
 */
export function buildMilkyWay(scene: THREE.Object3D) {
  const rng = mulberry32(2024);

  // ---- the Milky Way: ESO's 360° panorama (ESO/S. Brunier, CC BY 4.0) wrapped round the sky ----
  // It's in galactic coordinates (the band along its middle, the core at its centre): turned so the core stands low
  // in the north, above the halls, and the band climbs the sky on a slant. Added over our dark sky; night only.
  // A computer shows the full 4096 as plain pixels (43 MB of graphics memory). A phone can't: three shrinks a plain
  // picture to its cap (core/phoneMemory.ts: 1024 across, 512 on low), and over a whole sky that's slush (512 across
  // 360°: some eight times softer than the screen). So a phone shows only a sharp copy, KTX2, kept on the chip in its
  // own compressed kind (a quarter of plain pixels' memory, not shrunk by the cap): the full 4096 on high and medium
  // (11 MB: what a computer shows), 2048 on low (3 MB, the phones shortest of memory). Asked for the first night seen,
  // out of the flight in (sharpen, below); the band fades in when it's come. The plain half-size copy only for a chip
  // that keeps no compressed pictures, or if neither server had the sharp one.
  const pano = isTouchDevice ? new THREE.Texture() : firstTexture(assetUrl('sky', 'milkyway-eso.jpg'));
  pano.colorSpace = THREE.SRGBColorSpace;
  pano.wrapS = THREE.RepeatWrapping;
  let shown = isTouchDevice ? 0 : 1, arrived = !isTouchDevice; // (a phone's band: none till its picture has come, then faded in)
  // (looked up per pixel from the direction, not from the sphere's own UVs, so it doesn't smear where they pinch
  // at the sphere's poles, and with the seam-free trick for the wrap-around)
  const band = new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uMap: { value: pano as THREE.Texture }, uColor: { value: new THREE.Color(0, 0, 0) }, uFlip: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w; // at the sky's distance
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec3 uColor; uniform float uFlip; // (uFlip: a compressed picture's first row is its top one)
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float u = -atan(d.z, -d.x) / 6.2831853, v = 1.0 - acos(clamp(d.y, -1.0, 1.0)) / 3.14159265;
        float uA = fract(u), uB = fract(u + 0.5) - 0.5;
        vec2 uv = vec2(fwidth(uA) <= fwidth(uB) + 1e-5 ? uA : uB, mix(v, 1.0 - v, uFlip));
        vec3 c = textureGrad(uMap, uv, dFdx(uv), dFdy(uv)).rgb;
        // Round the galactic poles the panorama's stars are smeared into streaks: there, a patch of another part of
        // the sky (an ordinary starfield well off the band) laid on true to size, faded in at its edge.
        float rho = acos(clamp(abs(d.y), 0.0, 1.0));
        vec2 off = d.xz / max(length(d.xz), 1e-5) * rho;
        float lat = 0.785 + off.y;
        vec2 puv = vec2((d.y > 0.0 ? 0.0556 : 0.222) + off.x / cos(lat) / 6.2831853, 0.5 + lat / 3.14159265);
        puv.y = mix(puv.y, 1.0 - puv.y, uFlip);
        vec3 capC = textureGrad(uMap, puv, dFdx(puv), dFdy(puv)).rgb;
        c = mix(c, capC, smoothstep(0.86, 0.93, abs(d.y))) * uColor;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1450, 64, 32), band);
  const core = new THREE.Vector3(0, Math.sin(0.42), -Math.cos(0.42));
  dome.quaternion
    .setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2) // core to the north, band along the horizon
    .premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.42)) // core up ~24°
    .premultiply(new THREE.Quaternion().setFromAxisAngle(core, 1.0)); // the band rolled to climb on a slant
  dome.frustumCulled = false;
  dome.renderOrder = -0.9;
  scene.add(dome);
  const bandFull = new THREE.Color(0.75, 0.75, 0.75); // its brightness at full night

  // (a phone's picture: asked for once, the first night seen, and not before the flight in has landed, where a phone's
  // memory is tightest; it waited 20 s from the page's start as well, and came well after you'd landed: asked, sooner)
  let sharpAsked = !isTouchDevice;
  const sharpen = () => {
    sharpAsked = true;
    const url = assetUrl('sky', graphicsLevel() === 'low' ? 'milkyway-eso.2k.ktx2' : 'milkyway-eso.ktx2'), own = ownServerUrl(url);
    queueLoad(async () => { // (a big download: in its turn)
      // (null: a chip that keeps no compressed pictures; from the CDN and it failed: from our own server)
      const t = await (loadCompressedPicture(url)?.catch(() => (own ? loadCompressedPicture(own) : null)) ?? null)?.catch(() => null);
      if (t) {
        t.wrapS = THREE.RepeatWrapping;
        t.needsUpdate = true;
        band.uniforms.uMap.value = t;
        band.uniforms.uFlip.value = 1;
      } else { // (the plain half-size copy after all: soft, but a sky)
        const soft = firstTexture(assetUrl('sky', 'milkyway-eso.2k.jpg'));
        soft.colorSpace = THREE.SRGBColorSpace;
        soft.wrapS = THREE.RepeatWrapping;
        band.uniforms.uMap.value = soft;
      }
      arrived = true;
    });
  };

  const dir = new THREE.Vector3();

  // ---- a field of faint stars over the whole sky ----
  const pos: number[] = [], col: number[] = [], size: number[] = [];
  for (let i = 0; i < 9000; i++) {
    dir.set(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize();
    if (dir.y < 0.02) continue;
    pos.push(dir.x * 1420, dir.y * 1420, dir.z * 1420);
    const k = rng() ** 3, b = 0.16 + k * 0.6, t = rng();
    const [r, g, bl] = t < 0.45 ? [0.65, 0.8, 1.25] : t < 0.75 ? [1, 0.98, 0.9] : t < 0.92 ? [1.2, 0.95, 0.6] : [1.25, 0.55, 0.42];
    col.push(b * r * 1.15, b * g * 1.15, b * bl * 1.15);
    size.push((1.1 + k * 1.7) * 2);
  }
  // …and more along the Milky Way's band, thickest toward its core (placed in the panorama's frame, then turned with it)
  const local = new THREE.Vector3();
  for (let i = 0, n = 0; n < 6400 && i < 80000; i++) {
    const l = (rng() - 0.5) * Math.PI * 2, b = (rng() + rng() + rng() - 1.5) * 0.2 * (1 + 0.8 * Math.exp(-l * l / 0.5));
    if (rng() > 0.3 + 0.7 * Math.exp(-l * l / 0.8)) continue;
    const th = -Math.PI + l;
    dir.copy(local.set(-Math.cos(b) * Math.cos(th), Math.sin(b), Math.cos(b) * Math.sin(th))).applyQuaternion(dome.quaternion);
    if (dir.y < 0.02) continue;
    n++;
    pos.push(dir.x * 1420, dir.y * 1420, dir.z * 1420);
    const k = rng() ** 3.5, br = 0.14 + k * 0.6, t = rng();
    const [r, g, bl] = t < 0.35 ? [0.7, 0.82, 1.2] : t < 0.8 ? [1, 0.97, 0.88] : [1.2, 0.92, 0.62];
    col.push(br * r * 1.15, br * g * 1.15, br * bl * 1.15);
    size.push((1 + k * 1.6) * 2);
  }
  const field = twinkleStars(pos, col, size, 0.29, 0.34);
  field.pts.renderOrder = -0.8;
  scene.add(field.pts);

  return {
    update(night: number, time: number, settled: boolean) {
      if (arrived && shown < 1) shown = Math.min(1, shown + 1 / 150); // (a phone's band fades in over a few seconds once its picture is in)
      band.uniforms.uColor.value.copy(bandFull).multiplyScalar(night * shown);
      dome.visible = night * shown > 0.01;
      if (!sharpAsked && night > 0.01 && settled) sharpen();
      field.update(night, time);
    },
  };
}
