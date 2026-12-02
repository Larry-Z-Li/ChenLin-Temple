import { settings } from '../config/settings';
import { assetUrl, ownServerUrl } from '../content/manifest';
import { damp } from '../core/math';

export type CaveTrack = 'short' | 'full';

const FILES: Record<CaveTrack, string> = {
  short: '528hz-purification.m4a',
  full: '528hz-purification-1h.m4a',
};

/**
 * 洞瀑 recess meditation music (ceremony/528hz-*). Choice of short cut or full hour; ducks under chants.
 * While playing, the outdoor soundscape should hush (see Soundscape.hush).
 */
export class CaveMeditation {
  private el = (() => {
    const el = new Audio();
    el.addEventListener('error', () => {
      const own = ownServerUrl(el.src);
      if (own && el.src !== own) (el.src = own), void el.play().catch(() => {});
    });
    el.addEventListener('ended', () => {
      if (!this.active && !this.track) return;
      this.active = false;
      this.track = null;
      this.onStop();
    });
    return el;
  })();
  private level = 0;
  private lastVol = -1;
  private active = false;
  track: CaveTrack | null = null;
  /** Multiplier set by other audio (e.g. 0.3 while a chant plays). */
  duck = 1;
  /** Fired when playback stops (Stop, track end, or music muted). */
  onStop: () => void = () => {};

  constructor() {
    this.el.preload = 'auto';
    this.el.volume = 0;
  }

  get playing() {
    return this.active;
  }

  play(which: CaveTrack) {
    this.active = true;
    this.track = which;
    this.el.src = assetUrl('ceremony', FILES[which]);
    this.el.currentTime = 0;
    void this.el.play().catch(() => {
      this.active = false;
      this.track = null;
      this.onStop();
    });
  }

  stop() {
    if (!this.active && !this.track) return;
    this.active = false;
    this.track = null;
    if (!this.el.paused) this.el.pause();
    this.el.currentTime = 0;
    this.onStop();
  }

  update(dt: number) {
    const target = this.active && settings.musicOn ? settings.musicVolume * this.duck : 0;
    this.level = damp(this.level, target, 2, dt);
    const v = Math.min(1, Math.max(0, this.level));
    if (Math.abs(v - this.lastVol) > 0.005 * Math.max(v, this.lastVol) + 1e-4) this.el.volume = this.lastVol = v;
    if ((!this.active || !settings.musicOn) && this.level < 0.005 && !this.el.paused) this.el.pause();
    if (!settings.musicOn && this.active) this.stop();
  }
}
