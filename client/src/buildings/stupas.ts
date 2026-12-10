import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { lerp, mulberry32, smoothstep } from '../core/math';
import { canvasTexture } from '../core/textures';
import { ridgePlan } from '../world/ridgeWalk';
import { STUPA_H, STUPA_NORM, WALK_HALF, mountainGround, ridgeStupaY, stupaWalkPlan, walkHeight, type WalkPoint } from '../world/stupaWalk';
import { BASIN, TERRAIN_SIZE } from '../config/layout';
import { coarseHeightAt, terrainHeight } from '../world/terrain';
import { mat } from './materials';
import { haloPoints, nightGlow } from '../world/nightGlow';
import { addLampAt } from '../world/lightPool';
import { onEyeCheck } from '../core/drawDistance';
import { assetUrl } from '../content/manifest';
import { firstTexture } from '../core/loadQueue';
import { chipKeeps } from '../core/phoneMemory';

export interface StupaSpot { x: number; z: number; y: number; yaw: number; s: number }

/*
 * A Kalachakra chörten (Tibetan white stupa): a tall square body with three painted windows a side,
 * a red Tibetan cornice set with white dentils, four stepped tiers, the vase dome (bumpa) bearing the
 * Kalachakra emblem in its flame-arched niche on all four sides, a harmika, and a golden spire of
 * thirteen rings under a parasol, crescent moon, sun disc and jewel.
 *
 * Modelled in design units (the body is 6 du square) and scaled so the whole is STUPA_H metres tall.
 * Everything white, red or painted is one mesh on one small canvas atlas; the gold is a second mesh,
 * the emblem (an image, never drawn in code) a third.
 */

/** Height of the chörten as built, metres; callers scale from this (world/stupaWalk.ts: the walk plans round them). */
export { STUPA_H };
const NORM = STUPA_NORM; // (STUPA_TOP du, the finial's tip, scaled to STUPA_H m)
const BUMPA_Y = 6.2; // du, where the dome rises from its seat
const JEWEL_Y = 12.1; // du

// ---------------------------------------------------------------------------------------------
// The atlas: horizontal strips (each tiles across the full width) and the window panes.

const A = 512;
const ROWS = { white: [0, 40], red: [40, 64], dentil: [64, 128], lintel: [128, 192], panes: [192, 512] } as const;
const PANE_W = 128, PANE_FRAME = 24;
const C = { white: '#f2eee5', red: '#8a2a1e', redDark: '#5e1a12', gold: '#d8a93e', blue: '#23509c', green: '#2c7a4c', vermilion: '#b8392b', sky: '#3f7fc4' };

let atlas: THREE.Texture | null = null;
function stupaAtlas() {
  if (atlas) return atlas;
  atlas = canvasTexture(A, A, (g) => {
    g.fillStyle = C.white;
    g.fillRect(0, ROWS.white[0], A, ROWS.white[1] - ROWS.white[0]);
    g.fillStyle = C.red;
    g.fillRect(0, ROWS.red[0], A, ROWS.red[1] - ROWS.red[0]);

    // Cornice band: deep red, darker at its edges, a row of white square dentils every 32 px.
    const [d0, d1] = ROWS.dentil;
    g.fillStyle = C.red;
    g.fillRect(0, d0, A, d1 - d0);
    g.fillStyle = C.redDark;
    g.fillRect(0, d0, A, 5);
    g.fillRect(0, d1 - 5, A, 5);
    for (let x = 0; x < A; x += 32) {
      g.fillStyle = 'rgba(30,6,3,0.45)';
      g.fillRect(x + 8, d0 + 24, 20, 20);
      g.fillStyle = C.white;
      g.fillRect(x + 6, d0 + 22, 20, 20);
      g.fillStyle = 'rgba(120,100,80,0.25)';
      g.fillRect(x + 6, d0 + 39, 20, 3);
    }

    // Window lintel: two rows of little blocks in red, green, blue and gold, a red band between.
    const [l0, l1] = ROWS.lintel;
    g.fillStyle = C.redDark;
    g.fillRect(0, l0, A, l1 - l0);
    const blocks = (y: number, h: number, shift: number, cols: string[]) => {
      for (let i = -1; i <= A / 16; i++) {
        g.fillStyle = cols[(i + 4) % 4];
        g.fillRect(i * 16 + shift + 1, y, 14, h);
      }
    };
    blocks(l0 + 4, 19, 0, [C.vermilion, C.green, C.blue, C.gold]);
    g.fillStyle = C.red;
    g.fillRect(0, l0 + 26, A, 11);
    g.fillStyle = C.gold;
    g.fillRect(0, l0 + 30, A, 3);
    blocks(l0 + 40, 19, 8, [C.blue, C.gold, C.vermilion, C.green]);

    // Window panes: a thick red frame, then three painted panels in a gold surround. Abstract only.
    const designs = [
      [[C.blue, 'roundel', C.green], [C.vermilion, 'diamond', C.blue], [C.green, 'roundel', C.vermilion]],
      [[C.green, 'diamond', C.vermilion], [C.blue, 'roundel', C.gold], [C.green, 'diamond', C.vermilion]],
      [[C.vermilion, 'roundel', C.blue], [C.green, 'diamond', C.vermilion], [C.blue, 'roundel', C.green]],
    ] as const;
    designs.forEach((panels, d) => {
      const x0 = d * PANE_W, y0 = ROWS.panes[0], h = ROWS.panes[1] - y0;
      g.fillStyle = C.red;
      g.fillRect(x0, y0, PANE_W, h);
      g.fillStyle = C.redDark;
      g.fillRect(x0 + PANE_FRAME - 4, y0 + PANE_FRAME - 4, PANE_W - 2 * PANE_FRAME + 8, h - 2 * PANE_FRAME + 8);
      const ix = x0 + PANE_FRAME, iy = y0 + PANE_FRAME, iw = PANE_W - 2 * PANE_FRAME, ih = h - 2 * PANE_FRAME;
      g.fillStyle = C.gold;
      g.fillRect(ix, iy, iw, ih);
      const gap = 5, ph = (ih - gap * 4) / 3;
      panels.forEach(([bg, motif, fill], k) => {
        const px = ix + gap, py = iy + gap + k * (ph + gap), pw = iw - 2 * gap, cx = px + pw / 2, cy = py + ph / 2;
        g.fillStyle = bg;
        g.fillRect(px, py, pw, ph);
        g.strokeStyle = 'rgba(255,240,200,0.55)';
        g.lineWidth = 2;
        g.strokeRect(px + 4, py + 4, pw - 8, ph - 8);
        g.fillStyle = C.gold;
        for (const [qx, qy] of [[px, py], [px + pw, py], [px, py + ph], [px + pw, py + ph]]) {
          g.beginPath();
          g.arc(qx, qy, 11, 0, Math.PI * 2);
          g.fill();
        }
        const r = Math.min(pw, ph) * 0.34;
        g.beginPath();
        if (motif === 'roundel') g.arc(cx, cy, r, 0, Math.PI * 2);
        else (g.moveTo(cx, cy - r * 1.35), g.lineTo(cx + r, cy), g.lineTo(cx, cy + r * 1.35), g.lineTo(cx - r, cy), g.closePath());
        g.fillStyle = fill;
        g.fill();
        g.lineWidth = 5;
        g.strokeStyle = C.gold;
        g.stroke();
        g.beginPath();
        g.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
        g.fillStyle = C.gold;
        g.fill();
      });
    });
  });
  atlas.wrapS = THREE.RepeatWrapping;
  atlas.anisotropy = 8;
  return atlas;
}

