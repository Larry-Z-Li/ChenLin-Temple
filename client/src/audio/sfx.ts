import { settings } from '../config/settings';
import { assetUrl, fetchAsset } from '../content/manifest';

/** Tiny synthesized sound effects (no asset files needed). Replace with samples later if desired. */
let ac: AudioContext | null = null;
const ctx = () => (ac ??= start());
function start() {
  // (an iPhone's sound as music, set before anything sounds: it was set at the first chant, the sound already going, and
  // the phone's audio changed mode under it, a sound that went on changed; music already played with the silent switch on)
  try {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession && nav.audioSession.type !== 'playback') nav.audioSession.type = 'playback';
  } catch { /* (not on this browser) */ }
  const made = new AudioContext();
  // (phones stop the sound in the background, or for a call: back on the next touch)
  addEventListener('pointerdown', () => made.state !== 'running' && void made.resume());
  return made;
}
/** Shared AudioContext (created lazily; resumed by unlockAudio on the entry click). */
export const audioCtx = ctx;

/** The sound as it stands, for a report (without starting the context if nothing has yet). */
export function audioNote(): string {
  const nav = navigator as Navigator & { audioSession?: { type: string; state?: string } };
  const session = nav.audioSession ? `session ${nav.audioSession.type}${nav.audioSession.state ? '/' + nav.audioSession.state : ''}` : '';
  if (!ac) return ['no context yet', session].filter(Boolean).join(' · ');
  const lat = `lat ${(ac.baseLatency ?? 0).toFixed(3)}/${((ac as AudioContext & { outputLatency?: number }).outputLatency ?? 0).toFixed(3)}`;
  return [`${ac.state} ${ac.sampleRate} Hz`, lat, session, elementVolumeIgnored ? 'element volume ignored' : ''].filter(Boolean).join(' · ');
}

/** An audio element's own volume ignored (iPhones and iPads: set, it reads back 1): music turned down stayed as loud. */
export const elementVolumeIgnored = (() => {
  try {
    const a = new Audio();
    a.volume = 0.5;
    return a.volume === 1;
  } catch {
    return false;
  }
})();

/**
 * An audio element's sound through a volume of ours, in the shared context (once per element; the element must be
 * crossOrigin 'anonymous' before its first link, or a CDN's sound comes through silent). Null with no Web Audio.
 */
export function elementGain(el: HTMLMediaElement): GainNode | null {
  try {
    const a = ctx(), g = a.createGain();
    g.gain.value = 0;
    a.createMediaElementSource(el).connect(g).connect(a.destination);
    return g;
  } catch {
    return null;
  }
}

export function unlockAudio() {
  void ctx().resume();
}

/** Soft rush of air (cloud take-off / landing). */
export function whoosh(strength = 1, length = 1.6) {
  const a = ctx(), t = a.currentTime;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * length), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = buf;
  f.type = 'bandpass';
  f.Q.value = 0.8;
  f.frequency.setValueAtTime(300, t);
  f.frequency.exponentialRampToValueAtTime(1400, t + length * 0.45);
  f.frequency.exponentialRampToValueAtTime(380, t + length);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.22 * strength * Math.max(0.01, settings.sfxVolume), t + length * 0.4);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

/** Water poured from a jug into a cup: a thin, bright trickle, `length` seconds. */
export function pour(length = 0.55) {
  const a = ctx(), t = a.currentTime;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * length), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (0.6 + 0.4 * Math.sin(i * 0.011) * Math.sin(i * 0.0037)); // (a little unevenness: it gurgles)
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = buf;
  f.type = 'bandpass';
  f.Q.value = 2.2;
  f.frequency.setValueAtTime(2600, t);
  f.frequency.exponentialRampToValueAtTime(1500, t + length); // (the note falls as the cup fills)
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.09 * Math.max(0.01, settings.sfxVolume), t + 0.06);
  g.gain.setValueAtTime(0.09 * Math.max(0.01, settings.sfxVolume), t + length * 0.75);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

