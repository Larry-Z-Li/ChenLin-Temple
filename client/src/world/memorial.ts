import * as THREE from 'three';
import { HALLS, PLATFORM_H } from '../config/layout';
import type { WorldContext } from '../core/context';
import { chipKeepsCanvas } from '../core/phoneMemory';
import { canvasTexture } from '../core/textures';
import { firstTexture } from '../core/loadQueue';
import { assetUrl } from '../content/manifest';

/**
 * 梁杰财's memorial in 西密苑 (Amitābha's hall), asked for on 10 Dec 2026 (the look is dev/casketMocks.ts's A):
 * - a red-lacquered casket, higher at the head, under a yellow dharani cover (南無阿彌陀佛 round its border, 唵嘛呢叭咪吽
 *   round the lotus on its lid), lying up the centre aisle on a white-clothed bier on the runner, its head to the north
 *   (to the altar and Amitābha: 頭北), its middle at world (-76.9, 11.1) (asked at x −76.7: the aisle's centre line);
 * - chrysanthemums banked at its head and at its foot;
 * - a pair of 花籃 by the head, white and yellow chrysanthemums on bamboo tripods, their ribbons 往生淨土 and 蓮品高昇;
 * - his name on a white silk banner on a red stand behind the head, facing the door.
 * - his portrait (遺像), black-framed under a black silk bow, on an easel at the foot, facing the door (assets/portraits).
 * All of it in the aisle, clear of the seat carpets (asked): the aisle's half 1.6 m, the carpets from 1.5 (hall.ts
 * buildCushions, hallFurnishings.ts furnishHall), so nothing here reaches past 1.45 from the centre line. Built inside the
 * hall's walls, so it goes on the hall's own layer (core/interiorCull.ts): drawn only from in or before the doorway.
 * The flowers are three instanced draws (some 330 chrysanthemums, about 50k triangles), without shadows.
 */
const NAME = '梁杰财';
const SERIF = '"Noto Serif TC", "Songti TC", "Songti SC", "PingFang TC", serif';
const PPM = 360; // texture pixels per metre on the casket and its cover
const V3 = THREE.Vector3;
type V3 = THREE.Vector3;
const Q = THREE.Quaternion;
type Q = THREE.Quaternion;
const Y_AXIS = new V3(0, 1, 0);
const GA = Math.PI * (3 - Math.sqrt(5));

function rngOf(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = rngOf(20261210);
const col = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
const hex = (h: number) => new THREE.Color(h);
const std = (color: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });

/** A canvas texture lettered in the web serif: drawn now, and again once the font has its glyphs (as buildings/signs.ts). */
function lettered(w: number, h: number, text: string, size: number, draw: (g: CanvasRenderingContext2D) => void) {
  const tex = canvasTexture(w, h, draw), font = `700 ${size}px ${SERIF}`;
  let pending = false;
  if (typeof document !== 'undefined' && document.fonts && !document.fonts.check(font, text)) {
    pending = true;
    document.fonts.load(font, text).then(() => {
      const c = tex.image as HTMLCanvasElement, g = c.getContext('2d');
      if (g) {
        g.setTransform(c.width / w, 0, 0, c.height / h, 0, 0);
        g.clearRect(0, 0, w, h);
        draw(g);
        tex.needsUpdate = true;
      }
      pending = false;
    }, () => void (pending = false));
  }
  return chipKeepsCanvas(tex, () => !pending);
}