type Rows = readonly [number, number];
type Paint =
  | { k: 'solid'; rows: Rows }
  /** Repeats along the face; `period` px of pattern, kept square to the strip's height. */
  | { k: 'strip'; rows: Rows; period: number }
  | { k: 'rect'; x0: number; x1: number; rows: Rows };

const WHITE: Paint = { k: 'solid', rows: ROWS.white };
const RED: Paint = { k: 'solid', rows: ROWS.red };
const DENTIL: Paint = { k: 'strip', rows: ROWS.dentil, period: 32 };
const LINTEL: Paint = { k: 'strip', rows: ROWS.lintel, period: 64 };
const pane = (design: number, inner: boolean): Paint => {
  const i = inner ? PANE_FRAME : 0, x0 = design * PANE_W;
  return { k: 'rect', x0: x0 + i, x1: x0 + PANE_W - i, rows: [ROWS.panes[0] + i, ROWS.panes[1] - i] };
};

/** Atlas uv for a point at (s, q) ∈ [0,1]² on a face `w` wide and `h` tall. */
function atlasUv(p: Paint, s: number, q: number, w: number, h: number): [number, number] {
  const [r0, r1] = p.rows;
  if (p.k === 'solid') return [0.5, 1 - (r0 + r1) / 2 / A]; // constant uv: sampled at full resolution
  const v = 1 - (r1 - 0.5 - q * (r1 - r0 - 1)) / A;
  if (p.k === 'rect') return [(p.x0 + s * (p.x1 - p.x0)) / A, v];
  const n = Math.max(1, Math.round(w / ((h * p.period) / (r1 - r0))));
  return [(s * n * p.period) / A, v];
}

interface BoxPaint { side: Paint; top?: Paint; bottom?: Paint; front?: Paint }
const ALL_WHITE: BoxPaint = { side: WHITE, top: WHITE, bottom: WHITE };
const ALL_RED: BoxPaint = { side: RED, top: RED, bottom: RED };
const BAND: BoxPaint = { side: DENTIL, top: WHITE, bottom: RED };

/** A box centred on the origin with its faces painted from the atlas (`front` is the +z face). */
function paintedBox(w: number, h: number, d: number, p: BoxPaint) {
  const g = new THREE.BoxGeometry(w, h, d);
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
    let res: [number, number];
    if (ny > 0.5) res = atlasUv(p.top ?? WHITE, 0, 0, 1, 1);
    else if (ny < -0.5) res = atlasUv(p.bottom ?? RED, 0, 0, 1, 1);
    else {
      const facingZ = Math.abs(nz) > 0.5, fw = facingZ ? w : d;
      const along = nz > 0.5 ? x : nz < -0.5 ? -x : nx > 0.5 ? -z : z; // left to right, seen from outside
      res = atlasUv(nz > 0.5 && p.front ? p.front : p.side, along / fw + 0.5, y / h + 0.5, fw, h);
    }
    uv.setXY(i, res[0], res[1]);
  }
  return g;
}

/** Square slab `w` wide from height y up. */
const slab = (w: number, h: number, y: number, p: BoxPaint) => paintedBox(w, h, w, p).translate(0, y + h / 2, 0);

