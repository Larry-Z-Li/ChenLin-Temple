import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { lerp, mulberry32, range, smoothstep } from '../core/math';
import { canvasTexture, glowTexture } from '../core/textures';
import { ridgePlan } from '../world/ridgeWalk';
import { BASIN, STUPA_RIDGE, WATERFALL, caveFallsLocal } from '../config/layout';
import { occupied } from '../world/caveFalls';
import { isTouchDevice } from '../config/settings';
import { nearestRiver, riverHalfWidth } from '../world/stream';
import { riverLevelAt, terrainHeight } from '../world/terrain';
import { mat } from './materials';
import { haloPoints, nightGlow } from '../world/nightGlow';
import { addLampAt } from '../world/lightPool';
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

/** Height of the chörten as built, metres; callers scale from this. */
export const STUPA_H = 9.9;
const TOP = 12.3; // finial tip, du
const NORM = STUPA_H / TOP;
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
function windowParts(cx: number, design: number, full: boolean) {
  const W = 0.8, H = 2.0, y0 = 0.72;
  const proud = (w: number, h: number, depth: number, y: number, p: BoxPaint) => paintedBox(w, h, depth + 0.06, p).translate(cx, y + h / 2, (depth - 0.06) / 2);
  const parts: THREE.BufferGeometry[] = [];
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
function emblemGeometry(seg: number) {
  const H = 1.72, W = H * (170 / 231), y0 = 0.08, off = 1.55 * (1 - Math.cos(Math.PI / seg)) + 0.02;
  const rRef = bumpaR(y0 + H / 2) + off;
  const quads: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 4; k++) {
    const g = new THREE.PlaneGeometry(1, 1, 8, 10);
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

type Detail = 'full' | 'lite' | 'ridge';
const geoCache = new Map<Detail, ReturnType<typeof buildGeometries>>();
/** `full` for the great stupa and 多寶塔; `lite` (plainer windows, fewer segments) for the many small ones; `ridge` is `lite` with a plainer gold spire (the rings as one cone), for the ridge's. */
function stupaGeometries(detail: Detail) {
  let g = geoCache.get(detail);
  if (!g) geoCache.set(detail, (g = buildGeometries(detail === 'full', detail === 'ridge')));
  return g;
}

function buildGeometries(full: boolean, ridge = false) {
  const seg = full ? 36 : 20, ringSeg = ridge ? 6 : full ? 20 : 12;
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
    for (let i = 0; i < 3; i++) for (const p of windowParts((i - 1) * 1.75, i, full)) body.push(p.translate(0, 0, 3.0).rotateY((k * Math.PI) / 2));

  // the gold: thirteen rings on a lotus seat, the parasol with its hangings, moon, sun and jewel
  const gold: THREE.BufferGeometry[] = [disc(0.62, 0.7, 0.1, 9.27, ringSeg), disc(0.12, 0.24, 1.72, 9.37, 10)];
  if (ridge) gold.push(new THREE.CylinderGeometry(0.2, 0.55, 1.69, 6, 1, true).translate(0, 9.37 + 1.69 / 2, 0)); // (the thirteen rings, as one cone)
  else
    for (let i = 0; i < 13; i++) {
      const r = lerp(0.6, 0.27, i / 12);
      gold.push(disc(r * 0.8, r, 0.085, 9.37 + i * 0.13, ringSeg));
    }
  gold.push(disc(0.74, 0.74, 0.09, 11.07, ringSeg), new THREE.ConeGeometry(0.76, 0.3, ringSeg).translate(0, 11.31, 0));
  const hangings = full ? 16 : 8;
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
    emblem: scaled(merge(emblemGeometry(seg))),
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
  // Placed by the ridge plan; they stand on its level terrace (the stone foundation covers any edge).
  const spots: StupaSpot[] = ridgePlan().stupas.map((p) => {
    let y = terrainHeight(p.x, p.z);
    for (let k = 0; k < 12; k++) y = Math.max(y, terrainHeight(p.x + Math.cos(k * 0.5236) * 3.1 * p.s, p.z + Math.sin(k * 0.5236) * 3.1 * p.s));
    return { ...p, y: y + 0.05 };
  });

  const geos = stupaGeometries('ridge'), mats = stupaMaterials();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  // (the ridge runs round the whole valley: one mesh per 96 m square, so those behind you or far off aren't drawn)
  const squares = new Map<string, StupaSpot[]>();
  for (const p of spots) {
    const k = `${Math.floor(p.x / 96)},${Math.floor(p.z / 96)}`;
    (squares.get(k) ?? squares.set(k, []).get(k)!).push(p);
  }
  for (const list of squares.values())
    for (const key of ['stone', 'body', 'gold', 'emblem'] as const) {
      const mesh = new THREE.InstancedMesh(geos[key], mats[key], list.length);
      list.forEach((p, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.s, p.s, p.s))));
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      ctx.scene.add(mesh);
    }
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

// ---------------------------------------------------------------------------------------------
// 一百零八塔: a hundred and eight chörtens round the valley, up on the mountains

/**
 * A hundred and eight in all, the ridge walk's own (the ones the start screen walks behind) counted among them: the
 * rest stand in two rings round the valley, an inner one on the slopes the ridge walk leaves free and an outer one
 * deeper in the mountains all the way round (above the ridge walk's, in the west). `inner`, `outer`: each ring's band,
 * metres from the valley's middle; `gap`: the least between any two of them.
 */
const RING = { total: 108, inner: [318, 372], outer: [412, 466], gap: 32, ownGap: 28, seed: 1080 };

/**
 * The plain chörten, for the ones nobody walks up to (some 450 triangles, one mesh, its colours in its corners, no
 * picture): a deep stone footing (they stand on slopes), the white body with its three windows a side, the red
 * cornice, four steps, the vase dome with the Kalachakra's niche on each side, the harmika, the gold spire, parasol
 * and jewel. In the stupa's design units (the body 6 across), scaled as the others are.
 */
function plainStupaGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, hex: number) => {
    const n = (g.index ? g.toNonIndexed() : g), c = new THREE.Color(hex), col = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
    n.deleteAttribute('uv');
    n.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(n);
  };
  const slab = (w: number, h: number, y: number) => new THREE.BoxGeometry(w, h, w).translate(0, y + h / 2, 0);
  const WHITE = 0xf2eee5, RED = 0x8a2a1e, STONE = 0xb4ad9f, GOLD = 0xd8a93e, BLUE = 0x23509c;
  add(slab(6.7, 6, -6), STONE); // the footing, down into the slope
  add(slab(6, 3.4, 0), WHITE); // the body (the others' proportions: the windows are theirs too)
  add(slab(6.4, 0.68, 3.4), RED); // the cornice
  [5.3, 4.65, 4.0, 3.35].forEach((w, i) => add(slab(w, 0.5, 4.08 + i * 0.5), WHITE));
  add(new THREE.CylinderGeometry(1.62, 1.62, 0.12, 10).translate(0, 6.08 + 0.06, 0), RED);
  add(new THREE.LatheGeometry([[1.36, 0], [1.47, 1.0], [1.55, 1.66], [1.38, 2.1], [0.9, 2.36], [0, 2.46]].map(([r, y]) => new THREE.Vector2(r, y)), 10).translate(0, BUMPA_Y, 0), WHITE);
  add(slab(1.2, 0.75, 8.5), WHITE);
  add(new THREE.CylinderGeometry(0.2, 0.62, 1.8, 8).translate(0, 9.27 + 0.9, 0), GOLD);
  add(new THREE.CylinderGeometry(0.75, 0.75, 0.14, 8).translate(0, 11.1, 0), GOLD);
  add(new THREE.OctahedronGeometry(0.3, 0).scale(1, 1.6, 1).translate(0, 11.9, 0), GOLD);
  // Each side: its three windows (a red frame round a coloured pane, a gold lintel: flat colours, no picture), and on
  // the dome the Kalachakra's niche (a gold flame arch, a blue ground, the emblem a red and gold mark). Flat panels a
  // hand proud of the wall, their pieces side by side (not laid over each other: far off, layers would flicker).
  const quad = (w: number, h: number, x: number, y: number, z: number) => new THREE.PlaneGeometry(w, h).translate(x, y + h / 2, z);
  const arch = (w: number, h: number, peak: number) => {
    const sh = new THREE.Shape();
    sh.moveTo(-w / 2, 0), sh.lineTo(w / 2, 0), sh.lineTo(w / 2, h), sh.quadraticCurveTo(w / 2, h + peak * 0.6, 0, h + peak), sh.quadraticCurveTo(-w / 2, h + peak * 0.6, -w / 2, h), sh.closePath();
    return new THREE.ShapeGeometry(sh, 4);
  };
  const PANES = [0x23509c, 0xb8392b, 0x2c7a4c];
  for (let k = 0; k < 4; k++) {
    const side: [THREE.BufferGeometry, number][] = [];
    for (let i = 0; i < 3; i++) {
      const cx = (i - 1) * 1.75, W = 0.8, H = 2.0, y0 = 0.72, f = 0.14, z = 3.0 + 0.28;
      side.push([quad(W - 2 * f, H - 2 * f, cx, y0 + f, z), PANES[i]], [quad(W, f, cx, y0, z), RED], [quad(W, f, cx, y0 + H - f, z), RED]);
      for (const sx of [-1, 1]) side.push([quad(f, H - 2 * f, cx + (sx * (W - f)) / 2, y0 + f, z), RED]);
      side.push([quad(W + 0.32, 0.26, cx, y0 + H, z), GOLD]);
    }
    const ny = BUMPA_Y + 0.1, nz = 1.62;
    side.push([arch(1.3, 1.05, 0.62).translate(0, ny, nz), GOLD], [arch(0.98, 0.9, 0.5).translate(0, ny + 0.14, nz + 0.26), BLUE]);
    side.push([quad(0.3, 0.62, 0, ny + 0.42, nz + 0.52), 0xb8392b], [quad(0.5, 0.16, 0, ny + 0.2, nz + 0.52), GOLD]);
    for (const [g, hex] of side) add(g.rotateY((k * Math.PI) / 2), hex);
  }
  const g = mergeGeometries(parts).scale(NORM, NORM, NORM);
  g.computeVertexNormals();
  return g;
}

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
 * among them: the rest in two rings well apart (RING), each on the best and flattest knoll near its own bearing (the
 * strings wandering in and out as the ridges do), facing the temple. The outer ring's west, above the ridge walk, is
 * built in full; on a phone the rest, which nobody comes near, are the plain chörten.
 */
