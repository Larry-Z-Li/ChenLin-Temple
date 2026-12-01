/**
 * How able this phone is, for its defaults (computers keep theirs: null). Worked out once, from what the browser will
 * say: on Android, its memory (deviceMemory), cores and graphics chip (WebGL's renderer name); on an iPhone, which
 * hides its model and memory, its screen (the 375-point-wide, 2× ones are the iPhone 6, 7, 8 and SE: older chips and
 * 2–3 GB). Defaults only: whatever the player picks in Settings stands, and every tier still falls back when it sags.
 *  - 'weak': stays on low graphics (never tries high), 30 frames a second, starts at 1× sharpness, 1 detailed statue.
 *  - 'mid': starts low and tries high once it runs smoothly (as every phone did), 60 a second, 3 detailed statues.
 *  - 'strong': tries high almost at once (and starts high once it has held), 60 a second, 5 detailed statues.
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
    return w >= 390 && dpr >= 3 ? 'strong' : 'mid'; // (390 and wider at 3×: iPhone 12 and later; X/XS/11 Pro, 375 at 3×: mid)
  }
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 0, cores = navigator.hardwareConcurrency || 0;
  const gpu = gpuName();
  const oldGpu = /Adreno \(TM\) [2-5]\d\d|Mali-(4|T)|Mali-G(31|51|52|57)\b|PowerVR|GE8\d{3}|Vivante|VideoCore|SwiftShader|llvmpipe/i.test(gpu);
  const newGpu = /Adreno \(TM\) (6[4-9]\d|[7-9]\d\d)|Mali-G(7[1-9]|[7-9]\d0)\b|Immortalis|Xclipse/i.test(gpu);
  if ((mem && mem <= 3) || (cores && cores <= 4) || oldGpu) return 'weak';
  if (newGpu && (!mem || mem >= 6)) return 'strong';
  return 'mid';
}

/** This phone's tier, or null on a computer (a mouse: its own defaults, unchanged). */
export const phoneTier: PhoneTier | null = coarse && typeof window !== 'undefined' ? detect() : null;
