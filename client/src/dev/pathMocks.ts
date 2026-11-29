/**
 * Dev page (npm run dev → http://localhost:5173/path-mocks.html): looks for the footpaths between places, side by
 * side on one stretch of grass, today's first. Drag to look round; the button switches to night.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, type Rng } from '../core/math';
import { canvasTexture } from '../core/textures';

// ---------------------------------------------------------------- scene
const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const sky = new THREE.Color(0xc9d9e4), nightSky = new THREE.Color(0x0d1220);
scene.background = sky.clone();
const hemi = new THREE.HemisphereLight(0xdcecff, 0x55703a, 1.3);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.position.set(-20, 30, 22);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(2048);
sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 24, bottom: -24, near: 1, far: 120 });
scene.add(hemi, sun);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0, 0.5);
controls.enableDamping = true;

// a grassy field, a little mottled
const grassTex = canvasTexture(256, 256, (g) => {
  g.fillStyle = '#5f8a3e';
  g.fillRect(0, 0, 256, 256);
  const r = mulberry32(7);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(128,166,84,${0.12 + r() * 0.14})` : `rgba(58,92,38,${0.12 + r() * 0.16})`;
    g.fillRect(r() * 256, r() * 256, 1 + r() * 1.5, 2 + r() * 4);
  }
});
grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping;
grassTex.repeat.set(40, 26);
const field = new THREE.Mesh(new THREE.PlaneGeometry(120, 80).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 }));
field.receiveShadow = true;
scene.add(field);

// ---------------------------------------------------------------- the stretch every design is laid on
// ~14 m along Z (towards the camera) with one gentle bend; s = metres along it, u = metres across it
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const CURVE = new THREE.CatmullRomCurve3([V(-0.6, 0, -7.2), V(0.35, 0, -3.6), V(0.75, 0, 0), V(0.35, 0, 3.6), V(-0.6, 0, 7.2)]);
const L = CURVE.getLength();
type P2 = [number, number];
const _p = V(0, 0, 0), _t = V(0, 0, 0);
/** The path's direction [x, z] at s (its point is left in _p). */
function along(s: number): P2 {
  const k = THREE.MathUtils.clamp(s / L, 0, 1);
  CURVE.getPointAt(k, _p);
  CURVE.getTangentAt(k, _t);
  return [_t.x, _t.z];
}
/** (s, u) → [x, z] in the design's own frame. */
function at(s: number, u: number): P2 {
  const [tx, tz] = along(s);
  return [_p.x - tz * u, _p.z + tx * u];
}

