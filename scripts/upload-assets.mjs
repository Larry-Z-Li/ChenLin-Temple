// Upload the game's assets to Cloudflare R2 (served at https://assets.chenlin9.com), each under its content fingerprint
// (see assetHashes.mjs): <hash>/<folder>/<file>. Only what isn't there yet is sent, so it's quick after the first run.
// Run before pushing a change to any asset (the build links them by fingerprint; one not uploaded yet falls back to
// our own server until it is):
//   node scripts/upload-assets.mjs            (add --cors once to set the bucket's CORS: GET from any site)
// Credentials from the environment (in ~/.zshrc, never in the repo): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
// R2_SECRET_ACCESS_KEY; R2_BUCKET (default temple-assets). Uploads what git tracks, so local-only files stay local.
import { createHash, createHmac } from 'node:crypto';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetHashes, skipAsset } from './assetHashes.mjs';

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
  const xml = Buffer.from('<CORSConfiguration><CORSRule><AllowedOrigin>*</AllowedOrigin><AllowedMethod>GET</AllowedMethod><AllowedMethod>HEAD</AllowedMethod><AllowedHeader>*</AllowedHeader><MaxAgeSeconds>86400</MaxAgeSeconds></CORSRule></CORSConfiguration>');
  await s3('PUT', '', { query: { cors: '' }, body: xml, headers: { 'content-md5': createHash('md5').update(xml).digest('base64'), 'content-type': 'application/xml' } });
  console.log('CORS set: GET/HEAD from any site');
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
const todo = Object.entries(hashes).map(([rel, h]) => ({ rel, key: `${h}/${rel}` })).filter((f) => !have.has(f.key));
console.log(`${Object.keys(hashes).length} assets · ${todo.length} to upload (${have.size} objects already in ${bucket})`);

let done = 0, bytes = 0;
async function worker() {
  for (let f; (f = todo.shift()); ) {
    const body = readFileSync(join(root, f.rel));
    await s3('PUT', f.key, { body, headers: { 'content-type': TYPES[extname(f.rel).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable' } });
    bytes += body.length;
    if (++done % 10 === 0 || !todo.length) console.log(`  ${done} uploaded (${(bytes / 1e6).toFixed(1)} MB)`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
console.log(`done: ${done} files, ${(bytes / 1e6).toFixed(1)} MB`);
