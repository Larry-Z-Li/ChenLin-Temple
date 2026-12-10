import { NINE_SYLLABLE_MIDDLE, NINE_SYLLABLE_ON_HALL } from '../buildings/nineSyllables';
import { ALMOND_TREES, GREAT_WHEELS, TREE_PLOT_SPOTS, FLAG_LABEL, FLAG_TABLES, DORM, FOOTPATHS, GREAT_STUPA, HALLS, hallHalf, MOUNTAIN_GATE, ORCHARD, PAGODAS, PAVED, PLAZA, POND, RIVERS, STUPA_COURT, TAKTSANG_SPOT, travelAccess, WATERFALL_SPOT } from '../config/layout';
import { t, type I18nKey } from '../i18n';
import { mapProjector } from './mapDraw';
import { allBridges, bridgePoint } from '../world/bridgePlan';

/**
 * Mock map styles (dev: /mocks.html), drawn from the same layout as the real map:
 *  ink     — 水墨: brush-ink paths and walls on rice paper, red seals for the names
 *  lacquer — 金漆: gold linework on deep indigo, halls in cinnabar
 *  garden  — 庭園: a painted garden plan: soft greens, stone paths, little roofs, name plaques
 */
export type MapStyle = 'ink' | 'lacquer' | 'garden';

interface Look {
  paper: string; edge: string; land: string; water: string; waterEdge: string; path: string; pathW: number; paved: string;
  hall: string; hallEdge: string; roof: string; court: string; stupa: string; text: string; textEdge: string; seal: string; pagoda: string; tree: string;
}
const LOOKS: Record<MapStyle, Look> = {
  ink: { paper: '#efe6d2', edge: '#cdbf9f', land: 'rgba(120,130,100,0.10)', water: 'rgba(70,95,110,0.28)', waterEdge: 'rgba(40,50,55,0.55)', path: 'rgba(30,28,26,0.78)', pathW: 1.3, paved: 'rgba(30,28,26,0.14)', hall: 'rgba(255,250,238,0.9)', hallEdge: '#1e1c1a', roof: '#1e1c1a', court: '#1e1c1a', stupa: '#1e1c1a', text: '#1e1c1a', textEdge: 'rgba(239,230,210,0.9)', seal: '#b3281e', pagoda: '#1e1c1a', tree: 'rgba(40,52,38,0.22)' },
  lacquer: { paper: '#141a2e', edge: '#c9a24a', land: 'rgba(201,162,74,0.05)', water: 'rgba(60,120,140,0.35)', waterEdge: '#c9a24a', path: 'rgba(221,183,98,0.85)', pathW: 1.0, paved: 'rgba(221,183,98,0.22)', hall: '#8e2b1f', hallEdge: '#e3be6a', roof: '#e3be6a', court: '#e3be6a', stupa: '#f3dca0', text: '#f3dca0', textEdge: 'rgba(10,12,24,0.9)', seal: '#c0392b', pagoda: '#e3be6a', tree: 'rgba(221,183,98,0.12)' },
  garden: { paper: '#dfe7c8', edge: '#7b8f5a', land: 'rgba(110,150,80,0.35)', water: '#8cc3cf', waterEdge: '#5f9fae', path: '#efe3c4', pathW: 2.2, paved: '#e6dcc2', hall: '#f4ecdc', hallEdge: '#8a6a4a', roof: '#4b5563', court: '#c9b48a', stupa: '#fbf6ea', text: '#4a2f1d', textEdge: 'rgba(255,250,240,0.95)', seal: '#b3281e', pagoda: '#a3291f', tree: 'rgba(70,120,60,0.55)' },
};

/** Deterministic jitter for brush and leaf placement. */
function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/**
 * Where each name was drawn (so a hovered destination's plaque can be lit up on top), and its plaque's box, as parts of
 * the map's size (left, top, right, bottom): what a press on it hits, however long the name is in the language shown.
 */
export const labelSpots = new Map<string, { x: number; z: number; big: boolean; box?: [number, number, number, number] }>();

