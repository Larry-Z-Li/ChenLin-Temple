// Makes a heavy single-mesh .glb (e.g. from Meshy) light enough for the web, using only what's already installed:
// meshoptimizer (with three.js) to simplify the mesh, and macOS's `sips` to shrink the textures. Positions, normals and
// texture coordinates are stored as small integers (KHR_mesh_quantization, which three.js reads).
// A rigged (skinned) model keeps its skin: each vertex's bones and weights go through the simplification with it, its
// positions stay as floats (a skin ignores the node transform the quantisation leans on), its skeleton is kept, and its
// animations too unless NO_ANIMS=1.
//   node scripts/optimize-model.mjs in.glb out.glb [triangles=150000] [baseColourSize=2048] [otherTextureSize=1024]
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';

const [, , inPath, outPath, triArg = '150000', baseArg = '2048', otherArg = '1024'] = process.argv;
if (!inPath || !outPath) throw new Error('usage: node scripts/optimize-model.mjs in.glb out.glb [triangles] [baseColourSize] [otherTextureSize]');
const targetTris = +triArg;

// ---------- read the .glb ----------
const glb = readFileSync(inPath);
const jsonLen = glb.readUInt32LE(12), json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf8'));
const binStart = 20 + jsonLen + 8, bin = glb.subarray(binStart, binStart + glb.readUInt32LE(20 + jsonLen));
const view = (i) => { const v = json.bufferViews[i]; return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength); };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function readAccessor(i) {
  const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = SIZE[a.type], src = view(a.bufferView), off = a.byteOffset ?? 0;
  const T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[a.componentType];
  const stride = v.byteStride ?? n * T.BYTES_PER_ELEMENT, out = new (a.componentType === 5126 ? Float32Array : Uint32Array)(a.count * n);
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const get = { 5126: (o) => dv.getFloat32(o, true), 5125: (o) => dv.getUint32(o, true), 5123: (o) => dv.getUint16(o, true), 5121: (o) => dv.getUint8(o) }[a.componentType];
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = get(off + k * stride + c * T.BYTES_PER_ELEMENT);
  return out;
}

