import * as THREE from 'three';
import { FLAG_COLOURS, FLAG_LINES_N, flagLine } from '../../../shared/flagRing';
import { FLAG_TABLES, GREAT_STUPA } from '../config/layout';
import type { WorldContext } from '../core/context';
import { glowTexture } from '../core/textures';
import { t } from '../i18n';
import type { NetClient } from '../net/netClient';
import type { LocalPlayer } from '../player/localPlayer';
import { h } from '../ui/dom';
import type { Hud } from '../ui/hud';
import type { FlagRing } from '../world/flagRing';
import { buildGaruda, type Garuda } from '../world/garuda';
import { buildGarudaModel, garudaModelReady, preloadGarudaModel } from '../world/garudaModel';
import { TABLE_BELL, flagTableFrame, type FlagTableFrame } from '../buildings/hut';
import { bell as bellSound, loadWings, wingBeat } from '../audio/sfx';
import { isReserved } from '../world/zones';
import { FLAGS_PER_DAY } from '../../../shared/protocol';
import { account } from '../ui/account';

type Phase = 'ring' | 'light' | 'circle' | 'descend' | 'approach' | 'snatch' | 'carry' | 'hang' | 'leave' | 'outro';
/** Garuda's going: in what share of the 'leave' flight he reaches the light and is gone into it (it flares, then fades, in the rest). */
const LEAVE_IN = 0.72;
const SECONDS: Record<Phase, number> = { ring: 4.6, light: 2.6, circle: 6.4, descend: 3.2, approach: 2.6, snatch: 1.8, carry: 0, hang: 2.2, leave: 3.4, outro: 1.3 };
const NEXT: Record<Phase, Phase | null> = { ring: 'light', light: 'circle', circle: 'descend', descend: 'approach', approach: 'snatch', snatch: 'carry', carry: 'hang', hang: 'leave', leave: 'outro', outro: null };
/** The camera's stand for the light and the circles: this far on from where you stand, toward the temples (m). */
const EYE_OUT = 9;
/** The light, straight up over it (m above where you stand); the circles round under it, this wide, coming down to LOW. */
const LIGHT_UP = 46, CIRCLE_R = 11, CIRCLE_LOW = 35;
/** How many times round he flies under the light (at the same speed whatever the number: SECONDS.circle goes with it). */
const CIRCLE_TURNS = 1.5;
/** His speed round it (m/s), and the light's before him: it's going round from the first. */
const CIRCLE_SPEED = (CIRCLE_R * 2 * Math.PI * CIRCLE_TURNS) / 6.4;
/** His lean as he comes down to you: 30° off upright (rad). */
const LEAN = Math.PI / 6;
/** The ringing: three pulls on the cord (when each starts, s into the ring), each striking at its bottom PULL_DOWN later; the
 * cord taken in hand by then, let go after. */
const PULLS = [1.45, 2.4, 3.35], PULL_DOWN = 0.28, TAKE = [0.75, 1.05], LET_GO = 3.85;
/** How much longer the light may wait for the model to arrive (s) before the drawn Garuda comes instead. */
const MODEL_WAIT = 6;
const G_SCALE = 2.3; // (Garuda, a little over twice a person's height)
const WALK = 2.4; // (m/s, out onto the grass)
const UP = new THREE.Vector3(0, 1, 0), XA = new THREE.Vector3(1, 0, 0);
const ease = (k: number) => k * k * (3 - 2 * k);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const bez3 = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, k: number, out: THREE.Vector3) => {
  const u = 1 - k;
  return out.copy(a).multiplyScalar(u * u * u).addScaledVector(b, 3 * u * u * k).addScaledVector(c, 3 * u * k * k).addScaledVector(d, k * k * k);
};

/**
 * 風馬旗 at the table hut: write a prayer on the back of a flag (it isn't kept: no one can read it once it's hung)
 * and choose its colour; then Garuda takes it from your raised hand with his feet and hangs it on the ring of lines
 * round the temples (where it stays, for everyone). A cinematic, the camera the ceremony's while it runs:
 *  · at the table you take the bell's cord and ring the bell over it, three pulls, three strikes; the camera pans up to the sky, and you
 *    walk out onto the grass with your flag;
 *  · looking up from the grass a little way off, a light going round overhead grows bright, and Garuda takes shape in it
 *    as it goes, already flying, the light staying with him as a glow; he flies a circle and a half, the camera following;
 *  · he dives off the circle and comes down toward you, leaning 30° off upright, the camera (staying where it was)
 *    watching him come;
 *  · the hand-over, slowing as he reaches you: from behind you and to one side, slanting up to his face, the flag going
 *    from your raised hand to his talons;
 *  · with it to its place on the lines, the camera following well behind him: flat out, then upright as he comes to it;
 *    he hangs it with his talons, and flies off at 45° up into a light, and is gone.
 */
