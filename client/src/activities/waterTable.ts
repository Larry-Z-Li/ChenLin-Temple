import { account } from '../ui/account';
import { WATER_CARRY_MAX } from '../../../shared/protocol';
import { nameBoard } from '../buildings/signs';
import * as THREE from 'three';
import type { Anim } from '../../../shared/protocol';
import { box, mat } from '../buildings/materials';
import { cap } from '../config/devCaps';
import { POND, WATER_TABLES } from '../config/layout';
import { THEME } from '../config/theme';
import { pour as pourSound } from '../audio/sfx';
import { POND_LEVEL } from '../world/terrain';
import type { WorldContext } from '../core/context';
import { t } from '../i18n';
import type { NetClient } from '../net/netClient';
import type { LocalPlayer } from '../player/localPlayer';
import type { Hud } from '../ui/hud';
import type { Offerings } from './offerings';

/**
 * The gilt water bowl (供水) — on the table by the release pond, in your hands, on a hall's rack — and the water in it.
 * Made once: a shallow lathed bowl about 10 cm across on a foot (its foot at y = 0), and a disc of clear water just
 * under its lip with a small bright glint on it.
 */
let kit: { bowl: THREE.BufferGeometry; water: THREE.BufferGeometry; gold: THREE.MeshStandardMaterial; waterMat: THREE.MeshStandardMaterial } | null = null;
export function waterBowlKit() {
  if (kit) return kit;
  const profile = [[0, 0], [0.024, 0], [0.026, 0.006], [0.03, 0.009], [0.046, 0.022], [0.052, 0.033], [0.05, 0.035], [0.044, 0.026], [0.03, 0.014], [0, 0.011]];
  const bowl = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 20);
  bowl.deleteAttribute('uv');
  // the water: a blue disc, and a glint (a small white spot off its middle, a hair above it), in vertex colours
  const disc = new THREE.CircleGeometry(0.043, 18).rotateX(-Math.PI / 2).translate(0, 0.028, 0);
  const glint = new THREE.CircleGeometry(0.009, 8).rotateX(-Math.PI / 2).scale(1.6, 1, 1).translate(0.014, 0.0285, -0.012);
  const paint = (g: THREE.BufferGeometry, c: number) => {
    g.deleteAttribute('uv');
    const col = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g.index ? g.toNonIndexed() : g;
  };
  const water = mergeTwo(paint(disc, 0x5fa9cf), paint(glint, 0xffffff));
  kit = {
    bowl,
    water,
    gold: new THREE.MeshStandardMaterial({ color: THEME.goldLeaf, metalness: 0.8, roughness: 0.3, side: THREE.DoubleSide }),
    waterMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.1, emissive: 0x0c2a3a, emissiveIntensity: 0.6 }),
  };
  return kit;
}

/**
 * The jug water is drawn in at the release pond and poured from at a hall's table (供水): a gilt ewer some 19 cm tall,
 * round-bellied with a narrow neck and a flared lip, a spout rising from its shoulder toward +x and a handle opposite.
 * Its foot at y = 0. `water`: the water showing in its mouth when it's full. `spout`: the spout's tip, where it pours from;
 * `lip`: how high its mouth is; `grip`: where a hand holds it, on the far side of its handle.
 */