// ---------- simplify each primitive ----------
await MeshoptSimplifier.ready;
const outViews = [], outAccessors = [];
const chunks = [];
let length = 0;
const push = (buf, target) => { // a new bufferView, 4-byte aligned
  const pad = (4 - (length % 4)) % 4;
  if (pad) chunks.push(Buffer.alloc(pad)), (length += pad);
  outViews.push({ buffer: 0, byteOffset: length, byteLength: buf.byteLength, ...(target ? { target } : {}) });
  chunks.push(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength));
  length += buf.byteLength;
  return outViews.length - 1;
};
for (const mesh of json.meshes) for (const prim of mesh.primitives) {
  const pos = readAccessor(prim.attributes.POSITION), nor = prim.attributes.NORMAL !== undefined ? readAccessor(prim.attributes.NORMAL) : null;
  const uv = prim.attributes.TEXCOORD_0 !== undefined ? readAccessor(prim.attributes.TEXCOORD_0) : null;
  const skinned = prim.attributes.JOINTS_0 !== undefined && prim.attributes.WEIGHTS_0 !== undefined;
  const joints = skinned ? readAccessor(prim.attributes.JOINTS_0) : null, weights = skinned ? readAccessor(prim.attributes.WEIGHTS_0) : null;
  const wScale = skinned ? ({ 5121: 255, 5123: 65535 }[json.accessors[prim.attributes.WEIGHTS_0].componentType] ?? 1) : 1; // (normalised integers, or floats)
  const vcount = pos.length / 3, idx = prim.indices !== undefined ? Uint32Array.from(readAccessor(prim.indices)) : Uint32Array.from({ length: vcount }, (_, i) => i);
  const before = idx.length / 3;
  // A scan has a vertex per (position, texture seam): ~20% of the vertices are copies at the same spot, and the simplifier
  // treats every such seam as a border it may barely touch, so it stalls far short of the target (e.g. 77k of 25k).
  // So simplify the welded mesh (one vertex per position), then give each corner of what is left the copy (wedge) whose
  // texture coordinates fit its triangle's other corners.
  const welded = new Uint32Array(vcount), seen = new Map();
  for (let v = 0; v < vcount; v++) {
    const k = `${pos[v * 3]},${pos[v * 3 + 1]},${pos[v * 3 + 2]}`;
    let id = seen.get(k);
    if (id === undefined) seen.set(k, (id = seen.size));
    welded[v] = id;
  }
  const nw = seen.size, wpos = new Float32Array(nw * 3), start = new Uint32Array(nw + 1);
  for (let v = vcount - 1; v >= 0; v--) wpos.set(pos.subarray(v * 3, v * 3 + 3), welded[v] * 3), start[welded[v] + 1]++;
  for (let i = 0; i < nw; i++) start[i + 1] += start[i];
  const fill = start.slice(0, nw), wedges = new Uint32Array(vcount);
  for (let v = 0; v < vcount; v++) wedges[fill[welded[v]]++] = v;
  // KEEP_SEAMS=1: simplify the mesh as it is, texture seams and all (meshoptimizer keeps a seam's copies together), for a
  // model whose texture is laid out in many small patches (a bell's engraving): welding then lets a triangle span two
  // patches, and its texture smears. It stops further from the target, but the texture stays whole.
  const keepSeams = !!process.env.KEEP_SEAMS;
  const widx = keepSeams ? idx : idx.map((i) => welded[i]);
  const spos = keepSeams ? pos : wpos;
  // (the error allowed is relative to the model's size: let it grow step by step until the target is met)
  let simple = widx, err = 0;
  for (const maxErr of [0.01, 0.02, 0.04, 0.08, 0.16]) {
    [simple, err] = MeshoptSimplifier.simplify(widx, spos, 3, Math.min(widx.length, targetTris * 3), maxErr, ['LockBorder']);
    if (simple.length / 3 > targetTris * 1.5) [simple, err] = MeshoptSimplifier.simplify(widx, spos, 3, targetTris * 3, maxErr); // (the border held it back: let it move a little)
    if (simple.length / 3 <= targetTris * 1.15) break;
  }
  if (!keepSeams) {
    const out = new Uint32Array(simple.length), cand = [[], [], []], d2 = (a, b) => (uv[a * 2] - uv[b * 2]) ** 2 + (uv[a * 2 + 1] - uv[b * 2 + 1]) ** 2;
    for (let t = 0; t < simple.length; t += 3) {
      for (let c = 0; c < 3; c++) cand[c] = Array.from(wedges.subarray(start[simple[t + c]], start[simple[t + c] + 1])).slice(0, 8);
      let best = Infinity, pick = [cand[0][0], cand[1][0], cand[2][0]];
      if (uv && (cand[0].length > 1 || cand[1].length > 1 || cand[2].length > 1))
        for (const a of cand[0]) for (const b of cand[1]) for (const c of cand[2]) {
          const cost = d2(a, b) + d2(b, c) + d2(a, c);
          if (cost < best) (best = cost), (pick = [a, b, c]);
        }
      out.set(pick, t);
    }
    simple = out;
  }
  // keep only the vertices still used
  const remap = new Int32Array(vcount).fill(-1);
  let used = 0;
  for (const i of simple) if (remap[i] < 0) remap[i] = used++;
  const newIdx = new Uint32Array(simple.length);
  for (let k = 0; k < simple.length; k++) newIdx[k] = remap[simple[k]];
  // quantise: positions to int16 in their box (node scaled back up), normals to int8, uvs to uint16
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < vcount; v++) if (remap[v] >= 0) for (let c = 0; c < 3; c++) (lo[c] = Math.min(lo[c], pos[v * 3 + c])), (hi[c] = Math.max(hi[c], pos[v * 3 + c]));
  const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2, mid = lo.map((l, c) => (l + hi[c]) / 2);
  const qp = new Int16Array(used * 4), qn = nor ? new Int8Array(used * 4) : null, fp = skinned ? new Float32Array(used * 3) : null;
  const qj = skinned ? new Uint8Array(used * 4) : null, qw = skinned ? new Uint8Array(used * 4) : null;
  let uvLo = [0, 0], uvHi = [1, 1];
  if (uv) { uvLo = [Infinity, Infinity]; uvHi = [-Infinity, -Infinity]; for (let v = 0; v < vcount; v++) if (remap[v] >= 0) for (let c = 0; c < 2; c++) (uvLo[c] = Math.min(uvLo[c], uv[v * 2 + c])), (uvHi[c] = Math.max(uvHi[c], uv[v * 2 + c])); }
  const fitsUv = uvLo[0] >= 0 && uvLo[1] >= 0 && uvHi[0] <= 1 && uvHi[1] <= 1, qt = uv ? (fitsUv ? new Uint16Array(used * 2) : new Float32Array(used * 2)) : null;
  for (let v = 0; v < vcount; v++) {
    const o = remap[v];
    if (o < 0) continue;
    for (let c = 0; c < 3; c++) qp[o * 4 + c] = Math.round(((pos[v * 3 + c] - mid[c]) / ext) * 32767);
    if (fp) fp.set(pos.subarray(v * 3, v * 3 + 3), o * 3);
    if (skinned) { // (weights as bytes summing to exactly 255)
      let sum = 0, big = 0;
      for (let c = 0; c < 4; c++) sum += weights[v * 4 + c] / wScale;
      let left = 255;
      for (let c = 0; c < 4; c++) {
        qj[o * 4 + c] = joints[v * 4 + c];
        qw[o * 4 + c] = Math.round(((weights[v * 4 + c] / wScale) / (sum || 1)) * 255);
        left -= qw[o * 4 + c];
        if (qw[o * 4 + c] > qw[o * 4 + big]) big = c;
      }
      qw[o * 4 + big] += left;
    }
    if (qn) for (let c = 0; c < 3; c++) qn[o * 4 + c] = Math.round(Math.max(-1, Math.min(1, nor[v * 3 + c])) * 127);
    if (qt) for (let c = 0; c < 2; c++) qt[o * 2 + c] = fitsUv ? Math.round(uv[v * 2 + c] * 65535) : uv[v * 2 + c];
  }
  const acc = (bufferView, componentType, count, type, extra = {}) => (outAccessors.push({ bufferView, componentType, count, type, ...extra }), outAccessors.length - 1);
  const qlo = [0, 1, 2].map((c) => Math.floor(((lo[c] - mid[c]) / ext) * 32767)), qhi = [0, 1, 2].map((c) => Math.ceil(((hi[c] - mid[c]) / ext) * 32767));
  if (fp) prim.attributes = { POSITION: acc(push(fp, 34962), 5126, used, 'VEC3', { min: lo, max: hi }) };
  else {
    prim.attributes = { POSITION: acc(push(qp, 34962), 5122, used, 'VEC3', { min: qlo, max: qhi }) };
    outViews[outViews.length - 1].byteStride = 8;
  }
  if (qn) { prim.attributes.NORMAL = acc(push(qn, 34962), 5120, used, 'VEC3', { normalized: true }); outViews[outViews.length - 1].byteStride = 4; }
  if (qt) prim.attributes.TEXCOORD_0 = acc(push(qt, 34962), fitsUv ? 5123 : 5126, used, 'VEC2', fitsUv ? { normalized: true } : {});
  if (skinned) {
    if (joints.some((j) => j > 255)) throw new Error('more than 256 bones');
    prim.attributes.JOINTS_0 = acc(push(qj, 34962), 5121, used, 'VEC4');
    prim.attributes.WEIGHTS_0 = acc(push(qw, 34962), 5121, used, 'VEC4', { normalized: true });
  }
  prim.indices = acc(push(used < 65536 ? Uint16Array.from(newIdx) : newIdx, 34963), used < 65536 ? 5123 : 5125, newIdx.length, 'SCALAR');
  // undo the quantisation on the node(s) holding this mesh
  const mi = json.meshes.indexOf(mesh);
  if (!fp) for (const node of [...json.nodes]) if (node.mesh === mi) { // (on a child of its own, under whatever transform the node has)
    delete node.mesh;
    json.nodes.push({ name: (node.name ?? 'mesh') + '-q', mesh: mi, translation: mid, scale: [ext / 32767, ext / 32767, ext / 32767] });
    (node.children ??= []).push(json.nodes.length - 1);
  }
  console.log(`  triangles ${before} → ${newIdx.length / 3} (error ${err.toFixed(4)}), vertices ${vcount} → ${used}`);
}

