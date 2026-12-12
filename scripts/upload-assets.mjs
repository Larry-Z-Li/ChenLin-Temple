// Upload the game's assets to Cloudflare R2 (served at https://assets.chenlin9.com), each under its content fingerprint
// (see assetHashes.mjs): <hash>/<folder>/<file>. Only what isn't there yet is sent, so it's quick after the first run.
// Run before pushing a change to any asset (the build links them by fingerprint; one not uploaded yet falls back to
// our own server until it is):
//   node scripts/upload-assets.mjs            (add --cors once to set the bucket's CORS: GET from any site;
//                                              --dry to see what would be sent without sending it)
// Credentials from the environment (in ~/.zshrc, never in the repo): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
// R2_SECRET_ACCESS_KEY; R2_BUCKET (default temple-assets). Uploads what git tracks, so local-only files stay local,
// and the chant library (chants/library/: not in the repository, on the CDN only; see chant-library.mjs) and the canon
// (sutras/cbeta/: CBETA's texts, written by cbeta-import.py; on the CDN only, under the version sutras/index.json names), and the models' phone copies
// (scripts/phoneModels.mjs: made here from each model as it goes up, under its fingerprint; on the CDN only).
import { createHash, createHmac } from 'node:crypto';
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetHashes, basisKey, BASIS_FILES, skipAsset } from './assetHashes.mjs';
import { largestPictures, PHONE_CAPS, phoneCopyName, trimGlb } from './phoneModels.mjs';

const { R2_ACCOUNT_ID: acct, R2_ACCESS_KEY_ID: keyId, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET: bucket = 'temple-assets' } = process.env;
if (!acct || !keyId || !secret) throw new Error('R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY must be set');
const host = `${acct}.r2.cloudflarestorage.com`;
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..'), root = join(repo, 'client/public/assets');

