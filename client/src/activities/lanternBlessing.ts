import * as THREE from 'three';
import { BLESS_AGAIN_MS, FLAG_GLOW_SHIFT, FLAG_LANTERN } from '../../../shared/protocol';
import { LAMP_CHORUS_LINE_S, LAMP_CHORUS_S, LampChorus } from '../audio/lampChorus';
import type { WorldContext } from '../core/context';
import { t } from '../i18n';
import type { NetClient } from '../net/netClient';
import type { LocalPlayer } from '../player/localPlayer';
import type { Hud } from '../ui/hud';
import { chaliceGeometries, lanternGeometries } from './wishLanterns';

export type LampKind = 'lantern' | 'chalice';

/** Where to go, and how, for one blessing (all world space; the wall supplies it). */
export interface BlessRoute {
  /** The lantern's hook on the wall, and where you stand facing it. */
  hook: THREE.Vector3;
  /** The lantern's size on the wall (it keeps it all the way down, in your hands and back up). */
  scale: number;
  /** A hanging lantern, or a butter lamp off a shelf (the mock hall). */
  kind?: LampKind;
  start: { x: number; z: number; yaw: number };
  /**
   * The way from `start` to the spot, ending at it, and which way the spot faces (the altar). And, for the view from
   * the side while you bow (see CameraRig.sideShot): where the deities stand, which side the camera may stand on (a
   * direction on the ground), and how far out and how far back it has room to go.
   */
  to: (spot: number) => { path: { x: number; z: number }[]; yaw: number; view?: BlessView };
}
export interface BlessView {
  deities: { x: number; z: number };
  side: { x: number; z: number };
  maxSide: number;
  maxBack: number;
}
/** The camera's part in a blessing (the game's camera rig). */
export interface BlessCamera {
  sideShot(a: THREE.Vector3, b: THREE.Vector3, side: { x: number; z: number }, maxSide: number, maxBack: number): void;
  endShot(): void;
}

type Phase = 'wait' | 'down' | 'walk' | 'bow' | 'dim' | 'back' | 'up';
/** (SPEED: a slow walk, the lamp carried in both hands: it was 3.2, nearly a stride. The bows give up the time: the whole still lasts the chorus.) */
const DOWN = 1.3, BOW = 3.6, BOWS = 3, DIM = 1.0, UP = 1.1, SPEED = 2.0;
/** How much of a line of the chorus a bow is held for (the rest of it, standing). */
const LINE_BOW = 0.62;
/** How brightly the lantern glows at the height of the prayer (× its usual glow). */
export const BLESS_GLOW = 20;

/**
 * 祝福願望: the lantern floats down from its hook into your hands; you walk to a place before the altar
 * (one the server picked, away from the incense stand and from anyone else blessing) and bow as it brightens to
 * twenty times its glow, let it dim, walk back and hang it up again. Everyone sees it: it's off the wall while you
 * hold it, and how brightly it glows travels with your position.
 *
 * The chorus of the lamp prayer (點燈祈願文) is sung over it, once through, for the one blessing: the whole of it,
 * from the lamp coming down to its going back up, lasts as long as the chorus (LAMP_CHORUS_S). The bows fill the
 * middle, one to each line of the melody, and as they begin the camera pans round to the side: the one bowing and
 * the deities bowed to, in one view. It goes back behind you as you turn to carry the lamp home.
 */