let jugKit: { jug: THREE.BufferGeometry; water: THREE.BufferGeometry; gold: THREE.MeshStandardMaterial; waterMat: THREE.MeshStandardMaterial; spout: THREE.Vector3; lip: number; grip: THREE.Vector3 } | null = null;
/** The jug's size: 1 is 19 cm tall (as it was first); a third more, beside chalices of 26 cm. */
const JUG = 1.35;
export function waterJugKit() {
  if (jugKit) return jugKit;
  const base = waterBowlKit();
  const body = new THREE.LatheGeometry([[0, 0], [0.036, 0], [0.038, 0.008], [0.032, 0.014], [0.05, 0.04], [0.062, 0.07], [0.058, 0.098], [0.038, 0.128], [0.026, 0.15], [0.027, 0.168], [0.037, 0.186], [0.033, 0.186], [0.022, 0.166], [0.022, 0.15]].map(([r, y]) => new THREE.Vector2(r * JUG, y * JUG)), 20);
  // the spout: a tapering tube from the shoulder up and out; the handle: most of a ring, from the belly to the neck
  const tip = new THREE.Vector3(0.108, 0.168, 0).multiplyScalar(JUG), from = new THREE.Vector3(0.05, 0.092, 0).multiplyScalar(JUG), axis = tip.clone().sub(from);
  const spout = new THREE.CylinderGeometry(0.008 * JUG, 0.015 * JUG, axis.length(), 8, 1, true);
  spout.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize())).translate((from.x + tip.x) / 2, (from.y + tip.y) / 2, 0);
  const handle = new THREE.TorusGeometry(0.045 * JUG, 0.007 * JUG, 6, 16, Math.PI * 1.39).rotateZ(0.96).translate(-0.062 * JUG, 0.1 * JUG, 0); // (its ends in the neck and the belly)
  const parts = [body, spout, handle].map((g) => (g.index ? g.toNonIndexed() : g));
  const jug = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const n = parts.reduce((a, g) => a + g.getAttribute(name).array.length, 0), arr = new Float32Array(n);
    let at = 0;
    for (const g of parts) arr.set(g.getAttribute(name).array as Float32Array, at), (at += g.getAttribute(name).array.length);
    jug.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  jug.computeBoundingSphere();
  const water = new THREE.CircleGeometry(0.03 * JUG, 14).rotateX(-Math.PI / 2).translate(0, 0.176 * JUG, 0);
  water.deleteAttribute('uv');
  const col = new THREE.Color(0x5fa9cf), a = new Float32Array(water.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) a.set([col.r, col.g, col.b], i);
  water.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return (jugKit = { jug, water: water.toNonIndexed(), gold: base.gold, waterMat: base.waterMat, spout: tip, lip: 0.186 * JUG, grip: new THREE.Vector3(-(0.062 + 0.045) * JUG, 0.1 * JUG, 0) });
}

/**
 * One of the seven chalices on a hall's table (供水): a gilt cup on a stem, 26 cm tall and 23 across (CHALICE times the
 * shape below: they were 12 cm, then 19, and still small on the table), its foot at y = 0. `water`: a disc of water a metre across at
 * y = 0, to be set in it (`surface`: where its top is, and how wide, at `fifths` full).
 */
const CHALICE = 2.2;
let chaliceKit: { cup: THREE.BufferGeometry; water: THREE.BufferGeometry; gold: THREE.MeshStandardMaterial; waterMat: THREE.MeshStandardMaterial; surface: (fifths: number) => { y: number; r: number } } | null = null;
export function waterChaliceKit() {
  if (chaliceKit) return chaliceKit;
  const base = waterBowlKit();
  const cup = new THREE.LatheGeometry([[0, 0], [0.034, 0], [0.036, 0.006], [0.016, 0.016], [0.01, 0.03], [0.01, 0.05], [0.017, 0.062], [0.044, 0.084], [0.052, 0.116], [0.049, 0.12], [0.042, 0.09], [0.015, 0.07], [0, 0.068]].map(([r, y]) => new THREE.Vector2(r * CHALICE, y * CHALICE)), 20);
  cup.deleteAttribute('uv');
  const paint = (g: THREE.BufferGeometry, c: number) => {
    g.deleteAttribute('uv');
    const col = new THREE.Color(c), a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) a.set([col.r, col.g, col.b], i);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g.index ? g.toNonIndexed() : g;
  };
  const water = mergeTwo(paint(new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2), 0x5fa9cf), paint(new THREE.CircleGeometry(0.2, 8).rotateX(-Math.PI / 2).scale(1.6, 1, 1).translate(0.32, 0.0006, -0.28), 0xffffff));
  // the cup's inside: from its floor (7 cm up, 1.5 cm wide) out to the lip (11.6 cm, 4.9 cm): full is a little under the lip
  const inside = [[0.07, 0.015], [0.09, 0.042], [0.112, 0.048]];
  const surface = (fifths: number) => {
    const y = 0.07 + (0.112 - 0.07) * Math.min(1, Math.max(0, fifths / 5));
    const i = y < inside[1][0] ? 0 : 1, k = (y - inside[i][0]) / (inside[i + 1][0] - inside[i][0]);
    return { y: y * CHALICE, r: (inside[i][1] + (inside[i + 1][1] - inside[i][1]) * k) * CHALICE };
  };
  return (chaliceKit = { cup, water, gold: base.gold, waterMat: base.waterMat, surface });
}

