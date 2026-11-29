// Bots that ride a great prayer wheel on the LOCAL dev server, like the real client. Run from the repo root:
//   npx tsx scripts/wheelBots.ts [--bots 12] [--wheel west|east|north-west|north-east] [--secs 30] [--port 8787]
// --secs stops them after that long (otherwise Ctrl-C). Only ws://localhost is ever used (the server allows 20 sockets per IP: max 19 bots).
import WebSocket from '../node_modules/ws';
import { GW_CLIMB_S, GW_MAX_PRESS_HZ, GW_MAX_QUEUE, GW_QUEUE_GAP, GW_QUEUE_R0, GW_RIDER_R, GW_RING_R, GW_STAIRS, GW_WALK, gwMeet, isGwId, openingAzimuth, type GreatWheelState } from '../shared/greatWheel';
import { FLAG_WHEEL, MAX_NAME_LEN, PROTOCOL_VERSION, SNAPSHOT_HZ, sanitizeName, type ClientMsg, type ServerMsg, type Transform } from '../shared/protocol';

const flag = (k: string) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
const WHEELS: Record<string, [number, number]> = { west: [-34, 76], east: [34, 76], 'north-west': [-34, -58], 'north-east': [34, -58] }; // client/src/config/layout.ts GREAT_WHEELS
const wheel = flag('wheel') ?? 'west';
if (!isGwId(wheel)) { console.error('--wheel must be west, east, north-west or north-east'); process.exit(2); }
const NBOTS = Math.min(19, Math.max(1, Number(flag('bots') ?? 12)));
const PORT = Number(flag('port') ?? 8787), SECS = Number(flag('secs') ?? 0);
const URL = `ws://localhost:${PORT}/ws`; // (never anything else: this must not reach the live server)
const [CX, CZ] = WHEELS[wheel];
const SIDE_STEP = 1.5, DT = 1 / SNAPSHOT_HZ, TAU = Math.PI * 2;
const dirOf = (psi: number): [number, number] => [Math.sin(psi), -Math.cos(psi)];
const at = (s: number, r: number, side = 0): [number, number] => { const [dx, dz] = dirOf(s * Math.PI / 2); return [CX + dx * r - dz * side, CZ + dz * r + dx * side]; };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const mod = (x: number, m: number) => ((x % m) + m) % m;

