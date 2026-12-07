import { getLocale, t, onLocaleChange, type I18nKey } from '../i18n';
import type { RoomJoin } from '../../../shared/rooms';
import { h } from './dom';
import { icon } from './icons';
import { zoomCrumb } from '../config/zoomCrumb';

/**
 * The live room's meeting, inside the game: a panel over the temple (on a computer floating at the top right, moved by
 * its title bar; on a phone docked along the top), its stage, and the meeting's own buttons (microphone, camera,
 * leave), and a button to fold it down to its title bar. A mock for now: the stage shows a host's tile and the room's
 * people (you by your name), no video or sound, and nothing asks for the microphone or camera. With Zoom (the server
 * has the room's keys): its Meeting SDK's component view in the same box, with its own buttons (microphone, camera,
 * leave, gallery), loaded from Zoom's own site the first time someone joins; and, when the room has an invite link,
 * a link to open the meeting in the Zoom app instead (for phones: Zoom's view in a page is made for computers).
 *
 * Zoom's meeting not started yet (its host not in): a line saying it's waiting for the host, and it tries again every
 * WAIT_S seconds till it's in (no clock till then); anything else that stops it joining: what Zoom said, and Try again
 * (a fresh pass from the server). Either way Leave is there too (Zoom's own buttons aren't, till it's in).
 *
 * And a button to make it big (near the whole screen, Zoom's view sized to it), to see a screen the host shares: it goes
 * big by itself when a share starts (unfolded, if it was folded) and back when the share ends, if it went by itself.
 */
