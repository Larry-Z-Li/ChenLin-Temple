import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEITIES } from '../config/deities';
import { hallBay, hallYaw, PLATFORM_H, type HallDef } from '../config/layout';
import { THEME } from '../config/theme';
import type { Instrument, OfferingTable, Seat, WorldContext } from '../core/context';
import { groundShadow } from '../world/groundShadows';
import { ceilingTexture } from '../core/textures';
import { assetUrl, ownServerUrl, type ThangkaEntry } from '../content/manifest';
import { canvasScale, chipKeepsCanvas, pictureCap } from '../core/phoneMemory';
import { showThangka } from '../ui/thangkaView';
import { inscription, localized, t, type I18nKey } from '../i18n';
import { clamp } from '../core/math';
import { hallAt, nearHall } from '../core/interiorCull';
import { furnishHall, hangPalaceLanterns, type CushionBlock } from './hallFurnishings';
import { box, cylinder, mat } from './materials';
import { CUSHION_PROFILE } from './cushion';
import { lacquerAltar } from './altar';
import { plaster } from './plaster';
import { surface } from './surfaces';
import { bellWindow, cutHole, irimoyaRoof, roofTexture } from './japaneseRoof';
import { roofTileNormal } from '../core/surfaceDetail';
import { buildOfferingTable, TABLE_LENGTH } from './offeringTable';
import { doorMantra, doorMantraForHall, doorMantraNameKey, doorMantraSrc, doorPlaque, doorPlaqueHeight, doorPlaquesFlankingForHall } from './doorPlaques';
import { buildStatueSlot } from './statue';
import { nameBoard } from './signs';
import { haloPoints, nightGlow } from '../world/nightGlow';
import { buildThangka } from './thangka';
import { addLamp, addLampAt } from '../world/lightPool';

const T = 0.4; // wall thickness
const PORCH = 1.6; // platform margin around the walls
const DOOR_H = 3.9;
/** Two-deity halls: statue half-spacing from centre, and slots 1–2 hang (outboard of the statues). */
export const TWO_DEITY_SPREAD = 1.8;
export const TWO_DEITY_THANGKA_REACH = 5.3; // was 5.5 at spread 2; keep ~3.5 m centre-to-centre past each statue

/** 禅宗様 colours: natural and dark wood, a dark grey tile roof. */
const ZEN_WOOD = 0x5a3b26, ZEN_WOOD_DARK = 0x3f2a1c, ZEN_ROOF = 0x5a5752;

/**
 * Build a hall. Halls facing east or west are built facing south around the origin inside a turned
 * group, and everything they register with the world (collisions, floors, steps, seats, offering
 * tables, instruments) is turned into place on the way through.
 */
/** Every hall's hanging lanterns (front and all round the eaves) and wind bells, gathered as the halls are built. */
interface Hang { p: THREE.Vector3; q: THREE.Quaternion; hall: { x: number; z: number; layer: number } | null; amp: number; speed: number; phase: number }
const frontLanterns: Hang[] = [], eaveLanterns: Hang[] = [], windBells: Hang[] = [];

/**
 * All the halls' lanterns and wind bells, one InstancedMesh per part (cord, body, caps, tassel; bell cords, bronze) for
 * all halls together, and the lanterns' glow as one set of points seen from anywhere. The front lanterns and the bells
 * sway: their instance matrices are rewritten each frame while a hall is near. Call after the halls, before the night
 * lights are built.
 */

export function buildEaveLanterns(ctx: WorldContext) {
  const lanterns = [...frontLanterns, ...eaveLanterns];
  if (!lanterns.length && !windBells.length) return;
  const cord = 0.55, glow: number[] = [], glowCol: number[] = [];
  const gold = mat(THEME.goldLeaf, { metalness: 0.7, roughness: 0.35 });
  const cordMat = mat(0x2a1a10), tasselMat = mat(0xb81d18, { roughness: 0.9 });
  const bronze = mat(0x5f7a5a, { metalness: 0.6, roughness: 0.45, side: THREE.DoubleSide });
  const cyl = (rt: number, rb: number, h: number, y: number, seg: number) => new THREE.CylinderGeometry(rt, rb, h, seg).translate(0, y + h / 2, 0);
  const lanternParts: [THREE.BufferGeometry, THREE.Material, number][] = [
    [cyl(0.012, 0.012, cord, -cord, 4), cordMat, lanterns.length],
    [new THREE.SphereGeometry(0.32, 8, 6).scale(1, 1.12, 1).translate(0, -cord - 0.38, 0), nightGlow.lanternBody, lanterns.length],
    [mergeGeometries([cyl(0.15, 0.15, 0.07, -cord - 0.05, 14), cyl(0.15, 0.15, 0.07, -cord - 0.78, 14)])!, gold, lanterns.length],
    [cyl(0.025, 0.05, 0.32, -cord - 1.12, 8), tasselMat, frontLanterns.length],
  ];
  const bellParts: [THREE.BufferGeometry, THREE.Material][] = [
    [mergeGeometries([cyl(0.008, 0.008, 0.22, -0.22, 4), cyl(0.005, 0.005, 0.2, -0.5, 4)])!, cordMat],
    [mergeGeometries([
      new THREE.LatheGeometry([[0.001, 0], [0.05, -0.01], [0.075, -0.06], [0.1, -0.16], [0.12, -0.22]].map(([r, y]) => new THREE.Vector2(r, y)), 16).translate(0, -0.22, 0).toNonIndexed(),
      new THREE.BoxGeometry(0.11, 0.17, 0.008).translate(0, -0.58, 0).toNonIndexed(),
    ])!, bronze],
  ];
  const meshes: { im: THREE.InstancedMesh; hangs: Hang[] }[] = [];
  for (const [geo, m, n] of lanternParts) if (n) meshes.push({ im: new THREE.InstancedMesh(geo, m, n), hangs: lanterns });
  for (const [geo, m] of bellParts) if (windBells.length) meshes.push({ im: new THREE.InstancedMesh(geo, m, windBells.length), hangs: windBells });
  const mx = new THREE.Matrix4(), qs = new THREE.Quaternion(), eu = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  const place = (h: Hang, time: number) => {
    if (h.amp) { eu.set(Math.sin(time * h.speed * 0.7 + h.phase * 1.3) * h.amp * 0.6, 0, Math.sin(time * h.speed + h.phase) * h.amp); qs.setFromEuler(eu).premultiply(h.q); } else qs.copy(h.q);
    mx.compose(h.p, qs, one);
  };
  for (const { im, hangs } of meshes) {
    hangs.forEach((h, i) => { place(h, 0); im.setMatrixAt(i, mx); });
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.computeBoundingSphere();
    im.boundingSphere!.radius += 2; // (room for the sway)
    ctx.scene.add(im);
  }
  let i = 0;
  for (const h of lanterns) {
    const by = h.p.y - cord - 0.38;
    glow.push(h.p.x, by, h.p.z);
    glowCol.push(1, 0.5, 0.26);
    if (!h.amp && i++ % 2 === 0) addLamp({ x: h.p.x, y: by, z: h.p.z, color: 0xff7a40, intensity: 3, range: 8, decay: 1.4 });
  }
  ctx.scene.add(haloPoints(glow, glowCol, 1.9, 0.55));
  const swayers = [...frontLanterns, ...windBells];
  ctx.updaters.push((_dt, time) => {
    for (const h of swayers) if (h.hall && h.hall.layer < 0) h.hall.layer = hallAt(h.hall.x, h.hall.z);
    for (const { im, hangs } of meshes) {
      let touched = false;
      hangs.forEach((h, k) => {
        if (!h.amp || !h.hall || !nearHall(h.hall.layer, 60)) return; // (too far to see it sway)
        place(h, time);
        im.setMatrixAt(k, mx);
        touched = true;
      });
      if (touched) im.instanceMatrix.needsUpdate = true;
    }
  });
  frontLanterns.length = eaveLanterns.length = windBells.length = 0;
}

