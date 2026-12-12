// Wait until chenlin9.com is quiet, then merge a PR (so a Render deploy doesn't
// land on someone who is walking or meditating).
//
//   node scripts/merge-when-quiet.mjs [pr] [everyMin=5] [statusUrl]
//   node scripts/merge-when-quiet.mjs --check [statusUrl]
//
// A headcount above zero is not, by itself, a reason to wait. Each look joins
// as `flytest` (unseen, and not counted) and watches for 6 rounds of 8 seconds:
//   - position or facing changed, or a walk / prostration / beads / reading pose
//   - a chant is playing (FLAG_LISTENING), including the 528 Hz track
//   - a meeting, a seat, a wheel, incense, or another activity flag
// Standing still with no chant counts as quiet. Birds and waterfall stay on the
// visitor's machine (settings.musicOn) and never reach the server, so they are
// not part of this check. --check looks once and does not merge.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const proto = readFileSync(new URL('../shared/protocol.ts', import.meta.url), 'utf8');
const PROTOCOL_VERSION = Number(proto.match(/PROTOCOL_VERSION = (\d+)/)[1]);
const animAt = proto.indexOf('export const ANIMS = [');
const ANIMS = [...proto.slice(animAt, proto.indexOf('] as const', animAt)).matchAll(/'([^']+)'/g)].map((m) => m[1]);
const REST = new Set(['idle', 'kneel', 'sit', 'cross']);
/** Metres: one standing point must see the whole group. The server shows people inside 80 m. */
const GROUP_R = 70;
const DWELL_MS = 8000;
/** How many 8 s watches must stay quiet before everyone counts as idle. */
const ROUNDS = 6;

const checkOnly = process.argv[2] === '--check';
const prArg = checkOnly ? undefined : process.argv[2];
const everyMin = Math.max(1, Number(checkOnly ? 5 : process.argv[3] ?? 5) || 5);
const statusUrl = (checkOnly ? process.argv[3] : process.argv[4]) ?? 'https://www.chenlin9.com/api/status';
const everyMs = everyMin * 60_000;

const sh = (bin, args) => execFileSync(bin, args, { encoding: 'utf8' }).trim();

function resolvePr() {
  if (prArg && /^\d+$/.test(prArg)) return Number(prArg);
  try {
    const n = Number(sh('gh', ['pr', 'view', '--json', 'number', '-q', '.number']));
    if (Number.isFinite(n) && n > 0) return n;
  } catch {
    /* no PR for this branch */
  }
  console.error('Usage: node scripts/merge-when-quiet.mjs <pr> [everyMin=5] [statusUrl]');
  process.exit(1);
}

const pr = checkOnly ? 0 : resolvePr();

