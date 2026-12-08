/**
 * Dev only (npm run dev): what the GPU is drawing right now, heaviest first, like Activity Monitor. ` (the key left of 1)
 * shows or hides it; it refreshes twice a second as you move and look round.
 *
 * WebGL can't time single objects, so each row is measured by what makes it cost: triangles drawn for the view, draw
 * calls, triangles drawn again into the sun's shadow map, and how much of the screen it covers (pixel work: big
 * transparent or glowing things weigh more than their triangles say). Things are grouped under their nearest named
 * ancestor (statue-…, great-wheel-…, merged: a cell of the static world), else the top-level object they belong to.
 * Click a column to sort by it; click a row to go to that thing (a few metres off it, facing it) and outline it for a few
 * seconds (and get it in the console as $gpu).
 */
import * as THREE from 'three';

interface Row {
  owner: THREE.Object3D;
  label: string;
  tris: number;
  draws: number;
  shadowTris: number;
  screen: number;
  /** The biggest member's middle (where to look for it) and its size. */
  at: THREE.Vector3;
  r: number;
  biggest: number;
}
type SortKey = 'tris' | 'draws' | 'shadowTris' | 'screen' | 'dist';

const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : `${Math.round(n)}`);

/** `goTo(x, z, lookX, lookZ)`: put you at (x, z) facing the point (lookX, lookZ). */
export function installGpuMonitor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, goTo: (x: number, z: number, lookX: number, lookZ: number) => void) {
  const panel = document.createElement('div');
  panel.style.cssText =
    'position:fixed;top:56px;right:8px;z-index:10000;width:min(760px,calc(100vw - 16px));max-height:72vh;overflow:auto;' +
    'background:rgba(16,16,20,.92);color:#e6e6e6;font:11px/1.4 ui-monospace,Menlo,monospace;border:1px solid rgba(255,255,255,.16);' +
    'border-radius:8px;padding:8px 10px;display:none;user-select:none;';
  document.body.appendChild(panel);

  let on = false, sortBy: SortKey = 'tris', acc = 0, frames = 0, rows: Row[] = [];
  addEventListener('keydown', (e) => {
    if (e.code !== 'Backquote' || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    on = !on;
    panel.style.display = on ? 'block' : 'none';
    acc = 1; // (fill it at once)
  });

  // click a row: go to it and outline it; click a column: sort by it (and nothing reaches the game underneath)
  for (const ev of ['pointerdown', 'mousedown', 'touchstart', 'wheel'] as const) panel.addEventListener(ev, (e) => e.stopPropagation());
  let outline: THREE.BoxHelper | null = null, outlineUntil = 0;
  panel.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest('[data-sort],[data-row]') as HTMLElement | null;
    if (!el) return;
    if (el.dataset.sort) {
      sortBy = el.dataset.sort as SortKey;
      draw();
      return;
    }
    const row = rows[Number(el.dataset.row)];
    if (!row) return;
    (window as unknown as Record<string, unknown>).$gpu = row.owner;
    console.info('[gpu]', row.label, row.owner);
    // stand a few metres off it, on the side you're looking from, facing it
    let dx = camera.position.x - row.at.x, dz = camera.position.z - row.at.z;
    const l = Math.hypot(dx, dz) || 1, off = Math.max(4, row.r * 1.3 + 3);
    [dx, dz] = l > 1e-3 ? [dx / l, dz / l] : [0, 1];
    goTo(row.at.x + dx * off, row.at.z + dz * off, row.at.x, row.at.z);
    if (outline) scene.remove(outline), outline.dispose();
    outline = new THREE.BoxHelper(row.owner, 0xff3df0);
    (outline.material as THREE.LineBasicMaterial).depthTest = false;
    outline.renderOrder = 9999;
    scene.add(outline);
    outlineUntil = performance.now() + 4000;
  });

  const frustum = new THREE.Frustum(), shadowFrustum = new THREE.Frustum(), m4 = new THREE.Matrix4(), sph = new THREE.Sphere();
  let sun: THREE.DirectionalLight | null | undefined;
  let total = { tris: 0, draws: 0, shadowTris: 0 }, info = { calls: 0, triangles: 0, geometries: 0, textures: 0, programs: 0 }, fps = 0;

  function sample() {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (sun === undefined) {
      sun = null;
      scene.traverse((o) => { if (!sun && (o as THREE.DirectionalLight).isDirectionalLight && (o as THREE.DirectionalLight).castShadow) sun = o as THREE.DirectionalLight; });
    }
    const shadows = !!sun && renderer.shadowMap.enabled && sun.castShadow && sun.visible;
    if (shadows) shadowFrustum.setFromProjectionMatrix(m4.multiplyMatrices(sun!.shadow.camera.projectionMatrix, sun!.shadow.camera.matrixWorldInverse));
    const W = renderer.domElement.clientWidth || innerWidth, H = renderer.domElement.clientHeight || innerHeight;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const byOwner = new Map<THREE.Object3D, Row>();

    const account = (o: THREE.Object3D, owner: THREE.Object3D) => {
      const mesh = o as THREE.Mesh, im = o as THREE.InstancedMesh, sprite = (o as THREE.Sprite).isSprite, points = (o as THREE.Points).isPoints;
      const geo = mesh.geometry as THREE.BufferGeometry | undefined;
      if (!geo?.attributes?.position) return;
      const bounds = im.isInstancedMesh ? (im.boundingSphere ?? (im.computeBoundingSphere(), im.boundingSphere)) : (geo.boundingSphere ?? (geo.computeBoundingSphere(), geo.boundingSphere));
      if (!bounds) return;
      sph.copy(bounds).applyMatrix4(o.matrixWorld);
      const inView = !o.frustumCulled || frustum.intersectsSphere(sph);
      const inShadow = shadows && o.castShadow && (!o.frustumCulled || shadowFrustum.intersectsSphere(sph));
      if (!inView && !inShadow) return;
      const n = Math.min(geo.index ? geo.index.count : geo.attributes.position.count, geo.drawRange.count);
      const copies = im.isInstancedMesh ? im.count : 1;
      const prims = sprite ? 2 : points ? n * copies : (mesh.isMesh ? n / 3 : n / 2) * copies; // (points: one each; lines: segments)
      const draws = Array.isArray(mesh.material) ? Math.max(1, geo.groups.length) : 1;
      const d = sph.center.distanceTo(camera.position);
      const rpx = d > sph.radius ? (sph.radius / (d * tanHalf)) * (H / 2) : H; // (round it: the camera inside it covers it all)
      const screen = inView ? Math.min(1, (Math.PI * rpx * rpx) / (W * H)) : 0;
      let row = byOwner.get(owner);
      if (!row) {
        const kind = (geo.type || o.type).replace(/Geometry$/, '');
        const from = owner.userData.from as string | undefined, what = owner.name && owner.name !== 'merged' ? owner.name : '';
        const label = owner.name === 'merged' ? `merged: ${from ?? '?'}` : [what, from].filter(Boolean).join(' · ') || `(${owner.type.toLowerCase()} · ${kind})`;
        row = { owner, label: `${label} · ${kind}`, tris: 0, draws: 0, shadowTris: 0, screen: 0, at: new THREE.Vector3(), r: 0, biggest: -1 };
        byOwner.set(owner, row);
      }
      if (inView) (row.tris += prims), (row.draws += draws), (row.screen = Math.min(1, row.screen + screen));
      if (inShadow) row.shadowTris += prims;
      if (prims > row.biggest) (row.biggest = prims), row.at.copy(sph.center), (row.r = sph.radius);
    };
    const visit = (o: THREE.Object3D, owner: THREE.Object3D | null) => {
      if (!o.visible || o === outline) return;
      const own = o.name ? o : owner ?? o;
      if (((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite || (o as THREE.Line).isLine) && camera.layers.test(o.layers)) account(o, own);
      for (const c of o.children) visit(c, own);
    };
    for (const c of scene.children) visit(c, null);

    rows = [...byOwner.values()];
    (window as unknown as Record<string, unknown>).__gpuRows = rows.map((r) => ({ label: r.label, tris: r.tris, draws: r.draws, shadowTris: r.shadowTris, screen: r.screen, x: r.at.x, z: r.at.z, owner: r.owner })); // (every row, for a script to read: the table shows thirty)
    total = rows.reduce((t, r) => ({ tris: t.tris + r.tris, draws: t.draws + r.draws, shadowTris: t.shadowTris + r.shadowTris }), { tris: 0, draws: 0, shadowTris: 0 });
    const ri = renderer.info;
    info = { calls: ri.render.calls, triangles: ri.render.triangles, geometries: ri.memory.geometries, textures: ri.memory.textures, programs: ri.programs?.length ?? 0 };
  }

  function draw() {
    const dist = (r: Row) => r.at.distanceTo(camera.position);
    const sorted = [...rows].sort((a, b) => (sortBy === 'dist' ? dist(a) - dist(b) : b[sortBy] - a[sortBy]));
    rows = sorted;
    const col = (key: SortKey, label: string, align = 'right') =>
      `<th data-sort="${key}" style="text-align:${align};cursor:pointer;padding:2px 6px;color:${sortBy === key ? '#ffd76a' : '#9aa'};font-weight:600">${label}${sortBy === key ? ' ▾' : ''}</th>`;
    const pct = (n: number, of: number) => (of > 0 ? `<span style="color:#889"> ${Math.round((100 * n) / of)}%</span>` : '');
    const body = sorted.slice(0, 30).map((r, i) => {
      const heavy = r.tris > total.tris * 0.15 || r.screen > 0.5 ? '#ff8a7a' : r.tris > total.tris * 0.05 ? '#ffd76a' : '#e6e6e6';
      return `<tr data-row="${i}" style="cursor:pointer;color:${heavy}">` +
        `<td style="padding:1px 6px;max-width:360px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${r.label}">${r.label}</td>` +
        `<td style="text-align:right;padding:1px 6px">${fmt(r.tris)}${pct(r.tris, total.tris)}</td>` +
        `<td style="text-align:right;padding:1px 6px">${r.draws}</td>` +
        `<td style="text-align:right;padding:1px 6px">${fmt(r.shadowTris)}</td>` +
        `<td style="text-align:right;padding:1px 6px">${Math.round(r.screen * 100)}%</td>` +
        `<td style="text-align:right;padding:1px 6px;color:#9aa">${Math.round(dist(r))} m <span style="color:#667">(${Math.round(r.at.x)}, ${Math.round(r.at.z)})</span></td></tr>`;
    }).join('');
    panel.innerHTML =
      `<div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:6px"><b style="color:#fff">GPU · what's drawn now</b><span style="color:#889">\` to hide · click a row to go there</span></div>` +
      `<div style="margin-bottom:6px;color:#cfd">${fps.toFixed(0)} fps · ${(1000 / Math.max(fps, 1)).toFixed(1)} ms/frame · ` +
      `${info.calls} draw calls · ${fmt(info.triangles)} triangles (with shadows) · ${info.programs} shaders · ${info.textures} textures · ${info.geometries} geometries</div>` +
      `<table style="border-collapse:collapse;width:100%"><tr>${col('tris', 'thing', 'left').replace(/data-sort="tris"[^>]*>thing[^<]*/, 'style="text-align:left;padding:2px 6px;color:#9aa">thing')}` +
      `${col('tris', 'triangles')}${col('draws', 'draws')}${col('shadowTris', 'shadow tris')}${col('screen', 'screen')}${col('dist', 'where')}</tr>${body}</table>` +
      `<div style="margin-top:6px;color:#778">in view: ${fmt(total.tris)} triangles in ${total.draws} draws · into the sun's shadow: ${fmt(total.shadowTris)} · showing ${Math.min(30, rows.length)} of ${rows.length}</div>`;
  }

  /** Per frame (an updater): counts frames, and twice a second (while shown) measures and redraws. */
  return (dt: number) => {
    frames++;
    if (outline && performance.now() > outlineUntil) scene.remove(outline), outline.dispose(), (outline = null);
    else outline?.update();
    if (!on) return void (frames = 0);
    if ((acc += dt) < 0.5) return;
    fps = frames / acc;
    acc = frames = 0;
    sample();
    draw();
  };
}
