// Pure rules stress test of the great prayer wheel (no network). Run from the repo root:
//   npx tsx scripts/wheelStress.ts [--players 40] [--minutes 20] [--seed 1]
import { GreatWheelSim, GW_CLIMB_S, GW_EXIT_S, GW_MAX_PRESS_HZ, GW_MAX_QUEUE, GW_OPENINGS, GW_STAIRS } from '../shared/greatWheel';

const arg = (k: string, d: number) => { const i = process.argv.indexOf('--' + k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const N = arg('players', 40), MINUTES = arg('minutes', 20), DT = 0.05;
let seed = arg('seed', 1) >>> 0;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const between = (a: number, b: number) => a + rnd() * (b - a);

type St = 'idle' | 'walking' | 'queued' | 'climbing' | 'riding' | 'exiting';
interface P { id: string; st: St; until: number; stair: number; pressRate: number; pressAcc: number; leaveAt: number; queueLeaveAt: number; queuedAt: number; freeWait: number; rejoin: boolean }
const players: P[] = Array.from({ length: N }, (_, i) => ({ id: 'p' + i, st: 'idle', until: between(0, 20), stair: 0, pressRate: 0, pressAcc: 0, leaveAt: 0, queueLeaveAt: 0, queuedAt: 0, freeWait: 0, rejoin: false }));
const byId = new Map(players.map((p) => [p.id, p]));

let t = 0;
const stats = { joins: 0, boards: 0, exits: 0, refusals: 0, queueFull: 0, queueLeaves: 0, rejoins: 0, maxQueue: 0, maxWait: 0, presses: 0 };
const viol = new Map<string, number>(), firstViol = new Map<string, string>();
const bad = (kind: string, detail: string) => { viol.set(kind, (viol.get(kind) ?? 0) + 1); if (!firstViol.has(kind)) firstViol.set(kind, `t=${t.toFixed(2)} ${detail}`); };

const waits: number[][] = Array.from({ length: GW_STAIRS }, () => []);
const boardEvents: string[] = [], exitEvents: string[] = [];
const shadow: string[][] = Array.from({ length: GW_STAIRS }, () => []); // expected queue order per stair
const sim = new GreatWheelSim({
  board: (id, k, s) => {
    stats.boards++; boardEvents.push(`${t.toFixed(2)} ${id} k${k} s${s}`);
    const p = byId.get(id)!;
    if (p.st !== 'queued') bad('board-not-queued', `${id} st=${p.st}`);
    if (shadow[s][0] !== id) bad('queue-order', `${id} boarded from stair ${s} but head was ${shadow[s][0]}`);
    const i = shadow[s].indexOf(id); if (i >= 0) shadow[s].splice(i, 1);
    stats.maxWait = Math.max(stats.maxWait, t - p.queuedAt); waits[s].push(t - p.queuedAt);
    p.st = 'climbing'; p.until = t + GW_CLIMB_S + between(0, 1.5);
    p.pressRate = between(3, 12); p.leaveAt = 0;
  },
  exit: (id) => { stats.exits++; exitEvents.push(`${t.toFixed(2)} ${id}`); },
});

const freePlace = () => sim.state().openings.some((o) => o === null);
function tryJoin(p: P) {
  const stair = p.stair, wasFree = freePlace(), qLen = sim.state().queues[stair].length;
  const had = sim.has(p.id) && !sim.exiting(p.id);
  stats.joins++;
  if (sim.join(p.id, stair)) {
    p.st = 'queued'; p.queuedAt = t; p.freeWait = 0;
    shadow[stair].push(p.id);
    p.queueLeaveAt = rnd() < 0.15 ? t + between(0.5, 8) : Infinity;
  } else {
    stats.refusals++;
    if (qLen >= GW_MAX_QUEUE) stats.queueFull++;
    else if (!had) bad('join-refused', `${p.id} stair ${stair} wasFreePlace=${wasFree} queue=${qLen}`);
    p.st = 'idle'; p.until = t + between(1, 4);
  }
}
const dropShadow = (id: string) => { for (const q of shadow) { const i = q.indexOf(id); if (i >= 0) q.splice(i, 1); } };

let sinceMove = 0, wasMoving = false, lastPress = -1e9, peakMoveNoPress = 0;
const steps = Math.round(MINUTES * 60 / DT);
for (let n = 0; n < steps; n++) {
  t += DT;
  for (const p of players) {
    switch (p.st) {
      case 'idle':
        if (t >= p.until) { p.st = 'walking'; p.stair = Math.floor(rnd() * GW_STAIRS); p.until = t + between(1, 8); }
        break;
      case 'walking':
        if (t >= p.until) tryJoin(p);
        break;
      case 'queued':
        if (t >= p.queueLeaveAt) {
          if (sim.leave(p.id)) { dropShadow(p.id); stats.queueLeaves++; p.st = 'idle'; p.until = t + between(0.5, 5); } else bad('queue-leave-failed', p.id);
        }
        break;
      case 'climbing':
        if (t >= p.until) { p.st = 'riding'; p.leaveAt = t + between(10, 60); }
        break;
      case 'riding':
        p.pressAcc += p.pressRate * DT;
        while (p.pressAcc >= 1) {
          p.pressAcc -= 1;
          if (p.pressRate > GW_MAX_PRESS_HZ) break;
          if (sim.press(p.id)) { stats.presses++; lastPress = t; } else bad('press-rejected', p.id);
        }
        if (t >= p.leaveAt) {
          if (!sim.leave(p.id)) { bad('leave-failed', p.id); break; }
          p.st = 'exiting'; p.until = t + GW_EXIT_S;
          if (rnd() < 0.3) { p.rejoin = true; p.until = t + between(0.05, 1.5); }
        }
        break;
      case 'exiting':
        if (p.rejoin && t >= p.until) { p.rejoin = false; stats.rejoins++; if (!sim.exiting(p.id)) bad('exiting-mismatch', p.id); p.stair = Math.floor(rnd() * GW_STAIRS); tryJoin(p); }
        else if (!p.rejoin && t >= p.until + 0.1) { p.st = 'idle'; p.until = t + between(2, 15); if (sim.has(p.id)) bad('exit-not-removed', p.id); }
        break;
    }
  }
  sim.step(DT);

  // invariants
  const s = sim.state();
  if (![sim.angle, sim.omega, s.angle, s.omega].every(Number.isFinite)) bad('nan', `angle=${sim.angle} omega=${sim.omega}`);
  const seen = new Map<string, string>();
  const note = (id: string, where: string) => { if (seen.has(id)) bad('double-place', `${id} in ${seen.get(id)} and ${where}`); else seen.set(id, where); };
  if (s.openings.length !== GW_OPENINGS) bad('openings-len', String(s.openings.length));
  s.openings.forEach((o, k) => o && note(o, 'opening' + k));
  s.queues.forEach((q, i) => { stats.maxQueue = Math.max(stats.maxQueue, q.length); if (q.length > GW_MAX_QUEUE) bad('queue-over-max', `stair ${i} ${q.length}`); q.forEach((id) => note(id, 'queue' + i)); });
  s.queues.forEach((q, i) => { if (q.join() !== shadow[i].join()) { bad('queue-order', `stair ${i} sim=[${q}] expected=[${shadow[i]}]`); shadow[i] = [...q]; } });
  const free = s.openings.some((o) => o === null);
  for (const p of players) {
    if (p.st === 'queued') {
      if (!s.queues[p.stair].includes(p.id)) { bad('queued-missing', p.id); continue; }
      p.freeWait = free ? p.freeWait + DT : 0;
      if (p.freeWait > 5) { bad('queued-while-free', `${p.id} waited ${p.freeWait.toFixed(1)}s with a free place`); p.freeWait = 0; }
    }
    if (p.st === 'riding' || p.st === 'climbing') { if (!s.openings.includes(p.id)) bad('rider-lost-opening', p.id); }
  }
  // coasting: moving with no press for long
  if (s.moving) { sinceMove = t - lastPress; peakMoveNoPress = Math.max(peakMoveNoPress, sinceMove); if (sinceMove > 45) { bad('moves-without-presses', `omega=${s.omega} ${sinceMove.toFixed(0)}s since a press`); lastPress = t - 20; } }
  if (wasMoving && !s.moving) {
    const r = s.angle / (Math.PI / 4);
    if (Math.abs(r - Math.round(r)) > 1e-3 && Math.abs(r - Math.round(r)) < 1 - 1e-3) bad('stopped-off-mark', `angle=${s.angle} (${r.toFixed(4)} eighths)`);
  }
  wasMoving = s.moving;
}

console.log(`\nwheelStress: ${N} players, ${MINUTES} simulated min, dt ${DT}s, seed ${arg('seed', 1)}`);
console.log(`joins ${stats.joins} (rejoins right after leaving: ${stats.rejoins}) | boards ${stats.boards} | exits ${stats.exits} | queue-leaves ${stats.queueLeaves}`);
console.log(`refusals ${stats.refusals} (queue full: ${stats.queueFull}) | presses ${stats.presses}`);
console.log(`max queue length ${stats.maxQueue} | max wait in queue ${stats.maxWait.toFixed(1)}s | longest moving w/o a press ${peakMoveNoPress.toFixed(1)}s`);
console.log('per-stair boards / mean wait / max wait (a big spread = unfair stair priority, not asserted):');
waits.forEach((w, i) => console.log(`  stair ${i}: ${w.length} / ${(w.reduce((a, b) => a + b, 0) / (w.length || 1)).toFixed(1)}s / ${Math.max(0, ...w).toFixed(1)}s`));
const total = [...viol.values()].reduce((a, b) => a + b, 0);
console.log(`violations: ${total}`);
for (const [k, v] of viol) console.log(`  ${k}: ${v}  first: ${firstViol.get(k)}`);
process.exit(total ? 1 : 0);
