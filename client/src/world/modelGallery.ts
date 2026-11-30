import * as THREE from 'three';
import { BASIN } from '../config/layout';
import { DEITIES, type DeityId } from '../config/deities';
import type { WorldContext } from '../core/context';
import { buildStatueSlot } from '../buildings/statue';
import { t } from '../i18n';
import { buildGaruda, type Garuda } from './garuda';
import { buildGarudaModel, preloadGarudaModel } from './garudaModel';
import { addLamp } from './lightPool';

/** Where the gallery is: deep under the valley, out of everyone's sight (built only on the screen of whoever asks for it). */
const G = { x: BASIN.x, y: -300, z: BASIN.z };

/**
 * A test gallery of the models (entered with the name "model"): a walled platform high in the sky with every deity's
 * altar slot on its plinth and named (bare where no model has been given yet), and Garuda. Returns where to stand.
 */
export function buildModelGallery(ctx: WorldContext, models: Record<string, string>, up: () => boolean) {
  const ids = Object.keys(DEITIES) as DeityId[], slots: (DeityId | 'garuda')[] = [...ids, 'garuda'];
  const K = 2, per = Math.ceil(slots.length / 2), GAP = 3.6 * K, W = per * GAP + 8, D = 15 * K; // (everything twice life on the altars, to see it well)
  const FOOT_Y = 1.15, FOOT_OUT = 2.1; // (each name at its statue's feet, before the plinth, toward the aisle)
  const group = new THREE.Group();
  group.position.set(G.x, G.y, G.z);
  const stone = new THREE.MeshStandardMaterial({ color: 0xb9b2a5, roughness: 0.9 }), wallMat = new THREE.MeshStandardMaterial({ color: 0x8f877a, roughness: 0.9 });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(W, 0.6, D), stone);
  floor.position.y = -0.3;
  floor.receiveShadow = true;
  group.add(floor);
  for (const [w, d, x, z] of [[W, 0.4, 0, -D / 2], [W, 0.4, 0, D / 2], [0.4, D, -W / 2, 0], [0.4, D, W / 2, 0]]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, d), wallMat);
    wall.position.set(x, 0.45, z);
    group.add(wall);
    ctx.collisions.addBoxCentered(G.x + x, G.z + z, w + 0.3, d + 0.3, true);
  }
  // (its floor only while you're up there: the valley's ground below stays as it is)
  ctx.ground.addSurface(G.x - W / 2, G.x + W / 2, G.z - D / 2, G.z + D / 2, () => (up() ? G.y : null), true);

  const label = (text: string, x: number, y: number, z: number) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 112;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(20,16,12,0.72)';
    g.fillRect(0, 0, 512, 112);
    g.fillStyle = '#f3e6c8';
    g.font = '600 46px "Noto Serif TC", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, 58, 490);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false }));
    s.material.map!.colorSpace = THREE.SRGBColorSpace;
    s.scale.set(2.6 * 1.6, 0.57 * 1.6, 1);
    s.position.set(x, y, z);
    group.add(s);
  };
  slots.forEach((id, i) => {
    const row = i < per ? 0 : 1, k = row ? i - per : i, x = -((per - 1) * GAP) / 2 + k * GAP, z = (row ? 1 : -1) * 4 * K, face = row ? Math.PI : 0;
    if (id === 'garuda') {
      // the drawn Garuda till the model comes; then the model standing here, and another flying over the aisle
      let g = buildGaruda(), flying: Garuda | null = null;
      const stand = (n: Garuda) => (n.root.position.set(x, 0, z), (n.root.rotation.y = face), n.root.scale.setScalar(K), group.add(n.root));
      stand(g);
      void preloadGarudaModel().then(() => {
        const m = buildGarudaModel(), f = buildGarudaModel();
        if (!m || !f) return;
        group.remove(g.root);
        stand((g = m));
        f.root.position.set(x, 6.5, 0);
        f.root.scale.setScalar(K);
        f.root.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)); // (flat out, down the aisle)
        group.add(f.root);
        flying = f;
      });
      ctx.updaters.push((dt) => (g.update(dt, 'idle'), flying?.update(dt, 'flap', 1)));
      label('Garuda', x, FOOT_Y, z + (row ? -1 : 1) * FOOT_OUT);
    } else {
      const s = buildStatueSlot(id, x, 0, z, models[id], 1, models[`${id}.halo`], models[`${id}.foot`]);
      s.rotation.y = face;
      s.scale.setScalar(K);
      group.add(s);
      label(`${t(DEITIES[id].nameKey as Parameters<typeof t>[0])}${models[id] ? '' : '  (—)'}`, x, FOOT_Y, z + (row ? -1 : 1) * FOOT_OUT);
    }
    ctx.collisions.addCircle(G.x + x, G.z + z, 1.2 * K, true);
  });
  // lit day and night: lanterns hung over the aisle, each a real light while you're up here (see lightPool)
  const glow = new THREE.MeshBasicMaterial({ color: 0xffe0a8 });
  for (let k = 0; k < 5; k++) {
    const x = -W / 2 + ((k + 0.5) * W) / 5;
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10).scale(1, 1.25, 1), glow);
    lantern.position.set(x, 10, 0);
    group.add(lantern);
    addLamp({ x: G.x + x, y: G.y + 10, z: G.z, color: 0xffe2b0, intensity: 45, range: 36, decay: 1.2, indoor: true });
  }
  ctx.scene.add(group);
  return { x: G.x - W / 2 + 3, y: G.y, z: G.z, yaw: -Math.PI / 2 }; // at one end, looking down the aisle (+x)
}