/** Two non-indexed geometries with the same attributes, one after the other. */
function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const x = a.getAttribute(name) as THREE.BufferAttribute, y = b.getAttribute(name) as THREE.BufferAttribute;
    const arr = new Float32Array(x.array.length + y.array.length);
    arr.set(x.array as Float32Array, 0);
    arr.set(y.array as Float32Array, x.array.length);
    g.setAttribute(name, new THREE.BufferAttribute(arr, x.itemSize));
  }
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// 取水: the table by the release pond (WATER_TABLE), its row of empty gilt bowls

const TABLE_LEN = 1.5, TABLE_DEPTH = 0.55, TABLE_H = 0.78, BOWLS = 7, BOWL_SCALE = 1; // (jugs now: the names are the bowls')
/** Where you stand to take a bowl: this far in front of the table (on its pond side). */
const STAND = 0.8;

/**
 * The table: dark wood under a red cloth hanging down its front with a gilt hem, seven empty gilt bowls in a row on
 * it and a big board on two posts behind it saying what it's for (in your language). Fixed scenery (build it in
 * staticBuild): only the bowls (instanced) and the board's writing stay apart. Faces away from the pond.
 */
type TableDef = (typeof WATER_TABLES)[number];
/** Every water table round the pond (fixed scenery: build inside staticBuild). */
export const buildWaterTables = (ctx: WorldContext) => WATER_TABLES.map((def) => ({ ...buildWaterTable(ctx, def), def }));

