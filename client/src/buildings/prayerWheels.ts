import * as THREE from 'three';
import { WHEEL_MAX, WHEEL_PUSH, WHEEL_PUSH_COOLDOWN_MS, wheelSpeedAfter } from '../../../shared/protocol';
import { galleryWheelId } from '../../../shared/ids';
import { HALL_WHEELS, PLATFORM_H, WHEEL_ROWS } from '../config/layout';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { glowTexture } from '../core/textures';
import { applyNightLight } from '../world/lightPool';
import { t } from '../i18n';
import { box, cylinder, hipRoofGeometry, mat } from './materials';
import { surface } from './surfaces';
import { assetUrl, ownServerUrl } from '../content/manifest';
import { groundShadow } from '../world/groundShadows';

const MAX_CHARGE = 120;
const DRUM_Y = 1.2;

export interface Wheel {
  id: string;
  x: number;
  z: number;
  /** Where the drum's centre stands. */
  pos: THREE.Vector3;
  /** Its turn about the vertical axis (radians). */
  rot: number;
  /** Which instanced drum set it is in (0 small, 1 medium) and its place there. */
  set: number;
  idx: number;
  /** Revolutions per second. Each push adds WHEEL_PUSH; coasts down between pushes. */
  speed: number;
  /** Accumulated rotations (decays when slow). Drives this wheel's own glow: the longer it turns, the brighter. */
  charge: number;
  emitAcc: number;
  /** Who set it turning last ('self' for us): each full turn from now is their merit. */
  spinner: string | null;
  /** Turns made, counting up (a whole number passed = one turn for the spinner). */
  turns: number;
  /** The drum's radius and height (the small ones' by default), for its glow and the motes off it. */
  size?: number;
  /** Its slot in the glow quads. */
  glowIdx?: number;
}

/**
 * The drum: 唵嘛呢叭咪吽 (om mani padme hum, from /assets/wheel/om-mani-padme-hum.png, as on the great wheels) raised in
 * gold on deep red, twice round, between gold rims banded in red. The lettering is drawn in when the image arrives.
 */
export function drumTexture() {
  const W = 1024, H = 416, c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rim = g.createLinearGradient(0, 0, 0, H);
  rim.addColorStop(0, '#e8c76a'), rim.addColorStop(0.5, '#b8862b'), rim.addColorStop(1, '#e8c76a');
  g.fillStyle = rim;
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#8e1f16';
  g.fillRect(0, 14, W, 18), g.fillRect(0, H - 32, W, 18); // (red bands in the rims)
  const ground = g.createLinearGradient(0, 46, 0, H - 46);
  ground.addColorStop(0, '#6e1410'), ground.addColorStop(0.5, '#8a1d15'), ground.addColorStop(1, '#5e100c');
  g.fillStyle = ground;
  g.fillRect(0, 46, W, H - 92);
  g.strokeStyle = '#6b4a12';
  g.lineWidth = 4;
  g.strokeRect(-4, 46, W + 8, H - 92);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  const img = new Image();
  img.onload = () => {
    const h = (H - 92) * 0.78, w = (img.width / img.height) * h, y = (H - h) / 2;
    const tint = (color: string | CanvasGradient) => { // the letters' shape, filled with a colour, twice round
      const t = document.createElement('canvas');
      t.width = W;
      t.height = H;
      const tg = t.getContext('2d')!;
      for (const k of [0, 1]) tg.drawImage(img, k * (W / 2) + (W / 2 - w) / 2, y, w, h);
      tg.globalCompositeOperation = 'source-in';
      tg.fillStyle = color;
      tg.fillRect(0, 0, W, H);
      return t;
    };
    g.drawImage(tint('rgba(40, 8, 4, 0.85)'), 3, 4); // (the raised edge's shadow)
    const gold = g.createLinearGradient(0, y, 0, y + h);
    gold.addColorStop(0, '#fff1b0'), gold.addColorStop(0.45, '#e2b545'), gold.addColorStop(1, '#a8741c');
    g.drawImage(tint(gold), 0, 0);
    tex.needsUpdate = true;
  };
  img.crossOrigin = 'anonymous'; // (from the CDN, another site: allowed into the canvas, so the texture can use it)
  img.onerror = () => { const own = ownServerUrl(img.src); if (own && img.src !== own) img.src = own; }; // (CDN failed: our own server)
  img.src = assetUrl('wheel', 'om-mani-padme-hum.png');
  return tex;
}