/** A flat strip from u0 to u1 (u0 < u1) at height y, its uv in metres (across, along) so textures tile along it. */
function ribbon(u0: number, u1: number, y: number, step = 0.3) {
  const n = Math.ceil(L / step), pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const s = (i / n) * L;
    for (const u of [u0, u1]) {
      const [x, z] = at(s, u);
      pos.push(x, y, z);
      uv.push(u, s);
    }
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Sutherland–Hodgman: the part of a convex polygon (in s, u) where a·s + b·u ≤ c. */
function clip(poly: P2[], a: number, b: number, c: number): P2[] {
  const out: P2[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], dp = a * p[0] + b * p[1] - c, dq = a * q[0] + b * q[1] - c;
    if (dp <= 0) out.push(p);
    if (dp <= 0 !== dq <= 0) out.push([p[0] + ((q[0] - p[0]) * dp) / (dp - dq), p[1] + ((q[1] - p[1]) * dp) / (dp - dq)]);
  });
  return out;
}
const signedArea = (poly: P2[]) => poly.reduce((a, p, i) => { const q = poly[(i + 1) % poly.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

/** Planar uv (for the speckle) and normals. */
function finish(geo: THREE.BufferGeometry) {
  const p = geo.getAttribute('position'), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) (uv[i * 2] = p.getX(i) * 0.7), (uv[i * 2 + 1] = p.getZ(i) * 0.7);
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Loose triangles, a colour each: slabs and bricks, flat-shaded (each face its own normal), one draw call. */
class Tris {
  pos: number[] = [];
  col: number[] = [];
  tri(a: number[], b: number[], c: number[], k: THREE.Color) {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.col.push(k.r, k.g, k.b);
  }
  geometry() {
    return finish(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)));
  }
}

/** A slab on a convex polygon (in s, u): a flat top at yTop, its rim chamfered, its sides down to yBot. */
function slab(t: Tris, poly: P2[], yTop: number, yBot: number, chamfer: number, k: THREE.Color) {
  let w = poly.map(([s, u]) => at(s, u));
  if (signedArea(w) > 0) w = w.reverse(); // (so the top faces up)
  const n = w.length, cx = w.reduce((a, p) => a + p[0], 0) / n, cz = w.reduce((a, p) => a + p[1], 0) / n;
  const top = w.map(([x, z]): P2 => {
    const f = Math.max(0.2, 1 - chamfer / Math.hypot(x - cx, z - cz));
    return [cx + (x - cx) * f, cz + (z - cz) * f];
  });
  const yRim = yTop - chamfer * 0.7, side = k.clone().multiplyScalar(0.8);
  for (let i = 1; i < n - 1; i++) t.tri([top[0][0], yTop, top[0][1]], [top[i][0], yTop, top[i][1]], [top[i + 1][0], yTop, top[i + 1][1]], k);
  const band = (a: P2[], ya: number, b: P2[], yb: number, c: THREE.Color) => {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, A = [a[i][0], ya, a[i][1]], B = [a[j][0], ya, a[j][1]], Ab = [b[i][0], yb, b[i][1]], Bb = [b[j][0], yb, b[j][1]];
      t.tri(A, Bb, B, c);
      t.tri(A, Ab, Bb, c);
    }
  };
  if (chamfer > 0) band(top, yTop, w, yRim, k);
  band(w, yRim, w, yBot, side);
}

/** A box from a to b (both [x, z]) centred at height y: a joist. */
const beam = ([x0, z0]: P2, [x1, z1]: P2, w: number, h: number, y: number) =>
  new THREE.BoxGeometry(Math.hypot(x1 - x0, z1 - z0) + 0.02, h, w).rotateY(-Math.atan2(z1 - z0, x1 - x0)).translate((x0 + x1) / 2, y, (z0 + z1) / 2);

// ---------------------------------------------------------------- materials
const STONE_LO = new THREE.Color(0x9a958c), STONE_HI = new THREE.Color(0xb9b2a5);
const stoneColour = (r: Rng, min = 0) => STONE_LO.clone().lerp(STONE_HI, min + (1 - min) * r()).offsetHSL((r() - 0.5) * 0.02, (r() - 0.5) * 0.04, (r() - 0.5) * 0.03);
const speckle = canvasTexture(128, 128, (g) => {
  g.fillStyle = '#eeebe5';
  g.fillRect(0, 0, 128, 128);
  const r = mulberry32(3);
  for (let i = 0; i < 1400; i++) {
    const v = (196 + r() * 59) | 0;
    g.fillStyle = `rgb(${v},${v - 2},${v - 7})`;
    g.fillRect(r() * 128, r() * 128, 1 + r() * 1.6, 1 + r() * 1.6);
  }
});
speckle.wrapS = speckle.wrapT = THREE.RepeatWrapping;
const stoneMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: speckle, roughness: 0.92 });

