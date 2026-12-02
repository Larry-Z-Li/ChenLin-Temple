import { settings } from '../config/settings';
import { assetUrl, ownServerUrl } from '../content/manifest';
import { audioCtx } from './sfx';

/**
 * How long a lamp's blessing lasts: one time through the chorus of the lamp prayer (點燈祈願文), which is sung over it.
 * (The clip, sfx/lamp-prayer-chorus.m4a, runs a little past this, fading: the blessing ends as it dies away.)
 */
export const LAMP_CHORUS_S = 49.2;
/** The chorus's melody comes round in eight lines of this length: a bow to a line. */
export const LAMP_CHORUS_LINE_S = 49.23 / 8;

/**
 * The chorus sung over a lamp's blessing, for the one blessing it (nobody else hears it, like the great bell). At the
 * chants' volume. Played as it loads, not held whole in memory (fifty seconds of it would be 18 MB on a phone).
 */
export class LampChorus {
  private el: HTMLAudioElement | null = null;
  private gain: GainNode | null = null;
  private stopTimer = 0;
  /** Sounding now (a chant that was playing waits for it; the music is lowered under it). */
  playing = false;

  private make() {
    if (this.el) return this.el;
    const el = (this.el = new Audio());
    el.crossOrigin = 'anonymous'; // (from the CDN, another site: without it the volume below is fed silence)
    el.preload = 'auto';
    el.addEventListener('error', () => { const own = ownServerUrl(el.src); if (own && el.src !== own) (el.src = own), this.playing && void el.play().catch(() => {}); }); // (CDN failed: our own server)
    el.addEventListener('ended', () => (this.playing = false));
    el.src = assetUrl('sfx', 'lamp-prayer-chorus.m4a');
    try { // our own volume, through the shared context: phones (iOS) ignore an audio element's
      const ac = audioCtx();
      this.gain = ac.createGain();
      this.gain.gain.value = 0;
      ac.createMediaElementSource(el).connect(this.gain).connect(ac.destination);
    } catch {
      this.gain = null;
    }
    return el;
  }

  private level(v: number, over: number) {
    if (this.gain) {
      const g = this.gain.gain, now = audioCtx().currentTime;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(v, now + Math.max(0.02, over));
    } else if (this.el) this.el.volume = Math.min(1, Math.max(0, v));
  }

  /**
   * Made ready, silently, in the tap that asks for the lamp: a phone lets a sound start only from a touch, and the
   * chorus itself starts a moment later, when the server has answered.
   */
  prime() {
    const el = this.make();
    if (this.playing) return;
    void audioCtx().resume();
    this.level(0, 0);
    void el.play().then(() => { if (!this.playing) el.pause(); }).catch(() => {});
  }

  /** From the top, as the lamp comes down. */
  start() {
    const el = this.make();
    clearTimeout(this.stopTimer);
    if (settings.chantVolume <= 0) return; // (chants turned right down: the blessing goes in silence)
    this.playing = true;
    try { el.currentTime = 0; } catch { /* (not loaded yet: it starts at the top anyway) */ }
    this.level(settings.chantVolume, 0.15);
    void el.play().catch(() => (this.playing = false));
  }

  /** Fade it away over `fade` seconds (the blessing ended, or was given up). */
  stop(fade = 1.2) {
    if (!this.el || !this.playing) return;
    this.playing = false;
    this.level(0, fade);
    const el = this.el;
    clearTimeout(this.stopTimer);
    this.stopTimer = window.setTimeout(() => { if (!this.playing) el.pause(); }, fade * 1000 + 80);
  }
}