// ---------------------------------------------------------------- the flowers (unit size, axis +y)
interface Vx { p: V3; c: THREE.Color }
type Row = Vx[];
class GB {
  pos: number[] = [];
  colr: number[] = [];
  tri(a: Vx, b: Vx, c: Vx) {
    for (const v of [a, b, c]) { this.pos.push(v.p.x, v.p.y, v.p.z); this.colr.push(v.c.r, v.c.g, v.c.b); }
  }
  join(a: Row, b: Row) {
    if (a.length === b.length) {
      for (let i = 0; i < a.length - 1; i++) { this.tri(a[i], a[i + 1], b[i]); this.tri(a[i + 1], b[i + 1], b[i]); }
    } else if (b.length === 1) {
      for (let i = 0; i < a.length - 1; i++) this.tri(a[i], a[i + 1], b[0]);
    }
  }
  build(lift = 0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colr, 3));
    g.computeVertexNormals();
    g.translate(0, lift, 0);
    return g;
  }
}
interface PetalOpt { a: number; r: number; y: number; L: number; W: number; p: number; c: number; cup: number; rows: number; cols: 2 | 3; prof: (s: number) => number; c0: THREE.Color; c1: THREE.Color }
/** One petal: a strip leaving the axis at angle a, pitched p from upright (p + c at its tip), cupped in, to a point. */
function petal(gb: GB, o: PetalOpt) {
  const u = new V3(Math.cos(o.a), 0, Math.sin(o.a)), t = new V3(-Math.sin(o.a), 0, Math.cos(o.a));
  const rows: Row[] = [];
  const c = new V3(u.x * o.r, o.y, u.z * o.r);
  for (let i = 0; i <= o.rows; i++) {
    const s = i / o.rows;
    if (i > 0) {
      const pm = o.p + o.c * (s - 0.5 / o.rows);
      c.add(new V3(u.x * Math.sin(pm), Math.cos(pm), u.z * Math.sin(pm)).multiplyScalar(o.L / o.rows));
    }
    const pit = o.p + o.c * s, nOut = new V3(u.x * Math.cos(pit), -Math.sin(pit), u.z * Math.cos(pit));
    const cc = o.c0.clone().lerp(o.c1, s);
    if (i === o.rows) { rows.push([{ p: c.clone(), c: cc }]); continue; }
    const hw = (o.W * o.prof(s)) / 2, row: Row = [];
    for (let j = 0; j < o.cols; j++) {
      const f = o.cols === 2 ? (j ? 1 : -1) : j - 1;
      row.push({ p: c.clone().addScaledVector(t, f * hw).addScaledVector(nOut, -o.cup * f * f * hw), c: cc });
    }
    rows.push(row);
  }
  for (let i = 0; i < rows.length - 1; i++) gb.join(rows[i], rows[i + 1]);
}
/** A thin strip through points (a lily's stamens). */
function strip(gb: GB, pts: V3[], side: V3, w: number, c: THREE.Color) {
  const rows: Row[] = pts.map((p) => [{ p: p.clone().addScaledVector(side, -w), c }, { p: p.clone().addScaledVector(side, w), c }]);
  for (let i = 0; i < rows.length - 1; i++) gb.join(rows[i], rows[i + 1]);
}
/** A chrysanthemum: four rings of narrow petals, the inner ones curled over the middle, the outer drooping (~150 triangles). */
function chrysGeo() {
  const gb = new GB();
  const rings: [number, number, number, number, number, number, number][] = [[7, 0.06, 0.3, 0.42, 0.24, 0.3, -1.0], [10, 0.14, 0.23, 0.52, 0.27, 0.95, -0.45], [14, 0.24, 0.15, 0.6, 0.28, 1.5, 0.1], [18, 0.34, 0.08, 0.62, 0.3, 1.95, 0.35]];
  let k = 0;
  rings.forEach(([n, r0, y0, L, W, p, c], ri) => {
    const base = 0.78 - ri * 0.1;
    for (let i = 0; i < n; i++) {
      petal(gb, { a: (i / n) * Math.PI * 2 + ri * 0.55, r: r0 + k++ * 0.0005, y: y0, L, W, p, c, cup: 0, rows: 2, cols: 2, prof: (s) => 0.6 + 0.4 * Math.sin(Math.PI * Math.min(1, s * 1.1)), c0: col(base * 0.75, base * 0.85, base * 0.5), c1: col(1, 1, 1) });
    }
  });
  const hub = col(0.78, 0.8, 0.35), centre: Vx = { p: new V3(0, 0.34, 0), c: hub };
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI * 2, a1 = ((i + 1) / 6) * Math.PI * 2;
    gb.tri(centre, { p: new V3(Math.cos(a0) * 0.13, 0.3, Math.sin(a0) * 0.13), c: hub }, { p: new V3(Math.cos(a1) * 0.13, 0.3, Math.sin(a1) * 0.13), c: hub });
  }
  return gb.build(0.2);
}
/** A trumpet lily: six keeled tepals flaring and curling back, six stamens with rust anthers. */
function lilyGeo() {
  const gb = new GB();
  for (let k = 0; k < 6; k++) {
    const outer = k % 2 === 0;
    petal(gb, { a: (k / 6) * Math.PI * 2, r: 0.02, y: 0.04, L: outer ? 0.98 : 0.9, W: outer ? 0.5 : 0.56, p: outer ? 0.14 : 0.08, c: outer ? 1.75 : 1.5, cup: 0.3, rows: 4, cols: 3, prof: (s) => 0.22 + 0.78 * Math.sin(Math.PI * Math.pow(s, 0.8)), c0: col(0.6, 0.72, 0.32), c1: col(1, 1, 1) });
  }
  const filC = col(0.85, 0.88, 0.62), rust = col(0.55, 0.2, 0.07);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.3, u = new V3(Math.cos(a), 0, Math.sin(a)), t = new V3(-u.z, 0, u.x);
    const pts = [new V3(0, 0.05, 0), new V3(u.x * 0.06, 0.4, u.z * 0.06), new V3(u.x * 0.15, 0.78, u.z * 0.15)];
    strip(gb, pts, t, 0.01, filC);
    const tip = pts[2], d = tip.clone().sub(pts[1]).normalize();
    strip(gb, [tip.clone().addScaledVector(d, -0.07), tip.clone().addScaledVector(d, 0.07)], t, 0.022, rust);
  }
  return gb.build(0);
}
/** An arched leaf, along +y, curling over toward +z. */
function leafGeo() {
  const gb = new GB(), rows: Row[] = [], N = 6;
  for (let i = 0; i <= N; i++) {
    const s = i / N, shade = 0.5 + 0.5 * s, cc = col(0.6 * shade, 0.75 * shade, 0.5 * shade), cy = s, cz = 0.35 * s * s;
    if (i === N) { rows.push([{ p: new V3(0, cy, cz), c: cc }]); continue; }
    const hw = 0.19 * Math.sin(Math.PI * Math.pow(Math.max(s, 0.001), 0.7));
    rows.push([-1, 0, 1].map((f) => ({ p: new V3(f * hw, cy, cz - 0.05 * f * f * hw * 4 + (f === 0 ? 0.015 : 0)), c: cc })));
  }
  for (let i = 0; i < rows.length - 1; i++) gb.join(rows[i], rows[i + 1]);
  return gb.build(0);
}

