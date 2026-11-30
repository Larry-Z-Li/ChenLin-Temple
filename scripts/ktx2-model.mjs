// A model's textures as KTX2 (UASTC, the near-lossless kind, with zstd and full mipmaps): kept compressed on the GPU
// (ASTC on phones, BC7 on computers), about a quarter the memory of the JPEGs/PNGs, which a browser must unpack to raw
// pixels. Colour (base colour, emissive) marked sRGB, the rest (normals, metal/roughness, occlusion) linear. And the
// geometry packed with meshopt (EXT_meshopt_compression: lossless, unpacked exactly as it was on loading; about a third
// the bytes), so the file's download stays near what it was. Needs KTX-Software's toktx (KTX=path to its folder:
// bin/toktx, lib/libktx).
//   KTX=~/.local/share/ktx-software-4.4.2 [RDO=0.5] node scripts/ktx2-model.mjs in.glb out.glb
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { MeshoptEncoder } from 'meshoptimizer';

const [, , inPath, outPath] = process.argv;
if (!inPath || !outPath) throw new Error('usage: node scripts/ktx2-model.mjs in.glb out.glb');
// RDO=<lambda>: rearrange each texture's blocks so zstd packs them far smaller, at a small, bounded loss (0.5 is gentle,
// 1 the usual). Data textures (normals etc.) get RDO_DATA times that lambda (default 0.5: lighting shows their errors more).
const RDO = Number(process.env.RDO ?? 0), RDO_DATA = Number(process.env.RDO_DATA ?? 0.5);
const KTX = (process.env.KTX ?? join(homedir(), '.local/share/ktx-software-4.4.2')).replace(/^~/, homedir());

const glb = readFileSync(inPath);
const jsonLen = glb.readUInt32LE(12), json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf8'));
const binStart = 20 + jsonLen + 8, bin = glb.subarray(binStart, binStart + glb.readUInt32LE(20 + jsonLen));
const viewBytes = (i) => { const v = json.bufferViews[i]; return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength); };
if ((json.extensionsUsed ?? []).includes('KHR_texture_basisu')) throw new Error(`${inPath}: already KTX2`);

// which images are colour (sRGB): those a material uses as base colour or emissive
const srgb = new Set();
for (const m of json.materials ?? []) for (const t of [m.pbrMetallicRoughness?.baseColorTexture, m.emissiveTexture]) if (t) srgb.add(json.textures[t.index].source);

const tmp = mkdtempSync(join(tmpdir(), 'ktx2model-')), replaced = new Map(); // image index -> its KTX2 bytes
for (const [i, img] of (json.images ?? []).entries()) {
  if (img.bufferView === undefined) continue;
  const ext = img.mimeType === 'image/png' ? 'png' : 'jpg', src = join(tmp, `in${i}.${ext}`), dst = join(tmp, `out${i}.ktx2`);
  writeFileSync(src, viewBytes(img.bufferView));
  const rdo = RDO ? ['--uastc_rdo_l', String(srgb.has(i) ? RDO : RDO * RDO_DATA), '--uastc_rdo_d', '32768'] : [];
  execFileSync(join(KTX, 'bin/toktx'), ['--t2', '--encode', 'uastc', '--uastc_quality', '2', ...rdo, '--zcmp', '19', '--genmipmap', '--assign_oetf', srgb.has(i) ? 'srgb' : 'linear', dst, src], { env: { ...process.env, DYLD_LIBRARY_PATH: join(KTX, 'lib') }, stdio: ['ignore', 'ignore', 'inherit'] });
  replaced.set(i, readFileSync(dst));
  console.log(`  image ${i} (${srgb.has(i) ? 'colour' : 'data'}): ${(viewBytes(img.bufferView).length / 1024).toFixed(0)} KB ${ext} → ${(replaced.get(i).length / 1024).toFixed(0)} KB ktx2`);
}
rmSync(tmp, { recursive: true });

