import { account } from '../ui/account';
import * as THREE from 'three';
import { PERFUME_CARRY_MAX, type Flower } from '../../../shared/protocol';
import { beadClick, pour as pourSound, whoosh, woodFish } from '../audio/sfx';
import { MORTAR, PESTLE_REST, mortarFloor, mortarInner, type PerfumeStation } from '../buildings/hut';
import { cap } from '../config/devCaps';
import { ALMOND_TREES } from '../config/layout';
import type { WorldContext } from '../core/context';
import { softShadowMaterial } from '../core/textures';
import { t, type I18nKey } from '../i18n';
import type { NetClient } from '../net/netClient';
import type { LocalPlayer } from '../player/localPlayer';
import { h } from '../ui/dom';
import type { Hud } from '../ui/hud';
import { flowerColour } from '../world/flowerBeds';
import type { Offerings } from './offerings';
import { perfumeBottleKit } from './perfumeKit';

/**
 * The steps of making a bottle of perfume, in order. 1 the almond goes in (yours is taken then), 2 it's crushed (E,
 * quickly), 3 the crushed almond is strained out (its oil is left), 4 a flower goes in (one of yours, taken then), 5
 * it's crushed, 6 strained (the scented oil is left), 7 it's poured into a bottle: yours.
 */
type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7;
const CRUSH = new Set<Step>([2, 5]);
/** Crushing: each press adds this much of the whole; it slips back this much a second if you stop. */
const PRESS = 0.085, SLIP = 0.1;
/** Seconds a straining, and the bottling (the pour, the stopper in, the bottle off to you), take. */
const STRAIN_S = 0.9, BOTTLE_S = 4.2;
/** The bottling's parts, as shares of BOTTLE_S: the pour till POUR_END, the stopper lifted over and pushed in over SEAL, the bottle off toward you from FLY. */
const POUR_END = 0.58, SEAL = [0.62, 0.8] as const, FLY = 0.85;
/** The stopper set down on the counter beside the bottle (behind it, the mortar's side: clear of the bowl as it's tipped), at the bottle's scale, its collar's foot on the counter. */
const CAP_REST = new THREE.Vector3(-0.041, -0.062, -0.065);
/** The pour: the bowl's lip on the bottle's side (about the mortar's foot), where it's held over the bottle's mouth, and how far it's tipped. */
const LIP = new THREE.Vector3(0.145, 0.138, 0), OVER = new THREE.Vector3(0.226, 0.165, 0.04), TIP = 1.4;
/** What the view keeps in sight at a mortar (about its foot): the bowl, the bottle beside it and the bowl tipped over it, a ball this wide. */
const VIEW_C = new THREE.Vector3(0.03, 0.22, -0.02), VIEW_R = 0.22, VIEW_UP = 0.96; // (looked down on at 55°; measured to fit a phone upright and on its side, and a computer, above the card)
const smooth = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const OIL = new THREE.Color(0xe8c765);

/**
 * 製香: the perfume hut's three mortars (a person at each: the server's word), and the almond trees an almond is picked
 * from (one in the hand at a time).
 *
 * At a mortar the view closes in on it, and a card shows the seven steps: put in the almond, crush it (E, quickly),
 * strain, put in a flower, crush it, strain, pour into a bottle. What goes in is taken from you as it goes in. Q starts
 * over at any point, and what was in the mortar is lost. Leaving doesn't lose it: what you were making is yours (the
 * server's word too), and is there, at the step you left it, at whichever mortar you step back up to. The bottle joins
 * what you carry, to be offered on a hall's table (offerings.ts).
 */
