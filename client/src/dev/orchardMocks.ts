/**
 * Dev page (npm run dev → http://localhost:5173/orchard-mocks.html): the orchard's grounds (world/orchardGrounds) with
 * the flower garden north of it, on the real ground with the valley's vegetation, path lights, stone lanterns and the
 * flagstone footpaths (world/paths: the garden's walks with them), the static merge applied as in the game. Top: from
 * above, south-west; bottom: walking height, in the garden's south gate looking at its pool, and from the east bench
 * down the cross walk. Renders once (when the photo surfaces are in), then sets `window.__ready`.
 */
import * as THREE from 'three';
import { buildBenches } from '../buildings/benches';
import { buildDecorations } from '../buildings/decorations';
import { box, cylinder, mat } from '../buildings/materials';
import { FLOWER_GARDEN, GARDEN_ROUNDS, GARDEN_WALKS, ORCHARD, ORCHARD_SIGN } from '../config/layout';
import { THEME } from '../config/theme';
import { CollisionWorld } from '../core/collisions';
import type { WorldContext } from '../core/context';
import { Ground } from '../core/ground';
import { InteractionSystem } from '../core/interaction';
import { mergeStatic } from '../core/staticMerge';
import { buildFlowerGarden } from '../world/flowerGarden';
import { buildLanterns } from '../world/lanterns';
import { buildOrchardGrounds } from '../world/orchardGrounds';
import { buildPaths } from '../world/paths';
import { buildTerrain } from '../world/terrain';
import { buildVegetation } from '../world/vegetation';
import { distToPolyline } from '../world/zones';

const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.autoClear = false;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc9d9e4);
scene.fog = new THREE.FogExp2(0xc9d9e4, 0.0035);
scene.add(new THREE.HemisphereLight(0xdcecff, 0x55703a, 1.1));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.position.set(186 - 30, 60, 0 + 35);
sun.target.position.set(186, 0, 0);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(1024);
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 1, far: 160 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

const t0 = performance.now();
buildTerrain(scene);
const ctx: WorldContext = {
  scene, collisions: new CollisionWorld(), ground: new Ground(), interactions: new InteractionSystem(),
  cameraBlockers: [], seats: new Map(), offeringTables: [], instruments: [], updaters: [], detailMeshes: [],
};
const roots: THREE.Object3D[] = [];
const staticBuild = <T>(fn: () => T): T => {
  const before = new Set(scene.children);
  const r = fn();
  for (const c of scene.children) if (!before.has(c)) roots.push(c);
  return r;
};
staticBuild(() => buildBenches(ctx));
staticBuild(() => buildDecorations(ctx, []));
staticBuild(() => buildLanterns(ctx));
staticBuild(() => buildFlowerGarden(ctx));
staticBuild(() => buildPaths(ctx));
const { orchard } = staticBuild(() => buildVegetation(ctx));
// the orchard sign (gardens.ts builds it in the game): posts, board, roof
staticBuild(() => {
  const { x, z } = ORCHARD_SIGN, g = new THREE.Group(), wood = mat(0x4a2214, { roughness: 0.6 });
  g.position.set(x, 0, z);
  g.rotation.y = -Math.PI / 2;
  for (const s of [-1, 1]) g.add(cylinder(0.06, 0.07, 2.1, wood, s * 0.85, 0, 0, 8));
  g.add(box(1.95, 0.9, 0.08, wood, 0, 1.0, -0.02), box(1.8, 0.78, 0.01, mat(0xefe3c8), 0, 1.06, 0.03));
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 2.3, 4).rotateZ(Math.PI / 2).scale(1, 0.4, 1), mat(THEME.roof, { roughness: 0.75, flatShading: true }));
  roof.position.set(0, 2.15, 0);
  g.add(roof);
  scene.add(g);
});
const merged = mergeStatic(scene, roots, { skip: new Set(ctx.detailMeshes), keepForRaycast: new Set() });
// (only what's near: the rest of the valley's scenery out, so the software renderer of a headless check keeps up)
{
  const s = new THREE.Sphere(), c = new THREE.Vector3(186, 0, 0), far: THREE.Object3D[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh && !(o as THREE.Points).isPoints) return;
    const g = m.geometry, im = m as THREE.InstancedMesh;
    if (im.isInstancedMesh) { if (!im.boundingSphere) im.computeBoundingSphere(); s.copy(im.boundingSphere!); }
    else { if (!g.boundingSphere) g.computeBoundingSphere(); s.copy(g.boundingSphere!); }
    s.applyMatrix4(m.matrixWorld);
    if (s.radius < 400 && s.center.distanceTo(c) - s.radius > 150) far.push(o);
  });
  for (const o of far) o.removeFromParent();
}
const tBuild = performance.now() - t0;

