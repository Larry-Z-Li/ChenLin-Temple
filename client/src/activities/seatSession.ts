import type { Anim } from '../../../shared/protocol';
import type { Seat, WorldContext } from '../core/context';
import { onLocaleChange, t } from '../i18n';
import type { NetClient } from '../net/netClient';
import type { CameraRig } from '../player/cameraRig';
import type { LocalPlayer } from '../player/localPlayer';
import type { Focus, Hud, SeatAction } from '../ui/hud';
import type { DeityViewer } from './deityViewer';
import type { LiveRoom } from './liveRoom';
import { BEAD_COUNT, type Mala } from './beads';
import type { SutraReader } from './sutraReader';

/** What each kind of seat offers, and the pose for each activity. (Chants are global, not seat-bound.) */
const SEAT_KINDS: Record<Seat['kind'], { focuses: Focus[]; anim: Record<Focus, Anim>; readBeads: Anim; bow: Anim; camPitch: number; camDist: number }> = {
  cushion: {
    focuses: ['beads', 'sutra', 'prostrate'],
    anim: { none: 'cross', beads: 'crossBeads', sutra: 'crossRead', prostrate: 'cross' }, // sitting cross-legged
    readBeads: 'crossReadBeads',
    bow: 'crossBow', camPitch: 0.18, camDist: 3.4,
  },
  bench: {
    focuses: ['beads', 'sutra'],
    anim: { none: 'sit', beads: 'sitBeads', sutra: 'sitRead', prostrate: 'sit' },
    readBeads: 'sitReadBeads',
    bow: 'sitBow', camPitch: 0.25, camDist: 4,
  },
};

/**
 * One full prostration (大禮拜): palms joined at the heart, raised to the crown, the forehead, the mouth, back to the heart;
 * kneel, lie full length face down with the arms stretched ahead, bend the arms back to join the palms above the head,
 * push up to kneeling, stand (three poses back up). Done three times; seated, the practitioner then sits again.
 */
const PROSTRATION: [Anim, number][] = [
  ['pHeart', 1.0], ['pCrown', 1.0], ['pForehead', 1.0], ['pMouth', 1.0], ['pHeart', 1.0],
  ['pKneelUp', 1.4], ['pFlat', 2.2], ['pFlatHands', 1.8], ['pPush', 1.3], ['pKneelUp', 1.3], ['idle', 1.2], // (up as down: push up to kneeling, stand)
];
const PROSTRATION_REPS = 3;

/** On your feet with beads or a sutra (no seat): you can walk with them; press it again or Esc to put them away. */
const STANDING = {
  focuses: ['beads', 'sutra', 'prostrate'] as Focus[],
  anim: { none: 'idle', beads: 'standBeads', sutra: 'standRead', prostrate: 'idle' } as Record<Focus, Anim>,
  readBeads: 'standReadBeads' as Anim,
  bow: 'bow' as Anim,
};

interface Deps {
  ctx: WorldContext;
  net: NetClient;
  player: LocalPlayer;
  rig: CameraRig;
  hud: Hud;
  mala: Mala;
  sutra: SutraReader;
}

/**
 * Sitting down (cushion or bench) and the seated activities. Simply kneeling is sitting in silence;
 * cushions add prayer beads, sutras and prostrations; benches add prayer beads and sutras.
 */
export class SeatSession {
  seat: Seat | null = null;
  focus: Focus = 'none';
  /** Beads and the sutra can be in hand together. */
  private beads = false;
  /** Whether the prayer beads are in hand. */
  get beadsOut() { return this.beads; }
  private reading = false;
  private standing = false;
  /** Prostrating on your feet (held in place for them). */
  private standProst = false;
  private pending: string | null = null;
  private prost: { rep: number; step: number; t: number } | null = null;
  private bowLeft = 0;
  /** A hall cushion's view of the altar's deities (E): set by game.ts. */
  deityView: DeityViewer | null = null;
  /** The live room's pill (shown on a seat in a hall that has one: the Marici hall). */
  liveRoom: LiveRoom | null = null;
  /** One full prostration (大禮拜) done (功德). */
  onProstration: () => void = () => {};