export function buildHall(ctx: WorldContext, def: HallDef, models: Record<string, string>, thangkas: ThangkaEntry[]) {
  const yaw = hallYaw(def);
  if (!yaw) return buildHallSouth(ctx, def, models, thangkas);
  const root = new THREE.Group();
  root.name = `hall-${def.id}`;
  root.position.set(def.x, 0, def.z);
  root.rotation.y = yaw;
  ctx.scene.add(root);
  return buildHallSouth(turnedContext(ctx, def.x, def.z, yaw, root), { ...def, x: 0, z: 0 }, models, thangkas);
}

/** A WorldContext whose registrations are turned by `yaw` about (ox, oz); meshes go into `root`. */
function turnedContext(ctx: WorldContext, ox: number, oz: number, yaw: number, root: THREE.Group): WorldContext {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const X = (x: number, z: number) => ox + x * c + z * s, Z = (x: number, z: number) => oz - x * s + z * c;
  const aabb = (x0: number, x1: number, z0: number, z1: number) => {
    const xs = [X(x0, z0), X(x1, z0), X(x0, z1), X(x1, z1)], zs = [Z(x0, z0), Z(x1, z0), Z(x0, z1), Z(x1, z1)];
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  };
  const vec = (x: number, z: number): [number, number] => [x * c + z * s, -x * s + z * c];
  const collisions = {
    addBox: (x0: number, x1: number, z0: number, z1: number) => { const b = aabb(x0, x1, z0, z1); ctx.collisions.addBox(b.minX, b.maxX, b.minZ, b.maxZ); },
    addBoxCentered: (x: number, z: number, w: number, d: number) => ctx.collisions.addBoxCentered(X(x, z), Z(x, z), Math.abs(c) * w + Math.abs(s) * d, Math.abs(s) * w + Math.abs(c) * d),
    addCircle: (x: number, z: number, r: number) => ctx.collisions.addCircle(X(x, z), Z(x, z), r),
  };
  const ground = {
    addPad: (x0: number, x1: number, z0: number, z1: number, h: number) => { const b = aabb(x0, x1, z0, z1); ctx.ground.addPad(b.minX, b.maxX, b.minZ, b.maxZ, h); },
    // a north–south ramp turned a quarter becomes an east–west one
    addRamp: (x0: number, x1: number, z0: number, z1: number, h0: number, h1: number) => {
      const b = aabb(x0, x1, z0, z1);
      ctx.ground.addRampX(b.minZ, b.maxZ, X((x0 + x1) / 2, z0), X((x0 + x1) / 2, z1), h0, h1);
    },
    heightAt: (x: number, z: number) => ctx.ground.heightAt(X(x, z), Z(x, z)),
  };
  const seats = {
    set: (id: string, st: Seat) => ctx.seats.set(id, { ...st, x: X(st.x, st.z), z: Z(st.x, st.z), yaw: st.yaw + yaw, exit: vec(...st.exit) }),
  };
  const offeringTables = {
    push: (t: OfferingTable) =>
      ctx.offeringTables.push({
        ...t, x: X(t.x, t.z), z: Z(t.x, t.z), facing: yaw,
        slots: t.slots.map((p) => ({ ...p, x: X(p.x, p.z), z: Z(p.x, p.z) })),
        vases: t.vases?.map((p) => ({ ...p, x: X(p.x, p.z), z: Z(p.x, p.z) })),
        chalices: t.chalices?.map((p) => ({ ...p, x: X(p.x, p.z), z: Z(p.x, p.z) })),
        perfume: t.perfume?.map((p) => ({ ...p, x: X(p.x, p.z), z: Z(p.x, p.z) })),
        bowl: t.bowl && { ...t.bowl, x: X(t.bowl.x, t.bowl.z), z: Z(t.bowl.x, t.bowl.z) },
        stand: t.stand && { x: X(t.stand.x, t.stand.z), z: Z(t.stand.x, t.stand.z) },
      }),
  };
  const instruments = { push: (i: Instrument) => ctx.instruments.push({ ...i, x: X(i.x, i.z), z: Z(i.x, i.z) }) };
  const interactions = {
    add: (item: Parameters<WorldContext['interactions']['add']>[0]) =>
      ctx.interactions.add({ ...item, x: X(item.x, item.z), z: Z(item.x, item.z) }),
  };
  return { ...ctx, scene: root as unknown as THREE.Scene, collisions, ground, seats, offeringTables, instruments, interactions } as unknown as WorldContext;
}

