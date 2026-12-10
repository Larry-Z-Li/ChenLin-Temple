// The planted gardens: what the flower garden (花園) and the tree garden (果園) grow is planted by the people, from seeds
// bought with merit at the seed hut. Rules shared by client and server. Pure data (no three.js, no DOM).
import { FLOWERS, FRUITS, type Flower, type Fruit } from './protocol';

/** What the tree garden grows: the ten fruits, and almonds (one in the hand at a time: for the perfume hut). */
export const TREE_SEEDS = [...FRUITS, 'almond'] as const;
export type TreeSeed = Fruit | 'almond';
/** A seed: a flower's (the herbs too: FLOWERS has them), for the flower garden; or a tree's, for the tree garden. */
export type Seed = Flower | TreeSeed;
export const isSeed = (v: unknown): v is Seed => typeof v === 'string' && ((FLOWERS as readonly string[]).includes(v) || (TREE_SEEDS as readonly string[]).includes(v));
export const isTreeSeed = (s: Seed): s is TreeSeed => (TREE_SEEDS as readonly string[]).includes(s);

/** Plots: the flower garden's beds (FLOWER_BED_COLS × FLOWER_BED_ROWS each, `f<n>`), the tree garden's (TREE_BED_COLS × TREE_BED_ROWS each, `t<n>`). */
export const FLOWER_BED_COLS = 8, FLOWER_BED_ROWS = 7;
/** The flower garden's beds: the four round the pool, two more in the north part the garden grew by, and a third column of three east of the pool's (their plots numbered on after the first four's, bed by bed). */
export const FLOWER_BEDS_N = 9;
export const FLOWER_PLOTS = FLOWER_BEDS_N * FLOWER_BED_COLS * FLOWER_BED_ROWS;
/**
 * The tree garden's beds, as the flower garden's: nine, three by three with walks between, TREE_BED_COLS trees across
 * by TREE_BED_ROWS deep in each; plot `t<n>`: n = bed × (cols × rows) + row × cols + col. (A grid of 110 till
 * 2026-12-09, `t0`…`t109`: the first 108 ids, and what grew in them, moved to the beds; the last two let go.)
 */
export const TREE_BEDS_N = 9, TREE_BED_COLS = 3, TREE_BED_ROWS = 4;
export const TREE_PLOTS = TREE_BEDS_N * TREE_BED_COLS * TREE_BED_ROWS;
export const PLOT_ID_RE = /^([ft])(\d{1,3})$/;
/** A real plot's id, and which garden it's in ('f' flowers, 't' trees); null: no such plot. */
export function plotKind(id: unknown): 'f' | 't' | null {
  const m = typeof id === 'string' ? PLOT_ID_RE.exec(id) : null;
  if (!m || String(Number(m[2])) !== m[2]) return null;
  return Number(m[2]) < (m[1] === 'f' ? FLOWER_PLOTS : TREE_PLOTS) ? (m[1] as 'f' | 't') : null;
}

/** Merit a seed costs. */
export const FLOWER_SEED_COST = 10, TREE_SEED_COST = 100;
export const seedCost = (s: Seed) => (isTreeSeed(s) ? TREE_SEED_COST : FLOWER_SEED_COST);
/** Seeds held at once: flower seeds (herbs too) all together, and tree seeds (the almond too) all together. */
export const FLOWER_SEEDS_MAX = 3, TREE_SEEDS_MAX = 1;
export const seedsMax = (s: Seed) => (isTreeSeed(s) ? TREE_SEEDS_MAX : FLOWER_SEEDS_MAX);
/** Seeds one person may plant in a temple day, flowers and trees each (in all the worlds): so the gardens are everyone's. */
export const FLOWER_PLANTS_PER_DAY = 3, TREE_PLANTS_PER_DAY = 1;
export const plantsPerDay = (s: Seed) => (isTreeSeed(s) ? TREE_PLANTS_PER_DAY : FLOWER_PLANTS_PER_DAY);

