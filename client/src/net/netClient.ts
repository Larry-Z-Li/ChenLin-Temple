import type { GreatWheelState } from '../../../shared/greatWheel';
import {
  ALMOND_MAX,
  PERFUME_CARRY_MAX,
  WATER_CARRY_MAX,
  PROTOCOL_VERSION,
  WATER_DROP_MS,
  WATER_FIFTHS,
  WORLDS,
  type ClientMsg,
  type Flower,
  type Fruit,
  type Offering,
  type PlayerInfo,
  type ServerMsg,
  type Transform,
  type WelcomeMsg,
  type Wish,
  type WishBoard,
  type WishDenyReason,
} from '../../../shared/protocol';
import type { GardenPlot, Purse, Seed } from '../../../shared/garden';
import { BIN_CROWD, BIN_SNAP, BIN_TICK, BIN_WORLD, readCrowd, readSnap } from '../../../shared/view';

const utf8 = new TextDecoder();

/** The welcome's lanterns and offerings, gzipped (BIN_WORLD, after its type byte). */
async function unpack(buf: ArrayBuffer): Promise<Pick<WelcomeMsg, 'wishes' | 'offerings'>> {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text());
}
const canUnpack = typeof DecompressionStream === 'function';

export type NetStatus = 'connecting' | 'online' | 'offline';

export interface NetEvents {
  status: (s: NetStatus) => void;
  welcome: (msg: WelcomeMsg) => void;
  /** Someone came into view (near enough: see shared/view.ts). */
  join: (p: PlayerInfo & { tr: Transform }) => void;
  leave: (id: string) => void;
  snap: (tr: Record<string, Transform>) => void;
  /** The whole temple, every 2 s: how many are here, and where (world x, z pairs, a few metres apart at best). */
  crowd: (present: number, dots: Float32Array) => void;
  seat: (seat: string, by: string | null) => void;
  seatDenied: (seat: string) => void;
  push: (wheel: string, by: string, speed: number) => void;
  gw: (wheel: string, state: GreatWheelState) => void;
  gwDo: (wheel: string, ev: 'board' | 'exit' | 'denied', opening: number, stair: number) => void;
  picked: (fruit: string, by: string) => void;
  strike: (inst: string, by: string) => void;
  wishAdded: (wish: Wish, mine?: boolean) => void;
  wishRemoved: (id: string) => void;
  wishUpdated: (wish: Wish) => void;
  blessing: (id: string, by: string | null, spot: number, prayers?: number) => void;
  /** You blessed a lamp a moment ago: the next in `wait` ms. */
  blessDenied: (id: string, wait: number) => void;
  /** `world`: your lantern that fills your place on that wall hangs in that world (a person's count across them all). */
  wishDenied: (reason: WishDenyReason, world?: number) => void;
  /** A prayer flag given to Garuda, and where it will hang. */
  flag: (line: number, slot: number, color: number, by: string) => void;
  /** A flag taken down (its month is over). */
  flagGone: (line: number, slot: number) => void;
  /** Your flag wasn't hung ('week': the weekly number reached; `next`: when one frees up). */
  flagDenied: (reason: Extract<ServerMsg, { t: 'flagDenied' }>['reason'], next?: number) => void;
  /** Prayer flags you may still hang this week, and when the next frees up if none. */
  flagsLeft: (left: number, next: number) => void;
  flagStation: (station: number, busy: boolean) => void;
  notice: (kind: 'update', inMs: number) => void;
  /** The server runs a newer build than this tab (or turned our version away): reload. */
  outdated: () => void;
  /** `meals`: what that deer has eaten today, this one counted (absent: an older server, which didn't count). */
  fed: (deer: string, by: string, fruit: Fruit, meals?: number) => void;
  /** That deer has eaten all it will today (your fruit is still yours). */
  deerFull: (deer: string) => void;
  pickDenied: (fruit: string, reason: 'gone' | 'full') => void;
  /** A plant's flowers picked (by `by`, who now carries a `flower`). */
  flowerPicked: (plant: string, flower: Flower, by: string) => void;
  flowerDenied: (plant: string, reason: 'gone' | 'full') => void;
  /** That needs an account (picking, planting, carrying, water, perfume). */
  needAccount: () => void;
  /** You've thrown away `n` crops today: a warning. And: your account has just been banned for it. */
  cropWarning: (n: number) => void;
  banned: () => void;
  /** The planted gardens (shared/garden.ts): a plot planted, changed, or (null) empty again. */
  plot: (p: string, plot: GardenPlot | null) => void;
  /** Someone (`by`) picked a plot's flower, or a fruit off its tree. */
  harvested: (p: string, seed: Seed, by: string) => void;
  /** The seeds you hold and the merit you've spent on seeds. */
  purse: (purse: Purse) => void;
  gardenDenied: (reason: Extract<ServerMsg, { t: 'gardenDenied' }>['reason'], wait?: number) => void;
  /** Others picked what you planted: so many flowers and fruit (`live`: just now; else all that waited for you). */
  gardenNews: (flowers: number, fruit: number, live: boolean) => void;
  /** The bowls of water you carry now (0 or 1); or none drawn, as you carry one already. */
  water: (n: number) => void;
  waterDenied: (reason: 'carrying') => void;
  /** A hall's chalices: how full (fifths), and how long till the next fifth goes (ms). */
  waterLevel: (hall: string, level: number, next: number) => void;
  /** Almonds in your hand now (0 or 1), and bottles of perfume you carry. */
  almond: (n: number) => void;
  perfume: (n: number, kinds: Flower[]) => void;
  /** A mortar in the perfume hut: who is at it (null: free). */
  mortar: (n: number, by: string | null) => void;
  /** Where your perfume stands: 0 nothing in the mortar, 1 the almond in, 2 the flower in too (`flower`: which went in). */
  perfumeStage: (stage: 0 | 1 | 2, flower?: Flower) => void;
  offered: (hall: string, offering: Offering, by: string) => void;
  offerDenied: (reason: Extract<ServerMsg, { t: 'offerDenied' }>['reason']) => void;
  /** Only part of your fruit was offered (the hall's daily limit): the rest stays with you. */
  offerPartial: (hall: string, offered: number, kept: number) => void;
  newDay: () => void;
  /** The temple is at its limit: we stay offline (and keep retrying until there's room). */
  full: () => void;
}

