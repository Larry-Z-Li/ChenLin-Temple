import * as THREE from 'three';
import { ownServerUrl } from '../content/manifest';

/**
 * What you see first (the Milky Way, the flags' print) comes down before the big downloads (the statues' models,
 * ~90 MB) start, so it isn't left black for seconds while they share the line; those then come two at a time.
 */
const firsts: Promise<void>[] = [];

/**
 * Every download asked for while the temple is built and the loading screen is up (the models, the first textures,
 * the queued ones, and what their arrival asks for: a statue's halo): the loading screen waits for them (bootLoads),
 * so the temple is whole when it opens; it used to open on a valley still filling in. Asked for after: not counted.
 */
let asked = 0, settled = 0, booting = true;
/** A download begun: call what comes back once, when it's in or has failed. */
export function bootLoad(): () => void {
  if (!booting) return () => {};
  asked++;
  let once = false;
  return () => { if (!once) (once = true), settled++; };
}
/**
 * Wait (`onProgress`: 0…1) till every download asked for so far is in, those their arrivals ask for too; at most `capMs`
 * (a slow line: the loading screen goes and the rest comes in as it did). Then no more are counted.
 */
export function bootLoads(onProgress: (f: number) => void, capMs: number): Promise<void> {
  const t0 = performance.now();
  let best = 0, quiet = 0;
  return new Promise<void>((res) => {
    const tick = () => {
      best = Math.max(best, asked ? settled / asked : 1);
      onProgress(best);
      quiet = settled >= asked ? quiet + 1 : 0; // (all in for two looks running: what an arrival asks for is asked by then)
      if (quiet >= 2 || performance.now() - t0 > capMs) return void ((booting = false), pump(), res());
      setTimeout(tick, 100);
    };
    tick();
  });
}

/** A texture to have first (and a promise kept for the gate below). */
export function firstTexture(url: string): THREE.Texture {
  let done!: () => void;
  const end = bootLoad();
  firsts.push(new Promise<void>((r) => (done = () => (end(), r()))));
  const tex = new THREE.TextureLoader().load(url, () => done(), undefined, () => {
    // (from the CDN and it failed: the same picture from our own server)
    const own = ownServerUrl(url);
    if (!own) return done();
    new THREE.TextureLoader().load(own, (t) => ((tex.image = t.image), (tex.needsUpdate = true), done()), undefined, () => done());
  });
  return tex;
}

let gate: Promise<void> | null = null;
/** Open once every first texture asked for while the world was built is in (or after 6 s, whatever happens). */
const opened = () =>
  (gate ??= new Promise<void>((r) => setTimeout(r, 0)).then(() =>
    Promise.race([Promise.all(firsts).then(() => {}), new Promise<void>((r) => setTimeout(r, 6000))]),
  ));

const queue: (() => Promise<void>)[] = [];
let running = 0;
/** While the loading screen is up, a computer takes four at a time (nothing else is on the line then); two after, and a phone two always (each model unpacked at once is memory). */
const PHONE = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 900;
const pump = () => {
  while (running < (booting && !PHONE ? 4 : 2) && queue.length) {
    running++;
    queue.shift()!().finally(() => (running--, pump()));
  }
};
/** A big download, waiting its turn (resolve the promise when it's done, loaded or failed). */
export function queueLoad(run: () => Promise<void>) {
  const end = bootLoad();
  queue.push(() => run().finally(end));
  opened().then(pump);
}