function buildHallSouth(ctx: WorldContext, def: HallDef, models: Record<string, string>, thangkas: ThangkaEntry[]) {
  const g = new THREE.Group();
  g.name = `hall-${def.id}`;
  ctx.scene.add(g);

  const { x: hx, z: hz, width, depth, wallHeight: H } = def;
  // a low hall (the lamp hall, 4.5 m walls) has a lower door, so its name plaque fits in the band above it (and no 裳階
  // skirt where there's no room for both)
  const doorH = Math.min(DOOR_H, H - 1.4), skirt = H - doorH >= 2;
  const hw = width / 2, hd = depth / 2;
  const F = PLATFORM_H;
  const front = hz + hd, back = hz - hd;
  const isShrine = def.kind === 'shrine';

  // ---- Platform + stairs ----
  g.add(box(width + PORCH * 2, F, depth + PORCH * 2, surface('stone', THEME.platformStone), hx, 0, hz));
  ctx.ground.addPad(hx - hw - PORCH, hx + hw + PORCH, back - PORCH, front + PORCH, F);
  const stairs = (dir: 1 | -1, w: number) => {
    const edge = dir > 0 ? front + PORCH : back - PORCH;
    for (let i = 0; i < 3; i++) {
      const h = (F * (3 - i)) / 3;
      g.add(box(w, h, 0.7, surface('stone', THEME.platformStone), hx, 0, edge + dir * (0.35 + i * 0.7)));
    }
    ctx.ground.addRamp(hx - w / 2, hx + w / 2, edge, edge + dir * 2.1, F, 0);
  };
  stairs(1, isShrine ? 4 : 7);
  if (def.backDoor) stairs(-1, 5);

  // ---- Floor ----
  // dark wooden planks, tinted to the old floor colour, running parallel to the back wall whichever way the hall faces
  g.add(box(width, 0.04, depth, surface('planks', THEME.floor, { turn: def.facing === 'east' || def.facing === 'west' }), hx, F, hz, false));

  // ---- Walls (halls) or open columns (shrine) ----
  const blocker = (m: THREE.Mesh) => {
    ctx.cameraBlockers.push(m);
    return m;
  };
  const wallMat = plaster();
  const baseMat = surface('darkWood', ZEN_WOOD_DARK); // 禅宗様: dark wood skirting, not a red band
  const wallX = (x0: number, x1: number, z: number) => {
    const w = x1 - x0, cx = (x0 + x1) / 2;
    g.add(blocker(box(w, H, T, wallMat, cx, F, z)));
    g.add(box(w + 0.06, 1.0, T + 0.06, baseMat, cx, F, z)); // a little past the wall's ends: no flush faces at door jambs
    ctx.collisions.addBox(x0, x1, z - T / 2, z + T / 2);
  };
  const wallZ = (z0: number, z1: number, x: number) => {
    const d = z1 - z0, cz = (z0 + z1) / 2;
    g.add(blocker(box(T, H, d, wallMat, x, F, cz)));
    g.add(box(T + 0.06, 1.0, d + 0.06, baseMat, x, F, cz));
    ctx.collisions.addBox(x - T / 2, x + T / 2, z0, z1);
  };
  const lintel = (dw: number, z: number) => g.add(blocker(box(dw, H - doorH, T, wallMat, hx, F + doorH, z)));

  const fd = width > 40 ? 7 : 5; // front door width
  if (!isShrine) {
    wallX(hx - hw, hx - fd / 2, front);
    wallX(hx + fd / 2, hx + hw, front);
    lintel(fd, front);
    if (def.backDoor) {
      wallX(hx - hw, hx - 2, back);
      wallX(hx + 2, hx + hw, back);
      lintel(4, back);
    } else wallX(hx - hw, hx + hw, back);
    wallZ(back, front, hx - hw);
    wallZ(back, front, hx + hw);

    // Ceiling
    // Painted coffered ceiling. Under a two-tier roof the middle opens up into a raised bay (藻井),
    // so the inside gains some of the height the roof shows outside.
    const ceilPlane = (w: number, d: number, cx: number, cz: number, y: number) => {
      const tex = ceilingTexture().clone();
      tex.repeat.set(w / 2.4, d / 2.4);
      tex.needsUpdate = true;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, side: THREE.DoubleSide }));
      m.position.set(cx, y, cz);
      g.add(blocker(m));
    };
    if (def.roofTiers === 2) {
      // keep the bay under the lower roof and below the clerestory
      const rw = width * 0.5, rd = depth * 0.4, RC = hallBay(def)!.rise, y = F + H - 0.02;
      ceilPlane(width, (depth - rd) / 2, hx, hz + (rd + depth) / 4, y);
      ceilPlane(width, (depth - rd) / 2, hx, hz - (rd + depth) / 4, y);
      ceilPlane((width - rw) / 2, rd, hx + (rw + width) / 4, hz, y);
      ceilPlane((width - rw) / 2, rd, hx - (rw + width) / 4, hz, y);
      ceilPlane(rw, rd, hx, hz, y + RC);
      const side = mat(THEME.beam, { roughness: 0.6, side: THREE.DoubleSide });
      for (const s of [-1, 1]) {
        g.add(blocker(box(rw, RC, 0.08, side, hx, y, hz + s * rd / 2, false)));
        g.add(blocker(box(0.08, RC, rd, side, hx + s * rw / 2, y, hz, false)));
        g.add(box(rw + 0.2, 0.16, 0.16, mat(THEME.goldLeaf, { metalness: 0.7, roughness: 0.35 }), hx, y - 0.08, hz + s * rd / 2, false));
        g.add(box(0.16, 0.16, rd + 0.2, mat(THEME.goldLeaf, { metalness: 0.7, roughness: 0.35 }), hx + s * rw / 2, y - 0.08, hz, false));
      }
    } else if (def.ceiling) {
      const { base, painting } = paintedCeiling(def.ceiling, width, depth);
      base.position.set(hx, F + H - 0.02, hz);
      painting.position.set(hx, F + H - 0.025, hz);
      g.add(blocker(base), painting);
    } else ceilPlane(width, depth, hx, hz, F + H - 0.02);
  }

  // Dark wooden beams under the eaves (禅宗様)
  const beamMat = surface('darkWood', ZEN_WOOD_DARK);
  const bandY = F + H - 0.7;
  g.add(box(width + 0.6, 0.7, 0.3, beamMat, hx, bandY, front + 0.1));
  g.add(box(width + 0.6, 0.7, 0.3, beamMat, hx, bandY, back - 0.1));
  g.add(box(0.3, 0.7, depth + 0.6, beamMat, hx - hw - 0.1, bandY, hz));
  g.add(box(0.3, 0.7, depth + 0.6, beamMat, hx + hw + 0.1, bandY, hz));
  g.add(box(width + 0.7, 0.18, 0.34, surface('darkWood', ZEN_WOOD), hx, bandY - 0.18, front + 0.1));

  // Porch columns (front), or corner columns for the open shrine
  const colMat = surface('darkWood', ZEN_WOOD, { grain: 'up' });
  const colZs = isShrine ? [front - 0.4, back + 0.4] : [front + 1.0];
  const nCols = isShrine ? 2 : Math.max(4, 2 * Math.round(width / 8));
  for (const cz of colZs)
    for (let i = 0; i < nCols; i++) {
      const cx = hx - hw + 0.4 + (i * (width - 0.8)) / (nCols - 1);
      g.add(cylinder(0.24, 0.27, H, colMat, cx, F, cz, 12));
      ctx.collisions.addCircle(cx, cz, 0.3);
    }

  // Column couplets (楹聯) on the two columns flanking the door: 上聯 right (east), 下聯 left (west).
  if (def.couplet && !isShrine) {
    const xs = Array.from({ length: nCols }, (_, i) => hx - hw + 0.4 + (i * (width - 0.8)) / (nCols - 1));
    const right = Math.min(...xs.filter((v) => v > hx)), left = Math.max(...xs.filter((v) => v < hx));
    def.couplet.forEach((text, i) => {
      const board = nameBoard(() => text, { w: 0.42, h: 2.9, tone: 'lacquer', vertical: true, texW: 136, texH: 1024 });
      board.position.set(i === 0 ? right : left, F + 2.35, front + 1.0 + 0.29);
      g.add(board);
    });
  }

  // ---- 禅宗様 walls: dark posts and a tie beam framing the plaster, bell-shaped windows (花頭窓) on the sides ----
  if (!isShrine) {
    const post = surface('darkWood', ZEN_WOOD, { grain: 'up' }), out = T / 2 + 0.03;
    const doors: [number, number][] = [[hx - fd / 2 - 0.2, hx + fd / 2 + 0.2]];
    const clear = (x: number, gaps: [number, number][]) => !gaps.some(([a, b]) => x > a && x < b);
    const nX = Math.max(3, Math.round(width / 3.2)), nZ = Math.max(3, Math.round(depth / 3.2));
    for (let i = 0; i <= nX; i++) {
      const x = hx - hw + (i * width) / nX;
      if (clear(x, doors)) g.add(box(0.26, H, 0.06, post, x, F, front + out));
      if (!def.backDoor || clear(x, [[hx - 2.2, hx + 2.2]])) g.add(box(0.26, H, 0.06, post, x, F, back - out));
    }
    for (let i = 0; i <= nZ; i++) for (const s of [-1, 1]) g.add(box(0.06, H, 0.26, post, hx + s * (hw + out), F, back + (i * depth) / nZ));
    // the tie beam (長押) across each wall, broken at the doors
    for (const [x0, x1] of [[hx - hw, hx - fd / 2], [hx + fd / 2, hx + hw]]) g.add(box(x1 - x0, 0.2, 0.07, post, (x0 + x1) / 2, F + 2.3, front + out + 0.01));
    for (const s of [-1, 1]) g.add(box(0.07, 0.2, depth, post, hx + s * (hw + out + 0.01), F + 2.3, hz));
    const winMat = mat(0x2a1d14, { roughness: 0.8, side: THREE.DoubleSide });
    for (const s of [-1, 1])
      for (const wz of [hz - depth / 4, hz + depth / 4]) {
        const win = new THREE.Mesh(bellWindow(1.3, 1.7), winMat);
        win.position.set(hx + s * (hw + out + 0.02), F + 1.25, wz);
        win.rotation.y = s * Math.PI / 2;
        g.add(win);
      }
  }

  // ---- Flanking door plaques (十相自在 etc.): from assets/plaques/index.json halls.*.flanking — either side of the door ----
  const flankingId = !isShrine ? doorPlaquesFlankingForHall(def.id) : null;
  if (flankingId) {
    const nX = Math.max(3, Math.round(width / 3.2)), posts = Array.from({ length: nX + 1 }, (_, i) => hx - hw + (i * width) / nX);
    const near = Math.min(...posts.filter((x) => x > hx + fd / 2 + 0.2)) - hx - 0.13; // (the first post past the door: its near edge)
    const w = Math.min(2.05, near - fd / 2 - 0.3), ph = doorPlaqueHeight(w); // (all but filling the plaster: 15 cm clear each side)
    for (const s of [-1, 1]) {
      const p = doorPlaque(flankingId, w);
      p.position.set(hx + (s * (fd / 2 + near)) / 2, F + 2.6 - ph / 2, front + T / 2 + 0.085); // (clear of the tie beam's face)
      g.add(p);
    }
  }

  // ---- 门槛咒牌: doorway mantra from assets/plaques/index.json, inside above every hall door ----
  if (!isShrine) {
    // Compact yellow stickers on the small lamp hall; tall banners on ordinary halls
    const small = !!def.lamps || H < 5.5 || width < 20;
    const hangMenkan = (doorW: number, z: number, inward: 1 | -1, which: 'frontDoorMantra' | 'backDoorMantra') => {
      const id = doorMantraForHall(def.id, which);
      const nameKey = doorMantraNameKey(id);
      const w = small ? Math.min(doorW * 0.42, 1.7) : Math.min(doorW * 0.52, 2.6);
      const p = doorMantra(id, w);
      // 0.7 m above the door lip on tall halls; a little lower in a short lintel band
      const y = F + doorH + (small ? 0.45 : 0.7);
      p.position.set(hx, y, z + inward * (T / 2 + 0.03));
      p.rotation.y = inward > 0 ? 0 : Math.PI; // face into the hall
      g.add(p);
      // E to view whole, as with a thangka (stand inside the hall facing the door)
      ctx.interactions.add({
        id: `doorway-mantra-${def.id}-${which}`,
        x: hx,
        z: z + inward * 1.4,
        radius: small ? 1.6 : 2.2,
        prompt: () => ({ text: t('prompt.viewThangka', { name: t(nameKey) }) }),
        onInteract: () => showThangka(doorMantraSrc(id), t(nameKey)),
      });
    };
    hangMenkan(fd, front, -1, 'frontDoorMantra');
    if (def.backDoor) hangMenkan(4, back, 1, 'backDoorMantra');
  }

  // ---- Roof ----
  const eave = isShrine ? 1.6 : 2.4;
  // (the tiles' relief too, so light runs along the rows: core/surfaceDetail.ts; glazed, a little glossier than before)
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTexture('tile', ZEN_ROOF), normalMap: roofTileNormal(), roughness: 0.6, side: THREE.DoubleSide });
  const gableMat = plaster(THREE.DoubleSide), edgeMat = surface('darkWood', ZEN_WOOD_DARK, { side: THREE.DoubleSide });
  const ridgeMat = mat(0x2b2b2e, { roughness: 0.7 });
  /** A curved 入母屋 roof (gable < 1) or a hipped skirt (gable ≈ 1); returns how high its corners turn up. */
  const addRoof = (W: number, D: number, RH: number, y: number, o: { gable: number; curve: number; upturn: number }, ring = false) => {
    const upturn = Math.min(o.upturn, 1.5 / (0.9 * RH)); // corners rise at most ~1.5 m
    const r = irimoyaRoof(W, D, RH, { ...o, upturn });
    if (ring) r.roof = cutHole(r.roof, hw + T / 2, hd + T / 2); // only outside the walls (inside is the room)
    r.roof.computeVertexNormals();
    r.gable.computeVertexNormals();
    const roof = new THREE.Mesh(r.roof, roofMat), gable = new THREE.Mesh(r.gable, gableMat), edge = new THREE.Mesh(r.edge, edgeMat);
    for (const m of [roof, gable, edge]) m.position.set(hx, y, hz);
    roof.castShadow = roof.receiveShadow = true;
    g.add(roof, gable, edge);
    if (o.gable < 0.99) {
      const xr = W / 2 - (o.gable * D) / 2; // the ridge runs between the gables
      g.add(box(xr * 2 + 0.4, 0.4, 0.42, ridgeMat, hx, y + r.ridge - 0.12, hz));
      for (const s of [-1, 1]) g.add(box(0.42, 0.85, 0.5, ridgeMat, hx + s * (xr + 0.1), y + r.ridge - 0.12, hz)); // 鴟尾-like ends
    }
    return upturn * RH * 0.9;
  };
  const W = width + eave * 2, D = depth + eave * 2;
  let lift = 0;
  if (def.roofTiers === 2) {
    const RH = D * 0.38;
    lift = addRoof(W, D, RH * 0.5, F + H, { gable: 0.999, curve: 1.25, upturn: 0.35 });
    const cy = F + H + RH * 0.3;
    // the upper storey's walls run right down to the wall-tops, so no gap opens under the curved lower roof
    // (walls, not a solid block: the raised ceiling bay inside stays open)
    const uw = width * 0.74, ud = depth * 0.62, uy = F + H, uh = cy + 1.8 - uy;
    for (const s of [-1, 1]) {
      g.add(box(uw, uh, 0.3, wallMat, hx, uy, hz + s * (ud / 2 - 0.15)));
      g.add(box(0.3, uh, ud, wallMat, hx + s * (uw / 2 - 0.15), uy, hz));
    }
    g.add(box(width * 0.74 + 0.3, 0.6, depth * 0.62 + 0.3, beamMat, hx, cy + 1.2, hz));
    addRoof(width * 0.74 + eave * 2, depth * 0.62 + eave * 2, RH * 0.7, cy + 1.8, { gable: 0.55, curve: 1.7, upturn: 0.5 });
  } else {
    if (!isShrine && skirt) addRoof(width + 2.6, depth + 2.6, 1.3, F + doorH + 0.25, { gable: 0.999, curve: 1.2, upturn: 0.35 }, true); // 裳階, above the door
    lift = addRoof(W, D, D * 0.36, F + H, { gable: 0.55, curve: 1.7, upturn: 0.5 });
  }

  // ---- Red lanterns under the front eave, wind bells at the eave corners (gently swaying) ----
  // Gathered here and built for every hall at once (see buildEaveLanterns): front and eave lanterns, bells.
  const lanternXs = isShrine ? [-2.4, 2.4] : width > 40 ? [-20, -12, -4, 4, 12, 20] : width < 20 ? [-5.4, 5.4] : [-8.6, -4.2, 4.2, 8.6];
  const hroot = ctx.scene as unknown as THREE.Object3D, hq = new THREE.Quaternion(), hcenter = new THREE.Vector3(hx, 0, hz);
  hroot.updateWorldMatrix(true, false);
  hroot.getWorldQuaternion(hq);
  hroot.localToWorld(hcenter);
  const hallPos = { x: hcenter.x, z: hcenter.z, layer: -1 };
  const hang = (list: Hang[], x: number, y: number, z: number, amp = 0, speed = 0, phase = 0) => list.push({ p: hroot.localToWorld(new THREE.Vector3(x, y, z)), q: hq.clone(), hall: hallPos, amp, speed, phase });
  for (const lx of lanternXs) {
    hang(frontLanterns, hx + lx, F + H - 0.1, isShrine ? front + 0.9 : front + 1.85, 0.04, 1.1, lx);
    const f = frontLanterns[frontLanterns.length - 1];
    addLamp({ x: f.p.x, y: f.p.y - 0.93, z: f.p.z, color: 0xff7a40, intensity: 20, range: 11, decay: 1.5 });
  }
  // ...and lanterns all round under the eaves, every 4 m or so (clear of the front ones, the door and the corner bells)
  if (!isShrine) {
    const ox = hw + eave - 0.55, oz = hd + eave - 0.55, y = F + H - 0.1;
    const put = (lx: number, lz: number) => hang(eaveLanterns, hx + lx, y, hz + lz);
    const along = (len: number, at: (t: number) => void) => { const n = Math.max(2, Math.round((len * 2) / 4)); for (let i = 1; i < n; i++) at(-len + (i * 2 * len) / n); };
    along(ox, (t) => { put(t, -oz); if (Math.abs(t) > 3 && lanternXs.every((lx) => Math.abs(lx - t) > 2)) put(t, oz); }); // back, and front
    along(oz, (t) => { put(-ox, t); put(ox, t); }); // the sides
  }
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    hang(windBells, hx + sx * (hw + eave - 0.3), F + H + lift * 0.8 - 0.05, hz + sz * (hd + eave - 0.3), 0.14, 2.3, sx * 3 + sz); // under the up-turned corner
  }

  // ---- Name plaque over the door (re-rendered on language change) ----
  // (the lettering drawn just in front of its board: 6 mm out and pulled forward in depth, or from afar the board shows
  // through it in flickering bands)
  const plaqueW = Math.min(width * 0.6, 7, isShrine ? 7 : (H - doorH - 0.35) / 0.1875); // (fits between the door and the eaves)
  const plaque = nameBoard(() => inscription(t(def.nameKey as I18nKey)), { w: plaqueW, h: plaqueW * 0.1875, tone: 'blue', texW: 1024, texH: 192 });
  // (a shrine's on the eave beam: out past its face, front + 0.27, as a hall's is; it had sat a centimetre behind it, the
  // beam's face through its lettering in broken, flickering patches, only its frame standing out)
  plaque.position.set(hx, isShrine ? F + H - 0.25 : F + doorH + (H - doorH) / 2 - (skirt ? 0.2 : 0), front + T / 2 + 0.2);
  g.add(plaque);

  // ---- Altar + statue slots (none in a lamp hall: only its terraces of chalices, built by HallLanterns) ----
  const n = def.deities.length;
  // Side deities farther out so they clear back-wall slots 1–2. Back-door halls may widen the altar;
  // closed-back halls keep altarW and only pull the flanks toward the ends.
  const endPad = 1.7;
  const mariciInset = !isShrine && def.backDoor && def.deities.includes('marici') ? 0.5 : 0;
  let altarW = isShrine ? 3 : Math.max(5, n * 4.4);
  let sideSpread: number | null = null;
  if (!isShrine && def.backDoor && n >= 3) {
    const { reach: scrollReach, frameW } = backThangkaReach(hw, true, true);
    sideSpread = scrollReach + frameW / 2 + 0.4;
    // Width from outer deities ± endPad (Marīcī's inset shortens the left, so the altar shifts with her).
    altarW = Math.max(altarW, 2 * sideSpread - mariciInset + 2 * endPad);
  } else if (!isShrine && n === 2) {
    sideSpread = TWO_DEITY_SPREAD;
    altarW = Math.max(altarW, 12);
  } else if (!isShrine && n >= 3) {
    sideSpread = altarW / 2 - endPad; // table unchanged
  }
  const altarX = hx + mariciInset / 2;
  // A statue with its own throne, alone in its hall (時輪金剛), gets an altar as deep as the throne plus a metre for its
  // name and bowls, set further back (its back walkway half a metre narrower): on the floor the offering table hid its throne
  const throne = n === 1 ? DEITIES[def.deities[0]].base : undefined;
  const ownBase = throne !== undefined;
  const altarD = isShrine ? 2 : ownBase ? throne + 1 : 2.6;
  const altarH = isShrine ? 0.9 : 1.1;
  // A wide altar (two or three deities) would stand in front of the lantern grids on the back wall (see
  // hallLanterns: each grid's inner edge is (2 + hw) / 2 − 3.2 from the middle; two-deity halls push
  // further out to clear slots 1–2 at ±TWO_DEITY_THANGKA_REACH), so it keeps further off.
  const wideAltar = altarW / 2 > (2 + hw) / 2 - 3.2;
  const walkway = def.backDoor ? 3.2 : wideAltar ? 2.6 : ownBase ? 0.3 : 0.8;
  const altarZ = back + T / 2 + walkway + altarD / 2 + (isShrine ? 0.6 : 0);
  // statue, name plate and bowls front to back (an own throne at the altar's back, 0.15 in)
  const statueZ = ownBase ? altarZ - altarD / 2 + 0.15 + throne / 2 : altarZ - 0.2;
  const plateZ = ownBase ? statueZ + throne / 2 + 0.3 : altarZ + 0.68;
  const bowlZ = ownBase ? plateZ + 0.3 : altarZ + 0.95;
  if (!def.lamps) {
    const altar = lacquerAltar(altarW, altarH, altarD);
    altar.position.set(altarX, F, altarZ);
    g.add(altar);
    ctx.collisions.addBoxCentered(altarX, altarZ, altarW + 0.2, altarD + 0.2);
  }

  // Offering water bowls: seven in a row before each statue.
  const bowlMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.075, 0.055, 0.07, 14).translate(0, 0.035, 0), mat(0xc9a24a, { metalness: 0.8, roughness: 0.3 }), n * 7);
  const waterMesh = new THREE.InstancedMesh(new THREE.CircleGeometry(0.066, 14).rotateX(-Math.PI / 2), mat(0x9fd3e8, { roughness: 0.1 }), n * 7);
  const bm = new THREE.Matrix4();

  def.deities.forEach((id, i) => {
    let sx =
      sideSpread != null
        ? hx + (i - (n - 1) / 2) * ((2 * sideSpread) / (n - 1))
        : altarX - altarW / 2 + (i + 0.5) * (altarW / n);
    // Marīcī reads wider than Acala; seat her a step closer so both flanks match.
    if (sideSpread != null && id === 'marici') sx += mariciInset;
    // (a fifth larger than their listed height on the altars; one on its own throne at its height, which the throne is in)
    g.add(buildStatueSlot(id, sx, F + altarH + 0.1, statueZ, models[id], ownBase ? 1 : 1.2, models[`${id}.halo`], models[`${id}.foot`]));
    for (let k = 0; k < 7; k++) {
      const bx = sx + (k - 3) * 0.27, by = F + altarH + 0.1, bz = bowlZ;
      bowlMesh.setMatrixAt(i * 7 + k, bm.makeTranslation(bx, by, bz));
      waterMesh.setMatrixAt(i * 7 + k, bm.makeTranslation(bx, by + 0.06, bz));
    }
    // Hanging canopy (華蓋) centred over the statue's head.
    if (!isShrine) {
      const c = buildCanopy();
      c.position.set(sx, F + H - 0.9, statueZ);
      g.add(c);
    }
    // Name plate, standing on the altar between the statue's plinth and the water bowls (up where it reads over the
    // offering table)
    const frame = mat(0x3a120c, { roughness: 0.6 }), pz = plateZ, py = F + altarH + 0.1 + 0.08;
    const plate = new THREE.Group();
    const plateBoard = nameBoard(() => inscription(t(DEITIES[id].nameKey as I18nKey)), { w: 1.2, h: 0.3, tone: 'lacquer', texW: 512, texH: 128 });
    plateBoard.position.y = 0.15;
    plate.add(plateBoard);
    plate.position.set(sx, py, pz);
    g.add(plate, box(0.9, 0.08, 0.14, frame, sx, py - 0.08, pz)); // (on a low stand)
  });

  if (!def.lamps) g.add(bowlMesh, waterMesh);

  // ---- Offering table ----
  const tableZ = def.lamps ? back + 3 : altarZ + altarD / 2 + (isShrine ? 0.9 : 1.4);
  const tableLen = Math.max(TABLE_LENGTH, altarW - 4); // track a widened back-door altar
  if (!def.lamps) g.add(buildOfferingTable(ctx, def.id, hx, F, tableZ, tableLen));

  // ---- Interior light ----
  // One of the pooled real lights (see lightPool): lit day and night, carrying further after dark.
  const lamp = new THREE.Object3D();
  lamp.position.set(hx, F + (isShrine ? 2.6 : 3.6), tableZ + 1.5);
  g.add(lamp);
  // (its reach ends at the front wall: it lights the inside only. Real lights here cast no shadows and only the nearest
  // few are lit at once, so reaching out it lit the porch and eaves up close and left them dark from afar)
  const reach = isShrine ? 10 : Math.min(n > 1 ? 40 : 26, Math.max(10, front - (tableZ + 1.5) + 0.5));
  addLampAt(lamp, { color: 0xffc887, intensity: isShrine ? 6 : n > 1 ? 34 : 22, range: reach, decay: 1.2, indoor: true, hallLight: true }); // (painted into the hall, day and night: no real light, so nothing switches as you come near; see lightPool)
  // ...and the glow it casts on the grass and ground all round the hall after dark (painted, so always on; masked out
  // within the walls, where the hall's own light above takes over)
  addLampAt(lamp, { color: 0xffc887, intensity: 1, range: isShrine ? 10 : n > 1 ? 34 : 24, decay: 1.2 });
  // ...and the hall's light out of its door, on the porch, steps, columns and the front, painted into the night light
  // map: the lit hall looks the same from any distance, and never goes off
  const spill = new THREE.Object3D();
  spill.position.set(hx, F + 2.2, front + (isShrine ? 1.2 : 2.4));
  g.add(spill);
  addLampAt(spill, { color: 0xffc887, intensity: isShrine ? 4 : 11, range: isShrine ? 8 : Math.min(18, hw + 4), decay: 1.2 });

  // ---- The lamp hall: no cushions or furnishings, but palace lanterns along its walk-through, so its light has a source ----
  if (def.lamps) hangPalaceLanterns(g, [[hx - 2.2, hz - 1.8], [hx + 2.2, hz - 1.8], [hx - 2.2, hz + 1.8], [hx + 2.2, hz + 1.8]], F, H, [hx, hz]);

  // ---- Kneeling cushions, then the furnishings around them ----
  // (the row nearest the back 5.5 m in from it, clear of the corner where the 光明燈 shelves and their ladder stand: asked; the
  // entrance end's row 4 m in, as before)
  const thangkaZs = Array.from({ length: def.thangkas }, (_, i) => back + 5.5 + (i * (depth - 9.5)) / Math.max(1, def.thangkas - 1));
  const frontThangkaX = Math.min(6.5, hw - 3); // (the entrance wall's two, either side of the door: slots 9–10 below)
  if (def.seats > 0) {
    const block = buildCushions(ctx, g, def, hx, F, tableZ + (wideAltar || def.width > 24 ? 2.6 : 3.6), front - T / 2); // one-deity gate halls: a metre more before the altar
    if (!isShrine) {
      furnishHall(ctx, g, { def, hx, hz, hw, F, H, front, back, frontInner: front - T / 2, altarX, altarZ, altarW, tableZ, tableLen, thangkaZs, frontThangkaX, models }, block);
    }
  }

  // ---- Thangkas by `slot` 1..10 (facing the altar): 1–2 back; sides left 3–5 / right 6–8 (altar→door); 9–10 the entrance wall.
  if (!isShrine && !def.lamps && def.thangkas > 0) {
    const forHall = thangkas.filter((e) => e.hall === def.id && e.slot != null);
    const bySlot = new Map<number, ThangkaEntry>();
    for (const e of forHall) {
      if (bySlot.has(e.slot!)) {
        if (import.meta.env.DEV) console.warn(`[thangka] ${def.id}: slot ${e.slot} both ${bySlot.get(e.slot!)!.file} and ${e.file}; keeping the first`);
        continue;
      }
      bySlot.set(e.slot!, e);
    }
    // (a large scroll, 2.4 × 3.6 m of painting, from just under the eaves: its foot some 1.7 m up)
    const ty = F + Math.min(H - 0.5, 5.8);
    const view = (entry: ThangkaEntry) => {
      const name = localized(entry.title) || t('prompt.thangka');
      return {
        prompt: () => ({ text: t('prompt.viewThangka', { name }) }),
        onInteract: () => showThangka(assetUrl('thangkas', entry.file), name),
      };
    };
    /** The scroll as hung: `wall/<same file>` (≤1024px); `file` is for the full-size E viewer. */
    const scrollOf = (entry: ThangkaEntry | null, lightScale = 1) =>
      buildThangka(entry ? { ...entry, file: `wall/${entry.file}` } : null, THANGKA_W, THANGKA_H, lightScale);

    // Slots 1–2: back wall between the 光明燈 grids (pair at ±3 m). With a back door, hang on the
    // residual panels clear of the 4 m opening (hx±2). Taller halls +1 m; ordinary +0.2 m.
    // Two-deity: 1 left / 2 right at ±TWO_DEITY_THANGKA_REACH (clear of the statues). One-deity: same panels as multi.
    // A slot with no painting yet hangs an empty frame, as the side walls do (a new hall: all ten empty; asked).
    // Dim real scene lighting here (hemi/sun/env); painted hall glow alone had no visible effect.
    const BACK_LIGHT = 0.55;
    {
      const wallZ = back + T / 2 + 0.05;
      const both = true;
      const { reach: baseReach } = backThangkaReach(hw, !!def.backDoor, both);
      const reach = n === 2 ? TWO_DEITY_THANGKA_REACH : baseReach;
      const backTy = ty + (H >= 7 ? 1 : 0.2);
      for (const slot of [1, 2] as const) {
        const entry = bySlot.get(slot) ?? null;
        const tx = both || n === 2 || def.backDoor ? hx + (slot === 1 ? -reach : reach) : hx;
        const scroll = scrollOf(entry, BACK_LIGHT);
        scroll.position.set(tx, backTy, wallZ);
        g.add(scroll);
        if (entry) ctx.interactions.add({ id: `thangka-${def.id}-slot${slot}`, x: tx, z: wallZ + 1.4, radius: 2.2, ...view(entry) });
      }
    }

    // Slots 3–8 (plus 11–12 when a hall has 4 per side wall): side walls. Left 3–5, 11 (−x), right 6–8, 12 (+x). Rows altar→door: 3|6, 4|7, 5|8, 11|12.
    const sideRows: [number, number][] = [
      [3, 6],
      [4, 7],
      [5, 8],
      [11, 12],
    ];
    const rows = Math.min(def.thangkas, sideRows.length, thangkaZs.length);
    for (let r = 0; r < rows; r++) {
      const tz = thangkaZs[r];
      const [leftSlot, rightSlot] = sideRows[r]!;
      const hang = (entry: ThangkaEntry | null, wallX: number, n: 1 | -1, slot: number) => {
        const scroll = scrollOf(entry);
        scroll.position.set(wallX + n * 0.04, ty, tz);
        scroll.rotation.y = (n * Math.PI) / 2;
        g.add(scroll);
        if (!entry) return;
        ctx.interactions.add({ id: `thangka-${def.id}-slot${slot}`, x: wallX + n * 1.6, z: tz, radius: 2.4, ...view(entry) });
      };
      hang(bySlot.get(leftSlot) ?? null, hx - hw + T / 2, 1, leftSlot);
      hang(bySlot.get(rightSlot) ?? null, hx + hw - T / 2, -1, rightSlot);
    }

    // Slots 9–10: the entrance wall, one each side of the door (9 on the left as you face the altar, 10 on the right),
    // facing the altar, where the sutra shelves stood (they're in its corners now: hallFurnishings.ts)
    const frontZ = front - T / 2 - 0.05, fx = frontThangkaX;
    for (const [slot, s] of [[9, -1], [10, 1]] as const) {
      const entry = bySlot.get(slot) ?? null;
      const scroll = scrollOf(entry);
      scroll.position.set(hx + s * fx, ty, frontZ);
      scroll.rotation.y = Math.PI;
      g.add(scroll);
      if (entry) ctx.interactions.add({ id: `thangka-${def.id}-slot${slot}`, x: hx + s * fx, z: frontZ - 1.4, radius: 2.2, ...view(entry) });
    }
  }
  return g;
}

