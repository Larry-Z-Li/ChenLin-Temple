/**
 * Boot CDN vs origin timings for bug reports (docs/MAIN-PAGE-LOAD.md): one small file from
 * assets.chenlin9.com and the same path from our own server, plus the slowest CDN resources
 * completed before the entry screen is ready (Resource Timing). `cf-cache-status` only appears once R2 CORS
 * exposes it (`node scripts/upload-assets.mjs --cors`).
 */
import { assetUrl } from '../content/manifest';

/** The small seal (~1.1 KB) keeps the latency check cheap on slow connections. */
const PROBE_FOLDER = 'brand';
const PROBE_FILE = 'seal.svg';
const TIMEOUT_MS = 10_000;

const results: Record<string, string> = {};
let done: Promise<void> | null = null;
let cdnProbeUrl = '';
let observer: PerformanceObserver | undefined;
let bootFinished = false;
const slowest: PerformanceResourceTiming[] = [];

const ms = (n: number) => `${Math.round(n)}ms`;

async function timeGet(label: string, url: string) {
  results[label] = 'pending';
  const t0 = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'no-store', signal: controller.signal });
    const msH = performance.now() - t0;
    await res.arrayBuffer();
    const cache = res.headers.get('cf-cache-status') ?? '?';
    results[label] = `ttfb=${ms(msH)} total=${ms(performance.now() - t0)} cf=${cache}${res.ok ? '' : ` !HTTP ${res.status}`}`;
  } catch (e) {
    const error = controller.signal.aborted ? 'timeout' : e instanceof Error ? e.message.slice(0, 40) : 'fail';
    results[label] = `!${error} total=${ms(performance.now() - t0)}`;
  } finally {
    clearTimeout(timer);
  }
}

/** Keep only two entries, even when boot outlasts the browser's resource timing buffer. */
function recordResources(entries: PerformanceEntry[]) {
  for (const entry of entries) {
    const r = entry as PerformanceResourceTiming;
    if (!r.name.startsWith(`${__ASSET_CDN__}/`)) continue;
    // Keep the entry screen's <img> request for the seal, but exclude the probe.
    if (r.name === cdnProbeUrl && r.initiatorType !== 'img') continue;
    if (slowest.length === 2 && r.duration <= slowest[1].duration) continue;
    slowest.push(r);
    slowest.sort((a, b) => b.duration - a.duration);
    if (slowest.length > 2) slowest.pop();
  }
}

function collectBootTimings() {
  if (!cdnProbeUrl || bootFinished) return;
  try {
    if (observer) recordResources(observer.takeRecords());
    else {
      const entries = performance.getEntriesByType('resource');
      slowest.length = 0;
      recordResources(entries);
    }
  } catch { /* Resource Timing is optional; never block entry or a report. */ }
}

/** Freeze the boot sample independently of either probe's network progress. */
export function finishCdnBoot() {
  collectBootTimings();
  observer?.disconnect();
  observer = undefined;
  bootFinished = true;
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
    if (!__ASSET_CDN__ || !cdnUrl.startsWith(`${__ASSET_CDN__}/`) || cdnUrl === originAbs) {
      return timeGet('local', originAbs);
    }
    cdnProbeUrl = cdnUrl;
    collectBootTimings(); // Include preloads that finished before main.ts ran.
    try {
      if (PerformanceObserver.supportedEntryTypes.includes('resource')) {
        const obs = new PerformanceObserver((list) => recordResources(list.getEntries()));
        obs.observe({ entryTypes: ['resource'] });
        observer = obs;
      }
    } catch { /* Older browsers: sample the timeline at report time and boot completion. */ }

    await Promise.all([timeGet('cdn', cdnUrl), timeGet('origin', originAbs)]);
  })().catch(() => {
    results.probe = 'failed';
  });
  return done;
}

/** For hud.bugContext / load diagnostics (≤400 chars; server truncates). */
export function cdnProbeNote() {
  collectBootTimings();
  const parts = Object.entries(results).map(([label, result]) => `${label} ${result}`);
  const slow = slowest.map((r) => {
    const name = r.name.split('?')[0].split('/').slice(-2).join('/').slice(0, 40);
    // responseStart is 0 cross-origin without Timing-Allow-Origin.
    const ttfb = r.requestStart > 0 && r.responseStart > r.requestStart ? ` ttfb=${ms(r.responseStart - r.requestStart)}` : '';
    return `${name}${ttfb} total=${ms(r.duration)}`;
  });
  if (slow.length) parts.push(`boot ${slow.join(', ')}`);
  return parts.join(' · ').slice(0, 400);
}