/**
 * Rows of prayer wheels. Tap E beside one to push it: every tap adds speed (up to WHEEL_MAX)
 * and it coasts down on its own. Anyone can push any wheel; the server keeps speeds in sync.
 */
export class PrayerWheels {
  readonly wheels = new Map<string, Wheel>();
  private points: THREE.Points;
  private drumSets: { mesh: THREE.InstancedMesh; level: THREE.InstancedBufferAttribute }[] = [];
  private glows!: THREE.InstancedMesh;
  private glowAttr!: THREE.InstancedBufferAttribute;
  private pPos: Float32Array;
  private pCol: Float32Array;
  private pVel: Float32Array;
  /** How many motes are alive (none: the particle pass is skipped). */
  private live = 0;
  private pLife: Float32Array;
  private pMax: Float32Array;
  private pNext = 0;
  private lastPush = 0;

  /** `onPush` is called for local pushes (send to the server). */
  constructor(ctx: WorldContext, private onPush: (wheel: Wheel) => void) {
    const drumMap = drumTexture();
    const capMat = mat(THEME.goldLeaf, { metalness: 0.75, roughness: 0.35 });
    const wood = surface('darkWood', THEME.wood);
    // One drum material for all: its glow (emissive) is a per-instance 0..1 level, scaled by emissiveIntensity (0.55 at
    // full: 1.2 was too bright turning, on High and on Low alike, 2026-12-07)
    const drumMat = new THREE.MeshStandardMaterial({ map: drumMap, metalness: 0.55, roughness: 0.4, emissive: new THREE.Color(0xffc45a), emissiveIntensity: 0.55 });
    drumMat.onBeforeCompile = (sh) => {
      applyNightLight(sh); // (this replaces the lamplight patch every standard material gets: keep it)
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLevel;\nvarying float vLevel;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLevel = aLevel;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLevel;').replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vLevel;');
    };
    const small: Wheel[] = [], medium: Wheel[] = [];

    for (const row of WHEEL_ROWS) {
      const sign = row.side === 'east' ? 1 : -1; // direction from wheel to visitor
      const len = (row.count - 1) * row.spacing;
      const zMid = row.zStart + len / 2;
      const y0 = ctx.ground.heightAt(row.x, zMid) > PLATFORM_H * 0.5 ? PLATFORM_H : 0;

      // Gallery: back panel, posts, beams, roof.
      const g = new THREE.Group();
      const panel = box(0.15, 2.5, len + 1.4, wood, row.x - sign * 0.55, y0, zMid);
      g.add(panel);
      ctx.cameraBlockers.push(panel);
      for (const dz of [-1, 1]) g.add(box(0.2, 2.8, 0.2, wood, row.x + sign * 0.45, y0, zMid + dz * (len / 2 + 0.6)));
      g.add(box(1.4, 0.12, len + 1.4, wood, row.x, y0 + 0.55, zMid));
      g.add(box(1.4, 0.12, len + 1.4, wood, row.x, y0 + 1.9, zMid));
      const roof = box(2.0, 0.14, len + 2.0, mat(THEME.roof, { roughness: 0.75 }), row.x - sign * 0.1, y0 + 2.8, zMid);
      roof.rotation.z = sign * 0.18;
      g.add(roof);
      ctx.scene.add(g);
      ctx.collisions.addBox(Math.min(row.x - sign * 0.62, row.x + sign * 0.33), Math.max(row.x - sign * 0.62, row.x + sign * 0.33), row.zStart - 0.8, row.zStart + len + 0.8);

      for (let i = 0; i < row.count; i++) {
        const z = row.zStart + i * row.spacing;
        ctx.scene.add(cylinder(0.025, 0.025, 1.4, mat(0x3a2a1a), row.x, y0 + 0.55, z, 6));

        const wheel: Wheel = { id: galleryWheelId(row.id, i), x: row.x, z, pos: new THREE.Vector3(row.x, y0 + DRUM_Y, z), rot: 0, set: 0, idx: small.length, speed: 0, charge: 0, emitAcc: 0, spinner: null, turns: 0 };
        small.push(wheel);
        this.wheels.set(wheel.id, wheel);
        ctx.interactions.add({
          id: wheel.id, x: row.x + sign * 0.95, z, radius: 0.8,
          prompt: () => ({ text: t('prompt.gwMash'), mash: true }), // (the gold tap-fast button, as at the great wheels)
          onInteract: () => this.push(wheel),
        });
      }
    }

