// Wait until chenlin9.com has nobody present, then merge a PR (so a Render deploy
// doesn't land on people who are mid-visit).
//
//   node scripts/merge-when-quiet.mjs [pr] [everyMin=15] [statusUrl]
//
// Defaults: open PR on this branch if you pass none, else require a PR number;
// status from https://www.chenlin9.com/api/status. Exits 0 after a successful
// merge (or if the PR is already merged). Ctrl+C to stop while waiting.
import { execFileSync } from 'node:child_process';

const prArg = process.argv[2];
const everyMin = Math.max(1, Number(process.argv[3] ?? 15) || 15);
const statusUrl = process.argv[4] ?? 'https://www.chenlin9.com/api/status';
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
  console.error('Usage: node scripts/merge-when-quiet.mjs <pr> [everyMin=15] [statusUrl]');
  process.exit(1);
}

const pr = resolvePr();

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

console.log(`[${stamp()}] watching ${statusUrl}; merge PR #${pr} when present=0 (every ${everyMin}m)`);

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
    console.log(`[${stamp()}] present=${present} (max ${s.max ?? '?'}) · PR #${pr} ${info.mergeable ?? ''}`);

    if (present === 0) {
      if (info.mergeable === 'CONFLICTING') {
        console.error(`[${stamp()}] temple quiet, but PR #${pr} has conflicts — stopping`);
        process.exit(1);
      }
      console.log(`[${stamp()}] temple empty — merging ${info.url}`);
      merge();
      console.log(`[${stamp()}] merged PR #${pr}`);
      process.exit(0);
    }
  } catch (e) {
    console.error(`[${stamp()}] ${e instanceof Error ? e.message : e}`);
  }
  await sleep(everyMs);
}
