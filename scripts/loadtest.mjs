// A crowd of bots in a temple running on THIS machine, to see how the server bears up (never point it at the live site).
//   1. a server of its own:  cd server && PORT=8899 MAX_CONN_PER_IP=5000 LOAD_LOG_S=10 DATA_DIR=/tmp/temple-load npx tsx src/index.ts
//   2. the crowd:            node scripts/loadtest.mjs [bots=250] [seconds=60] [ws://localhost:8899/ws]   (spread over the 5 worlds of 50)
// The server's [load] lines say what it sends and how long a tick takes; this prints what a bot receives.
import WebSocket from 'ws';

const N = Number(process.argv[2] ?? 250), SECONDS = Number(process.argv[3] ?? 60);
const URL_ = process.argv[4] ?? 'ws://localhost:8899/ws';
if (!/^ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(URL_)) throw new Error('local servers only');
const PROTOCOL = 17, WORLDS = 5; // (shared/protocol.ts)

// Where they go: a crowd round the great stupa, the plaza, a hall's court, the pond; the rest anywhere on the grounds.
const SPOTS = [[0, 9, 26], [0, 105, 22], [60, -40, 15], [-70, -24, 18]];
const rnd = (a, b) => a + Math.random() * (b - a);
const stats = { bytes: 0, frames: 0, snaps: 0, moves: 0, crowd: 0, crowdBytes: 0, world: 0, joins: 0, leaves: 0, closed: 0, refused: 0, byType: {}, joinsBy: {} };
const bots = [];

function bot(i) {
  // a quarter sit still (meditating), half walk about, a quarter circle the stupa; a few turn wheels or strike bells
  const kind = i % 4 === 0 ? 'sit' : i % 4 === 1 ? 'circle' : 'walk';
  const [cx, cz, r] = kind === 'circle' ? SPOTS[0] : Math.random() < 0.6 ? SPOTS[i % SPOTS.length] : [rnd(-200, 200), rnd(-200, 200), 40];
  const b = { kind, x: cx + rnd(-r, r), z: cz + rnd(-r, r), tx: 0, tz: 0, a: rnd(0, 6.28), cx, cz, r, ok: false, last: '' };
  b.tx = b.x, b.tz = b.z;
  const ws = new WebSocket(`${URL_}?w=${1 + (i % WORLDS)}`, { headers: { origin: 'http://localhost:8899' } });
  ws.binaryType = 'arraybuffer';
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL, name: `bot${i}`, color: '#8a5a3c', gz: true })));
  ws.on('message', (data, isBinary) => {
    stats.frames++;
    stats.bytes += data.byteLength ?? data.length;
    let s;
    if (isBinary) {
      const t = new Uint8Array(data)[0];
      if (t === 1) (stats.snaps++, (stats.moves += (data.byteLength - 1) / 13));
      else if (t === 2) (stats.crowd++, (stats.crowdBytes += data.byteLength));
      else if (t === 3) stats.world++;
      if (t !== 4) return;
      // a tick's text and moves in one frame
      const len = new DataView(data).getUint32(1, true);
      s = Buffer.from(data, 5, len).toString();
      stats.snaps++, (stats.moves += (data.byteLength - 5 - len) / 13);
    } else s = data.toString();
    if (s.includes('"t":"welcome"')) b.ok = true;
    const j = s.split('"t":"join"').length - 1;
    stats.joins += j;
    stats.leaves += s.split('"t":"leave"').length - 1;
    if (process.env.BYTYPE) {
      stats.joinsBy[b.kind] = (stats.joinsBy[b.kind] ?? 0) + j;
      const list = JSON.parse(s);
      for (const m of Array.isArray(list) ? list : [list]) stats.byType[m.t] = (stats.byType[m.t] ?? 0) + JSON.stringify(m).length;
    }
  });
  ws.on('close', (code) => (code === 1013 || code === 4001 ? stats.refused++ : stats.closed++));
  ws.on('error', () => {});
  b.ws = ws;
  return b;
}