  constructor(private d: Deps) {
    onLocaleChange(() => this.seatPrompt()); // (the language changed while seated: "View the deity" kept the one you sat down in, set once as it is)
    for (const s of d.ctx.seats.values()) {
      d.ctx.interactions.add({
        id: s.id, x: s.x, z: s.z, radius: s.kind === 'bench' ? 1.0 : 0.9,
        prompt: () => (s.occupiedBy ? { text: t('prompt.seatTaken'), busy: true } : (this.deityView?.canView(s) ? { text: t('prompt.sitCultivate'), gold: true } : { text: t(s.kind === 'bench' ? 'prompt.bench' : 'prompt.sit') })),
        onInteract: () => this.request(s),
      });
    }
    d.net.on('seat', (seat, by) => this.onSeat(seat, by));
    d.net.on('seatDenied', (seat) => {
      if (this.pending === seat) {
        this.pending = null;
        d.hud.toast(t('seat.denied'));
      } else if (this.seat?.id === seat) this.leave(); // (re-claimed after a reconnect, and someone sat there meanwhile: up)
    });
    d.net.on('welcome', (msg) => {
      for (const s of d.ctx.seats.values()) s.occupiedBy = msg.seats[s.id] ?? null;
      // Reconnected while seated: re-claim the seat; taken meanwhile (or another server's), stand up rather than sit on them.
      if (this.seat && msg.seats[this.seat.id]) this.leave();
      else if (this.seat) d.net.requestSeat(this.seat.id, null);
    });
    d.mala.onCount = (n, round) => this.renderBeads(n, round);
  }

  get seated() {
    return !!this.seat;
  }

  /** The seat sat on (its id), or null. */
  get seatId() {
    return this.seat?.id ?? null;
  }

  /** Beads or a sutra while standing. */
  get standingFocus() {
    return this.standing;
  }

  private kind() {
    return this.standing ? STANDING : SEAT_KINDS[this.seat?.kind ?? 'cushion'];
  }

  /**
   * Beads or a sutra on your feet: stay where you are; the same button again stops. Prostrations (大禮拜) on your feet:
   * made right where you stand, held in place till they're done (or stopped). Seated, it's the seat's.
   */
  standAction(f: 'beads' | 'sutra' | 'prostrate') {
    if (this.seat) return this.setFocus(f);
    const { player } = this.d;
    if (!this.standing) {
      if (player.mode !== 'free') return;
      this.standing = true;
    }
    if (f === 'prostrate' && this.focus !== 'prostrate') {
      player.anchor(player.pos.x, player.pos.y, player.pos.z, player.yaw, 'ritual', 'idle');
      this.standProst = true;
    }
    this.setFocus(f);
  }

  /** Put the beads or sutra away and walk on. */
  endStanding() {
    if (this.standing) this.setFocus('none');
  }

  private request(s: Seat) {
    if (this.standing) this.endStanding(); // sitting down: the standing beads / sutra go, the seat's take over
    if (this.seat || this.d.player.mode !== 'free') return;
    this.pending = s.id;
    this.d.net.requestSeat(s.id, null);
  }

  /** Sit on the nearest free seat among `ids` (e.g. cave mats). No-op if already seated or none free. */
  sitNearest(ids: string[], fromX: number, fromZ: number) {
    if (this.seat || this.d.player.mode !== 'free') return;
    let best: Seat | null = null, bd = Infinity;
    for (const id of ids) {
      const s = this.d.ctx.seats.get(id);
      if (!s || s.occupiedBy) continue;
      const d = (s.x - fromX) ** 2 + (s.z - fromZ) ** 2;
      if (d < bd) [best, bd] = [s, d];
    }
    if (best) this.request(best);
  }

  private onSeat(id: string, by: string | null) {
    const s = this.d.ctx.seats.get(id);
    if (!s) return;
    s.occupiedBy = by;
    if (by === this.d.net.id && this.pending === id) {
      this.pending = null;
      this.sit(s);
    } else if (this.seat === s && by !== this.d.net.id && by !== null) {
      this.leave(); // lost the seat (e.g. server restart race)
    }
  }