    // Two medium wheels before every hall, either side of its steps where the lanterns were: a man's height of drum, turning on a bronze
    // axle in a little pavilion (stone base, red posts, a dark hip roof with a gold finial); E to turn it, like the rest
    const stone = surface('stone', THEME.platformStone), red = mat(THEME.column, { roughness: 0.55 }), bronze = mat(0x6b5434, { metalness: 0.7, roughness: 0.4 });
    const roofMat = mat(THEME.roof, { roughness: 0.75, flatShading: true, side: THREE.DoubleSide });
    const M = 2.1, MR = 0.26 * M, MH = 0.66 * M, P = 0.82; // (drum twice the small ones'; posts at ±P)
    for (const hw of HALL_WHEELS) {
      const y0 = ctx.ground.heightAt(hw.x, hw.z), g = new THREE.Group();
      g.position.set(hw.x, y0, hw.z);
      g.add(cylinder(0.78, 0.86, 0.22, stone, 0, 0, 0, 8)); // the base
      g.add(cylinder(0.03, 0.03, 2.35, bronze, 0, 0.22, 0, 8)); // the axle
      for (const [px, pz] of [[-P, -P], [P, -P], [-P, P], [P, P]]) {
        g.add(cylinder(0.065, 0.075, 2.45, red, px, 0.2, pz, 8));
        ctx.collisions.addCircle(hw.x + px, hw.z + pz, 0.12);
      }
      for (const sd of [-1, 1]) g.add(box(2 * P + 0.24, 0.12, 0.12, wood, 0, 2.55, sd * P), box(0.12, 0.12, 2 * P + 0.24, wood, sd * P, 2.55, 0));
      const roof = new THREE.Mesh(hipRoofGeometry(2.6, 2.6, 0.85).geometry, roofMat);
      roof.position.y = 2.67;
      roof.castShadow = true;
      g.add(roof, cylinder(0.06, 0.1, 0.3, capMat, 0, 3.5, 0, 10));
      g.traverse((o) => (o.castShadow = o.receiveShadow = true));
      ctx.scene.add(g);
      groundShadow(hw.x, y0, hw.z, 2.8); // (close round its base: wider, it read as a round rug)
      ctx.collisions.addCircle(hw.x, hw.z, MR + 0.12);
      const wheel: Wheel = { id: hw.id, x: hw.x, z: hw.z, pos: new THREE.Vector3(hw.x, y0 + 0.42 + MH / 2, hw.z), rot: 0, set: 1, idx: medium.length, speed: 0, charge: 0, emitAcc: 0, spinner: null, turns: 0, size: M };
      medium.push(wheel);
      this.wheels.set(wheel.id, wheel);
      ctx.interactions.add({ id: wheel.id, x: hw.x, z: hw.z, radius: MR + 1.5, // (from any side: the drum's collider keeps you at arm's length)
         prompt: () => ({ text: t('prompt.gwMash'), mash: true }), onInteract: () => this.push(wheel) }); // (the gold tap-fast button, as at the great wheels)
    }

