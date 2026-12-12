// The temple's fixed places the server keeps state for (halls, prayer wheels, fruit, flower plants), so it takes only
// real ones: a made-up id would take a place in its tables. client/src/config/layout.ts builds its halls, wheel
// galleries and orchard from these. Pure data (no three.js, no DOM).
import { FLOWER_ID_RE, FRUIT_ID_RE, FRUITS } from './protocol';

/** Every hall (config/layout.ts HALLS: a hall's id must be one of these). */
export const HALL_IDS = ['guanyin', 'yangsheng', 'caishen', 'zangmi', 'dongmi', 'dizang', 'wenshu', 'xukongzang', 'chengjiu', 'baosheng', 'qiandeng', 'shilun'] as const;
export type HallId = (typeof HALL_IDS)[number];
/** Halls of nothing but lamps (HALLS' `lamps`: 千燈殿): no offering table. */
export const LAMP_HALL_IDS: readonly HallId[] = ['qiandeng'];
/** Where offerings are made (an `offer`'s hall): every hall's table but the lamp hall's, and the stupa court's incense burner. */
export const OFFERING_HALL_IDS: ReadonlySet<string> = new Set([...HALL_IDS.filter((h) => !LAMP_HALL_IDS.includes(h)), 'courtyard', 'memorial']);
/** Wish lantern walls (a `wish`'s board): every hall's, the lamp hall's too, and the old garden racks. */
export const WISH_BOARDS: ReadonlySet<string> = new Set([...HALL_IDS, 'garden']);

/** The prayer-wheel galleries along the stupa court's walls (layout WHEEL_ROWS), WHEELS_PER_ROW to each. */
export const WHEEL_ROW_IDS = ['nw', 'sw', 'ne', 'se'] as const;
export type WheelRowId = (typeof WHEEL_ROW_IDS)[number];
export const WHEELS_PER_ROW = 19;
/** A prayer wheel's id: the galleries' `wheel-<row>-<n>`, and the two before every hall `wheel-hall-<hall>-<w|e>`. */
export const galleryWheelId = (row: string, i: number) => `wheel-${row}-${i}`;
export const hallWheelId = (hall: string, side: 'w' | 'e') => `wheel-hall-${hall}-${side}`;
const WHEEL_IDS: ReadonlySet<string> = new Set([
  ...WHEEL_ROW_IDS.flatMap((r) => Array.from({ length: WHEELS_PER_ROW }, (_, i) => galleryWheelId(r, i))),
  ...HALL_IDS.flatMap((h) => [hallWheelId(h, 'w'), hallWheelId(h, 'e')]),
]);
export const isWheelId = (v: unknown): v is string => typeof v === 'string' && WHEEL_IDS.has(v);

/** The orchard (layout ORCHARD): ORCHARD_ROWS rows of ORCHARD_COLS trees, one fruit a row in FRUITS' order (theme's
 * FRUIT_TYPES keeps the same), FRUIT_PER_TREE on each; `fruit-<kind>-<n>`, n counting on along the rows (world/vegetation.ts). */
export const ORCHARD_ROWS = 6, ORCHARD_COLS = 4, FRUIT_PER_TREE = 9;
export const isFruitId = (v: unknown): v is string => {
  const m = typeof v === 'string' ? FRUIT_ID_RE.exec(v) : null, n = m ? Number(m[2]) : -1;
  return !!m && String(n) === m[2] && n < ORCHARD_ROWS * ORCHARD_COLS * FRUIT_PER_TREE && FRUITS[Math.floor(n / (ORCHARD_COLS * FRUIT_PER_TREE)) % FRUITS.length] === m[1];
};

/** The flower garden's beds (world/flowerGarden.ts) and more plants than any of them grows (the most is about 500).
 * A plant's id is `<bed>:<n>`, numbered as its bed is planted (at random), so only its bounds are checked. */
export const FLOWER_BEDS = 8, PLANTS_PER_BED_MAX = 1000;
export const isFlowerId = (v: unknown): v is string => {
  const m = typeof v === 'string' ? FLOWER_ID_RE.exec(v) : null;
  return !!m && String(Number(m[1])) === m[1] && String(Number(m[2])) === m[2] && Number(m[1]) < FLOWER_BEDS && Number(m[2]) < PLANTS_PER_BED_MAX;
};
