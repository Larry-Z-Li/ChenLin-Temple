/**
 * The page going while in a Zoom meeting (ui/meetingPanel.ts), caught like a complaint: while in one, a mark in this
 * tab's storage of how it's going (joining, in, waiting for the host, couldn't join; a screen shared; big; since when;
 * the memory the page holds; the last error) and, when the game itself reloads the page, why (the graphics lost, an
 * update). The next load in the tab finds the mark still there and sends it in (/api/bug, "[auto] restarted in Zoom"),
 * with why it went: the reason given; or Zoom's own settings (its "Rejoin", after the most videos to show is changed,
 * reloads the whole page); or, gone without a word, the tab died (memory, most likely), or the visitor reloaded it.
 * A meeting left as usual takes the mark away.
 */
import { apiFetch } from '../net/apiOrigin';

const KEY = 'temple.zoomCrumb';
const PENDING = 'temple.zoomCrumbPending';
/** What Zoom keeps in the tab's storage of its "most videos" setting, just before its Rejoin reloads the page. */
const ZOOM_MAXV = 'WEB_SDK_COMPONENT_VIEW_MAXIMUM_VIDEOS';

type Crumb = {
  since: number;
  at: number;
  state: string;
  title?: string;
  share?: boolean;
  big?: boolean;
  err?: string;
  reason?: string;
  left?: boolean;
  mem?: string;
  maxv?: string | null;
};

let crumb: Crumb | null = null;
const save = () => { try { if (crumb) sessionStorage.setItem(KEY, JSON.stringify(crumb)); } catch { /* (no storage) */ } };
const maxv = () => { try { return sessionStorage.getItem(ZOOM_MAXV); } catch { return null; } };
/** The memory the page holds, where the browser says (Chrome), and the device's. */
function memNow() {
  const m = (performance as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  const dev = (navigator as { deviceMemory?: number }).deviceMemory;
  return [m ? `js ${Math.round(m.usedJSHeapSize / 1048576)}/${Math.round(m.jsHeapSizeLimit / 1048576)} MB` : '', dev ? `device ${dev} GB` : ''].filter(Boolean).join(' · ');
}

/** How the meeting's going (the first: into one; null: out of it as usual, the mark gone). */
export function zoomCrumb(patch: Partial<Omit<Crumb, 'since' | 'at'>> | null) {
  if (!patch) {
    crumb = null;
    try { sessionStorage.removeItem(KEY); } catch { /* (no storage) */ }
    return;
  }
  crumb = { ...(crumb ?? { since: Date.now(), state: 'joining', maxv: maxv() }), ...patch, at: Date.now(), mem: memNow() };
  save();
}
/** The game's about to reload the page itself (in a meeting: said in the report). */
export function zoomReloadReason(reason: string) {
  if (!crumb) return;
  crumb.reason = reason;
  save();
}

if (typeof window !== 'undefined') {
  setInterval(() => { if (crumb) (crumb.at = Date.now()), (crumb.mem = memNow()), save(); }, 5000);
  addEventListener('pagehide', () => {
    if (!crumb) return;
    crumb.left = true;
    if (!crumb.reason && maxv() !== crumb.maxv) crumb.reason = "Zoom's settings: its Rejoin, after the most videos to show was changed";
    save();
  });
  addEventListener('error', (e) => { if (crumb) (crumb.err = String(e.message || e.error || '?').slice(0, 300)), save(); });
  addEventListener('unhandledrejection', (e) => {
    if (!crumb) return;
    const r = e.reason as { message?: string; reason?: string } | undefined;
    crumb.err = String(r?.message ?? r?.reason ?? r ?? '?').slice(0, 300);
    save();
  });
}

/**
 * At load: the last page in this tab went while in a Zoom meeting (its mark's still there): sent in like a complaint,
 * once (kept till the server has it: offline, or the hour's reports used up, it goes with the next load).
 */
export function reportZoomRestart() {
  let body: string | null = null;
  try {
    body = localStorage.getItem(PENDING);
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    const c = raw ? (JSON.parse(raw) as Crumb) : null;
    if (c && Date.now() - c.at < 15 * 60_000) {
      const why = c.reason ?? (c.left ? 'reloaded, not by the game (the visitor, most likely)' : 'the tab died (out of memory, most likely)');
      const s = (n: number) => `${Math.round(n / 1000)} s`;
      const ctx: Record<string, string> = {
        build: typeof __BUILD__ === 'string' ? __BUILD__ : 'dev',
        screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
        ua: navigator.userAgent.slice(0, 200),
        zoom: c.state,
        meeting: c.title ?? '',
        share: c.share ? 'yes' : 'no',
        big: c.big ? 'yes' : 'no',
        inFor: s(c.at - c.since),
        gone: `${s(Date.now() - c.at)} ago`,
        mem: c.mem ?? '',
        err: c.err ?? '',
      };
      body = JSON.stringify({ text: `[auto] restarted in Zoom: ${why}`, ctx });
      localStorage.setItem(PENDING, body);
    }
  } catch { /* (no storage: nothing to send) */ }
  if (!body) return;
  void apiFetch('/api/bug', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).then(
    (r) => { if (r.status !== 429) try { localStorage.removeItem(PENDING); } catch { /* ignore */ } },
    () => { /* (offline: next load) */ },
  );
}