export class GarudaFlags {
  private panel: HTMLElement;
  private phase: Phase | null = null;
  private t = 0;
  private garuda: Garuda | null = null;
  private light: THREE.Sprite;
  private held: THREE.Mesh | null = null;
  private color = 0;
  private target: [number, number] | null = null;
  private waited = 0;
  // the visitor: a way out onto the grass (round the hut's posts and the poles), walked while Garuda comes
  private path: THREE.Vector3[] = [];
  private walked = 0;
  private pathLen = 0;
  private pYaw = 0;
  private spot = new THREE.Vector3();
  private arrived = false;
  // Garuda: where he comes from, the leg he's flying (a cubic's four points), his posture
  private far = new THREE.Vector3();
  private toTemple = new THREE.Vector3();
  /** The camera's stand for the light, the circles and the start of his descent. */
  private eye = new THREE.Vector3();
  private lightHold = 0;
  /** Time since he started down (the descent and the approach are one flight, slowing to you). */
  private down = 0;
  /** How far along the carry's route its last leg starts (from there he comes upright onto the line). */
  private carryUpright = 1;
  /** Where round the circle the light (and then he) is (rad): going round from the light's first moment; the descent leaves it along its tangent. */
  private circleA = 0;
  private circlePoint(a: number, height: number) {
    const side = this.tmp.set(-this.toTemple.z, 0, this.toTemple.x);
    return new THREE.Vector3().copy(this.eye).addScaledVector(this.toTemple, CIRCLE_R * Math.cos(a)).addScaledVector(side, CIRCLE_R * Math.sin(a)).setY(this.spot.y + height);
  }
  /** His aura's sprites: faded as the camera comes close (one big glow, from a metre away it would fill the picture). */
  private auras: THREE.Sprite[] = [];
  // each flag table's bell (TABLE_BELL): its pivot on the beam, its clapper (where the cord hangs from), the cord; and
  // the table you're at (its frame, its bell's parts: see useStation)
  private stations: { frame: FlagTableFrame; pivot: THREE.Group; clapper: THREE.Object3D; cord: THREE.Mesh; knob: THREE.Mesh }[] = [];
  private bellPivot!: THREE.Group;
  /** The hut you're at (its index in FLAG_TABLES), and the huts someone else's Garuda is coming from now (one at each). */
  private st = 0;
  private busy = new Set<number>();
  private clapper!: THREE.Object3D;
  private cord!: THREE.Mesh;
  /** When the bell was struck (on its own clock, bellT): it swings and its clapper bounces from each. */
  private strikes: number[] = [];
  private rung = 0;
  private bellT = 0;
  private knob: THREE.Mesh | null = null;
  /** His wingbeats' sound: a beat each 1.4 s, louder the nearer the camera (`flying`: he's out of the light). */
  private flying = false;
  private beatT = 0;
  private beatsHeard = -1;
  private ringFrom = new THREE.Vector3();
  private ringSpot = new THREE.Vector3();
  private ringYaw = 0;
  private hutFrame!: FlagTableFrame;
  private legs: THREE.Vector3[] = [];
  private route: THREE.CurvePath<THREE.Vector3> | null = null;
  private carryLen = 0;
  private hang = new THREE.Vector3();
  private slot = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  private flagFrom = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: 1 };
  private gPrev = new THREE.Vector3();
  private gYaw = 0;
  private gLevel = 0;
  private gRoll = 0;
  private gDive = 0;
  private gPitch = 0;
  private carryK = 0;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private v = new THREE.Vector3();
  /** His velocity, smoothed (a frame's own is jumpy: turned straight by it, he twitched). */
  private vs = new THREE.Vector3();
  private qa = new THREE.Quaternion();
  private qb = new THREE.Quaternion();
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camFresh = false;
  /** Prayer flags you may still hang today, and when the next frees up (ms epoch) if none. */
  private flagsLeft = FLAGS_PER_DAY;
  private flagsNext = 0;
  private dayNote() {
    const when = this.flagsNext ? new Date(this.flagsNext).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    return t('flag.day', { when });
  }
  /** Called when a flag has been hung (for merit). */
  onHung: () => void = () => {};

  constructor(private ctx: WorldContext, private net: NetClient, private player: LocalPlayer, private hud: Hud, private ring: FlagRing) {
    this.panel = h('div', { class: 'wish-overlay hidden', onclick: (e: MouseEvent) => e.target === this.panel && this.close() });
    document.body.appendChild(this.panel);
    this.light = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xfff1c8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.light.visible = false;
    this.light.renderOrder = 5;
    const core = new THREE.Sprite(this.light.material); // (a hot middle: the light bright, not just a haze)
    core.scale.setScalar(0.3);
    this.light.add(core);
    ctx.scene.add(this.light);
    // each flag table: its bell, on its beam (buildings/hut.ts builds the beams), a small bronze bell with a red cord from
    // its clapper; and in front of the table, giving a flag
    FLAG_TABLES.forEach((_, i) => {
      this.stations.push(this.buildBell(flagTableFrame(ctx, i)));
      this.useStation(i);
      this.placeCord(0); // (hanging still)
      const [ix, iz] = this.hutFrame.toWorld(0, 0.15);
      ctx.interactions.add({ id: i ? `garuda-flags-${i}` : 'garuda-flags', x: ix, z: iz, radius: 1.5, prompt: () => (this.active ? null : { text: t(this.busy.has(i) ? 'flag.busyPrompt' : 'flag.prompt') }), onInteract: () => this.open(i) });
    });
    this.useStation(0);
    net.on('flag', (line, slot, color, by) => (by === net.id && this.phase ? (this.target = [line, slot]) : ring.hang(line, slot, color)));
    net.on('flagGone', (line, slot) => ring.take(line, slot)); // (a month after it was hung)
    // FLAGS_PER_DAY a person in any 24 hours (the server keeps count): how many are left, and when the next frees up
    net.on('welcome', (msg) => ((this.flagsLeft = msg.flagsLeft ?? FLAGS_PER_DAY), (this.flagsNext = msg.flagsNext ?? 0), (this.busy = new Set(msg.flagStations ?? []))));
    net.on('flagStation', (st, busy) => (busy ? this.busy.add(st) : this.busy.delete(st)));
    net.on('flagsLeft', (left, next) => ((this.flagsLeft = left), (this.flagsNext = next)));
    net.on('flagDenied', (reason, next) => {
      if (reason === 'day' || (reason as string) === 'week') (this.flagsLeft = 0), (this.flagsNext = next ?? this.flagsNext);
      if (this.phase !== null || this.target === null) this.finish(); // (Garuda turns back: the flag wasn't taken)
      this.hud.toast(reason === 'day' || (reason as string) === 'week' ? this.dayNote() : (reason as string) === 'verify' ? t('account.verifyFirst') : t(reason === 'login' ? (account.current ? 'account.relinking' : 'flag.login') : reason === 'full' ? 'flag.full' : reason === 'station' ? 'flag.busy' : 'flag.slow'), 5000);
    });
  }

  get active() {
    return this.phase !== null;
  }

  /** The table you're at: its frame and its bell's parts, for the ceremony. */
  private useStation(i: number) {
    this.st = i;
    const st = this.stations[i];
    this.hutFrame = st.frame;
    this.bellPivot = st.pivot;
    this.clapper = st.clapper;
    this.cord = st.cord;
    this.knob = st.knob;
  }

  /** A table's bell: hung by a short rod from its beam, swinging in the table's frame (about its x axis: toward you and away). */
  private buildBell(H: FlagTableFrame) {
    const [bx, bz] = H.toWorld(TABLE_BELL.lx, TABLE_BELL.lz), top = H.floor + 2.34; // (the beam's underside)
    const bronze = new THREE.MeshStandardMaterial({ color: 0x6e5230, metalness: 0.8, roughness: 0.38, side: THREE.DoubleSide });
    const p = new THREE.Group(), clapper = new THREE.Object3D();
    p.position.set(bx, top, bz);
    p.rotation.order = 'YXZ';
    p.rotation.y = H.yaw;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 6).translate(0, -0.05, 0), bronze);
    const prof = [[0.14, 0], [0.135, 0.015], [0.12, 0.05], [0.112, 0.12], [0.108, 0.22], [0.103, 0.29], [0.09, 0.33], [0.06, 0.355], [0, 0.36]].map(([r, y]) => new THREE.Vector2(r, y));
    const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 28).translate(0, -0.46, 0), bronze); // (its mouth 1.88 m over the floor, a metre clear of the table)
    const bands = [0.12, 0.26].map((y) => new THREE.Mesh(new THREE.TorusGeometry(0.111, 0.006, 6, 28).rotateX(Math.PI / 2).translate(0, y - 0.46, 0), bronze));
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8).translate(0, -0.41, 0), bronze); // (the clapper, inside the mouth)
    clapper.position.set(0, -0.43, 0);
    for (const m of [rod, body, ...bands, knob]) (m.castShadow = true), p.add(m);
    p.add(clapper);
    this.ctx.scene.add(p);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 5).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xa8231a, roughness: 0.8 }));
    const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.09, 8).translate(0, -0.045, 0), cord.material);
    cord.add(tassel); // (at the cord's lower end: see placeCord)
    tassel.position.y = 0;
    this.ctx.scene.add(cord);
    return { frame: H, pivot: p, clapper, cord, knob };
  }
  /** The cord: from the clapper down to its end (hanging, or `grab` of the way to your hand). */
  private placeCord(grab: number) {
    this.bellPivot.updateMatrixWorld(true);
    const a = this.clapper.getWorldPosition(new THREE.Vector3()), end = a.clone().add(new THREE.Vector3(0, -0.55, 0));
    if (grab > 0) end.lerp(this.player.avatar.rightHand.getWorldPosition(new THREE.Vector3()), grab);
    const d = a.clone().sub(end), len = Math.max(0.05, d.length());
    this.cord.position.copy(end);
    this.cord.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
    this.cord.scale.set(1, len, 1);
    (this.cord.children[0] as THREE.Mesh).scale.set(1, 1 / len, 1); // (the tassel keeps its size)
  }
  /** The bell after each strike: a little more swing (toward you: the cord pulls its clapper your way), dying away; its
   * clapper knocked against the near rim and back. */
  private swingBell(dt: number) {
    if (!this.strikes.length) return;
    this.bellT += dt;
    let swing = 0, knock = 0;
    for (const at of this.strikes) {
      const s = this.bellT - at;
      swing += 0.13 * Math.exp(-s / 1.4) * Math.sin((2 * Math.PI * s) / 1.15);
      knock += 0.075 * Math.exp(-s * 9);
    }
    this.bellPivot.rotation.x = swing;
    if (this.knob) this.knob.position.z = knock;
    if (this.bellT - this.strikes[this.strikes.length - 1] > 7) (this.strikes = []), (this.bellPivot.rotation.x = 0), this.knob && (this.knob.position.z = 0);
  }

  private close() {
    this.panel.classList.add('hidden');
  }

  /** The form: the prayer (kept by no one), the flag's colour, and giving it to Garuda. */
  private open(station = 0) {
    if (!account.current) return this.hud.toast(t('flag.login'), 5000); // (prayer flags need an account: signing in is on the start screen)
    if (account.unverified) return this.hud.toast(t('account.verifyFirst'), 5000);
    if (this.flagsLeft <= 0) return this.hud.toast(this.dayNote(), 5000); // (today's flag given: say when the next one can go up)
    if (this.active) return;
    if (this.busy.has(station)) return this.hud.toast(t('flag.busy'), 5000); // (one Garuda a hut: another's is on his way from here)
    this.useStation(station); // (the table you're at: its bell, where you walk out from)
    void preloadGarudaModel(); // (while you write: he's a few MB)
    loadWings(); // (and his wingbeats)
    let color = 0;
    const text = h('textarea', { class: 'wish-input wish-text', maxlength: '200', placeholder: t('flag.text'), rows: '5' }) as HTMLTextAreaElement;
    const swatches = FLAG_COLOURS.map((c, i) =>
      h('button', {
        class: `wish-swatch${i === 0 ? ' on' : ''}`,
        style: `background:#${c.toString(16).padStart(6, '0')}`,
        onclick: (e: MouseEvent) => {
          color = i;
          swatches.forEach((b) => b.classList.remove('on'));
          (e.currentTarget as HTMLElement).classList.add('on');
        },
      }),
    );
    const give = () => {
      if (!text.value.trim()) return this.hud.toast(t('flag.empty'));
      this.close();
      this.start(color);
    };
    this.panel.replaceChildren(
      h('div', { class: 'wish-card' },
        h('div', { class: 'wish-heading', i18n: 'flag.heading' }),
        h('div', { class: 'wish-note', i18n: 'flag.note' }),
        h('div', { class: 'wish-note flag-left' }, t('flag.left', { n: this.flagsLeft })),
        text,
        h('div', { class: 'wish-swatches' }, ...swatches),
        h('div', { class: 'wish-actions' },
          h('button', { class: 'pill-btn', i18n: 'wish.cancel', onclick: () => this.close() }),
          h('button', { class: 'primary-btn', i18n: 'flag.give', onclick: give }),
        ),
      ),
    );
    this.panel.classList.remove('hidden');
    text.focus();
  }

  /** Begin: the light far off and Garuda out of it, while you walk out onto open grass with the flag in hand. */
  private start(color: number) {
    const p = this.player;
    this.color = color;
    this.target = null;
    this.waited = 0;
    if (!this.net.flagHang(color, this.st)) this.target = this.ring.freeSlot(); // (offline: place it ourselves)
    // first to the table, to ring the bell (just before the bench, facing it); then out onto the grass from there
    const [rx, rz] = this.hutFrame.toWorld(0.15, 0.6);
    this.ringFrom.copy(p.pos);
    this.rung = 0;
    this.ringSpot.set(rx, this.hutFrame.floor, rz);
    this.ringYaw = Math.atan2(Math.round(Math.sin(this.hutFrame.yaw)), Math.round(Math.cos(this.hutFrame.yaw))); // (facing in, toward the table)
    this.path = this.planWalk(this.ringSpot);
    this.spot.copy(this.path[this.path.length - 1]);
    this.spot.y = this.ctx.ground.heightAt(this.spot.x, this.spot.z);
    this.pathLen = 0;
    for (let i = 1; i < this.path.length; i++) this.pathLen += this.path[i - 1].distanceTo(this.path[i]);
    this.walked = 0;
    this.arrived = this.pathLen < 0.05;
    this.pYaw = p.yaw;
    // the camera's stand a little way on toward the temples, and the light straight up over it
    this.toTemple.set(GREAT_STUPA.x - this.spot.x, 0, GREAT_STUPA.z - this.spot.z).normalize();
    this.pickEye();
    this.far.copy(this.eye).setY(this.spot.y + LIGHT_UP);
    this.lightHold = 0;
    void preloadGarudaModel();
    this.ctx.interactions.enabled = false;
    this.go('ring');
    this.applyFrame();
    this.camFresh = true; // (cut straight to the first shot: see applyCamera)
  }

  /** The camera's stand for the light and the circles: EYE_OUT from where you'll stand, toward the temples if that's
   * open, else the nearest way round that is (not under a flag hut's roof: at the north lawns' huts, toward the temples
   * could be; clear of trunks and posts). And the side the hand-over's camera takes: the one further from the huts. */
  private pickEye() {
    const base = Math.atan2(this.toTemple.x, this.toTemple.z), nearHut = (x: number, z: number) => Math.min(...FLAG_TABLES.map((t) => Math.hypot(x - t.x, z - t.z)));
    let a = base;
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5]) {
      const b = base + k * 0.6, x = this.spot.x + Math.sin(b) * EYE_OUT, z = this.spot.z + Math.cos(b) * EYE_OUT;
      if (nearHut(x, z) > 6.5 && this.free(x, z, 1.2)) { a = b; break; }
    }
    this.eye.set(this.spot.x + Math.sin(a) * EYE_OUT, 0, this.spot.z + Math.cos(a) * EYE_OUT);
    this.eye.y = this.ctx.ground.heightAt(this.eye.x, this.eye.z) + 1.2;
    const side = new THREE.Vector3(-this.toTemple.z, 0, this.toTemple.x), at = (sg: number) => this.spot.clone().addScaledVector(this.toTemple, -5).addScaledVector(side, 3.5 * sg);
    this.handSide = nearHut(at(1).x, at(1).z) >= nearHut(at(-1).x, at(-1).z) ? 1 : -1;
  }
  /** Which side of you the hand-over's camera stands (+1: `side` of the temples' way, as the circles turn). */
  private handSide = 1;

  private free(x: number, z: number, r: number) {
    const q = { x, z };
    this.ctx.collisions.resolve(q, r);
    return Math.hypot(q.x - x, q.z - z) < 0.005;
  }
  /** Can you walk straight from a to b? (`fromStart`: not minding what's within half a metre of a, where you stand.) */
  private clear(a: THREE.Vector3, b: THREE.Vector3, fromStart: boolean) {
    const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / 0.25));
    for (let i = 0; i <= n; i++) {
      if (fromStart && (i / n) * L < 0.5) continue;
      if (!this.free(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, 0.42)) return false;
    }
    return true;
  }
  /** How far (x, z) is from the nearest of the ring's lines (Garuda's wings want room under them). */
  private lineGap(x: number, z: number) {
    let best = Infinity;
    for (let i = 0; i < FLAG_LINES_N; i++) {
      const [[ax, az], [bx, bz]] = flagLine(i), dx = bx - ax, dz = bz - az, k = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.hypot(x - ax - dx * k, z - az - dz * k));
    }
    return best;
  }
  /**
   * Where to stand and how to get there: open grass near the hut, clear all round (of trees, posts and the ring's
   * lines), reached by the shortest way round anything in between (through a few points round the hut).
   */
  private planWalk(at: THREE.Vector3): THREE.Vector3[] {
    const from = new THREE.Vector3(at.x, 0, at.z), spots: THREE.Vector3[] = [];
    for (const [r, room] of [[9, 4], [12, 4], [15, 4], [18, 4], [12, 2.5], [18, 2.5]] as const) for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, x = this.hutFrame.x + Math.sin(a) * r, z = this.hutFrame.z + Math.cos(a) * r;
      if (!isReserved(x, z, 2.5) && this.free(x, z, room) && this.lineGap(x, z) > 5) spots.push(new THREE.Vector3(x, 0, z));
    }
    spots.sort((a, b) => a.distanceToSquared(from) - b.distanceToSquared(from));
    const ring = (r: number) => Array.from({ length: 16 }, (_, k) => new THREE.Vector3(this.hutFrame.x + Math.sin((k / 16) * Math.PI * 2) * r, 0, this.hutFrame.z + Math.cos((k / 16) * Math.PI * 2) * r));
    const nodes = [from, ...[...ring(4.2), ...ring(7)].filter((v) => this.free(v.x, v.z, 0.45))], n = nodes.length;
    const edge = nodes.map(() => new Array<number>(n).fill(Infinity));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (this.clear(nodes[i], nodes[j], i === 0)) edge[i][j] = edge[j][i] = nodes[i].distanceTo(nodes[j]);
    const dist = new Array<number>(n).fill(Infinity), prev = new Array<number>(n).fill(-1), done = new Array<boolean>(n).fill(false);
    dist[0] = 0;
    for (;;) {
      let u = -1;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0) break;
      done[u] = true;
      for (let w = 0; w < n; w++) if (dist[u] + edge[u][w] < dist[w]) (dist[w] = dist[u] + edge[u][w]), (prev[w] = u);
    }
    for (const spot of spots.slice(0, 12)) {
      let best = -1, cost = Infinity;
      nodes.forEach((v, i) => {
        if (dist[i] === Infinity) return;
        const c = dist[i] + v.distanceTo(spot);
        if (c < cost && this.clear(v, spot, i === 0)) (cost = c), (best = i);
      });
      if (best < 0) continue;
      const path = [spot];
      for (let i = best; i >= 0; i = prev[i]) path.unshift(nodes[i]);
      return path;
    }
    return [from, from.clone()];
  }

  /** The highest ground under the straight line from a to b (to fly well clear of the roofs on it). */
  private groundMax(a: THREE.Vector3, b: THREE.Vector3) {
    let m = -Infinity;
    for (let i = 0; i <= 24; i++) m = Math.max(m, this.ctx.ground.heightAt(a.x + ((b.x - a.x) * i) / 24, a.z + ((b.z - a.z) * i) / 24));
    return m;
  }

  private go(ph: Phase) {
    this.phase = ph;
    this.t = 0;
    const g = this.garuda, up = (y: number) => new THREE.Vector3(0, y, 0);
    if (ph === 'light') this.circleA = -(CIRCLE_SPEED / CIRCLE_R) * (SECONDS.light + SECONDS.circle); // (the light comes going round)
    if (ph === 'light') { // the flag in your right hand (once the bell's rung)
      this.held = this.ring.makeFlag(this.color);
      this.held.scale.setScalar(0.9);
      this.held.position.set(0, -0.12, 0);
      this.held.rotation.set(Math.PI, 0, 0);
      this.player.avatar.rightHand.add(this.held);
    }
    if (ph === 'circle') { // out of the light as it goes round: he grows in it, already flying
      const ng = (this.garuda = buildGarudaModel() ?? buildGaruda()); // (the drawn one if the model isn't here)
      ng.root.position.copy(this.light.position);
      ng.root.scale.setScalar(0.01);
      this.ctx.scene.add(ng.root);
      this.gPrev.copy(this.light.position);
      const along = this.circlePoint(this.circleA + 0.05, LIGHT_UP).sub(this.light.position); // (facing the way the light goes)
      this.gYaw = Math.atan2(along.x, along.z);
      this.gLevel = this.gRoll = this.gDive = this.gPitch = 0;
      this.vs.set(0, 0, 0);
      this.flying = true;
      this.beatT = 0;
      this.beatsHeard = -1;
      this.auras = [];
      ng.root.traverse((o) => (o as THREE.Sprite).isSprite && this.auras.push(o as THREE.Sprite));
      for (const a of this.auras) a.userData.opacity = a.material.opacity;
    }
    if (ph === 'descend') { // off the circles, diving, and on down toward you
      const hand = this.player.avatar.rightHand.getWorldPosition(new THREE.Vector3()), from = g!.root.position.clone();
      const swoop = hand.clone().addScaledVector(this.toTemple, 0.5).add(up(1.3)); // (just over your raised hand, his feet first)
      const side = new THREE.Vector3(-this.toTemple.z, 0, this.toTemple.x);
      // (out of the circle at its own speed and heading, no kink: banking away in a wide swoop, then in and down to you)
      const a = this.circleA, tangent = this.toTemple.clone().multiplyScalar(-Math.sin(a)).addScaledVector(side, Math.cos(a));
      const speed = CIRCLE_SPEED, reach = (speed * (SECONDS.descend + SECONDS.approach)) / 6; // (the curve's start speed × its easing's, matched)
      this.legs = [from, from.clone().addScaledVector(tangent, reach), swoop.clone().addScaledVector(this.toTemple, 9).add(up(9)), swoop];
      this.down = 0;
    }
    if (ph === 'carry') { // up, high over the temples, across flat out, and down onto the line upright
      const [line, slot] = this.target!, s = this.ring.slotAt(line, slot);
      this.slot.p.copy(s.p);
      this.slot.q.copy(s.q);
      this.hang.copy(s.p).add(up(1.7));
      // (steeply up off the grass, straight across well over every roof, and down onto the line almost from straight
      // above it, so never low over the halls on either side)
      const from = g!.root.position.clone(), to = s.p.clone().add(up(0.35));
      const d = Math.hypot(to.x - from.x, to.z - from.z), dir = d > 1 ? new THREE.Vector3(to.x - from.x, 0, to.z - from.z).divideScalar(d) : this.toTemple.clone();
      const cruise = Math.max(Math.max(from.y, to.y) + 12, this.groundMax(from, to) + 38);
      const h1 = Math.min(16, d * 0.4), h2 = Math.min(12, d * 0.3);
      const top1 = from.clone().addScaledVector(dir, h1).setY(cruise), top2 = to.clone().addScaledVector(dir, -h2).setY(cruise);
      const route = new THREE.CurvePath<THREE.Vector3>();
      route.add(new THREE.CubicBezierCurve3(from, from.clone().setY(from.y + (cruise - from.y) * 0.5), top1.clone().addScaledVector(dir, -h1 * 0.5), top1));
      if (top1.distanceTo(top2) > 0.5) route.add(new THREE.LineCurve3(top1, top2));
      route.add(new THREE.CubicBezierCurve3(top2, top2.clone().addScaledVector(dir, h2 * 0.66), to.clone().setY(to.y + (cruise - to.y) * 0.6), to));
      this.route = route;
      const lens = route.getCurveLengths();
      this.carryUpright = lens.length > 1 ? lens[lens.length - 2] / lens[lens.length - 1] : 0.6;
      this.carryLen = Math.max(5, route.getLength() / 20);
    }
    if (ph === 'hang' && this.held) { // into the world: lowered from here onto its place, his foot keeping hold of it
      this.ctx.scene.attach(this.held);
      this.flagFrom.p.copy(this.held.position);
      this.flagFrom.q.copy(this.held.quaternion);
      this.flagFrom.s = this.held.scale.x;
    }
    if (ph === 'leave') { // off at 45° up, on over the ring (the way he faced), into a light
      const on = new THREE.Vector3(Math.sin(this.gYaw), 0, Math.cos(this.gYaw)), from = g!.root.position.clone();
      this.legs = [from, from.clone().addScaledVector(on, 26).add(up(26))];
    }
  }

  /** The visitor: along the way out, then facing Garuda with the flag held high till he has it. */
  private walk(dt: number) {
    const p = this.player, g = this.garuda;
    if (this.phase === 'ring') { // a step to the table, facing it; reaching up for the cord, a pull, and down again
      const f = ease(Math.min(1, this.t / 0.6)), moving = this.t < 0.6 && this.ringFrom.distanceTo(this.ringSpot) > 0.1;
      const x = THREE.MathUtils.lerp(this.ringFrom.x, this.ringSpot.x, f), z = THREE.MathUtils.lerp(this.ringFrom.z, this.ringSpot.z, f);
      this.pYaw += wrap(this.ringYaw - this.pYaw) * (1 - Math.exp(-dt * 8));
      const holding = this.t >= TAKE[0] - 0.15 && this.t < LET_GO, pulling = PULLS.some((at) => this.t >= at && this.t < at + PULL_DOWN + 0.08); // (each pull: the arm drawn down, the cord with it)
      p.puppet(dt, x, this.ctx.ground.heightAt(x, z), z, this.pYaw, moving ? 1.5 : 0, false, holding && !pulling ? 'reach' : 'idle');
      return;
    }
    let x = this.spot.x, z = this.spot.z, speed = 0, yaw = this.pYaw;
    if (!this.arrived) {
      this.walked = Math.min(this.pathLen, this.walked + WALK * dt);
      let d = this.walked, i = 1;
      while (i < this.path.length - 1 && d > this.path[i - 1].distanceTo(this.path[i])) d -= this.path[i - 1].distanceTo(this.path[i++ ]);
      const a = this.path[i - 1], b = this.path[i], f = Math.min(1, d / Math.max(1e-6, a.distanceTo(b)));
      x = a.x + (b.x - a.x) * f;
      z = a.z + (b.z - a.z) * f;
      yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));
      speed = WALK;
      if (this.walked >= this.pathLen) this.arrived = true;
    } else {
      const to = g ? g.root.position : this.far;
      if (Math.hypot(to.x - x, to.z - z) > 3) yaw = Math.atan2(-(to.x - x), -(to.z - z));
    }
    this.pYaw += wrap(yaw - this.pYaw) * (1 - Math.exp(-dt * 8));
    const holding = this.arrived && !!g && this.held?.parent === p.avatar.rightHand;
    p.puppet(dt, x, this.ctx.ground.heightAt(x, z), z, this.pYaw, speed, false, holding ? 'offerUp' : 'idle');
  }

  /** Garuda's bearing: flat out and beating his wings in flight (banking into turns), leaning 30° as he comes down to
   * you, along his climb as he leaves, upright when he hovers (and as he comes onto the line). */
  private pose(g: Garuda, dt: number, ph: Phase) {
    const at = g.root.position, raw = this.v.copy(at).sub(this.gPrev).divideScalar(Math.max(dt, 1e-3));
    this.gPrev.copy(at);
    const v = this.vs.lerp(raw, 1 - Math.exp(-dt * 5)), hs = Math.hypot(v.x, v.z);
    const lean = ph === 'descend' || ph === 'approach';
    const upright = ph === 'snatch' || ph === 'hang' || (ph === 'carry' && this.carryK > this.carryUpright);
    let yaw = this.gYaw;
    if (!upright && hs > 1.5) yaw = Math.atan2(v.x, v.z);
    if (ph === 'hang') yaw = Math.atan2(GREAT_STUPA.x - this.slot.p.x, GREAT_STUPA.z - this.slot.p.z); // (facing in over the ring, his back to the camera)
    const turn = wrap(yaw - this.gYaw) * (1 - Math.exp(-dt * 3));
    this.gYaw += turn;
    const leanIn = lean ? THREE.MathUtils.smoothstep(this.down, 0.2, 2.6) : 0; // (from flat out of the circle to his lean, gently)
    const want = upright ? 0 : lean ? THREE.MathUtils.lerp(1, 0.3, leanIn) : ph === 'leave' ? 0.6 : ph === 'circle' || ph === 'carry' ? 1 : THREE.MathUtils.smoothstep(hs, 2, 9);
    this.gLevel += (want - this.gLevel) * (1 - Math.exp(-dt * 3));
    this.gRoll += (THREE.MathUtils.clamp((-turn / Math.max(dt, 1e-3)) * 0.35, -0.6, 0.6) * this.gLevel - this.gRoll) * (1 - Math.exp(-dt * 4));
    this.gDive += (THREE.MathUtils.clamp(Math.atan2(-v.y, Math.max(hs, 0.1)), -0.5, 0.7) * 0.7 - this.gDive) * (1 - Math.exp(-dt * 4));
    // how far he leans forward from upright: 30° coming down to you, 45° climbing away, else by how fast he flies
    const pitch = lean ? THREE.MathUtils.lerp(Math.PI / 2 + this.gDive, LEAN, leanIn) : ph === 'leave' ? Math.PI / 4 : THREE.MathUtils.lerp(0.22, Math.PI / 2 + this.gDive, this.gLevel);
    this.gPitch += (pitch - this.gPitch) * (1 - Math.exp(-dt * 3));
    g.root.quaternion.setFromAxisAngle(UP, this.gYaw).multiply(this.qa.setFromAxisAngle(XA, this.gPitch)).multiply(this.qb.setFromAxisAngle(UP, this.gRoll));
    // his arms and legs for each part: swept back flying; opening out as he swoops; the right leg reaching for your flag;
    // hands joined once he has it; reaching down onto the line; knees up as he springs off, then flying again
    const has = !!this.held && this.held.parent === g.bones['foot.R'];
    g.setPose?.(
      ph === 'descend' ? (leanIn < 0.5 ? 'fly' : 'glide')
      : ph === 'approach' ? (this.down / (SECONDS.descend + SECONDS.approach) > 0.82 ? 'grab' : 'glide')
      : ph === 'snatch' ? (has ? 'pray' : 'grab')
      : ph === 'carry' ? (upright ? 'glide' : 'fly')
      : ph === 'hang' ? (this.held ? 'grab' : 'pray')
      : ph === 'leave' ? (this.t < 0.9 ? 'tuck' : 'fly')
      : 'fly',
    );
    g.update(dt, 'flap', this.gLevel);
  }

  /** His wingbeats: a sound as each starts down (as his wings tell it; the drawn Garuda's by the clock), louder the nearer. */
  private wingSound(g: Garuda, dt: number) {
    if (!this.flying) return;
    const near = 1 - THREE.MathUtils.smoothstep(this.camPos.distanceTo(g.root.position), 5, 70); // (1 within 5 m, nothing past 70)
    if (g.beats !== undefined) {
      const hard = (g.power ?? 1) * Math.min(1, g.root.scale.x / G_SCALE); // (how big the stroke, and how big he is yet: he grows out of the light)
      if (g.beats !== this.beatsHeard && this.beatsHeard >= 0 && near > 0.1 && hard > 0.05) wingBeat((0.35 + 1.1 * near) * hard);
      this.beatsHeard = g.beats;
      return;
    }
    if ((this.beatT += dt) >= 1.4) { // (his wingbeat's period in flight: see world/garudaModel)
      this.beatT -= 1.4;
      if (near > 0.1) wingBeat(0.35 + 1.1 * near); // (heard from well off, strong close by)
    }
  }

  /** Move Garuda so his right foot is at `want` (eased in by `follow`; 1 = exactly). */
  private footTo(g: Garuda, want: THREE.Vector3, follow: number) {
    g.root.updateMatrixWorld(true);
    const off = g.bones['foot.R'].getWorldPosition(new THREE.Vector3()).sub(g.root.position);
    g.root.position.lerp(want.sub(off), follow);
  }

  update(dt: number) {
    this.swingBell(dt);
    if (!this.phase) return;
    this.t += dt;
    if (this.phase === 'ring') { // the cord taken in hand, pulled three times (a strike at the bottom of each), let go
      const t = this.t;
      this.placeCord(t < TAKE[0] ? 0 : t < TAKE[1] ? ease((t - TAKE[0]) / (TAKE[1] - TAKE[0])) : t < LET_GO ? 1 : t < LET_GO + 0.3 ? 1 - ease((t - LET_GO) / 0.3) : 0);
      while (this.rung < PULLS.length && t >= PULLS[this.rung] + PULL_DOWN) {
        this.strikes.push(this.bellT);
        bellSound(560, 6, 0.85);
        this.rung++;
      }
    } else if (this.strikes.length) this.placeCord(0); // (swinging with the bell)
    const ph = this.phase, k = Math.min(1, this.t / (ph === 'carry' ? this.carryLen : SECONDS[ph]));
    const g = this.garuda;
    this.walk(dt);
    if (ph === 'light' || ph === 'circle') this.circleA += (CIRCLE_SPEED / CIRCLE_R) * dt;
    // the light overhead, growing; out of it, Garuda (and at the last, the light he goes into)
    if (ph === 'light' || ph === 'circle' || ph === 'leave' || (ph === 'descend' && this.t < 1.2)) {
      this.light.visible = true;
      if (ph === 'light') this.light.position.copy(this.circlePoint(this.circleA, LIGHT_UP)), this.light.scale.setScalar(4 + 56 * ease(k) * (0.92 + 0.08 * Math.sin(this.t * 13))), (this.light.material.opacity = 1); // (going round already, growing)
      if (ph === 'leave') { // full as he reaches it (LEAVE_IN of the way through), a flare as he goes in, then fading (asked: it had come and gone off to one side of him, ahead of him)
        const after = Math.max(0, (k - LEAVE_IN) / (1 - LEAVE_IN));
        this.light.position.copy(this.legs[1]);
        this.light.scale.setScalar(34 * (k < LEAVE_IN ? 0.15 + 0.85 * ease(Math.max(0, (k - 0.15) / (LEAVE_IN - 0.15))) : 1 + 0.35 * Math.sin(Math.PI * Math.min(1, after * 2.2))));
        this.light.material.opacity = 1 - ease(after);
      }
    } else this.light.visible = false;
    if (g) {
      const at = g.root.position, foot = g.bones['foot.R'];
      if (ph === 'circle') g.root.scale.setScalar(Math.max(0.01, G_SCALE * ease(Math.min(1, this.t / 2.2)))); // (taking shape in the light as it goes round)
      if (ph === 'circle') { // a round and a half where the light was going, coming lower (on round, if you're still walking out)
        at.copy(this.circlePoint(this.circleA, THREE.MathUtils.lerp(LIGHT_UP, CIRCLE_LOW, k)));
      }
      if (ph === 'descend' || ph === 'approach') { // one flight down to you: quick out of the circles, slowing as he comes
        this.down += dt;
        const u = Math.min(1, this.down / (SECONDS.descend + SECONDS.approach));
        bez3(this.legs[0], this.legs[1], this.legs[2], this.legs[3], 1 - (1 - u) * (1 - u), at);
      }
      if (ph === 'carry') this.route!.getPointAt((this.carryK = ease(k)), at);
      const leaveAt = this.tmp2;
      if (ph === 'leave') { // faster and faster, smaller and smaller, into the light: in at LEAVE_IN of the way through, and gone
        const u = Math.min(1, k / LEAVE_IN);
        at.lerpVectors(this.legs[0], this.legs[1], u * u);
        leaveAt.copy(at);
        g.root.scale.setScalar(Math.max(0.001, G_SCALE * (1 - ease(Math.max(0, (u - 0.4) / 0.6)))));
        g.root.visible = u < 1;
      }
      this.pose(g, dt, ph);
      if (ph === 'leave') at.add(leaveAt.sub(g.bones.chest.getWorldPosition(this.tmp))); // (his body on the line into the light, not his root: from it his body stood off to one side)
      this.wingSound(g, dt);
      if (ph === 'circle' || ph === 'descend') { // the light goes with him: from the blaze he came out of to a glow about him, gone as he dives
        const e = ease(Math.min(1, (ph === 'circle' ? this.t : SECONDS.circle) / 2.6)), fade = ph === 'descend' ? Math.max(0, 1 - this.t / 1.2) : 1;
        this.light.position.copy(g.bones.chest.getWorldPosition(this.tmp));
        this.light.scale.setScalar(THREE.MathUtils.lerp(60, 13, e));
        this.light.material.opacity = THREE.MathUtils.lerp(1, 0.6, e) * fade;
      }
      if (ph === 'snatch') { // down to your hand, the flag into his talons, and up again
        const hand = this.player.avatar.rightHand.getWorldPosition(new THREE.Vector3());
        this.footTo(g, hand.add(new THREE.Vector3(0, 0.12 + 1.1 * (1 - Math.sin(Math.PI * k)), 0)), 1 - Math.exp(-dt * 10));
        if (k >= 0.5 && this.held && this.held.parent !== foot) {
          foot.add(this.held);
          this.held.position.set(0, -0.06, 0.05);
          this.held.scale.setScalar(0.9 / G_SCALE);
        }
        if (k >= 1) {
          if (!this.target && (this.waited += dt) < 3) return this.applyFrame(); // (waiting to hear where it hangs)
          this.target ??= this.ring.freeSlot() ?? [0, 0];
          this.go('carry');
        }
      }
      if (ph === 'hang') { // the flag lowered onto its place with his foot on it, let go, and he lifts off it
        if (this.held) {
          const kk = ease(Math.min(1, k / 0.55));
          this.held.position.lerpVectors(this.flagFrom.p, this.slot.p, kk);
          this.held.quaternion.slerpQuaternions(this.flagFrom.q, this.slot.q, kk);
          this.held.scale.setScalar(THREE.MathUtils.lerp(this.flagFrom.s, 1, kk));
          this.footTo(g, this.held.position.clone().add(new THREE.Vector3(0, 0.06, 0)), 1);
          if (k >= 0.55) {
            const [line, slot] = this.target!;
            this.held.removeFromParent();
            this.held = null;
            this.ring.hang(line, slot, this.color);
            this.onHung();
          }
        } else this.footTo(g, this.slot.p.clone().add(new THREE.Vector3(0, 0.06 + 1.6 * ease((k - 0.55) / 0.45), 0)), 1 - Math.exp(-dt * 10));
      }
      // carried: hanging straight down from his foot, whatever his bearing
      if (this.held && this.held.parent === foot) {
        g.root.updateMatrixWorld(true);
        this.held.quaternion.copy(foot.getWorldQuaternion(this.qa).invert().multiply(this.qb.setFromAxisAngle(UP, this.gYaw + Math.PI / 2)));
      }
    }
    const waiting = (ph === 'circle' && !this.arrived) || (ph === 'light' && k >= 1 && !garudaModelReady() && (this.lightHold += dt) < MODEL_WAIT); // (he circles till you're out on the grass; the light waits a little for him)
    if (ph !== 'snatch' && k >= 1 && !waiting) {
      const n = NEXT[ph];
      if (n) this.go(n);
      else return this.finish();
    }
    this.applyFrame();
  }

  private finish() {
    if (this.phase) this.net.flagDone(this.st); // (the hut's free for the next)
    this.flying = false;
    if (this.garuda) this.ctx.scene.remove(this.garuda.root), (this.garuda = null);
    this.held?.removeFromParent();
    this.held = null;
    this.light.visible = false;
    this.phase = null;
    this.ctx.interactions.enabled = true;
  }

  private shot = { pos: new THREE.Vector3(), look: new THREE.Vector3(), rate: 2.2 };
  /** Where the camera wants to be this moment (the ceremony's shots), and how quickly it goes there. */
  private applyFrame() {
    const ph = this.phase!, P = this.player.pos, g = this.garuda, at = g?.root.position, s = this.shot, up = (y: number) => new THREE.Vector3(0, y, 0);
    const bone = (name: string) => g!.bones[name].getWorldPosition(new THREE.Vector3());
    switch (ph) {
      case 'ring': { // from the hut's open front, a little to one side: you and the bell over the table
        const H = this.hutFrame, [cx, cz] = H.toWorld(1.4, 3.3), [lx, lz] = H.toWorld(0.2, 0.05);
        s.pos.set(cx, H.floor + 1.55, cz), s.look.set(lx, H.floor + 1.75, lz), (s.rate = 4);
        break;
      }
      case 'light': s.pos.copy(this.eye), s.look.copy(this.far).lerp(this.light.position, 0.8), (s.rate = 2); break; // (panning up and out to the sky, to the light going round)
      case 'circle': s.pos.copy(this.eye), s.look.copy(this.far).lerp(at!, 0.8), (s.rate = 3); break; // (watching him round from the grass, following him: a phone's picture is narrow)
      case 'descend': s.pos.copy(this.eye), s.look.copy(at!), (s.rate = 3); break; // (staying where it was, watching him come down)
      case 'approach': case 'snatch': { // the hand-over, his face to it: from behind you and to one side, slanting up past your raised hand to him
        // (getting there: round you on an arc, from where it watched him come down (9 m before you) to behind you and to
        // one side, not straight through under him: that way it swung round half a turn in a moment)
        const side = new THREE.Vector3(-this.toTemple.z, 0, this.toTemple.x), hand = this.player.avatar.rightHand.getWorldPosition(new THREE.Vector3());
        // (round you from where the camera stood, which may not be straight toward the temples, the short way to its spot)
        const e = this.eye.clone().sub(this.spot), a0 = Math.atan2(e.dot(side), e.dot(this.toTemple)), a1 = a0 + wrap(Math.atan2(3.5 * this.handSide, -5) - a0);
        const u = ph === 'snatch' ? 1 : ease(Math.min(1, this.t / 2.2)), a = THREE.MathUtils.lerp(a0, a1, u), r = THREE.MathUtils.lerp(Math.hypot(e.x, e.z), Math.hypot(3.5, 5), u);
        s.pos.copy(this.spot).addScaledVector(this.toTemple, r * Math.cos(a)).addScaledVector(side, r * Math.sin(a));
        s.pos.y = THREE.MathUtils.lerp(this.eye.y, this.spot.y + 1.7, u);
        s.look.copy(at!).lerp(hand.lerp(bone('head'), 0.5), u), (s.rate = 8); // (from him, to between the flag and his face; following the arc closely)
        break;
      }
      case 'carry': case 'hang': { // following him, well back (close up, every wobble of a body that big filled the picture): behind and above him flat out, behind and to one side upright
        const fw = new THREE.Vector3(Math.sin(this.gYaw), 0, Math.cos(this.gYaw)), lv = THREE.MathUtils.clamp(this.gLevel, 0, 1);
        const flat = at!.clone().addScaledVector(fw, -8).add(up(3)), flatLook = bone('chest').addScaledVector(fw, 4);
        const stand = bone('chest').addScaledVector(fw, -12).addScaledVector(new THREE.Vector3(-fw.z, 0, fw.x), 5).add(up(2.5)), standLook = ph === 'hang' ? this.slot.p.clone().add(up(1)) : bone('chest');
        s.pos.copy(stand).lerp(flat, lv), s.look.copy(standLook).lerp(flatLook, lv), (s.rate = 3.5);
        break;
      }
      case 'leave': s.look.copy(at!), (s.rate = 3); break; // (staying where it was, watching him go into the light)
      case 'outro': s.pos.copy(P).addScaledVector(this.toTemple, -4.5).add(up(2.4)), s.look.copy(P).add(up(1.5)), (s.rate = 3); break;
    }
  }

  /** After the camera rig has placed the camera: while the ceremony runs, its shots instead (eased between). */
  applyCamera(camera: THREE.Camera, dt: number) {
    if (!this.phase) return;
    if (this.camFresh) (this.camFresh = false), this.camPos.copy(this.shot.pos), this.camLook.copy(this.shot.look); // (a cut to the first shot)
    if (this.phase === 'outro') this.shot.pos.copy(camera.position), this.shot.look.copy(camera.position).add(camera.getWorldDirection(this.tmp));
    const k = 1 - Math.exp(-dt * this.shot.rate);
    this.camPos.lerp(this.shot.pos, k);
    this.camLook.lerp(this.shot.look, k);
    camera.position.copy(this.camPos);
    // looking (nearly) straight up: the temples' way at the top of the picture, so it doesn't spin about the middle
    const d = this.tmp.copy(this.camLook).sub(this.camPos).normalize(), vert = THREE.MathUtils.smoothstep(d.y, 0.8, 0.995);
    camera.up.copy(UP).multiplyScalar(1 - vert).addScaledVector(this.toTemple, vert).normalize();
    camera.lookAt(this.camLook);
    camera.up.copy(UP);
    for (const a of this.auras) a.material.opacity = a.userData.opacity * THREE.MathUtils.smoothstep(this.camPos.distanceTo(a.getWorldPosition(this.tmp)), 4, 10);
  }

}
