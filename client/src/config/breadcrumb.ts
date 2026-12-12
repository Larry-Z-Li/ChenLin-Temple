/**
 * Last-known snapshot before a silent tab kill (Safari OOM): one blob overwritten in sessionStorage. Dense for the
 * first half-minute (load + lander), then calmer; also written at once on phase changes. Next boot, if the alive mark
 * said the last page died in view, that blob is POSTed to /api/bug (kept until it's taken).
 */
import { apiFetch } from '../net/apiOrigin';
import { oomSuspectedThisBoot, phoneTier } from './device';
import { fpsCapNow, graphicsLevel, settings } from './settings';

const KEY = 'temple.breadcrumb';
const PENDING = 'temple.oomPending';
const DENSE_MS = 1000;
const CALM_MS = 4000;
const DENSE_FOR_MS = 30_000;

export type BootPhase = 'loading' | 'intro' | 'landing' | 'play' | 'resume';

type Fields = Record<string, string | number | boolean | null | undefined>;

let phase: BootPhase = 'loading';
let fields: Fields = {};
let startedAt = 0;
let timer = 0;

function probing(): boolean {
  try {
    return sessionStorage.getItem('temple.highProbe') === '1';
  } catch {
    return false;
  }
}

function snapshot(): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {
    at: Date.now(),
    phase,
    tier: phoneTier ?? 'desk',
    gfx: settings.graphics,
    lvl: graphicsLevel(),
    cap: fpsCapNow(),
    autoLow: settings.autoLow,
    autoHigh: settings.autoHigh,
    probe: probing(),
    build: typeof __BUILD__ === 'string' ? __BUILD__ : 'dev',
  };
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null) continue;
    out[k] = v;
  }
  return out;
}

/** Overwrite the single breadcrumb blob (best-effort). */
export function writeBreadcrumb() {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(snapshot()));
  } catch {
    /* (no storage) */
  }
}

/** Merge live fields (pose, scale, full statues…); the next heartbeat (or notePhase) persists them. */
export function patchBreadcrumb(patch: Fields) {
  Object.assign(fields, patch);
}

/** Phase change: persist immediately so a kill mid-lander / mid-load still has a useful mark. */
export function notePhase(next: BootPhase) {
  phase = next;
  writeBreadcrumb();
}

/** 1 s for the first 30 s, then every 4 s; one key, overwritten. */
export function startBreadcrumb() {
  if (startedAt) return;
  startedAt = performance.now();
  writeBreadcrumb();
  const tick = () => {
    writeBreadcrumb();
    const dense = performance.now() - startedAt < DENSE_FOR_MS;
    timer = window.setTimeout(tick, dense ? DENSE_MS : CALM_MS);
  };
  timer = window.setTimeout(tick, DENSE_MS);
}

function readBreadcrumb(): Record<string, unknown> | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * If this boot detected a silent in-view death, send the last breadcrumb via /api/bug (same path as Settings). Kept
 * (localStorage) until the server has it: one that couldn't be sent (offline, or the hour's reports used up) goes with
 * the next visit instead of being lost when this visit's breadcrumb overwrites it. Fire-and-forget; never blocks boot.
 */
export function reportOomBreadcrumb() {
  let body: string | null = null;
  try {
    body = localStorage.getItem(PENDING);
  } catch {
    /* (no storage: only this boot's, if any) */
  }
  if (oomSuspectedThisBoot) {
    const crumb = readBreadcrumb();
    const flat: Record<string, string> = {
      build: typeof __BUILD__ === 'string' ? __BUILD__ : 'dev',
      screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
      ua: navigator.userAgent.slice(0, 180),
    };
    if (crumb) {
      for (const [k, v] of Object.entries(crumb)) {
        if (!/^[a-z][a-z0-9]{0,11}$/i.test(k)) continue;
        flat[k] = String(v).slice(0, 200);
      }
    }
    body = JSON.stringify({ text: '[auto] oom-suspected', ctx: flat });
    try {
      localStorage.setItem(PENDING, body);
    } catch {
      /* (sent once, this visit) */
    }
  }
  if (!body) return;
  void apiFetch('/api/bug', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).then(
    (r) => {
      if (r.status === 429) return; // (the hour's reports used up: next visit)
      try {
        localStorage.removeItem(PENDING); // (taken, or refused for good)
      } catch {
        /* ignore */
      }
    },
    () => {
      /* offline / blocked: next visit */
    },
  );
}

/** Stop the timer (tests / HMR); normally runs for the whole visit. */
export function stopBreadcrumb() {
  clearTimeout(timer);
  timer = 0;
}