type Kind = 'chrys' | 'lily' | 'leaf';
const CW = hex(0xfdfdf8), CCREAM = hex(0xf4ebd0), CYEL = hex(0xf2c82a), CLEAF = hex(0x3f7d3c), CLEAF2 = hex(0x2f6a35), CLILY = hex(0xfffff6);
interface Pt { p: V3; n: V3; fx: number; fy: number }
interface Tf { pos: V3; q: Q }
const tf = (x: number, y: number, z: number, q = new Q()): Tf => ({ pos: new V3(x, y, z), q });
/** Evenly spread points over the top half of an ellipsoid (golden angle, equal area); fx, fy: where in the plan. */
function hemi(n: number, rx: number, ry: number, rz: number, T: Tf): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const y = (i + 0.5) / n, rho = Math.sqrt(1 - y * y), ph = i * GA, ux = rho * Math.cos(ph), uz = rho * Math.sin(ph);
    out.push({ p: new V3(ux * rx, y * ry, uz * rz).applyQuaternion(T.q).add(T.pos), n: new V3(ux / rx, y / ry, uz / rz).normalize().applyQuaternion(T.q), fx: ux, fy: uz });
  }
  return out;
}
/** Sunflower points on a domed disc in the local xy plane, facing +z. */
function disc(n: number, rx: number, ry: number, T: Tf, dome = 0): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n), a = i * GA, fx = r * Math.cos(a), fy = r * Math.sin(a);
    out.push({ p: new V3(fx * rx, fy * ry, dome * (1 - r * r)).applyQuaternion(T.q).add(T.pos), n: new V3((2 * dome * fx) / rx, (2 * dome * fy) / ry, 1).normalize().applyQuaternion(T.q), fx, fy });
  }
  return out;
}