export class LanternBlessing {
  /** Lanterns off their walls: wish id → who holds it (everyone's, from the server). */
  readonly held = new Map<string, { by: string; spot: number }>();
  private job: {
    id: string; color: number; route: BlessRoute; phase: Phase; t: number; path: { x: number; z: number }[]; leg: number; yaw: number; back: { x: number; z: number }[];
    /** Seconds since the lamp began to come down (the chorus's own time), when the bows begin and end by it, and whether they go evenly (too few of the melody's lines left for three). */
    clock: number; bowFrom: number; bowTill: number; even: boolean; view?: BlessView;
  } | null = null;
  private chorus = new LampChorus();
  /** The game's camera (for the view from the side while bowing); none: the usual view throughout. */
  camera: BlessCamera | null = null;
  /** The chorus began, or ended (a chant that was playing waits for it). */
  onSinging: (on: boolean) => void = () => {};
  /** The chorus is sounding (the music is lowered under it). */
  get singing() {
    return this.chorus.playing;
  }
  private glow = 1;
  /** Till when you wait before blessing another (performance.now(); BLESS_AGAIN_MS after your last, the server keeps it too). */
  private waitUntil = 0;
  private floaters = {} as Record<LampKind, { g: THREE.Group; mat: THREE.MeshStandardMaterial }>;
  /** The one floating down / back up for the current blessing (a lantern, or a lamp). */
  private get floater() {
    return this.floaters[this.job?.route.kind ?? 'lantern'].g;
  }
  private get floaterMat() {
    return this.floaters[this.job?.route.kind ?? 'lantern'].mat;
  }
  /** A wall's lantern changed hands (hide it on the wall, or show it again). */
  onHeld: (id: string) => void = () => {};
  /** The count went up (refresh an open panel). */
  onCount: (id: string, prayers: number) => void = () => {};
  /** You finished praying for a lantern (功德). */
  onBlessed: () => void = () => {};
  /** 祝福願望 was clicked (before the lantern comes down). */
  onStart: () => void = () => {};

