/** 2D (XZ-plane) collision world: boxes + circles in a uniform spatial hash. */

// (`sky`: up on the model gallery's platform, far above the valley; there, only these count, and down here, only the rest)
// (`plant`: a tree's trunk: solid, but not a structure; see `away`)
// (`y0`…`y1`: a layer's, up on a deck or a stair over other ground (Ground.addSurface's `layer`): it stands only at those
// heights; and someone up on a layer meets only those, not the ground's below)
interface Box { kind: 'box'; minX: number; maxX: number; minZ: number; maxZ: number; sky?: boolean; plant?: boolean; gate?: boolean; stamp?: number; y0?: number; y1?: number }
interface Circle { kind: 'circle'; x: number; z: number; r: number; sky?: boolean; plant?: boolean; gate?: boolean; stamp?: number; y0?: number; y1?: number }
const SKY_Y = 200;
type Collider = Box | Circle;

const CELL = 8;

export class CollisionWorld {
  private grid = new Map<number, Collider[]>();
  /** Per-query stamp: a collider spanning several cells is visited once, without a Set per query. */
  private query = 0;

  private key(cx: number, cz: number) {
    return (cx + 1000) * 4096 + (cz + 1000);
  }

  private insert(c: Collider, minX: number, maxX: number, minZ: number, maxZ: number) {
    for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
      for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
        const k = this.key(cx, cz);
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        list.push(c);
      }
  }

  addBox(minX: number, maxX: number, minZ: number, maxZ: number, sky = false) {
    this.insert({ kind: 'box', minX, maxX, minZ, maxZ, sky }, minX, maxX, minZ, maxZ);
  }

  /** Box from centre + full size. */
  addBoxCentered(x: number, z: number, w: number, d: number, sky = false) {
    this.addBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2, sky);
  }

  addCircle(x: number, z: number, r: number, sky = false, plant = false, band?: readonly [number, number]) {
    this.insert({ kind: 'circle', x, z, r, sky, plant, y0: band?.[0], y1: band?.[1] }, x - r, x + r, z - r, z + r);
  }

  /** Gates (a circle each) stand for everyone but the test names (`openGates`): the cliff temple's barrier, while it's being built. */
  addGate(x: number, z: number, r: number) {
    this.insert({ kind: 'circle', x, z, r, gate: true }, x - r, x + r, z - r, z + r);
  }
  /** Set on joining as "flytest" (game.ts): its gates let you through. */
  openGates = false;

  /**
   * Whether a circle of `radius` at (x, z) (on the valley floor) reaches into any structure (trees don't count), and if
   * so the way out of it: a unit vector, away from all it touches together, the deeper the more. Null if it's clear.
   */
  away(x: number, z: number, radius: number): [number, number] | null {
    let ax = 0, az = 0, hit = false;
    const q = ++this.query, gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++)
        for (const c of this.grid.get(this.key(gx + dx, gz + dz)) ?? []) {
          if (c.stamp === q || c.sky || c.plant || c.y0 !== undefined || (c.gate && this.openGates)) continue; // (a layer's: up in the air)
          c.stamp = q;
          let px: number, pz: number, reach: number;
          if (c.kind === 'circle') [px, pz, reach] = [c.x, c.z, c.r + radius];
          else [px, pz, reach] = [Math.max(c.minX, Math.min(x, c.maxX)), Math.max(c.minZ, Math.min(z, c.maxZ)), radius];
          let ox = x - px, oz = z - pz;
          const d = Math.hypot(ox, oz);
          if (d >= reach) continue;
          if (d < 1e-5) [ox, oz] = c.kind === 'box' ? [x - (c.minX + c.maxX) / 2, z - (c.minZ + c.maxZ) / 2] : [1, 0]; // (inside: out from its middle)
          const l = Math.hypot(ox, oz) || 1, depth = reach - d;
          ax += (ox / l) * depth;
          az += (oz / l) * depth;
          hit = true;
        }
    if (!hit) return null;
    const l = Math.hypot(ax, az);
    return l > 1e-6 ? [ax / l, az / l] : [1, 0];
  }

  /** Push a circle of `radius` at (x,z) out of all colliders (`onLayer`: up on a layer, Ground.onLayer). Mutates and returns `p`. */
  resolve(p: { x: number; z: number; y?: number }, radius: number, onLayer = false) {
    const sky = Math.abs(p.y ?? 0) > SKY_Y; // (the model gallery: far above, or below, the valley)
    for (let iter = 0; iter < 3; iter++) {
      const list = this.grid.get(this.key(Math.floor(p.x / CELL), Math.floor(p.z / CELL)));
      const q = ++this.query;
      let moved = false;
      // Check the 3x3 neighbourhood
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++) {
          const cell = dx === 0 && dz === 0 ? list : this.grid.get(this.key(Math.floor(p.x / CELL) + dx, Math.floor(p.z / CELL) + dz));
          if (!cell) continue;
          for (const c of cell) {
            if (c.stamp === q) continue;
            c.stamp = q;
            if (!!c.sky !== sky) continue;
            if (c.gate && this.openGates) continue;
            if (c.y0 !== undefined ? p.y === undefined || p.y < c.y0 || p.y > c.y1! : onLayer) continue;
            if (c.kind === 'circle') {
              const ddx = p.x - c.x, ddz = p.z - c.z;
              const d = Math.hypot(ddx, ddz), min = c.r + radius;
              if (d < min) {
                const nx = d > 1e-5 ? ddx / d : 1, nz = d > 1e-5 ? ddz / d : 0;
                p.x = c.x + nx * min;
                p.z = c.z + nz * min;
                moved = true;
              }
            } else {
              const cx = Math.max(c.minX, Math.min(p.x, c.maxX));
              const cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
              const ddx = p.x - cx, ddz = p.z - cz;
              const d2 = ddx * ddx + ddz * ddz;
              if (d2 > 1e-10) {
                if (d2 < radius * radius) {
                  const d = Math.sqrt(d2);
                  p.x = cx + (ddx / d) * radius;
                  p.z = cz + (ddz / d) * radius;
                  moved = true;
                }
              } else {
                // Centre is inside the box: exit via the shallowest side.
                const l = p.x - c.minX, r = c.maxX - p.x, b = p.z - c.minZ, f = c.maxZ - p.z;
                const m = Math.min(l, r, b, f);
                if (m === l) p.x = c.minX - radius;
                else if (m === r) p.x = c.maxX + radius;
                else if (m === b) p.z = c.minZ - radius;
                else p.z = c.maxZ + radius;
                moved = true;
              }
            }
          }
        }
      if (!moved) break;
    }
    return p;
  }
}
