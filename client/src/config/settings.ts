import { DEFAULT_LOCALE } from '../i18n';
import { oomSuspectedThisBoot, phoneTier } from './device';

/** Per-device user preferences, persisted to localStorage (best-effort). */
export interface Settings {
  name: string;
  color: string;
  lang: string;
  /** True once the visitor picks a language themselves; until then the default locale applies. */
  langChosen: boolean;
  /**
   * 'auto' = phones boot low (then may probe up to high); desktop starts high and may fall to medium, then low.
   * Manual 'high' / 'low' skip the probe.
   */
  graphics: 'auto' | 'high' | 'medium' | 'low';
  /** Set when 'auto' found this device too slow for high (kept, so it won't probe again). */
  autoLow: boolean;
  /** A computer on 'auto' found too slow for high: medium from then on (and low only if medium is too much as well). */
  autoMedium: boolean;
  /** Set when a phone's high probe settled successfully (next visit still boots low, then promotes sooner). */
  autoHigh: boolean;
  /** Frame rate and draw calls under the headcount (also `?fps` in the address). */
  showFps: boolean;
  /** Standing still (in a hall too): a compass ring round you and the nearest places each way (ui/wayfinder.ts). Off unless turned on. */
  showCompass: boolean;
  /** A local run only: your own figure drawn or not (for looking at the place, or pictures of it, without you in them). */
  showAvatar: boolean;
  /** Most frames a second (0: as many as the screen shows), once picked (`fpsCapChosen`); till then the device's
   * default (fpsCapNow: 30 on a weak phone, else 60, as a 120 Hz screen otherwise does twice the work). */
  fpsCap: number;
  fpsCapChosen: boolean;
  /** 'temple' = sky follows the temple's clock (day and night); 'day' / 'night' = locked. */
  timeOfDay: 'temple' | 'day' | 'night';
  musicOn: boolean;
  /** The music turned back on for everyone, once (MUSIC_FIX): a live session's meeting had switched it off, and saved so. */
  musicFix: number;
  musicVolume: number;
  chantVolume: number;
  /** The chants' playback speed (the chant panel's drop-down: CHANT_RATES in chantPlayer.ts); the pitch is kept. */
  chantRate: number;
  sfxVolume: number;
  beadRounds: number;
  /** 功德: one for each full turn of a prayer wheel you set turning (kept on this device). */
  merit: number;
  /** The server (world) you last picked, 1-based; 0 = none yet (then the lowest with room). Kept on this device. */
  world: number;
}

const KEY = 'temple.settings.v1';
/** See Settings.musicFix (an account's copy without it has its music turned on too: ui/account.ts). */
export const MUSIC_FIX = 1;
/** Session flag: high probe started but not settled — if the tab dies, next boot sticks to low. */
const PROBE_KEY = 'temple.highProbe';

const DEFAULTS: Settings = {
  name: '',
  color: '#8e2b1f',
  lang: DEFAULT_LOCALE,
  langChosen: false,
  graphics: 'auto',
  autoLow: false,
  autoMedium: false,
  autoHigh: false,
  showFps: false,
  showCompass: false,
  showAvatar: true,
  fpsCap: 60,
  fpsCapChosen: false,
  timeOfDay: 'temple',
  musicOn: true,
  musicFix: MUSIC_FIX,
  musicVolume: 0.5,
  chantVolume: 0.8,
  chantRate: 1,
  sfxVolume: 0.6,
  beadRounds: 0,
  merit: 0,
  world: 0,
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Settings>;
      const s: Settings = { ...DEFAULTS, ...saved };
      if (!s.langChosen) s.lang = DEFAULTS.lang;
      if (saved.musicFix !== MUSIC_FIX) (s.musicOn = true), (s.musicFix = MUSIC_FIX); // (once: on again, as by default)
      // (saved before a cap had to be picked: anything but the old default of 60 was picked, and stays)
      if (saved.fpsCapChosen === undefined && typeof saved.fpsCap === 'number' && saved.fpsCap !== 60) s.fpsCapChosen = true;
      return s;
    }
  } catch {
    /* storage unavailable */
  }
  return { ...DEFAULTS };
}

export const settings: Settings = load();

let saveTimer = 0;
const savedHooks: Array<() => void> = [];
/** Told on every saveSettings (the account saves its copy from here). */
export function onSettingsSaved(fn: () => void) {
  savedHooks.push(fn);
}
export function saveSettings() {
  savedHooks.forEach((fn) => fn());
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, 300);
}

export const isTouchDevice = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** This visit only: after a successful/failed probe, or cleared on manual High/Low. */
let sessionLevel: 'high' | 'medium' | 'low' | null = null;

