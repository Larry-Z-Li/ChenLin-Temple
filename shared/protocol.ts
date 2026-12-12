// Wire protocol shared by client and server. No outside dependencies (only ./moderation, beside it).
import type { GardenPlot, Purse, Seed } from './garden';
import type { GreatWheelState } from './greatWheel';
import { isBlockedName } from './moderation';

/** The temple runs as WORLDS separate worlds (servers to the player) of WORLD_MAX people each, in one process: each its own
 * people, lamp walls, offerings, gardens and prayer flags; accounts, merit and the weekly and daily limits are shared.
 * A socket picks one with `/ws?w=<1..WORLDS>` (none or a bad one: 1). /api/status lists them. */
export const WORLDS = 6, WORLD_MAX = 48;
export const PROTOCOL_VERSION = 17; // (17: each is sent only those near them, moves in binary: see view.ts)
export const SNAPSHOT_HZ = 10;
export const MAX_NAME_LEN = 20;
/** Prayer flags one account may hang in any 24 hours (guests can't hang them): one a day since 10 Dec 2026 (5 a week before). */
export const FLAGS_PER_DAY = 1;
/** Flag huts (the client's FLAG_TABLES, in order): one ceremony at a time at each, held at most this long (ms). */
export const FLAG_STATIONS = 3, FLAG_STATION_HOLD_MS = 120_000;
/** The testers' names: they go about unseen (no avatar, no name, no map dot, not counted as present). */
export const isTestName = (name: string) => ['flytest', 'model'].includes(name.trim().toLowerCase());
/** The temple's own clock: day/night and the midnight offering reset follow this time zone. */
export const DEFAULT_TEMPLE_TZ = 'America/Los_Angeles';

/** Animation states sent over the wire (by index, to keep packets small). Append only. */
export const ANIMS = [
  'idle', 'walk', 'run', 'kneel', 'beads', 'read', 'sit', 'sitRead',
  'sitBeads', 'bow', 'kneelBow', 'sitBow',
  // Prostration keyframes: palms at crown / mouth / heart, kneel upright, forehead down (palms down), palms up
  'pCrown', 'pMouth', 'pHeart', 'pKneelUp', 'pDown', 'pUp',
  'reach', // reaching to the offering table (incense)
  // sitting cross-legged on a cushion: plain, with beads, reading, bowing
  'cross', 'crossBeads', 'crossRead', 'crossBow',
  // standing with prayer beads / reading a sutra
  'standBeads', 'standRead',
  // reading with the beads in the other hand: seated cross-legged, on a bench, standing
  'crossReadBeads', 'sitReadBeads', 'standReadBeads',
  // prostration, the long form: palms at the forehead, lying flat (arms ahead / palms joined at the head), pushing up
  'pForehead', 'pFlat', 'pFlatHands', 'pRise', 'pPush',
  // holding a prayer flag up high for Garuda to take
  'offerUp',
] as const;
export type Anim = (typeof ANIMS)[number];

/** [x, y, z, yaw, animIndex, flags] */
export type Transform = [number, number, number, number, number, number];

/** Transform flag bits: visible state shown on the avatar. */
export const FLAG_LISTENING = 1; // playing chants → headphones
export const FLAG_INCENSE = 2; // holding a stick of incense
export const FLAG_INCENSE_LIT = 4; // …and it is lit
export const FLAG_CLOUD = 8; // riding a cloud
export const FLAG_LANTERN = 16; // carrying a lantern to bless it…
export const FLAG_GLOW_SHIFT = 5; // …and how brightly it glows: 2 bits (0–3) from here
export const FLAG_WHEEL = 1024; // turning the great prayer wheel: right hand out on its rail
export const FLAG_CIRCLE = 2048; // circling the great stupa on autopilot (its lane is told from where they stand)
export const FLAG_TRAIL_SHIFT = 7; // the trail of light from walking round the stupa: 3 bits (0–4) from here
export const FLAG_WATER = 4096; // carrying a bowl of water from the release pond (供水)
export const FLAG_MEETING = 8192; // in a live session's meeting (Zoom): a curved pane before the face
/** Places before a hall's altar where people bless lanterns (more than this share). */
export const BLESS_SPOTS = 6;
/** After a blessing a person waits this long before starting another (of any lamp): the count is of people's prayers,
 * not of how fast one person can go round the altar. */
export const BLESS_AGAIN_MS = 30_000;

export interface PlayerInfo {
  id: string;
  name: string;
  color: string;
}

// ---- Accounts (optional: guests play with just a name; an account keeps merit, progress, settings, name and robe,
// and a verified one may hang wishes and prayer flags). REST under /api/auth/* and /api/account, session in the
// HttpOnly cookie temple_session. Email + password accounts confirm their address by a mailed link (/?verify=<token>);
// a forgotten password is reset by another (/?reset=<token>). Google accounts count as verified.
/** What an account pays for: only 'free' so far (add paid plans here). */
export type AccountPlan = 'free';
/** GET /api/profile (signed in; 401 otherwise): the start page's Profile. Merit and its breakdown are the account's own
 * (`merit`, and `progress` keys `merit.<source>`). */
