/**
 * More for a report to go on (see hud.sendBug: each field kept to 400 characters by the server): how this page came to
 * be loaded and how the loading went (a slow start told from a slow line, a tab the browser put away and reloaded, one
 * left in the background), and the sound as it stood. Started at the top of main.ts, so the time hidden is counted from
 * the first moment.
 */
const t0 = performance.now();
let hiddenMs = 0, hiddenSince = document.visibilityState === 'hidden' ? t0 : -1, hides = 0;
addEventListener('visibilitychange', () => {
  const now = performance.now();
  if (document.visibilityState === 'hidden') { if (hiddenSince < 0) (hiddenSince = now), hides++; }
  else if (hiddenSince >= 0) (hiddenMs += now - hiddenSince), (hiddenSince = -1);
});

/** Pages loaded in this tab so far (this one included): one that keeps reloading itself shows here. */
const loadsInTab = (() => {
  try {
    const n = Number(sessionStorage.getItem('temple.loads') || 0) + 1;
    sessionStorage.setItem('temple.loads', String(n));
    return n;
  } catch {
    return 0;
  }
})();

let firstFrameAt = 0;
/** The temple's first frame on screen (game.ts). */
export const noteFirstFrame = () => void (firstFrameAt ||= performance.now());

const s = (ms: number) => Math.round(ms / 1000);
const short = (url: string) => {
  try {
    const u = new URL(url, location.href);
    return (u.host === location.host ? '' : u.host.split('.')[0] + ':') + u.pathname.split('/').slice(-2).join('/').slice(0, 40);
  } catch {
    return url.slice(-40);
  }
};

/** How this page came and how its loading went. */
export function loadNote(): string {
  const parts: string[] = [];
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const discarded = (document as Document & { wasDiscarded?: boolean }).wasDiscarded;
  parts.push(`${nav?.type ?? '?'}${discarded ? ' after the browser put the tab away' : ''} · load ${loadsInTab} in tab`);
  const hid = hiddenMs + (hiddenSince >= 0 ? performance.now() - hiddenSince : 0);
  parts.push(`hidden ${s(hid)} s (${hides}×) of ${s(performance.now() - t0)}`);
  if (firstFrameAt) parts.push(`first frame ${s(firstFrameAt)} s`);
  const c = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean } }).connection;
  if (c) parts.push(`net ${c.effectiveType ?? '?'} ${c.downlink ?? '?'} Mb/s rtt ${c.rtt ?? '?'}${c.saveData ? ' save-data' : ''}`);
  const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  // (a CDN's file gives its size only if it says so: counted where known)
  const bytes = res.reduce((a, r) => a + (r.transferSize || 0), 0);
  parts.push(`files ${res.length}${bytes ? `, ${(bytes / 1048576).toFixed(1)} MB known` : ''}`);
  const slow = [...res].sort((a, b) => b.duration - a.duration).slice(0, 3).map((r) => `${short(r.name)} ${(r.duration / 1000).toFixed(1)}s`);
  if (slow.length) parts.push(`slowest ${slow.join(', ')}`);
  if (nav) parts.push(`page ${(nav.responseEnd / 1000).toFixed(1)} s`);
  parts.push(`fonts ${document.fonts?.status ?? '?'}`);
  // (CDN vs origin probe: see config/cdnProbe.ts — also sent as ctx.cdn on /api/bug)
  return parts.join(' · ');
}
