import { noticeSitting, openSitting, type RoomJoin } from '../../../shared/rooms';
import { announcementsNow, onAnnouncements } from '../content/announcements';
import { getLocale, onLocaleChange, t, type I18nKey } from '../i18n';
import type { NetClient } from '../net/netClient';
import { h } from '../ui/dom';
import { MeetingPanel } from '../ui/meetingPanel';

/**
 * Live sessions (shared/rooms.ts LIVE_SESSIONS): a Zoom meeting at a set time in a hall. Nothing shows till the server
 * says the hall's open (20 minutes before a session starts, till it's over); then, only to those sitting on one of that
 * hall's cushions, a pill over the seated buttons with the session's name, when it starts (or that it's waiting for the
 * host), and Join, greyed, its dot grey; green, and Join to be pressed, once the meeting's on (the server asks Zoom), which
 * brings the meeting into the game (ui/meetingPanel.ts). Standing up leaves it.
 *
 * And for everyone else, the moment a hall opens, a banner up top like the update's notice: the session, its hall, and
 * to sit on a cushion there to join (no Join in it: that's on the cushions only); x puts it away till that hall next
 * opens. On a local dev run, the pill shows on any hall's cushion, with a switch to open or shut that hall by hand.
 */
export class LiveRoom {
  /** The halls open now (the server says, the moment one opens or shuts). */
  private open: Record<string, boolean> = {};
  /** Of those, the ones whose meeting is on (Join can be pressed). */
  private live: Record<string, boolean> = {};
  /** The hall whose cushion you're on. */
  private hall: string | null = null;
  /** In the meeting (and which hall's). */
  private inRoom: string | null = null;
  /** The meeting joined was the mock (no Zoom keys): it ends when its hall shuts (a real one ends when its host ends it). */
  private mock = false;
  private joining = false;
  private login = false;
  private el: HTMLElement;
  private name: HTMLElement;
  private state: HTMLElement;
  private join: HTMLButtonElement;
  private dev: HTMLButtonElement | null = null;
  private panel = new MeetingPanel();
  private banner: { el: HTMLElement; text: HTMLElement; close: HTMLButtonElement; hall: string } | null = null;
  /** Halls whose banner was put away, or joined, since they opened: not shown again till they next open. */
  private seen = new Set<string>();

  /** `who`: your name and colour (as you went in); `onMeeting`: into the meeting or out of it (the game's music hushed meanwhile). */
  constructor(net: NetClient, private who: () => { name: string; color: string } | null, private onMeeting?: (on: boolean) => void) {
    this.name = h('span', { class: 'room-name' });
    this.state = h('span', { class: 'room-state' });
    this.join = h('button', { class: 'primary-btn room-join', type: 'button', onclick: () => void this.go() });
    const parts: Node[] = [h('span', { class: 'room-dot', 'aria-hidden': 'true' }), this.name, this.state, this.join];
    if (import.meta.env.DEV) parts.push((this.dev = h('button', { class: 'room-dev', type: 'button', title: 'Local run only: open or shut this hall by hand', onclick: () => this.toggle() })));
    this.el = h('div', { class: 'room-pill hidden', role: 'status', 'aria-live': 'polite' }, ...parts);
    (document.getElementById('ui') ?? document.body).append(this.el);
    this.panel.onLeave = () => this.leave();
    this.panel.onRetry = () => { this.leave(); void this.go(); }; // (a fresh pass: the last may be stale)
    net.on('welcome', (w) => {
      this.open = {};
      this.live = {};
      for (const [hall, live] of Object.entries(w.rooms ?? {})) (this.open[hall] = true), (this.live[hall] = !!live);
      this.check();
    });
    net.on('room', (hall, open, live) => {
      if (open && !this.open[hall]) this.seen.delete(hall), (this.login = false);
      this.open[hall] = open;
      this.live[hall] = open && live;
      this.check();
    });
    onLocaleChange(() => this.refresh());
    onAnnouncements(() => this.refresh()); // (a notice for this hall come or changed: its name, its time)
    setInterval(() => this.hall && this.open[this.hall] && this.refresh(), 15_000); // ("starts 7:30" turns to "on now")
  }

  /** In the meeting now (your figure shows it: a curved "Zoom" pane before its face, player/avatar.ts setMeeting). */
  get inMeeting() {
    return !!this.inRoom;
  }

