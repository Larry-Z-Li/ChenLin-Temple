import * as THREE from 'three';
import { DEITIES, type DeityId } from '../config/deities';
import { FLAG_LECTERNS, GARDEN_LECTERN, GREAT_WHEELS, HALL_LECTERNS, PAVED, STUPA_LECTERNS } from '../config/layout';
import type { WorldContext } from '../core/context';
import { canvasTexture, glowTexture, stoneTexture } from '../core/textures';
import { onLocaleChange, t, type I18nKey } from '../i18n';
import { h } from '../ui/dom';
import { glowQuads } from './greatWheelModel';
import { assetUrl, ownServerUrl } from '../content/manifest';
import { groundShadow } from '../world/groundShadows';

type Kind = 'wheel' | 'stupa' | 'hall' | 'lamps' | 'flags' | 'garden';
const PAVING_TOP = 0.071; // (the paving slabs' tops: see decor.ts)
const SERIF = '"Noto Serif TC", "Songti TC", serif';

/**
 * 說明台: help lecterns. A waist-high stone pedestal, its top tilted toward you with a bronze plaque in gold (what this
 * is, how to take part, in your language), and a blue "?" badge bobbing above it so it's found from across the court (taken
 * away 2026-12-05, back by request 2026-12-11); E opens the full explanation. On the right of each great wheel's four stairs as
 * you come up, of each of the stupa court's four gates as you go in, and of every hall's front steps. The stone and plaques
 * merge with the static world (built in staticBuild); the badges bob.
 */