// the grounds alone, built again off to one side, for their own counts (draws once merged, triangles)
const solo = new THREE.Scene();
const soloCtx: WorldContext = { ...ctx, scene: solo, collisions: new CollisionWorld(), seats: new Map(), updaters: [] };
buildOrchardGrounds(soloCtx, orchard.trees);
const soloRoots = [...solo.children];
const soloMerged = mergeStatic(solo, soloRoots, { skip: new Set(), keepForRaycast: new Set() });
let tris = 0, instancedDraws = 0, points = 0, meshes = 0;
solo.traverse((o) => {
  const m = o as THREE.Mesh;
  if ((o as THREE.Points).isPoints) points++;
  if (!m.isMesh) return;
  const g = m.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3;
  if ((m as THREE.InstancedMesh).isInstancedMesh) (instancedDraws++, (tris += n * (m as THREE.InstancedMesh).count));
  else (meshes++, (tris += n));
});
// the valley's own scatter (trees, bushes, wild flowers, grass tufts) that fell on the walks or inside the walls
const onWalk = (x: number, z: number) => GARDEN_WALKS.some((w) => distToPolyline(w.pts, x, z) < w.half) || GARDEN_ROUNDS.some((r) => Math.hypot(x - r.x, z - r.z) < r.r);
const p = new THREE.Vector3(), mm = new THREE.Matrix4();
const strays: Record<string, { onWalk: number; inWalls: number; at: string[] }> = {};
const WX = ORCHARD.minX - 4.35, EX = FLOWER_GARDEN.maxX, NZ = FLOWER_GARDEN.maxZ, SZ = ORCHARD.maxZ + 3.8;
const ours = new Set<THREE.Object3D>();
scene.traverse((o) => o.name.startsWith('flowers-') || o.name.startsWith('fruit-') ? ours.add(o) : undefined);
scene.traverse((o) => {
  const im = o as THREE.InstancedMesh;
  if (!im.isInstancedMesh || ours.has(im)) return;
  const kind = `${im.geometry.attributes.position.count}v`;
  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, mm);
    p.setFromMatrixPosition(mm).applyMatrix4(im.matrixWorld);
    if (p.x < 150 || p.x > 212 || p.z < -40 || p.z > 40) continue;
    const gx = (p.x - ORCHARD.minX) / ORCHARD.spacing, gz = (p.z - ORCHARD.minZ) / ORCHARD.spacing;
    if (Math.abs(gx - Math.round(gx)) < 0.01 && Math.abs(gz - Math.round(gz)) < 0.01 && p.x < ORCHARD.maxX + 1 && p.z < ORCHARD.maxZ + 1) continue; // (the orchard's own trees)
    const walk = onWalk(p.x, p.z), inWalls = p.x > WX && p.x < EX && p.z > NZ && p.z < SZ;
    if (!walk && !inWalls) continue;
    const s = (strays[kind] ??= { onWalk: 0, inWalls: 0, at: [] });
    if (walk) s.onWalk++;
    if (inWalls) s.inWalls++;
    if (s.at.length < 6) s.at.push(`${p.x.toFixed(1)},${p.z.toFixed(1)}${walk ? 'w' : ''}`);
  }
});
console.info('[orchard] strays', JSON.stringify(strays));
const stats = { buildMs: Math.round(tBuild), renderMs: 0, gardenAndAll: merged, grounds: { meshesBeforeMerge: soloMerged.before, mergedDraws: meshes, instancedDraws, haloPoints: points, triangles: Math.round(tris) } };
console.info('[orchard]', JSON.stringify(stats));

const views: { cam: THREE.PerspectiveCamera; x: number; y: number; w: number; h: number }[] = [];
const view = (pos: [number, number, number], at: [number, number, number], fov: number, x: number, y: number, w: number, h: number) => {
  const cam = new THREE.PerspectiveCamera(fov, 1, 0.15, 900);
  cam.position.set(...pos);
  cam.lookAt(...at);
  views.push({ cam, x, y, w, h });
};
function render() {
  const W = innerWidth, H = innerHeight, top = Math.round(H * 0.6);
  renderer.setSize(W, H, false);
  views.length = 0;
  view([156, 30, 40], [186, 0, -2], 46, 0, H - top, W, top); // from above, south-west
  view([FLOWER_GARDEN.axisX + 3.2, 2.2, FLOWER_GARDEN.maxZ - 1.2], [FLOWER_GARDEN.axisX - 5, 0, FLOWER_GARDEN.axisZ + 0.5], 56, 0, 0, Math.floor(W / 2), H - top); // in the garden's south gate: the walks meeting the pool
  view([200.4, 1.6, -2.73], [172, 0.6, -4.5], 52, Math.floor(W / 2), 0, W - Math.floor(W / 2), H - top); // from the east bench, down the cross walk
  const t1 = performance.now();
  renderer.clear();
  renderer.setScissorTest(true);
  renderer.shadowMap.autoUpdate = false; // (one shadow pass for all three views)
  renderer.shadowMap.needsUpdate = true;
  for (const v of views) {
    v.cam.aspect = v.w / v.h;
    v.cam.updateProjectionMatrix();
    renderer.setViewport(v.x, v.y, v.w, v.h);
    renderer.setScissor(v.x, v.y, v.w, v.h);
    renderer.render(scene, v.cam);
  }
  stats.renderMs = Math.round(performance.now() - t1);
  (document.getElementById('stats') as HTMLElement).textContent =
    `grounds: ${stats.grounds.mergedDraws} merged + ${stats.grounds.instancedDraws} flower draws + ${stats.grounds.haloPoints} halos · ${(stats.grounds.triangles / 1000).toFixed(1)}k tris`;
}
// once the photo surfaces are in (or after 10 s)
let done = false;
const go = async () => {
  if (done) return;
  done = true;
  const tc = performance.now();
  await renderer.compileAsync(scene, new THREE.PerspectiveCamera(42, 1.6, 0.15, 900)); // (shaders off the main thread where it can)
  console.info('[orchard] compiled', Math.round(performance.now() - tc));
  render();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  console.info('[orchard] timing', JSON.stringify({ buildMs: stats.buildMs, renderMs: stats.renderMs }));
  (window as unknown as { __ready: unknown }).__ready = stats;
};
THREE.DefaultLoadingManager.onLoad = () => setTimeout(go, 300);
setTimeout(go, 10000);

