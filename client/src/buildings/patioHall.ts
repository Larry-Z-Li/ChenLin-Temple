import * as THREE from 'three';
import { canvasTexture } from '../core/textures';
import { irimoyaRoof, roofTexture, shojiTexture } from './japaneseRoof';
import { box, mat } from './materials';

/**
 * 小堂: a small long hall, after a shrine's kagura hall, open to the view. A timber floor raised on short posts, the
 * hall as big as it (no veranda round it, no railing), a step up along each long side; its long sides open between
 * posts (no walls, no doors): the front only its two corner posts and a long beam over the whole of it (nothing
 * between its sitters and the view), the back posts two metres or so apart; its short ends walled (boards to the
 * waist, white plaster over them, framed in timber); a boarded ceiling (the camera stops at it); a 入母屋 roof of terracotta
 * barrel tile, its corners turned up, a small gable (千鳥破風) over its front and a hanging ornament (懸魚) under each gable's peak.
 * Or (`shed`) taller, under a 片流れ roof: one slope of the same tile, high over its open front and falling to its back, so
 * those sitting in it see the sky over the view; its back as open as its front (its corner posts and a beam over it), and
 * its ends too (no panels: its four corner posts, and a beam along the slope over each end).
 *
 * Built in its own frame: x along it (`len` m), +z its front (`deep` m across), y up from what it stands on (its stone
 * base's top). The pieces are plain meshes (the world's static merge folds them together: a dozen draw calls a hall).
 */
export const HALL_FLOOR = 0.4;
const DOOR = 1.82, HEAD = HALL_FLOOR + 2.47, EAVE = HALL_FLOOR + 2.62, ROOF_H = 2.1, OVER_X = 1.0, OVER_Z = 1.05;
/** The shed roof's head beams (the ceiling's height) over its front posts and its back ones. */
const SHED_FRONT = HALL_FLOOR + 7.4, SHED_BACK = HALL_FLOOR + 5.2;
/** A shed-roofed hall's (`deep` m across) tiles' height over its base, `z` across it (+: toward its front). */
export const shedRoofTop = (deep: number, z: number) => { const za = deep / 2 - 0.17; return SHED_BACK + ((SHED_FRONT - SHED_BACK) * (z + za)) / (2 * za) + 0.18; };
const TILE_W = 0.38, TILE_L = 0.5; // (as japaneseRoof.ts: the tiles' channels across, courses down)

let M: ReturnType<typeof materials> | null = null;
function materials() {
  const boards = canvasTexture(64, 64, (g) => { // (floorboards along the hall, four to the texture)
    g.fillStyle = '#7b5d41';
    g.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 16) {
      g.fillStyle = `rgba(${y % 32 ? '96,72,50' : '112,86,60'},0.6)`;
      g.fillRect(0, y + 1, 64, 14);
      g.fillStyle = 'rgba(38,26,16,0.7)';
      g.fillRect(0, y, 64, 1.2);
    }
  });
  boards.wrapS = boards.wrapT = THREE.RepeatWrapping;
  const rafters = canvasTexture(32, 32, (g) => { // (one rafter to the texture's width, the boards over them dark)
    g.fillStyle = '#2f241b';
    g.fillRect(0, 0, 32, 32);
    g.fillStyle = '#5c4632';
    g.fillRect(9, 0, 13, 32);
    g.fillStyle = '#6e563e';
    g.fillRect(10, 0, 4, 32);
  });
  rafters.wrapS = rafters.wrapT = THREE.RepeatWrapping;
  return {
    roof: new THREE.MeshStandardMaterial({ map: roofTexture('barrel', 0xdcac70), roughness: 0.66, side: THREE.DoubleSide }), // (barrel tile, a warm orange, brighter than the greyish one before it (asked for: it was a bright terracotta, then grey, then a greyish orange too dull): the niches' halls and the falls' terrace hall alike)
    under: new THREE.MeshStandardMaterial({ map: rafters, roughness: 0.95, side: THREE.BackSide }),
    ceiling: new THREE.MeshStandardMaterial({ map: rafters, roughness: 0.95 }),
    floor: new THREE.MeshStandardMaterial({ map: boards, roughness: 0.75 }),
    shoji: new THREE.MeshStandardMaterial({ map: shojiTexture(), roughness: 0.9 }),
    gable: mat(0x6b4f38, { roughness: 0.85, side: THREE.DoubleSide }),
    edge: mat(0x3b2d22, { roughness: 0.8, side: THREE.DoubleSide }),
    post: mat(0x6e5139, { roughness: 0.72 }),
    dark: mat(0x2a211a, { roughness: 1 }),
    plaster: mat(0xebe5d6, { roughness: 0.95 }),
    rail: mat(0x5f4b3a, { roughness: 0.75 }),
    cap: mat(0xa8784e, { roughness: 0.66 }), // (the capping tiles, a shade darker than the roof's)
  };
}

