import { canvasScale, chipKeepsCanvas } from '../core/phoneMemory';
import * as THREE from 'three';
import { onLocaleChange } from '../i18n';
import { mat } from './materials';

/**
 * The temple's signs, in one style: a painted board (deep lacquer red, plaque blue or dark wood, faint grain), a double
 * gold line set in from its edge with notched corners, and gold-leaf lettering (gradient, a dark edge below and right,
 * a light one above). `signTexture` paints the face; `nameBoard` builds a finished board round it.
 */
export type SignTone = 'lacquer' | 'blue' | 'wood';

const SERIF = '"Noto Serif TC", "Songti TC", Georgia, serif';

const TONES: Record<SignTone, { top: string; bottom: string; grain: string; edge: string }> = {
  lacquer: { top: '#8a2418', bottom: '#5a130d', grain: 'rgba(30,5,2,0.20)', edge: '#2a0a06' },
  blue: { top: '#243a62', bottom: '#142340', grain: 'rgba(5,10,30,0.22)', edge: '#0a1428' },
  wood: { top: '#4e3020', bottom: '#2c1810', grain: 'rgba(10,4,0,0.26)', edge: '#150a05' },
};

/** Cheap deterministic noise, so a board's grain is the same each time it is drawn. */
function rand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** A painted face: ground, grain, gold double border, gold-leaf lettering (lines split on \n). */
export function signTexture(text: string, o: { w?: number; h?: number; tone?: SignTone; vertical?: boolean; font?: string } = {}): THREE.CanvasTexture {
  const w = o.w ?? 1024, h = o.h ?? 256, tone = TONES[o.tone ?? 'lacquer'], vertical = !!o.vertical;
  const c = document.createElement('canvas'), k = canvasScale(w, h); // (a phone on low: drawn smaller, core/phoneMemory.ts; drawn in the same measures, scaled)
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d')!;
  if (k !== 1) g.scale(c.width / w, c.height / h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const u = Math.min(w, h); // the unit everything scales with
  const paint = () => {
    g.clearRect(0, 0, w, h);
    // ground
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, tone.top);
    bg.addColorStop(1, tone.bottom);
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    // grain: long faint wavy lines along the board
    const r = rand(w * 31 + h * 17 + text.length);
    g.lineWidth = Math.max(1, u * 0.006);
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = r() < 0.7 ? tone.grain : 'rgba(255,230,190,0.05)';
      const y0 = r() * h, amp = u * (0.01 + r() * 0.03), ph = r() * 6;
      g.beginPath();
      for (let x = 0; x <= w; x += w / 24) {
        const y = y0 + Math.sin(x / (w * 0.18) + ph) * amp;
        x === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
      }
      g.stroke();
    }
    // soft vignette
    const vg = g.createRadialGradient(w / 2, h / 2, u * 0.3, w / 2, h / 2, Math.max(w, h) * 0.65);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.28)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);

    // double gold border, the inner line with notched corners and a small gold stud in each
    const gold = g.createLinearGradient(0, 0, 0, h);
    gold.addColorStop(0, '#f3d98a');
    gold.addColorStop(0.5, '#c99a32');
    gold.addColorStop(1, '#8a5f16');
    const m1 = u * 0.045, m2 = u * 0.1, n = u * 0.07;
    g.strokeStyle = gold;
    g.lineWidth = Math.max(2, u * 0.016);
    g.strokeRect(m1, m1, w - 2 * m1, h - 2 * m1);
    g.lineWidth = Math.max(1.5, u * 0.008);
    g.beginPath();
    g.moveTo(m2 + n, m2); g.lineTo(w - m2 - n, m2); g.lineTo(w - m2, m2 + n); // top, notched at the corner
    g.lineTo(w - m2, h - m2 - n); g.lineTo(w - m2 - n, h - m2); g.lineTo(m2 + n, h - m2);
    g.lineTo(m2, h - m2 - n); g.lineTo(m2, m2 + n); g.closePath();
    g.stroke();
    g.fillStyle = gold;
    for (const [cx, cy] of [[m2 + n * 0.3, m2 + n * 0.3], [w - m2 - n * 0.3, m2 + n * 0.3], [w - m2 - n * 0.3, h - m2 - n * 0.3], [m2 + n * 0.3, h - m2 - n * 0.3]]) {
      g.beginPath();
      g.arc(cx, cy, u * 0.014, 0, 6.3);
      g.fill();
    }

    // lettering: fitted inside the inner border
    const pad = m2 + u * 0.07;
    const bw = w - 2 * pad, bh = h - 2 * pad;
    const lines = text.split('\n');
    const fam = o.font ?? SERIF;
    const weight = o.font ? '' : '700 ';
    const fontAt = (px: number) => (o.font ? o.font.replace(/\d+px/, `${px}px`) : `${weight}${px}px ${fam}`);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // each line has its own size: the first at full size, the rest (a subtitle) at 0.55 of it
    type Cell = { s: string; cx: number; cy: number; px: number };
    let cells: Cell[] = [];
    if (vertical) {
      const chars = Array.from(lines.join(''));
      const px = Math.floor(Math.min(bw, bh / Math.max(1, chars.length) / 1.08));
      cells = chars.map((ch, i) => ({ s: ch, cx: w / 2, cy: h / 2 + (i - (chars.length - 1) / 2) * px * 1.08, px }));
    } else {
      const k = lines.map((_, i) => (i ? 0.55 : 1));
      let px = Math.floor(lines.length === 1 ? bh * 0.74 : bh / k.reduce((a, b2) => a + b2 * 1.18, 0));
      g.font = fontAt(px);
      let fit = 1;
      lines.forEach((l, i) => { g.font = fontAt(Math.max(4, Math.round(px * k[i]))); fit = Math.min(fit, bw / Math.max(1, g.measureText(l).width)); });
      px = Math.floor(px * fit); // (never clipped: every line shrinks together to fit across)
      const total = k.reduce((a, b2) => a + b2 * 1.18, 0) * px;
      let y = h / 2 - total / 2;
      cells = lines.map((s2, i) => { const lp = Math.max(4, Math.round(px * k[i])), cy = y + lp * 0.59 + lp * 0.04; y += lp * 1.18; return { s: s2, cx: w / 2, cy, px: lp }; });
    }
    for (const cell of cells) {
      g.font = fontAt(cell.px);
      const d = Math.max(1, cell.px * 0.03), px = cell.px;
      g.fillStyle = 'rgba(255,240,200,0.35)'; // light edge above
      g.fillText(cell.s, cell.cx, cell.cy - d * 0.7, vertical ? undefined : bw);
      g.fillStyle = 'rgba(10,2,0,0.85)'; // dark edge below and right
      g.fillText(cell.s, cell.cx + d * 1.3, cell.cy + d * 1.3, vertical ? undefined : bw);
      const lg = g.createLinearGradient(0, cell.cy - px * 0.5, 0, cell.cy + px * 0.5);
      lg.addColorStop(0, '#fff0b0');
      lg.addColorStop(0.45, '#e8c458');
      lg.addColorStop(1, '#b07e22');
      g.fillStyle = lg;
      g.fillText(cell.s, cell.cx, cell.cy, vertical ? undefined : bw);
    }
    tex.needsUpdate = true;
  };
  paint();
  // (drawn before the web font has these glyphs it would keep the fallback face: draw again once they're in)
  const fontSpec = o.font ?? `700 40px ${SERIF}`;
  let pending = false; // (its font still coming: drawn again then, so the canvas kept till that's sent)
  if (typeof document !== 'undefined' && document.fonts && !document.fonts.check(fontSpec, text)) {
    pending = true;
    document.fonts.load(fontSpec, text).then(() => ((pending = false), paint()), () => void (pending = false));
  }
  return chipKeepsCanvas(tex, () => !pending);
}