  constructor(private ctx: WorldContext, private net: NetClient, private player: LocalPlayer, private hud: Hud) {
    for (const kind of ['lantern', 'chalice'] as const) {
      const { body, trim } = kind === 'chalice' ? chaliceGeometries() : lanternGeometries();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
      const g = new THREE.Group();
      g.add(new THREE.Mesh(body, mat), new THREE.Mesh(trim, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 })));
      g.visible = false;
      ctx.scene.add(g);
      this.floaters[kind] = { g, mat };
    }

    net.on('welcome', (msg) => {
      const was = [...this.held.keys()];
      this.held.clear();
      for (const [id, b] of Object.entries(msg.blessings ?? {})) this.held.set(id, b);
      for (const id of new Set([...was, ...this.held.keys()])) this.onHeld(id);
    });
    net.on('blessing', (id, by, spot, prayers) => {
      if (by) this.held.set(id, { by, spot });
      else this.held.delete(id);
      this.onHeld(id);
      if (prayers !== undefined) this.onCount(id, prayers);
      const j = this.job;
      if (j && j.id === id && j.phase === 'wait') {
        if (by === net.id) this.begin(spot);
        else this.cancel(t('lantern.busy'));
      } else if (by === net.id && j?.id !== id) this.net.bless(id, true); // (granted after we'd given up waiting: hang it straight back, or it's ours for 90 s)
    });
    net.on('blessDenied', (id, wait) => { // (blessed one a moment ago, perhaps on another device)
      this.waitUntil = performance.now() + wait;
      const j = this.job;
      if (j && j.id === id && j.phase === 'wait') this.cancel(t('lantern.soon', { n: this.waitS }));
    });
  }

  /** Whole seconds until you may bless another lamp (0: now). */
  get waitS() {
    return Math.max(0, Math.ceil((this.waitUntil - performance.now()) / 1000));
  }

  get active() {
    return this.job !== null;
  }

  /** Whose hands a lantern is in (null: on its wall). */
  holder(id: string) {
    return this.held.get(id)?.by ?? null;
  }

  /** The colour of the lantern a player is carrying (for drawing it in their hands), if any. */
  /** The wish whose lantern `player` is carrying, if any. */
  heldBy(player: string) {
    for (const [id, b] of this.held) if (b.by === player) return id;
    return null;
  }

  colourHeldBy(player: string, colourOf: (id: string) => number | null) {
    for (const [id, b] of this.held) if (b.by === player) return colourOf(id);
    return null;
  }

  /** Bits for your transform: carrying a lantern, and how brightly (0–3). */
  get flags() {
    const j = this.job;
    if (!j || j.phase === 'wait' || j.phase === 'down' || j.phase === 'up') return 0;
    return FLAG_LANTERN | (Math.round(((this.glow - 1) / (BLESS_GLOW - 1)) * 3) << FLAG_GLOW_SHIFT);
  }

  /** Ask for the lantern; the server answers with a spot (or someone else got there first). */
  start(id: string, color: number, route: BlessRoute) {
    if (this.job || this.player.mode !== 'free') return;
    this.onStart();
    this.job = { id, color, route, phase: 'wait', t: 0, path: [], leg: 0, yaw: route.start.yaw, back: [], clock: 0, bowFrom: 0, bowTill: 0, even: false };
    this.chorus.prime(); // (in this tap: a phone lets a sound begin only from a touch)
    this.player.anchor(route.start.x, this.ground(route.start), route.start.z, route.start.yaw, 'ritual', 'idle');
    this.ctx.interactions.enabled = false;
    if (!this.net.bless(id)) return this.begin(0); // offline: nobody to wait for
    // No answer in 5 s (a connection half-dead after the phone slept, a lamp gone meanwhile; the server answers those
    // with silence): let go, rather than hold the player still with no way out on a phone.
    const job = this.job;
    setTimeout(() => this.job === job && job.phase === 'wait' && this.cancel(t('lantern.busy')), 5000);
  }

  /** Esc: hang it straight back. */
  cancel(message?: string) {
    const j = this.job;
    if (!j) return;
    if (j.phase !== 'wait') this.net.bless(j.id, true);
    this.finish();
    if (message) this.hud.toast(message);
  }

  private begin(spot: number) {
    const j = this.job!;
    const way = j.route.to(spot);
    j.path = way.path;
    j.yaw = way.yaw;
    j.back = [...way.path].reverse().slice(1).concat([{ x: j.route.start.x, z: j.route.start.z }]);
    j.view = way.view;
    j.clock = 0;
    this.chorus.start();
    this.onSinging(true);
    this.go('down');
    this.floaterMat.color.setHex(j.color);
    this.floaterMat.emissive.setHex(j.color);
    this.floaterMat.emissiveIntensity = 0.45;
    this.floaters[j.route.kind === 'chalice' ? 'lantern' : 'chalice'].g.visible = false;
    this.floater.scale.setScalar(j.route.scale);
    this.floater.visible = true;
  }

  private go(phase: Phase) {
    const j = this.job!;
    j.phase = phase;
    j.t = 0;
    j.leg = 0;
  }

  private ground(p: { x: number; z: number }) {
    return this.ctx.ground.heightAt(p.x, p.z);
  }

  private handAt(out: THREE.Vector3) {
    const p = this.player.pos, yaw = this.player.yaw;
    return out.set(p.x - Math.sin(yaw) * 0.38, p.y + 1.35, p.z - Math.cos(yaw) * 0.38);
  }

  /** Walk along `path`; true when there. */
  private walk(path: { x: number; z: number }[], dt: number) {
    const j = this.job!;
    let step = SPEED * dt;
    const p = this.player.pos;
    while (j.leg < path.length && step > 0) {
      const q = path[j.leg], dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
      if (d <= step) {
        p.x = q.x;
        p.z = q.z;
        step -= d;
        j.leg++;
        continue;
      }
      p.x += (dx / d) * step;
      p.z += (dz / d) * step;
      this.player.anchor(p.x, this.ground(p), p.z, Math.atan2(-dx, -dz), 'ritual', 'walk', SPEED);
      return false;
    }
    return j.leg >= path.length;
  }

  update(dt: number) {
    const j = this.job;
    if (!j || j.phase === 'wait') return;
    j.t += dt;
    j.clock += dt;
    const v = new THREE.Vector3();
    switch (j.phase) {
      case 'down': { // from the hook into your hands
        const k = Math.min(1, j.t / DOWN), e = k * k * (3 - 2 * k);
        this.floater.position.lerpVectors(j.route.hook, this.handAt(v), e);
        if (k < 1) break;
        this.floater.visible = false;
        this.player.avatar.holdLantern(j.color, 1, j.route.scale, j.route.kind);
        this.go('walk');
        break;
      }
      case 'walk':
        if (this.walk(j.path, dt)) {
          const s = j.path[j.path.length - 1];
          this.player.anchor(s.x, this.ground(s), s.z, j.yaw, 'ritual', 'idle');
          // The bows last until it's time to go back for the chorus's end: what's left of it, less the dimming, the walk
          // back and the hanging up (three bows at the least, if the way back is a long one).
          let home = 0, at = s;
          for (const q of j.back) home += Math.hypot(q.x - at.x, q.z - at.z), (at = q);
          j.bowFrom = j.clock;
          j.bowTill = Math.max(j.clock + BOW * BOWS, LAMP_CHORUS_S - DIM - home / SPEED - UP);
          const first = Math.ceil(j.bowFrom / LAMP_CHORUS_LINE_S) * LAMP_CHORUS_LINE_S;
          j.even = Math.floor((j.bowTill - LINE_BOW * LAMP_CHORUS_LINE_S - first) / LAMP_CHORUS_LINE_S) + 1 < BOWS;
          if (j.view && this.camera) {
            const y = this.ground(s);
            this.camera.sideShot(v.set(s.x, y, s.z), new THREE.Vector3(j.view.deities.x, y, j.view.deities.z), j.view.side, j.view.maxSide, j.view.maxBack);
          }
          this.go('bow');
        }
        break;
      case 'bow': { // the bows, the lantern brightening to twenty times its glow
        const span = j.bowTill - j.bowFrom, k = Math.min(1, (j.clock - j.bowFrom) / span);
        this.glow = 1 + (BLESS_GLOW - 1) * k;
        let bowing: boolean;
        if (j.even) { // (little of the chorus left: three even bows, as it always was)
          const each = span / BOWS;
          bowing = (j.clock - j.bowFrom) % each < each * 0.75;
        } else { // a bow to each line of the melody: down as the line begins, up before the next; none begun that can't be finished
          const line = LAMP_CHORUS_LINE_S, into = j.clock % line, began = j.clock - into;
          bowing = began >= j.bowFrom - 1e-3 && began + line * LINE_BOW <= j.bowTill && into < line * LINE_BOW;
        }
        this.player.setAnchorAnim(bowing ? 'bow' : 'idle');
        if (k >= 1) {
          this.camera?.endShot();
          this.go('dim');
        }
        break;
      }
      case 'dim':
        this.glow = BLESS_GLOW - (BLESS_GLOW - 1) * Math.min(1, j.t / DIM);
        this.player.setAnchorAnim('idle');
        if (j.t >= DIM) this.go('back');
        break;
      case 'back':
        if (this.walk(j.back, dt)) {
          this.player.anchor(j.route.start.x, this.ground(j.route.start), j.route.start.z, j.route.start.yaw, 'ritual', 'idle');
          this.player.avatar.holdLantern(null);
          this.floater.visible = true;
          this.go('up');
        }
        break;
      case 'up': { // back onto its hook
        const k = Math.min(1, j.t / UP), e = k * k * (3 - 2 * k);
        this.floater.position.lerpVectors(this.handAt(v), j.route.hook, e);
        if (k >= 1) {
          this.net.bless(j.id, true);
          this.chorus.stop(1.4); // (the clip is fading by now: it dies away as the lamp is hung)
          this.waitUntil = performance.now() + BLESS_AGAIN_MS;
          this.hud.toast(t('lantern.blessed'));
          this.onBlessed();
          this.finish();
        }
        break;
      }
    }
    if (this.job && (j.phase === 'walk' || j.phase === 'bow' || j.phase === 'dim' || j.phase === 'back')) this.player.avatar.holdLantern(j.color, this.glow, j.route.scale, j.route.kind);
  }

  private finish() {
    this.job = null;
    this.glow = 1;
    this.chorus.stop(0.5); // (given up part-way: it stops with it)
    this.camera?.endShot();
    this.onSinging(false);
    for (const f of Object.values(this.floaters)) f.g.visible = false;
    this.player.avatar.holdLantern(null);
    this.player.release();
    this.ctx.interactions.enabled = true;
  }
}