/** One beat of a great wing: a deep push of air (a low whump with a breathy tail), not a cloud's light whoosh. */
export function wingFlap(strength = 1) {
  const a = ctx(), t = a.currentTime, len = 0.75;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * len), a.sampleRate), d = buf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < d.length; i++) d[i] = b = b * 0.7 + (Math.random() * 2 - 1) * 0.3;
  const src = a.createBufferSource(), lp = a.createBiquadFilter(), bp = a.createBiquadFilter(), g = a.createGain();
  src.buffer = buf;
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(900, t);
  lp.frequency.exponentialRampToValueAtTime(260, t + len * 0.8);
  bp.type = 'peaking';
  bp.frequency.value = 140;
  bp.gain.value = 9; // (the chest of it)
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.3 * strength * Math.max(0.01, settings.sfxVolume), t + 0.07);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(lp).connect(bp).connect(g).connect(a.destination);
  src.start(t);
}

/**
 * Recorded wingbeats (assets/sfx/garuda-wings.mp3: a run of a great bird's flaps): the clearest single beats in it,
 * [start, length, gain to even them out] (s).
 */
const WING_BEATS: [number, number, number][] = [[3.48, 1.1, 0.53], [2.36, 1.05, 1], [11.7, 1.25, 0.96], [1.3, 1.05, 1.14], [6.86, 1.05, 1.19], [0.2, 1.05, 1.2]];
let wings: AudioBuffer | null = null, wingsAsked = false, lastBeat = -1;
/** Fetch the recorded wingbeats (once; again later if it failed). */
export function loadWings() {
  if (wingsAsked) return;
  wingsAsked = true;
  fetchAsset(assetUrl('sfx', 'garuda-wings.mp3'))
    .then((r) => r.arrayBuffer())
    .then((b) => ctx().decodeAudioData(b))
    .then((buf) => void (wings = buf))
    .catch(() => void (wingsAsked = false));
}
/** One of Garuda's wingbeats: one of the recorded ones (never the same twice running), or the made one till they're here. */
export function wingBeat(strength = 1) {
  if (!wings) return wingFlap(strength);
  const a = ctx(), t = a.currentTime;
  let k = Math.floor(Math.random() * WING_BEATS.length);
  if (k === lastBeat) k = (k + 1) % WING_BEATS.length;
  lastBeat = k;
  const [at, len, even] = WING_BEATS[k], v = 0.4 * strength * even * Math.max(0.01, settings.sfxVolume); // (it was 0.9: too loud)
  const src = a.createBufferSource(), g = a.createGain();
  src.buffer = wings;
  g.gain.setValueAtTime(v, t);
  g.gain.setValueAtTime(v, t + len - 0.12);
  g.gain.linearRampToValueAtTime(0, t + len); // (no click where it's cut)
  src.connect(g).connect(a.destination);
  src.start(t, at, len);
}

/** One prayer bead slid along onto the next: a soft wooden tick (two beads knocking), a little different each time. */
let beadNoise: AudioBuffer | null = null;
export function beadClick() {
  const a = ctx(), t = a.currentTime;
  if (!beadNoise) {
    beadNoise = a.createBuffer(1, Math.floor(a.sampleRate * 0.03), a.sampleRate);
    const d = beadNoise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 4);
  }
  const vol = 0.32 * settings.sfxVolume, pitch = 1 + (Math.random() - 0.5) * 0.12;
  if (vol <= 0) return;
  const out = a.createGain();
  out.gain.value = vol;
  out.connect(a.destination);
  // the knock: a short burst through a woody band
  const src = a.createBufferSource(), bp = a.createBiquadFilter();
  src.buffer = beadNoise;
  src.playbackRate.value = pitch;
  bp.type = 'bandpass';
  bp.frequency.value = 2400 * pitch;
  bp.Q.value = 2.2;
  src.connect(bp).connect(out);
  src.start(t);
  // the bead's own ring, a few hundredths of a second
  const osc = a.createOscillator(), g = a.createGain();
  osc.frequency.value = 1450 * pitch;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.35, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + 0.06);
}

/** Singing-bowl-like bell: a few inharmonic partials with long decay. */
export function bell(pitch = 220, length = 6, vol = 1) {
  const a = ctx(), t = a.currentTime;
  const master = a.createGain();
  master.gain.value = 0.22 * settings.sfxVolume * vol;
  master.connect(a.destination);
  [1, 2.71, 5.2, 8.4].forEach((ratio, i) => {
    const osc = a.createOscillator(), g = a.createGain();
    osc.frequency.value = pitch * ratio * (1 + (Math.random() - 0.5) * 0.004);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1 / (i + 1), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length / (1 + i * 0.6));
    osc.connect(g).connect(master);
    osc.start(t);
    osc.stop(t + length);
  });
}