/** Paint a whole geometry one flat atlas colour. */
function solid(g: THREE.BufferGeometry, p: Paint) {
  const uv = g.attributes.uv, [u, v] = atlasUv(p, 0, 0, 1, 1);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  return g;
}

/** A short drum whose side carries the dentil band. */
function dentilDrum(r: number, h: number, y: number, seg: number) {
  const g = new THREE.CylinderGeometry(r, r, h, seg, 1);
  const nor = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const res = Math.abs(nor.getY(i)) > 0.5 ? atlasUv(WHITE, 0, 0, 1, 1) : atlasUv(DENTIL, uv.getX(i), uv.getY(i), Math.PI * 2 * r, h);
    uv.setXY(i, res[0], res[1]);
  }
  return g.translate(0, y + h / 2, 0);
}

/** Windows on the +z face of a wall standing at z = 0: a painted pane in a proud red frame, a lintel of coloured blocks. */
function windowParts(cx: number, design: number, full: boolean, far = false) {
  const W = 0.8, H = 2.0, y0 = 0.72;
  const proud = (w: number, h: number, depth: number, y: number, p: BoxPaint) => paintedBox(w, h, depth + 0.06, p).translate(cx, y + h / 2, (depth - 0.06) / 2);
  const parts: THREE.BufferGeometry[] = [];
  if (far) { // (from afar: their fronts only, where the boxes' fronts were; their hand's depth isn't seen from there)
    const front = (w: number, h: number, depth: number, y: number, p: Paint) => {
      const g = new THREE.PlaneGeometry(w, h), pos = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, ...atlasUv(p, pos.getX(i) / w + 0.5, pos.getY(i) / h + 0.5, w, h));
      return g.translate(cx, y + h / 2, depth);
    };
    return [front(W, H, 0.1, y0, pane(design, false)), front(W + 0.32, 0.26, 0.26, y0 + H, LINTEL)];
  }
  if (full) {
    const b = 0.15;
    parts.push(proud(W - 2 * b, H - 2 * b, 0.07, y0 + b, { ...ALL_RED, front: pane(design, true) }));
    for (const s of [-1, 1]) parts.push(proud(b, H, 0.16, y0, ALL_RED).translate((s * (W - b)) / 2, 0, 0));
    for (const y of [y0, y0 + H - b]) parts.push(proud(W - 2 * b, b, 0.16, y, ALL_RED));
    parts.push(proud(W + 0.16, 0.08, 0.22, y0 - 0.08, ALL_RED)); // sill
  } else {
    parts.push(proud(W, H, 0.1, y0, { ...ALL_RED, front: pane(design, false) }));
  }
  parts.push(proud(W + 0.32, 0.26, 0.26, y0 + H, { side: LINTEL, top: RED, bottom: RED }));
  return parts;
}

/** The dome's outline, [radius, height above its seat] (du): nearly upright, widening to the shoulder, then rounded. */
const BUMPA: [number, number][] = [
  [1.36, 0], [1.38, 0.2], [1.42, 0.6], [1.47, 1.0], [1.52, 1.35], [1.55, 1.6], [1.55, 1.72], [1.5, 1.92],
  [1.38, 2.1], [1.18, 2.25], [0.9, 2.36], [0.55, 2.43], [0.001, 2.46],
];
const bumpaR = (y: number) => {
  for (let i = 1; i < BUMPA.length; i++) {
    const [r0, y0] = BUMPA[i - 1], [r1, y1] = BUMPA[i];
    if (y <= y1) return lerp(r0, r1, (y - y0) / (y1 - y0));
  }
  return 0;
};

/** Four copies of the Kalachakra niche (an image), each bent round the dome on one side. */
function emblemGeometry(seg: number, far = false) {
  const H = 1.72, W = H * (170 / 231), y0 = 0.08, off = 1.55 * (1 - Math.cos(Math.PI / seg)) + 0.02;
  const rRef = bumpaR(y0 + H / 2) + off;
  const quads: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 4; k++) {
    const g = far ? new THREE.PlaneGeometry(1, 1, 3, 4) : new THREE.PlaneGeometry(1, 1, 8, 10);
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i), v = uv.getY(i), y = y0 + v * H, r = bumpaR(y) + off, a = (k * Math.PI) / 2 + ((u - 0.5) * W) / rRef;
      pos.setXYZ(i, Math.sin(a) * r, BUMPA_Y + y, Math.cos(a) * r);
    }
    g.computeVertexNormals();
    quads.push(g);
  }
  return quads;
}

const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
const disc = (rt: number, rb: number, h: number, y: number, seg: number) => new THREE.CylinderGeometry(rt, rb, h, seg).translate(0, y + h / 2, 0);

type Detail = 'full' | 'lite' | 'ridge' | 'far';
const geoCache = new Map<Detail, ReturnType<typeof buildGeometries>>();
/**
 * `full` for the great stupa and 多寶塔; `lite` (plainer windows, fewer segments) for the many small ones; `ridge` is
 * `lite` with a plainer gold spire (the rings as one cone), for the hundred and eight; `far` is `ridge` as it's drawn
 * from over 140 m off (half the triangles: the dome and its seat in fewer facets, the windows their fronts, the emblem's
 * curve in fewer pieces, no hangings under the parasol). Same paint, same materials: the same chörten from there.
 */
