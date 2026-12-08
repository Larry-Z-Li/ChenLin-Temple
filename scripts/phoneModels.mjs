// Phone copies of the models: each model's KTX2 pictures without their sizes larger than a phone keeps (1024 pixels, or
// 512 on low: client/src/core/phoneMemory.ts). A phone dropped those sizes as each picture came in (trimCompressed), so
// it downloaded, unpacked and threw away three quarters of every statue's pictures: a statue is some 9.5 MB, its phone
// copy some 5.5 (2.5 to 3.4 on low). Nothing re-encoded: the very sizes the phone kept, in the file it fetches, so it
// looks exactly as it did.
// Made from the model itself, so its fingerprint names them too: on the CDN only, as <hash>/models/<name>.p1024.glb
// (scripts/upload-assets.mjs; not in the repository: a third of a gigabyte more of it), and made on the fly by the dev
// server (client/vite.config.ts). The game asks for one only where its model has pictures larger than the phone's size
// (the build's list, largestPictures below) and falls back to the model itself if it isn't there.
import { closeSync, openSync, readSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const PHONE_CAPS = [1024, 512];
/** 'cundi.glb', 1024 → 'cundi.p1024.glb' */
export const phoneCopyName = (file, cap) => file.replace(/\.glb$/, `.p${cap}.glb`);

/** A KTX2 picture without its sizes larger than `cap` on their longer side (null: it has none, or isn't a kind trimmed here). */
export function trimKtx2(d, cap) {
  const w = d.readUInt32LE(20), h = d.readUInt32LE(24), depth = d.readUInt32LE(28), layers = d.readUInt32LE(32), faces = d.readUInt32LE(36);
  const levels = d.readUInt32LE(40), scheme = d.readUInt32LE(44);
  // (flat pictures only, and not BasisLZ: its shared data runs per level; UASTC with zstd, or none, is what we make)
  if (depth > 1 || layers > 1 || faces !== 1 || (scheme !== 0 && scheme !== 2) || Number(d.readBigUInt64LE(72))) return null;
  let k = 0;
  while (k < levels - 1 && Math.max(w >> k, h >> k) > cap) k++;
  if (!k) return null;
  const dfdOff = d.readUInt32LE(48), dfdLen = d.readUInt32LE(52), kvdOff = d.readUInt32LE(56), kvdLen = d.readUInt32LE(60);
  const n = levels - k, at = (l) => 80 + l * 24;
  const lv = Array.from({ length: n }, (_, i) => ({ off: Number(d.readBigUInt64LE(at(k + i))), len: Number(d.readBigUInt64LE(at(k + i) + 8)), raw: d.readBigUInt64LE(at(k + i) + 16) }));
  const align = scheme === 0 ? 16 : 1, up = (x, a) => Math.ceil(x / a) * a;
  const newDfd = 80 + n * 24, newKvd = kvdLen ? up(newDfd + dfdLen, 4) : 0;
  let end = kvdLen ? newKvd + kvdLen : newDfd + dfdLen;
  const place = new Array(n);
  for (let i = n - 1; i >= 0; i--) (end = up(end, align)), (place[i] = end), (end += lv[i].len); // (the smallest first, as the format keeps them)
  const out = Buffer.alloc(end);
  d.copy(out, 0, 0, 80);
  out.writeUInt32LE(Math.max(1, w >> k), 20);
  out.writeUInt32LE(h ? Math.max(1, h >> k) : 0, 24);
  out.writeUInt32LE(n, 40);
  out.writeUInt32LE(newDfd, 48), out.writeUInt32LE(dfdLen, 52), out.writeUInt32LE(newKvd, 56), out.writeUInt32LE(kvdLen, 60);
  out.writeBigUInt64LE(0n, 64), out.writeBigUInt64LE(0n, 72);
  lv.forEach((l, i) => { out.writeBigUInt64LE(BigInt(place[i]), at(i)), out.writeBigUInt64LE(BigInt(l.len), at(i) + 8), out.writeBigUInt64LE(l.raw, at(i) + 16); });
  d.copy(out, newDfd, dfdOff, dfdOff + dfdLen);
  if (kvdLen) d.copy(out, newKvd, kvdOff, kvdOff + kvdLen);
  lv.forEach((l, i) => d.copy(out, place[i], l.off, l.off + l.len));
  return out;
}

/** A GLB's JSON and its binary chunk. */
function readGlb(glb) {
  if (glb.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
  const jsonLen = glb.readUInt32LE(12), json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  return { json, bin: binStart < glb.length ? glb.subarray(binStart, binStart + glb.readUInt32LE(20 + jsonLen)) : Buffer.alloc(0) };
}

/** A model with its KTX2 pictures trimmed to `cap` (null: none of them is larger). Everything else as it was. */
export function trimGlb(glb, cap) {
  const { json, bin } = readGlb(glb);
  const slice = (o, n) => bin.subarray(o ?? 0, (o ?? 0) + n), swap = new Map();
  for (const im of json.images ?? []) {
    if (im.mimeType !== 'image/ktx2' || im.bufferView === undefined) continue;
    const v = json.bufferViews[im.bufferView], t = trimKtx2(Buffer.from(slice(v.byteOffset, v.byteLength)), cap);
    if (t) swap.set(im.bufferView, t);
  }
  if (!swap.size) return null;
  // the binary chunk laid out again in its own order: every piece of it (the views in it, and meshopt's packed data,
  // whose views stand in a buffer of their own with nothing in it) copied over, the pictures' swapped, offsets made anew
  const parts = [];
  json.bufferViews.forEach((v, i) => {
    if ((v.buffer ?? 0) === 0) parts.push({ obj: v, from: v.byteOffset ?? 0, bytes: swap.get(i) ?? slice(v.byteOffset, v.byteLength) });
    const m = v.extensions?.EXT_meshopt_compression;
    if (m && (m.buffer ?? 0) === 0) parts.push({ obj: m, from: m.byteOffset ?? 0, bytes: slice(m.byteOffset, m.byteLength) });
  });
  parts.sort((a, b) => a.from - b.from);
  const chunks = [];
  let len = 0;
  for (const p of parts) {
    const pad = (4 - (len % 4)) % 4;
    if (pad) chunks.push(Buffer.alloc(pad)), (len += pad);
    p.obj.byteOffset = len;
    p.obj.byteLength = p.bytes.length;
    chunks.push(p.bytes);
    len += p.bytes.length;
  }
  if (len % 4) chunks.push(Buffer.alloc(4 - (len % 4))), (len += 4 - (len % 4));
  json.buffers[0].byteLength = len;
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0), head.writeUInt32LE(2, 4), head.writeUInt32LE(12 + 8 + js.length + 8 + len, 8);
  jh.writeUInt32LE(js.length, 0), jh.writeUInt32LE(0x4e4f534a, 4);
  bh.writeUInt32LE(len, 0), bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, jh, js, bh, ...chunks]);
}