// a new buffer: every view copied over (4-byte aligned), the images' swapped for their KTX2
const chunks = [], imageView = new Map();
let length = 0;
for (const [i, img] of (json.images ?? []).entries()) if (img.bufferView !== undefined) imageView.set(img.bufferView, i);
json.bufferViews = json.bufferViews.map((v, vi) => {
  const bytes = imageView.has(vi) && replaced.has(imageView.get(vi)) ? replaced.get(imageView.get(vi)) : viewBytes(vi);
  const pad = (4 - (length % 4)) % 4;
  if (pad) chunks.push(Buffer.alloc(pad)), (length += pad);
  const out = { ...v, byteOffset: length, byteLength: bytes.length };
  chunks.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  length += bytes.length;
  return out;
});
// ---- the geometry, meshopt-packed: each vertex attribute's view (its element a multiple of 4 bytes) and each triangle
// list's indices; the packed bytes go in this buffer, the view itself points at a 'fallback' buffer of its unpacked size
// that has no data (the loader fills it from the packed)
await MeshoptEncoder.ready;
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const packAs = new Map(); // view index -> { size, mode }
for (const m of json.meshes ?? []) for (const pr of m.primitives) {
  for (const ai of Object.values(pr.attributes)) {
    const a = json.accessors[ai], v = json.bufferViews[a.bufferView], size = v.byteStride ?? SIZE[a.type] * BYTES[a.componentType];
    if (size % 4 === 0 && size <= 256 && !packAs.has(a.bufferView)) packAs.set(a.bufferView, { size, mode: 'ATTRIBUTES' });
  }
  if (pr.indices !== undefined && (pr.mode ?? 4) === 4) {
    const a = json.accessors[pr.indices];
    if (a.count % 3 === 0) packAs.set(a.bufferView, { size: BYTES[a.componentType], mode: 'TRIANGLES' });
  }
}
let fallback = 0, packedBytes = 0, rawBytes = 0;
const viewsBefore = json.bufferViews;
json.bufferViews = viewsBefore.map((v, vi) => {
  const how = packAs.get(vi);
  if (!how) return v;
  const raw = Buffer.concat(chunks).subarray(v.byteOffset, v.byteOffset + v.byteLength), count = v.byteLength / how.size;
  const packed = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength), count, how.size, how.mode);
  const pad = (4 - (length % 4)) % 4;
  if (pad) chunks.push(Buffer.alloc(pad)), (length += pad);
  const ext = { buffer: 0, byteOffset: length, byteLength: packed.length, byteStride: how.size, count, mode: how.mode };
  chunks.push(Buffer.from(packed.buffer, packed.byteOffset, packed.byteLength));
  length += packed.length, (packedBytes += packed.length), (rawBytes += v.byteLength);
  const out = { buffer: 1, byteOffset: fallback, byteLength: v.byteLength, ...(v.byteStride ? { byteStride: v.byteStride } : {}), ...(v.target ? { target: v.target } : {}), extensions: { EXT_meshopt_compression: ext } };
  fallback += Math.ceil(v.byteLength / 4) * 4;
  return out;
});
// (the unpacked views' old bytes are no longer needed: write only what's still referenced, below)
console.log(`  geometry: ${(rawBytes / 1024).toFixed(0)} KB → ${(packedBytes / 1024).toFixed(0)} KB meshopt`);
{ // keep only the bytes buffer 0 still points at (the images, the packed geometry, anything left raw)
  const all = Buffer.concat(chunks), kept = [];
  let at = 0;
  const moveTo = (off, len) => { const pad = (4 - (at % 4)) % 4; if (pad) kept.push(Buffer.alloc(pad)), (at += pad); kept.push(all.subarray(off, off + len)); const o = at; at += len; return o; };
  for (const v of json.bufferViews) {
    if (v.buffer === 0 || v.buffer === undefined) v.byteOffset = moveTo(v.byteOffset, v.byteLength);
    const e = v.extensions?.EXT_meshopt_compression;
    if (e) e.byteOffset = moveTo(e.byteOffset, e.byteLength);
  }
  chunks.length = 0, chunks.push(...kept), (length = at);
}
for (const i of replaced.keys()) json.images[i].mimeType = 'image/ktx2';
for (const t of json.textures ?? []) if (replaced.has(t.source)) (t.extensions ??= {}).KHR_texture_basisu = { source: t.source }, delete t.source;
json.buffers = [{ byteLength: length }, ...(fallback ? [{ byteLength: fallback, extensions: { EXT_meshopt_compression: { fallback: true } } }] : [])];
const exts = ['KHR_texture_basisu', ...(fallback ? ['EXT_meshopt_compression'] : [])];
json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), ...exts])];
json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), ...exts])];

const jsonBuf = Buffer.from(JSON.stringify(json)), jpad = (4 - (jsonBuf.length % 4)) % 4, bpad = (4 - (length % 4)) % 4;
const header = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8), total = 12 + 8 + jsonBuf.length + jpad + 8 + length + bpad;
header.writeUInt32LE(0x46546c67, 0), header.writeUInt32LE(2, 4), header.writeUInt32LE(total, 8);
jh.writeUInt32LE(jsonBuf.length + jpad, 0), jh.writeUInt32LE(0x4e4f534a, 4);
bh.writeUInt32LE(length + bpad, 0), bh.writeUInt32LE(0x004e4942, 4);
writeFileSync(outPath, Buffer.concat([header, jh, jsonBuf, Buffer.alloc(jpad, 0x20), bh, ...chunks, Buffer.alloc(bpad)]));
console.log(`wrote ${outPath}: ${(total / 1024 / 1024).toFixed(1)} MB (was ${(glb.length / 1024 / 1024).toFixed(1)} MB)`);