type ZoomInfo = Extract<RoomJoin, { zoom: unknown }>['zoom'];
/** The Meeting SDK's version (its files on Zoom's site). */
const ZOOM_V = '6.10.5';
/** The game's language as Zoom's (Thai: English, Zoom has none). */
const ZOOM_LANG: Record<string, string> = { en: 'en-US', 'zh-Hant': 'zh-TW', 'zh-Hans': 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', vi: 'vi-VN' };
let zoomLoad: Promise<any> | null = null;
/** Zoom's Meeting SDK, its component view, from Zoom's site (React, Redux and lodash first, then itself), once. */
function loadZoom(): Promise<any> {
  return (zoomLoad ??= (async () => {
    const one = (src: string) => new Promise<void>((ok, no) => {
      const el = document.createElement('script');
      el.src = src;
      el.onload = () => ok();
      el.onerror = () => no(new Error('could not load Zoom'));
      document.head.append(el);
    });
    for (const v of ['react', 'react-dom', 'redux', 'redux-thunk', 'react-redux', 'lodash']) await one(`https://source.zoom.us/${ZOOM_V}/lib/vendor/${v}.min.js`);
    await one(`https://source.zoom.us/zoom-meeting-embedded-${ZOOM_V}.min.js`);
    const Z = (window as any).ZoomMtgEmbedded;
    if (!Z) throw new Error('Zoom did not start');
    return Z;
  })().catch((e) => { zoomLoad = null; throw e; }));
}
/** What a Zoom error says, briefly. */
const zoomErr = (e: any) => String(e?.reason ?? e?.errorMessage ?? e?.message ?? e ?? '').slice(0, 120);
/** Zoom's "Meeting has not started" (3008: the host isn't in yet, and joining before the host is off). */
const notStarted = (e: any) => e?.errorCode === 3008 || /not (yet )?(been )?started/i.test(zoomErr(e));
/** Waiting for the host: try again this often (seconds). */
const WAIT_S = 15;
/** Zoom's audio button's name before its sound is joined, and once joined with the microphone on (its "Mute"), in the
 * languages the game gives it (Zoom's own words, from its files; asked of it too, as it runs). */
const ZOOM_AUDIO = ['Audio', '音訊', '音频', 'オーディオ', '오디오', 'Âm thanh'];
const ZOOM_MUTE = ['Mute', '靜音', '静音', 'ミュート', '음소거', 'Tắt tiếng'];
/**
 * Zoom's buttons and menu items taken out, by their words in each of its languages here (its version's lib/lang): its
 * Share Screen (no one shares from the temple), its captions (CC), and its Report Problem (to Zoom: ours is the bug button).
 */
const ZOOM_HIDE = new Set([
  'Share Screen', '共享屏幕', '分享畫面', '画面を共有', '画面共有', '화면 공유', 'Chia sẻ màn hình',
  'Share Screen Options', '共享屏幕选项', '分享畫面選項', '画面オプションの共有', '화면 공유 옵션', 'Tùy chọn chia sẻ màn hình', // (its arrow)
  'Closed Caption', 'Captions', 'Show Captions', 'Hide Captions', '字幕', '显示字幕', '隐藏字幕', '顯示字幕', '隱藏字幕', '字幕を表示', '字幕を非表示', '선택 자막', '자막', '자막 표시', '자막 숨기기', 'Phụ đề rời', 'Phụ đề', 'Hiển thị phụ đề', 'Ẩn phụ đề',
  'Report Problem', '报告问题', '報告問題', '問題を報告', '문제 보고', 'Báo cáo sự cố',
  'Minimized', 'Ribbon', // (two of its five views, asked: a bar of names, a strip of pictures; in its other languages by their place: trimViews)
]);
/** The title of Zoom's box when the microphone can't be had (most often: the browser was told no). */
/** Its pop-ups, drawn on the page itself rather than in its view. */
const ZOOM_POPS = 'body > [class*="Mui"], body > [class*="zmwebsdk"], body > [role="presentation"], body > [role="dialog"]';
const ZOOM_ITEMS = '[role^="menuitem"], [role="option"], li, button';
const zoomName = (el: HTMLElement) => el.title || el.getAttribute('aria-label') || el.textContent?.trim() || '';
/**
 * Zoom measures its share area and its video players by getBoundingClientRect, which counts the transform fit() sets on
 * its view: it took the scaled box for its own and drew the shared screen that much bigger (cut off by its own box) or
 * smaller, off its middle. Those are given the box they'd have without it instead (`unshift`: the view's transform now,
 * origin its top left corner).
 */
const unshift = { k: 1, tx: 0, ty: 0, root: null as HTMLElement | null };
const steadied = new WeakSet<Element>();
const steady = (el: HTMLElement) => {
  if (steadied.has(el)) return;
  steadied.add(el);
  el.getBoundingClientRect = function (this: HTMLElement) {
    const r = Element.prototype.getBoundingClientRect.call(this), { k, tx, ty, root } = unshift;
    if (!root || (k === 1 && !tx && !ty) || !root.contains(this)) return r;
    const o = Element.prototype.getBoundingClientRect.call(root); // (its corner as drawn: where it's laid out, moved by tx, ty)
    return new DOMRect(o.left - tx + (r.left - o.left) / k, o.top - ty + (r.top - o.top) / k, r.width / k, r.height / k);
  };
};
/** An element's box as drawn (past steady()'s own size). */
const drawn = (el: Element) => Element.prototype.getBoundingClientRect.call(el);
const ZOOM_NO_AUDIO = ['Unable to Join Audio', '无法加入音频', '無法加入音頻', 'オーディオに参加できません', '오디오에 가입 할 수 없습니다', 'Không thể tham gia âm thanh'];
export class MeetingPanel {
  private el: HTMLElement;
  private title: HTMLElement;
  private clock: HTMLElement;
  private stage: HTMLElement;
  private youTile: HTMLElement;
  private youMic: HTMLElement;
  private youCam: HTMLElement;
  private note: HTMLElement;
  private micBtn: HTMLButtonElement;
  private camBtn: HTMLButtonElement;
  private minBtn: HTMLButtonElement;
  private bigBtn: HTMLButtonElement;
  /** Zoom's audio button's names before its sound's joined (in the game's language too, once Zoom's asked): it blinks till pressed. */
  private audioNames = new Set([...ZOOM_AUDIO, 'Join Audio']);
  /** Big (to see a shared screen), and whether it went big by itself (a share starting: back when it ends). */
  private big = false;
  /** A phone or tablet, a screen shared: Zoom's whole view shown (its bars, to change its view or reach its menus), not the shared screen alone. */
  private wholeZoom = false;
  private autoBig = false;
  private leaveBtn: HTMLButtonElement;
  private mic = false;
  private cam = false;
  private min = false;
  private t0 = 0;
  private timer = 0;
  private endTimer = 0;
  private me = { name: '', color: '#7a4a2a' };
  /** Zoom's view (in the stage), a line over it (joining, or what went wrong), the link to the Zoom app. */
  private zoomRoot: HTMLElement;
  private zoomNote: HTMLElement;
  private zoomApp: HTMLAnchorElement;
  /** Not in Zoom's meeting yet: waiting for its host, or it couldn't join (what Zoom said, and Try again). */
  private zoomWait: HTMLElement;
  private zoomWaitText: HTMLElement;
  private zoomRetry: HTMLButtonElement;
  private waitTimer = 0;
  /** Zoom's client while joining or in its meeting; in it (joined); which join this is (a later one, or leaving, makes an
   * earlier's answers moot). */
  private zoom: any = null;
  private inZoom = false;
  private zoomRun = 0;
  private trimQueued = false;
  /** What Zoom added since the last look (only those are looked over: its video tiles change all the time). */
  private trimRoots = new Set<Element>();
  /** What Zoom said when it couldn't join, kept to be said again in a newly picked language. */
  private failErr = '';
  /** The run (zoomRun) whose listening without a microphone was tried: once a meeting. */
  private listenRun = -1;
  /** Zoom's client, made and started once a page and used for every join after: each one made anew took graphics
   * memory the browser didn't give back at once, and three Joins in a row took the temple's own (the page reloaded).
   * Stale: it couldn't join for some other reason than the host not in yet; a new one next time. */
  private zoomReady: Promise<any> | null = null;
  private zoomStale = false;
  /** Someone's screen shared in the meeting (Zoom says so). */
  private sharing = false;
  /** Its own Leave, in the title bar (Zoom's, in its view, asks to be sure in a menu of its own that could be hidden). */
  private exitBtn: HTMLButtonElement;
  /** Whether Zoom says it's in its meeting, looked at every 2 s (left by Zoom's own Leave, or ended: out of the panel). */
  private inTimer = 0;
  private sizeTimer = 0;
  private fitTimer = 0;
  /** You pressed Leave (or Zoom's meeting closed). */
  onLeave: (() => void) | null = null;
  /** Try again (it couldn't join): out and in again, with a fresh pass. */
  onRetry: (() => void) | null = null;

  constructor() {
    const btn = (cls: string, onclick: () => void) => h('button', { class: `meet-btn ${cls}`, type: 'button', onclick });
    this.title = h('span', { class: 'meet-title' });
    this.clock = h('span', { class: 'meet-clock' });
    this.minBtn = btn('meet-min', () => this.fold(!this.min));
    this.exitBtn = btn('meet-min meet-exit', () => this.onLeave?.());
    this.bigBtn = btn('meet-min meet-big', () => {
      if (this.sharing && document.body.classList.contains('touch')) (this.wholeZoom = !this.wholeZoom), this.fit(), this.render(); // (a phone: no big view; the shared screen alone, or Zoom's whole view)
      else this.setBig(!this.big);
    });
    // (no button for big and small, asked: it only ever did anything with a screen shared, and then the panel goes big by
    // itself and back when the sharing ends; the fold (the chevron) and Leave are the title bar's buttons)
    const head = h('div', { class: 'meet-head' }, h('span', { class: 'meet-live', 'aria-hidden': 'true' }), this.title, this.clock, this.minBtn, this.exitBtn);
    // the stage: the host's tile, large; under it a row of the room's people (you first)
    this.note = h('div', { class: 'meet-note' });
    const host = h('div', { class: 'meet-main' }, h('div', { class: 'meet-avatar meet-speaking' }, '師'), h('div', { class: 'meet-tag', 'data-k': 'host' }), this.note);
    this.youMic = h('span', { class: 'meet-tile-mic' });
    this.youCam = h('div', { class: 'meet-cam' });
    this.youTile = h('div', { class: 'meet-tile meet-you' }, this.youCam, h('div', { class: 'meet-avatar small' }), h('div', { class: 'meet-tag' }), this.youMic);
    const guest = (n: number, c: string) => h('div', { class: 'meet-tile' }, h('div', { class: 'meet-avatar small', style: `background:${c}` }, String.fromCharCode(64 + n)), h('div', { class: 'meet-tag', 'data-k': `guest${n}` }), h('span', { class: 'meet-tile-mic' }, icon('micOff') as unknown as Node));
    this.zoomRoot = h('div', { class: 'meet-zoom' });
    this.zoomNote = h('div', { class: 'meet-zoom-note' });
    this.zoomApp = h('a', { class: 'meet-zoom-app hidden', target: '_blank', rel: 'noopener' }) as HTMLAnchorElement;
    this.zoomWaitText = h('p', { class: 'meet-zoom-wait-text' });
    this.zoomRetry = h('button', { class: 'primary-btn meet-zoom-retry', type: 'button', onclick: () => this.onRetry?.() });
    this.zoomWait = h('div', { class: 'meet-zoom-wait', role: 'status', 'aria-live': 'polite' }, h('span', { class: 'meet-zoom-wait-dot', 'aria-hidden': 'true' }), this.zoomWaitText, this.zoomRetry);
    this.stage = h('div', { class: 'meet-stage' }, host, h('div', { class: 'meet-strip' }, this.youTile, guest(1, '#4f7a8c'), guest(2, '#8c6a4f')), this.zoomRoot, this.zoomNote, this.zoomWait, this.zoomApp);
    this.micBtn = btn('meet-mic', () => this.setMic(!this.mic));
    this.camBtn = btn('meet-cam-btn', () => this.setCam(!this.cam));
    this.leaveBtn = btn('meet-leave', () => this.onLeave?.());
    const bar = h('div', { class: 'meet-bar' }, this.micBtn, this.camBtn, this.leaveBtn);
    this.el = h('section', { class: 'meet hidden', role: 'dialog', 'aria-label': 'meeting' }, head, this.stage, bar);
    (document.getElementById('ui') ?? document.body).append(this.el);
    this.drag(head);
    this.stage.addEventListener('scroll', () => this.moreBelow(), { passive: true });
    onLocaleChange(() => this.render());
    addEventListener('resize', () => {
      if (this.big) this.setBig(true, this.autoBig);
      else this.layout(), this.fitZoom();
    });
    // Zoom's slider (a screen shared, big): dragged left past where the shared screen would shrink, it goes no further.
    // Zoom widens its strip by how far the pointer's gone; past the most, it's told the pointer stopped there.
    addEventListener('mousedown', (e) => { this.dragFrom = this.slider?.contains(e.target as Node) && this.sideEl ? { x: e.clientX, w: this.sideEl.offsetWidth } : null; }, true);
    addEventListener('mouseup', () => (this.dragFrom = null), true);
    addEventListener('mousemove', (e) => {
      const d = this.dragFrom;
      if (!d || (e as MouseEvent & { stopped?: boolean }).stopped || d.w + (d.x - e.clientX) <= this.sideMax) return;
      e.stopImmediatePropagation();
      const at = new MouseEvent('mousemove', { clientX: d.x - (this.sideMax - d.w), clientY: e.clientY, bubbles: true, cancelable: true });
      (at as MouseEvent & { stopped?: boolean }).stopped = true;
      document.dispatchEvent(at);
    }, true);
    // Zoom draws its buttons, menus and boxes when it likes (its menus and boxes on the page itself): looked over as it does
    new MutationObserver((recs) => {
      if (!this.inZoom) return;
      const ui = document.getElementById('ui');
      for (const r of recs) {
        const at = r.target as Element;
        if (ui?.contains(at) && !this.zoomRoot.contains(at)) continue; // (the game's own: never Zoom's)
        for (const n of r.addedNodes) this.trimRoots.add(n.nodeType === 1 ? (n as Element) : at);
      }
      if (this.trimQueued || !this.trimRoots.size) return;
      this.trimQueued = true;
      requestAnimationFrame(() => { // (before the next paint: a menu opened shows without them)
        this.trimQueued = false;
        const roots = [...this.trimRoots];
        this.trimRoots.clear();
        this.trimZoom(roots);
      });
    }).observe(document.body, { childList: true, subtree: true });
  }

  /**
   * The meeting heard without a microphone (the browser refused it): Zoom's own speaker-only audio, where its version
   * lets it be asked for (its media stream's startAudio, as its own buttons ask). Once a meeting; false if it can't.
   */
  private async listenOnly(client: any, run: number) {
    if (this.listenRun === run) return false;
    this.listenRun = run;
    let stream: any;
    try { stream = client?.getMediaStream?.(); } catch { /* (not this version) */ }
    if (typeof stream?.startAudio !== 'function') return false;
    try { await stream.startAudio({ speakerOnly: true }); return true; } catch { return false; }
  }

  /**
   * What of Zoom's is taken out (ZOOM_HIDE: its buttons, its arrows beside them, its menus' items), and its box saying
   * it couldn't join the audio told what to do about it (the browser's say-so for the microphone, in its settings), the
   * meeting heard meanwhile without one where Zoom lets it be (listenOnly). `roots`: what Zoom just added; none, the
   * whole page (once, as the meeting opens).
   */
  private trimZoom(roots?: Element[]) {
    const ui = document.getElementById('ui');
    const pops = new Set<HTMLElement>(roots ? [] : [...document.querySelectorAll<HTMLElement>(ZOOM_POPS), ...this.zoomRoot.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]')]);
    for (const root of roots ?? [document.body]) {
      if (!root.isConnected) continue;
      const items = [...(root.matches(ZOOM_ITEMS) ? [root] : []), ...root.querySelectorAll(ZOOM_ITEMS)] as HTMLElement[];
      for (const it of items) {
        if (it.hasAttribute('data-gone') || (ui?.contains(it) && !this.zoomRoot.contains(it))) continue; // (never the game's own)
        if (!ZOOM_HIDE.has(zoomName(it)) && !ZOOM_HIDE.has(it.textContent?.trim() ?? '')) continue;
        it.setAttribute('data-gone', '');
        if (it.tagName === 'BUTTON' && this.zoomRoot.contains(it)) this.dropWrap(it);
      }
      if (!roots) continue;
      // (the pop-up it was added in, if it's in one: its audio box filled in a moment after it opens)
      let top: Element | null = root;
      while (top && top.parentElement !== document.body) top = top.parentElement;
      const pop = root.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]') ?? (top?.matches(ZOOM_POPS) ? (top as HTMLElement) : null);
      if (pop) pops.add(pop);
    }
    for (const pop of pops) {
      const text = pop.textContent ?? '';
      if (!pop.querySelector('.meet-audio-hint') && ZOOM_NO_AUDIO.some((s) => text.includes(s))) {
        (pop.querySelector('[class*="MuiDialogContent"]') ?? pop.querySelector('[role="dialog"]') ?? pop).append(h('p', { class: 'meet-audio-hint' }, t('meet.audioBlocked')));
        void this.listenOnly(this.zoom, this.zoomRun);
      }
    }
    if (pops.size) this.fitPops(); // (before it's painted: its people and its chat no wider than the screen)
  }

  /**
   * The box a button taken out stood in: its arrow beside it (no name of its own, the two alone there) goes too, and
   * the box itself once nothing in it is left. Never a box with another button still in it (Leave, say).
   */
  private dropWrap(b: HTMLElement) {
    const p = b.parentElement;
    if (!p || p === this.zoomRoot) return;
    const left = [...p.querySelectorAll<HTMLElement>('button:not([data-gone])')];
    if (left.length === 1 && p.querySelectorAll('button').length === 2 && !zoomName(left[0])) left[0].setAttribute('data-gone', '');
    if (!p.querySelector('button:not([data-gone])')) p.setAttribute('data-gone', '');
  }

  get active() {
    return !this.el.classList.contains('hidden');
  }

  /** Come into the meeting (as `me`), its title `title`: Zoom's, when `join` brings it, else the mock. */
  open(title: string, me: { name: string; color: string }, join?: RoomJoin) {
    clearTimeout(this.endTimer);
    this.stopZoom();
    this.me = me;
    this.mic = this.cam = this.min = this.big = this.autoBig = false;
    this.el.classList.remove('hidden', 'ended', 'folded', 'big', 'zoom-wait', 'zoom-failed');
    this.place(null);
    const z = join && 'zoom' in join ? join.zoom : null;
    this.el.classList.toggle('zoom', !!z);
    this.el.dataset.title = title;
    this.t0 = z ? 0 : performance.now(); // (Zoom's: the clock starts once it's in)
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(), 1000);
    this.render();
    this.layout();
    zoomCrumb(null);
    if (z) zoomCrumb({ state: 'joining', title: title.slice(0, 80) }), void this.startZoom(z); // (the page going meanwhile: reported, config/zoomCrumb.ts)
  }

  /** Zoom's client, started (the first time: its files from Zoom's site, and its view in the stage, in the game's language). */
  private zoomClient(): Promise<any> {
    if (this.zoomStale && this.zoomReady) { // (it couldn't join, not for want of the host: a new one)
      this.zoomReady = null;
      try { (window as any).ZoomMtgEmbedded?.destroyClient(); } catch { /* (gone already) */ }
    }
    this.zoomStale = false;
    return (this.zoomReady ??= (async () => {
      const Z = await loadZoom();
      const client = Z.createClient();
      const w = Math.max(280, Math.round(this.zoomRoot.clientWidth || 520));
      await client.init({
        zoomAppRoot: this.zoomRoot, language: ZOOM_LANG[getLocale()] ?? 'en-US', patchJsMedia: true, leaveOnPageUnload: true,
        // (its own box saying it couldn't join off: the stage says so, and what to do)
        customize: { isShowJoiningErrorDialog: false, video: { isResizable: false, popper: { disableDraggable: true }, viewSizes: { default: { width: w, height: Math.round((w * 9) / 16) } } } },
      });
      client.on('connection-change', (p: { state?: string; reason?: string; errorCode?: number }) => this.zoomState(p));
      // someone (the host) sharing their screen: big, to see it; back when it ends (Zoom has said it both ways over its versions)
      for (const ev of ['active-share-change', 'peer-share-state-change'])
        try { client.on(ev, (p: { state?: string; action?: string }) => this.zoomShare(p)); } catch { /* (an event this version hasn't got) */ }
      return client;
    })().catch((e) => { this.zoomReady = null; throw e; }));
  }

  /** Into Zoom's meeting: its view in the stage; when it closes (left by its own button, or ended), out of the panel. */
  private async startZoom(z: ZoomInfo) {
    const run = ++this.zoomRun;
    clearTimeout(this.waitTimer);
    this.inZoom = false;
    const waiting = this.el.classList.contains('zoom-wait'); // (trying again behind the waiting line: it stays up till it's in)
    if (!waiting) this.zoomNote.textContent = t('meet.joining');
    this.zoomApp.classList.toggle('hidden', !z.joinUrl);
    if (z.joinUrl) this.zoomApp.href = z.joinUrl;
    let client: any = null;
    try {
      client = await this.zoomClient();
      if (run !== this.zoomRun) return;
      this.zoom = client;
      this.zoomNote.textContent = ''; // (Zoom says it's joining, in its own box)
      if (!this.big) this.zoomSize(this.zoomRoot.clientWidth || 560);
      this.pinPops(); // (its pop-ups while it joins, over the stage too)
      await client.join({ signature: z.signature, meetingNumber: z.meetingNumber, password: z.password, userName: this.me.name.trim() || '?' });
      if (run !== this.zoomRun) { try { void Promise.resolve(client.leaveMeeting()).catch(() => {}); } catch { /* (gone) */ } return; } // (left while it was joining)
      this.inZoom = true;
      this.trimZoom(); // (what it drew while joining: from here on only what it adds is looked over)
      this.crumb({ state: 'in the meeting', err: '' });
      this.el.classList.remove('zoom-wait', 'zoom-failed');
      this.el.classList.add('zoom-in');
      this.watchIn(client, run);
      if (!this.min) this.setBig(true, true); // (in the meeting: the whole window, its camera view too, on every device; asked. Folded, it's its title bar)
      else this.fitZoom();
      this.t0 = performance.now();
      this.tick();
      this.fit(); // (a screen already being shared as it came in)
      void this.autoAudio(client, run);
    } catch (e) {
      if (run === this.zoomRun) this.notIn(e, z);
    }
  }

  /**
   * In the meeting: its sound joined too, as if Zoom's own audio button were pressed (Zoom has no setting for it: its
   * view comes in without sound till that's pressed), the microphone then muted (Zoom's button unmutes it; a hall of open
   * microphones echoes). The browser asks once whether the temple may use the microphone. Nothing pressed if the sound's
   * joined already, or the button's not there.
   */
  private async autoAudio(client: any, run: number) {
    const join = this.audioNames, mute = new Set(ZOOM_MUTE);
    try {
      const tr = await client.getLanguageTranslation?.(ZOOM_LANG[getLocale()] ?? 'en-US');
      if (typeof tr?.wc_audio === 'string') join.add(tr.wc_audio);
      if (typeof tr?.toolbar_join_audio === 'string') join.add(tr.toolbar_join_audio);
      if (typeof tr?.toolbar_mute === 'string') mute.add(tr.toolbar_mute);
    } catch { /* (its words aside: the list) */ }
    const button = (names: Set<string>) => [...this.zoomRoot.querySelectorAll<HTMLButtonElement>('button')].find((b) => names.has(b.title || b.getAttribute('aria-label') || ''));
    // the microphone refused this site already: its button would only end in Zoom's "Unable to Join Audio"; the
    // meeting heard without one instead, where Zoom lets it be (listenOnly)
    let denied = false;
    try { denied = (await navigator.permissions?.query({ name: 'microphone' as PermissionName }))?.state === 'denied'; } catch { /* (a browser that can't be asked: Zoom's button as before) */ }
    let pressed = false;
    for (let i = 0; i < 60 && run === this.zoomRun && this.inZoom; i++) { // (15 s: Zoom draws its buttons in its own time)
      if (!pressed) {
        const b = button(join);
        if (b && !b.disabled && denied && (await this.listenOnly(client, run))) return;
        if (b && !b.disabled) (pressed = true), b.click();
      } else if (button(mute)) { // its sound joined, the microphone on
        try { await client.mute(true); } catch { /* (its button's there for it) */ }
        return;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  /** Not in Zoom's meeting: its host not in yet (said so, and tried again every WAIT_S s: in the moment it starts), or
   * something else (what Zoom said, Try again, a fresh pass). Leave is there either way. */
  private notIn(e: any, z: ZoomInfo | null) {
    const run = this.zoomRun, wait = !!z && notStarted(e);
    this.inZoom = false;
    this.el.classList.remove('zoom-in');
    clearInterval(this.inTimer);
    if (!wait) this.zoomStale = true;
    this.crumb(wait ? { state: 'waiting for the host' } : { state: z ? "couldn't join" : 'its line dropped', err: zoomErr(e) });
    if (this.big) this.setBig(false); // (the waiting line: the small panel)
    else this.fit();
    this.zoomNote.textContent = '';
    this.failErr = zoomErr(e);
    this.zoomWaitText.textContent = wait ? t('meet.waitHost') : t('meet.failed', { e: this.failErr || t('meet.dropped') });
    this.el.classList.add('zoom-wait');
    this.el.classList.toggle('zoom-failed', !wait);
    this.t0 = 0;
    this.tick();
    if (wait) this.waitTimer = window.setTimeout(() => { if (run === this.zoomRun) void this.startZoom(z!); }, WAIT_S * 1000);
  }

  /** Zoom's line to its meeting: closed (left by its own button, or the host ended it), out of the panel; dropped,
   * said so, with Try again. (While joining, its join's answer says what's up: see startZoom.) */
  private zoomState(p: { state?: string; reason?: string; errorCode?: number }) {
    if (!this.zoom || !this.inZoom) return;
    if (p?.state === 'Closed') (this.inZoom = false), this.onLeave?.();
    else if (p?.state === 'Fail') this.notIn(p, null);
  }

  /** A screen shared, or no longer: big to see it (unfolded, if it was folded), and back when it ends if it went by itself. */
  private zoomShare(p: { state?: string; action?: string }) {
    if (!this.zoom) return;
    const on = p?.state === 'Active' || p?.action === 'Start', off = p?.state === 'Inactive' || p?.action === 'Stop';
    if (!on && !off) return;
    this.sharing = on;
    if (on) (this.viewSet = false), (this.shareAspect = 0);
    else if (off && this.viewSet) { // (its usual view back, as it began: gallery)
      this.viewSet = false;
      try { void Promise.resolve(this.zoom?.setViewType?.('gallery')).catch(() => {}); } catch { /* (not now) */ }
    }
    this.wholeZoom = false; // (each new share: the shared screen first)
    this.el.classList.toggle('sharing', on);
    this.crumb({ share: on });
    if (on && this.min) this.fold(false);
    if (on && !this.big) this.setBig(true, true); // (the whole screen, on a phone or tablet too, upright or on its side: asked)
    else if (this.big) this.setBig(true, this.autoBig);
    else this.fit(), this.fitZoom();
    this.render(); // (a phone: its button now switches the shared screen and Zoom's whole view)
  }

  /** How Zoom's meeting is going, for the report if the page goes meanwhile (only Zoom's, while it's up). */
  private crumb(p: Parameters<typeof zoomCrumb>[0]) {
    if (this.active && this.el.classList.contains('zoom')) zoomCrumb(p);
  }

  /** Out of Zoom's meeting (if in it). Its client's kept for the next join. */
  private stopZoom() {
    this.zoomRun++;
    clearTimeout(this.waitTimer);
    clearInterval(this.inTimer);
    clearTimeout(this.sizeTimer);
    this.el.classList.remove('zoom-wait', 'zoom-failed', 'zoom-in');
    const c = this.zoom, was = this.inZoom;
    this.zoom = null;
    this.inZoom = false;
    this.sharing = this.wholeZoom = false;
    this.el.classList.remove('sharing');
    this.fit();
    this.zoomNote.textContent = '';
    if (c && was) try { void Promise.resolve(c.leaveMeeting()).catch(() => {}); } catch { /* (gone already) */ }
  }

  /** Out of it (left, stood up). */
  close() {
    this.stopZoom();
    if (this.big) this.setBig(false);
    zoomCrumb(null); // (left as usual: nothing to report)
    clearInterval(this.timer);
    clearTimeout(this.endTimer);
    this.el.classList.add('hidden');
    this.el.classList.remove('ended');
    this.layout();
  }

  /** The host ended it: said so on its stage, then closed. */
  ended(then: () => void) {
    if (!this.active) return then();
    const zoom = this.el.classList.contains('zoom');
    this.stopZoom();
    this.el.classList.add('ended');
    this.fold(false);
    this.note.textContent = t('meet.ended');
    if (zoom) this.zoomNote.textContent = t('meet.ended');
    clearInterval(this.timer);
    this.endTimer = window.setTimeout(() => (this.close(), then()), 2600);
  }

  private setMic(v: boolean) {
    this.mic = v;
    this.render();
  }

  private setCam(v: boolean) {
    this.cam = v;
    this.render();
  }

  /**
   * Big, or back to the usual size and place. Big: as big as the screen lets Zoom's view be without scrolling, in the
   * screen's middle (Zoom draws its speaker view 0.7 as tall as wide, its bars under it); a screen being shared, the whole
   * screen, the shared screen scaled to fill it (fit).
   */
  private setBig(v: boolean, auto = false) {
    this.big = v;
    this.autoBig = v && auto;
    this.el.classList.toggle('big', v);
    this.crumb({ big: v });
    if (v) {
      const zoom = this.el.classList.contains('zoom'), top = 10, room = innerHeight - top - 10 - 46 - 112; // (the mock: less its title bar, strip and bar)
      const w = Math.round(Math.max(280, zoom ? innerWidth - 20 : Math.min(innerWidth - 20, 1400, (room * 16) / 9)));
      this.place({ left: '0', right: '0', top: `${top}px`, margin: '0 auto', width: `${w}px` });
    } else this.place(null);
    this.fit();
    requestAnimationFrame(() => this.fitZoom()); // (Zoom's view: as big as fits without scrolling, in the room there now is)
    this.render();
    this.layout();
  }

  /** Where it stands (null: where the style sheet puts it; also undoes a drag). */
  private place(at: Partial<Record<'left' | 'right' | 'top' | 'margin' | 'width', string>> | null) {
    Object.assign(this.el.style, { left: '', right: '', top: '', margin: '', width: '', ...at });
  }

  /** Zoom's view this wide (its picture 16:9, or `h` tall), when its version can be told so after it's begun. */
  private zoomSize(w: number, h = (w * 9) / 16) {
    const c = this.zoom;
    if (!c || typeof c.updateVideoOptions !== 'function') return;
    try { void Promise.resolve(c.updateVideoOptions({ viewSizes: { default: { width: Math.round(w), height: Math.round(h) } } })).catch(() => {}); } catch { /* (not now) */ }
  }

  /** The room Zoom's view has: the panel's width (the screen's, big), and the height left under its title bar (on a phone,
   * leaving the seated buttons below it clear). */
  private room() {
    const touch = document.body.classList.contains('touch'), top = Math.max(0, this.el.getBoundingClientRect().top);
    if (this.big && this.inZoom) return { w: this.stage.clientWidth, h: this.stage.clientHeight - this.zoomApp.offsetHeight - 6 }; // (the whole window: what's under its title bar)
    if (this.big) return { w: innerWidth - 22, h: innerHeight - 20 - 46 - 2 - (touch && innerHeight > innerWidth ? 150 : 0) }; // (a phone upright: the seated buttons left clear below)
    if (touch) return { w: this.el.clientWidth, h: Math.max(180, innerHeight - top - 46 - 300) };
    return { w: Math.min(560, innerWidth - 32) - 2, h: Math.max(240, innerHeight - top - 46 - 16) };
  }

  /**
   * Zoom's view as big as fits without scrolling: told the room's width, measured as Zoom draws it (its own shape: here,
   * without the browser's shared memory, its gallery's taller than wide; its speaker view 0.7 as tall; its bars under
   * it), and told a narrower width till it fits the height too. On a computer the panel's made as wide as it.
   */
  private fitZoom(from?: number) {
    clearTimeout(this.sizeTimer);
    this.fitting = false;
    if (!this.zoom || !this.inZoom || this.min || this.el.classList.contains('share-fit')) return;
    const run = this.zoomRun, room = this.room(), touch = document.body.classList.contains('touch');
    // a phone held upright, big: the screen's taller than 16:9 by far, so the view's told to be taller too, down to the
    // seated buttons (its bars, measured at 16:9, kept under it); Zoom lays its picture in the middle of it
    const tall = touch && this.big && innerHeight > innerWidth;
    this.fitting = true;
    let w = Math.max(280, Math.floor(from ?? room.w)), tries = 0, vh = (w * 9) / 16, grown = false;
    const step = () => {
      // (the whole window: Zoom's box as wide as its view is told to be, in the stage's middle by the style sheet: the
      // same box the small panel makes round it, which Zoom lays its view out in)
      this.zoomRoot.style.width = this.big ? `${w}px` : '';
      this.zoomSize(w, vh);
      this.sizeTimer = window.setTimeout(() => {
        if (run !== this.zoomRun || !this.inZoom || this.min || this.el.classList.contains('share-fit')) return void (this.fitting = false); // (a screen shared meanwhile: its own fit's turn)
        this.zoomRoot.style.height = ''; // (its view's own height, not the stage's as last set: sizeStage)
        const h = this.zoomRoot.scrollHeight;
        if (h > room.h + 2 && grown && vh - (h - room.h) > (w * 9) / 16 && tries++ < 6) return (vh -= h - room.h), step(); // (grown a little too far: less height, not less width)
        if (h > room.h + 2 && w > 280 && tries++ < 6) { w = Math.max(280, Math.floor((w * room.h) / h) - 2), (vh = (w * 9) / 16); return step(); }
        if (tall && !grown) {
          grown = true;
          const more = Math.min(room.h - (h - vh), w * 1.6); // (what's left for the picture, its bars and strip as drawn now)
          if (more > vh + 24) return (vh = more), step();
        }
        if (!touch && !this.big) this.el.style.width = `${w + 2}px`;
        (this.fitting = false), (this.fitW = w), (this.fitH = h);
        this.zoomRoot.style.marginTop = this.big ? `${Math.max(0, Math.floor((room.h - h) / 2))}px` : ''; // (the whole window: in its middle, what's left over above and below it alike)
        this.sizeStage();
        this.pinPops();
        this.layout();
      }, 600);
    };
    step();
  }

  /** Every 2 s, whether Zoom says it's still in its meeting: not (its own Leave pressed, or the host ended it, and no word
   * of it came), out of the panel. */
  private watchIn(client: any, run: number) {
    clearInterval(this.inTimer);
    let seen = false;
    this.inTimer = window.setInterval(() => {
      if (run !== this.zoomRun || !this.inZoom) return clearInterval(this.inTimer);
      let inIt: boolean | undefined;
      try { inIt = client.getCurrentMeetingInfo?.()?.isInMeeting; } catch { /* (not now) */ }
      if (inIt) seen = true;
      else if (inIt === false && seen) (this.inZoom = false), clearInterval(this.inTimer), this.onLeave?.();
      // a screen shared before you came in (or its word missed): Zoom's share player shown says so, as its word would
      const vp = this.zoomRoot.querySelector<HTMLElement>('video-player[aria-label="Screen share"]'), live = !!vp && vp.getClientRects().length > 0;
      if (this.inZoom && !this.min && this.stage.clientWidth > 0 && live !== this.sharing) this.zoomShare({ state: live ? 'Active' : 'Inactive' }); // (folded, nothing of Zoom's is shown: no word either way)
    }, 2000);
  }

  /**
   * A screen shared: Zoom's row (its shared screen, its slider, the speaker's strip) laid out at the stage's own size, one
   * window: on a computer, big, the shared screen left and the speaker right, the slider between them Zoom's own; where
   * there's no room beside it, the speaker under it; no room there either, a small picture of the speaker over its top
   * right corner. Zoom's buttons kept under it, its header cut away. Looked at again as Zoom lays it out, and when people come and go.
   */
  private fit() {
    clearInterval(this.fitTimer);
    // (the small panel on a computer too: Zoom's view while a screen's shared is its own width, not the one it's told, and
    // ran past the panel and off the page, the speaker's strip cut away)
    const touch = document.body.classList.contains('touch'), on = this.sharing && this.inZoom && !this.min, whole = on && touch && this.wholeZoom;
    this.el.classList.toggle('share-fit', on);
    const root = this.zoomRoot;
    if (!on) { this.fitRun++; if (!this.big) root.style.width = root.style.marginTop = ''; this.moveRoot(''), (root.style.alignItems = root.style.justifyContent = root.style.clipPath = ''), this.setPins(new Map()); this.stage.style.height = ''; this.sizeStage(); return; }
    root.style.height = root.style.width = root.style.marginTop = ''; // (its own size, for the measuring below: not the stage's, as sizeStage set it, nor the camera view's width, as fitZoom set it)
    const run = ++this.fitRun;
    const step = () => {
      if (run !== this.fitRun || this.min || this.stage.clientWidth < 60) return; // (a later fit's turn, or folded: nothing to fit to)
      const { vp, area } = this.shareArea(); // (steadied before any scale of this step: Zoom never measures through it)
      if (whole) { // Zoom's whole view (its header with the view switch, its toolbar) shrunk to the panel's width and the room under it
        this.setPins(new Map());
        this.moveRoot(''), (root.style.clipPath = '');
        root.style.alignItems = root.style.justifyContent = 'flex-start'; // (measured from its corner: what sticks out past its boxes counted, none of it off to the left)
        const rr = root.getBoundingClientRect(), sr = this.stage.getBoundingClientRect();
        const W = this.stage.clientWidth, sw = Math.max(1, root.scrollWidth), sh = Math.max(1, root.scrollHeight), k = Math.min(1, W / sw, this.room().h / sh);
        this.stage.style.height = `${Math.round(sh * k)}px`;
        this.moveRoot(`translate(${(W - k * sw) / 2 - (rr.left - sr.left)}px, ${-(rr.top - sr.top)}px) scale(${k})`, k, (W - k * sw) / 2 - (rr.left - sr.left), -(rr.top - sr.top));
        return;
      }
      this.stage.style.height = this.big ? '' : `${Math.round((this.stage.clientWidth * 9) / 16)}px`; // (the phone's panel: the shared screen's shape)
      this.moveRoot(''), (root.style.alignItems = root.style.justifyContent = ''); // (measured as Zoom draws it: no paint between this and the new one)
      root.style.clipPath = '';
      let sr = drawn(this.stage), rr = drawn(root);
      const W = this.stage.clientWidth;
      let H = this.stage.clientHeight, l: number, r: number, t: number, b: number;
      if (vp && area && area.parentElement) {
        // Zoom's own row (its share area, the strip's drag handle, the speaker's strip) laid out at the stage's size, so it
        // draws the shared screen the size it's seen: sharp, and no scale on it for Zoom to misread (scaled, its player
        // drew the screen bigger than its box, cut off). Its bar of buttons (audio, video, people, chat) kept under it; the
        // rest of Zoom's (its header) cut away.
        const row = area.parentElement, kids = [...row.children] as HTMLElement[];
        // (each remembered: hidden below, it measures nothing, wasn't found at the next look, lost its hiding and showed
        // again, to be hidden at the look after: on and off every 0.8 s)
        const known = (c: HTMLElement | null) => (c && c.parentElement === row && c !== area ? c : null);
        const handle = kids.find((c) => c !== area && c !== this.stripEl && c.offsetWidth > 0 && c.offsetWidth < 40) ?? known(this.handleEl);
        const side = kids.find((c) => c !== area && c !== handle && c.offsetWidth >= 40) ?? known(this.stripEl);
        (this.handleEl = handle), (this.stripEl = side);
        const bar = this.zoomBar(row), barH = bar?.offsetHeight ?? 0;
        // (the shared screen's shape, kept till it really changes: read anew at every look, off the box Zoom fits to a
        // whole pixel, it came out a hair different each time, the room it was given a pixel taller, then a pixel
        // shorter, and Zoom drew the shared screen again at each: it twitched, every 0.8 s)
        const seen = vp.offsetWidth > 0 && vp.offsetHeight > 0 ? vp.offsetWidth / vp.offsetHeight : 0;
        if (seen && (!this.shareAspect || Math.abs(seen / this.shareAspect - 1) > 0.02)) this.shareAspect = seen;
        const aspect = this.shareAspect || 16 / 9;
        const tileGap = 12;
        if (!this.big) { // (the small panel: the shared screen at its own shape, its bar under it, and the speaker's picture between them where the screen has the room below the panel)
          const base = Math.round(Math.min(W * 0.8, Math.max(W * 0.5, W / aspect))), extra = this.tileH + 2 * tileGap, grow = !!side && this.room().h - barH - base >= extra;
          this.stage.style.height = `${base + barH + (grow ? extra : 0)}px`;
          (H = this.stage.clientHeight), (sr = drawn(this.stage)), (rr = drawn(root));
        }
        const rowH = Math.max(120, Math.round(H - barH));
        // One window, laid out from its size as it is now (the browser's window dragged smaller or bigger: looked at again
        // each time), the speaker's picture where there's empty room (asked). Beside the shared screen: a computer, big,
        // the speaker's strip on the right, its width Zoom's own (its slider's: read, never set), the shared screen on
        // the left in all that's left of the row, Zoom fitting it in whole. Else under it, where the shared screen leaves
        // that much of the row below it (a narrow window, a phone upright). Else, no room either way, a small picture
        // over the shared screen's top right corner.
        const handleW = handle ? handle.offsetWidth + 4 : 0, sideW = side?.offsetWidth ?? 0;
        const SIDE_MIN = 250, SHARE_MIN = 600; // (250: the narrowest Zoom's slider makes its strip)
        const zoomW = Math.max(SIDE_MIN, Math.round((/px$/.test(side?.style.width ?? '') && parseFloat(side!.style.width)) || sideW));
        // (beside it: room for the shared screen 600 wide there, or at the row's full height, as on a phone on its side, its
        // screen wider than the shared one: the speaker where there was nothing, the shared screen no smaller for it)
        // (a phone on its side: no strip and no slider, asked: the shared screen in the middle, the speaker in the top right corner)
        const phoneSide = touch && innerWidth > innerHeight && innerHeight <= 540;
        const strip = !!side && !phoneSide && this.big && W - handleW - zoomW >= Math.min(SHARE_MIN, rowH * aspect) && rowH >= 200;
        const shareH = Math.round(Math.min(rowH, W / aspect));
        const under = !!side && !strip && rowH - shareH >= this.tileH + tileGap + 4;
        const over = !!side && !strip && !under;
        // (laid over: where the shared screen leaves room beside it, as on a phone on its side, the speaker's picture in the
        // row's own top right corner, as wide as that room, off the shared screen; no room, over the shared screen's corner)
        const spare = Math.floor((W - Math.min(W, rowH * aspect)) / 2), corner = over && spare >= 110;
        const underTop = under ? Math.max(0, Math.round((rowH - shareH - tileGap - this.tileH) / 2)) : 0; // (the two in the row's middle together)
        // (the slider dragged left: the strip no wider than leaves the shared screen the row's full height, asked; never
        // held narrower than Zoom has it now, which cut its picture)
        const sideMax = Math.max(zoomW, Math.floor(W - handleW - Math.min(W - handleW - SIDE_MIN, rowH * aspect)));
        const bg = '#111216', pins = new Map<HTMLElement, Record<string, string>>(); // (one colour behind it all)
        const rowPin = { 'max-width': 'none', height: `${rowH}px`, 'flex-shrink': '0', background: bg, 'flex-direction': 'row' };
        // (the strip's `position` held from the first: Zoom lays the speaker's picture out from the strip's own corner, and
        // with it let go for the measuring, the picture was measured from the row's corner instead: put 490 px too low,
        // under the window's foot)
        if (strip) {
          pins.set(row, { ...rowPin, width: `${W}px` });
          pins.set(area, { background: bg, flex: '1 1 0', 'min-width': '0' });
          if (side) pins.set(side, { background: bg, 'flex-shrink': '0', 'max-width': `${sideMax}px`, overflow: 'hidden', position: 'relative', top: '0px' });
        } else if (under) {
          pins.set(row, { ...rowPin, width: `${W}px`, 'flex-wrap': 'wrap', 'align-content': 'flex-start' });
          pins.set(area, { background: bg, flex: '0 0 auto', width: `${W}px`, height: `${shareH}px`, order: '0', 'margin-top': `${underTop}px` });
          if (side) pins.set(side, { background: bg, order: '1', 'flex-shrink': '0', position: 'relative', left: '0px', top: '0px' });
          if (handle) pins.set(handle, { display: 'none' });
        } else { // (the shared screen the whole row; the speaker's picture, if any, laid over its corner below)
          pins.set(row, { ...rowPin, width: `${W}px`, 'justify-content': 'flex-start' });
          pins.set(area, { background: bg, flex: '0 0 auto', width: `${W}px` });
          if (side) pins.set(side, { background: bg, position: 'absolute', left: '0px', top: '0px', margin: '0', 'z-index': '3' });
          if (handle) pins.set(handle, { display: 'none' });
        }
        for (const c of row.querySelectorAll<HTMLElement>('video-player-container')) if (!pins.has(c)) pins.set(c, { background: bg });
        this.slider = strip ? handle : null;
        this.sideEl = strip ? side : null;
        this.sideMax = sideMax;
        // One camera beside the shared screen (asked): Zoom's own single-speaker view where it has it (its several-videos
        // mode), else every tile but the speaker's (the one that isn't you) hidden
        if (!this.viewSet && typeof this.zoom?.setViewType === 'function') {
          this.viewSet = true;
          try { void Promise.resolve(this.zoom.setViewType('speaker')).catch(() => {}); } catch { /* (not now) */ }
        }
        const tiles = side ? ([...side.querySelectorAll('ul')].flatMap((u) => [...u.children]) as HTMLElement[]) : [];
        let keep: HTMLElement | null = tiles[0] ?? null;
        if (tiles.length > 1) {
          let me = '';
          try { me = String(this.zoom?.getCurrentUser?.()?.userName ?? this.me.name ?? '').trim(); } catch { /* (not now) */ }
          keep = tiles.find((t) => !me || !(t.textContent ?? '').includes(me)) ?? tiles[0];
          for (const t of tiles) if (t !== keep) pins.set(t, { display: 'none' });
        }
        if (over && side && !keep) pins.set(side, { display: 'none' }); // (nobody's picture to lay over it)
        if (over && keep) { // a small picture: its width a quarter of the shared screen's, never bigger than Zoom makes it
          const tw = Math.round(Math.min(this.tileW, corner ? Math.max(140, spare - 12) : Math.max(96, W * 0.26))), th = Math.round((tw * this.tileH) / this.tileW);
          if (tw < this.tileW - 4) {
            const kw = keep.offsetWidth, kh = keep.offsetHeight;
            pins.set(keep, { ...(pins.get(keep) ?? {}), width: `${tw}px`, height: `${th}px`, 'min-width': '0', 'min-height': '0' });
            // (what fills the picture's box, Zoom's own boxes down to its player: the box's size theirs too)
            for (const d of keep.querySelectorAll<HTMLElement>('*')) if (d.offsetWidth >= kw * 0.8 && d.offsetHeight >= kh * 0.8) pins.set(d, { ...(pins.get(d) ?? {}), width: '100%', height: '100%', 'max-width': '100%', 'max-height': '100%' });
          }
        } else if (keep && keep.offsetWidth > 40 && keep.offsetHeight > 40 && !this.pins.get(keep)?.width) (this.tileW = keep.offsetWidth), (this.tileH = keep.offsetHeight); // (its size as Zoom makes it)
        if (bar) pins.set(bar, { width: `${Math.round(W)}px`, 'max-width': 'none', background: bg });
        this.setPins(pins); // (the bar back where Zoom keeps it, no move on it: measured from there, below)
        rr = drawn(root); // (measured again: Zoom's view takes the row's new size, and the window's cut from where it is now)
        const box = drawn(row);
        if (bar) { // Zoom's buttons (audio, video, people, chat) just under the row, level with its left edge
          const bb = drawn(bar);
          pins.get(bar)!.transform = `translate(${Math.round(box.left - bb.left)}px, ${Math.round(box.bottom - bb.top)}px)`;
        }
        if (strip && side) { // the strip (its height Zoom's own, the speaker in its middle) in the row's middle; what's past the row cut
          const sb = drawn(side), dy = Math.round((box.top + box.bottom) / 2 - (sb.top + sb.bottom) / 2), cut = Math.max(0, Math.ceil((sb.height - box.height) / 2));
          Object.assign(pins.get(side)!, { top: `${dy}px`, 'clip-path': cut ? `inset(${cut}px 0px)` : 'none' }); // (by its place, not a transform: see moveRoot)
        }
        if ((under || over) && side && keep && pins.get(side)!.display !== 'none') {
          // The speaker's picture, its strip moved till the picture stands where it's wanted and the rest of the strip cut
          // away: under the shared screen's middle, a little below it; or over its top right corner, a little in.
          const sb = drawn(side), kb = drawn(keep), pb = drawn(vp);
          const [tx, ty] = under ? [box.left + (W - kb.width) / 2, box.top + underTop + shareH + tileGap] : corner ? [box.right - 6 - kb.width, box.top + 8] : [Math.min(pb.right, box.right) - 8 - kb.width, Math.max(pb.top, box.top) + 8];
          const cut = [kb.top - sb.top, sb.right - kb.right, sb.bottom - kb.bottom, kb.left - sb.left].map((v) => `${Math.max(0, Math.floor(v))}px`).join(' ');
          Object.assign(pins.get(side)!, { left: `${Math.round(tx - kb.left)}px`, top: `${Math.round(ty - kb.top)}px`, 'clip-path': `inset(${cut} round 6px)` }); // (by its place, not a transform: see moveRoot)
        }
        if (bar || side) this.setPins(pins);
        (l = box.left), (r = box.left + W), (t = box.top), (b = box.bottom + barH);
      } else {
        // (a Zoom without its named player: what's named so, else its largest picture, with pictures level with it where
        // both fit at its scale)
        this.setPins(new Map());
        const media = [...root.querySelectorAll<HTMLElement>('canvas, video, video-player')].filter((el) => el.offsetWidth * el.offsetHeight > 4000);
        const named = media.filter((el) => /share/i.test(`${el.id} ${el.className} ${el.parentElement?.id ?? ''} ${el.parentElement?.className ?? ''}`));
        const best = (named.length ? named : media).sort((a, c) => c.offsetWidth * c.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
        if (!best) return;
        const br = drawn(best);
        (l = br.left), (r = br.right), (t = br.top), (b = br.bottom);
        for (const el of media) {
          if (el === best) continue;
          const e = drawn(el), cy = (e.top + e.bottom) / 2;
          if (cy > br.top && cy < br.bottom) (l = Math.min(l, e.left)), (r = Math.max(r, e.right));
        }
        if ((r - l) * Math.min(W / br.width, H / br.height) > W) (l = br.left), (r = br.right);
      }
      const bw = r - l, bh = b - t, k0 = Math.min(W / bw, H / bh);
      if (!isFinite(k0) || bw < 20 || bh < 20) return;
      const k = Math.abs(k0 - 1) < 0.02 ? 1 : k0; // (laid out at the stage's size: moved into place only, never scaled)
      const ox = rr.left - sr.left, oy = rr.top - sr.top, x = l - rr.left, y = t - rr.top;
      // (a polygon, its corners where they are: Zoom's view floats out of its box, of no height while a screen's shared, so an inset() of it cut it all away, black)
      root.style.clipPath = `polygon(${x}px ${y}px, ${x + bw}px ${y}px, ${x + bw}px ${y + bh}px, ${x}px ${y + bh}px)`;
      const tx = (W - k * bw) / 2 - ox - k * x, ty = (H - k * bh) / 2 - oy - k * y;
      this.moveRoot(`translate(${tx}px, ${ty}px)${k === 1 ? '' : ` scale(${k})`}`, k, tx, ty);
    };
    requestAnimationFrame(step);
    this.fitTimer = window.setInterval(step, 800);
  }

  /**
   * Zoom's player of the shared screen ("Screen share", its own name for it) and the area it's fitted into (Zoom's share
   * area, the first box up from it that fills the rest of a row: the speaker's strip beside it), that area steadied.
   */
  private shareArea(): { vp: HTMLElement | null; area: HTMLElement | null } {
    const vp = this.zoomRoot.querySelector<HTMLElement>('video-player[aria-label="Screen share"]');
    let area: HTMLElement | null = vp;
    if (vp && this.areaEl?.isConnected && this.areaEl.contains(vp) && this.zoomRoot.contains(this.areaEl)) area = this.areaEl; // (pinned to a width, it's no longer one that grows)
    else while (area && area !== this.zoomRoot && !(area.parentElement && getComputedStyle(area).flexGrow === '1' && getComputedStyle(area.parentElement).display === 'flex')) area = area.parentElement;
    for (const el of this.zoomRoot.querySelectorAll<HTMLElement>('video-player, video-player-container')) steady(el);
    if (!vp || !area || area === this.zoomRoot) return { vp: null, area: (this.areaEl = null) };
    this.areaEl = area;
    steady(area);
    return { vp, area };
  }

  /** Zoom's view moved (and scaled) as `t` says, that told to steady() so Zoom's measuring isn't thrown by it. */
  private moveRoot(t: string, k = 1, tx = 0, ty = 0) {
    // Moved and not scaled: by its place in the page (left, top), never a transform. Zoom draws the shared screen on a
    // picture of its own, laid where its player measures; moved by a transform (undone for some of Zoom's measures:
    // steady), the two disagreed by the move, and the shared screen was drawn that far up inside its own box: 36 px, its
    // top rows cut off and a gap under it, in the big view and the small panel alike. By its place, every measure agrees.
    const placed = !!t && k === 1;
    this.zoomRoot.style.transform = placed ? '' : t;
    this.zoomRoot.style.left = placed ? `${Math.round(tx)}px` : '';
    this.zoomRoot.style.top = placed ? `${Math.round(ty)}px` : '';
    Object.assign(unshift, t && !placed ? { k, tx, ty } : { k: 1, tx: 0, ty: 0 }, { root: this.zoomRoot });
  }

  /** Styles of Zoom's set by fit() (its row, share area, strip, bar), each element's: what's no longer wanted taken off. */
  private pins = new Map<HTMLElement, Record<string, string>>();
  private setPins(next: Map<HTMLElement, Record<string, string>>) {
    // (what Zoom itself had set there, put back as the pin comes off: taken off outright, the strip lost Zoom's own
    // `position`, and its speaker's picture was laid out from the wrong corner)
    for (const [el, props] of this.pins) for (const p of Object.keys(props)) if (next.get(el)?.[p] === undefined) {
      const was = this.pinWas.get(el)?.get(p);
      if (was?.[0]) el.style.setProperty(p, was[0], was[1]);
      else el.style.removeProperty(p);
      this.pinWas.get(el)?.delete(p);
    }
    for (const [el, props] of next) for (const [p, v] of Object.entries(props)) {
      if (this.pins.get(el)?.[p] === undefined) {
        let was = this.pinWas.get(el);
        if (!was) this.pinWas.set(el, (was = new Map()));
        if (!was.has(p)) was.set(p, [el.style.getPropertyValue(p), el.style.getPropertyPriority(p)]);
      }
      if (el.style.getPropertyValue(p) !== v || el.style.getPropertyPriority(p) !== 'important') el.style.setProperty(p, v, 'important');
    }
    this.pins = new Map(next);
  }
  private pinWas = new WeakMap<HTMLElement, Map<string, [string, string]>>();
  private fitRun = 0;
  /** Zoom's share area as last found (pinned by fit(), it no longer looks like one: known again by this). */
  private areaEl: HTMLElement | null = null;
  /** (a computer, big: Zoom's slider, the strip beside it, and the most the strip may take: its drag stopped there) */
  private slider: HTMLElement | null = null;
  private sideEl: HTMLElement | null = null;
  private sideMax = Infinity;
  private dragFrom: { x: number; w: number } | null = null;
  /** The row's slider and strip as last found (hidden, they measure nothing: known again by these), and the speaker's picture's height. */
  private handleEl: HTMLElement | null = null;
  private stripEl: HTMLElement | null = null;
  private tileH = 131;
  private tileW = 236;
  /** The shared screen's shape (width over height) as last settled on: see fit(). */
  private shareAspect = 0;
  /** Zoom told its single-speaker view this share. */
  private viewSet = false;

  /**
   * Zoom's bar of buttons (its audio, video, people, chat): the box round its buttons below the middle of the row (never
   * one in the row, nor one taken out), as far up as it stays a bar; null if there's none.
   */
  private zoomBar(row: HTMLElement): HTMLElement | null {
    const rb = drawn(row), mid = (rb.top + rb.bottom) / 2;
    const below = [...this.zoomRoot.querySelectorAll<HTMLElement>('button:not([data-gone])')].filter((x) => !row.contains(x) && x.offsetWidth > 0 && drawn(x).top > mid);
    if (!below.length) return null;
    let bar: HTMLElement = below[0];
    for (const x of below) while (!bar.contains(x) && bar.parentElement) bar = bar.parentElement;
    if (bar.contains(row) || bar === this.zoomRoot) return null;
    while (bar.parentElement && bar.parentElement !== this.zoomRoot && !bar.parentElement.contains(row) && bar.parentElement.offsetHeight <= bar.offsetHeight + 24) bar = bar.parentElement;
    return bar;
  }

  private fold(v: boolean) {
    // (folded first, then out of the big view: the other way round the fit began again for the small panel and ran on
    // while folded, its stage hidden and of no width, Zoom's share area pinned to nothing; opened again, the shared
    // screen stood blown up and blurred, its strip and buttons gone)
    const wasBig = this.big, auto = this.autoBig;
    this.min = v;
    this.el.classList.toggle('folded', v);
    if (v) this.foldBig = wasBig ? { auto } : null;
    if (v && wasBig) this.setBig(false); // (folded: its usual small bar, not a big one)
    else if (!v && this.inZoom) this.setBig(true, this.foldBig?.auto ?? true); // (opened again, a screen still shared: big as it was)
    else this.fit();
    if (!v) this.foldBig = null;
    this.render();
    this.layout();
  }
  /** Big when it was folded (and whether that was by itself, for a share): back to it when opened again mid-share. */
  private foldBig: { auto: boolean } | null = null;

  /** While it's open (not folded): `in-meeting` on the page (an upright phone's merit tab put away meanwhile). */
  private layout() {
    document.body.classList.toggle('in-meeting', this.active && !this.min);
  }

  private tick() {
    const s = Math.floor((performance.now() - this.t0) / 1000);
    this.clock.textContent = this.t0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';
    if (this.inZoom) this.zoomTick();
  }

  /** Each second in Zoom's meeting: its audio button blinking till its sound's joined; the stage as tall as its view; its pop-ups over the view. */
  private zoomTick() {
    for (const b of this.zoomRoot.querySelectorAll<HTMLButtonElement>('button')) {
      const join = this.audioNames.has(b.title || b.getAttribute('aria-label') || ''); // (its "Join Audio": once joined, the same button's "Mute")
      if (join !== b.hasAttribute('data-blink')) b.toggleAttribute('data-blink', join);
    }
    this.trimViews();
    this.sizeStage();
    this.pinPops();
    this.moreBelow();
    // The whole window: Zoom's view taller than it was fitted (someone's camera come on: its row of small pictures over
    // the speaker; the fit had been for the speaker alone, and its view switch ran off the top, its buttons off the
    // bottom): fitted again, narrower. Shorter by a row (they left): as big as fits again.
    const now = performance.now();
    if (this.big && !this.fitting && !this.el.classList.contains('share-fit') && now > this.refitAt) {
      const room = this.room(), h = this.zoomRoot.scrollHeight;
      if (h > room.h + 2 && this.fitW > 280) (this.refitAt = now + 2500), this.fitZoom(Math.max(280, Math.floor((this.fitW * room.h) / h) - 2));
      else if (this.fitW && Math.abs(h - this.fitH) > 8 && h < room.h - 24 && this.fitW < Math.floor(room.w)) (this.refitAt = now + 2500), this.fitZoom();
    }
  }
  /**
   * Zoom's view switch (five little buttons in a row at its top right: Minimized, Active, Ribbon, Speaker, Gallery):
   * the first and the third taken out, asked. By their place, for the languages their names aren't known in: the one
   * row of exactly five buttons of one small size, side by side.
   */
  private trimViews() {
    if (this.el.classList.contains('share-fit')) return; // (a screen shared: its header's cut away)
    const rows = new Map<string, { b: HTMLElement; x: number }[]>();
    for (const b of this.zoomRoot.querySelectorAll<HTMLElement>('button:not([data-gone])')) {
      const r = b.getBoundingClientRect();
      if (r.width < 12 || r.width > 30 || r.height < 12 || r.height > 30) continue;
      const k = `${Math.round(r.top)}|${Math.round(r.width)}|${Math.round(r.height)}`;
      (rows.get(k) ?? rows.set(k, []).get(k)!).push({ b, x: r.left });
    }
    for (const row of rows.values()) {
      if (row.length !== 5) continue;
      row.sort((a, c) => a.x - c.x);
      const step = row[1].x - row[0].x;
      if (step <= 0 || step > 40 || row.some((v, i) => i > 0 && Math.abs(v.x - row[i - 1].x - step) > 2)) continue; // (side by side, evenly)
      row[0].b.setAttribute('data-gone', ''), row[2].b.setAttribute('data-gone', '');
    }
  }
  /** Zoom's view taller than the window can hold even at its smallest (a small phone on its side), scrolled: a dark fade at the bottom while there's more below (styles.css), asked. */
  private moreBelow() {
    const st = this.stage, on = this.big && this.inZoom && !this.min && !this.el.classList.contains('share-fit');
    this.el.classList.toggle('more-below', on && st.scrollHeight - st.scrollTop - st.clientHeight > 6);
  }
  private fitting = false;
  private fitW = 0;
  private fitH = 0;
  private refitAt = 0;

  /**
   * Zoom's view floats (its own box, placed absolutely in ours) and so takes no room: the stage made as tall as it is,
   * so the panel holds it (without, the panel was its title bar alone, and the view, laid from the middle of a box of
   * no width, hung off to the right). Not with a shared screen fitted (fit: its own size).
   */
  private sizeStage() {
    const root = this.zoomRoot, on = this.inZoom && !this.min && !this.el.classList.contains('share-fit');
    if (!on) { if (root.style.height) root.style.height = ''; return; }
    root.style.height = ''; // (measured as it is: no paint between this and the next)
    root.style.height = `${root.scrollHeight}px`;
  }

  /**
   * Where Zoom's pop-ups go (its chat, its people, its settings, its questions, its dialogs: styles.css): over its view,
   * from its top right corner (Zoom puts them beside it, its left, or its right where there's no room: off the screen).
   */
  private pinPops() {
    if (this.min) return;
    const r = this.stage.getBoundingClientRect(), s = document.documentElement.style, m = 6;
    const top = Math.max(m, r.top + m), right = Math.max(m, innerWidth - r.right + m);
    // (as tall as the screen leaves under it: its chat held to the view's height, on a phone, was a short box to scroll
    // with the screen free below)
    const w = Math.min(innerWidth - 2 * m, Math.max(r.width - 2 * m, 380)), h = innerHeight - top - m;
    s.setProperty('--zp-top', `${Math.round(top)}px`);
    s.setProperty('--zp-right', `${Math.round(right)}px`);
    s.setProperty('--zp-w', `${Math.round(w)}px`);
    s.setProperty('--zp-h', `${Math.round(h)}px`);
    this.fitPops();
  }

  /**
   * Zoom's pop-ups (its people, its chat) are held to the screen's width (styles.css), but what's in them keeps a width
   * of its own (a little over a phone's, upright): its right edge, the close button with it, was cut off. What sticks
   * out past the pop-up's own right edge is made that much narrower, down from its outer box to whichever inside it
   * still sticks out.
   */
  private fitPops() {
    for (const pop of document.querySelectorAll<HTMLElement>('body > [class*="MuiPopper"][role="dialog"]')) {
      const box = pop.getBoundingClientRect(), edge = box.left + pop.clientLeft + pop.clientWidth;
      if (box.width < 40) continue;
      for (const e of pop.querySelectorAll<HTMLElement>('[data-zp-fit]')) (e.style.removeProperty('max-width'), e.style.removeProperty('min-width'), delete e.dataset.zpFit); // (measured as Zoom makes it: the screen may have turned)
      let level = [...pop.children] as HTMLElement[];
      for (let d = 0; d < 6 && level.length; d++) {
        const next: HTMLElement[] = [];
        for (const e of level) {
          const r = e.getBoundingClientRect();
          if (r.width < 40 || r.right <= edge + 0.5) continue; // (inside it: so is what's in it)
          e.style.setProperty('max-width', `${Math.floor(r.width - (r.right - edge))}px`, 'important');
          e.style.setProperty('min-width', '0', 'important');
          e.dataset.zpFit = '1';
          next.push(...([...e.children] as HTMLElement[]));
        }
        level = next;
      }
    }
  }

  private render() {
    this.title.textContent = this.el.dataset.title ?? '';
    this.zoomApp.textContent = t('meet.openApp');
    this.zoomRetry.textContent = t('meet.retry');
    if (this.el.classList.contains('zoom-wait')) this.zoomWaitText.textContent = this.el.classList.contains('zoom-failed') ? t('meet.failed', { e: this.failErr || t('meet.dropped') }) : t('meet.waitHost');
    if (!this.el.classList.contains('ended')) this.note.textContent = t('meet.mock');
    this.tick();
    for (const tag of this.el.querySelectorAll<HTMLElement>('.meet-tag[data-k]')) {
      const k = tag.dataset.k!;
      tag.textContent = k === 'host' ? t('meet.host') : t('meet.guest', { n: Number(k.slice(5)) });
    }
    const you = this.youTile.querySelector('.meet-avatar') as HTMLElement;
    you.textContent = [...this.me.name.trim()][0] ?? '?';
    you.style.background = this.me.color;
    (this.youTile.querySelector('.meet-tag') as HTMLElement).textContent = `${this.me.name} (${t('meet.you')})`;
    this.youTile.classList.toggle('cam-on', this.cam);
    this.youTile.classList.toggle('mic-on', this.mic);
    this.youMic.replaceChildren(icon(this.mic ? 'mic' : 'micOff') as unknown as Node);
    const set = (b: HTMLButtonElement, ico: string, key: I18nKey, on?: boolean) => {
      b.replaceChildren(icon(ico) as unknown as Node, h('span', {}, t(key)));
      b.setAttribute('aria-label', t(key));
      if (on !== undefined) b.classList.toggle('on', on);
    };
    set(this.micBtn, this.mic ? 'mic' : 'micOff', this.mic ? 'meet.mute' : 'meet.unmute', this.mic);
    set(this.camBtn, this.cam ? 'video' : 'videoOff', this.cam ? 'meet.videoOff' : 'meet.videoOn', this.cam);
    set(this.leaveBtn, 'leave', 'meet.leave');
    const shareKey: I18nKey | null = this.sharing && document.body.classList.contains('touch') ? (this.wholeZoom ? 'meet.shareOnly' : 'meet.zoomWhole') : null;
    this.bigBtn.replaceChildren(icon(shareKey ? (this.wholeZoom ? 'maximize' : 'restore') : this.big ? 'restore' : 'maximize') as unknown as Node);
    this.bigBtn.setAttribute('aria-label', t(shareKey ?? (this.big ? 'meet.small' : 'meet.big')));
    this.bigBtn.title = t(shareKey ?? (this.big ? 'meet.small' : 'meet.big'));
    this.exitBtn.replaceChildren(icon('leave') as unknown as Node);
    this.exitBtn.setAttribute('aria-label', t('meet.leave'));
    this.exitBtn.title = t('meet.leave');
    this.minBtn.replaceChildren(icon(this.min ? 'chevronUp' : 'chevronDown') as unknown as Node);
    this.minBtn.setAttribute('aria-label', t(this.min ? 'meet.expand' : 'meet.minimize'));
    this.minBtn.title = t(this.min ? 'meet.expand' : 'meet.minimize');
  }

  /** On a computer: moved by its title bar, kept on the screen. (On a phone it stays docked along the top.) */
  private drag(head: HTMLElement) {
    let from: { x: number; y: number; l: number; t: number } | null = null;
    head.addEventListener('pointerdown', (e) => {
      if (document.body.classList.contains('touch') || this.big || (e.target as HTMLElement).closest('button')) return;
      const r = this.el.getBoundingClientRect();
      from = { x: e.clientX, y: e.clientY, l: r.left, t: r.top };
      head.setPointerCapture(e.pointerId);
    });
    head.addEventListener('pointermove', (e) => {
      if (!from) return;
      const r = this.el.getBoundingClientRect();
      const l = Math.min(Math.max(8, from.l + e.clientX - from.x), innerWidth - r.width - 8), tp = Math.min(Math.max(8, from.t + e.clientY - from.y), innerHeight - 48);
      Object.assign(this.el.style, { left: `${l}px`, top: `${tp}px`, right: 'auto' });
    });
    const end = () => (from = null);
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
  }
}
