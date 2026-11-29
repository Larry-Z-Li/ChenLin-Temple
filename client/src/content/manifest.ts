/**
 * Loads the JSON manifests under /assets. Missing or broken manifests resolve to empty lists,
 * so the temple works before any content is imported.
 */
type LocalText = string | Record<string, string>;

export interface SutraEntry {
  id: string;
  title: LocalText;
  /** .md or .txt, relative to /assets/sutras/ */
  file: string;
  /** Language of this file; entries sharing a `group` are translations of one text. */
  lang?: string;
  group?: string;
}

export interface AudioEntry {
  id: string;
  title: LocalText;
  /** .mp3 / .ogg / .m4a, relative to the manifest's folder */
  file: string;
  lang?: string;
}

export interface ThangkaEntry {
  /** Image relative to /assets/thangkas/ (portrait, ~2:3, ≤ 2048px tall). */
  file: string;
  title?: LocalText;
  /** Restrict to one hall id (see config/layout.ts); omit to use anywhere. */
  hall?: string;
}

const cache = new Map<string, Promise<unknown>>();

/** Bust browser/CDN caches when a new deploy ships (empty in local dev). */
const bust = (url: string) => (__BUILD__ ? `${url}?v=${encodeURIComponent(__BUILD__)}` : url);

async function getJson<T>(url: string, fallback: T): Promise<T> {
  const keyed = bust(url);
  if (!cache.has(keyed)) {
    cache.set(
      keyed,
      // no-store: don't reuse a stale index.json from disk cache after a deploy
      fetch(keyed, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : fallback))
        .catch(() => fallback),
    );
  }
  return cache.get(keyed) as Promise<T>;
}

const BASE = `${import.meta.env.BASE_URL}assets`;
/**
 * An asset's link: from the CDN when there is one (see vite.config.ts), by its content fingerprint, so the link only
 * changes when the file does and browsers keep it between deploys; otherwise (or for a file the build didn't see) from
 * our own server, with the build's ?v=. The lists (index.json) always come from our own server: small, and must be today's.
 */
export const assetUrl = (folder: string, file: string) => {
  const key = `${folder}/${file}`, hash = __ASSET_HASHES__[key];
  return __ASSET_CDN__ && hash && !file.endsWith('index.json') ? `${__ASSET_CDN__}/${hash}/${key}` : bust(`${BASE}/${key}`);
};
/** For a file that failed from the CDN (not uploaded yet, say): the same file from our own server (null if it wasn't a CDN one). */
export const ownServerUrl = (url: string) => {
  if (!__ASSET_CDN__ || !url.startsWith(`${__ASSET_CDN__}/`)) return null;
  const rest = url.slice(__ASSET_CDN__.length + 1).split('?')[0]; // <hash>/<folder>/<file>
  return bust(`${BASE}/${rest.slice(rest.indexOf('/') + 1)}`);
};
/** fetch() an asset, from our own server if the CDN fails. */
export async function fetchAsset(url: string) {
  const r = await fetch(url).catch(() => null);
  if (r?.ok) return r;
  const own = ownServerUrl(url);
  if (!own) throw new Error(`could not load ${url}`);
  return fetch(own);
}

export const loadSutras = () => getJson<{ items: SutraEntry[] }>(`${BASE}/sutras/index.json`, { items: [] }).then((m) => m.items ?? []);
export const loadChants = () => getJson<{ items: AudioEntry[] }>(`${BASE}/chants/index.json`, { items: [] }).then((m) => m.items ?? []);
export const loadAmbient = () => getJson<{ items: AudioEntry[] }>(`${BASE}/ambient/index.json`, { items: [] }).then((m) => m.items ?? []);
export const loadThangkas = () => getJson<{ items: ThangkaEntry[] }>(`${BASE}/thangkas/index.json`, { items: [] }).then((m) => m.items ?? []);
/** deity id → .glb file in /assets/models/ */
export const loadModelMap = () => getJson<Record<string, string>>(`${BASE}/models/index.json`, {});