    // The drums: one instanced mesh per size (side + two caps = three draws each), all glows one instanced quad mesh
    const addSet = (list: Wheel[], geo: THREE.CylinderGeometry, shadow: boolean) => {
      const mesh = new THREE.InstancedMesh(geo, [drumMat, capMat, capMat], list.length);
      const level = new THREE.InstancedBufferAttribute(new Float32Array(list.length), 1);
      level.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aLevel', level);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = shadow;
      mesh.frustumCulled = false; // (spans the map)
      mesh.userData.dynamic = true; // (it turns: out of the static merge and the draw-distance culling)
      const set = { mesh, level };
      this.drumSets.push(set);
      for (const w of list) this.setDrumMatrix(w);
      ctx.scene.add(mesh);
    };
    addSet(small, new THREE.CylinderGeometry(0.26, 0.26, 0.66, 24), true); // (the galleries' drums cast a shadow too: 76 of them, 7,000 triangles)
    addSet(medium, new THREE.CylinderGeometry(MR, MR, MH, 40), true);
    const all = [...small, ...medium];
    const quad = new THREE.PlaneGeometry(1, 1);
    this.glowAttr = new THREE.InstancedBufferAttribute(new Float32Array(all.length * 2), 2); // (size, opacity)
    this.glowAttr.setUsage(THREE.DynamicDrawUsage);
    quad.setAttribute('aGlow', this.glowAttr);
    this.glows = new THREE.InstancedMesh(quad, new THREE.ShaderMaterial({
      uniforms: { map: { value: glowTexture() }, color: { value: new THREE.Color(0xffd27a) } },
      vertexShader: `attribute vec2 aGlow; varying vec2 vUv; varying float vA;
        void main() { vUv = uv; vA = aGlow.y; vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); mv.xy += position.xy * aGlow.x;
          // (drawn nearer you along the line of sight, by up to 0.9 m: the same place and size on the screen, but in front
          // of the wheel's own housing. Drawn where the wheel is, the glow was cut off square by the beam over it and
          // the posts beside it: a lit rectangle, not a glow)
          mv.xyz *= 1.0 - min( 0.4, 0.9 / max( -mv.z, 0.001 ) );
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 color; varying vec2 vUv; varying float vA;
        void main() { vec4 t = texture2D(map, vUv); gl_FragColor = vec4(color * t.rgb, t.a * vA);\n #include <tonemapping_fragment>\n #include <colorspace_fragment>\n }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }), all.length);
    this.glows.frustumCulled = false; // (lights: seen from anywhere)
    this.glows.userData.dynamic = true;
    for (const w of all) {
      this.glows.setMatrixAt(w.set * small.length + w.idx, new THREE.Matrix4().makeTranslation(w.pos.x, w.pos.y, w.pos.z));
      w.glowIdx = w.set * small.length + w.idx;
    }
    this.glows.instanceMatrix.needsUpdate = true;
    ctx.scene.add(this.glows);

    // Shared light-mote particle system
    const N = 900;
    this.pPos = new Float32Array(N * 3).fill(-9999);
    this.pCol = new Float32Array(N * 3);
    this.pVel = new Float32Array(N * 3);
    this.pLife = new Float32Array(N);
    this.pMax = new Float32Array(N).fill(1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    this.points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 0.14, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.points.frustumCulled = false;
    ctx.scene.add(this.points);
  }

  private static readonly _m = new THREE.Matrix4();
  private static readonly _q = new THREE.Quaternion();
  private static readonly _s = new THREE.Vector3();
  private static readonly _up = new THREE.Vector3(0, 1, 0);
  private setDrumMatrix(w: Wheel) {
    PrayerWheels._m.compose(w.pos, PrayerWheels._q.setFromAxisAngle(PrayerWheels._up, w.rot), PrayerWheels._s.set(1, 1, 1));
    this.drumSets[w.set].mesh.setMatrixAt(w.idx, PrayerWheels._m);
    this.drumSets[w.set].mesh.instanceMatrix.needsUpdate = true;
  }

  /** Local push: apply immediately for responsiveness, then tell the server. */
  private push(w: Wheel) {
    const now = performance.now();
    if (now - this.lastPush < WHEEL_PUSH_COOLDOWN_MS) return;
    this.lastPush = now;
    w.speed = Math.min(WHEEL_MAX, w.speed + WHEEL_PUSH);
    w.spinner = 'self';
    this.onPush(w);
  }

  /** A full turn of a wheel: one merit to whoever set it turning (their id, or 'self'). */
  onTurn: (spinner: string, turns: number) => void = () => {};

  /** Authoritative speed from the server (after anyone's push — `by` takes it over — or on join). */
  setSpeed(id: string, speed: number, isJoin = false, by?: string) {
    const w = this.wheels.get(id);
    if (!w) return;
    w.speed = speed;
    if (by !== undefined) w.spinner = by;
    if (isJoin) w.charge = Math.max(w.charge, Math.min(MAX_CHARGE, speed * 12));
  }

  update(dt: number) {
    for (const w of this.wheels.values()) {
      if (w.speed > 0) {
        w.rot -= w.speed * Math.PI * 2 * dt; // clockwise seen from above
        this.setDrumMatrix(w);
        const before = Math.floor(w.turns);
        w.turns += w.speed * dt;
        const made = Math.floor(w.turns) - before;
        if (made > 0 && w.spinner) this.onTurn(w.spinner, made);
        w.charge = Math.min(MAX_CHARGE, w.charge + w.speed * dt);
        w.speed = wheelSpeedAfter(w.speed, dt);
      }
      if (w.speed < 0.15 && w.charge > 0) w.charge = Math.max(0, w.charge * Math.exp(-dt / 5) - dt * 0.05);

      const level = 1 - Math.exp(-w.charge / 20); // 0..1, grows the longer (and faster) it turns
      const set = this.drumSets[w.set];
      if (set.level.array[w.idx] !== level) (set.level.array as Float32Array)[w.idx] = level, (set.level.needsUpdate = true);
      const gi = w.glowIdx!, on = level > 0.01; // (a resting wheel's glow isn't drawn at all: size 0)
      const gs = on ? (0.5 + level * 2.2) * (w.size ?? 1) : 0, go = on ? level * 0.38 : 0; // (the halo: about half what it was)
      if (this.glowAttr.array[gi * 2] !== gs || this.glowAttr.array[gi * 2 + 1] !== go) {
        (this.glowAttr.array as Float32Array)[gi * 2] = gs, (this.glowAttr.array as Float32Array)[gi * 2 + 1] = go;
        this.glowAttr.needsUpdate = true;
      }
      if (level > 0.01) {
        w.emitAcc += dt * (level * 6 + w.speed * level * 14);
        while (w.emitAcc >= 1) {
          w.emitAcc -= 1;
          this.emit(w, level);
        }
      }
    }
    // Particles: rise in a gentle spiral, fade out (additive → darker = more transparent). None alive: nothing to do.
    if (!this.live) return;
    const n = this.pLife.length;
    for (let i = 0; i < n; i++) {
      if (this.pLife[i] <= 0) continue;
      this.pLife[i] -= dt;
      const k = i * 3;
      if (this.pLife[i] <= 0) {
        this.pPos[k + 1] = -9999;
        this.live--;
        continue;
      }
      this.pPos[k] += this.pVel[k] * dt;
      this.pPos[k + 1] += this.pVel[k + 1] * dt;
      this.pPos[k + 2] += this.pVel[k + 2] * dt;
      const f = this.pLife[i] / this.pMax[i];
      const a = Math.min(1, f * 1.5) * Math.min(1, (1 - f) * 6);
      this.pCol[k] = 1.0 * a;
      this.pCol[k + 1] = 0.82 * a;
      this.pCol[k + 2] = 0.45 * a;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }

  private emit(w: Wheel, level: number) {
    const i = this.pNext;
    if (this.pLife[i] <= 0) this.live++;
    this.pNext = (this.pNext + 1) % this.pLife.length;
    const a = Math.random() * Math.PI * 2, k = i * 3;
    const sz = w.size ?? 1;
    this.pPos[k] = w.pos.x + Math.cos(a) * 0.28 * sz;
    this.pPos[k + 1] = w.pos.y + (Math.random() - 0.5) * 0.6 * sz;
    this.pPos[k + 2] = w.pos.z + Math.sin(a) * 0.28 * sz;
    this.pVel[k] = Math.cos(a) * 0.15 + (Math.random() - 0.5) * 0.1;
    this.pVel[k + 1] = 0.5 + Math.random() * 0.6 + level * 0.8;
    this.pVel[k + 2] = Math.sin(a) * 0.15 + (Math.random() - 0.5) * 0.1;
    this.pMax[i] = this.pLife[i] = 2.5 + Math.random() * 2.5 + level * 2;
  }
}
