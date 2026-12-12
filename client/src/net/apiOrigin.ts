/**
 * Same-origin API and WebSocket helpers (www serves the SPA, /api, and /ws together).
 * Optional VITE_WS_URL overrides the socket URL (e.g. local client → remote server).
 */

/** Prefix an `/api/...` path for fetch() (same origin). */
export const apiUrl = (path: string) => path;

/** fetch() an `/api/...` path. */
export function apiFetch(path: string, init?: RequestInit) {
  return fetch(apiUrl(path), init);
}

/** WebSocket base (`.../ws`), before the `?w=` world query. */
export function wsBase(): string {
  const explicit = import.meta.env.VITE_WS_URL as string | undefined;
  if (explicit) return explicit;
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}
