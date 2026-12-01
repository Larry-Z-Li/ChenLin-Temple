import * as THREE from 'three';
import {
  FLOWER_REGROW_MS, FLOWERS_PER_VASE, FRUIT_REGROW_MS, INCENSE_BURN_MS, INVENTORY_MAX, MAX_FLOWERS_PER_HALL, MAX_WATER_PER_HALL, offeringLive,
  type Anim, type Flower, type Fruit, type Offering,
} from '../../../shared/protocol';
import { FRUIT_TYPES } from '../config/theme';
import type { OfferingTable, WorldContext } from '../core/context';
import { glowTexture } from '../core/textures';
import { getLocale, t, type I18nKey } from '../i18n';
import type { NetClient } from '../net/netClient';
import type { LocalPlayer } from '../player/localPlayer';
import type { Hud } from '../ui/hud';
import { buildBouquets, type FlowerPlant } from '../world/flowerBeds';
import type { FruitSpot, Orchard } from '../world/vegetation';
import { waterBowlKit } from './waterTable';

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
/** Bowls of water a tier of the 供水 stands holds (two stands of five steps: 50 a hall). */
const RACK_ROW = 5;
/** The bowls on the stands: a little smaller than the one you carried yours in (avatar.ts's BOWL_HELD), 11 cm across. */
const RACK_BOWL = new THREE.Vector3().setScalar(1.1);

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
  /** Fruit: one instanced mesh for the table (instance = its place, dealt round the plates in turn). */
  fruits: Map<string, { at: number; spot: number }>;
  fruitSpots: [number, number][] | null;
  fruitMesh: THREE.InstancedMesh | null;
  /** Flowers: one a vase (left to right), drawn as bunches (two meshes for the table, rebuilt as they change). */
  flowers: Map<string, { flower: Flower; vase: number }>;
  bouquets: THREE.InstancedMesh[];
  /** Water: bowls on the rack's tiers (instance = its place), the bowls and their water two instanced meshes. */
  water: Map<string, { at: number; spot: number }>;
  waterMeshes: [THREE.InstancedMesh, THREE.InstancedMesh] | null;
}

/**
 * Fruit picking (orchard), flower picking (flower garden) and offerings (incense, fruit, flowers, water) at every
 * hall's table. Server-authoritative: everyone sees the same picked fruit and flowers, burning incense, fruit, bunches
 * in the vases and bowls of water. Incense burns out after INCENSE_BURN_MS, fruit and water go after an hour; the
 * tables are cleared every five hours.
 */
export class Offerings {
  inventory: Fruit[] = [];
  /** Flowers carried (a bunch of their own, beside the fruit). */
  flowers: Flower[] = [];
  /** What was last offered here (fruit, flowers, water or incense), so a 'daily' or partial answer names it. */
  private lastKind: 'fruit' | 'flower' | 'water' | 'incense' = 'fruit';
  /** Bowls of water carried (0 or 1): drawn at the release pond (waterTable.ts), offered on a hall's rack. */
  water = 0;
  incense: IncenseState = 0;
  private picked = new Map<string, number>(); // fruit id -> Date.now() when picked
  private spots = new Map<string, FruitSpot>();
  private tables = new Map<string, TableVisual>();
  private regrowAcc = 0;
  private expireAcc = 0;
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
  /** Fruit and water just offered in one go (one toast for both). */
  private together = false;

