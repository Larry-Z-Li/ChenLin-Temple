import { h } from './dom';

/**
 * A message filling the screen (a hall's title card, e.g. walking into 千燈殿): fades in over a dark veil and stays until
 * its Close button is pressed (nothing else dismisses it).
 */
export function showCard(title: string, text: string, closeLabel: string) {
  if (document.querySelector('.hall-card.shown')) return; // (one at a time: walking out and in again stacked them up)
  const close = () => {
    card.classList.remove('shown');
    setTimeout(() => card.remove(), 600);
  };
  const card = h('div', { class: 'hall-card' }, h('div', { class: 'hall-card-title' }, title), h('div', { class: 'hall-card-text' }, text), h('button', { class: 'primary-btn hall-card-close', onclick: close }, closeLabel));
  card.addEventListener('pointerdown', (e) => e.stopPropagation()); // (nothing reaches the game underneath)
  document.body.appendChild(card);
  requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('shown')));
}