export interface ProfileInfo {
  /** Your lanterns still lit, in every world: which wall (`board`: a hall's id, 'qiandeng' the lamp hall, 'garden'),
   * which world (1-based), when lit and until when. */
  lamps: { world: number; board: string; title: string; at: number; until: number }[];
  /** Prayer flags you've hung that hang now, in each world (index 0 = world 1; counted since flags were kept with who
   * hung them), and how many you may still hang this week (`next`: when one frees up, if none). */
  flags: { worlds: number[]; left: number; next: number };
}
export interface AccountPublic {
  id: string;
  /** The account's address: the one signed up with, or the one Google gave (the same: one account per address). */
  email: string | null;
  /** A Google sign-in is linked to it (it may have a password too). */
  google: boolean;
  /** The address is confirmed (by the mailed link, or a password reset); always true for Google accounts. */
  verified: boolean;
  name: string;
  color: string;
  merit: number;
  progress: Record<string, number>;
  settings: Record<string, unknown> | null;
  plan: AccountPlan;
  /** Merit spent on seeds (what's left to spend: `merit` less this), and the seeds held (shared/garden.ts). */
  spent?: number;
  seeds?: Partial<Record<Seed, number>>;
}
/** The `error` of a refused auth / account request. 'expired': a verify / reset link that is unknown, used or too old. */
export type AuthError = 'banned' | 'email' | 'password' | 'name' | 'taken' | 'slow' | 'invalid' | 'off' | 'auth' | 'color' | 'settings' | 'merit' | 'progress' | 'origin' | 'unavailable' | 'expired' | 'server';
/** The languages verification and reset emails are written in (`lang` on signup, resend, forgot). */
export type MailLang = 'zh-Hant' | 'zh-Hans' | 'en' | 'ja' | 'ko' | 'vi' | 'th';
export const PASSWORD_MIN_LEN = 8;
export const PASSWORD_MAX_LEN = 200;
export const EMAIL_MAX_LEN = 254;
/** Largest `settings` (and `progress`) an account keeps, as JSON. */
export const ACCOUNT_SETTINGS_MAX_BYTES = 8 * 1024;

// ---- Prayer wheel physics (shared so server and clients agree) ----
/** Speed (rev/s) added by each push. Mash to go faster. */
export const WHEEL_PUSH = 0.3;
/** Top speed (rev/s). */
export const WHEEL_MAX = 2.8; // (was 3.5: 0.8× that)
/** Coasting time constant (s): speed falls to 37% after this long without pushes. */
export const WHEEL_TAU = 5;
/** Minimum ms between counted pushes from one person (caps auto-clickers). */
export const WHEEL_PUSH_COOLDOWN_MS = 60;

export function wheelSpeedAfter(speed: number, dtSec: number) {
  const s = speed * Math.exp(-dtSec / WHEEL_TAU);
  return s < 0.01 ? 0 : s;
}

// ---- Fruit & offerings ----
/** The fruits (the first six the old orchard's rows, in this order: shared/ids.ts isFruitId; the rest grown from seed only). */
export const FRUITS = ['orange', 'apple', 'peach', 'pear', 'pomegranate', 'persimmon', 'lychee', 'longan', 'mango', 'jujube', 'buddhahand'] as const;
export type Fruit = (typeof FRUITS)[number];
/** Picked fruit grows back after this long. */
export const FRUIT_REGROW_MS = 10 * 60 * 1000;
/** Most fruit one person can carry at once. */
export const INVENTORY_MAX = 5;
/** Most flowers (herbs among them) one person can carry at once. */
export const FLOWERS_CARRY_MAX = 5;
/** A stick of incense burns this long, then is gone. */
export const INCENSE_BURN_MS = 30 * 60 * 1000;
/** What's offered (fruit, flowers, perfume, the chalices' water) stays a day, then is gone (its place frees up). Kept
 * through a restart or a deploy (server: offerings.json). A table full, more is taken all the same, only not drawn. */
export const OFFERING_LAST_MS = 24 * 60 * 60 * 1000;
/** Offered fruit stays on the table this long, then is gone (its place frees up). */
export const FRUIT_LAST_MS = OFFERING_LAST_MS;
export const MAX_INCENSE_PER_HALL = 40;
export const MAX_FRUIT_PER_HALL = 240; // every table's four platters of 60 (20 a tier)
/** Fruit one person may offer at one hall in a temple day (midnight to midnight, the temple's time zone); flowers aren't counted. */
export const FRUIT_PER_DAY_PER_HALL = 5;
/** Fruit a deer eats in a temple day (in each world, from everyone together); then it's full till the next. */
export const DEER_MEALS_PER_DAY = 3;
/** Flowers, bowls of water and sticks of incense one person may offer at one hall in a temple day. */
export const FLOWERS_PER_DAY_PER_HALL = 5;
export const WATER_PER_DAY_PER_HALL = 1;
export const INCENSE_PER_DAY_PER_HALL = 3;
/** Fruit ids look like `fruit-orange-12` (shared/ids.ts isFruitId: the orchard's own). */
export const FRUIT_ID_RE = /^fruit-([a-z]+)-(\d{1,4})$/;

