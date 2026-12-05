import { t, onLocaleChange, type I18nKey } from '../i18n';
import { h } from './dom';
import { icon } from './icons';

/**
 * The live room's meeting, inside the game: a panel over the temple (on a computer floating at the top right, moved by
 * its title bar; on a phone docked along the top), its stage, and the meeting's own buttons (microphone, camera,
 * leave), and a button to fold it down to its title bar. A mock for now: the stage shows a host's tile and the room's
 * people (you by your name), no video or sound, and nothing asks for the microphone or camera. With Zoom, its Meeting
 * SDK's component view is put in `stage` (the same box: its video, its gallery) and the buttons drive it.
 */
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
  private leaveBtn: HTMLButtonElement;
  private mic = false;
  private cam = false;
  private min = false;
  private t0 = 0;
  private timer = 0;
  private endTimer = 0;
  private me = { name: '', color: '#7a4a2a' };
  /** You pressed Leave. */
  onLeave: (() => void) | null = null;

  constructor() {
    const btn = (cls: string, onclick: () => void) => h('button', { class: `meet-btn ${cls}`, type: 'button', onclick });
    this.title = h('span', { class: 'meet-title' });
    this.clock = h('span', { class: 'meet-clock' });
    this.minBtn = btn('meet-min', () => this.fold(!this.min));
    const head = h('div', { class: 'meet-head' }, h('span', { class: 'meet-live', 'aria-hidden': 'true' }), this.title, this.clock, this.minBtn);
    // the stage: the host's tile, large; under it a row of the room's people (you first)
    this.note = h('div', { class: 'meet-note' });
    const host = h('div', { class: 'meet-main' }, h('div', { class: 'meet-avatar meet-speaking' }, '師'), h('div', { class: 'meet-tag', 'data-k': 'host' }), this.note);
    this.youMic = h('span', { class: 'meet-tile-mic' });
    this.youCam = h('div', { class: 'meet-cam' });
    this.youTile = h('div', { class: 'meet-tile meet-you' }, this.youCam, h('div', { class: 'meet-avatar small' }), h('div', { class: 'meet-tag' }), this.youMic);
    const guest = (n: number, c: string) => h('div', { class: 'meet-tile' }, h('div', { class: 'meet-avatar small', style: `background:${c}` }, String.fromCharCode(64 + n)), h('div', { class: 'meet-tag', 'data-k': `guest${n}` }), h('span', { class: 'meet-tile-mic' }, icon('micOff') as unknown as Node));
    this.stage = h('div', { class: 'meet-stage' }, host, h('div', { class: 'meet-strip' }, this.youTile, guest(1, '#4f7a8c'), guest(2, '#8c6a4f')));
    this.micBtn = btn('meet-mic', () => this.setMic(!this.mic));
    this.camBtn = btn('meet-cam-btn', () => this.setCam(!this.cam));
    this.leaveBtn = btn('meet-leave', () => this.onLeave?.());
    const bar = h('div', { class: 'meet-bar' }, this.micBtn, this.camBtn, this.leaveBtn);
    this.el = h('section', { class: 'meet hidden', role: 'dialog', 'aria-label': 'meeting' }, head, this.stage, bar);
    (document.getElementById('ui') ?? document.body).append(this.el);
    this.drag(head);
    onLocaleChange(() => this.render());
    addEventListener('resize', () => this.layout());
  }

  get active() {
    return !this.el.classList.contains('hidden');
  }

  /** Come into the meeting (as `me`), its title `title`. */
  open(title: string, me: { name: string; color: string }) {
    clearTimeout(this.endTimer);
    this.me = me;
    this.mic = this.cam = this.min = false;
    this.el.classList.remove('hidden', 'ended', 'folded');
    this.el.dataset.title = title;
    this.t0 = performance.now();
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(), 1000);
    this.render();
    this.layout();
  }

  /** Out of it (left, stood up). */
  close() {
    clearInterval(this.timer);
    clearTimeout(this.endTimer);
    this.el.classList.add('hidden');
    this.el.classList.remove('ended');
    this.layout();
  }

  /** The host ended it: said so on its stage, then closed. */
  ended(then: () => void) {
    if (!this.active) return then();
    this.el.classList.add('ended');
    this.fold(false);
    this.note.textContent = t('meet.ended');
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

  private fold(v: boolean) {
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
