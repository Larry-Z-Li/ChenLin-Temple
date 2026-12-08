import type * as THREE from 'three';

/** What three keeps for each shader program it has built (renderer.info.programs). */
type Program = { getUniforms(): unknown; isReady(): boolean };
type Drawable = THREE.Object3D & { isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean; material?: unknown };

/** The next task (a message, not a timer: a tab in the background runs timers once a second, so its loading crawled). */
const nextTask = () => new Promise<void>((r) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => r();
  ch.port2.postMessage(0);
});
const LOT = 24; // things asked for at a time (most share a shader already built: a lot brings a handful of new ones at most)

/**
 * Every shader the scene needs (but `skip`'s: things not drawn at this level), built a few at a time behind the loading
 * screen, each lot finished before the next is asked for. (renderer.compile on the whole temple queued hundreds at once, and the first frame drawn then waited
 * for every one of them: on a phone's first visit, with none cached, long enough for Safari and WeChat to give the
 * graphics up as hung. A black screen at the start of the flight in, and again after every reload.)
 * `onProgress`: 0–1, as it goes. `around`: each lot is asked for inside it (things set another way just for that moment,
 * for the shaders of that variant, and put back before anything is drawn: so it can run with the temple on screen).
 * `inPlay`: with the temple being played, a frame drawn after each lot that built something.
 */
export async function warmShaders(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, skip?: ReadonlySet<THREE.Object3D>, onProgress?: (f: number) => void, around: (ask: () => void) => void = (ask) => ask(), inPlay = false) {
  const gl = renderer.getContext();
  const programs = (renderer.info.programs ?? []) as unknown as Program[];
  const known = new Set(programs);
  const things: THREE.Object3D[] = [];
  (function walk(o: THREE.Object3D) { // (hidden ones too, but for `skip`: most are shown later, and then they'd freeze it)
    if (skip?.has(o)) return;
    const d = o as Drawable;
    if (d.material && (d.isMesh || d.isPoints || d.isLine || d.isSprite)) things.push(o);
    for (const c of o.children) walk(c);
  })(scene);
  // (three's compile walks `traverse` of what it's given for things to build, and `traverseVisible` of it for lights:
  // a stand-in holding just this lot, with the scene's own lights as the scene's)
  const lot = (of: THREE.Object3D[]) => ({ traverse: (fn: (o: THREE.Object3D) => void) => of.forEach(fn), traverseVisible: () => {} }) as unknown as THREE.Object3D;
  let sliceAt = performance.now();
  for (let i = 0; i < things.length; i += LOT) {
    if (gl.isContextLost()) return;
    const these = things.slice(i, i + LOT);
    try {
      around(() => renderer.compile(lot(these), camera, scene));
      // (in play, `around` another graphics level: compile left each material on that level's shader, which some don't
      // check again by themselves; picked afresh at the next draw, from the ones each already has, nothing built)
      if (inPlay) for (const o of these) for (const m of [(o as Drawable).material].flat() as { needsUpdate: boolean }[]) if (m) m.needsUpdate = true;
    } catch (e) {
      // (the graphics lost mid-lot: three's compile throws 'shaderSource must be an instance of WebGLShader', and the
      // start said it couldn't open; the loss's own handler reloads the page, game.ts. Anything else is a real fault)
      if (gl.isContextLost()) return;
      throw e;
    }
    const fresh = programs.filter((p) => !known.has(p));
    if (fresh.length) {
      for (const p of fresh) known.add(p);
      // Where the browser builds them alongside (KHR_parallel_shader_compile), wait without holding the page; then each
      // is taken into use, which waits for it to be finished if it isn't yet (only this lot's: nothing else is queued).
      const until = performance.now() + 4000;
      while (fresh.some((p) => !p.isReady()) && performance.now() < until && !gl.isContextLost()) await new Promise((r) => setTimeout(r, 16));
      try {
        for (const p of fresh) p.getUniforms();
      } catch {
        return; // (the graphics were lost meanwhile: the page's own handler takes it from there)
      }
    }
    onProgress?.(Math.min(1, (i + LOT) / things.length));
    if (inPlay && fresh.length) { // (in play: a frame drawn after every lot that built something, so it's hitches, not one freeze)
      await new Promise<void>((r) => requestAnimationFrame(() => void nextTask().then(r)));
      sliceAt = performance.now();
    } else if (performance.now() - sliceAt > 30) { // (the loading screen keeps moving)
      await nextTask();
      sliceAt = performance.now();
    }
  }
}
