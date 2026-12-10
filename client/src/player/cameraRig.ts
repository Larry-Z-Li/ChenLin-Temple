import * as THREE from 'three';
import type { Ground } from '../core/ground';
import { clamp, damp, dampAngle } from '../core/math';

/** Let go of any words picked out on the page (a stray long press on a phone), so a drag over the world turns the camera. */
function clearSelection() {
  const sel = document.getSelection();
  if (sel && !sel.isCollapsed) sel.removeAllRanges();
}

/** Third-person orbit camera with wall avoidance. Drag to look, scroll to zoom. */
/** How far up you can tilt (radians below the horizontal for the camera, i.e. looking up). */
const MIN_PITCH = -1.25;

const _dir = new THREE.Vector3(), _pos = new THREE.Vector3(), _over = new THREE.Vector3(), _look = new THREE.Vector3(), _aim = new THREE.Vector3();
/**
 * Round the camera, where its clearance of the ground is looked for: a hand's breadth out (the view's near edge is
 * nearer still). It was 0.7 m: on a narrow stair beside a wall the ring kept touching the rock and letting it go, and
 * the camera was lifted a metre or more each time and dropped again: it bobbed up and down all the way up.
 */
const RING = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [Math.cos((k * Math.PI) / 4) * 0.3, Math.sin((k * Math.PI) / 4) * 0.3] as const);

export class CameraRig {
  yaw = 0; // 0 = camera south of the player, looking north
  pitch = 0.3;
  private dist = 6;
  private targetDist = 6;
  private curDist = 6;
  /** How far the camera is lifted over the ground under it (eased: up quickly, down slowly). */
  private lift = 0;
  private focus = new THREE.Vector3();
  private ray = (() => {
    const r = new THREE.Raycaster();
    r.layers.enableAll(); // hall interiors live on their own layers (see interiorCull)
    return r;
  })();
  private hits: THREE.Intersection[] = [];
  private dragging = false;
  private last = { x: 0, y: 0 };
  /** Active touches, for pinch-to-zoom. */
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private lastUserLook = 0;
  /** When set, the camera eases toward this yaw until the user drags. */
  private yawGoal: number | null = null;
  /**
   * A held shot (see sideShot): where the camera stands and what it looks at, how far into it we are (0–1, eased both
   * ways: a slow pan in, and back to the usual view behind the player when it's let go), and when it was asked for.
   */
  private shot = { pos: new THREE.Vector3(), look: new THREE.Vector3(), on: false, k: 0, at: 0, checked: false };

