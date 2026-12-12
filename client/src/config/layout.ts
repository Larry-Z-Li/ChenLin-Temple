/**
 * World layout — the single source of truth for where everything is.
 *
 * Axes:  +X = east,  -X = west,  -Z = north,  +Z = south,  +Y = up.
 * The minimap is drawn SOUTH-UP (so east appears on the left).
 * Buildings face south unless noted. Players arrive at the plaza in the south.
 *
 * Modelled on the client's site plan: the Ten Thousand Buddha Stupa (萬佛塔) in a walled court at the
 * centre, ringed by eight halls on the eight gates (八門) of the nine-palace grid, with Chengjiu Court
 * to the north, Baosheng Court and the plaza to the south, four pagodas at the corners, the release
 * pond to the north-west, the monks' quarters to the east and a cherry grove at the back.
 *
 * Coordinates below are written in the plan's proportions; `at()` / `moved()` / `P()` spread them
 * SPREAD× apart around the great stupa (sizes stay the same) so the grounds have room to breathe.
 */
import { CatmullRomCurve3, Vector3 } from 'three';
import { GW_AT, type GreatWheelId } from '../../../shared/greatWheel';
import { hallWheelId, ORCHARD_COLS, ORCHARD_ROWS, WHEELS_PER_ROW, type HallId, type WheelRowId } from '../../../shared/ids';
import { FLOWER_BED_COLS, FLOWER_BED_ROWS, TREE_BED_COLS, TREE_BED_ROWS, TREE_BEDS_N } from '../../../shared/garden';
import { SIDE_STATUES, type DeityId } from './deities';
import type { CatCoat, CatPose } from '../world/cat';

/** How far apart everything is spaced, around the great stupa. */
export const SPREAD = 1.87;
const MID = { x: 0, z: 9 };

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** A plan point spread out around the stupa. */
export const spreadPoint = (x: number, z: number): [number, number] => [MID.x + (x - MID.x) * SPREAD, MID.z + (z - MID.z) * SPREAD];
const at = (x: number, z: number) => {
  const [sx, sz] = spreadPoint(x, z);
  return { x: sx, z: sz };
};
/** A rectangle moved to its spread-out position (same size). */
const moved = (r: Rect): Rect => {
  const cx = (r.minX + r.maxX) / 2, cz = (r.minZ + r.maxZ) / 2, [nx, nz] = spreadPoint(cx, cz);
  return { minX: r.minX + nx - cx, maxX: r.maxX + nx - cx, minZ: r.minZ + nz - cz, maxZ: r.maxZ + nz - cz };
};
/** The plaza, its gate and the arrival area move south together. */
const DZ = spreadPoint(0, 97)[1] - 97;

export const BASIN = { x: 0, z: -8, radius: 225 }; // flat valley floor (circle)
export const PLAY_RADIUS = 237; // soft boundary, measured from BASIN center
export const TERRAIN_SIZE = 1080;

export const SPAWN = { x: 0, z: 114.5 + DZ, yaw: 0 }; // yaw 0 = facing north

/** Height of hall platforms above ground. */
export const PLATFORM_H = 0.6;

export interface HallDef {
  /** One of shared/ids.ts HALL_IDS (the server takes only those). */
  id: HallId;
  kind: 'hall' | 'shrine';
  nameKey: string;
  x: number;
  z: number;
  /** east–west size */
  width: number;
  /** north–south size */
  depth: number;
  wallHeight: number;
  /** Statues ordered west → east (visitor's left → right when facing the altar). */
  deities: DeityId[];
  frontDoor: boolean;
  backDoor: boolean;
  seats: number;
  /** Hanging thangkas per side wall (0 = none). Titles show when the visitor stands close. */
  thangkas: number;
  roofTiers: 1 | 2;
  /**
   * Column couplet (楹聯) beside the door: [right column (上聯), left column (下聯)], read top to bottom.
   * Placeholder compositions; replace with your lineage's texts.
   */
  couplet?: [string, string];
  /** Which way the front door faces (default south). East/west halls are built facing south and turned. */
  facing?: 'south' | 'north' | 'east' | 'west';
  /** A hall of nothing but stepped terraces of butter-lamp chalices (光明燈): no deity, altar, cushions or thangkas. */
  lamps?: boolean;
  /** A picture on a plaque of its own shape on the front wall either side of the door (時輪金剛殿: the 十相自在 symbol;
   * buildings/doorPlaques.ts). Its prayer wheels stand a little further out than other halls', just clear of the plaques. */
  doorPlaques?: 'kalachakra';
  /**
   * Doorway dharani / 门槛咒牌 hung inside above the door (buildings/doorPlaques.ts DOOR_MANTRAS).
   * Tall banners (`zhoupai` / `captions` / `lantsa`) for ordinary halls; compact yellow stickers
   * (`vajra` / `dharmachakra`) for the small lamp hall. Default `zhoupai` when omitted.
   */
  doorMantra?: 'zhoupai' | 'captions' | 'lantsa' | 'vajra' | 'dharmachakra';
  /** Override for a back door when it should differ (e.g. 千燈殿: vajra front, dharmachakra back). */
  doorMantraBack?: 'zhoupai' | 'captions' | 'lantsa' | 'vajra' | 'dharmachakra';
  /** One painting over the whole ceiling (its file in assets/ceilings): as deep as the hall, in its middle, the rest red
   * (時輪金剛殿: the Kālacakra mandala). Halls with a raised bay (roofTiers 2) keep their coffers. */
  ceiling?: string;
}

/** Rotation applied to a hall built facing south (Three.js Y rotation). */

/** Rotation applied to a hall built facing south (Three.js Y rotation). */
export const hallYaw = (h: HallDef) => (h.facing === 'east' ? Math.PI / 2 : h.facing === 'west' ? -Math.PI / 2 : h.facing === 'north' ? Math.PI : 0);
/** The hall's half extents on the ground (east–west, north–south), allowing for its facing. */
export const hallHalf = (h: HallDef): [number, number] => (h.facing === 'east' || h.facing === 'west' ? [h.depth / 2, h.width / 2] : [h.width / 2, h.depth / 2]);
/**
 * Under a two-tier roof the middle of the ceiling rises into a coffered bay (藻井): its half-extents across world x and z
 * (centred on the hall) and how far it rises above the wall tops. Null for a hall with a flat ceiling.
 */
export const hallBay = (h: HallDef) => {
  if (h.roofTiers !== 2) return null;
  const rise = Math.max(1.2, Math.min(2.6, (h.depth + 4.8) * 0.38 * 0.3 - 0.9));
  const [bx, bz] = h.facing === 'east' || h.facing === 'west' ? [h.depth * 0.2, h.width * 0.25] : [h.width * 0.25, h.depth * 0.2];
  return { bx, bz, rise };
};

/** An inner-ring hall on one of the eight gates. */
const gateHall = (id: HallId, px: number, pz: number, deities: DeityId[], extra: Partial<HallDef> = {}): HallDef => ({
  id, kind: 'hall', nameKey: `hall.${id}`, ...at(px, pz), width: 24, depth: 19, wallHeight: 6.2,
  deities, frontDoor: true, backDoor: false, seats: 48, thangkas: 3, roofTiers: 1, ...extra, // (three thangkas a side wall: six a hall)
});
/**
 * A hall resized for 48 cushions with room for full prostrations: four rows of twelve (six each side of the aisle), the
 * rows 2.9 m and more apart (lying flat, the hands reach ~2.2 m ahead of the cushion and the feet trail behind it). Its
 * front (door, steps, the paths to it) stays where it was, its depth just what the rows need. It widens outward, away
 * from the temple's axis: a side or corner hall's inner wall stays put (the gravel loop runs just inside them), one on the
 * axis widens both ways. (Every hall here faces south: its back is toward −z.)
 */
const resized = (h: HallDef, width: number, depth: number): HallDef => ({ ...h, x: h.x + (Math.sign(h.x) * (width - h.width)) / 2, z: h.z + (h.depth - depth) / 2, width, depth });
/** How far the side and corner halls' outer walls moved out when they widened (their inner walls stayed). */
const HALL_OUT = 30 - 24;

/** 成就苑, north on the temple's axis (時輪金剛殿's front is in line with its front: asked). */
const CHENGJIU = resized({
  id: 'chengjiu', kind: 'hall', nameKey: 'hall.chengjiu', ...at(0, -58), width: 32, depth: 24, wallHeight: 7.5,
  deities: ['tara', 'amoghasiddhi', 'whitetara'], frontDoor: true, backDoor: false, seats: 48, thangkas: 3, roofTiers: 2, // 成就苑: 不空成就佛, 綠度母 on the left, 白度母 on the right (as you face them)
  couplet: ['五智圓明周法界', '一心清淨即蓮邦'],
}, 32, 23);
/** 開門觀音殿 (時輪金剛殿 stands on its line, behind it: asked). */
const GUANYIN = resized(gateHall('guanyin', -39.5, -27, ['chenrezig', 'cintamanicakra', 'qianshou']), 30, 21);

export const HALLS: HallDef[] = [
  { ...GUANYIN, doorMantra: 'zhoupai' }, // 開門觀音殿 NW · 如意輪觀音, 四臂觀音 on the left, 千手觀音 on the right (as you face them)
  resized(gateHall('yangsheng', 0, -28, ['ragaraja', 'cundi', 'kurukulla'], { depth: 21, backDoor: true, doorMantra: 'captions' }), 30, 23.5), // 休門準提殿 N · 準提佛母, 愛染明王 on the left, 咕嚕咕咧佛母 on the right (as you face them) (a back door through to Chengjiu)
  resized(gateHall('caishen', 39.5, -27, ['jambhala', 'sanmendaikoku', 'vaisravana'], { doorMantra: 'lantsa' }), 30, 23), // 生門財神殿 NE · 三面大黑天, 黃財神 on the left, 毘沙門天 on the right (as you face them)
  resized(gateHall('zangmi', -39.5, 9, ['padmasambhava', 'amitabha', 'vajrapani'], { doorMantra: 'lantsa' }), 30, 23), // 西密苑 W · 阿彌陀佛, 蓮花生大師 on the left, 金剛手菩薩 on the right (as you face them; 大勢至菩薩 stood there from 30 Nov to 6 Dec)
  resized(gateHall('dongmi', 39.5, 9, ['bhaisajyaguru', 'vairocana', 'akshobhya'], { thangkas: 4, doorMantra: 'captions' }), 30, 23), // 東密殿 E · 大日如來, 藥師佛 on the left, 阿閦佛 on the right (as you face them)
  resized(gateHall('dizang', -39.5, 45, ['ksitigarbha'], { doorMantra: 'zhoupai' }), 30, 21), // 地藏殿 SW · 地藏王菩薩
  resized(gateHall('wenshu', 0, 45, ['manjushri'], { depth: 21, backDoor: true, doorMantra: 'lantsa' }), 30, 23.5), // 景門文殊殿 S · 文殊菩薩 (a back door from the stupa court)
  resized(gateHall('xukongzang', 39.5, 45, ['akashagarbha', 'shakyamuni', 'maitreya'], { doorMantra: 'captions' }), 30, 23), // 虛空藏苑 SE · 釋迦如來, 虛空藏菩薩 on the left, 彌勒菩薩 on the right (as you face them)
  { ...CHENGJIU, doorMantra: 'zhoupai' },
  resized({
    id: 'baosheng', kind: 'hall', nameKey: 'hall.baosheng', ...at(0, 70.4), width: 30, depth: 22, wallHeight: 7.5,
    deities: ['marici', 'ratnasambhava', 'acala'], frontDoor: true, backDoor: true, seats: 48, thangkas: 3, roofTiers: 2, // 寶光明殿: 寶生佛, 摩利支天 on the left, 不動明王 on the right (as you face them)
    couplet: ['寶光普照開福慧', '法雨均霑潤群生'], doorMantra: 'captions',
  }, 30, 23.5),
  // 時輪金剛殿: north-west, behind 觀音殿, where the brook ran before it was brought round the north-west (asked, at world
  // (-68.6, -105.4), facing south): 觀音殿 again, its size and all; 時輪金剛 on the floor where the altar would be, on his own lotus.
  // Its front in line with Chengjiu's (asked: it stood 9.4 m further south, at z −105.4)
  { id: 'shilun', kind: 'hall', nameKey: 'hall.shilun', x: GUANYIN.x, z: CHENGJIU.z + CHENGJIU.depth / 2 - 21 / 2, width: 30, depth: 21, wallHeight: 6.2, deities: ['kalachakra'], doorPlaques: 'kalachakra', ceiling: 'kalachakra-mandala.webp', frontDoor: true, backDoor: false, seats: 48, thangkas: 3, roofTiers: 1, doorMantra: 'lantsa' },
  // 千燈殿: small walk-through — compact yellow door stickers (not the tall red/Lantsa banners)
  {
    id: 'qiandeng', kind: 'hall', nameKey: 'hall.qiandeng', x: -16.5, z: 96.2 + DZ, width: 16, depth: 8, wallHeight: 4.5, facing: 'east', // (on the plaza's west side, facing in across it to the temple's axis; the back open to the west; clear of the stone lanterns south of it)
    deities: [], frontDoor: true, backDoor: true, seats: 0, thangkas: 0, roofTiers: 1, lamps: true, doorMantra: 'vajra', doorMantraBack: 'dharmachakra',
  },
];
const hall = (id: string) => HALLS.find((h) => h.id === id)!;
/** The hall with the lantern wall (光明燈): the first one in from the plaza. */
const STAIRS = 1.6 + 2.1; // porch + steps beyond the walls

/** The walled court around the great stupa (gates in the middle of each side). Its walls stand 22.5 m from the stupa's base. */
export const STUPA_COURT = { x: MID.x, z: MID.z, half: 34.5, gate: 6 };
/**
 * 欄柱: a ring of brass stanchions with yellow silk ropes round the great stupa, on the circling lanes' rounded square
 * `half` m out (its south side at z 29), an opening `opening` m wide in the middle of each side; the walk inside it is
 * carpeted red. It keeps the inner circling walk (on the carpet) apart from the outer.
 */