function buildWaterTable(ctx: WorldContext, def: TableDef) {
  const { x, z, yaw } = def, y = ctx.ground.heightAt(x, z);
  const g = new THREE.Group();
  g.name = 'waterTable';
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  const wood = mat(0x4e2e1e, { roughness: 0.6 }), red = mat(0xa3211a, { roughness: 0.85 }), gold = mat(THEME.goldLeaf, { metalness: 0.85, roughness: 0.28 });
  g.add(box(TABLE_LEN, 0.05, TABLE_DEPTH, wood, 0, TABLE_H - 0.05, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.06, TABLE_H + 0.05, 0.06, wood, sx * (TABLE_LEN / 2 - 0.07), -0.1, sz * (TABLE_DEPTH / 2 - 0.06)));
  g.add(
    box(TABLE_LEN + 0.03, 0.012, TABLE_DEPTH + 0.03, red, 0, TABLE_H, 0, false), // the cloth over the top…
    box(TABLE_LEN - 0.12, 0.46, 0.012, red, 0, TABLE_H - 0.45, TABLE_DEPTH / 2 + 0.012, false), // …hanging down the front
    box(TABLE_LEN - 0.12, 0.03, 0.016, gold, 0, TABLE_H - 0.45, TABLE_DEPTH / 2 + 0.013, false), // its gilt hem
  );
  // the sign: a big board on two posts behind the table, high enough to read from the path: 取水 / "Draw water", bold, in
  // your language (its writing redrawn when the language changes); the posts stand clear of the way round the table's ends
  const SW = 2.4, SH = 0.8, SY = 2.45, PX = 1.1, PZ = -TABLE_DEPTH / 2 - 0.1, POST_Z = PZ - 0.09; // (posts behind the board, not through it)
  for (const s of [-1, 1]) g.add(box(0.09, SY + SH / 2 + 0.08, 0.09, wood, s * PX, 0, POST_Z));
  const plate = nameBoard(() => t('water.sign'), { w: SW + 0.14, h: SH + 0.14, tone: 'lacquer', texW: 1024, texH: 340 });
  plate.position.set(0, SY, PZ + 0.0);
  g.add(plate);
  // the bowls, in a row along the table (one goes with whoever is carrying water)
  // (jugs, a row of seven, their spouts all one way: one goes with whoever is carrying water)
  const kit = waterJugKit(), bowls = new THREE.InstancedMesh(kit.jug, kit.gold, BOWLS), at: THREE.Matrix4[] = [];
  for (let i = 0; i < BOWLS; i++) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3((i - (BOWLS - 1) / 2) * 0.2, TABLE_H + 0.012, 0.03), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2 + (i % 2 ? 0.12 : -0.12)), new THREE.Vector3().setScalar(BOWL_SCALE)); // (spouts to the front: side by side they'd touch)
    bowls.setMatrixAt(i, m);
    at.push(m);
  }
  bowls.receiveShadow = true;
  bowls.computeBoundingSphere();
  g.add(bowls);
  ctx.scene.add(g);
  // in the way along its length (three circles: it's turned to face the pond)
  const ax = Math.cos(yaw), az = -Math.sin(yaw), fx = Math.sin(yaw), fz = Math.cos(yaw);
  for (const k of [-0.5, 0, 0.5]) ctx.collisions.addCircle(x + ax * k, z + az * k, 0.4);
  for (const s of [-1, 1]) ctx.collisions.addCircle(x + ax * s * PX + fx * POST_Z, z + az * s * PX + fz * POST_Z, 0.12); // the sign's posts
  return { bowls, at, stand: { x: x + fx * STAND, z: z + fz * STAND } };
}

// ---------------------------------------------------------------------------------------------------------------
// Drawing water: take a bowl, fill it at the pond, walk away with it

/**
 * One step of it: a walk (from → to), or a pose held facing `yaw`; `mid` runs halfway (or at `at` of the way through).
 * `fx`: what's done with the jug in the hand meanwhile: 'scoop' (bowed down to the water, it's tipped under, filled and
 * brought back up), 'stow' (it's put away: smaller and smaller in the hand, and gone into what you carry).
 */
interface Step { anim: Anim; seconds: number; from?: THREE.Vector3; to?: THREE.Vector3; yaw?: number; mid?: () => void; at?: number; low?: boolean; outro?: boolean; fx?: 'scoop' | 'stow' }
const WALK = 1.3, APPROACH = 2; // m/s: carefully with the jug; to the table first
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The yaw that faces `to` from `from` (the avatar looks along −z). */
const face = (from: THREE.Vector3, to: THREE.Vector3) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
const smooth = (k: number) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
/**
 * Scooping: kneeling, the jug hanging from the right hand (KNEELING), then bowed right down over the water with that
 * arm let down and out to it (SCOOPING; the other hand on the thigh); and how far the jug is tipped in the hand to
 * fill: past level, its mouth down into the water, its foot toward you and clear of it.
 */
