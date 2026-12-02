import { settings } from '../config/settings';
import { assetUrl, ownServerUrl } from '../content/manifest';
import { damp } from '../core/math';

const FILE = 'chenlin-lamp-prayer.m4a';

/**
 * 点灯祈願文: starts when 祝福願望 is clicked, plays once. Stopped when the user turns ambient music
 * off (or when the track ends).
 */
export class LampPrayer {
  private el = (() => {
    const el = new Audio();
    el.addEventListener('error', () => {
      const own = ownServerUrl(el.src);
      if (own && el.src !== own) (el.src = own), void el.play().catch(() => {});
    });
    el.addEventListener('ended', () => (this.active = false));
    return el;
  })();
  private level = 0;
  private lastVol = -1;
  private active = false;
  /** Multiplier set by other audio (e.g. 0.3 while a chant plays). */
  duck = 1;

  constructor() {
    this.el.preload = 'auto';
    this.el.volume = 0;
  }

  get playing() {
    return this.active;
  }

  start() {
    this.active = true;
    this.el.src = assetUrl('ceremony', FILE);
    this.el.currentTime = 0;
    void this.el.play().catch(() => (this.active = false));
  }

  stop() {
    this.active = false;
    if (!this.el.paused) this.el.pause();
    this.el.currentTime = 0;
  }

  update(dt: number) {
    const target = this.active ? settings.musicVolume * this.duck : 0;
    this.level = damp(this.level, target, 2, dt);
    const v = Math.min(1, Math.max(0, this.level));
    if (Math.abs(v - this.lastVol) > 0.005 * Math.max(v, this.lastVol) + 1e-4) this.el.volume = this.lastVol = v;
    if (!this.active && this.level < 0.005 && !this.el.paused) this.el.pause();
  }
}
