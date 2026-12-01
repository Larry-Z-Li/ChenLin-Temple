import './styles.css';

// iOS Safari ignores user-scalable=no: stop its page pinch/double-tap zoom so rapid taps (bead counting) don't zoom.
for (const ev of ['gesturestart', 'gesturechange', 'dblclick'] as const) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
import { notePhase, patchBreadcrumb, reportOomBreadcrumb, startBreadcrumb, writeBreadcrumb } from './config/breadcrumb';
import { settings } from './config/settings';
import { setLocale } from './i18n';
import { showEntry } from './ui/entry';
import { account } from './ui/account';
import { takeResume } from './ui/resume';

const app = document.getElementById('app')!;
const ui = document.getElementById('ui')!;

// Last visit died in view (OOM): send its breadcrumb once, then keep writing a new one for this visit.
reportOomBreadcrumb();
startBreadcrumb();
notePhase('loading');

// The loading screen (in index.html): the ensō draws on as the temple loads, then fades to the start page.
const loader = document.getElementById('loader');
const progress = (p: number) => {
  loader?.style.setProperty('--p', String(p));
  patchBreadcrumb({ load: +p.toFixed(2) });
  writeBreadcrumb(); // (few milestones: keep the last load mark if the tab dies mid-build)
};
await setLocale(settings.lang);
progress(0.2);
let game: Awaited<ReturnType<typeof import('./game').startGame>> | null = null;
void account.refresh().then(() => account.handleLink()); // (?verify= / ?reset= from an email)
const entry = showEntry(ui, (color) => game?.preview(color), undefined, (n) => game?.selectWorld(n)); // (no chant on landing: one plays when you press it)
const { startGame } = await import('./game');
progress(0.55);
game = await startGame(app, ui);
game.onWorlds((list, mine) => entry.setWorlds(list, mine));
game.onHeadcount((present, max) => entry.setFull(present >= max)); // full: the way in greys out
progress(1);
notePhase('intro');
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