export function buildLecterns(ctx: WorldContext) {
  const spots: { x: number; z: number; yaw: number; kind: Kind; nameKey?: string; deities?: DeityId[] }[] = [
    ...STUPA_LECTERNS.map((s) => ({ ...s, kind: 'stupa' as Kind })),
    ...HALL_LECTERNS.map((s) => ({ ...s, kind: (s.lamps ? 'lamps' : 'hall') as Kind, deities: s.lamps ? [] : s.deities })),
    ...FLAG_LECTERNS.map((s) => ({ ...s, kind: 'flags' as Kind })), // (one by each flag hut)
    { ...GARDEN_LECTERN, kind: 'garden' as Kind }, // (beside the seed hut: the gardens, and that anyone's flowers and fruit are there to be picked)
  ];
  for (const w of GREAT_WHEELS)
    for (let s = 0; s < 4; s++) {
      const psi = (s * Math.PI) / 2, dx = Math.sin(psi), dz = -Math.cos(psi); // stair s, the way out
      const r = w.half + 2.4, lat = 3.0; // just past the stairs' foot, to their right as you come up (clear of the queue and of the side people step off to)
      spots.push({ x: w.x + dx * r + dz * lat, z: w.z + dz * r - dx * lat, yaw: Math.atan2(dx, dz), kind: 'wheel' });
    }

  // the plaques: title and three lines, gold on dark bronze (redrawn when the language changes)
  const plaqueMat = (kind: Kind) => {
    const m = new THREE.MeshStandardMaterial({ metalness: 0.5, roughness: 0.45 });
    const draw = () => {
      m.map?.dispose();
      m.map = canvasTexture(1024, 650, (g) => {
        g.fillStyle = '#2b2118';
        g.fillRect(0, 0, 1024, 650);
        g.strokeStyle = '#a8823a';
        g.lineWidth = 12;
        g.strokeRect(30, 30, 964, 590);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#f0d58a';
        g.font = `700 120px ${SERIF}`;
        g.fillText(t(`lectern.${kind}.title` as I18nKey), 512, 160, 920);
        g.fillStyle = '#d9b86a';
        g.font = `500 50px ${SERIF}`;
        [1, 2, 3].forEach((i) => g.fillText(t(`lectern.${kind}.l${i}` as I18nKey), 512, 300 + (i - 1) * 100, 920));
      });
      m.needsUpdate = true;
    };
    draw();
    onLocaleChange(draw);
    return m;
  };
  const plaques = { wheel: plaqueMat('wheel'), stupa: plaqueMat('stupa'), hall: plaqueMat('hall'), lamps: plaqueMat('lamps'), flags: plaqueMat('flags'), garden: plaqueMat('garden') }; // (one for all the halls: the panel names each)
  const stone = new THREE.MeshStandardMaterial({ map: stoneTexture(), color: 0xb9b2a5, roughness: 0.95 });
  const marks: { x: number; z: number; yaw: number; y: number; phase: number }[] = [];

  spots.forEach((p, i) => {
    const onPaving = PAVED.some((r) => p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ);
    const y = Math.max(ctx.ground.heightAt(p.x, p.z), onPaving ? PAVING_TOP : -Infinity);
    const g = new THREE.Group();
    g.position.set(p.x, y, p.z);
    g.rotation.y = p.yaw; // (its front, +z, the way it faces)
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.12, 0.55).translate(0, 0.06, 0), stone));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.86, 0.36).translate(0, 0.55, 0), stone));
    const top = new THREE.Group();
    top.position.y = 1.0;
    top.rotation.x = 0.52; // (tipped toward you)
    top.add(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.07, 0.62), stone));
    top.add(new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.52).rotateX(-Math.PI / 2).translate(0, 0.037, 0), plaques[p.kind]));
    g.add(top);
    g.traverse((o) => (o.castShadow = o.receiveShadow = true));
    ctx.scene.add(g);
    groundShadow(p.x, y, p.z, 1.5, 1.25, p.yaw);
    ctx.collisions.addCircle(p.x, p.z, 0.45);

    // the badge over it (drawn with all the others, see below; it bobs where it is)
    marks.push({ x: p.x, z: p.z, yaw: p.yaw, y: y + 2.25, phase: i * 0.7 });

    // E (from in front of it): the full explanation
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    ctx.interactions.add({ id: `lectern-${i}`, x: p.x + fx * 0.9, z: p.z + fz * 0.9, radius: 1.4, prompt: () => ({ text: t('lectern.prompt') }), onInteract: () => openPanel(p.kind, p.nameKey, p.deities) });
  });
  // All the badges at once: one InstancedMesh each for the disks, the rims and the "?" faces (two per badge), and one for the
  // halos. Always drawn (no distance hiding: ~900 triangles each, three draws and a glow in all), bobbing by rewriting the
  // instance matrices once a frame.
  {
    const b = badgeGeo(), n = marks.length;
    const disk = new THREE.InstancedMesh(b.disk, b.blue, n), rim = new THREE.InstancedMesh(b.rim, b.gold, n), glyph = new THREE.InstancedMesh(b.glyph, b.white, n * 2);
    const halo = glowQuads(glowTexture(), 0x6aa8ff, 1.6, 0.4, marks.map(() => new THREE.Vector3()), false);
    const all = [disk, rim, glyph];
    for (const m of [...all, halo]) { m.frustumCulled = false; m.userData.dynamic = true; ctx.scene.add(m); }
    const base = new THREE.Matrix4(), face = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const faceFront = new THREE.Matrix4().makeTranslation(0, 0, 0.035), faceBack = new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, -0.035);
    const place = (time: number) => {
      marks.forEach((m, i) => {
        q.setFromAxisAngle(up, m.yaw);
        base.compose(at.set(m.x, m.y + Math.sin(time * 1.6 + m.phase) * 0.08, m.z), q, one);
        disk.setMatrixAt(i, base);
        rim.setMatrixAt(i, base);
        glyph.setMatrixAt(i * 2, face.multiplyMatrices(base, faceFront));
        glyph.setMatrixAt(i * 2 + 1, face.multiplyMatrices(base, faceBack));
        halo.setMatrixAt(i, base);
      });
      for (const m of [...all, halo]) m.instanceMatrix.needsUpdate = true;
    };
    place(0);
    ctx.updaters.push((_dt, time) => place(time));
  }

  // the panel: the title and the explanation, in your language (click outside, Close or Esc to put it away)
  const panel = h('div', { class: 'wish-overlay hidden', onclick: (e: MouseEvent) => e.target === panel && close() });
  document.body.appendChild(panel);
  const close = () => panel.classList.add('hidden');
  addEventListener('keydown', (e) => e.key === 'Escape' && close());
  const openPanel = (kind: Kind, nameKey?: string, deities: DeityId[] = []) => {
    const body = t(`lectern.${kind}.body` as I18nKey).split('\n\n').map((para) => h('p', { class: 'lectern-text' }, para));
    // the very buttons you'll see (or press, on a phone), each with what it does
    const keys = KEYS[kind].map(([key, label, look], i) =>
      h('div', { class: 'lectern-key' },
        h('div', { class: `prompt ${look}` }, h('kbd', {}, key), h('span', {}, t(label))),
        h('span', { class: 'lectern-key-note' }, t(`lectern.${kind}.k${i + 1}` as I18nKey))));
    panel.replaceChildren(
      h('div', { class: 'wish-card lectern-card' },
        h('div', { class: 'wish-heading' }, nameKey ? `${t(nameKey as I18nKey)} · ${t(`lectern.${kind}.title` as I18nKey)}` : t(`lectern.${kind}.title` as I18nKey)),
        ...(PHOTO[kind] ? [h('img', { class: 'lectern-photo', src: assetUrl('lectern', PHOTO[kind]!), onerror: (e: Event) => { const im = e.target as HTMLImageElement, own = ownServerUrl(im.src); if (own && im.src !== own) im.src = own; }, alt: t(`lectern.${kind}.l3` as I18nKey) })] : []),
        ...body,
        h('div', { class: 'lectern-keys' }, h('div', { class: 'lectern-keys-title' }, t('help.title')), ...keys),
        // a hall's: who is enshrined in it, a few words on each
        ...(deities.length ? [h('div', { class: 'lectern-keys' }, h('div', { class: 'lectern-keys-title' }, t('lectern.enshrined' as I18nKey)),
          ...deities.flatMap((id) => [h('div', { class: 'lectern-deity' }, t(DEITIES[id].nameKey as I18nKey)), h('p', { class: 'lectern-text' }, t(`deity.${id}.intro` as I18nKey))]))] : []),
        h('div', { class: 'wish-actions' }, h('button', { class: 'primary-btn', onclick: close }, t('notice.close'))),
      ),
    );
    panel.classList.remove('hidden');
  };
}