const counts = { join: 0, board: 0, exit: 0, denied: 0 };
const t0 = Date.now();
const log = (name: string, what: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s ${name.padEnd(7)} ${what.padEnd(34)} [joins ${counts.join} boards ${counts.board} exits ${counts.exit} denied ${counts.denied}]`);

type Phase = 'pause' | 'toStair' | 'queued' | 'climb' | 'ring' | 'ride' | 'exiting';
class Bot {
  ws!: WebSocket;
  name: string;
  phase: Phase = 'pause';
  until = 0; x: number; z: number; y = 0; yaw = 0; walking = false;
  stair = 0; opening = -1; path: [number, number][] = [];
  snap: GreatWheelState | null = null; snapAt = 0; me = '';
  ringDir: -1 | 1 = -1; ringStart = 0; leaveAt = 0; pressRate = 0; pressAcc = 0; rejoin = false; lastJoinAt = 0;
  timer?: NodeJS.Timeout;
  constructor(public n: number) {
    this.name = sanitizeName(`bot-${n}`).slice(0, MAX_NAME_LEN);
    const a = rnd(0, TAU), r = rnd(18, 30);
    this.x = CX + Math.sin(a) * r; this.z = CZ - Math.cos(a) * r;
    this.until = Date.now() + rnd(0, 3000);
  }
  send(msg: ClientMsg) { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg)); }
  start() {
    this.ws = new WebSocket(URL);
    this.ws.on('open', () => {
      this.send({ t: 'hello', v: PROTOCOL_VERSION, name: this.name, color: '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0') });
      this.sendPos();
      this.timer = setInterval(() => this.tick(), DT * 1000);
    });
    this.ws.on('message', (raw) => this.onMsg(JSON.parse(raw.toString()) as ServerMsg));
    this.ws.on('close', (code, why) => { clearInterval(this.timer); if (!stopping) log(this.name, `socket closed ${code} ${why}`); });
    this.ws.on('error', (e) => log(this.name, 'socket error ' + e.message));
  }
  stop() { clearInterval(this.timer); try { this.ws.close(1000); } catch { /* */ } }

  onMsg(m: ServerMsg) {
    if (m.t === 'welcome') { this.me = m.id; this.snap = m.gw?.[wheel] ?? null; this.snapAt = Date.now(); }
    else if (m.t === 'gw' && m.wheel === wheel) { const { t: _t, wheel: _w, ...st } = m; this.snap = st; this.snapAt = Date.now(); }
    else if (m.t === 'gwDo' && m.wheel === wheel) {
      if (m.ev === 'board') {
        if (this.phase !== 'queued') return log(this.name, `board while ${this.phase}?!`);
        counts.board++; this.opening = m.opening; this.stair = m.stair; this.phase = 'climb';
        this.path = [at(m.stair, GW_RING_R)];
        log(this.name, `board opening ${m.opening} via stair ${m.stair} (waited ${((Date.now() - this.lastJoinAt) / 1000).toFixed(1)}s)`);
      } else if (m.ev === 'exit') {
        counts.exit++; log(this.name, 'exit'); this.beginExit();
      } else {
        counts.denied++;
        const q = this.snap?.queues[this.stair]?.length ?? 0;
        const why = q >= GW_MAX_QUEUE ? 'queue full' : this.snap?.queues.some((qq) => qq.includes(this.me)) || this.snap?.openings.includes(this.me) ? 'already queued/riding' : 'unknown (not placed yet, or on another wheel)';
        log(this.name, `denied at stair ${this.stair}: ${why}`);
        this.phase = 'pause'; this.until = Date.now() + rnd(2000, 5000);
      }
    }
  }
  /** the wheel's angle now, carried on at omega between states like the client */
  angle() { const s = this.snap; return s ? s.angle + (s.moving ? s.omega * (Date.now() - this.snapAt) / 1000 : 0) : 0; }

  beginExit() {
    // walk the ring (shorter way) to the nearest stair, down it, and aside
    const wasRiding = this.phase === 'ride' || this.phase === 'ring' || this.phase === 'climb';
    this.phase = 'exiting'; this.until = Date.now() + 4500;
    const psi = Math.atan2(this.x - CX, -(this.z - CZ)), stair = mod(Math.round(psi / (Math.PI / 2)), GW_STAIRS);
    this.stair = stair;
    let delta = stair * Math.PI / 2 - psi; delta = mod(delta + Math.PI, TAU) - Math.PI;
    this.path = [];
    if (wasRiding) {
      const steps = Math.max(1, Math.ceil(Math.abs(delta) / 0.15));
      for (let i = 1; i <= steps; i++) { const [dx, dz] = dirOf(psi + delta * i / steps); this.path.push([CX + dx * GW_RING_R, CZ + dz * GW_RING_R]); }
    }
    this.path.push(at(stair, GW_QUEUE_R0 - 1.2), at(stair, GW_QUEUE_R0 - 1.2, SIDE_STEP));
    this.rejoin = Math.random() < 0.2;
  }

  join(stair: number) {
    this.stair = stair; this.lastJoinAt = Date.now();
    counts.join++; log(this.name, `join stair ${stair}`);
    this.send({ t: 'gw', wheel, op: 'join', stair });
    this.phase = 'queued'; this.path = [];
  }

  /** walk toward the first waypoint at walking pace */
  walk(dt: number): boolean {
    this.walking = false;
    const p = this.path[0]; if (!p) return true;
    const dx = p[0] - this.x, dz = p[1] - this.z, d = Math.hypot(dx, dz), step = Math.min(d, GW_WALK * dt);
    if (d < 0.03) { this.path.shift(); return this.path.length === 0; }
    this.x += dx / d * step; this.z += dz / d * step; this.yaw = Math.atan2(-dx, -dz); this.walking = true;
    if (d - step < 0.03) this.path.shift();
    return this.path.length === 0;
  }

  tick() {
    const now = Date.now();
    switch (this.phase) {
      case 'pause':
        this.walk(DT);
        if (now >= this.until) { this.stair = Math.floor(Math.random() * GW_STAIRS); this.path = [at(this.stair, GW_QUEUE_R0 + 1.5), at(this.stair, GW_QUEUE_R0 - 1)]; this.phase = 'toStair'; }
        break;
      case 'toStair':
        if (this.walk(DT)) this.join(this.stair);
        break;
      case 'queued': {
        const q = this.snap?.queues[this.stair] ?? [], i = q.indexOf(this.me), j = i >= 0 ? i : q.length;
        const [tx, tz] = at(this.stair, GW_QUEUE_R0 + j * GW_QUEUE_GAP);
        this.path = [[tx, tz]]; this.walk(DT);
        // queued too long without being in the list (join silently ignored): the client gives up after a few seconds too
        if (i < 0 && now - this.lastJoinAt > 4000 && !this.snap?.openings.includes(this.me)) { log(this.name, 'not in any queue after 4s, giving up'); this.phase = 'pause'; this.until = now + 2000; }
        break;
      }
      case 'climb':
        if (this.walk(DT)) { this.phase = 'ring'; this.ringStart = now; this.ringDir = -1; }
        break;
      case 'ring': {
        const s = this.snap, c0 = Math.atan2(this.x - CX, -(this.z - CZ));
        const place = openingAzimuth(this.angle(), this.opening);
        // as the game does: counter-clockwise along the rail to its place, latching on as it comes alongside (or just past)
        void s; this.ringDir = -1;
        const d = mod(place - c0 + Math.PI, TAU) - Math.PI;
        if ((d > -0.08 && d < 0.35) || now - this.ringStart > 15000) { this.phase = 'ride'; this.leaveAt = now + rnd(10000, 40000); this.pressRate = rnd(3, Math.min(10, GW_MAX_PRESS_HZ - 1)); this.pressAcc = 0; break; }
        const me = c0 + this.ringDir * GW_WALK * DT / GW_RING_R, [dx, dz] = dirOf(me);
        this.path = [[CX + dx * GW_RING_R, CZ + dz * GW_RING_R]]; this.walk(DT);
        break;
      }
      case 'ride': {
        const psi = openingAzimuth(this.angle(), this.opening), [dx, dz] = dirOf(psi);
        this.x = CX + dx * GW_RIDER_R; this.z = CZ + dz * GW_RIDER_R; this.walking = true; this.yaw = Math.atan2(dz, -dx); // facing along the turn (clockwise), right hand on the rail: the game's own (greatWheel.ts: atan2(−cos ψ, −sin ψ), with dx = sin ψ, dz = −cos ψ)
        this.pressAcc += this.pressRate * DT;
        while (this.pressAcc >= 1) { this.pressAcc--; this.send({ t: 'gw', wheel, op: 'press' }); }
        if (this.snap && !this.snap.openings.includes(this.me)) { log(this.name, 'no longer in an opening (server removed us)'); this.beginExit(); }
        else if (now >= this.leaveAt) this.send({ t: 'gw', wheel, op: 'leave' }); // the 'exit' event starts the walk
        break;
      }
      case 'exiting':
        this.walk(DT);
        if (this.path.length === 0 && now >= this.until) {
          if (this.rejoin) { this.rejoin = false; this.path = []; this.join(Math.floor(Math.random() * GW_STAIRS)); } // (straight back while still 'exiting' on the server: the bug we fixed)
          else { this.phase = 'pause'; this.until = now + rnd(2000, 10000); }
        }
        break;
    }
    this.y = Math.hypot(this.x - CX, this.z - CZ) < GW_QUEUE_R0 - 1 ? 1.0 : 0;
    this.sendPos();
  }
  sendPos() {
    const flags = this.phase === 'ride' ? FLAG_WHEEL : 0;
    const tr: Transform = [+this.x.toFixed(2), this.y, +this.z.toFixed(2), +this.yaw.toFixed(2), this.walking ? 1 : 0, flags];
    this.send({ t: 'move', tr });
  }
}

let stopping = false;
const bots = Array.from({ length: NBOTS }, (_, i) => new Bot(i + 1));
function shutdown() {
  if (stopping) return; stopping = true;
  console.log(`\nstopping: ${counts.join} joins, ${counts.board} boards, ${counts.exit} exits, ${counts.denied} denied`);
  for (const b of bots) b.stop();
  setTimeout(() => process.exit(0), 400);
}
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
console.log(`${NBOTS} bots on the ${wheel} wheel at ${URL} (Ctrl-C to stop)`);
bots.forEach((b, i) => setTimeout(() => b.start(), i * 120));
if (SECS > 0) setTimeout(shutdown, SECS * 1000);
void GW_CLIMB_S;
