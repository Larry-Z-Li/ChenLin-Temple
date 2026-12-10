import * as THREE from 'three';
import { LightTrail } from '../world/lightTrail';
import { ANIMS, FLAG_CIRCLE, FLAG_CLOUD, FLAG_GLOW_SHIFT, FLAG_TRAIL_SHIFT, FLAG_WATER, FLAG_WHEEL, FLAG_INCENSE, FLAG_INCENSE_LIT, FLAG_LANTERN, FLAG_LISTENING, FLAG_MEETING, isTestName, type PlayerInfo, type Transform } from '../../../shared/protocol';
import { BLESS_GLOW } from '../activities/lanternBlessing';
import { damp, dampAngle } from '../core/math';
import { Avatar } from '../player/avatar';

interface Remote {
  /** A tester (see isTestName): kept track of, never shown. */
  hidden: boolean;
  info: PlayerInfo;
  avatar: Avatar;
  target: Transform;
  yaw: number;
  speed: number;
  trail?: LightTrail;
  circling?: boolean;
  /** Time not yet fed to the avatar's animation (it animates at ~10 Hz when far or off-screen). */
  accDt?: number;
}

const _frustum = new THREE.Frustum(), _pv = new THREE.Matrix4(), _sph = new THREE.Sphere(new THREE.Vector3(), 1.6);

/** Other players: smooth toward the latest snapshot. */
export class RemotePlayers {
  readonly map = new Map<string, Remote>();

  /** `groundAt`: our own ground and floors; nobody is drawn sunk below them (another player's game may be
   * a different version, with a hall or path where ours has none). */
  constructor(private scene: THREE.Scene, private groundAt: (x: number, z: number) => number = () => -Infinity) {}

  get count() {
    return [...this.map.values()].filter((r) => !r.hidden).length;
  }

  reset(list: (PlayerInfo & { tr: Transform })[]) {
    for (const id of [...this.map.keys()]) this.remove(id);
    list.forEach((p) => this.add(p));
  }

  add(p: PlayerInfo & { tr: Transform }) {
    if (this.map.has(p.id)) this.remove(p.id);
    const avatar = new Avatar(p.color, p.name);
    avatar.root.position.set(p.tr[0], p.tr[1], p.tr[2]);
    const hidden = isTestName(p.name);
    if (!hidden) this.scene.add(avatar.root); // (a tester flies about unseen)
    this.map.set(p.id, { hidden, info: p, avatar, target: p.tr, yaw: p.tr[3], speed: 0 });
  }

  remove(id: string) {
    const r = this.map.get(id);
    if (!r) return;
    this.scene.remove(r.avatar.root);
    r.avatar.dispose();
    r.trail?.dispose();
    this.map.delete(id);
  }

  applySnapshot(tr: Record<string, Transform>) {
    for (const id in tr) {
      const r = this.map.get(id);
      if (r) r.target = tr[id];
    }
  }

  /** The colour of the lantern a player is carrying to bless (set by the game). */
  lanternOf: (id: string) => number | null = () => null;
  /** …and whether it's a lantern or a butter lamp. */
  lampKindOf: (id: string) => 'lantern' | 'chalice' = () => 'lantern';

  update(dt: number, camera: THREE.Camera) {
    _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const [id, r] of this.map) {
      if (r.hidden) continue;
      const p = r.avatar.root.position, [x, y, z, yaw, a] = r.target;
      const dist = Math.hypot(x - p.x, z - p.z);
      if (dist > 25) p.set(x, Math.max(y, this.groundAt(x, z)), z); // teleport (e.g. just sat down far away)
      else {
        const nx = damp(p.x, x, 9, dt), nz = damp(p.z, z, 9, dt);
        r.speed = damp(r.speed, Math.hypot(nx - p.x, nz - p.z) / Math.max(dt, 1e-4), 6, dt);
        p.set(nx, Math.max(damp(p.y, y, 12, dt), this.groundAt(nx, nz)), nz);
      }
      r.yaw = dampAngle(r.yaw, yaw, 10, dt);
      r.avatar.root.rotation.y = r.yaw;
      const anim = ANIMS[a] ?? 'idle';
      // (walking but going nowhere, against something or with their tab asleep: they stand, not tread on the spot)
      r.avatar.anim = (anim === 'walk' || anim === 'run') && r.speed < 0.3 ? 'idle' : anim;
      const flags = r.target[5];
      r.avatar.setListening((flags & FLAG_LISTENING) !== 0);
      r.avatar.setMeeting((flags & FLAG_MEETING) !== 0); // (in a live session's meeting: the curved "Zoom" pane before their face)
      r.avatar.setIncense(flags & FLAG_INCENSE ? (flags & FLAG_INCENSE_LIT ? 2 : 1) : 0);
      r.avatar.setCloud((flags & FLAG_CLOUD) !== 0);
      r.avatar.holdBowl(flags & FLAG_WATER ? 2 : 0); // (a bowl of water from the pond, before them in both hands)
      r.avatar.wheelArm = (flags & FLAG_WHEEL) !== 0;
      r.circling = (flags & FLAG_CIRCLE) !== 0;
      r.avatar.hold = r.circling ? 'pHeart' : null; // (circling the stupa: the palms joined at the heart as they walk, as on their own screen)
      r.avatar.holdLantern(flags & FLAG_LANTERN ? (this.lanternOf(id) ?? 0xffc46a) : null, 1 + ((flags >> FLAG_GLOW_SHIFT) & 3) * ((BLESS_GLOW - 1) / 3), undefined, flags & FLAG_LANTERN ? this.lampKindOf(id) : 'lantern');
      const trail = (flags >> FLAG_TRAIL_SHIFT) & 7; // their trail of light from walking round the stupa
      if (trail && !r.trail) r.trail = new LightTrail(this.scene);
      r.trail?.update(dt, p, trail);
      r.avatar.setGlow((r.trail?.glow ?? 0) * 0.8);
      const cd = camera.position.distanceTo(p);
      r.avatar.setTagVisible(cd < 28);
      r.avatar.setFar(cd > (r.avatar.far ? 32 : 35)); // far: no shadows, small parts hidden
      _sph.center.set(p.x, p.y + 0.9, p.z);
      if (cd > 40 || !_frustum.intersectsSphere(_sph)) {
        // far or off-screen: animate at ~10 Hz with the time that has passed
        const acc = (r.accDt ?? 0) + dt;
        if (acc >= 0.1) { r.avatar.update(acc, r.speed); r.accDt = 0; } else r.accDt = acc;
      } else {
        r.avatar.update(dt + (r.accDt ?? 0), r.speed);
        r.accDt = 0;
      }
    }
  }

  /** Where the people circling the great stupa on autopilot are. */
  circlers() {
    return [...this.map.values()].filter((r) => r.circling && !r.hidden).map((r) => r.avatar.root.position);
  }

  /** Where those shown stand: one list, refilled each call (asked for every frame: three new arrays each time were garbage). */
  positions() {
    const out = this.shown;
    out.length = 0;
    for (const r of this.map.values()) if (!r.hidden) out.push(r.avatar.root.position);
    return out;
  }
  private shown: THREE.Vector3[] = [];
}