export const STUPA_RING = { half: 20, corner: 3.5, opening: 3.2, spacing: 2.2 };
const CH = STUPA_COURT.half;
/** The paved walk round the court: how far out it reaches east/west, and its north and south edges. */
const RING_X = CH + 7.5, RING_N = MID.z - CH - 4, RING_S = MID.z + CH + 4.5;
/** x of the east/west gate halls' centres (the outer loop is laid 15.25 m inside it). */
const HALL_X = spreadPoint(39.5, 0)[0];
/** 萬佛塔: the great stupa on its stepped platform; Vairocana's altar stands at its south face. */
export const GREAT_STUPA = { x: MID.x, z: MID.z, base: 24, height: 26 };

/** The plaza 廣場 (its centre and half sizes). */
export const PLAZA = { x: 0, z: 97 + DZ, halfW: 27, halfD: 13 };

/** Stone-paved ground: the plaza, the stupa court, the walk around it, and straight walks to the doors. */
/** The outer gravel loop's east/west line; the straight walks out of the court's side gates end on it. */
const SIDE_WALK_X = 54; // (asked moved in from x −58.6 (HALL_X − 15.25) to −54: the loop's sides, both of them, the side gates' walks and lamps with them)
/** Half the footpaths' width (4.5 m wide: 1.5 times the 3 m they were, itself up from 2.2; more slabs across, not bigger ones): world/paths.ts lays them, zones.ts, lanterns.ts and the benches follow it. */
export const FOOTPATH_HALF = 2.25;
export const PAVED: Rect[] = [
  { minX: -8, maxX: 8, minZ: 110 + DZ, maxZ: 119 + DZ }, // where you arrive, outside the gate
  { minX: -27, maxX: 27, minZ: 84 + DZ, maxZ: 110 + DZ }, // the plaza 廣場
  { minX: -CH, maxX: CH, minZ: MID.z - CH, maxZ: MID.z + CH }, // the stupa court
  { minX: -RING_X, maxX: RING_X, minZ: RING_N, maxZ: MID.z - CH }, // ring walk: north
  { minX: -RING_X, maxX: RING_X, minZ: MID.z + CH, maxZ: RING_S }, // ring walk: south
  { minX: -RING_X, maxX: -CH, minZ: RING_N, maxZ: RING_S }, // ring walk: west
  { minX: CH, maxX: RING_X, minZ: RING_N, maxZ: RING_S }, // ring walk: east
  // straight walks
  { minX: -3, maxX: 3, minZ: hall('yangsheng').z + hall('yangsheng').depth / 2 + STAIRS, maxZ: RING_N }, // ring → Yangsheng's door
  { minX: -3, maxX: 3, minZ: hall('chengjiu').z + hall('chengjiu').depth / 2 + STAIRS, maxZ: hall('yangsheng').z - hall('yangsheng').depth / 2 - STAIRS }, // Yangsheng's back door → Chengjiu
  { minX: -SIDE_WALK_X + FOOTPATH_HALF, maxX: -RING_X, minZ: 6.5, maxZ: 11.5 }, // west gate → the outer loop (on round to Zangmi's door)
  { minX: RING_X, maxX: SIDE_WALK_X - FOOTPATH_HALF, minZ: 6.5, maxZ: 11.5 }, // east gate → the outer loop (on round to Dongmi's door)
  { minX: -3, maxX: 3, minZ: RING_S, maxZ: hall('wenshu').z - hall('wenshu').depth / 2 - STAIRS }, // ring → Wenshu's back door
  { minX: -3, maxX: 3, minZ: hall('wenshu').z + hall('wenshu').depth / 2 + STAIRS, maxZ: hall('baosheng').z - hall('baosheng').depth / 2 - STAIRS }, // Wenshu → Baosheng's back door
  { minX: -3, maxX: 3, minZ: hall('baosheng').z + hall('baosheng').depth / 2 + STAIRS, maxZ: 84 + DZ }, // Baosheng → the plaza
];

export const MOUNTAIN_GATE = { x: 0, z: 110.5 + DZ, width: 8, height: 6, couplet: ['佛日增輝光普照', '法輪常轉道恆昌'] as [string, string] };

/** 放生池, the release pond (north-west). */
export const POND = { ...at(-70, -24), radius: 14 };
/** 取水: a small table by the release pond's north-east shore with empty gilt bowls (供水), facing the pond (yaw as a hall's: 0 = south). */
/**
 * 取水: tables round the release pond's shore, each facing away from the water (to whoever comes: you walk round it to
 * fill a bowl). Two placed by hand; four more round the shore, clear of the river, the paths, the benches and the
 * pavilion's walkway (angles round the pond's middle).
 */
const waterTableAt = (x: number, z: number) => ({ x, z, yaw: Math.atan2(POND.x - x, POND.z - z) + Math.PI });
export const WATER_TABLES = [
  waterTableAt(-117, -62),
  waterTableAt(-117, -45),
  ...[60, 120, -150, -105].map((deg) => waterTableAt(POND.x + Math.cos((deg * Math.PI) / 180) * (POND.radius + 2.5), POND.z + Math.sin((deg * Math.PI) / 180) * (POND.radius + 2.5))),
];

/**
 * The orchard as the valley was planted round it: ORCHARD_COLS × ORCHARD_ROWS fruit trees 7.5 m apart (4 × 6), then a
 * seventh row before them for the almonds (ORCHARD_OLD). The trees are gone (the tree garden below is planted by the
 * people); these stay because the bridges were planned, and the valley's trees, rocks and grass scattered, round them:
 * move them and everything else moves.
 */
const ORCHARD_FIRST = moved({ minX: 88, maxX: 88 + (ORCHARD_COLS - 1) * 7.5, minZ: -8, maxZ: -8 + (ORCHARD_ROWS - 1) * 7.5 });
const ORCHARD_OLD = { ...ORCHARD_FIRST, minZ: ORCHARD_FIRST.minZ + 7.5, maxZ: ORCHARD_FIRST.maxZ + 7.5, spacing: 7.5, almondZ: ORCHARD_FIRST.minZ };
/** The orchard as bridges were planned round it (its first six rows: no river runs by the seventh, and no bridge moves for it). */
export const ORCHARD_AS_PLANNED: Rect = ORCHARD_FIRST;

/**
 * 花園, the flower garden: a walled 42.2 × 37.25 m garden (28 × 24.5 m at first: it grew north, then east) beyond the east river's footbridge, the tree garden against its
 * south wall. Two paths cross at the round pool; the moon gate (月洞門) in the west wall faces the
 * walk in from the bridge, the south gate opens into the tree garden. `gateHalf` is half the clear width of an opening.
 * Its four beds are planted by the people (shared/garden.ts: FLOWER_BED_COLS × FLOWER_BED_ROWS plots each).
 */
const FG_MAX_Z = ORCHARD_OLD.almondZ - 3, FG_MIN_X = ORCHARD_OLD.minX + 1.65;
/** The gardens' old east wall line (as they were planned and planted round: the walls have both moved out since, FLOWER_EAST and TREE_EAST). */
const GARDEN_EAST = FG_MIN_X + 28;
/**
 * The flower garden's east wall now: it grew a third column of beds, a walk between it and the old two (beds 11.4 m
 * wide, 1.2 m of wall behind them, 1.4 m from a walk's middle to a bed: as the first columns').
 */
const FLOWER_EAST = GARDEN_EAST + 14.2;
/** The tree garden's east wall now: it grew three columns of plots (3.8 m apart) east, before its beds were laid out. */
const TREE_EAST = GARDEN_EAST + 3.8 * 3;
/** The flower garden as the valley was planted round it (world/zones.ts, `asPlanted`): before it grew east. */
export const FLOWER_GARDEN_PLANTED: Rect = { minX: FG_MIN_X, maxX: GARDEN_EAST, minZ: FG_MAX_Z - 24.5, maxZ: FG_MAX_Z };
export const FLOWER_GARDEN = {
  /**
   * (It grew 12.75 m north of its first wall: two more beds there, a walk across between them and the first four, the
   * walk up the middle carried on between them to the bench at the new north wall; then east: three beds more, a walk
   * up between them and the old east beds, the walk through the pool carried on to a bench at the new east wall.)
   */
  minX: FG_MIN_X, maxX: FLOWER_EAST, minZ: FG_MAX_Z - 24.5 - 12.75, maxZ: FG_MAX_Z,
  /** x of the north–south path and z of the east–west one (they cross at the pool). */
  axisX: FG_MIN_X + 14, axisZ: FG_MAX_Z - 12.25,
  /** x of the second north–south walk (between the old east beds and the new column) and z of the walk across the north part (between its beds and the first four). */
  axisX2: GARDEN_EAST - 1.2 + 1.4, axisZ2: FG_MAX_Z - 24.5 + 1.2 - 1.7,
  pathHalf: 1.4, poolR: 1.9, gateHalf: 0.85,
};
export const FLOWER_GARDEN_GATES = {
  west: { x: FLOWER_GARDEN.minX, z: FLOWER_GARDEN.axisZ }, // the moon gate (月洞門)
  south: { x: FLOWER_GARDEN.axisX, z: FLOWER_GARDEN.maxZ }, // into the tree garden
};
/** The flower garden's nine beds, all the one size (11.4 × 9.35 m), and where each plot stands: FLOWER_BED_COLS along x, FLOWER_BED_ROWS along z; plot `f<n>`: n = bed × (cols × rows) + row × cols + col. */
export const FLOWER_PLOT_BEDS: Rect[] = (() => {
  const G = FLOWER_GARDEN, wx0 = G.minX + 1.2, wx1 = G.axisX - 1.4, ex0 = G.axisX + 1.4, ex1 = GARDEN_EAST - 1.2, gx0 = G.axisX2 + 1.4, gx1 = FLOWER_EAST - 1.2;
  const D = 9.35, n0 = FLOWER_GARDEN_PLANTED.minZ + 1.2, n1 = G.axisZ - G.pathHalf - 0.3, s0 = G.axisZ + G.pathHalf + 0.3, s1 = G.maxZ - 1.2;
  const f0 = G.minZ + 1.2, f1 = f0 + D; // (the north part's: a walk's width and a bed's edge off the first four, G.axisZ2)
  // (the north part's two, then the east column's three: plots are numbered bed by bed, and what's planted in the first four stays where it is)
  return [[wx0, wx1, n0, n1], [ex0, ex1, n0, n1], [wx0, wx1, s0, s1], [ex0, ex1, s0, s1], [wx0, wx1, f0, f1], [ex0, ex1, f0, f1], [gx0, gx1, f0, f1], [gx0, gx1, n0, n1], [gx0, gx1, s0, s1]].map(([minX, maxX, minZ, maxZ]) => ({ minX, maxX, minZ, maxZ }));
})();
export const FLOWER_PLOT_SPOTS: { x: number; z: number }[] = FLOWER_PLOT_BEDS.flatMap((b) => {
  const out: { x: number; z: number }[] = [];
  for (let r = 0; r < FLOWER_BED_ROWS; r++) for (let c = 0; c < FLOWER_BED_COLS; c++) out.push({ x: b.minX + ((c + 0.5) / FLOWER_BED_COLS) * (b.maxX - b.minX), z: b.minZ + ((r + 0.5) / FLOWER_BED_ROWS) * (b.maxZ - b.minZ) });
  return out;
});

/**
 * 果園, the tree garden: the old orchard's ground, against the flower garden's south wall, laid out as the flower garden
 * is (asked: 2026-12-09; a grid of 110 plots before): the cross walk in from the west gate along its north side, then
 * nine beds, three by three, a walk between each column and each row (WALK m from bed to bed), the stone kerb round
 * each, TREE_BED_COLS × TREE_BED_ROWS plots in each the people plant (shared/garden.ts). `minX`…`maxZ`: the beds
 * together; `walksX`, `walksZ`: the walks between them (their middles); `spacing`, `rowSpacing`: the plots' pitch.
 */
export const ORCHARD = (() => {
  const almondZ = ORCHARD_OLD.almondZ, walkZ = almondZ + 2.35, west = ORCHARD_OLD.minX - 4.35, south = ORCHARD_OLD.maxZ + 3.8 + 1.4, WALK = 2.9;
  // (0.9 m of lawn between the beds and the borders' kerbs round the walls: the walls' faces 0.24 m out, the borders 1.4 deep, the east one 1.0)
  const minX = west + 0.24 + 1.4 + 0.9, maxX = TREE_EAST - 0.24 - 1.0 - 0.9, minZ = walkZ + WALK / 2, maxZ = south - 0.24 - 1.4 - 0.9;
  const bedW = (maxX - minX - 2 * WALK) / 3, bedD = (maxZ - minZ - 2 * WALK) / 3;
  const walksX = [minX + bedW + WALK / 2, minX + 2 * bedW + 1.5 * WALK] as const, walksZ = [minZ + bedD + WALK / 2, minZ + 2 * bedD + 1.5 * WALK] as const;
  return { minX, maxX, minZ, maxZ, almondZ, walkZ, walksX, walksZ, bedW, bedD, walk: WALK, spacing: bedW / TREE_BED_COLS, rowSpacing: bedD / TREE_BED_ROWS };
})();
/** The tree garden's nine beds, row by row from the north-west (plots are numbered bed by bed). */
export const TREE_BEDS: Rect[] = Array.from({ length: TREE_BEDS_N }, (_, b) => {
  const c = b % 3, r = Math.floor(b / 3), minX = ORCHARD.minX + c * (ORCHARD.bedW + ORCHARD.walk), minZ = ORCHARD.minZ + r * (ORCHARD.bedD + ORCHARD.walk);
  return { minX, maxX: minX + ORCHARD.bedW, minZ, maxZ: minZ + ORCHARD.bedD };
});
/** All the tree garden's trees stand in this: its beds. */
export const ORCHARD_TREES: Rect = { minX: ORCHARD.minX, maxX: ORCHARD.maxX, minZ: ORCHARD.minZ, maxZ: ORCHARD.maxZ };
/** 杏仁樹: the row of almond trees that stood first in the orchard (`almondZ`). */
export const ALMOND_TREES: { x: number; z: number }[] = []; // (none stand by themselves any more: an almond tree is planted from seed, as the fruit trees are)
/** The tree plots, `t<n>` in order: bed by bed, row by row in each, evenly over it. */
export const TREE_PLOT_SPOTS: { x: number; z: number }[] = TREE_BEDS.flatMap((b) => {
  const out: { x: number; z: number }[] = [];
  for (let r = 0; r < TREE_BED_ROWS; r++) for (let c = 0; c < TREE_BED_COLS; c++) out.push({ x: b.minX + ((c + 0.5) / TREE_BED_COLS) * (b.maxX - b.minX), z: b.minZ + ((r + 0.5) / TREE_BED_ROWS) * (b.maxZ - b.minZ) });
  return out;
});

