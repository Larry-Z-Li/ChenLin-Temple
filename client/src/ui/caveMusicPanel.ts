import type { CaveMeditation, CaveTrack } from '../audio/caveMeditation';
import { applyI18n } from '../i18n';
import { h } from './dom';

/**
 * Buttons shown while sitting on a mat in the 洞瀑 recess or on a balcony by the falls (game.ts; getting up ends the
 * music): short / 1 hour / the chants (the chant list, opened at its meditation music) / stop.
 */
export class CaveMusicPanel {
  readonly root: HTMLElement;
  private shortBtn: HTMLButtonElement;
  private fullBtn: HTMLButtonElement;
  private stopBtn: HTMLButtonElement;
  private chantsBtn: HTMLButtonElement;

  constructor(
    parent: HTMLElement,
    private player: CaveMeditation,
    private ensureMusicOn: () => void = () => {},
    private onSit: () => void = () => {},
    onChants: () => void = () => {},
  ) {
    this.shortBtn = h('button', { class: 'cave-music-btn', type: 'button', i18n: 'caveMusic.short', onclick: () => this.play('short') }) as HTMLButtonElement;
    this.fullBtn = h('button', { class: 'cave-music-btn', type: 'button', i18n: 'caveMusic.full', onclick: () => this.play('full') }) as HTMLButtonElement;
    this.chantsBtn = h('button', { class: 'cave-music-btn chants', type: 'button', i18n: 'caveMusic.chants', onclick: () => onChants() }) as HTMLButtonElement;
    this.stopBtn = h('button', { class: 'cave-music-btn stop', type: 'button', i18n: 'caveMusic.stop', onclick: () => this.player.stop() }) as HTMLButtonElement;
    this.root = h(
      'div',
      { class: 'cave-music hidden', role: 'group', i18nTitle: 'caveMusic.title' },
      h('div', { class: 'cave-music-title', i18n: 'caveMusic.title' }),
      h('div', { class: 'cave-music-actions' }, this.shortBtn, this.fullBtn, this.chantsBtn, this.stopBtn),
    );
    parent.appendChild(this.root);
  }

  private shown = false;
  setVisible(on: boolean) {
    if (on === this.shown) return;
    this.shown = on;
    this.root.classList.toggle('hidden', !on);
    if (on) applyI18n(this.root); // (once, as it comes up: it's called every frame)
  }

  sync() {
    const t = this.player.track;
    this.mark(this.shortBtn, t === 'short');
    this.mark(this.fullBtn, t === 'full');
    this.stopBtn.disabled = !this.player.playing;
    this.stopBtn.classList.toggle('hidden', !this.player.playing);
  }

  private play(which: CaveTrack) {
    this.ensureMusicOn(); // (HUD mute off → turn music back on so the track is heard)
    this.onSit(); // (sit on a cave mat as the music starts)
    this.player.play(which);
  }

  private mark(btn: HTMLButtonElement, on: boolean) {
    btn.classList.toggle('active', on);
  }
}

export type { CaveTrack };
