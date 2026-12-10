import type * as THREE from 'three';
import { STUPA_COURT, STUPA_RING } from '../config/layout';
import type { WorldContext } from '../core/context';
import { damp } from '../core/math';
import type { Input } from '../core/input';
import type { CameraRig } from '../player/cameraRig';
import type { LocalPlayer } from '../player/localPlayer';
import { t } from '../i18n';

/**
 * 繞塔 on autopilot: Q in the stupa court sets you walking clockwise round the great stupa along a rounded square, and
 * mashing E sets the pace (nothing: you stand; a few presses a second: a walk; ten: nearly a run). Q again, or walking
 * yourself, ends it. There are several concentric lanes (the innermost first); you take the innermost one that isn't
 * crowded (about 2.5 m of lane per person), judged from the other circlers' positions. All the lanes steer clear of the
 * stupa's platform and the stanchions (they all lie on the red carpet inside them), the wheel galleries, the flag poles and the corner pavilions.
 */

/** Half-sizes of the lanes (m from the stupa's middle to the lane's side), innermost first. */
export const CIRCLE_LANES = [14.2, 16.6, 19.0]; // (all on the red carpet: between the platform's foot, 12 m out, and the stanchions, 20 m)
const CORNER_R = 3.5;
const SPACING = 2.5;
const V_MAX = 6.0, RATE_REF = 2, RATE_MAX = 10, WINDOW = 1.2;
const APPROACH = 3.8;
const PLATFORM_HALF = 12.6;

const laneLength = (h: number) => 8 * (h - CORNER_R) + 2 * Math.PI * CORNER_R;

/** The point (relative to the stupa) and heading at arc length `s` along the lane, clockwise from above, starting at the north side's west end. */
const laneGeo = new Map<number, { a: number; L: number; str: number; arc: number }>();
const PI2 = Math.PI / 2;
export function lanePoint(h: number, s: number): { x: number; z: number; dx: number; dz: number } {
  const r = CORNER_R;
  let g = laneGeo.get(h);
  if (!g) laneGeo.set(h, (g = { a: h - r, L: laneLength(h), str: 2 * (h - r), arc: PI2 * r }));
  const { a, L, str, arc } = g;
  s = ((s % L) + L) % L;
  // eight legs, clockwise from the north side's west end: straight, corner, straight, corner, …
  for (let i = 0; i < 8; i++) {
    const len = i & 1 ? arc : str;
    if (s > len) { s -= len; continue; }
    if (!(i & 1)) {
      switch (i) {
        case 0: return { x: -a + s, z: -h, dx: 1, dz: 0 };
        case 2: return { x: h, z: -a + s, dx: 0, dz: 1 };
        case 4: return { x: a - s, z: h, dx: -1, dz: 0 };
        default: return { x: -h, z: a - s, dx: 0, dz: -1 };
      }
    }
    const th = (PI2 * (i - 1)) / 2 + s / r, cx = i === 1 || i === 3 ? a : -a, cz = i === 1 || i === 7 ? -a : a;
    return { x: cx + r * Math.sin(th), z: cz - r * Math.cos(th), dx: Math.cos(th), dz: Math.sin(th) };
  }
  return { x: -a, z: -h, dx: 1, dz: 0 };
}

/** Which lane a point stands on (null: none). */
export function laneAt(x: number, z: number): number | null {
  const d = Math.max(Math.abs(x - STUPA_COURT.x), Math.abs(z - STUPA_COURT.z));
  let best = -1, bd = 1.6;
  CIRCLE_LANES.forEach((h, i) => { if (Math.abs(d - h) < bd) (bd = Math.abs(d - h)), (best = i); });
  return best < 0 ? null : best;
}

export class CircleWalk {
  active = false;
  /** Pace, m/s. */
  speed = 0;
  /** Started circling: put away whatever is in hand. */
  onStart: () => void = () => {};
  /** A press of E (the button's bounce). */
  onPress: () => void = () => {};
  lane = 0;
  private s = 0;
  private approaching = false;
  private presses: number[] = [];
  private lastPress = 0;

  constructor(private ctx: WorldContext, private player: LocalPlayer, private rig: CameraRig, private others: () => THREE.Vector3[]) {}

  /** Where a circle can be started: on the red carpet round the stupa (off the platform, inside the stanchions' rounded square). */
  inCourt(x: number, z: number) {
    const ax = Math.abs(x - STUPA_COURT.x), az = Math.abs(z - STUPA_COURT.z), h = STUPA_RING.half - 0.4, a = STUPA_RING.half - STUPA_RING.corner;
    const inRing = ax <= a || az <= a ? Math.max(ax, az) <= h : Math.hypot(ax - a, az - a) <= h - a;
    return Math.max(ax, az) > PLATFORM_HALF && inRing;
  }

  get canStart() {
    return !this.active && !this.player.flying && this.player.mode === 'free' && this.inCourt(this.player.pos.x, this.player.pos.z);
  }

