import { saveSettings, settings } from '../config/settings';
import { audioAltUrl, audioUrl, loadChantLibrary, type AudioCatalog, type AudioEntry, type ListFolder } from '../content/manifest';
import { damp } from '../core/math';
import { audioCtx, elementGain } from './sfx';

/** A top-level section of the 梵唄 panel: chants, or rituals. */
export type ChantSection = {
  id: 'chants' | 'rituals';
  /** i18n key for the section heading */
  titleKey: 'chant.section.chants' | 'chant.section.rituals';
  folders: ListFolder[];
};

export type ChantTrack = AudioEntry & { section: ChantSection['id'] };

/** The speeds offered (the chant panel's drop-down), for following a chant's words more slowly or going over it faster. */
export const CHANT_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

/** Chant + ritual playback. Runs alongside silence / beads / sutra reading. */
export class ChantPlayer {
  /** Flat list in panel order: chants (by folder), then rituals (by folder). */
  tracks: ChantTrack[] = [];
  sections: ChantSection[] = [];
  /** @deprecated Prefer `sections`; kept as the union of section folders for older callers. */
  folders: ListFolder[] = [];
  index = -1;
  /** Repeat the current chant (on by default: a mantra goes round and round). */
  loop = true;
  private el = (() => {
    const el = new Audio();
    // (the chants come from the CDN, another site: without this, the browser feeds the Web Audio volume below silence)
    el.crossOrigin = 'anonymous';
    el.addEventListener('error', () => { // (from the CDN and it failed: the same chant from our own server; or the other way about)
      const tr = this.tracks[this.index], other = tr && audioAltUrl('chants', tr, el.src), wasPlaying = !el.paused || el.autoplay;
      const alt = other ? new URL(other, location.href).href : null; // (in full, as the element gives its own back)
      if (!alt || this.tried.has(alt)) return;
      this.tried.add(alt);
      el.src = alt;
      if (wasPlaying || this.wanted) void el.play().catch(() => {});
    });
    return el;
  })();
  private level = 0;
  private fadingOut = false;
  /** This chant's links tried so far (each once: two places that both fail must not hand it back and forth), and whether it was asked to play. */
  private tried = new Set<string>();
  private wanted = false;
  private listeners = new Set<() => void>();
  /** Our own volume, through the shared AudioContext: phones (iOS) ignore an audio element's volume. */
  private gain: GainNode | null = null;

  constructor() {
    this.el.addEventListener('ended', () => (this.loop ? this.play(this.index) : this.next()));
    this.el.addEventListener('play', () => this.changed());
    this.el.addEventListener('pause', () => this.changed());
    this.applyRate();
  }

  /** The speed chosen (one of CHANT_RATES; 1 if what's saved isn't one). */
  get rate(): number {
    return (CHANT_RATES as readonly number[]).includes(settings.chantRate) ? settings.chantRate : 1;
  }
  setRate(r: number) {
    settings.chantRate = r;
    saveSettings();
    this.applyRate();
  }
  /** On the element, and as its default (a new chant's address puts the speed back to the default). The pitch stays. */
  private applyRate() {
    const el = this.el as HTMLAudioElement & { webkitPreservesPitch?: boolean };
    el.preservesPitch = true;
    el.webkitPreservesPitch = true; // (older Safari)
    el.defaultPlaybackRate = this.rate;
    el.playbackRate = this.rate;
  }

  async init() {
    const lib = await loadChantLibrary();
    const pack = (id: ChantSection['id'], titleKey: ChantSection['titleKey'], cat: AudioCatalog): ChantSection & { tracks: ChantTrack[] } => ({
      id,
      titleKey,
      folders: cat.folders,
      tracks: cat.items.map((e) => ({ ...e, section: id })),
    });
    const a = pack('chants', 'chant.section.chants', lib.chants);
    const b = pack('rituals', 'chant.section.rituals', lib.rituals);
    this.sections = [a, b].filter((s) => s.tracks.length > 0).map(({ id, titleKey, folders }) => ({ id, titleKey, folders }));
    // Panel order: deity by deity; under each, rituals first then chants (flat — no kind headers).
    const folderById = new Map<string, ListFolder>();
    for (const f of [...a.folders, ...b.folders]) if (!folderById.has(f.id)) folderById.set(f.id, f);
    this.folders = [...folderById.values()];
    const byFolder = (tracks: ChantTrack[], folder: string | undefined) => tracks.filter((tr) => (tr.folder ?? '') === (folder ?? ''));
    const ordered: ChantTrack[] = [];
    for (const f of this.folders) {
      ordered.push(...byFolder(b.tracks, f.id), ...byFolder(a.tracks, f.id));
    }
    ordered.push(...byFolder(b.tracks, undefined).filter((tr) => !tr.folder), ...byFolder(a.tracks, undefined).filter((tr) => !tr.folder));
    // (items whose folder id isn't in either catalogue still appear, after the named folders)
    const seen = new Set(ordered);
    for (const tr of [...b.tracks, ...a.tracks]) if (!seen.has(tr)) ordered.push(tr);
    this.tracks = ordered;
    this.changed();
  }

