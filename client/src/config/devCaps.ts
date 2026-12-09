/**
 * A local dev run (`npm run dev`) carries without limit: fruit, flowers, almonds, jugs of water, bottles of perfume,
 * seeds held, to try things out. The local server lifts the same limits (server/src/index.ts: DEV_NO_CAPS); the built
 * game, and the live server, keep every one.
 */
export const cap = (n: number) => (import.meta.env.DEV ? Infinity : n);
/** A limit as shown ("3", or "∞" in a dev run). */
export const capText = (n: number) => (Number.isFinite(n) ? String(n) : '∞');
