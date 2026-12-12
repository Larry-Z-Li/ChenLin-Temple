#!/usr/bin/env node
// Live sessions (Zoom, in a hall) added, changed and taken down on the server, no push (server/src/index.ts
// /api/sessions; what it takes: shared/rooms.ts parseSession). Times are the temple's (Los Angeles).
//
//   node scripts/sessions.mjs                      what's on, and every room to open in the next two weeks
//   node scripts/sessions.mjs add --id marici-sat --hall baosheng --weekly 6 --at 19:30 --minutes 60 \
//        --title 摩利支天共修 --en "Marīcī practice"
//   node scripts/sessions.mjs add --id liang-1212 --hall zangmi --once "2026-12-12 17:30" --minutes 90 --title 梁杰财祈福
//   node scripts/sessions.mjs rm marici-sat
//
// --weekly: days 0 (Sunday) to 6 (Saturday), several with commas (3,6); --from / --until / --skip (commas) its dates;
// --zoom B: account B's meeting; --title the name, in every language not given its own with --en / --zh-Hant /
// --zh-Hans / --ja / --ko / --vi / --th. The same --id again changes that one. The admin key from TEMPLE_ADMIN_KEY; --local: this
// machine's dev server (no key); TEMPLE_HOST another server.
import { parseArgs } from 'node:util';

const LANGS = ['en', 'zh-Hant', 'zh-Hans', 'ja', 'ko', 'vi', 'th'];
const { values: o, positionals: [cmd = 'list', arg] } = parseArgs({
  allowPositionals: true,
  options: {
    local: { type: 'boolean' }, id: { type: 'string' }, hall: { type: 'string' }, zoom: { type: 'string' }, minutes: { type: 'string' },
    once: { type: 'string' }, weekly: { type: 'string' }, at: { type: 'string' }, from: { type: 'string' }, until: { type: 'string' }, skip: { type: 'string' },
    title: { type: 'string' }, ...Object.fromEntries(LANGS.map((l) => [l, { type: 'string' }])),
  },
});
const host = o.local ? 'http://localhost:8787' : (process.env.TEMPLE_HOST || 'https://nine-palace-temple.onrender.com').replace(/\/$/, '');
const key = process.env.TEMPLE_ADMIN_KEY ?? '';
const headers = { ...(key && !o.local ? { authorization: `Bearer ${key}` } : {}) };
if (cmd !== 'list' && !o.local && !key) { console.error('TEMPLE_ADMIN_KEY is not set'); process.exit(1); }

async function go(method, path, body) {
  const r = await fetch(host + path, { method, headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const text = await r.text();
  let out = text;
  try { out = JSON.stringify(JSON.parse(text), null, 1); } catch {}
  console.log(r.ok ? out : `${r.status}: ${text}`);
  if (!r.ok) process.exit(1);
}

if (cmd === 'list') await go('GET', '/api/sessions');
else if (cmd === 'rm') {
  if (!arg) { console.error('which id? node scripts/sessions.mjs rm <id>'); process.exit(1); }
  await go('DELETE', `/api/sessions?id=${encodeURIComponent(arg)}`);
} else if (cmd === 'add') {
  const per = Object.fromEntries(LANGS.filter((l) => o[l]).map((l) => [l, o[l]]));
  const title = Object.keys(per).length ? { ...(o.title ? Object.fromEntries(LANGS.map((l) => [l, o.title])) : {}), ...per } : o.title; // (--title: every language not given its own)
  const list = (s) => s?.split(',').map((x) => x.trim()).filter(Boolean);
  const body = {
    ...(o.id ? { id: o.id } : {}), hall: o.hall, title, ...(o.zoom ? { zoom: o.zoom } : {}), ...(o.minutes ? { minutes: Number(o.minutes) } : {}),
    ...(o.once ? { once: o.once } : { weekly: list(o.weekly)?.map(Number), at: o.at, from: o.from, until: o.until, skip: list(o.skip) }),
  };
  await go('POST', '/api/sessions', body);
} else {
  console.error('node scripts/sessions.mjs [list | add … | rm <id>]');
  process.exit(1);
}
