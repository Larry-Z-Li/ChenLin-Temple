import * as THREE from 'three';

type Drawable = THREE.Object3D & { isMesh?: boolean; isLine?: boolean; isPoints?: boolean; isInstancedMesh?: boolean; geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[]; instanceMatrix?: THREE.InstancedBufferAttribute; instanceColor?: THREE.InstancedBufferAttribute | null };
type ShadowLight = THREE.Light & { shadow: THREE.LightShadow; isDirectionalLight?: boolean; isSpotLight?: boolean };

/** A material's properties that may hold a picture (each is sent to the graphics chip the first time its material is drawn). */
const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap', 'lightMap', 'displacementMap', 'specularMap', 'envMap', 'gradientMap', 'matcap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'transmissionMap', 'thicknessMap', 'sheenColorMap', 'sheenRoughnessMap', 'iridescenceMap', 'specularIntensityMap', 'specularColorMap'] as const;

/**
 * What a frame hands the graphics chip for the first time, kept to a share a frame.
 *
 * three sends a mesh's vertices and a material's pictures to the graphics chip the first time each is drawn. The first
 * frame of a visit draws the whole temple from the mountain: every mesh and every picture in view, some 1,300 and 170 of
 * them, hundreds of megabytes, all in that one frame. On iPhones the browser gave the graphics up as hung, or out of
 * memory, a tenth of a second in (a black screen at the start, on Low graphics too), though the shaders were built by
 * then (see warmShaders). The same again, smaller, on being put back after an update's reload, on fast travel, and on
 * walking into a hall (its statues and paintings all at once).
 *
 * So: before a frame is drawn, the things in view that haven't been drawn before are counted up by what they'd send,
 * and those past the frame's share are hidden for that frame (and put straight back after it): they come in over the
 * next frames instead. Behind the loading screen's fade at the start; elsewhere, a second of things arriving.
 *
 * It looks each frame only while it's finding things: after a run of frames with nothing new it stops, and starts
 * again when the view jumps (the camera moved far in one frame, or the halls it can see into changed).
 */
export class GradualReveal {
  private geos = new WeakSet<THREE.BufferGeometry>();
  private mats = new WeakSet<THREE.Material>();
  private texs = new WeakSet<THREE.Texture>();
  private insts = new WeakSet<THREE.Object3D>();
  private held: THREE.Object3D[] = [];
  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private inv = new THREE.Matrix4();
  private lights: ShadowLight[] | null = null;
  private shadowFrusta: THREE.Frustum[] = [];
  private on = true;
  private quiet = 0;
  private lastMask = -1;
  private lastAt = new THREE.Vector3(NaN, NaN, NaN);
  private left = 0;
  private fresh = 0;
  /** A local run's log, frame by frame while it's looking: megabytes and things let in, things held, and the largest one let in (its name or type, and megabytes). Not kept in the live build. */
  readonly log: [mb: number, things: number, held: number, biggest: string][] | null = import.meta.env.DEV ? [] : null;
  private frameMb = 0;
  private frameThings = 0;
  private big = { mb: 0, what: '' };
  /** For the bug reports: frames that held something back, the most held in one, megabytes counted in, and things brought in. */
  readonly stats = { frames: 0, most: 0, mb: 0, things: 0 };

  private lastFrame = 0;

  /**
   * `share`: bytes of new vertices and pictures a frame may take at 30 frames a second (one thing always goes in,
   * however large). A slower frame takes more, in step with the time it took, up to four shares: counted by the frame
   * alone, a phone drawing ten frames a second while it loads took three times as long to see the temple fill in.
   */
  constructor(private share: number) {}

  /** Look again for a while (the view has jumped). */
  arm() {
    this.on = true;
    this.quiet = 0;
    this.lights = null; // (found afresh: lights come and go with the halls)
  }

  /** A short note for a bug report: "rv 14f/212 · 96 MB" (frames that held things back / the most held at once · sent so far). */
  note() {
    return `rv ${this.stats.frames}f/${this.stats.most} · ${Math.round(this.stats.mb)} MB`;
  }

  private texBytes(t: THREE.Texture) {
    const im = t.image as { width?: number; height?: number; data?: { byteLength?: number } } | { width?: number; height?: number }[] | undefined;
    if (!im) return 0;
    const ct = t as THREE.CompressedTexture;
    if (ct.isCompressedTexture && ct.mipmaps?.length) return ct.mipmaps.reduce((n, mip) => n + (mip.data?.byteLength ?? 0), 0);
    const one = (i: { width?: number; height?: number }) => (i?.width ?? 0) * (i?.height ?? 0) * 4;
    return (Array.isArray(im) ? im.reduce((n, i) => n + one(i), 0) : one(im)) * (t.generateMipmaps ? 1.34 : 1);
  }

