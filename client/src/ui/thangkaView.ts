import { t } from '../i18n';
import { h } from './dom';

let open: HTMLElement | null = null;
let onKey: ((e: KeyboardEvent) => void) | null = null;

const MIN_Z = 1;
const MAX_Z = 5;

/**
 * A thangka seen whole (E before one in a hall): the painting as large as the screen allows, its name beneath, over
 * mustard-gold floral brocade. Wheel / pinch to zoom, drag to pan when zoomed. Esc, ✕, or a tap on the brocade puts it away.
 */
export function showThangka(src: string, title: string) {
  closeThangka();
  let scale = 1, tx = 0, ty = 0;
  let dragging = false, moved = false, lx = 0, ly = 0;
  let pinchDist = 0, pinchScale = 1;

  const img = h('img', { class: 'thangka-view-img', src, alt: title, draggable: 'false' }) as HTMLImageElement;
  const stage = h('div', { class: 'thangka-view-stage' }, img);
  const apply = () => {
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    stage.classList.toggle('zoomed', scale > 1.02);
  };
  const clampPan = () => {
    if (scale <= 1.02) { tx = 0; ty = 0; return; }
    const r = img.getBoundingClientRect();
    const maxX = Math.max(0, (r.width - stage.clientWidth) / 2 + 40);
    const maxY = Math.max(0, (r.height - stage.clientHeight) / 2 + 40);
    tx = Math.max(-maxX, Math.min(maxX, tx));
    ty = Math.max(-maxY, Math.min(maxY, ty));
  };
  const zoomAt = (factor: number, cx: number, cy: number) => {
    const next = Math.min(MAX_Z, Math.max(MIN_Z, scale * factor));
    if (next === scale) return;
    const rect = stage.getBoundingClientRect();
    const px = cx - rect.left - rect.width / 2;
    const py = cy - rect.top - rect.height / 2;
    const k = next / scale;
    tx = px - (px - tx) * k;
    ty = py - (py - ty) * k;
    scale = next;
    if (scale <= 1.02) { scale = 1; tx = 0; ty = 0; }
    else clampPan();
    apply();
  };

  open = h('div', { class: 'thangka-view', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('button', {
      class: 'thangka-view-close',
      type: 'button',
      'aria-label': t('common.close'),
      onclick: (e: MouseEvent) => { e.stopPropagation(); closeThangka(); },
    }, '✕'),
    stage,
    h('div', { class: 'thangka-view-title' }, title));

  open.addEventListener('click', (e) => {
    if (e.target === open || (e.target as HTMLElement).classList.contains('thangka-view-title')) closeThangka();
  });
  stage.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!moved && scale <= 1.02) closeThangka();
  });
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY);
  }, { passive: false });

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch' && stage.getAttribute('data-pinch') === '1') return;
    dragging = true;
    moved = false;
    lx = e.clientX;
    ly = e.clientY;
    stage.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lx, dy = e.clientY - ly;
    if (Math.hypot(dx, dy) > 3) moved = true;
    if (scale > 1.02) {
      tx += dx;
      ty += dy;
      clampPan();
      apply();
    }
    lx = e.clientX;
    ly = e.clientY;
  };
  const onPointerUp = () => { dragging = false; };

  stage.addEventListener('pointerdown', onPointerDown);
  stage.addEventListener('pointermove', onPointerMove);
  stage.addEventListener('pointerup', onPointerUp);
  stage.addEventListener('pointercancel', onPointerUp);

  const touches = new Map<number, { x: number; y: number }>();
  stage.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) touches.set(t.identifier, { x: t.clientX, y: t.clientY });
    if (touches.size === 2) {
      stage.setAttribute('data-pinch', '1');
      dragging = false;
      const pts = [...touches.values()];
      pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchScale = scale;
    }
  }, { passive: true });
  stage.addEventListener('touchmove', (e) => {
    if (touches.size < 2) return;
    e.preventDefault();
    for (const t of e.changedTouches) touches.set(t.identifier, { x: t.clientX, y: t.clientY });
    const pts = [...touches.values()];
    if (pts.length < 2 || pinchDist <= 0) return;
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const midX = (pts[0].x + pts[1].x) / 2, midY = (pts[0].y + pts[1].y) / 2;
    const next = Math.min(MAX_Z, Math.max(MIN_Z, pinchScale * (dist / pinchDist)));
    if (Math.abs(next - scale) < 0.001) return;
    zoomAt(next / scale, midX, midY);
  }, { passive: false });
  stage.addEventListener('touchend', (e) => {
    for (const t of e.changedTouches) touches.delete(t.identifier);
    if (touches.size < 2) {
      stage.removeAttribute('data-pinch');
      pinchDist = 0;
    }
  });
  stage.addEventListener('touchcancel', () => {
    touches.clear();
    stage.removeAttribute('data-pinch');
    pinchDist = 0;
  });

  onKey = (e: KeyboardEvent) => {
    if (e.code === 'Escape' || e.code === 'KeyE') {
      e.preventDefault();
      closeThangka();
    }
  };
  addEventListener('keydown', onKey);
  apply();
  document.body.append(open);
}

export const thangkaShown = () => open !== null;

export function closeThangka() {
  if (onKey) {
    removeEventListener('keydown', onKey);
    onKey = null;
  }
  open?.remove();
  open = null;
}
