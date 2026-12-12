import { assetUrl, fetchCanon, loadSutras, type Canon, type ListFolder, type SutraEntry } from '../content/manifest';
import { getLocale, localized, t } from '../i18n';
import { escapeHtml, h } from '../ui/dom';

/** Minimal Markdown: #/## headings, ![alt](file) images, blank-line paragraphs, single newlines kept (verse). */
function renderText(src: string, isMarkdown: boolean, resolveAsset?: (file: string) => string) {
  return src
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((block) => {
      const b = block.trim();
      if (!b) return '';
      if (isMarkdown) {
        const m = /^(#{1,3})\s+(.*)$/.exec(b);
        if (m) return `<h${m[1].length + 1}>${escapeHtml(m[2])}</h${m[1].length + 1}>`;
        const img = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(b);
        if (img) {
          const file = img[2].replace(/^\.\//, '');
          const srcUrl = file.includes('://') || file.startsWith('/') ? file : (resolveAsset?.(file) ?? file);
          return `<img class="sutra-illust" src="${escapeHtml(srcUrl)}" alt="${escapeHtml(img[1])}">`;
        }
      }
      let html = escapeHtml(b).replace(/\n/g, '<br>');
      if (isMarkdown) html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
      return `<p>${html}</p>`;
    })
    .join('');
}

/** Pick the best entry per group for the current language (fallback: English, then any). */
function forLocale(items: SutraEntry[]) {
  const groups = new Map<string, SutraEntry[]>();
  for (const it of items) {
    const g = it.group ?? it.id;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(it);
  }
  const lang = getLocale();
  return [...groups.values()].map((list) => list.find((e) => e.lang === lang) ?? list.find((e) => !e.lang || e.lang === 'en') ?? list[0]);
}

/** A work's 卷, as numbers (the catalogue keeps a count where they run 1…n). */
const juansOf = (w: Canon['works'][string]) => (typeof w[2] === 'number' ? Array.from({ length: w[2] }, (_, i) => i + 1) : w[2]);
const MOST = 200; // rows of a search shown (the canon has thousands of titles: type more to narrow it)

type Geom = { top: number; left: number; width: number; height: number };
type WinMode = 'normal' | 'max' | 'min';

const MIN_W = 280;
const MIN_H = 180;
const MARGIN = 8;

/**
 * The sutra shelf and its reader. The shelf: the temple's own texts in their folders (辰霖密修法本), then the canon
 * (CBETA's, some 4,700 works) by CBETA's own categories (部類), with a search by title or number. A work of the canon
 * has a page of its own (translator, 卷, length, contents) and is read a 卷 at a time.
 */
export class SutraReader {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private header: HTMLElement;
  private headEl: HTMLElement;
  private minBtn: HTMLButtonElement;
  private maxBtn: HTMLButtonElement;
  private fontSize = 19;
  private open = false;
  private mode: WinMode = 'normal';
  /** Last free-floating size (after a resize or drag); null until the reader is moved or resized. */
  private geom: Geom | null = null;
  /** Geometry to restore when leaving maximised (null → default CSS box). */
  private beforeMax: Geom | null = null;
  /** Mode/geometry under a minimise, so restore brings the same window back. */
  private beforeMin: { mode: 'normal' | 'max'; geom: Geom | null } | null = null;
  /** The ✕ in the corner (set by the game: puts the sutra away as the 經文 button would). */
  onClose: () => void = () => void this.show(false);

  /** The shelf, once loaded (and the canon's catalogue: fetched when the shelf is first opened, kept for the visit). */
  private shelf: { folders: ListFolder[]; items: SutraEntry[]; version: string | null } | null = null;
  private canon: Canon | null = null;
  private canonFailed = false;
  private canonAsked: Promise<void> | null = null;
  /** Folders of our own standing open (none to begin with: the shelf opens as a short list of folders and categories). */
  private opened = new Set<string>();
  private query = '';
  /** What's on the page: a number that changes with every page shown, so a late answer doesn't draw over a newer page. */
  private page = 0;

  constructor(parent: HTMLElement) {
    this.header = h('div', { class: 'panel-title' });
    this.body = h('div', { class: 'sutra-body' });
    const smaller = h('button', { class: 'icon-btn sutra-zoom', i18nTitle: 'sutra.smaller', onclick: () => this.zoom(-2) }, 'A−');
    const larger = h('button', { class: 'icon-btn sutra-zoom', i18nTitle: 'sutra.larger', onclick: () => this.zoom(2) }, 'A+');
    this.minBtn = h('button', { class: 'icon-btn sutra-win-btn', i18nTitle: 'sutra.minimize', onclick: () => this.setMode('min') }, '−') as HTMLButtonElement;
    this.maxBtn = h('button', { class: 'icon-btn sutra-win-btn', i18nTitle: 'sutra.maximize', onclick: () => this.toggleMax() }, '□') as HTMLButtonElement;
    // a close button of its own: on a phone the panel covers most of the screen (and there's no Esc key)
    const close = h('button', { class: 'icon-btn', i18nTitle: 'common.close', onclick: () => this.onClose() }, '✕');
    this.headEl = h('div', { class: 'panel-head sutra-head' }, this.header, h('div', { class: 'row sutra-head-actions' }, smaller, larger, this.minBtn, this.maxBtn, close));
    const handles = h(
      'div',
      { class: 'sutra-resizers', 'aria-hidden': 'true' },
      ...(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const).map((dir) => h('div', { class: `sutra-resize sutra-resize-${dir}`, 'data-dir': dir })),
    );
    this.el = h('aside', { class: 'panel sutra-panel hidden' }, this.headEl, this.body, handles);
    parent.append(this.el);
    this.bindWindowChrome();
  }

  get isOpen() {
    return this.open;
  }

  async show(v: boolean) {
    this.open = v;
    this.el.classList.toggle('hidden', !v);
    if (!v) {
      // closing puts the window away; next open starts restored (same size as last free window)
      if (this.mode === 'min' && this.beforeMin) {
        this.mode = this.beforeMin.mode;
        this.geom = this.beforeMin.geom;
        this.beforeMin = null;
      }
      this.syncWindow();
    }
    document.body.classList.toggle('reading', v && this.mode !== 'min');
    if (v) await this.showList();
  }

  private zoom(d: number) {
    this.fontSize = Math.max(14, Math.min(30, this.fontSize + d));
    this.body.style.fontSize = `${this.fontSize}px`;
  }

  private toggleMax() {
    if (this.mode === 'min') {
      // from the strip: restore first, then the maximise button can enlarge
      this.setMode(this.beforeMin?.mode === 'max' ? 'max' : 'normal');
      return;
    }
    this.setMode(this.mode === 'max' ? 'normal' : 'max');
  }

  private setMode(next: WinMode) {
    if (!this.open) return;
    if (next === this.mode) {
      if (next === 'min') this.setMode(this.beforeMin?.mode ?? 'normal');
      return;
    }
    if (next === 'min') {
      if (this.mode === 'normal') this.geom = this.geom ?? this.readGeom();
      this.beforeMin = { mode: this.mode === 'max' ? 'max' : 'normal', geom: this.mode === 'max' ? this.beforeMax : this.geom };
    } else if (this.mode === 'min') {
      const prev = this.beforeMin;
      this.beforeMin = null;
      this.geom = prev?.geom ?? this.geom;
      if (next === 'max') this.beforeMax = this.geom;
      else this.beforeMax = null;
    } else if (next === 'max') {
      this.beforeMax = this.geom ?? this.readGeom();
      this.geom = this.beforeMax;
    } else if (this.mode === 'max') {
      this.geom = this.beforeMax;
      this.beforeMax = null;
    }
    this.mode = next;
    this.syncWindow();
    document.body.classList.toggle('reading', this.open && this.mode !== 'min');
  }

  private syncWindow() {
    const el = this.el;
    el.classList.toggle('is-max', this.mode === 'max');
    el.classList.toggle('is-min', this.mode === 'min');
    el.classList.toggle('is-custom', this.mode === 'normal' && !!this.geom);
    if (this.mode === 'normal' && this.geom) this.applyGeom(this.geom);
    else {
      el.style.top = el.style.left = el.style.width = el.style.height = el.style.right = el.style.bottom = '';
    }
    const restored = this.mode !== 'normal';
    this.maxBtn.textContent = restored ? '❐' : '□';
    this.maxBtn.dataset.i18nTitle = restored ? 'sutra.restore' : 'sutra.maximize';
    this.maxBtn.title = t(restored ? 'sutra.restore' : 'sutra.maximize');
    this.maxBtn.setAttribute('aria-label', this.maxBtn.title);
    this.minBtn.hidden = this.mode === 'min';
  }

  private readGeom(): Geom {
    const r = this.el.getBoundingClientRect();
    return { top: r.top, left: r.left, width: r.width, height: r.height };
  }

  private applyGeom(g: Geom) {
    const maxW = window.innerWidth - MARGIN * 2;
    const maxH = window.innerHeight - MARGIN * 2;
    const width = Math.min(Math.max(MIN_W, g.width), maxW);
    const height = Math.min(Math.max(MIN_H, g.height), maxH);
    const left = Math.min(Math.max(MARGIN, g.left), window.innerWidth - width - MARGIN);
    const top = Math.min(Math.max(MARGIN, g.top), window.innerHeight - height - MARGIN);
    this.geom = { top, left, width, height };
    Object.assign(this.el.style, {
      top: `${top}px`,
      left: `${left}px`,
      width: `${width}px`,
      height: `${height}px`,
      right: 'auto',
      bottom: 'auto',
    });
  }

  private bindWindowChrome() {
    // drag the title bar to move (normal window only); a click on the minimised strip restores
    this.headEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement).closest('button')) return;
      if (this.mode === 'min') {
        e.preventDefault();
        this.setMode(this.beforeMin?.mode ?? 'normal');
        return;
      }
      if (this.mode !== 'normal') return;
      e.preventDefault();
      const start = this.readGeom();
      const ox = e.clientX - start.left;
      const oy = e.clientY - start.top;
      this.el.classList.add('is-custom', 'is-dragging');
      this.applyGeom(start);
      const move = (ev: PointerEvent) => this.applyGeom({ ...start, left: ev.clientX - ox, top: ev.clientY - oy });
      const up = () => {
        this.el.classList.remove('is-dragging');
        this.headEl.releasePointerCapture(e.pointerId);
        this.headEl.removeEventListener('pointermove', move);
        this.headEl.removeEventListener('pointerup', up);
        this.headEl.removeEventListener('pointercancel', up);
      };
      this.headEl.setPointerCapture(e.pointerId);
      this.headEl.addEventListener('pointermove', move);
      this.headEl.addEventListener('pointerup', up);
      this.headEl.addEventListener('pointercancel', up);
    });
    this.headEl.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (this.mode === 'min') this.setMode(this.beforeMin?.mode ?? 'normal');
      else this.toggleMax();
    });
    for (const handle of this.el.querySelectorAll<HTMLElement>('.sutra-resize')) {
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || this.mode !== 'normal') return;
        e.preventDefault();
        e.stopPropagation();
        const dir = handle.dataset.dir ?? '';
        const start = this.readGeom();
        const sx = e.clientX;
        const sy = e.clientY;
        this.el.classList.add('is-custom', 'is-resizing');
        this.applyGeom(start);
        const move = (ev: PointerEvent) => {
          const dx = ev.clientX - sx;
          const dy = ev.clientY - sy;
          let { top, left, width, height } = start;
          if (dir.includes('e')) width = start.width + dx;
          if (dir.includes('s')) height = start.height + dy;
          if (dir.includes('w')) {
            width = start.width - dx;
            left = start.left + dx;
            if (width < MIN_W) {
              left -= MIN_W - width;
              width = MIN_W;
            }
          }
          if (dir.includes('n')) {
            height = start.height - dy;
            top = start.top + dy;
            if (height < MIN_H) {
              top -= MIN_H - height;
              height = MIN_H;
            }
          }
          this.applyGeom({ top, left, width, height });
        };
        const up = () => {
          this.el.classList.remove('is-resizing');
          handle.releasePointerCapture(e.pointerId);
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', up);
          handle.removeEventListener('pointercancel', up);
        };
        handle.setPointerCapture(e.pointerId);
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
      });
    }
    addEventListener('resize', () => {
      if (!this.open || this.mode !== 'normal' || !this.geom) return;
      this.applyGeom(this.geom);
    });
  }

  /** A new page: its header (a title, or a way back) and what's in it, from the top. */
  private turn(head: string | { back: string; to: () => void }, ...content: (Node | null)[]) {
    this.page++;
    if (typeof head === 'string') this.header.textContent = head;
    else this.header.replaceChildren(h('button', { class: 'link-btn', onclick: head.to }, `← ${head.back}`));
    this.body.replaceChildren(...content.filter((c): c is Node => !!c));
    this.body.scrollTop = 0;
    this.body.style.fontSize = `${this.fontSize}px`;
    return this.page;
  }

  /** The canon's catalogue, asked for once (and again after a failure, the next time the shelf is opened). */
  private askCanon(version: string) {
    if (this.canon || this.canonAsked) return;
    this.canonFailed = false;
    this.canonAsked = fetchCanon(version, 'catalog.json')
      .then((r) => (r.ok ? (r.json() as Promise<Canon>) : Promise.reject(new Error(String(r.status)))))
      .then((c) => void (this.canon = c), () => void (this.canonFailed = true))
      .finally(() => {
        this.canonAsked = null;
        if (this.listEl?.isConnected) this.renderList(); // (still at the shelf: its categories come in)
      });
  }

  // ---------- the shelf

  private listEl: HTMLElement | null = null;

  private async showList() {
    const at = this.turn(t('sutra.title'), h('p', { class: 'muted' }, t('sutra.loading')));
    if (!this.shelf) {
      const { folders, items, cbeta } = await loadSutras();
      this.shelf = { folders, items, version: cbeta?.version ?? null };
    }
    if (at !== this.page) return;
    if (this.shelf.version) this.askCanon(this.shelf.version);
    const search = this.shelf.version
      ? (h('input', { class: 'sutra-search', type: 'search', value: this.query, placeholder: t('sutra.search'), 'aria-label': t('sutra.search'), enterkeyhint: 'search' }) as HTMLInputElement)
      : null;
    search?.addEventListener('input', () => {
      this.query = search.value.trim();
      this.renderList();
    });
    this.listEl = h('div', {});
    this.turn(t('sutra.title'), search, this.listEl);
    this.renderList();
  }

  /** The shelf under the search box: our own folders and the canon's categories, or what the search finds. */
  private renderList() {
    const el = this.listEl, shelf = this.shelf;
    if (!el || !shelf) return;
    const own = forLocale(shelf.items), canon = this.canon;
    const ownRow = (it: SutraEntry, sub = false) => h('li', { class: sub ? 'list-sub' : '' }, h('button', { class: 'list-btn', onclick: () => this.read(it) }, localized(it.title)));
    if (this.query) {
      const q = this.query.toLowerCase(), rows: HTMLElement[] = own.filter((it) => localized(it.title).toLowerCase().includes(q)).map((it) => ownRow(it));
      let more = 0;
      if (canon) {
        // the title itself, then titles beginning with it, then those holding it; each in the catalogue's own order
        const found: string[][] = [[], [], []];
        for (const id of this.order(canon)) {
          const title = canon.works[id][0].toLowerCase();
          if (title === q || id.toLowerCase() === q) found[0].push(id);
          else if (title.startsWith(q) || id.toLowerCase().startsWith(q)) found[1].push(id);
          else if (title.includes(q)) found[2].push(id);
        }
        for (const id of found.flat()) {
          if (rows.length < MOST) rows.push(this.workRow(id, () => this.showList()));
          else more++;
        }
      }
      el.replaceChildren(rows.length ? h('ul', { class: 'list' }, ...rows) : h('p', { class: 'muted sutra-note' }, t(canon || !shelf.version ? 'sutra.noMatch' : this.canonFailed ? 'sutra.canonError' : 'sutra.canonLoading')));
      if (more) el.append(h('p', { class: 'muted sutra-note' }, t('sutra.more', { n: more })));
      return;
    }
    if (!own.length && !shelf.version) return void el.replaceChildren(h('p', { class: 'muted' }, t('sutra.empty')));
    // our own: those in no folder, then each folder (its name opens and shuts it)
    const ids = new Set(shelf.folders.map((f) => f.id)), rows: HTMLElement[] = own.filter((it) => !it.folder || !ids.has(it.folder)).map((it) => ownRow(it));
    for (const f of shelf.folders) {
      const mine = own.filter((it) => it.folder === f.id);
      if (!mine.length) continue;
      const open = this.opened.has(f.id);
      rows.push(this.folderRow(localized(f.title), mine.length, open, () => {
        if (!this.opened.delete(f.id)) this.opened.add(f.id);
        this.renderList();
      }));
      if (open) rows.push(...mine.map((it) => ownRow(it, true)));
    }
    const parts: (Node | null)[] = [rows.length ? h('ul', { class: 'list' }, ...rows) : null];
    if (shelf.version) {
      parts.push(h('div', { class: 'sutra-section' }, t('sutra.canon')));
      if (canon) parts.push(h('ul', { class: 'list' }, ...canon.categories.map((c, i) => this.folderRow(c.title, c.works.length, false, () => this.showCategory(i)))));
      else parts.push(h('p', { class: 'muted sutra-note' }, t(this.canonFailed ? 'sutra.canonError' : 'sutra.canonLoading')));
    }
    el.replaceChildren(...parts.filter((p): p is Node => !!p));
  }

  /** Every work once, in the catalogue's order (category by category). */
  private ordered: string[] | null = null;
  private order(canon: Canon) {
    return (this.ordered ??= [...new Set(canon.categories.flatMap((c) => c.works))].filter((id) => canon.works[id]));
  }

  private folderRow(title: string, count: number, open: boolean, onclick: () => void) {
    return h('li', {}, h('button', { class: 'list-btn list-folder', 'aria-expanded': String(open), onclick },
      h('span', { class: 'list-folder-mark', 'aria-hidden': 'true' }, open ? '▾' : '▸'), h('span', { class: 'list-folder-name' }, title), h('span', { class: 'list-folder-count' }, String(count))));
  }

  /** A work of the canon in a list: its title, and under it its number, translator and 卷. */
  private workRow(id: string, back: () => void) {
    const w = this.canon!.works[id], n = juansOf(w).length;
    return h('li', {}, h('button', { class: 'list-btn sutra-work', onclick: () => this.showWork(id, back) },
      h('span', {}, w[0]), h('span', { class: 'sutra-work-by' }, [id, w[1], t('sutra.juans', { n })].filter(Boolean).join(' · '))));
  }

  private showCategory(i: number) {
    const canon = this.canon;
    if (!canon) return;
    const c = canon.categories[i], here = () => this.showCategory(i);
    this.listEl = null;
    this.turn({ back: t('sutra.back'), to: () => this.showList() }, h('h2', { class: 'sutra-heading' }, c.title), h('ul', { class: 'list' }, ...c.works.filter((id) => canon.works[id]).map((id) => this.workRow(id, here))));
  }

  // ---------- a work of the canon

  /** CBETA's terms, as they ask: where the text is from, its version, and that it's for non-profit use. */
  private notice() {
    const c = this.canon!;
    return h('p', { class: 'sutra-notice' }, t('sutra.canonNotice', { version: c.version }), ' ', h('a', { href: c.notice, target: '_blank', rel: 'noopener' }, t('sutra.canonTerms')));
  }

  private showWork(id: string, back: () => void) {
    const canon = this.canon, w = canon?.works[id];
    if (!canon || !w) return;
    const juans = juansOf(w), here = () => this.showWork(id, back);
    const contents = h('div', {});
    this.listEl = null;
    const at = this.turn(
      { back: t('sutra.backList'), to: back },
      h('article', { class: 'sutra-text', lang: 'zh-Hant' },
        h('h1', {}, w[0]),
        h('dl', { class: 'sutra-meta' },
          h('dt', {}, t('sutra.workId')), h('dd', {}, id),
          ...(w[1] ? [h('dt', {}, t('sutra.workBy')), h('dd', {}, w[1])] : []),
          h('dt', {}, t('sutra.workJuans')), h('dd', {}, t('sutra.juans', { n: juans.length })),
          h('dt', {}, t('sutra.workChars')), h('dd', {}, t('sutra.chars', { n: w[3].toLocaleString() }))),
        h('button', { class: 'primary-btn sutra-start', onclick: () => this.readJuan(id, juans[0], here) }, t('sutra.start')),
        juans.length > 1 ? h('div', { class: 'sutra-juans' }, ...juans.map((j) => h('button', { class: 'icon-btn', onclick: () => this.readJuan(id, j, here) }, String(j)))) : null,
        contents,
        this.notice()),
    );
    if (!w[4]) return;
    void fetchCanon(canon.version, `${id}/toc.json`)
      .then((r) => (r.ok ? (r.json() as Promise<{ toc: [number, string, number][] }>) : null))
      .then((d) => {
        if (!d || at !== this.page) return;
        contents.replaceChildren(h('h3', {}, t('sutra.contents')), h('ul', { class: 'list sutra-toc' }, ...d.toc.map(([level, label, j]) =>
          h('li', { class: level > 1 ? 'list-sub' : '' }, h('button', { class: 'list-btn sutra-toc-row', onclick: () => this.readJuan(id, j, here, label) }, h('span', {}, label), juans.length > 1 ? h('span', { class: 'sutra-work-by' }, t('sutra.juan', { n: j })) : null)))));
      })
      .catch(() => {}); // (no contents: the 卷 are all there above)
  }

  /** One 卷. `find`: a chapter's name from the contents, to open at (its heading, if the 卷 has one of that name). */
  private async readJuan(id: string, juan: number, back: () => void, find?: string) {
    const canon = this.canon, w = canon?.works[id];
    if (!canon || !w) return;
    const juans = juansOf(w), i = juans.indexOf(juan), title = juans.length > 1 ? `${w[0]}　${t('sutra.juan', { n: juan })}` : w[0];
    this.listEl = null;
    const at = this.turn({ back: w[0], to: back }, h('p', { class: 'muted' }, t('sutra.loading')));
    try {
      const res = await fetchCanon(canon.version, `${id}/${String(juan).padStart(3, '0')}.md`);
      if (!res.ok) throw new Error(String(res.status));
      const text = await res.text();
      if (at !== this.page) return;
      const article = h('article', { class: 'sutra-text', lang: 'zh-Hant' });
      article.innerHTML = `<h1>${escapeHtml(title)}</h1>` + renderText(text, true);
      const step = (to: number, key: 'sutra.prevJuan' | 'sutra.nextJuan') => (juans[to] !== undefined ? h('button', { class: 'icon-btn', onclick: () => this.readJuan(id, juans[to], back) }, t(key)) : h('span', {}));
      this.turn({ back: w[0], to: back }, article, h('div', { class: 'sutra-nav' }, step(i - 1, 'sutra.prevJuan'), step(i + 1, 'sutra.nextJuan')), this.notice());
      if (find) {
        const want = find.replace(/^[\d\s.]+/, ''); // ("3 譬喻品" in the contents; 譬喻品第三 over the chapter)
        const head = want ? [...article.querySelectorAll('h2, h3')].find((el) => el.textContent?.includes(want)) : null;
        head?.scrollIntoView({ block: 'start' });
      }
    } catch {
      if (at === this.page) this.turn({ back: w[0], to: back }, h('p', { class: 'muted' }, t('sutra.error')));
    }
  }

  // ---------- one of our own texts

  private async read(entry: SutraEntry) {
    this.listEl = null;
    const head = { back: t('sutra.back'), to: () => void this.showList() };
    const at = this.turn(head, h('p', { class: 'muted' }, t('sutra.loading')));
    try {
      const res = await fetch(assetUrl('sutras', entry.file));
      if (!res.ok) throw new Error(String(res.status));
      const text = await res.text();
      if (at !== this.page) return;
      const align = entry.align === 'center' ? ' sutra-center' : '';
      const article = h('article', { class: `sutra-text${align}`, lang: entry.lang ?? 'en' });
      // Images: path is under /assets/sutras/ (same-folder names resolve next to the .md).
      const dir = entry.file.includes('/') ? entry.file.slice(0, entry.file.lastIndexOf('/') + 1) : '';
      const resolve = (file: string) => {
        const rel = file.replace(/^\.\//, '');
        const path = rel.includes('/') ? rel : dir + rel;
        return assetUrl('sutras', path);
      };
      article.innerHTML = `<h1>${escapeHtml(localized(entry.title))}</h1>` + renderText(text, entry.file.endsWith('.md'), resolve);
      this.turn(head, article);
    } catch {
      if (at === this.page) this.turn(head, h('p', { class: 'muted' }, t('sutra.error')));
    }
  }

  /** Arrow/Page keys scroll the text while open (not while typing in the search box). */
  handleKey(e: KeyboardEvent) {
    if (!this.open || this.mode === 'min' || e.target instanceof HTMLInputElement) return false;
    const page = this.body.clientHeight * 0.85;
    const map: Record<string, number> = { ArrowDown: 60, ArrowUp: -60, PageDown: page, PageUp: -page, Space: page };
    if (e.code in map) {
      this.body.scrollBy({ top: map[e.code], behavior: 'smooth' });
      return true;
    }
    return false;
  }
}