  private sit(s: Seat) {
    const { player, rig, hud, ctx } = this.d;
    const kind = SEAT_KINDS[s.kind];
    this.seat = s;
    player.anchor(s.x, s.y, s.z, s.yaw, 'seated', kind.anim.none);
    ctx.interactions.enabled = false;
    this.deityView?.setSeat(s);
    this.seatPrompt();
    hud.showSeatBar(s.kind);
    this.liveRoom?.setHall(s.hallId);
    rig.lookAlong(s.yaw, kind.camPitch, kind.camDist);
    this.setFocus('none');
  }

  /**
   * The seated buttons: two, Q looking at the deities (gold) and E standing you up (none where there are no deities to
   * look at: the seat bar's own stand button); in a live session's Zoom meeting E alone, centred (the view of the altar
   * would cover the meeting: game.ts asks again as you go in and come out).
   */
  seatPrompt() {
    if (!this.seat) return;
    const can = !!this.deityView?.canView(this.seat);
    this.d.hud.setPrompt(can && !this.liveRoom?.inMeeting ? t('deity.view.prompt') : null, false, false, 'Q', false, true);
    this.d.hud.setStandPrompt(can);
  }

  /** E (or the prompt) on a hall cushion: pan in to the altar's deities (not in a Zoom meeting: seatPrompt). */
  viewDeity() {
    const v = this.deityView;
    if (!this.seat || !v || !v.canView(this.seat) || v.active || this.liveRoom?.inMeeting) return false;
    this.setFocus('none');
    return v.open(this.seat);
  }

  stand() {
    if (!this.seat) return;
    this.d.net.requestSeat(null, this.seat.id);
    this.leave();
  }

  private leave() {
    const { player, hud, ctx, rig, net } = this.d;
    this.deityView?.abort();
    this.setFocus('none');
    if (this.seat) {
      player.pos.x += this.seat.exit[0];
      player.pos.z += this.seat.exit[1];
      if (this.seat.occupiedBy === net.id) this.seat.occupiedBy = null;
    }
    this.seat = null;
    player.release();
    ctx.interactions.enabled = true;
    hud.showSeatBar(null);
    this.liveRoom?.setHall(undefined);
    hud.setStandPrompt(false);
    rig.lookAlong(rig.yaw, 0.3, 6);
  }

  /**
   * Beads and a sutra each toggle, and can be held together (the beads move to the left hand);
   * prostrations put both away; 'none' stops everything.
   */
  setFocus(f: Focus) {
    const { mala, sutra, hud, player } = this.d;
    const kind = this.kind();
    if (f !== 'none' && !kind.focuses.includes(f)) return;
    const prostrate = f === 'prostrate' && this.focus !== 'prostrate';
    if (f === 'beads') this.beads = !this.beads;
    else if (f === 'sutra') this.reading = !this.reading;
    else this.beads = this.reading = false; // 'none', or prostrations
    this.focus = prostrate ? 'prostrate' : this.reading ? 'sutra' : this.beads ? 'beads' : 'none';
    mala.show(this.beads);
    mala.setLeftHand(this.reading);
    void sutra.show(this.reading);
    hud.showBeadButtons(this.beads);
    document.body.classList.toggle('beads-sutra', this.beads && this.reading); // make room on screen for both
    this.prost = prostrate ? { rep: 0, step: 0, t: 0 } : null;
    this.bowLeft = 0;
    if (this.beads) this.renderBeads(mala.count, mala.round);
    else if (!prostrate) hud.setInfo(null);
    hud.setSeatState([this.beads && 'beads', this.reading && 'sutra', prostrate && 'prostrate'].filter(Boolean) as Focus[]);
    if (this.standing) { // free to walk: just what's in hand, and ← → for the beads
      if (this.standProst && !prostrate) (this.standProst = false), player.release(); // (prostrations done or stopped: on your way)
      if (this.focus === 'none') this.standing = false;
      player.holdAnim = this.standing ? this.pose() : null;
      player.arrowsForBeads = this.standing && this.beads;
      return;
    }
    player.setAnchorAnim(this.pose());
  }

