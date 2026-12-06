import * as THREE from 'three';
import { MAP_BOARD } from '../config/layout';
import type { WorldContext } from '../core/context';
import { canvasTexture } from '../core/textures';
import { inscription, onLocaleChange, t } from '../i18n';
import { drawTempleMap } from '../ui/mapDraw';
import { pavilionBoard } from './pavilionBoard';

const S = 2.5; // the map's size (m), square

/**
 * The temple map on a 公告亭 like the news boards (buildings/pavilionBoard.ts), its title on the plaque, the map in the
 * frame (labelled in the language, "you are here" marked); walk up and press E for the big map.
 */
export function buildMapBoard(ctx: WorldContext, openMap: () => void) {
  const { x, z, yaw } = MAP_BOARD;
  const panelMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  const draw = () => {
    panelMat.map?.dispose();
    panelMat.map = canvasTexture(1024, 1024, (c) => {
      c.fillStyle = '#d9cdb2';
      c.fillRect(0, 0, 1024, 1024);
      drawTempleMap(c, 1024, { here: MAP_BOARD, labels: true });
    });
    panelMat.needsUpdate = true;
  };
  draw();
  onLocaleChange(draw);
  const g = pavilionBoard(new THREE.Mesh(new THREE.PlaneGeometry(S, S), panelMat), S, S, 0.95, () => inscription(t('map.title')));
  g.position.set(x, ctx.ground.heightAt(x, z), z);
  g.rotation.y = yaw;
  ctx.scene.add(g);

  const across = Math.abs(Math.sin(yaw)) > 0.5, span = S + 1.2; // (turned to face east or west: its width runs north-south)
  ctx.collisions.addBoxCentered(x, z, across ? 0.6 : span, across ? span : 0.6);
  const fx = Math.sin(yaw) * 1.6, fz = Math.cos(yaw) * 1.6;
  ctx.interactions.add({ id: 'map-board', x: x + fx, z: z + fz, radius: 1.9, prompt: () => ({ text: t('prompt.viewMap') }), onInteract: openMap });
}
