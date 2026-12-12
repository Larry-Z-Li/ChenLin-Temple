// Does the server still speak what the client sends? Runs locally only (never the live site).
//   npm test
//   node tests/protocol-smoke.mjs
// 1. Static: every ClientMsg type in shared/protocol.ts has a handler in server/src/index.ts, and every send() in
//    client/src/net/netClient.ts names a real type.
// 2. Live: starts the server on a free port with a temporary data dir and checks that a message before hello closes the
//    socket with 4000; hello gets a welcome; a seat claim comes back; every other type, sent with no payload, leaves the
//    server up and a new client still welcomed.
// Exit 0 pass, 1 fail.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

// ---- 1. static
const proto = read('shared/protocol.ts');
const version = Number(/PROTOCOL_VERSION = (\d+)/.exec(proto)?.[1]);
const clientBlock = proto.slice(proto.indexOf('export type ClientMsg ='), proto.indexOf('export type ServerMsg'));
const types = new Set([...clientBlock.matchAll(/\bt: '([a-zA-Z]+)'/g)].map((m) => m[1]));
const NO_SWITCH = new Set(['hello']); // (read before the switch: the handshake)
const serverCases = new Set([...read('server/src/index.ts').matchAll(/case '([a-zA-Z]+)':/g)].map((m) => m[1]));
const unhandled = [...types].filter((t) => !NO_SWITCH.has(t) && !serverCases.has(t));
check('every ClientMsg type has a handler on the server', unhandled.length === 0, unhandled.length ? `no case for: ${unhandled.join(', ')}` : `${types.size} types`);
const sent = new Set([...read('client/src/net/netClient.ts').matchAll(/send\(\{ ?t: '([a-zA-Z]+)'/g)].map((m) => m[1]));
const unknownSent = [...sent].filter((t) => !types.has(t));
check('every send() in netClient.ts names a ClientMsg type', unknownSent.length === 0, unknownSent.length ? `unknown: ${unknownSent.join(', ')}` : `${sent.size} sent types`);
check('PROTOCOL_VERSION is readable', Number.isFinite(version), `v${version}`);

// ---- 2. live
const freePort = () => new Promise((res, rej) => {
  const s = net.createServer();
  s.on('error', rej);
  s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); });
});
const port = await freePort();
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'temple-smoke-'));
// (keys that point at live services are left out: this run must not touch them)
const env = { ...process.env };
for (const k of Object.keys(env)) if (/^(UPSTASH|ADMIN|DEBUGS|RESEND|GOOGLE|ZOOM|MAIL|TEMPLE_ADMIN|RENDER)/.test(k)) delete env[k];
Object.assign(env, { PORT: String(port), DATA_DIR: dataDir, MAX_CONN_PER_IP: '500' });

const log = [];
let exited = null;
const tsx = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'); // (run tsx directly: no shell, so nothing to escape)
const child = spawn(process.execPath, [tsx, 'src/index.ts'], { cwd: path.join(root, 'server'), env, stdio: ['ignore', 'pipe', 'pipe'] });
child.stdout.on('data', (d) => log.push(String(d)));
child.stderr.on('data', (d) => log.push(String(d)));
child.on('exit', (code) => { exited = code ?? 'signal'; });
const stop = () => {
  if (child.pid == null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGTERM');
};

async function waitListening(ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (/Temple server listening/.test(log.join(''))) return true;
    if (exited !== null) return false;
    await sleep(200);
  }
  return false;
}

// Frames: text JSON, or a binary tick (kind 4) carrying a JSON text: the same way the client reads them.
function messagesOf(data, isBinary) {
  let text = null;
  if (!isBinary) text = data.toString();
  else {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (buf[0] !== 4) return [];
    const len = buf.readUInt32LE(1);
    text = buf.subarray(5, 5 + len).toString();
  }
  try {
    const j = JSON.parse(text);
    return Array.isArray(j) ? j : [j];
  } catch { return []; }
}

function connect() {
  return new Promise((res, rej) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws?w=1`, { headers: { origin: `http://localhost:${port}` } });
    const msgs = [];
    ws.on('message', (d, bin) => msgs.push(...messagesOf(d, bin)));
    ws.on('open', () => res({ ws, msgs }));
    ws.on('error', rej);
  });
}

async function waitFor(sock, pred, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const hit = sock.msgs.find(pred);
    if (hit) return hit;
    await sleep(50);
  }
  return null;
}

const hello = (sock) => sock.ws.send(JSON.stringify({ t: 'hello', v: version, name: 'smoke', color: '#8a5a3c', gz: false }));

try {
  const up = await waitListening();
  check('the server starts on a free local port', up, up ? `port ${port}` : log.join('').slice(-400));
  if (up) {
    const status = await fetch(`http://localhost:${port}/api/status`).then((r) => (r.ok ? r.json() : null), () => null);
    check('GET /api/status answers JSON', !!status);

    // a message before hello is refused
    const early = await connect();
    const closed = new Promise((res) => early.ws.on('close', (code) => res(code)));
    early.ws.send(JSON.stringify({ t: 'move', tr: [0, 0, 0, 0, 0, 0] }));
    const code = await Promise.race([closed, sleep(5000).then(() => 'timeout')]);
    check('a message before hello closes the socket with 4000', code === 4000, `close code ${code}`);

    // hello gets a welcome
    const a = await connect();
    hello(a);
    const welcome = await waitFor(a, (m) => m.t === 'welcome');
    check('hello at this protocol version gets a welcome', !!welcome, welcome ? `id ${welcome.id}` : 'no welcome');

    // a seat claim is broadcast back
    if (welcome) {
      a.ws.send(JSON.stringify({ t: 'seat', seat: 'smoke-seat' }));
      const seated = await waitFor(a, (m) => m.t === 'seat' && m.seat === 'smoke-seat');
      check('a seat claim is broadcast back', !!seated);
    }

    // every other type with no payload: malformed input must not take the server down
    for (const t of [...types].filter((x) => !NO_SWITCH.has(x))) {
      if (a.ws.readyState !== WebSocket.OPEN) break;
      a.ws.send(JSON.stringify({ t }));
      await sleep(60); // (the server allows 40 messages a second per socket)
    }
    await sleep(500);
    check('the server did not exit', exited === null, exited === null ? '' : `exit ${exited}`);
    const logged = log.join('').match(/uncaught exception|unhandled rejection/);
    check('no uncaught exception or unhandled rejection in the server log', !logged, logged ? logged[0] : '');

    const b = await connect();
    hello(b);
    const again = await waitFor(b, (m) => m.t === 'welcome');
    check('after all those messages, a new client is still welcomed', !!again);

    const status2 = await fetch(`http://localhost:${port}/api/status`).then((r) => r.ok, () => false);
    check('the server still answers /api/status', status2 === true);

    for (const s of [early, a, b]) try { s.ws.close(); } catch { /* (already closed) */ }
  }
} catch (e) {
  check('the smoke run finished without an error', false, e.message);
} finally {
  stop();
  await sleep(300);
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* (locked on Windows: left for the temp folder) */ }
}

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