/** Fine gravel, 256 px a metre, as [colour, bump]; with `grooves` (per metre), raked furrows running along the path. */
function gravel(seed: number, rgb: [number, number, number], grooves = 0) {
  const make = (bump: boolean) => {
    const r = mulberry32(seed);
    const tex = canvasTexture(256, 256, (g) => {
      const img = g.createImageData(256, 256);
      for (let y = 0; y < 256; y++)
        for (let x = 0; x < 256; x++) {
          const ridge = grooves ? 0.5 + 0.5 * Math.cos((x / 256) * grooves * Math.PI * 2) : 0.5, grain = r(), o = (y * 256 + x) * 4;
          if (bump) img.data.fill(Math.round(255 * (0.65 * ridge + 0.35 * grain)), o, o + 3);
          else {
            const f = (grooves ? 0.8 + 0.2 * ridge : 0.9) * (grain < 0.05 ? 0.72 : grain > 0.96 ? 1.12 : 0.92 + 0.16 * grain);
            for (let c = 0; c < 3; c++) img.data[o + c] = rgb[c] * f;
          }
          img.data[o + 3] = 255;
        }
      g.putImageData(img, 0, 0);
    }, !bump);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  };
  return { map: make(false), bump: make(true) };
}

const grainTex = canvasTexture(256, 32, (g) => {
  g.fillStyle = '#eee4d6';
  g.fillRect(0, 0, 256, 32);
  const r = mulberry32(5);
  for (let i = 0; i < 16; i++) {
    g.strokeStyle = `rgba(80,50,26,${0.1 + r() * 0.2})`;
    g.lineWidth = 0.6 + r() * 1.3;
    const y = r() * 32, ph = r() * 6;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 16; x <= 256; x += 16) g.lineTo(x, y + Math.sin(x * 0.025 + ph) * 1.6);
    g.stroke();
  }
});

// ---------------------------------------------------------------- the designs
const designs: { group: THREE.Group; name: string; note: string; tris: number }[] = [];
const place = (name: string, note: string, build: (g: THREE.Group) => void) => {
  const g = new THREE.Group();
  build(g);
  let tris = 0;
  g.traverse((o) => {
    const m = o as THREE.InstancedMesh;
    if (!m.isMesh) return;
    m.receiveShadow = true;
    m.castShadow = !m.userData.flat; // (strips flat on the grass cast none)
    tris += ((m.geometry.index ?? m.geometry.getAttribute('position')).count / 3) * (m.isInstancedMesh ? m.count : 1);
  });
  designs.push({ group: g, name, note, tris });
};
const flat = (geo: THREE.BufferGeometry, m: THREE.Material) => {
  const mesh = new THREE.Mesh(geo, m);
  mesh.userData.flat = true;
  return mesh;
};

// 1. today's (gardens.ts, gravelRibbon(ctx, p, 0.7)): a flat strip 0.7 m each side of the line, 4 cm up, one colour
place('今天 · today', 'flat gravel ribbon, 1.4 m', (g) => {
  const w = 0.7, n = Math.ceil(L / 0.6), pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const [tx, tz] = along((i / n) * L), nx = -tz, nz = tx;
    for (const s of [-1, 1]) pos.push(_p.x + nx * w * s, 0.04, _p.z + nz * w * s);
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  g.add(flat(geo, new THREE.MeshStandardMaterial({ color: 0xbdb3a0, roughness: 1, side: THREE.DoubleSide })));
});

// 2. 石板路: cut-stone slabs, a mosaic of irregular polygons (Voronoi cells of seeds in rows of three and two, each
// cell pulled in to leave a moss joint), each its own tone and height, their rims chamfered
place('石板路 · flagstones', 'cut stone slabs, moss joints', (g) => {
  const r = mulberry32(11), GAP = 0.06, seeds: P2[] = [];
  for (let row = 0, s = 0.2; s < L + 0.1; row++, s += 0.44 + r() * 0.12) {
    const n = row % 2 ? 2 : 3;
    for (let k = 0; k < n; k++) seeds.push([s + (r() - 0.5) * 0.2, -1 + (2 * (k + 0.5)) / n + (r() - 0.5) * (0.55 / n)]);
  }
  const t = new Tris();
  for (const a of seeds) {
    const e = 1 - r() * 0.06, s0 = Math.max(0, a[0] - 1.2), s1 = Math.min(L, a[0] + 1.2);
    let poly: P2[] = [[s0, -e], [s1, -e], [s1, e], [s0, e]];
    for (const b of seeds) {
      const ds = b[0] - a[0], du = b[1] - a[1], d = Math.hypot(ds, du);
      if (b !== a && d < 2.4) poly = clip(poly, ds, du, (ds * (a[0] + b[0])) / 2 + (du * (a[1] + b[1])) / 2 - (GAP / 2) * d);
    }
    if (poly.length >= 3 && Math.abs(signedArea(poly)) > 0.03) slab(t, poly, 0.05 + r() * 0.03, -0.03, 0.022, stoneColour(r));
  }
  g.add(new THREE.Mesh(t.geometry(), stoneMat), flat(ribbon(-1.02, 1.02, 0.012), new THREE.MeshStandardMaterial({ color: 0x4a6a31, roughness: 1 })));
});