/** The great bell (梵鐘) struck with a log: a wooden thump, then a deep hum that slowly beats and fades. */
export function templeBell(vol = 1) {
  const a = ctx(), t = a.currentTime;
  const master = a.createGain();
  master.gain.value = 0.32 * settings.sfxVolume * vol;
  master.connect(a.destination);
  const len = 0.3, buf = a.createBuffer(1, Math.floor(a.sampleRate * len), a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  const thump = a.createBufferSource(), lp = a.createBiquadFilter(), tg = a.createGain();
  thump.buffer = buf;
  lp.type = 'lowpass';
  lp.frequency.value = 380;
  tg.gain.value = 1.1;
  thump.connect(lp).connect(tg).connect(master);
  thump.start(t);
  ([[1, 1], [2.0, 0.55], [2.76, 0.42], [4.07, 0.22], [5.4, 0.12]] as const).forEach(([ratio, amp], i) => {
    for (const det of [-0.3, 0.3]) {
      const osc = a.createOscillator(), g = a.createGain();
      osc.frequency.value = 72 * ratio + det * (i + 1); // paired partials beat slowly, the bell's "wow"
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(amp * 0.5, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 16 / (1 + i * 0.5));
      osc.connect(g).connect(master);
      osc.start(t);
      osc.stop(t + 16);
    }
  });
}

/** Hollow knock of a wooden fish (木魚): a short resonant body tone plus a click. */
export function woodFish(vol = 1) {
  const a = ctx(), t = a.currentTime;
  const out = a.createGain();
  out.gain.value = 0.5 * settings.sfxVolume * vol;
  out.connect(a.destination);
  for (const [f, g0, d] of [[330, 1, 0.16], [760, 0.35, 0.06]] as const) {
    const o = a.createOscillator(), g = a.createGain();
    o.frequency.setValueAtTime(f * 1.06, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.03);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(g0, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + d + 0.02);
  }
  noiseBurst(a, out, 2600, 0.025, 0.25);
}

/** Low boom of the big temple drum (法鼓). */
export function drum(vol = 1) {
  const a = ctx(), t = a.currentTime;
  const out = a.createGain();
  out.gain.value = 0.7 * settings.sfxVolume * vol;
  out.connect(a.destination);
  const o = a.createOscillator(), g = a.createGain();
  o.frequency.setValueAtTime(120, t);
  o.frequency.exponentialRampToValueAtTime(52, t + 0.5);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(1, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + 1.7);
  noiseBurst(a, out, 500, 0.12, 0.5);
}

/** A contented purr, and now and then a sleepy little mew. */
export function purr(vol = 1) {
  const a = ctx(), t = a.currentTime, len = 1.6;
  const out = a.createGain();
  out.gain.value = 0.5 * settings.sfxVolume * vol;
  out.connect(a.destination);
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * len), a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource(), lp = a.createBiquadFilter(), g = a.createGain(), am = a.createGain(), lfo = a.createOscillator(), depth = a.createGain();
  src.buffer = buf;
  lp.type = 'lowpass';
  lp.frequency.value = 260;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(1, t + 0.15);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  am.gain.value = 0.5;
  lfo.frequency.value = 24;
  depth.gain.value = 0.5;
  lfo.connect(depth).connect(am.gain);
  src.connect(lp).connect(g).connect(am).connect(out);
  src.start(t);
  lfo.start(t);
  lfo.stop(t + len);
  if (Math.random() < 0.4) {
    const o = a.createOscillator(), bp = a.createBiquadFilter(), mg = a.createGain(), t0 = t + 0.5;
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(560, t0);
    o.frequency.linearRampToValueAtTime(820, t0 + 0.12);
    o.frequency.linearRampToValueAtTime(520, t0 + 0.4);
    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    bp.Q.value = 2;
    mg.gain.setValueAtTime(0.0001, t0);
    mg.gain.exponentialRampToValueAtTime(0.35, t0 + 0.04);
    mg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
    o.connect(bp).connect(mg).connect(out);
    o.start(t0);
    o.stop(t0 + 0.45);
  }
}

function noiseBurst(a: AudioContext, out: AudioNode, freq: number, length: number, level: number) {
  const t = a.currentTime;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * length), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = buf;
  f.type = 'bandpass';
  f.frequency.value = freq;
  g.gain.value = level;
  src.connect(f).connect(g).connect(out);
  src.start(t);
}