// ---- Flowers (picked in the flower garden, offered in the halls' vases) ----
/** The medicinal herbs (藥草): grown, picked, carried and offered as the flowers are. */
export const HERBS = ['ginseng', 'mint', 'mugwort', 'lingzhi'] as const;
/** What the flower garden grows: flowers, and the herbs after them (all `Flower`s: one bunch carried, one vase offered into). */
export const FLOWERS = ['peony', 'chrysanthemum', 'camellia', 'iris', 'hydrangea', 'azalea', 'cosmos', 'lavender', 'marigold', ...HERBS] as const;
export type Flower = (typeof FLOWERS)[number];
/** A plant whose flowers were picked blooms again after this long. */
export const FLOWER_REGROW_MS = 15 * 60 * 1000;
/** Each hall's table has this many vases (buildings/offeringTable.ts: twelve either side). */
export const VASES = 24;
/** Stems one vase holds: offered flowers fill the vases evenly, a stem in each, then a second… */
export const FLOWERS_PER_VASE = 10; // (it was thirty a vase in eight vases, then ten)
export const MAX_FLOWERS_PER_HALL = VASES * FLOWERS_PER_VASE; // 240, as many as the fruit (MAX_FRUIT_PER_HALL)
/** A plant's id: `<bed>:<plant>` (the flower garden's bed, and the plant's place in it). */
export const FLOWER_ID_RE = /^(\d{1,2}):(\d{1,4})$/;

// ---- Water (供水): a jug drawn at the release pond, poured into the seven chalices on a hall's table ----
/** Jugs of water carried at once (drawn at a water table, one at a time). */
export const WATER_CARRY_MAX = 3;
/** The chalices on each hall's table, behind the incense bowl: the seven waters of an offering, all filled alike. */
export const WATER_CHALICES = 7;
/** A jug poured along them raises each a fifth: five jugs and they're full. */
export const WATER_FIFTHS = 5;
/** A fifth of the water goes (evaporated) every this long: an hour, so full chalices are empty again after five. */
export const WATER_DROP_MS = 60 * 60 * 1000;
/** (The racks of bowls the chalices replaced: fifty a hall. Kept for a page still open from before.) */
export const MAX_WATER_PER_HALL = 50;
/** An offered bowl of water stays this long, then is gone (its place frees up). */
export const WATER_LAST_MS = OFFERING_LAST_MS;
/** An offered flower stays in its vase this long, then is gone (as fruit and water). */
export const FLOWER_LAST_MS = OFFERING_LAST_MS;

// ---- Perfume (香水): an almond and a flower ground in a mortar at the perfume hut, bottled, offered on a hall's table ----
/** Almonds in the hand at once (picked from the almond trees, the orchard's first row). */
export const ALMOND_MAX = 1;
/** Mortars in the perfume hut: one person at each. */
export const PERFUME_MORTARS = 3;
/** Bottles of perfume carried at once. */
export const PERFUME_CARRY_MAX = 3;
/** Each hall's table has two trays for perfume, twenty bottles to a tray. */
export const PERFUME_TRAYS = 2, PERFUME_PER_TRAY = 20;
export const MAX_PERFUME_PER_HALL = PERFUME_TRAYS * PERFUME_PER_TRAY;
/** An offered bottle stays this long, then is gone (its place frees up), as fruit does. */
export const PERFUME_LAST_MS = OFFERING_LAST_MS;
/** Bottles one person may offer at one hall in a temple day. */
export const PERFUME_PER_DAY_PER_HALL = 1;

