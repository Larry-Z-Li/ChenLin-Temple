import './styles.css';

// iOS Safari ignores user-scalable=no: stop its page pinch/double-tap zoom so rapid taps (bead counting) don't zoom.
for (const ev of ['gesturestart', 'gesturechange', 'dblclick'] as const) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
// Browsers a few years old (Safari before 16, Firefox before 112) have no roundRect: the map's seals and the name tags
// are drawn with it, and there the temple never opened (the reports: "roundRect is not a function").
if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect)
  CanvasRenderingContext2D.prototype.roundRect = function (this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radii: number | DOMPointInit | (number | DOMPointInit)[] = 0) {
    const first = Array.isArray(radii) ? radii[0] : radii, r = Math.max(0, Math.min(typeof first === 'number' ? first : (first?.x ?? 0), Math.abs(w) / 2, Math.abs(h) / 2));
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r);
    this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r);
    this.arcTo(x, y, x + w, y, r);
    this.closePath();
  };
import './config/diag'; // (counting from the first moment: how the loading goes, for a report)
import { cdnProbeNote, finishCdnBoot, startCdnProbe } from './config/cdnProbe';
import { notePhase, patchBreadcrumb, reportOomBreadcrumb, startBreadcrumb, writeBreadcrumb } from './config/breadcrumb';
import { reportZoomRestart } from './config/zoomCrumb';
import { leavingOnPurpose } from './config/device';
import { settings } from './config/settings';
import { setLocale, t } from './i18n';
import { showEntry } from './ui/entry';
import { watchScrollFades } from './ui/scrollFades';
import { account } from './ui/account';
import { takeResume } from './ui/resume';

watchScrollFades(); // (a dark fade at the foot of whatever scrolls and has more below)
startCdnProbe(); // (CDN vs origin timings for /api/bug · docs/MAIN-PAGE-LOAD.md)

const app = document.getElementById('app')!;
const ui = document.getElementById('ui')!;

// Last visit died in view (OOM): send its breadcrumb once, then keep writing a new one for this visit.
reportOomBreadcrumb();
reportZoomRestart(); // (and the last page in this tab, gone while in a Zoom meeting: how and why, sent in too)
startBreadcrumb();
notePhase('loading');

// The loading screen (in index.html): the ensō draws on as the temple loads, then fades to the start page.
const loader = document.getElementById('loader');
const progress = (p: number) => {
  loader?.style.setProperty('--p', String(p));
  patchBreadcrumb({ load: +p.toFixed(2) });
  writeBreadcrumb(); // (few milestones: keep the last load mark if the tab dies mid-build)
};
/** The temple couldn't start (a part of it didn't download, or this browser can't draw 3D): said on the loading
 * screen with a way to try again, and sent in as a bug report. Before, the white loading screen just stayed. */
function bootFailed(e: unknown) {
  console.error('[boot]', e);
  try {
    finishCdnBoot();
    const text = `[auto] boot: ${e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e)}`.slice(0, 1000);
    const ctx = { build: typeof __BUILD__ === 'string' ? __BUILD__ : 'dev', screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`, ua: navigator.userAgent, cdn: cdnProbeNote() };
    void fetch('/api/bug', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, ctx }), keepalive: true }).catch(() => {});
  } catch { /* (the note below still shows) */ }
  // (a part of the code that didn't come: a new version put up as it loaded, or the line dropped; once, it loads again by
  // itself, not more than once in two minutes, or a part that never comes would reload it for ever)
  const msg = e instanceof Error ? e.message : String(e);
  if (/dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg)) {
    try {
      if (Date.now() - Number(sessionStorage.getItem('temple.partRetry') || 0) > 120_000) {
        sessionStorage.setItem('temple.partRetry', String(Date.now()));
        leavingOnPurpose();
        return void setTimeout(() => location.reload(), 300); // (the report goes first)
      }
    } catch { /* (no storage: the note below, and its button) */ }
  }
  // (the graphics lost as it started: the game's own handler reloads the page; no "couldn't open" over it meanwhile)
  try {
    const c = document.querySelector<HTMLCanvasElement>('#app canvas'), gl = c && (c.getContext('webgl2') ?? c.getContext('webgl'));
    if (gl?.isContextLost()) return;
  } catch { /* (the note below) */ }
  const box = document.createElement('div');
  box.setAttribute('role', 'alert');
  box.style.cssText = 'position:fixed;left:16px;right:16px;bottom:18%;text-align:center;font:15px/1.5 serif;color:#1c1a18;z-index:61';
  const btn = document.createElement('button');
  btn.textContent = t('boot.reload');
  btn.style.cssText = 'margin-top:12px;padding:10px 22px;border-radius:999px;border:1px solid #1c1a18;background:#fff;color:#1c1a18;font:600 15px serif';
  btn.onclick = () => location.reload();
  box.append(t(/creating WebGL context/i.test(msg) ? 'boot.noWebgl' : 'boot.failed'), document.createElement('br'), btn); // (3D drawing off: say what to turn on)
  document.body.append(box);
}
await setLocale(settings.lang).catch(() => setLocale('en').catch(() => {})); // (its words didn't download: English, which is built in)
progress(0.2);
let game: Awaited<ReturnType<typeof import('./game').startGame>> | null = null;
void account.refresh().then(() => account.handleLink()); // (?verify= / ?reset= from an email)
const entry = showEntry(ui, (color) => game?.preview(color), undefined, (n) => game?.selectWorld(n)); // (no chant on landing: one plays when you press it)
try {
  const { startGame } = await import('./game');
  progress(0.55);
  game = await startGame(app, ui, (f) => progress(0.55 + 0.4 * f)); // (the last of it: the shaders, built a few at a time)
} catch (e) {
  bootFailed(e);
  throw e;
}
game.onWorlds((list, mine) => entry.setWorlds(list, mine));
game.onHeadcount((present, max) => entry.setFull(present >= max)); // full: the way in greys out
await game.whenShown(navigator.maxTouchPoints > 0 ? 8000 : 4000); // (what the start page shows, all drawn behind the loading screen)
progress(1);
notePhase('intro');
finishCdnBoot();
setTimeout(() => {
  loader?.classList.add('done'); // the name fades, then the white
  setTimeout(() => loader?.remove(), 2200);
}, 900); // let the circle close first
entry.ready();
const back = takeResume(); // (reloaded by an update: straight back to where you stood, no start menu)
if (back && back.name.trim().toLowerCase() !== 'model') {
  entry.dismiss();
  game.resume(back);
} else {
  const { name, color, hall } = await entry.done;
  game.enter(name, color, hall);
}
