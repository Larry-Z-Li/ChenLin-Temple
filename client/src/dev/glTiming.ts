/**
 * Local runs only: how long the page itself spends inside the graphics calls that can hold a frame up, written down
 * with the walk (dev/walkLog.ts) so a spike can be named: shaders built (compile, link and the wait to hear they're done),
 * pictures sent to the chip, and shapes sent to it, each in ms with the megabytes, and the single worst call. A spike
 * with none of these and the page's thread idle was the browser's or the chip's own (its process, or a memory sweep).
 */
const sum = { prog: 0, progN: 0, tex: 0, texN: 0, texB: 0, buf: 0, bufB: 0, worst: 0, worstWhat: '' };

type Fn = (...a: unknown[]) => unknown;
const sizeOf = (name: string, a: unknown[]): [number, string] => {
  const n = (v: unknown) => (typeof v === 'number' ? v : 0);
  const src = a.find((x) => x && typeof x === 'object' && 'width' in (x as object) && !ArrayBuffer.isView(x)) as { width: number; height: number } | undefined;
  const view = a.find((x) => ArrayBuffer.isView(x)) as ArrayBufferView | undefined;
  if (name.startsWith('buffer')) return [view?.byteLength ?? n(a[1]), ''];
  const sub = name.includes('Sub'), w = src ? src.width : n(a[sub ? 4 : 3]), h = src ? src.height : n(a[sub ? 5 : 4]); // (…Sub…: x and y come first)
  const bytes = view ? view.byteLength : w * h * 4;
  return [bytes, w && h ? ` ${w}×${h}` : ''];
};

export function timeGl(gl: WebGL2RenderingContext) {
  const wrap = (name: string, kind: 'prog' | 'tex' | 'buf') => {
    const g = gl as unknown as Record<string, Fn>, f = g[name];
    if (typeof f !== 'function') return;
    g[name] = function (this: unknown, ...a: unknown[]) {
      const t0 = performance.now(), r = f.apply(gl, a), dt = performance.now() - t0;
      if (kind === 'prog') (sum.prog += dt), name === 'linkProgram' && sum.progN++;
      else {
        const [b, dims] = sizeOf(name, a);
        if (kind === 'tex') (sum.tex += dt), (sum.texB += b), sum.texN++;
        else (sum.buf += dt), (sum.bufB += b);
        if (dt > sum.worst) (sum.worst = dt), (sum.worstWhat = `${name}${dims} ${(b / 1048576).toFixed(1)} MB`);
        return r;
      }
      if (dt > sum.worst) (sum.worst = dt), (sum.worstWhat = name);
      return r;
    };
  };
  for (const n of ['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog']) wrap(n, 'prog');
  for (const n of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'texStorage2D', 'generateMipmap', 'copyTexSubImage2D']) wrap(n, 'tex');
  for (const n of ['bufferData', 'bufferSubData']) wrap(n, 'buf');
}

/** Since the last asking: the time in each (ms), how many programs linked and pictures sent, the megabytes, the worst call. */
export function takeGl() {
  const r1 = (v: number) => Math.round(v * 10) / 10, mb = (v: number) => Math.round(v / 104857.6) / 10;
  const out = { glProg: r1(sum.prog), glLinks: sum.progN, glTex: r1(sum.tex), glTexN: sum.texN, glTexMB: mb(sum.texB), glBuf: r1(sum.buf), glBufMB: mb(sum.bufB), glWorst: r1(sum.worst), glWorstWhat: sum.worstWhat };
  Object.assign(sum, { prog: 0, progN: 0, tex: 0, texN: 0, texB: 0, buf: 0, bufB: 0, worst: 0, worstWhat: '' });
  return out;
}
