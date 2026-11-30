import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { assetUrl, ownServerUrl } from '../content/manifest';
import { glowTexture } from '../core/textures';
import type { Garuda, GarudaPose } from './garuda';

/**
 * Garuda as modelled: assets/models/garuda.glb, a rigged figure (Mixamo's skeleton) standing in a T-pose, 1.7 m, feet at
 * the origin, facing +z (his left +x); garuda-wing.glb, one wing, not rigged: his left as seen from behind, its feathered
 * face toward +z, its root the round bulge on its +x side, its tip the lowest point.
 *
 * The same `Garuda` as world/garuda.ts's drawn one (the ceremony and the model gallery take either; the drawn one flies
 * while this loads, or if it can't). Posed here: hands joined before the chest (añjali), knees a little bent as he hovers
 * and straight in flight, his head raised to look ahead when he flies flat. The wing is set on his back twice (mirrored
 * for the right) and skinned to three bones of its own along it (root, middle, tip), so a wingbeat bends it.
 */
const BODY = 'garuda.glb', WING = 'garuda-wing.glb';
/** The wing as modelled: its root and tip (its own units), and how much bigger it's set on him. */
const WING_ROOT = new THREE.Vector3(0.45, 0.5, 0), WING_TIP = new THREE.Vector3(-0.37, -0.95, 0), WING_S = 1.1;
/** Where the left wing's root sits on his back (the right's mirrors it): on the shoulder blade, a little into it; the
 * two roots' inner edges just meet at the spine, the right's a centimetre further back (overlapping in one plane, they
 * flickered between each other). */
const SHOULDER = new THREE.Vector3(0.085, 1.22, -0.22), RIGHT_BACK = 0.012;
/** The wing's bones, as fractions of the way from root to tip. */
const W_MID = 0.36, W_END = 0.68;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

interface Assets { body: THREE.Object3D; wing: [THREE.BufferGeometry, THREE.BufferGeometry]; wingMat: THREE.Material }
let assets: Assets | null = null;
let loading: Promise<boolean> | null = null;

async function load(file: string) {
  const loader = new GLTFLoader(), url = assetUrl('models', file);
  try {
    return await loader.loadAsync(url);
  } catch (err) {
    const own = ownServerUrl(url); // (from our own server if the CDN hasn't got it)
    if (!own) throw err;
    return loader.loadAsync(own);
  }
}

/** Start loading the model (once); true when it's ready, false if it couldn't be had. */
export function preloadGarudaModel(): Promise<boolean> {
  return (loading ??= Promise.all([load(BODY), load(WING)])
    .then(([b, w]) => ((assets = prepare(b.scene, w.scene)), true))
    .catch((err) => (console.warn('[garuda] the model could not be loaded: the drawn Garuda flies instead', err), false)));
}
export const garudaModelReady = () => !!assets;
/** A Garuda of the model's (each call a new one), or null while it isn't loaded. */
export function buildGarudaModel(): Garuda | null {
  return assets ? assemble(assets) : null;
}

/** Glowing a little in his own colours, as the drawn one does (he comes out of the light). */
function glow(m: THREE.Material) {
  const s = m as THREE.MeshStandardMaterial;
  if (s.isMeshStandardMaterial && s.map) {
    s.emissive.setRGB(1, 1, 1);
    s.emissiveMap = s.map;
    s.emissiveIntensity = 0.32;
  }
  return m;
}

/** A copy of an attribute as plain floats (the files' are quantised: small integers scaled by their node). */
function floats(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  const out = new Float32Array(a.count * a.itemSize);
  for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(i, c);
  return new THREE.BufferAttribute(out, a.itemSize);
}

