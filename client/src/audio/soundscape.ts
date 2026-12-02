import * as THREE from 'three';
import { HALLS, PAVED, PLATFORM_H, WATERFALL , hallHalf } from '../config/layout';
import { settings } from '../config/settings';
import { assetUrl, fetchAsset } from '../content/manifest';
import { lighting } from '../world/sky';
import { nearestRiver } from '../world/stream';
import { audioCtx } from './sfx';

interface SfxManifest { waterfall?: string | null; stream?: string | null; birds?: string[]; chimes?: string[]; bell?: string | null }

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const CHIME_TONES = [1760, 2093, 2349, 2637];

export type Surface = 'grass' | 'stone' | 'wood' | 'water';
/** Footstep sound: filter type, frequency, Q, decay (s), gain, and an optional low thump (Hz). */
const STEPS: Record<Surface, [BiquadFilterType, number, number, number, number, number]> = {
  grass: ['bandpass', 1700, 0.7, 0.14, 0.22, 0],
  stone: ['highpass', 1800, 0.7, 0.05, 0.16, 150],
  wood: ['lowpass', 1200, 0.9, 0.07, 0.2, 115],
  water: ['bandpass', 850, 0.5, 0.24, 0.2, 0],
};

/**
 * Sound that follows where you are: wind, the waterfall and stream getting louder as you approach,
 * birdsong near trees, an occasional wind chime on the hall eaves, footsteps that match the ground,
 * and a temple bell on the hour.
 * Synthesized by default; any part can be replaced by a recording listed in /assets/sfx/index.json.
 * Uses the ambient on/off toggle and volume.
 */
/** Hall interiors as plain boxes (centre, half-sizes), built on first use. */
let hallBoxes: { x: number; z: number; hx: number; hz: number }[] | null = null;
function inHallBox(x: number, z: number) {
  hallBoxes ??= HALLS.filter((h) => h.kind === 'hall').map((h) => ({ x: h.x, z: h.z, hx: hallHalf(h)[0], hz: hallHalf(h)[1] }));
  for (const b of hallBoxes) if (Math.abs(x - b.x) < b.hx && Math.abs(z - b.z) < b.hz) return true;
  return false;
}

/** Aim an audio parameter at `v`, but only when it has moved by more than ~1% (each call adds to the audio timeline). */
const lastSet = new WeakMap<AudioParam, number>();
function setParam(p: AudioParam, v: number, now: number, tc: number) {
  const last = lastSet.get(p);
  if (last !== undefined && Math.abs(v - last) <= 0.01 * Math.max(Math.abs(v), Math.abs(last)) + 1e-4) return;
  lastSet.set(p, v);
  p.setTargetAtTime(v, now, tc);
}

export class Soundscape {
  private master!: GainNode;
  private fx!: GainNode;
  private wind?: { gain: GainNode; filter: BiquadFilterNode };
  private burst!: AudioBuffer;
  private footfalls = -1;
  private time = 0;
  private falls?: { gain: GainNode; pan: StereoPannerNode };
  private stream?: { gain: GainNode; pan: StereoPannerNode };
  private files: { birds: AudioBuffer[]; chimes: AudioBuffer[]; bell?: AudioBuffer } = { birds: [], chimes: [] };
  private chimePoints: THREE.Vector3[] = [];
  private nextBird = 4;
  private nextCricket = 2;
  private nextChime = 30 + Math.random() * 40;
  private lastBellHour = -1;
  private level = 0;
  private started = false;
  /** Ducked under chants. */
  duck = 1;
  /** Mute waterfall / stream / wind / birds / crickets / chimes (e.g. while cave meditation music plays). */
  hush = false;

  constructor(private birdPoints: THREE.Vector3[]) {
    // Wind chimes hang at the four eave corners of every hall.
    for (const h of HALLS) {
      const ex = hallHalf(h)[0] + (h.kind === 'shrine' ? 1.6 : 2.4), ez = hallHalf(h)[1] + (h.kind === 'shrine' ? 1.6 : 2.4);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this.chimePoints.push(new THREE.Vector3(h.x + sx * ex, PLATFORM_H + h.wallHeight, h.z + sz * ez));
    }
  }

