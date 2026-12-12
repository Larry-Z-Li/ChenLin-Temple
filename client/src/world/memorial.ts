import * as THREE from 'three';
import { HALLS, PLATFORM_H } from '../config/layout';
import type { WorldContext } from '../core/context';
import { chipKeepsCanvas } from '../core/phoneMemory';
import { canvasTexture, glowTexture } from '../core/textures';
import { firstTexture } from '../core/loadQueue';
import { assetUrl } from '../content/manifest';

/**
 * 梁杰财's memorial in 西密苑 (Amitābha's hall), asked for on 10 Dec 2026, its casket made an altar table on 11 Dec:
 * - an altar table (供桌), 1.9 m long (made longer, with more flowers: asked 11 Dec), up the centre aisle (asked at x −76.7: the aisle's centre line), white-clothed over dark
 *   lacquer, a gold lotus on its front: his portrait (遺像) at its back, black-framed under a black silk bow, facing the
 *   door (assets/portraits); a bronze incense burner before it where anyone may burn incense (an incense-only offering
 *   table, its hall id 'memorial': activities/offerings.ts), three sticks always burning in it; a white candle either side
 *   and white chrysanthemums in two vases at the back corners;
 * - behind the table his name on a white silk banner on a red stand, raised to read over the portrait, and in front of
 *   the 花籃 (their tripods hid it: asked 11 Dec);
 * - a pair of 花籃 behind, either side, white and yellow chrysanthemums on bamboo tripods, ribbons 往生淨土 and 蓮品高昇.
 * All of it in the aisle, clear of the seat carpets (asked): the aisle's half 1.6 m, the carpets from 1.5 (hall.ts
 * buildCushions, hallFurnishings.ts furnishHall), so nothing here reaches past 1.45 from the centre line. Built inside the
 * hall's walls, so it goes on the hall's own layer (core/interiorCull.ts): drawn only from in or before the doorway.
 * The flowers are three instanced draws (some 230 chrysanthemums), without shadows.
 */
const NAME = '梁杰财';
const SERIF = '"Noto Serif TC", "Songti TC", "Songti SC", "PingFang TC", serif';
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

