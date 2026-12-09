import { capRendererPictures, worldLetGo } from './core/phoneMemory';
import { cacheSunShadow } from './core/shadowCache';
import * as THREE from 'three';
import { SKY_PX } from './world/skyChart';
import type { Flower, Fruit } from '../../shared/protocol';
import { ANIMS, type Anim, FLAG_CIRCLE, FLAG_CLOUD, FLAG_INCENSE, FLAG_INCENSE_LIT, FLAG_LISTENING, FLAG_MEETING, FLAG_TRAIL_SHIFT, FLAG_WATER, FLAG_WHEEL, SNAPSHOT_HZ, WHEEL_MAX, WORLDS } from '../../shared/protocol';
import { VIEW_R_OUT } from '../../shared/view';
import { Circumambulation } from './activities/circumambulation';
import { CircleWalk } from './activities/circleWalk';
import { LightTrail } from './world/lightTrail';
import { ChantPanel } from './activities/chantPanel';
import { BEAD_COUNT, Mala } from './activities/beads';
import { CloudRide } from './activities/cloudRide';
import { Instruments } from './activities/instruments';
import { buildFloodlights, buildNightLights, LightPool } from './world/lightPool';
import { nightGlow } from './world/nightGlow';
import { BodhiBell } from './activities/bodhiBell';
import { HallLanterns } from './activities/hallLanterns';
import { LanternBlessing } from './activities/lanternBlessing';
import { Offerings } from './activities/offerings';
import { buildWaterTables, WaterTable } from './activities/waterTable';
import { LiveRoom } from './activities/liveRoom';
import { DeityViewer } from './activities/deityViewer';
import { SeatSession } from './activities/seatSession';
import { SutraReader } from './activities/sutraReader';
import { Ambient } from './audio/ambient';
import { ChantPlayer } from './audio/chantPlayer';
import { audioNote, unlockAudio } from './audio/sfx';
import { loadNote, noteFirstFrame } from './config/diag';
import { Soundscape } from './audio/soundscape';
import { buildBenches } from './buildings/benches';
import { fullStatueCount, updateStatueDetail } from './buildings/statue';
import { drawStatueShadows } from './buildings/statueLight';
import { bootLoads } from './core/loadQueue';
import { initModelLoading } from './core/modelLoader';
import { buildDecor } from './buildings/decor';
import { buildDecorations } from './buildings/decorations';
import { buildNineSyllables } from './buildings/nineSyllables';
import { buildQimenDoors } from './buildings/qimenDoors';
import { buildEaveLanterns, buildHall } from './buildings/hall';
import { buildLecterns } from './buildings/lecterns';
import { buildHuts, buildPerfumeHut } from './buildings/hut';
import { buildSeedHut } from './buildings/seedHut';
import { Garden } from './activities/garden';
import { Perfume } from './activities/perfume';
import { buildPagodas } from './buildings/pagodas';
import { buildMapBoard } from './buildings/mapBoard';
import { updateThangkas } from './buildings/thangka';
import { buildNewsBoards } from './buildings/newsBoards';
import { PrayerWheels } from './buildings/prayerWheels';
import { GreatWheels } from './buildings/greatWheel';
import { buildMountainStupas, buildStupas } from './buildings/stupas';
import { showCard } from './ui/hallCard';
import { closeThangka, thangkaShown } from './ui/thangkaView';
import { saveResume, type Resume } from './ui/resume';
import { TREE_PLOT_SPOTS, BASIN, BODHI_TREE, CHERRY_GROVE, GREAT_STUPA, HALLS, hallHalf, hallYaw, MOUNTAIN_GATE, PAGODAS, PLAZA, SPAWN, TRAVEL_SPOTS, travelAccess } from './config/layout';
import { notePhase, patchBreadcrumb, writeBreadcrumb } from './config/breadcrumb';
import { zoomReloadReason } from './config/zoomCrumb';
import { beginHighProbe, dropChosenHigh, endHighProbe, fpsCapNow, graphicsLevel, isTouchDevice, saveSettings, setSessionGraphics, settings, takeHighDropped } from './config/settings';
import { gentleStart, leavingOnPurpose, markCrashed, markGentle, phoneTier } from './config/device';
import { loadModelMap, loadThangkas } from './content/manifest';
import { buildModelGallery } from './world/modelGallery';
import { buildCourtLights } from './world/courtLights';
import { buildFlagRing } from './world/flagRing';
import { GarudaFlags } from './activities/garudaFlags';
import { CollisionWorld } from './core/collisions';
import type { WorldContext } from './core/context';
import { Ground } from './core/ground';
import { Input } from './core/input';
import { InteractionSystem } from './core/interaction';
import { getLocale, onLocaleChange, setLocale, t, type I18nKey } from './i18n';
import { NetClient } from './net/netClient';
import { account } from './ui/account';
import { RemotePlayers } from './net/remotePlayers';
import { CameraRig } from './player/cameraRig';
import { LocalPlayer } from './player/localPlayer';
import { Hud } from './ui/hud';
import { BigMap, Minimap } from './ui/minimap';
import { NewsPanel } from './ui/newsPanel';
import { mountJoystick } from './ui/touch';
import { Wayfinder } from './ui/wayfinder';
import { buildGardens, buildRidgePath } from './world/gardens';
import { buildStupaSteles } from './buildings/stupaSteles';
import { buildFlowerGarden } from './world/flowerGarden';
import { Intro } from './world/intro';
import { buildKoi } from './world/koi';
import { buildLanterns } from './world/lanterns';
import { buildLeaves } from './world/leaves';
import { buildBirds } from './world/birds';
import { buildPrayerFlags } from './world/prayerFlags';
import { buildSky, lighting, setDebugHours, setTempleTimeZone } from './world/sky';
import { useColourGrade } from './core/colourGrade';
import { setSurfaceDetail } from './core/surfaceDetail';
import { buildTerrain, buildTerrainSkirt } from './world/terrain';
import { cullFar, farCulled, updateFarCull } from './core/farCull';
import { registerDrawDistance, updateDrawDistance } from './core/drawDistance';
import { mergeRigid, mergeStatic } from './core/staticMerge';
import { warmShaders } from './core/warmShaders';
import { FrameLog } from './core/frameLog';
import { ChipFill } from './core/chipFill';
import { walkLog } from './dev/walkLog';
import { takeGl, timeGl } from './dev/glTiming';
import { splitMaterialKinds } from './core/materialKinds';
import { GradualReveal } from './core/gradualReveal';
import { viewer } from './core/viewer';
import { assignInteriors, assignOutside, flightLayers, flightShows, flightView, hallAt, INSIDE_BITS, interiorLayer, interiorShown, isGlow, updateInteriors, updateOutside, viewInto } from './core/interiorCull';
import { buildVegetation } from './world/vegetation';
import { Wildlife } from './world/wildlife';
import { buildFallsPond, buildPond, buildRiverColliders, buildStream } from './world/water';
import { buildFallsGarden } from './world/fallsGarden';
import { buildFireflies } from './world/fireflies';
import { buildCaveFallsWorld } from './world/caveFallsWorld';
import { buildRocks } from './world/rocks';
import { buildGroundShadows } from './world/groundShadows';
import { AmbientShade } from './core/ambientShade';
import { riverWaterMaterial } from './world/water';

/**
 * Build the world and start rendering. It opens on the entry screen's intro (your monk pacing on the
 * mountain path); `enter()` connects you and flies him down to the plaza by cloud.
 */
