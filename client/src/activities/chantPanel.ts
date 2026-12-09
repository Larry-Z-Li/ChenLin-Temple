import { CHANT_RATES, type ChantPlayer } from '../audio/chantPlayer';
import { chantFoldersForDeity } from '../config/chantFolders';
import type { DeityId } from '../config/deities';
import { settings } from '../config/settings';
import { localized, t } from '../i18n';
import { h } from '../ui/dom';

/** Chant list + transport controls. Playback continues while the panel is hidden. */
export class ChantPanel {
  readonly el: HTMLElement;
  private titleEl: HTMLElement;
  private list: HTMLElement;
  private playBtn: HTMLButtonElement;
  private loopBtn: HTMLButtonElement;
  private seekBar: HTMLInputElement;
  private timeEl: HTMLElement;
  private lengthEl: HTMLElement;
  private dragging = false;
  private open = false;
  /** Top-level deity (folder) ids standing open. */
  private openDeities = new Set<string>();
  private lastFolder: string | undefined;
  /** While set, only these deity folders are listed (cultivation). `null` = the full library. */
  private scopeFolders: Set<string> | null = null;

  constructor(parent: HTMLElement, private player: ChantPlayer) {
    this.list = h('ul', { class: 'list' });
    this.titleEl = h('div', { class: 'panel-title' }, t('chant.title'));
    // say what they do: 「▶ 開始」/「❚❚ 停止」, 「↻ 循環」 (lit while on)
    this.playBtn = h('button', { class: 'icon-btn chant-main', onclick: () => this.togglePlay() }) as HTMLButtonElement;
    this.loopBtn = h('button', { class: 'icon-btn', i18nTitle: 'chant.loop', onclick: () => {
      player.loop = !player.loop;
      this.render();
    } }, `↻ ${t('chant.repeat')}`) as HTMLButtonElement;
    const vol = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: String(settings.chantVolume), i18nTitle: 'chant.volume' }) as HTMLInputElement;
    vol.addEventListener('input', () => player.setVolume(Number(vol.value)));
    // the speed: a drop-down beside the volume (slower, to follow the words; faster, to go over a chant again)
    const rate = h('select', { class: 'chant-rate', i18nTitle: 'chant.speed' }, ...CHANT_RATES.map((r) => h('option', { value: String(r) }, `${r}×`))) as HTMLSelectElement;
    rate.value = String(player.rate);
    rate.addEventListener('change', () => player.setRate(Number(rate.value)));
    // progress: where we are, a bar to drag, and the chant's length
    this.seekBar = h('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0', class: 'chant-seek' }) as HTMLInputElement;
    this.seekBar.addEventListener('pointerdown', () => (this.dragging = true));
    this.seekBar.addEventListener('change', () => (this.dragging = false));
    this.seekBar.addEventListener('input', () => {
      player.seek((Number(this.seekBar.value) / 1000) * player.duration);
      this.renderTime();
    });
    this.timeEl = h('span', {}, '0:00');
    this.lengthEl = h('span', {}, '0:00');
    player.onTime(() => this.open && this.renderTime()); // (nothing to update while the panel is shut)

    this.el = h(
      'aside',
      { class: 'panel chant-panel hidden' },
      // a close button of its own, like the sutra reader's (on a phone there's no Esc key; the chant keeps playing)
      h('div', { class: 'panel-head' }, this.titleEl, h('button', { class: 'icon-btn', i18nTitle: 'common.close', onclick: () => this.show(false) }, '✕')),
      this.list,
      h('div', { class: 'chant-progress' }, this.timeEl, this.seekBar, this.lengthEl),
      h(
        'div',
        { class: 'transport' },
        h('button', { class: 'icon-btn', i18nTitle: 'chant.prev', onclick: () => this.step(-1) }, '⏮'),
        this.playBtn,
        h('button', { class: 'icon-btn', i18nTitle: 'chant.next', onclick: () => this.step(1) }, '⏭'),
        this.loopBtn,
      ),
      h('div', { class: 'chant-volume' }, h('span', { 'aria-hidden': 'true' }, '🔈'), vol, h('span', { 'aria-hidden': 'true' }, '🔊'), rate),
    );
    parent.append(this.el);
    player.onChange(() => this.open && this.render());
  }

  get isOpen() {
    return this.open;
  }

  /** Open the full library (seat / standing 梵唄). */
  showAll() {
    this.scopeFolders = null;
    this.show(true);
  }

  /** The whole library, this deity's folders open and scrolled to (cultivation's 梵唄: any chant may be chosen there, asked; it was only the deity's own). */
  showAllAt(id: DeityId) {
    const folders = chantFoldersForDeity(id);
    this.scopeFolders = null;
    for (const f of folders) this.openDeities.add(f);
    this.show(true);
    if (folders[0]) this.list.querySelector<HTMLElement>(`[data-folder="${folders[0]}"]`)?.scrollIntoView({ block: 'start' });
  }

  show(v: boolean) {
    this.open = v;
    if (!v) this.scopeFolders = null;
    else this.player.scope = this.scopeFolders ? this.scopedIndices() : null; // (a chant's end moves on within the deity's own, as the buttons do; kept once the panel is closed, the chant playing on)
    this.el.classList.toggle('hidden', !v);
    this.render();
    if (v) this.renderTime();
  }

  private scopedIndices(): number[] {
    const p = this.player;
    if (!this.scopeFolders) return p.tracks.map((_, i) => i);
    return p.tracks.map((tr, i) => (tr.folder && this.scopeFolders!.has(tr.folder) ? i : -1)).filter((i) => i >= 0);
  }

  private step(dir: 1 | -1) {
    const idxs = this.scopedIndices();
    if (!idxs.length) return;
    const at = idxs.indexOf(this.player.index);
    const i = idxs[(at < 0 ? 0 : at + dir + idxs.length) % idxs.length];
    this.player.play(i);
  }

  private togglePlay() {
    const idxs = this.scopedIndices();
    if (this.player.index < 0) {
      if (idxs.length) this.player.play(idxs[0]);
      return;
    }
    this.player.toggle();
  }

  private renderTime() {
    const p = this.player, mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    this.timeEl.textContent = mmss(p.time);
    this.lengthEl.textContent = mmss(p.duration);
    this.seekBar.disabled = !p.duration;
    if (!this.dragging) this.seekBar.value = String(p.duration ? Math.round((p.time / p.duration) * 1000) : 0);
  }

  private render() {
    const p = this.player;
    this.playBtn.replaceChildren(h('span', { class: 'chant-glyph', 'aria-hidden': 'true' }, p.playing ? '❚❚' : '▶'), ` ${t(p.playing ? 'chant.stop' : 'chant.start')}`);
    this.loopBtn.textContent = `↻ ${t('chant.repeat')}`;
    this.loopBtn.classList.toggle('active', p.loop);
    const scope = this.scopeFolders;
    const inScope = (folder?: string) => !scope || (!!folder && scope.has(folder));
    if (!p.tracks.length || (scope && !this.scopedIndices().length)) {
      this.titleEl.textContent = t('chant.title');
      this.list.replaceChildren(h('li', { class: 'muted' }, t('chant.empty')));
      return;
    }
    const row = (i: number, sub = false) => {
      const tr = p.tracks[i];
      return h('li', { class: sub ? 'list-sub' : '' }, h('button', { class: `list-btn${i === p.index ? ' active' : ''}`, onclick: () => p.play(i) }, `${i === p.index && p.playing ? '♪ ' : ''}${localized(tr.title)}`));
    };
    const on = p.tracks[p.index]?.folder;
    if (on !== this.lastFolder) {
      this.lastFolder = on;
      if (on && inScope(on)) this.openDeities.add(on);
    }

    const folderIds = new Set(p.folders.map((f) => f.id));
    const visibleFolders = p.folders.filter((f) => {
      if (scope && !scope.has(f.id)) return false;
      return p.tracks.some((tr) => tr.folder === f.id);
    });
    // One deity in scope: its name is the panel title; list tracks flat (rituals then chants).
    const sole = visibleFolders.length === 1 ? visibleFolders[0] : null;
    this.titleEl.textContent = sole ? localized(sole.title) : t('chant.title');

    const rows: HTMLElement[] = [];
    p.tracks.forEach((tr, i) => {
      if ((!tr.folder || !folderIds.has(tr.folder)) && inScope(tr.folder)) rows.push(row(i));
    });

    for (const f of visibleFolders) {
      const mine = p.tracks.map((tr, i) => (tr.folder === f.id ? i : -1)).filter((i) => i >= 0);
      if (sole) {
        rows.push(...mine.map((i) => row(i)));
        continue;
      }
      const open = this.openDeities.has(f.id);
      rows.push(h('li', { 'data-folder': f.id }, h('button', { class: `list-btn list-folder${on === f.id ? ' has-active' : ''}`, 'aria-expanded': String(open), onclick: () => {
        if (!this.openDeities.delete(f.id)) this.openDeities.add(f.id);
        this.render();
      } }, h('span', { class: 'list-folder-mark', 'aria-hidden': 'true' }, open ? '▾' : '▸'), h('span', { class: 'list-folder-name' }, localized(f.title)), h('span', { class: 'list-folder-count' }, String(mine.length)))));
      if (open) rows.push(...mine.map((i) => row(i, true)));
    }
    this.list.replaceChildren(...rows);
  }
}
