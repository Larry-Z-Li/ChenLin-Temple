import * as THREE from 'three';

/**
 * The sun's near shadow map, kept in two layers: what stands still, drawn again only when it must be, and what moves,
 * drawn over a copy of it at each shadow update.
 *
 * Every other frame the whole near shadow map was drawn afresh: some 560 things (halls, trees, walls, stupas) drawn
 * again from the sun's side, two milliseconds and more of the frame's own work, though almost none of them had moved.
 * Now the still things are drawn once (and again only when the shadow box moves on, the sun has moved, the set of them
 * in the box changes, or one starts or stops moving) and kept in a copy; each update only the moving things (people,
 * turning wheels, anything whose place changed in the last few seconds) are drawn on top, after the patches where they
 * were last time are put back from the copy. The picture is the same: the same map, by three's own code; only the work
 * of drawing what hasn't changed is skipped.
 *
 * Computers only: the copy is another 32 MB of graphics memory, and iPhones already run short of it.
 */
type Rec = { m: Float64Array; at: number; v: number; n: number; g: number; starts: number };
type Fb = { __webglFramebuffer?: WebGLFramebuffer };

/**
 * How long after its last move a thing still counts as moving. Once it has set off a second time (a cat that pauses and
 * walks on, a door, a turning wheel stopped and started), it counts as moving from then on: each time it joined the
 * still things and left them again, all of them were drawn again for it; drawn with the moving ones, it's a few draws.
 */
const HOLD_MS = 10000;

export interface ShadowCacheStats { rebuilds: number; passes: number; skipped: number; /** whole drawings put off a frame (the box moving every frame) */ deferred: number; movers: number; rects: number; /** (local runs, to compare: drawn whole each time, as without) */ bypass: boolean; /** what set off the last whole drawing */ why: string; /** (local runs) what came into / left the still set at the last redrawing for it */ debug?: boolean; diff?: string[] }

