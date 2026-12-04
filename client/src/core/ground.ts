import { terrainHeight } from '../world/terrain';

/** Walkable surfaces raised above the terrain: hall platforms (pads) and stairs (ramps). */
interface Pad { minX: number; maxX: number; minZ: number; maxZ: number; h: number }
/** Linear ramp along Z: height h0 at z0 → h1 at z1. */
interface Ramp { minX: number; maxX: number; z0: number; z1: number; h0: number; h1: number }

export class Ground {
  private pads: Pad[] = [];
  private ramps: Ramp[] = [];
  private rampsX: { minZ: number; maxZ: number; x0: number; x1: number; h0: number; h1: number }[] = [];
  private surfaces: { minX: number; maxX: number; minZ: number; maxZ: number; f: (x: number, z: number) => number | null; override?: boolean; layer?: boolean }[] = [];
  /**
   * Whether the last height asked for someone (heightAt with `fromY`) was a layer's: up on a deck or a stair over other
   * ground, more than half a metre over what lies below it. (The collisions then count only what stands at that height.)
   */
  onLayer = false;

  /** Any walkable shape within a box: `f` gives the height there, or null where it has none. */
  /**
   * A floor given by `f` (null: none here). `override`: it replaces the ground (e.g. below it) rather than rising above it.
   * `layer`: a floor over other ground people walk on (a deck hung out from a cliff over a stair, a stair across the air):
   * it counts only for someone on it or coming up onto it (heightAt's `fromY` no more than 1.2 m under it); for
   * everyone else, and for everything asking without a height (placing things, the camera), it isn't there.
   */
  addSurface(minX: number, maxX: number, minZ: number, maxZ: number, f: (x: number, z: number) => number | null, override = false, layer = false) {
    this.surfaces.push({ minX, maxX, minZ, maxZ, f, override, layer });
  }

  addPad(minX: number, maxX: number, minZ: number, maxZ: number, h: number) {
    this.pads.push({ minX, maxX, minZ, maxZ, h });
  }

  addRamp(minX: number, maxX: number, z0: number, z1: number, h0: number, h1: number) {
    this.ramps.push({ minX, maxX, z0, z1, h0, h1 });
  }

  /** Linear ramp along X: height h0 at x0 → h1 at x1. */
  addRampX(minZ: number, maxZ: number, x0: number, x1: number, h0: number, h1: number) {
    this.rampsX.push({ minZ, maxZ, x0, x1, h0, h1 });
  }

  /**
   * Whether a circle of `radius` at (x, z) reaches onto built ground (a hall's platform, a hut's floor, their steps), and if
   * so the way off it: a unit vector, away from all it touches together, the deeper the more (as CollisionWorld.away).
   * Null if it's clear. For animals, which keep to the earth (people walk up onto them).
   */
  offBuilt(x: number, z: number, radius: number): [number, number] | null {
    let ax = 0, az = 0, hit = false;
    const box = (minX: number, maxX: number, minZ: number, maxZ: number) => {
      const px = Math.max(minX, Math.min(x, maxX)), pz = Math.max(minZ, Math.min(z, maxZ));
      let ox = x - px, oz = z - pz;
      const d = Math.hypot(ox, oz);
      if (d >= radius) return;
      if (d < 1e-5) [ox, oz] = [x - (minX + maxX) / 2, z - (minZ + maxZ) / 2]; // (on it: out from its middle)
      const l = Math.hypot(ox, oz) || 1, depth = radius - d;
      ax += (ox / l) * depth;
      az += (oz / l) * depth;
      hit = true;
    };
    for (const p of this.pads) box(p.minX, p.maxX, p.minZ, p.maxZ);
    for (const r of this.ramps) box(r.minX, r.maxX, Math.min(r.z0, r.z1), Math.max(r.z0, r.z1));
    for (const r of this.rampsX) box(Math.min(r.x0, r.x1), Math.max(r.x0, r.x1), r.minZ, r.maxZ);
    if (!hit) return null;
    const l = Math.hypot(ax, az);
    return l > 1e-6 ? [ax / l, az / l] : [1, 0];
  }

  heightAt(x: number, z: number, fromY?: number) {
    for (const s of this.surfaces) if (s.override && x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) { const v = s.f(x, z); if (v !== null) return v; }
    let h = terrainHeight(x, z);
    for (const p of this.pads) if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) h = Math.max(h, p.h);
    for (const r of this.ramps) {
      const lo = Math.min(r.z0, r.z1), hi = Math.max(r.z0, r.z1);
      if (x >= r.minX && x <= r.maxX && z >= lo && z <= hi) {
        const t = (z - r.z0) / (r.z1 - r.z0);
        h = Math.max(h, r.h0 + (r.h1 - r.h0) * t);
      }
    }
    for (const r of this.rampsX) {
      const lo = Math.min(r.x0, r.x1), hi = Math.max(r.x0, r.x1);
      if (z >= r.minZ && z <= r.maxZ && x >= lo && x <= hi) h = Math.max(h, r.h0 + ((r.h1 - r.h0) * (x - r.x0)) / (r.x1 - r.x0));
    }
    let deck = -Infinity;
    for (const s of this.surfaces) {
      if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
      const v = s.f(x, z);
      if (v === null || s.override) continue;
      if (!s.layer) h = Math.max(h, v);
      else if (fromY !== undefined && fromY > v - 1.2) deck = Math.max(deck, v);
    }
    if (fromY !== undefined) this.onLayer = deck > h + 0.5;
    return Math.max(h, deck);
  }
}
