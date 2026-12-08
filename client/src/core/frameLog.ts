/**
 * Why the frame rate fell, written down as it happens (every device, every graphics level; a few numbers a frame).
 *
 * The readout's own figures can't say: "15 fps · 11 ms" is a frame every 66 ms of which the game's code took 11, and
 * the other 55 went somewhere unseen. There are four places they can go, and each is measured here:
 *  - the game's own code (`work`, as before);
 *  - other code on the page, between our frames (how much of the time the page's thread is busy, by timers set at
 *    random moments and found late or not, and long frames with the script that took them: Zoom's view, a network
 *    message, the page's own layout);
 *  - the graphics chip drawing what it was handed, or nowhere at all: the browser or the device offering fewer frames
 *    (another app on the chip, heat, power saving). Which of the two, a few frames with nothing drawn (`dry`) tell:
 *    if frames then come at full speed, it's our drawing; if they still come late, it isn't.
 * (The chip's own time for a frame is shown too where the browser gives it, Chrome on a computer, but only as a figure:
 * it counts the wait as well as the work, 22 ms at a steady 60 on an M3, and grows when the chip idles and slows.)
 * The causes, as the readout names them (short: a phone's readout is 240 px wide): game code, other code on page, graphics
 * chip, held back by browser/device, own frame cap (frames offered and passed over by our cap: a fault of ours).
 * A drop that lasts is kept as one line (the last 20, on this device: temple.frameLog.lines in the console), goes with a
 * bug report, and the first of a visit (one a day from a device) is sent in by itself, to be read with the complaints.
 */

interface LongScript { sourceURL?: string; invoker?: string; duration: number }
interface LongFrame extends PerformanceEntry { scripts?: LongScript[]; styleAndLayoutStart?: number }
interface TimerExt { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }
interface Battery { level: number; charging: boolean }

export interface FrameSample {
  fps: number;
  /** The game's own work a frame, ms. */
  work: number;
  /** Seconds this reading covers. */
  span: number;
  /** The frame cap in force (0: none). */
  cap: number;
  draws: number;
  tris: number;
  /** Standing in the temple, started up: a slow frame says something (not in the flight in, nor the first seconds). */
  judge: boolean;
}

interface Episode {
  at: number;
  /** Seconds slow so far, and the sums over them (each × seconds). */
  t: number;
  low: number;
  fps: number;
  work: number;
  gpu: number;
  gpuT: number;
  offered: number;
  other: number;
  busy: number;
  top: Map<string, number>;
  causes: Map<string, number>;
  /** Frames with nothing drawn came this far apart (null: not tried), against this before them. */
  dry: number | null;
  dryBase: number;
  draws: number;
  tris: number;
  state: string;
}