  /** What drawing this for the first time would send (0: all of it has been drawn before), and whether any of it is new. */
  private cost(d: Drawable): number {
    let bytes = 0, fresh = false;
    const g = d.geometry!;
    if (!this.geos.has(g)) {
      fresh = true;
      for (const name in g.attributes) {
        const a = g.attributes[name] as THREE.BufferAttribute & { data?: { array: ArrayLike<number> & { byteLength: number } } };
        bytes += (a.data?.array ?? (a.array as unknown as { byteLength: number })).byteLength ?? 0;
      }
      if (g.index) bytes += (g.index.array as unknown as { byteLength: number }).byteLength;
    }
    if (d.isInstancedMesh && !this.insts.has(d)) {
      fresh = true;
      bytes += ((d.instanceMatrix?.array as unknown as { byteLength: number })?.byteLength ?? 0) + ((d.instanceColor?.array as unknown as { byteLength: number })?.byteLength ?? 0);
    }
    const mat = d.material;
    if (mat) {
      for (const m of Array.isArray(mat) ? mat : [mat]) {
        if (!m || this.mats.has(m)) continue;
        fresh = true;
        const any = m as unknown as Record<string, THREE.Texture | undefined> & { uniforms?: Record<string, { value?: unknown }> };
        for (const k of MAPS) {
          const t = any[k];
          if (t?.isTexture && !this.texs.has(t)) bytes += this.texBytes(t);
        }
        if (any.uniforms) for (const k in any.uniforms) {
          const t = any.uniforms[k]?.value as THREE.Texture | undefined;
          if (t?.isTexture && !this.texs.has(t)) bytes += this.texBytes(t);
        }
      }
    }
    return fresh ? Math.max(1, bytes) : 0;
  }

  /** Drawn this frame: none of it is new after this. */
  private admit(d: Drawable) {
    this.geos.add(d.geometry!);
    if (d.isInstancedMesh) this.insts.add(d);
    const mat = d.material;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      if (!m || this.mats.has(m)) continue;
      this.mats.add(m);
      const any = m as unknown as Record<string, THREE.Texture | undefined> & { uniforms?: Record<string, { value?: unknown }> };
      for (const k of MAPS) if (any[k]?.isTexture) this.texs.add(any[k]!);
      if (any.uniforms) for (const k in any.uniforms) {
        const t = any.uniforms[k]?.value as THREE.Texture | undefined;
        if (t?.isTexture) this.texs.add(t);
      }
    }
  }

  private walk(o: THREE.Object3D, mask: THREE.Layers) {
    if (!o.visible) return;
    const d = o as Drawable;
    if ((d.isMesh || d.isLine || d.isPoints) && d.geometry && o.layers.test(mask)) {
      const cost = this.cost(d);
      if (cost > 0) {
        // in view, or casting its shadow into it (the shadow's own drawing sends its vertices just the same)
        let seen = d.frustumCulled === false || this.frustum.intersectsObject(d);
        if (!seen && d.castShadow) for (const f of this.shadowFrusta) if (f.intersectsObject(d)) { seen = true; break; }
        if (seen) {
          this.fresh++;
          if (this.left > 0) {
            this.left -= cost;
            this.stats.mb += cost / 1e6;
            this.stats.things++;
            if (this.log) {
              this.frameMb += cost / 1e6;
              this.frameThings++;
              if (cost / 1e6 > this.big.mb) this.big = { mb: cost / 1e6, what: `${d.name || d.type}${d.isInstancedMesh ? ' (instanced)' : ''}` };
            }
            this.admit(d);
          } else {
            o.visible = false; // (for this frame: see after)
            this.held.push(o);
            return; // (what hangs from it waits with it)
          }
        }
      }
    }
    const kids = o.children;
    for (let i = 0; i < kids.length; i++) this.walk(kids[i], mask);
  }

  /** Just before the frame is drawn. */
  before(scene: THREE.Scene, camera: THREE.Camera) {
    // a jump of the view: a new place (put back, fast travel, the flight's end), or other halls' insides in sight
    const p = camera.position, mask = camera.layers.mask;
    if (mask !== this.lastMask || !(p.distanceToSquared(this.lastAt) < 100)) this.arm();
    this.lastMask = mask;
    this.lastAt.copy(p);
    if (!this.on) return;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices((camera as THREE.PerspectiveCamera).projectionMatrix, this.inv.copy(camera.matrixWorld).invert()));
    if (!this.lights) {
      this.lights = [];
      scene.traverse((o) => {
        const l = o as ShadowLight;
        if ((l.isDirectionalLight || l.isSpotLight) && l.castShadow && l.shadow) this.lights!.push(l);
      });
    }
    this.shadowFrusta.length = 0;
    for (const l of this.lights) {
      if (!l.visible || !l.castShadow) continue;
      // The shadow's reach as it was last drawn: never worked out afresh here. (It was, every frame: that moved the
      // shadow's place on the ground to where the sun's box is now, while its picture, drawn only every other frame,
      // was still the last one: walking about, every shadow jumped a few centimetres back and forth, frame by frame.)
      this.shadowFrusta.push(l.shadow.getFrustum());
    }
    const now = performance.now(), dt = this.lastFrame ? now - this.lastFrame : 33;
    this.lastFrame = now;
    this.left = this.share * Math.min(4, Math.max(1, dt / 33));
    this.fresh = 0;
    this.frameMb = this.frameThings = 0;
    this.big = { mb: 0, what: '' };
    this.walk(scene, camera.layers);
    if (this.log && this.log.length < 400) this.log.push([+this.frameMb.toFixed(1), this.frameThings, this.held.length, this.big.what ? `${this.big.what} ${this.big.mb.toFixed(1)}` : '']);
    if (this.held.length) {
      this.stats.frames++;
      this.stats.most = Math.max(this.stats.most, this.held.length);
    }
    this.quiet = this.fresh ? 0 : this.quiet + 1;
    if (this.quiet > 40) this.on = false; // (nothing new for a while: no more looking till the view jumps)
  }

  /** Just after it: what was held back is put back (and comes up for its turn in the next frame). */
  after() {
    for (let i = 0; i < this.held.length; i++) this.held[i].visible = true;
    this.held.length = 0;
  }
}
