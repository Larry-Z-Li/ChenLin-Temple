// Does a change cross the client/server boundary? Which deploys does it need?
//   node scripts/classify-deploy.mjs [base=origin/main]
// Diffs `base` against the working tree (tracked files only; untracked files are not seen).
//   exit 0  client-only: no server reads it, so it can ship without restarting the server (once the client is split off)
//   exit 3  review: a changed line may send, fetch or open something on the wire; read the lines printed
//   exit 2  full stack: the server reads it (shared/, server/, render.yaml, package manifests, or a wire line changed)
//   exit 1  error
import { execFileSync } from 'node:child_process';

const base = process.argv[2] ?? 'origin/main';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 << 20 });

// Changed lines that name something the server reads: a WebSocket send, a seat request, the socket URL, an /api/ path,
// and the message objects in client/src/net/ (any `t: 'type'` there is a ClientMsg or the hello).
const WIRE = /\bsend\(|\brequestSeat\(|VITE_WS_URL|\?w=|['"`]\/api\/|\bnew WebSocket\(/;
const NET_TYPE = /\bt: '[a-zA-Z]+'/;
// Changed lines that might reach the wire another way (a fetch built from a variable, a socket handle).
const MAYBE = /\bfetch\(|\bWebSocket\b|\bws\b/;
// Top-level files the server or its build depends on.
const FULL_FILES = new Set(['render.yaml', 'package.json', 'package-lock.json']);

let files;
try {
  files = git('diff', '--name-only', base).split('\n').map((f) => f.trim()).filter(Boolean);
} catch (e) {
  console.error(`git diff ${base} failed: ${e.message}`);
  process.exit(1);
}

const rows = []; // { file, cls, why }
for (const file of files) {
  if (file.startsWith('shared/')) { rows.push({ file, cls: 'full', why: 'shared/ (the server imports it)' }); continue; }
  if (file.startsWith('server/')) { rows.push({ file, cls: 'full', why: 'server/' }); continue; }
  if (FULL_FILES.has(file)) { rows.push({ file, cls: 'full', why: 'deploy or dependency manifest' }); continue; }
  if (!file.startsWith('client/')) { rows.push({ file, cls: 'none', why: 'no runtime effect' }); continue; }

  let diff = '';
  try {
    diff = git('diff', '-U0', base, '--', file);
  } catch (e) {
    rows.push({ file, cls: 'review', why: `could not read the diff: ${e.message.split('\n')[0]}` });
    continue;
  }
  const changed = diff.split('\n').filter((l) => (l.startsWith('+') || l.startsWith('-')) && !l.startsWith('+++') && !l.startsWith('---'));
  const inNet = file.startsWith('client/src/net/');
  const wire = changed.find((l) => WIRE.test(l) || (inNet && NET_TYPE.test(l)));
  if (wire) { rows.push({ file, cls: 'full', why: `wire line: ${wire.slice(0, 120).trim()}` }); continue; }
  const maybe = changed.find((l) => MAYBE.test(l));
  if (maybe) { rows.push({ file, cls: 'review', why: `may reach the wire: ${maybe.slice(0, 120).trim()}` }); continue; }
  if (file === 'client/vite.config.ts') { rows.push({ file, cls: 'review', why: 'build defines (the build id the server compares)' }); continue; }
  rows.push({ file, cls: 'client', why: 'client only' });
}

const order = { full: 0, review: 1, client: 2, none: 3 };
rows.sort((a, b) => order[a.cls] - order[b.cls] || a.file.localeCompare(b.file));
const count = (c) => rows.filter((r) => r.cls === c).length;

console.log(`base: ${base} (vs the working tree), ${files.length} changed files`);
for (const r of rows) console.log(`${r.cls.padEnd(6)} ${r.file}  ${r.cls === 'client' || r.cls === 'none' ? '' : `— ${r.why}`}`);
console.log(`\nfull ${count('full')} · review ${count('review')} · client-only ${count('client')} · no effect ${count('none')}`);

const verdict = count('full') ? 'full-stack: ship the server with the client' : count('review') ? 'review: read the lines above before shipping client alone' : 'client-only: safe to ship without a server restart (once the client is split off)';
console.log(`verdict: ${verdict}`);
process.exitCode = count('full') ? 2 : count('review') ? 3 : 0;