  onChange(fn: () => void) {
    this.listeners.add(fn);
  }
  private changed() {
    this.listeners.forEach((f) => f());
  }

  get playing() {
    return !this.el.paused;
  }

  /** Once, from a click: the element through a gain of ours. */
  private route() {
    if (this.gain) return;
    try {
      // (played like music, and woken on the next touch after the background: both set where the context starts, sfx.ts)
      this.gain = elementGain(this.el);
    } catch {
      this.gain = null; // no Web Audio: the element's own volume will have to do
    }
    this.lastVol = -1; // (a new gain node: write the level again)
    void audioCtx().resume();
  }

  /** Where we are in the current chant, and how long it is (seconds; 0 until it's loaded). */
  get time() {
    return this.el.currentTime || 0;
  }
  get duration() {
    return Number.isFinite(this.el.duration) ? this.el.duration : 0;
  }
  seek(seconds: number) {
    if (this.duration) this.el.currentTime = Math.max(0, Math.min(this.duration, seconds));
  }
  /** As it plays (a few times a second), and when a chant's length becomes known. */
  onTime(fn: () => void) {
    for (const ev of ['timeupdate', 'loadedmetadata', 'durationchange', 'emptied']) this.el.addEventListener(ev, fn);
  }

  play(i: number) {
    if (!this.tracks.length) return;
    this.route();
    this.index = (i + this.tracks.length) % this.tracks.length;
    this.el.src = audioUrl('chants', this.tracks[this.index]);
    this.applyRate();
    this.tried = new Set([this.el.src]);
    this.wanted = true;
    this.level = settings.chantVolume;
    this.fadingOut = false;
    void this.el.play().catch(() => {});
    this.changed();
  }

  toggle() {
    this.route();
    if (this.index < 0) return this.play(0);
    if (this.el.paused) {
      this.fadingOut = false;
      this.wanted = true;
      void this.el.play().catch(() => {});
    } else {
      this.wanted = false;
      this.el.pause();
    }
  }

  /** While set (the chant panel opened for one deity, in cultivation), the tracks that next and prev, and a chant's end, move among. */
  scope: number[] | null = null;
  next() {
    this.step(1);
  }
  prev() {
    this.step(-1);
  }
  private step(dir: 1 | -1) {
    const sc = this.scope;
    if (!sc?.length) return this.play(this.index + dir);
    const at = sc.indexOf(this.index);
    this.play(sc[(at < 0 ? 0 : at + dir + sc.length) % sc.length]);
  }

  setVolume(v: number) {
    settings.chantVolume = v;
    saveSettings();
  }

  /** Fade out and stop (used when standing up). */
  fadeOut() {
    if (!this.el.paused) this.fadingOut = true;
  }

  private lastVol = -1;

  update(dt: number) {
    const target = this.fadingOut ? 0 : settings.chantVolume;
    this.level = damp(this.level, target, this.fadingOut ? 1.5 : 6, dt);
    const v = Math.min(1, Math.max(0, this.level));
    if (Math.abs(v - this.lastVol) > 0.005 * Math.max(v, this.lastVol) + 1e-4 || (v === 0 && this.lastVol !== 0)) { // (only on a real change)
      this.lastVol = v;
      // (glided to, a few hundredths of a second: set outright each frame, the level went in steps as it rose or fell, and a step is a click: a held note crackled while the volume was dragged or a chant faded)
      if (this.gain) this.gain.gain.setTargetAtTime(v, audioCtx().currentTime, 0.03);
      else this.el.volume = v;
    }
    if (this.fadingOut && this.level < 0.01) {
      this.el.pause();
      this.fadingOut = false;
    }
  }
}
