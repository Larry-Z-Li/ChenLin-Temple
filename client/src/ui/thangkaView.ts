import { t } from '../i18n';
import { h } from './dom';

let open: HTMLElement | null = null;

/**
 * A thangka seen whole (E before one in a hall): the painting as large as the screen allows, its name beneath, over
 * mustard-gold floral brocade (the mount's silk backing). E, Esc, the ✕ or a tap anywhere puts it away.
 */
export function showThangka(src: string, title: string) {
  closeThangka();
  const img = h('img', { class: 'thangka-view-img', src, alt: title }) as HTMLImageElement;
  open = h('div', { class: 'thangka-view', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onclick: () => closeThangka() },
    h('button', { class: 'thangka-view-close', type: 'button', 'aria-label': t('common.close'), onclick: () => closeThangka() }, '✕'),
    img,
    h('div', { class: 'thangka-view-title' }, title));
  document.body.append(open);
}

export const thangkaShown = () => open !== null;

export function closeThangka() {
  open?.remove();
  open = null;
}