function prepare(body: THREE.Object3D, wingScene: THREE.Object3D): Assets {
  body.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = false; // (his own shadow, on a moving, beating figure, crawled over him in stripes)
    m.frustumCulled = false; // (its bounds are the T-pose's)
    m.material = glow(m.material as THREE.Material);
  });
  // the wing: into his frame, its root at the origin, its feathered face to his back, then skinned along it
  wingScene.updateMatrixWorld(true);
  let src: THREE.Mesh | null = null;
  wingScene.traverse((o) => (src ??= (o as THREE.Mesh).isMesh ? (o as THREE.Mesh) : null));
  if (!src) throw new Error('no mesh in the wing');
  const m = src as THREE.Mesh, g = new THREE.BufferGeometry();
  g.setAttribute('position', floats(m.geometry.getAttribute('position')));
  if (m.geometry.getAttribute('normal')) g.setAttribute('normal', floats(m.geometry.getAttribute('normal')));
  if (m.geometry.getAttribute('uv')) g.setAttribute('uv', m.geometry.getAttribute('uv'));
  if (m.geometry.index) g.setIndex(m.geometry.index);
  g.applyMatrix4(m.matrixWorld);
  g.translate(-WING_ROOT.x, -WING_ROOT.y, -WING_ROOT.z).rotateY(Math.PI).scale(WING_S, WING_S, WING_S);
  const span = WING_TIP.clone().sub(WING_ROOT).applyAxisAngle(Y, Math.PI).multiplyScalar(WING_S), len = span.length();
  span.normalize();
  // each vertex to its bones by how far along the wing it is (root · middle · tip, blended across each joint)
  const pos = g.getAttribute('position'), n = pos.count, idx = new Uint16Array(n * 4), wt = new Float32Array(n * 4), v = new THREE.Vector3();
  const ss = THREE.MathUtils.smoothstep;
  for (let i = 0; i < n; i++) {
    const k = v.fromBufferAttribute(pos, i).dot(span) / len;
    const w0 = 1 - ss(k, W_MID - 0.2, W_MID + 0.1), w2 = ss(k, W_END - 0.14, W_END + 0.14), w1 = Math.max(0, 1 - w0 - w2);
    idx.set([0, 1, 2, 0], i * 4);
    wt.set([w0, w1, w2, 0], i * 4);
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wt, 4));
  const left = g.clone().translate(SHOULDER.x, SHOULDER.y, SHOULDER.z);
  // the right: the left mirrored (x → −x, the triangles turned the other way round so they still face out)
  const right = g.clone().scale(-1, 1, 1).translate(-SHOULDER.x, SHOULDER.y, SHOULDER.z - RIGHT_BACK);
  const ri = right.index!.array.slice();
  for (let t = 0; t < ri.length; t += 3) [ri[t + 1], ri[t + 2]] = [ri[t + 2], ri[t + 1]];
  right.setIndex(new THREE.BufferAttribute(ri, 1));
  const nr = right.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (nr) for (let i = 0; i < nr.count; i++) nr.setX(i, -nr.getX(i)); // (scale() leaves the normals pointing the old way)
  for (const geo of [left, right]) geo.computeBoundingSphere();
  return { body, wing: [left, right], wingMat: glow(m.material as THREE.Material) };
}