export class Perfume {
  /** Who is at each mortar (null: free). */
  private at: (string | null)[] = [];
  /** The mortar you're at (-1: none), the one you've asked for and not heard back about, and the step you're on. */
  private mine = -1;
  private asked = -1;
  private step: Step = 1;
  /** Crushing: how far along (0–1). Straining and bottling: seconds into it (-1: not begun). */
  private crushed = 0;
  private busyFor = -1;
  /** Waiting on the server for the almond, or the flower, to go in. */
  private waiting = false;
  private flower: Flower | null = null;
  private pound = 0;
  private card: HTMLElement;
  private stepsEl: HTMLElement;
  private actBtn: HTMLButtonElement;
  private hintEl: HTMLElement;
  private barEl: HTMLElement;
  private shown = '';
  // what's in the mortar, close up
  private scene = new THREE.Group();
  private pestle: THREE.Mesh;
  private almond: THREE.Mesh;
  private bits: THREE.InstancedMesh;
  private petals: THREE.InstancedMesh;
  private liquid: THREE.Mesh;
  private shade: THREE.Mesh;
  private bottle: THREE.Group;
  private bottleGlass: THREE.MeshStandardMaterial;
  private bottleCap: THREE.Mesh;
  private underBottle: THREE.Mesh;
  /** This bottling's stopper heard going in, and the bottle heard going off (each once). */
  private sealed = false;
  private flown = false;
  /** The pour: the bowl tipped about its lip (`tip`, at the lip) over the bottle, and the stream of perfume from the lip into it. */
  private tip = new THREE.Group();
  private tipBowl = new THREE.Group();
  private bowlCopy: THREE.Mesh | null = null;
  private stream: THREE.Mesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private tint = new THREE.Color();
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camFresh = false;
  private v2 = new THREE.Vector3();
  /** How much of the screen the card covers from the bottom (measured now and then), and the view's tilt to keep clear of it. */
  private cover = 0;
  private coverIn = 0;
  private lean = 0;
  /** Called as you step up to a mortar (put away beads, stop circling…). */
  onStart: () => void = () => {};