function stupaGeometries(detail: Detail) {
  let g = geoCache.get(detail);
  if (!g) geoCache.set(detail, (g = buildGeometries(detail === 'full', detail === 'ridge' || detail === 'far', detail === 'far')));
  return g;
}

function buildGeometries(full: boolean, ridge = false, far = false) {
  const seg = full ? 36 : far ? 10 : 20, ringSeg = ridge ? 6 : full ? 20 : 12;
  const body: THREE.BufferGeometry[] = [
    slab(6.12, 0.14, 0, ALL_WHITE), // footing
    slab(6.0, 3.26, 0.14, ALL_WHITE), // the body, to 3.4
    // cornice: two red bands of dentils, a white moulding between, a white cap
    slab(6.16, 0.22, 3.4, BAND),
    slab(6.26, 0.06, 3.62, ALL_WHITE),
    slab(6.42, 0.26, 3.68, BAND),
    slab(6.62, 0.14, 3.94, ALL_WHITE),
  ];
  // four stepped tiers, each with a dentil band along its top edge
  let y = 4.08;
  for (const w of [5.3, 4.65, 4.0, 3.35]) {
    body.push(slab(w, 0.39, y, ALL_WHITE), slab(w + 0.04, 0.11, y + 0.39, BAND));
    y += 0.5;
  }
  body.push(dentilDrum(1.62, 0.12, y, seg)); // the dome's seat, to BUMPA_Y
  body.push(solid(new THREE.LatheGeometry(BUMPA.map(([r, h]) => new THREE.Vector2(r, h)), seg), WHITE).translate(0, BUMPA_Y, 0));
  // harmika
  body.push(slab(1.15, 0.55, 8.5, ALL_WHITE), slab(1.19, 0.1, 9.05, BAND), slab(1.4, 0.12, 9.15, ALL_WHITE));
  // windows: three on each side
  for (let k = 0; k < 4; k++)
    for (let i = 0; i < 3; i++) for (const p of windowParts((i - 1) * 1.75, i, full, far)) body.push(p.translate(0, 0, 3.0).rotateY((k * Math.PI) / 2));

  // the gold: thirteen rings on a lotus seat, the parasol with its hangings, moon, sun and jewel
  const gold: THREE.BufferGeometry[] = [disc(0.62, 0.7, 0.1, 9.27, ringSeg), disc(0.12, 0.24, 1.72, 9.37, 10)];
  if (ridge) gold.push(new THREE.CylinderGeometry(0.2, 0.55, 1.69, 6, 1, true).translate(0, 9.37 + 1.69 / 2, 0)); // (the thirteen rings, as one cone)
  else
    for (let i = 0; i < 13; i++) {
      const r = lerp(0.6, 0.27, i / 12);
      gold.push(disc(r * 0.8, r, 0.085, 9.37 + i * 0.13, ringSeg));
    }
  gold.push(disc(0.74, 0.74, 0.09, 11.07, ringSeg), new THREE.ConeGeometry(0.76, 0.3, ringSeg).translate(0, 11.31, 0));
  const hangings = full ? 16 : far ? 0 : 8;
  for (let i = 0; i < hangings; i++) {
    const a = ((i + 0.5) / hangings) * Math.PI * 2;
    gold.push(new THREE.ConeGeometry(0.035, 0.2, ridge ? 3 : 5, 1, ridge).rotateX(Math.PI).translate(Math.sin(a) * 0.7, 10.97, Math.cos(a) * 0.7));
  }
  gold.push(
    disc(0.04, 0.05, 0.3, 11.38, 8),
    new THREE.TorusGeometry(0.2, 0.05, ridge ? 4 : 6, ridge ? 8 : 16, Math.PI).rotateZ(Math.PI).translate(0, 11.85, 0), // crescent moon, cupped upward
    new THREE.SphereGeometry(0.13, ridge ? 8 : 16, ridge ? 4 : 10).scale(1, 1, 0.45).translate(0, 11.87, 0), // sun disc
    new THREE.SphereGeometry(0.09, ridge ? 8 : 12, ridge ? 5 : 8).translate(0, JEWEL_Y, 0), // jewel, drawn up to a flame point
    new THREE.ConeGeometry(0.08, 0.22, ridge ? 6 : 12).translate(0, JEWEL_Y + 0.09, 0),
  );

  const scaled = (g: THREE.BufferGeometry) => g.scale(NORM, NORM, NORM);
  return {
    stone: scaled(paintedBox(7.9, 9.9, 7.9, ALL_WHITE).translate(0, -9.9 / 2, 0)), // terrace under the base, deep enough for steep slopes
    body: scaled(merge(body)),
    gold: scaled(merge(gold)),
    emblem: scaled(merge(emblemGeometry(seg, far))),
  };
}

let mats: { stone: THREE.Material; body: THREE.MeshStandardMaterial; gold: THREE.Material; emblem: THREE.MeshStandardMaterial } | null = null;
function stupaMaterials() {
  if (mats) return mats;
  const map = stupaAtlas();
  // After dark the whitewash glows warm.
  const body = new THREE.MeshStandardMaterial({ map, roughness: 0.85, emissive: 0xffd9a0, emissiveMap: map, emissiveIntensity: 0 });
  const tex = firstTexture(assetUrl('stupa', 'kalachakra.png')) /* (falls back to our own server if the CDN fails) */;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const emblem = new THREE.MeshStandardMaterial({
    map: tex, alphaTest: 0.5, roughness: 0.5, metalness: 0.1, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
  });
  nightGlow.track((n) => {
    body.emissiveIntensity = 0.95 * n; // (well lit: each stands floodlit against the dark slope. It was 0.62, with a halo round it that's gone)
    emblem.emissiveIntensity = 0.3 * n;
  });
  return (mats = { stone: mat(0x8f8a80, { roughness: 1 }), body, gold: mat(THEME.goldLeaf, { metalness: 0.8, roughness: 0.3 }), emblem });
}

