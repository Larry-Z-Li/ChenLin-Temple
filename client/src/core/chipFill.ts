/**
 * The graphics chip kept at speed on a heavy view (computers only; nothing of it is seen).
 *
 * Below the screen's rate a frame is the game's code and then the chip's drawing, one after the other: the chip waits
 * while the code runs.  A computer that sets its chip's speed by how busy the chip is (an Apple laptop does) reads that
 * wait as room to spare and slows the chip down, which makes the wait a smaller share still: it ends at the slowest
 * step and stays there, a view that ran at 60 a second now at 20 for minutes (measured on an M3: step 1 of 15, 1 watt).
 *
 * So while the frames run slow and it's the chip they wait for, a worker of its own draws small jobs one after the
 * other into a canvas nobody sees, filling the waits: the chip reads busy and is stepped back up, within seconds.  It
 * stops as soon as the frames are back at the screen's rate, and gives up for a while where it didn't help (a chip that
 * is simply at its limit).  Its price is power: the chip runs faster, which is the point.
 */

// (one small job at a time, each waited for: a queue of them would take the chip from the game's own frames)
const WORKER = `let gl = null, on = false, px = new Uint8Array(4);
const make = () => {
  const c = new OffscreenCanvas(512, 512);
  gl = c.getContext('webgl2', { antialias: false, depth: false, alpha: false });
  if (!gl) return false;
  c.addEventListener('webglcontextlost', () => { on = false; gl = null; postMessage('lost'); });
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; }, p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\\nvoid main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }'));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\\nprecision highp float; out vec4 o; void main(){ float a = 0.0; for (int i = 0; i < 40; i++) a += sin(gl_FragCoord.x * 0.01 + float(i)) * cos(gl_FragCoord.y * 0.01 + a); o = vec4(a); }'));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return false;
  gl.useProgram(p);
  return true;
};
const run = () => {
  if (!on || !gl) return;
  const end = performance.now() + 50;
  while (performance.now() < end) { gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  setTimeout(run, 0);
};
onmessage = (e) => {
  if (e.data === 'on') { if (!gl && !make()) { gl = null; postMessage('lost'); return; } if (!on) { on = true; run(); } }
  else on = false;
};`;

export class ChipFill {
  /** Filling now. */
  on = false;
  /** Its first seconds, the chip still on its way up: slow frames in them say nothing about the graphics level. */
  get settling(): boolean { return this.on && this.onFor < 12; }
  /** Times it was turned on this visit, and how the last one ended ('' while none has). */
  count = 0;
  ended = '';
  private worker: Worker | null = null;
  private dead = false;
  private slowFor = 0; // s the frames have run slow on the chip
  private fineFor = 0; // s at the screen's rate while filling
  private onFor = 0;
  private fpsAtStart = 0;
  private best = 0;
  private rest = 0; // s before it may be tried again
  private top = 0; // the best rate seen this visit: a screen slower than 60 isn't a slow chip
  private backoff = 60;
  private codeRest = 20; // s left alone after its frames turned out the code's: re-armed at once it went on and off every 2 s, each start a burst on the chip

  constructor() {
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.set(false, 'hidden'); });
  }

  /**
   * Once a reading.  `fps` against `target` (the cap, or 60), `work` the game's own ms a frame, `busy` the share of the
   * time the page's thread was taken (core/frameLog.ts), `live`: in play on a computer, the page shown, no meeting on.
   */
  tick(fps: number, target: number, work: number, busy: number, span: number, live: boolean): void {
    if (this.dead) return;
    if (!live) { this.slowFor = 0; if (this.on) this.set(false, 'away'); return; }
    this.rest = Math.max(0, this.rest - span);
    this.top = Math.max(this.top, Math.min(fps, 60));
    if (this.top >= 40) target = Math.min(target, this.top);
    const frame = 1000 / Math.max(1, fps);
    const chipBound = work < 0.6 * frame && busy - work / frame < 0.35; // (not the game's own code holding the frames, nor other code on the page)
    if (!this.on) {
      this.slowFor = fps < target * 0.9 && chipBound ? this.slowFor + span : 0;
      if (this.slowFor >= 1.5 && this.rest <= 0) {
        this.fpsAtStart = this.best = fps; this.onFor = this.fineFor = 0;
        this.set(true, '');
      }
      return;
    }
    this.onFor += span;
    this.best = Math.max(this.best, fps);
    this.fineFor = fps >= target * 0.97 ? this.fineFor + span : 0;
    if (this.fineFor >= 2) { this.backoff = 60; this.codeRest = 20; this.rest = 3; return this.set(false, `back at ${Math.round(fps)} after ${Math.round(this.onFor)} s`); }
    if (!chipBound) { this.rest = this.codeRest; this.codeRest = Math.min(300, this.codeRest * 2); return this.set(false, 'code, not the chip'); }
    // (no better for it after 12 s: the chip is at its limit, or this computer doesn't work that way; left alone for a while, longer each time)
    if (this.onFor >= 12 && this.best < this.fpsAtStart * 1.2) { this.rest = this.backoff; this.backoff = Math.min(900, this.backoff * 2); this.set(false, 'no help'); }
  }

  private set(on: boolean, why: string): void {
    if (on === this.on) return;
    if (on) {
      if (!this.worker) {
        try {
          this.worker = new Worker(URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' })));
          this.worker.onmessage = () => { this.dead = true; this.on = false; this.ended = 'no canvas'; this.worker?.terminate(); this.worker = null; };
          this.worker.onerror = () => { this.dead = true; this.on = false; this.ended = 'no worker'; };
        } catch { this.dead = true; this.ended = 'no worker'; return; }
      }
      this.count++;
    }
    this.on = on;
    this.slowFor = 0;
    if (!on) this.ended = why;
    this.worker?.postMessage(on ? 'on' : 'off');
  }
}
