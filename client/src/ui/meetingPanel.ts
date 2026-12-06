import { getLocale, t, onLocaleChange, type I18nKey } from '../i18n';
import type { RoomJoin } from '../../../shared/rooms';
import { h } from './dom';
import { icon } from './icons';

/**
 * The live room's meeting, inside the game: a panel over the temple (on a computer floating at the top right, moved by
 * its title bar; on a phone docked along the top), its stage, and the meeting's own buttons (microphone, camera,
 * leave), and a button to fold it down to its title bar. A mock for now: the stage shows a host's tile and the room's
 * people (you by your name), no video or sound, and nothing asks for the microphone or camera. With Zoom (the server
 * has the room's keys): its Meeting SDK's component view in the same box, with its own buttons (microphone, camera,
 * leave, gallery), loaded from Zoom's own site the first time someone joins; and, when the room has an invite link,
 * a link to open the meeting in the Zoom app instead (for phones: Zoom's view in a page is made for computers).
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
  /** Big (to see a shared screen), and whether it went big by itself (a share starting: back when it ends). */
  private big = false;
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
  /** Zoom's client while in its meeting; which join this is (a later one, or leaving, makes an earlier's callbacks moot). */
  private zoom: any = null;
  private zoomRun = 0;
  /** You pressed Leave (or Zoom's meeting closed). */
  onLeave: (() => void) | null = null;
  /** Zoom couldn't join (it says why, in its own box): out of the panel, to try again. */
  onFail: (() => void) | null = null;

  constructor() {
    const btn = (cls: string, onclick: () => void) => h('button', { class: `meet-btn ${cls}`, type: 'button', onclick });
    this.title = h('span', { class: 'meet-title' });
    this.clock = h('span', { class: 'meet-clock' });
    this.minBtn = btn('meet-min', () => this.fold(!this.min));
    this.bigBtn = btn('meet-min meet-big', () => this.setBig(!this.big));
    const head = h('div', { class: 'meet-head' }, h('span', { class: 'meet-live', 'aria-hidden': 'true' }), this.title, this.clock, this.bigBtn, this.minBtn);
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
    this.stage = h('div', { class: 'meet-stage' }, host, h('div', { class: 'meet-strip' }, this.youTile, guest(1, '#4f7a8c'), guest(2, '#8c6a4f')), this.zoomRoot, this.zoomNote, this.zoomApp);
    this.micBtn = btn('meet-mic', () => this.setMic(!this.mic));
    this.camBtn = btn('meet-cam-btn', () => this.setCam(!this.cam));
    this.leaveBtn = btn('meet-leave', () => this.onLeave?.());
    const bar = h('div', { class: 'meet-bar' }, this.micBtn, this.camBtn, this.leaveBtn);
    this.el = h('section', { class: 'meet hidden', role: 'dialog', 'aria-label': 'meeting' }, head, this.stage, bar);
    (document.getElementById('ui') ?? document.body).append(this.el);
    this.drag(head);
    onLocaleChange(() => this.render());
    addEventListener('resize', () => (this.big ? this.setBig(true, this.autoBig) : this.layout()));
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
    this.el.classList.remove('hidden', 'ended', 'folded', 'big');
    this.place(null);
    const z = join && 'zoom' in join ? join.zoom : null;
    this.el.classList.toggle('zoom', !!z);
    this.el.dataset.title = title;
    this.t0 = performance.now();
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(), 1000);
    this.render();
    this.layout();
    if (z) void this.startZoom(z);
  }

  /** Into Zoom's meeting: its view in the stage, in the game's language; when it closes (left by its own button, or ended), out of the panel. */
  private async startZoom(z: ZoomInfo) {
    const run = ++this.zoomRun;
    this.zoomNote.textContent = t('meet.joining');
    this.zoomApp.classList.toggle('hidden', !z.joinUrl);
    if (z.joinUrl) this.zoomApp.href = z.joinUrl;
    try {
      const Z = await loadZoom();
      if (run !== this.zoomRun) return;
      const client = Z.createClient();
      this.zoom = client;
      const w = Math.max(280, Math.round(this.zoomRoot.clientWidth || 520));
      await client.init({
        zoomAppRoot: this.zoomRoot, language: ZOOM_LANG[getLocale()] ?? 'en-US', patchJsMedia: true, leaveOnPageUnload: true,
        customize: { video: { isResizable: false, popper: { disableDraggable: true }, viewSizes: { default: { width: w, height: Math.round((w * 9) / 16) } } } },
      });
      if (run !== this.zoomRun) return;
      client.on('connection-change', (p: { state?: string }) => {
        if (run !== this.zoomRun) return;
        if (p?.state === 'Fail') this.onFail?.();
        else if (p?.state === 'Closed') this.onLeave?.();
      });
      // someone (the host) sharing their screen: big, to see it; back when it ends (Zoom has said it both ways over its versions)
      for (const ev of ['active-share-change', 'peer-share-state-change'])
        try {
          client.on(ev, (p: { state?: string; action?: string }) => {
            if (run !== this.zoomRun) return;
            const on = p?.state === 'Active' || p?.action === 'Start', off = p?.state === 'Inactive' || p?.action === 'Stop';
            if (on && !this.big) { if (this.min) this.fold(false); this.setBig(true, true); }
            else if (off && this.big && this.autoBig) this.setBig(false);
          });
        } catch { /* (an event this version hasn't got) */ }
      await client.join({ signature: z.signature, meetingNumber: z.meetingNumber, password: z.password, userName: this.me.name.trim() || '?' });
      if (run === this.zoomRun) this.zoomNote.textContent = '';
    } catch (e) {
      if (run === this.zoomRun) this.zoomNote.textContent = t('meet.failed', { e: zoomErr(e) });
    }
  }

  /** Out of Zoom's meeting (if in it), its client let go. */
  private stopZoom() {
    this.zoomRun++;
    const c = this.zoom;
    this.zoom = null;
    this.zoomNote.textContent = '';
    if (!c) return;
    const destroy = () => { try { (window as any).ZoomMtgEmbedded?.destroyClient(); } catch { /* (gone already) */ } };
    try { Promise.resolve(c.leaveMeeting()).catch(() => {}).finally(destroy); } catch { destroy(); }
  }

  /** Out of it (left, stood up). */
  close() {
    this.stopZoom();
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

  /** Big (near the whole screen, in its middle; Zoom's view sized to fill it), or back to the usual size and place. */
  private setBig(v: boolean, auto = false) {
    this.big = v;
    this.autoBig = v && auto;
    this.el.classList.toggle('big', v);
    if (v) {
      const top = 10, room = innerHeight - top - 10 - 46 - (this.el.classList.contains('zoom') ? 64 : 112); // (less its title bar, and Zoom's buttons or the mock's strip and bar)
      const w = Math.round(Math.max(280, Math.min(innerWidth - 20, 1400, (room * 16) / 9)));
      this.place({ left: '0', right: '0', top: `${top}px`, margin: '0 auto', width: `${w}px` });
      this.zoomSize(w);
    } else {
      this.place(null);
      requestAnimationFrame(() => this.zoomSize(this.zoomRoot.clientWidth || 560));
    }
    this.render();
    this.layout();
  }

  /** Where it stands (null: where the style sheet puts it; also undoes a drag). */
  private place(at: Partial<Record<'left' | 'right' | 'top' | 'margin' | 'width', string>> | null) {
    Object.assign(this.el.style, { left: '', right: '', top: '', margin: '', width: '', ...at });
  }

  /** Zoom's view this wide (its picture 16:9), when its version can be told so after it's begun. */
  private zoomSize(w: number) {
    const c = this.zoom;
    if (!c || typeof c.updateVideoOptions !== 'function') return;
    try { void Promise.resolve(c.updateVideoOptions({ viewSizes: { default: { width: Math.round(w), height: Math.round((w * 9) / 16) } } })).catch(() => {}); } catch { /* (not now) */ }
  }

  private fold(v: boolean) {
    if (v && this.big) this.setBig(false); // (folded: its usual small bar, not a big one)
    this.min = v;
    this.el.classList.toggle('folded', v);
    this.render();
    this.layout();
  }

  /** While it's open (not folded): `in-meeting` on the page, and where its bottom is (an upright phone's merit tab moves under it). */
  private layout() {
    const on = this.active && !this.min;
    document.body.classList.toggle('in-meeting', on);
    if (on) document.body.style.setProperty('--meet-bottom', `${Math.round(this.el.getBoundingClientRect().bottom)}px`);
  }

  private tick() {
    const s = Math.floor((performance.now() - this.t0) / 1000);
    this.clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  private render() {
    this.title.textContent = this.el.dataset.title ?? '';
    this.zoomApp.textContent = t('meet.openApp');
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
    this.bigBtn.replaceChildren(icon(this.big ? 'restore' : 'maximize') as unknown as Node);
    this.bigBtn.setAttribute('aria-label', t(this.big ? 'meet.small' : 'meet.big'));
    this.bigBtn.title = t(this.big ? 'meet.small' : 'meet.big');
    this.minBtn.replaceChildren(icon(this.min ? 'chevronUp' : 'chevronDown') as unknown as Node);
    this.minBtn.setAttribute('aria-label', t(this.min ? 'meet.expand' : 'meet.minimize'));
    this.minBtn.title = t(this.min ? 'meet.expand' : 'meet.minimize');
  }

  /** On a computer: moved by its title bar, kept on the screen. (On a phone it stays docked along the top.) */
  private drag(head: HTMLElement) {
    let from: { x: number; y: number; l: number; t: number } | null = null;
    head.addEventListener('pointerdown', (e) => {
      if (document.body.classList.contains('touch') || (e.target as HTMLElement).closest('button')) return;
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
