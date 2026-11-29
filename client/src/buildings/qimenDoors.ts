import * as THREE from 'three';
import { HALLS, PLATFORM_H, hallYaw } from '../config/layout';
import { THEME } from '../config/theme';
import { unlockAudio } from '../audio/sfx';
import type { WorldContext } from '../core/context';
import { canvasTexture } from '../core/textures';
import { t } from '../i18n';
import { playQimenWarp } from '../ui/qimenWarp';
import { box, mat } from './materials';
import {
  NINE_SYLLABLE_ARTICLE,
  NINE_SYLLABLE_MIDDLE,
  NINE_SYLLABLE_MIDDLE_ARTICLE,
  NINE_SYLLABLE_ON_HALL,
  kujiArticleUrl,
} from './nineSyllables';

/**
 * A small doorway inside each 九字 gate hall (and by the court carpet for 皆).
 * E plays the same 佛家奇門 tunnel as the start page, then opens that syllable's article on qimen.one.
 */
let warping = false;
/** Whether a door takes you through to its article. Off for now (the articles aren't up yet): the doors stand, with no
 * prompt; set true to open them. */
const LINKED = false;

function goKuji(article: string) {
  if (warping) return;
  warping = true;
  unlockAudio();
  void playQimenWarp().then(() => location.assign(kujiArticleUrl(article)));
}

function plaque(ch: string) {
  return canvasTexture(256, 256, (g) => {
    g.fillStyle = '#1a1008';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#c9a24a';
    g.lineWidth = 10;
    g.beginPath();
    g.arc(128, 128, 108, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#f0d58a';
    g.font = '700 150px "Noto Serif TC", "Songti TC", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(ch, 128, 138);
  });
}

function doorMesh(ch: string) {
  const g = new THREE.Group();
  const red = mat(THEME.column, { roughness: 0.55 });
  const wood = mat(0x3a2214, { roughness: 0.65 });
  const gold = mat(THEME.goldLeaf, { metalness: 0.7, roughness: 0.35 });
  const W = 1.7, H = 2.55;
  for (const s of [-1, 1]) {
    g.add(box(0.22, H, 0.22, red, s * (W / 2), 0, 0));
    g.add(box(0.28, 0.12, 0.28, wood, s * (W / 2), 0, 0));
  }
  g.add(box(W + 0.35, 0.22, 0.28, gold, 0, H, 0));
  g.add(box(W + 0.5, 0.08, 0.14, wood, 0, H + 0.16, 0));
  // Dark portal plane between the posts (reads as an opening).
  const veil = new THREE.Mesh(
    new THREE.PlaneGeometry(W - 0.15, H - 0.15),
    new THREE.MeshStandardMaterial({ color: 0x0a0814, emissive: 0x1a1428, emissiveIntensity: 0.55, roughness: 0.9, metalness: 0.1 }),
  );
  veil.position.set(0, H / 2, 0);
  g.add(veil);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), new THREE.MeshStandardMaterial({ map: plaque(ch), roughness: 0.5, metalness: 0.2 }));
  face.position.set(0, H - 0.55, 0.15);
  g.add(face);
  return g;
}

function placeDoor(ctx: WorldContext, id: string, ch: string, article: string, x: number, z: number, yaw: number, y: number) {
  const g = doorMesh(ch);
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  ctx.scene.add(g);
  ctx.collisions.addCircle(x, z, 0.55);
  if (!LINKED) return;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  ctx.interactions.add({
    id: `qimen-door-${id}`,
    x: x + fx * 1.1,
    z: z + fz * 1.1,
    radius: 1.6,
    prompt: () => (warping ? null : { text: t('prompt.qimenDoor', { char: ch }) }),
    onInteract: () => goKuji(article),
  });
}

/** Build the nine 佛家奇門 doors (eight halls + 皆 on the court carpet). */
export function buildQimenDoors(ctx: WorldContext) {
  for (const h of HALLS) {
    const ch = NINE_SYLLABLE_ON_HALL[h.id], article = NINE_SYLLABLE_ARTICLE[h.id];
    if (!ch || !article) continue;
    const yaw = hallYaw(h), s = Math.sin(yaw), c = Math.cos(yaw);
    // Just inside the front door, left of the aisle — clear of 光明燈 shelves/tables (back), cushions, and thangka side tables.
    const lx = -(h.width / 2 - 2.4), lz = h.depth / 2 - 2.0;
    const x = h.x + lx * c + lz * s;
    const z = h.z - lx * s + lz * c;
    const y = PLATFORM_H + 0.04; // (on the hall's floor boards: the ground's height here already counts the platform)
    // Face the aisle (from the left wall toward centre).
    placeDoor(ctx, h.id, ch, article, x, z, yaw + Math.PI / 2, y);
  }
  // 皆: south of the carpet / incense stand, beside the walk in from the south gate (on the grass west of it, facing it)
  const cx = -9, cz = 42;
  placeDoor(ctx, 'middle', NINE_SYLLABLE_MIDDLE, NINE_SYLLABLE_MIDDLE_ARTICLE, cx, cz, Math.PI / 2, ctx.ground.heightAt(cx, cz));
}