export function cacheSunShadow(renderer: THREE.WebGLRenderer, sun: THREE.DirectionalLight): ShadowCacheStats {
  const sm = renderer.shadowMap, orig = sm.render, gl = renderer.getContext() as WebGL2RenderingContext;
  const clear = renderer.clear;
  const stats: ShadowCacheStats = { rebuilds: 0, passes: 0, skipped: 0, deferred: 0, movers: 0, rects: 0, bypass: false, why: '' };
  sun.shadow.autoUpdate = false; // (drawn here, when needed)
  let still: THREE.WebGLRenderTarget | null = null; // the still things' layer
  let dirty = true, copyDue = false, now = 0;
  let keyMap: unknown = null, keyMask = -1, keyH1 = 0, keyH2 = 0;
  const keyCam = new Float64Array(32);
  // Where the light stood when the shadows were last looked at (the box moves with it), and when the still layer was last drawn (in calls).
  const pose = new Float64Array(13), poseNow = new Float64Array(13);
  let calls = 0, builtAt = -9;
  /** Has the shadow box moved since the shadows were last looked at? Told from the light itself, before its matrices are worked out. */
  const boxMoved = () => {
    const a = sun.matrixWorld.elements, b = sun.target.matrixWorld.elements, c = sun.shadow.camera as THREE.OrthographicCamera;
    poseNow.set([a[12], a[13], a[14], b[12], b[13], b[14], c.left, c.right, c.top, c.bottom, c.near, c.far, c.zoom]);
    for (let k = 0; k < 13; k++) if (pose[k] !== poseNow[k]) return true;
    return false;
  };
  // (the graphics lost and given back: the copy is gone with them, and the map is empty: both made again)
  renderer.domElement.addEventListener('webglcontextrestored', () => { dirty = true; still = null; keyMap = null; });
  const rec = new WeakMap<THREE.Object3D, Rec>();
  const movers: THREE.Object3D[] = [], roots: THREE.Object3D[] = [];
  let rects: number[] = [], lastRects: number[] = [];
  const holder = new THREE.Object3D(); // (its children: the moving things, for three's shadow code to draw alone)
  const sphere = new THREE.Sphere(), v = new THREE.Vector3();
  let stillNow: THREE.Object3D[] = [], stillWas = new Set<THREE.Object3D>();
  const label = (o: THREE.Object3D) => {
    let n = o.name, q = o.parent;
    while (!n && q) (n = q.name), (q = q.parent);
    const e = o.matrixWorld.elements, g = (o as THREE.Mesh).geometry;
    return (n || o.type) + ':' + (g?.type ?? '') + '@' + e[12].toFixed(0) + ',' + e[13].toFixed(0) + ',' + e[14].toFixed(0) + (movers.includes(o) ? '(moving)' : '');
  };
  let h1 = 0, h2 = 0, mask: THREE.Layers, frustum: THREE.Frustum, cam: THREE.OrthographicCamera;

  /** Has it moved (or changed shape) in the last few seconds? First seen: still. `wanders`: one of the things made to
   * move (deer, cats, the garden's growing plants, `userData.dynamic`): moving from its first move on, never folded back. */
  const moving = (o: THREE.Object3D, wanders: boolean) => {
    const mesh = o as THREE.Mesh;
    if ((o as THREE.SkinnedMesh).isSkinnedMesh || mesh.morphTargetInfluences?.length) return true;
    const im = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh) : null;
    const geo = mesh.geometry as THREE.BufferGeometry | undefined;
    const ver = (im ? im.instanceMatrix.version : 0) + ((geo?.attributes.position as THREE.BufferAttribute | undefined)?.version ?? 0) * 7, n = im ? im.count : 0, g = geo?.id ?? 0;
    const e = o.matrixWorld.elements;
    let r = rec.get(o);
    if (!r) {
      rec.set(o, { m: Float64Array.from(e), at: -1e9, v: ver, n, g, starts: wanders ? 1 : 0 });
      return false;
    }
    let changed = r.v !== ver || r.n !== n || r.g !== g;
    if (!changed) for (let k = 0; k < 16; k++) if (r.m[k] !== e[k]) { changed = true; break; }
    if (changed) {
      if (now - r.at >= HOLD_MS) r.starts++; // (it was still: setting off)
      r.m.set(e), (r.v = ver), (r.n = n), (r.g = g), (r.at = now);
    }
    return r.starts >= 2 || now - r.at < HOLD_MS;
  };

  /** The patch of the map (in texels) a moving thing may cover: its bounding sphere as the sun sees it, with room to spare. */
  const rectOf = (o: THREE.Object3D) => {
    const own = (o as { boundingSphere?: THREE.Sphere | null; computeBoundingSphere?: () => void });
    let bs: THREE.Sphere | null;
    if (own.boundingSphere !== undefined) {
      if (own.boundingSphere === null) own.computeBoundingSphere!();
      bs = own.boundingSphere;
    } else {
      const g = (o as THREE.Mesh).geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      bs = g.boundingSphere;
    }
    if (!bs) return;
    sphere.copy(bs).applyMatrix4(o.matrixWorld);
    v.copy(sphere.center).applyMatrix4(cam.matrixWorldInverse);
    const P = cam.projectionMatrix.elements, W = sun.shadow.mapSize.x, H = sun.shadow.mapSize.y;
    // (a skinned thing's sphere is from its first pose, never worked out again: its limbs may reach past it, so more room)
    const r = sphere.radius * ((o as THREE.SkinnedMesh).isSkinnedMesh ? 1.6 : 1.2) + 0.3, x = P[0] * v.x + P[12], y = P[5] * v.y + P[13], rx = Math.abs(P[0]) * r, ry = Math.abs(P[5]) * r;
    const x0 = Math.max(0, Math.floor((x - rx + 1) * 0.5 * W) - 2), x1 = Math.min(W, Math.ceil((x + rx + 1) * 0.5 * W) + 2);
    const y0 = Math.max(0, Math.floor((y - ry + 1) * 0.5 * H) - 2), y1 = Math.min(H, Math.ceil((y + ry + 1) * 0.5 * H) + 2);
    if (x1 > x0 && y1 > y0) rects.push(x0, y0, x1, y1);
  };

  /** Sort the shadow casters into moving and still, as three's shadow code would meet them (shown, on a layer the camera
   * sees, in the shadow box); the still ones in the box summed into a fingerprint, to see when their set changes. */
  const walk = (o: THREE.Object3D, under: boolean, wanders: boolean) => {
    if (!o.visible) return;
    let sub = under;
    wanders ||= !!o.userData.wanders || (!!o.userData.dynamic && !o.userData.staysPut);
    if (o.castShadow && ((o as THREE.Mesh).isMesh || (o as THREE.Line).isLine || (o as THREE.Points).isPoints)) {
      const shown = o.layers.test(mask) && (!o.frustumCulled || frustum.intersectsObject(o));
      if (moving(o, wanders)) {
        movers.push(o);
        if (!under) roots.push(o); // (one inside another moving thing is drawn with it)
        if (shown) rectOf(o);
        sub = true;
      } else if (shown) {
        const mat = (o as THREE.Mesh).material, mid = Array.isArray(mat) ? -1 : mat.id * (mat.visible ? 1 : -1);
        const gid = (o as THREE.Mesh).geometry.id;
        h1 = Math.imul(h1 ^ o.id, 0x01000193) ^ gid;
        h2 = (Math.imul(h2 + o.id, 0x9e3779b1) + Math.imul(gid, 31) + mid) | 0;
        if (stats.debug) stillNow.push(o);
      }
    }
    const c = o.children;
    for (let k = 0; k < c.length; k++) walk(c[k], sub, wanders);
  };

  const fbOf = (rt: THREE.WebGLRenderTarget) => (renderer.properties.get(rt) as Fb).__webglFramebuffer!;
  const BITS = gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT;
  /** In place of three's clearing of the map before the moving things are drawn: the still layer put back where they were
   * (or, just after the still layer was drawn, a copy of it kept). Bound as three left it, after. */
  const restore = () => {
    const map = sun.shadow.map!, mapFb = fbOf(map), stillFb = fbOf(still!), W = map.width, H = map.height;
    if (copyDue) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, mapFb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, stillFb);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, BITS, gl.NEAREST);
      copyDue = false;
    } else if (lastRects.length) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, stillFb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, mapFb);
      let area = 0;
      for (let k = 0; k < lastRects.length; k += 4) area += (lastRects[k + 2] - lastRects[k]) * (lastRects[k + 3] - lastRects[k + 1]);
      if (area > 0.4 * W * H || lastRects.length > 256) gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, BITS, gl.NEAREST);
      else for (let k = 0; k < lastRects.length; k += 4) {
        const [x0, y0, x1, y1] = [lastRects[k], lastRects[k + 1], lastRects[k + 2], lastRects[k + 3]];
        gl.blitFramebuffer(x0, y0, x1, y1, x0, y0, x1, y1, BITS, gl.NEAREST);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, mapFb); // (as three's state has it: the map bound for drawing)
  };

  const ensureStill = () => {
    const map = sun.shadow.map!;
    if (still && still.width === map.width && still.height === map.height) return;
    still?.dispose();
    still = new THREE.WebGLRenderTarget(map.width, map.height, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    const target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    renderer.initRenderTarget(still);
    renderer.setRenderTarget(target, face, mip); // (initialising unbinds: bound back)
    copyDue = true;
  };

  const draw = (lights: THREE.Light[], scene: THREE.Object3D, camera: THREE.Camera) => {
    sm.needsUpdate = true;
    orig.call(sm, lights, scene as THREE.Scene, camera);
  };

  sm.render = function (lights, scene, camera) {
    if (!sm.enabled || !sun.castShadow || !sun.visible) dirty = true; // (not drawn meanwhile: drawn whole when back)
    if (!sm.enabled || (!sm.autoUpdate && !sm.needsUpdate) || !lights.includes(sun)) return orig.call(sm, lights, scene, camera);
    if (stats.bypass) return (dirty = true), (sun.shadow.needsUpdate = true), orig.call(sm, lights, scene, camera);
    if (sun.shadow.needsUpdate) dirty = true; // (asked for elsewhere: drawn whole)
    sun.shadow.needsUpdate = false;
    if (lights.some((l) => l !== sun && !!l.shadow && (l.shadow.autoUpdate || l.shadow.needsUpdate))) draw(lights, scene, camera); // the others (the wide shadow) as ever; the sun passed over

    // The box moved again straight after a whole drawing (the view turning: the box, set ahead of you, swings 1 m a
    // degree, so a turn moved it every frame or two, and every move is all the still things drawn again): left as it
    // is for this one frame, the map and its matrix as they were, as every other frame was before the still layer was
    // kept. Turning cost twice what it had. Not when the layers changed (the outside back in view: drawn at once).
    calls++;
    const moved = boxMoved();
    if (moved && !dirty && sun.shadow.map === keyMap && camera.layers.mask === keyMask && calls - builtAt < 2) {
      stats.deferred++;
      sm.needsUpdate = false;
      return;
    }
    pose.set(poseNow); // (looked at now, whatever comes of it)
    now = performance.now();
    sun.shadow.updateMatrices(sun);
    cam = sun.shadow.camera as THREE.OrthographicCamera;
    frustum = sun.shadow.getFrustum();
    mask = camera.layers;
    let changed = dirty || sun.shadow.map !== keyMap || mask.mask !== keyMask, why = dirty ? 'asked' : changed ? 'layers' : '';
    const a = cam.matrixWorld.elements, b = cam.projectionMatrix.elements;
    for (let k = 0; k < 16; k++) {
      if (keyCam[k] !== a[k]) (changed = true), (keyCam[k] = a[k]), (why ||= 'box');
      if (keyCam[16 + k] !== b[k]) (changed = true), (keyCam[16 + k] = b[k]), (why ||= 'box');
    }
    movers.length = roots.length = rects.length = 0;
    h1 = h2 = 0;
    walk(scene, false, false);
    if (h1 !== keyH1 || h2 !== keyH2) (changed = true), (why ||= 'set');
    if (stats.debug) {
      const now2 = new Set(stillNow);
      if (why === 'set') stats.diff = [...[...now2].filter((o) => !stillWas.has(o)).map((o) => '+' + label(o)), ...[...stillWas].filter((o) => !now2.has(o)).map((o) => '-' + label(o))].slice(0, 12);
      stillWas = now2;
      stillNow = [];
    }
    keyH1 = h1;
    keyH2 = h2;
    keyMask = mask.mask;
    stats.movers = movers.length;
    stats.rects = rects.length / 4;

    if (changed) { // the still layer, drawn whole: the moving things left out
      for (const o of movers) o.castShadow = false;
      sun.shadow.needsUpdate = true;
      try { draw([sun], scene, camera); } finally { for (const o of movers) o.castShadow = true; }
      keyMap = sun.shadow.map;
      dirty = false;
      builtAt = calls;
      copyDue = true;
      lastRects = [];
      stats.rebuilds++;
      stats.why = why;
    }
    if (rects.length || lastRects.length) { // the moving things, over the still layer
      ensureStill();
      holder.children = roots;
      renderer.clear = restore;
      sun.shadow.needsUpdate = true;
      try { draw([sun], holder, camera); } finally { renderer.clear = clear; holder.children = []; }
      [lastRects, rects] = [rects, lastRects];
      stats.passes++;
    } else if (!changed) stats.skipped++;
    sm.needsUpdate = false;
  };
  return stats;
}