export function drawStyledMap(g: CanvasRenderingContext2D, S: number, style: MapStyle, opts: { labels?: boolean } = {}) {
  const L = LOOKS[style], { k, s, X, Y, R, cx, cz } = mapProjector(S), r = rand(7);
  const frame = () => circle(S / 2, S / 2, R * s);
  const circle = (x: number, y: number, rad: number) => (g.beginPath(), g.arc(x, y, rad, 0, Math.PI * 2));
  const line = (pts: [number, number][]) => {
    g.beginPath();
    pts.forEach(([x, z], i) => (i ? g.lineTo(X(x), Y(z)) : g.moveTo(X(x), Y(z))));
  };

  // ---- ground: paper / lacquer / painted lawn, inside a round frame
  g.fillStyle = L.paper;
  g.fillRect(0, 0, S, S);
  g.save();
  frame();
  g.clip();
  g.fillStyle = L.land;
  g.fillRect(0, 0, S, S);
  if (style !== 'lacquer') {
    // soft blotches: paper fibres, or patches of lawn
    for (let i = 0; i < 260; i++) {
      g.fillStyle = style === 'ink' ? `rgba(120,100,70,${0.02 + r() * 0.03})` : `rgba(${80 + r() * 40},${130 + r() * 40},${60 + r() * 30},${0.08 + r() * 0.1})`;
      circle(r() * S, r() * S, (4 + r() * 18) * k);
      g.fill();
    }
  }
  // trees round the edge of the grounds
  g.fillStyle = L.tree;
  for (let i = 0; i < 420; i++) {
    const a = r() * Math.PI * 2, d = R * (0.8 + r() * 0.22), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    circle(X(x), Y(z), (1.4 + r() * 2.2) * k);
    g.fill();
  }

  // ---- water: rivers as washes, the pond
  g.lineCap = g.lineJoin = 'round';
  for (const rv of RIVERS) {
    g.strokeStyle = L.water;
    g.lineWidth = (rv.falls ? 2.4 : 4.2) * k;
    line(rv.points);
    g.stroke();
    g.strokeStyle = L.waterEdge;
    g.lineWidth = 0.5 * k;
    line(rv.points);
    g.stroke();
  }
  g.fillStyle = L.water;
  circle(X(POND.x), Y(POND.z), POND.radius * s);
  g.fill();
  g.strokeStyle = L.waterEdge;
  g.lineWidth = 0.8 * k;
  g.stroke();

  // ---- paths: brush strokes (ink: drawn twice, a little off, like a dry brush), gold threads, or stone walks
  for (const p of FOOTPATHS) {
    g.strokeStyle = L.path;
    g.lineWidth = L.pathW * k;
    line(p);
    g.stroke();
    if (style === 'ink') {
      g.lineWidth = 0.5 * k;
      g.beginPath();
      p.forEach(([x, z], i) => (i ? g.lineTo(X(x) + (r() - 0.5) * 1.2 * k, Y(z) + (r() - 0.5) * 1.2 * k) : g.moveTo(X(x), Y(z))));
      g.stroke();
    }
    if (style === 'garden') {
      g.strokeStyle = 'rgba(140,120,90,0.35)';
      g.lineWidth = 0.4 * k;
      g.setLineDash([1.2 * k, 1.6 * k]); // stepping stones
      line(p);
      g.stroke();
      g.setLineDash([]);
    }
  }
  g.fillStyle = L.paved;
  for (const p of PAVED) g.fillRect(X(p.maxX), Y(p.maxZ), (p.maxX - p.minX) * s, (p.maxZ - p.minZ) * s);
  g.fillStyle = L.seal;
  for (const b of allBridges()) {
    g.beginPath();
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, c], i) => {
      const [px, pz] = bridgePoint(b, (a * b.length) / 2, c * 1.2);
      i ? g.lineTo(X(px), Y(pz)) : g.moveTo(X(px), Y(pz));
    });
    g.closePath();
    g.fill();
  }

  // ---- buildings: halls with their roofs (a ridge and four hips), the stupa court, pagodas
  const roofed = (x: number, z: number, hx: number, hz: number) => {
    const x0 = X(x + hx), y0 = Y(z + hz), w = hx * 2 * s, d = hz * 2 * s;
    g.fillStyle = L.hall;
    g.fillRect(x0, y0, w, d);
    g.strokeStyle = L.hallEdge;
    g.lineWidth = (style === 'ink' ? 1.1 : 0.8) * k;
    g.strokeRect(x0, y0, w, d);
    // hip roof seen from above: ridge along the long side, hips to the corners
    const long = w >= d, inset = Math.min(w, d) / 2;
    const a = long ? [x0 + inset, y0 + d / 2] : [x0 + w / 2, y0 + inset], b = long ? [x0 + w - inset, y0 + d / 2] : [x0 + w / 2, y0 + d - inset];
    g.strokeStyle = L.roof;
    g.lineWidth = 0.5 * k;
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    for (const [cx, cy, e] of [[x0, y0, a], [x0, y0 + d, a], [x0 + w, y0, b], [x0 + w, y0 + d, b]] as const) {
      g.moveTo(cx, cy);
      g.lineTo(e[0], e[1]);
    }
    g.stroke();
  };
  for (const h of HALLS) {
    const [hx, hz] = hallHalf(h);
    roofed(h.x, h.z, hx, hz);
  }
  const d = DORM;
  for (const [x0, x1, z0, z1] of [[d.minX, d.maxX, d.minZ, d.minZ + d.wing], [d.minX, d.maxX, d.maxZ - d.wing, d.maxZ], [d.maxX - d.wing, d.maxX, d.minZ, d.maxZ]])
    roofed((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2);
  const sc = STUPA_COURT;
  g.strokeStyle = L.court;
  g.lineWidth = 1.2 * k;
  g.strokeRect(X(sc.x + sc.half), Y(sc.z + sc.half), sc.half * 2 * s, sc.half * 2 * s);
  g.fillStyle = L.stupa;
  circle(X(GREAT_STUPA.x), Y(GREAT_STUPA.z), (GREAT_STUPA.base / 2) * s);
  g.fill();
  g.strokeStyle = L.court;
  g.lineWidth = 0.6 * k;
  for (const f of [1, 0.66, 0.33]) (circle(X(GREAT_STUPA.x), Y(GREAT_STUPA.z), (GREAT_STUPA.base / 2) * s * f), g.stroke());
  for (const p of PAGODAS) {
    g.fillStyle = L.pagoda;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8, R = 4.2 * s;
      (i ? g.lineTo : g.moveTo).call(g, X(p.x) + Math.cos(a) * R, Y(p.z) + Math.sin(a) * R);
    }
    g.fill();
  }
  g.fillStyle = style === 'garden' ? 'rgba(232,140,40,0.85)' : L.path;
  for (const t of ALMOND_TREES) (circle(X(t.x), Y(t.z), 1.2 * k), g.fill());
  for (const t of TREE_PLOT_SPOTS) (circle(X(t.x), Y(t.z), 0.7 * k), g.fill());
  g.fillStyle = L.seal;
  g.fillRect(X(MOUNTAIN_GATE.x + MOUNTAIN_GATE.width / 2), Y(MOUNTAIN_GATE.z) - k, MOUNTAIN_GATE.width * s, 2.2 * k);
  g.restore();

  // ---- frame
  g.strokeStyle = L.edge;
  g.lineWidth = (style === 'lacquer' ? 2.2 : 3) * k;
  frame();
  g.stroke();
  if (style === 'lacquer') {
    g.lineWidth = 0.6 * k;
    circle(S / 2, S / 2, R * s - 3 * k);
    g.stroke();
  }

  // ---- names (gate halls: 休門◯臨 / 準提殿 — 九字 in a circle on the gate line)
  if (opts.labels !== false) drawStyledLabels(g, S, style);

  // ---- compass: four seals
  const seal = (txt: string, x: number, y: number) => {
    g.fillStyle = style === 'lacquer' ? '#c9a24a' : L.seal;
    g.beginPath();
    g.roundRect(x - 6 * k, y - 6 * k, 12 * k, 12 * k, 2 * k);
    g.fill();
    g.fillStyle = style === 'lacquer' ? '#141a2e' : '#fff6e6';
    g.font = `700 ${Math.round(8 * k)}px "Noto Serif TC", serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(txt, x, y + 0.5 * k);
  };
  seal(t('map.s'), S / 2, 9 * k);
  seal(t('map.n'), S / 2, S - 9 * k);
  seal(t('map.e'), 9 * k, S / 2);
  seal(t('map.w'), S - 9 * k, S / 2);
}

/** The names, wheel logos and flag strings over the map (their hit boxes into labelSpots). Drawn on their own by the big
  * map: live over its picture, each frame, so a name stays sharp and its size steady while panning a zoomed map. */
export function drawStyledLabels(g: CanvasRenderingContext2D, S: number, style: MapStyle) {
  const L = LOOKS[style], { k, X, Y } = mapProjector(S);
  labelSpots.clear();
  const label = (key: I18nKey, x: number, z: number, big = false, syllable?: string) => {
    const b = drawLabel(g, S, style, key, x, z, big, false, syllable);
    labelSpots.set(key, { x, z, big, box: [b[0] / S, b[1] / S, b[2] / S, b[3] / S] });
  };
  const wheelLogo = (x: number, z: number) => {
    const px = X(x), py = Y(z), r = 2.82 * k;
    g.save();
    const rim = style === 'lacquer' ? '#e3be6a' : style === 'garden' ? '#8a6a4a' : '#8a6a4a';
    const spoke = style === 'lacquer' ? '#e3be6a' : style === 'garden' ? '#8e2b1f' : '#a3291f';
    g.fillStyle = style === 'garden' ? 'rgba(244,236,220,0.96)' : L.paper;
    g.strokeStyle = rim;
    g.lineWidth = 0.65 * k;
    g.beginPath();
    g.arc(px, py, r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.arc(px, py, r * 0.74, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = spoke;
    g.lineWidth = 0.5 * k;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.beginPath();
      g.moveTo(px + Math.cos(a) * r * 0.22, py + Math.sin(a) * r * 0.22);
      g.lineTo(px + Math.cos(a) * r * 0.68, py + Math.sin(a) * r * 0.68);
      g.stroke();
      g.beginPath();
      g.arc(px + Math.cos(a) * r * 0.82, py + Math.sin(a) * r * 0.82, 0.42 * k, 0, Math.PI * 2);
      g.fillStyle = spoke;
      g.fill();
    }
    g.beginPath();
    g.strokeStyle = rim;
    g.arc(px, py, r * 0.22, 0, Math.PI * 2);
    g.fillStyle = style === 'garden' ? '#f4ecdc' : L.paper;
    g.fill();
    g.stroke();
    g.restore();
  };
  for (const h of HALLS) if (!h.lamps) label(h.nameKey as I18nKey, h.id === 'xukongzang' ? h.x + 8 : h.x, h.z, h.kind === 'hall', NINE_SYLLABLE_ON_HALL[h.id]); // (not the lamp hall, nor the flower garden: not places to fly to)
  // 皆 with 萬佛塔: ◯皆 / 萬佛塔 (same pattern as gate halls)
  label('map.stupa', GREAT_STUPA.x, GREAT_STUPA.z, true, NINE_SYLLABLE_MIDDLE);
  for (const p of PAGODAS) {
    const dx = p.x - GREAT_STUPA.x, dz = p.z - GREAT_STUPA.z, l = Math.hypot(dx, dz) || 1;
    label(p.nameKey as I18nKey, p.x + (dx / l) * 10, p.z + (dz / l) * 10);
  }
  label('map.plaza', PLAZA.x, PLAZA.z);
  for (const w of GREAT_WHEELS) wheelLogo(w.x, w.z); // (all four, where they stand: asked; the south pair only, by hand, before)
  label('map.pond', POND.x, POND.z);
  // (where you land, before the falls' pool, and the cliff temple's ledge: asked. Kept in from the map's edge and the West
  // seal by drawLabelText, as the falls' name was once covered by it)
  label('map.waterfall', WATERFALL_SPOT.x, WATERFALL_SPOT.z);
  if (travelAccess.testers) label('map.taktsang', TAKTSANG_SPOT.x, TAKTSANG_SPOT.z); // (flytest's only, while it's being built)
  label('map.orchard', (ORCHARD.minX + ORCHARD.maxX) / 2, (ORCHARD.minZ + ORCHARD.maxZ) / 2); // (its beds' middle: where its ring is, Fast travel)
  // 風馬旗: a string of five little flags at each hut where one is written; the first one named (and ridden to: TRAVEL_SPOTS)
  const flagString = (x: number, z: number) => {
    const px = X(x), py = Y(z), w = 1.5 * k;
    g.save();
    g.strokeStyle = 'rgba(70,50,34,0.9)';
    g.lineWidth = 0.35 * k;
    g.beginPath();
    g.moveTo(px - 2.5 * w - 0.4 * k, py - 0.9 * k);
    g.lineTo(px + 2.5 * w + 0.4 * k, py - 0.9 * k);
    g.stroke();
    ['#2f6fb5', '#f6f1e4', '#c23b2b', '#3f8f52', '#e6b93a'].forEach((c, i) => {
      g.fillStyle = c;
      g.fillRect(px + (i - 2.5) * w + 0.12 * k, py - 0.9 * k, w - 0.24 * k, 1.9 * k);
      g.strokeRect(px + (i - 2.5) * w + 0.12 * k, py - 0.9 * k, w - 0.24 * k, 1.9 * k);
    });
    g.restore();
  };
  for (const f of FLAG_TABLES) flagString(f.x, f.z);
  label('lectern.flags.title', FLAG_LABEL.x, FLAG_LABEL.z);
}

/** A place name: calligraphy with a red seal (ink), gold (lacquer), a little wooden plaque (garden; `lit` when hovered). */
/** A long name on two lines: a gate hall's gate (or court) over its name (生門 / 財神殿), English at its last space. */
function labelLines(text: string) {
  const gate = /^(.[門门]|成就|[寶宝]光明)(.{3,})$/.exec(text);
  if (gate) return [gate[1], gate[2]];
  // a long name all in characters (the great stupa's, 尊勝和平滿願寶塔): halved (on one line it covered the halls beside it)
  if (text.length >= 7 && /^[㐀-鿿豈-﫿가-힯]+$/.test(text)) return [text.slice(0, Math.ceil(text.length / 2)), text.slice(Math.ceil(text.length / 2))];
  if (text.length > 26 && text.includes(' ')) { // (a very long one in words, the great stupa's in Vietnamese or English: three lines, the longest as short as can be)
    const sp: number[] = [];
    for (let i = text.indexOf(' '); i > 0; i = text.indexOf(' ', i + 1)) sp.push(i);
    let best: [number, number] | null = null, bestLen = Infinity;
    for (let i = 0; i < sp.length; i++) for (let j = i + 1; j < sp.length; j++) {
      const len = Math.max(sp[i], sp[j] - sp[i] - 1, text.length - sp[j] - 1);
      if (len < bestLen) (bestLen = len), (best = [sp[i], sp[j]]);
    }
    if (best) return [text.slice(0, best[0]), text.slice(best[0] + 1, best[1]), text.slice(best[1] + 1)];
  }
  if (text.length > 10) { // (a long one in words: at the space nearest its middle, so neither line runs long)
    let at = -1;
    for (let i = text.indexOf(' '); i > 0; i = text.indexOf(' ', i + 1)) if (at < 0 || Math.abs(i - text.length / 2) < Math.abs(at - text.length / 2)) at = i;
    if (at > 0) return [text.slice(0, at), text.slice(at + 1)];
  }
  const sp = text.lastIndexOf(' ');
  return sp > 0 && text.length > 10 ? [text.slice(0, sp), text.slice(sp + 1)] : [text];
}

/**
 * `syllable`: 九字 character drawn in a circle on the first line
 * (e.g. 休門◯臨 / 準提殿).
 */
export function drawLabel(g: CanvasRenderingContext2D, S: number, style: MapStyle, key: I18nKey, x: number, z: number, big = false, lit = false, syllable?: string) {
  const lines = labelLines(t(key));
  // No gate prefix (地藏殿): put the 字 alone on the top line, hall name below.
  if (syllable && lines.length === 1) lines.unshift('');
  return drawLabelText(g, S, style, lines, x, z, big, lit, syllable);
}

/**
 * The big map zoomed in `z` times (minimap.ts BigMap). Its names are drawn smaller on the map, by the zoom's square
 * root, so on the screen they grow only that much (at 4× twice the size, not four times: still names, not signboards),
 * and come apart from each other as the places do.
 */
export const labelZoom = { z: 1 };

/**
 * Draw a plaque from raw lines; optional `syllable` is circled after the first line's text. Says where its plaque is
 * (left, top, right, bottom, in the map's pixels). A name in words (English, Vietnamese, Thai), several times as wide
 * as the same name in characters, in smaller letters, both its lines alike, and no wider than a hall's room on the map.
 */
export function drawLabelText(g: CanvasRenderingContext2D, S: number, style: MapStyle, lines: string[], x: number, z: number, big = false, lit = false, syllable?: string): [number, number, number, number] {
  const L = LOOKS[style], P = mapProjector(S), { X, Y } = P, Z = labelZoom.z, k = P.k / Math.sqrt(Z);
  const whole = (n: number) => Math.round(n * Z) / Z; // (whole pixels on the screen, at the zoom it's drawn at)
  const font = (n: number) => `600 ${whole(n)}px "Noto Serif TC", "Songti TC", serif`;
  const words = !/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(lines.join(''));
  let size = (big ? 5.4 : 4.7) * k * (words ? 0.74 : 1);
  if (words) { // (no wider than this: smaller still, to a point)
    g.font = font(size);
    const widest = Math.max(1, ...lines.map((l) => g.measureText(l).width)), most = (big ? 26 : 25) * k;
    if (widest > most) size *= Math.max(0.72, most / widest);
  }
  size = whole(size);
  const py = Y(z), lh = size * 1.12;
  let px = X(x);
  const sizeOf = (i: number) => (!words && lines.length > 1 && i < lines.length - 1 ? size * 0.82 : size);
  const circR = (i: number) => sizeOf(i) * 0.58;
  const plaqueFill = lit ? '#ffe7a6' : 'rgba(255,250,240,0.92)';
  const plaqueStroke = lit ? '#c98a16' : 'rgba(138,106,74,0.9)';
  const stackedVertical = !syllable && lines.length >= 3 && lines.every((l) => l.length === 1);
  // Syllable alone (皆): one circular badge — no oval plaque under a second circle.
  const circleOnly = !!syllable && lines.every((l) => !l);
  const lineW = (i: number) => {
    const sz = sizeOf(i);
    g.font = font(sz);
    const tw = lines[i] ? g.measureText(lines[i]).width : 0;
    if (i === 0 && syllable) return tw + (tw ? sz * 0.2 : 0) + circR(i) * 2;
    return tw;
  };
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const w = Math.max(0, ...lines.map((_, i) => lineW(i)));
  const top = py - ((lines.length - 1) * lh) / 2;
  const padX = stackedVertical ? 0.45 * k : 2.6 * k, edge = 16 * k + w / 2 + padX; // (kept in from the map's edge, clear of the compass's seals: the waterfall's, in words, ran into its West)
  px = Math.min(S - edge, Math.max(edge, px));

  const paintCircleBadge = (cx: number, cy: number, cr: number, ch: string, sz: number) => {
    if (style === 'garden') {
      if (lit) {
        g.shadowColor = 'rgba(255,214,110,0.95)';
        g.shadowBlur = 10 * k;
      }
      g.fillStyle = plaqueFill;
      g.strokeStyle = plaqueStroke;
      g.lineWidth = (lit ? 1.2 : 0.6) * k;
      g.beginPath();
      g.arc(cx, cy, cr, 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
      g.stroke();
    } else {
      g.beginPath();
      g.arc(cx, cy, cr, 0, Math.PI * 2);
      g.strokeStyle = L.text;
      g.lineWidth = Math.max(1, 0.7 * k);
      g.stroke();
    }
    g.font = font(sz * 0.78);
    if (style !== 'garden') {
      g.strokeStyle = L.textEdge;
      g.lineWidth = 2 * k;
      g.strokeText(ch, cx, cy + 0.4);
    }
    g.fillStyle = L.text;
    g.fillText(ch, cx, cy + 0.4);
  };

  const box: [number, number, number, number] = circleOnly
    ? [px - circR(0), py - circR(0), px + circR(0), py + circR(0)]
    : [px - w / 2 - padX, top - size * 0.6, px + w / 2 + padX, top - size * 0.6 + size * 1.2 + (lines.length - 1) * lh];
  if (circleOnly && syllable) {
    paintCircleBadge(px, py, circR(0), syllable, sizeOf(0));
    return box;
  }

  if (style === 'garden') {
    if (lit) {
      g.shadowColor = 'rgba(255,214,110,0.95)';
      g.shadowBlur = 10 * k;
    }
    g.fillStyle = plaqueFill;
    g.strokeStyle = plaqueStroke;
    g.lineWidth = (lit ? 1.2 : 0.6) * k;
    g.beginPath();
    g.roundRect(box[0], box[1], box[2] - box[0], box[3] - box[1], 2.5 * k);
    g.fill();
    g.shadowBlur = 0;
    g.stroke();
  }
  lines.forEach((l, i) => {
    const sz = sizeOf(i), cy = top + i * lh;
    g.font = font(sz);
    if (i === 0 && syllable) {
      const tw = l ? g.measureText(l).width : 0;
      const cr = circR(i);
      const gap = l ? sz * 0.2 : 0;
      const total = tw + gap + cr * 2;
      const left = px - total / 2;
      if (l) {
        const tx = left + tw / 2;
        if (style !== 'garden') {
          g.strokeStyle = L.textEdge;
          g.lineWidth = 2.6 * k;
          g.strokeText(l, tx, cy);
        }
        g.fillStyle = L.text;
        g.fillText(l, tx, cy);
      }
      // Circle stroke only — plaque already wraps the whole label.
      const cx = left + tw + gap + cr;
      g.beginPath();
      g.arc(cx, cy, cr, 0, Math.PI * 2);
      g.strokeStyle = style === 'garden' ? plaqueStroke : L.text;
      g.lineWidth = Math.max(0.5, 0.35 * k);
      g.stroke();
      g.font = font(sz * 0.78);
      if (style !== 'garden') {
        g.strokeStyle = L.textEdge;
        g.lineWidth = 2 * k;
        g.strokeText(syllable, cx, cy + 0.4);
      }
      g.fillStyle = L.text;
      g.fillText(syllable, cx, cy + 0.4);
      return;
    }
    if (style !== 'garden') {
      g.strokeStyle = L.textEdge;
      g.lineWidth = 2.6 * k;
      g.strokeText(l, px, cy);
    }
    g.fillStyle = L.text;
    g.fillText(l, px, cy);
  });
  if (style === 'ink' && big) {
    g.fillStyle = L.seal;
    g.fillRect(px + w / 2 + 1.5 * k, py - 2.2 * k, 3.6 * k, 4.4 * k);
  }
  return box;
}