// (KNEELING's legs are the kneel's own: sat back on the heels. SCOOPING's rise off them: the thighs nearer upright,
// the hips up and forward by as much as keeps the knees where they are and the shins flat behind; then the back goes
// down level and the arms hang from the shoulders, the left to the bank beside the jug. Leant out over the water, not
// folded down where he sits: sat on his heels and bowed, his head only came to the water's edge.)
const KNEELING = { hipY: 0.42, hipZ: 0, lThigh: 1.2, rThigh: 1.2, lShin: -2.7, rShin: -2.7, torso: 0.04, head: 0.08, rArm: 0.55, rArmZ: 0.16, rFore: 0.55, lArm: 0.5, lArmZ: -0.1, lFore: 1.1, lForeZ: 0 };
// (the back a little past level: risen off the heels the shoulders stand higher, and with it only level the jug's mouth stopped a centimetre short of the water)
// (the left arm back and out to the bank, bracing: hanging straight down like the right, its hand was in the water in front of the jug)
const SCOOPING = { hipY: 0.64, hipZ: -0.18, lThigh: 0.55, rThigh: 0.55, lShin: -2.05, rShin: -2.05, torso: 1.54, head: 0.0, rArm: 1.74, rArmZ: 0.05, rFore: 0.05, lArm: 1.14, lArmZ: -0.28, lFore: 0.1, lForeZ: 0 };
const SCOOP_TILT = 1.9;
/**
 * SCOOPING reaches the water from a bank 8 cm above it (the lowest there is: the mouth goes 6 cm under). The banks
 * stand up to 17 cm above: from there the mouth stopped short of the water, and the jug was tipped in the air. So the
 * back bows further the higher the bank (this much more a metre of it, the arm kept as upright as it was).
 */
const SCOOP_BANK = 0.08, SCOOP_BOW = 1.9;

/**
 * 取水 at a table by the release pond. You take a jug off the table by its handle, carry it in that hand to the
 * water's edge and kneel; then, bowed right down, you let it down into the pond, tip it under (rings spread on the
 * water), and bring it up full. You stand, and it's put away: it grows small in your hand and is gone, into what you
 * carry (the HUD's chip; one at a time, the server's count), to pour into a hall's seven chalices (offerings.ts) or
 * pour away. You walk on with your hands free: the jug is shown again only when it's poured.
 * The jug never leaves your hand till then. (For a while it went of itself: it floated out over the water and dipped,
 * while you bowed with empty hands; before that it was a bowl, filled with a prostration's poses and carried before
 * you in both hands until it was offered.)
 * A short cinematic: the camera watches from the side while it runs (as Garuda's, see garudaFlags.ts). Others see you
 * kneel and bow with the jug in your hand; the reach down to the water is drawn for you alone.
 */
export class WaterTable {
  private steps: Step[] = [];
  private step = -1;
  private t = 0;
  private midDone = false;
  private pos = new THREE.Vector3();
  private yaw = 0;
  /** What the hands hold during it: 0 nothing, 1 an empty jug, 2 a jug of water. */
  private bowl: 0 | 1 | 2 = 0;
  /** A jug is off the table (from when you take it; and while you carry one, after). */
  private taken = false;
  private tableBowlOut = false;
  /** The rings on the water where the jug goes under. */
  private rings: THREE.Mesh[] = [];
  private shoreYaw = 0;
  private sounded = false;
  private reach = {} as Record<keyof typeof KNEELING, number>;
  /** How much further the back bows at this bank to reach the water (see SCOOP_BOW). */
  private bowMore = 0;
  private camAt = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private shotLook = new THREE.Vector3();
  private camFresh = false;
  private hidden = new THREE.Matrix4();
  private v1 = new THREE.Vector3();
  /** Called as it starts (put away beads, stop circling…). */
  onStart: () => void = () => {};

  /** The table you drew water at last (its jug is the one out while you carry it). */
  private table: ReturnType<typeof buildWaterTables>[number];