  constructor(private camera: THREE.PerspectiveCamera, dom: HTMLElement) {
    dom.addEventListener('pointerdown', (e) => {
      // The first finger down: no other is down, so forget any whose lift never came (a long press that picked out a
      // word on a phone loses its touch without a pointerup; kept, it made every later drag one half of a pinch).
      if (e.isPrimary) this.pointers.clear();
      clearSelection();
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.dragging = this.pointers.size === 1;
      this.yawGoal = null;
      this.last = { x: e.clientX, y: e.clientY };
      if (this.pointers.size === 2) this.pinchDist = this.spread();
      dom.setPointerCapture(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2) {
        const d = this.spread();
        if (this.pinchDist > 0 && d > 0) this.targetDist = clamp(this.targetDist * (this.pinchDist / d), 1.8, 16);
        this.lastUserLook = performance.now();
        this.pinchDist = d;
        return;
      }
      if (!this.dragging) return;
      this.lastUserLook = performance.now();
      this.yaw -= (e.clientX - this.last.x) * 0.005;
      this.pitch = clamp(this.pitch + (e.clientY - this.last.y) * 0.004, MIN_PITCH, 1.25);
      this.last = { x: e.clientX, y: e.clientY };
    });
    const end = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.dragging = false;
      this.pinchDist = 0;
    };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
    dom.addEventListener('lostpointercapture', end);
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener(
      'wheel',
      (e) => {
        this.targetDist = clamp(this.targetDist * (e.deltaY > 0 ? 1.12 : 0.89), 1.8, 16);
        this.lastUserLook = performance.now();
        e.preventDefault();
      },
      { passive: false },
    );
  }

  /** True if the user moved the camera in the last couple of seconds (don't fight them). */
  userLooking() {
    return performance.now() - this.lastUserLook < 2000;
  }

  private spread() {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  /** Change pitch / distance only: the camera keeps facing where it faces (e.g. riding a cloud). */
  frame(pitch: number, dist: number) {
    this.pitch = pitch;
    this.targetDist = dist;
  }

  /** Face this way now, with no easing toward any earlier goal. */
  setYaw(yaw: number) {
    this.yaw = yaw;
    this.yawGoal = null;
  }

  /** Smoothly turn to look along `yaw` (e.g. toward the altar when kneeling). */
  lookAlong(yaw: number, pitch?: number, dist?: number) {
    this.yawGoal = yaw;
    if (pitch !== undefined) this.pitch = pitch;
    if (dist !== undefined) this.targetDist = dist;
  }

  /**
   * Pan round to a view from the side of two things (the one praying, at `a`, and the altar's deities, at `b`; both on
   * the floor), and hold it until endShot or until the user moves the camera. From the side given (`side`: a direction
   * on the ground, across the line between them), at most `maxSide` out. Where the screen is too narrow to hold both
   * from square-on (a phone held upright), the camera stands further back behind `a` (at most `maxBack`), looking
   * along past it: a view over the shoulder, from the side.
   */
  sideShot(a: THREE.Vector3, b: THREE.Vector3, side: { x: number; z: number }, maxSide: number, maxBack: number) {
    const ux = b.x - a.x, uz = b.z - a.z, d = Math.hypot(ux, uz) || 1, fx = ux / d, fz = uz / d;
    const sl = Math.hypot(side.x, side.z) || 1, sx = side.x / sl, sz = side.z / sl;
    const half = Math.atan(Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect) * 0.7; // (both well inside the frame's width)
    const D = Math.max(1.5, Math.min(maxSide, d * 1.5));
    let back = -d / 2, aA = 0, aB = 0; // (square-on, level with the middle of the two, to begin with)
    for (; ; back += 0.25) {
      aA = Math.atan2(back, D), aB = Math.atan2(back + d, D); // the angles to each, from straight across
      if ((aB - aA) / 2 <= half || back >= maxBack) break;
    }
    const mid = (aA + aB) / 2, reach = D * Math.tan(mid) - back; // where the middle of the view meets the line between them
    this.shot.pos.set(a.x - fx * back + sx * D, a.y + 1.6, a.z - fz * back + sz * D);
    this.shot.look.set(a.x + fx * reach, a.y + 1.95, a.z + fz * reach);
    this.shot.on = true;
    this.shot.checked = false;
    this.shot.at = performance.now();
  }

  /** Let the shot go: the camera eases back behind the player. */
  endShot() {
    this.shot.on = false;
  }

  update(dt: number, target: THREE.Vector3, headHeight: number, blockers: THREE.Object3D[], ground: Ground) {
    if (this.yawGoal !== null) this.yaw = dampAngle(this.yaw, this.yawGoal, 4, dt);
    this.dist = damp(this.dist, this.targetDist, 8, dt);
    this.focus.set(target.x, target.y + headHeight, target.z);

    const cp = Math.cos(this.pitch);
    const dir = _dir.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);

    // Pull in if a wall/roof is between the player and the camera.
    let allowed = this.dist;
    this.ray.set(this.focus, dir);
    this.ray.far = this.dist + 0.3;
    this.hits.length = 0; // (one array for every frame's hits)
    const hit = this.ray.intersectObjects(blockers, false, this.hits)[0];
    if (hit) allowed = Math.max(0.4, hit.distance - 0.3);
    // …and where the ground rises steeply across the way (a cliff), rather than lifting the camera up over it. Found to
    // a tenth of a metre: looked for a metre at a time, it stopped up to a metre inside a sheer face (the gorge's walls
    // behind the lookouts), was lifted to the ground's height there, the cliff's top, and jumped about with your back to it.
    const cliff = (s: number) => ground.heightAt(this.focus.x + dir.x * s, this.focus.z + dir.z * s) + 0.3 > this.focus.y + dir.y * s + 1.2;
    for (let s = 0.5; s < allowed + 0.4; s += 0.5) {
      if (!cliff(s)) continue;
      let f = s;
      while (f > 0.25 && cliff(f - 0.1)) f -= 0.1;
      allowed = Math.max(0.4, Math.min(allowed, f - 0.4));
      break;
    }
    // Over a slope's rise (never up a cliff), clear of the ground all round it, not only under it: on a steep face the
    // rock rose within a hand's breadth beside the camera (and the drawn ground, its grid 0.6 m, stands above the true
    // ground at a sheer face's foot), and the view's near edge cut into it: a black slab of sky where the rock should
    // be, coming and going as you turned. Where it can't rise clear, it comes in nearer you: found here, before the
    // easing out, so it settles. (Pulled in after it, it eased out again the next frame, touched the rock, was pulled
    // in and lifted, and so on: on the cliff patio, its back wall behind you, the view flicked between two every frame.)
    const clearance = (x: number, z: number) => {
      let h = ground.heightAt(x, z);
      for (const [dx, dz] of RING) h = Math.max(h, ground.heightAt(x + dx, z + dz));
      return h + 0.35;
    };
    const over = (s: number) => clearance(this.focus.x + dir.x * s, this.focus.z + dir.z * s) > this.focus.y + dir.y * s + 1.6;
    if (over(allowed)) {
      let f = allowed;
      while (f > 0.45 && over(f)) f -= 0.2;
      allowed = Math.max(0.4, f);
    }
    this.curDist = allowed < this.curDist ? allowed : damp(this.curDist, allowed, 5, dt);

    const pos = _pos.copy(this.focus).addScaledVector(dir, this.curDist);
    const lift = clamp(clearance(pos.x, pos.z) - pos.y, 0, 1.6); // (up over the ground's rise: quickly, so it doesn't sink in; back down slowly, so a bump passed doesn't drop it)
    this.lift = lift > this.lift ? damp(this.lift, lift, 16, dt) : damp(this.lift, lift, 2.5, dt);
    pos.y += this.lift;
    // Tilting up past the horizon: glide in to just above the head and look up the same way (at the sky,
    // not the back of your own head); tilting back down returns to the usual view from behind.
    const up = clamp((-0.1 - this.pitch) / 0.75, 0, 1), k = up * up * (3 - 2 * up);
    if (k > 0) {
      const over = _over.copy(this.focus);
      over.y += 0.38;
      over.addScaledVector(dir, 0.15);
      pos.lerp(over, k);
      this.camera.position.copy(pos);
      this.camera.lookAt(_look.copy(pos).sub(dir)); // along the view direction, from wherever the camera now is
      return;
    }
    const s = this.shot;
    if (s.on && this.lastUserLook > s.at) s.on = false; // (the user took the camera: theirs again)
    s.k = clamp(s.k + (s.on ? dt / 2.6 : -dt / 1.6), 0, 1);
    if (s.k > 0) {
      if (s.on && !s.checked) { // once: a pillar or wall between the two and the camera, and it stands this side of it
        s.checked = true;
        const to = _aim.copy(s.pos).sub(s.look), far = to.length();
        this.ray.set(s.look, to.divideScalar(far));
        this.ray.far = far + 0.3;
        this.hits.length = 0;
        const h = this.ray.intersectObjects(blockers, false, this.hits)[0];
        if (h) s.pos.copy(s.look).addScaledVector(to, Math.max(1.2, h.distance - 0.4));
      }
      const e = s.k * s.k * (3 - 2 * s.k);
      this.camera.position.copy(pos.lerp(s.pos, e));
      this.camera.lookAt(_aim.copy(this.focus).lerp(s.look, e));
      return;
    }
    this.camera.position.copy(pos);
    this.camera.lookAt(this.focus);
  }
}