async function status() {
  const res = await fetch(statusUrl, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${statusUrl} → ${res.status}`);
  return res.json();
}

function prState() {
  return JSON.parse(sh('gh', ['pr', 'view', String(pr), '--json', 'state,mergeable,url,title']));
}

function merge() {
  // Prefer a merge commit to match recent temple PR merges on main.
  sh('gh', ['pr', 'merge', String(pr), '--merge', '--delete-branch=false']);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

function socketUrl(world) {
  const u = new URL(statusUrl);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.pathname = '/ws';
  u.search = `?w=${world}`;
  u.hash = '';
  return u.href;
}

const XZ = 50, Y = 100, TAU = Math.PI * 2, YAW = 65536 / TAU;
const CELL = 1100 / 256;

function readCrowd(buf) {
  const u8 = new Uint8Array(buf), n = Math.max(0, (u8.length - 3) >> 1), dots = [];
  for (let k = 0; k < n; k++) dots.push([(u8[3 + k * 2] + 0.5) * CELL - 550, (u8[4 + k * 2] + 0.5) * CELL - 550]);
  return { present: new DataView(buf).getUint16(1, true), dots };
}

function readSnap(buf, from, each) {
  const dv = new DataView(buf);
  for (let at = from; at + 13 <= dv.byteLength; at += 13) {
    let yaw = dv.getUint16(at + 8, true) / YAW;
    if (yaw > Math.PI) yaw -= TAU;
    each(dv.getUint16(at, true), [dv.getInt16(at + 2, true) / XZ, dv.getInt16(at + 4, true) / Y, dv.getInt16(at + 6, true) / XZ, yaw, dv.getUint8(at + 10), dv.getUint16(at + 11, true)]);
  }
}

/** Dots one standing point can see. Distance is to the group's centre, not to its first dot. */
function cluster(dots) {
  const left = dots.map((d) => [d[0], d[1]]);
  const groups = [];
  while (left.length) {
    const g = [left.pop()];
    let i = 0;
    while (i < left.length) {
      const trial = g.concat([left[i]]);
      const cx = trial.reduce((s, d) => s + d[0], 0) / trial.length;
      const cz = trial.reduce((s, d) => s + d[1], 0) / trial.length;
      if (trial.every((d) => Math.hypot(d[0] - cx, d[1] - cz) <= GROUP_R)) {
        g.push(left.splice(i, 1)[0]);
        i = 0;
      } else i++;
    }
    groups.push(g);
  }
  return groups;
}

function flagWhy(flags) {
  const why = [];
  if (flags & 1) why.push('chant');
  if (flags & (2 | 4)) why.push('incense');
  if (flags & 8) why.push('cloud');
  if (flags & 16) why.push('lantern');
  if (flags & 1024) why.push('wheel');
  if (flags & 2048) why.push('circling');
  if (flags & 4096) why.push('water');
  if (flags & 8192) why.push('meeting');
  if (flags & 0x380) why.push('stupa-walk');
  return why;
}

/** The person record for this id, or for a move that arrived before their join. */
function person(people, id, n, name) {
  let p = (id && people.get(id)) || [...people.values()].find((x) => n != null && x.n === n);
  if (!p) p = { id: id || null, name: name || (n != null ? `#${n}` : '?'), n, samples: [], left: false };
  if (id) p.id = id;
  if (name) p.name = name;
  if (n != null) p.n = n;
  for (const [k, v] of people) if (v === p && k !== (p.id || k)) people.delete(k);
  people.set(p.id || `n:${p.n}`, p);
  return p;
}

/**
 * Join one world as an invisible tester and watch. `quiet` means nobody still
 * connected was moving, playing a chant, or in another activity we can see.
 */
function peekWorld(world) {
  if (typeof WebSocket !== 'function') {
    return Promise.resolve({ quiet: false, lines: [`world ${world}: this script needs Node 22+ (global WebSocket)`] });
  }
  const url = socketUrl(world);
  const people = new Map();
  const seated = new Set();
  const wheelIds = new Set();
  const crowd = [];
  let welcomePresent = null;
  let closed = '';
  let groups = null;
  let groupAt = 0;
  let round = 0;
  let dwellUntil = Infinity;

  return new Promise((resolve) => {
    let settled = false;
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    const send = (o) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o)); };
    const standAt = (x, z) => send({ t: 'move', tr: [Math.round(x * 100) / 100, 0, Math.round(z * 100) / 100, 0, 0, 0] });

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(hard);
      clearInterval(timer);
      try { ws.close(1000, 'done'); } catch { /* already gone */ }
      resolve(summarize());
    };
    const hard = setTimeout(finish, 300000);

    function onPerson(n, tr) {
      person(people, null, n).samples.push(tr);
    }

    function handleText(raw) {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      for (const m of Array.isArray(msg) ? msg : [msg]) {
        if (!m || typeof m !== 'object') continue;
        if (m.t === 'welcome') {
          welcomePresent = m.present;
          for (const id of Object.values(m.seats ?? {})) if (id) seated.add(id);
          for (const w of Object.values(m.gw ?? {})) {
            for (const id of w.openings ?? []) if (id) wheelIds.add(id);
            for (const q of w.queues ?? []) for (const id of q) wheelIds.add(id);
          }
          standAt(0, 120);
        } else if (m.t === 'join' && m.player) {
          const p = person(people, m.player.id, m.player.n, m.player.name);
          if (m.player.tr) p.samples.push(m.player.tr);
          // `leave` is only "out of this view" when the tester walks on. A real departure shows up as a lower headcount.
        } else if (m.t === 'full') closed = 'full';
      }
    }

    function step() {
      if (settled || !groups || Date.now() < dwellUntil) return;
      if (groupAt >= groups.length) return finish();
      const g = groups[groupAt];
      standAt(g.reduce((s, d) => s + d[0], 0) / g.length, g.reduce((s, d) => s + d[1], 0) / g.length);
      dwellUntil = Date.now() + DWELL_MS;
      // A move in this round still lets the round finish. Idle needs every round.
      if (++round >= ROUNDS) (round = 0), groupAt++;
    }

    function summarize() {
      const lines = [];
      if (closed) return { quiet: false, lines: [`world ${world}: ${closed}`] };
      const here = [...people.values()].filter((p) => p.samples.length);
      const rows = here.map((p) => {
        const a = p.samples[0], b = p.samples.at(-1);
        const moved = Math.hypot(b[0] - a[0], b[2] - a[2]);
        const yaw = Math.abs(Math.atan2(Math.sin(b[3] - a[3]), Math.cos(b[3] - a[3])));
        const anim = ANIMS[b[4]] ?? String(b[4]);
        const why = [];
        if (moved > 0.4) why.push(`moved ${moved.toFixed(1)} m`);
        if (yaw > 0.25) why.push('turned');
        if (!REST.has(anim)) why.push(anim);
        why.push(...flagWhy(b[5]));
        if (p.id && seated.has(p.id)) why.push('seated');
        return { name: p.name, anim, why };
      });
      const seen = new Set(here.map((p) => p.id).filter(Boolean));
      const unseenSeat = [...seated].some((id) => !seen.has(id));
      const unseenWheel = [...wheelIds].some((id) => !seen.has(id));
      const present = crowd.at(-1)?.present ?? welcomePresent ?? 0;
      // A dot that changes cell while the headcount holds still is a walk we did not get a pose for.
      const stable = crowd.filter((c) => c.present === present);
      const dotsMoved = stable.some((c, i) => i && JSON.stringify(c.dots) !== JSON.stringify(stable[i - 1].dots));
      const missed = present > here.length || unseenSeat || unseenWheel;
      for (const r of rows) lines.push(`world ${world}: ${r.name} — ${r.why.length ? r.why.join(', ') : `${r.anim}, still, no chant`}`);
      if (unseenSeat) lines.push(`world ${world}: someone is seated out of view`);
      if (unseenWheel) lines.push(`world ${world}: someone is on a prayer wheel out of view`);
      if (present > here.length) lines.push(`world ${world}: ${present} present, saw ${here.length}`);
      if (dotsMoved && !rows.some((r) => r.why.some((w) => w.startsWith('moved')))) lines.push(`world ${world}: a map dot moved`);
      const busy = rows.some((r) => r.why.length) || missed || dotsMoved;
      if (!lines.length) lines.push(`world ${world}: nobody there`);
      return { quiet: !busy, lines };
    }

    ws.onopen = () => send({ t: 'hello', v: PROTOCOL_VERSION, name: 'flytest', color: '#888888' });
    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') return handleText(ev.data);
      const u8 = new Uint8Array(ev.data);
      if (u8[0] === 2) {
        const c = readCrowd(ev.data);
        crowd.push(c);
        // The first crowd frame can be a moment behind. Group from the second, which has everyone standing then.
        if (!groups && c.dots.length && crowd.length >= 2) {
          groups = cluster(c.dots);
          dwellUntil = 0;
          step();
        } else if (!groups && c.present === 0 && welcomePresent === 0) finish();
      } else if (u8[0] === 1) readSnap(ev.data, 1, onPerson);
      else if (u8[0] === 4) {
        const len = new DataView(ev.data).getUint32(1, true);
        if (len) handleText(new TextDecoder().decode(u8.subarray(5, 5 + len)));
        readSnap(ev.data, 5 + len, onPerson);
      }
    };
    ws.onclose = (e) => {
      if (e.code === 4001) closed = 'full';
      else if (e.code === 4000) closed = `protocol v${PROTOCOL_VERSION} refused`;
      else if (!settled && e.code !== 1000) closed = closed || `socket closed ${e.code}`;
      if (!settled && e.code !== 1000) finish();
    };
    const timer = setInterval(() => {
      if (settled) return clearInterval(timer);
      step();
      // No dots yet: the crowd frame is every 2 s. Give up if the world stays empty or unseen.
      if (!groups && welcomePresent === 0 && crowd.length) finish();
      if (!groups && crowd.length >= 3) finish();
    }, 500);
  });
}