  async init() {
    const ac = audioCtx();
    this.master = ac.createGain();
    this.master.gain.value = 0;
    this.master.connect(ac.destination);
    this.fx = ac.createGain();
    this.fx.connect(ac.destination);
    // Short white-noise burst, shaped per surface for footsteps.
    this.burst = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.3), ac.sampleRate);
    const b = this.burst.getChannelData(0);
    for (let i = 0; i < b.length; i++) b[i] = Math.random() * 2 - 1;

    let manifest: SfxManifest = {};
    try {
      const r = await fetch(assetUrl('sfx', 'index.json'), { cache: 'no-cache' });
      if (r.ok) manifest = await r.json();
    } catch {
      /* synth only */
    }
    const load = async (f?: string | null) => {
      if (!f) return undefined;
      try {
        return await ac.decodeAudioData(await (await fetchAsset(assetUrl('sfx', f))).arrayBuffer());
      } catch {
        return undefined;
      }
    };
    const [fallsBuf, streamBuf, bell, birds, chimes] = await Promise.all([
      load(manifest.waterfall),
      load(manifest.stream),
      load(manifest.bell),
      Promise.all((manifest.birds ?? []).map(load)),
      Promise.all((manifest.chimes ?? []).map(load)),
    ]);
    this.files = { bell, birds: birds.filter(Boolean) as AudioBuffer[], chimes: chimes.filter(Boolean) as AudioBuffer[] };
    this.falls = this.loop(fallsBuf ?? this.noise(), fallsBuf ? 20000 : 900);
    this.stream = this.loop(streamBuf ?? this.noise(), streamBuf ? 20000 : 2400);
    // Wind: band-passed noise whose level and colour drift in slow gusts.
    {
      const src = ac.createBufferSource();
      src.buffer = this.noise();
      src.loop = true;
      const filter = ac.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 500;
      filter.Q.value = 0.6;
      const gain = ac.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.master);
      src.start(0, Math.random() * 3);
      this.wind = { gain, filter };
    }
    this.lastBellHour = new Date().getHours(); // don't ring immediately on entry
    this.started = true;
  }

  /** Brownish noise: sounds like rushing water once low-passed. */
  private noise() {
    const ac = audioCtx(), len = ac.sampleRate * 4, buf = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        d[i] = last * 3.5;
      }
    }
    return buf;
  }

  private loop(buf: AudioBuffer, cutoff: number) {
    const ac = audioCtx();
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = cutoff;
    const gain = ac.createGain();
    gain.gain.value = 0;
    const pan = ac.createStereoPanner();
    src.connect(lp).connect(gain).connect(pan).connect(this.master);
    src.start();
    return { gain, pan };
  }

  /** Stereo position of a source relative to where the camera faces. */
  private panFor(listener: THREE.Vector3, camYaw: number, x: number, z: number) {
    const dx = x - listener.x, dz = z - listener.z, d = Math.hypot(dx, dz) || 1;
    return Math.max(-1, Math.min(1, ((dx / d) * Math.cos(camYaw) - (dz / d) * Math.sin(camYaw)) * 0.8));
  }

  private oneShot(buf: AudioBuffer, gain: number, pan: number) {
    const ac = audioCtx();
    const src = ac.createBufferSource(), g = ac.createGain(), p = ac.createStereoPanner();
    src.buffer = buf;
    g.gain.value = gain;
    p.pan.value = pan;
    src.connect(g).connect(p).connect(this.master);
    src.start();
  }

  private tone(freq: number, at: number, dur: number, gain: number, pan: StereoPannerNode, partials: [number, number][]) {
    const ac = audioCtx();
    for (const [ratio, amp] of partials) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = freq * ratio;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(gain * amp, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(g).connect(pan);
      o.start(at);
      o.stop(at + dur + 0.05);
    }
  }

  private chirp(gain: number, panV: number) {
    if (this.files.birds.length) return this.oneShot(this.files.birds[Math.floor(Math.random() * this.files.birds.length)], gain * 3, panV);
    const ac = audioCtx(), pan = ac.createStereoPanner();
    pan.pan.value = panV;
    pan.connect(this.master);
    const base = 2400 + Math.random() * 2000, notes = 2 + Math.floor(Math.random() * 4);
    let t = ac.currentTime + 0.02;
    for (let i = 0; i < notes; i++) {
      const o = ac.createOscillator(), g = ac.createGain(), len = 0.06 + Math.random() * 0.08;
      const f0 = base * (0.9 + Math.random() * 0.25);
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0 * (Math.random() < 0.5 ? 1.35 : 0.75), t + len);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(pan);
      o.start(t);
      o.stop(t + len + 0.02);
      t += len + 0.03 + Math.random() * 0.07;
    }
  }

  private cricket(gain: number, panV: number) {
    const ac = audioCtx(), pan = ac.createStereoPanner();
    pan.pan.value = panV;
    pan.connect(this.master);
    const f = 4100 + Math.random() * 600;
    let t = ac.currentTime + 0.02;
    for (let i = 0, n = 3 + Math.floor(Math.random() * 3); i < n; i++) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.022);
      o.connect(g).connect(pan);
      o.start(t);
      o.stop(t + 0.03);
      t += 0.045;
    }
  }

  /** A single soft tinkle (sometimes two), not a tune. */
  private chime(gain: number, panV: number) {
    if (this.files.chimes.length) return this.oneShot(this.files.chimes[Math.floor(Math.random() * this.files.chimes.length)], gain * 3, panV);
    const ac = audioCtx(), pan = ac.createStereoPanner();
    pan.pan.value = panV;
    pan.connect(this.master);
    const t = ac.currentTime + 0.02;
    this.tone(CHIME_TONES[Math.floor(Math.random() * CHIME_TONES.length)], t, 3.2, gain, pan, [[1, 1], [2.76, 0.25]]);
    if (Math.random() < 0.35) this.tone(CHIME_TONES[Math.floor(Math.random() * CHIME_TONES.length)], t + 0.6 + Math.random() * 0.8, 3, gain * 0.6, pan, [[1, 1], [2.76, 0.25]]);
  }

  private step(surface: Surface) {
    const ac = audioCtx(), t = ac.currentTime;
    const [type, freq, q, decay, gain, thump] = STEPS[surface];
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = this.burst;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    f.type = type;
    f.frequency.value = freq * (0.85 + Math.random() * 0.3);
    f.Q.value = q;
    const v = gain * (0.75 + Math.random() * 0.4);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(f).connect(g).connect(this.fx);
    src.start(t);
    src.stop(t + decay + 0.05);
    if (thump) {
      const o = ac.createOscillator(), og = ac.createGain();
      o.frequency.value = thump * (0.9 + Math.random() * 0.2);
      og.gain.setValueAtTime(v * 0.5, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      o.connect(og).connect(this.fx);
      o.start(t);
      o.stop(t + 0.08);
    }
  }

  /** What the listener is walking on. */
  surfaceAt(p: THREE.Vector3): Surface {
    if (nearestRiver(p.x, p.z).d < 2.2) return 'water';
    const inHall = inHallBox(p.x, p.z);
    if (inHall && p.y > PLATFORM_H * 0.7) return 'wood';
    if (p.y > PLATFORM_H * 0.7) return 'stone'; // platforms and stairs
    if (PAVED.some((r) => p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ)) return 'stone';
    return 'grass';
  }

  /** Big temple bell, three strikes. */
  private templeBell() {
    if (this.files.bell) {
      [0, 7, 14].forEach((s) => setTimeout(() => this.oneShot(this.files.bell!, 0.9, 0), s * 1000));
      return;
    }
    const ac = audioCtx(), pan = ac.createStereoPanner();
    pan.connect(this.master);
    [0, 7, 14].forEach((s) => this.tone(82, ac.currentTime + s, 11, 0.5, pan, [[1, 1], [2.01, 0.5], [2.76, 0.35], [5.4, 0.15], [8.9, 0.06]]));
  }

  private mixAcc = 0;
  private bellAcc = 0;

  /** `footfalls`: the listener's footfall count (a step sounds each time it goes up), or −1 when not walking. */
  update(dt: number, listener: THREE.Vector3, camYaw: number, footfalls = -1) {
    if (!this.started) return;
    // Footsteps: one as each foot comes down (effects volume, independent of the ambience toggle). Every frame.
    if (footfalls > this.footfalls && this.footfalls >= 0) this.step(this.surfaceAt(listener));
    this.footfalls = footfalls;

    // The rest of the mix (levels, wind, water, birds…) moves slowly: 10 times a second is plenty.
    if ((this.mixAcc += dt) < 0.1) return;
    dt = this.mixAcc;
    this.mixAcc = 0;
    const ac = audioCtx(), now = ac.currentTime;
    this.time += dt;
    this.level += ((settings.musicOn ? settings.musicVolume * this.duck : 0) - this.level) * Math.min(1, dt * 2);
    setParam(this.master.gain, this.level, now, 0.1);
    setParam(this.fx.gain, settings.sfxVolume, now, 0.1);

    // Indoors (inside a hall's walls) the outdoors is muffled.
    const indoors = inHallBox(listener.x, listener.z);
    const out = this.hush ? 0 : indoors ? 0.25 : 1;

    // Wind: slow overlapping gusts, a little stronger up the slopes.
    const tw = this.time;
    const gust = 0.5 + 0.3 * Math.sin(tw * 0.13) + 0.2 * Math.sin(tw * 0.41 + 1.3);
    const height = clamp01(listener.y / 40);
    setParam(this.wind!.gain.gain, this.hush ? 0 : 0.16 * (0.35 + 0.65 * gust) * (1 + height) * (indoors ? 0.3 : 1), now, 0.5);
    setParam(this.wind!.filter.frequency, 320 + 520 * gust, now, 0.5);

    const df = Math.hypot(listener.x - WATERFALL.x, listener.z - WATERFALL.z);
    setParam(this.falls!.gain.gain, 0.4 * clamp01(1 - df / 110) ** 2 * out, now, 0.2); // (was 0.9 out to 150 m: too loud)
    setParam(this.falls!.pan.pan, this.panFor(listener, camYaw, WATERFALL.x, WATERFALL.z), now, 0.2);
    const q = nearestRiver(listener.x, listener.z);
    if (!this.hush && q.d < 22) {
      setParam(this.stream!.gain.gain, 0.09 * clamp01(1 - q.d / 22) ** 2 * out, now, 0.2); // (soft: there are rivers near most places; was 0.2, too loud)
      setParam(this.stream!.pan.pan, this.panFor(listener, camYaw, q.px, q.pz), now, 0.2);
    } else setParam(this.stream!.gain.gain, 0, now, 0.3);

    // Birds: a nearby tree, every few seconds (outdoors only).
    this.nextBird -= dt;
    if (this.nextBird <= 0) {
      this.nextBird = 2.5 + Math.random() * 6;
      const near = this.birdPoints.filter((p) => Math.hypot(p.x - listener.x, p.z - listener.z) < 45); // (every few seconds only)
      if (!this.hush && near.length && !indoors && lighting.daylight > 0.35) {
        const p = near[Math.floor(Math.random() * near.length)], d = Math.hypot(p.x - listener.x, p.z - listener.z);
        this.chirp(0.07 * clamp01(1 - d / 45), this.panFor(listener, camYaw, p.x, p.z));
      }
    }

    // Crickets after dark.
    this.nextCricket -= dt;
    if (this.nextCricket <= 0) {
      this.nextCricket = 0.5 + Math.random() * 1.6;
      if (!this.hush && lighting.night > 0.5 && !indoors) this.cricket(0.022 * lighting.night, (Math.random() - 0.5) * 1.6);
    }

    // Wind chimes on the nearest eaves.
    this.nextChime -= dt;
    if (this.nextChime <= 0) {
      this.nextChime = 45 + Math.random() * 75; // ever so often
      let best: THREE.Vector3 | null = null, bd = 32;
      for (const p of this.chimePoints) {
        const d = Math.hypot(p.x - listener.x, p.z - listener.z);
        if (d < bd) [best, bd] = [p, d];
      }
      if (!this.hush && best) this.chime(0.035 * clamp01(1 - bd / 32) * (indoors ? 0.5 : 1), this.panFor(listener, camYaw, best.x, best.z));
    }

    // Temple bell at the top of each hour (local time).
    if ((this.bellAcc += dt) >= 1) { // (checked once a second)
      this.bellAcc = 0;
      const date = new Date();
      if (date.getMinutes() === 0 && date.getHours() !== this.lastBellHour) {
        this.lastBellHour = date.getHours();
        this.templeBell();
      }
    }
  }
}

