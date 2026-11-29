/**
 * Back where you were after an update: just before the page reloads for a new version, where you stand (and as whom)
 * is kept for this tab; the reloaded page skips the start menu and puts you straight back there. A reload of your own
 * starts afresh: only the update's reload leaves this behind, and it's good for a few minutes.
 */
const KEY = 'temple.resume';
const FRESH_MS = 5 * 60_000;

export interface Resume { name: string; color: string; x: number; y: number; z: number; yaw: number }

export function saveResume(r: Resume) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...r, at: Date.now() }));
  } catch { /* (no storage: they'll start from the menu) */ }
}

/** The spot kept by the update's reload, if any (read once: a later reload starts afresh). */
export function takeResume(): Resume | null {
  try {
    const s = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!s) return null;
    const r = JSON.parse(s) as Resume & { at: number };
    return Date.now() - r.at < FRESH_MS && [r.x, r.y, r.z, r.yaw].every(Number.isFinite) && typeof r.name === 'string' ? r : null;
  } catch {
    return null;
  }
}
