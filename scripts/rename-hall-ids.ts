// One-off: renames the hall ids on the hall lanterns already saved (guoxue → wenshu, the old wenshu → xukongzang).
// A lantern keeps its hall's id for a month: without this the south-east hall's would hang in the south hall, and the
// south hall's would hang nowhere.
// Stop the server first (Render → Suspend): a running one holds the lanterns in memory and saves them back over this.
// From the repo root, against the store the server uses (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN, else the
// files in DATA_DIR or server/data):
//   npx tsx scripts/rename-hall-ids.ts --dry                              (what would change; nothing written)
//   npx tsx scripts/rename-hall-ids.ts [--before 2026-12-06T10:00:00Z]
// --before (default now): only lanterns hung before then, so any hung under the new ids since they went live stay put.
// Each list's old version is kept beside it (<key>.before-hall-rename, 60 days). Runs once: a marker in the store
// stops a second run, which would move the south hall's lanterns on to the south-east.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../server/src/store';
import { WORLDS } from '../shared/protocol';

const RENAME: Record<string, string> = { wenshu: 'xukongzang', guoxue: 'wenshu' };
const MARKER = 'migrated-hall-ids-2026-12';
const BACKUP_TTL_S = 60 * 86400;

const dry = process.argv.includes('--dry');
const at = process.argv.indexOf('--before');
const before = at > 0 ? Date.parse(process.argv[at + 1] ?? '') : Date.now();
if (Number.isNaN(before)) {
  console.error('--before must be a date, e.g. 2026-12-06T10:00:00Z');
  process.exit(2);
}

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const store = openStore(process.env.DATA_DIR ?? path.join(repo, 'server/data'));
console.log(`store: ${store.kind}${dry ? ' (dry run)' : ''}; lanterns hung before ${new Date(before).toISOString()}`);
if (await store.load(MARKER)) {
  console.error(`already done (${MARKER} is set)`);
  process.exit(1);
}

type Saved = { id: string; board?: string; slot: number; at: number };
const changes: { key: string; raw: string; list: Saved[] }[] = [];
let clashes = 0;
for (let w = 1; w <= WORLDS; w++) {
  const key = w === 1 ? 'wishes.json' : `wishes.w${w}.json`;
  const raw = await store.load(key);
  if (!raw) {
    console.log(`${key}: nothing saved`);
    continue;
  }
  const list = JSON.parse(raw) as Saved[];
  const moved: Record<string, number> = {};
  for (const s of list) {
    const to = s?.board ? RENAME[s.board] : undefined;
    if (!to || s.at >= before) continue;
    const k = `${s.board} → ${to}`;
    moved[k] = (moved[k] ?? 0) + 1;
    s.board = to;
  }
  // one lantern to a hook: two on one means some were hung under the new ids before --before
  const hooks = new Map<string, number>();
  for (const s of list) if (s?.board) hooks.set(`${s.board}|${s.slot}`, (hooks.get(`${s.board}|${s.slot}`) ?? 0) + 1);
  const clash = [...hooks].filter(([, n]) => n > 1).map(([k]) => k);
  clashes += clash.length;
  const summary = Object.entries(moved).map(([k, n]) => `${n} ${k}`).join(', ');
  console.log(`${key}: ${list.length} lanterns; ${summary || 'none to move'}${clash.length ? `; CLASH on ${clash.join(', ')}` : ''}`);
  if (summary) changes.push({ key, raw, list });
}

if (clashes) {
  console.error('two lanterns would share a hook: set --before to when the new hall ids went live. Nothing written.');
  process.exit(1);
}
if (dry) process.exit(0);
for (const { key, raw, list } of changes) {
  await store.save(`${key}.before-hall-rename`, raw, BACKUP_TTL_S);
  await store.save(key, JSON.stringify(list));
}
await store.save(MARKER, new Date().toISOString());
console.log(`done: ${changes.length} list(s) rewritten`);
