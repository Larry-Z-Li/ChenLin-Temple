import { LIVE_ROOMS, roomOfHall, type LiveRoomId } from '../../../shared/rooms';
import { onLocaleChange, t, type I18nKey } from '../i18n';
import type { NetClient } from '../net/netClient';
import { h } from '../ui/dom';
import { MeetingPanel } from '../ui/meetingPanel';

/**
 * Sitting in a hall that has a live room (shared/rooms.ts: the Marici hall's): a pill over the seated buttons saying
 * whether the room's open (the server says, the moment it changes), and Join, which brings the meeting into the game
 * (ui/meetingPanel.ts; it was a placeholder page in a new tab). Standing up leaves it; the host ending it closes it. On a
 * local dev run, a switch to open and close the room (a mock: no Zoom yet).
 *
 * And for everyone, wherever they are, the moment a room is opened (by hand, with the admin key: server/src/index.ts's
 * /api/room), a banner up top like the update's notice: the room's open, and Join (the meeting, from anywhere), or x to
 * put it away till the room next opens. It goes when the room is closed.
 */
export class LiveRoom {
  private open: Record<string, boolean> = {};
  private room: LiveRoomId | null = null;
  /** In the meeting (and which room's). */
  private inRoom: LiveRoomId | null = null;
  private joining = false;
  private login = false;
  private el: HTMLElement;
  private state: HTMLElement;
  private join: HTMLButtonElement;
  private label: HTMLElement;
  private dev: HTMLButtonElement | null = null;
  private panel = new MeetingPanel();
  /** In the meeting from a seat (standing up leaves it), not from the banner. */
  private fromSeat = false;
  /** The banner (its room), while one's up. */
  private banner: { el: HTMLElement; text: HTMLElement; join: HTMLButtonElement; close: HTMLButtonElement; id: LiveRoomId } | null = null;
  /** Rooms whose banner was put away, or joined from, since they opened: not shown again till they next open. */
  private seen = new Set<string>();

  /** `who`: your name and colour (as you went in); `onMeeting`: into the meeting or out of it (the game's music hushed meanwhile). */
  constructor(net: NetClient, private who: () => { name: string; color: string } | null, private onMeeting?: (on: boolean) => void) {
    this.state = h('span', { class: 'room-state' });
    this.label = h('span', {});
    this.join = h('button', { class: 'primary-btn room-join', type: 'button', onclick: () => void this.go(this.room, true) }, this.label);
    const parts: Node[] = [h('span', { class: 'room-dot', 'aria-hidden': 'true' }), h('span', { class: 'room-name', i18n: 'room.title' }), this.state, this.join];
    if (import.meta.env.DEV) parts.push((this.dev = h('button', { class: 'room-dev', type: 'button', title: 'Local run only: open or close the mock room', onclick: () => this.toggle() })));
    this.el = h('div', { class: 'room-pill hidden', role: 'status', 'aria-live': 'polite' }, ...parts);
    (document.getElementById('ui') ?? document.body).append(this.el);
    this.panel.onLeave = () => this.leave();
    net.on('welcome', (w) => { this.open = { ...(w.rooms ?? {}) }; this.check(); });
    net.on('room', (id, open) => { if (open && !this.open[id]) this.seen.delete(id), (this.login = false); this.open[id] = open; this.check(); });
    onLocaleChange(() => this.refresh());
  }

  /** Sat down in this hall's seat (undefined: stood up, or a seat outside any hall): standing up leaves the meeting. */
  setHall(hall: string | undefined) {
    const r = roomOfHall(hall);
    if (r !== this.room) (this.room = r), (this.login = false);
    if (this.inRoom && this.fromSeat && this.inRoom !== r) this.leave();
    this.refresh();
  }

  /** The room's state changed (or came with a welcome): a meeting whose room closed has ended. */
  private check() {
    const r = this.inRoom;
    if (r && !this.open[r]) {
      this.inRoom = null;
      this.panel.ended(() => { this.onMeeting?.(false); this.refresh(); });
    }
    this.refresh();
  }

  private refresh() {
    this.showBanner();
    const r = this.room, open = !!r && !!this.open[r];
    this.el.classList.toggle('hidden', !r || !!this.inRoom || this.panel.active); // (in the meeting: its own panel says so)
    this.el.classList.toggle('open', open);
    if (!r) return;
    if (!open) this.login = false;
    this.state.textContent = t(open ? 'room.open' : 'room.closed');
    this.join.classList.toggle('hidden', !open);
    this.join.disabled = this.joining || this.login;
    this.label.textContent = t(this.login ? 'room.login' : 'room.join');
    if (this.dev) this.dev.textContent = open ? 'dev: close' : 'dev: open';
  }

  /** The banner: the first open room not yet put away or joined from; none while in the meeting. */
  private showBanner() {
    const id = (Object.keys(LIVE_ROOMS) as LiveRoomId[]).find((r) => this.open[r] && !this.seen.has(r));
    if (!id || this.inRoom || this.panel.active) {
      this.banner?.el.remove();
      this.banner = null;
      return;
    }
    if (this.banner?.id !== id) {
      this.banner?.el.remove();
      const text = h('span', { class: 'notice-text' });
      const join = h('button', { class: 'notice-reload', type: 'button', onclick: () => void this.go(id, false) });
      const close = h('button', { class: 'notice-close', type: 'button', onclick: () => { this.seen.add(id); this.refresh(); } }, '×');
      const el = h('div', { class: 'notice-banner room-banner', role: 'status' }, text, join, close);
      document.body.appendChild(el);
      this.banner = { el, text, join, close, id };
    }
    const b = this.banner!;
    b.text.textContent = t('room.banner', { hall: t(`hall.${LIVE_ROOMS[id].hall}` as I18nKey) });
    b.join.textContent = t(this.login ? 'room.login' : 'room.join');
    b.join.disabled = this.joining || this.login;
    b.close.setAttribute('aria-label', t('notice.close'));
    b.close.title = t('notice.close');
    b.el.classList.toggle('below', !!document.querySelector('.notice-banner:not(.room-banner)')); // (under the update's notice, if that's up too)
  }

  /**
   * Join (from the seat's pill, or the banner): the server says yes (the room's open; for a real meeting, you're signed
   * in, and its signed pass to Zoom), then the meeting opens in the game.
   */
  private async go(r: LiveRoomId | null, seat: boolean) {
    if (!r || this.joining || this.inRoom) return;
    this.joining = true;
    this.refresh();
    try {
      const res = await fetch(`/api/room/join?id=${r}`, { cache: 'no-store' });
      const body = (await res.json().catch(() => ({}))) as { join?: unknown };
      if (this.open[r] && (!seat || this.room === r) && res.ok && body.join) {
        this.inRoom = r;
        this.fromSeat = seat;
        this.seen.add(r);
        this.panel.open(`${t('room.title')} · ${t(`hall.${LIVE_ROOMS[r].hall}` as I18nKey)}`, this.who() ?? { name: '?', color: '#7a4a2a' });
        this.onMeeting?.(true);
      } else if (res.status === 401) this.login = true;
    } catch { /* (offline: Join stays, to try again) */ }
    this.joining = false;
    this.refresh();
  }

  private leave() {
    if (!this.inRoom && !this.panel.active) return;
    this.inRoom = null;
    this.panel.close();
    this.onMeeting?.(false);
    this.refresh();
  }

  /** (A local dev run: the server takes it from this machine without the admin key, and tells everyone.) */
  private toggle() {
    const r = this.room;
    if (r) void fetch(`/api/room?id=${r}&open=${this.open[r] ? 0 : 1}`, { method: 'POST' });
  }
}
