import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { assetUrl, ownServerUrl } from '../content/manifest';
import { modelLoader } from '../core/modelLoader';
import { templeBell } from '../audio/sfx';
import { box, cylinder, mat } from '../buildings/materials';
import { BODHI_BELL } from '../config/layout';
import { THEME } from '../config/theme';
import type { Instrument, WorldContext } from '../core/context';
import { surface } from '../buildings/surfaces';
import { glowTexture } from '../core/textures';

const IN = 1.6; // camera flies over
/** The bell's height, rim to the top of its hook (m; it was 1.92), and how much wider than true to that it's drawn (a little, so its textures don't look stretched). */
const BELL_H = 2.3, WIDER = 1.15;
/** How high up the bell the log strikes it (where the lathe bell's boss is). */
const STRIKE = BELL_H * (0.55 / 1.92);
/** The lathe bell (made 1.92 m tall) scaled to that size. */
const GROW = BELL_H / 1.92;
// (one thing after another, asked: the camera there first, then she fades in, strikes, fades out; only then does it go)
const APPEAR = [1.8, 3.2] as const; // Marici rises on clouds above the bell, the camera there…
const RAISE = [3.9, 4.4] as const; // …(the stand-in lifts a hand toward the log)…
const PULL = [4.2, 5.3] as const; // …a second after she's there (asked), the log draws back with her staff…
const HIT = 5.6; // …and swings into the bell
const FADE_OUT = [HIT + 4, HIT + 5.3] as const; // she stays four seconds after the strike (asked), then fades as the bell rings on…
const TO_LANTERN = FADE_OUT[1] + 0.2; // …and when she's gone the camera crosses to your lantern's wall (or comes home)…
const MOVE = 1.8;
const BACK = TO_LANTERN + MOVE + 1.4; // …the lantern shakes, then the camera comes home
const END = BACK + 1.6;

/**
 * 摩利支天 over the bell (her statue's light copy, marici.lod.glb): standing on her lotus on the clouds, this tall (m).
 * Her first right hand, the staff in it, is cut from the rest as the model comes and turned at the elbow with the log:
 * drawn back as it draws back, swung in as it strikes. The cut, in the model's own frame (x across, her right −x; y up;
 * z out of her front), found on the model in Blender: the hand, staff and ribbons above the sleeve's rim, the forearm
 * rising out of the sleeve, and the staff's lower end in front of it; the pivot where the forearm enters the sleeve.
 */
const MARICI_H = 3.6; // (2.8 till asked bigger)
/** How solid she is (asked: 70%; the sky and her glow show through the rest). */
const MARICI_OPACITY = 0.7;
const STAFF_ARM: [lo: [number, number, number], hi: [number, number, number]][] = [
  [[-0.47, 0.505, -0.07], [-0.265, 1.0, 0.2]],
  [[-0.375, 0.435, -0.08], [-0.29, 0.505, 0.06]],
  [[-0.347, 0.27, 0.01], [-0.297, 0.435, 0.2]],
];
const ELBOW = new THREE.Vector3(-0.345, 0.44, -0.04);
/** The staff's turn for the log's (−: drawn back from the bell): the same way, half as far again (asked: more of a swing),
 * and on through upright toward the bell as it strikes (STAFF_THROUGH, rad), coming back as the bell rings on. */
const STAFF_K = 1.5, STAFF_THROUGH = 0.4;
const inStaffArm = (x: number, y: number, z: number) => STAFF_ARM.some(([lo, hi]) => x >= lo[0] && x <= hi[0] && y >= lo[1] && y <= hi[1] && z >= lo[2] && z <= hi[2]);

/** Where the camera looks when it visits your new lantern, and how to make that lantern shake. */
export interface LanternShot {
  at: THREE.Vector3;
  view: THREE.Vector3;
  shake: () => void;
}
/** Rung by walking up to it: the log is drawn back for CHARGE_S, then swings in and strikes at BELL_HIT_S (s). */
const CHARGE_S = 0.75;
export const BELL_HIT_S = CHARGE_S + 0.3;
/** A packed attribute (whole numbers, or interleaved) as plain floats. */
const unpacked = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
  const n = a.count, k = a.itemSize, out = new Float32Array(n * k), get = [a.getX, a.getY, a.getZ, a.getW];
  for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) out[i * k + c] = get[c].call(a, i);
  return new THREE.BufferAttribute(out, k);
};
/** The materials under `o` (each once). */
const collectMaterials = (o: THREE.Object3D) => {
  const out = new Set<THREE.Material>();
  o.traverse((x) => { const m = (x as THREE.Mesh).material; if (m) for (const one of Array.isArray(m) ? m : [m]) out.add(one); });
  return [...out];
};
const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

