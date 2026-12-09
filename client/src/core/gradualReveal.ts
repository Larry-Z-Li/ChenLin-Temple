import * as THREE from 'three';
import { pictureCap } from './phoneMemory';

type Drawable = THREE.Object3D & { isMesh?: boolean; isLine?: boolean; isPoints?: boolean; isInstancedMesh?: boolean; geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[]; instanceMatrix?: THREE.InstancedBufferAttribute; instanceColor?: THREE.InstancedBufferAttribute | null };
type ShadowLight = THREE.Light & { shadow: THREE.LightShadow; isDirectionalLight?: boolean; isSpotLight?: boolean };

/** A material's properties that may hold a picture (each is sent to the graphics chip the first time its material is drawn). */
/**
 * Each new picture counts as at least this share of a frame's, however small: sending one has its own cost, some
 * 3.5 ms each on a Mac (its smaller copies made, its colours converted, a drawn label read off its canvas), and fifty
 * in a frame (turning round in a hall's door to the plaza behind) held that frame 170 ms. So a frame takes six at most.
 */
const PICTURES_A_FRAME = 6;
/** The view turned this far (cos 25°), or moved this far (m), since the looking last stopped: it looks again. */
const TURN_COS = Math.cos((25 * Math.PI) / 180), MOVE_M = 20;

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
 * again when the view jumps (the camera moved far in one frame, or the halls it can see into changed), and when it has
 * turned or walked a way since: turning to the middle of the temple for the first time, all it had there was sent in
 * one frame, and the game stopped dead for a moment.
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
  private dir = new THREE.Vector3();
  /** Where the view was, and which way it looked, when the looking last stopped. */
  private offDir = new THREE.Vector3();
  private offAt = new THREE.Vector3();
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
  /** The frame time, smoothed (ms): what the share goes by. */
  private avgDt = 0;

  /**
   * `share`: bytes of new vertices and pictures a frame may take at 30 frames a second (one thing always goes in,
   * however large). A slower frame takes more, in step with the time it took, up to four shares: counted by the frame
   * alone, a phone drawing ten frames a second while it loads took three times as long to see the temple fill in.
   */
  constructor(private share: number) {}

  /** Nothing in view held back for a run of frames: all there is to see from here has been sent. */
  get settled() {
    return !this.on;
  }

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

  /** The least a new picture counts as (none when there's no limit: ?noreveal, local runs). */
  private pictureMin() {
    return Number.isFinite(this.share) ? this.share / PICTURES_A_FRAME : 0;
  }

  private texBytes(t: THREE.Texture) {
    const im = t.image as { width?: number; height?: number; data?: { byteLength?: number } } | { width?: number; height?: number }[] | undefined;
    if (!im) return 0;
    const ct = t as THREE.CompressedTexture;
    if (ct.isCompressedTexture && ct.mipmaps?.length) return ct.mipmaps.reduce((n, mip) => n + (mip.data?.byteLength ?? 0), 0);
    const cap = pictureCap(); // (a phone on low: sent no larger than this, core/phoneMemory.ts)
    const one = (i: { width?: number; height?: number }) => { const w = i?.width ?? 0, h = i?.height ?? 0, k = cap && Math.max(w, h) > cap ? cap / Math.max(w, h) : 1; return w * h * k * k * 4; };
    return (Array.isArray(im) ? im.reduce((n, i) => n + one(i), 0) : one(im)) * (t.generateMipmaps ? 1.34 : 1);
  }

  /** Whether anything of this hasn't been sent yet (cheap: no frustum test). */
  private maybeNew(d: Drawable) {
    if (!this.geos.has(d.geometry!) || (d.isInstancedMesh && !this.insts.has(d))) return true;
    const mat = d.material;
    if (mat) for (const m of Array.isArray(mat) ? mat : [mat]) if (m && !this.mats.has(m)) return true;
    return false;
  }

  /**
   * What drawing this for the first time would send (0: all of it has been drawn before). `inView`: drawn on the
   * screen, pictures and all; otherwise only into a shadow, which sends its vertices but none of its pictures. (Counted
   * as sent when they'd only gone into a shadow, every picture in the wide shadow's reach, the whole valley, was marked
   * sent in the first frames, and went to the chip uncounted, all together, the first time you faced it.)
   */
  private cost(d: Drawable, inView: boolean): number {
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
    if (mat && inView) {
      for (const m of Array.isArray(mat) ? mat : [mat]) {
        if (!m || this.mats.has(m)) continue;
        fresh = true;
        const any = m as unknown as Record<string, THREE.Texture | undefined> & { uniforms?: Record<string, { value?: unknown }> };
        for (const k of MAPS) {
          const t = any[k];
          if (t?.isTexture && !this.texs.has(t)) bytes += Math.max(this.pictureMin(), this.texBytes(t));
        }
        if (any.uniforms) for (const k in any.uniforms) {
          const t = any.uniforms[k]?.value as THREE.Texture | undefined;
          if (t?.isTexture && !this.texs.has(t)) bytes += Math.max(this.pictureMin(), this.texBytes(t));
        }
      }
    }
    return fresh ? Math.max(1, bytes) : 0;
  }

  /** Drawn this frame: none of it is new after this (its pictures only if it was drawn on the screen). */
  private admit(d: Drawable, inView: boolean) {
    this.geos.add(d.geometry!);
    if (d.isInstancedMesh) this.insts.add(d);
    const mat = d.material;
    if (!mat || !inView) return;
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
    if (this.warming && (d.isMesh || d.isLine || d.isPoints) && d.geometry && o.layers.test(mask) && !this.maybeNew(d) && !o.children.length) {
      o.visible = false; // (sent before: not drawn again ahead, only what's new is)
      this.held.push(o);
      return;
    }
    if ((d.isMesh || d.isLine || d.isPoints) && d.geometry && o.layers.test(mask) && this.maybeNew(d)) {
      // in view, or casting its shadow into it (the shadow's own drawing sends its vertices just the same)
      const inView = d.frustumCulled === false || this.frustum.intersectsObject(d);
      let seen = inView;
      if (!seen && d.castShadow) for (const f of this.shadowFrusta) if (f.intersectsObject(d)) { seen = true; break; }
      const cost = seen ? this.cost(d, inView) : 0;
      if (cost > 0) {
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
          this.admit(d, inView);
        } else {
          o.visible = false; // (for this frame: see after)
          this.held.push(o);
          return; // (what hangs from it waits with it)
        }
      }
    }
    const kids = o.children;
    for (let i = 0; i < kids.length; i++) this.walk(kids[i], mask);
  }

  /** Just before the frame is drawn. */
  before(scene: THREE.Scene, camera: THREE.Camera) {
    // The frame time, every frame, looking or not. (Timed only while looking, the first frame after a quiet spell
    // counted the whole spell as its own time and took four shares: 128 MB on a computer, fifty pictures in one frame,
    // the moment you turned to something new.) By the frames' usual time, not the last one's: one slow frame, itself
    // often a sending one, gave the next four shares, and that one was slow in turn. A phone loading at ten frames a
    // second still gets its three.
    const now = performance.now(), dt = Math.min(250, this.lastFrame ? now - this.lastFrame : 33);
    this.lastFrame = now;
    this.avgDt = this.avgDt ? this.avgDt * 0.85 + dt * 0.15 : dt;
    // a jump of the view: a new place (put back, fast travel, the flight's end), or other halls' insides in sight
    const p = camera.position, mask = camera.layers.mask;
    if (mask !== this.lastMask || !(p.distanceToSquared(this.lastAt) < 100)) this.arm();
    this.lastMask = mask;
    this.lastAt.copy(p);
    camera.getWorldDirection(this.dir);
    if (!this.on && (this.dir.dot(this.offDir) < TURN_COS || p.distanceToSquared(this.offAt) > MOVE_M * MOVE_M)) (this.on = true), (this.quiet = 0); // (turned or walked a way: things not yet drawn may be in view)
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
    this.left = this.share * Math.min(4, Math.max(1, this.avgDt / 33));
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
    if (this.quiet > 40) (this.on = false), this.offDir.copy(this.dir), this.offAt.copy(p); // (nothing new for a while: no more looking till the view jumps, turns or moves on)
  }

  private warming = false;
  private warmCam: THREE.PerspectiveCamera | null = null;
  private warmAt = new THREE.Vector3(NaN, NaN, NaN);
  private warmQuiet = 0;

  /**
   * On the cloud (fast travel, the flight in): what will be in view where it lands (the camera there at `eye`, looking
   * the way `yaw` faces; on the layers `mask`: the insides of the halls seen from there, core/interiorCull.ts
   * flightLayers) drawn ahead, before each frame, into one pixel of the screen that the frame then covers: so it's sent
   * to the graphics chip on the way, a share a frame (half the frame's own), not all at once on arrival (the hall at
   * whose door it lands: its altar, its statues, its paintings). Only what's new is drawn ahead; with nothing new for a
   * run of frames, it stops till the next flight. Drawn as the screen is (the same lights: the same shaders, none built
   * for it), its shadows not drawn again.
   */
  warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, like: THREE.PerspectiveCamera, eye: THREE.Vector3, yaw: number, mask: number) {
    if (!this.warmAt.equals(eye)) (this.warmAt.copy(eye), (this.warmQuiet = 0)); // (a new flight)
    if (this.warmQuiet > 20 || !Number.isFinite(this.share)) return;
    const cam = (this.warmCam ??= new THREE.PerspectiveCamera());
    if (cam.fov !== like.fov || cam.aspect !== like.aspect || cam.near !== like.near || cam.far !== like.far) (Object.assign(cam, { fov: like.fov, aspect: like.aspect, near: like.near, far: like.far }), cam.updateProjectionMatrix());
    cam.position.copy(eye);
    cam.lookAt(eye.x - Math.sin(yaw) * 10, eye.y - 2, eye.z - Math.cos(yaw) * 10); // (at the rider, and past them the hall)
    cam.updateMatrixWorld();
    cam.layers.mask = mask;
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    this.shadowFrusta.length = 0;
    this.left = this.share * 0.5 * Math.min(4, Math.max(1, this.avgDt / 33));
    this.fresh = 0;
    this.warming = true;
    this.walk(scene, cam.layers);
    this.warming = false;
    this.warmQuiet = this.fresh ? 0 : this.warmQuiet + 1;
    if (this.fresh) {
      const sm = renderer.shadowMap, nu = sm.needsUpdate, ac = renderer.autoClear, auto = scene.matrixWorldAutoUpdate, target = renderer.getRenderTarget();
      sm.needsUpdate = false;
      renderer.autoClear = false;
      scene.matrixWorldAutoUpdate = false; // (placed last frame, and again in the frame's own draw)
      renderer.setRenderTarget(null);
      renderer.setScissorTest(true);
      renderer.setScissor(0, 0, 1, 1);
      renderer.render(scene, cam);
      renderer.setScissorTest(false);
      renderer.setRenderTarget(target);
      scene.matrixWorldAutoUpdate = auto;
      renderer.autoClear = ac;
      sm.needsUpdate = nu;
    }
    this.after();
  }

  /** Just after it: what was held back is put back (and comes up for its turn in the next frame). */
  after() {
    for (let i = 0; i < this.held.length; i++) this.held[i].visible = true;
    this.held.length = 0;
  }
}