const HOUR = 3600_000, DAY = 24 * HOUR;
/** A flower seed is in bloom after an hour; it is picked FLOWER_PICKS times before it's gone, or dies seven days after it bloomed (the plot free again). */
export const FLOWER_GROW_MS = HOUR, FLOWER_LIFE_MS = FLOWER_GROW_MS + 7 * DAY, FLOWER_PICKS = 5;
/** A tree seed is grown after three hours, with TREE_FRUIT fruit on it (none grow back); it dies when the last is picked, or seven days after it grew. */
export const TREE_GROW_MS = 3 * HOUR, TREE_FRUIT = 20; // (10 till 7 Dec, at 20 merit each: asked, 20 at 10)
export const TREE_LIFE_MS = TREE_GROW_MS + 7 * DAY;
/** Crops (fruit, flowers, almonds) one account may throw away in a temple day before it's warned, and before it's banned. */
export const CROPS_WARN_PER_DAY = 5, CROPS_BAN_PER_DAY = 10;
/** Merit to the one who planted it, each time someone else picks their flower (FLOWER_PICKS times a flower), or a fruit off their tree. */
export const FLOWER_PLUCK_MERIT = 3, FRUIT_PICK_MERIT = 10;
/** In its last day a grown plant glows faintly and says it's about to wither; whoever picks it then gets WILT_PICK_MERIT a pick. */
export const WILT_MS = DAY, WILT_PICK_MERIT = 1;

/** A planted plot, as sent: `age` ms since it was planted (no clocks compared), `picked`: fruit taken off a tree on `day`. */
export interface GardenPlot {
  p: string;
  k: Seed;
  /** Who planted it (their name then). */
  by: string;
  /** To its planter only. */
  mine?: true;
  age: number;
  /** `picked`: how many times it has been picked (a tree: of its TREE_FRUIT; a flower: of its FLOWER_PICKS). (`day`: always 0 now; trees once bore afresh each day.) */
  day?: number;
  picked?: number;
}

/** The seeds an account holds and the merit it has spent on seeds (its merit to spend: all it earned, less this). */
export interface Purse { seeds: Partial<Record<Seed, number>>; spent: number }

/** Where a planting stands at `age` ms. */
export function plotStage(k: Seed, age: number): 'growing' | 'ripe' | 'over' {
  if (isTreeSeed(k)) return age < TREE_GROW_MS ? 'growing' : age < TREE_LIFE_MS ? 'ripe' : 'over';
  return age < FLOWER_GROW_MS ? 'growing' : age < FLOWER_LIFE_MS ? 'ripe' : 'over';
}
/** Grown, and in its last WILT_MS. */
export const plotWilting = (k: Seed, age: number) => plotStage(k, age) === 'ripe' && (isTreeSeed(k) ? TREE_LIFE_MS : FLOWER_LIFE_MS) - age < WILT_MS;
/** How far grown, 0…1. */
export const plotGrowth = (k: Seed, age: number) => Math.max(0, Math.min(1, age / (isTreeSeed(k) ? TREE_GROW_MS : FLOWER_GROW_MS)));
/** Ms till it's grown (0: it is). */
export const plotRipeIn = (k: Seed, age: number) => Math.max(0, (isTreeSeed(k) ? TREE_GROW_MS : FLOWER_GROW_MS) - age);
/** The fruit left on a grown tree. */
export function fruitLeft(plot: { k: Seed; age: number; picked?: number }) {
  if (!isTreeSeed(plot.k) || plotStage(plot.k, plot.age) !== 'ripe') return 0;
  return Math.max(0, TREE_FRUIT - (plot.picked ?? 0));
}
/** The times a flower in bloom can still be picked. */
export function flowerPicksLeft(plot: { k: Seed; age: number; picked?: number }) {
  if (isTreeSeed(plot.k) || plotStage(plot.k, plot.age) !== 'ripe') return 0;
  return Math.max(0, FLOWER_PICKS - (plot.picked ?? 0));
}