  constructor(private ctx: WorldContext, private net: NetClient, private player: LocalPlayer, private hud: Hud, private offerings: Offerings, private tables: ReturnType<typeof buildWaterTables>) {
    this.table = tables[0];
    tables.forEach((table, i) => ctx.interactions.add({
      id: `water-table-${i}`, x: table.stand.x, z: table.stand.z, radius: 1.4,
      prompt: () => (this.active ? null : !account.current ? { text: t('account.needed'), busy: true } : this.offerings.water >= cap(WATER_CARRY_MAX) ? { text: t('prompt.carryingWater'), busy: true } : { text: t('prompt.drawWater') }),
      onInteract: () => this.start(i),
    }));
    hud.onPourWater = () => {
      net.pourWater();
      hud.toast(t('water.poured'));
    };
    this.hidden.makeScale(0, 0, 0).copyPosition(this.table.at[Math.floor(BOWLS / 2)]);
    // the jug in your hand, made now (hidden) so its shaders compile with the rest at the start
    player.avatar.holdBowl(1);
    player.avatar.holdBowl(0);
    const ringMat = () => new THREE.MeshBasicMaterial({ color: 0xdff2fb, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    this.rings = [0, 1].map(() => {
      const r = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2), ringMat());
      r.visible = false;
      return r;
    });
    ctx.scene.add(...this.rings);
  }

  get active() {
    return this.step >= 0;
  }

  /**
   * What your hands hold: 0 nothing, 1 an empty jug, 2 a jug of water. Only while drawing it: once it's put away you
   * carry it unseen (it's in the HUD's chip), your hands free, and others see none either.
   */
  get held(): 0 | 1 | 2 {
    return this.active ? this.bowl : 0;
  }