// ---------------------------------------------------------------- lofted bodies
type P2 = [number, number];
interface Curve { pts: P2[]; mat: number }
interface Stn { z: number; sx: number; sy: number }
function lens(curves: Curve[]) {
  const cum: number[][] = [], start: number[] = [];
  let tot = 0;
  for (const c of curves) {
    let l = 0;
    const cu = [0];
    for (let i = 1; i < c.pts.length; i++) { l += Math.hypot(c.pts[i][0] - c.pts[i - 1][0], c.pts[i][1] - c.pts[i - 1][1]); cu.push(l); }
    cum.push(cu);
    start.push(tot);
    tot += l;
  }
  return { cum, start, total: tot, len: curves.map((_, i) => cum[i][cum[i].length - 1]) };
}
/** Cross-section curves lofted along z: smooth within a curve, sharp between; u along the length, v round the section. */
function loft(curves: Curve[], st: Stn[]) {
  const { cum, start, total } = lens(curves), pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const g = new THREE.BufferGeometry(), z0 = st[0].z, zN = st[st.length - 1].z;
  curves.forEach((c, ci) => {
    const base = pos.length / 3, n = c.pts.length, istart = idx.length;
    for (const s of st) for (let i = 0; i < n; i++) {
      pos.push(c.pts[i][0] * s.sx, c.pts[i][1] * s.sy, s.z);
      uv.push((s.z - z0) / (zN - z0), (start[ci] + cum[ci][i]) / total);
    }
    for (let k = 0; k < st.length - 1; k++) for (let i = 0; i < n - 1; i++) {
      const a = base + k * n + i, b = a + 1, cc = a + n, d = cc + 1;
      idx.push(a, b, cc, b, d, cc);
    }
    g.addGroup(istart, idx.length - istart, c.mat);
  });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** A flat end of the section (planar uv: x −0.4..0.4, y 0..0.75), facing `dir` along z. */
function cap(curves: Curve[], s: Stn, dir: 1 | -1) {
  const contour: THREE.Vector2[] = [];
  for (const c of curves) for (let i = 0; i < c.pts.length - 1; i++) {
    const p = new THREE.Vector2(c.pts[i][0] * s.sx, c.pts[i][1] * s.sy), last = contour[contour.length - 1];
    if (!last || last.distanceTo(p) > 1e-5) contour.push(p);
  }
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  for (const p of contour) { pos.push(p.x, p.y, s.z); uv.push((p.x + 0.4) / 0.8, p.y / 0.75); nor.push(0, 0, dir); }
  for (const [a, b, c] of tris) {
    const cr = (contour[b].x - contour[a].x) * (contour[c].y - contour[a].y) - (contour[b].y - contour[a].y) * (contour[c].x - contour[a].x);
    if (cr * dir > 0) idx.push(a, b, c);
    else idx.push(a, c, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}
const arc = (cx: number, cy: number, a: number, b: number, t0: number, t1: number, n: number): P2[] =>
  Array.from({ length: n + 1 }, (_, i) => { const t = t0 + ((t1 - t0) * i) / n; return [cx + a * Math.cos(t), cy + b * Math.sin(t)] as P2; });
/** Drawing in metres on a texture's canvas: u to the right, v up. */
class Pen {
  constructor(public g: CanvasRenderingContext2D, public tot: number) {}
  x(u: number) { return u * PPM; }
  y(v: number) { return (this.tot - v) * PPM; }
  rect(u0: number, v0: number, u1: number, v1: number) { this.g.fillRect(this.x(u0), this.y(v1), (u1 - u0) * PPM, (v1 - v0) * PPM); }
  text(s: string, u: number, v: number, size: number, rot = 0) {
    const g = this.g;
    g.save(); g.translate(this.x(u), this.y(v)); g.rotate(rot); g.font = `700 ${size * PPM}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, 0, 0); g.restore();
  }
}
/** A gold cloud scroll (祥雲) in canvas px, centred, unit size s. */
function cloud(g: CanvasRenderingContext2D, x: number, y: number, s: number, flip: boolean) {
  g.save(); g.translate(x, y); g.scale(s, flip ? -s : s);
  g.strokeStyle = '#d8a93e'; g.lineWidth = 0.035; g.lineCap = 'round';
  const spiral = (cx: number, cy: number, r: number) => {
    g.beginPath();
    for (let t = 0; t < Math.PI * 4; t += 0.15) { const rr = r * (1 - (t / (Math.PI * 4)) * 0.82), px = cx + Math.cos(t) * rr, py = cy + Math.sin(t) * rr; if (t === 0) g.moveTo(px, py); else g.lineTo(px, py); }
    g.stroke();
  };
  spiral(0.1, -0.05, 0.24); spiral(0.52, 0.02, 0.15);
  g.beginPath(); g.moveTo(-0.14, 0.12); g.bezierCurveTo(-0.5, 0.35, -0.8, 0.12, -1.05, 0.28); g.bezierCurveTo(-1.2, 0.34, -1.3, 0.3, -1.4, 0.22); g.stroke();
  g.beginPath(); g.moveTo(0.3, 0.2); g.bezierCurveTo(0.5, 0.3, 0.8, 0.25, 0.95, 0.12); g.stroke();
  g.restore();
}
function pleatTex(base: string) {
  const t = canvasTexture(256, 64, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 256, 64);
    for (let i = 0; i < 8; i++) {
      const x = i * 32, gr = g.createLinearGradient(x, 0, x + 32, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0.2)'); gr.addColorStop(0.3, 'rgba(0,0,0,0)'); gr.addColorStop(0.65, 'rgba(255,255,255,0.1)'); gr.addColorStop(1, 'rgba(0,0,0,0.2)');
      g.fillStyle = gr; g.fillRect(x, 0, 32, 64);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------- the memorial
export function buildMemorial(ctx: WorldContext) {
  const hall = HALLS.find((h) => h.id === 'zangmi');
  if (!hall) return;
  const X = hall.x, Z = hall.z + 4.1; // (the casket's middle: on the aisle's centre line, 4.1 m before the hall's middle)
  const FLOOR = PLATFORM_H + 0.04, RUNNER = FLOOR + 0.035; // (the floor slab's top, and the red runner's on it)
  const root = new THREE.Group();
  root.name = 'memorial';
  const add = (m: THREE.Mesh, shadow = true) => { m.castShadow = shadow; m.receiveShadow = true; root.add(m); return m; };
  const boxAt = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const b = add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m));
    b.position.set(x, y, z);
    return b;
  };
  const rod = (a: V3, b: V3, r: number, m: THREE.Material) => {
    const d = b.clone().sub(a), mesh = add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8, 1), m));
    mesh.position.copy(a).addScaledVector(d, 0.5);
    mesh.quaternion.setFromUnitVectors(Y_AXIS, d.normalize());
    return mesh;
  };
  const bag: Record<Kind, { m: THREE.Matrix4; c: THREE.Color }[]> = { chrys: [], lily: [], leaf: [] };
  const bloom = (kind: Kind, pos: V3, normal: V3, scale: number, color: THREE.Color, spin = rnd() * Math.PI * 2, jitter = 0.08) => {
    const n = normal.clone().normalize();
    if (jitter) n.add(new V3((rnd() - 0.5) * jitter, (rnd() - 0.5) * jitter, (rnd() - 0.5) * jitter)).normalize();
    const qq = new Q().setFromUnitVectors(Y_AXIS, n).multiply(new Q().setFromAxisAngle(Y_AXIS, spin));
    bag[kind].push({ m: new THREE.Matrix4().compose(pos, qq, new V3(scale, scale, scale)), c: color.clone().offsetHSL((rnd() - 0.5) * 0.012, (rnd() - 0.5) * 0.08, (rnd() - 0.5) * 0.05) });
  };
  const FOAM = std(0x2b4a2a, { roughness: 1 });
  const gold = std(0xd8a93e, { metalness: 0.85, roughness: 0.28 });

  // ---- the bier: white cloth on the runner
  const L = 2.1, BIER = 0.42, TOP = RUNNER + BIER;
  const pleat = pleatTex('#f4f1ea');
  pleat.repeat.set(3, 1);
  boxAt(0.92, 0.4, 2.4, std(0xffffff, { map: pleat, roughness: 0.95 }), X, RUNNER + 0.2, Z);
  boxAt(1.0, 0.02, 2.5, std(0xfaf8f2, { roughness: 0.95 }), X, RUNNER + 0.41, Z);

  // ---- the casket: red-black lacquer, gold-lipped, scaled to 0.8 at the foot; its head (z −L/2) to the north
  const scl = (z: number) => 1 - 0.2 * ((z + L / 2) / L);
  const curves: Curve[] = [
    { pts: [[-0.3, 0], [0.3, 0]], mat: 0 },
    { pts: [[0.3, 0], [0.33, 0.36]], mat: 0 },
    { pts: [[0.33, 0.36], [0.37, 0.36]], mat: 1 },
    { pts: [[0.37, 0.36], [0.37, 0.42]], mat: 1 },
    { pts: arc(0, 0.42, 0.37, 0.24, 0, Math.PI, 26), mat: 0 },
    { pts: [[-0.37, 0.42], [-0.37, 0.36]], mat: 1 },
    { pts: [[-0.37, 0.36], [-0.33, 0.36]], mat: 1 },
    { pts: [[-0.33, 0.36], [-0.3, 0]], mat: 0 },
  ];
  const { start, total, len } = lens(curves);
  const lacquer = canvasTexture(Math.round(L * PPM), Math.round(total * PPM), (g) => {
    const P = new Pen(g, total);
    g.fillStyle = '#3a0b0a'; g.fillRect(0, 0, L * PPM, total * PPM);
    const gr = g.createLinearGradient(0, 0, 0, total * PPM);
    gr.addColorStop(0, 'rgba(120,20,16,0.35)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(120,20,16,0.35)');
    g.fillStyle = gr; g.fillRect(0, 0, L * PPM, total * PPM);
    for (const wi of [1, 7]) { // (the two sides: gold lines along them and four cloud scrolls each)
      const v0 = start[wi], v1 = v0 + len[wi], flip = wi === 7;
      g.strokeStyle = '#d8a93e'; g.lineWidth = 0.006 * PPM;
      for (const f of [0.03, 0.97]) { const v = v0 + (flip ? 1 - f : f) * len[wi]; g.beginPath(); g.moveTo(0, P.y(v)); g.lineTo(L * PPM, P.y(v)); g.stroke(); }
      for (let i = 0; i < 4; i++) cloud(g, P.x(0.4 + i * 0.43), P.y(v0 + (flip ? 0.45 : 0.55) * (v1 - v0)), 0.19 * PPM, flip);
    }
    g.fillStyle = '#d8a93e'; P.rect(0, start[4] + 0.1, L, start[4] + 0.108);
  });
  const lacMat = std(0xffffff, { map: lacquer, roughness: 0.3, metalness: 0.05 });
  const capTex = (medallion: boolean) => canvasTexture(512, 480, (g) => {
    g.fillStyle = '#3a0b0a'; g.fillRect(0, 0, 512, 480);
    g.strokeStyle = '#d8a93e'; g.lineWidth = 5; g.strokeRect(34, 34, 444, 412);
    if (!medallion) return;
    g.translate(256, 300);
    g.fillStyle = '#d8a93e'; g.strokeStyle = '#d8a93e';
    for (let k = 0; k < 12; k++) { g.save(); g.rotate((k / 12) * Math.PI * 2); g.beginPath(); g.ellipse(0, -70, 16, 34, 0, 0, Math.PI * 2); g.lineWidth = 3; g.stroke(); g.restore(); }
    for (let k = 0; k < 8; k++) { g.save(); g.rotate((k / 8) * Math.PI * 2 + Math.PI / 8); g.beginPath(); g.ellipse(0, -36, 13, 26, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
    g.beginPath(); g.arc(0, 0, 18, 0, Math.PI * 2); g.fillStyle = '#7a1710'; g.fill(); g.stroke();
    g.beginPath(); g.arc(0, 0, 112, 0, Math.PI * 2); g.lineWidth = 4; g.stroke();
  });
  const st: Stn[] = [{ z: -L / 2, sx: 1, sy: 1 }, { z: L / 2, sx: 0.8, sy: 0.8 }];
  const casket = new THREE.Group();
  casket.position.set(X, TOP, Z);
  root.add(casket);
  for (const m of [
    new THREE.Mesh(loft(curves, st), [lacMat, gold]),
    new THREE.Mesh(cap(curves, st[0], -1), std(0xffffff, { map: capTex(true), roughness: 0.35 })), // (the head: a gold lotus)
    new THREE.Mesh(cap(curves, st[1], 1), std(0xffffff, { map: capTex(false), roughness: 0.35 })),
  ]) { m.castShadow = m.receiveShadow = true; casket.add(m); }
  // the dharani cover: over the lid, hanging straight down off its lip
  const cz0 = -L / 2 + 0.08, cz1 = L / 2 - 0.08, Lc = cz1 - cz0;
  const cover: P2[] = [[-0.385, 0.17], ...arc(0, 0.42, 0.385, 0.25, Math.PI, 0, 26), [0.385, 0.17]];
  const cl = lens([{ pts: cover, mat: 0 }]);
  const CH = '南無阿彌陀佛', MANT = '唵嘛呢叭咪吽';
  const coverTex = lettered(Math.round(Lc * PPM), Math.round(cl.total * PPM), CH + MANT, 0.065 * PPM, (g) => {
    const P = new Pen(g, cl.total), T = cl.total, w = Lc * PPM;
    g.fillStyle = '#eab625'; g.fillRect(0, 0, w, T * PPM);
    const rr = rngOf(9);
    for (let i = 0; i < 900; i++) { g.fillStyle = rr() < 0.5 ? 'rgba(255,230,140,0.12)' : 'rgba(150,100,10,0.07)'; if (rr() < 0.5) g.fillRect(rr() * w, rr() * T * PPM, 10, 1); else g.fillRect(rr() * w, rr() * T * PPM, 1, 10); }
    g.fillStyle = '#b3201b';
    P.rect(0, 0, Lc, 0.11); P.rect(0, T - 0.11, Lc, T); P.rect(0, 0, 0.07, T); P.rect(Lc - 0.07, 0, Lc, T);
    g.fillStyle = '#f3cf57';
    P.rect(0, 0.11, Lc, 0.116); P.rect(0, T - 0.116, Lc, T - 0.11);
    for (let i = 0; i < 24; i++) {
      const u = 0.17 + i * 0.075;
      if (u > Lc - 0.15) break;
      P.text(CH[i % 6], u, 0.055, 0.065);
      P.text(CH[(23 - i) % 6], Lc - u, T - 0.055, 0.065, Math.PI);
    }
    const cu = Lc / 2, cv = T / 2, cx = P.x(cu), cy = P.y(cv);
    g.strokeStyle = '#b3201b'; g.fillStyle = '#b3201b';
    for (const [r, lw] of [[0.3, 0.012], [0.265, 0.005], [0.175, 0.006]] as [number, number][]) { g.lineWidth = lw * PPM; g.beginPath(); g.arc(cx, cy, r * PPM, 0, Math.PI * 2); g.stroke(); }
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 - Math.PI / 2; P.text(MANT[i % 6], cu + Math.cos(a) * 0.22, cv - Math.sin(a) * 0.22, 0.06, a + Math.PI / 2); }
    g.save(); g.translate(cx, cy);
    for (let k = 0; k < 8; k++) { g.save(); g.rotate((k / 8) * Math.PI * 2); g.beginPath(); g.ellipse(0, -0.105 * PPM, 0.035 * PPM, 0.07 * PPM, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
    g.fillStyle = '#f3cf57'; g.beginPath(); g.arc(0, 0, 0.05 * PPM, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#b3201b'; g.beginPath(); g.arc(0, 0, 0.032 * PPM, 0, Math.PI * 2); g.fill();
    g.restore();
  });
  const cm = new THREE.Mesh(loft([{ pts: cover, mat: 0 }], [{ z: cz0, sx: scl(cz0), sy: scl(cz0) }, { z: cz1, sx: scl(cz1), sy: scl(cz1) }]), std(0xffffff, { map: coverTex, roughness: 0.85, side: THREE.DoubleSide }));
  cm.castShadow = cm.receiveShadow = true;
  casket.add(cm);

  // ---- chrysanthemums banked at the head and at the foot, on the runner against the bier's ends
  for (const end of [-1, 1]) {
    const zc = Z + end * 1.47, rx = 0.62, ry = end < 0 ? 0.56 : 0.5, rz = 0.3, T = tf(X, RUNNER, zc);
    const f = add(new THREE.Mesh(new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), FOAM), false);
    f.scale.set(rx * 0.9, ry * 0.9, rz * 0.9);
    f.position.copy(T.pos);
    hemi(76, rx, ry, rz, T).forEach((p, i) => bloom('chrys', p.p, p.n, 0.08 * (0.9 + rnd() * 0.2), i % 9 === 0 ? CYEL : i % 5 === 0 ? CCREAM : CW));
    for (const [dx, tilt] of [[-0.18, -0.45], [0.18, 0.45], [0, 0]] as [number, number][]) bloom('lily', new V3(X + dx, RUNNER + ry * 0.92, zc), new V3(tilt, 1, -end * 0.35), 0.15, CLILY, rnd() * 6, 0.05);
    for (let i = 0; i < 20; i++) { // (leaves round its foot, out over the runner)
      const a = (i / 20) * Math.PI * 2 + rnd() * 0.2, ca = Math.cos(a), sa = Math.sin(a);
      bloom('leaf', new V3(X + ca * rx * 0.98, RUNNER + 0.04, zc + sa * rz * 0.98), new V3(ca, 0.35, sa), 0.17 * (0.9 + rnd() * 0.25), rnd() < 0.5 ? CLEAF : CLEAF2, rnd() * 0.4, 0.05);
    }
  }

  // ---- the 花籃: a round face of chrysanthemums on a bamboo tripod either side of the head, facing the door
  const bamboo = std(0xb8a24e, { roughness: 0.6 });
  const ribbonTex = (txt: string) => lettered(160, 860, txt, 92, (g) => {
    const gr = g.createLinearGradient(0, 0, 160, 0);
    gr.addColorStop(0, '#e9e6de'); gr.addColorStop(0.5, '#ffffff'); gr.addColorStop(1, '#e4e0d6');
    g.fillStyle = gr; g.fillRect(0, 0, 160, 860);
    g.fillStyle = '#16120f'; g.font = `700 92px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    [...txt].forEach((ch, i) => g.fillText(ch, 80, 120 + i * 150));
  });
  // (read from the right, as a couplet: 往生淨土 on the right as you face them, 蓮品高昇 on the left)
  const ribbons = [{ txt: '往生淨土', dx: 0.17 }, { txt: '蓮品高昇', dx: -0.17 }].map((r) => ({ ...r, mat: std(0xffffff, { map: ribbonTex(r.txt), side: THREE.DoubleSide, roughness: 0.6 }) }));
  const ribbonGeo = (() => {
    const sh = new THREE.Shape(), w = 0.15, l = 0.82;
    sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, -l); sh.lineTo(0, -l + 0.07); sh.lineTo(-w / 2, -l); sh.closePath();
    const g = new THREE.ShapeGeometry(sh), p = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + w / 2) / w, 1 + p.getY(i) / l);
    return g;
  })();
  const backGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.08, 32).rotateX(Math.PI / 2);
  const BASKET_X = 1.0, BASKET_Z = Z - 1.75; // (the face's edge 1.42 from the centre line: clear of the carpets at 1.5)
  for (const side of [-1, 1]) {
    const cx = X + side * BASKET_X, cz = BASKET_Z, fy = FLOOR + 1.2, apex = new V3(cx, FLOOR + 1.62, cz - 0.12);
    for (const [ox, dz] of [[0, -0.57], [-0.4, -0.42], [0.4, -0.42]] as [number, number][]) { // (three legs back from the face, the outer one no further out than its edge)
      const fx = cx + ox, foot = new V3(fx, Math.abs(fx - X) < 0.85 ? RUNNER : FLOOR, cz + dz);
      rod(foot, apex, 0.022, bamboo);
    }
    rod(new V3(cx, FLOOR + 1.45, cz - 0.1), new V3(cx, FLOOR + 1.45, cz - 0.01), 0.02, bamboo);
    const back = add(new THREE.Mesh(backGeo, FOAM), false);
    back.position.set(cx, fy, cz - 0.02);
    const face = tf(cx, fy, cz);
    disc(96, 0.42, 0.42, face, 0.07).forEach((p) => {
      const r = Math.hypot(p.fx, p.fy);
      bloom('chrys', p.p, p.n, 0.066 * (0.92 + rnd() * 0.16), r < 0.4 ? CW : r < 0.72 ? CYEL : CW);
    });
    for (let i = 0; i < 20; i++) { // (a ring of leaves round the face)
      const a = (i / 20) * Math.PI * 2 + rnd() * 0.15;
      bloom('leaf', new V3(cx + Math.cos(a) * 0.43, fy + Math.sin(a) * 0.43, cz + 0.02), new V3(Math.cos(a) * 0.92, Math.sin(a) * 0.92, 0.35), 0.17 * (0.9 + rnd() * 0.25), rnd() < 0.5 ? CLEAF : CLEAF2, rnd() * 0.4, 0.05);
    }
    for (const [dx, dy, tx] of [[-0.14, 0.4, -0.5], [0.0, 0.45, 0], [0.14, 0.4, 0.5]] as [number, number, number][]) bloom('lily', new V3(cx + dx, fy + dy, cz + 0.05), new V3(tx * 0.6, 1, 0.45), 0.16, CLILY, rnd() * 6, 0.05);
    for (const [dx, tx] of [[-0.2, -0.8], [0.2, 0.8], [0, 0]] as [number, number][]) bloom('leaf', new V3(cx + dx, fy + 0.4, cz + 0.02), new V3(tx, 1, 0.1), 0.26, CLEAF2, 0, 0.05);
    for (const r of ribbons) {
      const m = add(new THREE.Mesh(ribbonGeo, r.mat), false);
      m.rotation.z = r.dx * 0.12;
      m.position.set(cx + r.dx, FLOOR + 0.98, cz + 0.12);
    }
  }

  // ---- his name on a white silk banner, on a red-lacquered stand behind the head, facing the door
  const BZ = Z - 2.2, SW = 0.56, SH = 1.5, SB = FLOOR + 0.62; // (its middle z; the silk's width, height, bottom)
  const red = std(0x7a1710, { roughness: 0.4 });
  for (const sx of [-1, 1]) {
    boxAt(0.05, 2.22, 0.05, red, X + sx * 0.34, FLOOR + 1.11, BZ);
    boxAt(0.07, 0.05, 0.42, red, X + sx * 0.34, FLOOR + 0.025, BZ); // (its feet)
    const knob = add(new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), gold));
    knob.position.set(X + sx * 0.34, FLOOR + 2.25, BZ);
  }
  boxAt(0.74, 0.05, 0.05, red, X, FLOOR + 2.15, BZ);
  rod(new V3(X - 0.31, SB + SH + 0.02, BZ + 0.035), new V3(X + 0.31, SB + SH + 0.02, BZ + 0.035), 0.012, gold);
  const silk = lettered(336, 900, NAME + '南無阿彌陀佛', 210, (g) => {
    const gr = g.createLinearGradient(0, 0, 336, 0);
    gr.addColorStop(0, '#eeebe3'); gr.addColorStop(0.5, '#fffffb'); gr.addColorStop(1, '#ebe7de');
    g.fillStyle = gr; g.fillRect(0, 0, 336, 900);
    g.strokeStyle = '#c9a24a'; g.lineWidth = 5; g.strokeRect(18, 18, 300, 864);
    g.lineWidth = 1.5; g.strokeRect(28, 28, 280, 844);
    g.save(); g.translate(168, 92); g.fillStyle = '#c9a24a'; // (a gold lotus over the name)
    for (let k = -2; k <= 2; k++) { g.save(); g.rotate(k * 0.42); g.beginPath(); g.ellipse(0, -18, 11, 26, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
    g.fillRect(-34, 8, 68, 5);
    g.restore();
    g.fillStyle = '#16120f'; g.font = `700 210px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    [...NAME].forEach((ch, i) => g.fillText(ch, 168, 268 + i * 232, 290));
  });
  const front = add(new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), std(0xffffff, { map: silk, roughness: 0.7 })), false);
  front.position.set(X, SB + SH / 2, BZ + 0.03);
  const backSilk = add(new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), std(0xf4f1ea, { roughness: 0.8 })), false); // (plain from behind)
  backSilk.rotation.y = Math.PI;
  backSilk.position.set(X, SB + SH / 2, BZ + 0.028);

  // ---- his portrait (遺像): his photo in a black frame, black silk across its top corners and a black bow over it,
  // on a dark easel at the foot, facing the door: the first thing seen coming up the aisle (asked 10 Dec 2026)
  const PZ = Z + 2.05, PW = 0.4, PH = 0.5, PY = FLOOR + 1.22, TILT = 0.12; // (its middle z; the photo's width, height, middle's height; leaning back)
  const photo = firstTexture(assetUrl('portraits', 'liang-jiecai.webp'));
  photo.colorSpace = THREE.SRGBColorSpace;
  photo.anisotropy = 4;
  const wood = std(0x3b2617, { roughness: 0.5 }), frameBlack = std(0x0f0d0c, { roughness: 0.3 }), crape = std(0x141214, { roughness: 0.85, side: THREE.DoubleSide });
  for (const sx of [-1, 1]) rod(new V3(X + sx * 0.24, FLOOR, PZ + 0.06), new V3(X + sx * 0.08, FLOOR + 1.56, PZ - 0.1), 0.018, wood); // (the easel's front legs, behind the frame, their tops behind the bow)
  rod(new V3(X, FLOOR, PZ - 0.5), new V3(X, FLOOR + 1.54, PZ - 0.12), 0.018, wood);
  const pg = new THREE.Group();
  pg.position.set(X, PY, PZ);
  pg.rotation.x = -TILT;
  root.add(pg);
  const part = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rz = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z), (mesh.rotation.z = rz), (mesh.castShadow = mesh.receiveShadow = true);
    pg.add(mesh);
    return mesh;
  };
  const FB = 0.06, OW = PW + 2 * FB, OH = PH + 2 * FB; // (the frame's border, and its outside)
  part(new THREE.BoxGeometry(OW, OH, 0.012), frameBlack, 0, 0, -0.012); // (its back)
  for (const sy of [-1, 1]) part(new THREE.BoxGeometry(OW, FB, 0.03), frameBlack, 0, sy * (PH / 2 + FB / 2), 0);
  for (const sx of [-1, 1]) part(new THREE.BoxGeometry(FB, PH, 0.03), frameBlack, sx * (PW / 2 + FB / 2), 0, 0);
  for (const sy of [-1, 1]) part(new THREE.BoxGeometry(PW + 0.016, 0.008, 0.02), gold, 0, sy * (PH / 2 + 0.004), 0.004); // (a gold slip round the photo)
  for (const sx of [-1, 1]) part(new THREE.BoxGeometry(0.008, PH, 0.02), gold, sx * (PW / 2 + 0.004), 0, 0.004);
  part(new THREE.PlaneGeometry(PW, PH), new THREE.MeshStandardMaterial({ map: photo, roughness: 0.45 }), 0, 0, 0.002).castShadow = false;
  for (const sx of [-1, 1]) part(new THREE.BoxGeometry(0.05, 0.22, 0.006), crape, sx * (OW / 2 - 0.055), OH / 2 - 0.055, 0.02, sx * Math.PI / 4); // (black silk across the top corners)
  const bowY = OH / 2 + 0.02;
  part(new THREE.SphereGeometry(1, 12, 8), crape, 0, bowY, 0.03).scale.set(0.03, 0.026, 0.018); // (the bow: its knot, two loops, two tails)
  for (const sx of [-1, 1]) {
    part(new THREE.SphereGeometry(1, 12, 8), crape, sx * 0.07, bowY + 0.008, 0.025, sx * 0.25).scale.set(0.07, 0.04, 0.016);
    part(new THREE.BoxGeometry(0.035, 0.15, 0.006), crape, sx * 0.045, bowY - 0.07, 0.035, sx * 0.35);
  }
  part(new THREE.BoxGeometry(0.6, 0.025, 0.08), wood, 0, -OH / 2 - 0.0125, 0.02); // (the ledge it stands on)
  for (let i = 0; i < 7; i++) { // (white chrysanthemums laid along the ledge)
    const u = (i - 3) / 3;
    bloom('chrys', new V3(X + u * 0.24, PY - (OH / 2) * Math.cos(TILT) + 0.01, PZ + (OH / 2) * Math.sin(TILT) + 0.07), new V3(u * 0.3, 0.55, 1), 0.052 * (0.9 + rnd() * 0.2), i % 3 === 1 ? CCREAM : CW);
  }

  // ---- the flowers: three instanced draws for them all
  const flowerMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.72 });
  const geos: Record<Kind, THREE.BufferGeometry> = { chrys: chrysGeo(), lily: lilyGeo(), leaf: leafGeo() };
  for (const k of ['chrys', 'lily', 'leaf'] as Kind[]) {
    const list = bag[k], mesh = new THREE.InstancedMesh(geos[k], flowerMat, list.length);
    list.forEach((it, i) => { mesh.setMatrixAt(i, it.m); mesh.setColorAt(i, it.c); });
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    mesh.name = `memorial-${k}`;
    root.add(mesh);
  }

  // ---- solid: the bier with its flowers and the banner behind them, and each 花籃's tripod
  ctx.collisions.addBox(X - 0.66, X + 0.66, BZ - 0.25, PZ + 0.2); // (from behind the banner to before the portrait)
  for (const side of [-1, 1]) ctx.collisions.addCircle(X + side * BASKET_X, BASKET_Z - 0.25, 0.42);
  ctx.scene.add(root);
}
