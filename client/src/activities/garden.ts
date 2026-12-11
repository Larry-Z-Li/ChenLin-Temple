import * as THREE from 'three';
import {
  FLOWER_BED_COLS, FLOWER_BED_ROWS, FLOWER_PICKS, FLOWER_PLUCK_MERIT, FRUIT_PICK_MERIT, FLOWER_PLANTS_PER_DAY, FLOWER_SEEDS_MAX, TREE_FRUIT, TREE_LIFE_MS, TREE_PLANTS_PER_DAY, TREE_SEEDS_MAX, WILT_PICK_MERIT, seedsMax,
  flowerPicksLeft, fruitLeft, isTreeSeed, plotGrowth, plotRipeIn, plotStage, plotWilting, seedCost, type GardenPlot, type Purse, type Seed,
} from '../../../shared/garden';
import { ALMOND_MAX, FLOWERS, FLOWERS_CARRY_MAX, FRUITS, HERBS, INVENTORY_MAX, type Flower, type Fruit } from '../../../shared/protocol';
import { FLOWER_GARDEN, FLOWER_PLOT_BEDS, FLOWER_PLOT_SPOTS, ORCHARD_TREES, SEED_HUT, TREE_PLOT_SPOTS } from '../config/layout';
import { cap, capText } from '../config/devCaps';
import { FRUIT_TYPES, fruitShape } from '../config/theme';
import type { WorldContext } from '../core/context';
import { glowTexture } from '../core/textures';
import { getLocale, onLocaleChange, t, type I18nKey } from '../i18n';
import type { NetClient } from '../net/netClient';
import type { LocalPlayer } from '../player/localPlayer';
import { account } from '../ui/account';
import { h } from '../ui/dom';
import type { Hud } from '../ui/hud';
import { flowerColour, flowerInstances } from '../world/flowerBeds';
import { buddhaHandGeometry } from '../world/buddhaHand';
import { fruitTreeParts } from '../world/vegetation';

/** A planting as kept here: `at`, when it was planted by this page's clock (now less its age as the server said it). */
interface Planted { k: Seed; by: string; at: number; day?: number; picked?: number }
interface Spot { id: string; x: number; y: number; z: number; tree: boolean }

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const seedName = (s: Seed, inSentence = false) => {
  const n = t((s === 'almond' ? 'fruit.almond' : isTreeSeed(s) ? FRUIT_TYPES[s].nameKey : `flower.${s}`) as I18nKey);
  return inSentence && getLocale() === 'en' ? n.toLowerCase() : n;
};
const ALMOND_HULL = 0x9aa56f;
const seedColour = (s: Seed) => (s === 'almond' ? ALMOND_HULL : isTreeSeed(s) ? FRUIT_TYPES[s].color : flowerColour(s));
/**
 * A copy of `src` that glows gold where its instance's `aWilt` is 1, by `uWilt` (set each frame: it breathes), as a
 * turning prayer wheel's drum does: for the plants in their last day. Its own shader patches kept (the flowers' sway,
 * the lamplight every lit material has), its program its own (one for all the flower kinds, as theirs is).
 */
function wiltGlowing(src: THREE.Material, uWilt: { value: number }) {
  const m = src.clone(), before = src.onBeforeCompile, key = src.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    before.call(m, sh, r);
    sh.uniforms.uWilt = uWilt;
    sh.vertexShader = 'attribute float aWilt;\nvarying float vWilt;\n' + sh.vertexShader.replace('void main() {', 'void main() {\n  vWilt = aWilt;');
    sh.fragmentShader = 'uniform float uWilt;\nvarying float vWilt;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight += vec3( 1.0, 0.77, 0.36 ) * vWilt * uWilt;\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = function (this: THREE.Material) {
    return `${key.call(this)}|wilt`;
  };
  return m;
}
/** A local run's preview (?wilt in the address): everything grown shows as in its last day, its glow and words, to see how it looks. Never in the live build. */
const MOCK_WILT = import.meta.env.DEV && /[?&]wilt\b/.test(location.search);
const inLastDay = (k: Seed, age: number) => (MOCK_WILT ? plotStage(k, age) === 'ripe' : plotWilting(k, age));
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
/** "5 h 12 min", "12 min". */
const span = (ms: number) => {
  const m = Math.max(1, Math.ceil(ms / 60_000));
  return m >= 60 ? t('garden.hm', { h: Math.floor(m / 60), m: m % 60 }) : t('garden.min', { m });
};
/** The big, bushy kinds stand one to a plot; the small ones in a clump of three. */
const SHRUBS = new Set<Seed>(['peony', 'camellia', 'hydrangea', 'azalea']);
const HERB_SET = new Set<string>(HERBS);
/** A planted tree, of the orchard's pruned tree: across, and up (a little slighter: eighty stand in the garden). */
const TREE_W = 0.85, TREE_H = 1;
const BLOSSOM = [0xf3dfe2, 0xf0d6dc, 0xf6e7e6, 0xecd3d6].map((c) => new THREE.Color(c));

/**
 * The planted gardens (shared/garden.ts): the flower garden's beds and the tree garden's plots grow what people plant.
 * Seeds are bought with merit at the seed hut (E there: the shop); stepping onto an empty plot lights it, and E opens
 * the seeds you hold to plant one. A flower blooms in twelve hours, a tree is grown in a day and bears ten fruit a day
 * for three. Over anyone's planting, its planter, what it is and how long till it's grown (grown: how many flowers or
 * fruit are left) stand in the air above it. A flower bears FLOWER_PICKS to pick, then it's gone. Anyone picks what's grown; its planter earns merit for it, told at once, or as they next come in.
 *
 * The server keeps the plots, the seeds held and the merit spent; this draws them: the garden's own flower plants,
 * instanced a kind (a plot's plants grow from a sprig to full size, in bloom when grown), pruned fruit trees that grow
 * from a whip, the day's fruit on them.
 */