export interface Offering {
  id: string;
  kind: 'incense' | 'fruit' | 'flower' | 'water' | 'perfume';
  fruit?: Fruit;
  flower?: Flower;
  /**
   * Fruit: which end of the table it was offered from, as the one offering stood facing it (1 their right, -1 their
   * left; none: the middle, or a page from before this). It goes onto that end's plates while they have room.
   */
  side?: -1 | 1;
  /** How long ago it was offered (ms), so clients don't depend on clock sync. */
  ago: number;
  /** Taken, but not on the table (it was full): told only to the one who offered it (their hands, their merit). */
  unseen?: boolean;
  /** Cut short on a busy table (crowdTable): how long it has left on it (ms), as told. Without it: its day less `ago`. */
  left?: number;
}
/** How long an offering stays: incense burns out; fruit, water, flowers and perfume are taken away after a day. */
export const offeringLasts = (kind: Offering['kind']) => (kind === 'incense' ? INCENSE_BURN_MS : kind === 'fruit' ? FRUIT_LAST_MS : kind === 'water' ? WATER_LAST_MS : kind === 'perfume' ? PERFUME_LAST_MS : FLOWER_LAST_MS);
/** Still on the table, `ago` ms after it was offered. */
export const offeringLive = (kind: Offering['kind'], ago: number) => ago < offeringLasts(kind);
/** An offering as a table holds it: when it was offered and, if a busy table cut it short, when it goes (and by how many steps of CROWDED). */
export type HeldOffering = Omit<Offering, 'ago' | 'left' | 'unseen'> & { at: number; until?: number; cut?: number };
/** When it leaves the table: a day (offeringLasts) after it was offered, or sooner if a busy table cut its time short. */
export const offeringUntil = (o: { kind: Offering['kind']; at: number; until?: number }) => o.until ?? o.at + offeringLasts(o.kind);
/** What's still on a table at `now`. */
export const stillOffered = <T extends { kind: Offering['kind']; at: number; until?: number }>(list: readonly T[], now: number) => list.filter((o) => now < offeringUntil(o));
/** The kinds a busy table makes room for (see crowdTable), and how many of each one hall's table holds. */
export const OFFERING_ROOM: Partial<Record<Offering['kind'], number>> = { fruit: MAX_FRUIT_PER_HALL, flower: MAX_FLOWERS_PER_HALL, perfume: MAX_PERFUME_PER_HALL };
/** The steps of crowdTable: past `over` of a table's room, the earliest offerings over that share keep `keep` of the time they had left. */
export const CROWDED: readonly { over: number; keep: number }[] = [{ over: 1 / 2, keep: 1 / 2 }, { over: 3 / 4, keep: 1 / 4 }];
/**
 * A busy table makes room. Once it holds more than half its room of fruit, flowers or perfume, the earliest of that
 * kind, as many as are over the half, have the time they have left halved there and then (twenty hours left: ten; eleven:
 * five and a half). Past three quarters, the earliest as many as are over that share keep a quarter of what they had
 * (one halved already is halved again). A cut stays made: the table thinning out again doesn't give the time back.
 * Called as the table gains (the server's alone: pages are told); returns those cut just now, their `until` new.
 */
export function crowdTable<T extends { kind: Offering['kind']; at: number; until?: number; cut?: number }>(list: readonly T[], now: number): T[] {
  const cut: T[] = [];
  for (const [kind, room] of Object.entries(OFFERING_ROOM) as [Offering['kind'], number][]) {
    const mine = list.filter((o) => o.kind === kind && now < offeringUntil(o));
    const over = CROWDED.map((c) => mine.length - Math.floor(room * c.over)); // (each step's count, fewer as the share grows)
    if (over[0] <= 0) continue;
    mine.sort((a, b) => a.at - b.at); // (the earliest first)
    for (let i = 0; i < over[0]; i++) {
      const o = mine[i], had = o.cut ?? 0;
      let step = 0;
      while (step < CROWDED.length && i < over[step]) step++;
      if (step <= had) continue;
      o.until = now + (offeringUntil(o) - now) * (CROWDED[step - 1].keep / (had ? CROWDED[had - 1].keep : 1));
      o.cut = step;
      cut.push(o);
    }
  }
  return cut;
}

/**
 * Wish lanterns: anyone can hang one; they stay 30 days. Two walls: the garden racks on the plaza
 * (when full, the oldest comes down) and the lantern wall in the first hall (when full, it says so).
 */
/** 'garden' (the old racks), or the id of the hall whose lantern wall it's on ('hall' = baosheng, from before every hall had one). */
export type WishBoard = string;
export const WISH_SLOTS = 90;
/** The hall's lantern wall: two 7×7 grids either side of the back door. */
export const HALL_WISH_SLOTS = 98;
export const WISH_TTL_MS = 182 * 24 * 3600 * 1000; // six months: the wish garden's lanterns and the lamp hall's (千燈殿) lamps
/** A month: every other hall's lamp walls. */
export const HALL_WISH_TTL_MS = 30 * 24 * 3600 * 1000;
/** How long a wish stays, by where it hangs (board: 'garden', a hall id, or 'hall' from older saves = baosheng). */
export const wishTtlMs = (board?: string) => (!board || board === 'garden' || board === 'qiandeng' ? WISH_TTL_MS : HALL_WISH_TTL_MS);
export const WISH_TITLE_MAX = 24;
export const WISH_TEXT_MAX = 140;
export const WISH_COLOURS = 8;
export const WISH_COOLDOWN_MS = 60 * 1000;
export interface Wish {
  id: string;
  /** Which wall it hangs on (absent: the garden — lanterns saved before the hall wall existed). */
  board?: WishBoard;
  /** Which hook on that wall (0 … its slot count − 1). */
  slot: number;
  title: string;
  text: string;
  /** Index into the lantern palette. */
  color: number;
  name: string;
  /** When it was hung (epoch ms). */
  at: number;
  /** How many times people have blessed it (祝福願望). */
  prayers?: number;
  /** Private: hung without a name. Everyone else gets `name` empty (shown as "Anonymous"); it's prayed for all the same. */
  anon?: true;
  /** Hidden: the wish's words are its owner's alone. Everyone else gets `text` empty (they see the title, and can pray for it all the same). */
  hidden?: true;
}