export function setSessionGraphics(level: 'high' | 'medium' | 'low' | null) {
  sessionLevel = level;
}

/**
 * High picked by hand, on a phone that then ran out of memory with it (the page died in view, or the graphics were
 * lost): back to automatic, and low. A pick stands over everything else, the step down after a crash too, so the phone
 * came back on high and died again, visit after visit. Written out at once (a reload may come before the save's own
 * wait is over); the next time you stand in the temple it says so, once (see takeHighDropped).
 */
const HIGH_DROPPED = 'temple.highDropped';
export function dropChosenHigh() {
  if (!isTouchDevice || (settings.graphics !== 'high' && settings.graphics !== 'medium')) return; // (medium holds all high does but the shadows' one picture)
  settings.graphics = 'auto';
  settings.autoHigh = false;
  settings.autoLow = true;
  sessionLevel = null;
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
    sessionStorage.setItem(HIGH_DROPPED, '1');
  } catch {
    /* (no storage: this page only) */
  }
}
/** Was a picked high taken back for a crash, and not said yet? (True once.) */
export function takeHighDropped(): boolean {
  try {
    if (sessionStorage.getItem(HIGH_DROPPED) !== '1') return false;
    sessionStorage.removeItem(HIGH_DROPPED);
    return true;
  } catch {
    return false;
  }
}
if (oomSuspectedThisBoot) dropChosenHigh(); // (the last page here died in view)

/** Last visit died mid-probe → remember low and don't try high again. */
(function reclaimFailedHighProbe() {
  try {
    if (sessionStorage.getItem(PROBE_KEY) !== '1') return;
    sessionStorage.removeItem(PROBE_KEY);
    settings.autoHigh = false;
    settings.autoLow = true;
    saveSettings();
  } catch {
    /* sessionStorage blocked */
  }
})();

/** The trial's mark is up only while this page is in view: a reload, another app, a locked screen takes it down (and
 * coming back puts it up again), so only the page dying in view during the trial counts as high being too much. Before,
 * a reload or a tab discarded in the background mid-trial also stuck the phone to low graphics for good. */
let probing = false;
function probeMark() {
  try {
    if (probing && document.visibilityState === 'visible') sessionStorage.setItem(PROBE_KEY, '1');
    else sessionStorage.removeItem(PROBE_KEY);
  } catch {
    /* sessionStorage blocked */
  }
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', probeMark);
  addEventListener('pageshow', probeMark);
  addEventListener('pagehide', () => {
    try { sessionStorage.removeItem(PROBE_KEY); } catch { /* blocked */ }
  });
}

/** Call just before enabling high on a phone so a tab kill sticks to low next time. */
export function beginHighProbe() {
  probing = true;
  probeMark();
}

/** Probe finished without a kill: persist the outcome and clear the crash flag. */
export function endHighProbe(ok: boolean) {
  probing = false;
  try {
    sessionStorage.removeItem(PROBE_KEY);
  } catch {
    /* ignore */
  }
  settings.autoHigh = ok;
  settings.autoLow = !ok;
  saveSettings();
}

/**
 * High: everything. Medium: all of it but the sun's shadows (the dearest single thing drawn: the temple drawn a second
 * time from the sun, and read at every dot of the picture); picked by hand only. Low: no shadows either, no grass and
 * small flowers, half the lamps, a nearer horizon.
 */
export function graphicsLevel(): 'high' | 'medium' | 'low' {
  if (settings.graphics !== 'auto') return settings.graphics;
  if (sessionLevel) return sessionLevel;
  // Auto: a strong phone starts high; a mid one starts high once a try at it has held (see game.ts), else low; a weak
  // one stays low. Desktop starts high, and steps down to medium once high proves too much (autoMedium: it keeps the
  // grass, all the lamps and the surfaces' wear, and gives up the two dearest things, the sun's shadows and the shade
  // in corners), and to low only if medium does too. Any of them low for good once that's proved (autoLow). Starting
  // high matters: switching to it rebuilds every shader at once, a freeze of seconds on a phone (half a minute, first visit).
  if (settings.autoLow) return 'low';
  if (settings.autoMedium && !isTouchDevice) return 'medium';
  if (isTouchDevice) return phoneTier === 'strong' || (phoneTier === 'mid' && settings.autoHigh) ? 'high' : 'low';
  return 'high';
}

/** The frame cap in force: the one picked, or the device's (a weak phone runs cooler and longer at 30). */
export function fpsCapNow(): number {
  return settings.fpsCapChosen ? settings.fpsCap : phoneTier === 'weak' ? 30 : 60;
}