/** A quad over x −w…w, from z `z0` to `z1`, at height `y(z)`, facing up or down; its texture `tw` m across, `tl` m along its slope (from z1's edge). */
function slope(w: number, z0: number, z1: number, y: (z: number) => number, tw: number, tl: number, up: boolean) {
  const A = [-w, y(z0), z0], B = [w, y(z0), z0], C = [w, y(z1), z1], D = [-w, y(z1), z1], L = Math.hypot(z1 - z0, y(z1) - y(z0));
  const uv = (p: number[]) => [p[0] / tw, (p[2] === z1 ? 0 : L) / tl];
  const tris = up ? [A, C, B, A, D, C] : [A, B, C, A, C, D];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tris.flatMap(uv), 2));
  g.computeVertexNormals();
  return g;
}

/** A slab `w` thick (x) at `x`, across z −d…d, from `bottom` up to `top(z)`. */
function wedge(w: number, d: number, x: number, bottom: number, top: (z: number) => number, material: THREE.Material) {
  const g = new THREE.BoxGeometry(w, 1, 2 * d), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) > 0 ? top(p.getZ(i)) : bottom);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material);
  m.position.x = x;
  m.receiveShadow = true;
  return m;
}

/** A plane `w` by `d` facing `up` (or down), its tiles `tw` by `td` m. */
function plane(w: number, d: number, tw: number, td: number, up: boolean) {
  const g = new THREE.PlaneGeometry(w, d).rotateX(up ? -Math.PI / 2 : Math.PI / 2), uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tw, (uv.getY(i) * d) / td);
  return g;
}

/** A timber from `a` to `b`, `w` wide and `h` deep (its depth kept upright). */
function timber(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, material: THREE.Material) {
  const f = b.clone().sub(a), len = f.length();
  f.divideScalar(len);
  const side = new THREE.Vector3(0, 1, 0).cross(f);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize();
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, len).applyMatrix4(new THREE.Matrix4().makeBasis(side, f.clone().cross(side), f)), material);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.castShadow = len > 0.6;
  m.receiveShadow = true;
  return m;
}

export interface PatioHall {
  group: THREE.Group;
  /** The ceiling: to stop the camera. */
  ceiling: THREE.Mesh;
  /** Where its posts stand (x, z), for their circles. */
  posts: [number, number][];
  /** Its end walls, each from one (x, z) to another, for their circles. */
  walls: [number, number][][];
  /** The cushions' places (x, z), eight in a row, facing its front. */
  seats: [number, number][];
  /** Its lanterns (x, y, z), hung under its front eaves. */
  lanterns: [number, number, number][];
  /** Its floor's height at (x, z) (and its steps'), or null off it. */
  floorAt: (x: number, z: number) => number | null;
}