/**
 * WebSocket client. When the server is unreachable it falls back to offline mode and
 * answers requests locally, so the temple is always usable.
 */
/** This tab's own word for what it carries (made up once, kept for the tab): the server gives the hands back under it after a change of server, a reload or a deploy. */
function carryWord() {
  try {
    let w = sessionStorage.getItem('temple.carry');
    if (!w || !/^[A-Za-z0-9_-]{16,64}$/.test(w)) sessionStorage.setItem('temple.carry', (w = Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('')));
    return w;
  } catch {
    return undefined;
  }
}

export class NetClient {
  id = 'local';
  status: NetStatus = 'connecting';
  private ws: WebSocket | null = null;
  private handlers = new Map<keyof NetEvents, Function[]>();
  private retry = 1000;
  /** Which of the WORLDS to join (1-based): the socket's `?w=`. */
  private worldNo = 1;
  private hello: ClientMsg | null = null;
  private localSeq = 0;
  /** Away: the tab has been hidden a while, so we've let go of the connection (picked up again on return). */
  private asleep = false;
  private sleepTimer = 0;
  private retryTimer = 0;
  /** Those in view, by the number their moves come under. */
  private byN = new Map<number, string>();
  /** The welcome's packed part, unpacked, until the welcome itself comes. */
  private world: Pick<WelcomeMsg, 'wishes' | 'offerings'> | null = null;
  /** While it's being unpacked, what comes after it waits here (to be handled in order). */
  private waiting: (string | ArrayBuffer)[] | null = null;

  on<K extends keyof NetEvents>(ev: K, fn: NetEvents[K]) {
    if (!this.handlers.has(ev)) this.handlers.set(ev, []);
    this.handlers.get(ev)!.push(fn);
  }

