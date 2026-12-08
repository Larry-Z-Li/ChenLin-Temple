import { PLANTED_ANSWERS } from './plantedAnswers';

/**
 * The valley as it was planted. The tree, flower and rock scatters each draw from one run of random numbers, and a
 * place refused takes fewer of them than a place taken, so anything built since (a hall, a path, a stream led another
 * way) would move every tree drawn after it, all over the valley. So each yes or no a scatter asks (is the ground free
 * here? too steep? too high?) is kept as it was answered when the valley was planted, and played back in the same
 * order: every tree, flower bed and rock comes out where it stood. What has been built since is then left out where it
 * stands, after the drawing (vegetation.ts and rocks.ts ask the ground as it is now).
 *
 * The answers (plantedAnswers.ts) are the game's as pushed in 9450de0 (2026-12-06). Once a scatter's answers run out,
 * or with none kept for it, it asks the land as it is. To record a fresh set: build the world with
 * `globalThis.__recordPlanting = {}` set; it fills with each scatter's answers, in plantedAnswers.ts's form.
 */
export function plantedAnswers(scatter: keyof typeof PLANTED_ANSWERS) {
  const recording = (globalThis as { __recordPlanting?: Record<string, string> }).__recordPlanting;
  const kept = recording ? null : decode(PLANTED_ANSWERS[scatter]);
  const heard: boolean[] = [];
  let i = 0;
  return {
    /** The answer as the valley was planted (`now`, asked of the land as it is, once they run out or while recording). */
    ask(now: () => boolean): boolean {
      if (kept && i < kept.n) return ((kept.bytes[i >> 3] >> (i++ & 7)) & 1) === 1;
      const yes = now();
      if (recording) heard.push(yes);
      return yes;
    },
    /** The scatter is done: while recording, its answers are written down. */
    done() {
      if (recording) recording[scatter] = encode(heard);
    },
  };
}

/** `<count>:<base64 of the bits, first answer in the lowest bit>` */
function encode(bits: boolean[]) {
  const bytes = new Uint8Array(Math.ceil(bits.length / 8));
  bits.forEach((b, i) => b && (bytes[i >> 3] |= 1 << (i & 7)));
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return `${bits.length}:${btoa(s)}`;
}
function decode(kept: string) {
  const [n, b64] = kept.split(':');
  if (!b64) return null;
  const s = atob(b64), bytes = new Uint8Array(s.length);
  for (let k = 0; k < s.length; k++) bytes[k] = s.charCodeAt(k);
  return { n: +n, bytes };
}