  /** Sat down on a cushion in this hall (undefined: stood up, or a seat outside any hall): standing up leaves the meeting. */
  setHall(hall: string | undefined) {
    const r = hall ?? null;
    if (r !== this.hall) (this.hall = r), (this.login = false);
    if (this.inRoom && this.inRoom !== r) this.leave();
    this.refresh();
  }

  /** A hall opened or shut (or the welcome said which are open): the mock meeting of a hall now shut has ended. */
  private check() {
    const r = this.inRoom;
    if (r && this.mock && !this.open[r]) {
      this.inRoom = null;
      this.panel.ended(() => { this.onMeeting?.(false); this.refresh(); });
    }
    this.refresh();
  }

  /** The session's name (in your language) and when it starts, if it's on the list or the board's notices (a hall opened
   * by hand: neither). */
  private sitting(hall: string) {
    const x = openSitting(hall, Date.now(), () => true, announcementsNow().flatMap((a) => noticeSitting(a) ?? []));
    return { title: x ? x.session.title[getLocale()] ?? x.session.title.en : t('room.title'), start: x?.start ?? 0 };
  }

  private refresh() {
    this.showBanner();
    const r = this.hall, open = !!r && !!this.open[r], live = open && !!this.live[r];
    this.el.classList.toggle('hidden', !r || !(open || this.dev) || !!this.inRoom || this.panel.active); // (shut: nothing at all; in the meeting: its own panel says so)
    this.el.classList.toggle('open', open);
    this.el.classList.toggle('live', live); // (green: its meeting's on)
    if (!r) return;
    if (!open) this.login = false;
    const s = this.sitting(r);
    this.name.textContent = s.title;
    this.state.textContent = !open ? t('room.closed') : live ? t('room.open') : s.start > Date.now() ? t('room.startsAt', { time: new Intl.DateTimeFormat(getLocale(), { hour: 'numeric', minute: '2-digit' }).format(s.start) }) : t('room.waitHost');
    this.join.classList.toggle('hidden', !open);
    this.join.disabled = this.joining || this.login || !live; // (greyed till its meeting's on)
    this.join.textContent = t(this.login ? 'room.login' : 'room.join');
    if (this.dev) this.dev.textContent = open ? 'dev: shut' : 'dev: open';
  }

  /** The banner: the first open hall not yet put away, unless you're on its cushion already or in the meeting. */
  private showBanner() {
    const hall = Object.keys(this.open).find((r) => this.open[r] && !this.seen.has(r) && r !== this.hall);
    if (!hall || this.inRoom || this.panel.active) {
      this.banner?.el.remove();
      this.banner = null;
      return;
    }
    if (this.banner?.hall !== hall) {
      this.banner?.el.remove();
      const text = h('span', { class: 'notice-text' });
      const close = h('button', { class: 'notice-close', type: 'button', onclick: () => { this.seen.add(hall); this.refresh(); } }, '×');
      const el = h('div', { class: 'notice-banner room-banner', role: 'status' }, text, close);
      document.body.appendChild(el);
      this.banner = { el, text, close, hall };
    }
    const b = this.banner!;
    b.text.textContent = t('room.banner', { title: this.sitting(hall).title, hall: t(`hall.${hall}` as I18nKey) });
    b.close.setAttribute('aria-label', t('notice.close'));
    b.close.title = t('notice.close');
    b.el.classList.toggle('below', !!document.querySelector('.notice-banner:not(.room-banner)')); // (under the update's notice, if that's up too)
  }

  /** Join (on the cushion): the server says yes (the hall's open; for a real meeting, you're signed in, and its signed pass to Zoom), then the meeting opens in the game. */
  private async go() {
    const r = this.hall;
    if (!r || this.joining || this.inRoom || !this.live[r]) return;
    this.joining = true;
    this.refresh();
    try {
      const res = await fetch(`/api/room/join?hall=${encodeURIComponent(r)}`, { cache: 'no-store' });
      const body = (await res.json().catch(() => ({}))) as { join?: RoomJoin };
      if (this.open[r] && this.hall === r && res.ok && body.join) {
        this.inRoom = r;
        this.mock = 'mock' in body.join;
        this.seen.add(r);
        this.panel.open(`${this.sitting(r).title} · ${t(`hall.${r}` as I18nKey)}`, this.who() ?? { name: '?', color: '#7a4a2a' }, body.join);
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
    const r = this.hall;
    if (r) void fetch(`/api/room?hall=${r}&open=${this.open[r] ? 0 : 1}`, { method: 'POST' });
  }
}