export class Garden {
  /** Merit spent on seeds (what's left to spend: all earned, less this), and the seeds held. */
  spent = 0;
  seeds: Purse['seeds'] = {};
  /** Merit earned (your plants picked by others): the game adds it. */
  onMerit: (n: number) => void = () => {};
  /** What's spent changed: the game shows the merit left. */
  onPurse: () => void = () => {};

  private plots = new Map<string, Planted>();
  private mine = new Set<string>();
  private spots = new Map<string, Spot>();
  private near: Spot | null = null;
  private dirty = true;
  private nextRefresh = 0;
  private flowers = new Map<Seed, ReturnType<typeof flowerInstances>>();
  private wood: THREE.InstancedMesh;
  private crown: THREE.InstancedMesh;
  private fruit: THREE.InstancedMesh;
  /** 佛手 on the trees: their own shape (world/buddhaHand.ts), so their own mesh. */
  private hands: THREE.InstancedMesh;
  private greens: THREE.Color[];
  private ring: THREE.Mesh;
  private tag: HTMLElement;
  private tagText = '';
  private tagAt = 0;
  /** The plot the tag's words are about: another plot underfoot, they're written again at once (they lagged a second behind the tag) */
  private tagId = '';
  private panel: HTMLElement;
  private panelBody: HTMLElement;
  private panelTitle: HTMLElement;
  private mode: 'shop' | 'plant' | null = null;
  private plantSpot: Spot | null = null;
  private openedAt = new THREE.Vector3();
  /** A plot just emptied (its flower plucked), till the word of who plucked it comes: whose it was. */
  private gone = new Map<string, { by: string; mine: boolean; wilt: boolean }>();
  /** Plants in their last day: a faint gold halo over each (as a turning prayer wheel's), slowly breathing. */
  private wiltGlow: THREE.InstancedMesh;
  private wiltSize: THREE.InstancedBufferAttribute;
  private wiltMat: THREE.ShaderMaterial;
  /** And out of each, a soft column of gold light rising, fading as it goes up (seen across the garden, and from afar). */
  private wiltBeam: THREE.InstancedMesh;
  private beamMat: THREE.ShaderMaterial;
  /** How brightly the plants in their last day glow from within, now (breathing slowly). */
  private uWilt = { value: 0 };
  /** Gold motes of light rising from the plants in their last day, each on its own loop (drawn by the chip alone), and which plants they're for now. */
  private motes: THREE.Points;
  private moteMat: THREE.ShaderMaterial;
  private moteKey = '';
  /** Each planted mesh's source material's glowing copy (one copy for each). */
  private glowCopies = new Map<THREE.Material, THREE.Material>();
  /** Spirals of light rising where something was just picked. */
  private bursts: { points: THREE.Points; at: number; x: number; y: number; z: number; wide: number }[] = [];
  private burstMat = new THREE.PointsMaterial({ map: glowTexture(), size: 0.26, color: 0xffe0a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  /** What was just asked for, so its answer can be said. */
  private buying: Seed | null = null;

  constructor(private ctx: WorldContext, private net: NetClient, hud: Hud, private player: LocalPlayer, private camera: THREE.Camera, private merit: () => number, private carried: { inventory: Fruit[]; flowers: Flower[]; almond: number }) {
    const hAt = (x: number, z: number) => ctx.ground.heightAt(x, z);
    FLOWER_PLOT_SPOTS.forEach(({ x, z }, i) => this.spots.set(`f${i}`, { id: `f${i}`, x, y: hAt(x, z) + 0.07, z, tree: false }));
    TREE_PLOT_SPOTS.forEach(({ x, z }, i) => this.spots.set(`t${i}`, { id: `t${i}`, x, y: hAt(x, z), z, tree: true }));

    // the trees: wood and crown a plot, ten fruit a tree; all kept out of the static merge (they come and go)
    const parts = fruitTreeParts(), N = TREE_PLOT_SPOTS.length;
    this.greens = parts.greens;
    const dyn = <T extends THREE.Object3D>(o: T) => ((o.userData.dynamic = true), (o.frustumCulled = false), ctx.scene.add(o), o);
    this.wood = dyn(new THREE.InstancedMesh(parts.wood, parts.bark, N));
    this.crown = dyn(new THREE.InstancedMesh(parts.crown, parts.leaf, N));
    this.fruit = dyn(new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }), N * TREE_FRUIT));
    this.hands = dyn(new THREE.InstancedMesh(buddhaHandGeometry(0.12), this.fruit.material, N * TREE_FRUIT));
    for (const m of [this.wood, this.crown, this.fruit, this.hands]) {
      m.setColorAt(0, new THREE.Color(1, 1, 1));
      m.count = 0;
      m.castShadow = m.receiveShadow = true;
    }
    this.wood.name = 'planted-wood', this.crown.name = 'planted-crowns', this.fruit.name = 'planted-fruit', this.hands.name = 'planted-buddhahands';
    for (const m of [this.wood, this.crown, this.fruit, this.hands]) this.canGlow(m); // (in their last day they glow, as a prayer wheel does)