/** slow: your cooldown · busy: many lanterns just went up · limit: you have enough up already · blocked: the word filter · taken: someone just claimed that hook · login: hanging a wish needs an account (sign in, then reconnect) · verify: the account's email isn't confirmed yet. */
export type WishDenyReason = 'slow' | 'empty' | 'full' | 'blocked' | 'limit' | 'busy' | 'taken' | 'login' | 'verify';

export type ClientMsg =
  /** `gz`: this browser can unpack gzip (DecompressionStream), so the welcome's lanterns and offerings come packed (view.ts BIN_WORLD). */
  | { t: 'hello'; v: number; name: string; color: string; gz?: boolean }
  | { t: 'move'; tr: Transform }
  | { t: 'seat'; seat: string | null }
  | { t: 'push'; wheel: string }
  /** The great prayer wheel: join the queue at a stair (0–3 = N E S W), or (queued) leave or (riding) get off at once. */
  | { t: 'gw'; wheel: string; op: 'join'; stair: number }
  | { t: 'gw'; wheel: string; op: 'leave' }
  /** A rider's press of E: all riders' presses are pooled to turn the wheel. */
  | { t: 'gw'; wheel: string; op: 'press' }
  | { t: 'pick'; fruit: string }
  /** Pick a plant's flowers in the flower garden (`flower`: what it is; the server doesn't know the beds). */
  | { t: 'pickFlower'; plant: string; flower: Flower }
  /** Fill a bowl with water at the release pond (one bowl carried at a time), or pour it out. */
  | { t: 'drawWater' }
  | { t: 'pourWater' }
  /** Strike a hall instrument (bell, drum, singing bowl, wooden fish). */
  | { t: 'strike'; inst: string }
  /** `side`: the hall's left (0) or right (1) wall. */
  | { t: 'wish'; title: string; text: string; color: number; board?: WishBoard; side?: number; slot?: number; anon?: boolean; hidden?: boolean; /** The name on it (the lamp's form: yours to write, your own by default); absent or empty: the account's. */ name?: string }
  /** Change the title, wish text, or light colour of a lantern you hung. */
  | { t: 'wishEdit'; id: string; title: string; text: string; color: number; anon?: boolean; hidden?: boolean; name?: string }
  /** Take down a lantern you hung, for good (its hook is free again). */
  | { t: 'wishDelete'; id: string }
  /** Take a lantern down to bless it (and, done, hang it back: the blessing counts). */
  | { t: 'bless'; id: string; done?: boolean }
  /** Flag a lantern as unkind; enough different people and it comes down. */
  | { t: 'report'; id: string }
  /** Give a prayer flag (of one of the five colours) to Garuda, to hang on the ring of lines round the temples. */
  | { t: 'flagHang'; color: number; station?: number } // (station: which flag hut, FLAG_STATIONS; none = the first)
  | { t: 'flagDone'; station: number } // (your Garuda has hung it: the hut is free for the next)
  /** Give one fruit from your basket to a deer (they eat any kind). */
  | { t: 'feed'; deer: string; fruit: Fruit }
  | { t: 'offer'; hall: string; kind: 'incense' }
  /** Offer everything in the basket at once. */
  | { t: 'offer'; hall: string; kind: 'fruit'; fruits: Fruit[]; side?: -1 | 1 }
  /** Flowers into the vases: one a vase, as many as there are free. */
  | { t: 'offer'; hall: string; kind: 'flower'; flowers: Flower[] }
  /** The bowl of water you carry, onto the hall's water rack. */
  | { t: 'offer'; hall: string; kind: 'water' }
  /** A bottle of the perfume you carry, onto a hall's trays (`flower`: which bottle, by the flower it was made with; none: the first). */
  | { t: 'offer'; hall: string; kind: 'perfume'; flower?: Flower }
  /** Put down for good one thing you carry (the inventory's "discard"): a fruit, a flower, the almond, a bottle of perfume (`kind`: its flower), or a seed you hold. */
  | { t: 'discard'; what: 'fruit' | 'flower' | 'almond' | 'perfume' | 'seed'; kind?: string }
  /** An almond off one of the almond trees (ALMOND_MAX in the hand). */
  | { t: 'pickAlmond' }
  /** Step up to a mortar in the perfume hut (`on`), or leave it: one person at each. */
  | { t: 'mortar'; n: number; on: boolean }
  /**
   * Making perfume, at a mortar: 'almond' puts your almond in (it's taken from you then), 'flower' a flower you carry
   * (taken then; after the almond), 'bottle' takes the finished perfume (after both), 'reset' starts over: what was
   * put in is lost.
   */
  | { t: 'perfume'; step: 'almond' | 'flower' | 'bottle' | 'reset'; flower?: Flower }
  /** Buy `n` seeds of a kind at the seed hut (shared/garden.ts). `merit`: all you've earned so far, as your saves say it (so what you just earned counts). */
  | { t: 'seedBuy'; seed: Seed; n: number; merit: number }
  /** Plant a seed you hold in an empty plot (`f<n>` the flower garden's, `t<n>` the tree garden's). */
  /** `tzo`: the planter's own clock, minutes ahead of UTC: the day's plantings are counted by their day, not the temple's. */
  | { t: 'plant'; plot: string; seed: Seed; tzo?: number }
  /** Pick what a plot has grown: its flower (the plot is empty again), or a fruit off its tree. */
  | { t: 'harvest'; plot: string }
  /** You've been told of (and credited) this many of your flowers plucked and fruit picked: they're off the list kept for you. */
  | { t: 'gardenAck'; flowers: number; fruit: number };