/** A side-wall thangka's painting (m): see the thangkas in buildHallSouth. */
const THANGKA_W = 2.4, THANGKA_H = 3.6;

/** Back-wall scroll half-spacing from hall centre. Pair at ±3 m; with a back door, clear of the 4 m opening. */
function backThangkaReach(hw: number, backDoor: boolean, both: boolean): { reach: number; frameW: number } {
  const clear = (2 + hw) / 2 - 3.2 - 0.15;
  const frameW = THANGKA_W + 0.16 * (THANGKA_W / 1.5) * 2;
  const doorHalf = backDoor ? 2 : 0; // matches wallX(hx±2) / lintel(4)
  const minClear = doorHalf + frameW / 2 + 0.25;
  const pair = 3; // was 2.5: a bit farther so side statues clear the scrolls
  const reach = both
    ? (backDoor ? Math.min(clear - frameW / 2, Math.max(pair, minClear)) : pair)
    : Math.max(minClear, clear - frameW / 2);
  return { reach, frameW };
}
const CUSHION_R = 0.5;

/**
 * Kneeling cushions in a grid filling the floor in front of the offering table, split by a centre
 * aisle (and, in the wide Center Hall, a side aisle on each half). Returns the grid's footprint.
 */
function buildCushions(ctx: WorldContext, g: THREE.Group, def: HallDef, hx: number, F: number, startZ: number, frontInner: number): CushionBlock {
  const wide = def.width > 40;
  const sxGuess = wide ? 2.2 : 2.0, aisleGuess = wide ? 2.0 : 1.6;
  // per side of the centre aisle: as many as fit with the outer cushion a metre clear of the wall
  const cols = wide ? 6 : Math.max(2, Math.min(6, Math.floor((def.width / 2 - 1.1 - aisleGuess - 1.0) / sxGuess) + 1));
  const rows = Math.ceil(def.seats / (cols * 2));
  const seats = rows * cols * 2; // `def.seats` rounded up to whole rows, so no row is left half-filled
  const sx = wide ? 2.2 : 2.0;
  const aisle = wide ? 2.0 : 1.6; // half-width of the centre aisle
  const sideAisle = wide ? 1.6 : 0; // extra gap after the third column
  // rows far enough apart for a full prostration (大禮拜): lying flat, the hands reach ~2.2 m ahead of the cushion and the
  // feet trail ~0.3 m behind it, so the row behind lies clear of yours
  const sz = clamp((frontInner - 4.5 - startZ) / Math.max(1, rows - 1), 2.9, 3.2);
  const xs = Array.from({ length: cols }, (_, c) => aisle + 1.0 + c * sx + (c >= 3 ? sideAisle : 0));

  const body = new THREE.InstancedMesh(
    new THREE.LatheGeometry(CUSHION_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 28),
    mat(THEME.cushion, { roughness: 0.95 }),
    seats,
  );
  const top = new THREE.InstancedMesh(new THREE.TorusGeometry(0.3, 0.018, 6, 28).rotateX(Math.PI / 2), mat(THEME.cushionTop, { roughness: 0.7 }), seats);
  const m = new THREE.Matrix4();
  const y = F + 0.056; // on the rug
  const z0 = startZ + 0.46; // (the first row half a yard back from the altar: room to lie flat in 大禮拜)
  let i = 0;
  for (let r = 0; r < rows; r++)
    for (let side = -1; side <= 1; side += 2)
      for (let c = 0; c < cols; c++, i++) {
        const x = hx + side * xs[c], z = z0 + r * sz;
        body.setMatrixAt(i, m.makeTranslation(x, y, z));
        groundShadow(x, y, z, 1.35, 1.35, 0, true); // (its shade on the rug, the same near and far: world/groundShadows.ts)
        top.setMatrixAt(i, m.makeTranslation(x, y + 0.222, z));
        const id = `${def.id}-c${i}`;
        ctx.seats.set(id, { id, kind: 'cushion', hallId: def.id, x, y: y + 0.17, z, yaw: 0, exit: [0, 0.95], occupiedBy: null });
      }
  body.receiveShadow = top.receiveShadow = true;
  g.add(body, top);
  return { aisle, outer: xs[cols - 1] + CUSHION_R, z0, z1: z0 + (rows - 1) * sz }; // (the rug follows them)
}