/** True when every occupied world is standing still with no chant and no other activity. */
async function survey(snapshot) {
  const worlds = Array.isArray(snapshot.worlds) && snapshot.worlds.length ? snapshot.worlds : [{ present: snapshot.present }];
  const lines = [];
  let quiet = true;
  for (let i = 0; i < worlds.length; i++) {
    if (!Number(worlds[i].present)) continue;
    const one = await peekWorld(i + 1);
    lines.push(...one.lines);
    if (!one.quiet) quiet = false;
  }
  if (!lines.length) lines.push('nobody connected');
  return { quiet, lines };
}

if (checkOnly) {
  try {
    const s = await status();
    const look = await survey(s);
    console.log(`[${stamp()}] present=${s.present ?? '?'} · ${look.quiet ? 'quiet' : 'busy'}`);
    for (const line of look.lines) console.log(`[${stamp()}]   ${line}`);
    process.exit(look.quiet ? 0 : 2);
  } catch (e) {
    console.error(`[${stamp()}] ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}

console.log(`[${stamp()}] watching ${statusUrl}; merge PR #${pr} when nobody is moving or playing a chant (every ${everyMin}m)`);

for (;;) {
  try {
    const info = prState();
    if (info.state === 'MERGED') {
      console.log(`[${stamp()}] PR #${pr} already merged — done`);
      process.exit(0);
    }
    if (info.state !== 'OPEN') {
      console.error(`[${stamp()}] PR #${pr} is ${info.state}; stopping`);
      process.exit(1);
    }

    const s = await status();
    const present = Number(s.present ?? NaN);
    const look = present === 0 ? { quiet: true, lines: ['nobody connected'] } : await survey(s);
    console.log(`[${stamp()}] present=${present} · ${look.quiet ? 'quiet' : 'busy'} · PR #${pr} ${info.mergeable ?? ''}`);
    for (const line of look.lines) console.log(`[${stamp()}]   ${line}`);

    if (look.quiet) {
      if (info.mergeable === 'CONFLICTING') {
        console.error(`[${stamp()}] temple quiet, but PR #${pr} has conflicts — stopping`);
        process.exit(1);
      }
      console.log(`[${stamp()}] temple quiet — merging ${info.url}`);
      merge();
      console.log(`[${stamp()}] merged PR #${pr}`);
      process.exit(0);
    }
  } catch (e) {
    console.error(`[${stamp()}] ${e instanceof Error ? e.message : e}`);
  }
  await sleep(everyMs);
}
