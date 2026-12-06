/** Line icons for the HUD (24×24, drawn in the current text colour). */
const PATHS: Record<string, string> = {
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  musicOff: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/><path d="M3 3l18 18"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  refresh: '<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3v5h5"/>', // (back to the start screen)
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  bow: '<path d="M12 3c-1.6 2.2-3 5.2-3 9v5l3 4 3-4v-5c0-3.8-1.4-6.8-3-9z"/><path d="M12 7v12"/>', // palms together
  beads: '<circle cx="12" cy="11" r="6.5" stroke-dasharray="2.2 2.3"/><circle cx="12" cy="20" r="1.6"/>',
  chant: '<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/>',
  sutra: '<path d="M4 5c3-1 6-1 8 1v14c-2-2-5-2-8-1z"/><path d="M20 5c-3-1-6-1-8 1v14c2-2 5-2 8-1z"/>',
  prostrate: '<circle cx="5" cy="17.5" r="2"/><path d="M7.5 16.5C10 11 15 9.5 18.5 12l1.5 8"/><path d="M18.5 12 14 20h6"/><path d="M2 21h20"/>', // a full prostration, brow to the floor
  stand: '<circle cx="9" cy="4.5" r="2"/><path d="M9 7.5v7l-3 6M9 14.5l3 6M5 11l4-2.5 4 2.5"/><path d="M19 20V8M16 11l3-3 3 3"/>', // standing up
  cloud: '<path d="M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.5 1.5A3.3 3.3 0 0 0 7 18z"/>',
  bag: '<path d="M5.5 9h13l1 11.5h-15z"/><path d="M9 9V7a3 3 0 0 1 6 0v2"/><path d="M9.5 13.5h5"/>', // a cloth bag: what's carried
  // the live room's meeting panel: microphone, camera, leave, minimise / expand
  mic: '<rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5.5 10.5a6.5 6.5 0 0 0 13 0"/><path d="M12 17v4.5M8.5 21.5h7"/>',
  micOff: '<rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5.5 10.5a6.5 6.5 0 0 0 13 0"/><path d="M12 17v4.5M8.5 21.5h7"/><path d="M3 3l18 18"/>',
  video: '<rect x="2.5" y="6.5" width="13" height="11" rx="2"/><path d="M15.5 10.5 21.5 7v10l-6-3.5z"/>',
  videoOff: '<rect x="2.5" y="6.5" width="13" height="11" rx="2"/><path d="M15.5 10.5 21.5 7v10l-6-3.5z"/><path d="M3 3l18 18"/>',
  leave: '<path d="M3.5 14.5c4.7-4.2 12.3-4.2 17 0l-1.8 2.8-3.4-1.2v-2.5a9.6 9.6 0 0 0-6.6 0v2.5l-3.4 1.2z"/>', // (a receiver put down)
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  chevronUp: '<path d="M6 15l6-6 6 6"/>',
  maximize: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>', // (the meeting window bigger)
  restore: '<path d="M4 14h6v6M20 10h-6V4M10 14l-7 7M14 10l7-7"/>', // (…and back)
};

export function icon(name: keyof typeof PATHS | string) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'ico');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.8');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.innerHTML = PATHS[name] ?? '';
  return s;
}