// ---------------------------------------------------------------------------------------------
// Uplights (the great stupa): small projectors round the foot of the body that wash the walls after dark

/** Where the projectors stand along each wall (du from its centre line): between the windows and near the corners. */
const UPLIGHT_ALONG = [-2.6, -0.875, 0.875, 2.6];
const UPLIGHT_OUT = 3.0 + 0.5; // du from the centre: half a du in front of the wall
const UP_LEVEL = { value: 0 };
nightGlow.track((n) => (UP_LEVEL.value = smoothstep(0.15, 0.6, n)));

const glsl = (x: number) => x.toFixed(4);
/**
 * The body's material with the uplights' light painted on: a fan of warm light rising from each
 * projector up the wall to the cornice (brightest low, spreading and fading as it climbs), the
 * undersides of the cornice caught too, and a softer wash up the tiers and the dome. Emissive, so it
 * costs nothing like real lights; it keeps the lamplight every standard material gets.
 */
function uplitMaterial(base: THREE.MeshStandardMaterial) {
  const m = base.clone();
  const nightLight = THREE.MeshStandardMaterial.prototype.onBeforeCompile;
  const fix = UPLIGHT_ALONG.map((a) => glsl(a * NORM)).join(', ');
  const corniceTop = glsl(4.08 * NORM), domeTop = glsl((BUMPA_Y + 2.46) * NORM);
  m.onBeforeCompile = (shader, renderer) => {
    nightLight.call(m, shader, renderer);
    shader.uniforms.upLevel = UP_LEVEL;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vUpPos;\nvarying vec3 vUpN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n\tvUpPos = transformed;\n\tvUpN = objectNormal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vUpPos;\nvarying vec3 vUpN;\nuniform float upLevel;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
	if ( upLevel > 0.001 ) {
		vec3 up = vUpPos, un = normalize( vUpN );
		float upLit = 0.0;
		if ( un.y < 0.5 && up.y < ${corniceTop} ) {
			// the wall this point belongs to, and how squarely it faces out of it (cornice undersides count)
			bool onX = abs( up.x ) > abs( up.z );
			float along = onX ? up.z : up.x;
			float facing = un.y < -0.5 ? 1.0 : ( onX ? un.x * sign( up.x ) : un.z * sign( up.z ) );
			float fan = 0.0;
			float fixAt[ 4 ] = float[ 4 ]( ${fix} );
			for ( int i = 0; i < 4; i ++ ) {
				float spread = 0.05 + up.y * 0.42;
				fan += 1.0 - smoothstep( 0.25, 1.0, abs( along - fixAt[ i ] ) / spread );
			}
			upLit = min( fan, 1.4 ) * smoothstep( 0.0, 0.5, facing ) * smoothstep( -0.02, 0.18, up.y ) * mix( 1.5, 0.22, smoothstep( 0.0, ${corniceTop}, up.y ) );
		} else if ( un.y < 0.5 ) {
			float facing = dot( normalize( un.xz + 1e-4 ), normalize( up.xz + 1e-4 ) );
			upLit = 0.32 * smoothstep( 0.0, 0.6, facing ) * ( 1.0 - smoothstep( ${corniceTop}, ${domeTop}, up.y ) );
		}
		totalEmissiveRadiance += diffuseColor.rgb * vec3( 1.0, 0.84, 0.62 ) * ( upLit * upLevel );
	}`,
      );
  };
  m.customProgramCacheKey = () => 'stupaUplit';
  return m;
}

let uplit: THREE.MeshStandardMaterial | null = null;
let uplitGold: THREE.MeshStandardMaterial | null = null;


/**
 * A chörten `height` metres tall as a plain group (the great stupa, 多寶塔, the pond pavilion's).
 * `uplit`: projectors round its foot wash it with light after dark (register their glow on the
 * ground with `lightStupaBase` once it's placed).
 */
export function smallStupa(height: number, opts: { uplit?: boolean } = {}) {
  const geos = stupaGeometries(height >= 6 ? 'full' : 'lite'), m = stupaMaterials(), k = height / STUPA_H;
  const g = new THREE.Group();
  const bodyMat = opts.uplit ? (uplit ??= (() => {
    const u = uplitMaterial(m.body);
    nightGlow.track((n) => (u.emissiveIntensity = 0.2 * n)); // a warm all-over glow (the light from below still reads over it)
    return u;
  })()) : m.body;
  // the great stupa's gold glows: a little by day, warmly after dark
  const goldMat = opts.uplit ? (uplitGold ??= (() => {
    const g = new THREE.MeshStandardMaterial({ color: THEME.goldLeaf, metalness: 0.8, roughness: 0.3, emissive: 0xffc062 });
    nightGlow.track((n) => (g.emissiveIntensity = 0.12 + 0.6 * n));
    return g;
  })()) : m.gold;
  const body = new THREE.Mesh(geos.body, bodyMat), gold = new THREE.Mesh(geos.gold, goldMat), emblem = new THREE.Mesh(geos.emblem, m.emblem);
  body.receiveShadow = gold.receiveShadow = emblem.receiveShadow = true; // (no stupa casts a shadow: a big draw in the shadow pass, little seen)
  g.add(body, gold, emblem);
  // (no projector housings drawn at the foot: the light just washes up the walls)
  g.scale.setScalar(k);
  return g;
}

/** Pools of light on the platform round an uplit stupa's projectors (call once it is in place, before the night lights are built). */
export function lightStupaBase(stupa: THREE.Object3D) {
  // the projectors themselves: small bronze housings on the ledge, tilted up at the wall, a warm lens glowing after dark
  // (all sixteen as one mesh for the housings and one for the lenses; on the stupa's parent, at true size)
  stupa.updateWorldMatrix(true, false);
  const housing = new THREE.BoxGeometry(0.26, 0.18, 0.3).translate(0, 0.09, 0), lens = new THREE.CircleGeometry(0.075, 12).translate(0, 0.1, 0.152);
  const housings: THREE.BufferGeometry[] = [], lenses: THREE.BufferGeometry[] = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const yaw0 = new THREE.Euler().setFromQuaternion(stupa.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y;
  for (let side = 0; side < 4; side++)
    for (const a of UPLIGHT_ALONG) {
      const p = new THREE.Vector3(a * NORM, 0.05, UPLIGHT_OUT * NORM).applyAxisAngle(new THREE.Vector3(0, 1, 0), (side * Math.PI) / 2);
      addLampAt(stupa, { color: 0xffd9a8, intensity: 0, range: 2.4, ground: true }, p);
      const w = stupa.localToWorld(p.clone());
      // facing the wall (its lens toward the stupa: −the way out), tipped up about 55°
      m.compose(w, q.setFromEuler(e.set(-0.95, yaw0 + (side * Math.PI) / 2 + Math.PI, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
      housings.push(housing.clone().applyMatrix4(m));
      lenses.push(lens.clone().applyMatrix4(m));
    }
  const lensMat = new THREE.MeshStandardMaterial({ color: 0xfff1d6, roughness: 0.2, emissive: 0xffd49a, emissiveIntensity: 0.15, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  nightGlow.track(() => (lensMat.emissiveIntensity = 0.15 + 1.8 * UP_LEVEL.value));
  const body = new THREE.Mesh(mergeGeometries(housings), new THREE.MeshStandardMaterial({ color: 0x5c4630, metalness: 0.65, roughness: 0.42 }));
  body.castShadow = body.receiveShadow = true;
  stupa.parent?.add(body, new THREE.Mesh(mergeGeometries(lenses), lensMat));
}

/**
 * The great stupa's own glow, seen from across the valley: a soft halo round the dome after dark and a brighter one at
 * the jewel (a little by day too). Call once it is in place; add what it returns to the scene.
 */
export function stupaHalo(stupa: THREE.Object3D, height: number) {
  stupa.updateWorldMatrix(true, false);
  const at = (du: number) => stupa.localToWorld(new THREE.Vector3(0, du * NORM, 0));
  const dome = at(BUMPA_Y + 1.3), jewel = at(JEWEL_Y), k = height / STUPA_H;
  return [haloPoints([dome.x, dome.y, dome.z], [1, 0.82, 0.55], 14 * k, 0.4), haloPoints([jewel.x, jewel.y, jewel.z], [1, 0.88, 0.55], 3.4 * k, 0.9, 0.22)];
}

export function buildStupas(ctx: WorldContext) {
  // Placed by the ridge plan.
  const spots: StupaSpot[] = ridgePlan().stupas.map((p) => ({ ...p, y: ridgeStupaY(p) })); // (on its level terrace: the stone foundation covers any edge)
  ridgeSpots = spots; // (drawn with the mountains' by buildMountainStupas: one set of meshes for all hundred and eight)
  // After dark each chörten wears a soft halo, and a spark at its jewel.
  const pos: number[] = [], col: number[] = [], spark: number[] = [], sparkCol: number[] = [];
  for (const p of spots) {
    pos.push(p.x, p.y + 4 * p.s, p.z);
    col.push(1, 0.82, 0.55);
    spark.push(p.x, p.y + JEWEL_Y * NORM * p.s, p.z);
    sparkCol.push(1, 0.9, 0.6);
  }
  ctx.scene.add(haloPoints(pos, col, 16, 0.55), haloPoints(spark, sparkCol, 3.5, 0.9));
  return spots;
}

/**
 * The hundred and eight's chörtens, the ridge walk's and the mountains' alike (the same chörten wherever you walk up to
 * one). Within 140 m (of their 96 m square's edge) in full, a mesh per square; beyond, the lighter copy (`far`: the same
 * from there, half the triangles), all of them in one mesh a quarter of the valley, its list of chörtens made again as
 * squares come near or go (a few draws for the far ones round the whole valley, not a few for every square: a phone's
 * draws are what it's short of). Their stone terraces, the same near and far: a mesh a quarter.
 */
let ridgeSpots: StupaSpot[] = [];
function placeChortens(ctx: WorldContext, spots: StupaSpot[]) {
  const near = stupaGeometries('ridge'), far = stupaGeometries('far'), mats = stupaMaterials(), PARTS = ['body', 'gold', 'emblem'] as const;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const matrix = (p: StupaSpot) => m.compose(v.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), sc.setScalar(p.s));
  const mesh = (geo: THREE.BufferGeometry, material: THREE.Material, list: StupaSpot[]) => {
    const im = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach((p, i) => im.setMatrixAt(i, matrix(p)));
    im.receiveShadow = true;
    im.computeBoundingSphere(); // (round all of them: kept so as its count changes)
    ctx.scene.add(im);
    return im;
  };
  // the near: a square's in full
  const squares = new Map<string, StupaSpot[]>();
  for (const p of spots) {
    const k = `${Math.floor(p.x / 96)},${Math.floor(p.z / 96)}`;
    (squares.get(k) ?? squares.set(k, []).get(k)!).push(p);
  }
  const sq = [...squares.values()].map((list) => {
    const c = new THREE.Vector3();
    for (const p of list) c.add(v.set(p.x, p.y + 5, p.z));
    c.divideScalar(list.length);
    const r = Math.max(...list.map((p) => Math.hypot(p.x - c.x, p.y + 5 - c.y, p.z - c.z))) + 8;
    const meshes = PARTS.map((k) => mesh(near[k], mats[k], list));
    for (const o of meshes) o.visible = false;
    return { list, c, r, meshes, near: false };
  });
  // the far: a quarter of the valley's, by bearing
  const quarter = (p: StupaSpot) => (Math.floor(((Math.atan2(p.x - BASIN.x, p.z - BASIN.z) + Math.PI) / (Math.PI / 2)) % 4) + 4) % 4;
  const quarters = [0, 1, 2, 3].map((k) => spots.filter((p) => quarter(p) === k)).filter((l) => l.length);
  for (const list of quarters) mesh(near.stone, mats.stone, list);
  const farMeshes = quarters.map((list) => ({ list, meshes: PARTS.map((k) => mesh(far[k], mats[k], list)) }));
  const refar = () => { // (each quarter's far mesh: its chörtens not in a near square)
    const isNear = new Set<StupaSpot>();
    for (const s of sq) if (s.near) for (const p of s.list) isNear.add(p);
    for (const f of farMeshes) {
      const list = f.list.filter((p) => !isNear.has(p));
      for (const im of f.meshes) {
        list.forEach((p, i) => im.setMatrixAt(i, matrix(p)));
        im.count = list.length;
        im.visible = list.length > 0;
        im.instanceMatrix.needsUpdate = true;
      }
    }
  };
  onEyeCheck((eye) => {
    let changed = false;
    for (const s of sq) {
      const nearNow = Math.hypot(s.c.x - eye.x, s.c.y - eye.y, s.c.z - eye.z) - s.r < 140;
      if (nearNow === s.near) continue;
      (s.near = nearNow), (changed = true);
      for (const o of s.meshes) o.visible = nearNow;
    }
    if (changed) refar();
  });
}

// ---------------------------------------------------------------------------------------------
// 一百零八塔: a hundred and eight chörtens round the valley, up on the mountains

/**
 * The plain chörten's material: its colours from its corners, and after dark lit as the others are, the whitewash
 * and the gold glowing warm in their own colours (floodlit from its foot: brightest low on the body), so the garland
 * of them shows round the whole valley at night.
 */
function plainStupaMaterial(flags = false, glow = flags ? 1 : 0.95) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: flags ? 0.9 : 0.82, side: flags ? THREE.DoubleSide : THREE.FrontSide });
  const level = { value: 0 }, nightLight = THREE.MeshStandardMaterial.prototype.onBeforeCompile;
  nightGlow.track((n) => (level.value = n));
  m.onBeforeCompile = (shader, renderer) => {
    nightLight.call(m, shader, renderer);
    shader.uniforms.uStupaLit = level;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vStupaY;').replace('#include <project_vertex>', '#include <project_vertex>\n\tvStupaY = transformed.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vStupaY;\nuniform float uStupaLit;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
	totalEmissiveRadiance += diffuseColor.rgb * vec3( 1.0, 0.85, 0.63 ) * uStupaLit * ${flags ? glow.toFixed(2) : `${glow.toFixed(2)} * step( -0.3, vStupaY )`};`);
  };
  m.customProgramCacheKey = () => (flags ? 'stupaFlagsLit' : 'stupaPlainLit') + glow.toFixed(2);
  return m;
}