  private emit<K extends keyof NetEvents>(ev: K, ...args: Parameters<NetEvents[K]>) {
    // (each listener on its own: one that throws mustn't keep the others, or the rest of the frame, from running)
    const call = (fn: Function) => { try { fn(...args); } catch (e) { console.error(`[net] '${String(ev)}' handler failed`, e); } };
    if (!import.meta.env.DEV) return void this.handlers.get(ev)?.forEach(call);
    const t0 = performance.now(); // (dev: a message that takes long to handle is reported, see game.ts's stall report)
    this.handlers.get(ev)?.forEach(call);
    const d = performance.now() - t0;
    if (d > 50) console.warn(`[stall] network '${String(ev)}' took ${d.toFixed(0)} ms`);
  }

  private setStatus(s: NetStatus) {
    this.status = s;
    this.emit('status', s);
  }

  connect(name: string, color: string) {
    this.hello = { t: 'hello', v: PROTOCOL_VERSION, name, color, gz: canUnpack, carry: carryWord() };
    this.open();
    // A tab left hidden (another tab, a minimised window, a locked phone) for 5 minutes lets go of its connection, so
    // it isn't sent everyone's movements for hours unseen (the server's bandwidth is limited); back on it, we rejoin
    // at once, where we were. A visible player is never let go, however still (meditating, listening to the chants).
    document.addEventListener('visibilitychange', () => {
      clearTimeout(this.sleepTimer);
      if (document.hidden) {
        this.sleepTimer = window.setTimeout(() => {
          if (!document.hidden) return;
          this.asleep = true;
          this.ws?.close(1000, 'away');
        }, 5 * 60_000);
      } else if (this.asleep) {
        this.asleep = false;
        this.retry = 1000;
        if (!this.ws) this.open();
      }
    });
  }

  /** Signed in or out: the socket read the cookie when it opened, so drop it and join again (as `name`, if given). */
  reconnect(name?: string, color?: string) {
    if (!this.hello) return; // not online yet (the entry screen): the first connect will carry the cookie
    if (name && this.hello.t === 'hello') this.hello = { ...this.hello, name, color: color ?? this.hello.color };
    this.retry = 50;
    if (this.ws) this.ws.close(1000, 'auth');
    else if (!this.asleep) this.open();
  }

  /** Another server: joined on the next connection, or at once (dropping this one) if we're online. A closed socket's retry picks it up. */
  setWorld(n: number) {
    n = Math.min(Math.max(Math.round(n) || 1, 1), WORLDS);
    if (n === this.worldNo) return;
    this.worldNo = n;
    if (this.ws) this.reconnect();
  }

