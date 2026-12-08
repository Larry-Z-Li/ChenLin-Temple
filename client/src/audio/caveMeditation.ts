import { settings } from '../config/settings';
import { audioAltUrl, audioUrl, loadChantLibrary, type AudioEntry } from '../content/manifest';
import { damp } from '../core/math';
import { audioCtx, elementGain, elementVolumeIgnored } from './sfx';

export type CaveTrack = 'short' | 'full';

/** The two recordings are in the chant library (chants/index.json, its 冥想音樂 folder: on the CDN only), under these ids. */
const IDS: Record<CaveTrack, string> = { short: '528hz-purification', full: '528hz-purification-1h' };

/**
 * 洞瀑 recess meditation music: the chant library's 528 Hz recordings. Choice of short cut or full hour; ducks under
 * chants. While playing, the outdoor soundscape should hush (see Soundscape.hush).
 */
export class CaveMeditation {
  /** The recordings' entries in the chant list (read once, at the start: a tap must start the sound at once, as phones want). */
  private entries: Partial<Record<CaveTrack, AudioEntry>> = {};
  private entry: AudioEntry | null = null;
  private tried = new Set<string>();
  private el = (() => {
    const el = new Audio();
    el.addEventListener('error', () => { // (failed from the CDN: the same from our own server; or the other way about)
      if (!this.track) return;
      const alt = this.entry && audioAltUrl('chants', this.entry, el.src);
      if (alt && !this.tried.has(alt)) return this.tried.add(alt), (el.src = alt), void el.play().catch(() => {});
      this.stop();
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
  private gain: GainNode | null = null;
  private setLevel(v: number) {
    if (this.gain) this.gain.gain.setTargetAtTime(v, audioCtx().currentTime, 0.03); // (glided to: a step is a click)
    else this.el.volume = v;
  }
  private active = false;
  track: CaveTrack | null = null;
  /** Multiplier set by other audio (e.g. 0.3 while a chant plays). */
  duck = 1;
  /** Fired when playback stops (Stop, track end, or music muted). */
  onStop: () => void = () => {};

  constructor() {
    this.el.preload = 'auto';
    this.el.volume = 0;
    // (an iPhone ignores the element's volume: the music played as loud at any setting, and on under a chant; so
    // through a volume of ours there, as chants are. Elsewhere the element's own, as ever)
    if (elementVolumeIgnored) (this.el.crossOrigin = 'anonymous'), (this.gain = elementGain(this.el));
    void this.listed();
  }

  private listed() {
    return loadChantLibrary().then(({ chants }) => {
      for (const which of ['short', 'full'] as const) this.entries[which] = chants.items.find((e) => e.id === IDS[which]);
    });
  }

  get playing() {
    return this.active;
  }

  play(which: CaveTrack) {
    this.active = true;
    this.track = which;
    const start = () => {
      const e = this.entries[which];
      if (this.track !== which) return; // (stopped, or the other one chosen, while the list was read)
      if (!e) return this.stop();
      this.entry = e;
      this.el.src = audioUrl('chants', e);
      this.tried = new Set([this.el.src]);
      this.el.currentTime = 0;
      // (not allowed to sound yet: stopped, so the buttons say so; one that fails to load goes through 'error' above)
      void this.el.play().catch((err) => err?.name === 'NotAllowedError' && this.track === which && this.stop());
    };
    if (this.entries[which]) start();
    else void this.listed().then(start); // (the list not read yet: a moment after the game opens)
  }

  stop() {
    if (!this.active && !this.track) return;
    this.active = false;
    this.track = null;
    if (!this.el.paused) this.el.pause();
    this.el.currentTime = 0;
    this.onStop();
  }

  /** Ended by getting up off the mat: faded out over a second or two (update pauses it once it's quiet), not cut. */
  fadeOut() {
    if (!this.active && !this.track) return;
    this.active = false;
    this.track = null;
    this.onStop();
  }

  update(dt: number) {
    const target = this.active && settings.musicOn ? settings.musicVolume * this.duck : 0;
    this.level = damp(this.level, target, 2, dt);
    const v = Math.min(1, Math.max(0, this.level));
    if (Math.abs(v - this.lastVol) > 0.005 * Math.max(v, this.lastVol) + 1e-4) this.setLevel((this.lastVol = v));
    if ((!this.active || !settings.musicOn) && this.level < 0.005 && !this.el.paused) this.el.pause();
    if (!settings.musicOn && this.active) this.stop();
  }
}
