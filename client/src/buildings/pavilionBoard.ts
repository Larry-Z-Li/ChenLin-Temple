import * as THREE from 'three';
import { THEME } from '../config/theme';
import { canvasTexture } from '../core/textures';
import { roofTileNormal } from '../core/surfaceDetail';
import { irimoyaRoof, roofTexture } from './japaneseRoof';
import { box, cylinder, mat } from './materials';
import { nameBoard } from './signs';

/** The pieces every board shares (one material each, one painted beam, however many boards). */
let shared: ReturnType<typeof makeShared> | null = null;
function makeShared() {
  const beam = canvasTexture(1024, 96, (c) => { // 額枋: teal, gold borders, a blue panel each end, a green 旋子 medallion in the middle
    c.fillStyle = '#1d5e55'; c.fillRect(0, 0, 1024, 96);
    c.fillStyle = '#d8a93e'; c.fillRect(0, 6, 1024, 6); c.fillRect(0, 84, 1024, 6);
    for (const x of [180, 844]) { c.fillStyle = '#23509c'; c.fillRect(x - 70, 14, 140, 68); c.strokeStyle = '#d8a93e'; c.lineWidth = 4; c.strokeRect(x - 70, 14, 140, 68); }
    c.fillStyle = '#2c7a4c'; c.beginPath(); c.ellipse(512, 48, 120, 32, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#d8a93e'; c.lineWidth = 4; c.stroke();
    for (let k = 0; k < 6; k++) { c.beginPath(); c.arc(512 + (k - 2.5) * 34, 48, 13, 0, Math.PI * 2); c.stroke(); }
  });
  return {
    red: mat(THEME.column, { roughness: 0.5 }),
    stone: mat(0xa29c90, { roughness: 0.95 }),
    gilt: mat(THEME.goldLeaf, { metalness: 0.75, roughness: 0.3 }),
    rim: mat(THEME.goldLeaf, { metalness: 0.75, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), // (the moulding round the face: drawn over the red it stands 2 cm before, however far)
    green: mat(0x2c7a4c, { roughness: 0.6 }),
    blue: mat(0x23509c, { roughness: 0.6 }),
    ridge: mat(THEME.roofRidge),
    beam: new THREE.MeshStandardMaterial({ map: beam, roughness: 0.6 }),
    roof: new THREE.MeshStandardMaterial({ map: roofTexture('tile', THEME.roof), normalMap: roofTileNormal(), roughness: 0.82, side: THREE.DoubleSide }), // (matte: glossier, the low sun ran white along the rows)
    gable: mat(THEME.column, { side: THREE.DoubleSide }),
    eave: mat(0x2c7a4c, { side: THREE.DoubleSide }),
  };
}

/**
 * 公告亭: a notice board in the Chinese manner (the news boards and the map board). Two red posts on drum stones, the
 * board between them in a red lacquer frame with a gilt moulding, over it a red rail, a teal painted beam (額枋) with
 * three sets of brackets (斗栱) and a tiled hip-and-gable roof with its corners swept up, its eaves green, a gold
 * pearl on the ridge; the title on a red-and-gold plaque on the beam. Built facing +z, its foot at y 0; the caller's
 * `face` (W × H m, its foot `footY` up) is set in the frame, just proud of it. Returns the group.
 */
export function pavilionBoard(face: THREE.Mesh, W: number, H: number, footY: number, title: () => string) {
  const s = (shared ??= makeShared()), g = new THREE.Group();
  const fw = W + 0.26, fh = H + 0.26, f0 = footY - 0.13, top = f0 + fh; // the frame
  const px = fw / 2 + 0.15, span = 2 * px + 0.6; // the posts, the beam's length
  const beamY = top + 0.22, beamTop = beamY + 0.3;
  for (const k of [-1, 1]) {
    g.add(cylinder(0.26, 0.29, 0.22, s.stone, k * px, 0, 0, 20)); // drum stone
    g.add(cylinder(0.12, 0.13, beamTop - 0.22, s.red, k * px, 0.22, 0, 16));
  }
  g.add(box(fw, fh, 0.1, s.red, 0, f0, -0.02)); // (its front at z 0.03)
  // the gilt moulding: a ring round the face, 2 cm proud of the red, nothing of it behind the face (a whole gilt board 5 mm
  // under the face, the face 5 mm in front of that: past ~100 m the depth buffer can't part them, and gold and red
  // sparkled through the paper from the far hills)
  for (const [w, h, x, y] of [[W + 0.1, 0.05, 0, footY + H], [W + 0.1, 0.05, 0, footY - 0.05], [0.05, H, W / 2 + 0.025, footY], [0.05, H, -W / 2 - 0.025, footY]]) g.add(box(w, h, 0.05, s.rim, x, y, 0.025, false));
  const fm = face.material as THREE.Material;
  fm.polygonOffset = true; // (and the face always in front of the red it lies 1 cm before, however far)
  fm.polygonOffsetFactor = -1;
  fm.polygonOffsetUnits = -4;
  face.position.set(0, footY + H / 2, 0.04);
  g.add(face);
  g.add(box(span, 0.12, 0.28, s.red, 0, top + 0.1, 0)); // 由額 (deeper than the posts, 0.12 round: level with them, a red sliver flickered through from afar)
  g.add(box(span, 0.3, 0.27, s.beam, 0, beamY, 0));
  for (const x of [-px, 0, px]) {
    g.add(box(0.26, 0.1, 0.26, s.red, x, beamTop, 0, false));
    g.add(box(0.5, 0.1, 0.22, s.green, x, beamTop + 0.1, 0, false));
    g.add(box(0.7, 0.1, 0.2, s.blue, x, beamTop + 0.2, 0, false));
  }
  const rw = span + 0.7, rd = 1.9, r = irimoyaRoof(rw, rd, 0.9, { gable: 0.5, curve: 1.8, upturn: 0.5, seg: 22 });
  r.roof.computeVertexNormals();
  r.gable.computeVertexNormals();
  const roof = new THREE.Group();
  const tiles = new THREE.Mesh(r.roof, s.roof);
  tiles.castShadow = tiles.receiveShadow = true;
  roof.add(tiles, new THREE.Mesh(r.gable, s.gable), new THREE.Mesh(r.edge, s.eave));
  const xr = rw / 2 - (0.5 * rd) / 2;
  roof.add(box(xr * 2 + 0.3, 0.16, 0.18, s.ridge, 0, r.ridge - 0.06, 0));
  for (const k of [-1, 1]) {
    const end = box(0.14, 0.42, 0.22, s.ridge, k * (xr + 0.1), r.ridge - 0.06, 0);
    end.rotation.z = -k * 0.25;
    roof.add(end);
  }
  const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 10), s.gilt);
  pearl.position.set(0, r.ridge + 0.2, 0);
  roof.add(pearl);
  roof.position.y = beamTop + 0.3;
  g.add(roof);
  const plaque = nameBoard(title, { w: Math.min(1.8, W * 0.62), h: 0.5, tone: 'lacquer', texW: 1024 });
  plaque.position.set(0, top + 0.23, 0.17);
  g.add(plaque);
  return g;
}