  private open() {
    if (this.asleep) return; // (a reconnect already on its way finds us away: it waits for our return)
    // (one socket at a time: a retry still waiting is dropped, and any socket still open is let go; before, a reconnect
    // during the back-off opened a second one, which stayed in the temple as a ghost taking one of the 50 places)
    clearTimeout(this.retryTimer);
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      old.onclose = null;
      try { old.close(1000, 'replaced'); } catch { /* (already closing) */ }
    }
    const base = import.meta.env.VITE_WS_URL ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    const url = `${base}${base.includes('?') ? '&' : '?'}w=${this.worldNo}`; // (VITE_WS_URL may carry a query already)
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      return this.goOffline();
    }
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    this.byN.clear();
    this.world = null;
    this.waiting = null;
    ws.onopen = () => {
      this.retry = 1000;
      ws.send(JSON.stringify(this.hello));
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      if (this.waiting) this.waiting.push(e.data);
      else this.take(e.data, ws);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return; // (an old socket closing late: this one's state isn't its to touch)
      this.ws = null;
      this.waiting = null;
      this.goOffline();
      // turned away for our version: if the server's is newer, reload into it; if older (it's mid-deploy), just retry
      if (e.code === 4000 && Number(/^v(\d+)$/.exec(e.reason)?.[1] ?? 0) > PROTOCOL_VERSION) return this.emit('outdated');
      if (this.asleep) return; // (away: we'll reconnect when the tab is looked at again)
      this.retryTimer = window.setTimeout(() => this.open(), this.retry * (0.5 + Math.random())); // (spread out: after a deploy, everyone at once)
      this.retry = Math.min(this.retry * 2, 30_000);
    };
  }

  /** A frame: text (one message, or several in a list), or binary (moves, the crowd, the packed world: shared/view.ts). */
  private take(data: string | ArrayBuffer, ws: WebSocket) {
    if (typeof data === 'string') {
      let msg: ServerMsg | ServerMsg[];
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      for (const m of Array.isArray(msg) ? msg : [msg]) {
        try { this.handle(m); } catch (e) { console.error('[net] a message failed', m?.t, e); } // (the rest of the tick's still go)
      }
      return;
    }
    const kind = new Uint8Array(data, 0, Math.min(1, data.byteLength))[0];
    if (kind === BIN_SNAP || kind === BIN_TICK) {
      let from = 1;
      if (kind === BIN_TICK) { // (the tick's messages first: a 'join' before the moves that name them)
        const len = new DataView(data).getUint32(1, true);
        this.take(utf8.decode(new Uint8Array(data, 5, len)), ws);
        from = 5 + len;
      }
      const tr: Record<string, Transform> = {};
      try {
        readSnap(data, (n, t) => {
          const id = this.byN.get(n);
          if (id) tr[id] = t;
        }, from);
      } catch (e) { return void console.error('[net] a moves frame would not read', e); }
      this.emit('snap', tr);
    } else if (kind === BIN_CROWD) {
      let crowd: ReturnType<typeof readCrowd>;
      try { crowd = readCrowd(data); } catch (e) { return void console.error('[net] a crowd frame would not read', e); }
      this.emit('crowd', crowd.present, crowd.dots);
    } else if (kind === BIN_WORLD) {
      this.waiting = [];
      let failed = false;
      void unpack(data.slice(1))
        .then((w) => void (this.ws === ws && (this.world = w)), () => {
          // (rare: no lanterns or offerings would come at all) join again, asking for the welcome unpacked
          console.warn('[net] the packed welcome would not unpack: joining again without packing');
          failed = true;
          if (this.ws !== ws || this.hello?.t !== 'hello') return;
          this.hello = { ...this.hello, gz: false };
          this.retry = 50;
          ws.close(1000, 'unpack');
        })
        .finally(() => {
          if (this.ws !== ws || failed) return;
          const rest = this.waiting ?? [];
          this.waiting = null;
          for (let i = 0; i < rest.length; i++) {
            if (this.waiting) return void (this.waiting as (string | ArrayBuffer)[]).push(...rest.slice(i)); // (another pack: wait again)
            this.take(rest[i], ws);
          }
        });
    }
  }

  private goOffline() {
    if (this.status !== 'offline') {
      this.id = 'local';
      this.setStatus('offline');
    }
  }

  private handle(msg: ServerMsg) {
    switch (msg.t) {
      case 'welcome': {
        this.id = msg.id;
        const full: WelcomeMsg = { ...msg, wishes: msg.wishes ?? this.world?.wishes ?? [], offerings: msg.offerings ?? this.world?.offerings ?? {} };
        this.world = null;
        this.setStatus('online');
        return this.emit('welcome', full);
      }
      case 'join':
        this.byN.set(msg.player.n, msg.player.id);
        return this.emit('join', msg.player);
      case 'leave':
        for (const [n, id] of this.byN) if (id === msg.id) this.byN.delete(n);
        return this.emit('leave', msg.id);
      case 'seat': return this.emit('seat', msg.seat, msg.by);
      case 'seatDenied': return this.emit('seatDenied', msg.seat);
      case 'push': return this.emit('push', msg.wheel, msg.by, msg.speed);
      case 'gw': { const { t: _t, wheel, ...st } = msg; return this.emit('gw', wheel, st); }
      case 'gwDo': return this.emit('gwDo', msg.wheel, msg.ev, msg.ev === 'board' ? msg.opening : -1, msg.ev === 'board' ? msg.stair : -1);
      case 'picked': return this.emit('picked', msg.fruit, msg.by);
      case 'strike': return this.emit('strike', msg.inst, msg.by);
      case 'wishAdded': return this.emit('wishAdded', msg.wish, !!msg.mine);
      case 'wishRemoved': return this.emit('wishRemoved', msg.id);
      case 'wishUpdated': return this.emit('wishUpdated', msg.wish);
      case 'blessing': return this.emit('blessing', msg.id, msg.by, msg.spot, msg.prayers);
      case 'blessDenied': return this.emit('blessDenied', msg.id, msg.wait);
      case 'wishDenied': return this.emit('wishDenied', msg.reason, msg.world);
      case 'flag': return this.emit('flag', msg.line, msg.slot, msg.color, msg.by);
      case 'flagGone': return this.emit('flagGone', msg.line, msg.slot);
      case 'flagDenied': return this.emit('flagDenied', msg.reason, msg.next);
      case 'flagsLeft': return this.emit('flagsLeft', msg.left, msg.next);
      case 'flagStation': return this.emit('flagStation', msg.station, msg.busy);
      case 'notice': return this.emit('notice', msg.kind, msg.in);
      case 'fed': return this.emit('fed', msg.deer, msg.by, msg.fruit, msg.meals);
      case 'deerFull': return this.emit('deerFull', msg.deer);
      case 'pickDenied': return this.emit('pickDenied', msg.fruit, msg.reason);
      case 'flowerPicked': return this.emit('flowerPicked', msg.plant, msg.flower, msg.by);
      case 'flowerDenied': return this.emit('flowerDenied', msg.plant, msg.reason);
      case 'needAccount': return this.emit('needAccount');
      case 'cropWarning': return this.emit('cropWarning', msg.n);
      case 'banned': return this.emit('banned');
      case 'plot': return this.emit('plot', msg.p, msg.plot);
      case 'harvested': return this.emit('harvested', msg.p, msg.seed, msg.by);
      case 'purse': return this.emit('purse', msg.purse);
      case 'gardenDenied': return this.emit('gardenDenied', msg.reason, msg.wait);
      case 'gardenNews': return this.emit('gardenNews', msg.flowers, msg.fruit, msg.live === true);
      case 'water': return this.emit('water', msg.n);
      case 'waterDenied': return this.emit('waterDenied', msg.reason);
      case 'waterLevel': return this.emit('waterLevel', msg.hall, msg.level, msg.next);
      case 'almond': return this.emit('almond', msg.n);
      case 'perfume': return this.emit('perfume', msg.n, msg.kinds ?? []);
      case 'mortar': return this.emit('mortar', msg.n, msg.by);
      case 'perfumeStage': return this.emit('perfumeStage', msg.stage, msg.flower);
      case 'offered': return this.emit('offered', msg.hall, msg.offering, msg.by);
      case 'offerDenied': return this.emit('offerDenied', msg.reason);
      case 'offerPartial': return this.emit('offerPartial', msg.hall, msg.offered, msg.kept);
      case 'newDay': return this.emit('newDay');
      case 'full': this.emit('full'); break;
    }
  }

  private send(msg: ClientMsg) {
    if (this.status === 'online' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  /** False when not online yet (or any more): the caller should try again. */
  sendMove(tr: Transform) {
    return this.send({ t: 'move', tr });
  }

  requestSeat(seat: string | null, previous: string | null) {
    if (this.send({ t: 'seat', seat })) return;
    // Offline: grant locally
    if (seat) this.emit('seat', seat, this.id);
    else if (previous) this.emit('seat', previous, null);
  }

  /** The push is already applied locally; offline there's nothing else to do. */
  pushWheel(wheel: string) {
    this.send({ t: 'push', wheel });
  }

  /** The great prayer wheel: false when offline (the caller then runs the wheel itself). */
  /** Give a prayer flag to Garuda (false when offline: the caller places it itself). */
  flagHang(color: number, station = 0) {
    return this.send({ t: 'flagHang', color, station });
  }

  /** Your Garuda has hung your flag: the hut you gave it at is free for the next. */
  flagDone(station: number) {
    return this.send({ t: 'flagDone', station });
  }

  gwJoin(wheel: string, stair: number) {
    return this.send({ t: 'gw', wheel, op: 'join', stair });
  }

  gwPress(wheel: string) {
    return this.send({ t: 'gw', wheel, op: 'press' });
  }

  gwLeave(wheel: string) {
    return this.send({ t: 'gw', wheel, op: 'leave' });
  }

  /** Already played locally; the server relays it to everyone else. */
  strike(inst: string) {
    this.send({ t: 'strike', inst });
  }

  /** Offline the lantern goes up locally (lost on reload). */
  hangWish(title: string, text: string, color: number, name: string, slot: number, board: WishBoard = 'garden', side?: number, anon = false, hidden = false) {
    if (!this.send({ t: 'wish', title, text, color, board, side, slot, anon, hidden })) {
      this.emit('wishAdded', { id: `l${++this.localSeq}`, board, slot, title, text, color, name: anon ? '' : name, at: Date.now(), ...(anon ? { anon: true as const } : {}), ...(hidden ? { hidden: true as const } : {}) }, true);
    }
  }

  /** Change title, wish text, light colour or privacy (the name, the words) on a lantern you hung (offline: applied locally). */
  editWish(id: string, title: string, text: string, color: number, prev: Wish, anon = !!prev.anon, hidden = !!prev.hidden) {
    if (!this.send({ t: 'wishEdit', id, title, text, color, anon, hidden })) {
      const { anon: _a, hidden: _h, ...rest } = prev;
      this.emit('wishUpdated', { ...rest, title, text, color, ...(anon ? { anon: true as const, name: '' } : {}), ...(hidden ? { hidden: true as const } : {}) });
    }
  }

  /** Take down a lantern you hung, for good (offline: removed locally). */
  deleteWish(id: string) {
    if (!this.send({ t: 'wishDelete', id })) this.emit('wishRemoved', id);
  }

  /** Flag a lantern as unkind (the server takes it down after enough different people do). */
  /** Take a lantern down to bless it, or (done) hang it back. False when offline. */
  bless(id: string, done = false) {
    return this.send({ t: 'bless', id, done });
  }

  reportWish(id: string) {
    this.send({ t: 'report', id });
  }

  feedDeer(deer: string, fruit: Fruit) {
    if (!this.send({ t: 'feed', deer, fruit })) this.emit('fed', deer, this.id, fruit);
  }

  /** Callers check inventory space first; offline the pick is granted locally. */
  pickFruit(fruit: string) {
    if (!this.send({ t: 'pick', fruit })) this.emit('picked', fruit, this.id);
  }

  offerIncense(hall: string) {
    if (!this.send({ t: 'offer', hall, kind: 'incense' })) this.emit('offered', hall, { id: `l${++this.localSeq}`, kind: 'incense', ago: 0 }, this.id);
  }

  /** Offer the whole basket. */
  offerFruits(hall: string, fruits: Fruit[], side?: -1 | 1) {
    if (!this.send({ t: 'offer', hall, kind: 'fruit', fruits, side })) for (const fruit of fruits) this.emit('offered', hall, { id: `l${++this.localSeq}`, kind: 'fruit', fruit, side, ago: 0 }, this.id);
  }

  /** The planted gardens: buy seeds, plant one, pick what's grown (all the server's to grant: offline, 'busy'). */
  seedBuy(seed: Seed, n: number, merit: number) {
    if (!this.send({ t: 'seedBuy', seed, n, merit })) this.emit('gardenDenied', 'busy');
  }
  plant(plot: string, seed: Seed) {
    if (!this.send({ t: 'plant', plot, seed })) this.emit('gardenDenied', 'busy');
  }
  harvest(plot: string) {
    if (!this.send({ t: 'harvest', plot })) this.emit('gardenDenied', 'busy');
  }
  /** Put down for good one thing you carry (the inventory's discard). */
  discard(what: 'fruit' | 'flower' | 'almond' | 'perfume' | 'seed', kind?: string) {
    this.send({ t: 'discard', what, kind });
  }
  gardenAck(flowers: number, fruit: number) {
    this.send({ t: 'gardenAck', flowers, fruit });
  }

  /** Callers check what's carried first; offline the pick is granted locally. */
  pickFlower(plant: string, flower: Flower) {
    if (!this.send({ t: 'pickFlower', plant, flower })) this.emit('flowerPicked', plant, flower, this.id);
  }

  /** Flowers into a hall's vases (callers send no more than there are free vases). */
  offerFlowers(hall: string, flowers: Flower[]) {
    if (!this.send({ t: 'offer', hall, kind: 'flower', flowers })) for (const flower of flowers) this.emit('offered', hall, { id: `l${++this.localSeq}`, kind: 'flower', flower, ago: 0 }, this.id);
  }

  /** A bowl of water from the release pond (offline: granted locally). */
  drawWater() {
    if (!this.send({ t: 'drawWater' })) this.emit('water', (this.localJugs = Math.min(WATER_CARRY_MAX, this.localJugs + 1)));
  }

  pourWater() {
    if (!this.send({ t: 'pourWater' })) this.emit('water', (this.localJugs = Math.max(0, this.localJugs - 1)));
  }

  /** The jug of water you carry, poured into a hall's seven chalices (each a fifth fuller). */
  offerWater(hall: string) {
    if (this.send({ t: 'offer', hall, kind: 'water' })) return;
    // (no server: the level is kept here, and doesn't evaporate)
    const level = Math.min(WATER_FIFTHS, (this.localWater.get(hall) ?? 0) + 1);
    this.localWater.set(hall, level);
    this.emit('offered', hall, { id: `l${++this.localSeq}`, kind: 'water', ago: 0 }, this.id);
    this.emit('waterLevel', hall, level, WATER_DROP_MS);
    this.emit('water', 0);
  }
  private localWater = new Map<string, number>();

  // ---- perfume: an almond off the trees, a mortar in the hut, the steps of making it, a bottle onto a hall's trays.
  // (With no server, what you hold and where the perfume stands are kept here, by the same rules.)
  private localJugs = 0;
  private local = { almond: 0, perfume: 0, stage: 0 as 0 | 1 | 2, flower: 'peony' as Flower, kinds: [] as Flower[] };

  pickAlmond() {
    if (this.send({ t: 'pickAlmond' })) return;
    this.local.almond = Math.min(ALMOND_MAX, this.local.almond + 1);
    this.emit('almond', this.local.almond);
  }

  /** Step up to mortar `n` (`on`), or leave it. */
  mortar(n: number, on: boolean) {
    if (this.send({ t: 'mortar', n, on })) return;
    this.local.stage = 0;
    this.emit('mortar', n, on ? this.id : null);
    if (on) this.emit('perfumeStage', 0);
  }

  /** A step of making perfume at your mortar: the almond in, a flower in, the bottle taken, or starting over (what's in is lost). */
  perfumeStep(step: 'almond' | 'flower' | 'bottle' | 'reset', flower?: Flower) {
    if (this.send({ t: 'perfume', step, flower })) return;
    const l = this.local;
    if (step === 'reset') l.stage = 0;
    else if (step === 'almond' && l.stage === 0 && l.almond > 0) (l.almond--, (l.stage = 1), this.emit('almond', l.almond));
    else if (step === 'flower' && l.stage === 1 && flower) return void ((l.stage = 2), (l.flower = flower), this.emit('perfumeStage', 2, flower));
    else if (step === 'bottle' && l.stage === 2 && l.perfume < PERFUME_CARRY_MAX) (l.perfume++, l.kinds.push(l.flower), (l.stage = 0), this.emit('perfume', l.perfume, [...l.kinds]));
    this.emit('perfumeStage', l.stage);
  }

  /** A bottle of the perfume you carry, onto a hall's trays. */
  offerPerfume(hall: string, flower?: Flower) {
    if (this.send({ t: 'offer', hall, kind: 'perfume', flower })) return;
    if (this.local.perfume < 1) return this.emit('offerDenied', 'noPerfume');
    this.local.perfume--;
    this.emit('offered', hall, { id: `l${++this.localSeq}`, kind: 'perfume', flower: this.local.kinds.shift(), ago: 0 }, this.id);
    this.emit('perfume', this.local.perfume, [...this.local.kinds]);
  }
}