// ---------------------------------------------------------------- the memorial
export function buildMemorial(ctx: WorldContext) {
  const hall = HALLS.find((h) => h.id === 'zangmi');
  if (!hall) return;
  const X = hall.x, Z = hall.z + 4.1; // (the memorial's middle: on the aisle's centre line, 4.1 m before the hall's middle)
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

  const cyl = (rt: number, rb: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg = 16) => { // (y: its foot)
    const c = add(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m));
    c.position.set(x, y + h / 2, z);
    return c;
  };
  const lathe = (pts: [number, number][], seg: number, m: THREE.Material, x: number, y: number, z: number) => {
    const l = add(new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg), m));
    l.position.set(x, y, z);
    return l;
  };
  const glow = (color: number, sx: number, sy: number) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.scale.set(sx, sy, 1);
    return s;
  };

  // ---- the altar table (供桌) up the aisle, facing the door: dark lacquer under a white cloth with a gold lotus on its front
  const TZ = Z - 0.68, TW = 1.9, TD = 0.7, TOP = RUNNER + 0.82; // (its middle z; its width and depth; the cloth's top)
  const lac = std(0x2a100c, { roughness: 0.35 }), cloth = std(0xf7f5ef, { roughness: 0.95 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) boxAt(0.06, 0.78, 0.06, lac, X + sx * (TW / 2 - 0.05), RUNNER + 0.39, TZ + sz * (TD / 2 - 0.05));
  boxAt(TW, 0.03, TD, lac, X, TOP - 0.025, TZ);
  boxAt(TW + 0.04, 0.01, TD + 0.04, cloth, X, TOP - 0.005, TZ);
  for (const sx of [-1, 1]) boxAt(0.008, 0.22, TD + 0.04, cloth, X + sx * (TW / 2 + 0.024), TOP - 0.11, TZ); // (falling over its ends)
  const SKH = 0.74; // (the front cloth's drop: to a hand above the runner)
  const SKW = Math.round((296 * (TW + 0.048)) / SKH); // (its canvas, 296 px high, as wide as the cloth's proportions)
  const skirt = canvasTexture(SKW, 296, (g) => {
    g.fillStyle = '#f6f4ee'; g.fillRect(0, 0, SKW, 296);
    for (let i = 0; i < SKW / 24; i++) { // (soft folds)
      const x = i * 24, gr = g.createLinearGradient(x, 0, x + 24, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0.06)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0.06)');
      g.fillStyle = gr; g.fillRect(x, 0, 24, 296);
    }
    g.strokeStyle = '#c9a24a'; g.lineWidth = 6; g.strokeRect(16, 14, SKW - 32, 268);
    g.lineWidth = 2; g.strokeRect(27, 25, SKW - 54, 246);
    g.save(); g.translate(SKW / 2, 168); g.fillStyle = '#c9a24a'; g.strokeStyle = '#9c7428'; g.lineWidth = 2; // (a gold lotus, the outer petals first)
    for (const k of [3, -3, 2, -2, 1, -1, 0]) { g.save(); g.rotate(k * 0.4); g.beginPath(); g.ellipse(0, -34, 14, 38, 0, 0, Math.PI * 2); g.fill(); g.stroke(); g.restore(); }
    g.fillRect(-74, 12, 148, 5);
    g.restore();
  });
  const sk = add(new THREE.Mesh(new THREE.PlaneGeometry(TW + 0.048, SKH), std(0xffffff, { map: skirt, roughness: 0.9 })), false);
  sk.position.set(X, TOP - SKH / 2, TZ + TD / 2 + 0.024);

  // ---- the incense burner (香爐) at its front, bronze on three feet, its ears up, grey ash in it: offered sticks are planted
  // in the ash (offerings.ts), three always burning in its middle
  const bronze = std(0x5e4524, { metalness: 0.75, roughness: 0.38 });
  const IZ = TZ + 0.15, FEET = 0.03, ASH = TOP + FEET + 0.1;
  lathe([[0, 0], [0.055, 0], [0.085, 0.018], [0.1, 0.048], [0.097, 0.078], [0.088, 0.096], [0.094, 0.104], [0.096, 0.11], [0.088, 0.11], [0.084, 0.1]], 28, bronze, X, TOP + FEET, IZ);
  for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2 - Math.PI / 2; cyl(0.012, 0.008, FEET + 0.01, bronze, X + Math.cos(a) * 0.062, TOP, IZ + Math.sin(a) * 0.062, 8); }
  for (const sx of [-1, 1]) { // (the ears: an arch on the rim either side)
    const ear = add(new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.006, 6, 12, Math.PI), bronze));
    ear.position.set(X + sx * 0.09, TOP + FEET + 0.108, IZ);
  }
  const ash = add(new THREE.Mesh(new THREE.CircleGeometry(0.086, 24).rotateX(-Math.PI / 2), std(0x8c8781, { roughness: 1 })), false);
  ash.position.set(X, ASH + 0.001, IZ);
  const stickGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.26, 5).translate(0, 0.13, 0), stickMat = std(0x9c4a2a, { roughness: 0.9 });
  [-0.026, 0, 0.026].forEach((dx, i) => {
    const s = add(new THREE.Mesh(stickGeo, stickMat), false);
    s.position.set(X + dx, ASH, IZ - 0.006 * i);
    s.rotation.z = -dx * 1.6;
    const tip = glow(0xff7a2a, 0.035, 0.035);
    tip.position.y = 0.26;
    s.add(tip);
  });

  // ---- a white candle either side, its flame flickering
  const brass = std(0xb8913a, { metalness: 0.85, roughness: 0.3 }), wax = std(0xf6f1e4, { roughness: 0.55 });
  const flames: THREE.Sprite[] = [];
  for (const sx of [-1, 1]) {
    const cx = X + sx * 0.45, cz = TZ + 0.15;
    cyl(0.05, 0.055, 0.012, brass, cx, TOP, cz, 20);
    cyl(0.022, 0.03, 0.05, brass, cx, TOP + 0.012, cz, 14);
    cyl(0.026, 0.026, 0.2, wax, cx, TOP + 0.062, cz, 16);
    const f = glow(0xffb347, 0.06, 0.1);
    f.position.set(cx, TOP + 0.3, cz);
    root.add(f);
    flames.push(f);
  }
  ctx.updaters.push((_dt, time) => flames.forEach((f, i) => f.scale.set(0.06 * (1 + 0.1 * Math.sin(time * 13 + i * 2)), 0.1 * (1 + 0.1 * Math.sin(time * 11 + 1 + i * 3)), 1)));

  // ---- white chrysanthemums in a white vase at either front corner
  const porcelain = std(0xf2f1ec, { roughness: 0.22 });
  for (const sx of [-1, 1]) {
    const vx = X + sx * 0.78, vz = TZ + 0.12, VT = TOP + 0.185;
    lathe([[0, 0], [0.035, 0], [0.045, 0.03], [0.05, 0.07], [0.04, 0.12], [0.024, 0.15], [0.022, 0.17], [0.03, 0.185], [0.026, 0.185]], 22, porcelain, vx, TOP, vz);
    hemi(16, 0.11, 0.1, 0.11, tf(vx, VT - 0.015, vz)).forEach((p, i) => bloom('chrys', p.p, p.n, 0.048 * (0.9 + rnd() * 0.2), i % 6 === 0 ? CCREAM : CW));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rnd() * 0.3;
      bloom('leaf', new V3(vx + Math.cos(a) * 0.05, VT - 0.01, vz + Math.sin(a) * 0.05), new V3(Math.cos(a), 0.6, Math.sin(a)), 0.1 * (0.9 + rnd() * 0.25), rnd() < 0.5 ? CLEAF : CLEAF2, rnd() * 0.4, 0.05);
    }
  }

  // ---- banks of chrysanthemums along its back either side of the portrait (花山), lilies over them
  for (const sx of [-1, 1]) {
    const bx = X + sx * 0.63, bz = TZ - 0.17, T = tf(bx, TOP, bz);
    const base = add(new THREE.Mesh(new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), FOAM), false);
    base.scale.set(0.26, 0.2, 0.14);
    base.position.copy(T.pos);
    hemi(46, 0.29, 0.23, 0.16, T).forEach((p, i) => bloom('chrys', p.p, p.n, 0.05 * (0.9 + rnd() * 0.2), i % 7 === 0 ? CYEL : i % 4 === 0 ? CCREAM : CW));
    for (const [dx, tilt] of [[-0.12, -0.5], [0.12, 0.5], [0, 0]] as [number, number][]) bloom('lily', new V3(bx + dx, TOP + 0.21, bz - 0.02), new V3(tilt, 1, 0.3), 0.11, CLILY, rnd() * 6, 0.05);
    for (let i = 0; i < 14; i++) { // (leaves round its foot)
      const a = (i / 14) * Math.PI * 2 + rnd() * 0.2, ca = Math.cos(a), sa = Math.sin(a);
      bloom('leaf', new V3(bx + ca * 0.27, TOP + 0.02, bz + sa * 0.14), new V3(ca, 0.45, sa), 0.11 * (0.9 + rnd() * 0.25), rnd() < 0.5 ? CLEAF : CLEAF2, rnd() * 0.4, 0.05);
    }
  }
  // ---- a garland of small white chrysanthemums along the cloth's front edge, hung in three swags
  for (let i = 0, n = 33; i < n; i++) {
    const u = i / (n - 1), sag = Math.sin(Math.PI * ((u * 3) % 1));
    bloom('chrys', new V3(X + (u - 0.5) * (TW - 0.04), TOP - 0.035 - 0.09 * sag, TZ + TD / 2 + 0.045), new V3(0, 0.25, 1), 0.038 * (0.9 + rnd() * 0.2), i % 5 === 2 ? CCREAM : CW);
    if (i % 2 === 0) bloom('leaf', new V3(X + (u - 0.5) * (TW - 0.04), TOP - 0.04 - 0.09 * sag, TZ + TD / 2 + 0.03), new V3(rnd() - 0.5, -0.6, 1), 0.07, CLEAF2, rnd() * 6, 0.05);
  }

  // incense here, as at any hall's table (its own hall id, so its own three a day)
  ctx.offeringTables.push({ hallId: 'memorial', x: X, y: TOP, z: TZ, length: TW, slots: [], stand: { x: X, z: TZ + TD / 2 + 0.68 }, bowl: { x: X, y: ASH, z: IZ, r: 0.075 }, facing: 0 });

  // ---- the 花籃: a round face of chrysanthemums on a bamboo tripod either side behind the table, facing the door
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

  // ---- his name on a white silk banner on a red-lacquered stand behind the table, facing the door: before the 花籃 (their
  // tripods hid it, asked 11 Dec 2026), the silk raised to read over the portrait
  const BZ = TZ - 0.7, SW = 0.56, SH = 1.3, SB = FLOOR + 1.82; // (its middle z; the silk's width, height, bottom: over the portrait's bow)
  const POST = SB + SH + 0.12 - RUNNER; // (the posts, from the runner)
  const red = std(0x7a1710, { roughness: 0.4 });
  for (const sx of [-1, 1]) {
    boxAt(0.05, POST, 0.05, red, X + sx * 0.34, RUNNER + POST / 2, BZ);
    boxAt(0.07, 0.05, 0.42, red, X + sx * 0.34, RUNNER + 0.025, BZ); // (its feet)
    const knob = add(new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), gold));
    knob.position.set(X + sx * 0.34, RUNNER + POST + 0.03, BZ);
  }
  boxAt(0.74, 0.05, 0.05, red, X, SB + SH + 0.06, BZ);
  for (const y of [SB + SH + 0.02, SB - 0.01]) rod(new V3(X - 0.31, y, BZ + 0.035), new V3(X + 0.31, y, BZ + 0.035), 0.012, gold); // (the rods it hangs from and is weighted by)
  const silk = lettered(336, 780, NAME + '南無阿彌陀佛', 190, (g) => {
    const gr = g.createLinearGradient(0, 0, 336, 0);
    gr.addColorStop(0, '#eeebe3'); gr.addColorStop(0.5, '#fffffb'); gr.addColorStop(1, '#ebe7de');
    g.fillStyle = gr; g.fillRect(0, 0, 336, 780);
    g.strokeStyle = '#c9a24a'; g.lineWidth = 5; g.strokeRect(18, 18, 300, 744);
    g.lineWidth = 1.5; g.strokeRect(28, 28, 280, 724);
    g.save(); g.translate(168, 84); g.fillStyle = '#c9a24a'; // (a gold lotus over the name)
    for (let k = -2; k <= 2; k++) { g.save(); g.rotate(k * 0.42); g.beginPath(); g.ellipse(0, -18, 11, 26, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
    g.fillRect(-34, 8, 68, 5);
    g.restore();
    g.fillStyle = '#16120f'; g.font = `700 190px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    [...NAME].forEach((ch, i) => g.fillText(ch, 168, 244 + i * 196, 280));
  });
  const front = add(new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), std(0xffffff, { map: silk, roughness: 0.7 })), false);
  front.position.set(X, SB + SH / 2, BZ + 0.03);
  const backSilk = add(new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), std(0xf4f1ea, { roughness: 0.8 })), false); // (plain from behind)
  backSilk.rotation.y = Math.PI;
  backSilk.position.set(X, SB + SH / 2, BZ + 0.028);

  // ---- his portrait (遺像) at the table's back: his photo in a black frame, black silk across its top corners and a black
  // bow over it, standing on its foot with a strut behind on a black step at the table's back (the burning sticks before it
  // end at his chest, not his face), leaning back a little, facing the door (asked 10 Dec 2026)
  const PZ = TZ - 0.18, PW = 0.4, PH = 0.5, TILT = 0.12, RISE = 0.24; // (its middle z; the photo's width and height; leaning back; the step's height)
  const FB = 0.06, OW = PW + 2 * FB, OH = PH + 2 * FB, FOOT = 0.025; // (the frame's border, its outside, the foot it stands on)
  const PY = TOP + RISE + (OH / 2 + FOOT) * Math.cos(TILT) + 0.004; // (the photo's middle)
  boxAt(OW + 0.08, RISE, 0.26, lac, X, TOP + RISE / 2, PZ - 0.03); // (the step)
  const photo = firstTexture(assetUrl('portraits', 'liang-jiecai.webp'));
  photo.colorSpace = THREE.SRGBColorSpace;
  photo.anisotropy = 4;
  const frameBlack = std(0x0f0d0c, { roughness: 0.3 }), crape = std(0x141214, { roughness: 0.85, side: THREE.DoubleSide });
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
  part(new THREE.BoxGeometry(OW + 0.04, FOOT, 0.08), frameBlack, 0, -OH / 2 - FOOT / 2, 0.01); // (its foot)
  pg.updateMatrix();
  rod(new V3(0, -0.05, -0.02).applyMatrix4(pg.matrix), new V3(X, TOP + RISE, PZ - 0.13), 0.008, frameBlack); // (the strut behind)
  for (const u of [-1, -0.68, 0.68, 1]) { // (white chrysanthemums laid before the step, either side of the burner)
    bloom('chrys', new V3(X + u * 0.24, TOP + 0.03, PZ + 0.15), new V3(u * 0.3, 0.7, 1), 0.045 * (0.9 + rnd() * 0.2), u > 0.9 ? CCREAM : CW);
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

  // ---- solid: the table and the banner behind it, and each 花籃's tripod
  ctx.collisions.addBox(X - TW / 2 - 0.07, X + TW / 2 + 0.07, BZ - 0.25, TZ + TD / 2 + 0.05); // (from behind the banner to the table's front)
  for (const side of [-1, 1]) ctx.collisions.addCircle(X + side * BASKET_X, BASKET_Z - 0.25, 0.42);
  ctx.scene.add(root);
}