/** A text frame holds one of these, or a list of them (all of one tick's, in order). */
export type ServerMsg =
  | {
      t: 'welcome';
      id: string;
      /** Prayer flags you may still hang today (FLAGS_PER_DAY in any 24 hours), and when the next frees up if none. */
      flagsLeft: number;
      flagsNext: number;
      /** Flag huts someone is giving a flag at now (one Garuda a hut at a time). */
      flagStations?: number[];
      /** The temple's time zone (sky and the midnight reset follow it). */
      tz: string;
      /** How many are in the temple (after this, the 2-second BIN_CROWD frames say). */
      present: number;
      seats: Record<string, string>;
      /** wheelId -> current speed (rev/s), only wheels still turning */
      wheels: Record<string, number>;
      /** The great prayer wheel: its angle, who is in its openings and in its queues. */
      gw?: Record<string, GreatWheelState>;
      /** fruitId -> ms since it was picked (still regrowing) */
      picked: Record<string, number>;
      /** Flower plant id -> ms since its flowers were picked (still regrowing). */
      flowers?: Record<string, number>;
      /** hallId -> today's offerings */
      /** (These two come packed in a BIN_WORLD frame just before, for a client that said `gz`: it puts them back here.) */
      offerings: Record<string, Offering[]>;
      /** hallId -> its chalices' water: how full (fifths), and how long till the next fifth goes (ms). Halls with none aren't listed. */
      water?: Record<string, [level: number, next: number]>;
      /** The perfume hut's mortars: who is at each (null: free). */
      mortars?: (string | null)[];
      /** What is planted in the two gardens (shared/garden.ts). */
      garden?: GardenPlot[];
      /** Signed in: the seeds you hold and the merit you've spent on seeds. */
      purse?: Purse;
      /** What your account carries as you come in (kept from your last visit, on any device): none listed, empty hands. */
      carried?: { fruit: Partial<Record<Fruit, number>>; flowers: Partial<Record<Flower, number>>; water: number; almond: number; perfumes: Flower[] };
      wishes: Wish[];
      /** Wish ids this connection owns (its account's; a guest's: same address hash as when they were hung) — for Edit, not the display name. */
      myWishes: string[];
      /** What each deer here has eaten today (none listed: nothing yet), by its id. */
      deerFed?: Record<string, number>;
      /** Halls where you've offered incense today, and how many sticks you may still offer there (INCENSE_PER_DAY_PER_HALL; not listed: all of them). */
      incenseLeft?: Record<string, number>;
      /** The words of this connection's own hidden wishes (Wish.hidden: everyone's copy has them empty), by id. */
      myWishTexts?: Record<string, string>;
      /** The account this socket was opened with (its cookie, read when it connected), or null for a guest. */
      account: { id: string; name: string } | null;
      /** Lanterns off their walls being blessed: wish id → who has it, and at which spot. */
      blessings: Record<string, { by: string; spot: number }>;
      /** The prayer flags hung on the ring round the temples: [line, slot, colour]. */
      flags?: [number, number, number][];
      /** An update announced and still to come. */
      notice?: { kind: 'update'; in: number };
      /** The halls whose live session (shared/rooms.ts) is open now (from 20 minutes before it), each with whether its
       * meeting is on yet (hall id → true: on, Join can be pressed; false: not yet, Join shown greyed). */
      rooms?: Record<string, boolean>;
      /** The build the server runs (its commit): a client from another reloads itself. */
      build?: string;
      /** Which of the WORLDS this is (1-based: chosen by the socket's `?w=`; each its own lanterns, offerings, gardens, flags). */
      world?: number;
      /** Walls (board ids) where this person's lantern hangs in another world, and which (a person's place on a wall is
       * counted across every world): the wall's menu says so before they write one. */
      wishesElsewhere?: Record<string, number>;
    }
  /** A prayer flag given to Garuda: where it will hang (`by` gave it). */
  | { t: 'flag'; line: number; slot: number; color: number; by: string }
  /** A flag taken down (a month after it was hung): its place is free again. */
  | { t: 'flagGone'; line: number; slot: number }
  /** Your flag wasn't hung: 'login' (accounts only), 'verify' (the account's email isn't confirmed yet), 'day' (FLAGS_PER_DAY already in the last 24 hours; `next`: when one frees up), 'slow' (one at a time), 'full' (no room). */
  | { t: 'flagDenied'; reason: 'login' | 'verify' | 'day' | 'slow' | 'full' | 'station'; next?: number }
  /** A flag hut is taken (someone's Garuda is on his way from it) or free again. */
  | { t: 'flagStation'; station: number; busy: boolean }
  /** How many prayer flags you may still hang today (after each of yours), and when the next frees up if none. */
  | { t: 'flagsLeft'; left: number; next: number }
  /** An announcement for everyone: the temple is about to be updated (in `in` ms; everyone reconnects by themselves). */
  | { t: 'notice'; kind: 'update'; in: number }
  /** A hall's live session (shared/rooms.ts) opened or shut, or its meeting came on (`live`: Join can be pressed) or went
   * off (`id`: the hall): everyone's told, in every world. */
  | { t: 'room'; id: string; open: boolean; live?: boolean }
  /** Someone came into view (near enough: see view.ts); `n` is the number their moves carry in BIN_SNAP frames. */
  | { t: 'join'; player: PlayerInfo & { tr: Transform; n: number } }
  /** …went out of view, or left the temple. */
  | { t: 'leave'; id: string }
  | { t: 'seat'; seat: string; by: string | null }
  | { t: 'seatDenied'; seat: string }
  /** A push landed; `speed` is the wheel's authoritative speed right after it. */
  | { t: 'push'; wheel: string; by: string; speed: number }
  /** The great prayer wheel's state: sent on every change, and about twice a second while it turns. */
  | ({ t: 'gw'; wheel: string } & GreatWheelState)
  /** To one person: walk into opening `opening`; step out at `stair`; or the request was refused. */
  | { t: 'gwDo'; wheel: string; ev: 'board'; opening: number; stair: number }
  | { t: 'gwDo'; wheel: string; ev: 'exit' }
  | { t: 'gwDo'; wheel: string; ev: 'denied' }
  | { t: 'picked'; fruit: string; by: string }
  | { t: 'strike'; inst: string; by: string }
  /** `mine`: to the one who hung it (a private one carries no name to know it by). */
  | { t: 'wishAdded'; wish: Wish; mine?: true }
  | { t: 'wishRemoved'; id: string }
  /** Title, wish or light colour changed on an existing lantern. */
  | { t: 'wishUpdated'; wish: Wish }
  /** A lantern taken down to be blessed (by) or hung back (by null, with its new count). */
  | { t: 'blessing'; id: string; by: string | null; spot: number; prayers?: number }
  /** You blessed a lantern a moment ago (from here or another device): another in `wait` ms (BLESS_AGAIN_MS after the last). */
  | { t: 'blessDenied'; id: string; wait: number }
  /** `world`: with 'limit', when the lantern that uses up the person's place on this wall hangs in another world (a
   * person's are counted across them all). */
  | { t: 'wishDenied'; reason: WishDenyReason; world?: number }
  /** `meals`: what that deer has eaten today, this one counted (DEER_MEALS_PER_DAY: it's full). */
  | { t: 'fed'; deer: string; by: string; fruit: Fruit; meals?: number }
  /** To you only: that deer has eaten all it will today (your fruit is still yours). */
  | { t: 'deerFull'; deer: string }
  | { t: 'pickDenied'; fruit: string; reason: 'gone' | 'full' }
  /** A plant's flowers were picked (`by` has `flower` now). */
  | { t: 'flowerPicked'; plant: string; flower: Flower; by: string }
  | { t: 'flowerDenied'; plant: string; reason: 'gone' | 'full' }
  /** To you only: the bowls of water you're carrying now (0 or 1); or none drawn, as you carry one already. */
  | { t: 'water'; n: number }
  | { t: 'waterDenied'; reason: 'carrying' }
  /** A hall's chalices: how full (fifths, 0–WATER_FIFTHS), and how long till the next fifth goes (ms; 0 when empty). */
  | { t: 'waterLevel'; hall: string; level: number; next: number }
  | { t: 'offered'; hall: string; offering: Offering; by: string }
  /** A busy table cut these offerings' time short (crowdTable): how long each has left on it now (ms). */
  | { t: 'offeringsCut'; hall: string; cuts: { id: string; left: number }[] }
  /** 'daily': today's FRUIT_ / FLOWERS_ / WATER_ / INCENSE_PER_DAY_PER_HALL already offered at this hall; 'noFlower' / 'noWater': none carried. */
  | { t: 'offerDenied'; reason: 'noFruit' | 'noFlower' | 'noWater' | 'noPerfume' | 'full' | 'daily' }
  /** Almonds in your hand now (0 or 1). */
  | { t: 'almond'; n: number }
  /** Bottles of perfume you carry now, and the flower each was made with (its colour and its name). */
  | { t: 'perfume'; n: number; kinds?: Flower[] }
  /** A mortar in the perfume hut: who is at it (null: free). */
  | { t: 'mortar'; n: number; by: string | null }
  /**
   * Where your perfume stands: 0 nothing in the mortar, 1 the almond in, 2 the flower in too (`flower`: which, as it
   * goes in, and again as you step back up to a mortar: what you were making waits for you while you're away).
   */
  | { t: 'perfumeStage'; stage: 0 | 1 | 2; flower?: Flower }
  /** A plot changed: planted, a fruit picked off its tree, or (null) empty again: plucked, withered, the tree died. */
  | { t: 'plot'; p: string; plot: GardenPlot | null }
  /** Someone picked a plot's flower or a fruit off its tree (`by` has it now). */
  | { t: 'harvested'; p: string; seed: Seed; by: string }
  /** To you only: the seeds you hold and the merit you've spent, after buying or planting. */
  | { t: 'purse'; purse: Purse }
  /**
   * login: the gardens' seeds need an account · merit: not enough · held: you hold as many of its kind (flower or tree seeds) as may be held · noSeed: you
   * hold none of it · taken: the plot isn't empty · limit: you have as many growing as one person may · unripe: not grown
   * yet · gone: nothing there (or today's fruit is all picked) · full: your hands are full · busy: try again in a moment ·
   * hour: PICKS_PER_HOUR fruit (or flowers) picked in the last hour already (`wait`: ms till you may pick another).
   */
  | { t: 'gardenDenied'; reason: 'login' | 'merit' | 'held' | 'noSeed' | 'taken' | 'limit' | 'unripe' | 'gone' | 'full' | 'busy' | 'hour'; wait?: number }
  /**
   * To you only: others picked what you planted: your flowers this many times (FLOWER_PLUCK_MERIT a picking) and this many
   * fruit (FRUIT_PICK_MERIT each). `live`: just now (one more); otherwise all that's waiting for you (said as you come in). Answer with gardenAck.
   */
  | { t: 'gardenNews'; flowers: number; fruit: number; live?: true }
  /** To you only: that needs an account (picking, planting, carrying anything, water, perfume): sign in on the start screen. */
  | { t: 'needAccount' }
  /** To you only: you've thrown away `n` crops today (CROPS_WARN_PER_DAY or more): at CROPS_BAN_PER_DAY the account is banned. */
  | { t: 'cropWarning'; n: number }
  /** To you only: your account has just been banned (too many crops destroyed): you carry on as a guest. */
  | { t: 'banned' }
  /** To you only: part of your fruit was offered (`offered`), the rest (`kept`) stays with you: the hall's daily limit. */
  | { t: 'offerPartial'; hall: string; offered: number; kept: number }
  /** Midnight in the temple's time zone: today's offerings are cleared. */
  | { t: 'newDay' }
  | { t: 'full' };

