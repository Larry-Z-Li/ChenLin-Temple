import type { ChantPlayer } from '../audio/chantPlayer';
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
  /** Kind rows open under a deity: `folderId:chants` / `folderId:rituals`. */
  private openKinds = new Set<string>();
  private lastKindKey: string | undefined;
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
      h('label', { class: 'chant-volume' }, h('span', { 'aria-hidden': 'true' }, '🔈'), vol, h('span', { 'aria-hidden': 'true' }, '🔊')),
    );
    parent.append(this.el);
    player.onChange(() => this.open && this.render());
  }

  get isOpen() {
    return this.open;
  }

  private kindKey(folder: string, section: string) {
    return `${folder}:${section}`;
  }

  /** Open the full library (seat / standing 梵唄). */
  showAll() {
    this.scopeFolders = null;
    this.show(true);
  }

  /** Open the list at folder `id` (the meditation music, from a mat by the falls): that deity open, chants kind open. */
  showFolder(id: string) {
    this.scopeFolders = null;
    this.openDeities.add(id);
    this.openKinds.add(this.kindKey(id, 'chants'));
    this.show(true);
    this.list.querySelector<HTMLElement>(`[data-folder="${id}"]`)?.scrollIntoView({ block: 'start' });
  }

  /** Open only this deity's folders (cultivation's 梵唄). */
  showForDeity(id: DeityId) {
    const folders = chantFoldersForDeity(id);
    this.scopeFolders = new Set(folders);
    for (const f of folders) {
      this.openDeities.add(f);
      this.openKinds.add(this.kindKey(f, 'chants'));
      this.openKinds.add(this.kindKey(f, 'rituals'));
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
      this.titleEl.textContent = t('chant.title');
      this.list.replaceChildren(h('li', { class: 'muted' }, t('chant.empty')));
      return;
    }
    const row = (i: number, deep = false) => {
      const tr = p.tracks[i];
      return h('li', { class: deep ? 'list-sub list-sub-deep' : 'list-sub' }, h('button', { class: `list-btn${i === p.index ? ' active' : ''}`, onclick: () => p.play(i) }, `${i === p.index && p.playing ? '♪ ' : ''}${localized(tr.title)}`));
    };
    const onTr = p.tracks[p.index];
    const onKind = onTr?.folder ? this.kindKey(onTr.folder, onTr.section) : undefined;
    if (onKind !== this.lastKindKey) {
      this.lastKindKey = onKind;
      if (onKind && onTr?.folder && inScope(onTr.folder)) {
        this.openDeities.add(onTr.folder);
        this.openKinds.add(onKind);
      }
    }

    const folderIds = new Set(p.folders.map((f) => f.id));
    const visibleFolders = p.folders.filter((f) => {
      if (scope && !scope.has(f.id)) return false;
      return p.tracks.some((tr) => tr.folder === f.id);
    });
    // One deity in scope: its name is the panel title; skip the redundant deity row.
    const sole = visibleFolders.length === 1 ? visibleFolders[0] : null;
    this.titleEl.textContent = sole ? localized(sole.title) : t('chant.title');

    const rows: HTMLElement[] = [];

    // Unfoldered tracks (rare): above the deity list
    p.tracks.forEach((tr, i) => {
      if ((!tr.folder || !folderIds.has(tr.folder)) && inScope(tr.folder)) rows.push(row(i));
    });

    const appendKinds = (folderId: string, mine: number[], nest: boolean) => {
      for (const sec of p.sections) {
        const kindMine = mine.filter((i) => p.tracks[i].section === sec.id);
        if (!kindMine.length) continue;
        const k = this.kindKey(folderId, sec.id);
        const kindOpen = this.openKinds.has(k);
        rows.push(h('li', { 'data-kind': k }, h('button', { class: `list-btn list-section${nest ? ' list-sub' : ''}${onKind === k ? ' has-active' : ''}`, 'aria-expanded': String(kindOpen), onclick: () => {
          if (!this.openKinds.delete(k)) this.openKinds.add(k);
          this.render();
        } }, h('span', { class: 'list-folder-mark', 'aria-hidden': 'true' }, kindOpen ? '▾' : '▸'), h('span', { class: 'list-folder-name' }, t(sec.titleKey)), h('span', { class: 'list-folder-count' }, String(kindMine.length)))));
        if (kindOpen) rows.push(...kindMine.map((i) => row(i, nest)));
      }
    };

    for (const f of visibleFolders) {
      const mine = p.tracks.map((tr, i) => (tr.folder === f.id ? i : -1)).filter((i) => i >= 0);
      if (sole) {
        // Title already names the deity: list 梵唄 / 儀軌 as the first rows.
        appendKinds(f.id, mine, false);
        continue;
      }
      const deityOpen = this.openDeities.has(f.id);
      const deityActive = onTr?.folder === f.id;
      rows.push(h('li', { 'data-folder': f.id }, h('button', { class: `list-btn list-folder${deityActive ? ' has-active' : ''}`, 'aria-expanded': String(deityOpen), onclick: () => {
        if (!this.openDeities.delete(f.id)) this.openDeities.add(f.id);
        this.render();
      } }, h('span', { class: 'list-folder-mark', 'aria-hidden': 'true' }, deityOpen ? '▾' : '▸'), h('span', { class: 'list-folder-name' }, localized(f.title)), h('span', { class: 'list-folder-count' }, String(mine.length)))));
      if (deityOpen) appendKinds(f.id, mine, true);
    }
    this.list.replaceChildren(...rows);
  }
}