  constructor(private ctx: WorldContext, private net: NetClient, private player: LocalPlayer, private hud: Hud, private offerings: Offerings, private stations: PerfumeStation[], ui: HTMLElement) {
    // ---- the almond trees: an almond from any, one in the hand at a time
    ALMOND_TREES.forEach((tree, i) => ctx.interactions.add({
      id: `almond-tree-${i}`, x: tree.x, z: tree.z, radius: 1.9,
      prompt: () => (this.offerings.almond ? { text: t('prompt.holdingAlmond'), busy: true } : { text: t('prompt.pickAlmond') }),
      onInteract: () => net.pickAlmond(),
    }));
    // ---- the mortars: one person at each
    this.at = stations.map(() => null);
    stations.forEach((st, i) => ctx.interactions.add({
      id: `perfume-mortar-${i}`, x: st.x, z: st.z, radius: 0.75,
      prompt: () => (this.active ? null : !account.current ? { text: t('account.needed'), busy: true } : this.at[i] && this.at[i] !== net.id ? { text: t('prompt.mortarBusy'), busy: true } : this.offerings.perfume >= cap(PERFUME_CARRY_MAX) ? { text: t('perfume.full'), busy: true } : { text: t('prompt.makePerfume') }), // (as many bottles carried as may be: no pestle till some are offered)
      onInteract: () => this.ask(i),
    }));
    net.on('welcome', (msg) => {
      this.at = stations.map((_, i) => msg.mortars?.[i] ?? null);
      if (this.mine >= 0) this.leave(false); // (a connection made again: the new one isn't at a mortar,
      this.clear(); // and has nothing in one)
      this.asked = -1;
    });
    net.on('mortar', (n, by) => {
      this.at[n] = by;
      if (n !== this.asked) return;
      this.asked = -1;
      if (by === net.id) this.begin(n);
      else hud.toast(t('prompt.mortarBusy'));
    });
    net.on('perfumeStage', (stage, flower) => this.onStage(stage, flower));
    net.on('perfume', (n) => {
      if (this.mine >= 0 && this.step === 7 && this.busyFor < 0 && n > 0) hud.toast(t('perfume.done'));
    });

    // ---- the card: the steps, what to do now, and the ways out
    this.stepsEl = h('ol', { class: 'perfume-steps' });
    this.actBtn = h('button', { class: 'primary-btn perfume-act', onclick: () => this.act() }) as HTMLButtonElement;
    this.barEl = h('div', { class: 'perfume-bar' }, h('div', {}));
    this.hintEl = h('div', { class: 'perfume-hint' });
    this.card = h('div', { class: 'panel perfume-card hidden' },
      h('div', { class: 'perfume-title', i18n: 'perfume.title' }),
      h('div', { class: 'perfume-needs', i18n: 'perfume.needs' }), // (what a bottle takes, said at the top)
      this.stepsEl, this.barEl, this.actBtn, this.hintEl,
      h('div', { class: 'perfume-ways' },
        h('button', { class: 'icon-btn', onclick: () => this.restart() }, h('kbd', {}, 'Q'), h('span', { i18n: 'perfume.restart' })),
        h('button', { class: 'icon-btn', onclick: () => this.leave() }, h('kbd', {}, 'Esc'), h('span', { i18n: 'perfume.leave' }))));
    ui.append(this.card);

    // ---- what's in the mortar (made now, hidden, so its shaders compile with the rest at the start)
    const pestle = (this.pestle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.03, 0.3, 10).translate(0, 0.15, 0), new THREE.MeshStandardMaterial({ color: 0x6b4526, roughness: 0.7 })));
    this.almond = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8).scale(0.8, 0.6, 1.3), new THREE.MeshStandardMaterial({ color: 0xc9a56d, roughness: 0.8 }));
    this.bits = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.011, 0), new THREE.MeshStandardMaterial({ color: 0xd8b987, roughness: 0.9, flatShading: true }), 14);
    this.petals = new THREE.InstancedMesh(new THREE.SphereGeometry(0.022, 6, 4).scale(1, 0.16, 0.7), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), 12);
    this.liquid = new THREE.Mesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: OIL.clone(), roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.9 }));
    const kit = perfumeBottleKit();
    this.bottleGlass = kit.glassMat.clone();
    this.bottle = new THREE.Group();
    this.bottleCap = new THREE.Mesh(kit.cap, kit.goldMat);
    this.bottle.add(new THREE.Mesh(kit.glass, this.bottleGlass), this.bottleCap);
    this.bottle.scale.setScalar(1.7);
    // (the pestle's shadow on what's in the bowl, and the bottle's on the counter: soft dark rounds, as under the mortar)
    const round = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shade = new THREE.Mesh(round, softShadowMaterial(0.4));
    this.shade.renderOrder = 2; // (over the oil, which is see-through too)
    const underBottle = (this.underBottle = new THREE.Mesh(round, softShadowMaterial(0.45)));
    underBottle.scale.setScalar(0.085);
    underBottle.position.y = 0.0015;
    this.bottle.add(underBottle);
    // the pour: a copy of the counter's bowl (that one put out of sight meanwhile), turned about its lip over the bottle,
    // the oil in it; and the perfume running from the lip into the bottle's mouth
    const stone = stations[0]?.bowl;
    if (stone) this.tipBowl.add((this.bowlCopy = new THREE.Mesh(stone.geometry, stone.material)));
    this.tipBowl.position.set(-LIP.x, -LIP.y, -LIP.z);
    this.tipBowl.add(this.liquid);
    this.tip.add(this.tipBowl);
    this.tip.position.copy(LIP);
    this.stream = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.006, 1, 8, 1, true).translate(0, -0.5, 0), new THREE.MeshStandardMaterial({ color: OIL.clone(), roughness: 0.15, transparent: true, opacity: 0.85 }));
    this.stream.visible = false;
    this.scene.add(pestle, this.almond, this.bits, this.petals, this.tip, this.stream, this.shade, this.bottle);
    this.scene.visible = false;
    ctx.scene.add(this.scene);
  }

  /** At a mortar, making perfume (the view is on it; you're held there until you leave). */
  get active() {
    return this.mine >= 0;
  }

  private ask(i: number) {
    if (this.active || this.asked >= 0 || this.player.mode !== 'free') return;
    this.asked = i;
    this.net.mortar(i, true);
    setTimeout(() => this.asked === i && (this.asked = -1), 4000); // (no answer: ask again when you like)
  }

  private begin(i: number) {
    const st = this.stations[i];
    this.onStart();
    this.mine = i;
    this.player.anchor(st.x, this.ctx.ground.heightAt(st.x, st.z), st.z, st.yaw, 'ritual', 'reach');
    this.ctx.interactions.enabled = false;
    this.scene.position.copy(st.mortar);
    this.scene.position.y -= MORTAR.rim; // (what's drawn in it is measured from its foot on the counter: see draw)
    this.scene.rotation.y = st.yaw;
    this.scene.visible = true;
    this.scene.updateMatrixWorld(true); // (the view is placed from it before the frame's drawn)
    this.coverIn = 0;
    st.pestle.visible = false; // (the one in your hand is drawn instead)
    this.camFresh = true;
    this.busyFor = -1; // (a straining or a pouring you walked away from is begun again; the rest is as you left it)
    this.card.classList.remove('hidden');
    this.shown = '';
    this.render();
    this.draw();
  }

  /** The mortar emptied: back to the first step. */
  private clear() {
    this.step = 1;
    this.crushed = 0;
    this.busyFor = -1;
    this.waiting = false;
    this.flower = null;
    this.draw();
  }

  /** Q: start over. What was put in is lost (the server keeps none of it either). */
  restart() {
    if (!this.active) return;
    const lost = this.step > 1;
    this.net.perfumeStep('reset');
    this.clear();
    this.render();
    if (lost) this.hud.toast(t('perfume.restarted'));
  }

  /** Esc: step away from the mortar. What's in it stays as it is, for when you come back (to this one or another). */
  leave(tell = true) {
    if (!this.active) return;
    if (tell) this.net.mortar(this.mine, false);
    this.stations[this.mine].pestle.visible = true;
    this.stations[this.mine].bowl.visible = true;
    this.mine = -1;
    this.scene.visible = false;
    this.card.classList.add('hidden');
    this.player.release();
    this.ctx.interactions.enabled = true;
  }

  /** The server's word on where the perfume stands (also its answer to a step it didn't take). */
  private onStage(stage: 0 | 1 | 2, flower?: Flower) {
    // (heard away from the mortar too: an answer that comes after you've stepped away, and where you left off as you
    // step back up)
    const asked = this.waiting;
    this.waiting = false;
    if (stage === 2 && this.step === 4 && asked) { // the flower you put in is in (and yours no longer): crush it
      this.flower = flower ?? this.flower;
      if (flower) this.offerings.takeFlower(flower);
      this.crushed = 0;
      this.step = 5;
    } else {
      // Its steps for what the server has in the mortar: nothing, step 1; the almond, 2–4; the flower too, 5–7. A step
      // outside them isn't where things stand: the almond just gone in (1 → 2), the bottle just filled or a start
      // over (→ 1), or an answer that never came.
      const first = stage === 0 ? 1 : stage === 1 ? 2 : 5, last = stage === 0 ? 1 : stage === 1 ? 4 : 7;
      if (this.step < first || this.step > last) {
        this.step = first as Step;
        this.crushed = 0;
        this.busyFor = -1;
      }
      if (stage === 0) this.flower = null;
      else if (stage === 2 && flower) this.flower = flower;
    }
    if (!this.active) return;
    this.render();
    this.draw();
  }

  /** E, or the card's button: this step's doing. */
  act(chosen?: Flower) {
    if (!this.active || this.waiting || this.busyFor >= 0) return;
    const s = this.step;
    if (s === 1) {
      if (!this.offerings.almond) return this.hud.toast(t('perfume.needAlmond'));
      if (this.offerings.perfume >= cap(PERFUME_CARRY_MAX)) return this.hud.toast(t('perfume.full'));
      this.waiting = true;
      this.net.perfumeStep('almond');
    } else if (s === 4) {
      const f = chosen && this.offerings.flowers.includes(chosen) ? chosen : this.offerings.flowers[0]; // (the one picked on the card; E alone: the first you carry)
      if (!f) return this.hud.toast(t('perfume.needFlower'));
      this.waiting = true;
      this.flower = f;
      this.net.perfumeStep('flower', f);
    } else if (CRUSH.has(s)) {
      this.crushed = Math.min(1, this.crushed + PRESS);
      this.pound = 1;
      woodFish(0.25);
      if (this.crushed >= 1) {
        this.step = (s + 1) as Step;
        this.crushed = 0;
      }
    } else if (s === 3 || s === 6) this.busyFor = 0; // strain: see update
    else if (s === 7) {
      this.busyFor = 0;
      this.sealed = this.flown = false;
      pourSound(BOTTLE_S * POUR_END);
    }
    this.render();
  }

  /** A key while you're at the mortar: E does the step, Q starts over, Esc leaves. True: taken. */
  handleKey(e: KeyboardEvent) {
    if (!this.active) return false;
    if (e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') return this.act(), true;
    if (e.code === 'KeyQ') return !e.repeat && this.restart(), true;
    if (e.code === 'Escape') return this.leave(), true;
    return true; // (nothing else does anything while you're at it)
  }

  update(dt: number) {
    if (!this.active) return;
    this.pound = Math.max(0, this.pound - dt * 7);
    if (CRUSH.has(this.step) && this.crushed > 0) {
      this.crushed = Math.max(0, this.crushed - SLIP * dt);
      this.barEl.firstElementChild && ((this.barEl.firstElementChild as HTMLElement).style.width = `${Math.round(this.crushed * 100)}%`);
    }
    if (this.busyFor >= 0) {
      this.busyFor += dt;
      const need = this.step === 7 ? BOTTLE_S : STRAIN_S;
      if (this.step === 7) { // (the stopper's tick as it goes in, and a breath of air as the bottle goes off to you)
        const u = this.busyFor / BOTTLE_S;
        if (!this.sealed && u >= SEAL[1]) (this.sealed = true), beadClick();
        if (!this.flown && u >= FLY + 0.02) (this.flown = true), whoosh(0.35, 0.7);
      }
      if (this.busyFor >= need) {
        this.busyFor = -1;
        if (this.step === 7) (this.waiting = true), this.net.perfumeStep('bottle'); // (its answer empties the mortar: see onStage; till then the pour stays done)
        else this.step = (this.step + 1) as Step;
        this.render();
      }
    }
    this.draw();
  }

  /** The card: the steps (this one marked), the button's word, a hint. */
  private render() {
    const s = this.step, crush = CRUSH.has(s), o = this.offerings;
    const lacks = (s === 1 && !o.almond) || (s === 4 && !o.flowers.length);
    const key = `${s}|${crush}|${lacks}|${this.waiting}|${this.busyFor >= 0}|${o.perfume}|${s === 4 ? o.flowers.join() : ''}`;
    if (key === this.shown) return;
    this.shown = key;
    this.stepsEl.replaceChildren(...([1, 2, 3, 4, 5, 6, 7] as Step[]).map((n) => h('li', { class: n === s ? 'now' : n < s ? 'done' : '' }, t(`perfume.s${n}` as I18nKey))));
    this.actBtn.replaceChildren(h('kbd', {}, 'E'), h('span', {}, t(`perfume.b${s}` as I18nKey)));
    this.actBtn.classList.toggle('none', lacks);
    this.actBtn.disabled = this.waiting || this.busyFor >= 0;
    this.barEl.classList.toggle('hidden', !crush);
    (this.barEl.firstElementChild as HTMLElement).style.width = `${Math.round(this.crushed * 100)}%`;
    this.hintEl.textContent = lacks ? t(s === 1 ? 'perfume.needAlmond' : 'perfume.needFlower') : crush ? t('perfume.mash') : '';
    // which flower goes in: one button for each kind you carry (the perfume takes its colour and its name)
    const kinds = s === 4 && !this.waiting ? [...new Set(o.flowers)] : [];
    if (kinds.length) this.hintEl.replaceChildren(h('div', { class: 'perfume-pick-title' }, t('perfume.whichFlower')), h('div', { class: 'perfume-pick' },
      ...kinds.map((f) => h('button', { class: 'fruit-chip', onclick: () => this.act(f) }, h('span', { class: 'fruit-dot', style: `background:#${flowerColour(f).toString(16).padStart(6, '0')}` }), t(`flower.${f}` as I18nKey)))));
  }

  /**
   * What's in the mortar, as it stands. Measured from the mortar's foot on the counter, and laid in its hollow (hut.ts:
   * MORTAR): the oil a pool part-way up it, as wide as the hollow is there; the almond and the bits on its floor, or
   * afloat on the oil.
   */
  private draw() {
    const s = this.step, k = CRUSH.has(s) ? this.crushed : 0, busy = this.busyFor >= 0 ? Math.min(1, this.busyFor / (s === 7 ? BOTTLE_S : STRAIN_S)) : 0;
    const tint = this.flower ? this.tint.set(flowerColour(this.flower)) : null;
    // the oil: pressed out of the almond as it's crushed; taking the flower's colour as the flower is; poured off at the end
    const oil = s === 2 ? Math.max(0, (k - 0.25) / 0.75) : s >= 3 ? 1 : 0;
    // the bottling (step 7): u from 0 to 1 as it's done (1 too once it's done, the server's answer awaited). First the
    // pour (p, 0 to 1 by POUR_END): the bowl lifted and tipped about its lip till the lip is over the bottle's mouth,
    // held there as the perfume runs in, set back down. Then the stopper in, and the bottle off to you (see below).
    const u = s === 7 ? (this.busyFor >= 0 ? busy : this.waiting ? 1 : 0) : 0, p = Math.min(1, u / POUR_END), pouring = p > 0 && p < 1;
    const away = smooth(0.8, 1, p), held = smooth(0, 0.28, p) * (1 - away), tilt = TIP * smooth(0.08, 0.3, p) * (1 - away);
    const pour = smooth(0.3, 0.78, p); // (how much has run into the bottle)
    this.tip.position.lerpVectors(LIP, OVER, held);
    this.tip.position.y += 0.05 * Math.sin(Math.PI * held) * (1 - away); // (up and over, not along the counter)
    this.tip.rotation.set(0, 0, -tilt); // (the bottle's side down)
    const st = this.stations[this.mine];
    if (st) st.bowl.visible = !pouring;
    if (this.bowlCopy) this.bowlCopy.visible = pouring;
    const wet = oil > 0.02 && pour < 0.98 && tilt < 0.35, level = MORTAR.floor + 0.004 + 0.026 * oil * (1 - pour);
    this.liquid.visible = wet;
    this.liquid.position.y = level;
    this.liquid.scale.setScalar(Math.max(0.01, mortarInner(level) - 0.001));
    const scent = s === 5 ? k : s >= 6 ? 1 : 0, col = (this.liquid.material as THREE.MeshStandardMaterial).color.copy(OIL);
    if (tint) col.lerp(tint, 0.65 * scent);
    // the stream: from the lip down into the bottle's mouth, while the bowl is held over it
    const running = pouring && p > 0.27 && p < 0.8;
    this.stream.visible = running;
    if (running) {
      this.stream.position.copy(this.tip.position);
      this.stream.scale.set(1, Math.max(0.01, this.tip.position.y - 0.112), 1); // (to the glass's top, 0.066 at the bottle's scale)
      (this.stream.material as THREE.MeshStandardMaterial).color.copy(col);
    }
    /** Where something small lies, a distance from the middle: on the hollow's floor, or on the oil where that's higher. */
    const lie = (r: number, up: number) => Math.max(mortarFloor(r), wet ? level : 0) + up;
    // the pestle: at rest across the rim; over the middle, pounding, while a crush is on
    const pounding = CRUSH.has(s), tipY = MORTAR.floor + 0.05 - 0.044 * this.pound;
    if (pounding) (this.pestle.position.set(0.004, tipY, 0.008), this.pestle.rotation.set(0.1, 0, -0.12));
    else if (pouring) (this.pestle.position.set(-0.21, 0.03, 0.06), this.pestle.rotation.set(-Math.PI / 2, 0, 0.15)); // (set down on the counter beside the bowl, along it: out of the bowl, and in view)
    else (this.pestle.position.set(PESTLE_REST.x, PESTLE_REST.y, PESTLE_REST.z), this.pestle.rotation.set(PESTLE_REST.rx, 0, PESTLE_REST.rz));
    // Its shadow on what's under it, a little to the far side (seen from above your shoulder, straight under it is
    // behind it). Pounding: wide and faint with the pestle lifted, small and dark as it comes down. At rest: along its
    // shaft on the oil, or a round at its foot in a dry bowl (whose floor curves up out of a flat shadow's way).
    const shade = this.shade, dark = shade.material as THREE.MeshBasicMaterial;
    shade.visible = !pouring;
    if (pounding) {
      const w = 0.105 - 0.035 * this.pound;
      shade.position.set(-0.004, lie(0.02, 0.0025), -0.02);
      shade.scale.set(w, 1, w);
      dark.opacity = 0.3 + 0.25 * this.pound;
    } else if (wet && level > mortarFloor(0.06)) {
      shade.position.set(0.03, level + 0.0025, -0.022);
      shade.scale.set(0.16, 1, 0.07);
      dark.opacity = 0.45;
    } else {
      shade.position.set(PESTLE_REST.x + 0.014, lie(0.025, 0.003), -0.018);
      shade.scale.set(0.08, 1, 0.065);
      dark.opacity = 0.5;
    }
    // the almond: whole once it's in, until it's been crushed a little
    this.almond.visible = s === 2 && k < 0.25;
    this.almond.position.set(0.012, MORTAR.floor + 0.019, -0.01);
    // its crushed bits: there from the crushing to the first straining (lifted out as it's strained)
    const bitsOn = (s === 2 && k >= 0.25) || s === 3;
    this.bits.visible = bitsOn;
    if (bitsOn) {
      const spread = s === 3 ? 1 : Math.min(1, (k - 0.25) / 0.75), lift = s === 3 ? busy : 0;
      for (let i = 0; i < this.bits.count; i++) {
        const a = i * 2.4, r = (0.012 + (i % 5) * 0.011) * (0.4 + 0.6 * spread);
        this.m.compose(this.v.set(Math.cos(a) * r, lie(r, 0.005) + lift * 0.16, Math.sin(a) * r), this.q.setFromEuler(this.e.set(a, a * 1.7, 0)), this.sc.setScalar((1 - 0.5 * spread) * (1 - lift)));
        this.bits.setMatrixAt(i, this.m);
      }
      this.bits.instanceMatrix.needsUpdate = true;
    }
    // the petals: whole as they go in, smaller as they're crushed, lifted out by the second straining
    const petalsOn = s === 5 || s === 6;
    this.petals.visible = petalsOn;
    if (petalsOn) {
      const mash = s === 6 ? 1 : k, lift = s === 6 ? busy : 0;
      (this.petals.material as THREE.MeshStandardMaterial).color.set(tint ?? 0xffffff);
      for (let i = 0; i < this.petals.count; i++) {
        const a = i * 2.1, r = 0.015 + (i % 4) * 0.014;
        this.m.compose(this.v.set(Math.cos(a) * r, lie(r, 0.004) + lift * 0.16, Math.sin(a) * r), this.q.setFromEuler(this.e.set(0.3 * Math.sin(a), a, 0.2)), this.sc.setScalar((1 - 0.6 * mash) * (1 - lift)));
        this.petals.setMatrixAt(i, this.m);
      }
      this.petals.instanceMatrix.needsUpdate = true;
    }
    // the bottle: on the counter beside the mortar from the last straining, its stopper set down beside it; it takes the
    // colour as the perfume is poured in. Then the stopper's lifted over and pushed in (with a turn), and the bottle
    // slides off toward you at the counter's height, out of the bottom of the view: into what you carry.
    const seal = smooth(SEAL[0], SEAL[1], u), fly = smooth(FLY, 1, u);
    this.bottle.visible = (s === 7 || (s === 6 && busy > 0.5)) && fly < 1;
    this.bottle.position.set(0.23, 0, 0.04);
    this.bottle.rotation.set(0, 0, 0);
    this.underBottle.visible = fly === 0;
    if (fly > 0) { // (level, at the counter's height, toward you: out of the view's foot; asked to keep its height)
      const to = this.scene.worldToLocal(this.v2.copy(this.camPos));
      to.y = 0;
      this.bottle.position.lerp(to, fly * fly);
    }
    this.bottleGlass.color.set(0xffffff).lerp(col, s === 7 ? pour : 0);
    // the stopper: up off the counter, over the bottle's mouth, down into it
    const across = 1 - smooth(0.1, 0.65, seal);
    this.bottleCap.position.set(CAP_REST.x * across, CAP_REST.y + (0.03 - CAP_REST.y) * smooth(0, 0.45, seal) - 0.03 * smooth(0.6, 1, seal), CAP_REST.z * across);
    this.bottleCap.rotation.set(0, Math.PI * 1.5 * smooth(0.55, 1, seal), 0);
  }

  /**
   * After the camera rig has placed the camera: at a mortar, close in on it from your side of the counter instead,
   * looking down on it, near enough that the bowl, the bottle beside it and the bowl tipped over it all fit (on a phone
   * upright, whose view is narrow, that's farther back), and tilted so they sit in the screen above the card.
   */
  applyCamera(camera: THREE.PerspectiveCamera, dt: number) {
    if (!this.active) return;
    const st = this.stations[this.mine], bx = Math.sin(st.yaw), bz = Math.cos(st.yaw); // (back from the counter, toward you)
    if ((this.coverIn -= dt) <= 0) { // (the card's height changes with the step: measured twice a second)
      this.coverIn = 0.5;
      const top = this.card.getBoundingClientRect().top, hgt = window.innerHeight;
      this.cover = hgt > 0 && top > 0 ? Math.min(0.6, Math.max(0, (hgt - top) / hgt)) : 0;
    }
    const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const half = Math.min(Math.atan(tv * camera.aspect), Math.atan(tv * (1 - this.cover))); // (the narrower way: across, or the height left above the card)
    const d = Math.max(0.5, VIEW_R / Math.sin(half)), up = Math.sin(VIEW_UP), out = Math.cos(VIEW_UP);
    const c = this.scene.localToWorld(this.v2.copy(VIEW_C));
    const to = this.v.set(c.x + bx * out * d, c.y + up * d, c.z + bz * out * d);
    if (this.camFresh) {
      this.camFresh = false;
      this.camPos.copy(camera.position);
      this.camLook.copy(camera.position).add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(3));
      this.lean = 0;
    }
    this.camPos.lerp(to, 1 - Math.exp(-dt * 4));
    this.camLook.lerp(c, 1 - Math.exp(-dt * 5));
    this.lean += (Math.atan(this.cover * tv) - this.lean) * (1 - Math.exp(-dt * 5));
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
    camera.rotateX(-this.lean); // (looking a little lower: what's in view rises into the screen above the card)
  }
}