/**
 * The orchard's grounds (world/orchardGrounds.ts builds them; their walks are GARDEN_WALKS): the trees' grid (as
 * world/vegetation.ts plants it), the low wall round it (the garden's south wall closes its north side), the flower
 * borders' depths in front of the wall, the trees' beds, and the two alleys the walks run down: the cross walk on the
 * first (the west gate opens onto it) and the long walk down the middle one.
 */
export const ORCHARD_GROUNDS = {
  /** The walls' lines (the old orchard's): west (its moon gate faces the bridge), east (the flower garden's own, carried straight on), north (the flower garden's south wall), south. */
  west: ORCHARD_OLD.minX - 4.35, east: TREE_EAST, north: FLOWER_GARDEN.maxZ, south: ORCHARD_OLD.maxZ + 3.8 + 1.4,
  /** A wall's face from its middle (0.4 m thick, its stone course 2 cm proud): the garden's wall too. */
  face: 0.24,
  /** The borders' depths: west and south (a hedge at the back), east (narrow), north (under the garden's wall). */
  border: 1.4, eastBorder: 1.0, northBorder: 0.75,
  /** An almond tree's bed: mulch out to bedR in a stone ring ringW wide; a plot's is smaller (plotR, plotRing). */
  bedR: 1.05, ringW: 0.2, plotR: 1.0, plotRing: 0.18,
  /** The cross walk (the west gate opens onto it), along the north side of the beds. (The walks between the beds: ORCHARD.walksX, walksZ.) */
  walkZ: ORCHARD.walkZ,
};

/** 菩提樹: on the lawn just north of the Wenchang pagoda. */
export const BODHI_TREE = at(58, 51.3);
/** The great bell (梵鐘) in its frame on the west meadow, by the path to the west bridge; rung when a wish lantern is hung. */
export const BODHI_BELL = { ...at(-63.7, 21.9), yaw: 0 }; // (6 m off the path past it, the log and the ringer's spot on the far side)

/**
 * 洞瀑: the cave waterfall at the valley's western edge, at the foot of the mountains, facing the temple (see
 * world/caveFalls.ts). Its own frame: x across, z toward the temple, y up from its ground (y here).
 */
const CF_DIR = (() => { const dx = -243 - BASIN.x, dz = 12 - BASIN.z, l = Math.hypot(dx, dz); return [dx / l, dz / l]; })();
/**
 * How much higher the falls stand than the meadow that ran up to them did (the gorge's floor, its pool, the stairs and
 * the recess, all together): the ground below them now falls away through the waterfall garden (瀑布花園), and the
 * stream with it, so its water can fall into the garden's lotus pond and out of it again (world/terrain.ts fallsSag).
 */
export const FALLS_LIFT = 2.5;
export const CAVE_FALLS = { x: BASIN.x + CF_DIR[0] * 218, z: BASIN.z + CF_DIR[1] * 218, y: 0.55 + FALLS_LIFT, // (0.55: above the release pond, for its stream to fall to it)
  yaw: Math.atan2(-CF_DIR[0], -CF_DIR[1]) };
/** A point in the cave waterfall's own frame (x across, z toward the temple), in the world. */
export function caveFallsAt(lx: number, lz: number): [number, number] {
  const s = Math.sin(CAVE_FALLS.yaw), c = Math.cos(CAVE_FALLS.yaw);
  return [CAVE_FALLS.x + lx * c + lz * s, CAVE_FALLS.z - lx * s + lz * c];
}
/** A world point in the cave waterfall's own frame. */
export function caveFallsLocal(x: number, z: number): [number, number] {
  const s = Math.sin(CAVE_FALLS.yaw), c = Math.cos(CAVE_FALLS.yaw), dx = x - CAVE_FALLS.x, dz = z - CAVE_FALLS.z;
  return [dx * c - dz * s, dx * s + dz * c];
}
/** Where the water lands (the falls' foot, for its sound and to keep clear), in the world. */
export const WATERFALL = (() => { const [x, z] = caveFallsAt(0.4, -9.5); return { x, z, width: 9, height: 48 }; })();

/**
 * 瀑布花園: the garden on the ground that falls away below the cave waterfall, laid out in the falls' own frame (x
 * across, right as you face the falls from the valley; z toward the valley). A lotus pond that the stream feeds (a
 * channel led off it above, falling into the pond over rocks) and that spills back to it below; a rock mound for a
 * statue; a garden of raked sand; stepping stones between them. Built in world/fallsGarden.ts; its ground in terrain.ts.
 */
export const FALLS_GARDEN = {
  /** The lotus pond: its middle and radius (falls' frame), and its water's level (y). */
  pond: { lx: 3, lz: 38, r: 9, level: 1.5 },
  /** The channel led off the stream to the pond's upper rim, and the pond's spill back to the stream (falls' frame). */
  inlet: [[5.6, 12.6], [4.8, 18], [3.4, 24], [2.6, 28.2], [2.6, 31]] as [number, number][],
  outlet: [[8.2, 42.4], [10.6, 44.7], [13.2, 46.8], [19, 49.6], [27, 51.2], [35.4, 50.8]] as [number, number][],
  /** How far the pond's spill falls at its rim (m): the water inside held behind a row of rocks. */
  outletDrop: 0.7,
  /** The mound the statue sits on (its top's middle, the top's radius, its height above the ground round it; it faces `yaw`, falls' frame, toward the pond). */
  mound: { lx: -15.5, lz: 24.5, top: 2.5, r: 6.2, h: 1.5, yaw: Math.atan2(0.72, 0.69) },
  /** The raked sand (枯山水): a round bed, level. */
  sand: { lx: -18.5, lz: 44.5, r: 6 },
  /** Where the stream's little channels are crossed on flat stones (falls' frame: x, z, and how far round the water is open to walk). */
  fords: [[11.9, 45.8, 1.6], [3.5, 9.6, 1.2]] as [number, number, number][], // (the spill's, by the bridge; the falls stream's, just below its pool, world (−208, 5.6))
  /** The six-sided pavilion on the stream's far bank, upstream of the bridge (its middle, its floor's radius). */
  gazebo: { lx: 17, lz: 20.6, r: 2.4 },
  /**
   * 觀瀑臺: a long paved terrace on the level ground before the falls' pool (the world's (-200, 14)), its long side to the
   * waterfall: its middle, how long and how deep, and the way it faces (`face`: as a rotation in the falls' frame, toward the fall).
   */
  patio: { lx: -19.8, lz: 18.6, len: 12.4, deep: 3.4, face: Math.PI / 2 }, // (moved 14 m south, its front to the north: asked for at world −197.1, 28.1; it stood at falls (−5, 17.1) facing the fall)
  /** The picnic table that stood where the pond is now: on the front lawn, under the cherries. */
  table: { lx: -31, lz: 58.5, yaw: 0.35 },
};
/**
 * What of the falls garden has been taken out again (2026-12-03): the lotus pond (its channels, its koi, its reeds and
 * the boulders round its rim), the raked sand (and its bench), the stepping-stone paths, the trees, the shrubs and the
 * flower beds; and the statue's mound (its plinth, steps, rockery and the two lanterns at its top). Kept in its plan, so
 * any of it can come back; not built. What's left: the terrace, the pavilion, the lanterns, the boulders along the
 * stream, the bridge and the plank walkway, on lawn.
 */
/**
 * Carpets round the waterfall's pool (caveFalls.ts POOL: its middle (−0.8, −6.5), falls' frame), a cushion on each
 * facing the water and the fall: four, `r` m out from its middle, on the level floor past its sand, at these bearings
 * (radians, from the falls' +x toward +z): three along its open east side and one over its outlet, on the stream's
 * west bank (its west side is the lookout's cliff, and the outlet stream runs out between). Each `w` by `d`.
 */
export const POOL_RUGS = { x: -0.8, z: -6.5, r: 11.2, w: 2.7, d: 1.8, at: [11, 33, 51, 112].map((deg) => (deg * Math.PI) / 180), rs: [12.4, 12.6, 11.2, 14.8] } as const; // (`rs`: each one's own distance out: the pool's rim boulders (caveFalls.ts, two rows, heaped by the outlet) lie over the first and the last at `r`)
/** Each carpet's middle (falls' frame) and the way it faces (its +v toward the pool's middle; as FALLS_GARDEN.patio's `face`). */
export const poolRugs = () => [
  ...POOL_RUGS.at.slice(0, 3).map((a, i) => ({ lx: POOL_RUGS.x + Math.cos(a) * POOL_RUGS.rs[i], lz: POOL_RUGS.z + Math.sin(a) * POOL_RUGS.rs[i], face: Math.atan2(-Math.cos(a), -Math.sin(a)) })),
  rugAt(-210.2, 13, -1, 0), // (the fourth, facing west, to the fall: asked for, it faced south; before that it lay at -209.8, 16 facing north)
  rugAt(-211.9, 17.8, 1, 0), // (a fifth, facing east: asked for)
];
/** A carpet laid by hand: its cushion at world (x, z), the one sitting on it facing world (dx, dz). */
function rugAt(x: number, z: number, dx: number, dz: number) {
  const [cx, cz] = caveFallsLocal(x, z), [ex, ez] = caveFallsLocal(x + dx, z + dz), vx = ex - cx, vz = ez - cz;
  return { lx: cx - vx * 0.2, lz: cz - vz * 0.2, face: Math.atan2(vx, vz) }; // (the cushion sits 0.2 m along its +v, toward where it faces)
}
/** On a carpet by the pool (falls' frame), give or take `m`. */
export function onPoolRugs(lx: number, lz: number, m = 0) {
  return poolRugs().some((r) => { const dx = lx - r.lx, dz = lz - r.lz, tf = Math.sin(r.face), tc = Math.cos(r.face); return Math.abs(dx * tc - dz * tf) < POOL_RUGS.w / 2 + m && Math.abs(dx * tf + dz * tc) < POOL_RUGS.d / 2 + m; });
}
export const FALLS_GARDEN_OFF: Record<'pond' | 'sand' | 'paths' | 'trees' | 'shrubs' | 'beds' | 'mound', boolean> = { pond: true, sand: true, paths: true, trees: true, shrubs: true, beds: true, mound: true };
/** On the falls garden's terrace (falls' frame), or within `m` of it and `front` m before it (the side toward the fall). */
export function onFallsPatio(lx: number, lz: number, m = 0, front = 0) {
  const p = FALLS_GARDEN.patio, dx = lx - p.lx, dz = lz - p.lz, c = Math.cos(p.face), s = Math.sin(p.face), v = dx * s + dz * c;
  return Math.abs(dx * c - dz * s) < p.len / 2 + m && v > -p.deep / 2 - m && v < p.deep / 2 + m + front;
}
/**
 * The lotus pond's outline: how far its rim is from its middle toward `a` (falls' frame, atan2(z, x)). Its radius where
 * its channels come in and go out (their levels and falls are worked out for a round pool there); between, it bulges and
 * pinches: a natural pool, wider than it's deep, not a basin.
 */
