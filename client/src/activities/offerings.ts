import { PERFUME_ON_TABLE } from '../buildings/offeringTable';
import { WATER_CARRY_MAX } from '../../../shared/protocol';
import * as THREE from 'three';
import {
  FLOWER_REGROW_MS, FRUIT_REGROW_MS, INCENSE_BURN_MS, INCENSE_PER_DAY_PER_HALL, INVENTORY_MAX, MAX_FLOWERS_PER_HALL, WATER_CHALICES, WATER_DROP_MS, WATER_FIFTHS, OFFERING_ROOM, offeringLasts, offeringLive,
  type Anim, type Flower, type Fruit, type Offering,
} from '../../../shared/protocol';
import { isTreeSeed } from '../../../shared/garden';
import { cap } from '../config/devCaps';
import { FRUIT_TYPES, fruitShape } from '../config/theme';
import { buddhaHandGeometry } from '../world/buddhaHand';
import type { OfferingTable, WorldContext } from '../core/context';
import { glowTexture } from '../core/textures';
import { getLocale, t, type I18nKey } from '../i18n';
import type { NetClient } from '../net/netClient';
import type { LocalPlayer } from '../player/localPlayer';
import type { Hud } from '../ui/hud';
import { flowerColour, vaseBouquets, type FlowerPlant } from '../world/flowerBeds';
import type { FruitSpot, Orchard } from '../world/vegetation';
import { pour as pourSound } from '../audio/sfx';
import { PERFUME_TINTS, perfumeBottleKit } from './perfumeKit';
import { waterChaliceKit, waterJugKit } from './waterTable';

const WHITE = new THREE.Color(1, 1, 1);
/** 0 = empty-handed, 1 = holding unlit incense, 2 = holding lit incense. */
export type IncenseState = 0 | 1 | 2;

const fruitName = (f: Fruit) => t(FRUIT_TYPES[f].nameKey as I18nKey);
/** A flower's name (`inSentence`: lower case in English, "Pick this peony"). */
export const flowerName = (f: Flower, inSentence = false) => {
  const n = t(`flower.${f}` as I18nKey);
  return inSentence && getLocale() === 'en' ? n.toLowerCase() : n;
};

// Fruit piled in an offering bowl: [ring radius, height, count] per layer (24 per bowl).
const PILE = ([[0.21, 0, 10], [0.14, 0.09, 7], [0.075, 0.18, 4], [0.03, 0.26, 2], [0, 0.33, 1]] as const).flatMap(([r, y, n]) =>
  Array.from({ length: n }, (_, i) => (r === 0 && n === 1 ? [0, y, 0] : [Math.cos((i / n) * Math.PI * 2 + y * 9) * r, y, Math.sin((i / n) * Math.PI * 2 + y * 9) * r])),
);
/** How near a plant in flower you must be to pick it (m), and the grid its plants are sorted into for finding the nearest. */
const PICK_REACH = 1.6, CELL = 2;
/**
 * Pouring a jug along the chalices (seconds): the jug leaves your hands for the first, then for each one it moves over,
 * tips, pours and rights itself, and after the last it lifts away and is gone.
 */
const POUR = { rise: 0.7, move: 0.3, tip: 0.2, flow: 0.45, right: 0.2, away: 0.6, tilt: 0.96 /* rad */, over: 0.4 /* m above a chalice's foot (its lip is 26 cm up) */ };
const POUR_EACH = POUR.move + POUR.tip + POUR.flow + POUR.right;
/** How far before a hall's table (and past its ends) its three offer buttons are up. */
const OFFER_NEAR = 2.1, OFFER_END = 0.4;

interface Stick { mesh: THREE.Mesh; tip: THREE.Sprite; at: number; emit: number }

/**
 * Offering incense is one action: take a stick, light it at the candle, bow with it, plant it.
 * `incense` is what the hand holds during that step (others see it via the transform flags).
 */
const RITUAL: { anim: Anim; seconds: number; incense: IncenseState }[] = [
  { anim: 'reach', seconds: 0.9, incense: 0 }, // reach for a stick
  { anim: 'reach', seconds: 0.9, incense: 1 }, // hold it to the candle
  { anim: 'bow', seconds: 1.7, incense: 2 }, // bow with the lit incense
  { anim: 'reach', seconds: 0.9, incense: 2 }, // plant it in the ash
  { anim: 'idle', seconds: 0.35, incense: 0 },
];
/** A table's offerings as drawn: incense sticks; fruit, flowers and water each in a numbered place (its pile, vase or rack spot). */
interface TableVisual {
  table: OfferingTable;
  sticks: Map<string, Stick>;
  order: string[];
  /** Fruit: one instanced mesh for the table (instance = its place, a plate filled at a time: see fruitSpots). */
  fruits: Map<string, { at: number; spot: number; hand?: boolean }>;
  fruitSpots: [number, number][] | null;
  /** Each of those places' end of the table (1: the right as you face it, -1: the left, 0: the middle). */
  fruitSides: number[];
  fruitMesh: THREE.InstancedMesh | null;
  /** 佛手 in those same places: their own shape (world/buddhaHand.ts), so their own mesh; a place is drawn in one or the other. */
  handMesh: THREE.InstancedMesh | null;
  /** Flowers: one a vase (left to right), drawn as bunches (two meshes for the table, rebuilt as they change). */
  flowers: Map<string, { flower: Flower; vase: number }>;
  bouquets: THREE.InstancedMesh[];
  /**
   * Water: the seven chalices' level (fifths; the server's), when the next fifth evaporates, and what each chalice is
   * drawn at (they ease to the level; while a jug is poured along them, one after another). The water itself is one
   * instanced mesh (a disc a chalice).
   */
  water: { level: number; dropAt: number; shown: number[]; settled: boolean };
  waterMesh: THREE.InstancedMesh | null;
  /** Perfume: bottles on the two trays (instance = its place), their glass and their gilt tops two instanced meshes. */
  perfume: Map<string, { at: number; spot: number }>;
  perfumeMeshes: [THREE.InstancedMesh, THREE.InstancedMesh] | null;
  /**
   * Every fruit, flower and perfume the server told of here, drawn or not (a short table draws what fits), and when
   * each goes: a day after it was offered, or sooner when the server says a busy table cut it short (offeringsCut).
   */
  told: Map<string, number>;
}

/**
 * Fruit picking (orchard), flower picking (flower garden) and offerings (incense, fruit, flowers, water) at every
 * hall's table. Server-authoritative: everyone sees the same picked fruit and flowers, burning incense, fruit, bunches
 * in the vases and water in the chalices. Incense burns out after INCENSE_BURN_MS; fruit, flowers and perfume go after a
 * day, the earliest sooner when a table is past half full (crowdTable, the server's).
 *
 * Standing before a hall's table, three buttons are up: offer fruit, offer flowers, offer water (the HUD's: see
 * `offers` and `offer`). Incense is its own, at the bowl. Water is a jug drawn at the release pond (waterTable.ts),
 * poured along the table's seven chalices: each a fifth fuller, and a fifth evaporates every five minutes.
 */