/** Read `n` bytes at `at` from an open file. */
const bytesAt = (fd, at, n) => { const b = Buffer.alloc(n); readSync(fd, b, 0, n, at); return b; };
/**
 * Each model's largest KTX2 picture (its longer side, in pixels), for those over 512: 'models/cundi.glb' → 2048. Only
 * the files' heads read (the JSON and each picture's first bytes), so it's quick at every start of the build.
 */
export function largestPictures(assets) {
  const out = {}, dir = join(assets, 'models');
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.glb') || /\.raw\.glb$|\.p\d+\.glb$| /.test(f)) continue;
    const fd = openSync(join(dir, f), 'r');
    try {
      const h = bytesAt(fd, 0, 20);
      if (h.readUInt32LE(0) !== 0x46546c67) continue;
      const jsonLen = h.readUInt32LE(12), json = JSON.parse(bytesAt(fd, 20, jsonLen).toString('utf8')), binStart = 20 + jsonLen + 8;
      let big = 0;
      for (const im of json.images ?? []) {
        if (im.mimeType !== 'image/ktx2' || im.bufferView === undefined) continue;
        const k = bytesAt(fd, binStart + (json.bufferViews[im.bufferView].byteOffset ?? 0), 48);
        if (k.readUInt32LE(28) > 1 || k.readUInt32LE(32) > 1 || k.readUInt32LE(36) !== 1 || ![0, 2].includes(k.readUInt32LE(44))) continue; // (as trimKtx2 trims)
        big = Math.max(big, k.readUInt32LE(20), k.readUInt32LE(24));
      }
      if (big > Math.min(...PHONE_CAPS)) out[`models/${f}`] = big;
    } finally {
      closeSync(fd);
    }
  }
  return out;
}