/** The rotation taking directions a0 → a1 with b0 kept as near b1 as it can (b: a second direction to fix the roll). */
function turn(a0: THREE.Vector3, b0: THREE.Vector3, a1: THREE.Vector3, b1: THREE.Vector3) {
  const basis = (a: THREE.Vector3, b: THREE.Vector3) => {
    const x = a.clone().normalize(), z = x.clone().cross(b).normalize(), y = z.clone().cross(x);
    return new THREE.Matrix4().makeBasis(x, y, z);
  };
  const m = basis(a1, b1).multiply(basis(a0, b0).transpose());
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

function assemble(A: Assets): Garuda {
  const scene = cloneSkinned(A.body);
  scene.updateMatrixWorld(true);
  const bone = new Map<string, THREE.Bone>();
  scene.traverse((o) => (o as THREE.Bone).isBone && bone.set(o.name.replace(/^mixamorig:?/, ''), o as THREE.Bone));
  const B = (name: string) => {
    const b = bone.get(name);
    if (!b) throw new Error(`no bone ${name}`);
    return b;
  };
  // rest: each bone's place and turn in the figure's frame
  const restQ = new Map<THREE.Object3D, THREE.Quaternion>(), restP = new Map<THREE.Object3D, THREE.Vector3>(), restLocal = new Map<THREE.Object3D, THREE.Quaternion>();
  scene.traverse((o) => {
    restQ.set(o, o.getWorldQuaternion(new THREE.Quaternion()));
    restP.set(o, o.getWorldPosition(new THREE.Vector3()));
    restLocal.set(o, o.quaternion.clone());
  });
  const P = (o: THREE.Object3D) => restP.get(o)!.clone(), Q = (o: THREE.Object3D) => restQ.get(o)!.clone();
  /** The local turn putting bone `b` at figure-frame turn `q`, its parent at `parentQ`. */
  const local = (q: THREE.Quaternion, parentQ: THREE.Quaternion) => parentQ.clone().invert().multiply(q);

  // ---------- añjali: hands joined before the chest ----------
  const anjali = new Map<THREE.Bone, THREE.Quaternion>();
  for (const s of [1, -1] as const) {
    const side = s > 0 ? 'Left' : 'Right';
    const arm = B(`${side}Arm`), fore = B(`${side}ForeArm`), hand = B(`${side}Hand`), mid = B(`${side}HandMiddle1`);
    const S = P(arm), E0 = P(fore), H0 = P(hand), a = S.distanceTo(E0), b = E0.distanceTo(H0);
    const H = new THREE.Vector3(0.03 * s, 1.15, 0.14), d = S.distanceTo(H), dh = H.clone().sub(S).normalize();
    const pole = new THREE.Vector3(s, -1.2, -0.3).normalize(), pp = pole.clone().addScaledVector(dh, -pole.dot(dh)).normalize();
    const ca = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * Math.min(d, a + b - 1e-4)), -1, 1);
    const E = S.clone().addScaledVector(dh, a * ca).addScaledVector(pp, a * Math.sqrt(1 - ca * ca));
    const u = E.clone().sub(S).normalize(), f = H.clone().sub(E).normalize(), hinge = u.clone().cross(f).normalize();
    const u0 = E0.clone().sub(S).normalize(), f0 = H0.clone().sub(E0).normalize(), hinge0 = u0.clone().cross(Z).normalize(); // (in the T-pose the elbow bends forward)
    const qArm = turn(u0, hinge0, u, hinge).multiply(Q(arm)), qFore = turn(f0, hinge0, f, hinge).multiply(Q(fore));
    const h0 = P(mid).sub(H0).normalize(), fingers = new THREE.Vector3(-0.05 * s, 0.92, 0.38).normalize();
    const qHand = turn(h0, new THREE.Vector3(0, -1, 0), fingers, new THREE.Vector3(-s, 0, 0)).multiply(Q(hand)); // (palm down in the T-pose; to face the other)
    anjali.set(arm, local(qArm, Q(arm.parent!)));
    anjali.set(fore, local(qFore, qArm));
    anjali.set(hand, local(qHand, qFore));
  }
  for (const [b, q] of anjali) b.quaternion.copy(q);
  /** An arm, straight-ish, its upper arm and forearm along these (the figure's frame, his left: the right's mirrored),
   * its palm turned to `palm`; bent at the elbow the way an elbow bends (the forearm a little forward of the upper arm). */
  const armPose = (u: THREE.Vector3, f: THREE.Vector3, palm: THREE.Vector3) => {
    const out = new Map<THREE.Object3D, THREE.Quaternion>();
    for (const s of [1, -1] as const) {
      const side = s > 0 ? 'Left' : 'Right', arm = B(`${side}Arm`), fore = B(`${side}ForeArm`), hand = B(`${side}Hand`), mid = B(`${side}HandMiddle1`);
      const m = (v: THREE.Vector3) => v.clone().setX(v.x * s).normalize();
      const uu = m(u), ff = m(f), hinge = uu.clone().cross(ff).normalize();
      const u0 = P(fore).sub(P(arm)).normalize(), f0 = P(hand).sub(P(fore)).normalize(), hinge0 = u0.clone().cross(Z).normalize();
      const qArm = turn(u0, hinge0, uu, hinge).multiply(Q(arm)), qFore = turn(f0, hinge0, ff, hinge).multiply(Q(fore));
      const qHand = turn(P(mid).sub(P(hand)).normalize(), new THREE.Vector3(0, -1, 0), ff, m(palm)).multiply(Q(hand));
      out.set(arm, local(qArm, Q(arm.parent!))), out.set(fore, local(qFore, qArm)), out.set(hand, local(qHand, qFore));
    }
    return out;
  };
  const ARMS = {
    pray: anjali as Map<THREE.Object3D, THREE.Quaternion>,
    back: armPose(new THREE.Vector3(0.25, -0.9, -0.35), new THREE.Vector3(0.2, -0.95, -0.15), new THREE.Vector3(-1, 0, 0)), // (swept back along him, palms in)
    out: armPose(new THREE.Vector3(0.85, -0.4, 0.3), new THREE.Vector3(0.75, -0.25, 0.6), new THREE.Vector3(0, -1, 0)), // (out for balance, palms down)
  };
  const armBones = [...ARMS.pray.keys()];

  // ---------- the legs: straight (as modelled: standing, or trailing in flight), bent, reaching forward, tucked up ----------
  type LegPose = 'straight' | 'bent' | 'reach' | 'tuck';
  const legPose = (side: string, thigh: [number, number, number], shin: [number, number, number], talons: [number, number, number]) => {
    const out = new Map<THREE.Object3D, THREE.Quaternion>(), up = B(`${side}UpLeg`), leg = B(`${side}Leg`), foot = B(`${side}Foot`), toe = B(`${side}ToeBase`);
    const t0 = P(leg).sub(P(up)).normalize(), s0 = P(foot).sub(P(leg)).normalize(), f0 = P(toe).sub(P(foot)).normalize();
    const qUp = turn(t0, X, new THREE.Vector3(...thigh).normalize(), X).multiply(Q(up)), qLeg = turn(s0, X, new THREE.Vector3(...shin).normalize(), X).multiply(Q(leg));
    const qFoot = turn(f0, X, new THREE.Vector3(...talons).normalize(), X).multiply(Q(foot));
    out.set(up, local(qUp, Q(up.parent!))), out.set(leg, local(qLeg, qUp)), out.set(foot, local(qFoot, qLeg));
    return out;
  };
  const LEGS = ['Left', 'Right'].map((side) => {
    const straight = new Map<THREE.Object3D, THREE.Quaternion>([`${side}UpLeg`, `${side}Leg`, `${side}Foot`].map((n) => [B(n), restLocal.get(B(n))!.clone()]));
    return {
      straight,
      bent: legPose(side, [0, -0.92, 0.39], [0, -0.94, -0.34], [0, -0.8, 0.6]),
      reach: legPose(side, [0, -0.55, 0.83], [0, -0.75, 0.66], [0, -0.5, 0.87]), // (talons out before him)
      tuck: legPose(side, [0, -0.25, 0.97], [0, -0.97, -0.25], [0, -0.9, 0.4]), // (knees drawn up)
    } as Record<LegPose, Map<THREE.Object3D, THREE.Quaternion>>;
  });
  const POSES: Record<GarudaPose, { arms: keyof typeof ARMS; legs: [LegPose, LegPose] }> = {
    fly: { arms: 'back', legs: ['straight', 'straight'] }, glide: { arms: 'out', legs: ['bent', 'bent'] }, grab: { arms: 'out', legs: ['bent', 'reach'] },
    pray: { arms: 'pray', legs: ['bent', 'bent'] }, tuck: { arms: 'back', legs: ['tuck', 'tuck'] },
  };
  // how much of each bearing he's in now (eased toward the one asked for), and the weighted blend of their turns
  let want: GarudaPose | null = null;
  const armW: Record<string, number> = { pray: 1, back: 0, out: 0 }, legW = [{ straight: 1, bent: 0, reach: 0, tuck: 0 }, { straight: 1, bent: 0, reach: 0, tuck: 0 }] as Record<string, number>[];
  const blend = (bones: THREE.Object3D[], poses: Record<string, Map<THREE.Object3D, THREE.Quaternion>>, w: Record<string, number>) => {
    for (const b of bones) {
      let acc = 0;
      for (const k in w) {
        if (w[k] < 1e-3) continue;
        const q = poses[k].get(b)!;
        if (acc === 0) b.quaternion.copy(q);
        else b.quaternion.slerp(q, w[k] / (acc + w[k]));
        acc += w[k];
      }
    }
  };
  const ease = (w: Record<string, number>, to: string, k: number) => { for (const n in w) w[n] += ((n === to ? 1 : 0) - w[n]) * k; };

  // ---------- the flag's hold: between his right talons ----------
  const footR = B('RightFoot'), grip = new THREE.Bone();
  grip.name = 'foot.R';
  grip.position.copy(P(footR).lerp(P(B('RightToeBase')), 0.6).setY(0.04)).applyMatrix4(footR.matrixWorld.clone().invert());
  grip.quaternion.copy(Q(footR).invert()); // (turned as the figure is: its offsets are in his frame)
  footR.add(grip);

  // ---------- the wings: on his back, three bones each ----------
  const chest = B('Spine2'), wingBones: THREE.Bone[][] = [];
  const spanL = WING_TIP.clone().sub(WING_ROOT).applyAxisAngle(Y, Math.PI).multiplyScalar(WING_S);
  for (const [k, s] of [[0, 1], [1, -1]] as const) {
    const span = spanL.clone().setX(spanL.x * s), root = new THREE.Bone(), mid = new THREE.Bone(), tip = new THREE.Bone();
    root.name = `wing1.${s > 0 ? 'L' : 'R'}`, mid.name = `wing2.${s > 0 ? 'L' : 'R'}`, tip.name = `wing3.${s > 0 ? 'L' : 'R'}`;
    // the root under the chest, at the shoulder, turned as the figure is (so the wing's own turns are in his frame)
    const at = new THREE.Matrix4().makeTranslation(SHOULDER.x * s, SHOULDER.y, SHOULDER.z - (s < 0 ? RIGHT_BACK : 0)).premultiply(chest.matrixWorld.clone().invert());
    at.decompose(root.position, root.quaternion, root.scale);
    mid.position.copy(span).multiplyScalar(W_MID);
    tip.position.copy(span).multiplyScalar(W_END - W_MID);
    chest.add(root), root.add(mid), mid.add(tip);
    const mesh = new THREE.SkinnedMesh(A.wing[k], A.wingMat);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    scene.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton([root, mid, tip]), mesh.matrixWorld);
    for (const b of [root, mid, tip]) restLocal.set(b, b.quaternion.clone());
    wingBones.push([root, mid, tip]);
  }

  const group = new THREE.Group();
  group.name = 'Garuda';
  group.add(scene);
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd27a, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
  aura.position.set(0, 1.25, -0.1);
  aura.scale.setScalar(3.4);
  group.add(aura);

  const bones: Record<string, THREE.Bone> = { 'foot.R': grip, hips: B('Hips'), spine: B('Spine'), chest, neck: B('Neck'), head: B('Head') };
  for (const [k, s] of [['L', 'Left'], ['R', 'Right']]) {
    Object.assign(bones, { [`upperArm.${k}`]: B(`${s}Arm`), [`forearm.${k}`]: B(`${s}ForeArm`), [`hand.${k}`]: B(`${s}Hand`), [`thigh.${k}`]: B(`${s}UpLeg`), [`shin.${k}`]: B(`${s}Leg`) });
    wingBones[k === 'L' ? 0 : 1].forEach((b) => (bones[b.name] = b));
  }
  // the axes the head, neck and chest nod about (his left-right axis, in each bone's own frame)
  const nodAxis = (b: THREE.Object3D) => X.clone().applyQuaternion(Q(b).invert());
  const neck = B('Neck'), head = B('Head'), spine = B('Spine'), spine1 = B('Spine1'), hips = B('Hips');
  const nod = { neck: nodAxis(neck), head: nodAxis(head), chest: nodAxis(chest), spine: nodAxis(spine), spine1: nodAxis(spine1) };
  const hipsAt = hips.position.clone(), hipsUp = Y.clone().applyQuaternion(Q(hips.parent!).invert()); // (his body's up, in what holds his hips)
  // each wing: its in-plane axis across it (a beat about it curls the wing toward his back or front), in the root's frame
  const across = [0, 1].map((k) => { const sp = spanL.clone().setX(spanL.x * (k ? -1 : 1)).normalize(); return Z.clone().cross(sp).normalize(); });

  let t = 0, beats = 0, power = 0;
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
  const update = (dt: number, mode: 'idle' | 'flap' | 'none' = 'idle', level = 0) => {
    if (mode === 'none') return;
    t += dt;
    const flap = mode === 'flap', lv = flap ? THREE.MathUtils.clamp(level, 0, 1) : 0;
    // his bearing: as asked (or, if not, flying flat out / hands joined hovering), standing straight when idle; eased into
    const p = !flap ? null : POSES[want ?? (lv > 0.5 ? 'fly' : 'pray')], k = 1 - Math.exp(-dt * 3);
    ease(armW, p ? p.arms : 'pray', k);
    ease(legW[0], p ? p.legs[0] : 'straight', k), ease(legW[1], p ? p.legs[1] : 'straight', k);
    blend(armBones, ARMS, armW);
    LEGS.forEach((L, i) => blend([...L.straight.keys()], L, legW[i]));
    const w = flap ? (Math.PI * 2) / 1.4 : (Math.PI * 2) / 3;
    // (one each time the wings, as you see them, are just over the top and coming down: the root tops out at cos(wt) = 1,
    // the tips, which are what you see, a fifth of a second after it (they curl a phase behind); a sound started there
    // came while they still rose, so the beat is counted 1.6 rad on, its whump in the downstroke)
    if (flap) beats = Math.floor((w * t - 1.6) / (Math.PI * 2));
    chest.quaternion.copy(restLocal.get(chest)!).multiply(q1.setFromAxisAngle(nod.chest, (flap ? 0.03 : 0.015) * Math.sin(w * t)));
    // with each beat: the body lifted on the downstroke, the spine flexing a little behind it, the legs swaying in flight
    const ph = w * t, body = flap ? 0.4 + 0.6 * lv : 0;
    hips.position.copy(hipsAt).addScaledVector(hipsUp, 0.03 * body * Math.sin(ph));
    for (const [b, lag] of [[spine, 0.6], [spine1, 0.9]] as const) b.quaternion.copy(restLocal.get(b)!).multiply(q1.setFromAxisAngle(nod[b === spine ? 'spine' : 'spine1'], 0.045 * body * Math.sin(ph + lag)));
    LEGS.forEach((L, i) => { const up = [...L.straight.keys()][0]; up.quaternion.multiply(q1.setFromAxisAngle(nodAxis(up), 0.07 * lv * Math.sin(ph + 1.2 + i * 0.4))); });
    // head up to look ahead as he flies flat (his body pitched forward)
    neck.quaternion.copy(restLocal.get(neck)!).multiply(q1.setFromAxisAngle(nod.neck, -0.45 * lv));
    head.quaternion.copy(restLocal.get(head)!).multiply(q1.setFromAxisAngle(nod.head, -0.5 * lv + (flap ? -0.04 * body * Math.sin(w * t + 0.9) : 0.04 * Math.sin(w * t * 0.5)))); // (a little against the beat: steady eyes)
    // the wings: spread (higher as he hovers), and beating: up and down in their own plane as he hovers upright, about
    // his spine when he flies flat (so the tips go up and down either way), the middle and tip a little behind the root
    const spread = flap ? THREE.MathUtils.lerp(0.62, 0.8, lv) : 0.5;
    const amp = flap ? [0.42, 0.22, 0.2] : [0.05, 0.03, 0.03], big = flap ? 1 + 0.3 * lv : 1;
    power = (amp[0] * big) / (0.42 * 1.3); // (the root's stroke against a full one in flight)
    for (const [k, s] of [[0, 1], [1, -1]] as const) {
      const [root, mid, tip] = wingBones[k];
      const a = (i: number) => amp[i] * big * Math.cos(w * t - i * 0.5);
      // root: spread and beat in the wing's plane (about his front-back axis), and about his spine in flight
      root.quaternion.copy(restLocal.get(root)!).multiply(q1.setFromAxisAngle(Y, s * a(0) * lv)).multiply(q2.setFromAxisAngle(Z, s * (spread + a(0) * (1 - lv))));
      // the middle and tip curl the way the root beats, a little after it (the same sign both sides: each wing's own
      // axis across it is already the other's mirror turned round; with ±s the right curled down as the left curled up)
      const curl = 0.4 + 0.6 * lv;
      mid.quaternion.setFromAxisAngle(across[k], a(1) * curl);
      tip.quaternion.setFromAxisAngle(across[k], a(2) * curl);
    }
  };
  update(0, 'idle');
  return { root: group, bones, update, get beats() { return beats; }, get power() { return power; }, setPose: (p: GarudaPose) => void (want = p) };
}
