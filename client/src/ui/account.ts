import type { AccountPublic } from '../../../shared/protocol';
import { MUSIC_FIX, isTouchDevice, saveSettings, settings, onSettingsSaved } from '../config/settings';
import { getLocale, t, type I18nKey } from '../i18n';
import { apiFetch, apiUrl } from '../net/apiOrigin';
import { h } from './dom';

/**
 * Optional sign-in (Google, or email + password). The session is an HttpOnly cookie the server sets; here we keep the
 * account's public side, fold it into the local settings, and save changes back (debounced) while signed in.
 * Guests are untouched: everything works without an account except hanging a wish.
 */
export type AuthChange = 'init' | 'in' | 'out' | 'update';

type Listener = (acc: AccountPublic | null, kind: AuthChange) => void;
const listeners = new Set<Listener>();
let current: AccountPublic | null = null;
let googleId: string | null | undefined; // undefined: not asked yet
let turnstileKey: string | null = null; // Cloudflare Turnstile's site key, when the server checks it (sign-up, forgot)
/** The robot check's outcome for a request: its token, or none, and `unavailable` when it couldn't run here at all. */
type Human = { token: string; unavailable?: boolean };
let refreshing: Promise<void> | null = null;
let refreshTries = 0;

/** In-app browsers (WeChat, QQ, Weibo, DingTalk, Alipay, Feishu, Douyin, Xiaohongshu, Facebook, Instagram, LINE,
 * KakaoTalk, Naver, Zalo, Threads, the Google app, X, LinkedIn, Snapchat, Discord, Telegram, TikTok, Pinterest…), and the
 * temple added to a phone's home screen (its popup opens in a browser apart, with no way back): Google's sign-in popup
 * can't hand its result back to the page there and is left white, so Google's button takes the whole page there and
 * back instead (see googleReturn in server/src/auth.ts). */
const IN_APP = /MicroMessenger|WeChat|\bQQ\/|Weibo|DingTalk|AlipayClient|Lark\/|Feishu|aweme|BytedanceWebview|XiaoHongShu|baiduboxapp|FBAN|FBAV|Instagram|\bLine\/|KAKAOTALK|NAVER\(inapp|Zalo|Barcelona|\bGSA\/|Twitter|LinkedInApp|Snapchat|Discord|Telegram|musical_ly|Pinterest/i.test(navigator.userAgent)
  || (navigator as { standalone?: boolean }).standalone === true || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);
/** Google's sign-in as a whole-page trip: in those, and on every phone. In Safari on an iPhone too the popup, a tab of
 * its own, was left white once the account was picked, and nobody signed in (2026-12-08); the trip there and back
 * always comes home (the page loads again, signed in). Computers keep the popup. */
const WHOLE_PAGE = IN_APP || isTouchDevice;
const GSI_RETURN = 'temple.gsi', GSI_NONCE = 'temple.gsiNonce'; // (the server's GOOGLE_RETURN_KEY; the nonce we made)

const emit = (kind: AuthChange) => listeners.forEach((fn) => fn(current, kind));

