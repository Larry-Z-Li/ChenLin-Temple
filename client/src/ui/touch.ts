import type { Input } from '../core/input';
import { h } from './dom';

/** Selector for anything open to read (hides the joystick on phones). */
export const READING = '.wish-overlay:not(.hidden), .hall-card, .panel.sutra-panel:not(.hidden), .panel.help:not(.hidden), .panel.settings:not(.hidden), .panel.chant-panel:not(.hidden)';

/** On-screen joystick for phones and tablets (writes analog movement into input.stick). */
export function mountJoystick(parent: HTMLElement, input: Input) {
  document.body.classList.add('touch');
  const knob = h('div', { class: 'joy-knob' });
  const pad = h('div', { class: 'joystick' }, knob);
  parent.append(pad);
  const R = 50;
  let id: number | null = null, cx = 0, cy = 0;
  const set = (x: number, y: number) => {
    const d = Math.hypot(x, y), k = d > R ? R / d : 1;
    knob.style.transform = `translate(${x * k}px, ${y * k}px)`;
    input.stick.x = (x * k) / R;
    input.stick.y = (y * k) / R;
  };
  pad.addEventListener('pointerdown', (e) => {
    id = e.pointerId;
    const r = pad.getBoundingClientRect();
    cx = r.left + r.width / 2;
    cy = r.top + r.height / 2;
    pad.setPointerCapture(e.pointerId);
    set(e.clientX - cx, e.clientY - cy);
    e.preventDefault();
  });
  pad.addEventListener('pointermove', (e) => e.pointerId === id && set(e.clientX - cx, e.clientY - cy));
  const end = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = null;
    set(0, 0);
  };
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointercancel', end);
  pad.addEventListener('lostpointercapture', end); // (hidden mid-drag, e.g. a card opened: let go, so you don't keep walking)
  // Hidden while something is open to read (a lectern, a wish form, a hall's title card, the sutra text (經文), help, settings, the chant text),
  // so a thumb on the text can't walk you off; done here rather than in CSS alone, for phones without :has().
  let reading = false, overMap = false;
  const check = () => {
    // (the big map open: the joystick stays, in front of it, to walk with the map up: asked)
    const map = !!document.querySelector('.bigmap:not(.hidden)');
    if (map !== overMap) (overMap = map), (pad.style.zIndex = map ? '31' : '');
    const now = !!document.querySelector(READING);
    if (now === reading) return;
    reading = now;
    pad.style.visibility = now ? 'hidden' : '';
    pad.style.pointerEvents = now ? 'none' : '';
    if (now) {
      id = null;
      set(0, 0);
    }
  };
  new MutationObserver(check).observe(document.body, { childList: true }); // (the hall card is added to the body)
  new MutationObserver(check).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] }); // (panels open by losing .hidden)
  check();
}
