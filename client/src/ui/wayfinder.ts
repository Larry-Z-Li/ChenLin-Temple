import * as THREE from 'three';
import { t, type I18nKey } from '../i18n';
import { GREAT_STUPA, HALLS, ORCHARD, PAGODAS, PLAZA, POND } from '../config/layout';
import { settings } from '../config/settings';
import { READING } from './touch';

/**
 * Standing still a moment (Settings: "Compass when standing still", off unless turned on): a faint ring on the
 * ground round you with N/E/S/W, and a chip for the nearest named place in front, behind, left and right of where the
 * camera looks (the places the map names). Gone the moment you move; never in a hall, sitting, or with anything open.
 */
interface Spot { key: I18nKey; x: number; z: number }
const SPOTS: Spot[] = [
  ...HALLS.map((h) => ({ key: h.nameKey as I18nKey, x: h.x, z: h.z })),
  { key: 'map.stupa', x: GREAT_STUPA.x, z: GREAT_STUPA.z },
  ...PAGODAS.map((p) => ({ key: p.nameKey as I18nKey, x: p.x, z: p.z })),
  { key: 'map.plaza', x: PLAZA.x, z: PLAZA.z },
  { key: 'map.pond', x: POND.x, z: POND.z },
  { key: 'map.orchard', x: (ORCHARD.minX + ORCHARD.maxX) / 2, z: (ORCHARD.minZ + ORCHARD.maxZ) / 2 },
];

const STILL_AFTER = 1.5, FADE_IN = 0.6, FADE_OUT = 0.3, RING_R = 1.7, MAX_DIST = 260, MIN_DIST = 12;
const DIRS = [
  { name: 'front', arrow: '↑', ang: 0 },
  { name: 'right', arrow: '→', ang: Math.PI / 2 },
  { name: 'back', arrow: '↓', ang: Math.PI },
  { name: 'left', arrow: '←', ang: -Math.PI / 2 },
];
const LETTERS: [I18nKey, number, number][] = [['map.n', 0, -1], ['map.e', 1, 0], ['map.s', 0, 1], ['map.w', -1, 0]];