async function api(method: string, path: string, body?: unknown, keepalive = false): Promise<{ status: number; data: Record<string, unknown> }> {
  try {
    const r = await apiFetch(path, {
      method,
      keepalive, // (a save as the page goes: it still reaches the server)
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data: Record<string, unknown> = {};
    try { data = await r.json(); } catch { /* empty body */ }
    return { status: r.status, data };
  } catch {
    return { status: 0, data: { error: 'network' } };
  }
}

/** Settings kept on the account: not the device's graphics choices, nor the fields the account holds itself. */
const LOCAL_ONLY = new Set(['name', 'color', 'merit', 'graphics', 'autoLow', 'autoMedium', 'autoHigh', 'showFps', 'showAvatar', 'fpsCap', 'fpsCapChosen', 'world']);

/** Take the account's name, robe, settings and merit over the local ones (a guest's merit is carried over if the account has none). */
function adopt(acc: AccountPublic) {
  applying = true;
  if (acc.name) settings.name = acc.name;
  if (acc.color) settings.color = acc.color;
  const s = acc.settings;
  if (s && typeof s === 'object') {
    const rec = settings as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(s)) if (!LOCAL_ONLY.has(k) && k in settings && typeof v === typeof rec[k]) rec[k] = v;
    if (typeof s.lang === 'string') settings.langChosen = true;
    if (s.musicFix !== MUSIC_FIX) (settings.musicOn = true), (settings.musicFix = MUSIC_FIX); // (its copy from before: the music on again, once; settings.ts)
  }
  const carry = acc.merit === 0 && settings.merit > 0;
  if (!carry) settings.merit = acc.merit;
  saveSettings();
  applying = false;
  if (carry) pending.merit = settings.merit, schedule(true);
}

let applying = false;
let timer = 0;
let pending: { merit?: number } = {};
let lastSent = '';

function snapshot() {
  const rec = settings as unknown as Record<string, unknown>;
  const prefs: Record<string, unknown> = {};
  for (const k of Object.keys(rec)) if (!LOCAL_ONLY.has(k)) prefs[k] = rec[k];
  const body: Record<string, unknown> = { settings: prefs, merit: settings.merit, color: settings.color };
  if (current?.progress) body.progress = current.progress; // (replaced whole on the server: ours carries every increment so far)
  if (settings.name.trim()) body.name = settings.name;
  return body;
}

/** Saved 3 s after a change, but no more than once in SAVE_GAP_MS (merit comes in all the time: with a thousand people
 * signed in, every few seconds each was a great many writes); and as the page is hidden or closed. */
const SAVE_GAP_MS = 30_000;
let savedAt = 0, forcing = false;
function schedule(force = false) {
  if (!current) return;
  forcing ||= force;
  if (timer) return; // (one is coming: it takes this change with it)
  timer = window.setTimeout(() => {
    timer = 0;
    const f = forcing;
    forcing = false;
    void flush(f);
  }, Math.max(3000, savedAt + SAVE_GAP_MS - Date.now()));
}

async function flush(force = false, leaving = false) {
  if (!current) return;
  const body = snapshot();
  const key = JSON.stringify(body);
  if (!force && key === lastSent) return;
  lastSent = key;
  savedAt = Date.now();
  const keep = current.progress; // (the server's answer is older than increments made while it was on its way)
  const r = await api('PUT', '/api/account', body, leaving);
  if (r.status === 401) {
    current = null; // the session ended: carry on as a guest
    emit('out');
  } else if (r.status === 0 || r.status === 429 || r.status >= 500) {
    // not saved (offline for a moment, the server restarting or busy): it isn't sent yet, so it goes again in a while
    // (unless a newer save has gone since, carrying it)
    if (lastSent === key) lastSent = '';
    if (!leaving) schedule();
  } else if (r.data.account) {
    current = r.data.account as AccountPublic;
    if (keep) current.progress = keep;
  }
}

onSettingsSaved(() => {
  if (!applying && current) schedule();
});
/** What's waiting goes now: the page is being closed, or hidden (a phone switching apps may never come back to it). */
function flushNow() {
  if (!current || !timer) return;
  clearTimeout(timer);
  timer = 0;
  const f = forcing;
  forcing = false;
  void flush(f, true);
}
addEventListener('pagehide', flushNow);
document.addEventListener('visibilitychange', () => document.hidden && flushNow());

/**
 * The mail buttons' cooldown (a reset link, the confirmation again): once one is sent, a minute before the next, its
 * seconds shown on the button (asked). Kept in the browser's storage, so closing the card or reloading doesn't end it.
 */
type MailKind = 'forgot' | 'resend';
const MAIL_COOLDOWN_MS = 60_000;
const cooldownKey = (k: MailKind) => `temple.mailSent.${k}`;
function cooldownLeft(k: MailKind) {
  try { return Math.max(0, Number(localStorage.getItem(cooldownKey(k)) || 0) + MAIL_COOLDOWN_MS - Date.now()); } catch { return 0; }
}
function startCooldown(k: MailKind) {
  try { localStorage.setItem(cooldownKey(k), String(Date.now())); } catch { /* (no storage: the server's own limits only) */ }
}
const cooldownTimers = new WeakMap<HTMLButtonElement, number>();
/** `btn` shows the cooldown: disabled, its label with the seconds left, till it's over; then itself again. `still`: whether
 * the button is still that mail's (the sign-in card's one button is also "Sign in"): no longer, and it's left alone. */
function showCooldown(btn: HTMLButtonElement, k: MailKind, label: I18nKey, still: () => boolean = () => true) {
  clearTimeout(cooldownTimers.get(btn));
  let first = true;
  const step = () => {
    const left = cooldownLeft(k), gone = !first && !btn.isConnected;
    first = false;
    if (gone || !still()) return;
    if (left <= 0) { btn.disabled = false; btn.textContent = t(label); return; }
    btn.disabled = true;
    btn.textContent = `${t(label)} (${Math.ceil(left / 1000)})`;
    cooldownTimers.set(btn, window.setTimeout(step, (left % 1000) + 30));
  };
  step();
}

export const account = {
  get current() { return current; },
  onChange(fn: Listener) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /** Ask the server who we are (once at the start). */
  refresh() {
    refreshing ??= (async () => {
      const r = await api('GET', '/api/auth/me');
      if (r.status === 0 || r.status >= 500) { // (couldn't ask: offline a moment, the server restarting. Not "a guest":
        refreshing = null; // asked again shortly. Before, the whole visit was a guest's, and its merit lost later)
        if (++refreshTries <= 5) setTimeout(() => void account.refresh(), 3000 * refreshTries);
        return;
      }
      let acc = (r.data.account as AccountPublic | null | undefined) ?? null;
      // Localhost: auto sign in as a verified dummy (POST /api/auth/dev) so 点灯 works without real mail.
      // (the dev build only, never the built page; `?guest` in the address: stay a guest, to see what guests see)
      if (!acc && import.meta.env.DEV && /^(localhost|127\.0\.0\.1)$/i.test(location.hostname) && !/[?&]guest\b/.test(location.search)) {
        const d = await api('POST', '/api/auth/dev');
        if (d.status === 200) acc = (d.data.account as AccountPublic | null | undefined) ?? null;
        else refreshing = null; // (dev login failed: allow another try after reload / HMR)
      }
      if (acc) {
        current = acc;
        adopt(acc);
        lastSent = JSON.stringify(snapshot());
        emit('init');
      }
    })();
    return refreshing;
  },
  /** The game's socket keeps coming in as a guest's though this page is signed in: ask the server again. Signed out
   * there (another tab signed out, a password reset): signed out here too, so the page says so instead of acting signed in. */
  async recheck() {
    if (!current) return;
    const r = await api('GET', '/api/auth/me');
    if (r.status !== 200 || !current || r.data.account) return;
    clearTimeout(timer);
    timer = 0;
    current = null;
    emit('out');
  },
  async signIn(email: string, password: string) {
    return finish(await api('POST', '/api/auth/login', { email, password }));
  },
  async signUp(email: string, password: string, name: string, human: Human = { token: '' }) {
    return finish(await api('POST', '/api/auth/signup', { email, password, name, lang: getLocale(), turnstile: human.token, noCheck: human.unavailable || undefined }));
  },
  async google(credential: string) {
    return finish(await api('POST', '/api/auth/google', { credential }));
  },
  /** Signed in with a password account whose email is not confirmed yet. */
  get unverified() { return !!current && (current as AccountPublic & { verified?: boolean }).verified === false; },
  /** Email the confirmation link again; shows the outcome as a notice. Returns an error code or null. */
  async resend(): Promise<string | null> {
    if (cooldownLeft('resend') > 0) return 'slow';
    const r = await api('POST', '/api/auth/resend', { lang: getLocale() });
    const code = r.status === 200 ? null : typeof r.data.error === 'string' ? r.data.error : r.status === 0 ? 'network' : 'generic';
    if (!code) startCooldown('resend');
    notice(t(code ? (ERR[code] ?? 'account.err.generic') : 'account.resent'));
    return code;
  },
  /** A "send the confirmation again" button (class `cls`), its minute's cooldown shown on it. */
  resendButton(cls: string): HTMLButtonElement {
    const b = h('button', { class: cls, type: 'button', i18n: 'account.resend' });
    b.addEventListener('click', () => {
      b.disabled = true;
      void account.resend().then(() => showCooldown(b, 'resend', 'account.resend'));
    });
    showCooldown(b, 'resend', 'account.resend');
    return b;
  },
  async forgot(email: string, human: Human = { token: '' }): Promise<string | null> {
    const r = await api('POST', '/api/auth/forgot', { email, lang: getLocale(), turnstile: human.token, noCheck: human.unavailable || undefined });
    return r.status === 200 ? null : typeof r.data.error === 'string' ? r.data.error : r.status === 0 ? 'network' : 'generic';
  },
  /** Handle ?verify= / ?reset= in the address bar, or a return from Google's whole-page sign-in (once, on load). */
  async handleLink() {
    await googleReturn();
    const q = new URLSearchParams(location.search);
    const v = q.get('verify'), rs = q.get('reset');
    if (!v && !rs) return;
    q.delete('verify'); q.delete('reset');
    history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
    if (v) {
      const r = await api('POST', '/api/auth/verify', { token: v });
      const acc = r.data.account as AccountPublic | undefined;
      if (r.status === 200 && acc) { current = acc; adopt(acc); emit('update'); }
      // (a link opened again, for an address confirmed by now: confirmed, and, unless signed in here, sign in to go on)
      const confirmed = r.status === 200 || (await account.refresh().then(() => !!(account.current as { verified?: boolean } | null)?.verified, () => false));
      const signInHere = r.status === 200 && r.data.already === true && !account.current;
      notice(t(signInHere ? 'account.alreadyVerified' : confirmed ? 'account.verified' : 'account.verifyExpired'), 9000);
    } else if (rs) openReset(rs);
  },
  async signOut() {
    if (current && timer) { // (what's waiting to be saved goes first: the last half-minute's merit isn't lost)
      clearTimeout(timer);
      timer = 0;
      const f = forcing;
      forcing = false;
      await flush(f);
    }
    await api('POST', '/api/auth/logout');
    clearTimeout(timer);
    timer = 0; // (or the next account's saves would wait on it for good)
    current = null;
    emit('out');
  },
  /** Tally `n` under a progress key (e.g. `merit.flag`) on the account; saved with the next save. Guests aren't tallied. */
  addProgress(key: string, n: number) {
    if (!current) return;
    current.progress ??= {};
    current.progress[key] = (current.progress[key] ?? 0) + n;
  },
  /** Runs just before Google's whole-page sign-in leaves the page (the game keeps where you stand, to come back to it). */
  beforeLeave: null as (() => void) | null,
  /** Merge fields into the account (debounced). Settings, name, robe and merit are picked up on their own from saveSettings. */
  save() { schedule(); },
  /** The sign-in card. `note`: a line above the form (e.g. "Sign in to hang a wish"). `onDone` runs once signed in. */
  openPanel(opts: { note?: I18nKey; onDone?: () => void } = {}) {
    openPanel(opts);
  },
};

/** Back from Google's whole-page sign-in: the credential Google posted (handed over by the server in sessionStorage)
 * counts only if it carries the nonce this browser made before it left, so no other site can post one of its own. */
async function googleReturn() {
  let cred: string | null = null, nonce: string | null = null;
  try {
    cred = sessionStorage.getItem(GSI_RETURN);
    sessionStorage.removeItem(GSI_RETURN);
    nonce = cred && localStorage.getItem(GSI_NONCE);
    if (cred) localStorage.removeItem(GSI_NONCE);
  } catch { /* (no storage: nothing came back) */ }
  if (!cred) return;
  let carried: unknown;
  try { carried = JSON.parse(atob(cred.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).nonce; } catch { /* (below) */ }
  if (!nonce || carried !== nonce) return notice(t('account.err.generic'));
  const code = await account.google(cred);
  notice(code ? t((code !== 'invalid' && ERR[code]) || 'account.err.generic') : t('account.signedInAs', { name: current?.name ?? '' })); // ('invalid' reads "wrong email or password")
}

function finish(r: { status: number; data: Record<string, unknown> }): string | null {
  const acc = r.data.account as AccountPublic | undefined;
  if (r.status === 200 && acc) {
    current = acc;
    adopt(acc);
    lastSent = JSON.stringify(snapshot());
    emit('in');
    return null;
  }
  return typeof r.data.error === 'string' ? r.data.error : r.status === 0 ? 'network' : 'generic';
}

const ERR: Record<string, I18nKey> = {
  banned: 'account.err.banned', email: 'account.err.email', password: 'account.err.password', name: 'account.err.name', taken: 'account.err.taken',
  slow: 'account.err.slow', bot: 'account.err.bot', expired: 'account.resetExpired', invalid: 'account.err.invalid', off: 'account.err.off', network: 'account.err.network', generic: 'account.err.generic',
};

async function googleConfig() {
  if (googleId === undefined) {
    const r = await api('GET', '/api/auth/config');
    googleId = typeof r.data.google === 'string' ? r.data.google : null;
    turnstileKey = typeof r.data.turnstile === 'string' ? r.data.turnstile : null;
  }
  return googleId;
}

let gsi: Promise<void> | null = null;
function loadGsi() {
  gsi ??= new Promise<void>((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => res();
    s.onerror = () => { gsi = null; rej(new Error('gsi')); };
    document.head.append(s);
  });
  return gsi;
}

type Turnstile = { render(el: HTMLElement, o: Record<string, unknown>): string; getResponse(id: string): string | undefined; reset(id: string): void };
let tsLib: Promise<Turnstile> | null = null;
function loadTurnstile() {
  tsLib ??= new Promise<Turnstile>((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => { const ts = (window as unknown as { turnstile?: Turnstile }).turnstile; if (ts) res(ts); else rej(new Error('turnstile')); };
    s.onerror = () => { tsLib = null; rej(new Error('turnstile')); };
    document.head.append(s);
  });
  return tsLib;
}

/** A small card in the middle of the screen that fades by itself. */
function notice(msg: string, ms = 6000) {
  const el = h('div', { class: 'account-notice', role: 'status' }, msg);
  (document.getElementById('ui') ?? document.body).append(el);
  setTimeout(() => el.remove(), ms);
  el.addEventListener('click', () => el.remove());
}

function openReset(token: string) {
  open?.remove();
  const pw = h('input', { class: 'wish-input', type: 'password', placeholder: t('account.resetNew'), autocomplete: 'new-password' }) as HTMLInputElement;
  const eye = h('button', { class: 'pill-btn account-eye', type: 'button', i18n: 'account.show' });
  eye.addEventListener('click', () => {
    const show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    eye.textContent = t(show ? 'account.hide' : 'account.show');
    eye.dataset.i18n = show ? 'account.hide' : 'account.show';
  });
  const err = h('div', { class: 'account-err hidden', role: 'alert' });
  const save = h('button', { class: 'primary-btn', type: 'button', i18n: 'account.resetSave' }) as HTMLButtonElement;
  const close = () => { overlay.remove(); if (open === overlay) open = null; };
  const go = async () => {
    if (pw.value.length < 8) { err.textContent = t('account.err.password'); err.classList.remove('hidden'); return; }
    save.disabled = true;
    const r = await api('POST', '/api/auth/reset', { token, password: pw.value });
    save.disabled = false;
    const code = finish(r);
    if (!code) { close(); notice(t('account.resetDone')); return; }
    err.textContent = t(code === 'expired' ? 'account.resetExpired' : (ERR[code] ?? 'account.err.generic'));
    err.classList.remove('hidden');
  };
  save.addEventListener('click', () => void go());
  pw.addEventListener('keydown', (ev) => ev.key === 'Enter' && void go());
  const card = h('div', { class: 'wish-card account-card' },
    h('div', { class: 'wish-heading', i18n: 'account.resetTitle' }),
    h('div', { class: 'account-pw' }, pw, eye), err,
    h('div', { class: 'wish-actions' }, h('button', { class: 'pill-btn', type: 'button', i18n: 'wish.close', onclick: close }), save));
  const overlay = h('div', { class: 'wish-overlay account-overlay' }, card);
  open = overlay;
  (document.getElementById('ui') ?? document.body).append(overlay);
  pw.focus({ preventScroll: true });
}

let open: HTMLElement | null = null;

function openPanel(opts: { note?: I18nKey; onDone?: () => void }) {
  open?.remove();
  let mode: 'in' | 'up' = 'in';
  let busy = false;
  const input = (type: string, key: I18nKey, ac: string) => {
    const el = h('input', { class: 'wish-input', type, placeholder: t(key), autocomplete: ac, 'data-i18n-placeholder': key }) as HTMLInputElement;
    return el;
  };
  const name = input('text', 'account.name', 'nickname');
  name.maxLength = 20;
  const email = input('email', 'account.email', 'email');
  email.inputMode = 'email';
  email.autocapitalize = 'off';
  const pw = input('password', 'account.password', 'current-password');
  const eye = h('button', { class: 'pill-btn account-eye', type: 'button', i18n: 'account.show' });
  eye.addEventListener('click', () => {
    const show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    eye.textContent = t(show ? 'account.hide' : 'account.show');
    eye.dataset.i18n = show ? 'account.hide' : 'account.show';
  });
  const err = h('div', { class: 'account-err hidden', role: 'alert' });
  const showErr = (code: string | null) => {
    err.classList.toggle('hidden', !code);
    err.textContent = code ? t(ERR[code] ?? 'account.err.generic') : '';
  };
  // Turnstile (when the server asks for it): unseen unless it wants a click; its token goes with sign-up and "forgot"
  const tbox = h('div', { class: 'account-turnstile' });
  let tsWidget: { ts: Turnstile; id: string } | null = null;
  let tsNeedsTick = false; // (it's showing its "verify you are human" box, waiting for a tick)
  let tsMode: 'wait' | 'off' | 'failed' = 'wait'; // (off: the server doesn't check; failed: it couldn't load or run here)
  const tickNote = (on: boolean) => {
    if (on) msg.textContent = t('account.tickFirst');
    if (on || msg.textContent === t('account.tickFirst')) msg.classList.toggle('hidden', !on);
  };
  /** A fresh token, or '' when there's no check or none came. Mostly it comes by itself within seconds; when the check
   * wants its box ticked, that's said here and waited for (two minutes at most), going on by itself once it is: before,
   * pressing Create account without ticking gave up after 10 s with "couldn't confirm you're not a robot". */
  const humanToken = async (): Promise<Human> => {
    for (let i = 0; i < 480 && overlay.isConnected; i++) {
      if (tsMode === 'off') return { token: '' };
      const tok = tsWidget?.ts.getResponse(tsWidget.id);
      if (tok) return tickNote(false), { token: tok };
      if (tsMode === 'failed') break;
      if (tsNeedsTick) tickNote(true), (i = 0); // (ticking can take a while: the 10 s below count from the tick)
      else if (i >= 40) break; // (10 s, and neither a token nor a box to tick: it isn't working here)
      await new Promise((r) => setTimeout(r, 250));
    }
    tickNote(false);
    // It couldn't run here (WeChat's browser, often; or Cloudflare out of reach): the server lets a few such through.
    // Not when its box is showing, unticked: that one's the person's to do.
    return tsNeedsTick && tsMode !== 'failed' ? { token: '' } : { token: '', unavailable: true };
  };
  const freshToken = () => { if (tsWidget) tsWidget.ts.reset(tsWidget.id); }; // (each token is good once)
  const forgot = h('div', { class: 'account-forgot' }, h('button', { class: 'account-link', type: 'button', i18n: 'account.forgot' }));
  const msg = h('div', { class: 'account-msg hidden', role: 'status' });
  const backBtn = h('button', { class: 'pill-btn hidden', type: 'button', i18n: 'account.back' });
  let forgetting = false;
  const setForgot = (on: boolean) => {
    forgetting = on;
    msg.classList.add('hidden');
    for (const el of [pw.parentElement!, forgot, tabs]) el.classList.toggle('hidden', on);
    name.classList.toggle('hidden', on || mode === 'in');
    backBtn.classList.toggle('hidden', !on);
    closeBtn.classList.toggle('hidden', on);
    const k: I18nKey = on ? 'account.forgotTitle' : mode === 'in' ? 'account.signIn' : 'account.create';
    const k2: I18nKey = on ? 'account.forgotSend' : k;
    heading.dataset.i18n = k; heading.textContent = t(k);
    submit.dataset.i18n = k2; submit.textContent = t(k2);
    submit.disabled = busy;
    if (on) showCooldown(submit, 'forgot', 'account.forgotSend', () => forgetting); // (a link sent within the minute)
    showErr(null);
  };
  forgot.firstElementChild!.addEventListener('click', () => setForgot(true));
  backBtn.addEventListener('click', () => setForgot(false));
  const tabIn = h('button', { class: 'seg-btn active', type: 'button', i18n: 'account.signIn' });
  const tabUp = h('button', { class: 'seg-btn', type: 'button', i18n: 'account.create' });
  const heading = h('div', { class: 'wish-heading', i18n: 'account.signIn' });
  const submit = h('button', { class: 'primary-btn', type: 'button', i18n: 'account.signIn' });
  const setMode = (m: 'in' | 'up') => {
    mode = m;
    tabIn.classList.toggle('active', m === 'in');
    tabUp.classList.toggle('active', m === 'up');
    name.classList.toggle('hidden', m === 'in');
    forgot.classList.toggle('hidden', m === 'up');
    pw.autocomplete = m === 'in' ? 'current-password' : 'new-password';
    const k: I18nKey = m === 'in' ? 'account.signIn' : 'account.create';
    for (const el of [heading, submit]) { el.dataset.i18n = k; el.textContent = t(k); }
    showErr(null);
  };
  const tabs = h('div', { class: 'seg account-tabs' }, tabIn, tabUp);
  tabIn.addEventListener('click', () => setMode('in'));
  tabUp.addEventListener('click', () => setMode('up'));
  setMode('in');

  const close = () => { overlay.remove(); if (open === overlay) open = null; };
  const closeBtn = h('button', { class: 'pill-btn', type: 'button', i18n: 'wish.close', onclick: close });
  const resendBtn = account.resendButton('account-link hidden');
  const done = () => { close(); opts.onDone?.(); };
  const go = async () => {
    if (busy) return;
    const e = email.value.trim(), p = pw.value, n = name.value.trim();
    if (!/^\S+@\S+\.\S+$/.test(e)) return showErr('email');
    if (forgetting) {
      busy = true; submit.disabled = true; showErr(null);
      const c = await account.forgot(e, await humanToken());
      freshToken();
      busy = false; submit.disabled = false;
      if (c) return showErr(c);
      startCooldown('forgot');
      if (forgetting) showCooldown(submit, 'forgot', 'account.forgotSend', () => forgetting);
      msg.textContent = t('account.forgotSent'); msg.classList.remove('hidden');
      return;
    }
    if (mode === 'up' && p.length < 8) return showErr('password');
    if (mode === 'up' && !n) return showErr('name');
    if (!p) return showErr('invalid');
    busy = true;
    submit.disabled = true;
    showErr(null);
    const code = mode === 'in' ? await account.signIn(e, p) : await account.signUp(e, p, n, await humanToken());
    if (mode === 'up') freshToken();
    busy = false;
    submit.disabled = false;
    if (code) return showErr(code);
    if (mode === 'up' && account.unverified) { // the link is on its way: say so, then on to the temple
      for (const el of [pw.parentElement!, name, email, tabs, err, forgot, submit]) el.classList.add('hidden');
      heading.classList.add('hidden');
      msg.className = 'account-sent';
      msg.textContent = t('account.sent', { email: e });
      closeBtn.classList.remove('hidden');
      closeBtn.dataset.i18n = 'account.ok'; closeBtn.textContent = t('account.ok');
      closeBtn.onclick = done;
      resendBtn.classList.remove('hidden');
      return;
    }
    done();
  };
  submit.addEventListener('click', () => void go());
  for (const el of [name, email, pw]) el.addEventListener('keydown', (ev) => ev.key === 'Enter' && void go());

  const gbox = h('div', { class: 'account-google hidden' });
  const or = h('div', { class: 'account-or hidden', i18n: 'account.or' });
  const card = h('div', { class: 'wish-card account-card' },
    heading,
    opts.note ? h('div', { class: 'account-note', i18n: opts.note }) : h('div', { class: 'account-note', i18n: 'account.keep' }),
    gbox, or,
    tabs,
    name, email, h('div', { class: 'account-pw' }, pw, eye),
    tbox, err, msg, resendBtn, forgot,
    h('div', { class: 'wish-actions' }, backBtn, closeBtn, submit),
  );
  const overlay = h('div', { class: 'wish-overlay account-overlay', onclick: (e: MouseEvent) => e.target === overlay && close() }, card);
  open = overlay;
  (document.getElementById('ui') ?? document.body).append(overlay);
  email.focus({ preventScroll: true });

  // Google's button only when the server has a client id, and the library is fetched only now; Turnstile likewise.
  void (async () => {
    const id = await googleConfig();
    if (turnstileKey) {
      const key = turnstileKey;
      void loadTurnstile().then((ts) => {
        if (!overlay.isConnected || tsWidget) return;
        const failed = () => { tsMode = 'failed'; };
        try {
          tsWidget = { ts, id: ts.render(tbox, {
            sitekey: key, appearance: 'interaction-only', theme: 'dark', language: document.documentElement.lang || 'auto', 'refresh-expired': 'auto',
            'before-interactive-callback': () => { tsNeedsTick = true; },
            'after-interactive-callback': () => { tsNeedsTick = false; },
            'error-callback': failed, 'unsupported-callback': failed,
          }) };
        } catch { failed(); }
      }, () => { tsMode = 'failed'; });
    } else tsMode = 'off';
    if (!id) return;
    try { await loadGsi(); } catch { return; }
    const g = (window as unknown as { google?: { accounts: { id: { initialize(o: unknown): void; renderButton(el: HTMLElement, o: unknown): void } } } }).google;
    if (!g || !overlay.isConnected) return;
    // On a phone or in an in-app browser the button takes the whole page to Google and back (see WHOLE_PAGE), with a
    // nonce kept here that the credential must come back carrying. (No storage: the popup, as on a computer.)
    let nonce = '';
    if (WHOLE_PAGE) {
      try {
        nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
        localStorage.setItem(GSI_NONCE, nonce);
      } catch { nonce = ''; }
    }
    g.accounts.id.initialize({
      client_id: id,
      callback: async (resp: { credential?: string }) => {
        if (!resp.credential) return;
        const code = await account.google(resp.credential);
        if (code) showErr(code);
        else done();
      },
      ...(nonce ? { ux_mode: 'redirect', login_uri: apiUrl('/api/auth/google/return'), nonce } : {}),
    });
    gbox.classList.remove('hidden');
    or.classList.remove('hidden');
    g.accounts.id.renderButton(gbox, {
      theme: 'filled_black', size: 'large', shape: 'pill', width: Math.min(300, innerWidth - 90), locale: document.documentElement.lang || undefined,
      click_listener: () => nonce && account.beforeLeave?.(),
    });
  })();
}