  /** How fast we're mashing, 0 … 1. */
  get mashLevel() {
    return Math.min(1, this.rate() / RATE_MAX);
  }

  private rate() {
    const now = performance.now();
    while (this.presses.length && now - this.presses[0] > WINDOW * 1000) this.presses.shift();
    return this.presses.length / WINDOW;
  }

  start() {
    if (!this.canStart) return;
    const p = this.player.pos, cx = STUPA_COURT.x, cz = STUPA_COURT.z;
    // the innermost lane with room: others on it, against its length / 2.5 m each
    const mine = new Array(CIRCLE_LANES.length).fill(0);
    for (const o of this.others()) {
      const l = laneAt(o.x, o.z);
      if (l !== null) mine[l]++;
    }
    let lane = CIRCLE_LANES.findIndex((h, i) => mine[i] < Math.floor(laneLength(h) / SPACING));
    if (lane < 0) lane = CIRCLE_LANES.length - 1; // all full: the outermost takes the rest
    this.lane = lane;
    // the nearest point of the lane to where we stand
    const h = CIRCLE_LANES[lane], L = laneLength(h);
    let bs = 0, bd = Infinity;
    for (let s = 0; s < L; s += 0.1) {
      const q = lanePoint(h, s), d = Math.hypot(cx + q.x - p.x, cz + q.z - p.z);
      if (d < bd) (bd = d), (bs = s);
    }
    this.s = bs;
    this.approaching = bd > 0.05;
    this.speed = 0;
    this.presses = [];
    this.active = true;
    this.onStart();
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.speed = 0;
    this.player.speed = 0;
    this.player.avatar.anim = 'idle';
    this.player.avatar.hold = this.player.holdAnim; // (the palms part again: back to whatever was in hand)
    this.rig.setYaw(this.rig.yaw); // (the camera is free again)
  }

  pressE() {
    const now = performance.now();
    if (!this.active || now - this.lastPress < 80) return;
    this.lastPress = now;
    this.presses.push(now);
    this.onPress();
  }

  prompt(): { text: string; busy: boolean; mash: boolean } {
    return { text: t('prompt.circleMash'), busy: false, mash: true };
  }

  /** Per frame while active: ends itself if we walk off by hand or leave the court. */
  update(dt: number, input: Input) {
    if (!this.active) return;
    const p = this.player;
    if (input.isDown('KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight') || input.stick.x || input.stick.y || p.mode !== 'free' || p.flying || Math.max(Math.abs(p.pos.x - STUPA_COURT.x), Math.abs(p.pos.z - STUPA_COURT.z)) > STUPA_COURT.half) {
      this.stop();
      return;
    }
    const rate = Math.min(RATE_MAX, this.rate());
    const target = rate > 0 ? (V_MAX * Math.log(1 + rate / RATE_REF)) / Math.log(1 + RATE_MAX / RATE_REF) : 0;
    this.speed = damp(this.speed, target, target > this.speed ? 5 : 1.8, dt);
    if (target === 0 && this.speed < 0.1) this.speed = 0;
    const cx = STUPA_COURT.x, cz = STUPA_COURT.z, h = CIRCLE_LANES[this.lane];
    let x = p.pos.x, z = p.pos.z, yaw = p.yaw, v = this.speed;
    if (this.approaching) {
      const q = lanePoint(h, this.s), tx = cx + q.x, tz = cz + q.z, dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz);
      v = Math.max(APPROACH, this.speed);
      const step = Math.min(d, v * dt);
      if (d > 1e-4) { x += (dx / d) * step; z += (dz / d) * step; yaw = Math.atan2(-dx, -dz); }
      if (d - step < 0.03) this.approaching = false;
    } else {
      this.s += v * dt;
      const q = lanePoint(h, this.s);
      x = cx + q.x;
      z = cz + q.z;
      if (v > 0.01) yaw = Math.atan2(-q.dx, -q.dz);
    }
    const y = this.ctx.ground.heightAt(x, z);
    // round the stupa with the palms joined at the heart (合掌), walking or waiting (asked by a visitor: before, the arms
    // swung as on any walk, and there was no joining them while circling)
    p.avatar.hold = 'pHeart';
    p.puppet(dt, x, y, z, yaw, v > 0.15 ? v : 0, v > 4.9, 'pHeart');
    // The camera comes round with you: outside you and a little behind, looking in at the stupa, so each side's Buddha is
    // seen face on as you come to it (left where it was, half the way round showed the court with the stupa behind you,
    // and the Buddhas only from their corners: a visitor's report). Drag to look about: it comes back two seconds after.
    if (!this.rig.userLooking()) {
      const ox = x - cx, oz = z - cz, ol = Math.hypot(ox, oz) || 1, q = lanePoint(h, this.s);
      this.rig.lookAlong(Math.atan2(ox / ol - q.dx * 0.55, oz / ol - q.dz * 0.55));
    }
  }
}