/** South glows (asked): the way the temple faces, its gate and the plaza that way. */
const GLOWS: I18nKey = 'map.s';
function letterTexture(ch: string, glow = false) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '600 40px "Noto Serif TC","Songti TC",Georgia,serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (glow) { // (a warm light round it, laid on three times over, the letter itself near white)
    g.shadowColor = 'rgba(255,176,56,1)';
    g.shadowBlur = 12;
    g.fillStyle = '#ffd98a';
    for (let k = 0; k < 3; k++) g.fillText(ch, 32, 34);
    g.shadowBlur = 3;
    g.fillStyle = '#fff8e2';
    g.fillText(ch, 32, 34);
  } else {
    g.shadowColor = 'rgba(0,0,0,0.55)';
    g.shadowBlur = 5;
    g.fillStyle = '#f1dc9c';
    g.fillText(ch, 32, 34);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Wayfinder {
  private ring: THREE.Mesh;
  private group = new THREE.Group();
  private sprites: THREE.Sprite[] = [];
  private chips: HTMLElement[] = [];
  private shown = DIRS.map(() => ({ key: '', d: -99 }));
  private still = 0;
  private alpha = 0;
  private fwd = new THREE.Vector3();
  private v = new THREE.Vector3();
  private lastLetters = '';

  constructor(scene: THREE.Scene, parent: HTMLElement) {
    // (drawn through whatever's in front, the ground too, as a headset's overlay is: on a raised path the ring lay under the paving, hidden)
    const mat = new THREE.MeshBasicMaterial({ color: 0xe8cf86, transparent: true, opacity: 0, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(RING_R - 0.03, RING_R + 0.03, 72), mat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 998;
    this.group.add(this.ring);
    for (const [, dx, dz] of LETTERS) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false }));
      s.position.set(dx * (RING_R + 0.38), 0.3, dz * (RING_R + 0.38));
      s.scale.setScalar(0.5);
      s.renderOrder = 999;
      this.group.add(s);
      this.sprites.push(s);
    }
    this.group.visible = false;
    scene.add(this.group);
    for (const d of DIRS) {
      const c = document.createElement('div');
      c.className = `wayfinder-chip wf-${d.name}`;
      c.style.display = 'none';
      parent.prepend(c); // (first in the page, under every button and panel: the chip for what's behind you, low on the screen, lay over the buttons, asked)
      this.chips.push(c);
    }
  }

  /** Each frame in play. `blocked`: sitting, riding, a ritual, anything that has you. In the halls and caves too (it was
   * out of doors only: switched on standing in a hall, nothing came, and it read as broken). */
  update(dt: number, camera: THREE.Camera, x: number, y: number, z: number, speed: number, blocked: boolean) {
    const b = document.body.classList;
    const hide = !settings.showCompass || blocked || speed > 0.15 || b.contains('seated') || b.contains('intro') || b.contains('cinematic')
      || !!document.querySelector(`${READING}, .bigmap:not(.hidden)`);
    this.still = hide ? 0 : this.still + dt;
    const want = this.still > STILL_AFTER;
    this.alpha = want ? Math.min(1, this.alpha + dt / FADE_IN) : Math.max(0, this.alpha - dt / FADE_OUT);
    if (this.alpha <= 0) {
      if (this.group.visible) {
        this.group.visible = false;
        for (const c of this.chips) c.style.display = 'none';
        for (const s of this.shown) (s.key = ''), (s.d = -99);
      }
      return;
    }
    this.group.visible = true;
    this.group.position.set(x, y + 0.05, z);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.5 * this.alpha;
    const beat = 0.5 + 0.5 * Math.sin(performance.now() / 420); // (the glowing one breathing, a little larger than the rest)
    this.sprites.forEach((s, i) => {
      const glow = LETTERS[i][0] === GLOWS;
      s.material.opacity = (glow ? 0.82 + 0.18 * beat : 0.9) * this.alpha;
      s.scale.setScalar(glow ? 0.68 + 0.06 * beat : 0.5);
    });
    const sig = LETTERS.map(([k]) => t(k)).join('');
    if (sig !== this.lastLetters) { // (drawn again only when the language changes)
      this.lastLetters = sig;
      this.sprites.forEach((s, i) => {
        s.material.map?.dispose();
        s.material.map = letterTexture(t(LETTERS[i][0]), LETTERS[i][0] === GLOWS);
        s.material.needsUpdate = true;
      });
    }

    // the camera's heading on the ground (0: looking toward -z, north)
    camera.getWorldDirection(this.fwd);
    const head = Math.atan2(this.fwd.x, -this.fwd.z);
    // your chest on the screen: the chips placed from it
    this.v.set(x, y + 1.3, z).project(camera);
    const W = window.innerWidth, H = window.innerHeight;
    const py = Math.min(H * 0.62, Math.max(H * 0.3, (1 - this.v.y) * 0.5 * H));
    const px = Math.min(W * 0.8, Math.max(W * 0.2, (this.v.x + 1) * 0.5 * W));
    for (let i = 0; i < DIRS.length; i++) {
      const dir = DIRS[i], chip = this.chips[i], st = this.shown[i];
      let best: Spot | null = null, bd = MAX_DIST;
      for (const sp of SPOTS) {
        const dx = sp.x - x, dz = sp.z - z, d = Math.hypot(dx, dz);
        if (d < MIN_DIST || d >= bd) continue;
        let a = Math.atan2(dx, -dz) - head - dir.ang;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        if (Math.abs(a) <= Math.PI / 4) (best = sp), (bd = d);
      }
      if (!best) { chip.style.display = 'none'; st.key = ''; continue; }
      if (st.key !== best.key || Math.abs(st.d - bd) >= 5) {
        st.key = best.key;
        st.d = bd;
        chip.textContent = `${dir.arrow} ${t('wayfinder.to', { name: t(best.key), dist: Math.round(bd / 5) * 5 })}`;
      }
      chip.style.display = '';
      chip.style.opacity = String(this.alpha);
      if (dir.name === 'front') chip.style.transform = `translate(-50%, 0) translate(${px}px, ${Math.max(70, py - H * 0.2)}px)`;
      else if (dir.name === 'back') chip.style.transform = `translate(-50%, 0) translate(${px}px, ${Math.min(H * 0.7, py + H * 0.16)}px)`;
      else chip.style.top = `${py}px`;
    }
  }
}