/** A rounded flat stone at (s, u): rs along the path, ru across it, its top h up; a wobbly outline, a domed top. */
function steppingStone(r: Rng, s: number, u: number, rs: number, ru: number, h: number, k: THREE.Color) {
  const SEG = 18, [tx, tz] = along(s), [cx, cz] = at(s, u), yaw = (r() - 0.5) * 0.5, ca = Math.cos(yaw), sa = Math.sin(yaw);
  const wob = [2, 3, 5].map((n) => [n, (0.03 + r() * 0.05) / (n * 0.5), r() * 6.283]);
  const rings: P2[] = [[0, h + 0.01], [0.55, h + 0.006], [0.82, h - 0.002], [0.94, h - 0.014], [1, h - 0.036], [0.97, -0.03]]; // [radius, height]
  const pos: number[] = [], idx: number[] = [];
  rings.forEach(([f, y], ri) => {
    for (let j = 0; j < (ri ? SEG : 1); j++) {
      const a = (j / SEG) * Math.PI * 2, rr = f * (1 + wob.reduce((acc, [n, amp, ph]) => acc + amp * Math.cos(n * a + ph), 0));
      const ls = Math.cos(a) * rs * rr, lu = Math.sin(a) * ru * rr, ds = ls * ca - lu * sa, du = ls * sa + lu * ca; // (turned a little off the line)
      pos.push(cx + tx * ds - tz * du, y, cz + tz * ds + tx * du);
    }
  });
  for (let j = 0; j < SEG; j++) idx.push(0, 1 + ((j + 1) % SEG), 1 + j);
  for (let ri = 1; ri < rings.length - 1; ri++) {
    const a0 = 1 + (ri - 1) * SEG, b0 = a0 + SEG;
    for (let j = 0; j < SEG; j++) {
      const j1 = (j + 1) % SEG;
      idx.push(a0 + j, b0 + j1, b0 + j, a0 + j, a0 + j1, b0 + j1);
    }
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(pos.flatMap((_, i) => (i % 3 ? [] : [k.r, k.g, k.b])), 3));
  return finish(geo);
}

// 3. 踏石: rounded flat stones a stride apart, stepping left and right, set in a bed of darker fine gravel
place('踏石 · stepping stones', 'one stride apart, in fine gravel', (g) => {
  const r = mulberry32(23), bed = gravel(5, [128, 122, 112]), geos: THREE.BufferGeometry[] = [];
  for (let s = 0.45, side = 1; s < L - 0.3; s += 0.62 + r() * 0.08, side = -side)
    geos.push(steppingStone(r, s, side * (0.16 + r() * 0.14), 0.22 + r() * 0.05, 0.3 + r() * 0.08, 0.045 + r() * 0.025, stoneColour(r, 0.45)));
  g.add(flat(ribbon(-0.95, 0.95, 0.014), new THREE.MeshStandardMaterial({ map: bed.map, bumpMap: bed.bump, bumpScale: 1, roughness: 1 })), new THREE.Mesh(mergeGeometries(geos), stoneMat));
});