export function patioHall(len: number, deep: number, gold: THREE.Material, paper: THREE.Material, shed = false): PatioHall {
  const m = (M ??= materials()), g = new THREE.Group(), FL = HALL_FLOOR;
  const xe = len / 2 - 0.05, ze = deep / 2 - 0.05; // (the floor's edge)
  const xa = xe - 0.12, za = ze - 0.12; // (its posts' lines, at the floor's edge)
  /** The head beams' tops (where the ceiling sits), `z` across: level, or (shed) rising from the back to the front. */
  const head = (z: number) => (shed ? SHED_BACK + ((SHED_FRONT - SHED_BACK) * (z + za)) / (2 * za) : HEAD);
  const bays = Math.max(1, Math.round((2 * xa) / 2.2)), bw = (2 * xa) / bays;
  const postX = Array.from({ length: bays + 1 }, (_, k) => -xa + k * bw);
  const posts: [number, number][] = [];

  // the floor: boards, its edge a beam, on short posts over a dark space; a step up along each long side
  g.add(box(2 * xe, 0.12, 2 * ze, m.post, 0, FL - 0.12, 0));
  const boards = new THREE.Mesh(plane(2 * xe, 2 * ze, 0.8, 0.8, true), m.floor);
  boards.position.y = FL + 0.002;
  boards.receiveShadow = true;
  g.add(boards, box(2 * xe - 0.5, FL - 0.1, 2 * ze - 0.5, m.dark, 0, 0, 0, false));
  for (const x of postX) for (const z of [-ze + 0.1, ze - 0.1]) g.add(box(0.15, FL - 0.1, 0.15, m.post, x, 0, z, false));
  for (const z of [-1, 1]) g.add(box(2 * xe - 0.6, 0.07, 0.34, m.post, 0, FL / 2 - 0.07, z * (ze + 0.17)), box(2 * xe - 0.8, FL / 2 - 0.07, 0.08, m.dark, 0, 0, z * (ze + 0.28), false));

  // the posts: the front's two at its corners (a deep beam over the whole front), the back's a bay apart, a tie beam
  // through them at the doors' height; the head beams round it all
  for (const x of postX) for (const z of [-za, za]) {
    if ((z > 0 || shed) && Math.abs(x) < xa - 0.01) continue; // (nothing between the front's sitters and the view; shed: the back's open likewise)
    g.add(box(0.19, head(z) - FL, 0.19, m.post, x, FL, z));
    posts.push([x, z]);
  }
  g.add(box(2 * xa + 0.5, 0.34, 0.21, m.post, 0, head(za) - 0.34, za), box(2 * xa + 0.5, shed ? 0.34 : 0.2, shed ? 0.21 : 0.19, m.post, 0, head(-za) - (shed ? 0.34 : 0.2), -za));
  if (!shed) g.add(box(2 * xa, 0.12, 0.13, m.post, 0, FL + DOOR, -za, false));
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // the short ends walled: boards to the waist, plaster over them to the head beam, a timber frame
  const walls: [number, number][][] = [];
  for (const x of [-xa, xa]) {
    const s = Math.sign(x);
    if (shed) { g.add(timber(V(x, head(-za - 0.25) - 0.1, -za - 0.25), V(x, head(za + 0.25) - 0.1, za + 0.25), 0.19, 0.2, m.post)); continue; } // (its head beam, along the slope; its ends open, asked: no panels)
    g.add(box(0.19, 0.2, 2 * za + 0.5, m.post, x, HEAD - 0.2, 0));
    g.add(box(0.08, 0.86, 2 * za - 0.18, m.post, x, FL, 0, false)); // (the boards)
    g.add(wedge(0.07, za - 0.09, x, FL + 0.86, (z) => head(z) - 0.2, m.plaster)); // (the plaster)
    for (const y of [FL + 0.86, FL + DOOR]) g.add(box(0.12, 0.1, 2 * za - 0.18, m.post, x + s * 0.01, y - 0.05, 0, false)); // (its rails)
    g.add(box(0.12, head(0) - FL - 0.2, 0.12, m.post, x + s * 0.01, FL, 0, false)); // (a post in its middle)
    walls.push([[x, -za], [x, za]]);
  }

  // the ceiling over all of it, on the head beams; the roof over that (its underside the rafters, seen from below),
  // its ridge beam and the tiles standing up at the ridge's ends
  const RW = 2 * (xa + (shed ? 0.35 : OVER_X)), RD = 2 * (za + OVER_Z), hd = RD / 2; // (shed: its roof no longer than the hall, near enough)
  let ceiling: THREE.Mesh;
  if (shed) {
    // the one slope: the rafters under it from its back eaves to its front ones (the camera stops at them), the tiles
    // over them, a board round its edges, a row of capping tiles along its high edge over the front
    const w = RW / 2, top = (z: number) => head(z) + 0.18;
    ceiling = new THREE.Mesh(slope(w - 0.25, -hd + 0.25, hd - 0.25, head, TILE_W, 1, false), m.ceiling);
    const under = new THREE.Mesh(slope(w, -hd, hd, (z) => head(z) + 0.03, TILE_W, 1, false), m.ceiling);
    const tiles = new THREE.Mesh(slope(w, -hd, hd, top, TILE_W, TILE_L, true), m.roof);
    tiles.castShadow = tiles.receiveShadow = true;
    g.add(ceiling, under, tiles);
    for (const z of [-hd, hd]) g.add(box(RW + 0.1, 0.26, 0.09, m.edge, 0, top(z) - 0.2, z, false));
    for (const s of [-1, 1]) g.add(timber(V(s * (w + 0.04), top(-hd) - 0.07, -hd), V(s * (w + 0.04), top(hd) - 0.07, hd), 0.08, 0.26, m.edge)); // (its barge boards)
    g.add(box(RW + 0.16, 0.12, 0.26, m.cap, 0, top(hd) - 0.06, hd - 0.1));
  } else {
  ceiling = new THREE.Mesh(plane(RW - 0.5, RD - 0.5, TILE_W, 1, false), m.ceiling);
  ceiling.position.y = HEAD;
  g.add(ceiling);
  const r = irimoyaRoof(RW, RD, ROOF_H, { gable: 0.5, curve: 1.6, upturn: 0.26, seg: 20 });
  r.roof.computeVertexNormals();
  r.gable.computeVertexNormals();
  const roof = new THREE.Mesh(r.roof, m.roof), under = new THREE.Mesh(r.roof, m.under), gables = new THREE.Mesh(r.gable, m.gable), edge = new THREE.Mesh(r.edge, m.edge);
  roof.position.y = gables.position.y = edge.position.y = EAVE;
  under.position.y = EAVE - 0.14;
  roof.castShadow = roof.receiveShadow = true;
  g.add(roof, under, gables, edge);
  const xg = RW / 2 - 0.5 * hd, ridge = EAVE + r.ridge;
  g.add(box(2 * xg + 0.4, 0.24, 0.3, m.edge, 0, ridge - 0.1, 0));
  for (const s of [-1, 1]) {
    g.add(box(0.22, 0.46, 0.36, m.edge, s * (xg + 0.2), ridge - 0.08, 0, false));
    g.add(box(0.04, 0.34, 0.3, gold, s * (xg + 0.03), ridge - 0.5, 0, false)); // (懸魚, under the gable's peak)
  }

  // 千鳥破風: a small gable over the front, standing on the roof's slope, its own two slopes running back into the roof
  {
    const at = (z: number) => ROOF_H * Math.pow(Math.max(0, 1 - Math.abs(z) / hd), 1.6); // (the roof's height over its middle)
    const zf = za + 0.25, half = 1.5, yb = at(zf), ya = yb + 1.15, out = half + 0.35, z0 = 0.15, z1 = zf + 0.45;
    const tri = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-half, yb, zf, half, yb, zf, 0, ya, zf], 3));
    tri.computeVertexNormals();
    const face = new THREE.Mesh(tri, m.gable);
    face.position.y = EAVE;
    g.add(face);
    const pos: number[] = [], uv: number[] = [], slope = Math.hypot(out, ya + 0.08 - (yb - 0.14));
    for (const s of [-1, 1]) {
      const A = [0, ya + 0.08, z0], B = [0, ya + 0.08, z1], C = [s * out, yb - 0.14, z1], D = [s * out, yb - 0.14, z0];
      const tA = [z0 / TILE_W, 0], tB = [z1 / TILE_W, 0], tC = [z1 / TILE_W, slope / TILE_L], tD = [z0 / TILE_W, slope / TILE_L];
      const quad = s > 0 ? [A, B, C, A, C, D] : [A, C, B, A, D, C], quv = s > 0 ? [tA, tB, tC, tA, tC, tD] : [tA, tC, tB, tA, tD, tC];
      for (const p of quad) pos.push(p[0], p[1] + EAVE, p[2]);
      for (const t of quv) uv.push(t[0], t[1]);
      g.add(timber(V(0, EAVE + ya + 0.06, z1 + 0.02), V(s * out, EAVE + yb - 0.16, z1 + 0.02), 0.1, 0.2, m.edge)); // (its barge boards)
    }
    const slopes = new THREE.BufferGeometry();
    slopes.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    slopes.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    slopes.computeVertexNormals();
    const small = new THREE.Mesh(slopes, m.roof);
    small.castShadow = true;
    g.add(small, box(2 * half + 0.1, 0.16, 0.14, m.edge, 0, EAVE + yb - 0.02, zf + 0.03, false));
    g.add(box(0.05, 0.32, 0.26, gold, 0, EAVE + ya - 0.42, zf + 0.12, false)); // (its 懸魚)
  }
  }

  // the cushions: two to a bay, a little in from the doors' middle; paper lanterns under the front eaves
  const seats: [number, number][] = [];
  const nSeats = shed ? 5 : 8; // (the niches' halls: five)
  for (let k = 0; k < nSeats; k++) seats.push([(k - (nSeats - 1) / 2) * Math.min(1.5, (2 * xa - 1.4) / nSeats), 0.1]);
  const lanterns: [number, number, number][] = [];
  for (const x of [-xa * 0.55, xa * 0.55]) {
    const z = za + 0.5, y = shed ? FL + 2.7 : HEAD - 0.45; // (under the front eaves, on a cord from them; its foot 1.85 m or more over the floor: over people's heads)
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.34, 8), paper), cap = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.1, 8), gold);
    lamp.position.set(x, y, z), cap.position.set(x, y + 0.22, z);
    g.add(box(0.025, head(z) - y - 0.17, 0.025, m.dark, x, y + 0.17, z, false), lamp, cap);
    lanterns.push([x, y, z]);
  }

  const floorAt = (x: number, z: number) => {
    if (Math.abs(x) < xe && Math.abs(z) < ze) return FL;
    if (Math.abs(x) < xe - 0.3 && Math.abs(z) < ze + 0.36) return FL / 2;
    return null;
  };
  return { group: g, ceiling, posts, walls, seats, lanterns, floorAt };
}