/**
 * 一百零八塔: a hundred and eight white chörtens round the valley, up on the mountains, the ridge walk's own fifteen
 * among them: the rest in two rings, facing the temple, and the walk round them all (their places and the walk's
 * way: world/stupaWalk.ts). All the ridge's own chörten (placeChortens), on phones too: the walk goes up to them now.
 * Their flags are the ridge's (world/prayerFlags.ts), and so are the lanterns along their walk (world/lanterns.ts).
 */
export function buildMountainStupas(ctx: WorldContext) {
  const { stupas: spots, inner, outer, chains } = stupaWalkPlan(), own = ridgePlan().stupas, rng = mulberry32(1081);
  placeChortens(ctx, [...ridgeSpots, ...spots]); // (the ridge walk's own fifteen too: buildStupas, before)
  // The platforms: a block of concrete under each chörten that stands on a slope, a little wider at its foot than its
  // top, with a cap slab; all one mesh, lit after dark as the chörtens are.
  const CONCRETE = new THREE.Color(0xb7b3a8), solids: THREE.BufferGeometry[] = [];
  const tinted = (g: THREE.BufferGeometry, c: THREE.Color) => {
    const n = g.index ? g.toNonIndexed() : g, col = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
    n.deleteAttribute('uv');
    n.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return n;
  };
  for (const p of spots) {
    if (!p.raised) continue;
    const H = p.y - p.lo + 1.2, shade = CONCRETE.clone().multiplyScalar(0.92 + rng() * 0.12); // (its foot well into the ground)
    solids.push(tinted(new THREE.CylinderGeometry(p.half * Math.SQRT2, (p.half + 0.09 * H) * Math.SQRT2, H, 4, 1).rotateY(Math.PI / 4 + p.yaw).translate(p.x, p.y - 0.3 - H / 2, p.z), shade));
    solids.push(tinted(new THREE.BoxGeometry(p.half * 2 + 0.5, 0.34, p.half * 2 + 0.5).rotateY(p.yaw).translate(p.x, p.y - 0.15, p.z), shade.clone().multiplyScalar(1.08)));
  }
  // The walk (its way: world/stupaWalk.ts), walked on: a tread of pale gravel two metres wide, level across, on the
  // ground or a hand over it; under each edge a low wall of grey stone down into the ground (a hand's skirt where the
  // tread lies on the hill, a wall where it stands proud of it), a little wider at its foot. Its lanterns are the
  // ridge walk's (world/lanterns.ts). After dark the tread glows in their light.
  const PAVING = new THREE.Color(0xc4b596), STONE = new THREE.Color(0x9b9487);
  // (a mesh per 128 m square, as the chörtens: some 8 km of it round the valley, only what's in view drawn)
  const pieces = new Map<string, { pos: number[]; col: number[] }>(), W = WALK_HALF;
  let piece = { pos: [] as number[], col: [] as number[] };
  const quad = (a: number[], b: number[], c: number[], d: number[], col: THREE.Color) => {
    piece.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let v = 0; v < 6; v++) piece.col.push(col.r, col.g, col.b);
  };
  /** The ground as drawn or as walked at (x, z), whichever's lower (the wall's foot goes below both). */
  const under = (x: number, z: number) => Math.min(terrainHeight(x, z), coarseHeightAt(x, z));
  for (const c of chains) {
    const P = c.pts, n = P.length, last = c.closed ? n : n - 1;
    // (its edges at its tilt across: stupaWalk.ts tread)
    const edge = (p: WalkPoint, side: number, o = W) => [p.x + p.nx * side * o, p.y + p.t * side * o, p.z + p.nz * side * o];
    const foot = (p: WalkPoint, side: number) => { const [x, y, z] = edge(p, side), g = under(x, z) - 0.3, o = W + Math.min(0.6, 0.12 * Math.max(0, y - g)); return [p.x + p.nx * side * o, Math.min(g, y - 0.25), p.z + p.nz * side * o]; };
    for (let i = 0; i < last; i++) {
      const a = P[i], b = P[(i + 1) % n], tone = STONE.clone().multiplyScalar(0.9 + rng() * 0.16), key = `${Math.floor(a.x / 128)},${Math.floor(a.z / 128)}`;
      piece = pieces.get(key) ?? pieces.set(key, { pos: [], col: [] }).get(key)!;
      quad(edge(a, 1), edge(b, 1), edge(b, -1), edge(a, -1), PAVING);
      quad(edge(a, -1), edge(b, -1), foot(b, -1), foot(a, -1), tone); // (each edge's wall, facing out)
      quad(edge(b, 1), edge(a, 1), foot(a, 1), foot(b, 1), tone);
    }
  }
  // its ground: up on the mountain, the tread's where it runs and the ground as drawn between (in place of the smooth
  // ground: what's seen is what's walked on); in the valley, where a way up starts, the tread over the meadow
  const all = [-TERRAIN_SIZE / 2, TERRAIN_SIZE / 2, -TERRAIN_SIZE / 2, TERRAIN_SIZE / 2] as const;
  ctx.ground.addSurface(...all, mountainGround, true);
  ctx.ground.addSurface(...all, walkHeight);
  if (solids.length) {
    const g = mergeGeometries(solids);
    g.computeVertexNormals();
    chipKeeps(g); // (a phone lets its page copy go once drawn: core/phoneMemory.ts)
    const mesh = new THREE.Mesh(g, plainStupaMaterial(false, 0.3)); // (dimmer than the chörtens they carry: those stay the shapes you see)
    mesh.name = 'mountain-stupa-platforms';
    mesh.receiveShadow = true;
    ctx.scene.add(mesh);
  }
  const paved = plainStupaMaterial(true, 0.5);
  (paved.polygonOffset = true), (paved.polygonOffsetFactor = -2), (paved.polygonOffsetUnits = -4); // (far off, never flickering into the ground under it)
  for (const { pos, col } of pieces.values()) {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    chipKeeps(g); // (a phone lets its page copy go once drawn: core/phoneMemory.ts)
    const mesh = new THREE.Mesh(g, paved);
    mesh.name = 'mountain-stupa-walk';
    mesh.receiveShadow = true;
    ctx.scene.add(mesh);
  }
  if (import.meta.env.DEV) console.log(`[stupas] ${spots.length + own.length} of 108: the ridge walk's own ${own.length}, ${inner.length} in the inner ring and ${outer.length} in the outer (${spots.filter((p) => p.raised).length} on concrete platforms); their walk ${chains.length} ways, ${Math.round(chains.reduce((s, c) => s + c.pts.length * 1.5, 0))} m`);
  return spots;
}
