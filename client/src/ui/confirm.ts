import { type I18nKey } from '../i18n';
import { h } from './dom';

/**
 * Asks first: a card with a title, a line and two buttons (Cancel focused, so Enter by habit does nothing). The go button
 * runs `onGo`; Esc, the backdrop or Cancel close it with nothing done. One at a time.
 */
export function confirmAction(o: { title: I18nKey; body: I18nKey; go: I18nKey; onGo: () => void }) {
  if (document.querySelector('.restart-overlay')) return;
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  const cancel = h('button', { class: 'pill-btn', type: 'button', i18n: 'restart.cancel', onclick: close });
  const go = h('button', { class: 'primary-btn', type: 'button', i18n: o.go, onclick: () => { close(); o.onGo(); } });
  const card = h('div', { class: 'wish-card account-card', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'confirm-title', 'aria-describedby': 'confirm-body' },
    h('div', { class: 'wish-heading', id: 'confirm-title', i18n: o.title }),
    h('p', { class: 'restart-body', id: 'confirm-body', i18n: o.body }),
    h('div', { class: 'wish-actions' }, cancel, go),
  );
  const overlay = h('div', { class: 'wish-overlay account-overlay restart-overlay', onclick: (e: MouseEvent) => e.target === overlay && close() }, card);
  (document.getElementById('ui') ?? document.body).append(overlay);
  (cancel as HTMLButtonElement).focus({ preventScroll: true });
}

/** Back to the start screen (the top bar's ↻, and Settings' Return to start menu): the page reloads. */
export const confirmRestart = () => confirmAction({ title: 'restart.title', body: 'restart.body', go: 'restart.go', onGo: () => location.reload() });

/** Sign out (Settings, and the start page's account row): your merit and the rest stay with the account. */
export const confirmSignOut = (onGo: () => void) => confirmAction({ title: 'signout.title', body: 'signout.body', go: 'account.signOut', onGo });