/** Red silk lantern hanging from a cord; origin at the top of the cord (pivot for swaying). */
export function buildRedLantern(cord = 0.55, tassel = true) {
  const g = new THREE.Group();
  const gold = mat(THEME.goldLeaf, { metalness: 0.7, roughness: 0.35 });
  g.add(cylinder(0.012, 0.012, cord, mat(0x2a1a10), 0, -cord, 0, 5));
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6).scale(1, 1.12, 1), nightGlow.lanternBody);
  body.position.y = -cord - 0.38;
  g.add(body);
  const halo = new THREE.Sprite(nightGlow.lanternHalo); // glows after dark
  halo.scale.setScalar(1.9);
  halo.position.y = -cord - 0.38;
  g.add(halo);
  g.add(cylinder(0.15, 0.15, 0.07, gold, 0, -cord - 0.05, 0, 14));
  g.add(cylinder(0.15, 0.15, 0.07, gold, 0, -cord - 0.78, 0, 14));
  if (tassel) g.add(cylinder(0.025, 0.05, 0.32, mat(0xb81d18, { roughness: 0.9 }), 0, -cord - 1.12, 0, 8));
  return g;
}

/** Hanging canopy (華蓋): gilded top, red skirt with fringe, on a rod from the ceiling. */
/**
 * A painting over a whole ceiling (assets/ceilings/<file>) `aspect` (the ceiling's width over its depth) wide: the painting
 * as deep as the ceiling in its middle, the rest rainbow ribbons round it. Its top over the door: facing the deity and
 * looking up, the door's end is the top of what you see (checked). The ribbons until the painting comes in.
 */
