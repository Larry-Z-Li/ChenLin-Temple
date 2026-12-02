// The planted gardens: what the flower garden (花園) and the tree garden (果園) grow is planted by the people, from seeds
// bought with merit at the seed hut. Rules shared by client and server. Pure data (no three.js, no DOM).
import { FLOWERS, FRUITS, type Flower, type Fruit } from './protocol';

/** What the tree garden grows: the six fruits, and almonds (one in the hand at a time: for the perfume hut). */
export const TREE_SEEDS = [...FRUITS, 'almond'] as const;
export type TreeSeed = Fruit | 'almond';
/** A seed: a flower's (the herbs too: FLOWERS has them), for the flower garden; or a tree's, for the tree garden. */
export type Seed = Flower | TreeSeed;
export const isSeed = (v: unknown): v is Seed => typeof v === 'string' && ((FLOWERS as readonly string[]).includes(v) || (TREE_SEEDS as readonly string[]).includes(v));
export const isTreeSeed = (s: Seed): s is TreeSeed => (TREE_SEEDS as readonly string[]).includes(s);

/** Plots: the flower garden's four beds (FLOWER_BED_COLS × FLOWER_BED_ROWS each, `f<n>`), the tree garden's grid (`t<n>`). */
export const FLOWER_BED_COLS = 8, FLOWER_BED_ROWS = 7;
/** The flower garden's beds: the four round the pool, and two more in the north part the garden grew by (their plots numbered on after the first four's). */
export const FLOWER_BEDS_N = 6;
export const FLOWER_PLOTS = FLOWER_BEDS_N * FLOWER_BED_COLS * FLOWER_BED_ROWS;
export const TREE_COLS = 8, TREE_ROWS = 10; // (eighty trees: four columns either side of the long walk)
export const TREE_PLOTS = TREE_COLS * TREE_ROWS;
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
/** Seeds held at once, of all kinds together. */
export const SEEDS_MAX = 5;
/** Plants one person may have in the ground at once (flowers and trees together), in each world: so the gardens are everyone's. */
export const PLANTS_PER_PERSON = 5;

const HOUR = 3600_000, DAY = 24 * HOUR;
/** A flower seed is in bloom after this long, and stays in bloom till someone picks it: flowers never wither. */
export const FLOWER_GROW_MS = 12 * HOUR;
/** A tree seed is grown after a day, then bears for three: TREE_FRUIT_PER_DAY fruit each day of them; then it dies. */
export const TREE_GROW_MS = DAY, TREE_BEAR_DAYS = 3, TREE_FRUIT_PER_DAY = 10;
export const TREE_LIFE_MS = TREE_GROW_MS + TREE_BEAR_DAYS * DAY;
/** Fruit (and almonds) one person may pick off the trees in any hour, and (counted apart) flowers: so what's grown goes round. */
export const PICKS_PER_HOUR = 10;
/** Merit to the one who planted it, when someone else plucks their flower, or picks a fruit off their tree. */
export const FLOWER_PLUCK_MERIT = 20, FRUIT_PICK_MERIT = 10;

/** A planted plot, as sent: `age` ms since it was planted (no clocks compared), `picked`: fruit taken off a tree on `day`. */
export interface GardenPlot {
  p: string;
  k: Seed;
  /** Who planted it (their name then). */
  by: string;
  /** To its planter only. */
  mine?: true;
  age: number;
  /** A tree: which bearing day (0…TREE_BEAR_DAYS−1) `picked` counts for (a new day: none picked yet). */
  day?: number;
  picked?: number;
}

/** The seeds an account holds and the merit it has spent on seeds (its merit to spend: all it earned, less this). */
export interface Purse { seeds: Partial<Record<Seed, number>>; spent: number }

/** Where a planting stands at `age` ms. */
export function plotStage(k: Seed, age: number): 'growing' | 'ripe' | 'over' {
  if (isTreeSeed(k)) return age < TREE_GROW_MS ? 'growing' : age < TREE_LIFE_MS ? 'ripe' : 'over';
  return age < FLOWER_GROW_MS ? 'growing' : 'ripe';
}
/** How far grown, 0…1. */
export const plotGrowth = (k: Seed, age: number) => Math.max(0, Math.min(1, age / (isTreeSeed(k) ? TREE_GROW_MS : FLOWER_GROW_MS)));
/** Ms till it's grown (0: it is). */
export const plotRipeIn = (k: Seed, age: number) => Math.max(0, (isTreeSeed(k) ? TREE_GROW_MS : FLOWER_GROW_MS) - age);
/** A bearing tree's day (0…TREE_BEAR_DAYS−1) at `age`, and the fruit left on it today given what was picked on `day`. */
export const treeDay = (age: number) => Math.min(TREE_BEAR_DAYS - 1, Math.max(0, Math.floor((age - TREE_GROW_MS) / DAY)));
export function fruitLeft(plot: { k: Seed; age: number; day?: number; picked?: number }) {
  if (!isTreeSeed(plot.k) || plotStage(plot.k, plot.age) !== 'ripe') return 0;
  return TREE_FRUIT_PER_DAY - (plot.day === treeDay(plot.age) ? plot.picked ?? 0 : 0);
}