function step(b, dt) {
  if (!b.ok || b.ws.readyState !== 1) return;
  let anim = 0;
  if (b.kind === 'circle') {
    b.a += dt * 0.08;
    b.x = b.cx + Math.cos(b.a) * (b.r * 0.7);
    b.z = b.cz + Math.sin(b.a) * (b.r * 0.7);
    anim = 1;
  } else if (b.kind === 'walk') {
    const dx = b.tx - b.x, dz = b.tz - b.z, d = Math.hypot(dx, dz);
    if (d < 1) (b.tx = b.cx + rnd(-b.r, b.r)), (b.tz = b.cz + rnd(-b.r, b.r));
    else (b.x += (dx / d) * 1.4 * dt), (b.z += (dz / d) * 1.4 * dt), (anim = 1);
  } else anim = 21; // (sitting cross-legged)
  const tr = [b.x, 0, b.z, b.a, anim, 0].map((v) => Math.round(v * 100) / 100), key = tr.join();
  if (key !== b.last) (b.last = key), b.ws.send(JSON.stringify({ t: 'move', tr }));
}

const t0 = Date.now();
let made = 0;
const ramp = setInterval(() => {
  for (let k = 0; k < 50 && made < N; k++) bots.push(bot(made++)); // (50 every 100 ms: a thousand in 2 s)
  if (made >= N) clearInterval(ramp);
}, 100);
setInterval(() => bots.forEach((b) => step(b, 0.1)), 100);
// some turn prayer wheels (a press every 150 ms), some strike the bells (every 2 s)
setInterval(() => bots.forEach((b, i) => i % 20 === 3 && b.ok && b.ws.send(JSON.stringify({ t: 'push', wheel: `wheel-nw-${i % 19}` }))), 150);
setInterval(() => bots.forEach((b, i) => i % 50 === 7 && b.ok && b.ws.send(JSON.stringify({ t: 'strike', inst: 'baosheng-bell' }))), 2000);

let lastAt = Date.now();
const report = setInterval(() => {
  const s = (Date.now() - lastAt) / 1000, on = bots.filter((b) => b.ok && b.ws.readyState === 1).length;
  lastAt = Date.now();
  console.log(`[bots] ${on}/${N} in · each gets ${(stats.bytes / s / Math.max(1, on) / 1024).toFixed(1)} KB/s in ${(stats.frames / s / Math.max(1, on)).toFixed(1)} frames/s (${(stats.moves / s / Math.max(1, on)).toFixed(0)} moves/s) · all: ${(stats.bytes / s / 1048576).toFixed(2)} MB/s · joins ${stats.joins} leaves ${stats.leaves} · closed ${stats.closed} refused ${stats.refused}`);
  if (process.env.BYTYPE) console.log('  text bytes/s per bot by type:', Object.fromEntries(Object.entries(stats.byType).map(([k, v]) => [k, Math.round(v / s / Math.max(1, on))])), '· crowd B/s', Math.round(stats.crowdBytes / s / Math.max(1, on)), '· joins/s by kind', Object.fromEntries(Object.entries(stats.joinsBy).map(([k, v]) => [k, (v / s / (N / (k === 'walk' ? 2 : 4))).toFixed(2)])));
  for (const k of ['bytes', 'frames', 'snaps', 'moves', 'joins', 'leaves', 'crowd', 'crowdBytes']) stats[k] = 0;
  stats.byType = {}, stats.joinsBy = {};
}, 10_000);
setTimeout(() => {
  clearInterval(report);
  bots.forEach((b) => b.ws.close());
  console.log(`[bots] done after ${((Date.now() - t0) / 1000).toFixed(0)} s (worlds received: ${stats.world})`);
  setTimeout(() => process.exit(0), 500);
}, SECONDS * 1000);