function paintedCeiling(file: string, width: number, depth: number) {
  const aspect = width / depth;
  const W = Math.round(1024 * canvasScale(1024, 1024 / aspect)), H = Math.round(W / aspect);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const m = Math.round(H * 0.02), dh = H - 2 * m, lw = Math.max(2, Math.round(H * 0.003)), gold = '#d9a441';
  /**
   * The ground round it: rainbow ribbons, one after another round the painting out to the ceiling's edges (so the
   * strips either side show them as stripes), each a band of colour lit along its inner edge and shaded along its outer,
   * a fine gold line between one rainbow and the next. The first fills the margin over and under the painting.
   */
  const ground = (dw: number) => {
    const x0 = (W - dw) / 2, rw = m, n = Math.ceil((W - dw) / 2 / rw) + 1;
    for (let k = n; k >= 0; k--) {
      const e = k * rw, col = RAINBOW[k % RAINBOW.length];
      g.fillStyle = col;
      g.fillRect(x0 - e - rw, m - e - rw, dw + 2 * (e + rw), dh + 2 * (e + rw));
      g.strokeStyle = 'rgba(0, 0, 0, 0.28)'; // (shade along its outer edge)
      g.lineWidth = rw * 0.3;
      g.strokeRect(x0 - e - rw * 0.85, m - e - rw * 0.85, dw + 2 * (e + rw * 0.85), dh + 2 * (e + rw * 0.85));
      g.strokeStyle = 'rgba(255, 255, 255, 0.22)'; // (light along its inner)
      g.lineWidth = rw * 0.22;
      g.strokeRect(x0 - e - rw * 0.11, m - e - rw * 0.11, dw + 2 * (e + rw * 0.11), dh + 2 * (e + rw * 0.11));
      if (k % RAINBOW.length === RAINBOW.length - 1) {
        g.strokeStyle = gold; // (between one rainbow and the next)
        g.lineWidth = Math.max(1, rw * 0.12);
        g.strokeRect(x0 - e - rw, m - e - rw, dw + 2 * (e + rw), dh + 2 * (e + rw));
      }
    }
  };
  ground(dh * 1.01); // (the painting's shape until it comes in: near enough square)
  let done = false;
  const tex = chipKeepsCanvas(new THREE.CanvasTexture(c), () => done);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const base = new THREE.Mesh(new THREE.PlaneGeometry(width, depth).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, side: THREE.DoubleSide }));
  const ph = depth * 0.96;
  const img = new Image();
  img.crossOrigin = 'anonymous'; // (from the CDN: allowed into the texture)
  const paintTex = new THREE.Texture(img);
  paintTex.colorSpace = THREE.SRGBColorSpace;
  paintTex.anisotropy = 8;
  const painting = new THREE.Mesh(new THREE.PlaneGeometry(ph, ph).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: paintTex, roughness: 0.8, side: THREE.DoubleSide }));
  painting.visible = false;
  img.onload = () => {
    // (a gold line and a thin cream one round it, outside the painting's own red mount: the 時輪殿's is the whole
    // painting, its mount and corners in, given 2026-12-08)
    const ratio = img.naturalWidth / Math.max(1, img.naturalHeight);
    const dw = dh * ratio, x = (W - dw) / 2;
    ground(dw);
    g.fillStyle = gold;
    g.fillRect(x - 3 * lw, m - 3 * lw, dw + 6 * lw, dh + 6 * lw);
    g.fillStyle = '#efe4cc';
    g.fillRect(x - lw, m - lw, dw + 2 * lw, dh + 2 * lw);
    done = true;
    tex.needsUpdate = true;
    painting.scale.x = ratio;
    paintTex.needsUpdate = true;
    painting.visible = true;
  };
  const mobileFile = pictureCap() ? file.replace(/(\.[^.]+)$/, '-mobile$1') : null;
  let triedFull = !mobileFile;
  img.onerror = () => {
    const own = ownServerUrl(img.src);
    if (own && img.src !== own) img.src = own;
    else if (!triedFull) { triedFull = true; img.src = assetUrl('ceilings', file); }
    else done = true;
  }; // (CDN failed: our own server; mobile copy missing: fall back to full)
  img.src = assetUrl('ceilings', mobileFile ?? file);
  return { base, painting };
}
/** The ribbons' rainbow, from the painting outwards (a little deeper than a spectrum's, as painted on the beams). */
const RAINBOW = ['#c4302a', '#df7a2c', '#e6bd3e', '#3e9650', '#2f6fae', '#5b3f8e'];

function buildCanopy() {
  const g = new THREE.Group();
  const gold = mat(THEME.goldLeaf, { metalness: 0.75, roughness: 0.3 });
  g.add(cylinder(0.02, 0.02, 1.1, gold, 0, 0.3, 0, 6)); // rod to the ceiling
  g.add(cylinder(0.25, 1.1, 0.3, gold, 0, 0.05, 0, 24)); // domed top
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.12, 0.42, 32, 1, true), mat(0xa01c18, { roughness: 0.7, side: THREE.DoubleSide }));
  skirt.position.y = -0.16;
  g.add(skirt);
  const trim = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.03, 6, 40).rotateX(Math.PI / 2), gold);
  trim.position.y = -0.37;
  g.add(trim);
  const tassels: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    tassels.push(new THREE.BoxGeometry(0.035, 0.22, 0.012).translate(Math.cos(a) * 1.12, -0.48, Math.sin(a) * 1.12).toNonIndexed());
  }
  g.add(new THREE.Mesh(mergeGeometries(tassels), gold));
  return g;
}
