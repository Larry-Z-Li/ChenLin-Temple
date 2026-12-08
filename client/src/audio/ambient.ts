import { saveSettings, settings } from '../config/settings';
import { assetUrl, loadAmbient, ownServerUrl, type AudioEntry } from '../content/manifest';
import { damp } from '../core/math';
import { audioCtx, elementGain, elementVolumeIgnored } from './sfx';

/** Background ambience playlist (shuffled, looping) with fade + ducking under chants. */
export class Ambient {
  private tracks: AudioEntry[] = [];
  private el = (() => {
    const el = new Audio();
    el.addEventListener('error', () => { const own = ownServerUrl(el.src); if (own && el.src !== own) (el.src = own), void el.play().catch(() => {}); }); // (CDN failed: our own server)
    return el;
  })();
  private idx = -1;
  private level = 0;
  /** Multiplier set by other audio (e.g. 0.3 while a chant plays). */
  duck = 1;
  /** Hushed for a while (in a live session's meeting): silent, without the setting changing (it plays again after). */
  private hushed = false;

  constructor() {
    this.el.preload = 'auto';
    this.el.volume = 0;
    // (an iPhone ignores the element's volume: the music played as loud at any setting, and on under a chant; so
    // through a volume of ours there, as chants are. Elsewhere the element's own, as ever)
    if (elementVolumeIgnored) (this.el.crossOrigin = 'anonymous'), (this.gain = elementGain(this.el));
    this.el.addEventListener('ended', () => this.next());
  }

  get available() {
    return this.tracks.length > 0;
  }

  async init() {
    this.tracks = (await loadAmbient()).sort(() => Math.random() - 0.5);
    if (settings.musicOn) this.next();
  }

  setOn(on: boolean) {
    settings.musicOn = on;
    saveSettings();
    if (on && this.el.paused) {
      if (this.idx < 0) this.next();
      else void this.el.play().catch(() => {});
    }
  }

  /** Silent meanwhile (a meeting), or back as the setting says: the setting itself left alone. (It was set off for the
   * meeting, and saved so: after one meeting the music stayed off on every visit.) */
  hush(on: boolean) {
    this.hushed = on;
    if (!on && settings.musicOn && this.el.paused) {
      if (this.idx < 0) this.next();
      else void this.el.play().catch(() => {});
    }
  }

  private next() {
    if (!this.tracks.length) return;
    this.idx = (this.idx + 1) % this.tracks.length;
    this.el.src = assetUrl('ambient', this.tracks[this.idx].file);
    void this.el.play().catch(() => {});
  }

  private lastVol = -1;
  private gain: GainNode | null = null;
  private setLevel(v: number) {
    if (this.gain) this.gain.gain.setTargetAtTime(v, audioCtx().currentTime, 0.03); // (glided to: a step is a click)
    else this.el.volume = v;
  }

  update(dt: number) {
    const on = settings.musicOn && !this.hushed;
    const target = on ? settings.musicVolume * this.duck : 0;
    this.level = damp(this.level, target, 2, dt);
    const v = Math.min(1, Math.max(0, this.level));
    if (Math.abs(v - this.lastVol) > 0.005 * Math.max(v, this.lastVol) + 1e-4) this.setLevel((this.lastVol = v)); // (only on a real change)
    if (!on && this.level < 0.005 && !this.el.paused) this.el.pause();
  }
}
