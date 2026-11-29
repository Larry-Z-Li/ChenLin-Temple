import * as THREE from 'three';
import { WAYMARKS, type WaymarkArm } from '../config/layout';
import { THEME } from '../config/theme';
import type { WorldContext } from '../core/context';
import { canvasTexture } from '../core/textures';
import { onLocaleChange, t, type I18nKey } from '../i18n';
import { addLamp } from '../world/lightPool';
import { nightGlow } from '../world/nightGlow';
import { box, cylinder, mat } from './materials';

const wood = mat(0x4a2214, { roughness: 0.7 });
const red = mat(THEME.column, { roughness: 0.55 });
const stone = mat(0x9a958a, { roughness: 0.95 });
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const timber = '#3a1c10', timberHi = '#5a3220', glyph = hex(THEME.goldLeaf);

function bearingOf(yaw: number): 'E' | 'N' | 'W' | 'S' | null {
  const x = Math.cos(yaw), z = -Math.sin(yaw), eps = 1e-3;
  if (Math.abs(z) < eps && x > 0.99) return 'E';
  if (Math.abs(x) < eps && z < -0.99) return 'N';
  if (Math.abs(z) < eps && x < -0.99) return 'W';
  if (Math.abs(x) < eps && z > 0.99) return 'S';
  return null;
}

/** Resolve arm labelKeys (+ optional · 東/北/西/南) for the current locale. */
export function waymarkArmText(arm: WaymarkArm): string {
  const label = arm.labelKeys.map((k) => t(k as I18nKey)).join('／');
  const b = bearingOf(arm.yaw);
  if (!b) return label;
  const fang: Record<typeof b, I18nKey> = { E: 'map.e', N: 'map.n', W: 'map.w', S: 'map.s' };
  return `${label} · ${t(fang[b])}`;
}

const PLATE_FONT = '700 50px "Noto Serif TC", "Songti TC", Georgia, serif';
/** Carved timber: grain board, gold-painted glyphs; the finger tip is the arrow. */
function plateTex(label: string) {
  return canvasTexture(512, 160, (c) => {
    c.fillStyle = timber;
    c.fillRect(0, 0, 512, 160);
    c.strokeStyle = timberHi;
    c.lineWidth = 1.5;
    for (let y = 12; y < 160; y += 11) {
      c.beginPath();
      c.moveTo(0, y + Math.sin(y * 0.4) * 2);
      c.lineTo(512, y + Math.sin(y * 0.4 + 1) * 2);
      c.stroke();
    }
    c.strokeStyle = 'rgba(0,0,0,0.35)';
    c.lineWidth = 4;
    c.strokeRect(14, 14, 484, 132);
    c.strokeStyle = 'rgba(255,220,160,0.12)';
    c.lineWidth = 2;
    c.strokeRect(18, 18, 476, 124);
    c.fillStyle = glyph;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = PLATE_FONT;
    c.shadowColor = 'rgba(0,0,0,0.45)';
    c.shadowBlur = 0;
    c.shadowOffsetX = 1;
    c.shadowOffsetY = 2;
    c.fillText(label, 256, 82, 450);
  });
}

function finger(getText: () => string, y: number, len = 1.15) {
  const g = new THREE.Group();
  g.position.y = y;
  g.add(box(len, 0.28, 0.06, wood, len / 2 + 0.08, 0, 0));
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.22, 3), wood);
  tip.rotation.z = -Math.PI / 2;
  tip.position.set(len + 0.18, 0, 0);
  g.add(tip);
  // Both faces: opposite arms otherwise show a blank back from one side of the path.
  const face = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const back = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.92, 0.22), face);
  panel.position.set(len / 2 + 0.08, 0, 0.035);
  g.add(panel);
  const panelB = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.92, 0.22), back);
  panelB.position.set(len / 2 + 0.08, 0, -0.035);
  panelB.rotation.y = Math.PI;
  g.add(panelB);
  const paint = (text: string) => {
    const tex = plateTex(text);
    face.map?.dispose();
    back.map?.dispose();
    face.map = tex;
    back.map = tex;
    face.needsUpdate = back.needsUpdate = true;
  };
  // (drawn now, and again once the web font has these glyphs: drawn before it loads, the plate keeps the fallback face)
  const draw = () => {
    const text = getText();
    paint(text);
    if (!document.fonts || document.fonts.check(PLATE_FONT, text)) return;
    document.fonts.load(PLATE_FONT, text).then(() => getText() === text && paint(text), () => {});
  };
  draw();
  onLocaleChange(draw);
  return g;
}

const ARM0_Y = 2.05, ARM_STEP = 0.4;
/** Post ends just above the top finger (+ small neck for the lamp). */
function postHeight(armCount: number, withLamp: boolean) {
  const topArm = ARM0_Y + Math.max(0, armCount - 1) * ARM_STEP;
  return topArm + (withLamp ? 0.28 : 0.2);
}

/** Small paper lantern cap for the post top (lit at night). */
function lampCap(y: number) {
  const g = new THREE.Group();
  g.position.y = y;
  g.add(box(0.22, 0.04, 0.22, wood, 0, 0.02, 0));
  const paper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.18), nightGlow.paper);
  paper.position.y = 0.2;
  g.add(paper);
  g.add(box(0.2, 0.03, 0.2, wood, 0, 0.36, 0));
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.1, 4).rotateY(Math.PI / 4), mat(THEME.roof, { roughness: 0.75, flatShading: true }));
  roof.position.y = 0.44;
  g.add(roof);
  g.add(cylinder(0.025, 0.025, 0.06, mat(THEME.goldLeaf, { metalness: 0.6, roughness: 0.4 }), 0, 0.5, 0, 6));
  return g;
}

/** Red post with one arm per destination (taller than a pilgrim; fingers above head height). */
export function makeWaymark(arms: WaymarkArm[], withLamp = false): THREE.Group {
  const g = new THREE.Group();
  const h = postHeight(arms.length, withLamp);
  g.add(cylinder(0.08, 0.1, h, red, 0, 0, 0, 10));
  g.add(box(0.34, 0.1, 0.34, stone, 0, 0, 0));
  arms.forEach((a, i) => {
    const arm = finger(() => waymarkArmText(a), ARM0_Y + i * ARM_STEP);
    arm.rotation.y = a.yaw;
    g.add(arm);
  });
  if (withLamp) g.add(lampCap(h));
  g.userData.lampY = withLamp ? h + 0.2 : 0;
  g.traverse((o) => (o.castShadow = o.receiveShadow = true));
  return g;
}

/** Place every layout 路標 on the ground with a small collision. */
export function buildWaymarks(ctx: WorldContext) {
  for (const spot of WAYMARKS) {
    const g = makeWaymark(spot.arms, true);
    const y = ctx.ground.heightAt(spot.x, spot.z);
    g.position.set(spot.x, y, spot.z);
    ctx.scene.add(g);
    ctx.collisions.addCircle(spot.x, spot.z, 0.35);
    addLamp({ x: spot.x, y: y + (g.userData.lampY as number), z: spot.z, color: 0xffc48a, intensity: 5, range: 8, decay: 1.6 });
  }
}
