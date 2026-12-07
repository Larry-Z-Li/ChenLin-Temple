import type { ChantPlayer } from '../audio/chantPlayer';
import { chantFoldersForDeity } from '../config/chantFolders';
import type { DeityId } from '../config/deities';
import { settings } from '../config/settings';
import { localized, t } from '../i18n';
import { h } from '../ui/dom';

/** Chant list + transport controls. Playback continues while the panel is hidden. */
export class ChantPanel {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private playBtn: HTMLButtonElement;
  private loopBtn: HTMLButtonElement;
  private seekBar: HTMLInputElement;
  private timeEl: HTMLElement;
  private lengthEl: HTMLElement;
  private dragging = false;
  private open = false;
  /** Open folder keys as `sectionId:folderId` (chants and rituals can share a folder id). */
  private openFolders = new Set<string>();
  /** Sections standing open (chants / rituals). Both start open. */
  private openSections = new Set<string>(['chants', 'rituals']);
  private lastFolderKey: string | undefined;
  /** While set, only these folders are listed (cultivation: this deity's mantras). `null` = the full library. */
  private scopeFolders: Set<string> | null = null;

  constructor(parent: HTMLElement, private player: ChantPlayer) {
    this.list = h('ul', { class: 'list' });
    // say what they do: 「▶ 開始」/「❚❚ 停止」, 「↻ 循環」 (lit while on)
    this.playBtn = h('button', { class: 'icon-btn chant-main', onclick: () => this.togglePlay() }) as HTMLButtonElement;
    this.loopBtn = h('button', { class: 'icon-btn', i18nTitle: 'chant.loop', onclick: () => {
      player.loop = !player.loop;
      this.render();
    } }, `↻ ${t('chant.repeat')}`) as HTMLButtonElement;
    const vol = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: String(settings.chantVolume), i18nTitle: 'chant.volume' }) as HTMLInputElement;
    vol.addEventListener('input', () => player.setVolume(Number(vol.value)));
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
      h('div', { class: 'panel-head' }, h('div', { class: 'panel-title', i18n: 'chant.title' }), h('button', { class: 'icon-btn', i18nTitle: 'common.close', onclick: () => this.show(false) }, '✕')),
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
      h('label', { class: 'chant-volume' }, h('span', { 'aria-hidden': 'true' }, '🔈'), vol, h('span', { 'aria-hidden': 'true' }, '🔊')),
    );
    parent.append(this.el);
    player.onChange(() => this.open && this.render());
  }

  get isOpen() {
    return this.open;
  }

  private folderKey(section: string, folder: string) {
    return `${section}:${folder}`;
  }

  /** Open the full library (seat / standing 梵唄). */
  showAll() {
    this.scopeFolders = null;
    this.show(true);
  }

  /** Open the list at folder `id` (the meditation music, from a mat by the falls): that folder open, and in view. */
  showFolder(id: string) {
    this.scopeFolders = null;
    this.openSections.add('chants');
    this.openFolders.add(this.folderKey('chants', id));
    this.show(true);
    this.list.querySelector<HTMLElement>(`[data-folder="${this.folderKey('chants', id)}"]`)?.scrollIntoView({ block: 'start' });
  }

  /** Open only the chant folder(s) for this deity (cultivation's 梵唄). */
  showForDeity(id: DeityId) {
    const folders = chantFoldersForDeity(id);
    this.scopeFolders = new Set(folders);
    for (const sec of this.player.sections) {
      this.openSections.add(sec.id);
      for (const f of folders) this.openFolders.add(this.folderKey(sec.id, f));
    }
    this.show(true);
  }

  show(v: boolean) {
    this.open = v;
    if (!v) this.scopeFolders = null;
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
    this.playBtn.textContent = p.playing ? `❚❚ ${t('chant.stop')}` : `▶ ${t('chant.start')}`;
    this.loopBtn.textContent = `↻ ${t('chant.repeat')}`;
    this.loopBtn.classList.toggle('active', p.loop);
    const scope = this.scopeFolders;
    const inScope = (folder?: string) => !scope || (!!folder && scope.has(folder));
    if (!p.tracks.length || (scope && !this.scopedIndices().length)) {
      this.list.replaceChildren(h('li', { class: 'muted' }, t('chant.empty')));
      return;
    }
    const row = (i: number, sub = false) => {
      const tr = p.tracks[i];
      return h('li', { class: sub ? 'list-sub' : '' }, h('button', { class: `list-btn${i === p.index ? ' active' : ''}`, onclick: () => p.play(i) }, `${i === p.index && p.playing ? '♪ ' : ''}${localized(tr.title)}`));
    };
    const onTr = p.tracks[p.index];
    const onKey = onTr?.folder ? this.folderKey(onTr.section, onTr.folder) : undefined;
    if (onKey !== this.lastFolderKey) {
      this.lastFolderKey = onKey;
      if (onKey && onTr?.folder && inScope(onTr.folder)) {
        this.openFolders.add(onKey);
        this.openSections.add(onTr.section);
      }
    }
    const rows: HTMLElement[] = [];
    for (const sec of p.sections) {
      const secTracks = p.tracks.map((tr, i) => (tr.section === sec.id ? i : -1)).filter((i) => i >= 0);
      const visible = secTracks.filter((i) => inScope(p.tracks[i].folder));
      if (!visible.length) continue;
      const secOpen = this.openSections.has(sec.id);
      const secHasActive = onTr?.section === sec.id;
      rows.push(h('li', { 'data-section': sec.id }, h('button', { class: `list-btn list-section${secHasActive ? ' has-active' : ''}`, 'aria-expanded': String(secOpen), onclick: () => {
        if (!this.openSections.delete(sec.id)) this.openSections.add(sec.id);
        this.render();
      } }, h('span', { class: 'list-folder-mark', 'aria-hidden': 'true' }, secOpen ? '▾' : '▸'), h('span', { class: 'list-folder-name' }, t(sec.titleKey)), h('span', { class: 'list-folder-count' }, String(visible.length)))));
      if (!secOpen) continue;

      const folderIds = new Set(sec.folders.map((f) => f.id));
      for (const i of visible) {
        const tr = p.tracks[i];
        if (!tr.folder || !folderIds.has(tr.folder)) rows.push(row(i, true));
      }
      for (const f of sec.folders) {
        if (scope && !scope.has(f.id)) continue;
        const mine = visible.filter((i) => p.tracks[i].folder === f.id);
        if (!mine.length) continue;
        const key = this.folderKey(sec.id, f.id);
        const open = this.openFolders.has(key);
        rows.push(h('li', { 'data-folder': key }, h('button', { class: `list-btn list-folder${onKey === key ? ' has-active' : ''}`, 'aria-expanded': String(open), onclick: () => {
          if (!this.openFolders.delete(key)) this.openFolders.add(key);
          this.render();
        } }, h('span', { class: 'list-folder-mark', 'aria-hidden': 'true' }, open ? '▾' : '▸'), h('span', { class: 'list-folder-name' }, localized(f.title)), h('span', { class: 'list-folder-count' }, String(mine.length)))));
        if (open) rows.push(...mine.map((i) => row(i, true)));
      }
    }
    this.list.replaceChildren(...rows);
  }
}