/** A picture of it being done, at the top of the panel (someone circling the stupa, the trail of light behind them). */
const PHOTO: Partial<Record<Kind, string>> = { stupa: 'stupa-circling.jpg' };

/** The buttons each place's panel shows (as the HUD draws them: plain, gold for "mash E", red for the way off). */
const KEYS: Record<Kind, [string, I18nKey, string][]> = {
  stupa: [['Q', 'prompt.circle', ''], ['E', 'prompt.circleMash', 'mash'], ['Q', 'prompt.circleOff', 'wheel-off']],
  wheel: [['E', 'prompt.gwJoin', ''], ['E', 'prompt.gwMash', 'mash'], ['Q', 'prompt.gwOff', 'wheel-off']],
  hall: [['E', 'prompt.sitCultivate', ''], ['E', 'prompt.hallWish', ''], ['E', 'lantern.bless', ''], ['E', 'prompt.strikeBowl', ''], ['E', 'prompt.offerFruit', '']],
  lamps: [['E', 'prompt.hallWish', ''], ['E', 'lantern.bless', '']],
  flags: [['E', 'flag.prompt', '']],
  garden: [['E', 'seed.buyPrompt', ''], ['E', 'garden.plantPrompt', ''], ['E', 'lectern.garden.pick', '']],
};

/**
 * The help badge: a deep blue disk with a thin gold rim and a raised white "?" on each face, about 0.85 m across,
 * with a soft blue halo; centred on its origin. Kept light (~500 triangles, no shadow): there are thirty of them. (Shared with the mock page: dev/helpdeskMocks.ts.)
 */
let badgeParts: { disk: THREE.BufferGeometry; rim: THREE.BufferGeometry; glyph: THREE.BufferGeometry; blue: THREE.Material; gold: THREE.Material; white: THREE.Material } | null = null;
function badgeGeo() {
  return (badgeParts ??= {
    disk: new THREE.CylinderGeometry(0.42, 0.42, 0.07, 24).rotateX(Math.PI / 2),
    rim: new THREE.TorusGeometry(0.42, 0.026, 4, 24),
    glyph: questionMarkGeometry(),
    blue: new THREE.MeshStandardMaterial({ color: 0x2a5ad8, metalness: 0.25, roughness: 0.4, emissive: 0x1d4fd6, emissiveIntensity: 0.35 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xf2c75a, metalness: 0.7, roughness: 0.3 }),
    white: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, emissive: 0xffffff, emissiveIntensity: 0.35 }),
  });
}
export function helpMark() {
  const b = badgeGeo(), m = new THREE.Group();
  m.add(new THREE.Mesh(b.disk, b.blue), new THREE.Mesh(b.rim, b.gold));
  for (const s of [1, -1]) {
    const glyph = new THREE.Mesh(b.glyph, b.white);
    glyph.position.z = s * 0.035;
    glyph.rotation.y = s > 0 ? 0 : Math.PI; // (the "?" reads the right way round from either side)
    m.add(glyph);
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0x6aa8ff, transparent: true, opacity: 0.4, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(1.6);
  m.add(halo);
  return m;
}

/** A raised "?" (cut out, with a little depth and bevel) to sit on a face of the badge: about 0.6 m tall, centred, its back at z 0. */
function questionMarkGeometry() {
  const Ro = 0.3, Ri = 0.15, a0 = (200 / 180) * Math.PI, a1 = -Math.PI / 2;
  const hook = new THREE.Shape();
  hook.moveTo(Math.cos(a0) * Ro, Math.sin(a0) * Ro);
  hook.absarc(0, 0, Ro, a0, a1, true);
  hook.lineTo(Math.cos(a1) * Ri, Math.sin(a1) * Ri);
  hook.absarc(0, 0, Ri, a1, a0, false);
  hook.closePath();
  const stem = new THREE.Shape();
  stem.moveTo(-0.075, -0.24);
  stem.lineTo(0.075, -0.24);
  stem.lineTo(0.075, -0.52);
  stem.lineTo(-0.075, -0.52);
  stem.closePath();
  const dot = new THREE.Shape();
  dot.absarc(0, -0.7, 0.1, 0, Math.PI * 2, false);
  return new THREE.ExtrudeGeometry([hook, stem, dot], { depth: 0.04, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1, curveSegments: 6 })
    .translate(0, 0.25, 0) // (centred: the shape runs from the dot's foot at -0.8 to the hook's top at 0.3)
    .scale(0.55, 0.55, 1);
}