export function fallsPondReach(a: number) {
  const G = FALLS_GARDEN, P = G.pond, i = G.inlet[G.inlet.length - 1], o = G.outlet[0];
  const off = (b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const ease = (x: number) => { const t = Math.min(1, Math.max(0, (x - 0.3) / 0.55)); return t * t * (3 - 2 * t); };
  const w = ease(off(Math.atan2(i[1] - P.lz, i[0] - P.lx))) * ease(off(Math.atan2(o[1] - P.lz, o[0] - P.lx)));
  return P.r * (1 + w * (0.16 * Math.cos(2 * a - 0.5) + 0.08 * Math.sin(3 * a + 1.2) + 0.04 * Math.sin(5 * a + 0.4)));
}
/** How far a point (falls' frame) is from the pond's middle, as if its rim were round: `pond.r` on the rim, whatever the outline does there. */
export function fallsPondDist(lx: number, lz: number) {
  const P = FALLS_GARDEN.pond, dx = lx - P.lx, dz = lz - P.lz;
  return (Math.hypot(dx, dz) * P.r) / fallsPondReach(Math.atan2(dz, dx));
}
/** The falls garden's lotus pond, in the world. */
export const FALLS_POND = (() => { const p = FALLS_GARDEN.pond, [x, z] = caveFallsAt(p.lx, p.lz); return { x, z, r: p.r, level: p.level }; })();

/** Stream from the cave waterfall's pool (its outlet, in front) down to the release pond. */
const STREAM_FROM = caveFallsAt(-0.8, 1.5), STREAM_TO = [POND.x - POND.radius + 1.5, POND.z];
/** The stream's shape was drawn from (-198, 12) to (-117.5, -40.5); this stretches/turns it to run from the falls to the pond. */
const streamMap = (() => {
  const o: [number, number] = [-198, 12], vo: [number, number] = [80.5, -52.5], vn = [STREAM_TO[0] - STREAM_FROM[0], STREAM_TO[1] - STREAM_FROM[1]];
  const m = Math.hypot(vn[0], vn[1]) / Math.hypot(vo[0], vo[1]), a = Math.atan2(vn[1], vn[0]) - Math.atan2(vo[1], vo[0]), c = Math.cos(a) * m, s = Math.sin(a) * m;
  return ([x, z]: [number, number]): [number, number] => [STREAM_FROM[0] + (x - o[0]) * c - (z - o[1]) * s, STREAM_FROM[1] + (x - o[0]) * s + (z - o[1]) * c];
})();
export const STREAM: [number, number][] = [
  ...([[-198, 12], [-184, 5], [-170, -4], [-156, -14], [-143, -24], [-132, -31], [-124, -35.5]] as [number, number][]).map(streamMap), [STREAM_TO[0], STREAM_TO[1]],
];

/**
 * All rivers, upstream first. All the valley's water comes from the cave waterfall: its stream feeds the release
 * pond; the west river leaves the pond and runs south past the Linggu pagoda; the brook leaves it north, round the
 * north-west corner, to the dragon pool; the east river leaves that, round the north-east corner as the brook came
 * round the north-west, and runs south past the monks' quarters and the orchard; the two meet below the arrival plaza and leave through the southern gorge.
 */
export interface RiverDef {
  id: string; points: [number, number][]; halfWidth: number; falls?: boolean;
  /**
   * One of the falls garden's channels: dug since the valley was planted (its trees and rocks were scattered without it:
   * zones.ts builtSince), level with the river it's led off, and falling `drop` m over the rocks where it leaves a pool.
   */
  garden?: boolean; drop?: number;
}
const DRAGON_POOL_X = 0, DRAGON_POOL_Z = spreadPoint(0, -80)[1]; // (the dragon pool's middle; DRAGON_POOL itself is declared further down)
/**
 * The east river's way out of the dragon pool, across the north meadow and round the north-east corner. The brook comes
 * in from the north-west as its mirror (x = 0), asked: the rivers round the temple matching (it had cut across diagonally,
 * close by the halls).
 */
const EAST_NORTH: [number, number][] = [[DRAGON_POOL_X + 3.5, DRAGON_POOL_Z], [14, DRAGON_POOL_Z], [28, DRAGON_POOL_Z - 4], [48, DRAGON_POOL_Z - 2], [70, DRAGON_POOL_Z + 8], [92, DRAGON_POOL_Z + 16], [114, DRAGON_POOL_Z + 14], [136, DRAGON_POOL_Z + 22], [157, DRAGON_POOL_Z + 20], [169, DRAGON_POOL_Z + 29], spreadPoint(88, -56)];
export const RIVERS: RiverDef[] = [
  { id: 'falls', points: STREAM, halfWidth: 1.5, falls: true },
  {
    id: 'west', halfWidth: 2.5,
    points: [[POND.x, POND.z + POND.radius - 1], ...([[-72, 5], [-76, 25], [-77, 45], [-72, 65], [-62, 85], [-46, 102], [-26, 116], [-8, 124], [0, 126], [3, 142], [1, 170], [0, 230]] as [number, number][]).map(([x, z]) => spreadPoint(x, z))],
  },
  // the brook: out of the release pond's north-west side, north past Ruyi pagoda and round the north-west corner, then east
  // across the north meadow to the dragon pool: the east river's way, mirrored (from the north-west corner on, exactly)
  {
    id: 'brook', halfWidth: 2.15,
    points: [[POND.x - 8, POND.z - 9], [-149, -72], [-158, -88], ...EAST_NORTH.map(([x, z]) => [-x, z] as [number, number]).reverse()],
  },
  // the east river: out of the dragon pool's east side under a footbridge, on across the north meadow, then south
  // past the monks' quarters and the orchard
  {
    id: 'east', halfWidth: 2.15,
    points: [...EAST_NORTH,
      ...([[83, -28], [82, 0], [82, 28], [78, 56], [64, 82], [44, 104], [22, 118], [8, 124], [0, 126]] as [number, number][]).map(([x, z]) => spreadPoint(x, z))],
  },
  // the falls garden's lotus pond: a channel led off the falls' stream into it, and its spill back to the stream below
  // (none while the pond is taken out: FALLS_GARDEN_OFF)
  ...(FALLS_GARDEN_OFF.pond ? [] : [
    { id: 'lotusIn', halfWidth: 0.95, garden: true, points: FALLS_GARDEN.inlet.map(([x, z]) => caveFallsAt(x, z)) },
    { id: 'lotusOut', halfWidth: 1.0, garden: true, drop: FALLS_GARDEN.outletDrop, points: FALLS_GARDEN.outlet.map(([x, z]) => caveFallsAt(x, z)) },
  ] as RiverDef[]),
];

export interface WheelRowDef {
  id: WheelRowId;
  /** x of the wheel axles */
  x: number;
  zStart: number;
  count: number;
  spacing: number;
  /** Which side the visitor stands on. */
  side: 'east' | 'west';
}

/** Prayer-wheel galleries inside the stupa court's east and west walls, for walking round the stupa. */
export const WHEEL_ROWS: WheelRowDef[] = [
  { id: 'nw', x: -(CH - 2.7), zStart: MID.z - (CH - 3), count: WHEELS_PER_ROW, spacing: 1.3, side: 'east' }, // (19 a gallery: shared/ids.ts, as the server knows them)
  { id: 'sw', x: -(CH - 2.7), zStart: MID.z + 7.6, count: WHEELS_PER_ROW, spacing: 1.3, side: 'east' },
  { id: 'ne', x: CH - 2.7, zStart: MID.z - (CH - 3), count: WHEELS_PER_ROW, spacing: 1.3, side: 'west' },
  { id: 'se', x: CH - 2.7, zStart: MID.z + 7.6, count: WHEELS_PER_ROW, spacing: 1.3, side: 'west' },
];

/**
 * 大轉經輪: the great prayer wheel in its pavilion, on the meadow between 地藏 and the walk to the plaza.
 * `half`: half the plinth's side; `plinth`: its height (4 steps); `reach`: how far its stairs and the head of each queue
 * extend from the centre (kept clear of trees, rocks and paths). Its rules are in shared/greatWheel.ts.
 */
export interface GreatWheelDef { id: GreatWheelId; x: number; z: number; half: number; plinth: number; reach: number }
/** Four, in two pairs mirrored across the temple's centre line (x = 0): by 地藏 and 文殊 in the south, and in the north-west and north-east. Each is its own wheel on the server. */
export const GREAT_WHEELS: GreatWheelDef[] = [
  { id: 'west', x: GW_AT.west[0], z: GW_AT.west[1], half: 7.5, plinth: 1.0, reach: 14 },
  { id: 'east', x: GW_AT.east[0], z: GW_AT.east[1], half: 7.5, plinth: 1.0, reach: 14 },
  { id: 'north-west', x: GW_AT['north-west'][0], z: GW_AT['north-west'][1], half: 7.5, plinth: 1.0, reach: 14 }, // (the north pair mirrors the south across the stupa)
  { id: 'north-east', x: GW_AT['north-east'][0], z: GW_AT['north-east'][1], half: 7.5, plinth: 1.0, reach: 14 },
];

/** 櫻花樹林: cherry trees all round the wish garden. */
export const CHERRY_GROVE = { ...at(0, -98), r: 27 };
/** 泰山龍池: a small pool with a tall Taishan rock, behind Chengjiu Court. */
export const DRAGON_POOL = { ...at(0, -80), r: 6 };
/** 清澈龍泉: a stone spring basin in the south-west. */
export const DRAGON_SPRING = at(-50, 56);

export interface BenchDef {
  x: number;
  z: number;
  /** Direction the sitter faces (radians): 0 = south, π/2 = east, π = north, −π/2 = west. */
  face: number;
}

const E = Math.PI / 2, W = -Math.PI / 2, N = Math.PI;
/** Benches on a circle, all facing its centre. */
const ring = (cx: number, cz: number, r: number, angles: number[]): BenchDef[] =>
  angles.map((a) => ({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, face: Math.atan2(-Math.cos(a), -Math.sin(a)) }));

/** (BENCHES_PLANTED, below it: the benches as the valley was planted round them.) */
export const BENCHES: BenchDef[] = [
  { x: FLOWER_GARDEN.axisX, z: FLOWER_GARDEN.minZ + 0.8, face: 0 }, { x: FLOWER_GARDEN.maxX - 0.8, z: FLOWER_GARDEN.axisZ, face: W }, // flower garden (at the paths' ends, looking over the beds)
  { x: 7.4, z: 117 + DZ, face: W }, // arrival (the left one gave way to the stele)
  { x: 25, z: 93 + DZ, face: W }, { x: 25, z: 101 + DZ, face: W }, // plaza (east side; the wish lanterns fill the west)
  { x: BODHI_TREE.x + 4, z: BODHI_TREE.z, face: W }, { x: BODHI_TREE.x - 4, z: BODHI_TREE.z, face: E }, // Bodhi tree
  ...ring(POND.x, POND.z, POND.radius + 3.5, [0.75, 2.3, 5.5]), // release pond
  { x: DRAGON_POOL.x - 7.5, z: DRAGON_POOL.z - 4.6, face: E }, { x: DRAGON_POOL.x + 7.5, z: DRAGON_POOL.z - 4.6, face: W }, // dragon pool (the brook and its outflow run in and out along its middle)
  { ...at(-10, -35), face: N }, // behind Yangsheng Court, facing Chengjiu
  // along the footpaths, every 26 m or so on alternate sides, facing the path (where there's level, open ground)
  { x: -47.9, z: -40.3, face: 3.142 }, { x: -21.9, z: -40.3, face: 3.142 }, { x: 6, z: -37.5, face: 0 }, { x: 30.1, z: -40.3, face: 3.142 },
  { x: 56.1, z: -44.3, face: 0 }, { x: -47.9, z: 94.8, face: 3.142 }, { x: -21.9, z: 94.8, face: 3.142 }, { x: 30.1, z: 94.8, face: 3.142 },
  { x: 61, z: 96, face: 0 }, { x: -60.6, z: -30.3, face: 1.571 }, { x: -45.8, z: 136, face: 2.161 }, { x: -28, z: 155.4, face: -0.981 },
  { x: 60.6, z: -30.3, face: -1.571 }, { x: 45.8, z: 136, face: -2.161 }, { x: 28, z: 155.4, face: 0.981 }, { x: -49.1, z: 57.9, face: -2.356 },
  { x: 49.1, z: 57.9, face: 2.356 }, { x: -24.6, z: -106.7, face: 1.621 },
  { x: 24.6, z: -106.7, face: -1.621 }, { x: -85.9, z: -40.3, face: -3.142 }, { x: -98.9, z: -57.6, face: 2.099 }, { x: -145.7, z: -109.6, face: 0.165 },
  { x: 85.9, z: -40.3, face: 3.142 }, { x: 96, z: -73.8, face: 1.304 }, { x: -70.8, z: 29.2, face: 0.096 }, { x: -96.2, z: 35.6, face: -3.045 },
  { x: 70.6, z: -14.5, face: 3.12 }, { x: 96.6, z: -17.9, face: -0.022 }, { x: 129.9, z: -13.8, face: 3.142 }, { x: 70.8, z: 29.5, face: -0.125 },
  { x: -83.6, z: 100.2, face: -2.66 }, { x: -99.7, z: 114.8, face: -2.159 }, { x: 83.6, z: 100.2, face: 2.66 }, { x: 101.5, z: 113.9, face: 2.322 },
];
export const BENCHES_PLANTED: BenchDef[] = BENCHES.map((b, i) => (i === 0 ? { ...b, z: FLOWER_GARDEN_PLANTED.minZ + 0.8 } : i === 1 ? { ...b, x: FLOWER_GARDEN_PLANTED.maxX - 0.8 } : b)); // (the flower garden's north bench at its first wall, its east one at the first east wall)

/**
 * A loose string of ~10 m stupas along the western mountain tops. Bearings are measured from the
 * valley centre (0 = south, −π/2 = west); each stupa sits on a local knoll near that bearing,
 * with irregular spacing so it reads as natural rather than planned.
 */
export const STUPA_RIDGE = { count: 15, bearingFrom: -2.35, bearingTo: -0.75, rMin: 278, rMax: 375, seed: 108 };

/** A prayer-flag anchor: (x, z) and height above the ground there; `pole` puts a wooden pole under it. */
export interface FlagAnchor { x: number; z: number; h: number; pole?: boolean }

const pole = (x: number, z: number, h = 5): FlagAnchor => ({ x, z, h, pole: true });
const pondPoles = [0.4, 1.95, 2.45, 3.55, 4.3, 5.9].map((a) => pole(POND.x + Math.cos(a) * (POND.radius + 6.5), POND.z + Math.sin(a) * (POND.radius + 6.5), 5.5));
const stupaTop: FlagAnchor = { x: GREAT_STUPA.x, z: GREAT_STUPA.z, h: 23 };

/** Strings of prayer flags (the ridge strings between stupas are added automatically). */
export const FLAG_LINES: [FlagAnchor, FlagAnchor][] = [
  // from the great stupa's spire down to the corners of its court
  ...[pole(-(CH - 1.7), MID.z - (CH - 1.7)), pole(CH - 1.7, MID.z - (CH - 1.7)), pole(-(CH - 1.7), MID.z + CH - 1.7), pole(CH - 1.7, MID.z + CH - 1.7)].map((p) => [stupaTop, p] as [FlagAnchor, FlagAnchor]),
  // across the plaza by the gate
  [pole(-12, 108.5 + DZ, 4.8), pole(12, 108.5 + DZ, 4.8)],
  // a ring around the release pond
  ...pondPoles.map((p, i) => [p, pondPoles[(i + 1) % pondPoles.length]] as [FlagAnchor, FlagAnchor]),
  // from the Bodhi tree's crown
  [{ x: BODHI_TREE.x, z: BODHI_TREE.z, h: 6.5 }, pole(BODHI_TREE.x - 7, BODHI_TREE.z + 7, 4.5)],
  [{ x: BODHI_TREE.x, z: BODHI_TREE.z, h: 6.5 }, pole(BODHI_TREE.x - 6, BODHI_TREE.z - 5.5, 4.5)],
];

/**
 * The poles of a line that hung across the stream below the cave waterfall's pool, taken down (it ran into the roof
 * over the falls garden's terrace). The valley was planted round them, so they are still kept clear as it was
 * planted (zones.ts), and nothing grown there moves.
 */
export const FLAG_POLES_TAKEN_DOWN: FlagAnchor[] = [pole(...caveFallsAt(-13, 17), 6), pole(...caveFallsAt(12, 17), 6)];

/** Where the walk below the cave waterfall's pool crosses its stream (a pavilion footbridge: see FOOT_BRIDGES). */
const FALLS_CROSSING = (() => { const [x, z] = streamMap([-163, -9]); return { x, z }; })();

/** Stone lanterns (石燈籠). */
/** A pair of stone lanterns beside a hall's front (or back) steps, turned with the hall. */
/** Beside a hall's steps (k −1 on the visitor's left, 1 the right; `back`: its back steps). */
/** How far out to the side of the middle a hall's front prayer wheels stand: beside its steps, or with plaques by its door
 * a bay further out, in the middle of the next gap between its porch columns (8.4 on a 30 m hall). */
const wheelLat = (h: HallDef) => (h.doorPlaques ? 6.4 : (h.kind === 'shrine' ? 4 : 7) / 2 + 1.2); // (時輪殿's just clear of its plaques, seen from the front)
const stairSpot = (h: HallDef, k: -1 | 1, back = false): [number, number] => {
  const yaw = hallYaw(h), c = Math.cos(yaw), s = Math.sin(yaw);
  const lz = (h.depth / 2 + 1.6 + 1.2) * (back ? -1 : 1), half = back ? 5 / 2 + 1.2 : wheelLat(h);
  return [h.x + k * half * c + lz * s, h.z - k * half * s + lz * c];
};
// (the front steps' lanterns gave way to the hall's prayer wheels; the back steps keep theirs)
const stairLanterns = (h: HallDef, back = false): [number, number][] => (back ? ([-1, 1] as const).map((k) => stairSpot(h, k, true)) : []);
/** Two medium prayer wheels in little pavilions before every hall, either side of its front steps. */
export const HALL_WHEELS = HALLS.flatMap((h) =>
  ([-1, 1] as const).map((k) => {
    const [x, z] = stairSpot(h, k);
    return { id: hallWheelId(h.id, k < 0 ? 'w' : 'e'), x, z };
  }),
);
/** 說明台 before every hall: on your right as you come up to its door, just past its right-hand prayer wheel (生門's at (81, -45)), facing you. */
export const HALL_LECTERNS = HALLS.map((h) => {
  const yaw = hallYaw(h), c = Math.cos(yaw), s = Math.sin(yaw);
  const lz = h.depth / 2 + 3.8, lat = wheelLat(h) + 2.4;
  return { x: h.x + lat * c + lz * s, z: h.z - lat * s + lz * c, yaw, nameKey: h.nameKey, deities: [...h.deities, ...SIDE_STATUES.filter((x) => x.hall === h.id).map((x) => x.id)], lamps: !!h.lamps }; // (the lamp hall's explains its lamps; a statue by a side wall after the altar's: 東密殿's Kūkai)
});
/** 說明台 for the prayer flags (風馬旗), just before the table hut where they're written, facing the paved road 4 m east. */
export const FLAG_LECTERN = { x: -7, z: 148, yaw: Math.PI / 2 };

/** The help lecterns at the stupa court's gates: on your right as you go in, facing out (yaw: the way it faces). */
export const STUPA_LECTERNS = [0, 1, 2, 3].map((side) => {
  // at the stanchions' four openings, just outside, on your right as you walk in (the west one at (-21, 12)), facing you
  const psi = (side * Math.PI) / 2, dx = Math.sin(psi), dz = -Math.cos(psi), r = STUPA_RING.half + 1, lat = 3;
  return { x: MID.x + dx * r + dz * lat, z: MID.z + dz * r - dx * lat, yaw: Math.atan2(dx, dz) };
});

export const STONE_LANTERNS: [number, number][] = [
  // (the flower garden's pool had one standing in it: nothing now, see world/flowerGarden.ts)
  ...HALLS.flatMap((h) => [...stairLanterns(h), ...(h.backDoor ? stairLanterns(h, true) : [])]),
  // round the plaza's east side, round its rows of trees (corners and halfway along the long sides)
  ...([[-24.2, 88.2 + DZ], [-10.8, 88.2 + DZ], [-24.2, 105.8 + DZ], [-10.8, 105.8 + DZ], [-24.2, 97 + DZ], [-10.8, 97 + DZ]] as [number, number][]).map(([x, z]): [number, number] => [-x, z]),
  // the court's gates (set out along the wall: the help lecterns stand by the posts; and beyond the name steles,
  // buildings/stupaSteles.ts, 5.9 m out from each gate's middle)
  [-9.4, MID.z - CH - 1.5], [9.4, MID.z - CH - 1.5], [-9.4, MID.z + CH + 1.6], [9.4, MID.z + CH + 1.6], [-(CH + 1.6), MID.z - 9.4], [-(CH + 1.6), MID.z + 9.4], [CH + 1.6, MID.z - 9.4], [CH + 1.6, MID.z + 9.4],
  [-9.5, 106 + DZ], [9.5, 106 + DZ], // plaza, by the gate
  [DRAGON_POOL.x - 6.5, DRAGON_POOL.z + 6], [DRAGON_POOL.x + 6.5, DRAGON_POOL.z + 6], // dragon pool
];

/** Large bronze incense burner (香爐) in the south of the court, on the walk in from the south gate, with its incense table on its south side. */
export const INCENSE_BURNER = { x: 0, z: MID.z + 27, tableZ: MID.z + 29, standZ: MID.z + 30 };
/** The middle syllable's carpet: halfway from the burner to the court's south gate. */
export const COURT_CARPET = { x: 0, z: MID.z + 28, scale: 1.5 }; // (0, 37): on the walk in from the south gate, outside the stanchions (the incense burner stands on it)

/** Stone tablet (石碑) where you arrive, left of the gate. */
export const STELE = { x: -6.5, z: 116.5 + DZ };

/** Canopy of colourful lotus lanterns over the plaza's central walk. */
export const LANTERN_CANOPY = { x: 5.9, z0: 86 + DZ, z1: 108 + DZ, posts: 5, height: 4.8, wireSpacing: 1.6, lanternSpacing: 1.45 };

/** More strings of lotus lanterns, [x, z, height] to [x, z, height], each between two red posts. */
export const LANTERN_STRINGS: [[number, number, number], [number, number, number]][] = [
  [[24, 86 + DZ, 4.2], [24, 108 + DZ, 4.2]],
];

/** Low paper path lanterns (行燈): straight runs [x0, z0] → [x1, z1] with a light every `step` metres. */
/** Where a south-facing hall's front stairs end. */
const doorZ = (id: string) => hall(id).z + hall(id).depth / 2 + STAIRS;
const sideDoorX = SIDE_WALK_X;
export const PATH_LIGHT_RUNS: { from: [number, number]; to: [number, number]; step: number }[] = [
  { from: [-8.4, 112 + DZ], to: [-8.4, 118 + DZ], step: 6 }, { from: [8.4, 112 + DZ], to: [8.4, 118 + DZ], step: 6 },
  // along the straight walks to the four facing doors
  { from: [-4.2, RING_N - 2], to: [-4.2, doorZ('yangsheng') + 0.7], step: 5 }, { from: [4.2, RING_N - 2], to: [4.2, doorZ('yangsheng') + 0.7], step: 5 },
  { from: [-RING_X - 2.5, 4.8], to: [-sideDoorX + 1.3, 4.8], step: 5 }, { from: [RING_X + 2.5, 4.8], to: [sideDoorX - 1.3, 4.8], step: 5 },
  { from: [-RING_X - 2.5, 13.2], to: [-sideDoorX + 1.3, 13.2], step: 5 }, { from: [RING_X + 2.5, 13.2], to: [sideDoorX - 1.3, 13.2], step: 5 },
  // the tree garden at night: a path lantern in each corner where its walks cross, just inside the beds' kerbs (a run of
  // two across each crossing's north side, and its south)
  ...ORCHARD.walksX.flatMap((x) => ORCHARD.walksZ.flatMap((z) => [-2, 2].map((o) => ({ from: [x - 2, z + o] as [number, number], to: [x + 2, z + o] as [number, number], step: 4 })))),
  { from: [FLOWER_GARDEN.axisX - 13.75, ORCHARD.almondZ + 1.05], to: [FLOWER_GARDEN.axisX + 13.75, ORCHARD.almondZ + 1.05], step: 5.5 },
];
/** And a ring of them around the release pond. */
export const POND_LIGHT_RING = { radius: POND.radius + 2.2, count: 22 };

/** Map board (告示牌) on the grass just right of the walk up to Baosheng Court, parallel to it (facing the walk). */
export const MAP_BOARD = { x: 5, z: 154, yaw: -Math.PI / 2 }; // (by the way in, near the flag table hut)
/**
 * 最新更新 boards (buildings/newsBoards.ts): what's new, on a board by the walks, E to read it all. Each beside a walk,
 * facing it (yaw: the way its face looks: 0 south, π north, -π/2 west, π/2 east): by the walks past 財神殿 and 開門觀音殿,
 * the main walk south of the court, between 景門文殊殿 and 寶光明殿, by the map board at the way in, the east and west
 * gates' walks, north of 成就苑, by the falls, and on the walk before 準提殿.
 */
export const NEWS_BOARDS = [
  { x: 64.7, z: -33.6, yaw: Math.PI }, { x: -81.8, z: -33.4, yaw: Math.PI },
  { x: 5.7, z: 54.6, yaw: -Math.PI / 2 }, { x: 6.7, z: 99.6, yaw: -Math.PI / 2 }, { x: 5.4, z: 148.7, yaw: -Math.PI / 2 },
  { x: -47.1, z: 14.8, yaw: Math.PI }, { x: 46.7, z: 3.4, yaw: 0 },
  { x: 5.5, z: -84.9, yaw: -Math.PI / 2 }, { x: -192.6, z: -43.9, yaw: Math.PI / 2 }, { x: 13.6, z: -38.2, yaw: Math.PI },
];

/** Pavilion (亭) out on the release pond, reached by a covered walkway from the east. */
export const POND_PAVILION = { x: POND.x + 6.6, z: POND.z, r: 2.6, walkX0: POND.x + 9, walkX1: POND.x + 15.6, walkZ0: POND.z - 1.4, walkZ1: POND.z + 1.4 };

/** Pagodas at the corners of the grounds. */
export const PAGODAS = [
  { id: 'ruyi', nameKey: 'map.ruyi', x: -146, z: -106, stories: 7, height: 24 }, // 如意塔 (moved in from at(-90, -52), world (-168.3, -105.1), when the brook was brought round the north-west: it ran over its spot)
  { id: 'duobao', nameKey: 'map.duobao', ...at(55, -48), stories: 0, height: 18 }, // 多寶塔 (a stupa on a high platform)
  { id: 'wenchang', nameKey: 'map.wenchang', x: 101, z: 127, stories: 7, height: 22 }, // 文昌塔 (moved from at(58, 62), world (108.5, 108.1), when asked)
  { id: 'linggu', nameKey: 'map.linggu', x: -116, z: 111, stories: 5, height: 15 }, // 靈骨塔 (moved from at(-58, 68), world (-108.5, 119.3), when asked)
];

/** 住持 (abbot's quarters, north-west) and 僧舍 (monks' quarters, a U round a courtyard, east). Decorative. */
export const ABBOT = at(-64, -60);
export const DORM = { ...moved({ minX: 52, maxX: 76, minZ: -2, maxZ: 30 }), wing: 6 };

/** Lawns where the deer roam (each deer keeps to one). */
export const DEER_RANGES: Rect[] = [
  { minX: -61, maxX: -49, minZ: -55.5, maxZ: -45.5 }, // west of 時輪金剛殿 (moved out of its way: it stood where the hall is)
  { minX: -34, maxX: -18, minZ: -64, maxZ: -48 }, // west of Chengjiu
  { minX: 18, maxX: 34, minZ: -64, maxZ: -48 }, // east of Chengjiu
  { minX: 64, maxX: 80, minZ: -40, maxZ: -20 }, // north-east lawn
  { minX: 54, maxX: 74, minZ: 36, maxZ: 52 }, // between the monks' quarters and Wenchang
  { minX: 30, maxX: 50, minZ: 60, maxZ: 78 }, // south-east lawn
  { minX: -48, maxX: -30, minZ: 60, maxZ: 78 }, // south-west lawn
  { minX: -66, maxX: -50, minZ: 0, maxZ: 20 }, // west lawn, by the pond
  { minX: -66, maxX: -48, minZ: 34, maxZ: 50 }, // west lawn, by the Bodhi tree
  { minX: -90, maxX: -80, minZ: 64, maxZ: 80 }, // over the west river, south
  { minX: -96, maxX: -84, minZ: 26, maxZ: 46 }, // over the west river, west
  { minX: 78, maxX: 90, minZ: 60, maxZ: 76 }, // over the east river, south-east
  { minX: 86, maxX: 104, minZ: 32, maxZ: 44 }, // below the orchard
  { minX: -40, maxX: -29, minZ: 86, maxZ: 104 }, // beside the plaza (west)
  { minX: 29, maxX: 40, minZ: 86, maxZ: 104 }, // beside the plaza (east)
  { minX: -30, maxX: -16, minZ: -100, maxZ: -88 }, // in the cherry grove
].map(moved).concat([
  // more along the footpaths (open, level grass a few metres off them; they wander onto the path now and then)
  { minX: -72, maxX: -60, minZ: -41, maxZ: -29 }, { minX: 18, maxX: 30, minZ: 94, maxZ: 106 },
  { minX: -58, maxX: -46, minZ: 12, maxZ: 24 }, { minX: -58, maxX: -46, minZ: 67, maxZ: 79 }, { minX: 46, maxX: 58, minZ: 12, maxZ: 24 },
  { minX: 46, maxX: 58, minZ: 67, maxZ: 79 }, { minX: -21, maxX: -9, minZ: -88, maxZ: -76 }, { minX: -20, maxX: -8, minZ: -144, maxZ: -132 },
  { minX: -107, maxX: -95, minZ: -64, maxZ: -52 }, { minX: 76, maxX: 88, minZ: -41, maxZ: -29 }, { minX: -129, maxX: -117, minZ: 30, maxZ: 42 },
  { minX: 106, maxX: 118, minZ: -29, maxZ: -17 }, { minX: -111, maxX: -99, minZ: 101, maxZ: 113 },
]);

/** On a south-facing hall's front steps, `dx` from its centre line (`h` = height of that step). */
const onSteps = (id: string, dx: number) => {
  const h = hall(id);
  return { x: h.x + dx, z: h.z + h.depth / 2 + 1.6 + 1.05, h: 0.4 };
};

/** Cats napping about the place (`h` = height they lie at). */
export const CAT_SPOTS: { x: number; z: number; h: number; coat: CatCoat; pose: CatPose }[] = [
  { ...onSteps('guanyin', 3.25), coat: 'ginger', pose: 'loaf' }, // Guanyin Court's steps
  { ...onSteps('xukongzang', 3.25), coat: 'silver', pose: 'loaf' }, // 虛空藏苑 steps
  { ...onSteps('baosheng', 3.25), coat: 'tuxedo', pose: 'loaf' }, // Baosheng Court's steps
  { x: DORM.minX + 8, z: (DORM.minZ + DORM.maxZ) / 2, h: 0, coat: 'calico', pose: 'sit' }, // the monks' courtyard
  { x: BODHI_TREE.x + 2.4, z: BODHI_TREE.z + 3.2, h: 0, coat: 'brown', pose: 'sit' }, // under the Bodhi tree
];

/**
 * Pavilion footbridges (亭橋) over the rivers: a flat stone deck on piers with a red-columned open pavilion at its middle.
 * `yaw` is the group's rotation about Y when built along its local X, so you walk across along (cos yaw, -sin yaw);
 * `length` is the deck's length, bank to bank. These are the hand-placed crossings on the paths; world/bridgePlan.ts adds
 * more along the streams (ALL_BRIDGES there is the full list every system should use).
 */
export interface FootBridge { x: number; z: number; yaw: number; length: number }
export const FOOT_BRIDGES: FootBridge[] = [
  { ...at(-76.7, 38), yaw: 0, length: 10 }, // west river, west of the Bodhi tree
  { ...at(-68.4, 72), yaw: 0, length: 10.5 }, // west river, by the Linggu pagoda
  { ...at(82.2, -4.25), yaw: 0, length: 9 }, // east river, to the orchard
  { ...at(72.6, 66), yaw: 0, length: 10 }, // east river, by the Wenchang pagoda
  { x: -151.03, z: -74.85, yaw: 0.578, length: 9 }, // the brook, on the walk to the waterfall (where the walk crosses its water's middle, square across it)
  { x: -14, z: DRAGON_POOL_Z, yaw: -Math.PI / 2, length: 8.5 }, // the brook, by the dragon pool
  { x: 14, z: DRAGON_POOL_Z, yaw: -Math.PI / 2, length: 8.5 }, // the dragon pool's outflow
  { ...FALLS_CROSSING, yaw: -0.808, length: 8.5 }, // the falls stream, below the cave waterfall's pool (square across it)
  { x: -132.5, z: -18.9, yaw: -0.078, length: 10 }, // the west river, at (-134, -19) (on the water's middle, square across it)
];
/** How far past a deck's end its approach wedge reaches (m). */
export const BRIDGE_APPROACH = 1.2;
const roundTo = (v: number) => Math.round(v * 1e6) / 1e6;
/** The direction you walk across a bridge (unit, x/z). */
export const bridgeDir = (b: { yaw: number }): [number, number] => [roundTo(Math.cos(b.yaw)), roundTo(-Math.sin(b.yaw))];
/** Where a bridge's approach meets the ground, at its `side` (-1 / +1) end: where the paths meet it. */
export const bridgeEndOf = (b: FootBridge, side: -1 | 1): [number, number] => {
  const [dx, dz] = bridgeDir(b), h = b.length / 2 + BRIDGE_APPROACH;
  return [roundTo(b.x + dx * h * side), roundTo(b.z + dz * h * side)];
};

/** Path ends that should meet something exactly: bridge ends, the pond walkway, the wish garden's gate. */
const SNAP: [number, number][] = [
  ...FOOT_BRIDGES.flatMap((b) => [bridgeEndOf(b, -1), bridgeEndOf(b, 1)]),
  [POND_PAVILION.walkX1, POND.z],
];
const snapEnds = (path: [number, number][]) => {
  const ends = [0, path.length - 1].map((i) => {
    const [x, z] = path[i];
    const best = SNAP.reduce((a, b) => (Math.hypot(b[0] - x, b[1] - z) < Math.hypot(a[0] - x, a[1] - z) ? b : a));
    return { i, best, d: Math.hypot(best[0] - x, best[1] - z) };
  });
  for (const e of ends) {
    const other = ends.find((o) => o !== e)!;
    // snap only the end nearer the target (never both ends of one path onto the same point)
    if (e.d < 10 && !(other.best === e.best && other.d < e.d)) path[e.i] = [e.best[0], e.best[1]];
  }
  return path;
};

/**
 * Gravel footpaths, laid out symmetrically round the central axis (which is paved): an outer loop past
 * every hall's front door, diagonals out from the stupa court's corners, a pair round Chengjiu to the
 * cherry grove, a pair down to the plaza's corners, and spurs out to the corner pagodas, the bridges,
 * the pond, the bell, the spring and the monks' and abbot's quarters. World coordinates.
 */
const LOOP_X = SIDE_WALK_X;
/** Just outside the corner halls' outer eaves (walls at ±(HALL_X + 12 + HALL_OUT) plus 2.4 of eaves). */
const CORNER_X = HALL_X + HALL_OUT + 17.25;
/** Raw points on the outer paths were drawn on the 1.5× plan: this puts them where that spot is at the current spread. */
const respread = (x: number, z: number): [number, number] => spreadPoint(MID.x + (x - MID.x) / 1.5, MID.z + (z - MID.z) / 1.5);
const mirror = (p: [number, number][]) => p.map(([x, z]) => [-x, z] as [number, number]);
const both = (p: [number, number][]) => [p, mirror(p)];
const hallDoor = (id: string): [number, number] => {
  const h = hall(id), [ex] = hallHalf(h);
  return h.facing === 'east' ? [h.x + ex + STAIRS, h.z] : h.facing === 'west' ? [h.x - ex - STAIRS, h.z] : [h.x, h.z + h.depth / 2 + STAIRS];
};
const NORTH_Z = hallDoor('guanyin')[1] + 2.8, SOUTH_Z = hallDoor('dizang')[1] + 3.3;
const bridgeEnd = (i: number, side: -1 | 1): [number, number] => bridgeEndOf(FOOT_BRIDGES[i], side);
const nearP = (p: { x: number; z: number }, dx: number, dz: number): [number, number] => [p.x + dx, p.z + dz];
const pagoda = (id: string) => PAGODAS.find((p) => p.id === id)!;
/** `d` m out from a footbridge's end along its own line: a walk comes in straight onto it from there. */
const bridgeIn = (i: number, side: -1 | 1, d: number): [number, number] => { const e = bridgeEnd(i, side), [dx, dz] = bridgeDir(FOOT_BRIDGES[i]); return [e[0] + side * dx * d, e[1] + side * dz * d]; };
/** South-east: the walk from the Bodhi tree straight to Wenchang pagoda (its ends 4.5 m from the trunk and 6.5 m from the pagoda's middle). */
const treeToPagoda = (() => { const T = BODHI_TREE, W = pagoda('wenchang'), l = Math.hypot(W.x - T.x, W.z - T.z), ux = (W.x - T.x) / l, uz = (W.z - T.z) / l; return [[T.x + ux * 4.5, T.z + uz * 4.5], [W.x - ux * 6.5, W.z - uz * 6.5]] as [number, number][]; })();
/** Where the ring walk's south-west diagonal meets the loop. */
const SOUTH_JOIN = RING_S + (LOOP_X - RING_X);
const CJ = hall('chengjiu').z;
export const FOOTPATHS: [number, number][][] = [
  // the outer loop's north walk, straight from corner to corner past the corner halls' doors, each door's walk leaving it
  // square (T's, asked for: it had curved round into both doors, and the ways on to the corners had run over it)
  [[-CORNER_X, NORTH_Z], [hallDoor('guanyin')[0], NORTH_Z], [-LOOP_X, NORTH_Z], [-22, NORTH_Z], [0, NORTH_Z], [22, NORTH_Z], [LOOP_X, NORTH_Z], [hallDoor('caishen')[0], NORTH_Z], [CORNER_X, NORTH_Z]],
  [[hallDoor('guanyin')[0], NORTH_Z], hallDoor('guanyin')], [[hallDoor('caishen')[0], NORTH_Z], hallDoor('caishen')],
  // (the south walk straight from corner to corner, each door's walk leaving it square, the ways on to the south-west and
  // south-east running straight on past: T's, asked for; it had curved round into both doors)
  [[hallDoor('dizang')[0], SOUTH_Z], [-hallDoor('dizang')[0], SOUTH_Z]],
  [[hallDoor('dizang')[0], SOUTH_Z], hallDoor('dizang')], [[hallDoor('xukongzang')[0], SOUTH_Z], hallDoor('xukongzang')],
  // the loop's sides, on down to the plaza's corners (points along the straight so the smooth curve through
  // them stays straight beside the halls: with only the ends it bowed ~3 m out, into their floors)
  ...both([[-LOOP_X, NORTH_Z], [-LOOP_X, -20], [-LOOP_X, 10], [-LOOP_X, 37], [-LOOP_X, SOUTH_JOIN], [-LOOP_X, SOUTH_Z - 4], [-LOOP_X, SOUTH_Z + 12.5], [-LOOP_X, SOUTH_Z + 20.5], [-27, 84 + DZ]]),
  ...both([[hallDoor('zangmi')[0], 30], hallDoor('zangmi')]), // the side halls' doors, straight up from the path below them (z = 30)
  [[0, NORTH_Z], hallDoor('yangsheng')], [[0, SOUTH_Z], hallDoor('wenshu')],
  // diagonals from the stupa court's ring walk
  ...both([[-RING_X, RING_N], [-LOOP_X, NORTH_Z]]),
  ...both([[-RING_X, RING_S], [-LOOP_X, SOUTH_JOIN]]),
  // round Chengjiu: to its door, and on to the dragon pool and the cherry grove
  // (the way north runs straight on past the door's turning, and the door's walk leaves it square: a T, asked for: it had
  // curved round into the door, the way on starting from the bend; split where the brook and its outflow cross it, a
  // footbridge between the halves)
  ...both([[-22, NORTH_Z], [-22, (NORTH_Z + CJ + 21.5) / 2], [-22, CJ + 21.5], [-24, CJ - 18.5], [-14, DRAGON_POOL.z + 3.5]]),
  ...both([[-22 - 0.2, CJ + 17.5], [-6, CJ + 17.5]]),
  // 時輪金剛殿's door: off the way up beside Chengjiu, west along the hall's front, in square at its door (a T, as at the others)
  [[-22, hallDoor('shilun')[1] + 2.8], [hallDoor('shilun')[0], hallDoor('shilun')[1] + 2.8]], [[hallDoor('shilun')[0], hallDoor('shilun')[1] + 2.8], hallDoor('shilun')],
  ...both([[-14, DRAGON_POOL.z - 3.5], [-11, DRAGON_POOL.z - 4.2], [-8.5, DRAGON_POOL.z - 4.6]]),
  // north-west: the pond, the abbot, Ruyi pagoda · north-east: Duobao pagoda
  // (on from the north walk's ends, past the halls' corners, with a sharp turn: as one curve with it the turn was loose)
  [[-CORNER_X, NORTH_Z], [-CORNER_X, POND.z + 4.5], [POND_PAVILION.walkX1, POND.z]],
  // (on north to Ruyi pagoda: the brook, round the north-west now, no longer crosses it)
  [[-CORNER_X, POND.z + 4.5], [-105.3, -71.3], [-105.3, -82.7], respread(-90, -70), respread(-96, -88), nearP(pagoda('ruyi'), 7, 0)],
  [[CORNER_X, NORTH_Z], nearP(pagoda('duobao'), 0, 6.5)], // (straight on to the pagoda: a kink 6 m after the turn had made it untidy)
  // west: the great bell and the west bridge · east: the monks' courtyard and the orchard bridge
  // (straight along z = 30 past the side hall's door walk, then a sharp turn: as one curve it had drifted off z = 30 and left
  // the door's walk unjoined, asked for)
  [[-LOOP_X, 30], [-100, 30]], [[-100, 30], respread(-90, 30), respread(-104, 44), bridgeEnd(0, 1)],
  [[LOOP_X, bridgeEnd(2, -1)[1] - 1], [(LOOP_X + bridgeEnd(2, -1)[0]) / 2, bridgeEnd(2, -1)[1]], bridgeEnd(2, -1)],
  // (the same east, square: along z = 30, north, then in at the courtyard's door; each leg its own line, so the turns are sharp)
  [[LOOP_X, 30], [100, 30]], [[100, 30], [100, (DORM.minZ + DORM.maxZ) / 2 + 1.5]], [[100, (DORM.minZ + DORM.maxZ) / 2 + 1.5], [DORM.minX, (DORM.minZ + DORM.maxZ) / 2 + 1.5]],
  // south-west: Linggu pagoda, the bridge (the spring and its path were taken away; the way to the bridge straight in along its
  // line: through a bend south of it, it hooked back north onto it)
  [[hallDoor('dizang')[0], SOUTH_Z], [hallDoor('dizang')[0] - 7, SOUTH_Z], respread(-76, 85), nearP(pagoda('linggu'), 5.5, -5)], [respread(-76, 85), bridgeIn(1, 1, 6), bridgeEnd(1, 1)],
  // south-east, asked simpler (three ways had met at one bend): one straight walk from the hall's corner to the bridge, in
  // along its line, crossed by one straight from the Bodhi tree to Wenchang pagoda
  [[hallDoor('xukongzang')[0], SOUTH_Z], [hallDoor('xukongzang')[0] + 7, SOUTH_Z], bridgeIn(3, -1, 6), bridgeEnd(3, -1)], treeToPagoda,
  // the waterfall: off the way to Ruyi pagoda, west along the falls stream's north side (10 m and more from it) to the
  // foot of the stairs on the pool's right bank
  // (over the brook by its footbridge, since the brook came round the north-west)
  [[-113, -94], [-135, -86], bridgeEnd(4, 1)], [bridgeEnd(4, -1), [-178, -50], [-195, -30], [-207, -14], caveFallsAt(13.5, 7), caveFallsAt(13.5, 4)],
  // and on from it to the cliff temple's stair (asked: 'extend road'): west from world (−162.7, −65.4), in at the stair's foot along its first flight
  [[-162.7, -65.4], caveFallsAt(48.8, 4.8), caveFallsAt(44.4, 3.6)],
].map((p) => snapEnds(p.map(([x, z]) => [x, z] as [number, number])));

/**
 * The flower garden's and the orchard's walks: flagstones as the footpaths are (world/paths.ts lays them, zones.ts keeps
 * the scatter off), `half` half a walk's width (a little narrower than the footpaths'). From the orchard's bridge a walk
 * forks to the orchard's west gate, running on in along the first alley (the cross walk) to the bench at the east wall,
 * and to the garden's moon gate, on through the garden past its pool to the bench at its east wall; the garden's
 * north–south walk runs from the bench at its north wall past the pool and out of its south gate to the gate tree's
 * round; the long walk runs from the cross walk down the middle alley to the bench at the south wall. Each ends square
 * at a wall's face or a border's kerb (paths.ts squares a free end), or runs into a round or another walk.
 */
export interface GardenWalk { pts: [number, number][]; half: number }
const OG = ORCHARD_GROUNDS, FG = FLOWER_GARDEN, WALK_HALF = FLOWER_GARDEN.pathHalf - 0.1, OLD_WALK_HALF = 1.0; // (the walks were 2.0 m wide; now 2.6)
const ORCHARD_BRIDGE = FOOT_BRIDGES.reduce((a, b) => (Math.hypot(b.x - OG.west, b.z - OG.walkZ) < Math.hypot(a.x - OG.west, a.z - OG.walkZ) ? b : a));
const ORCHARD_BRIDGE_END = [bridgeEndOf(ORCHARD_BRIDGE, -1), bridgeEndOf(ORCHARD_BRIDGE, 1)].sort((a, b) => Math.hypot(a[0] - OG.west, a[1] - OG.walkZ) - Math.hypot(b[0] - OG.west, b[1] - OG.walkZ))[0];
/** Where the walk in from the orchard's bridge forks (3.6 m on from the bridge's end), and which way along x it runs. */
export const GARDEN_FORK = (() => {
  const ux = Math.sign(ORCHARD_BRIDGE_END[0] - ORCHARD_BRIDGE.x) || 1; // (the orchard's bridge runs east–west)
  return { x: ORCHARD_BRIDGE_END[0] + 3.6 * ux, z: ORCHARD_BRIDGE_END[1], ux };
})();
export const GARDEN_WALKS: GardenWalk[] = (() => {
  const W = OG.west, A = ORCHARD_OLD.minX - 4.35, z0 = OG.walkZ, F: [number, number] = [GARDEN_FORK.x, GARDEN_FORK.z];
  const eastKerb = OG.east - OG.face - OG.eastBorder - 0.12, southKerb = OG.south - OG.face - OG.border - 0.12; // (a border's kerb is 0.16 wide)
  return [
    // the bridge to the orchard's west gate, and on along the first alley to the bench at the east wall (the first two: the fork, orchardGrounds.ts)
    // (its first bends as it always ran, to the old gate 6 m west of this one; then straight on over the lawn)
    { pts: [ORCHARD_BRIDGE_END, F, [A - 4.7, F[1] + 4.2], [A - 3.5, z0 - 3.7], [A - 2.2, z0 - 0.55], [A - 0.8, z0], [W + 0.4, z0], [eastKerb, z0]], half: WALK_HALF },
    // the fork to the moon gate, through it and past the pool to the bench at the garden's east wall
    { pts: [[F[0] - 0.8 * GARDEN_FORK.ux, F[1]], [F[0] + 3.6, F[1] - 2.3], [FG.minX - 6.2, FG.axisZ + 0.6], [FG.minX - 3.2, FG.axisZ], [FG.minX - 1.6, FG.axisZ], [FG.maxX - OG.face, FG.axisZ]], half: WALK_HALF },
    // the bench at the garden's north wall, past the pool, out of the south gate to the tree garden's cross walk
    { pts: [[FG.axisX, FG.minZ + OG.face], [FG.axisX, z0]], half: WALK_HALF },
    // the walks down between the tree garden's columns of beds, from the cross walk to a bench at the south wall each
    ...ORCHARD.walksX.map((x): GardenWalk => ({ pts: [[x, z0], [x, southKerb]], half: WALK_HALF })),
    // the flower garden's walk across its north part, wall to wall between the new beds and the first four (it crosses the walk up the middle)
    { pts: [[FG.minX + OG.face, FG.axisZ2], [FG.maxX - OG.face, FG.axisZ2]], half: WALK_HALF },
    // the walk up between the old east beds and the third column, wall to wall (it crosses the two walks across)
    { pts: [[FG.axisX2, FG.minZ + OG.face], [FG.axisX2, FG.maxZ - OG.face]], half: WALK_HALF },
    // the walks across between its rows of beds: from the west border's kerb to the east's (they cross the walks down)
    ...ORCHARD.walksZ.map((z): GardenWalk => ({ pts: [[OG.west + OG.face + OG.border + 0.12, z], [eastKerb, z]], half: WALK_HALF })),
  ];
})();
/**
 * Flagstone rounds on the garden walks: one round each of the orchard's path lanterns on its walks (PATH_LIGHT_RUNS: at
 * the middle of each square of four trees), so you pass either side of it, and the gate tree's round (its bed the hole).
 */
export const GARDEN_ROUNDS: { x: number; z: number; r: number; hole: number }[] = []; // (the gate tree's round went with the almond row)
/**
 * The garden walks and rounds as the valley was planted round them (world/zones.ts asks `asPlanted`): the orchard of
 * six rows, its gate 6 m west of the tree garden's, its long walk down to the old south wall. Kept so the scatter's
 * random numbers fall as they did: nothing is built from these.
 */
export const GARDEN_PLANTED: { walks: GardenWalk[]; rounds: { x: number; z: number; r: number }[] } = (() => {
  const O = ORCHARD_OLD, W = O.minX - 4.35, x = (i: number) => O.minX + i * O.spacing, z0 = O.almondZ + O.spacing / 2, alleyX = (x(1) + x(2)) / 2;
  const F: [number, number] = [GARDEN_FORK.x, GARDEN_FORK.z], eastKerb = GARDEN_EAST - OG.face - OG.eastBorder - 0.12;
  return {
    walks: [
      { pts: [ORCHARD_BRIDGE_END, F, [W - 4.7, F[1] + 4.2], [W - 3.5, z0 - 3.7], [W - 2.2, z0 - 0.55], [W - 0.8, z0], [W + 0.4, z0], [eastKerb - 1.4, z0]], half: OLD_WALK_HALF },
      { pts: [...GARDEN_WALKS[1].pts.slice(0, -1), [FLOWER_GARDEN_PLANTED.maxX - OG.face, FG.axisZ]], half: OLD_WALK_HALF }, { pts: [[FG.axisX, FLOWER_GARDEN_PLANTED.minZ + OG.face], [FG.axisX, O.almondZ - 1.7]], half: OLD_WALK_HALF },
      { pts: [[alleyX, z0], [alleyX, ORCHARD_FIRST.maxZ + 3.8 - OG.face - OG.border - 0.12]], half: OLD_WALK_HALF - 0.1 },
    ],
    rounds: [
      ...[0, 1, 2].map((i) => ({ x: (x(i) + x(i + 1)) / 2, z: z0, r: 1.6 })),
      ...[1, 2, 3, 4].map((j) => ({ x: alleyX, z: O.almondZ + (j + 0.5) * O.spacing, r: 1.6 })),
      { x: x(2), z: O.almondZ, r: 2.9 },
    ],
  };
})();
/** What the garden walks stop at, square: the garden pool's stone rim, and the two moon gates' panels (5 m: a threshold stone between). */
export const GARDEN_WALK_STOPS: { discs: { x: number; z: number; r: number }[]; rects: Rect[] } = {
  discs: [{ x: FG.axisX, z: FG.axisZ, r: FG.poolR + 0.42 }],
  rects: [{ minX: FG.minX - 0.27, maxX: FG.minX + 0.27, minZ: FG.axisZ - 2.5, maxZ: FG.axisZ + 2.5 }, { minX: OG.west - 0.27, maxX: OG.west + 0.27, minZ: OG.walkZ - 2.5, maxZ: OG.walkZ + 2.5 }],
};

/** Picnic tables with benches (you can sit at them). yaw turns the table. */
/** The picnic tables as the valley was planted round them (world/zones.ts, `asPlanted`): one stood where the flower garden grew north. */
export const PICNIC_TABLES_PLANTED = [
  { x: 16, z: 90 + DZ, yaw: 0 }, { x: 16, z: 102 + DZ, yaw: 0 }, // plaza (east side)
  { ...at(-88, 42), yaw: Math.PI / 2 }, // west meadow
  { ...at(-82, 78), yaw: 0.3 }, // south-west meadow
  { ...at(86, 71), yaw: Math.PI / 2 }, // south-east meadow
  { ...at(98, 36), yaw: 0 }, // below the orchard
  { ...at(-60, -4), yaw: 0.4 }, // by the pond
  { ...at(-22, -96), yaw: 0.3 }, { ...at(22, -96), yaw: -0.3 }, // cherry grove
  // scattered over the rest of the park (open, level grass, clear of paths, buildings, rivers and the flag lines)
  { x: 176, z: -100, yaw: 0.5 }, { x: 48, z: -16, yaw: 0 }, { x: -156, z: -132, yaw: -0.4 }, { x: -52, z: 80, yaw: Math.PI / 2 },
  { x: -32, z: -84, yaw: 0.2 }, { x: 52, z: 80, yaw: Math.PI / 2 }, { x: 84, z: -104, yaw: -0.6 }, { x: -196, z: -44, yaw: 1.2 },
  { x: -72, z: 172, yaw: 0.35 }, { x: 136, z: -20, yaw: 0 }, { x: 92, z: 160, yaw: -0.3 }, { x: 120, z: -168, yaw: 0.7 },
  { x: -84, z: -132, yaw: 0.3 }, { x: 112, z: 44, yaw: -0.5 }, { x: -48, z: 0, yaw: Math.PI / 2 }, { x: 196, z: -40, yaw: 0.8 },
  { x: -104, z: 48, yaw: 0 }, { x: -132, z: -76, yaw: -0.25 }, { x: 0, z: -144, yaw: 0.45 }, { x: -176, z: 12, yaw: 1.1 },
  { x: 28, z: -84, yaw: -0.7 }, { x: -104, z: 108, yaw: 0.2 }, { x: -28, z: 132, yaw: -0.4 }, { x: -8, z: -33.5, yaw: Math.PI / 2 },
  { x: 128, z: -72, yaw: 0.6 }, { x: -8, z: 52, yaw: 0 }, { x: 116, z: 96, yaw: -0.9 }, { x: -92, z: -184, yaw: 0.35 },
  { x: 52, z: 132, yaw: 0.15 }, { x: -80, z: -76, yaw: -0.3 }, { x: 8, z: 100, yaw: Math.PI / 2 }, { x: 48, z: -136, yaw: 0.5 },
];
/** Picnic tables with benches (you can sit at them): all of those but what the flower garden has grown over. */
/** Inside the falls garden's grounds (the falls' frame: the meadow below the gorge's mouth, out to where the ground is the valley's again), with a margin. */
export function inFallsGarden(x: number, z: number, margin = 0) {
  const [lx, lz] = caveFallsLocal(x, z);
  return lz > 9 - margin && Math.hypot((lx + 4) / (44 + margin), (lz - 30) / (30 + margin)) < 1;
}
export const PICNIC_TABLES = [
  ...PICNIC_TABLES_PLANTED.map((t) => (t.x === 8 && t.z === 100 ? { ...t, x: 13 } : t.x === -196 && t.z === -44 ? { ...t, x: -198, z: -40.5 } : t.x === -52 && t.z === 80 ? { ...t, x: -45.9, z: 86.7 } : t)).filter( // (two moved off the news boards: the one between 景門文殊殿 and 寶光明殿 5 m east, the one by the falls back from its board; the south-west one up the bank, 2026-12-07)
    (t) => !(t.x > FLOWER_GARDEN.minX - 2 && t.x < FLOWER_GARDEN.maxX + 2 && t.z > FLOWER_GARDEN.minZ - 2 && t.z < FLOWER_GARDEN.maxZ + 2) && !inFallsGarden(t.x, t.z)),
  (() => { const t = FALLS_GARDEN.table, [x, z] = caveFallsAt(t.lx, t.lz); return { x, z, yaw: t.yaw + CAVE_FALLS.yaw }; })(), // (the falls garden's: the one its pond displaced, set down again)
];

/** 茶亭: a small open-fronted hut with a table and seats, on the meadow just west of the walk from Baosheng Court to the plaza. Faces `yaw` (a multiple of π/2; π/2 = east, onto the walk). The plinth is 4.8 m wide × 5.2 deep (local), centred 0.2 m in front of the centre. */
export const TABLE_HUT = { x: -8.5, z: 152, yaw: Math.PI / 2, reach: 4.2 };
/**
 * Where prayer flags are given (activities/garudaFlags.ts): three tea huts alike (buildings/hut.ts), each with its table
 * and the bell over it: the first by the walk from Baosheng Court to the plaza, two on the lawns north-west and
 * north-east by the footpath, facing it (`yaw` as TABLE_HUT's: π faces north). `reach`: how far round them the valley's
 * trees and flowers keep off.
 */
export const FLAG_TABLES: { x: number; z: number; yaw: number; hut: boolean; reach: number }[] = [
  { ...TABLE_HUT, hut: true },
  { x: -75, z: -32, yaw: Math.PI, hut: true, reach: TABLE_HUT.reach },
  { x: 74, z: -31, yaw: Math.PI, hut: true, reach: TABLE_HUT.reach },
];
/** Each hut's 說明台 for the prayer flags: beside it as the first's is (4 m to one side, 1.5 m out), facing as it does. */
export const FLAG_LECTERNS = FLAG_TABLES.map((t) => {
  const c = Math.round(Math.cos(t.yaw)), s = Math.round(Math.sin(t.yaw));
  return { x: t.x + 4 * c + 1.5 * s, z: t.z - 4 * s + 1.5 * c, yaw: t.yaw }; // (the first: (−7, 148), FLAG_LECTERN)
});

/** The map's name for the prayer flags (ui/mapStyles.ts): by the first hut's mark, clear of the plaza's name and 寶生苑's. */
export const FLAG_LABEL = { x: FLAG_TABLES[0].x - 22, z: FLAG_TABLES[0].z };

/** Sign at the orchard's entrance from the bridge: the fruit is for offering. */
export const ORCHARD_SIGN = { x: 167, z: -14 };

/**
 * 製香坊, the perfume hut: an open hut west of the flower garden's moon gate, facing east toward it (`yaw` as a hall's:
 * 0 faces south, π/2 east). Three mortars on its counter: three people make perfume at once. `reach`: how far round
 * it the valley's trees and flowers keep off.
 */
export const PERFUME_HUT = { x: 162, z: -24, yaw: Math.PI / 2, reach: 5.5 };
/**
 * 種子舖, the seed hut: a small stall against the flower garden's west wall, north of the moon gate, facing south onto
 * the walk in to it (`yaw` as a hall's). Seeds for both gardens are bought here with merit (shared/garden.ts).
 */
export const SEED_HUT = { x: 174, z: -30, yaw: 0, reach: 3 };
/** The gardens' 說明台, beside the seed hut: how the gardens work, and that picking what others grew is welcome. */
export const GARDEN_LECTERN = { x: 170, z: -30, yaw: 0 };

/**
 * 路標 at real FOOTPATHS forks. Finger along local +X after yaw θ → 東/北/西/南 at 0, π/2, π, −π/2.
 * `labelKeys` are i18n keys (joined with ／ on the plate).
 */
export type WaymarkArm = { labelKeys: string[]; yaw: number };
export type WaymarkDef = { id: string; x: number; z: number; arms: WaymarkArm[] };
/** Finger bearings (not hall `face`): 0 east, π/2 north, π west, −π/2 south. */
const YE = 0, YN = Math.PI / 2, YW = Math.PI, YS = -Math.PI / 2;
export const WAYMARKS: WaymarkDef[] = [
  {
    id: 'xukongzang-fork', x: 56.3, z: 98.1,
    arms: [
      // North along the east loop: past 虛空藏 (already here) → 東密 → 萬佛塔 side.
      { labelKeys: ['waymark.stupa'], yaw: YN },
      { labelKeys: ['waymark.wenchang'], yaw: YE },
      { labelKeys: ['waymark.plaza'], yaw: YS },
      { labelKeys: ['waymark.wenshu'], yaw: YW },
    ],
  },
  {
    // West mirror of xukongzang-fork: past 地藏 (already here) → 藏密 → 萬佛塔; SW spur → 靈骨塔.
    id: 'dizang-fork', x: -55.7, z: 99.1,
    arms: [
      { labelKeys: ['waymark.stupa'], yaw: YN },
      { labelKeys: ['waymark.linggu'], yaw: YW },
      { labelKeys: ['waymark.plaza'], yaw: YS },
      { labelKeys: ['waymark.wenshu'], yaw: YE },
    ],
  },
  {
    // NE corner by 財神殿: spur → 多寶塔; south loop → 萬佛塔; west along north front → 準提殿.
    id: 'caishen-fork', x: 55.9, z: -36.7,
    arms: [
      { labelKeys: ['waymark.duobao'], yaw: YE },
      { labelKeys: ['waymark.stupa'], yaw: YS },
      { labelKeys: ['waymark.yangsheng'], yaw: YW },
    ],
  },
  {
    // NW corner by 觀音殿: spur → 放生池／如意塔; south loop → 萬佛塔; east → 準提殿.
    id: 'guanyin-fork', x: -55.7, z: -36.2,
    arms: [
      { labelKeys: ['waymark.pond', 'waymark.ruyi'], yaw: YW },
      { labelKeys: ['waymark.stupa'], yaw: YS },
      { labelKeys: ['waymark.yangsheng'], yaw: YE },
    ],
  },
  {
    // North of stupa court: east/west only along the north front (labels on both faces of each finger).
    id: 'court-n', x: 5, z: -35.4,
    arms: [
      { labelKeys: ['waymark.caishen'], yaw: YE },
      { labelKeys: ['waymark.guanyin'], yaw: YW },
    ],
  },
  {
    // South front cross, centre: east/west only (mirror of court-n).
    id: 'court-s-front', x: -5.5, z: 100.5,
    arms: [
      { labelKeys: ['waymark.xukongzang'], yaw: YE },
      { labelKeys: ['waymark.dizang'], yaw: YW },
    ],
  },
  {
    // On the spur to 如意塔 (past the brook): west to the pagoda, south back to 放生池／觀音.
    id: 'ruyi-path', x: -114.6, z: -111,
    arms: [
      { labelKeys: ['waymark.ruyi'], yaw: YW },
      { labelKeys: ['waymark.pond', 'waymark.guanyin'], yaw: YS },
    ],
  },
  {
    // SE plaza corner: east loop runs north along the east side → 虛空藏; west onto the plaza.
    id: 'plaza-se', x: 29.3, z: 161.8,
    arms: [
      { labelKeys: ['waymark.xukongzang'], yaw: YN },
      { labelKeys: ['waymark.plaza'], yaw: YW },
    ],
  },
  {
    // SW plaza corner: road toward 地藏 faces north from here.
    id: 'plaza-sw', x: -25.7, z: 158.4,
    arms: [
      { labelKeys: ['waymark.dizang'], yaw: YN },
    ],
  },
];

// Benches along the footpaths (3 m wide: FOOTPATH_HALF): any within 6 m of one (not on a paved plaza) is
// set beside it, parallel, FOOTPATH_HALF + 1.2 m from its middle, on its OUTER side (away from the temple's middle) and facing across it,
// toward the temple. Never in a hall's forecourt or among its wheels and lectern, by a stone lantern, a great wheel, a
// pagoda, a bridge, a signpost (路標) or on paving, nor within 3 m of another bench: if its spot is taken it slides along the path (up to
// 12 m either way), the inner side only as a last resort. Further off (the pond, the Bodhi tree) they keep their own view.
// The paths as they're laid: the smooth curves through their points (world/paths.ts), not the straight lines between
// them; along the loop's long sides those bow up to ~5 m off the straight, and benches set by the straight lines stood
// across the path with their backs to it, or on it.
{
  const SET = FOOTPATH_HALF + 1.2, NEAR = 6;
  type Near = { d: number; li: number; s: number; px: number; pz: number; tx: number; tz: number };
  const lines = FOOTPATHS.map((p) => {
    const c = new CatmullRomCurve3(p.map(([x, z]) => new Vector3(x, 0, z))), n = Math.max(1, Math.ceil(c.getLength() / 0.5));
    return { pts: c.getSpacedPoints(n), ds: c.getLength() / n };
  });
  const pieces = lines.flatMap((L, li) => {
    const out: { li: number; i0: number; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
    for (let i0 = 0; i0 + 1 < L.pts.length; i0 += 16) {
      const run = L.pts.slice(i0, i0 + 17);
      out.push({ li, i0, minX: Math.min(...run.map((v) => v.x)), maxX: Math.max(...run.map((v) => v.x)), minZ: Math.min(...run.map((v) => v.z)), maxZ: Math.max(...run.map((v) => v.z)) });
    }
    return out;
  });
  /** The nearest point on the paths (`only`: on that one). */
  const nearest = (x: number, z: number, only = -1): Near => {
    let best: Near = { d: Infinity, li: -1, s: 0, px: x, pz: z, tx: 1, tz: 0 };
    for (const q of pieces) {
      if ((only >= 0 && q.li !== only) || x < q.minX - best.d || x > q.maxX + best.d || z < q.minZ - best.d || z > q.maxZ + best.d) continue;
      const L = lines[q.li];
      for (let k = q.i0 + 1; k < Math.min(L.pts.length, q.i0 + 17); k++) {
        const a = L.pts[k - 1], b = L.pts[k], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (l * l))), px = a.x + dx * t, pz = a.z + dz * t, d = Math.hypot(x - px, z - pz);
        if (d < best.d) best = { d, li: q.li, s: (k - 1 + t) * L.ds, px, pz, tx: dx / l, tz: dz / l };
      }
    }
    return best;
  };
  /** The point s metres along path li, and its direction there. */
  const along = (li: number, s: number) => {
    const L = lines[li], f = Math.max(0, Math.min(L.pts.length - 1.001, s / L.ds)), k = Math.floor(f), t = f - k, a = L.pts[k], b = L.pts[k + 1];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    return { px: a.x + dx * t, pz: a.z + dz * t, tx: dx / l, tz: dz / l, end: s / L.ds < 0 || s / L.ds > L.pts.length - 1 };
  };
  const onPaving = (x: number, z: number, m: number) => PAVED.some((r) => x > r.minX - m && x < r.maxX + m && z > r.minZ - m && z < r.maxZ + m);
  const taken = (x: number, z: number) =>
    HALLS.some((h) => { const [ex, ez] = hallHalf(h); return Math.abs(x - h.x) < ex + 4 && Math.abs(z - h.z) < ez + 9; }) || // (and its steps and forecourt)
    [...HALL_WHEELS, ...HALL_LECTERNS].some((w) => Math.hypot(x - w.x, z - w.z) < 3.5) ||
    STONE_LANTERNS.some(([lx, lz]) => Math.hypot(x - lx, z - lz) < 2) ||
    WAYMARKS.some((w) => Math.hypot(x - w.x, z - w.z) < 5) || // (clear of its post and fingers)
    GREAT_WHEELS.some((w) => Math.max(Math.abs(x - w.x), Math.abs(z - w.z)) < w.reach + 2) ||
    PAGODAS.some((p) => Math.hypot(x - p.x, z - p.z) < 10) ||
    FOOT_BRIDGES.some((b) => Math.hypot(x - b.x, z - b.z) < b.length / 2 + 3) ||
    onPaving(x, z, 1);
  const placed: { x: number; z: number }[] = [];
  for (const b of BENCHES) {
    const n = nearest(b.x, b.z);
    if (n.d >= NEAR || onPaving(b.x, b.z, 0)) { placed.push(b); continue; }
    // (the nearest path first; if nowhere along it is free, the next nearest within reach: a short spur to a door gives
    // little room, the walk it leaves more)
    const near = lines.map((_, li) => nearest(b.x, b.z, li)).filter((m) => m.d < NEAR).sort((p, q) => p.d - q.d);
    let spot: { x: number; z: number; nx: number; nz: number } | null = null;
    for (const m of near) for (const side of [1, -1]) {
      if (spot) break;
      for (const s of [0, 3, -3, 6, -6, 9, -9, 12, -12]) {
        const f = along(m.li, m.s + s);
        if (f.end) continue;
        // the path's outer side there: away from the temple's middle
        let ox = -f.tz, oz = f.tx;
        if (ox * (f.px - MID.x) + oz * (f.pz - MID.z) < 0) (ox = -ox), (oz = -oz);
        const x = f.px + ox * side * SET, z = f.pz + oz * side * SET;
        if (taken(x, z) || nearest(x, z).d < SET - 0.1 || placed.some((q) => Math.hypot(q.x - x, q.z - z) < 3)) continue;
        spot = { x, z, nx: ox * side, nz: oz * side };
        break;
      }
    }
    if (spot) {
      b.x = spot.x;
      b.z = spot.z;
      b.face = Math.atan2(-spot.nx, -spot.nz); // (across the path: toward the temple, from the outer side)
    }
    placed.push(b);
  }
}