export async function startGame(appEl: HTMLElement, uiEl: HTMLElement, onProgress?: (f: number) => void) {
  /** How long the start took, in its three parts (ms since the page opened): sent with a report, to tell a slow download from a slow build from slow shaders. */
  const bootT = { start: performance.now(), models: 0, shaders: 0, ready: 0 };
  let phase: 'intro' | 'play' = 'intro';
  let landing = false;
  /** Name and robe to join with — held back until the cloud lands at the gate, so nobody sees the walk or the flight. */
  let joinAs: { name: string; color: string } | null = null;
  let me: { name: string; color: string } | null = null; // (who you went in as: kept, with where you stand, across an update's reload)
  document.body.classList.add('intro');

  // ---------- Renderer / scene ----------
  // (phones: no multisampling, a plainer shadow filter; their dense screens hide the edges, and their GPUs need the time)
  // (multisampling on phones too: their tiled GPUs do it almost for nothing, and without it every edge is jagged)
  // (a computer beginning on High: the screen without it, the shade smoothing the picture instead: core/ambientShade.ts
  // plainScreen; fixed for the page, so one that changes level meanwhile keeps the edges smooth by the shade's stand-in)
  const plainScreen = !isTouchDevice && graphicsLevel() === 'high' && !(import.meta.env.DEV && location.search.includes('noshade'));
  // (refused as asked, smoothed edges on the fast chip, "Error creating WebGL context": once more, plainly, before the
  // start says 3D is off; the reports had Intel Macs and Windows machines stop there, some only refusing the options)
  const renderer = (() => {
    try {
      return new THREE.WebGLRenderer({ antialias: !plainScreen, powerPreference: 'high-performance' });
    } catch (e) {
      console.warn('[gl] the graphics refused as asked: once more, plainly', e);
      return new THREE.WebGLRenderer({ antialias: false, powerPreference: 'default' });
    }
  })();
  if (import.meta.env.DEV) timeGl(renderer.getContext() as WebGL2RenderingContext); // (a local run: the graphics calls timed for the walk's log, dev/glTiming.ts)
  initModelLoading(renderer); // (the models' KTX2 textures: transcoded to what this GPU keeps compressed)
  capRendererPictures(renderer); // (a phone: pictures sent no larger than 1024, on low 512, core/phoneMemory.ts)
  // (each new shader's error logs asked for, three's check, are waits on the graphics process: four a shader, hundreds
  // of shaders on a first visit. Read here at home; on the live site a broken one shows anyway.)
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // The sun's shadow map is drawn every other frame (see the loop): a few hundred draws saved each time, and the light and
  // its map stay matched in between, so nothing jumps
  renderer.shadowMap.autoUpdate = false;
  useColourGrade(renderer, import.meta.env.DEV && location.search.includes('nograde')); // (the film curve, and the temple's grade: core/colourGrade.ts; ?nograde, local runs: without it, to compare)
  renderer.toneMappingExposure = 1.0;
  appEl.append(renderer.domElement);

  const scene = new THREE.Scene();
  if (import.meta.env.DEV) {
    // Dev only: remember what put each thing into the scene (the builder function and its file, e.g. "buildStupaCourt ·
    // gardens.ts"), so the GPU monitor (`) can say what each row is. Not in the live build.
    const add = scene.add.bind(scene);
    scene.add = ((...objs: THREE.Object3D[]) => {
      const frame = (new Error().stack ?? '').split('\n').slice(2).find((l) => /\.(ts|js)/.test(l) && !/node_modules/.test(l)) ?? '';
      const m = frame.match(/at (?:(.+?) \()?(?:[^()]*\/)?([^/?:() ]+\.(?:ts|js))(?:\?[^:]*)?:(\d+)/);
      const fn = m?.[1]?.replace(/^(new|async) /, '').replace(/^Object\./, '').replace(/ \[as .*\]$/, '');
      const from = m ? (fn ? `${fn} · ${m[2]}` : `${m[2]}:${m[3]}`) : '';
      for (const o of objs) if (from && !o.userData.from) o.userData.from = from;
      return add(...objs);
    }) as typeof scene.add;
  }
  // Near plane at 0.15 m (the rig keeps 0.3 m from walls and 0.4 m from your head): three times the depth
  // precision of 0.05, so thin layers (rugs, frames, plaques) don't flicker against what they lie on.
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.15, 3000);
  // (the start screen looks at everything from far off: a farther near plane there, for the depth to be sharp enough
  // that the halls' foundations don't flicker against the ground; back to 0.15 m once you're in)
  camera.near = 1.5;
  camera.updateProjectionMatrix();
  scene.add(camera); // camera children (prayer beads) need to be in the scene graph
  // The canvas the window's size: on a resize, then looked at again a moment later, on coming back to the page, and once
  // a second besides (two numbers compared; resized only if they differ). An iPhone's Safari tells of a resize before its
  // new size is in (after turning, coming back from another app, its toolbar sliding): the canvas kept the old size, past
  // the screen's edge, and its middle, where you stand, sat off to one side and low (2026-12-08).
  const drawn = new THREE.Vector2();
  const fitCanvas = () => {
    const w = window.innerWidth, h = window.innerHeight;
    if (!w || !h || (renderer.getSize(drawn).x === w && drawn.y === h)) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  const refit = () => (fitCanvas(), setTimeout(fitCanvas, 300), setTimeout(fitCanvas, 1200));
  window.addEventListener('resize', refit);
  window.addEventListener('orientationchange', refit);
  window.visualViewport?.addEventListener('resize', refit);
  document.addEventListener('visibilitychange', () => void (!document.hidden && refit()));
  setInterval(fitCanvas, 1000);

  const ctx: WorldContext = {
    scene,
    collisions: new CollisionWorld(),
    ground: new Ground(),
    interactions: new InteractionSystem(),
    cameraBlockers: [],
    seats: new Map(),
    offeringTables: [],
    instruments: [],
    updaters: [],
    detailMeshes: [],
  };

  // ---------- World ----------
  const sky = buildSky(scene, renderer);
  // The still things' sun shadows kept, only what moves drawn each time (core/shadowCache.ts): computers (the copy is
  // 32 MB of graphics memory; phones are short of it). (?noshadowcache, local runs: without, to compare.)
  const shadowCached = !isTouchDevice && !(import.meta.env.DEV && location.search.includes('noshadowcache'));
  if (shadowCached) {
    const stats = cacheSunShadow(renderer, sky.sun);
    if (import.meta.env.DEV) (window as unknown as { __shadowCache: unknown }).__shadowCache = stats;
  }
  const terrainRoots = ((before) => (buildTerrain(scene), scene.children.filter((c) => !before.has(c))))(new Set(scene.children)); // (the ground: still, for core/interiorCull.ts assignOutside)
  const skirt = buildTerrainSkirt(scene); // beyond the world's edge, for the flight in only (hidden once landed)
  const [models, thangkas] = await Promise.all([loadModelMap(), loadThangkas()]);
  // Builders whose output never moves (apart from parts flagged userData.dynamic): merged into big meshes later.
  const staticRoots: THREE.Object3D[] = [];
  const staticBuild = <T>(fn: () => T): T => {
    const before = new Set(scene.children);
    const r = fn();
    for (const c of scene.children) if (!before.has(c)) staticRoots.push(c);
    return r;
  };
  /** Builders whose output isn't merged (it merges what it can itself) but stays put: only hidden by distance, like the merged world. */
  const distanceRoots: THREE.Object3D[] = [];
  const distanceBuild = (fn: () => void) => {
    const before = new Set(scene.children);
    fn();
    for (const c of scene.children) if (!before.has(c)) distanceRoots.push(c);
  };
  staticBuild(() => buildDecor(ctx));
  staticBuild(() => buildBenches(ctx));
  staticBuild(() => HALLS.forEach((def) => buildHall(ctx, def, models, thangkas)));
  staticBuild(() => buildEaveLanterns(ctx)); // (lanterns all round the halls' eaves: never off, seen from anywhere)
  staticBuild(() => buildLecterns(ctx)); // (help lecterns at the great wheels' stairs and the stupa court's gates)
  staticBuild(() => buildQimenDoors(ctx)); // 九字 doors → fo-qimen-kuji articles (same tunnel as 佛家奇門)
  buildPond(ctx);
  buildFallsPond(ctx);
  distanceBuild(() => buildCaveFallsWorld(ctx)); // (the cliff temple's small pieces, 260 m off from the middle, were drawn from anywhere)
  buildStream(ctx);
  buildRiverColliders(ctx);
  buildFireflies(ctx); // (after dark, over the streams' banks and round the pond)
  const stupas = buildStupas(ctx);
  buildMountainStupas(ctx); // (一百零八塔: with the ridge walk's own, a hundred and eight round the valley: the rest in two rings up on the mountains)
  buildStupaSteles(ctx); // (the stupa's name on a stele at each of its court's gates: a model, when it has downloaded)
  buildPrayerFlags(ctx, stupas);
  const flagRing = buildFlagRing(ctx); // (the ring of lines round the temples Garuda hangs flags on)
  staticBuild(() => buildDecorations(ctx, stupas));
  staticBuild(() => buildLanterns(ctx));
  staticBuild(() => buildGardens(ctx, models));
  staticBuild(() => buildFallsGarden(ctx)); // (瀑布花園: its rocks, stones, trees and shrubs, the statue's mound, the raked sand)
  staticBuild(() => buildFlowerGarden(ctx)); // (walls, paths, edging and lights merge; the beds' instanced flowers stay as they are)
  const waterTableBuilt = staticBuild(() => buildWaterTables(ctx)); // 取水 round the release pond (their bowls stay instanced)
  buildCourtLights(ctx); // (the stupa court's ground lights: on its paving, which the gardens lay)
  const ridge = staticBuild(() => buildRidgePath(ctx));
  staticBuild(() => buildPagodas(ctx));
  staticBuild(() => buildHuts(ctx));
  staticBuild(() => buildSeedHut(ctx)); // (種子舖: seeds for the two gardens)
  const perfumeStations = staticBuild(() => buildPerfumeHut(ctx)); // (製香坊: its three mortars' places)
  buildKoi(ctx);
  buildLeaves(ctx, camera);
  const { orchard } = staticBuild(() => buildVegetation(ctx)); // (fixed scenery: tiled for the draw distance)
  staticBuild(() => buildRocks(ctx)); // boulders and outcrops over the mountainsides

  // Real lights for the hall interiors nearest you (8, or 4 on low graphics); outdoor lamps use the night light map. See lightPool.
  const lights = new LightPool(scene, 8);

  const shade = new AmbientShade(renderer);
  shade.plainScreen = plainScreen;
  /** The soft rounds under small things (world/groundShadows.ts): put away where the shade above does their work. */
  let groundRounds: THREE.Object3D | null = null;
  if (import.meta.env.DEV && location.search.includes('shadeonly')) shade.only = true;
  // High / medium / low graphics: pixel ratio, shadows (high only), grass & flowers, how many lamps really light.
  // On high the resolution adapts (see measure): sharpness gives way first, before shadows or lights.
  // (every device starts at 1.5x, a weak phone at 1x, and steps up after a sustained high frame rate, or down when it sags)
  // On High and Medium never below 1×, the screen's own pixels: below it (tried on computers for a while) the picture
  // went soft and grainy. On Low, where a softer picture is the bargain, it may go on down to 0.85 and 0.75 while the
  // graphics chip still can't keep up; each step on trial like the others (no faster: back up).
  const SCALES = [2, 1.75, 1.5, 1.25, 1, 0.85, 0.75];
  const ONE_X = 4; // (SCALES[ONE_X] === 1)
  const lastStep = () => (graphicsLevel() === 'low' ? SCALES.length - 1 : ONE_X);
  let scaleStep = phoneTier === 'weak' ? 4 : 2;
  /** A step's pixel ratio on this screen: those of 1× and up no sharper than the screen itself; those below as they are. */
  const ratioAt = (i: number) => (SCALES[i] >= 1 ? Math.min(window.devicePixelRatio, SCALES[i]) : SCALES[i]);
  const pixelRatio = () => ratioAt(scaleStep);
  const applyGraphics = () => {
    const level = graphicsLevel(), low = level === 'low', shadows = level === 'high'; // (medium: high without the sun's shadows)
    lights.setActive(low ? 4 : 8);
    scaleStep = Math.min(scaleStep, lastStep()); // (back to 1× from below it, Low left)
    renderer.setPixelRatio(pixelRatio()), (SKY_PX.value = renderer.getPixelRatio());
    if (shadows && !renderer.shadowMap.enabled) sky.sun.shadow.needsUpdate = true; // (back on: drawn whole, not the map kept from before)
    renderer.shadowMap.enabled = shadows;
    sky.sun.castShadow = shadows;
    // (the wide shadow past the near one: world/sky.ts; it's a light, and counted only when shown. Not on phones: its
    // map is another 16 MB of graphics memory, and iPhones on Auto already run out of it flying in: the reports say so)
    sky.wide.visible = shadows && !isTouchDevice;
    // The shade in corners and under things, and the glow round lamps and the deities (core/ambientShade.ts): high
    // graphics. On a phone only when High was chosen by hand (not what Auto settles on), and in its lighter form: on
    // phones there was none of it, so High there had flat corners and no glow at all. (?noshade, local runs: without.)
    shade.lite = isTouchDevice;
    shade.enabled = level === 'high' && (!isTouchDevice || settings.graphics === 'high') && !(import.meta.env.DEV && location.search.includes('noshade'));
    for (const m of ctx.detailMeshes) m.visible = !low;
    setSurfaceDetail(!low); // (the flat colours' wear and grain: core/surfaceDetail.ts)
    if (groundRounds) groundRounds.visible = !low && !shade.enabled; // (after the line above: it's one of those)
    scene.traverse((o) => {
      const mat = (o as THREE.Mesh).material;
      if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((m) => (m.needsUpdate = true));
    });
    patchBreadcrumb({ scale: SCALES[scaleStep], low });
    writeBreadcrumb();
  };
  applyGraphics();
  // Another level picked (by hand, or by Auto): its shaders built first, a few at a time with the temple still drawn at
  // the old level, then switched to. Switching outright built every one of them in the one frame: a phone on Low that
  // had never built the sun's shadow variants froze ten seconds on High. (Only two things change a shader between
  // levels: the sun's shadows, and how many real lights there are; the rest is values, or things shown and hidden.)
  let gfxWant = 0, gfxSwitching = false;
  const asLevel = (level: 'high' | 'medium' | 'low', ask: () => void) => {
    const shadows = level === 'high', was = [renderer.shadowMap.enabled, sky.sun.castShadow, sky.wide.visible] as const;
    renderer.shadowMap.enabled = sky.sun.castShadow = shadows;
    sky.wide.visible = shadows && !isTouchDevice;
    try { lights.asIfActive(level === 'low' ? 4 : 8, ask); } finally { [renderer.shadowMap.enabled, sky.sun.castShadow, sky.wide.visible] = was; }
  };
  const changeGraphics = (say = false) => {
    const want = ++gfxWant, level = graphicsLevel();
    gfxSwitching = true;
    const slow = say ? setTimeout(() => gfxSwitching && hud.toast(t('settings.preparing'), 4000), 500) : 0; // (only if it takes a moment)
    void (async () => {
      try {
        await warmShaders(renderer, scene, camera, level === 'low' ? new Set<THREE.Object3D>(ctx.detailMeshes) : undefined, undefined, (ask) => asLevel(level, ask), true);
      } catch { /* (the graphics lost meanwhile: the page's own handler takes it from there; else switched all the same) */ }
      if (want !== gfxWant) return; // (another picked meanwhile: that one's turn)
      clearTimeout(slow);
      applyGraphics();
      gfxSwitching = false;
      void warmOthers(true); // (this level's other variants, the lights on or off, the lamps' night ones: as at the start)
    })();
  };

  // ---------- Systems ----------
  const input = new Input();
  const net = new NetClient();
  const player = new LocalPlayer(settings.color, settings.name);
  player.pos.y = ctx.ground.heightAt(player.pos.x, player.pos.z);
  scene.add(player.avatar.root);
  const rig = new CameraRig(camera, renderer.domElement);
  const remotes = new RemotePlayers(scene, (x, z) => ctx.ground.heightAt(x, z));

  const ambient = new Ambient();
  const chants = new ChantPlayer();
  // Birdsong comes from the orchard, the Bodhi tree, the cherry avenue and the forest edge.
  const birdPoints = [
    ...TREE_PLOT_SPOTS.filter((_, i) => i % 9 === 4).map((t) => new THREE.Vector3(t.x, 3, t.z)),
    new THREE.Vector3(BODHI_TREE.x, 6, BODHI_TREE.z),
    ...[PLAZA.z - 10, PLAZA.z + 2].flatMap((z) => [new THREE.Vector3(-16, 4, z), new THREE.Vector3(16, 4, z)]),
    new THREE.Vector3(CHERRY_GROVE.x, 4, CHERRY_GROVE.z),
    ...Array.from({ length: 28 }, (_, i) => new THREE.Vector3(BASIN.x + Math.sin(i * 0.2244) * (BASIN.radius - 6), 5, BASIN.z + Math.cos(i * 0.2244) * (BASIN.radius - 6))),
  ];
  const soundscape = new Soundscape(birdPoints);

  const wayfinder = new Wayfinder(scene, uiEl); // (the compass when standing still: Settings, off unless turned on)
  const bigMap = new BigMap(uiEl);
  const openMap = () => (bigMap.isOpen ? bigMap.show(false) : (circle.stop(), seat.endStanding(), bigMap.show(true))); // (closing it leaves your circling or beads be)
  const minimap = new Minimap(uiEl, openMap);
  /** Inside a hall's walls. No flying from there (step outside first), no running, and a slower walk. */
  const insideHall = () => HALLS.some((h) => {
    const [ex, ez] = hallHalf(h);
    return Math.abs(player.pos.x - h.x) < ex && Math.abs(player.pos.z - h.z) < ez;
  });
  buildMapBoard(ctx, () => (circle.stop(), seat.endStanding(), bigMap.show(true)));
  const news = new NewsPanel(uiEl);
  staticBuild(() => buildNewsBoards(ctx, () => (news.isOpen ? news.show(false) : (circle.stop(), seat.endStanding(), news.show(true))))); // (最新更新 boards by the walks: E opens what's new, E again closes it)
  if (/[?&]fps\b/.test(location.search)) settings.showFps = true; // ?fps in the address: show the counter this visit
  const hud: Hud = new Hud(uiEl, {
    onMusic: (on) => {
      ambient.setOn(on);
    },
    onSeatAction: (a) => seat.action(a),
    onStandAction: (a) => phase === 'play' && !circle.active && !landing && !cloud.riding && !bodhiBell.active && seat.standAction(a),
    onChants: () => (chantPanel.isOpen ? chantPanel.show(false) : chantPanel.showAll()),
    onFastTravel: () => (insideHall() && !bigMap.isOpen ? hud.toast(t('travel.inside')) : openMap()),
    onMap: openMap,
    onPrompt: () => (circle.active ? circle.pressE() : gw.controlling ? gw.pressE() : seat.seated ? seat.deityView?.active ? seat.deityView.close() : seat.viewDeity() : useInteraction()),
    onWheelOff: () => (circle.active ? circle.stop() : gw.getOff()),
    onCircle: () => startCircle(),
    onOffer: (kind) => offerings.offer(kind),
    onBow: () => bow(),
    onBeadStep: (dir) => mala.step(dir),
    onGraphics: () => changeGraphics(true),
  });
  // an update's reload: keep where you stand (in the temple, not in the model gallery) to come straight back to it
  hud.beforeReload = () => {
    if (phase !== 'play' || !me || tester === 'model') return;
    saveResume({ name: me.name, color: me.color, x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: player.yaw });
  };
  account.beforeLeave = hud.beforeReload; // (Google's whole-page sign-in, in WeChat and such: back to the same spot too)
  if (import.meta.env.DEV) addEventListener('pagehide', () => hud.beforeReload?.()); // (local dev: a reload of your own puts you back where you stood too; saving a file doesn't reload, vite.config.ts)
  onLocaleChange(() => hud.refreshText());
  // Start page: how many are in the temple right now (you only join once you land at the gate).
  const inIntro = () => document.body.classList.contains('intro');
  let headcount: { present: number; max: number } | null = null;
  const headcountListeners = new Set<(present: number, max: number) => void>();
  // The temple is WORLDS servers: yours is the one picked before (kept on this device), or, the first time, the lowest with room.
  type Status = { present: number; max?: number; full?: boolean; worlds?: { present: number; max: number; full: boolean }[] };
  let worlds: { present: number; max: number; full: boolean }[] = [];
  let myWorld = settings.world >= 1 && settings.world <= WORLDS ? settings.world : 1;
  const worldListeners = new Set<(list: typeof worlds, mine: number) => void>();
  const lowestOpen = (list: typeof worlds) => list.findIndex((w) => !w.full) + 1; // (0: none has room)
  // (sent with a bug report from Settings: which server, where you stood, what you were at)
  // `gfx`: what the graphics held (to tell a phone running out of graphics memory from one whose graphics gave up mid-frame).
  hud.bugContext = () => ({ world: myWorld, x: player.pos.x.toFixed(1), z: player.pos.z.toFixed(1), y: player.pos.y.toFixed(1), phase: landing ? 'landing' : phase, gfx: gfxNote(), scale: SCALES[scaleStep], full: fullStatueCount(), slow: slowNote(), load: loadNote(), audio: soundNote() });
  // (the sound as it stood: the audio system, the three volumes, and what was playing; a chant how far in)
  const soundNote = () => {
    const on: string[] = [];
    if (chants.playing) on.push(`chant ${chants.tracks[chants.index]?.id ?? '?'} ${Math.round(chants.time)}/${Math.round(chants.duration)} s`);
    const v = (n: number) => Math.round(n * 100);
    return [audioNote(), `vol ambient ${settings.musicOn ? v(settings.musicVolume) : 'off'} chant ${v(settings.chantVolume)} fx ${v(settings.sfxVolume)}`, on.length ? on.join(', ') : 'no chant'].join(' · ');
  };
  let slowNote = () => ''; // (the last drops in the frame rate and what each was put down to: set once the frames begin)
  let revealNote = () => ''; // (how the first-time sending went: set once the frames begin)
  // (the start's three parts in seconds: getting the page and its code, building the temple, its shaders)
  const bootNote = () => (bootT.ready ? `boot ${[bootT.start, bootT.models - bootT.start, bootT.shaders - bootT.models, bootT.ready - bootT.shaders].map((ms) => Math.round(ms / 1000)).join('+')} s` : 'boot unfinished');
  // (a computer's graphics chip, as the browser names it: one drawing in software, or on a driver years old, is the slow start and the lost graphics both)
  const chipNote = () => {
    const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    return `chip ${String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '?').slice(0, 60)}`;
  };
  const gfxNote = () => {
    try {
      const m = renderer.info.memory, lost = Number(sessionStorage.getItem('temple.lostAt') || 0);
      return [phoneTier ?? 'desktop', graphicsLevel(), gentleStart ? 'gentle' : '', `px ${renderer.getPixelRatio()}`, `tex ${m.textures}`, `geo ${m.geometries}`, `progs ${renderer.info.programs?.length ?? '?'}`,
        `draws ${renderer.info.render.calls}`, `up ${Math.round(performance.now() / 1000)} s`, `drawn ${livedFor.toFixed(1)} s`, lost ? `lost ${Math.round((Date.now() - lost) / 1000)} s ago` : 'first loss',
        `mem ${(navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? '?'}`, revealNote(), bootNote(), phoneTier ? '' : chipNote()].filter(Boolean).join(' · ');
    } catch {
      return '?';
    }
  };
  const useWorld = (n: number) => {
    myWorld = n;
    net.setWorld(n);
    hud.setWorld(n);
    worldListeners.forEach((fn) => fn(worlds, myWorld));
  };
  useWorld(myWorld);
  const pollHeadcount = () =>
    fetch('/api/status')
      .then((r) => r.json())
      .then((s: Status) => {
        if (!inIntro()) return;
        worlds = s.worlds ?? []; // (an older server lists none: the totals stand for the one world)
        const saved = settings.world >= 1 && settings.world <= WORLDS ? settings.world : 0;
        const mine = saved || lowestOpen(worlds) || 1; // (a saved server stays yours even when full: Enter greys out and the menu offers the others)
        const w = worlds[mine - 1] ?? s;
        hud.setStatus('online', w.present);
        headcount = { present: w.present, max: w.full ? w.present : w.max ?? Infinity }; // (full counts every connection, not just those placed)
        useWorld(mine);
        headcountListeners.forEach((fn) => fn(headcount!.present, headcount!.max));
      })
      .catch(() => {});
  void pollHeadcount();
  const headcountTimer = setInterval(() => (inIntro() ? void pollHeadcount() : clearInterval(headcountTimer)), 10000);
  // Someone took the last place as we landed: practise alone for now (the client keeps retrying), and say so once.
  let toldFull = false;
  // (Our server filled as we landed: another with room takes us instead, and says so. Only if all are full do we wait here.)
  net.on('full', () => {
    void fetch('/api/status')
      .then((r) => r.json())
      .then((s: Status) => {
        const n = lowestOpen(s.worlds ?? []);
        if (!n || n === myWorld) return void (toldFull || ((toldFull = true), hud.toast(t('net.full'))));
        settings.world = n;
        saveSettings();
        useWorld(n);
        hud.toast(t('net.fullMoved', { n }));
      })
      .catch(() => void (toldFull || ((toldFull = true), hud.toast(t('net.full')))));
  });
  void ambient.init().then(() => hud.renderMusic(ambient.available));
  void chants.init();
  void soundscape.init();
  const sutra = new SutraReader(uiEl);
  const chantPanel = new ChantPanel(uiEl, chants);
  chants.onChange(() => hud.setChantPlaying(chants.playing)); // the 梵唄 buttons light up while one plays
  const mala = new Mala(camera);
  if (isTouchDevice) mountJoystick(uiEl, input);

  // Prayer wheels: tap E beside one to push it. Local pushes apply instantly; the server
  // echoes everyone's pushes with the authoritative speed.
  const wheels = staticBuild(() => new PrayerWheels(ctx, (w) => net.pushWheel(w.id))); // (their galleries and pavilions merged with the rest; the drums turn)
  /** Use what's at hand (E, or a tap on the prompt); a prayer wheel's gold button bounces with each push. */
  const useInteraction = (key?: string) => {
    const id = ctx.interactions.current?.id;
    if (ctx.interactions.trigger(key) && id?.startsWith('wheel-')) hud.bumpMash();
  };
  // The great prayer wheel (大轉經輪): queue at a stair, ride an opening round, E to get off. The server turns it.
  const gw = new GreatWheels(ctx, net, player, rig);
  gw.onPress = () => hud.bumpMash(); // (the mash button bounces with each press)
  const garudaFlags = new GarudaFlags(ctx, net, player, hud, flagRing);
  garudaFlags.onHung = () => addMerit(10, 'flag');
  net.on('welcome', (msg) => msg.flags && flagRing.only(msg.flags));
  // an update announced to everyone: a banner up top, counting down (a fresh server, after it, has none)
  net.on('notice', (_kind, inMs) => hud.setUpdateNotice(inMs));
  net.on('welcome', (msg) => hud.setUpdateNotice(msg.notice?.in ?? null));
  // a newer build on the server than this tab: reload into it (an old tab would see, and show others, a world that's moved on)
  net.on('welcome', (msg) => { if (__BUILD__ && msg.build && msg.build !== __BUILD__) hud.reloadForUpdate(); });
  net.on('outdated', () => hud.reloadForUpdate());
  gw.onSpin = () => (addMerit(10, 'greatWheel'), tally('greatWheel')); // 功德 for every full turn of the great wheel you help turn
  net.on('push', (id, by, speed) => wheels.setSpeed(id, speed, false, by === net.id ? 'self' : by)); // whoever pushed last owns its turns
  // 功德: 1 for every 5 turns of a wheel you set going; incense 10, a fruit offered 1, a deer fed 1,
  // a great prostration (大禮拜) 10, hanging a lantern 100, praying for one 20
  // (what's shown is what's left to spend: all earned, less what went on seeds at the seed hut)
  let garden: Garden | undefined;
  const meritLeft = () => Math.max(0, settings.merit - (garden?.spent ?? 0));
  hud.setMerit(meritLeft());
  const addMerit = (n: number, source: string) => {
    settings.merit += n;
    account.addProgress(`merit.${source}`, n); // (the Profile's breakdown; signed-in players only)
    saveSettings();
    hud.meritPop(n, meritLeft()); // "+n" floats over to the 功德 drawer
  };
  /** The Profile's counts (`count.<what>` on the account, signed-in players only): wheels turned, laps, offerings, prayers, lamps. */
  const tally = (what: string, n = 1) => {
    if (!account.current || n <= 0) return;
    account.addProgress(`count.${what}`, n);
    account.save();
  };
  // The socket reads the cookie as it opens: a store hiccup just then, or a sign-in landing while it opened, and it was
  // a guest's while this page showed the account (seeds refused with "sign in", lamps lit not in the Profile, no Profile
  // counts). It joins again, three times at most; still a guest's, the page asks the server, and if that says no one is
  // signed in here any more, it signs out here too.
  let relinks = 0, relinkTimer = 0;
  /** The account the last welcome named (null: a guest's socket; undefined: not joined yet). */
  let joinedAs: string | null | undefined;
  const relink = (wait: number) => {
    clearTimeout(relinkTimer);
    if (relinks >= 3) return void account.recheck();
    relinks++;
    relinkTimer = window.setTimeout(() => account.current && net.reconnect(), wait);
  };
  net.on('welcome', (msg) => {
    clearTimeout(relinkTimer);
    joinedAs = msg.account?.id ?? null;
    if (!account.current || joinedAs === account.current.id) relinks = 0;
    else relink([1000, 4000, 15000][relinks] ?? 0);
  });
  /** Refused as a guest though signed in here: join again at once (and the toast says "try again in a moment"). */
  const refusedAsGuest = () => !!account.current && (relink(0), true);
  // Account: signing in or out re-opens the socket (it reads the cookie when it connects); signing in brings the
  // account's merit and settings (the language too, if it has one). Signed in here after the socket joined as a guest's
  // (the page's own sign-in check answering late, after a failed try): it joins again too.
  account.onChange((acc, kind) => {
    if (acc && kind !== 'update') {
      hud.setMerit(meritLeft());
      hud.syncSettings();
      if (settings.langChosen && settings.lang !== getLocale()) void setLocale(settings.lang);
    }
    if (kind === 'in' || kind === 'out') relinks = 0, net.reconnect();
    else if (acc && joinedAs !== undefined && joinedAs !== acc.id) relink(0); // ('init', or 'update': a confirmation link opened here signs this page in)
  });
  if (account.current) { hud.setMerit(meritLeft()); hud.syncSettings(); } // (it answered before the world was built)
  let wheelTurns = 0;
  // 繞塔: each clockwise lap of the stupa circled on autopilot (press Q there), 20 and, from the first on, a trail of
  // light; laps walked on foot count for nothing
  const circ = new Circumambulation();
  circ.onLap = (n) => {
    addMerit(20, 'circuit');
    tally('lap');
    hud.toast(t('circ.lap', { n }));
  };
  const myTrail = new LightTrail(scene);
  wheels.onTurn = (spinner, turns) => {
    if (spinner !== 'self') return;
    tally('wheel', turns);
    wheelTurns += turns;
    if (wheelTurns < 5) return;
    const n = Math.floor(wheelTurns / 5);
    wheelTurns -= n * 5;
    addMerit(n, 'wheel');
  };
  net.on('welcome', (msg) => {
    for (const id in msg.wheels) wheels.setSpeed(id, msg.wheels[id], true);
  });

  const seat: SeatSession = new SeatSession({ ctx, net, player, rig, hud, mala, sutra });
  seat.deityView = new DeityViewer(scene, uiEl, renderer.domElement, (s) => rig.lookAlong(s.yaw, 0.18, 3.4), player.avatar); // (E on a hall cushion: look at the altar's deities)
  seat.liveRoom = new LiveRoom(net, () => me, (on) => (ambient.hush(on), seat.seatPrompt())); // (a cushion in a hall whose live session is open, from 20 min before: Join, the meeting in the game, the music hushed meanwhile; a curved "Zoom" pane before your face meanwhile, seen by all)
  seat.deityView.onChants = () => { // (cultivation's 梵唄: every chant, opened at this deity's own)
    if (chantPanel.isOpen) return void chantPanel.show(false);
    const id = seat.deityView?.focusedDeity;
    if (id) chantPanel.showAllAt(id);
    else chantPanel.showAll();
  };
  seat.deityView.onLeaveCult = () => chantPanel.show(false);
  seat.deityView.beads = { // (the cultivation's bottom bar: the seat's own beads, counted with its ◀ ▶ or ← →)
    toggle: () => (seat.setFocus('beads'), seat.beadsOut),
    step: (d) => mala.step(d),
    label: () => `${t('beads.count', { n: mala.count, total: BEAD_COUNT })} · ${t('beads.rounds', { n: mala.round + 1 })}`,
  };
  // 大禮拜 earns 功德 only toward the holy: facing (within 30°) a buddha's or bodhisattva's statue in the hall you're in,
  // or out of doors within a little way of one, of the great stupa or of a pagoda; and (within 45°) facing forward
  // anywhere in a hall with an altar, or facing a hall from before its entrance, or the Mountain Gate from before it
  let holy: { x: number; z: number; hall: number; reach: number }[] | null = null;
  const facingHoly = () => {
    if (!holy) {
      holy = [];
      const v = new THREE.Vector3();
      scene.traverse((o) => { if (o.name.startsWith('statue-')) { o.getWorldPosition(v); holy!.push({ x: v.x, z: v.z, hall: hallAt(v.x, v.z), reach: 18 }); } });
      holy.push({ x: GREAT_STUPA.x, z: GREAT_STUPA.z, hall: 0, reach: 40 });
      for (const pg of PAGODAS) holy.push({ x: pg.x, z: pg.z, hall: 0, reach: 22 });
    }
    const p = player.pos, fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), here = hallAt(p.x, p.z);
    const FORWARD = Math.cos(Math.PI / 4);
    for (const h of HALLS) {
      if (h.lamps) continue; // (the lamp hall has no altar)
      const yw = hallYaw(h), s = Math.sin(yw), c = Math.cos(yw), dx = p.x - h.x, dz = p.z - h.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c; // (where you are in the hall's own frame: its front toward +z)
      const inside = Math.abs(lx) < h.width / 2 && Math.abs(lz) < h.depth / 2;
      const beforeDoor = Math.abs(lx) < h.width / 2 + 2 && lz > h.depth / 2 && lz < h.depth / 2 + 14;
      if ((inside || beforeDoor) && fx * -s + fz * -c > FORWARD) return true; // facing in, toward the altar
    }
    if (p.z > MOUNTAIN_GATE.z && p.z < MOUNTAIN_GATE.z + 14 && Math.abs(p.x - MOUNTAIN_GATE.x) < MOUNTAIN_GATE.width / 2 + 4 && -fz > FORWARD) return true;
    return holy.some((h) => {
      const dx = h.x - p.x, dz = h.z - p.z, d = Math.hypot(dx, dz);
      if (d < 0.3 || (h.hall ? h.hall !== here : d > h.reach)) return false;
      return (dx * fx + dz * fz) / d > Math.cos(Math.PI / 6);
    });
  };
  seat.onProstration = () => { if (facingHoly()) addMerit(5, 'prostration'); }; // +5 for each one toward the holy (and no word otherwise)
  gw.onJoin = () => seat.endStanding(); // on the great wheel, everything is put away
  // 繞塔 on autopilot (Q in the court; E mashes for pace; Q again or walking by hand ends it)
  const circle = new CircleWalk(ctx, player, rig, () => remotes.circlers());
  circle.onStart = () => seat.endStanding();
  circle.onPress = () => hud.bumpMash();
  const startCircle = () => {
    if (phase !== 'play' || landing || bodhiBell.active || cloud.riding || gw.controlling || seat.seated || offerings.busy || blessing.active || waterTable.active || perfume.active) return;
    circle.canStart && circle.start();
  };
  sutra.onClose = () => seat.setFocus('sutra'); // the reader's ✕: put the sutra away (seated or standing; beads stay)
  const offerings = new Offerings(ctx, net, hud, orchard, player);
  // The planted gardens: seeds bought with merit at the seed hut, planted in the flower garden's beds and the tree garden's plots.
  const planted = (garden = new Garden(ctx, net, hud, player, camera, () => settings.merit, offerings));
  planted.onMerit = (n) => addMerit(n, 'garden');
  planted.onPurse = () => (hud.setMerit(meritLeft()), hud.setSeeds(planted.seeds));
  // Things only an account does (picking, planting, carrying, water, perfume), asked for by a guest; and the keepers'
  // word to one who throws crops away: a warning in red, and at the day's limit the account banned (a guest from then).
  net.on('needAccount', () => hud.toast(t(refusedAsGuest() ? 'account.relinking' : 'account.needed'), 4000));
  net.on('gardenDenied', (reason) => void (reason === 'login' && refusedAsGuest()));
  net.on('flagDenied', (reason) => void (reason === 'login' && refusedAsGuest()));
  net.on('wishDenied', (reason) => void (reason === 'login' && refusedAsGuest()));
  net.on('cropWarning', () => hud.toast(t('crop.warning'), 7000, true));
  net.on('banned', () => {
    hud.toast(t('crop.banned'), 12000, true);
    account.refresh();
  });
  // the inventory's "discard": gone from the hands here at once, and the server told
  hud.onDiscard = (what, kind) => {
    if (what === 'fruit' && kind) offerings.removeFruit(kind as Fruit);
    else if (what === 'flower' && kind) offerings.takeFlower(kind as Flower);
    net.discard(what, kind);
  };
  // incense 5, a fruit 1 each (a basketful: one "+n"), a flower 3 each, a bowl of water 5
  offerings.onOffered = (kind, n) => (addMerit(kind === 'incense' || kind === 'water' || kind === 'perfume' ? 5 : 3 * n, kind), tally(kind, n)); // (flowers and fruit: 3 each; incense, water, a bottle of perfume: 5)
  const waterTable = new WaterTable(ctx, net, player, hud, offerings, waterTableBuilt);
  waterTable.onStart = () => (circle.stop(), seat.endStanding());
  // Making perfume at the hut's mortars (and picking an almond for it): the view closes in on the mortar while you're at one.
  const perfume = new Perfume(ctx, net, player, hud, offerings, perfumeStations, uiEl);
  perfume.onStart = () => (circle.stop(), seat.endStanding());
  const cloud = new CloudRide(ctx, player, rig, hud);
  bigMap.onTravel = (spot) => {
    if (phase !== 'play' || landing) return; // (the start page's map, or still flying in: a map to look at)
    if (insideHall()) return hud.toast(t('travel.inside'));
    if (seat.seated || player.mode !== 'free') return hud.toast(t('travel.standUp'));
    cloud.flyTo(spot.arrive);
  };
  const wildlife = new Wildlife(ctx, net, offerings, player, () => remotes.positions()); // registers the cat before the instruments pick it up
  wildlife.onFed = () => addMerit(1, 'deer');
  net.on('deerFull', () => hud.toast(t('prompt.deerFull'))); // (someone else's fruit got there first: it has had three today)
  const instruments = new Instruments(ctx, net, player);
  instruments.onMerit = (kind) => addMerit(1, kind === 'greatBell' ? 'bell' : 'bowl'); // 1 for the great bell, 1 for a singing bowl (each at most every 5 s)
  // A lantern wall (光明燈) in every hall (not the open shrines).
  const blessing = new LanternBlessing(ctx, net, player, hud);
  blessing.camera = rig; // (the view from the side, of the one bowing and the deities, while the bows last)
  // The lamp prayer's chorus is sung over a blessing: a chant that was playing waits for it, and goes on after.
  let chantWaits = false;
  blessing.onSinging = (on) => {
    if (on) {
      chantWaits = chants.playing;
      if (chantWaits) chants.fadeOut();
    } else if (chantWaits) {
      chantWaits = false;
      if (!chants.playing) chants.toggle();
    }
  };
  const lanternWalls = staticBuild(() => HALLS.filter((h) => h.kind === 'hall').map((h) => new HallLanterns(ctx, net, hud, player, uiEl, settings.name, h.id, blessing)));
  blessing.onHeld = (id) => lanternWalls.forEach((w) => w.heldChanged(id));
  blessing.onCount = (id, n) => lanternWalls.forEach((w) => w.counted(id, n));
  const lanternColour = (id: string) => lanternWalls.map((w) => w.colourOf(id)).find((c) => c !== null) ?? null;
  remotes.lanternOf = (pid) => blessing.colourHeldBy(pid, lanternColour);
  remotes.lampKindOf = (pid) => {
    const id = blessing.heldBy(pid);
    return id && lanternWalls.find((w) => w.colourOf(id) !== null)?.chalices ? 'chalice' : 'lantern';
  };
  const hallWishes = lanternWalls.find((w) => w.hallId === 'baosheng')!;
  const bodhiBell = staticBuild(() => new BodhiBell(ctx));
  instruments.register(bodhiBell.instrument); // walk up to the great bell and ring it
  for (const w of lanternWalls) w.onHung = (shot) => {
    tally('lamp');
    bodhiBell.ring(shot, () => // once the bell's sequence is over: the note (lighting a lamp earns no merit: blessing does)
      hud.toast(t(HALLS.find((h) => h.id === w.hallId)?.lamps ? 'wish.hungLong' : 'wish.hung'))); // (a month on a hall's wall; six in the lamp hall)
  };
  blessing.onBlessed = () => (addMerit(10, 'blessing'), tally('prayer')); // (any wish, your own too)
  buildNightLights(); // every lamp is registered by now
  buildFloodlights(ctx);
  // Thousands of small static meshes → a few hundred (draw calls are what phones struggle with).
  // `?nomerge` in the address skips it (to tell a merging problem from a modelling one).
  const noMerge = /[?&]nomerge\b/.test(location.search);
  groundRounds = buildGroundShadows(ctx); // (the soft rounds under benches, lecterns, signs and wheel stands: asked for as each was built)

  // Shadows for what stands out of doors. The builders' boxes and cylinders cast one (above a size); anything made as a
  // shape of its own never had it switched on, and thin members never reached the size: a foot bridge's planks and
  // rails, the great wheels, the stupa's terraces, gates and roofs stood in the sun with no shadow under them. So,
  // before the merge (which keeps casters apart from the rest): every solid thing out of doors whose top stands 0.4 m
  // or more above the ground under it casts one. Judged by where its top is, not by its own thickness: a bridge's deck
  // is a hand thick, and a man's height above the stream. The whole scene, not only the fixed scenery: the great
  // wheels turn, and aren't of it.
  //
  // Not: what's inside a hall (the sun doesn't reach it); glass, glows and unlit or shader-drawn things (signs' faces,
  // the sky, water); what lies on the ground (paving, kerbs, steps); the vast (the land itself); nor, of things drawn many
  // at once, those under half a metre across each (grass, pebbles, a bed's blooms, the bottles on a shelf: the sun's
  // map draws 7 cm to a dot, so theirs would be a smudge, and there are a quarter of a million triangles of them).
  // On high graphics only: on medium and low there are no shadows at all.
  {
    const bounds = new THREE.Box3(), size = new THREE.Vector3(), mid = new THREE.Vector3(), item = new THREE.Vector3(), first = new THREE.Matrix4();
    let more = 0, tris = 0;
    const casts = (m: THREE.Mesh) => {
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material & { isMeshStandardMaterial?: boolean; isMeshLambertMaterial?: boolean; isMeshPhongMaterial?: boolean };
      if (!mat || mat.transparent || !(mat.isMeshStandardMaterial || mat.isMeshLambertMaterial || mat.isMeshPhongMaterial) || interiorLayer(m)) return false;
      const im = m as THREE.InstancedMesh, g = m.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (im.isInstancedMesh) {
        if (!im.count) return false;
        if (!im.boundingBox) im.computeBoundingBox();
        bounds.copy(im.boundingBox!);
      } else bounds.copy(g.boundingBox!);
      bounds.applyMatrix4(m.matrixWorld);
      bounds.getSize(size);
      bounds.getCenter(mid);
      if (bounds.max.y - ctx.ground.heightAt(mid.x, mid.z) < 0.4 || Math.max(size.x, size.z) >= 120) return false;
      if (!im.isInstancedMesh) return true; // (a small thing alone is a part of something: a baluster of a bridge's rail, and merged with the rest of it below)
      g.boundingBox!.getSize(item);
      im.getMatrixAt(0, first);
      return Math.max(item.x, item.y, item.z) * first.getMaxScaleOnAxis() * m.matrixWorld.getMaxScaleOnAxis() >= 0.5;
    };
    const visit = (o: THREE.Object3D, indoors: boolean) => {
      indoors ||= !!o.userData.interiorAt;
      const m = o as THREE.Mesh;
      if (m.isMesh && !m.castShadow && !indoors && m.geometry?.attributes?.position && casts(m)) {
        m.castShadow = true;
        more++;
        if (import.meta.env.DEV) tris += ((m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3) * ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1);
      }
      for (const c of o.children) visit(c, indoors);
    };
    scene.updateMatrixWorld(true);
    visit(scene, false);
    if (import.meta.env.DEV) console.info(`[shadows] ${more} more things cast one (${Math.round(tris / 1000)}k triangles)`);
  }
  { // the rivers' water: the shade goes by its surface, not the river bed seen through it (core/ambientShade.ts)
    const water = riverWaterMaterial(), rivers: THREE.Mesh[] = [];
    scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === water) rivers.push(o as THREE.Mesh); });
    shade.addSurfaces(rivers);
  }
  const merged = noMerge ? { before: 0, after: 0 } : mergeStatic(scene, staticRoots, { skip: new Set(ctx.detailMeshes), keepForRaycast: new Set(ctx.cameraBlockers), zone: interiorLayer });
  let rigid = 0;
  if (!noMerge) scene.traverse((o) => o.userData.rigid && (rigid += mergeRigid(o)));
  // Lights render at any distance: every glow (a lamp's halo) is drawn clear of the fog. The things themselves keep the
  // fog and the interiors' culling distance, so far off the temple is its lights.
  scene.traverse((o) => {
    if (!isGlow(o)) return;
    const m = (o as THREE.Sprite).material as THREE.Material & { fog: boolean };
    if (m.fog) (m.fog = false), (m.needsUpdate = true);
  });
  const inside = assignInteriors(scene, new Set(farCulled()));
  // (the still world outside the halls on layers of its own: not drawn from inside a hall with no doorway in view)
  assignOutside([...scene.children.filter((c) => c.name === 'merged'), ...staticRoots, ...distanceRoots, ...terrainRoots], new Set(farCulled()));
  updateOutside(camera, false); // (all of it drawn till then)
  // Things drawn within a fixed distance (lights from anywhere: they aren't meshes): see drawDistance
  registerDrawDistance(scene, new Set(farCulled()), [...staticRoots, ...distanceRoots]);
  // The merged world never moves (its pieces were baked where they stood) and nor does the scene itself: three need not
  // work their matrices out again every frame. (Just measured above, so they're current; everything else still updates itself.)
  scene.matrixAutoUpdate = false;
  for (const c of scene.children) if (c.name === 'merged') c.matrixAutoUpdate = false;
  buildBirds(ctx, camera, () => !!seat.deityView?.voidScene || player.indoors); // (small birds by day, on the roofs at dusk: after the merge, so their perches are found on the roofs as built)
  // The phone ran out of memory for the graphics (the canvas goes black and stays so): counted as a crash (a tier
  // lower: less to hold) and the page reloaded, back to where you stood. A second time within minutes: say so instead.
  // (listening from before the shaders are built: lost while they were, nobody heard it, and the temple opened black)
  renderer.domElement.addEventListener('webglcontextlost', () => {
    writeBreadcrumb(); // (last snapshot before reload, in case the soft report is lost)
    // (Zoom's meeting view started in this page: its own graphics contexts took ours, the browser's count of them full,
    // not the phone's memory: no tier lower for it)
    // (only while a meeting is on: Zoom once loaded and left, a loss is the phone's own, and a tier lower is right)
    const meeting = () => !!document.querySelector('.meet:not(.hidden)') || !!seat.liveRoom?.inMeeting;
    const zoom = !!(window as { ZoomMtgEmbedded?: unknown }).ZoomMtgEmbedded && meeting();
    hud.reportProblem(`[auto] graphics context lost${zoom ? ' (Zoom open)' : ''}`);
    // (in the meeting: no reload, which threw you out of it, Zoom and all, again and again on a phone: the temple stands
    // still behind it, and the page reloads once you leave it, unless the browser gives the graphics back first)
    if (zoom) {
      hud.toast(t('settings.gpuLostMeeting'), 15000);
      const wait = setInterval(() => {
        if (!renderer.getContext().isContextLost()) return clearInterval(wait);
        if (!meeting()) clearInterval(wait), hud.beforeReload?.(), leavingOnPurpose(), location.reload();
      }, 1000);
      return;
    }
    if (document.visibilityState === 'visible' && !zoom) { // (taken from a page in the background: not ours running out)
      // (in the start page's first seconds on a phone: a gentler start from the next load, config/device.ts gentleStart.
      // `livedFor` is declared further down: lost while the temple was still being built, it counts as early too)
      let early = true;
      try { early = livedFor < 3; } catch { /* (before the frames began) */ }
      if (isTouchDevice && phase === 'intro' && early) markGentle();
      markCrashed();
      dropChosenHigh(); // (high picked by hand stood over the tier lower: it came back on high and was lost again)
    }
    try {
      if (Date.now() - Number(sessionStorage.getItem('temple.lostAt') || 0) > 5 * 60_000) {
        sessionStorage.setItem('temple.lostAt', String(Date.now()));
        zoomReloadReason('the graphics context lost, the page reloaded');
        hud.beforeReload?.();
        leavingOnPurpose();
        setTimeout(() => location.reload(), 300); // (the report goes first)
        return;
      }
    } catch { /* (no storage: no reload, or it might never stop) */ }
    hud.toast(t('settings.gpuLost'), 20000);
  });
  // (the graphics given back with no reload, a second loss within minutes: a phone has let go its own copy of the merged
  // world by then (core/phoneMemory.ts chipKeeps), so there's nothing to send the chip again: the page reloads)
  renderer.domElement.addEventListener('webglcontextrestored', () => { if (worldLetGo()) hud.beforeReload?.(), leavingOnPurpose(), location.reload(); });
  // Every shader the temple needs, built a few at a time (see warmShaders): built as each thing first came into view, a
  // phone froze for seconds on its first visit, mid-flight or turning a corner. Behind the loading screen, those for
  // things as they are now (the start page, the flight in); the other variants of each (the hall lights on or off, the
  // lamps' night versions clear of the fog) once the start page shows, with the temple on screen: they were a third of
  // the loading screen's time. Still no freeze at dusk or in a hall, built long before either comes.
  /** The shaders of the variants not on screen now (the hall lights on or off, the lamps' night versions clear of the
   * fog), at this graphics level: a pass at a time. `inPlay`: after a level switch, the temple being played. */
  async function warmOthers(inPlay: boolean, lit = lights.isOn, clear = nightGlow.clear) {
    const t0 = performance.now(), skip = graphicsLevel() === 'low' ? new Set<THREE.Object3D>(ctx.detailMeshes) : undefined, want = gfxWant;
    for (const [on, night] of [[!lit, clear], [lit, !clear], [!lit, !clear]] as const) {
      if (renderer.getContext().isContextLost() || want !== gfxWant) return; // (another level picked meanwhile: its own)
      await warmShaders(renderer, scene, camera, skip, undefined, (ask) => nightGlow.asIf(night, () => lights.asIf(on, ask)), inPlay);
      if (isTouchDevice) await new Promise((r) => setTimeout(r, 1500));
    }
    if (import.meta.env.DEV) console.info(`[shaders] the other variants built in ${Math.round(performance.now() - t0)} ms`);
  }
  // The models and first pictures the temple asked for as it was built, in behind the loading screen (asked: it opened
  // on a valley still filling in, statues and rocks arriving through the start page and the flight in), and before the
  // shaders are built, so theirs are built with the rest. A computer's statues come with them (a phone's only as you
  // come near: buildings/statue.ts); a slow line waits no more than this, then the rest comes in as before.
  patchBreadcrumb({ step: 'models' });
  bootT.models = performance.now();
  writeBreadcrumb();
  await bootLoads((f) => onProgress?.(0.45 * f), isTouchDevice ? 15_000 : 25_000);
  if (import.meta.env.DEV) console.info(`[boot] models in ${Math.round(performance.now() - bootT.models)} ms`);
  patchBreadcrumb({ step: 'shaders' });
  bootT.shaders = performance.now();
  writeBreadcrumb();
  {
    const skip = graphicsLevel() === 'low' ? new Set<THREE.Object3D>(ctx.detailMeshes) : undefined; // (not drawn on low)
    await warmShaders(renderer, scene, camera, skip, (f) => onProgress?.(0.45 + 0.55 * f));
    const lit = lights.isOn, clear = nightGlow.clear;
    // (on a phone, not in the start page's first seconds: there it doubled the shaders in under a second while the temple
    // was still being sent in, and the strong iPhones on High lost their graphics just then, the reports say; so a few
    // seconds on, a pass at a time. After a start whose graphics were lost (gentleStart): not here at all, built as needed)
    if (!gentleStart) setTimeout(() => void warmOthers(false, lit, clear), isTouchDevice ? 6000 : 1200); // (once the loading screen's circle has closed: main.ts)
  }
  patchBreadcrumb({ step: 'ready' });
  bootT.ready = performance.now();
  writeBreadcrumb();
  // Statues: a model of some 150 000 triangles, only drawn within reach (90 m on high, 45 on low: past that it's a few
  // pixels tall). One in a hall, also from wherever you see into its hall through a doorway (core/interiorCull.ts
  // viewInto), as its hall's inside is: on low, from the plaza 70 m before the front hall, its inside showed through the
  // door and its altar stood empty. (Hall statues were meant to be left to their hall's inside; their groups are on the
  // plain layer all the same, so they were cut at this distance too.)
  scene.traverse((o) => {
    if (!o.name.startsWith('statue-') || o.layers.mask & INSIDE_BITS) return;
    const at = o.getWorldPosition(new THREE.Vector3()), hall = hallAt(at.x, at.z);
    // (on the cloud: those of the halls seen from where it lands, from the start, to be sent ahead; none of those flown over)
    cullFar(o, 45, at, hall ? (eye) => flightShows(hall) ?? viewInto(hall, eye) : undefined, hall ? () => flightShows(hall) === false && !interiorShown(hall) : undefined);
  });
  // Dev preview only: where you are, in the corner (to point at places when talking it over).
  // (also on the live site for the test names: "flytest" flies and shows this, "model" goes to the model gallery)
  // Click copies; Ctrl/Cmd+click (or the ↵) opens go panel — last 10 teleports, newest first.
  const XYZ_HIST_KEY = 'temple.xyzHistory';
  type XzSpot = { x: number; z: number };
  const loadXyzHist = (): XzSpot[] => {
    try { return (JSON.parse(localStorage.getItem(XYZ_HIST_KEY) || '[]') as XzSpot[]).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.z)); }
    catch { return []; }
  };
  const rememberXZ = (x: number, z: number) => {
    const spot = { x: +x.toFixed(1), z: +z.toFixed(1) };
    const next = [spot, ...loadXyzHist().filter((p) => p.x !== spot.x || p.z !== spot.z)].slice(0, 10);
    localStorage.setItem(XYZ_HIST_KEY, JSON.stringify(next));
  };
  const parseXZ = (s: string) => {
    const m = /x\s*([-\d.]+).*?z\s*([-\d.]+)/i.exec(s);
    if (m) return { x: +m[1], z: +m[2] };
    const n = s.trim().split(/[\s,]+/).map(Number).filter((v) => !Number.isNaN(v));
    if (n.length >= 3) return { x: n[0], z: n[2] };
    if (n.length >= 2) return { x: n[0], z: n[1] };
    return null;
  };
  const teleportXZ = (x: number, z: number) => {
    if (player.mode !== 'free' || seat.seated) return hud.toast(t('travel.standUp'));
    player.flying = false;
    player.pos.set(x, ctx.ground.heightAt(x, z), z);
    rememberXZ(x, z);
    hud.toast(`→ ${x.toFixed(1)}, ${z.toFixed(1)}`);
  };
  const makeXYZ = () => {
    const root = document.createElement('div');
    root.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;display:flex;align-items:center;gap:6px;font:12px/1.2 ui-monospace,monospace;color:#fff;background:rgba(0,0,0,.45);padding:3px 6px;border-radius:4px;user-select:none';
    const label = document.createElement('span');
    label.style.cursor = 'pointer';
    label.title = 'Click to copy · Ctrl/Cmd+click to go';
    const go = document.createElement('button');
    go.type = 'button';
    go.textContent = '↵';
    go.title = 'Teleport to x z';
    go.style.cssText = 'margin:0;padding:0 4px;border:0;border-radius:3px;background:rgba(255,255,255,.18);color:#fff;font:inherit;cursor:pointer;line-height:1.4';
    const tip = document.createElement('span');
    tip.textContent = 'Copied';
    tip.style.cssText = 'position:absolute;left:0;bottom:calc(100% + 4px);padding:2px 6px;border-radius:4px;background:rgba(0,0,0,.75);white-space:nowrap;opacity:0;pointer-events:none;transition:opacity .15s';
    const panel = document.createElement('div');
    panel.hidden = true;
    // Centre of the screen — the corner pill is too tight for input + history.
    panel.style.cssText = 'position:fixed;left:50%;top:12%;transform:translateX(-50%);z-index:10000;width:min(280px,calc(100vw - 24px));padding:10px;border-radius:10px;background:rgba(20,16,12,.94);color:#f6e7c4;box-shadow:0 12px 32px rgba(0,0,0,.4);font:12px/1.2 ui-monospace,monospace';
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'x z';
    input.style.cssText = 'width:100%;box-sizing:border-box;margin:0 0 8px;padding:6px 8px;border:1px solid rgba(255,255,255,.2);border-radius:4px;background:rgba(0,0,0,.35);color:#fff;font:inherit';
    const hist = document.createElement('div');
    hist.style.cssText = 'display:flex;flex-direction:column;gap:2px;max-height:220px;overflow:auto';
    panel.append(input, hist);
    root.append(label, go, tip);
    document.body.appendChild(panel);
    let tipTimer = 0;
    const showTip = (msg: string) => {
      tip.textContent = msg;
      tip.style.opacity = '1';
      clearTimeout(tipTimer);
      tipTimer = window.setTimeout(() => (tip.style.opacity = '0'), 1200);
    };
    const renderHist = () => {
      hist.replaceChildren();
      const list = loadXyzHist();
      if (!list.length) {
        const empty = document.createElement('div');
        empty.style.cssText = 'opacity:.55;padding:2px 0';
        empty.textContent = 'No recent spots';
        hist.append(empty);
        return;
      }
      list.forEach((p, i) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.textContent = `${i + 1}.  x ${p.x}  z ${p.z}`;
        row.style.cssText = 'margin:0;padding:4px 6px;border:0;border-radius:4px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer';
        row.addEventListener('mouseenter', () => (row.style.background = 'rgba(255,255,255,.12)'));
        row.addEventListener('mouseleave', () => (row.style.background = 'transparent'));
        row.addEventListener('click', () => {
          teleportXZ(p.x, p.z);
          panel.hidden = true;
          showTip('Gone');
        });
        hist.append(row);
      });
    };
    const submitGo = () => {
      const at = parseXZ(input.value);
      if (!at) return showTip('Bad x z');
      teleportXZ(at.x, at.z);
      panel.hidden = true;
      showTip('Gone');
    };
    const askGo = () => {
      const open = panel.hidden;
      panel.hidden = !open;
      if (!open) return;
      input.value = label.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      renderHist();
      input.focus();
      input.select();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') return e.preventDefault(), submitGo();
      if (e.key === 'Escape') return e.preventDefault(), void (panel.hidden = true);
    });
    label.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey) return askGo();
      const text = label.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      if (!text) return;
      void navigator.clipboard.writeText(text).catch(() => {});
      showTip('Copied');
    });
    go.addEventListener('click', (e) => (e.stopPropagation(), askGo()));
    document.addEventListener('pointerdown', (e) => {
      const t = e.target as Node;
      if (!panel.hidden && !panel.contains(t) && !root.contains(t)) panel.hidden = true;
    });
    document.body.appendChild(root);
    return { root, label };
  };
  let devXYZ = import.meta.env.DEV ? makeXYZ() : null, tester: 'fly' | 'model' | null = null;
  // Dev only: ` shows what the GPU is drawing right now, heaviest first (see dev/gpuMonitor.ts; not in the live build)
  if (import.meta.env.DEV)
    void import('./dev/gpuMonitor').then((m) => ctx.updaters.push(m.installGpuMonitor(renderer, scene, camera, (x, z, lx, lz) => {
      if (player.mode !== 'free' || seat.seated) return hud.toast(t('travel.standUp'));
      player.pos.set(x, ctx.ground.heightAt(x, z), z);
      player.yaw = Math.atan2(-(lx - x), -(lz - z));
      rig.setYaw(player.yaw);
    })));
  if (import.meta.env.DEV) console.info(`[static merge] ${merged.before} meshes → ${merged.after}; ${rigid} fewer in moving things; ${inside} inside halls`);
  const bow = (): void => (seat.seated || seat.standingFocus ? seat.bow() : player.gesture("bow", 2.4));

  // Networking
  // Only those near are drawn (see shared/view.ts); the whole temple's headcount and map dots come every 2 s.
  let present = 1, crowd: Float32Array = new Float32Array(0);
  net.on('status', (s) => {
    if (s !== 'online') crowd = new Float32Array(0);
    hud.setStatus(s, present);
  });
  net.on('welcome', (msg) => {
    setTempleTimeZone(msg.tz);
    remotes.reset([]); // (those near come as 'join's)
    present = Math.max(1, msg.present);
    if (msg.world) hud.setWorld(msg.world);
    hud.setStatus('online', present);
  });
  net.on('crowd', (n, dots) => {
    crowd = dots;
    if (n !== present) hud.setStatus(net.status, (present = Math.max(1, n)));
  });
  net.on('join', (p) => remotes.add(p));
  net.on('leave', (id) => remotes.remove(id));
  net.on('snap', (tr) => remotes.applySnapshot(tr));
  /**
   * The map's dots: those drawn for you where they are now, and everyone else where they were at the last crowd (a dot a
   * cell, every 2 s). A crowd dot is dropped only where you or someone drawn for you stands (within HIDE: a cell and a
   * little of 2 s' walking), not everywhere near you: in a crowd you're drawn only the nearest 40, and the rest must
   * still show on the map.
   */
  const HIDE2 = 6 ** 2, FAR2 = (VIEW_R_OUT + 6) ** 2;
  /** Past this many on your server, the map shows no one else: only you (a crowd's dots say little, and give away where people are). */
  const MAP_DOTS_UP_TO = 15;
  const mapOthers = () => {
    if (present > MAP_DOTS_UP_TO) return [];
    const others = remotes.positions(), out: { x: number; z: number }[] = others.slice();
    const shown: { x: number; z: number }[] = [...others, { x: player.pos.x, z: player.pos.z }]; // (a copy: that list is reused)
    for (let i = 0; i < crowd.length; i += 2) {
      const x = crowd[i], z = crowd[i + 1], dx = x - player.pos.x, dz = z - player.pos.z;
      if (dx * dx + dz * dz < FAR2 && shown.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < HIDE2)) continue;
      out.push({ x, z });
    }
    return out;
  };

  // Global keys (lowest priority — the seat handler, registered after, gets first pick while seated)
  input.onKey((e) => {
    if (phase !== 'play' || landing || bodhiBell.active) return false; // the entry screen, the flight down, the bell
    if (perfume.active) return perfume.handleKey(e); // at a mortar: E does the step, Q starts over, Esc leaves; nothing else
    if (thangkaShown() && (e.code === 'KeyE' || e.code === 'Escape')) return !e.repeat && closeThangka(), true; // (a thangka seen whole: put away)
    if (e.code === 'KeyE') {
      if (!e.repeat) circle.active ? circle.pressE() : gw.controlling ? gw.pressE() : useInteraction('E'); // each tap counts; holding doesn't auto-push
      return true;
    }
    if (e.code === 'KeyQ' && circle.active) return !e.repeat && circle.stop(), true;
    if (e.code === 'KeyQ' && gw.controlling) return !e.repeat && gw.getOff(), true;
    if (e.code === 'KeyQ' && !player.flying && circle.canStart) return !e.repeat && startCircle(), true;
    if (e.code === 'KeyB') return !e.repeat && bow(), true;
    // before a hall's offering table: G fruit, H flowers, J water, K perfume (its buttons)
    if ((e.code === 'KeyG' || e.code === 'KeyH' || e.code === 'KeyJ' || e.code === 'KeyK') && offerings.offers) return !e.repeat && offerings.offer(e.code === 'KeyG' ? 'fruit' : e.code === 'KeyH' ? 'flower' : e.code === 'KeyJ' ? 'water' : 'perfume'), true;
    // Standing: 2 beads, 3 sutra (seated, the seat bar handles the number keys).
    // Dev preview only: F toggles flying (never in the live build).
    if ((import.meta.env.DEV || tester) && e.code === 'KeyF' && !e.repeat && !seat.seated && !cloud.riding) {
      player.flying = !player.flying;
      // (landing on the floor under you, from your height: a stair's step, an upper floor, a deck. From the ground's own
      // height it set you down on the floor of the storey below, inside a stair's masonry, hemmed in by its rails)
      if (!player.flying) player.pos.y = ctx.ground.heightAt(player.pos.x, player.pos.z, player.pos.y);
      hud.toast(player.flying ? 'Flying (dev): WASD · Space up · Q down · Shift fast · F to land' : 'Landed');
      return true;
    }
    if (e.code === 'KeyX' && hud.noticeOpen) return hud.setUpdateNotice(null), true; // (X closes the update banner)
    if (e.code === 'KeyM') return openMap(), true;
    if (e.code === 'Escape' && bigMap.isOpen) return bigMap.show(false), true;
    if (e.code === 'Escape' && news.isOpen) return news.show(false), true;
    if (e.code === 'Escape' && blessing.active) return blessing.cancel(), true;
    const openWall = lanternWalls.find((w) => w.isOpen);
    if (e.code === 'Escape' && openWall) return openWall.close(), true;
    if (e.code === 'Escape' && chantPanel.isOpen) return chantPanel.show(false), true;
    if (e.code === 'Escape' && hud.settingsOpen) return hud.toggleSettings(false), true;
    if (e.code === 'Escape' && hud.helpOpen) return hud.toggleHelp(false), true;
    return false;
  });
  input.onKey((e) => seat.handleKey(e));

  // ---------- Loop ----------
  const clock = new THREE.Clock();
  let sendAcc = 0, mapAcc = 0, lastSent = '';
  /** What the avatar shows besides its pose (headphones, incense, the cloud…), as sent with each move. */
  const moveFlags = () => (chants.playing ? FLAG_LISTENING : 0) | (offerings.incense ? FLAG_INCENSE : 0) | (offerings.incense === 2 ? FLAG_INCENSE_LIT : 0) | (cloud.riding ? FLAG_CLOUD : 0) | (gw.turning ? FLAG_WHEEL : 0) | (circle.active ? FLAG_CIRCLE : 0) | blessing.flags | (circ.strength << FLAG_TRAIL_SHIFT) | (waterTable.held === 2 ? FLAG_WATER : 0) | (seat.liveRoom?.inMeeting ? FLAG_MEETING : 0);
  const intro = new Intro(ctx, camera, player, ridge);
  const lookDir = new THREE.Vector3();
  let landYaw = SPAWN.yaw;

  // Frame rate: adaptive pixel ratio; phones on 'auto' boot low then probe high; desktop 'auto' may fall to low.
  // Measured twice a second; a hidden / stalled tab doesn't count.
  let fpsFrames = 0, fpsT = performance.now(), slowFor = 0, playedFor = 0, livedFor = 0, sagFor = 0, easyFor = 0, easyNeed = 10;
  let warmFor = 0, holdFor = 0, probeFailFor = 0, probing = false;
  let trial: { from: number; fps: number; t: number; frames: number } | null = null, floorStep = SCALES.length - 1, floorAt = 0, bigMapAt = 0;
  // The sharpest resolution not yet found too heavy this visit (SCALES index): a step up that sagged within a few seconds
  // isn't tried again (with the 60 cap, a steady 60 shows no headroom, so it was stepping up, sagging to 30, stepping
  // down and, a minute or two later, trying again: 30 one moment, 60 the next, from the same spot)
  let ceilStep = 0, upAt = -Infinity, cpuFor = 0;
  /** The next step softer than now that changes the picture (on a 1× screen the steps down to 1× are all 1×: those are
   * passed over, not tried one by one for nothing, each a resize), within the floor; −1 for none. */
  const softer = () => { for (let j = scaleStep + 1; j <= Math.min(lastStep(), floorStep); j++) if (ratioAt(j) < pixelRatio() - 1e-3) return j; return -1; };
  /** The next step sharper than now that changes the picture, no sharper than the ceiling; −1 for none. */
  const sharper = () => { for (let j = scaleStep - 1; j >= ceilStep; j--) if (ratioAt(j) > pixelRatio() + 1e-3) return j; return -1; };
  const fpsHist: { fps: number; span: number }[] = []; // (the last ~2 s of readings: the baseline a resolution trial is judged against)
  // (only a mid phone that hasn't tried high yet tries it: a weak one never does, a strong one starts there, and so does
  // a mid one once a try held: see graphicsLevel)
  let probeDone = settings.graphics !== 'auto' || !isTouchDevice || settings.autoLow || phoneTier !== 'mid' || settings.autoHigh;
  /** Below a 60 cap, the frame rates the graphics judge by scale down with it (capped at 30, 30 fps is all there is). */
  const capK = () => { const c = fpsCapNow(); return c > 0 && c < 60 ? c / 60 : 1; };
  let saidDropped = false; // (a picked high taken back after a crash: said once you stand in the temple)
  const measure = () => {
    fpsFrames++;
    workMs += performance.now() - frameStart; // (this frame's own work: the game's code and handing the scene to the GPU)
    const now = performance.now(), span = (now - fpsT) / 1000;
    if (span < 0.5) return;
    const fps = fpsFrames / span, work = workMs / fpsFrames;
    fpsFrames = 0;
    fpsT = now;
    const said = frameLog.sample({ fps, work, span, cap: capNow(), draws: renderer.info.render.calls, tris: renderer.info.render.triangles, judge: phase === 'play' && !landing && playedFor >= 8 });
    hud.setFps(fps, renderer.info.render.calls, renderer.getPixelRatio(), work, said.tail, said.why);
    // (a computer's chip slowed down by its own power saving on a heavy view: stepped back up, see core/chipFill.ts)
    chipFill?.tick(fps, Math.min(capNow() || 60, 60), work, frameLog.last.busy, span, phase === 'play' && !landing && playedFor >= 4 && !document.hidden && !seat.liveRoom?.inMeeting && !dry);
    if (import.meta.env.DEV) { // (a local run: the walk written down, see dev/walkLog.ts)
      const r1 = (n: number) => Math.round(n * 10) / 10, r2 = (n: number) => Math.round(n * 100) / 100, L = frameLog.last, d = camera.getWorldDirection(lookDir);
      walkLog({
        t: Date.now(), fps: r1(fps), work: r1(work), gap: Math.round(L.gap), offered: Math.round(L.offered), busy: r2(L.busy), gpu: L.gpu === null ? null : r1(L.gpu), cause: L.cause, why: said.why, fill: chipFill?.on ? 1 : 0, fills: chipFill?.count ?? 0, fillEnd: chipFill?.ended ?? '',
        draws: renderer.info.render.calls, tris: renderer.info.render.triangles, px: renderer.getPixelRatio(), w: innerWidth, h: innerHeight, cap: capNow(),
        x: r1(player.pos.x), y: r1(player.pos.y), z: r1(player.pos.z), cx: r1(camera.position.x), cy: r1(camera.position.y), cz: r1(camera.position.z), dx: r2(d.x), dy: r2(d.y), dz: r2(d.z), yaw: r2(rig.yaw), pitch: r2(rig.pitch),
        gfx: graphicsLevel(), picked: settings.graphics, night: r2(lighting.night), indoors: !!player.indoors, phase: landing ? 'landing' : phase, meeting: !!seat.liveRoom?.inMeeting, panel: !!document.querySelector('.meet:not(.hidden)'),
        deity: !!seat.deityView?.active, hidden: document.hidden, focus: document.hasFocus(), tex: renderer.info.memory.textures, geo: renderer.info.memory.geometries, progs: renderer.info.programs?.length ?? 0,
        heap: Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576),
        ...takeGl(),
      });
    }
    workMs = 0;
    if (!saidDropped && phase === 'play' && !landing) { // (not in the flight in: nothing is said there)
      saidDropped = true;
      if (takeHighDropped()) hud.toast(t('settings.highDropped'), 12000);
    }
    // (in a Zoom meeting nothing is judged: Zoom shares the chip, and a phone draws the temple at 20 a second on purpose,
    // so a slow frame there says nothing about the graphics; it pushed phones to Low for good. Counted afresh once left.)
    if (seat.liveRoom?.inMeeting) return void ((sagFor = slowFor = easyFor = cpuFor = warmFor = probeFailFor = 0), (trial = null), (fpsHist.length = 0));
    // (a computer's chip being stepped back up, see core/chipFill.ts: the slow frames of those seconds aren't the graphics' doing)
    if (chipFill?.settling) return void (sagFor = slowFor = 0);
    // (another graphics level's shaders being built, a few at a time: those seconds' hitches aren't the level's doing)
    if (gfxSwitching) return void (sagFor = slowFor = easyFor = cpuFor = warmFor = 0);
    // Any graphics: drop the render resolution a step when the frame rate sags, raise it again when
    // there's room. Only once it's at 1× does desktop 'auto' fall back to low graphics.
    if (span <= 2) {
      // (a sag only counts against the resolution when the pixels could be the cause: if the frame's own work — the game's
      // code and handing the scene to the GPU — already fills most of the frame, fewer pixels won't help, so it stays sharp)
      const cpuBound = work > 0.8 * (1000 / Math.max(fps, 1));
      sagFor = fps < 42 * capK() && !cpuBound && !phoneHeld() ? sagFor + span : 0;
      cpuFor = cpuBound ? cpuFor + span : 0;
      // CPU-bound below the starting 1.5× while actually struggling: back up, the blur bought nothing. Not at full speed
      // (a frame filled with work at 60 is just a busy 60), and never sharper than a step that has already sagged: going
      // back up and sagging down again resized the canvas every few seconds, and each resize froze the game.
      const back = Math.max(2, ceilStep);
      if (cpuFor >= 3 && fps < 50 * capK() && scaleStep > back && !trial) {
        const was = pixelRatio();
        scaleStep = back;
        if (pixelRatio() !== was) renderer.setPixelRatio(pixelRatio()), (SKY_PX.value = renderer.getPixelRatio()); // (no resize for nothing: on a 1× screen it may be the same)
        cpuFor = 0;
        upAt = now; // (if it sags straight after, that step is marked too sharp below: no going back to it)
      }
      easyFor = fps > 57 * capK() ? easyFor + span : 0;
      fpsHist.push({ fps, span });
      while (fpsHist.length > 1 && fpsHist.reduce((a, h) => a + h.span, 0) - fpsHist[0].span >= 2) fpsHist.shift();
      if (floorStep < SCALES.length - 1 && now - floorAt > 60000) floorStep = SCALES.length - 1; // (the lock lapses: try again)
      // A step down in resolution is on trial: if the next few seconds aren't a tenth faster, the pixels weren't what
      // held it back (too many things to draw, say), so it goes back up and won't go that low again this visit.
      if (trial) {
        trial.t += span;
        trial.frames += fps * span;
        if (trial.t >= 3) {
          const got = trial.frames / trial.t;
          // (no change while sitting on a vsync step, 60/30/20..., proves nothing either way: keep the lower resolution, no lock)
          const stuck = [15, 20, 24, 30, 40, 60, 90, 120].some((v) => Math.abs(got - v) < 2.5 && Math.abs(trial!.fps - v) < 2.5);
          if (got < trial.fps * 1.1 && !stuck) {
            scaleStep = floorStep = trial.from;
            floorAt = now;
            renderer.setPixelRatio(pixelRatio()), (SKY_PX.value = renderer.getPixelRatio());
          }
          trial = null;
          sagFor = easyFor = 0;
        }
      }
      const down = !trial && sagFor >= 1.5 ? softer() : -1, up = down < 0 && easyFor >= easyNeed ? sharper() : -1;
      const to = down >= 0 ? down : up, step = to < 0 ? 0 : to > scaleStep ? 1 : -1;
      if (step) {
        if (step > 0) trial = { from: scaleStep, fps: fpsHist.reduce((a, h) => a + h.fps * h.span, 0) / fpsHist.reduce((a, h) => a + h.span, 0), t: 0, frames: 0 };
        scaleStep = to;
        renderer.setPixelRatio(pixelRatio()), (SKY_PX.value = renderer.getPixelRatio());
        sagFor = easyFor = 0;
        if (step > 0) easyNeed = Math.min(120, easyNeed * 2); // stepped up too soon: wait longer next time
        if (step > 0 && now - upAt < 15000) ceilStep = Math.max(ceilStep, scaleStep); // (and that sharper step sagged: not again)
        if (step < 0) upAt = now;
        if (step > 0) return void (slowFor = 0);
      }
      // Touch 'auto', a mid phone's first time: after Low is stable, try High once; remember the outcome (crash mid-try →
      // autoLow next visit; held → it starts high from then on). The switch rebuilds every shader, a freeze of seconds:
      // so only standing in the temple, never on the start page or in the flight down.
      if (!probeDone && settings.graphics === 'auto') {
        const warmNeed = 3, holdNeed = 6;
        if (!probing) {
          warmFor = fps > 55 * capK() ? warmFor + span : 0;
          if (phase === 'play' && !landing && livedFor >= warmNeed && warmFor >= warmNeed) {
            probing = true;
            holdFor = probeFailFor = 0;
            beginHighProbe();
            setSessionGraphics('high');
            changeGraphics();
            hud.renderGraphics();
          }
        } else {
          if (fps < 40 * capK() && !phoneHeld()) probeFailFor += span;
          else (probeFailFor = Math.max(0, probeFailFor - span)), (holdFor += span);
          if (probeFailFor >= 3) {
            probing = false;
            probeDone = true;
            setSessionGraphics('low');
            endHighProbe(false);
            changeGraphics();
            hud.renderGraphics();
            hud.toast(t('settings.autoLow'));
          } else if (holdFor >= holdNeed) {
            const first = !settings.autoHigh;
            probing = false;
            probeDone = true;
            endHighProbe(true);
            hud.renderGraphics();
            if (first) hud.toast(t('settings.autoHigh'));
          }
        }
        return void (slowFor = 0);
      }
      if (softer() >= 0) return void (slowFor = 0); // (resolution can still give: try that first)
    }
    if (span > 2 || phase !== 'play' || playedFor < 8 || settings.graphics !== 'auto' || graphicsLevel() === 'low') return void (slowFor = 0);
    slowFor = fps < 40 * capK() && !phoneHeld() ? slowFor + span : Math.max(0, slowFor - span); // (a 30 cap: judged at 20)
    if (slowFor < 6) return;
    slowFor = 0;
    if (!isTouchDevice && graphicsLevel() === 'high') {
      // a computer: medium first (no sun shadows, no shade in corners: the two dearest things), low only if that's too slow as well
      settings.autoMedium = true;
      setSessionGraphics('medium');
      saveSettings();
      changeGraphics();
      hud.renderGraphics();
      hud.toast(t('settings.autoMedium'));
      playedFor = 0; // (medium judged afresh, from when the rebuild's freeze has passed)
      return;
    }
    settings.autoLow = true;
    settings.autoHigh = false;
    setSessionGraphics('low');
    saveSettings();
    changeGraphics();
    hud.renderGraphics();
    hud.toast(t('settings.autoLow'));
  };
  // What the breadcrumb (see breadcrumb.ts) knows of where you are, twice a second: it's written out at most once a
  // second, and building it every frame was garbage and a pass over every statue, sixty times a second, on a phone.
  let crumbAt = 0;
  const crumb = (fields: () => Parameters<typeof patchBreadcrumb>[0]) => {
    const now = performance.now();
    if (now - crumbAt < 500) return;
    crumbAt = now;
    patchBreadcrumb(fields());
  };
  let frameStart = 0, workMs = 0;
  let lastFrameAt = -Infinity, prevCallAt = 0, gapTick = 0, refreshMs = 1000 / 60, throttledFor = 0, toldThrottled = false;
  let dry: { left: number; gaps: number[]; first: boolean; log: boolean } | null = null;
  /** The frame cap in force now (a phone in a Zoom meeting: the temple, still behind it, at 20 a second; the phone's power and memory left to Zoom). */
  const capNow = () => (isTouchDevice && seat.liveRoom?.inMeeting ? Math.min(20, fpsCapNow() || 20) : fpsCapNow());
  // Why a drop in the frame rate happened, as it happens (core/frameLog.ts): in the readout, with a bug report, and the first of a visit sent in.
  const frameLog = new FrameLog(renderer.getContext(), () => [`${graphicsLevel()} (${settings.graphics === 'auto' ? 'auto' : 'picked'})`, `night ${lighting.night.toFixed(1)}`, player.indoors ? 'indoors' : 'outdoors', `at ${player.pos.x.toFixed(0)} ${player.pos.z.toFixed(0)}`,
    seat.liveRoom?.inMeeting ? 'in a meeting' : document.querySelector('.meet:not(.hidden)') ? 'meeting panel open' : '', seat.deityView?.active ? 'deity view' : '', `${navigator.hardwareConcurrency ?? '?'} cores`].filter(Boolean).join(' · '),
    (text) => hud.reportProblem(text));
  slowNote = () => [frameLog.note(), frameLog.spikeNote()].filter(Boolean).join(' | ') + (chipFill?.count ? ` · chip filled ${chipFill.count}× (${chipFill.ended || 'on'})` : '');
  // a spike's cause, as far as the game can tell: what it newly sent to the graphics chip over that frame (spikePrev: the
  // counts the frame before), and what it was at
  const spikePrev = [0, 0, 0];
  frameLog.spikeWhat = () => {
    const m = renderer.info.memory, pr = renderer.info.programs?.length ?? 0, d = [m.textures - spikePrev[0], m.geometries - spikePrev[1], pr - spikePrev[2]];
    return [d[0] > 0 ? `pictures +${d[0]}` : '', d[1] > 0 ? `meshes +${d[1]}` : '', d[2] > 0 ? `shaders +${d[2]}` : '', phase !== 'play' ? phase : landing ? 'landing' : ''].filter(Boolean).join(', ');
  };
  const chipFill = isTouchDevice || (import.meta.env.DEV && location.search.includes('nofill')) ? null : new ChipFill();
  /** The device itself holds frames to ~30 (Low Power Mode, a hot phone), as the dry frames found; null: not looked yet. */
  let phoneCapped: boolean | null = null;
  /** Frames coming every ~33 ms with a cap of 60 or more, and it's (or may be) the device holding them there, not our
   * work: a low frame rate then says nothing about the graphics, so neither resolution nor graphics is lowered for it.
   * (Before, Low Power Mode took a strong phone, or a MacBook in Safari, to 1× and then to low graphics for good.) */
  const phoneHeld = () => refreshMs > 27 && refreshMs < 40 && (fpsCapNow() === 0 || fpsCapNow() >= 60) && phoneCapped !== false;
  const callGaps: number[] = [];
  let shadowTick = 0;
  /** Shadows drawn this frame? Every other frame; every frame where the still things' shadows are kept (core/shadowCache.ts):
   * then an update is only what moves, and people's shadows move smoothly (and the frames no longer alternate heavy, light). */
  const shadowFrame = () => shadowCached || (++shadowTick & 1) === 0;
  const noOutCull = import.meta.env.DEV && location.search.includes('nooutcull'); // (local runs: the outside drawn from inside the halls too, to compare)
  const lampHall = HALLS.find((h) => h.lamps);
  let inLampHall = false;
  // Dev only: a frame over 80 ms, or a gap that long between frames (something outside the frame: garbage collection, a
  // network message, a timer), is reported in the console with what took the time, new shaders and textures included.
  const stall = import.meta.env.DEV ? { t: 0, last: 0, heap: 0, ratio: 0, parts: [] as [string, number][], programs: 0, textures: 0 } : null;
  const seenPrograms = new Set<unknown>();
  const lap = (k: string) => {
    if (!stall) return;
    const n = performance.now();
    stall.parts.push([k, n - stall.t]);
    stall.t = n;
  };
  const runUpdaters = (dt: number, time: number) => {
    if (!stall) return void ctx.updaters.forEach((u) => u(dt, time));
    lap('before updaters');
    ctx.updaters.forEach((u, i) => {
      const a = performance.now();
      u(dt, time);
      const d = performance.now() - a;
      if (d > 3) stall.parts.push([`updater #${i}${u.name ? ` (${u.name})` : ''}`, d]);
    });
    stall.t = performance.now();
  };
  const stallReport = (shadow: boolean) => {
    if (!stall) return;
    lap('render');
    const total = performance.now() - frameStart, info = renderer.info;
    const progs = info.programs?.length ?? 0, newProgs = progs - stall.programs, newTex = info.memory.textures - stall.textures;
    stall.programs = progs;
    stall.textures = info.memory.textures;
    // which shaders are new, and what in the scene uses them (labelled by the builder that made it)
    if (!seenPrograms.size) (info.programs ?? []).forEach((p) => seenPrograms.add(p)); // (the first frame: everything so far is the start-up's)
    const fresh = (info.programs ?? []).filter((p) => !seenPrograms.has(p));
    fresh.forEach((p) => seenPrograms.add(p));
    if (fresh.length && total > 80) {
      const users = new Map<unknown, string[]>();
      scene.traverse((o) => {
        const ms = (o as THREE.Mesh).material;
        if (!ms) return;
        for (const m of Array.isArray(ms) ? ms : [ms]) {
          const prog = (renderer.properties.get(m) as { currentProgram?: unknown }).currentProgram;
          if (!fresh.includes(prog as never)) continue;
          let a: THREE.Object3D | null = o, label = '';
          while (a && !label) (label = a.userData?.from ?? a.userData?.builder ?? a.name ?? ''), (a = a.parent);
          const list = users.get(prog) ?? users.set(prog, []).get(prog)!;
          if (list.length < 4 && !list.includes(`${m.type} on ${label || o.type}`)) list.push(`${m.type} on ${label || o.type}`);
        }
      });
      console.warn(`[stall] new shaders: ` + fresh.map((p) => (users.get(p) ?? [`${(p as { name?: string }).name ?? '?'} (nothing in view uses it now)`]).join(' / ')).join(' | '));
    }
    if (total > 80)
      console.warn(`[stall] frame ${total.toFixed(0)} ms${shadow ? ' (a shadow frame)' : ''}${newProgs > 0 ? ` · ${newProgs} new shaders` : ''}${newTex > 0 ? ` · ${newTex} new textures` : ''} · ` +
        stall.parts.filter(([, d]) => d > 2).sort((a, b) => b[1] - a[1]).map(([k, d]) => `${k} ${d.toFixed(0)} ms`).join(', '));
  };
  if (stall && typeof PerformanceObserver !== 'undefined') {
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (e.duration > 80) console.warn(`[stall] long task ${e.duration.toFixed(0)} ms (${e.name})`);
      }).observe({ type: 'longtask', buffered: false });
    } catch { /* (not in every browser) */ }
  }
  // What a frame sends the graphics chip for the first time (vertices, pictures), kept to a share a frame: the first
  // frame of a visit used to send the whole temple at once, and phones gave the graphics up (see GradualReveal).
  const reveal = new GradualReveal(import.meta.env.DEV && location.search.includes('noreveal') ? Infinity : isTouchDevice ? (gentleStart ? 1.5e6 : 6e6) : 32e6); // (gentleStart: a quarter as fast, config/device.ts) // (?noreveal, local runs only: all at once as before, to compare)
  revealNote = () => reveal.note();
  if (import.meta.env.DEV) Object.assign(window, { __reveal: reveal, __renderer: renderer, __scene: scene, __camera: camera, __player: player, __rig: rig, __shade: shade, __seat: seat, __ctx: ctx, __bell: bodhiBell }); // (for looking at it in a local run)
  const beadHolder = new THREE.Group();
  beadHolder.matrixAutoUpdate = false;
  const draw = () => {
    frameLog.drawBegin();
    const fv = cloud.riding ? flightView() : null;
    if (fv) reveal.warm(renderer, scene, camera, fv.eye, fv.yaw, flightLayers()); // (on the cloud: what's seen where it lands, sent ahead)
    reveal.before(scene, camera);
    // (lamps bleed light into the dark: core/ambientShade.ts. After dark, and in a hall at any hour: its lamps, candles
    // and lit butter lamps glow there by day too; outdoors by day, the sky and white walls would only haze)
    shade.glow = import.meta.env.DEV && location.search.includes('noglow') ? 0 : Math.max(lighting.night, player.indoors ? 0.7 : 0);
    const dv = seat.deityView, vs = dv?.voidScene; // (the cultivation's void: drawn over the world as it dissolves, and alone once it has gone, which also spares a phone the whole temple)
    if (vs && dv) {
      if (dv.worldHidden) (renderer.setRenderTarget(shade.target(true)), renderer.clear());
      else shade.render(scene, camera, true);
      const ac = renderer.autoClear;
      renderer.autoClear = false;
      renderer.clearDepth();
      const beads = mala.group.visible; // (the beads in hand hang off the camera, which the void isn't drawn with: lent to it for the draw)
      if (beads) camera.updateMatrixWorld(), beadHolder.matrix.copy(camera.matrixWorld), vs.add(beadHolder), beadHolder.add(mala.group);
      renderer.render(vs, camera);
      if (beads) camera.add(mala.group), vs.remove(beadHolder);
      renderer.autoClear = ac;
    } else shade.render(scene, camera); // (to the screen: through the corners' and contacts' shade where that's on, see applyGraphics)
    shade.present();
    reveal.after();
    frameLog.drawEnd();
  };
  let kindsGeo = -1;
  const frame = (now: number) => {
    frameLog.call();
    spikePrev[0] = renderer.info.memory.textures, spikePrev[1] = renderer.info.memory.geometries, spikePrev[2] = renderer.info.programs?.length ?? 0;
    if (stall) {
      // (with the JS heap before and after: a big drop during the gap means it was garbage collection)
      const heap = ((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576;
      if (stall.last && now - stall.last > 120) console.warn(`[stall] ${(now - stall.last).toFixed(0)} ms between frames · heap ${stall.heap.toFixed(0)} → ${heap.toFixed(0)} MB`);
      stall.last = now;
      stall.heap = heap;
      const pr = renderer.getPixelRatio();
      if (stall.ratio && pr !== stall.ratio) console.warn(`[stall] resolution ${stall.ratio}× → ${pr}× (the canvas is resized)`);
      stall.ratio = pr;
    }
    // The frame-rate cap (settings; 60 by default, 0 = as fast as the screen goes). Only refreshes in between are
    // skipped, on a screen faster than the cap (120 Hz with the 60 cap: every other one), with half a refresh of slack
    // for the browser's timing jitter: on a 60 Hz screen none ever is. (A tighter test, 1.5 ms, skipped good frames
    // there when their timing wobbled: 60 fell to 30.) The screen's refresh: the middle of the last 40 frame gaps.
    if (prevCallAt) {
      callGaps.push(now - prevCallAt);
      if (callGaps.length > 40) callGaps.shift();
      if (++gapTick % 30 === 0) {
        refreshMs = [...callGaps].sort((a, b) => a - b)[callGaps.length >> 1];
        // Only ~30 frames a second coming, with a cap of 60 or more: either the phone is holding the page back (an iPhone
        // in Low Power Mode, or hot, does this to every page) or our own frames take longer than a refresh (Safari then
        // waits for the next: 30 too). Which one, a few frames drawn with nothing tell (dry, below). Once a visit.
        throttledFor = phase === 'play' && !document.hidden && refreshMs > 27 && refreshMs < 40 && (fpsCapNow() === 0 || fpsCapNow() >= 60) ? throttledFor + 1 : 0;
        if (throttledFor === 2 && !toldThrottled) (toldThrottled = true), (dry = { left: 8, gaps: [], first: true, log: false }); // (soon: the graphics wait on it)
      }
    }
    // A sixth of a second of frames that draw nothing: if they still come only every ~33 ms, the phone is holding it to
    // 30, not our work: say so. (Coming at 60, it's our frames: nothing to say; the sharpness steps handle that.)
    if (dry) {
      if (prevCallAt && !dry.first) dry.gaps.push(now - prevCallAt);
      dry.first = false;
      prevCallAt = now;
      if (--dry.left > 0) return;
      const mid = dry.gaps.sort((a, b) => a - b)[dry.gaps.length >> 1] ?? 0;
      frameLog.dryDone(mid);
      if (!dry.log) {
        phoneCapped = mid > 27;
        if (phoneCapped && isTouchDevice) hud.toast(t('settings.lowPower'), 7000); // (the note speaks of a phone)
      }
      dry = null;
      return;
    }
    prevCallAt = now;
    if (frameLog.takeDry()) return void (dry = { left: 6, gaps: [], first: true, log: true }); // (a drop the numbers don't explain: five frames with nothing drawn tell whose it is)
    const cap = capNow(); // (a phone in a Zoom meeting: the temple, still behind it, at 20 a second; the phone's power and memory left to Zoom)
    if (cap > 0) {
      if (now - lastFrameAt < 1000 / cap - refreshMs / 2) return;
      lastFrameAt = now;
    }
    frameStart = performance.now();
    if (stall) (stall.t = frameStart), (stall.parts.length = 0);
    const dt = Math.min(clock.getDelta(), 0.1);
    viewer.copy(camera.position); // (for the updaters: what's too far to see isn't animated)
    const time = clock.elapsedTime;

    if (phase === 'intro') {
      intro.update(dt);
      lights.update(dt, player.pos);
      for (const u of ctx.updaters) u(dt, time);
      remotes.update(dt, camera);
      sky.update(dt);
      sky.follow(player.pos, camera.getWorldDirection(lookDir), true); // (the wide shadow over the valley he looks down on)
      sky.center(camera.position);
      if (performance.now() - bigMapAt >= 100) (bigMapAt = performance.now()), bigMap.draw(player.pos, player.yaw, mapOthers()); // the start page's map button (10 Hz)
      updateInteriors(camera, graphicsLevel() === 'low' ? 1 : 2);
      updateOutside(camera, false);
      // (the start page: the small things far off — rails, lanterns, props: a pixel or two from the ridge, yet a draw
      // each — hidden by size, as when walking about; and the deer, cats and steles past their distance, as in the
      // flight in and on the ground: 29 deer at about 8 draws each, 300 to 600 m off. On a Mac the start page drew
      // 1,941 a frame at 36 fps. The flight in, on a computer, then shows the small things again, as before.)
      updateDrawDistance(dt, camera.position, graphicsLevel() === 'low' ? 500 : 650);
      updateFarCull(dt, camera.position, graphicsLevel() === 'low' ? 1 : 2);
      updateStatueDetail(dt, camera.position);
      drawStatueShadows(renderer, camera.position);
      crumb(() => ({ scale: SCALES[scaleStep], full: fullStatueCount(), world: myWorld }));
      renderer.shadowMap.needsUpdate = shadowFrame();
      draw();
      if (!livedFor) noteFirstFrame();
      livedFor += dt;
      measure();
      return;
    }
    if (landing && !cloud.riding) {
      landing = false;
      document.body.classList.remove('intro'); // landed: show the HUD
      skirt.visible = false;
      rig.lookAlong(landYaw, 0.3, 6); // one slow pan round to face the temple (or the hall) — only after the start trip
      notePhase('play');
      join();
    }
    crumb(() => ({
      world: myWorld,
      x: +player.pos.x.toFixed(1),
      z: +player.pos.z.toFixed(1),
      y: +player.pos.y.toFixed(1),
      scale: SCALES[scaleStep],
      full: fullStatueCount(),
      land: landing,
      // (what the page held when the browser killed it, for the report sent from the next visit: pictures and
      // geometries on the chip, minutes in, and how much of its own copy of the world a phone had let go, MB)
      tex: renderer.info.memory.textures,
      geo: renderer.info.memory.geometries,
      up: Math.round(performance.now() / 1000),
      freed: Math.round(worldLetGo() / 1048576),
    }));

    cloud.update(dt);
    lights.update(dt, player.pos);
    updateFarCull(dt, camera.position, graphicsLevel() === 'low' ? 1 : 2);
    updateStatueDetail(dt, camera.position); // (statues' full models near the camera only: phones ran out of memory with them all)
    updateThangkas(dt, flightView()?.eye ?? camera.position); // (the scrolls' paintings near the camera only, as they're first come near: the same) (on the cloud: near where it lands, fetched on the way)
    drawStatueShadows(renderer, camera.position); // (a hall statue's own shadows, drawn once when its model arrives: statueLight.ts)
    // (On the flight in, on a computer above low graphics: everything on the site drawn, far and small alike. Not on a
    // phone: what's first drawn is first loaded into its graphics memory, and phones run short of that flying in.)
    updateDrawDistance(dt, camera.position, graphicsLevel() === 'low' ? 500 : 650, landing && !isTouchDevice && graphicsLevel() !== 'low'); // (meshes, the same on every device; far enough that from the ridge the whole temple shows; lights go on regardless)
    updateInteriors(camera, graphicsLevel() === 'low' ? 1 : 2);
    if (cloud.riding || bodhiBell.active || gw.controlling || seat.seated) circle.stop();
    circle.update(dt, input);
    player.indoors = insideHall(); // (in a hall: no running, a slower walk)
    if (!bodhiBell.active && !gw.controlling && !circle.active && !garudaFlags.active && !waterTable.active && !perfume.active) player.update(dt, input, rig.yaw, ctx.collisions, ctx.ground); // stand still while the bell rings
    if (import.meta.env.DEV) player.avatar.root.visible = settings.showAvatar; // (Settings, on a local run: your own figure not drawn, nor its shadow; others still see you)
    if (devXYZ) {
      // yaw 0 = north (−Z); show the cardinal the avatar faces (for correcting 路標 arms).
      const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
      const face = Math.abs(fx) >= Math.abs(fz) ? (fx > 0 ? '東' : '西') : fz > 0 ? '南' : '北';
      const faceEn = ({ 東: 'E', 南: 'S', 西: 'W', 北: 'N' } as const)[face];
      devXYZ.label.textContent = `x ${player.pos.x.toFixed(1)}  y ${player.pos.y.toFixed(1)}  z ${player.pos.z.toFixed(1)}  face ${face}/${faceEn}`;
    }
    // 千燈殿: every time you walk in, a card over the screen (its name, and that it’s kept for urgent wishes)
    if (lampHall) {
      // (on foot on its floor: not flying over it on a cloud, in the fly-in, or landing)
      const onFoot = !cloud.riding && !player.flying && !landing && player.pos.y - ctx.ground.heightAt(player.pos.x, player.pos.z) < 1.2;
      const [ex, ez] = hallHalf(lampHall), inside = onFoot && Math.abs(player.pos.x - lampHall.x) < ex - 0.3 && Math.abs(player.pos.z - lampHall.z) < ez - 0.3;
      if (inside && !inLampHall) {
        showCard(t(lampHall.nameKey as I18nKey), t('lampHall.entry' as I18nKey), t('notice.close'));
      }
      inLampHall = inside;
    }

    document.body.classList.toggle('cinematic', bodhiBell.active || garudaFlags.active || waterTable.active || perfume.active); // the bell's camera: bottom buttons out of the way
    hud.setWheelOff(gw.canLeave || circle.active, circle.active ? 'prompt.circleOff' : 'prompt.gwOff');
    hud.setCircleHint(phase === 'play' && !landing && !circle.active && !gw.controlling && !seat.seated && !cloud.riding && !bodhiBell.active && !offerings.busy && !blessing.active && !waterTable.active && !perfume.active && circle.canStart);
    garudaFlags.update(dt);
    waterTable.update(dt);
    perfume.update(dt);
    // before a hall's offering table: its three buttons (fruit, flowers, water), unless something else has you
    hud.setOffers(phase === 'play' && !landing && !seat.seated && !cloud.riding && !blessing.active && !bodhiBell.active && !garudaFlags.active && !waterTable.active && !perfume.active && !gw.controlling && !circle.active ? offerings.offers : null);
    wayfinder.update(dt, camera, player.pos.x, player.pos.y, player.pos.z, player.speed, phase !== 'play' || landing || seat.seated || player.mode !== 'free' || cloud.riding || gw.controlling || circle.active || bodhiBell.active || offerings.busy || blessing.active || garudaFlags.active || waterTable.active || perfume.active);
    if (bodhiBell.active || garudaFlags.active || waterTable.active || perfume.active) hud.setPrompt(null);
    else if (circle.active) {
      const p = circle.prompt();
      hud.setPrompt(p.text, p.busy, true);
      hud.setMash(circle.mashLevel);
    } else if (gw.controlling) {
      const p = gw.prompt();
      hud.setPrompt(p?.text ?? null, p?.busy, p?.mash);
      if (p?.mash) hud.setMash(gw.mashLevel);
    }
    else if (!seat.seated && !cloud.riding && !offerings.busy && !blessing.active) {
      const it = ctx.interactions.update(player.pos.x, player.pos.z);
      const p = it?.prompt();
      hud.setPrompt(p?.text ?? null, p?.busy, p?.mash, it?.key, p?.label, p?.gold);
      if (p?.mash) hud.setMash(Math.min(1, (wheels.wheels.get(it!.id)?.speed ?? 0) / WHEEL_MAX)); // (a prayer wheel's: glowing with its speed)
    }

    wheels.update(dt);
    offerings.update(dt);
    planted.update(dt);
    blessing.update(dt);
    // (whenever new meshes have come in: their stand-in materials for instanced and skinned kinds, core/materialKinds.ts)
    if (renderer.info.memory.geometries !== kindsGeo) { kindsGeo = renderer.info.memory.geometries; splitMaterialKinds(scene); }
    lap('lights, culling, activities');
    remotes.update(dt, camera);
    lap('other players');
    runUpdaters(dt, time);
    seat.update(dt);
    const duck = chants.playing || blessing.singing ? 0.3 : 1; // lower ambience under chants / chorus
    ambient.duck = soundscape.duck = duck;
    player.avatar.setListening(chants.playing); // (headphones on while a chant plays; the 528Hz meditation music is in the chant list too)
    soundscape.hush = chants.playing && chants.tracks[chants.index]?.folder === 'mingxiang'; // (the 528Hz meditation music: no waterfall or birds under it)
    player.avatar.setMeeting(!!seat.liveRoom?.inMeeting); // (in a live session's meeting: the curved "Zoom" pane before your face; others see it by FLAG_MEETING)
    player.avatar.setIncense(offerings.incense);
    player.avatar.holdBowl(waterTable.held); // (a bowl from the water table, empty or filled)
    mala.update(dt);
    ambient.update(dt);
    chants.update(dt);
    soundscape.update(dt, player.pos, rig.yaw, player.mode === 'free' ? player.avatar.steps : -1);
    if (player.mode === 'free' && !cloud.riding) circ.update(dt, player.pos.x, player.pos.z, circle.active);
    myTrail.update(dt, player.pos, circ.strength);
    player.avatar.setGlow(myTrail.glow * 0.8);
    lap('audio + avatar');

    rig.update(dt, player.pos, seat.seated ? 1.0 : 1.55, ctx.cameraBlockers, ctx.ground);
    bodhiBell.applyCamera(camera);
    garudaFlags.applyCamera(camera, dt); // (Garuda's cinematic, when one is running)
    seat.deityView?.applyCamera(camera, dt);
    perfume.applyCamera(camera, dt); // (at a mortar: closed in on it)
    waterTable.applyCamera(camera, dt); // (drawing water at the pond, likewise)
    sky.update(dt, !landing);
    sky.follow(player.pos, camera.getWorldDirection(lookDir), landing);
    sky.center(camera.position);
    lap('camera + sky');

    sendAcc += dt;
    if (sendAcc >= 1 / SNAPSHOT_HZ) {
      sendAcc = 0;
      const flags = moveFlags();
      const tr = player.transform(flags), key = tr.join(',');
      if (key !== lastSent && net.sendMove(tr)) lastSent = key; // (not before the server's welcome: it would be lost)
    }
    mapAcc += dt;
    if (mapAcc > 0.1) {
      mapAcc = 0;
      if (!isTouchDevice || bigMap.isOpen) { // (phones don't show the corner map: only the big one, when it's open)
        const others = mapOthers();
        if (!isTouchDevice) minimap.draw(player.pos, player.yaw, others);
        bigMap.draw(player.pos, player.yaw, others);
      }
    }
    lap('network + maps');
    // (in a hall with no doorway in view: nothing outside drawn; its shadows drawn again the frame it comes back)
    const outsideChanged = updateOutside(camera, phase === 'play' && !landing && !noOutCull);
    const shadowNow = shadowFrame() || outsideChanged;
    renderer.shadowMap.needsUpdate = shadowNow;
    draw();
    stallReport(shadowNow);
    if (!livedFor) noteFirstFrame();
    livedFor += dt;
    playedFor += dt;
    measure();
  };
  // One frame that throws mustn't stop the temple: three asks for the next frame only once this one has returned, so a
  // single uncaught error froze the picture for good (in WeChat on an iPhone: a black screen from the start). It's
  // logged, and the first of a visit is sent in as a bug report (with the build, phone and place), to be found and fixed.
  let frameErrors = 0;
  renderer.setAnimationLoop((now: number) => {
    // (the graphics lost: nothing can be drawn, and trying only threw: 'shaderSource must be an instance of WebGLShader',
    // sent in as a second fault after each loss. The loss's own handler reloads the page, or says so.)
    if (renderer.getContext().isContextLost()) return;
    try {
      frame(now);
    } catch (e) {
      if (++frameErrors <= 3) console.error('[frame]', e);
      if (frameErrors === 1) hud.reportProblem(`[auto] frame: ${e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e)}`);
    }
  });

  // Errors outside the frames (a button's handler, a download's ending, a timer): never sent before, so a panel that
  // broke or a load that stuck was never heard of. The first of each, up to three a visit (hud.reportProblem's cap),
  // without the noise: a line dropped, a sound not allowed yet, the browser's own, another site's script.
  const faultsSeen = new Set<string>();
  const fault = (kind: string, e: unknown) => {
    const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : (e as { message?: string } | null)?.message ?? String(e);
    if (!msg || faultsSeen.has(msg) || /ResizeObserver loop|^Script error\.?$|Failed to fetch|NetworkError|Load failed|network error|aborted|AbortError|NotAllowedError|NotSupportedError|The play\(\) request|Importing a module script failed/i.test(msg)) return;
    faultsSeen.add(msg);
    hud.reportProblem(`[auto] ${kind}: ${msg}\n${e instanceof Error ? e.stack ?? '' : ''}`);
  };
  addEventListener('error', (ev) => fault('error', ev.error ?? ev.message));
  addEventListener('unhandledrejection', (ev) => fault('promise', ev.reason));

  /** Go online (others start seeing you) — only once you're standing at the gate. */
  net.on('welcome', () => (lastSent = '')); // (re)connected: tell everyone where we are at once
  // Hidden (the phone locked, another app or tab): the page stops, and everyone else saw the last pose sent held till
  // the connection went, minutes later (a locked iPhone still answers the server's pings): a player frozen on their
  // knees mid-prostration, or walking on the spot. So as it hides, one last move with a pose at rest: on the cushion or
  // bench, on your feet. Back, the next move is the real one again.
  const RESTLESS = new Set<Anim>(['walk', 'run', 'bow', 'kneelBow', 'sitBow', 'crossBow', 'reach', 'offerUp', 'pCrown', 'pMouth', 'pHeart', 'pKneelUp', 'pDown', 'pUp', 'pForehead', 'pFlat', 'pFlatHands', 'pRise', 'pPush']);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || phase !== 'play') return;
    const tr = player.transform(moveFlags());
    if (!RESTLESS.has(ANIMS[tr[4]])) return;
    tr[4] = ANIMS.indexOf(seat.restPose() ?? 'idle');
    if (net.sendMove(tr)) lastSent = ''; // (sent again as it really is, the moment it's back)
  });
  function join() {
    if (!joinAs) return;
    net.connect(joinAs.name, joinAs.color);
    joinAs = null;
    lastSent = ''; // send where we are straight away
  }

  // Debug handle for the console during development.
  // For poking at from the console, and for `npm run tour` (scripts/tour.mjs).
  // 九字: on the gate halls' roofs, and 皆 under the great incense burner
  void buildNineSyllables(scene, (x, z) => ctx.ground.heightAt(x, z));
  (window as unknown as Record<string, unknown>).temple = { frameLog, chipFill, scene, player, ctx, net, seat, rig, wheels, greatWheel: gw, chants, remotes, offerings, waterTable, mala, cloud, instruments, wildlife, hallWishes, lights, bodhiBell, renderer, setDebugHours, intro, hud, bigMap, travelSpots: TRAVEL_SPOTS, lanternBlessing: blessing, circ, garudaFlags };

  return {
    /** Once what the start page shows has all been sent to the graphics chip (GradualReveal: a share a frame), or after
     * `capMs`: the loading screen stays till then, so the temple opens whole rather than filling in before you. */
    whenShown(capMs: number) {
      const t0 = performance.now();
      return new Promise<void>((res) => {
        const look = () => (reveal.settled || performance.now() - t0 > capMs ? res() : void setTimeout(look, 100));
        setTimeout(look, 200); // (a frame or two drawn first: the reveal begins looking at the first)
      });
    },
    /** The start page's headcount, now and as it changes (with the temple's limit). */
    onHeadcount(fn: (present: number, max: number) => void) {
      headcountListeners.add(fn);
      if (headcount) fn(headcount.present, headcount.max);
    },
    /** The start page's servers (headcounts, and which is yours), now and as they change. */
    onWorlds(fn: (list: { present: number; max: number; full: boolean }[], mine: number) => void) {
      worldListeners.add(fn);
      fn(worlds, myWorld);
    },
    /** A server picked on the start page: remembered on this device; the headcount follows at once. */
    selectWorld(n: number) {
      settings.world = n;
      saveSettings();
      useWorld(n);
      const w = worlds[n - 1];
      if (w) {
        hud.setStatus('online', w.present);
        headcountListeners.forEach((fn) => fn(w.present, w.full ? w.present : w.max));
      }
    },
    /** The entry screen's robe picker: recolour the pacing monk. */
    preview: (color: string) => player.avatar.setColor(color),
    /** Back after an update's reload (see ui/resume.ts): no start menu, no flight, straight to where you stood. */
    resume(r: Resume) {
      camera.near = 0.15;
      camera.updateProjectionMatrix();
      ambient.setOn(settings.musicOn);
      for (const ev of ['pointerdown', 'keydown'] as const) addEventListener(ev, () => unlockAudio(), { once: true }); // (sound needs a touch first)
      player.avatar.setColor(r.color);
      player.avatar.clasp = false;
      player.avatar.root.name = r.name;
      for (const w of lanternWalls) w.myName = r.name;
      joinAs = { name: r.name, color: r.color };
      me = { name: r.name, color: r.color };
      phase = 'play';
      tester = r.name.trim().toLowerCase() === 'flytest' ? 'fly' : null;
      if (tester) devXYZ ??= makeXYZ();
      ctx.collisions.openGates = travelAccess.testers = tester === 'fly'; // (the cliff temple, being built: its barrier and its fast-travel spot for "flytest" only, asked)
      player.pos.set(r.x, Math.max(r.y, ctx.ground.heightAt(r.x, r.z)), r.z);
      player.yaw = r.yaw;
      rig.setYaw(r.yaw);
      landing = false;
      document.body.classList.remove('intro');
      skirt.visible = false;
      notePhase('resume');
      join();
    },
    /** Enter: fly the monk down from the mountain to the gate (or a hall) by cloud, then go online. */
    enter(name: string, color: string, hallId?: string) {
      unlockAudio();
      camera.near = 0.15;
      camera.updateProjectionMatrix();
      ambient.setOn(settings.musicOn);
      player.avatar.setColor(color);
      player.avatar.clasp = false;
      player.avatar.root.name = name;
      for (const w of lanternWalls) w.myName = name;
      joinAs = { name, color };
      me = { name, color };
      phase = 'play';
      const test = name.trim().toLowerCase(); // the test names (see makeXYZ)
      tester = test === 'flytest' ? 'fly' : test === 'model' ? 'model' : null;
      if (tester) devXYZ ??= makeXYZ();
      ctx.collisions.openGates = travelAccess.testers = tester === 'fly'; // (the cliff temple, being built: its barrier and its fast-travel spot for "flytest" only, asked)
      if (tester === 'model') { // straight to the model gallery, deep under the valley
        const at = buildModelGallery(ctx, models, () => player.pos.y < -200);
        player.pos.set(at.x, at.y, at.z);
        player.yaw = at.yaw;
        rig.lookAlong(at.yaw, 0.12, 6);
        landing = false;
        document.body.classList.remove('intro');
        skirt.visible = false;
        notePhase('play');
        join();
        return;
      }
      landing = true;
      notePhase('landing');
      // Keep facing the way the start screen looked (out over the valley); the flight doesn't turn the view.
      const f = camera.getWorldDirection(new THREE.Vector3());
      rig.setYaw(Math.atan2(-f.x, -f.z));
      // the front gate, or (from the start menu's hall buttons) straight to a hall's door
      const dest = TRAVEL_SPOTS.find((s) => s.key === hallId)?.arrive ?? { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw };
      landYaw = dest.yaw;
      if (!cloud.flyTo(dest)) {
        player.pos.set(dest.x, ctx.ground.heightAt(dest.x, dest.z), dest.z);
        landing = false;
        document.body.classList.remove('intro');
        skirt.visible = false;
        notePhase('play');
        join();
      }
    },
  };
}
