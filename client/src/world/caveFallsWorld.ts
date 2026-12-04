import * as THREE from 'three';
import { CAVE_FALLS, caveFallsAt } from '../config/layout';
import type { WorldContext } from '../core/context';
import { buildCaveFalls, CAVE_RECESS, colliders } from './caveFalls';
import { buildFallsLookout } from './fallsLookout';
import { buildCliffTemple, onCliffTemple } from './cliffTemple';
import { CUSHION_SEAT_Y, roundCushions } from '../buildings/cushion';
import { lighting } from './sky';
import { riverWaterMaterial } from './water';
import { coarseHeightAt, groundColour, riverBankTint, terrainHeight } from './terrain';

/**
 * Sets the cave waterfall (洞瀑) into the world. Its land is the terrain's own (see terrain.ts), so people walk its
 * gorge, stairs and ledge like anywhere else; here go the circles that stop them at its cliffs and its pool, and its
 * finer ground, rock, water and plants, which take a moment to build, so they come a beat after the rest.
 */
export function buildCaveFallsWorld(ctx: WorldContext) {
  const { x, y, z, yaw } = CAVE_FALLS;
  // (the gorge's circles, but where the lookout reshaped its ground, and not on the east wall where the temple stands (it sets its own); and the lookout's stones)
  buildFallsLookout(ctx, colliders().filter(([lx, lz]) => !onCliffTemple(lx, lz, 1)));
  buildCliffTemple(ctx);

  buildCaveMats(ctx);

  let falls: ReturnType<typeof buildCaveFalls> | null = null;
  const fog = new THREE.Color();
  setTimeout(() => {
    falls = buildCaveFalls({
      place: { x, y, z, yaw },
      ground: false,
      water: riverWaterMaterial(), // (its pool in the rivers' own water)
      terrain: {
        edge: coarseHeightAt,
        colour: (wx, wy, wz, slope, c) => riverBankTint(wx, wy, wz, groundColour(wx, wy, wz, slope, c)),
        height: terrainHeight,
      },
    });
    ctx.scene.add(falls.group);
  }, 0);
  ctx.updaters.push((_dt, time) => {
    if (!falls) return;
    const f = ctx.scene.fog as THREE.Fog | THREE.FogExp2 | null;
    if (f) fog.copy(f.color);
    falls.update(time, 0.34 + 0.66 * lighting.daylight, fog); // the water isn't lit by the scene: dim it by night (white water still catches the moon)
  });
}

/**
 * Five meditation cushions on the floor of the recess behind the fall, in a shallow arc facing out through the falling
 * water: the halls' round ones (蒲團), each a seat. (Their ids keep "mat": the music panel and the server know them so.)
 */
function buildCaveMats(ctx: WorldContext) {
  const R = CAVE_RECESS, s = Math.sin(CAVE_FALLS.yaw), c = Math.cos(CAVE_FALLS.yaw), spots: [number, number, number][] = [];
  for (let i = 0; i < 5; i++) {
    const lx = R.x + (i - 2) * 1.55, lz = R.z + 1.6 - 0.09 * (i - 2) ** 2 * 1.55; // (the arc's ends drawn back a little)
    const [wx, wz] = caveFallsAt(lx, lz), wy = ctx.ground.heightAt(wx, wz);
    spots.push([wx, wy, wz]);
    const id = `cave-mat-${i}`, yaw = CAVE_FALLS.yaw + Math.atan2(-(i - 2) * 0.12, 1) + Math.PI; // (facing out toward the water and the temple, turned a touch toward the middle)
    ctx.seats.set(id, { id, kind: 'cushion', x: wx, y: wy + CUSHION_SEAT_Y, z: wz, yaw, exit: [-s * 0.95, -c * 0.95], occupiedBy: null });
  }
  ctx.scene.add(roundCushions(spots));
}
