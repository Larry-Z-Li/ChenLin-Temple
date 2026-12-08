/**
 * How able this phone is, for its defaults (computers keep theirs: null). Worked out once, from what the browser will
 * say: on Android, its memory (deviceMemory), cores and graphics chip (WebGL's renderer name); on an iPhone, which
 * hides its model and memory, its screen (the 375-point-wide, 2× ones are the iPhone 6, 7, 8 and SE: older chips and
 * 2–3 GB). Defaults only: whatever the player picks in Settings stands, and every tier still falls back when it sags.
 *  - 'weak': stays on low graphics (never tries high), 30 frames a second, starts at 1× sharpness, 1 detailed statue.
 *  - 'mid': starts low and, the first time, tries high once it runs smoothly (standing in the temple); once that has
 *    held, it starts high. 60 a second, 3 detailed statues.
 *  - 'strong': starts high, 60 a second, 5 detailed statues.
 * A phone on which the page has died while in view (out of memory: Safari reloads it) is taken a tier lower from then
 * on, for two weeks: see crashedLately.
 */
export type PhoneTier = 'weak' | 'mid' | 'strong';

const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** The graphics chip's name, if the browser tells it (a throwaway context, lost at once). */
function gpuName(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return '';
  }
}

function detect(): PhoneTier {
  const ua = navigator.userAgent;
  const iPad = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (iPad) return 'strong';
  const w = Math.min(screen.width, screen.height), dpr = window.devicePixelRatio || 1;
  if (/iPhone|iPod/.test(ua)) {
    if (w <= 375 && dpr <= 2) return 'weak'; // (iPhone 6/7/8/SE: 375 wide at 2×)
    // 393 and wider at 3×: iPhone 14 Pro, 15, 16 and later, and the 12/13 Pro Max and 14 Plus (428): 6–8 GB. The rest are
    // mid: 390 (iPhone 12, 13, 14, 16e: mostly 4 GB, and the 12s crashed as strong), 375 at 3× (X–11 Pro, minis), 414 (XR, 11, XS/11 Pro Max).
    return dpr >= 3 && w >= 393 && w !== 414 ? 'strong' : 'mid';
  }
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 0, cores = navigator.hardwareConcurrency || 0;
  const gpu = gpuName();
  const oldGpu = /Adreno \(TM\) [2-5]\d\d|Mali-(4|T)|Mali-G(31|51|52|57)\b|PowerVR|GE8\d{3}|Vivante|VideoCore|SwiftShader|llvmpipe/i.test(gpu);
  const newGpu = /Adreno \(TM\) (6[4-9]\d|[7-9]\d\d)|Mali-G(7[1-9]|[7-9]\d0)\b|Immortalis|Xclipse/i.test(gpu);
  if ((mem && mem <= 3) || (cores && cores <= 4) || oldGpu) return 'weak';
  if (newGpu && (!mem || mem >= 6)) return 'strong';
  return 'mid';
}

/**
 * Did the page die on this phone lately? While a page is in view, this tab keeps a mark (sessionStorage, which outlives
 * a crashed page: Safari reloads it in the same tab); it's taken off whenever the page is hidden or left (another app,
 * the screen locked, a reload, closing), so finding it on arrival means the last page here died in view: out of memory.
 */
const ALIVE = 'temple.alive', CRASHED_AT = 'temple.crashedAt', CRASH_MEMORY_MS = 14 * 86_400_000;
/** True only when this boot found the previous page's alive mark (a silent kill / OOM), not for the whole 14-day demotion window. */
export let oomSuspectedThisBoot = false;
function crashedLately(): boolean {
  try {
    // (the mark names its page, so this module run twice in one page, as a dev hot reload does, isn't taken for a crash)
    const page = String(performance.timeOrigin), left = sessionStorage.getItem(ALIVE);
    if (left && left !== page) {
      localStorage.setItem(CRASHED_AT, String(Date.now()));
      oomSuspectedThisBoot = true;
    }
    const mark = () => (document.visibilityState === 'visible' ? sessionStorage.setItem(ALIVE, page) : sessionStorage.removeItem(ALIVE));
    mark();
    document.addEventListener('visibilitychange', () => { try { mark(); } catch { /* (no storage) */ } });
    addEventListener('pageshow', () => { try { mark(); } catch { /* (no storage) */ } });
    addEventListener('pagehide', () => { try { sessionStorage.removeItem(ALIVE); } catch { /* (no storage) */ } });
    return Date.now() - Number(localStorage.getItem(CRASHED_AT) || 0) < CRASH_MEMORY_MS;
  } catch {
    return false; // (no storage: no way to tell)
  }
}
/** The page reloads itself on purpose (the graphics lost, an update): its alive mark taken off, so the next load doesn't
 * take it for a page killed for memory (the reports: an 'oom-suspected' seconds after each graphics loss, every loss
 * counted twice, and the phone taken a tier lower for nothing; the loss itself is counted, and lowers the tier, already). */
export function leavingOnPurpose() {
  try {
    sessionStorage.removeItem(ALIVE);
  } catch { /* (no storage) */ }
}
/** The page is going because the phone ran out of graphics memory: counted as a crash (a tier lower from the next load). */
export function markCrashed() {
  try {
    localStorage.setItem(CRASHED_AT, String(Date.now()));
  } catch { /* (no storage) */ }
}
const LOWER: Record<PhoneTier, PhoneTier> = { strong: 'mid', mid: 'weak', weak: 'weak' };

/**
 * A phone whose graphics were lost in the start page's first seconds (the reports: iPhones on iOS 17 in WeChat above
 * all, every load, the first to the tenth frame, little sent yet): from then on, for two weeks, a gentler start (the
 * temple sent in a quarter as fast, game.ts, and the shaders' other variants not built in a burst on the start page).
 */
const GENTLE_AT = 'temple.gentleAt';
export const gentleStart: boolean = (() => {
  try {
    return Date.now() - Number(localStorage.getItem(GENTLE_AT) || 0) < CRASH_MEMORY_MS;
  } catch {
    return false;
  }
})();
export function markGentle() {
  try {
    localStorage.setItem(GENTLE_AT, String(Date.now()));
  } catch { /* (no storage) */ }
}

/** This phone's tier, or null on a computer (a mouse: its own defaults, unchanged). */
export const phoneTier: PhoneTier | null = coarse && typeof window !== 'undefined' ? (crashedLately() ? LOWER[detect()] : detect()) : null;