const KEY = 'temple.frameLog', SENT = 'temple.slowSent', SPIKES_SENT = 'temple.spikesSent', KEPT = 20;
const two = (n: number) => String(n).padStart(2, '0');
const heapMB = () => ((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576;
const MEASURING = 'measuring';

export class FrameLog {
  /** The last drops, oldest first: one line each. */
  readonly lines: string[] = [];
  private ext: TimerExt | null = null;
  private pending: WebGLQuery | null = null;
  private timing = false;
  private gpuSum = 0;
  private gpuN = 0;
  private gpuLast: number | null = null;
  private calls = 0;
  private lastCall = 0;
  private gapMax = 0;
  /** The last reading's own figures (for a local run's walk log, dev/walkLog.ts). `gap`: the longest wait between two frames offered, ms. */
  last = { offered: 0, busy: 0, gpu: null as number | null, gap: 0, cause: '' };
  private otherMs = 0;
  private by = new Map<string, number>();
  private probes = 0;
  private lates = 0;
  private busyWas = 0;
  /** The most frames a second the browser has offered this visit: what the screen (or the device) gives when all is well. */
  private best = 0;
  private slowFor = 0;
  private fineFor = 0;
  private ep: Episode | null = null;
  private dryAsked = false;
  private dryAt = -Infinity;
  private dries = 0;
  private said = '';
  private saidUntil = 0;
  private sent = false;
  private battery: Battery | null = null;
  /**
   * Spikes: a frame 100 ms or more after the last, the page in view all the while. Counted over the visit, the worst
   * kept with what changed over it (spikeWhat: what the game sent to the graphics chip then; the page's memory before
   * and after, a big fall in it meaning the browser stopped to clear garbage), and one summary a day from a device sent
   * in once it has been in five minutes and had one of a quarter second or more (read with the complaints).
   */
  private spikes = { n100: 0, n250: 0, n1000: 0, worst: 0, line: '', since: performance.now() };
  private spikesSent = false;
  private shownAt = 0;
  private heapWas = 0;
  /** What changed over a long frame (the game's: pictures, meshes and shaders newly on the chip, and what it was at). */
  spikeWhat: () => string = () => '';

  /** `state`: what the game is at (graphics, hour, place, meeting), for the line; `report`: sends a line in. */
  constructor(private gl: WebGLRenderingContext | WebGL2RenderingContext, private state: () => string, private report: (text: string) => void) {
    try {
      this.lines.push(...(JSON.parse(localStorage.getItem(KEY) || '[]') as string[]).slice(-KEPT));
    } catch { /* (no storage, or not ours: starts empty) */ }
    try {
      if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;
    } catch { /* (no GPU times then) */ }
    gl.canvas.addEventListener('webglcontextlost', () => ((this.pending = null), (this.timing = false)));
    document.addEventListener('visibilitychange', () => (this.shownAt = performance.now())); // (a gap with the page out of view is no spike)
    // other code's long frames, with the script behind each (Chrome); else its long tasks, unnamed
    const types = typeof PerformanceObserver !== 'undefined' ? PerformanceObserver.supportedEntryTypes ?? [] : [];
    const type = types.includes('long-animation-frame') ? 'long-animation-frame' : types.includes('longtask') ? 'longtask' : '';
    if (type) {
      try {
        new PerformanceObserver((list) => list.getEntries().forEach((e) => this.long(e as LongFrame, type))).observe({ type, buffered: false });
      } catch { /* (not in this browser) */ }
    }
    // How much of the time the page's thread is busy, whoever's work it is: a timer set for a random moment fires late
    // when the thread is at something then, so the share found late is the share of time it's busy. (Random: one in
    // step with a busy timer of the same beat was never late. Most of a page's hogging is in tasks too short to be
    // reported as long ones.)
    const ping = () => {
      const wait = 20 + Math.random() * 40, due = performance.now() + wait;
      setTimeout(() => {
        const late = performance.now() - due;
        if (!document.hidden && late < 1000) this.probes++, late > 4 && this.lates++;
        ping();
      }, wait);
    };
    ping();
    void (navigator as Navigator & { getBattery?: () => Promise<Battery> }).getBattery?.().then((b) => (this.battery = b), () => undefined);
  }

  private long(e: LongFrame, type: string) {
    if (type === 'longtask') return void ((this.otherMs += e.duration), this.add('long task', e.duration));
    for (const s of e.scripts ?? []) {
      let src = '', ours = false;
      try {
        const u = new URL(s.sourceURL || '', location.href);
        ours = u.origin === location.origin;
        src = ours ? (u.pathname.split('/').pop() ?? '').replace(/-[\w-]{6,}(\.\w+)$/, '$1') : u.hostname;
      } catch { /* (no source given) */ }
      if (ours && s.invoker === 'FrameRequestCallback') continue; // (our own frame: that's `work`)
      this.otherMs += s.duration;
      this.add(`${src || 'page'} ${String(s.invoker ?? '').slice(0, 30)}`.trim(), s.duration);
    }
    const layout = e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0;
    if (layout > 4) (this.otherMs += layout), this.add('style and layout', layout);
  }
  private add(k: string, ms: number) {
    this.by.set(k, (this.by.get(k) ?? 0) + ms);
  }

  /** Every time the browser offers a frame, drawn or passed over. */
  call() {
    this.calls++;
    const t = performance.now();
    if (this.lastCall) {
      const g = t - this.lastCall;
      this.gapMax = Math.max(this.gapMax, g);
      if (g >= 100 && g < 60000 && !document.hidden && this.shownAt < this.lastCall) this.spike(g);
    }
    this.lastCall = t;
    const gl = this.gl as WebGL2RenderingContext, ext = this.ext;
    if (!ext || !this.pending || this.timing) return;
    try {
      if (!gl.getQueryParameter(this.pending, gl.QUERY_RESULT_AVAILABLE)) return;
      const ns = gl.getQueryParameter(this.pending, gl.QUERY_RESULT) as number;
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) (this.gpuSum += ns / 1e6), this.gpuN++;
      gl.deleteQuery(this.pending);
    } catch { /* (the graphics lost meanwhile) */ }
    this.pending = null;
  }
  /** Round the frame's drawing: the graphics chip's time for it (one frame in a few: a result takes a frame or two). */
  drawBegin() {
    const gl = this.gl as WebGL2RenderingContext, ext = this.ext;
    if (!ext || this.pending || gl.isContextLost()) return;
    try {
      this.pending = gl.createQuery();
      if (!this.pending) return;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, this.pending);
      this.timing = true;
    } catch {
      this.ext = null;
    }
  }
  drawEnd() {
    if (!this.timing || !this.ext) return;
    this.timing = false;
    try {
      (this.gl as WebGL2RenderingContext).endQuery(this.ext.TIME_ELAPSED_EXT);
    } catch {
      this.ext = null;
    }
  }

  /** Asked once a drop whose cause the numbers don't give: a few frames with nothing drawn, then `dryDone`. */
  takeDry(): boolean {
    const v = this.dryAsked;
    this.dryAsked = false;
    return v;
  }
  /** `gap`: ms between frames while nothing was drawn. */
  dryDone(gap: number) {
    this.dryAt = performance.now();
    this.dries++;
    if (this.ep) this.ep.dry = gap;
  }

  /** Twice a second. Returns what the readout adds: the graphics chip's time, the cap, and why it's slow. */
  sample(s: FrameSample): { tail: string; why: string } {
    const now = performance.now(), calls = this.calls, other = this.otherMs, by = this.by;
    this.spikesDue(now);
    const gpu = this.gpuN ? this.gpuSum / this.gpuN : null, busyNow = this.probes ? this.lates / this.probes : this.busyWas;
    const busy = (busyNow + this.busyWas) / 2; // (a dozen timers a reading: over two readings, steadier)
    this.busyWas = busyNow;
    this.calls = this.otherMs = this.gpuSum = this.gpuN = this.probes = this.lates = 0;
    this.by = new Map();
    if (gpu !== null) this.gpuLast = gpu;
    this.last = { offered: s.span > 0 ? calls / s.span : 0, busy, gpu, gap: this.gapMax, cause: '' };
    this.gapMax = 0;
    const tail = `${this.gpuLast !== null ? ` · gpu ${this.gpuLast.toFixed(1)} ms` : ''}${s.cap > 0 && s.cap < 60 ? ` · cap ${s.cap}` : ''}`;
    if (s.span > 2 || document.hidden || !s.judge) {
      this.slowFor = 0;
      this.close(now);
      return { tail, why: now < this.saidUntil ? this.said : '' };
    }
    const target = s.cap > 0 ? Math.min(s.cap, 60) : 60, slow = s.fps < target * 0.75;
    const gap = 1000 / Math.max(s.fps, 1), offered = calls / s.span, share = other / (s.span * 1000);
    if (offered <= 250) this.best = Math.max(this.best, offered);
    // (the thread's busy share that isn't our own frame: other code's)
    const others = Math.max(0, busy - s.work / gap);
    this.slowFor = slow ? this.slowFor + s.span : Math.max(0, this.slowFor - s.span);
    this.fineFor = slow ? 0 : this.fineFor + s.span;
    let ep = this.ep;
    if (!ep && slow && this.slowFor >= 2)
      ep = this.ep = { at: Date.now(), t: 0, low: s.fps, fps: 0, work: 0, gpu: 0, gpuT: 0, offered: 0, other: 0, busy: 0, top: new Map(), causes: new Map(), dry: null, dryBase: 0, draws: s.draws, tris: s.tris, state: this.state() };
    if (!ep) return { tail, why: now < this.saidUntil ? this.said : '' };
    if (!slow) {
      if (this.fineFor >= 3) this.close(now);
      return { tail, why: this.ep ? `slow ${Math.round(ep.t)} s: ${this.cause(ep)}` : this.said };
    }
    let cause = MEASURING;
    if (s.work >= 0.6 * gap) cause = 'game code';
    else if (share >= 0.3 || others >= 0.35) cause = 'other code on page';
    else if ((s.cap === 0 || s.cap >= 60) && offered > s.fps * 1.5 && offered > 40) cause = 'own frame cap';
    else if (ep.dry !== null)
      // (with nothing drawn the frames came as fast as they ever have here, and faster than just before: it was the
      // drawing. Still late: nothing of ours, the browser or the device is holding them)
      cause = ep.dry <= 1300 / Math.max(this.best, 1) && ep.dry < 0.85 * ep.dryBase ? 'graphics chip' : 'held back by browser/device';
    ep.t += s.span;
    ep.low = Math.min(ep.low, s.fps);
    ep.fps += s.fps * s.span;
    ep.work += s.work * s.span;
    if (gpu !== null) (ep.gpu += gpu * s.span), (ep.gpuT += s.span);
    ep.offered += offered * s.span;
    ep.other += share * s.span;
    ep.busy += busy * s.span;
    for (const [k, v] of by) ep.top.set(k, (ep.top.get(k) ?? 0) + v);
    ep.causes.set(cause, (ep.causes.get(cause) ?? 0) + s.span);
    this.last.cause = cause;
    ep.draws = Math.max(ep.draws, s.draws);
    ep.tris = Math.max(ep.tris, s.tris);
    // the numbers don't say: a few frames with nothing drawn will (not often: each is a pause of a blink)
    if (cause === MEASURING && ep.dry === null && ep.t >= 1 && this.dries < 4 && now - this.dryAt > 30000 && offered > 0) (this.dryAsked = true), (ep.dryBase = 1000 / offered);
    if (!this.sent && ep.t >= 8 && (this.cause(ep) !== MEASURING || ep.t >= 16)) this.send(ep);
    return { tail, why: `slow ${Math.round(ep.t)} s: ${this.cause(ep)}` };
  }

  /** What most of the drop was put down to (what was found, over "measuring"). */
  private cause(ep: Episode): string {
    const found = [...ep.causes].filter(([k]) => k !== MEASURING).sort((a, b) => b[1] - a[1])[0];
    return found ? found[0] : MEASURING;
  }
  private line(ep: Episode): string {
    const t = Math.max(ep.t, 0.001), gl = this.gl, d = new Date(ep.at);
    const top = [...ep.top].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k} ${Math.round(v / t)} ms/s`).join(', ');
    return [
      `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`, `${Math.round(ep.t)} s`, `${Math.round(ep.fps / t)} fps (low ${Math.round(ep.low)})`, this.cause(ep),
      `work ${(ep.work / t).toFixed(1)} ms`, ep.gpuT ? `gpu ${(ep.gpu / ep.gpuT).toFixed(1)} ms` : 'gpu ?', `offered ${Math.round(ep.offered / t)}/s`,
      ep.dry !== null ? `dry ${Math.round(ep.dry)} of ${Math.round(ep.dryBase)} ms` : '', `other ${Math.round((100 * ep.other) / t)}%${top ? ` (${top})` : ''}`, `thread busy ${Math.round((100 * ep.busy) / t)}%`,
      `${ep.draws} draws`, `${Math.round(ep.tris / 1000)}k tris`, `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`, ep.state,
      document.hasFocus() ? '' : 'window not in front', this.battery ? `battery ${Math.round(this.battery.level * 100)}%${this.battery.charging ? ' charging' : ' unplugged'}` : '',
    ].filter(Boolean).join(' · ');
  }
  private spike(ms: number) {
    const k = this.spikes;
    k.n100++;
    if (ms >= 250) k.n250++;
    if (ms >= 1000) k.n1000++;
    if (ms <= k.worst) return;
    const d = new Date(), heap = heapMB(), what = this.spikeWhat();
    k.worst = ms;
    k.line = [`${Math.round(ms)} ms at ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`, what || 'nothing new on the chip',
      heap ? `memory ${Math.round(this.heapWas)} → ${Math.round(heap)} MB` : '', document.hasFocus() ? '' : 'window not in front', this.state()].filter(Boolean).join(' · ');
    console.info(`[spike] ${k.line}`);
  }
  /** Asked with each reading: the day's summary of spikes, once a visit has had enough of them to tell. */
  private spikesDue(now: number) {
    this.heapWas = heapMB();
    const k = this.spikes;
    if (this.spikesSent || k.n250 === 0 || now - k.since < 300000) return;
    this.spikesSent = true;
    try {
      const day = new Date().toISOString().slice(0, 10);
      if (localStorage.getItem(SPIKES_SENT) === day) return;
      localStorage.setItem(SPIKES_SENT, day);
    } catch { /* (no storage: once a visit then) */ }
    this.report(`[auto] spikes: ${Math.round((now - k.since) / 60000)} min · ${k.n100} over 0.1 s · ${k.n250} over 0.25 s · ${k.n1000} over 1 s · worst ${k.line}`);
  }
  /** For a bug report: the visit's spikes so far. */
  spikeNote(): string {
    const k = this.spikes;
    return k.n100 ? `spikes ${k.n100}/${k.n250}/${k.n1000} (0.1/0.25/1 s), worst ${k.line.slice(0, 160)}` : '';
  }
  /** The first of a visit, one a day from a device: sent in, to be read with the complaints. */
  private send(ep: Episode) {
    this.sent = true;
    const day = new Date().toISOString().slice(0, 10);
    try {
      if (localStorage.getItem(SENT) === day) return;
      localStorage.setItem(SENT, day);
    } catch { /* (no storage: once a visit then) */ }
    this.report(`[auto] slow: ${this.line(ep)}`);
  }
  private close(now: number) {
    const ep = this.ep;
    if (!ep) return;
    this.ep = null;
    this.fineFor = this.slowFor = 0;
    if (ep.t < 2) return;
    this.lines.push(this.line(ep));
    console.info(`[slow] ${this.lines[this.lines.length - 1]}`);
    while (this.lines.length > KEPT) this.lines.shift();
    try {
      localStorage.setItem(KEY, JSON.stringify(this.lines));
    } catch { /* (no storage: this visit's only) */ }
    this.said = `was slow ${Math.round(ep.t)} s: ${this.cause(ep)}`; // (stays a while: a screenshot just after still shows it)
    this.saidUntil = now + 20000;
  }
  /** For a bug report: the last drops, the newest first, as much as fits. */
  note(): string {
    const all = this.ep ? [...this.lines, `now: ${this.line(this.ep)}`] : this.lines;
    return all.slice(-2).reverse().join(' | ').slice(0, 400);
  }
}
