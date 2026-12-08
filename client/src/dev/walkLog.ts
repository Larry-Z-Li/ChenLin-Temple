/**
 * Local runs only (npm run dev): a walk written down as it's walked, twice a second: where you stand, where the camera
 * is and looks, and the frame rate with what it's made of (core/frameLog.ts). Sent to a listener on this computer
 * (scripts/walk-listen.mjs, port 8799), which keeps it as lines in a file: read afterwards, the slow stretches can be
 * found on the path and drawn again from the same spots. Nothing is sent when no listener answers.
 */
const URL_ = 'http://localhost:8799/walk';
let fails = 0, quiet = 0;

export function walkLog(row: Record<string, string | number | boolean | null>) {
  if (navigator.webdriver) return; // (a test's own browser: not a walk)
  if (quiet > 0) return void quiet--;
  // (text/plain, no-cors: no preflight, and the answer isn't needed)
  fetch(URL_, { method: 'POST', mode: 'no-cors', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(row), keepalive: true }).then(
    () => (fails = 0),
    () => (quiet = Math.min(120, 4 << Math.min(5, fails++))), // (no listener: asked again after a while, ever more rarely)
  );
}
