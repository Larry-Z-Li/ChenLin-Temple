import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mat } from './materials';

/** A cusped 格狭間 (koza-ma) opening, flat base at y 0. */
function kozamaShape(w: number, h: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(-w * 0.3, 0);
  s.quadraticCurveTo(-w * 0.12, 0, 0, h * 0.16);
  s.quadraticCurveTo(w * 0.12, 0, w * 0.3, 0);
  s.lineTo(w / 2, 0);
  s.bezierCurveTo(w * 0.47, h * 0.2, w * 0.36, h * 0.55, w * 0.32, h * 0.7);
  s.bezierCurveTo(w * 0.28, h * 0.85, w * 0.1, h * 0.82, 0, h);
  s.bezierCurveTo(-w * 0.1, h * 0.82, -w * 0.28, h * 0.85, -w * 0.32, h * 0.7);
  s.bezierCurveTo(-w * 0.36, h * 0.55, -w * 0.47, h * 0.2, -w / 2, 0);
  return new THREE.ShapeGeometry(s, 6);
}

/**
 * Japanese black-lacquer 須弥壇 (after Chūson-ji, Byōdō-in, Tōdai-ji): lacquer body, gilt corner fittings, gilt 格狭間
 * openings and studs, and a low 高欄 rail round the top, open at the front centre. w × d footprint (a gilt edge adds
 * ~0.04 each side); origin at bottom centre; top surface at y = h + 0.1.
 */
export function lacquerAltar(w: number, h: number, d: number): THREE.Group {
  const black = mat(0x16110e, { roughness: 0.25, metalness: 0.1 });
  const gold = mat(0xd4af37, { metalness: 0.75, roughness: 0.3 });
  const void_ = mat(0x050403, { roughness: 0.9 });
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, ry = 0) => {
    const c = g.index ? g.toNonIndexed() : g.clone();
    if (!c.attributes.normal) c.computeVertexNormals();
    c.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1)));
    for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal') c.deleteAttribute(k);
    (by.get(m) ?? by.set(m, []).get(m)!).push(c);
  };
  const box = (bw: number, bh: number, bd: number, m: THREE.Material, x = 0, y = 0, z = 0) => add(new THREE.BoxGeometry(bw, bh, bd), m, x, y + bh / 2, z);

  const TOP = h + 0.1, bw = w - 0.24, bd = d - 0.24, fz = bd / 2, fx = bw / 2;
  const bodyH = TOP - 0.25; // base 0.1, body, then the 0.15 cap
  box(w, 0.1, d, black); box(bw, bodyH, bd, black, 0, 0.1); box(w + 0.04, 0.15, d + 0.04, black, 0, TOP - 0.15);
  box(w + 0.06, 0.025, d + 0.06, gold, 0, TOP - 0.15); box(w + 0.08, 0.02, d + 0.08, gold, 0, 0.1);
  // gilt corner fittings and caps
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(0.12, bodyH, 0.04, gold, sx * (fx - 0.04), 0.1, sz * (fz + 0.02)); box(0.04, bodyH, 0.12, gold, sx * (fx + 0.02), 0.1, sz * (fz - 0.04));
    box(0.2, 0.07, 0.2, gold, sx * (fx - 0.02), 0.1, sz * (fz - 0.02)); box(0.2, 0.07, 0.2, gold, sx * (fx - 0.02), TOP - 0.22, sz * (fz - 0.02));
  }
  // 格狭間: gilt cusped frame with a deep black recess, about one per metre
  const nF = Math.max(1, Math.round((bw - 0.4) / 1.0)), pitch = (bw - 0.4) / nF;
  const ow = Math.min(0.82, pitch * 0.8), oh = Math.min(0.52, bodyH * 0.55), oy = 0.1 + (bodyH - oh) / 2;
  const frame = kozamaShape(ow, oh), inner = kozamaShape(ow * 0.82, oh * 0.8);
  const open = (x: number, z: number, ry: number) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    add(frame, gold, x + s * 0.008, oy, z + c * 0.008, ry); add(inner, void_, x + s * 0.016, oy + oh * 0.04, z + c * 0.016, ry);
  };
  for (let i = 0; i < nF; i++) for (const sz of [-1, 1]) open(-(bw - 0.4) / 2 + (i + 0.5) * pitch, sz * fz, sz > 0 ? 0 : Math.PI);
  const nS = Math.max(1, Math.round((bd - 0.4) / 1.0)), pS = (bd - 0.4) / nS;
  for (let i = 0; i < nS; i++) for (const sx of [-1, 1]) open(sx * fx, -(bd - 0.4) / 2 + (i + 0.5) * pS, sx > 0 ? Math.PI / 2 : -Math.PI / 2);
  // gilt rails above/below the openings, and rows of studs
  const yTop = 0.1 + bodyH - 0.1, yBot = 0.1 + 0.1;
  box(bw - 0.3, 0.025, 0.02, gold, 0, yTop, fz + 0.005); box(bw - 0.3, 0.025, 0.02, gold, 0, yBot, fz + 0.005);
  const stud = new THREE.SphereGeometry(0.025, 5, 3), nStud = Math.max(2, Math.round((bw - 0.7) / 0.25) + 1);
  for (let i = 0; i < nStud; i++) {
    const x = -bw / 2 + 0.35 + (i * (bw - 0.7)) / (nStud - 1);
    add(stud, gold, x, yTop + 0.07, fz + 0.01); add(stud, gold, x, yBot - 0.06, fz + 0.01);
  }
  // 高欄: low rail on the very edge, gilt-capped posts, open at the front centre (clear of the water bowls row)
  const seen = new Set<string>(), cap = new THREE.SphereGeometry(0.04, 6, 4), RH = 0.25;
  const post = (x: number, z: number) => {
    const k = `${x.toFixed(2)},${z.toFixed(2)}`;
    if (seen.has(k)) return;
    seen.add(k);
    box(0.055, RH, 0.055, black, x, TOP, z); add(cap, gold, x, TOP + RH + 0.01, z);
  };
  const seg = (x0: number, z0: number, x1: number, z1: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.9));
    for (let i = 0; i <= n; i++) post(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n);
    for (const y of [TOP + 0.05, TOP + 0.17]) box(Math.abs(x1 - x0) + 0.05, 0.03, Math.abs(z1 - z0) + 0.05, black, (x0 + x1) / 2, y, (z0 + z1) / 2);
  };
  const rx = w / 2 - 0.05, rz = d / 2 - 0.05, gap = Math.min(1, w * 0.2);
  seg(-rx, -rz, rx, -rz); seg(-rx, -rz, -rx, rz); seg(rx, -rz, rx, rz); seg(-rx, rz, -gap, rz); seg(gap, rz, rx, rz);

  const g = new THREE.Group();
  for (const [m, gs] of by) {
    const me = new THREE.Mesh(mergeGeometries(gs)!, m);
    me.castShadow = me.receiveShadow = true;
    g.add(me);
  }
  return g;
}