export class Offerings {
  inventory: Fruit[] = [];
  /** Flowers carried (a bunch of their own, beside the fruit). */
  flowers: Flower[] = [];
  /** What was last offered here (fruit, flowers, water or incense), so a 'daily' or partial answer names it. */
  private lastKind: 'fruit' | 'flower' | 'water' | 'incense' | 'perfume' = 'fruit';
  /** Jugs of water carried (0 or 1): drawn at the release pond (waterTable.ts), poured into a hall's chalices. */
  water = 0;
  /** An almond in the hand (0 or 1: off the almond trees, for the perfume hut), and bottles of perfume carried (made there: perfume.ts). */
  almond = 0;
  perfume = 0;
  /** …and the flower each bottle was made with (its colour, its name). */
  perfumes: Flower[] = [];
  /** The hall table you stand before (its three offer buttons are up), if any. */
  private before: TableVisual | null = null;
  /** Offering water: asked of the server ('ask'), then, taken, the jug poured along the chalices ('pour': `t` seconds in, raising them `from` → `to`). */
  private pouring: { vis: TableVisual; phase: 'ask' | 'pour'; t: number; from: number; to: number; stand: { x: number; z: number }; yaw: number; sounded: number } | null = null;
  /** The jug being poured (yours has left your hands), and the thread of water from its spout. */
  private jug: { g: THREE.Group; stream: THREE.Mesh } | null = null;
  private waterAcc = 0;
  incense: IncenseState = 0;
  private picked = new Map<string, number>(); // fruit id -> Date.now() when picked
  private spots = new Map<string, FruitSpot>();
  private tables = new Map<string, TableVisual>();
  private regrowAcc = 0;
  private expireAcc = 0;
  /** Halls where you have offered incense today: how many sticks are left there (not listed: all of them). */
  private incenseLeft = new Map<string, number>();
  /** Where the last stick was planted (a refusal names no hall). */
  private incenseHall = '';
  private ritual: { table: OfferingTable; step: number; t: number; stand: { x: number; z: number }; yaw: number; aside?: { t: number; to: { x: number; z: number } } } | null = null;
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  // flower picking: the garden's plants in flower, by id and by grid cell; which are picked (and when), and asked for
  private plants = new Map<string, FlowerPlant>();
  private cells = new Map<number, FlowerPlant[]>();
  private plantBounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  private flowerPicked = new Map<string, number>();
  private flowerAsked = new Set<string>();
  /** The nearest plant in flower within reach (checked each frame, while in the garden). */
  private nearPlant: FlowerPlant | null = null;
  /** What was last offered (to word a 'full'). */
  private lastOffer: Offering['kind'] = 'fruit';