  /** At rest where you are (on the cushion or bench, or on your feet, with what's in hand), never part-way through a
   * prostration or a bow; null when not seated or standing at practice. */
  restPose(): Anim | null {
    return this.seat || this.standing ? this.pose() : null;
  }

  /** The pose for what's in hand now. */
  private pose(): Anim {
    const kind = this.kind();
    return this.beads && this.reading ? kind.readBeads : kind.anim[this.focus];
  }

  action(a: SeatAction) {
    if (!this.seat) return;
    if (a === 'stand') return this.stand();
    this.setFocus(a);
  }

  /** Seated bow (合掌). Not during prostrations, which already include bowing. */
  bow() {
    if ((!this.seat && !this.standing) || this.focus === 'prostrate') return;
    this.bowLeft = 2.4;
    if (this.standing) this.d.player.gesture(this.kind().bow, 2.4);
    else this.d.player.setAnchorAnim(this.kind().bow);
  }

  private renderBeads(n: number, round: number) {
    if (!this.beads) return;
    this.d.hud.setInfo(`${t('beads.count', { n, total: BEAD_COUNT })} · ${t('beads.rounds', { n: round + 1 })} · ${t('beads.hint')}`);
  }

  /** Keyboard while seated; returns true if consumed. */
  handleKey(e: KeyboardEvent) {
    if (this.standing) {
      if (this.reading && this.d.sutra.handleKey(e)) return true;
      if (e.code === 'Escape') return this.endStanding(), true;
      if ((e.code === 'ArrowRight' || e.code === 'ArrowLeft') && this.beads) return this.d.mala.step(e.code === 'ArrowRight' ? 1 : -1), true;
      return false;
    }
    if (!this.seat) return false;
    // E stands you up, from the cushion or from the view of the deities (not mid-cultivation: Q or Esc leaves that first); Q looks at the deities
    if (this.deityView?.active) return this.deityView.handleKey(e) || true; // (the view takes every key: R, Q, E, Esc, ← →, A D)
    if (e.code === 'KeyQ' && !e.repeat && this.viewDeity()) return true;
    if (this.reading && this.d.sutra.handleKey(e)) return true;
    switch (e.code) {
      case 'KeyB': if (!e.repeat) this.bow(); return true;
      case 'Escape':
      case 'KeyE':
        if (e.repeat) return true;
        if (e.code === 'Escape' && this.focus !== 'none') this.setFocus('none');
        else this.stand();
        return true;
      case 'ArrowRight':
      case 'ArrowLeft':
        if (this.beads) return this.d.mala.step(e.code === 'ArrowRight' ? 1 : -1), true;
      // fall through: no beads in hand, ← → walk like the rest
      case 'KeyW': case 'KeyA': case 'KeyS': case 'KeyD': case 'ArrowUp': case 'ArrowDown':
        // walking off: up from the seat, and on your way (the key still held walks you). Before, these did nothing seated,
        // and someone dressed alike walking about behind you looked like your own keys moving them (a teacher's report).
        // Not in a live session's meeting (Zoom over the temple: a stray key mustn't take you out of it).
        if (!e.repeat && !this.liveRoom?.inMeeting) this.stand();
        return true;
    }
    return false;
  }

  update(dt: number) {
    if (this.bowLeft > 0 && (this.bowLeft -= dt) <= 0 && this.seat) this.d.player.setAnchorAnim(this.pose());
    const p = this.prost;
    if (p) {
      p.t += dt;
      if (p.t >= PROSTRATION[p.step][1]) {
        p.t = 0;
        if (++p.step >= PROSTRATION.length) {
          p.step = 0;
          this.onProstration();
          if (++p.rep >= PROSTRATION_REPS) return this.setFocus('none'); // back to sitting
        }
      }
      this.d.player.setAnchorAnim(PROSTRATION[p.step][0]);
      this.d.hud.setInfo(t('prostrate.progress', { n: p.rep + 1, total: PROSTRATION_REPS })); // (the HUD only touches the DOM when the text changes)
    }
  }
}