export function buildMountainStupas(ctx: WorldContext) {
  const rng = mulberry32(RING.seed), own = ridgePlan().stupas, count = RING.total - own.length;
  const clear = (x: number, z: number) => {
    if (Math.hypot(x - WATERFALL.x, z - WATERFALL.z) < 40 || nearestRiver(x, z).d < 18) return false;
    const [lx, lz] = caveFallsLocal(x, z);
    return !(Math.hypot(lx, lz + 20) < 60 && occupied(lx, lz, 8));
  };
  /** `lo`: the lowest ground under its platform; `half`: the platform's half width; `raised`: it stands on one. */
  type Spot = StupaSpot & { west: boolean; lo: number; half: number; raised: boolean };
  const spots: Spot[] = [];
  /** Room for one here: a good gap from every other, and from the ridge walk's own. */
  const room = (x: number, z: number) => spots.every((o) => Math.hypot(o.x - x, o.z - z) >= RING.gap) && own.every((o) => Math.hypot(o.x - x, o.z - z) >= RING.ownGap);
  /** How far the ground falls across a platform's width here, m. */
  const relief = (x: number, z: number) => {
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 8; k++) { const h = terrainHeight(x + Math.cos(k * 0.785) * 5.5, z + Math.sin(k * 0.785) * 5.5); (lo = Math.min(lo, h)), (hi = Math.max(hi, h)); }
    return hi - lo;
  };
  // The inner ring runs from the ridge walk's one end round the north, east and south to its other (the walk's own
  // chörtens are that ring's west); the outer one all the way round. So many to each as its length, evenly along it,
  // each on the best knoll of its band near its own bearing (the string wandering in and out as the ridges do).
  const PAD = 0.14, mid = (b: number[]) => (b[0] + b[1]) / 2;
  const innerFrom = STUPA_RIDGE.bearingTo + PAD, innerArc = Math.PI * 2 - (STUPA_RIDGE.bearingTo - STUPA_RIDGE.bearingFrom) - 2 * PAD;
  const nInner = Math.round((count * innerArc * mid(RING.inner)) / (innerArc * mid(RING.inner) + Math.PI * 2 * mid(RING.outer)));
  const string = (n: number, from: number, arc: number, [r0, r1]: number[], outer: boolean) => {
    const step = arc / n, list: Spot[] = [];
    let prev: number | null = null;
    for (let i = 0; i < n; i++) {
      const az0 = from + (i + 0.5) * step;
      for (let tries = 0; tries < 40; tries++) {
        const az = az0 + (tries ? range(rng, -0.42, 0.42) : range(rng, -0.14, 0.14)) * step;
        const at = (r: number): [number, number] => [BASIN.x + Math.sin(az) * r, BASIN.z + Math.cos(az) * r];
        let best = -Infinity, bestR = r0;
        for (let r = r0; r <= r1; r += 3) {
          const p = at(r);
          if (!clear(...p) || !room(...p)) continue;
          // (the best knoll: the highest, the general rise outward discounted, and the flatter the better: less concrete under it)
          const score = terrainHeight(...p) - 0.3 * r - 1.6 * relief(...p);
          if (score > best) (best = score), (bestR = r);
        }
        if (best === -Infinity) continue;
        let r: number = Math.min(r1, Math.max(r0, prev === null || tries ? bestR : lerp(prev, bestR, 0.6) + range(rng, -5, 5)));
        if (!clear(...at(r)) || !room(...at(r)) || relief(...at(r)) > relief(...at(bestR)) + 2.5) r = bestR; // (not off its knoll onto a cliff)
        if (relief(...at(r)) > 6 && tries < 30) continue; // (a cliff's edge: somewhere else near)
        const [x, z] = at(r), s = range(rng, 1.15, 1.45), b = Math.atan2(Math.sin(az), Math.cos(az));
        const p: Spot = { x, z, y: 0, yaw: Math.atan2(BASIN.x - x, BASIN.z - z) + range(rng, -0.2, 0.2), s, west: outer && b > STUPA_RIDGE.bearingFrom - 0.08 && b < STUPA_RIDGE.bearingTo + 0.08, lo: 0, half: 0, raised: false };
        spots.push(p), list.push(p);
        prev = r;
        break;
      }
    }
    return list;
  };
  const inner = string(nInner, innerFrom, innerArc, RING.inner, false), outer = string(count - nInner, -Math.PI, Math.PI * 2, RING.outer, true);
  /** Each to the next, along its own ring (the outer one closed). */
  const pairs: [Spot, Spot][] = [...inner.slice(1).map((p, i): [Spot, Spot] => [inner[i], p]), ...outer.map((p, i): [Spot, Spot] => [p, outer[(i + 1) % outer.length]])];
  // Where each stands. On a steep slope the lowest ground under it left its uphill side in the hill (a gorge's wall
  // swallowed half of one): there it stands on a platform of concrete instead, level with the highest ground under its
  // walls, so nothing of it is buried, the concrete going down to the lowest ground under the platform.
  for (const p of spots) {
    const { x, z, s } = p, cy = Math.cos(p.yaw), sy = Math.sin(p.yaw);
    let y = Infinity;
    for (let k = 0; k < 8; k++) y = Math.min(y, terrainHeight(x + Math.cos(k * 0.785) * 2.6 * s, z + Math.sin(k * 0.785) * 2.6 * s));
    y += 1.2 * s;
    p.half = 3.35 * NORM * s + 1.1;
    let hi = terrainHeight(x, z);
    p.lo = hi;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const at = (k: number) => terrainHeight(x + (u * cy + v * sy) * k, z + (-u * sy + v * cy) * k);
      hi = Math.max(hi, at(3.05 * NORM * s)); // (under the body's walls)
      p.lo = Math.min(p.lo, at(p.half));
    }
    p.raised = hi + 0.25 > y;
    p.y = p.raised ? hi + 0.25 : y;
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const place = (mesh: THREE.InstancedMesh, list: StupaSpot[]) => {
    list.forEach((p, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.s, p.s, p.s))));
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    ctx.scene.add(mesh);
    return mesh;
  };
  // The west's, above the ridge walk, are seen from close by (from the walk, and from the halls under it): they are
  // the ridge's own chörten, windows, cornice, emblem and all (its stone terrace runs deep enough for a slope); a mesh per
  // 96 m square, as the ridge's are, so those out of view aren't drawn.
  // (On a computer all of them are: side by side at night the plain ones and the west's were plainly two different
  // things. A phone keeps the plain chörten for the rest: it hasn't the triangles to spare.)
  const west = spots.filter((p) => p.west || !isTouchDevice), far = spots.filter((p) => !p.west && isTouchDevice);
  const geos = stupaGeometries('ridge'), mats = stupaMaterials();
  const squares = new Map<string, StupaSpot[]>();
  for (const p of west) {
    const k = `${Math.floor(p.x / 96)},${Math.floor(p.z / 96)}`;
    (squares.get(k) ?? squares.set(k, []).get(k)!).push(p);
  }
  for (const list of squares.values()) for (const key of ['stone', 'body', 'gold', 'emblem'] as const) place(new THREE.InstancedMesh(geos[key], mats[key], list.length), list);
  // The rest, round the north, east and south, nobody comes near: the plain chörten, all one draw (its bounds the
  // whole valley's: never out of view as a whole, never culled by distance).
  if (far.length) place(new THREE.InstancedMesh(plainStupaGeometry(), plainStupaMaterial(), far.length), far).name = 'mountain-stupas';
  // Top to top, a line of prayer flags from each to the next, all the way round: the hundred and eight strung as one
  // garland. Each line hangs in a shallow curve from parasol to parasol, a flag every metre and a half in the five
  // colours, in order (one mesh for them all; the cord itself is too fine to see from the valley, so isn't drawn).
  {
    const FLAGS = [0x2f5fb8, 0xf4f1e8, 0xc8312b, 0x2f8a4c, 0xe8b91e].map((c) => new THREE.Color(c));
    const pos: number[] = [], col: number[] = [];
    const top = (p: StupaSpot) => new THREE.Vector3(p.x, p.y + 11.05 * NORM * p.s, p.z);
    let n = 0;
    pairs.forEach(([p, next]) => {
      const a = top(p), b = top(next), len = a.distanceTo(b);
      if (len > 90 || len < 4) return; // (across the waterfall's ravine, say: no line)
      const count = Math.max(3, Math.round(len / 1.5)), sag = len * 0.07, w = (len / count) * 0.36, h = 0.95;
      const dir = b.clone().sub(a).setY(0).normalize();
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count, c = a.clone().lerp(b, t);
        c.y -= sag * 4 * t * (1 - t);
        const c0 = FLAGS[n++ % FLAGS.length], x0 = c.x - dir.x * w, z0 = c.z - dir.z * w, x1 = c.x + dir.x * w, z1 = c.z + dir.z * w;
        pos.push(x0, c.y, z0, x1, c.y, z1, x1, c.y - h, z1, x0, c.y, z0, x1, c.y - h, z1, x0, c.y - h, z0);
        for (let v = 0; v < 6; v++) col.push(c0.r, c0.g, c0.b);
      }
    });
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    chipKeeps(geo); // (a phone lets its page copy go once drawn: core/phoneMemory.ts)
    const flags = new THREE.Mesh(geo, plainStupaMaterial(true)); // (lit after dark as the chörtens are: the garland shows all the way round, as the ridge walk's lights do in the west)
    flags.name = 'mountain-stupa-flags';
    ctx.scene.add(flags);
  }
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
  // The walk: a way from each to the next along both rings, and from the inner ring's two ends up to the outer one, as
  // if you could walk the hundred and eight (nobody can: it's for the eye). A footpath of pale gravel a couple of
  // metres wide that hugs the ground: laid on the slope as it lies, down into each fold of the hill and up again, no
  // kerb or wall to it, wandering a little, over a river on a slab. It passes beside each chörten, never into it: along
  // the edge of its platform, on the side where the hill stands highest (so the way is about level with the platform:
  // behind it, mostly, the hill rising from the valley). A lamp on a post every six metres or so. After dark the path
  // glows in its lamps' light and each lamp shows as a point of light, however far off: the walk reads from the
  // valley as strings of lights round the mountains.
  const PAVING = new THREE.Color(0xc4b596), POST = new THREE.Color(0x4a4640), LAMP = new THREE.Color(0xffe2a6);
  const walk: number[] = [], walkCol: number[] = [], lamps: number[] = [], W = 1.0, STEP = 1.5;
  const quad = (a: number[], b: number[], c: number[], d: number[], col: THREE.Color) => {
    walk.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let v = 0; v < 6; v++) walkCol.push(col.r, col.g, col.b);
  };
  type Row = { x: number; y: number; z: number; nx: number; nz: number };
  /** The ground's level for the tread at (x, z), `n` its normal across: the highest under it, or over the water on a slab. */
  const tread = (x: number, z: number, nx: number, nz: number) => {
    let y = Math.max(terrainHeight(x, z), terrainHeight(x + nx * W, z + nz * W), terrainHeight(x - nx * W, z - nz * W)) + 0.14;
    const q = nearestRiver(x, z), hw = riverHalfWidth(q.def, q.s);
    if (q.d < hw + 2.5) y = Math.max(y, riverLevelAt(q.def, q.s, x, z) + 0.7);
    return y;
  };
  const lamp = (x: number, y: number, z: number) => {
    solids.push(tinted(new THREE.BoxGeometry(0.14, 1.25, 0.14).translate(x, y + 0.6, z), POST));
    solids.push(tinted(new THREE.BoxGeometry(0.34, 0.3, 0.34).translate(x, y + 1.38, z), LAMP));
    lamps.push(x, y + 1.4, z);
  };
  /** The path laid along `rows`: on the ground as it lies, its middle and both edges each at the ground's own height there. */
  const pave = (rows: Row[]) => {
    const on = (r: Row, o: number) => {
      const x = r.x + r.nx * o, z = r.z + r.nz * o, q = nearestRiver(x, z), wet = q.d < riverHalfWidth(q.def, q.s) + 1.5;
      return [x, wet ? Math.max(terrainHeight(x, z) + 0.12, riverLevelAt(q.def, q.s, x, z) + 0.5) : terrainHeight(x, z) + 0.12, z];
    };
    let a = [on(rows[0], W), on(rows[0], 0), on(rows[0], -W)];
    for (let k = 1; k < rows.length; k++) {
      const c = [on(rows[k], W), on(rows[k], 0), on(rows[k], -W)];
      quad(a[0], c[0], c[1], a[1], PAVING), quad(a[1], c[1], c[2], a[2], PAVING);
      a = c;
    }
  };
  /** In a chörten's own frame: `u` m to its right, `v` m out in front of it (the valley's side). */
  const front = (p: Spot, u: number, v: number): [number, number] => [p.x + Math.cos(p.yaw) * u + Math.sin(p.yaw) * v, p.z - Math.sin(p.yaw) * u + Math.cos(p.yaw) * v];
  /** Where the walk passes each: `out` m in front of its middle (behind it, if less than nothing), from `side` m to its left to as far to its right. */
  const passes = new Map<Spot, { out: number; side: number }>(spots.map((p) => {
    const out = p.half + 0.3 + W, side = p.half + 1.7, n: [number, number] = [Math.sin(p.yaw), Math.cos(p.yaw)];
    const level = (v: number) => [-1, 0, 1].reduce((sum, k) => sum + tread(...front(p, k * side * 0.6, v), ...n), 0) / 3;
    // (the side whose ground is nearer the level it stands at: the higher, for one on a platform)
    return [p, { out: Math.abs(level(-out) - p.y) < Math.abs(level(out) - p.y) - 0.3 ? -out : out, side }];
  }));
  const pass = (p: Spot) => passes.get(p)!;
  /** The end of its landing nearer (x, z). */
  const corner = (p: Spot, x: number, z: number) => {
    const { out, side } = pass(p), a = front(p, -side, out), b = front(p, side, out);
    return Math.hypot(a[0] - x, a[1] - z) < Math.hypot(b[0] - x, b[1] - z) ? a : b;
  };
  /** Off every platform: a point of the walk that has strayed onto one is put out past its nearest edge. */
  const keepOff = (x: number, z: number): [number, number] => {
    for (const p of spots) {
      if (Math.abs(p.x - x) > 14 || Math.abs(p.z - z) > 14) continue;
      const dx = x - p.x, dz = z - p.z, u = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw), v = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw), k = p.half + 0.3 + W;
      if (Math.abs(u) >= k || Math.abs(v) >= k) continue;
      return Math.abs(v) > Math.abs(u) ? front(p, u, Math.sign(v) * k) : front(p, Math.sign(u || 1) * k, v);
    }
    return [x, z];
  };
  // beside each: the landing along its platform's edge, a lamp at the middle of its far side
  for (const p of spots) {
    const { out, side } = pass(p), n = Math.ceil((2 * side) / STEP), [nx, nz] = [Math.sin(p.yaw), Math.cos(p.yaw)];
    const rows = Array.from({ length: n + 1 }, (_, k) => { const [x, z] = front(p, -side + (2 * side * k) / n, out); return { x, z, y: tread(x, z, nx, nz), nx, nz }; });
    pave(rows);
    lamp(...((): [number, number, number] => { const [x, z] = front(p, 0, out + Math.sign(out) * (W + 0.15)); return [x, terrainHeight(x, z), z]; })());
  }
  // and from each landing's end to the next one's
  const nearestOuter = (p: Spot) => outer.reduce((b, o) => (Math.hypot(o.x - p.x, o.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? o : b));
  const ways: [Spot, Spot][] = [...pairs, ...(inner.length ? [[inner[0], nearestOuter(inner[0])], [inner[inner.length - 1], nearestOuter(inner[inner.length - 1])]] as [Spot, Spot][] : [])];
  ways.forEach(([p, b], i) => {
    const [x0, z0] = corner(p, b.x, b.z), [x1, z1] = corner(b, p.x, p.z), len = Math.hypot(x1 - x0, z1 - z0);
    if (len > 150 || len < 3) return; // (across the waterfall's gorge: no way)
    const dx = (x1 - x0) / len, dz = (z1 - z0) / len, n = Math.ceil(len / STEP), bend = (rng() - 0.5) * Math.min(7, len * 0.2), phase = rng() * 6;
    const rows: Row[] = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n, off = Math.sin(t * Math.PI) * (bend + 1.6 * Math.sin(t * 9 + phase)); // (bowing off the straight line, and back at each chörten)
      const [x, z] = k && k < n ? keepOff(x0 + dx * len * t - dz * off, z0 + dz * len * t + dx * off) : [k ? x1 : x0, k ? z1 : z0];
      rows.push({ x, z, y: tread(x, z, -dz, dx), nx: -dz, nz: dx });
    }
    pave(rows);
    let since = 3;
    for (let k = 1; k < rows.length - 1; k++) {
      since += STEP;
      if (since < 6) continue;
      since = 0;
      const r = rows[k], side = (i + (k >> 2)) % 2 ? 1 : -1, x = r.x + r.nx * side * (W + 0.15), z = r.z + r.nz * side * (W + 0.15);
      lamp(x, Math.max(terrainHeight(x, z), r.y - 0.14), z);
    }
  });
  if (solids.length) {
    const g = mergeGeometries(solids);
    g.computeVertexNormals();
    chipKeeps(g); // (a phone lets its page copy go once drawn: core/phoneMemory.ts)
    const mesh = new THREE.Mesh(g, plainStupaMaterial(false, 0.3)); // (dimmer than the chörtens they carry: those stay the shapes you see)
    mesh.name = 'mountain-stupa-platforms';
    mesh.receiveShadow = true;
    ctx.scene.add(mesh);
  }
  if (walk.length) {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(walk, 3)).setAttribute('color', new THREE.Float32BufferAttribute(walkCol, 3));
    g.computeVertexNormals();
    chipKeeps(g); // (a phone lets its page copy go once drawn: core/phoneMemory.ts)
    const paved = plainStupaMaterial(true, 0.5);
    (paved.polygonOffset = true), (paved.polygonOffsetFactor = -2), (paved.polygonOffsetUnits = -4); // (it lies a hand above the ground: far off, never flickering into it)
    const mesh = new THREE.Mesh(g, paved);
    mesh.name = 'mountain-stupa-walk';
    mesh.receiveShadow = true;
    ctx.scene.add(mesh);
    // the lamps: points of light that never shrink below a few pixels, so they show from the far side of the valley
    const lg = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3));
    const lm = new THREE.PointsMaterial({ map: glowTexture(), color: 0xffd08a, size: 1.7, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    lm.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );', 'if ( isPerspective ) gl_PointSize = clamp( gl_PointSize * ( scale / - mvPosition.z ), 3.2, 46.0 );');
    };
    const points = new THREE.Points(lg, lm);
    points.name = 'mountain-stupa-lamps';
    points.visible = false;
    nightGlow.track((n) => {
      lm.opacity = 0.95 * n;
      points.visible = n > 0.02;
    });
    ctx.scene.add(points);
  }
  if (import.meta.env.DEV) console.log(`[stupas] ${spots.length + own.length} of ${RING.total}: the ridge walk's own ${own.length}, ${inner.length} in the inner ring and ${outer.length} in the outer (${west.length} of them the west's, in full; ${spots.filter((p) => p.raised).length} on concrete platforms; ${lamps.length / 3} lamps along their walk)`);
  return spots;
}