// 4. 青磚: grey bricks in herringbone (人字紋) on a mortar bed, between raised kerbs of cut stone
place('青磚 · grey brick', 'herringbone, stone kerbs', (g) => {
  const r = mulberry32(31), t = new Tris(), A = 0.125, IN = 0.82, G = 0.009, R = Math.SQRT1_2;
  const lo = new THREE.Color(0x80837f), hi = new THREE.Color(0x9b9c97);
  const su = (x: number, y: number): P2 => [(x + y) * R, (y - x) * R]; // (the pattern turned 45°: its zigzags run along the path)
  const kMax = Math.ceil(L / (A * Math.SQRT2)) + 3, mMax = Math.ceil(IN / (2 * Math.SQRT2 * A)) + 2;
  for (let m = -mMax; m <= mMax; m++)
    for (let k = -3; k <= kMax; k++) {
      const ox = 2 * A * m + A * k, oy = -2 * A * m + A * k; // a step of the staircase: one brick lying, one standing
      for (const [x0, y0, bw, bh] of [[ox, oy, 2 * A, A], [ox, oy + A, A, 2 * A]]) {
        let poly = [su(x0 + G, y0 + G), su(x0 + bw - G, y0 + G), su(x0 + bw - G, y0 + bh - G), su(x0 + G, y0 + bh - G)];
        poly = clip(clip(clip(clip(poly, -1, 0, 0), 1, 0, L), 0, 1, IN - G), 0, -1, IN - G);
        if (poly.length >= 3 && Math.abs(signedArea(poly)) > 0.003) slab(t, poly, 0.055 + r() * 0.008, 0, 0, lo.clone().lerp(hi, r()).offsetHSL(0, 0, (r() - 0.5) * 0.03));
      }
    }
  for (const side of [-1, 1]) // the kerbs, cut stone in lengths of 0.5–0.8 m
    for (let s = 0; s < L - 0.05; ) {
      const s1 = Math.min(L, s + 0.5 + r() * 0.3), u0 = side < 0 ? -1 : IN, u1 = side < 0 ? -IN : 1;
      slab(t, [[s, u0], [s1, u0], [s1, u1], [s, u1]], 0.14 + r() * 0.012, -0.05, 0.014, stoneColour(r, 0.3));
      s = s1 + 0.012;
    }
  g.add(new THREE.Mesh(t.geometry(), stoneMat), flat(ribbon(-IN, IN, 0.012), new THREE.MeshStandardMaterial({ color: 0x6e6a62, roughness: 1 })));
});

// 5. 碎石: pale fine gravel raked into furrows along the way, edged with a low bamboo rail on stakes
place('碎石 · raked gravel', 'pale raked gravel, bamboo edging', (g) => {
  const r = mulberry32(37), bed = gravel(9, [216, 209, 194], 10), geos: THREE.BufferGeometry[] = [];
  for (const u of [-1.05, 1.05]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 28; i++) {
      const [x, z] = at((i / 28) * L, u);
      pts.push(V(x, 0.075, z));
    }
    geos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 84, 0.03, 8));
    for (let s = 0.2; s < L; s += 0.36 + r() * 0.06) { // the nodes
      const [tx, tz] = along(s), [x, z] = at(s, u);
      geos.push(new THREE.CylinderGeometry(0.034, 0.034, 0.016, 8).rotateZ(Math.PI / 2).rotateY(-Math.atan2(tz, tx)).translate(x, 0.075, z));
    }
    for (let s = 0.5; s < L; s += 1.3) for (const d of [-0.045, 0.045]) { // pairs of stakes pinching it
      const [x, z] = at(s, u + d);
      geos.push(new THREE.CylinderGeometry(0.014, 0.016, 0.17, 6).translate(x, 0.065, z));
    }
  }
  g.add(
    flat(ribbon(-1, 1, 0.025, 0.25), new THREE.MeshStandardMaterial({ map: bed.map, bumpMap: bed.bump, bumpScale: 1.5, roughness: 1 })),
    new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ color: 0xb49a5c, roughness: 0.55 })),
  );
});