/**
 * The great bell (梵鐘) on the west meadow, in a little open bell frame, rung with a hanging log
 * (撞木). When you hang a wish lantern it rings for you alone: the camera flies over, and a
 * bodhisattva appears on clouds above it and rings it, raising a hand as the log draws back and
 * sweeping it down as the log strikes; the bell booms and sways. Then the camera pans to the wall
 * your new lantern hangs on (the lantern shakes) and straight back to you. Nobody else sees any of it.
 */
export class BodhiBell {
  private t = -1;
  /** Rung by someone who walked up to it (not the cinematic): how long ago (s), or −1. */
  private tapT = -1;
  /** Walk up to the end of its log and press E to ring it (registered with the instruments: everyone nearby hears it). */
  readonly instrument: Instrument;
  private rang = false;
  /** The log's hanging point on the beam; the log itself swings level on its two ropes. */
  private logPivot = new THREE.Group();
  private logBody = new THREE.Group();
  private ropes: THREE.Group[] = [];
  private ropeLen = 1;
  private bellPivot = new THREE.Group();
  private wave: THREE.Mesh;
  private viewPos = new THREE.Vector3();
  private viewQuat = new THREE.Quaternion();
  private shot: LanternShot | null = null;
  /** Called once the whole sequence is over (the camera's home). */
  private done: (() => void) | null = null;
  private shotQuat = new THREE.Quaternion();
  private shook = false;
  private apparition = new THREE.Group();
  /** The bodhisattva's right arm (toward the log), pivoting at the shoulder. */
  private arm = new THREE.Group();
  private ghostMats: THREE.Material[] = [];
  /** The drawn stand-in, till Marici's model has come (or if it doesn't). */
  private placeholder: THREE.Group | null = null;
  /** Her glow round her (a shell a little larger than she is, lit at its rims), faded in and out with her. */
  private shell = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(0xffd27a) }, fade: { value: 0 } },
    vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position + normal * 0.016, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `uniform vec3 color; uniform float fade; varying vec3 vN; varying vec3 vV;
      void main() { float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(color * (0.05 + 0.6 * f * f), fade); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  /** Marici's first right forearm with the staff, turning at the elbow with the log. */
  private staff: THREE.Group | null = null;

  constructor(ctx: WorldContext) {
    const { x, z, yaw } = BODHI_BELL;
    const y = ctx.ground.heightAt(x, z);
    const root = new THREE.Group();
    root.position.set(x, y, z);
    root.rotation.y = yaw;
    ctx.scene.add(root);

    // ---- The frame: four red posts on stone bases, beams, a small hipped roof ----
    const red = mat(THEME.column, { roughness: 0.55 }), wood = mat(0x4a2c1a, { roughness: 0.7 });
    const stone = surface('stone', THEME.platformStone);
    const W = 2.4, D = 1.9, H = 4.2;
    root.add(box(W * 2 + 1.2, 0.25, D * 2 + 1.2, stone, 0, 0, 0));
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        root.add(box(0.5, 0.3, 0.5, stone, sx * W, 0.25, sz * D), cylinder(0.14, 0.16, H, red, sx * W, 0.25, sz * D, 10));
        const wp = new THREE.Vector3(sx * W, 0, sz * D).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        ctx.collisions.addCircle(x + wp.x, z + wp.z, 0.3);
      }
    for (const sz of [-1, 1]) root.add(box(W * 2 + 0.6, 0.22, 0.22, red, 0, H + 0.1, sz * D));
    for (const sx of [-1, 1]) root.add(box(0.22, 0.22, D * 2 + 0.4, red, sx * W, H + 0.1, 0));
    root.add(box(W * 2 + 0.3, 0.28, 0.28, wood, 0, H - 0.25, 0)); // the beam the bell and log hang from
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1, 1.5, 4, 1).rotateY(Math.PI / 4).scale(W * 1.75, 1, D * 1.95), mat(THEME.roof, { roughness: 0.75 }));
    roof.position.y = H + 0.95;
    root.add(roof);

    // ---- The bell: bronze, banded, with its striking boss toward the log ----
    const bronze = mat(0x6f5a36, { metalness: 0.75, roughness: 0.4 });
    const profile = [[0.001, 0], [0.64, 0], [0.68, 0.07], [0.62, 0.3], [0.58, 0.9], [0.57, 1.35], [0.47, 1.56], [0.22, 1.64], [0.001, 1.65]];
    const bell = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 28), bronze);
    const dark = mat(0x4a3b22, { metalness: 0.7, roughness: 0.5 });
    const bands = [0.42, 1.05, 1.3].map((h) => {
      const b = new THREE.Mesh(new THREE.TorusGeometry(0.585, 0.025, 6, 28).rotateX(Math.PI / 2), dark);
      b.position.y = h;
      return b;
    });
    const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.06, 14).rotateZ(Math.PI / 2), dark);
    boss.position.set(-0.6, 0.55, 0);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.04, 6, 14), dark);
    hook.position.y = 1.75;
    const bellBody = new THREE.Group(), lathe = new THREE.Group();
    lathe.add(bell, ...bands, boss, hook);
    lathe.scale.set(GROW * WIDER, GROW, GROW * WIDER);
    bellBody.add(lathe);
    // Hung from the underside of the beam: rim at 1.5 m, a short iron rod up from the hook.
    const P = H - 0.25, rim = 1.5, rod = P - (rim + BELL_H);
    bellBody.position.y = rim - P;
    this.bellPivot.position.set(0.3, P, 0);
    this.bellPivot.add(bellBody, box(0.06, rod, 0.06, dark, 0, -rod, 0));
    bellBody.traverse((o) => (o.castShadow = true));
    // The real model (bell.glb) replaces the procedural body once it arrives; until then (or if it fails) the lathe bell stays.
    const procedural = [bell, ...bands, boss, hook];
    const bellUrl = assetUrl('models', 'bell.glb');
    const onBell = (gltf: GLTF) => {
        const model = gltf.scene;
        const bb = new THREE.Box3().setFromObject(model);
        const k = BELL_H / Math.max(bb.getSize(new THREE.Vector3()).y, 1e-3); // rim to the top of the hook, like the lathe bell
        model.scale.set(k * WIDER, k, k * WIDER);
        bb.setFromObject(model);
        const c = bb.getCenter(new THREE.Vector3());
        model.position.set(-c.x, -bb.min.y, -c.z); // rim at the body's origin, centred on the hanging axis
        model.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
        });
        for (const o of procedural) o.visible = false;
        bellBody.add(model);
        // Measure the model as it hangs (in the bell body's frame): a bell is widest at its mouth, so if it's widest at the
        // top it came in upside down; and set the log's end against its side at the boss's height.
        const pts: THREE.Vector3[] = [], inv = new THREE.Matrix4(), m = new THREE.Matrix4(), v = new THREE.Vector3();
        const sample = () => {
          pts.length = 0;
          bellBody.updateWorldMatrix(true, true);
          inv.copy(bellBody.matrixWorld).invert();
          model.traverse((o) => {
            const pos = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry.attributes.position : null;
            if (!pos) return;
            m.multiplyMatrices(inv, o.matrixWorld);
            for (let i = 0; i < pos.count; i += 3) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(m).clone());
          });
        };
        const radiusNear = (y: number, band: number) => pts.reduce((r, p) => (Math.abs(p.y - y) < band ? Math.max(r, Math.hypot(p.x, p.z)) : r), 0);
        sample();
        if (radiusNear(BELL_H * 0.85, 0.15) > radiusNear(BELL_H * 0.15, 0.15) * 1.1) {
          model.rotateX(Math.PI); // (upside down: turn it over, mouth down, and sit it back on the rim)
          bb.setFromObject(model);
          model.position.y -= bb.min.y - bellBody.getWorldPosition(v).y;
          sample();
        }
        const side = pts.reduce((x, p) => (Math.abs(p.y - STRIKE) < 0.1 ? Math.min(x, p.x) : x), -0.63 * GROW * WIDER);
        this.logPivot.position.x = 0.3 + side - 1.12; // (the log's capped end just touching the bell's side, as at the boss)
    };
    modelLoader().load(
      bellUrl,
      onBell,
      undefined,
      (e) => {
        // (from the CDN and it failed: our own server, with the same handler)
        const own = ownServerUrl(bellUrl);
        if (own) modelLoader().load(own, (g) => onBell(g), undefined, (e2) => console.warn('[bell] could not load bell.glb', e2));
        else console.warn('[bell] could not load bell.glb', e);
      },
    );
    root.add(this.bellPivot);

    // ---- The striking log (撞木), hung on two ropes, its end resting against the boss ----
    const ropeLen = (this.ropeLen = P - (rim + STRIKE)); // level with the boss
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 2.2, 12).rotateZ(Math.PI / 2), mat(0x7a5a3a, { roughness: 0.85 }));
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.08, 12).rotateZ(Math.PI / 2), mat(0x2a1a10));
    cap.position.x = 1.08;
    this.logBody.add(log, cap);
    this.logBody.position.y = -ropeLen;
    const rope = mat(0xc9b48a, { roughness: 1 });
    for (const rx of [-0.6, 0.6]) {
      const r = new THREE.Group();
      r.position.x = rx;
      r.add(box(0.03, ropeLen, 0.03, rope, 0, -ropeLen, 0));
      this.ropes.push(r);
    }
    this.logPivot.add(this.logBody, ...this.ropes);
    this.logPivot.position.set(0.3 - 0.63 * GROW * WIDER - 1.12, P, 0); // its capped end just touching the boss
    root.add(this.logPivot);

    // ---- A ring of sound spreading from the bell when it's struck ----
    this.wave = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.03, 6, 48).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.wave.position.set(0.3, rim + BELL_H * (0.8 / 1.92), 0);
    this.wave.visible = false;
    root.add(this.wave);

    // ---- The apparition above the roof (a placeholder polygon figure until a real model is made) ----
    this.buildApparition(H + 2.4);
    root.add(this.apparition);
    this.loadMarici();

    // The camera's view: in front of the frame, far enough back to see the bell and the clouds above.
    root.updateWorldMatrix(true, false);
    this.viewPos.copy(root.localToWorld(new THREE.Vector3(-0.6, 3.8, 11.5)));
    const look = root.localToWorld(new THREE.Vector3(-0.1, 4.6, 0));
    const m = new THREE.Matrix4().lookAt(this.viewPos, look, new THREE.Vector3(0, 1, 0));
    this.viewQuat.setFromRotationMatrix(m);

    for (const o of [this.bellPivot, this.logPivot, this.wave, this.apparition]) o.userData.dynamic = true; // they move
    ctx.updaters.push((dt) => this.animate(dt));
    // rung from any side: walk up to it (within a few metres of the bell itself) and E
    this.instrument = { id: 'bodhi-bell', kind: 'greatBell', x, z, onStrike: () => this.strike() };
  }

  /** A cinematic is running (input and prompts wait). */
  get active() {
    return this.t >= 0;
  }

  /** Ring it for this player (local only); `shot` is the lantern they just hung. */
  ring(shot: LanternShot | null = null, done?: () => void) {
    if (this.t >= 0) return void done?.();
    this.done = done ?? null;
    this.t = 0;
    this.tapT = -1;
    this.rang = this.shook = false;
    this.shot = shot;
    if (shot) this.shotQuat.setFromRotationMatrix(new THREE.Matrix4().lookAt(shot.view, shot.at, new THREE.Vector3(0, 1, 0)));
  }

  /**
   * A bodhisattva of plain polygons (a placeholder until a real model is made): seated on a lotus on
   * clouds, crowned topknot, earrings, necklace, a flowing scarf, a lotus in the left hand; the right
   * arm rings the bell. Glowing and half see-through.
   */
  private buildApparition(y: number) {
    const ghost = (color: number, opacity: number, emissive = 0.9) => {
      const m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: emissive, transparent: true, opacity, flatShading: true, roughness: 0.6, side: THREE.DoubleSide });
      m.userData.base = opacity;
      this.ghostMats.push(m);
      return m;
    };
    const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, yy = 0, z = 0) => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, yy, z);
      return o;
    };
    const a = this.apparition;
    a.position.set(0.3, y, 0);
    a.userData.y0 = y;
    const cloud = ghost(0xffffff, 0.75, 0.35);
    [[0, 0, 0, 1.1], [-1.1, -0.1, 0.3, 0.8], [1.15, -0.05, -0.2, 0.85], [-0.4, -0.25, -0.8, 0.75], [0.6, -0.2, 0.8, 0.7], [-1.8, -0.3, -0.3, 0.55], [1.9, -0.25, 0.4, 0.55]].forEach(([x, cy, z, r]) =>
      a.add(mesh(new THREE.IcosahedronGeometry(r, 1).scale(1, 0.6, 1), cloud, x, cy, z)),
    );
    const skin = ghost(0xffe2a6, 0.55), gold = ghost(0xffc861, 0.7, 1.1), robe = ghost(0xfff3dc, 0.5), hair = ghost(0x3a4a7a, 0.6, 0.5);
    const scarfA = ghost(0x6fd3c4, 0.55, 1), scarfB = ghost(0xff9eb0, 0.55, 1);
    const b = new THREE.Group();
    b.position.y = 0.55;
    // lotus seat, crossed legs in a robe, slim torso
    b.add(mesh(new THREE.CylinderGeometry(0.95, 0.6, 0.35, 8), ghost(0xffb6c8, 0.6)));
    for (let k = 0; k < 8; k++) {
      const petal = mesh(new THREE.ConeGeometry(0.22, 0.5, 4).scale(1, 1, 0.4), ghost(0xffc9d6, 0.5), Math.cos((k * Math.PI) / 4) * 0.85, 0.25, Math.sin((k * Math.PI) / 4) * 0.85);
      petal.rotation.set(Math.sin((k * Math.PI) / 4) * 0.5, 0, -Math.cos((k * Math.PI) / 4) * 0.5);
      b.add(petal);
    }
    b.add(mesh(new THREE.SphereGeometry(1, 7, 4).scale(0.85, 0.3, 0.55), robe, 0, 0.42, 0));
    b.add(mesh(new THREE.CylinderGeometry(0.24, 0.36, 0.95, 6), skin, 0, 1.1, 0));
    b.add(mesh(new THREE.CylinderGeometry(0.38, 0.4, 0.28, 6), robe, 0, 0.72, 0)); // robe at the waist
    // jewellery: necklace with a pendant, armlets
    b.add(mesh(new THREE.TorusGeometry(0.22, 0.03, 5, 14).rotateX(Math.PI / 2.4), gold, 0, 1.47, 0.04));
    b.add(mesh(new THREE.OctahedronGeometry(0.06), gold, 0, 1.3, 0.24));
    // head: face, hair down the back, earrings, topknot with a five-pointed crown
    b.add(mesh(new THREE.IcosahedronGeometry(0.25, 0), skin, 0, 1.85, 0));
    b.add(mesh(new THREE.BoxGeometry(0.4, 0.55, 0.12), hair, 0, 1.62, -0.18));
    for (const s of [-1, 1]) b.add(mesh(new THREE.OctahedronGeometry(0.05), gold, s * 0.25, 1.73, 0));
    b.add(mesh(new THREE.CylinderGeometry(0.08, 0.13, 0.32, 6), hair, 0, 2.18, -0.02));
    for (let k = -2; k <= 2; k++) {
      const pt = mesh(new THREE.ConeGeometry(0.06, k === 0 ? 0.24 : 0.17, 3).scale(1, 1, 0.4), gold, Math.sin(k * 0.45) * 0.22, 2.08 + (k === 0 ? 0.04 : 0), Math.cos(k * 0.45) * 0.22 - 0.02);
      pt.rotation.y = k * 0.45;
      b.add(pt);
    }
    b.add(mesh(new THREE.TorusGeometry(0.21, 0.025, 5, 16).rotateX(Math.PI / 2), gold, 0, 2.0, 0)); // crown band
    // the scarf (天衣): an arc behind the shoulders, streamers falling past the knees
    b.add(mesh(new THREE.TorusGeometry(0.55, 0.035, 5, 20, Math.PI), scarfA, 0, 1.35, -0.14));
    for (const s of [-1, 1]) {
      const streamer = mesh(new THREE.BoxGeometry(0.07, 1.1, 0.02), s < 0 ? scarfA : scarfB, s * 0.62, 0.75, 0.1);
      streamer.rotation.z = s * 0.18;
      b.add(streamer);
    }
    // left arm: hand at the chest holding a lotus bud
    const left = new THREE.Group();
    left.position.set(0.32, 1.45, 0);
    left.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.55, 5), skin, 0.05, -0.25, 0.05));
    left.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.45, 5).rotateX(-1.2), skin, 0.02, -0.45, 0.25));
    left.add(mesh(new THREE.TorusGeometry(0.07, 0.02, 4, 10).rotateX(Math.PI / 2), gold, 0.05, -0.12, 0.03)); // armlet
    left.add(mesh(new THREE.ConeGeometry(0.1, 0.22, 6), ghost(0xff9eb0, 0.7, 1.2), 0.0, -0.18, 0.48)); // lotus bud
    left.add(mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.3, 3), ghost(0x6fbf73, 0.7), 0.0, -0.38, 0.45));
    // right arm: rests on the knee, then rises toward the log and sweeps down to ring the bell
    this.arm.position.set(-0.32, 1.45, 0);
    this.arm.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.55, 5), skin, 0, -0.27, 0));
    this.arm.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.5, 5), skin, 0, -0.75, 0.04));
    this.arm.add(mesh(new THREE.BoxGeometry(0.1, 0.16, 0.05), skin, 0, -1.05, 0.05)); // open palm
    this.arm.add(mesh(new THREE.TorusGeometry(0.07, 0.02, 4, 10).rotateX(Math.PI / 2), gold, 0, -0.14, 0));
    b.add(left, this.arm);
    // head halo and body aura
    b.add(mesh(new THREE.TorusGeometry(0.48, 0.035, 6, 24), ghost(0xfff0c0, 0.8, 1.4), 0, 1.92, -0.25));
    b.add(mesh(new THREE.CircleGeometry(1.15, 24).scale(0.85, 1.3, 1), ghost(0xffe6a8, 0.22, 1.2), 0, 1.35, -0.32));
    a.add(b);
    a.visible = false;
    this.placeholder = b;
  }

  /**
   * Marici in the stand-in's place, on its clouds: her model's light copy, her staff arm cut from it (STAFF_ARM) and
   * hung at the elbow. Her own copy, not the hall statue's (a phone lets a statue's geometry go once it's on the chip).
   * Lit a little from within, faded in and out with the clouds.
   */
  private loadMarici() {
    const url = assetUrl('models', 'marici.lod.glb');
    const arrived = (g: GLTF) => {
      g.scene.updateMatrixWorld(true);
      const body = new THREE.Group(), staff = new THREE.Group(), box3 = new THREE.Box3();
      staff.position.copy(ELBOW);
      body.add(staff);
      g.scene.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh || Array.isArray(src.material)) return;
        // (in the model's own frame, where the cut was found: its points come packed as whole numbers, scaled by the
        // node (meshopt), so they're unpacked to plain ones first; moved in place, packed, they all went to nothing)
        const geo = src.geometry.clone();
        for (const name of ['position', 'normal', 'tangent']) {
          const at = geo.getAttribute(name);
          if (at && !(at.array instanceof Float32Array && !(at as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute)) geo.setAttribute(name, unpacked(at));
        }
        geo.applyMatrix4(src.matrixWorld);
        geo.computeBoundingBox();
        box3.union(geo.boundingBox!);
        const pos = geo.getAttribute('position'), index = geo.index, n = index ? index.count : pos.count;
        const at = (i: number) => (index ? index.getX(i) : i), armIdx: number[] = [], bodyIdx: number[] = [];
        for (let i = 0; i < n; i += 3) {
          const a = at(i), b = at(i + 1), c = at(i + 2);
          const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3, cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
          (inStaffArm(cx, cy, cz) ? armIdx : bodyIdx).push(a, b, c);
        }
        const m = (src.material as THREE.MeshStandardMaterial).clone();
        m.transparent = true;
        if (m.emissive) m.emissive.set(0xffe9c8), (m.emissiveMap = m.map), (m.emissiveIntensity = 0.4); // (a light from within, her own colours: asked to glow more, then twice not so bright)
        m.userData.base = MARICI_OPACITY;
        this.ghostMats.push(m);
        // (seen through, but only her nearest surface: her depth laid down first, unseen, then her colour over it, so
        // her back arms and her inside don't show through her front)
        const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
        // (the two parts share the one set of points: each only its own triangles)
        const part = (idx: number[]) => {
          const p = new THREE.BufferGeometry();
          for (const k in geo.attributes) p.setAttribute(k, geo.attributes[k]);
          p.setIndex(pos.count > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
          p.computeBoundingSphere();
          const both = new THREE.Group(), depth = new THREE.Mesh(p, depthOnly), colour = new THREE.Mesh(p, m);
          depth.renderOrder = 1, colour.renderOrder = 2; // (after the clouds and her aura: they show through her; the clouds she stands in hide her feet)
          both.add(depth, colour);
          if (p.getAttribute('normal')) {
            const glow = new THREE.Mesh(p, this.shell); // (her glow: a hair outside her, brightest at her edges)
            glow.renderOrder = 3;
            both.add(glow);
          }
          return both;
        };
        if (bodyIdx.length) body.add(part(bodyIdx));
        if (armIdx.length) {
          const arm = part(armIdx);
          arm.position.copy(ELBOW).negate(); // (turned about the elbow)
          staff.add(arm);
        }
      });
      if (box3.isEmpty()) return;
      const k = MARICI_H / Math.max(box3.max.y - box3.min.y, 1e-3), c = box3.getCenter(new THREE.Vector3());
      body.scale.setScalar(k);
      body.position.set(-c.x * k, 0.05 - box3.min.y * k, -c.z * k); // (standing a little into the clouds: her lotus in them, asked)
      this.apparition.add(body);
      // her glow: a soft gold light round her, behind her (faded in and out with her)
      const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffdf9a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      aura.scale.set(MARICI_H * 2.8, MARICI_H * 3.0, 1); // (wide: asked for more of it, less bright)
      aura.position.set(0, 0.05 + MARICI_H * 0.55, -0.4);
      aura.material.userData.base = 0.32; // (as wide, fainter: still too bright at 0.55)
      this.ghostMats.push(aura.material);
      this.apparition.add(aura);
      this.placeholder?.removeFromParent();
      const old = new Set(this.placeholder ? collectMaterials(this.placeholder) : []);
      this.ghostMats = this.ghostMats.filter((m) => !old.has(m)); // (the stand-in's own: no longer faded)
      this.placeholder = null;
      this.staff = staff;
    };
    modelLoader().load(url, arrived, undefined, () => {
      const own = ownServerUrl(url);
      if (own) modelLoader().load(own, arrived, undefined, (e) => console.warn('[bell] could not load marici.lod.glb', e));
    }); // (not come: the stand-in rings it)
  }

  /** The right arm through the strike: resting, raised out toward the log, swept down as it swings. */
  private armPose(t: number) {
    const rest = -0.25, up = -1.55, swept = -0.55;
    if (t < RAISE[0]) return rest;
    if (t < RAISE[1]) return rest + (up - rest) * ease((t - RAISE[0]) / (RAISE[1] - RAISE[0]));
    if (t < PULL[1]) return up - 0.12 * ease((t - RAISE[1]) / (PULL[1] - RAISE[1])); // draws the log back with it
    if (t < HIT) return up - 0.12 + (swept - up + 0.12) * ease((t - PULL[1]) / (HIT - PULL[1]));
    return swept + (rest - swept) * ease((t - HIT - 0.8) / 1.5);
  }

  private animate(dt: number) {
    if (this.t < 0) return void this.tapped(dt);
    this.t += dt;
    const t = this.t;
    // Log: drawn back, swung in, rebounds.
    let a = 0;
    if (t > PULL[0] && t < PULL[1]) a = -0.55 * ease((t - PULL[0]) / (PULL[1] - PULL[0]));
    else if (t >= PULL[1] && t < HIT) a = -0.55 * (1 - Math.pow((t - PULL[1]) / (HIT - PULL[1]), 2));
    else if (t >= HIT) a = -0.17 * Math.exp(-(t - HIT) * 1.8) * Math.abs(Math.sin((t - HIT) * 4.2));
    this.swing(a);
    if (t >= HIT && !this.rang) {
      this.rang = true;
      templeBell();
    }
    const s = t - HIT;
    this.bellPivot.rotation.z = s > 0 ? 0.05 * Math.exp(-s * 0.7) * Math.sin(s * 3.1) : 0;
    this.wave.visible = s > 0 && s < 1.8;
    if (this.wave.visible) {
      this.wave.scale.setScalar(0.8 + s * 4);
      (this.wave.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - s / 1.8);
    }
    // The apparition fades in rising, hovers, and fades as the camera leaves.
    const fade = t < APPEAR[0] ? 0 : t < APPEAR[1] ? ease((t - APPEAR[0]) / (APPEAR[1] - APPEAR[0])) : 1 - ease((t - FADE_OUT[0]) / (FADE_OUT[1] - FADE_OUT[0]));
    this.apparition.visible = fade > 0.01;
    this.arm.rotation.z = this.armPose(t);
    if (this.staff) {
      // her staff with the log: back as it draws back, in as it strikes, and on past upright toward the bell, back again
      const h = t - HIT, through = h > 0 ? Math.sin((Math.min(1, h / 0.22) * Math.PI) / 2) * Math.exp(-h * 1.4) : 0;
      this.staff.rotation.z = -STAFF_K * a - STAFF_THROUGH * through;
    }
    if (this.apparition.visible) {
      this.apparition.position.y = this.apparition.userData.y0 + (1 - fade) * -0.8 + Math.sin(t * 1.3) * 0.08;
      this.apparition.rotation.y = Math.sin(t * 0.4) * 0.08;
      for (const m of this.ghostMats) m.opacity = m.userData.base * fade;
      this.shell.uniforms.fade.value = fade;
    }
    if (this.shot && !this.shook && t >= TO_LANTERN + MOVE) {
      this.shook = true;
      this.shot.shake();
    }
    if (t >= END) {
      this.t = -1;
      this.swing(0);
      this.bellPivot.rotation.z = 0;
      this.apparition.visible = false;
      this.shot = null;
      const done = this.done;
      this.done = null;
      done?.();
    }
  }

  /**
   * Someone rang it: the log draws back (the charge), swings in and strikes at BELL_HIT_S, when the bell sounds (see
   * instruments.ts), rebounds; the bell sways and its ring goes out. False while it's busy (the cinematic, or this
   * swing until a little after its strike): no second boom on top.
   */
  strike() {
    if (this.t >= 0 || (this.tapT >= 0 && this.tapT < BELL_HIT_S + 1.5)) return false;
    this.tapT = 0;
    return true;
  }

  private tapped(dt: number) {
    if (this.tapT < 0) return;
    const s = (this.tapT += dt), h = s - BELL_HIT_S;
    this.swing(s < CHARGE_S ? -0.55 * ease(s / CHARGE_S) : h < 0 ? -0.55 * (1 - ((s - CHARGE_S) / (BELL_HIT_S - CHARGE_S)) ** 2) : -0.17 * Math.exp(-h * 1.8) * Math.abs(Math.sin(h * 4.2)));
    this.bellPivot.rotation.z = h > 0 ? 0.05 * Math.exp(-h * 0.7) * Math.sin(h * 3.1) : 0;
    this.wave.visible = h > 0 && h < 1.8;
    if (this.wave.visible) {
      this.wave.scale.setScalar(0.8 + h * 4);
      (this.wave.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - h / 1.8);
    }
    if (h >= 6) {
      this.tapT = -1;
      this.swing(0);
      this.bellPivot.rotation.z = 0;
    }
  }

  /** Two parallel ropes: the log stays level, moving along the arc (− draws it back from the bell). */
  private swing(a: number) {
    this.logBody.position.set(this.ropeLen * Math.sin(a), -this.ropeLen * Math.cos(a), 0);
    for (const r of this.ropes) r.rotation.z = a;
  }

  /** Call after the camera rig has placed the camera: carry it to the bell, then the lantern, then home. */
  applyCamera(camera: THREE.Camera) {
    if (this.t < 0) return;
    const t = this.t, rigPos = camera.position.clone(), rigQuat = camera.quaternion.clone();
    const bell = { pos: this.viewPos, quat: this.viewQuat };
    const lantern = this.shot ? { pos: this.shot.view, quat: this.shotQuat } : null;
    const homeFrom = lantern ?? bell, homeAt = lantern ? BACK : TO_LANTERN;
    let a: { pos: THREE.Vector3; quat: THREE.Quaternion }, b: { pos: THREE.Vector3; quat: THREE.Quaternion }, k: number;
    const rig = { pos: rigPos, quat: rigQuat };
    if (t < IN) [a, b, k] = [rig, bell, ease(t / IN)];
    else if (t < TO_LANTERN) [a, b, k] = [bell, bell, 1];
    else if (lantern && t < TO_LANTERN + MOVE) [a, b, k] = [bell, lantern, ease((t - TO_LANTERN) / MOVE)];
    else if (t < homeAt) [a, b, k] = [homeFrom, homeFrom, 1];
    else [a, b, k] = [homeFrom, rig, ease((t - homeAt) / (END - homeAt))];
    camera.position.lerpVectors(a.pos, b.pos, k); // straight across, no hop
    camera.quaternion.slerpQuaternions(a.quat, b.quat, k);
  }
}