  /** Take one fruit of a kind out of the basket (e.g. fed to a deer). */
  removeFruit(f: Fruit) {
    const i = this.inventory.indexOf(f);
    if (i < 0) return;
    this.inventory.splice(i, 1);
    this.hud.setInventory(this.inventory);
  }
  private m = new THREE.Matrix4();
  private stickGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.3, 5).translate(0, 0.15, 0);
  private stickMat = new THREE.MeshStandardMaterial({ color: 0x9c4a2a, roughness: 0.9 });
  private fruitGeo = new THREE.SphereGeometry(0.065, 12, 9);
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
          if (this.inventory.length >= INVENTORY_MAX) return { text: t('prompt.handsFull'), busy: true };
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
        if (this.flowers.length >= INVENTORY_MAX) return { text: t('prompt.handsFull'), busy: true };
        return { text: t('prompt.pickFlower', { flower: flowerName(p.kind as Flower, true) }) };
      },
      onInteract: () => {
        const p = this.nearPlant;
        if (!p || this.flowers.length >= INVENTORY_MAX) return;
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
      // A fresh connection starts empty-handed on the server; mirror that.
      this.inventory = [];
      this.flowers = [];
      this.water = 0;
      this.hud.setInventory(this.inventory);
      this.hud.setFlowers(this.flowers);
      this.hud.setWater(0);
      for (const id of [...this.picked.keys()]) this.regrow(id);
      for (const id of [...this.flowerPicked.keys()]) this.bloom(id);
      this.flowerAsked.clear();
      const now = Date.now();
      for (const [id, ago] of Object.entries(msg.picked)) this.hide(id, now - ago);
      for (const [id, ago] of Object.entries(msg.flowers ?? {})) this.unbloom(id, now - ago);
      this.clearOfferings();
      for (const [hall, list] of Object.entries(msg.offerings)) for (const o of list) this.addOffering(hall, o);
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
      this.water = 1; // (the server says you carry one already)
      this.hud.setWater(1);
      this.hud.toast(t('prompt.carryingWater'));
    });
    net.on('offered', (hall, o, by) => {
      this.addOffering(hall, o);
      if (by !== net.id) return;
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
            else if (this.together) this.hud.toast(t('offer.fruitAndWaterDone', { n: b.n }));
            else this.hud.toast(b.n === 1 ? t('offer.fruitDone', { fruit: fruitName(b.last as Fruit) }) : t('offer.fruitsDone', { n: b.n }));
            this.together = false;
          } else if (!quiet) this.hud.toast(b.n === 1 ? t('offer.flowerDone', { flower: flowerName(b.last as Flower) }) : t('offer.flowersDone', { n: b.n }));
          this.onOffered(kind, b.n);
          b.n = 0;
          b.timer = null;
        }, 150);
      } else if (o.kind === 'water') {
        this.water = 0;
        this.hud.setWater(0);
        if (!this.together) this.hud.toast(t('offer.waterDone'));
        this.onOffered('water', 1);
      } else if (o.kind === 'incense') {
        this.hud.toast(t('offer.incenseDone'));
        this.onOffered('incense', 1);
      }
    });
    net.on('offerDenied', (reason) => {
      this.together = false;
      const full = this.lastOffer === 'flower' ? 'offer.vasesFull' : this.lastOffer === 'water' ? 'offer.rackFull' : 'offer.full';
      this.hud.toast(t(({ noFruit: 'offer.noFruit', noFlower: 'offer.noFlower', noWater: 'offer.noWater', daily: this.lastKind === 'flower' ? 'offer.dailyFlower' : this.lastKind === 'water' ? 'offer.dailyWater' : this.lastKind === 'incense' ? 'offer.dailyIncense' : 'offer.daily', full } as const)[reason] ?? full), reason === 'daily' ? 5000 : 2800);
    });
    net.on('offerPartial', (_hall, offered, kept) => {
      // (instead of "Offered n": it comes before the offered ones, so before their batch has started)
      if (offered > 0) this.batches[this.lastKind === 'flower' ? 'flower' : 'fruit'].quiet = true;
      this.hud.toast(t(this.lastKind === 'flower' ? 'offer.partialFlower' : 'offer.partial', { n: offered, kept }), 5500);
    });
    net.on('newDay', () => this.clearOfferings());
  }

  get busy() {
    return !!this.ritual;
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
    const vis: TableVisual = { table, sticks: new Map(), order: [], fruits: new Map(), fruitSpots: null, fruitMesh: null, flowers: new Map(), bouquets: [], water: new Map(), waterMeshes: null };
    this.tables.set(table.hallId, vis);
    // visitors stand on the table's front side (south, unless the hall is turned)
    const fx = Math.sin(table.facing ?? 0), fz = Math.cos(table.facing ?? 0);
    const add = (key: string, x: number, z: number, prompt: () => { text: string; busy?: boolean } | null, act: () => void) =>
      this.ctx.interactions.add({ id: `${table.hallId}-${key}`, x, z, radius: 1.0, prompt, onInteract: act });

    const stand = table.stand ?? { x: table.x + fx, z: table.z + fz }, hallTable = !!(table.slots.length || table.vases || table.waterRack); // (not the courtyard's burner)
    add('incense', stand.x, stand.z, () => (this.ritual ? null : { text: t('prompt.placeIncense') }), () => this.startRitual(table));
    // Fruit and the bowl of water you carry, offered together from before any fruit stand (the water onto the 供水 rack).
    // (The water used to be offered on the incense's spot, and hid the incense while you carried it.)
    const waterGoes = () => !!this.water && !this.ritual && !!vis.waterMeshes && vis.water.size < MAX_WATER_PER_HALL;
    table.slots.forEach((slot, i) =>
      add(`plate${i}`, slot.x + fx * 0.92, slot.z + fz * 0.92, () => {
        const n = this.inventory.length, water = waterGoes();
        if (!n && !this.water && this.flowers.length) return null; // (only flowers in hand: the vases' prompt instead)
        if (n && water) return { text: t('prompt.offerFruitAndWater', { n }) };
        if (water) return { text: t('prompt.offerWater') };
        if (!n && this.water && !this.ritual) return { text: t('prompt.rackFull'), busy: true };
        return { text: n ? t('prompt.offerAllFruit', { n }) : t('prompt.offerFruit') };
      }, () => {
        const water = waterGoes(), fruit = this.inventory.length > 0;
        // Required: a clear message when there's nothing to offer.
        if (!fruit && !water) return this.hud.toast(t('offer.noFruit'));
        this.together = fruit && water; // (one toast for both: the fruit's, when it lands)
        if (water) {
          this.lastOffer = 'water';
          this.lastKind = 'water';
          this.net.offerWater(table.hallId);
        }
        if (fruit) {
          this.lastOffer = 'fruit';
          this.lastKind = 'fruit';
          this.net.offerFruits(table.hallId, [...this.inventory]);
        }
      }),
    );
    // flowers: one into each free vase (left to right), offered from in front of any of them
    const vasePrompt = () => {
      if (!this.flowers.length) return null;
      const free = MAX_FLOWERS_PER_HALL - vis.flowers.size;
      return free <= 0 ? { text: t('prompt.vasesFull'), busy: true } : { text: t('prompt.offerFlowers', { n: Math.min(free, this.flowers.length) }) };
    };
    const offerFlowers = () => {
      const free = MAX_FLOWERS_PER_HALL - vis.flowers.size;
      if (!this.flowers.length || free <= 0) return;
      this.lastOffer = 'flower';
      this.lastKind = 'flower';
      this.net.offerFlowers(table.hallId, this.flowers.slice(0, free));
    };
    const sx = Math.cos(table.facing ?? 0), sz = -Math.sin(table.facing ?? 0); // (along the table)
    const at = table.vases?.length ? table.vases : hallTable ? [{ x: table.x + sx * 0.8, z: table.z + sz * 0.8 }] : []; // (no vases: still offered, not drawn)
    at.forEach((v, i) => add(`vase${i}`, v.x + fx * 0.92, v.z + fz * 0.92, vasePrompt, offerFlowers));

    // Instanced fruit and water bowls, made now (hidden) so their shaders compile with the rest at the start.
    const spots = this.fruitSpots(vis);
    if (spots.length) {
      const mesh = (vis.fruitMesh = new THREE.InstancedMesh(this.fruitGeo, this.fruitMat, spots.length));
      for (let i = 0; i < spots.length; i++) mesh.setMatrixAt(i, this.hidden(table.x, table.y, table.z));
      mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      mesh.castShadow = true;
      mesh.visible = false;
      mesh.name = `fruit-${table.hallId}`;
      this.ctx.scene.add(mesh);
    }
    const rack = table.waterRack;
    if (rack?.tiers.length) {
      const kit = waterBowlKit(), n = rack.tiers.length * RACK_ROW;
      vis.waterMeshes = [new THREE.InstancedMesh(kit.bowl, kit.gold, n), new THREE.InstancedMesh(kit.water, kit.waterMat, n)];
      for (const mesh of vis.waterMeshes) {
        for (let i = 0; i < n; i++) mesh.setMatrixAt(i, this.hidden(rack.x, rack.y, rack.z));
        mesh.visible = false;
        mesh.name = `water-${table.hallId}`;
        this.ctx.scene.add(mesh);
      }
    }
  }

  /** A zero-sized instance at (x, y, z): hidden, without stretching the mesh's bounds out to the origin. */
  private hidden(x: number, y: number, z: number) {
    return this.m.makeScale(0, 0, 0).setPosition(x, y, z);
  }

  /** The table's places for fruit, in the order they're filled: round the plates in turn, each only up to what it holds. */
  private fruitSpots(vis: TableVisual) {
    if (vis.fruitSpots) return vis.fruitSpots;
    const piles = vis.table.slots.map((s) => s.pile ?? PILE), out: [number, number][] = [];
    for (let k = 0, most = Math.max(0, ...piles.map((p) => p.length)); k < most; k++) piles.forEach((p, si) => k < p.length && out.push([si, k]));
    return (vis.fruitSpots = out);
  }

  /** The first place not taken. */
  private freeSpot(used: Iterable<{ spot: number }>, n: number) {
    const taken = new Set<number>();
    for (const u of used) taken.add(u.spot);
    for (let i = 0; i < n; i++) if (!taken.has(i)) return i;
    return -1;
  }

  private startRitual(table: OfferingTable) {
    if (this.ritual || this.player.mode !== 'free') return;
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
    if (!vis || !offeringLive(o.kind, o.ago)) return;
    const { table } = vis, at = Date.now() - o.ago;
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
      // dealt round the plates in turn, into the first place free (a short table shows what fits)
      const mesh = vis.fruitMesh, spots = this.fruitSpots(vis);
      if (!mesh || vis.fruits.has(o.id)) return;
      const spot = this.freeSpot(vis.fruits.values(), spots.length);
      if (spot < 0) return;
      vis.fruits.set(o.id, { at, spot });
      const [si, k] = spots[spot], slot = table.slots[si], [px, py, pz] = (slot.pile ?? PILE)[k];
      let c = this.fruitColours.get(o.fruit);
      if (!c) this.fruitColours.set(o.fruit, (c = new THREE.Color(FRUIT_TYPES[o.fruit].color)));
      mesh.setMatrixAt(spot, this.m.makeTranslation(slot.x + px, slot.y + 0.065 + py, slot.z + pz));
      mesh.setColorAt(spot, c);
      this.changed(mesh, vis.fruits.size);
    } else if (o.kind === 'flower' && o.flower) {
      if (vis.flowers.has(o.id)) return;
      const vase = this.freeSpot([...vis.flowers.values()].map((f) => ({ spot: f.vase })), MAX_FLOWERS_PER_HALL);
      if (vase < 0) return;
      vis.flowers.set(o.id, { flower: o.flower, vase });
      this.rebuildBouquets(vis);
    } else if (o.kind === 'water') {
      const meshes = vis.waterMeshes, rack = table.waterRack;
      if (!meshes || !rack || vis.water.has(o.id)) return;
      const spot = this.freeSpot(vis.water.values(), rack.tiers.length * RACK_ROW);
      if (spot < 0) return;
      vis.water.set(o.id, { at, spot });
      const tier = rack.tiers[Math.floor(spot / RACK_ROW)], k = (spot % RACK_ROW) / (RACK_ROW - 1), z1 = (tier as { z1?: number }).z1 ?? tier.z;
      this.m.makeRotationY(spot * 2.1).scale(RACK_BOWL).setPosition(tier.x0 + (tier.x1 - tier.x0) * k, tier.y, tier.z + (z1 - tier.z) * k); // (each turned its own way: the glints differ)
      for (const mesh of meshes) mesh.setMatrixAt(spot, this.m), this.changed(mesh, vis.water.size);
    }
  }

  /** Instances moved: upload, re-bound, and draw the mesh only while it has something in it. */
  private changed(mesh: THREE.InstancedMesh, live: number) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.visible = live > 0;
  }

  /** Take an offering off its table (fruit or water whose hour is up). */
  private removeOffering(vis: TableVisual, id: string) {
    const f = vis.fruits.get(id), w = vis.water.get(id), table = vis.table;
    if (f && vis.fruitMesh) {
      vis.fruits.delete(id);
      vis.fruitMesh.setMatrixAt(f.spot, this.hidden(table.x, table.y, table.z));
      this.changed(vis.fruitMesh, vis.fruits.size);
    }
    if (w && vis.waterMeshes && table.waterRack) {
      vis.water.delete(id);
      const r = table.waterRack;
      for (const mesh of vis.waterMeshes) mesh.setMatrixAt(w.spot, this.hidden(r.x, r.y, r.z)), this.changed(mesh, vis.water.size);
    }
  }

  /** The bunches in the table's vases, made again (a handful of flowers: two meshes for the table). */
  private rebuildBouquets(vis: TableVisual) {
    for (const m of vis.bouquets) (this.ctx.scene.remove(m), m.geometry.dispose(), m.dispose());
    vis.bouquets = [];
    const vases = vis.table.vases;
    if (!vases?.length) return; // (no vases: the flowers are offered all the same, just not drawn)
    // a flower's spot fills the vases round-robin: spot % vases = its vase, spot / vases = which stem in it (up to
    // FLOWERS_PER_VASE). The stems make a dome: one in the middle, then rings of 6, 10 and 13 further out and a little
    // lower, so a vase fills out into a full arrangement as people add to it. Past the first ring only the blooms are
    // drawn (the leaves are hidden among them anyway): a full hall stays cheap.
    const n = vases.length, RINGS = [1, 6, 10, 13], RADII = [0, 0.035, 0.07, 0.1];
    const items = [...vis.flowers.values()].filter((f) => f.vase < n * FLOWERS_PER_VASE).map((f) => {
      const v = vases[f.vase % n], stem = Math.floor(f.vase / n);
      let ring = 0, i = stem;
      while (ring < RINGS.length - 1 && i >= RINGS[ring]) (i -= RINGS[ring]), ring++;
      const a = (i / RINGS[ring]) * Math.PI * 2 + (f.vase % n) * 0.7 + ring * 0.4, r = RADII[ring];
      return { kind: f.flower, x: v.x + Math.cos(a) * r, y: v.y + 0.02 - ring * 0.02, z: v.z + Math.sin(a) * r, yaw: (f.vase % n) * 2.4 + stem * 1.3, bloomOnly: ring >= 2 };
    });
    vis.bouquets = buildBouquets(items);
    const layers = (vis.fruitMesh ?? vis.waterMeshes?.[0])?.layers; // (on the hall's interior layer, like the rest of its table: see interiorCull)
    for (const m of vis.bouquets) (layers && m.layers.mask !== layers.mask && (m.layers.mask = layers.mask), this.ctx.scene.add(m));
  }

  private clearOfferings() {
    for (const vis of this.tables.values()) {
      for (const s of vis.sticks.values()) this.ctx.scene.remove(s.mesh);
      vis.sticks.clear();
      vis.order = [];
      for (const id of [...vis.fruits.keys(), ...vis.water.keys()]) this.removeOffering(vis, id);
      if (vis.flowers.size) vis.flowers.clear(), this.rebuildBouquets(vis);
    }
  }

  private ambientAcc = 0;

  update(dt: number) {
    const now = Date.now();
    this.updateRitual(dt);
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
    // Fruit and water whose hour is up, off the tables (checked every few seconds).
    if ((this.expireAcc += dt) > 5) {
      this.expireAcc = 0;
      for (const vis of this.tables.values()) {
        for (const [id, f] of vis.fruits) if (!offeringLive('fruit', now - f.at)) this.removeOffering(vis, id);
        for (const [id, w] of vis.water) if (!offeringLive('water', now - w.at)) this.removeOffering(vis, id);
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