// 6. 木棧道: a deck of planks across the way, on three joists along it, the joists on small stone footings
place('木棧道 · boardwalk', 'timber planks on low joists', (g) => {
  const r = mulberry32(47), joists: THREE.BufferGeometry[] = [], feet: THREE.BufferGeometry[] = [];
  for (const u of [-0.72, 0, 0.72]) {
    const n = Math.ceil(L / 0.7);
    for (let i = 0; i < n; i++) joists.push(beam(at((i / n) * L, u), at(((i + 1) / n) * L, u), 0.075, 0.07, 0.075));
    for (let s = 0.35; s < L; s += 1.55) {
      const [x, z] = at(s, u);
      feet.push(new THREE.BoxGeometry(0.24, 0.07, 0.24).rotateY(r()).translate(x, 0.005, z));
    }
  }
  const PITCH = 0.148, count = Math.floor((L - 0.1) / PITCH), lo = new THREE.Color(0x6c4a30), hi = new THREE.Color(0x8c6644);
  const planks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.032, 0.135), new THREE.MeshStandardMaterial({ map: grainTex, roughness: 0.8 }), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = V(0, 0, 0), sc = V(1, 1, 1), up = V(0, 1, 0), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const s = 0.08 + i * PITCH, [tx, tz] = along(s), [x, z] = at(s, (r() - 0.5) * 0.04);
    q.setFromAxisAngle(up, Math.atan2(-tx, -tz) + (r() - 0.5) * 0.015); // (its length across the way)
    planks.setMatrixAt(i, m.compose(p.set(x, 0.126, z), q, sc.set(2 + (r() - 0.5) * 0.06, 1, 1)));
    planks.setColorAt(i, c.copy(lo).lerp(hi, r()).offsetHSL(0, (r() - 0.5) * 0.05, (r() - 0.5) * 0.03));
  }
  g.add(
    planks,
    new THREE.Mesh(mergeGeometries(joists), new THREE.MeshStandardMaterial({ color: 0x5a3c25, roughness: 0.85 })),
    new THREE.Mesh(mergeGeometries(feet), new THREE.MeshStandardMaterial({ map: speckle, color: 0xa49e92, roughness: 0.95 })),
  );
});

// side by side, 6 m apart, each with a name tag at its near end
const tags: HTMLElement[] = [];
designs.forEach((d, i) => {
  d.group.position.set((i - (designs.length - 1) / 2) * 6, 0, 0);
  scene.add(d.group);
  const tag = document.createElement('div');
  tag.className = 'tag';
  tag.innerHTML = `${i + 1}. ${d.name}<small>${d.note}</small>`;
  document.body.append(tag);
  tags.push(tag);
});
console.info('path mocks, triangles per design:', designs.map((d) => `${d.name} ${d.tris}`).join(' | '));
camera.position.set(0, 20, 24);

// day / night
let night = false;
const toggle = document.getElementById('night') as HTMLButtonElement;
toggle.onclick = () => {
  night = !night;
  toggle.textContent = night ? '日 · day' : '夜 · night';
  scene.background = night ? nightSky.clone() : sky.clone();
  hemi.intensity = night ? 0.18 : 1.3;
  sun.intensity = night ? 0.25 : 2.6;
  sun.color.set(night ? 0x9fb4ff : 0xfff0d8);
};

const v = new THREE.Vector3();
const resize = () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
  designs.forEach((d, i) => {
    v.set(d.group.position.x, 0, 8.4).project(camera);
    tags[i].style.left = `${((v.x + 1) / 2) * innerWidth}px`;
    tags[i].style.top = `${((1 - v.y) / 2) * innerHeight}px`;
    tags[i].style.display = v.z < 1 ? '' : 'none';
  });
});