  /** Take one fruit of a kind out of the basket (e.g. fed to a deer). */
  removeFruit(f: Fruit) {
    const i = this.inventory.indexOf(f);
    if (i < 0) return;
    this.inventory.splice(i, 1);
    this.hud.setInventory(this.inventory);
  }
  /** One flower of a kind out of the bunch you carry (it went into the perfume hut's mortar). */
  takeFlower(f: Flower) {
    const i = this.flowers.indexOf(f);
    if (i < 0) return;
    this.flowers.splice(i, 1);
    this.hud.setFlowers(this.flowers);
  }
  private m = new THREE.Matrix4();
  private stickGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.3, 5).translate(0, 0.15, 0);
  private stickMat = new THREE.MeshStandardMaterial({ color: 0x9c4a2a, roughness: 0.9 });
  private fruitGeo = new THREE.SphereGeometry(0.065, 12, 9);
  private handGeo: THREE.BufferGeometry | null = null;
  private fruitSize = new THREE.Vector3();
  private fruitMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }); // (each fruit its colour: the instance's)
  private fruitColours = new Map<Fruit, THREE.Color>();
  // Incense smoke
  private smoke: THREE.Points;
  private sPos: Float32Array;
  private sCol: Float32Array;
  private sVel: Float32Array;
  private sLife: Float32Array;
  private sNext = 0;
  /** Smoke may be alive: run the loop and upload (cleared when the last wisp is gone). */
  private sActive = false;
  private nearAcc = 1;
  private nearTables = false;

  /** You made an offering: incense, `n` fruit or flowers at once (they arrive one each: gathered into one), or a bowl of water. */
  onOffered: (kind: Offering['kind'], n: number) => void = () => {};
  /** `quiet`: its toast said already (a part of the basket offered: the daily limit's note says how many). */
  private m4c = new THREE.Color();
  private bottleSize = new THREE.Vector3();
  private batches: Record<'fruit' | 'flower', { n: number; last: string; timer: ReturnType<typeof setTimeout> | null; quiet?: boolean }> = {
    fruit: { n: 0, last: '', timer: null },
    flower: { n: 0, last: '', timer: null },
  };

  constructor(private ctx: WorldContext, private net: NetClient, private hud: Hud, private orchard: Orchard, private player: LocalPlayer, flowerPlants: FlowerPlant[] = []) {
    for (const tree of orchard.trees) for (const s of tree.spots) this.spots.set(s.id, s);

    orchard.trees.forEach((tree, i) =>
      ctx.interactions.add({
        id: `tree-${i}`, x: tree.x, z: tree.z, radius: 1.9,
        prompt: () => {
          if (!tree.spots.some((s) => !this.picked.has(s.id))) return { text: t('prompt.noRipe'), busy: true };
          if (this.inventory.length >= cap(INVENTORY_MAX)) return { text: t('prompt.handsFull'), busy: true };
          return { text: t('prompt.pick', { fruit: fruitName(tree.type) }) };
        },
        onInteract: () => {
          const spot = tree.spots.filter((s) => !this.picked.has(s.id)).sort((a, b) => a.position.y - b.position.y)[0];
          if (spot) net.pickFruit(spot.id);
        },
      }),
    );

    // The flower garden: one interaction that stands wherever the nearest plant in flower is (see update).
    const b = this.plantBounds;
    for (const p of flowerPlants) {
      if (p.kind === 'lotusLily') continue; // (not grown in the garden: never picked)
      this.plants.set(p.id, p);
      const key = this.cell(p.x, p.z);
      (this.cells.get(key) ?? this.cells.set(key, []).get(key)!).push(p);
      b.minX = Math.min(b.minX, p.x), b.maxX = Math.max(b.maxX, p.x), b.minZ = Math.min(b.minZ, p.z), b.maxZ = Math.max(b.maxZ, p.z);
    }
    const self = this;
    if (this.plants.size) ctx.interactions.add({
      id: 'flower-pick',
      get x() { return self.nearPlant?.x ?? 1e9; },
      get z() { return self.nearPlant?.z ?? 1e9; },
      radius: PICK_REACH,
      prompt: () => {
        const p = this.nearPlant;
        if (!p) return null;
        if (this.flowers.length >= cap(INVENTORY_MAX)) return { text: t('prompt.handsFull'), busy: true };
        return { text: t('prompt.pickFlower', { flower: flowerName(p.kind as Flower, true) }) };
      },
      onInteract: () => {
        const p = this.nearPlant;
        if (!p || this.flowers.length >= cap(INVENTORY_MAX)) return;
        this.flowerAsked.add(p.id); // (not offered again while the server answers)
        this.nearPlant = null;
        net.pickFlower(p.id, p.kind as Flower);
      },
    });

    for (const table of ctx.offeringTables) this.addTable(table);

    // Smoke particles (vertex alpha for a soft fade).
    const N = 500;
    this.sPos = new Float32Array(N * 3).fill(-9999);
    this.sCol = new Float32Array(N * 4);
    this.sVel = new Float32Array(N * 3);
    this.sLife = new Float32Array(N);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.sPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.sCol, 4));
    this.smoke = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.09, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false }));
    this.smoke.frustumCulled = false;
    this.smoke.visible = false; // (shown only while there is smoke)
    ctx.scene.add(this.smoke);

    net.on('welcome', (msg) => {
      // A fresh connection has what the server says it carries: nothing, or what the account carries (kept from its
      // last visit, on any device: leaving, a reload, a deploy don't empty the hands).
      const had = msg.carried, spread = <K extends string>(counts: Partial<Record<K, number>> = {}) => (Object.entries(counts) as [K, number][]).flatMap(([k, n]) => Array.from({ length: n ?? 0 }, () => k));
      this.inventory = spread(had?.fruit);
      this.incenseLeft = new Map(Object.entries(msg.incenseLeft ?? {}));
      this.flowers = spread(had?.flowers);
      this.water = had?.water ?? 0;
      this.almond = had?.almond ?? 0;
      this.perfumes = had?.perfumes ?? [];
      this.perfume = this.perfumes.length;
      this.hud.setInventory(this.inventory);
      this.hud.setFlowers(this.flowers);
      this.hud.setWater(this.water);
      this.hud.setPerfume(this.almond, this.perfumes);
      for (const id of [...this.picked.keys()]) this.regrow(id);
      for (const id of [...this.flowerPicked.keys()]) this.bloom(id);
      this.flowerAsked.clear();
      const now = Date.now();
      for (const [id, ago] of Object.entries(msg.picked)) this.hide(id, now - ago);
      for (const [id, ago] of Object.entries(msg.flowers ?? {})) this.unbloom(id, now - ago);
      this.clearOfferings();
      for (const [hall, list] of Object.entries(msg.offerings)) for (const o of list) this.addOffering(hall, o);
      for (const vis of this.tables.values()) this.setLevel(vis, ...(msg.water?.[vis.table.hallId] ?? [0, 0]), true);
      this.endPour(); // (a connection made again in the middle of one: your jug is gone with the old one)
    });
    net.on('almond', (n) => {
      if (n > this.almond) this.hud.toast(t('pick.gotAlmond'), undefined, false, 'pick'); // ('pick': one message with what its planter receives, garden.ts)
      else if (n === this.almond && n > 0) this.hud.toast(t('pick.oneAlmond'));
      this.almond = n;
      this.hud.setPerfume(this.almond, this.perfumes);
    });
    net.on('perfume', (n, kinds) => {
      this.perfume = n;
      this.perfumes = kinds;
      this.hud.setPerfume(this.almond, this.perfumes);
    });
    net.on('waterLevel', (hall, level, next) => {
      const vis = this.tables.get(hall);
      if (vis) this.setLevel(vis, level, next);
    });
    net.on('picked', (id, by) => {
      this.hide(id, Date.now());
      const spot = this.spots.get(id);
      if (by === net.id && spot) {
        this.inventory.push(spot.type);
        this.hud.setInventory(this.inventory);
        this.hud.toast(t('pick.got', { fruit: fruitName(spot.type) }));
      }
    });
    // the planted gardens (activities/garden.ts): a flower or a fruit you picked there is yours to carry
    net.on('harvested', (_p, seed, by) => {
      if (by !== net.id) return;
      if (seed === 'almond') return; // (the almond in your hand is told by itself)
      if (isTreeSeed(seed)) {
        this.inventory.push(seed);
        this.hud.setInventory(this.inventory);
        this.hud.toast(t('pick.got', { fruit: fruitName(seed) }), undefined, false, 'pick');
      } else {
        this.flowers.push(seed);
        this.hud.setFlowers(this.flowers);
        this.hud.toast(t('pick.gotFlower', { flower: flowerName(seed) }), undefined, false, 'pick');
      }
    });
    net.on('pickDenied', (_id, reason) => this.hud.toast(t(reason === 'full' ? 'prompt.handsFull' : 'prompt.noRipe')));
    net.on('flowerPicked', (id, flower, by) => {
      this.unbloom(id, Date.now());
      if (by !== net.id) return;
      this.flowerAsked.delete(id);
      this.flowers.push(flower);
      this.hud.setFlowers(this.flowers);
      this.hud.toast(t('pick.gotFlower', { flower: flowerName(flower) }));
    });
    net.on('flowerDenied', (id, reason) => {
      this.flowerAsked.delete(id);
      this.hud.toast(t(reason === 'full' ? 'prompt.handsFull' : 'pick.flowerGone'));
    });
    net.on('water', (n) => {
      this.water = n;
      this.hud.setWater(n);
    });
    net.on('waterDenied', () => {
      this.water = WATER_CARRY_MAX; // (the server says you carry all you may already)
      this.hud.setWater(this.water);
      this.hud.toast(t('prompt.carryingWater'));
    });
    net.on('offeringsCut', (hall, cuts) => { // (a busy table: these go sooner; the next look at the tables takes them off when due)
      const told = this.tables.get(hall)?.told, now = Date.now();
      if (told) for (const { id, left } of cuts) if (told.has(id)) told.set(id, now + left);
    });
    net.on('offered', (hall, o, by) => {
      if (!o.unseen) this.addOffering(hall, o); // (unseen: the table was full; taken all the same, only not drawn)
      if (by !== net.id) return;
      if (o.kind === 'incense') this.incenseLeft.set(hall, Math.max(0, (this.incenseLeft.get(hall) ?? INCENSE_PER_DAY_PER_HALL) - 1));
      if ((o.kind === 'fruit' && o.fruit) || (o.kind === 'flower' && o.flower)) {
        const kind = o.kind, what = (o.fruit ?? o.flower)!;
        const list: string[] = kind === 'fruit' ? this.inventory : this.flowers, i = list.indexOf(what);
        if (i >= 0) list.splice(i, 1);
        if (kind === 'fruit') this.hud.setInventory(this.inventory);
        else this.hud.setFlowers(this.flowers);
        // a basketful (a bunch) arrives one message each: one toast and one "+n" for them all
        const b = this.batches[kind];
        b.n++;
        b.last = what;
        if (b.timer) clearTimeout(b.timer);
        b.timer = setTimeout(() => {
          const quiet = b.quiet; // (flowers too: their toast came regardless)
          b.quiet = false;
          if (kind === 'fruit') {
            if (quiet) { /* (said by the part-offered note) */ }
            else this.hud.toast(b.n === 1 ? t('offer.fruitDone', { fruit: fruitName(b.last as Fruit) }) : t('offer.fruitsDone', { n: b.n }));
          } else if (!quiet) this.hud.toast(b.n === 1 ? t('offer.flowerDone', { flower: flowerName(b.last as Flower) }) : t('offer.flowersDone', { n: b.n }));
          this.onOffered(kind, b.n);
          b.n = 0;
          b.timer = null;
        }, 150);
      } else if (o.kind === 'water') {
        // taken: your jug is the table's now, and is poured along the chalices (its toast when it's done)
        this.water = Math.max(0, this.water - 1);
        this.hud.setWater(this.water);
        this.onOffered('water', 1);
        const w = this.pouring;
        if (w?.phase === 'ask' && w.vis.table.hallId === hall) {
          w.phase = 'pour';
          w.t = 0;
          w.from = o.unseen ? WATER_FIFTHS : Math.min(WATER_FIFTHS - 1, w.vis.water.level); // (the level's own message comes next: it's this one's fifth; full already, it stays so)
          w.to = Math.min(WATER_FIFTHS, w.from + 1);
          w.vis.water.shown.fill(w.from);
        } else this.hud.toast(t('offer.waterDone'));
      } else if (o.kind === 'perfume') {
        this.hud.toast(o.flower ? `${t('perfume.named', { flower: flowerName(o.flower) })}: ${t('offer.perfumeDone')}` : t('offer.perfumeDone'));
        this.onOffered('perfume', 1);
      } else if (o.kind === 'incense') {
        this.hud.toast(t('offer.incenseDone'));
        this.onOffered('incense', 1);
      }
    });
    net.on('offerDenied', (reason) => {
      if (reason === 'daily' && this.lastKind === 'incense' && this.incenseHall) this.incenseLeft.set(this.incenseHall, 0);
      if (this.pouring?.phase === 'ask') this.endPour(); // (not taken: the jug stays in your hands)
      const full = this.lastOffer === 'flower' ? 'offer.vasesFull' : this.lastOffer === 'water' ? 'offer.rackFull' : this.lastOffer === 'perfume' ? 'offer.traysFull' : 'offer.full';
      const daily = this.lastKind === 'flower' ? 'offer.dailyFlower' : this.lastKind === 'water' ? 'offer.dailyWater' : this.lastKind === 'incense' ? 'offer.dailyIncense' : this.lastKind === 'perfume' ? 'offer.dailyPerfume' : 'offer.daily';
      this.hud.toast(t(({ noFruit: 'offer.noFruit', noFlower: 'offer.noFlower', noWater: 'offer.noWater', noPerfume: 'offer.noPerfume', daily, full } as const)[reason] ?? full), reason === 'daily' ? 5000 : 2800);
    });
    net.on('offerPartial', (_hall, offered, kept) => {
      // (instead of "Offered n": it comes before the offered ones, so before their batch has started)
      if (offered > 0) this.batches[this.lastKind === 'flower' ? 'flower' : 'fruit'].quiet = true;
      this.hud.toast(t(this.lastKind === 'flower' ? 'offer.partialFlower' : 'offer.partial', { n: offered, kept }), 5500);
    });
    net.on('newDay', () => (this.clearOfferings(), this.incenseLeft.clear()));
  }

  get busy() {
    return !!this.ritual || !!this.pouring;
  }

  /**
   * The three offer buttons, while you stand before a hall's table: how much you carry of each (the buttons are up
   * whatever you carry: one with nothing to give says where to get it). Null: not at a table, or in the middle of something.
   */
  get offers(): { fruit: number; flowers: number; water: number; perfume: number } | null {
    return this.before && !this.busy && this.player.mode === 'free' ? { fruit: this.inventory.length, flowers: this.flowers.length, water: this.water, perfume: this.perfume } : null;
  }

  /** One of the offer buttons pressed. */
  /**
   * An offer button pressed (or its key). Water is poured at once (there's only the one kind). Fruit, flowers and
   * perfume open a menu of what you carry of it: press one to offer one of that kind, or "Offer all" (`which`: the
   * menu's answer).
   */
  offer(kind: 'fruit' | 'flower' | 'water' | 'perfume', which?: string) {
    const vis = this.before;
    if (!vis || this.busy || this.player.mode !== 'free') return;
    const hall = vis.table.hallId;
    this.lastOffer = this.lastKind = kind;
    if (kind === 'water') {
      if (!this.water) return this.hud.toast(t('offer.noWater')); // (full chalices take it all the same: the server keeps them full longer)
      return this.startPour(vis);
    }
    const held: string[] = kind === 'fruit' ? this.inventory : kind === 'flower' ? this.flowers : this.perfumes;
    if (!held.length) return this.hud.toast(t(kind === 'fruit' ? 'offer.noFruit' : kind === 'flower' ? 'offer.noFlower' : 'offer.noPerfume'));
    if (which === undefined) return void this.openMenu(kind);
    const chosen = which === 'all' ? [...held] : held.includes(which) ? [which] : [];
    if (!chosen.length) return;
    if (kind === 'fruit') this.net.offerFruits(hall, chosen as Fruit[], this.sideOf(vis.table, this.player.pos.x, this.player.pos.z)); // (onto the plates at your end of the table)
    else if (kind === 'flower') {
      this.net.offerFlowers(hall, chosen as Flower[]); // (full vases take them all the same, only not drawn)
    } else {
      this.net.offerPerfume(hall, chosen[0] as Flower); // (full trays take it all the same, only not drawn)
    }
  }

  /** The menu of what's carried of one kind, open at a table (kept in step as things are offered; shut on walking off). */
  private menu: { kind: 'fruit' | 'flower' | 'perfume'; shown: string } | null = null;
  private openMenu(kind: 'fruit' | 'flower' | 'perfume') {
    const held: string[] = kind === 'fruit' ? this.inventory : kind === 'flower' ? this.flowers : this.perfumes;
    if (!held.length || !this.before) return this.closeMenu();
    const counts = new Map<string, number>();
    for (const k of held) counts.set(k, (counts.get(k) ?? 0) + 1);
    const items = [...counts].map(([k, n]) => ({
      key: k, n,
      name: kind === 'fruit' ? fruitName(k as Fruit) : kind === 'flower' ? flowerName(k as Flower) : t('perfume.named', { flower: flowerName(k as Flower) }),
      colour: kind === 'fruit' ? FRUIT_TYPES[k as Fruit].color : flowerColour(k as Flower),
    }));
    this.menu = { kind, shown: held.join() };
    this.hud.choose(t(kind === 'fruit' ? 'offer.btnFruit' : kind === 'flower' ? 'offer.btnFlowers' : 'offer.btnPerfume'), items, kind !== 'perfume' && held.length > 1, (key) => (key === null ? this.closeMenu() : this.offer(kind, key)));
  }
  private closeMenu() {
    if (!this.menu) return;
    this.menu = null;
    this.hud.choose(null);
  }
  /** Each frame: the menu follows what's left in the hands, and goes when you leave the table. */
  private tendMenu() {
    const m = this.menu;
    if (!m) return;
    const held: string[] = m.kind === 'fruit' ? this.inventory : m.kind === 'flower' ? this.flowers : this.perfumes;
    if (!this.before || this.player.mode !== 'free' || !held.length) return this.closeMenu();
    if (held.join() !== m.shown) this.openMenu(m.kind);
  }

  private cell(x: number, z: number) {
    return (Math.floor(x / CELL) + 4096) * 8192 + (Math.floor(z / CELL) + 4096);
  }

  /** The nearest plant in flower within reach of (x, z), from the nine grid cells round it. */
  private findPlant(x: number, z: number) {
    const b = this.plantBounds;
    if (x < b.minX - PICK_REACH || x > b.maxX + PICK_REACH || z < b.minZ - PICK_REACH || z > b.maxZ + PICK_REACH) return null;
    let best: FlowerPlant | null = null, bd = PICK_REACH * PICK_REACH;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = this.cells.get((cx + i + 4096) * 8192 + (cz + j + 4096));
      if (list) for (const p of list) {
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < bd && !this.flowerPicked.has(p.id) && !this.flowerAsked.has(p.id)) (bd = d), (best = p);
      }
    }
    return best;
  }

  private addTable(table: OfferingTable) {
    const vis: TableVisual = { table, sticks: new Map(), order: [], fruits: new Map(), fruitSpots: null, fruitSides: [], fruitMesh: null, handMesh: null, flowers: new Map(), bouquets: [], water: { level: 0, dropAt: 0, shown: new Array(WATER_CHALICES).fill(0), settled: true }, waterMesh: null, perfume: new Map(), perfumeMeshes: null, told: new Map() };
    this.tables.set(table.hallId, vis);
    // visitors stand on the table's front side (south, unless the hall is turned)
    const fx = Math.sin(table.facing ?? 0), fz = Math.cos(table.facing ?? 0);
    // Incense: its own prompt, before the bowl. Fruit, flowers and water are the three buttons that come up anywhere
    // along the table's front (see `offers`): they used to be prompts of their own before each plate and vase, which
    // one you got depending on where exactly you stood and what you carried.
    const stand = table.stand ?? { x: table.x + fx, z: table.z + fz };
    this.ctx.interactions.add({ id: `${table.hallId}-incense`, x: stand.x, z: stand.z, radius: 1.0, prompt: () => (this.busy ? null : { text: t('prompt.placeIncense') }), onInteract: () => this.startRitual(table) });

    // Instanced fruit and water bowls, made now (hidden) so their shaders compile with the rest at the start.
    const spots = this.fruitSpots(vis);
    if (spots.length) {
      vis.fruitMesh = new THREE.InstancedMesh(this.fruitGeo, this.fruitMat, spots.length);
      vis.handMesh = new THREE.InstancedMesh((this.handGeo ??= buddhaHandGeometry(0.1, true).translate(0, 0.1 - 0.065, 0)), this.fruitMat, spots.length);
      for (const mesh of [vis.fruitMesh, vis.handMesh]) {
        for (let i = 0; i < spots.length; i++) mesh.setMatrixAt(i, this.hidden(table.x, table.y, table.z));
        mesh.setColorAt(0, new THREE.Color(1, 1, 1));
        mesh.castShadow = true;
        mesh.visible = false;
        mesh.name = `fruit-${table.hallId}`;
        this.ctx.scene.add(mesh);
      }
    }
    if (table.chalices?.length) {
      const kit = waterChaliceKit(), mesh = (vis.waterMesh = new THREE.InstancedMesh(kit.water, kit.waterMat, table.chalices.length));
      for (let i = 0; i < table.chalices.length; i++) mesh.setMatrixAt(i, this.hidden(table.chalices[i].x, table.chalices[i].y, table.chalices[i].z));
      mesh.visible = false;
      mesh.name = `water-${table.hallId}`;
      this.ctx.scene.add(mesh);
    }
    if (table.perfume?.length) { // the bottles on the two trays: glass (each its own tint) and gilt tops
      const kit = perfumeBottleKit(), n = table.perfume.length, at = table.perfume[0];
      vis.perfumeMeshes = [new THREE.InstancedMesh(kit.glass, kit.glassMat, n), new THREE.InstancedMesh(kit.cap, kit.goldMat, n)];
      for (const mesh of vis.perfumeMeshes) {
        for (let i = 0; i < n; i++) mesh.setMatrixAt(i, this.hidden(at.x, at.y, at.z));
        mesh.visible = false;
        mesh.name = `perfume-${table.hallId}`;
        this.ctx.scene.add(mesh);
      }
      vis.perfumeMeshes[0].setColorAt(0, PERFUME_TINTS[0]);
    }
  }

  /** A zero-sized instance at (x, y, z): hidden, without stretching the mesh's bounds out to the origin. */
  private hidden(x: number, y: number, z: number) {
    return this.m.makeScale(0, 0, 0).setPosition(x, y, z);
  }

  /**
   * The table's places for fruit, in the order they're filled: a plate at a time, each filled before the next is begun,
   * so what you offer lies together on one plate (dealt round the plates in turn, six fruit went onto six plates, one
   * on each). The lowest plates first, and of those the ones nearest the table's middle.
   */
  private fruitSpots(vis: TableVisual) {
    if (vis.fruitSpots) return vis.fruitSpots;
    const { slots, x, z } = vis.table, out: [number, number][] = [];
    const from = (s: { x: number; z: number }) => Math.hypot(s.x - x, s.z - z);
    const plates = slots.map((_, si) => si).sort((a, b) => Math.round((slots[a].y - slots[b].y) * 100) || Math.round((from(slots[a]) - from(slots[b])) * 100) || slots[a].x - slots[b].x || slots[a].z - slots[b].z);
    for (const si of plates) (slots[si].pile ?? PILE).forEach((_, k) => out.push([si, k]));
    vis.fruitSides = out.map(([si]) => this.sideOf(vis.table, slots[si].x, slots[si].z) ?? 0);
    return (vis.fruitSpots = out);
  }

  /** Which end of a table a point is at, as you stand facing the table: 1 your right, -1 your left; none within a step of its middle. */
  private sideOf(table: OfferingTable, x: number, z: number): -1 | 1 | undefined {
    const f = table.facing ?? 0, along = (x - table.x) * Math.cos(f) - (z - table.z) * Math.sin(f);
    return Math.abs(along) < 0.25 ? undefined : along > 0 ? 1 : -1;
  }

  /**
   * The first place free for a fruit offered from one end of the table: on that end's plates, in the order they're
   * filled, so standing at the right you fill the right-hand plate. Any plate when those are full, or no end was said.
   */
  private freeFruitSpot(vis: TableVisual, side?: -1 | 1) {
    const n = this.fruitSpots(vis).length, taken = new Set<number>();
    for (const f of vis.fruits.values()) taken.add(f.spot);
    let any = -1;
    for (let i = 0; i < n; i++) {
      if (taken.has(i)) continue;
      if (!side || !vis.fruitSides[i] || vis.fruitSides[i] === side) return i;
      if (any < 0) any = i;
    }
    return any;
  }

  /** The first place not taken. */
  private freeSpot(used: Iterable<{ spot: number }>, n: number) {
    const taken = new Set<number>();
    for (const u of used) taken.add(u.spot);
    for (let i = 0; i < n; i++) if (!taken.has(i)) return i;
    return -1;
  }

  private startRitual(table: OfferingTable) {
    if (this.busy || this.player.mode !== 'free') return;
    // Today's sticks here all offered: said at once, not after the whole ritual (the server refused only the planting).
    if ((this.incenseLeft.get(table.hallId) ?? 1) <= 0) return void this.hud.toast(t('offer.dailyIncense'), 5000);
    const stand = table.stand ?? { x: table.x + Math.sin(table.facing ?? 0), z: table.z + Math.cos(table.facing ?? 0) };
    const bowl = table.bowl ?? { x: table.x, z: table.z };
    const yaw = Math.atan2(-(bowl.x - stand.x), -(bowl.z - stand.z));
    this.player.anchor(stand.x, this.ctx.ground.heightAt(stand.x, stand.z), stand.z, yaw, 'ritual', RITUAL[0].anim);
    this.ctx.interactions.enabled = false;
    this.ritual = { table, step: 0, t: 0, stand, yaw };
  }

  private updateRitual(dt: number) {
    const r = this.ritual;
    if (!r) return;
    if (r.aside) return this.stepAside(r, r.aside, dt);
    r.t += dt;
    if (r.t >= RITUAL[r.step].seconds) {
      r.t = 0;
      if (RITUAL[r.step].incense === 2 && RITUAL[r.step + 1]?.incense === 0) {
        this.lastOffer = this.lastKind = 'incense';
        this.incenseHall = r.table.hallId;
        this.net.offerIncense(r.table.hallId); // planted
      }
      if (++r.step >= RITUAL.length) {
        // done: step aside along the table's front, clear of the incense bowl for whoever comes next
        this.incense = 0;
        const f = r.table.facing ?? 0, side = Math.random() < 0.5 ? -1 : 1;
        r.aside = { t: 0, to: { x: r.stand.x + Math.cos(f) * 1.3 * side, z: r.stand.z - Math.sin(f) * 1.3 * side } };
        return;
      }
    }
    this.incense = RITUAL[r.step].incense;
    this.player.setAnchorAnim(RITUAL[r.step].anim);
  }

  /** The few steps aside after the incense: walk there, turn back to the altar, then you're free again. */
  private stepAside(r: NonNullable<Offerings['ritual']>, a: { t: number; to: { x: number; z: number } }, dt: number) {
    const WALK = 0.8, TURN = 0.25;
    a.t += dt;
    const k = Math.min(1, a.t / WALK), e = k * k * (3 - 2 * k);
    const x = r.stand.x + (a.to.x - r.stand.x) * e, z = r.stand.z + (a.to.z - r.stand.z) * e;
    const walking = a.t < WALK, yaw = walking ? Math.atan2(-(a.to.x - r.stand.x), -(a.to.z - r.stand.z)) : r.yaw;
    this.player.anchor(x, this.ctx.ground.heightAt(x, z), z, yaw, 'ritual', walking ? 'walk' : RITUAL[RITUAL.length - 1].anim);
    if (a.t < WALK + TURN) return;
    this.ritual = null;
    this.player.release();
    this.ctx.interactions.enabled = true;
  }

  private hide(id: string, at: number) {
    const s = this.spots.get(id);
    if (!s) return;
    this.picked.set(id, at);
    this.orchard.meshes[s.type].setMatrixAt(s.index, this.zero);
    this.orchard.meshes[s.type].instanceMatrix.needsUpdate = true;
  }

  private regrow(id: string) {
    const s = this.spots.get(id);
    this.picked.delete(id);
    if (!s) return;
    this.orchard.meshes[s.type].setMatrixAt(s.index, this.m.makeTranslation(s.position.x, s.position.y, s.position.z));
    this.orchard.meshes[s.type].instanceMatrix.needsUpdate = true;
  }

  /** A plant's flowers picked (at `at`): its blooms gone, its leaves left. */
  private unbloom(id: string, at: number) {
    const p = this.plants.get(id);
    if (!p) return;
    this.flowerPicked.set(id, at);
    if (this.nearPlant === p) this.nearPlant = null;
    p.mesh.setMatrixAt(p.index, this.hidden(p.x, p.y, p.z));
    p.mesh.instanceMatrix.needsUpdate = true;
  }

  /** …and in flower again. */
  private bloom(id: string) {
    const p = this.plants.get(id);
    this.flowerPicked.delete(id);
    if (!p) return;
    p.mesh.setMatrixAt(p.index, p.matrix);
    p.mesh.instanceMatrix.needsUpdate = true;
  }

  private addOffering(hall: string, o: Offering) {
    const vis = this.tables.get(hall);
    if (!vis || !offeringLive(o.kind, o.ago) || (o.left !== undefined && o.left <= 0)) return;
    const { table } = vis, at = Date.now() - o.ago;
    if (o.kind in OFFERING_ROOM) vis.told.set(o.id, o.left !== undefined ? Date.now() + o.left : at + offeringLasts(o.kind));
    if (o.kind === 'incense') {
      if (vis.sticks.has(o.id)) return;
      const bowl = table.bowl ?? { x: table.x, y: table.y + 0.2, z: table.z, r: 0.21 };
      const i = vis.sticks.size + vis.order.length; // spread sticks around the bowl
      const a = i * 2.39996, r = 0.04 + (bowl.r - 0.04) * Math.sqrt((i % 40) / 40);
      const mesh = new THREE.Mesh(this.stickGeo, this.stickMat);
      mesh.position.set(bowl.x + Math.cos(a) * r, bowl.y, bowl.z + Math.sin(a) * r);
      mesh.rotation.set((Math.random() - 0.5) * 0.12, 0, (Math.random() - 0.5) * 0.12);
      const tip = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff7a2a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      tip.scale.setScalar(0.05);
      tip.position.y = 0.3;
      mesh.add(tip);
      this.ctx.scene.add(mesh);
      vis.sticks.set(o.id, { mesh, tip, at, emit: Math.random() });
    } else if (o.kind === 'fruit' && o.fruit) {
      // onto the plate being filled, into its first place free (a short table shows what fits)
      const hand = o.fruit === 'buddhahand', mesh = hand ? vis.handMesh : vis.fruitMesh, spots = this.fruitSpots(vis);
      if (!mesh || vis.fruits.has(o.id)) return;
      const spot = this.freeFruitSpot(vis, o.side);
      if (spot < 0) return;
      vis.fruits.set(o.id, { at, spot, hand });
      const [si, k] = spots[spot], slot = table.slots[si], [px, py, pz] = (slot.pile ?? PILE)[k];
      let c = this.fruitColours.get(o.fruit);
      if (!c) this.fruitColours.set(o.fruit, (c = new THREE.Color(FRUIT_TYPES[o.fruit].color)));
      const [fx, fy, fz] = fruitShape(o.fruit, true); // (a mango lies long, each its own way; a 佛手 stands, fingers up)
      mesh.setMatrixAt(spot, this.m.makeRotationY(spot * 2.4).scale(this.fruitSize.set(fx, fy, fz)).setPosition(slot.x + px, slot.y + 0.065 * fy + py, slot.z + pz));
      mesh.setColorAt(spot, c);
      this.changed(mesh, this.fruitsIn(vis, hand));
    } else if (o.kind === 'flower' && o.flower) {
      if (vis.flowers.has(o.id)) return;
      const vase = this.freeSpot([...vis.flowers.values()].map((f) => ({ spot: f.vase })), MAX_FLOWERS_PER_HALL);
      if (vase < 0) return;
      vis.flowers.set(o.id, { flower: o.flower, vase });
      this.rebuildBouquets(vis);
    } else if (o.kind === 'perfume') {
      const meshes = vis.perfumeMeshes, places = table.perfume;
      if (!meshes || !places || vis.perfume.has(o.id)) return;
      const spot = this.freeSpot(vis.perfume.values(), places.length);
      if (spot < 0) return;
      vis.perfume.set(o.id, { at, spot });
      const p = places[spot];
      this.m.makeRotationY(spot * 1.7).scale(this.bottleSize.setScalar(PERFUME_ON_TABLE)).setPosition(p.x, p.y, p.z); // (on the table a bottle stands big)
      for (const mesh of meshes) mesh.setMatrixAt(spot, this.m);
      meshes[0].setColorAt(spot, o.flower ? this.m4c.set(flowerColour(o.flower)).lerp(WHITE, 0.25) : PERFUME_TINTS[spot % PERFUME_TINTS.length]); // (its flower's colour, a little paler in the glass)
      for (const mesh of meshes) this.changed(mesh, vis.perfume.size);
    } // (water: not a thing on the table any more, but the chalices' level, told on its own: see setLevel)
  }

  /** How many of the table's fruit are drawn in its 佛手 mesh (`hand`) or in its round fruit's. */
  private fruitsIn(vis: TableVisual, hand: boolean) {
    let n = 0;
    for (const f of vis.fruits.values()) if (!!f.hand === hand) n++;
    return n;
  }

  /** Instances moved: upload, re-bound, and draw the mesh only while it has something in it. */
  private changed(mesh: THREE.InstancedMesh, live: number) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.visible = live > 0;
  }

  /** Take an offering off its table (fruit, or a bottle of perfume, whose hour is up). */
  private removeOffering(vis: TableVisual, id: string) {
    const f = vis.fruits.get(id), b = vis.perfume.get(id), table = vis.table;
    const fm = f?.hand ? vis.handMesh : vis.fruitMesh;
    if (f && fm) {
      vis.fruits.delete(id);
      fm.setMatrixAt(f.spot, this.hidden(table.x, table.y, table.z));
      this.changed(fm, this.fruitsIn(vis, !!f.hand));
    }
    if (b && vis.perfumeMeshes && table.perfume) {
      vis.perfume.delete(id);
      const p = table.perfume[b.spot];
      for (const mesh of vis.perfumeMeshes) mesh.setMatrixAt(b.spot, this.hidden(p.x, p.y, p.z)), this.changed(mesh, vis.perfume.size);
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // 供水: the chalices' water, and pouring a jug along them

  /** A table's chalices are at `level` fifths (the server's word), the next fifth going in `next` ms. `now`: drawn so at once (a welcome), not eased to. */
  private setLevel(vis: TableVisual, level: number, next: number, now = false) {
    const w = vis.water;
    w.level = Math.max(0, Math.min(WATER_FIFTHS, level));
    w.dropAt = Date.now() + next;
    w.settled = false;
    if (now) w.shown.fill(w.level);
    this.drawLevels(vis);
  }

  /** The water in a table's chalices, as each is to be drawn now. */
  private drawLevels(vis: TableVisual) {
    const mesh = vis.waterMesh, cups = vis.table.chalices;
    if (!mesh || !cups) return;
    const kit = waterChaliceKit();
    let wet = 0;
    cups.forEach((c, i) => {
      const fifths = vis.water.shown[i] ?? 0;
      if (fifths < 0.04) return void mesh.setMatrixAt(i, this.hidden(c.x, c.y, c.z));
      const { y, r } = kit.surface(fifths);
      wet++;
      mesh.setMatrixAt(i, this.m.makeRotationY(i * 2.1).scale(this.sc.set(r, 1, r)).setPosition(c.x, c.y + y, c.z)); // (each turned its own way: the glints differ)
    });
    this.changed(mesh, wet);
  }
  private sc = new THREE.Vector3();

  /** The chalices: a fifth gone when its time comes, and each one's water easing to where it should be. */
  private updateWater(dt: number) {
    const now = Date.now(), check = (this.waterAcc += dt) > 2;
    if (check) this.waterAcc = 0;
    for (const vis of this.tables.values()) {
      const w = vis.water;
      if (check && w.level > 0 && now >= w.dropAt) {
        while (w.level > 0 && now >= w.dropAt) (w.level--, (w.dropAt += WATER_DROP_MS));
        w.settled = false;
      }
      if (w.settled || this.pouring?.vis === vis) continue; // (a jug being poured along them sets them itself)
      let moving = false;
      for (let i = 0; i < w.shown.length; i++) {
        const d = w.level - w.shown[i];
        if (Math.abs(d) < 0.01) w.shown[i] = w.level;
        else (w.shown[i] += d * Math.min(1, dt * 1.2)), (moving = true);
      }
      w.settled = !moving;
      this.drawLevels(vis);
    }
  }

  /** The 供水 button, with a jug in hand and room in the chalices: step up to the table and ask the server. */
  private startPour(vis: TableVisual) {
    const table = vis.table, f = table.facing ?? 0;
    const stand = table.stand ?? { x: table.x + Math.sin(f), z: table.z + Math.cos(f) };
    const yaw = Math.atan2(-(table.x - stand.x), -(table.z - stand.z));
    this.player.anchor(stand.x, this.ctx.ground.heightAt(stand.x, stand.z), stand.z, yaw, 'ritual', 'idle');
    this.ctx.interactions.enabled = false;
    const w = (this.pouring = { vis, phase: 'ask' as 'ask' | 'pour', t: 0, from: 0, to: 0, stand, yaw, sounded: -1 });
    this.net.offerWater(table.hallId);
    // (no answer: a connection half-dead after the phone slept. Let go, the jug still yours.)
    setTimeout(() => this.pouring === w && w.phase === 'ask' && this.endPour(), 4000);
  }

  /** The pouring is over (or never began): the jug put away, and you your own again. */
  private endPour() {
    if (!this.pouring) return;
    const { vis } = this.pouring;
    this.pouring = null;
    if (this.jug) this.jug.g.visible = false;
    vis.water.settled = false; // (whatever the chalices were being drawn at: to their level)
    this.player.release();
    this.ctx.interactions.enabled = true;
  }

  private updatePour(dt: number) {
    const w = this.pouring;
    if (!w || w.phase !== 'pour') return;
    const cups = w.vis.table.chalices;
    if (!cups?.length) return this.endPour();
    w.t += dt;
    const kit = waterJugKit(), chalice = waterChaliceKit();
    if (!this.jug) { // made at the first pouring
      const g = new THREE.Group(), body = new THREE.Mesh(kit.jug, kit.gold);
      const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.006, 1, 6, 1, true).translate(0, -0.5, 0), new THREE.MeshStandardMaterial({ color: 0x9fd4ee, emissive: 0x2a6f95, emissiveIntensity: 0.9, roughness: 0.1, transparent: true, opacity: 0.85 }));
      g.add(body);
      this.ctx.scene.add(g, stream);
      this.jug = { g, stream };
    }
    const { g, stream } = this.jug, f = w.vis.table.facing ?? 0, fx = Math.sin(f), fz = Math.cos(f);
    const smooth = (k: number) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
    // where the jug hangs over a chalice, tipped by `tilt`: its spout's tip stays over the cup's middle as it tips
    const over = (i: number, tilt: number, out: THREE.Vector3) => {
      const c = cups[i], reach = kit.spout.x * Math.cos(tilt) + kit.spout.y * Math.sin(tilt);
      return out.set(c.x + fx * reach, c.y + POUR.over, c.z + fz * reach);
    };
    const P = this.player.pos, hands = this.v1.set(P.x - Math.sin(w.yaw) * 0.4, P.y + 1.18, P.z - Math.cos(w.yaw) * 0.4);
    const n = cups.length, at = w.t - POUR.rise, i = Math.min(n - 1, Math.max(0, Math.floor(at / POUR_EACH))), into = at - i * POUR_EACH;
    let tilt = 0, scale = 1, flowing = false;
    if (at < 0) { // out from what you carry: it appears at your hands, and goes to the first
      g.position.lerpVectors(hands, over(0, 0, this.v2), smooth(w.t / POUR.rise));
      scale = Math.min(1, w.t / 0.3);
    }
    else if (at >= n * POUR_EACH) { // the last one filled: it lifts away, and is gone
      const k = smooth((at - n * POUR_EACH) / POUR.away);
      over(n - 1, 0, g.position).y += 0.16 * k;
      scale = 1 - k;
    } else if (into < POUR.move) g.position.lerpVectors(over(Math.max(0, i - 1), 0, this.v2), over(i, 0, this.v3), i ? smooth(into / POUR.move) : 1);
    else {
      const a = into - POUR.move;
      tilt = POUR.tilt * (a < POUR.tip ? smooth(a / POUR.tip) : a < POUR.tip + POUR.flow ? 1 : 1 - smooth((a - POUR.tip - POUR.flow) / POUR.right));
      flowing = a >= POUR.tip * 0.7 && a < POUR.tip + POUR.flow;
      over(i, tilt, g.position);
      // this chalice fills as the water runs; those before it are filled, those after still as they were
      const k = Math.min(1, Math.max(0, (a - POUR.tip * 0.7) / (POUR.flow + POUR.tip * 0.3)));
      w.vis.water.shown[i] = w.from + (w.to - w.from) * k;
      if (flowing && w.sounded < i) (w.sounded = i), pourSound(POUR.flow + 0.1);
    }
    for (let k = 0; k < n; k++) if (k < i || at >= n * POUR_EACH) w.vis.water.shown[k] = w.to;
    this.drawLevels(w.vis);
    // its spout toward the altar (away from you), tipping forward over the cup
    g.quaternion.setFromAxisAngle(this.yAxis, Math.atan2(fz, -fx)).multiply(this.q.setFromAxisAngle(this.zAxis, -tilt));
    g.scale.setScalar(Math.max(0.001, scale));
    g.visible = scale > 0.02;
    stream.visible = flowing;
    if (flowing) {
      const tip = g.localToWorld(this.v2.copy(kit.spout)), c = cups[i], bottom = c.y + chalice.surface(w.vis.water.shown[i]).y;
      stream.position.copy(tip);
      stream.scale.set(1, Math.max(0.01, tip.y - bottom), 1);
    }
    // you, turned to the chalice being filled, an arm out toward it
    const c = cups[i];
    this.player.anchor(w.stand.x, this.ctx.ground.heightAt(w.stand.x, w.stand.z), w.stand.z, Math.atan2(-(c.x - w.stand.x), -(c.z - w.stand.z)), 'ritual', at >= n * POUR_EACH ? 'idle' : 'reach');
    if (at < n * POUR_EACH + POUR.away) return;
    // done: its toast, and a few steps aside along the table's front, as after incense
    this.hud.toast(t('offer.waterDone'));
    g.visible = stream.visible = false;
    const side = Math.random() < 0.5 ? -1 : 1, table = w.vis.table;
    this.pouring = null;
    w.vis.water.settled = false;
    this.ritual = { table, step: RITUAL.length - 1, t: 0, stand: w.stand, yaw: w.yaw, aside: { t: 0, to: { x: w.stand.x + Math.cos(f) * 1.3 * side, z: w.stand.z - Math.sin(f) * 1.3 * side } } };
  }
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private yAxis = new THREE.Vector3(0, 1, 0);
  private zAxis = new THREE.Vector3(0, 0, 1);

  /** The hall table whose front you stand before (within its length, a couple of metres out), if any. */
  private tableBefore() {
    const p = this.player.pos;
    for (const vis of this.tables.values()) {
      const tb = vis.table;
      if (!tb.slots.length && !tb.vases && !tb.chalices && !tb.perfume) continue; // (the courtyard's burner: incense only)
      const dx = p.x - tb.x, dz = p.z - tb.z;
      if (Math.abs(dx) > tb.length || Math.abs(dz) > tb.length) continue;
      const f = tb.facing ?? 0, out = dx * Math.sin(f) + dz * Math.cos(f), along = dx * Math.cos(f) - dz * Math.sin(f);
      if (out > 0.3 && out < OFFER_NEAR && Math.abs(along) < tb.length / 2 + OFFER_END) return vis;
    }
    return null;
  }

  /** The bunches in the table's vases, made again (a handful of flowers: two meshes for the table). */
  private rebuildBouquets(vis: TableVisual) {
    for (const m of vis.bouquets) (this.ctx.scene.remove(m), m.geometry.dispose(), m.dispose());
    vis.bouquets = [];
    const vases = vis.table.vases;
    if (!vases?.length) return; // (no vases: the flowers are offered all the same, just not drawn)
    vis.bouquets = vaseBouquets(vases, vis.flowers.values());
    const layers = (vis.fruitMesh ?? vis.waterMesh)?.layers; // (on the hall's interior layer, like the rest of its table: see interiorCull)
    for (const m of vis.bouquets) (layers && m.layers.mask !== layers.mask && (m.layers.mask = layers.mask), this.ctx.scene.add(m));
  }

  private clearOfferings() {
    for (const vis of this.tables.values()) {
      for (const s of vis.sticks.values()) this.ctx.scene.remove(s.mesh);
      vis.sticks.clear();
      vis.order = [];
      for (const id of [...vis.fruits.keys(), ...vis.perfume.keys()]) this.removeOffering(vis, id); // (the chalices' water isn't cleared: it goes of itself)
      vis.told.clear();
      if (vis.flowers.size) vis.flowers.clear(), this.rebuildBouquets(vis);
    }
  }

  private ambientAcc = 0;

  update(dt: number) {
    this.tendMenu();
    const now = Date.now();
    this.updateRitual(dt);
    this.updatePour(dt);
    this.updateWater(dt);
    this.before = this.busy || this.player.mode !== 'free' ? null : this.tableBefore();
    // the flower garden: the nearest plant in flower in reach, for the pick interaction (nothing to look up elsewhere)
    this.nearPlant = this.plants.size && this.player.mode === 'free' ? this.findPlant(this.player.pos.x, this.player.pos.z) : null;
    // The big courtyard burner always smoulders a little.
    // (only when someone is near a table: far off, nobody sees the smoke)
    if ((this.nearAcc += dt) > 0.5) {
      this.nearAcc = 0;
      const pp = this.player.pos;
      this.nearTables = false;
      for (const vis of this.tables.values()) if (Math.abs(vis.table.x - pp.x) < 70 && Math.abs(vis.table.z - pp.z) < 70) { this.nearTables = true; break; }
    }
    this.ambientAcc += this.nearTables ? dt * 5 : 0;
    if (!this.nearTables) this.ambientAcc = 0;
    while (this.ambientAcc >= 1) {
      this.ambientAcc -= 1;
      for (const vis of this.tables.values()) {
        const b = vis.table.bowl;
        if (!vis.table.ambientSmoke || !b) continue;
        const a = Math.random() * Math.PI * 2, r = Math.random() * b.r * 0.8;
        this.puff(new THREE.Vector3(b.x + Math.cos(a) * r, b.y + 0.1, b.z + Math.sin(a) * r));
      }
    }
    // Regrow fruit and flowers (checked about once a second).
    this.regrowAcc += dt;
    if (this.regrowAcc > 1) {
      this.regrowAcc = 0;
      for (const [id, at] of this.picked) if (now - at >= FRUIT_REGROW_MS) this.regrow(id);
      for (const [id, at] of this.flowerPicked) if (now - at >= FLOWER_REGROW_MS) this.bloom(id);
    }
    // Fruit, flowers and perfume whose time is up (a day; the earliest on a busy table sooner), off the tables (checked every few seconds).
    if ((this.expireAcc += dt) > 5) {
      this.expireAcc = 0;
      for (const vis of this.tables.values()) {
        let bunches = false;
        for (const [id, until] of vis.told) {
          if (now < until) continue;
          vis.told.delete(id);
          if (vis.flowers.delete(id)) bunches = true;
          else this.removeOffering(vis, id);
        }
        if (bunches) this.rebuildBouquets(vis);
      }
    }

    // Burning incense: shortens over its burn time, then is gone; tips give off smoke.
    for (const vis of this.tables.values())
      for (const [id, s] of vis.sticks) {
        const p = (now - s.at) / INCENSE_BURN_MS;
        if (p >= 1) {
          this.ctx.scene.remove(s.mesh);
          vis.sticks.delete(id);
          continue;
        }
        const len = 1 - p * 0.8;
        s.mesh.scale.y = len;
        s.tip.position.y = 0.3;
        s.tip.scale.set(0.05, 0.05 / len, 1);
        s.emit += dt * 1.6;
        if (s.emit >= 1) {
          s.emit -= 1;
          if (!this.nearTables) continue;
          const tipW = new THREE.Vector3(0, 0.3, 0);
          s.mesh.localToWorld(tipW);
          this.puff(tipW);
        }
      }

    if (!this.sActive) return; // no smoke alive: no loop, no upload
    let live = 0;
    const n = this.sLife.length;
    for (let i = 0; i < n; i++) {
      if (this.sLife[i] <= 0) continue;
      this.sLife[i] -= dt;
      const k = i * 3, c = i * 4;
      if (this.sLife[i] <= 0) {
        this.sPos[k + 1] = -9999;
        continue;
      }
      live++;
      this.sVel[k] += (Math.random() - 0.5) * dt * 0.08;
      this.sVel[k + 2] += (Math.random() - 0.5) * dt * 0.08;
      this.sPos[k] += this.sVel[k] * dt;
      this.sPos[k + 1] += this.sVel[k + 1] * dt;
      this.sPos[k + 2] += this.sVel[k + 2] * dt;
      const f = this.sLife[i] / 4;
      this.sCol[c] = this.sCol[c + 1] = this.sCol[c + 2] = 0.85;
      this.sCol[c + 3] = Math.min(1, (1 - f) * 5) * f * 0.45;
    }
    this.smoke.geometry.attributes.position.needsUpdate = true;
    this.smoke.geometry.attributes.color.needsUpdate = true;
    if (!live) this.sActive = (this.smoke.visible = false); // (this last upload cleared the final wisps)
  }

  private puff(at: THREE.Vector3) {
    const i = this.sNext;
    this.sNext = (this.sNext + 1) % this.sLife.length;
    const k = i * 3;
    this.sPos[k] = at.x;
    this.sPos[k + 1] = at.y;
    this.sPos[k + 2] = at.z;
    this.sVel[k] = (Math.random() - 0.5) * 0.03;
    this.sVel[k + 1] = 0.18 + Math.random() * 0.08;
    this.sVel[k + 2] = (Math.random() - 0.5) * 0.03;
    this.sLife[i] = 4;
    this.sActive = this.smoke.visible = true;
  }
}