    // the plot underfoot, lit: a soft gold round lying on it
    this.ring = dyn(new THREE.Mesh(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffd98a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })));
    this.ring.visible = false;
    this.ring.renderOrder = 3;

    // plants in their last day: a faint halo each, the prayer wheels' glow (a quad facing you, drawn a little nearer
    // you so the leaves don't cut it square), its size per plant; one draw for all of them
    const quad = new THREE.PlaneGeometry(1, 1), NW = FLOWER_PLOT_SPOTS.length + TREE_PLOT_SPOTS.length;
    this.wiltSize = new THREE.InstancedBufferAttribute(new Float32Array(NW * 2), 2); // (size, how far nearer you)
    this.wiltSize.setUsage(THREE.DynamicDrawUsage);
    quad.setAttribute('aGlow', this.wiltSize);
    this.wiltMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: glowTexture() }, color: { value: new THREE.Color(0xffd27a) }, opacity: { value: 0.2 } },
      vertexShader: `attribute vec2 aGlow; varying vec2 vUv;
        void main() { vUv = uv; vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); mv.xy += position.xy * aGlow.x;
          mv.xyz *= 1.0 - min( 0.4, aGlow.y / max( -mv.z, 0.001 ) );
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 color; uniform float opacity; varying vec2 vUv;
        void main() { vec4 t = texture2D(map, vUv); gl_FragColor = vec4(color * t.rgb, t.a * opacity);\n #include <tonemapping_fragment>\n #include <colorspace_fragment>\n }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.wiltGlow = dyn(new THREE.InstancedMesh(quad, this.wiltMat, NW));
    this.wiltGlow.count = 0;
    this.wiltGlow.renderOrder = 4;
    this.wiltGlow.name = 'wilting-glow';
    // the column of light out of each: an open cone, a little wider at the top, scaled per plant (a tree's taller and
    // wider); bright where you look at it square and fading to its edges and upward, slow ripples climbing it (its
    // facing taken across only: stretched forty times its width, the cone's own slant turned it to face the sky)
    this.beamMat = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(1.0, 0.8, 0.42) }, uTime: { value: 0 }, uBreath: { value: 1 } },
      vertexShader: `varying float vH; varying vec3 vN; varying vec3 vV;
        void main() { vH = uv.y; vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * mat3(instanceMatrix) * normalize(vec3(normal.x, 0.0, normal.z))); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 color; uniform float uTime; uniform float uBreath; varying float vH; varying vec3 vN; varying vec3 vV;
        void main() { float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
          float a = edge * pow(1.0 - vH, 1.8) * smoothstep(0.0, 0.12, vH) * (0.85 + 0.15 * sin(uTime * 1.6 - vH * 10.0)) * uBreath;
          gl_FragColor = vec4(color * 1.4, a * 0.6);\n #include <colorspace_fragment>\n }`, // (not tone-mapped: that all but put it out)
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.wiltBeam = dyn(new THREE.InstancedMesh(new THREE.CylinderGeometry(1.5, 1, 1, 20, 1, true).translate(0, 0.5, 0), this.beamMat, NW));
    this.wiltBeam.count = 0;
    this.wiltBeam.renderOrder = 4;
    this.wiltBeam.name = 'wilting-beam';
    // and rising off them, motes of gold light: each goes up in a slow widening spiral and fades, and starts again
    // (where, how fast and how wide all set once per mote: the chip moves them, nothing is done for them each frame)
    this.moteMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: glowTexture() }, color: { value: new THREE.Color(1.0, 0.8, 0.42).multiplyScalar(1.5) }, uTime: { value: 0 }, uScale: { value: 400 } },
      vertexShader: `uniform float uTime; uniform float uScale; attribute vec4 aSeed; attribute vec3 aSpan; varying float vA;
        void main() {
          float life = fract(aSeed.x + uTime * aSeed.y);
          float ang = aSeed.w + life * 4.0 + uTime * 0.35;
          float r = aSpan.y * (0.3 + 0.7 * life) * (0.5 + 0.5 * aSeed.z);
          vec3 p = position + vec3(cos(ang) * r, life * aSpan.x, sin(ang) * r);
          vA = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.55, 1.0, life)) * (0.55 + 0.45 * aSeed.z);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = aSpan.z * (0.7 + 0.6 * aSeed.z) * (1.0 - 0.4 * life) * uScale / max(-mv.z, 0.1);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 color; varying float vA;
        void main() { vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(color * t.rgb, t.a * vA);\n #include <tonemapping_fragment>\n #include <colorspace_fragment>\n }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.motes = dyn(new THREE.Points(new THREE.BufferGeometry(), this.moteMat));
    this.motes.name = 'wilting-motes';
    this.motes.visible = false;
    this.motes.renderOrder = 4;
    const sizeAt = new THREE.Vector2();
    this.motes.onBeforeRender = (renderer) => void (this.moteMat.uniforms.uScale.value = renderer.getDrawingBufferSize(sizeAt).y / 2); // (as three sizes its points: by the picture's height)

    // what's planted here, in the air above it
    this.tag = h('div', { class: 'plot-tag hidden' });
    document.body.append(this.tag);

    // the shop, and the seeds held (one panel, two uses)
    this.panelTitle = h('div', { class: 'panel-title' });
    this.panelBody = h('div', { class: 'garden-list' });
    this.panel = h('aside', { class: 'panel garden-panel hidden' },
      h('div', { class: 'panel-head' }, this.panelTitle, h('button', { class: 'icon-btn', i18nTitle: 'common.close', onclick: () => this.show(null) }, '✕')),
      this.panelBody,
    );
    document.body.append(this.panel);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.mode) this.show(null); });
    onLocaleChange(() => { this.tagText = ''; if (this.mode) this.render(); });

    const self = this;
    ctx.interactions.add({
      id: 'garden-plot',
      get x() { return self.near?.x ?? 1e9; },
      get z() { return self.near?.z ?? 1e9; },
      radius: 2.2,
      prompt: () => {
        const s = this.near, pl = s && this.plots.get(s.id);
        if (!s || this.mode === 'plant') return null;
        if (!account.current) return { text: t('account.needed'), busy: true }; // (planting and picking are an account's)
        if (!pl) return { text: t(s.tree ? 'garden.plantTree' : 'garden.plantPrompt') };
        const age = Date.now() - pl.at;
        if (plotStage(pl.k, age) !== 'ripe') return null; // (still growing: the words over it say how long)
        const wilt = inLastDay(pl.k, age) ? ` · ${t('garden.wilting')}` : '';
        if (isTreeSeed(pl.k)) {
          if (fruitLeft({ ...pl, age }) <= 0) return { text: t('prompt.noRipe'), busy: true };
          if (pl.k === 'almond') return this.carried.almond >= cap(ALMOND_MAX) ? { text: t('pick.oneAlmond'), busy: true } : { text: t('prompt.pickAlmond') + wilt };
          if (this.carried.inventory.length >= cap(INVENTORY_MAX)) return { text: t('prompt.handsFull'), busy: true };
          return { text: t('prompt.pick', { fruit: seedName(pl.k) }) + wilt };
        }
        if (this.carried.flowers.length >= cap(FLOWERS_CARRY_MAX)) return { text: t('prompt.handsFull'), busy: true };
        return { text: t('prompt.pickFlower', { flower: seedName(pl.k, true) }) + wilt };
      },
      onInteract: () => {
        const s = this.near;
        if (!s) return;
        if (this.plots.has(s.id)) return net.harvest(s.id);
        this.plantSpot = s;
        this.show('plant');
      },
    });
    ctx.interactions.add({
      id: 'seed-hut', x: SEED_HUT.x + Math.sin(SEED_HUT.yaw) * 1.6, z: SEED_HUT.z + Math.cos(SEED_HUT.yaw) * 1.6, radius: 2.6,
      prompt: () => (this.mode === 'shop' ? null : !account.current ? { text: t('account.needed'), busy: true } : { text: t('seed.buyPrompt') }), // (buying seeds is an account's, as planting is)
      onInteract: () => { if (account.current) this.show('shop'); },
    });
    account.onChange(() => { if (!account.current && this.mode) this.show(null); }); // (signed out with the shop open: it shuts)

    net.on('welcome', (msg) => {
      this.plots.clear(), this.mine.clear();
      const now = Date.now();
      for (const p of msg.garden ?? []) this.take(p, now);
      this.setPurse(msg.purse ?? { seeds: {}, spent: 0 });
      this.dirty = true;
    });
    net.on('plot', (p, plot) => {
      if (!plot) {
        const old = this.plots.get(p);
        if (old) this.gone.set(p, { by: old.by, mine: this.mine.has(p), wilt: inLastDay(old.k, Date.now() - old.at) });
        this.plots.delete(p), this.mine.delete(p);
      } else {
        const fresh = !this.plots.has(p);
        this.take(plot, Date.now());
        if (plot.mine && fresh) {
          hud.toast(t(isTreeSeed(plot.k) ? 'garden.plantedTree' : 'garden.plantedFlower', { seed: seedName(plot.k) }), 4200);
          if (this.mode === 'plant') this.show(null);
        }
      }
      this.dirty = true;
      this.tagText = '';
    });
    // Picked: a spiral of light rises out of the earth there (for everyone who sees it), and the one who picked is told
    // who earns by it: the planter (unless it was their own).
    net.on('harvested', (p, seed, by) => {
      const s = this.spots.get(p), cur = this.plots.get(p), was = this.gone.get(p) ?? (cur ? { by: cur.by, mine: this.mine.has(p), wilt: inLastDay(cur.k, Date.now() - cur.at) } : null);
      this.gone.delete(p);
      if (s) this.burst(s);
      // (one message with "Picked …", offerings.ts: the toasts of the key 'pick' together)
      if (by === net.id && was && !was.mine) hud.toast(t('garden.willReceive', { name: was.by, n: isTreeSeed(seed) ? FRUIT_PICK_MERIT : FLOWER_PLUCK_MERIT }), 4200, false, 'pick');
      // (picked in its last day: a merit to the one who picked it, their own plant or another's)
      if (by === net.id && was?.wilt) this.onMerit(WILT_PICK_MERIT), hud.toast(t('garden.wiltPick', { n: WILT_PICK_MERIT }), 3200, false, 'pick');
    });
    net.on('purse', (purse) => {
      const b = this.buying;
      if (b && (purse.seeds[b] ?? 0) > (this.seeds[b] ?? 0)) hud.toast(t('seed.bought', { seed: seedName(b) }));
      this.buying = null;
      this.setPurse(purse);
    });
    net.on('gardenDenied', (reason) => {
      const bought = this.buying, trees = reason === 'held' ? !!bought && isTreeSeed(bought) : !!this.plantSpot?.tree; // (which kind's limit it was)
      this.buying = null;
      const text = reason === 'limit' ? t(trees ? 'garden.limitTreesDay' : 'garden.limitFlowersDay', { n: trees ? TREE_PLANTS_PER_DAY : FLOWER_PLANTS_PER_DAY })
        : reason === 'held' ? t(trees ? 'garden.heldMaxTrees' : 'garden.heldMaxFlowers', { n: trees ? TREE_SEEDS_MAX : FLOWER_SEEDS_MAX })
        : t(({ login: account.current ? 'account.relinking' : 'garden.login', merit: 'garden.noMerit', noSeed: 'garden.noSeed', taken: 'garden.taken', unripe: 'garden.unripe', gone: 'garden.gone', full: 'prompt.handsFull', busy: 'garden.busy', hour: 'garden.busy' } as const)[reason]); // ('hour': an older server's hourly limit, gone now)
      hud.toast(text, reason === 'login' || reason === 'limit' ? 4500 : 2800);
    });
    net.on('gardenNews', (flowers, fruit, live) => {
      const merit = flowers * FLOWER_PLUCK_MERIT + fruit * FRUIT_PICK_MERIT;
      if (merit <= 0) return;
      this.onMerit(merit);
      if (live) hud.toast(t(flowers ? 'garden.liveFlower' : 'garden.liveFruit', { n: merit }), 4200);
      else hud.toast(t(flowers && fruit ? 'garden.awayBoth' : flowers ? 'garden.awayFlowers' : 'garden.awayFruit', { flowers, fruit, n: merit }), 9000);
      net.gardenAck(flowers, fruit);
    });
  }

  private take(p: GardenPlot, now: number) {
    if (!this.spots.has(p.p)) return;
    this.plots.set(p.p, { k: p.k, by: p.by, at: now - p.age, day: p.day, picked: p.picked });
    if (p.mine) this.mine.add(p.p);
  }
  private setPurse(purse: Purse) {
    this.seeds = { ...purse.seeds };
    this.spent = purse.spent;
    this.onPurse();
    if (this.mode) this.render();
  }

  // ---------- the panel: the seed hut's shop, or the seeds you hold (to plant one)

  private show(mode: 'shop' | 'plant' | null) {
    this.mode = mode;
    this.panel.classList.toggle('hidden', !mode);
    if (!mode) return;
    this.openedAt.copy(this.player.pos);
    this.render();
    this.panelBody.scrollTop = 0; // (opened afresh: from the top)
  }
  /** The seeds-held line, its two counts ("0/3") picked out in gold so they read at a glance (red once that kind is full). */
  private holding(flowers: number, trees: number): (string | HTMLElement)[] {
    const F = '\u0001', T = '\u0002';
    const frac = (n: number, max: number) => h('span', { class: n >= max ? 'seed-frac full' : 'seed-frac' }, `${n}/${capText(max)}`);
    return t('seed.holding', { fheld: F, theld: T, fday: FLOWER_PLANTS_PER_DAY, tday: TREE_PLANTS_PER_DAY })
      .split(/(\u0001|\u0002)/).filter(Boolean)
      .map((part) => part === F ? frac(flowers, cap(FLOWER_SEEDS_MAX)) : part === T ? frac(trees, cap(TREE_SEEDS_MAX)) : part);
  }
  /** The card drawn again (a seed bought, merit changed, a language picked): where it was scrolled to is kept. */
  private render() {
    const top = this.panelBody.scrollTop;
    this.fill();
    this.panelBody.scrollTop = top;
  }
  private fill() {
    const body = this.panelBody, left = this.merit() - this.spent;
    body.replaceChildren();
    const dot = (s: Seed) => h('span', { class: 'fruit-dot', style: `background:${hex(seedColour(s))}` });
    if (this.mode === 'shop') {
      this.panelTitle.textContent = t('seed.hut');
      /** Seeds held of one kind: tree seeds all together, or flower seeds all together. */
      const heldOf = (trees: boolean) => (Object.entries(this.seeds) as [Seed, number][]).reduce((sum, [k, n]) => sum + (isTreeSeed(k) === trees ? n ?? 0 : 0), 0);
      body.append(h('div', { class: 'garden-balance' }, t('seed.balance', { n: left.toLocaleString() })),
        h('div', { class: 'garden-note garden-holding' }, ...this.holding(heldOf(false), heldOf(true))));
      const group = (title: I18nKey, note: I18nKey, list: readonly Seed[]) => {
        body.append(h('div', { class: 'garden-group' }, t(title)), h('div', { class: 'garden-note' }, t(note)));
        for (const s of list) {
          const cost = seedCost(s), held = this.seeds[s] ?? 0;
          body.append(h('div', { class: 'seed-row' }, dot(s), h('span', { class: 'seed-name' }, seedName(s)), h('span', { class: 'seed-held' }, held ? `×${held}` : ''),
            h('button', { class: 'seed-buy', disabled: left < cost || heldOf(isTreeSeed(s)) >= cap(seedsMax(s)) ? '' : undefined, onclick: () => { this.buying = s; this.net.seedBuy(s, 1, this.merit()); } }, t('seed.buy', { n: cost }))));
        }
      };
      group('seed.flowers', 'seed.flowerNote', FLOWERS.filter((f) => !HERB_SET.has(f)));
      group('seed.herbs', 'seed.flowerNote', HERBS);
      group('seed.trees', 'seed.treeNote', FRUITS);
      group('seed.almondGroup', 'seed.almondNote', ['almond']); // (its own kind: not for the tables, for the perfume hut)
      return;
    }
    const tree = !!this.plantSpot?.tree, held = (Object.entries(this.seeds) as [Seed, number][]).filter(([s, n]) => n > 0 && isTreeSeed(s) === tree);
    this.panelTitle.textContent = t(tree ? 'garden.plantTree' : 'garden.plantPrompt');
    if (!held.length) return void body.append(h('div', { class: 'garden-note' }, t('garden.noSeeds')));
    body.append(h('div', { class: 'garden-note' }, t(tree ? 'seed.treeNote' : 'seed.flowerNote')));
    for (const [s, n] of held) {
      body.append(h('button', { class: 'seed-row seed-pick', onclick: () => this.plantSpot && this.net.plant(this.plantSpot.id, s) }, dot(s), h('span', { class: 'seed-name' }, seedName(s)), h('span', { class: 'seed-held' }, `×${n}`)));
    }
  }

  /** A spiral of lights out of the dirt at a plot (a flower plucked); for a fruit picked off a tree, a few lights winding once up its trunk. */
  private burst(s: Spot) {
    const N = s.tree ? 14 : 42, geo = new THREE.BufferGeometry() // (a tree's: a few lights round its trunk, a quieter thing)
     .setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 3).fill(-9999), 3));
    const points = new THREE.Points(geo, this.burstMat);
    points.frustumCulled = false;
    points.userData.dynamic = true;
    points.renderOrder = 4;
    this.ctx.scene.add(points);
    this.bursts.push({ points, at: performance.now(), x: s.x, y: s.y, z: s.z, wide: s.tree ? 0 : 1 });
    if (this.bursts.length > 12) this.endBurst(0);
  }
  private endBurst(i: number) {
    const [b] = this.bursts.splice(i, 1);
    this.ctx.scene.remove(b.points);
    b.points.geometry.dispose();
  }
  private updateBursts() {
    const now = performance.now(), LIFE = 2.2;
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i], age = (now - b.at) / 1000;
      if (age > LIFE) { this.endBurst(i); continue; }
      const pos = b.points.geometry.attributes.position as THREE.BufferAttribute, N = pos.count;
      for (let k = 0; k < N; k++) {
        // two strands winding up round the plot, each light setting out a little after the one before, widening and thinning as it rises
        const tt = age * 1.25 - (k / N) * 1.1;
        if (tt < 0 || tt > 1.5) { pos.setXYZ(k, 0, -9999, 0); continue; }
        const tree = b.wide === 0, a = tt * (tree ? 4.5 : 7.5) + (k % 2) * Math.PI + k * 0.05, r = tree ? 0.42 + 0.1 * tt : 0.22 + 0.3 * tt;
        pos.setXYZ(k, b.x + Math.cos(a) * r, b.y + (tree ? 0.5 + tt * 0.9 : 0.05 + tt * 1.5), b.z + Math.sin(a) * r);
      }
      pos.needsUpdate = true;
    }
  }

  // ---------- each frame

  update(_dt: number) {
    const now = Date.now(), p = this.player.pos;
    this.near = this.player.mode === 'free' ? this.spotAt(p.x, p.z) : null;
    if (this.mode && (Math.hypot(p.x - this.openedAt.x, p.z - this.openedAt.z) > 2.5 || (this.mode === 'plant' && this.plantSpot && this.plots.has(this.plantSpot.id)))) this.show(null);

    // the plot underfoot: lit when empty; what's planted said over it
    const s = this.near, pl = s && this.plots.get(s.id);
    this.ring.visible = !!s && !pl;
    if (s && !pl) {
      const r = (s.tree ? 1.6 : 0.75) * (1 + Math.sin(now / 260) * 0.06);
      this.ring.position.set(s.x, s.y + (s.tree ? 0.2 : 0.09), s.z);
      this.ring.scale.set(r, 1, r);
    }
    if (s && pl) {
      if (now - this.tagAt > 1000 || !this.tagText || s.id !== this.tagId) {
        this.tagAt = now;
        this.tagId = s.id;
        const text = this.describe(s.id, pl, now);
        if (text !== this.tagText) {
          this.tagText = text;
          const wilt = t('garden.wilting');
          this.tag.replaceChildren(...text.split('\n').map((line, i) => h('div', { class: !i ? 'plot-tag-name' : line === wilt ? 'plot-tag-sub plot-tag-wilt' : 'plot-tag-sub' }, line))); // ("about to wither" in gold, glowing)
        }
      }
      const v = new THREE.Vector3(s.x, s.y + (s.tree ? 1.9 : 0.95), s.z).project(this.camera);
      const on = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      this.tag.classList.toggle('hidden', !on);
      if (on) this.tag.style.transform = `translate(-50%, -100%) translate(${((v.x + 1) / 2) * innerWidth}px, ${((1 - v.y) / 2) * innerHeight}px)`;
    } else if (!this.tag.classList.contains('hidden')) this.tag.classList.add('hidden'), (this.tagText = '');

    if (this.bursts.length) this.updateBursts();
    if (this.wiltGlow.count) this.wiltMat.uniforms.opacity.value = 0.17 + 0.07 * Math.sin(now / 900); // (breathing slowly, faint)
    if (this.wiltBeam.count) this.beamMat.uniforms.uTime.value = (now % 3_600_000) / 1000, (this.beamMat.uniforms.uBreath.value = 0.85 + 0.15 * Math.sin(now / 900)); // (with them)
    if (this.motes.visible) this.moteMat.uniforms.uTime.value = (now % 3_600_000) / 1000;
    this.uWilt.value = this.wiltGlow.count ? 0.24 + 0.1 * Math.sin(now / 900) : 0; // (and the plants themselves, lit from within as a turning prayer wheel is)
    if (this.dirty || now >= this.nextRefresh) this.refresh(now);
  }

  /** The plot at (x, z): the flower bed's plot you stand on, or the tree plot within a couple of steps. */
  private spotAt(x: number, z: number): Spot | null {
    const G = FLOWER_GARDEN, T = ORCHARD_TREES;
    if (x > G.minX && x < G.maxX && z > G.minZ && z < G.maxZ) {
      for (let b = 0; b < FLOWER_PLOT_BEDS.length; b++) {
        const r = FLOWER_PLOT_BEDS[b];
        if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
        const c = Math.min(FLOWER_BED_COLS - 1, Math.floor(((x - r.minX) / (r.maxX - r.minX)) * FLOWER_BED_COLS)), row = Math.min(FLOWER_BED_ROWS - 1, Math.floor(((z - r.minZ) / (r.maxZ - r.minZ)) * FLOWER_BED_ROWS));
        return this.spots.get(`f${b * FLOWER_BED_COLS * FLOWER_BED_ROWS + row * FLOWER_BED_COLS + c}`) ?? null;
      }
      return null;
    }
    if (x < T.minX - 2.5 || x > T.maxX + 2.5 || z < T.minZ - 2.5 || z > T.maxZ + 2.5) return null;
    let best: Spot | null = null, bd = 1.7 * 1.7;
    for (let i = 0; i < TREE_PLOT_SPOTS.length; i++) {
      const s = this.spots.get(`t${i}`)!, d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d < bd) (bd = d), (best = s);
    }
    return best;
  }

  private describe(id: string, pl: Planted, now: number) {
    const age = now - pl.at, stage = plotStage(pl.k, age), tree = isTreeSeed(pl.k);
    const who = this.mine.has(id) ? t('garden.tagYours', { plant: seedName(pl.k) }) : t('garden.tagBy', { name: pl.by, plant: seedName(pl.k) });
    if (stage === 'growing') return `${who}\n${t(tree ? 'garden.grownIn' : 'garden.bloomsIn', { time: span(plotRipeIn(pl.k, age)) })}`;
    const wilt = inLastDay(pl.k, age) ? `\n${t('garden.wilting')}` : '';
    if (!tree) return `${who}\n${t('garden.flowersLeft', { n: flowerPicksLeft({ ...pl, age }), max: FLOWER_PICKS })}${wilt}`;
    const left = fruitLeft({ ...pl, age });
    return `${who}\n${left > 0 ? t('garden.fruitLeft', { n: left }) + wilt : t('garden.noFruitToday')}`;
  }

  /** `mesh` made able to glow plant by plant (its own copy of the geometry's points list, with `aWilt`, and the glowing material). */
  private canGlow(mesh: THREE.InstancedMesh) {
    const src = mesh.geometry, g = new THREE.BufferGeometry();
    for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
    if (src.index) g.setIndex(src.index);
    g.boundingSphere = src.boundingSphere, g.boundingBox = src.boundingBox;
    const a = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count), 1);
    a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aWilt', a);
    mesh.geometry = g;
    const m = mesh.material as THREE.Material;
    mesh.material = this.glowCopies.get(m) ?? this.glowCopies.set(m, wiltGlowing(m, this.uWilt)).get(m)!;
    return mesh;
  }
  private static wiltOf(mesh: THREE.InstancedMesh) {
    return mesh.geometry.getAttribute('aWilt') as THREE.InstancedBufferAttribute;
  }

  /** The motes for these plants (built again only when which plants they are changes): a tree's from its crown, higher and wider; a flower's from its blooms. */
  private setMotes(at: { s: Spot; tree: boolean }[]) {
    const key = at.map((a) => a.s.id).join(',');
    if (key === this.moteKey) return;
    this.moteKey = key;
    const old = this.motes.geometry;
    const n = at.reduce((k, a) => k + (a.tree ? 34 : 12), 0), pos = new Float32Array(n * 3), seed = new Float32Array(n * 4), span = new Float32Array(n * 3);
    let i = 0;
    for (const { s, tree } of at) {
      for (let k = 0, m = tree ? 34 : 12; k < m; k++, i++) {
        const r = hash(i * 7.1 + s.x) * (tree ? 1.1 : 0.25), a = hash(i * 3.3 + s.z) * 6.283;
        pos.set([s.x + Math.cos(a) * r, s.y + (tree ? 1.3 + hash(i * 1.7) * 1.4 : 0.1 + hash(i * 1.7) * 0.25), s.z + Math.sin(a) * r], i * 3);
        seed.set([hash(i * 5.9), 1 / (tree ? 4.5 + hash(i * 2.3) * 3 : 3 + hash(i * 2.3) * 2), hash(i * 9.7), a], i * 4);
        span.set(tree ? [2.6, 0.9, 0.16] : [1.3, 0.3, 0.1], i * 3); // (how high, how wide its spiral, how big (m))
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    g.setAttribute('aSpan', new THREE.BufferAttribute(span, 3));
    this.motes.geometry = g;
    this.motes.visible = n > 0;
    old.dispose();
  }

  /** Draw what's planted as it stands now (after any change, and every 20 s: things grow). */
  private refresh(now: number) {
    this.dirty = false;
    this.nextRefresh = now + 20_000;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    const counts = new Map<Seed, [number, number]>();
    let trees = 0, fruit = 0, hands = 0, wilting = 0;
    const moteAt: { s: Spot; tree: boolean }[] = [];
    for (const [id, pl] of this.plots) {
      const s = this.spots.get(id);
      if (!s) continue;
      const age = now - pl.at, stage = plotStage(pl.k, age), g = plotGrowth(pl.k, age), n = Number(id.slice(1));
      if (stage === 'over') continue; // (the server takes it out within the half-minute)
      const glow = inLastDay(pl.k, age) && (!isTreeSeed(pl.k) || fruitLeft({ ...pl, age }) > 0) ? 1 : 0; // (in its last day, and still something to pick: it glows)
      if (glow) {
        const tr = isTreeSeed(pl.k);
        moteAt.push({ s, tree: tr });
        this.wiltGlow.setMatrixAt(wilting, m.makeTranslation(s.x, s.y + (tr ? 2.4 * TREE_H : 0.32), s.z));
        this.wiltSize.setXY(wilting, tr ? 3.4 * TREE_W : 1.1, tr ? 1.5 : 0.45);
        this.wiltBeam.setMatrixAt(wilting, m.makeScale(tr ? 0.6 : 0.18, tr ? 10 : 4.2, tr ? 0.6 : 0.18).setPosition(s.x, s.y, s.z)); // (out of the earth it grows from)
        wilting++;
      }
      if (isTreeSeed(pl.k)) {
        // a whip that thickens and rises into the pruned tree; in its last hours its leaves turn
        const k = 0.14 + 0.86 * g * g * (3 - 2 * g), yaw = hash(n + 7) * 6.28;
        m.compose(pos.set(s.x, s.y - 0.05, s.z), q.setFromAxisAngle(up, yaw), sc.set(k * TREE_W, k * TREE_H, k * TREE_W));
        this.wood.setMatrixAt(trees, m);
        this.crown.setMatrixAt(trees, m);
        Garden.wiltOf(this.wood).setX(trees, glow), Garden.wiltOf(this.crown).setX(trees, glow);
        const last = THREE.MathUtils.smoothstep(age, TREE_LIFE_MS - 8 * 3600_000, TREE_LIFE_MS);
        // (an almond tree under its pale blossom, as the orchard's own almonds stood)
        this.crown.setColorAt(trees, col.copy(pl.k === 'almond' ? BLOSSOM[n % BLOSSOM.length] : this.greens[n % this.greens.length]).lerp(new THREE.Color(0xb08a3c), last * 0.8));
        trees++;
        const left = fruitLeft({ ...pl, age }), [fx, fy, fz] = pl.k === 'almond' ? [1, 1, 1] : fruitShape(pl.k); // (the small fruit small, a mango long)
        const hand = pl.k === 'buddhahand';
        for (let i = 0; i < left; i++) {
          const a = hash(n * 31 + i * 7.3) * 6.28, e = -0.4 + hash(n * 17 + i * 3.1) * 1.0;
          if (hand) m.makeRotationY(hash(n * 43 + i * 5.7) * 6.28); // (each hanging its own way round)
          else m.makeScale(fx, fy, fz);
          m.setPosition(s.x + Math.cos(a) * Math.cos(e) * 1.45 * TREE_W, s.y + (2.55 + Math.sin(e) * 1.2) * TREE_H, s.z + Math.sin(a) * Math.cos(e) * 1.45 * TREE_W);
          const mesh = hand ? this.hands : this.fruit, at = hand ? hands++ : fruit++;
          mesh.setMatrixAt(at, m);
          mesh.setColorAt(at, col.set(seedColour(pl.k)));
          Garden.wiltOf(mesh).setX(at, glow);
        }
        continue;
      }
      let set = this.flowers.get(pl.k);
      if (!set) {
        this.flowers.set(pl.k, (set = flowerInstances(this.ctx, pl.k, FLOWER_PLOT_SPOTS.length * 3)));
        for (const m of set.meshes) this.canGlow(m);
        this.ctx.scene.add(...set.meshes);
      }
      const c = counts.get(pl.k) ?? counts.set(pl.k, [0, 0]).get(pl.k)!;
      // (a clump's plants lose their blooms one by one as its flowers are picked; a bush keeps its own till the last)
      const many = SHRUBS.has(pl.k) ? 1 : 3, grown = 0.2 + 0.8 * g, inBloom = Math.ceil((many * flowerPicksLeft({ ...pl, age })) / FLOWER_PICKS);
      for (let j = 0; j < many; j++) {
        const a = hash(n * 3) * 6.28 + j * 2.1, r = many === 1 ? 0 : 0.2, k = (0.85 + hash(n * 5 + j * 11) * 0.3) * grown * (many === 1 ? 1 : 1.3);
        m.compose(pos.set(s.x + Math.cos(a) * r, s.y, s.z + Math.sin(a) * r), q.setFromAxisAngle(up, hash(n * 13 + j) * 6.28), sc.set(k, k, k));
        const [blooms, leaves] = set.meshes;
        leaves.setMatrixAt(c[1], m);
        leaves.setColorAt(c[1], col.set(set.greens[Math.floor(hash(n * 19 + j) * set.greens.length)]));
        Garden.wiltOf(leaves).setX(c[1], glow);
        c[1]++;
        if (j >= inBloom) continue;
        blooms.setMatrixAt(c[0], m);
        blooms.setColorAt(c[0], col.set(set.blooms[Math.floor(hash(n * 23) * Math.min(3, set.blooms.length))])); // (a plot's plants one colour, of the kind's commonest three)
        Garden.wiltOf(blooms).setX(c[0], glow);
        c[0]++;
      }
    }
    const done = (mesh: THREE.InstancedMesh, n: number) => {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      const w = Garden.wiltOf(mesh);
      if (w) w.needsUpdate = true;
    };
    for (const [kind, set] of this.flowers) {
      const c = counts.get(kind) ?? [0, 0];
      done(set.meshes[0], c[0]), done(set.meshes[1], c[1]);
    }
    done(this.wood, trees), done(this.crown, trees), done(this.fruit, fruit), done(this.hands, hands), done(this.wiltGlow, wilting), done(this.wiltBeam, wilting);
    this.setMotes(moteAt);
    this.wiltSize.needsUpdate = true;
  }
}