  private start(i: number) {
    const p = this.player;
    if (this.active || p.mode !== 'free' || this.offerings.water >= cap(WATER_CARRY_MAX)) return;
    if (this.tableBowlOut) (this.table.bowls.setMatrixAt(Math.floor(BOWLS / 2), this.table.at[Math.floor(BOWLS / 2)]), (this.table.bowls.instanceMatrix.needsUpdate = true), (this.tableBowlOut = false));
    this.table = this.tables[i];
    this.hidden.makeScale(0, 0, 0).copyPosition(this.table.at[Math.floor(BOWLS / 2)]);
    this.onStart();
    const { x, z, yaw } = this.table.def;
    const tablePos = new THREE.Vector3(x, 0, z), front = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const stand = tablePos.clone().addScaledVector(front, STAND), C = new THREE.Vector3(POND.x, 0, POND.z);
    // the shore: the nearest of the pond's edge to where you take the jug, just clear of its stones (and of anything there)
    const out = stand.clone().sub(C).normalize(), q = { x: C.x + out.x * (POND.radius + 0.6), z: C.z + out.z * (POND.radius + 0.6) };
    this.ctx.collisions.resolve(q, 0.32);
    const shore = new THREE.Vector3(q.x, 0, q.z), here = new THREE.Vector3(p.pos.x, 0, p.pos.z);
    this.shoreYaw = face(shore, C);
    this.bowMore = SCOOP_BOW * Math.min(0.12, Math.max(0, this.ctx.ground.heightAt(shore.x, shore.z) - POND_LEVEL - SCOOP_BANK));
    const steps: Step[] = [];
    if (here.distanceTo(stand) > 0.15) steps.push({ anim: 'walk', seconds: here.distanceTo(stand) / APPROACH, from: here, to: stand });
    steps.push(
      { anim: 'idle', seconds: 0.35, yaw: face(stand, tablePos) }, // to the table
      { anim: 'reach', seconds: 1.1, yaw: face(stand, tablePos), mid: () => ((this.bowl = 1), (this.taken = true)) }, // take a jug off it, by its handle
    );
    // to the shore: straight there if the pond is in front of the table, else round the nearer end of it (the table faces
    // away from the pond: you come to it from the path, then walk round it to the water)
    const route = [stand];
    if (front.dot(C.clone().sub(tablePos)) < 0) {
      const along = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), s = Math.sign(along.dot(shore.clone().sub(tablePos))) || 1, end = TABLE_LEN / 2 + 0.7;
      route.push(tablePos.clone().addScaledVector(along, s * end).addScaledVector(front, STAND), tablePos.clone().addScaledVector(along, s * end).addScaledVector(front, -(TABLE_DEPTH / 2 + 0.6)));
    }
    route.push(shore);
    steps.push({ anim: 'idle', seconds: 0.5, yaw: face(stand, route[1]) }); // turn to go
    for (let i = 1; i < route.length; i++) steps.push({ anim: 'walk', seconds: Math.max(0.3, route[i - 1].distanceTo(route[i]) / WALK), from: route[i - 1], to: route[i] });
    steps.push(
      { anim: 'kneel', seconds: 0.9, yaw: this.shoreYaw }, // kneel at the water's edge, the jug in your hand
      { anim: 'kneelBow', seconds: 4.2, yaw: this.shoreYaw, low: true, fx: 'scoop', at: 0.5, mid: () => ((this.bowl = 2), this.net.drawWater()) }, // bowed right down: it's let into the water, tipped under, and brought up full
      { anim: 'kneel', seconds: 0.6, yaw: this.shoreYaw }, // upright again
      { anim: 'idle', seconds: 0.7, yaw: this.shoreYaw }, // stand
      { anim: 'idle', seconds: 0.9, yaw: face(shore, tablePos), outro: true, fx: 'stow' }, // turn away; the jug is put away
    );
    this.steps = steps;
    this.step = 0;
    this.t = 0;
    this.midDone = false;
    this.bowl = 0;
    this.taken = false;
    this.sounded = false;
    this.pos.copy(here);
    this.yaw = p.yaw;
    p.anchor(here.x, p.pos.y, here.z, p.yaw, 'ritual', 'idle'); // (its own steps from here: no walking off, nothing else started)
    // the camera: off to one side of the way from the table to the water, whichever side is clear
    const mid = stand.clone().lerp(shore, 0.5), along = shore.clone().sub(stand).normalize(), side = new THREE.Vector3(-along.z, 0, along.x);
    const spots = [1, -1].map((s) => mid.clone().addScaledVector(side, 3.4 * s).addScaledVector(along, -0.9));
    const blocked = (v: THREE.Vector3) => {
      const c = { x: v.x, z: v.z };
      this.ctx.collisions.resolve(c, 0.6);
      return Math.hypot(c.x - v.x, c.z - v.z);
    };
    this.camAt.copy(blocked(spots[0]) <= blocked(spots[1]) ? spots[0] : spots[1]);
    this.camAt.y = this.ctx.ground.heightAt(this.camAt.x, this.camAt.z) + 1.5;
    this.camFresh = true;
    this.ctx.interactions.enabled = false;
  }

  private finish() {
    this.step = -1;
    this.steps = [];
    this.bowl = 0;
    this.rings.forEach((r) => (r.visible = false));
    const a = this.player.avatar;
    a.poseOverride = null;
    a.jugTilt = 0;
    a.jugScale = 1;
    this.player.release();
    this.ctx.interactions.enabled = true;
    if (this.offerings.water) this.hud.toast(t('water.drawn'), 4000);
  }

  /** What's done with the jug in the hand, `k` of the way through its step. */
  private handle(fx: NonNullable<Step['fx']>, k: number) {
    const a = this.player.avatar;
    if (fx === 'stow') { // put away: smaller and smaller in the hand, and gone
      a.jugScale = 1 - smooth(k);
      if (k >= 1) (this.bowl = 0), (a.jugScale = 1);
      return;
    }
    // down to the water (0–0.3), the jug tipped under and filling (0.3–0.62), righted (to 0.72), and up again (0.7–1)
    const down = k < 0.3 ? smooth(k / 0.3) : k < 0.7 ? 1 : 1 - smooth((k - 0.7) / 0.3);
    for (const key in KNEELING) {
      const q = key as keyof typeof KNEELING, to = SCOOPING[q] + (q === 'torso' || q === 'rArm' || q === 'lArm' ? this.bowMore : 0); // (the arms with the back: they keep their own slant as it bows further)
      this.reach[q] = KNEELING[q] + (to - KNEELING[q]) * down;
    }
    a.poseOverride = this.reach;
    a.jugTilt = SCOOP_TILT * (k < 0.26 ? 0 : k < 0.38 ? smooth((k - 0.26) / 0.12) : k < 0.6 ? 1 : 1 - smooth((k - 0.6) / 0.12));
    // rings on the water where its mouth goes under, one after the other, while it fills
    const mouth = a.jugMouth(this.v1);
    this.rings.forEach((r, i) => {
      const t = (k - 0.33 - i * 0.08) / 0.3;
      r.visible = !!mouth && t > 0 && t < 1;
      if (!r.visible) return;
      r.position.set(mouth!.x, POND_LEVEL + 0.012, mouth!.z);
      r.scale.setScalar(0.12 + 0.7 * t);
      (r.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - t);
    });
    if (k >= 0.33 && !this.sounded) (this.sounded = true), pourSound(1.1);
    if (k >= 1) (a.poseOverride = null), (a.jugTilt = 0);
  }

  update(dt: number) {
    // the table's jugs: one fewer while yours is out (from its lifting off, and for as long as you carry it)
    const out = (this.active && this.taken) || this.offerings.water > 0;
    if (out !== this.tableBowlOut) {
      this.tableBowlOut = out;
      const i = Math.floor(BOWLS / 2);
      this.table.bowls.setMatrixAt(i, out ? this.hidden : this.table.at[i]);
      this.table.bowls.instanceMatrix.needsUpdate = true;
    }
    if (!this.active) return;
    const s = this.steps[this.step], p = this.player;
    this.t += dt;
    const k = Math.min(1, this.t / s.seconds);
    let speed = 0;
    if (s.from && s.to) {
      this.pos.lerpVectors(s.from, s.to, k);
      if (s.from.distanceTo(s.to) > 0.05) this.yaw += wrap(face(s.from, s.to) - this.yaw) * (1 - Math.exp(-dt * 10));
      speed = k < 1 ? s.from.distanceTo(s.to) / s.seconds : 0;
    } else if (s.yaw !== undefined) this.yaw += wrap(s.yaw - this.yaw) * (1 - Math.exp(-dt * 7));
    if (!this.midDone && k >= (s.at ?? 0.5)) {
      this.midDone = true;
      s.mid?.();
    }
    p.puppet(dt, this.pos.x, this.ctx.ground.heightAt(this.pos.x, this.pos.z), this.pos.z, this.yaw, speed, false, s.anim === 'walk' ? 'idle' : s.anim);
    if (s.fx) this.handle(s.fx, k);
    if (k >= 1) {
      this.t = 0;
      this.midDone = false;
      if (++this.step >= this.steps.length) this.finish();
    }
  }

  /** After the camera rig has placed the camera: while it runs, the side shot instead (eased in, and back out at the end). */
  applyCamera(camera: THREE.Camera, dt: number) {
    if (!this.active) return;
    if (this.camFresh) {
      this.camFresh = false;
      this.camPos.copy(camera.position);
      this.camLook.copy(camera.position).add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(5));
    }
    const s = this.steps[this.step], P = this.player.pos;
    if (s.outro) { // (back to where the rig would have it, so letting go doesn't jump)
      this.shotLook.copy(camera.position).add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(5));
      this.camPos.lerp(camera.position, 1 - Math.exp(-dt * 3));
    } else {
      this.shotLook.set(P.x, P.y + (s.low ? 0.45 : 1.0), P.z);
      this.camPos.lerp(this.camAt, 1 - Math.exp(-dt * 2.5));
    }
    this.camLook.lerp(this.shotLook, 1 - Math.exp(-dt * 4));
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
  }
}
