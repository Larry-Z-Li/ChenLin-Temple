/**
 * Boot CDN vs origin timings for bug reports (docs/MAIN-PAGE-LOAD.md): one small file from
 * assets.chenlin9.com and the same path from our own server, plus the slowest CDN resources
 * already fetched this visit (Resource Timing). `cf-cache-status` only appears once R2 CORS
 * exposes it (`node scripts/upload-assets.mjs --cors`).
 */
import { assetUrl } from '../content/manifest';

/** Tiny always-tracked asset (~12 KB): fair CDN/origin compare without bloating boot. */
const PROBE_FOLDER = 'portraits';
const PROBE_FILE = 'liang-jiecai.webp';

type Probe = { label: string; msH: number; msT: number; cache: string; ok: boolean; err?: string };

let note = 'cdn pending';
let done: Promise<void> | null = null;

const ms = (n: number) => `${Math.round(n)}ms`;

async function timeGet(label: string, url: string): Promise<Probe> {
  const t0 = performance.now();
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'no-store' });
    const msH = performance.now() - t0;
    await res.arrayBuffer();
    const msT = performance.now() - t0;
    const cache = res.headers.get('cf-cache-status') ?? res.headers.get('CF-Cache-Status') ?? '?';
    return { label, msH, msT, cache, ok: res.ok };
  } catch (e) {
    return { label, msH: performance.now() - t0, msT: performance.now() - t0, cache: '?', ok: false, err: e instanceof Error ? e.message.slice(0, 40) : 'fail' };
  }
}

const fmt = (p: Probe) =>
  `${p.label} ttfb=${ms(p.msH)} total=${ms(p.msT)} cf=${p.cache}${p.ok ? '' : ` !${p.err ?? p.ok}`}`;

/** Slowest assets.chenlin9.com (or /assets/) fetches already on the timeline — no extra download. */
function slowCdnFromTiming(limit = 2): string[] {
  const host = (() => {
    try {
      return new URL(assetUrl(PROBE_FOLDER, PROBE_FILE)).host;
    } catch {
      return 'assets.chenlin9.com';
    }
  })();
  const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  return [...res]
    .filter((r) => {
      try {
        const u = new URL(r.name);
        return u.host === host || (u.pathname.includes('/assets/') && r.duration > 50);
      } catch {
        return false;
      }
    })
    .sort((a, b) => b.duration - a.duration)
    .slice(0, limit)
    .map((r) => {
      const name = r.name.split('/').slice(-2).join('/').slice(0, 36);
      // responseStart is 0 cross-origin without Timing-Allow-Origin
      const ttfb = r.responseStart > 0 && r.requestStart > 0 ? r.responseStart - r.requestStart : 0;
      return ttfb > 0
        ? `${name} ttfb=${ms(ttfb)} total=${ms(r.duration)}`
        : `${name} total=${ms(r.duration)}`;
    });
}

/**
 * Start once near boot (main.ts). Safe to call repeatedly; finishes in the background.
 * Uses the hashed CDN URL when built with ASSET_CDN, else origin-only.
 */
export function startCdnProbe() {
  if (done) return done;
  done = (async () => {
    const cdnUrl = assetUrl(PROBE_FOLDER, PROBE_FILE);
    const originAbs = new URL(`${import.meta.env.BASE_URL}assets/${PROBE_FOLDER}/${PROBE_FILE}`, location.href).href;
    const parts: string[] = [];
    try {
      const onCdn = typeof __ASSET_CDN__ === 'string' && !!__ASSET_CDN__ && cdnUrl.startsWith(__ASSET_CDN__);
      if (onCdn) {
        parts.push(fmt(await timeGet('cdn', cdnUrl)));
        if (originAbs !== cdnUrl) parts.push(fmt(await timeGet('origin', originAbs)));
      } else {
        parts.push(fmt(await timeGet('local', originAbs)));
      }
    } catch (e) {
      parts.push(`probe ${e instanceof Error ? e.message.slice(0, 60) : 'fail'}`);
    }
    // After a beat, fold in real boot downloads (models etc.)
    await new Promise((r) => setTimeout(r, 8000));
    const slow = slowCdnFromTiming(2);
    if (slow.length) parts.push(`boot ${slow.join(', ')}`);
    note = parts.join(' · ').slice(0, 400);
  })().catch(() => {
    note = 'cdn probe failed';
  });
  return done;
}

/** For hud.bugContext / load diagnostics (≤400 chars; server truncates). */
export function cdnProbeNote() {
  const slow = slowCdnFromTiming(2);
  if (note === 'cdn pending' && slow.length) return `cdn pending · boot ${slow.join(', ')}`.slice(0, 400);
  return note;
}