const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const hmac = (k, s) => createHmac('sha256', k).update(s).digest();
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** One signed S3 request (AWS Signature V4, region 'auto', as R2 wants). */
async function s3(method, key, { query = {}, body = Buffer.alloc(0), headers = {} } = {}) {
  const now = new Date(), amz = now.toISOString().replace(/[-:]|\.\d{3}/g, ''), day = amz.slice(0, 8);
  const path = `/${bucket}${key ? '/' + key.split('/').map(enc).join('/') : ''}`;
  const qs = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k])}`).join('&');
  const payload = sha256(body);
  const signed = { host, 'x-amz-content-sha256': payload, 'x-amz-date': amz };
  const names = Object.keys(signed).sort();
  const canonical = [method, path, qs, names.map((n) => `${n}:${signed[n]}\n`).join(''), names.join(';'), payload].join('\n');
  const scope = `${day}/auto/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amz, scope, sha256(canonical)].join('\n');
  const kSign = hmac(hmac(hmac(hmac(`AWS4${secret}`, day), 'auto'), 's3'), 'aws4_request');
  const auth = `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${createHmac('sha256', kSign).update(toSign).digest('hex')}`;
  const res = await fetch(`https://${host}${path}${qs ? '?' + qs : ''}`, { method, headers: { ...headers, ...signed, authorization: auth }, body: method === 'GET' || method === 'HEAD' ? undefined : body });
  if (!res.ok) throw new Error(`${method} ${key || '(bucket)'}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}

const TYPES = { '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.html': 'text/html; charset=utf-8' };

if (process.argv.includes('--cors')) {
  // ExposeHeaders: browser JS can read CF cache status on fetch() probes (client/src/config/cdnProbe.ts).
  // Timing-Allow-Origin on object responses (for Resource Timing TTFB) needs a Cloudflare Transform Rule on
  // assets.chenlin9.com — CORS alone does not set that header.
  const xml = Buffer.from(
    '<CORSConfiguration><CORSRule>' +
      '<AllowedOrigin>*</AllowedOrigin>' +
      '<AllowedMethod>GET</AllowedMethod><AllowedMethod>HEAD</AllowedMethod>' +
      '<AllowedHeader>*</AllowedHeader>' +
      '<ExposeHeader>cf-cache-status</ExposeHeader>' +
      '<ExposeHeader>CF-Cache-Status</ExposeHeader>' +
      '<ExposeHeader>Age</ExposeHeader>' +
      '<MaxAgeSeconds>86400</MaxAgeSeconds>' +
      '</CORSRule></CORSConfiguration>',
  );
  await s3('PUT', '', { query: { cors: '' }, body: xml, headers: { 'content-md5': createHash('md5').update(xml).digest('base64'), 'content-type': 'application/xml' } });
  console.log('CORS set: GET/HEAD from any site; exposes cf-cache-status (re-run after changing this)');
}

// what's there already
const have = new Set();
for (let token; ; ) {
  const xml = await (await s3('GET', '', { query: { 'list-type': '2', ...(token ? { 'continuation-token': token } : {}) } })).text();
  for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) have.add(m[1].replace(/&amp;/g, '&'));
  token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? /<NextContinuationToken>([^<]+)</.exec(xml)?.[1] : null;
  if (!token) break;
}

const tracked = execSync('git ls-files -z client/public/assets', { cwd: repo, encoding: 'utf8' }).split('\0').filter(Boolean).map((p) => p.slice('client/public/assets/'.length)).filter((r) => !skipAsset(r));
const hashes = assetHashes(root, tracked);
// the chant library: each under the fingerprint its index entry carries (that's the link the game makes), if it's here
for (const e of JSON.parse(readFileSync(join(root, 'chants/index.json'), 'utf8')).items ?? []) {
  if (!e.cdn) continue;
  const rel = `chants/${e.file}`;
  if (!existsSync(join(root, rel))) {
    if (!have.has(`${e.cdn}/${rel}`)) console.warn(`  ${rel}: not on this computer and not on the CDN: it won't play`);
    continue;
  }
  const hash = assetHashes(root, [rel])[rel];
  if (hash !== e.cdn) throw new Error(`${rel}: its fingerprint is ${hash}, the list says ${e.cdn} (run: node scripts/chant-library.mjs)`);
  hashes[rel] = hash;
}
const todo = Object.entries(hashes).map(([rel, h]) => ({ rel, key: `${h}/${rel}` })).filter((f) => !have.has(f.key));
// the image transcoder: the pair under one fingerprint (assetHashes.mjs basisKey), as the build links it
{
  const key = basisKey(join(repo, 'client/public'));
  for (const f of BASIS_FILES) if (!have.has(`${key}/${f}`)) todo.push({ rel: f, key: `${key}/${f}`, type: f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript', make: () => readFileSync(join(repo, 'client/public/basis', f)) });
}
// the models' phone copies (scripts/phoneModels.mjs: made here from the model, under its fingerprint; not in the repository)
{
  const big = largestPictures(root);
  let n = 0;
  for (const [rel, px] of Object.entries(big)) {
    if (!hashes[rel]) continue; // (a model git doesn't track: local only)
    for (const cap of PHONE_CAPS.filter((c) => px > c)) {
      const key = `${hashes[rel]}/${phoneCopyName(rel, cap)}`;
      n++;
      if (!have.has(key)) todo.push({ rel: phoneCopyName(rel, cap), key, make: () => trimGlb(readFileSync(join(root, rel)), cap) });
    }
  }
  console.log(`the models' phone copies: ${n}`);
}
// the canon: every file under sutras/cbeta/, as cbeta-<version>/sutras/cbeta/… (a version is written once and not changed:
// a new import of CBETA's texts takes a new version, named in sutras/index.json)
const canon = JSON.parse(readFileSync(join(root, 'sutras/index.json'), 'utf8')).cbeta?.version, canonDir = join(root, 'sutras/cbeta');
if (canon && existsSync(join(canonDir, 'catalog.json'))) {
  const local = JSON.parse(readFileSync(join(canonDir, 'catalog.json'), 'utf8')).version;
  if (local !== canon) throw new Error(`sutras/cbeta is CBETA ${local}, sutras/index.json names ${canon}`);
  let n = 0;
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(md|json)$/.test(name)) {
        const rel = `sutras/cbeta/${p.slice(canonDir.length + 1).split('\\').join('/')}`, key = `cbeta-${canon}/${rel}`;
        n++;
        if (!have.has(key)) todo.push({ rel, key, type: name.endsWith('.json') ? 'application/json' : 'text/plain; charset=utf-8' }); // (plain text: the CDN compresses it)
      }
    }
  })(canonDir);
  console.log(`the canon (CBETA ${canon}): ${n} files`);
} else if (canon && !have.has(`cbeta-${canon}/sutras/cbeta/catalog.json`)) console.warn(`  the canon (CBETA ${canon}) is neither on this computer nor on the CDN: the sutra menu will show our own texts only`);
console.log(`${Object.keys(hashes).length} assets · ${todo.length} to upload (${have.size} objects already in ${bucket})`);
if (process.argv.includes('--dry')) { // (what would be sent, without sending it)
  console.log(`dry run: ${(todo.reduce((n, f) => n + (f.make ? f.make().length : statSync(join(root, f.rel)).size), 0) / 1e6).toFixed(0)} MB to send`);
  process.exit(0);
}

let done = 0, bytes = 0, retried = 0;
const total = todo.length;
async function worker() {
  for (let f; (f = todo.shift()); ) {
    const body = f.make ? f.make() : readFileSync(join(root, f.rel));
    for (let attempt = 1; ; attempt++) { // (the store has its moments: an "internal error" in twenty thousand files stopped the lot)
      try {
        await s3('PUT', f.key, { body, headers: { 'content-type': f.type ?? TYPES[extname(f.rel).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable' } });
        break;
      } catch (e) {
        if (attempt >= 6) throw e;
        retried++;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
      }
    }
    bytes += body.length;
    if (++done % (total > 2000 ? 1000 : 10) === 0 || !todo.length) console.log(`  ${done} uploaded (${(bytes / 1e6).toFixed(1)} MB)`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
console.log(`done: ${done} files, ${(bytes / 1e6).toFixed(1)} MB${retried ? ` (${retried} sent again after an error)` : ''}`);
