import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAX_NAME_LEN, WISH_TEXT_MAX, WISH_TITLE_MAX, wishTtlMs, type Wish } from '../../../shared/protocol';
import { isBlocked, isBlockedName } from '../../../shared/moderation';
import { THEME } from '../config/theme';
import { t, type I18nKey } from '../i18n';
import { h } from '../ui/dom';
import type { Hud } from '../ui/hud';
import { LOTUS_COLOURS } from '../world/lanterns';
import { whiteColors } from '../world/nightGlow';

// Shared pieces of the wish lanterns (the 光明燈 wall in the first hall): lantern geometry and the writing form.

/** A wish lantern hanging from its hook at the origin: white glow body (tinted per instance) + string, gold caps and tassel. */
export function lanternGeometries() {
  return {
    body: whiteColors(new THREE.SphereGeometry(0.22, 14, 10).scale(1, 1.15, 1).translate(0, -0.55, 0)),
    trim: mergeGeometries([
      paint(new THREE.CylinderGeometry(0.005, 0.005, 0.3, 3).translate(0, -0.15, 0), 0x2a1a10),
      paint(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 12).translate(0, -0.31, 0), THEME.goldLeaf),
      paint(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 12).translate(0, -0.8, 0), THEME.goldLeaf),
      paint(new THREE.CylinderGeometry(0.02, 0.045, 0.28, 6).translate(0, -0.97, 0), 0xc0221a),
    ]),
  };
}

/**
 * A butter lamp (酥油燈) standing on its foot at the origin, about half a metre tall: a gold chalice — lotus
 * foot, a knotted stem set with turquoise and coral, a silver band round the cup — with its butter and wick
 * (trim); and its flame (body: tinted per instance, lit in the wish's colour, hidden while unlit).
 */
export function chaliceGeometries() {
  // (98 on every hall's wall: kept light, about 230 triangles; at 20 cm across, 8 sides read as round from a few metres)
  const lathe = (pts: [number, number][]) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 8);
  const stones = Array.from({ length: 4 }, (_, i) => {
    const a = (i / 4) * Math.PI * 2;
    return paint(new THREE.OctahedronGeometry(0.016, 0).translate(Math.cos(a) * 0.066, 0.215, Math.sin(a) * 0.066), i % 2 ? 0xb5452f : 0x2aa79b);
  });
  return {
    body: whiteColors(new THREE.SphereGeometry(0.03, 6, 4).scale(1, 2.6, 1).translate(0, 0.47, 0)),
    trim: mergeGeometries([
      paint(lathe([[0.16, 0], [0.165, 0.03], [0.13, 0.06], [0.1, 0.13], [0.045, 0.19], [0.068, 0.215], [0.04, 0.265], [0.16, 0.34], [0.196, 0.405], [0.172, 0.405]]), THEME.goldLeaf),
      paint(new THREE.CylinderGeometry(0.18, 0.18, 0.02, 8, 1, true).translate(0, 0.35, 0), 0xc9ccd2), // silver band
      paint(new THREE.CylinderGeometry(0.166, 0.166, 0.01, 8, 1, false).translate(0, 0.39, 0), 0xf0dc9a), // the butter
      paint(new THREE.CylinderGeometry(0.004, 0.004, 0.04, 3, 1, true).translate(0, 0.41, 0), 0x2a1a10), // wick
      ...stones,
    ]),
  };
}

export const lanternHex = (color: number) => LOTUS_COLOURS[color] ?? LOTUS_COLOURS[0];

/**
 * The writing form (title, wish, colour) shown in `panel`; `onHang` gets the trimmed title (non-empty).
 * Pass `opts` to edit an existing lantern (prefilled fields, Save instead of Hang; with `onDelete`, a Delete button too).
 */