const FRAME = mat(0x2c150b, { roughness: 0.6 });
const GILT = mat(0xc99a32, { roughness: 0.4, metalness: 0.5 });
const BACKING = mat(0x24120a, { roughness: 0.75 });

/**
 * A finished board `w` x `h` m (frame included), centred on the origin, lettered towards +z (and -z too if `twoFaced`):
 * a backing a few cm thick, a raised moulded frame of four bars with a gilt inner edge, and the painted face just proud
 * of it. It letters itself again when the language changes. The lettered planes are `userData.dynamic`.
 */
export function nameBoard(getText: () => string, o: { w: number; h: number; tone?: SignTone; twoFaced?: boolean; vertical?: boolean; texW?: number; texH?: number }): THREE.Group {
  const { w, h } = o, grp = new THREE.Group();
  const f = Math.min(0.07, Math.min(w, h) * 0.09), depth = 0.07, fd = 0.045; // frame bar width, backing thickness, how far the frame stands out
  const iw = w - 2 * f, ih = h - 2 * f;
  const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth), BACKING);
  back.castShadow = true;
  grp.add(back);
  const bar = (bw: number, bh: number, x: number, y: number, z: number, m: THREE.Material) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, fd), m);
    b.position.set(x, y, z);
    b.castShadow = true;
    grp.add(b);
  };
  const gi = f * 0.22; // the gilded inner lip
  for (const side of o.twoFaced ? [1, -1] : [1]) {
    const z = side * (depth / 2 + fd / 2 - 0.004);
    bar(w, f, 0, (h - f) / 2, z, FRAME);
    bar(w, f, 0, -(h - f) / 2, z, FRAME);
    bar(f, ih, (w - f) / 2, 0, z, FRAME);
    bar(f, ih, -(w - f) / 2, 0, z, FRAME);
    const zg = z + side * 0.003;
    bar(iw, gi, 0, ih / 2 - gi / 2, zg, GILT);
    bar(iw, gi, 0, -ih / 2 + gi / 2, zg, GILT);
    bar(gi, ih - 2 * gi, iw / 2 - gi / 2, 0, zg, GILT);
    bar(gi, ih - 2 * gi, -iw / 2 + gi / 2, 0, zg, GILT);
  }
  const texW = o.texW ?? 1024, texH = o.texH ?? Math.max(64, Math.round((texW * ih) / iw));
  const face = new THREE.MeshStandardMaterial({ roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const planes: THREE.Mesh[] = [];
  for (const side of o.twoFaced ? [1, -1] : [1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(iw, ih), face);
    p.position.z = side * (depth / 2 + 0.004);
    if (side < 0) p.rotation.y = Math.PI;
    p.userData.dynamic = true; // (kept out of the static merge: its lettering changes)
    p.receiveShadow = true;
    planes.push(p);
    grp.add(p);
  }
  const draw = () => {
    const old = face.map;
    face.map = signTexture(getText(), { w: texW, h: texH, tone: o.tone, vertical: o.vertical });
    face.needsUpdate = true;
    old?.dispose();
  };
  draw();
  onLocaleChange(draw);
  void planes;
  return grp;
}