export type WelcomeMsg = Extract<ServerMsg, { t: 'welcome' }>;

/** Seat / wheel / object ids. */
export const ID_RE = /^[a-z0-9-]{1,48}$/;
export const COLOR_RE = /^#[0-9a-f]{6}$/i;

export const isFruit = (v: unknown): v is Fruit => typeof v === 'string' && (FRUITS as readonly string[]).includes(v);
export const isFlower = (v: unknown): v is Flower => typeof v === 'string' && (FLOWERS as readonly string[]).includes(v);

/** Free text (wish titles and wishes): no control chars or angle brackets, trimmed, length-capped. */
/** Zero-width and text-direction characters (used to fake names or hide words). */
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

export function sanitizeText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return [...raw.replace(INVISIBLE, '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/[ \t]+/g, ' ').trim()].slice(0, max).join('');
}

export function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Pilgrim';
  // Strip control chars and angle brackets; collapse whitespace.
  const clean = raw.replace(INVISIBLE, '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LEN);
  return clean && !isBlockedName(clean) ? clean : 'Pilgrim';
}

export function isTransform(v: unknown): v is Transform {
  return (
    Array.isArray(v) &&
    v.length === 6 &&
    v.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    Math.abs(v[0]) < 2000 &&
    Math.abs(v[1]) < 2000 &&
    Math.abs(v[2]) < 2000 &&
    Number.isInteger(v[4]) &&
    v[4] >= 0 &&
    v[4] < ANIMS.length &&
    Number.isInteger(v[5]) &&
    v[5] >= 0 &&
    v[5] < 16384
  );
}