export function showWishForm(
  panel: HTMLElement,
  _hud: Hud, // (its messages are said in the form itself now)
  headingKey: I18nKey,
  onHang: (title: string, text: string, color: number, anon: boolean, hidden: boolean, name: string) => void,
  close: () => void,
  /** `name`: the name on it, yours to write (your own to begin with); given, the form has its field. */
  opts?: { title?: string; text?: string; color?: number; anon?: boolean; hidden?: boolean; name?: string; submitKey?: I18nKey; onDelete?: () => void },
) {
  // Delete (your own, when editing): a second click to be sure
  const onDelete = opts?.onDelete;
  const del = onDelete ? (h('button', { class: 'pill-btn wish-delete', i18n: 'wish.delete' }) as HTMLButtonElement) : null;
  del?.addEventListener('click', () => {
    if (!del.classList.contains('sure')) {
      del.classList.add('sure');
      del.dataset.i18n = 'wish.deleteSure';
      del.textContent = t('wish.deleteSure');
      return;
    }
    onDelete!();
  });
  let color = Math.max(0, Math.min(LOTUS_COLOURS.length - 1, opts?.color ?? 0));
  const title = h('input', { class: 'wish-input', maxlength: String(WISH_TITLE_MAX), placeholder: t('wish.title'), value: opts?.title ?? '' }) as HTMLInputElement;
  const text = Object.assign(h('textarea', { class: 'wish-input wish-text', maxlength: String(WISH_TEXT_MAX), placeholder: t('wish.text'), rows: '4' }) as HTMLTextAreaElement, { value: opts?.text ?? '' });
  const swatches = LOTUS_COLOURS.map((c, i) =>
    h('button', {
      class: `wish-swatch${i === color ? ' on' : ''}`,
      style: `background:#${c.toString(16).padStart(6, '0')}`,
      onclick: (e: MouseEvent) => {
        color = i;
        swatches.forEach((s) => s.classList.remove('on'));
        (e.currentTarget as HTMLElement).classList.add('on');
      },
    }),
  );
  // Two switches: Private, hung without your name (others see "Anonymous"); Hide my wish, its words yours alone (others
  // see the title). Either way it's prayed for all the same.
  const toggle = (id: string, label: I18nKey, hint: I18nKey, on: boolean, set: (on: boolean) => void) => {
    const sw = h('button', { class: `wish-switch${on ? ' on' : ''}`, type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-labelledby': id }) as HTMLButtonElement;
    sw.addEventListener('click', () => {
      on = !on;
      set(on);
      sw.classList.toggle('on', on);
      sw.setAttribute('aria-checked', String(on));
    });
    return h('div', { class: 'wish-private' },
      h('div', { class: 'wish-private-text' },
        h('span', { class: 'wish-private-l', id, i18n: label, onclick: () => sw.click() }),
        h('span', { class: 'wish-private-hint', i18n: hint })),
      sw);
  };
  // The name on it: yours to begin with, any you like (a lamp lit for your mother, for the family). Private, no name is
  // shown, so the field rests (kept as written, should you turn Private off again).
  const nameIn = opts?.name !== undefined ? (h('input', { class: 'wish-input wish-name-in', maxlength: String(MAX_NAME_LEN), value: opts.name, 'aria-labelledby': 'wish-name-l' }) as HTMLInputElement) : null;
  const nameRow = nameIn && h('label', { class: 'wish-name' }, h('span', { class: 'wish-name-l', id: 'wish-name-l', i18n: 'wish.name' }), nameIn);
  const nameRests = (on: boolean) => nameIn && ((nameIn.disabled = on), nameRow!.classList.toggle('off', on));
  let anon = !!opts?.anon, hidden = !!opts?.hidden;
  nameRests(anon);
  const privacy = toggle('wish-private-l', 'wish.private', 'wish.privateHint', anon, (on) => ((anon = on), nameRests(on)));
  const hiding = toggle('wish-hide-l', 'wish.hide', 'wish.hideHint', hidden, (on) => (hidden = on));
  // (what's wrong with it is said here in the form, where you're writing, not in a toast)
  const note = h('div', { class: 'wish-note hidden', role: 'status' });
  const say = (msg: string) => {
    note.textContent = msg;
    note.classList.remove('hidden', 'flash');
    void note.offsetWidth; // restart the flash
    note.classList.add('flash');
  };
  const submit = () => {
    const tt = title.value.trim();
    if (!tt) return say(t('wish.empty'));
    const nm = (nameIn?.value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LEN) || (opts?.name ?? '');
    if (isBlocked(`${tt} ${text.value}`) || (nm && isBlockedName(nm))) return say(t('wish.blocked'));
    onHang(tt.slice(0, WISH_TITLE_MAX), text.value.trim(), color, anon, hidden, nm);
    close();
  };
  panel.replaceChildren(
    h('div', { class: 'wish-card' },
      h('div', { class: 'wish-heading', i18n: headingKey }),
      title, text,
      nameRow,
      h('div', { class: 'wish-swatches' }, ...swatches),
      privacy,
      hiding,
      note,
      h('div', { class: 'wish-actions' },
        del,
        h('button', { class: 'pill-btn', i18n: 'wish.cancel', onclick: close }),
        h('button', { class: 'primary-btn', i18n: opts?.submitKey ?? 'wish.hang', onclick: submit }),
      ),
    ),
  );
  panel.classList.remove('hidden');
  title.focus();
}

/** "— name · date · N days left" for a wish. */
export function wishMeta(w: Wish) {
  const days = Math.max(0, Math.ceil((w.at + wishTtlMs(w.board) - Date.now()) / 86400000));
  return t('wish.by', { name: wishName(w), date: new Date(w.at).toLocaleDateString(), days });
}

/** Who hung it, as shown: "Anonymous" for a private one. */
export function wishName(w: Wish) {
  return w.anon || !w.name ? t('wish.anon') : w.name;
}

function paint(geo: THREE.BufferGeometry, hex: number) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  return g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}