/** Where the fast-travel spots by the falls are, landed on and named on the map (in the falls' frame, so they move with it). */
export const WATERFALL_SPOT = (() => { const [x, z] = caveFallsAt(14.4, 9.2); return { x, z }; })();
export const TAKTSANG_SPOT = (() => { const [x, z] = caveFallsAt(51.4, -11.8); return { x, z }; })();

/** Fast travel: every place you can fly to by cloud — where it is on the map, and where (and which way) you land. */
export interface TravelSpot { key: string; nameKey: string; at: { x: number; z: number }; arrive: { x: number; z: number; yaw: number }; /** Only for the test names (flytest): somewhere still being built. */ testers?: boolean }
/** Whether this visitor joined as a test name ("flytest": game.ts), so the spots kept for testers are theirs too. */
export const travelAccess = { testers: false };
export const travelOpen = (s: TravelSpot) => !s.testers || travelAccess.testers;
const frontOf = (h: HallDef) => {
  const yw = hallYaw(h), d = h.depth / 2 + STAIRS + 1.6;
  return { x: h.x + Math.sin(yw) * d, z: h.z + Math.cos(yw) * d, yaw: yw }; // standing in front, facing the door
};
const centre = (r: Rect) => ({ x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 });
export const TRAVEL_SPOTS: TravelSpot[] = [
  { key: 'plaza', nameKey: 'map.plaza', at: PLAZA, arrive: { x: SPAWN.x, z: SPAWN.z, yaw: 0 } },
  { key: 'stupa', nameKey: 'map.stupa', at: GREAT_STUPA, arrive: { x: STUPA_COURT.x, z: STUPA_COURT.z + STUPA_COURT.half + 2.5, yaw: 0 } },
  ...GREAT_WHEELS.map((w) => ({ key: `great-wheel-${w.id}`, nameKey: 'map.greatWheel', at: { x: w.x, z: w.z }, arrive: { x: w.x, z: w.z + w.half + 3, yaw: 0 } })), // (all four: asked; the south pair only before)
  ...HALLS.filter((h) => !h.lamps).map((h) => ({ key: h.id, nameKey: h.nameKey, at: { x: h.x, z: h.z }, arrive: frontOf(h) })), // (not the lamp hall: walk there)
  ...PAGODAS.map((p) => ({ key: p.id, nameKey: p.nameKey, at: { x: p.x, z: p.z }, arrive: { x: p.x, z: p.z + 9, yaw: 0 } })),
  { key: 'pond', nameKey: 'map.pond', at: POND, arrive: { x: POND_PAVILION.walkX1 + 1.5, z: POND.z, yaw: Math.PI / 2 } },
  // (the first prayer-flag hut, north of the plaza: landing in front of its table, facing it)
  { key: 'flags', nameKey: 'lectern.flags.title', at: FLAG_TABLES[0], arrive: { x: FLAG_TABLES[0].x + Math.sin(FLAG_TABLES[0].yaw) * 3.5, z: FLAG_TABLES[0].z + Math.cos(FLAG_TABLES[0].yaw) * 3.5, yaw: FLAG_TABLES[0].yaw } },
  // (landing in it, where its walks cross nearest its middle, looking north up the walk: asked, it landed out on the lawn west of the flower garden, the map's ring 40 m off)
  // (landing on the way in from the orchard's bridge, facing east to both gardens' gates: asked at world 161.6, 0.0, −15.9; it was
  // in among the beds, on the first cross of the walks, facing north)
  { key: 'orchard', nameKey: 'map.orchard', at: centre(ORCHARD_TREES), arrive: { x: 161.6, z: -15.9, yaw: -Math.PI / 2 } },
  // (landing on the bank before the falls' pool, looking at the falls; the map names it there: asked, at world (−209.3, −5.2).
  // It landed out on the meadow before that, then at falls (−8, 12))
  { key: 'waterfall', nameKey: 'map.waterfall', at: WATERFALL_SPOT, arrive: { ...WATERFALL_SPOT, yaw: Math.atan2(WATERFALL_SPOT.x - WATERFALL.x, WATERFALL_SPOT.z - WATERFALL.z) } },
  // (the cliff temple: on the ledge at the front of its platform, looking in across it to the halls at its back: asked, at
  // world (−233.2, −40.4))
  // ("flytest" only while it's being built: its barrier seals the front for everyone else, asked)
  { key: 'taktsang', nameKey: 'map.taktsang', testers: true, at: TAKTSANG_SPOT, arrive: { ...TAKTSANG_SPOT, yaw: (() => { const [x, z] = caveFallsAt(60, -29); return Math.atan2(TAKTSANG_SPOT.x - x, TAKTSANG_SPOT.z - z); })() } },
];