// ---------- the skeleton (and animations), copied over as they are ----------
const keep = (i) => { const a = json.accessors[i], data = readAccessor(i), out = { ...a, bufferView: push(a.componentType === 5126 ? data : Float32Array.from(data)), byteOffset: undefined, componentType: 5126 }; delete out.byteOffset; delete out.normalized; outAccessors.push(out); return outAccessors.length - 1; };
for (const sk of json.skins ?? []) if (sk.inverseBindMatrices !== undefined) sk.inverseBindMatrices = keep(sk.inverseBindMatrices);
if (process.env.NO_ANIMS) delete json.animations;
for (const an of json.animations ?? []) for (const sm of an.samplers) (sm.input = keep(sm.input)), (sm.output = keep(sm.output));

// ---------- shrink the textures ----------
const tmp = mkdtempSync(join(tmpdir(), 'optmodel-'));
const baseImages = new Set(json.materials.map((m) => m.pbrMetallicRoughness?.baseColorTexture?.index).filter((i) => i !== undefined).map((t) => json.textures[t].source));
for (const [i, img] of (json.images ?? []).entries()) {
  // (a PNG becomes a JPEG unless a material needs its transparency: PNGs of painted textures barely compress)
  const opaque = json.materials.every((m) => !m.alphaMode || m.alphaMode === 'OPAQUE');
  const ext = img.mimeType === 'image/png' && !opaque ? 'png' : 'jpg', src = join(tmp, `in${i}.${img.mimeType === 'image/png' ? 'png' : 'jpg'}`), dst = join(tmp, `out${i}.jpg`);
  if (ext === 'jpg') img.mimeType = 'image/jpeg';
  writeFileSync(src, view(img.bufferView));
  // (never made bigger: a picture already under its size keeps its own, as a model of many pieces has, each its own size)
  const own = Math.max(...[...execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', src]).toString().matchAll(/pixel(?:Width|Height): (\d+)/g)].map((m) => +m[1]));
  const size = Math.min(baseImages.has(i) ? +baseArg : +otherArg, own || Infinity);
  execFileSync('sips', ['-Z', String(size), '-s', 'format', ext === 'png' ? 'png' : 'jpeg', ...(ext === 'png' ? [] : ['-s', 'formatOptions', '82']), src, '--out', ext === 'png' ? dst.replace('.jpg', '.png') : dst], { stdio: 'ignore' });
  const data = readFileSync(ext === 'png' ? dst.replace('.jpg', '.png') : dst);
  img.bufferView = push(new Uint8Array(data));
  console.log(`  image ${i}: ${(data.byteLength / 1024).toFixed(0)} KB at ${size}px`);
}
rmSync(tmp, { recursive: true });

// ---------- write it back out ----------
json.bufferViews = outViews;
json.accessors = outAccessors;
json.buffers = [{ byteLength: length }];
json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), 'KHR_mesh_quantization'])];
json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), 'KHR_mesh_quantization'])];
const jsonBuf = Buffer.from(JSON.stringify(json)), jpad = (4 - (jsonBuf.length % 4)) % 4, bpad = (4 - (length % 4)) % 4;
const header = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
const total = 12 + 8 + jsonBuf.length + jpad + 8 + length + bpad;
header.writeUInt32LE(0x46546c67, 0), header.writeUInt32LE(2, 4), header.writeUInt32LE(total, 8);
jh.writeUInt32LE(jsonBuf.length + jpad, 0), jh.writeUInt32LE(0x4e4f534a, 4);
bh.writeUInt32LE(length + bpad, 0), bh.writeUInt32LE(0x004e4942, 4);
writeFileSync(outPath, Buffer.concat([header, jh, jsonBuf, Buffer.alloc(jpad, 0x20), bh, ...chunks, Buffer.alloc(bpad)]));
console.log(`wrote ${outPath}: ${(total / 1024 / 1024).toFixed(1)} MB (was ${(glb.length / 1024 / 1024).toFixed(1)} MB)`);
