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
  /** The folder of the shelf it's on (a ListFolder's id); none: on its own, above the folders. */
  folder?: string;
  /** Body text alignment in the reader (PDF-style pages use center). */
  align?: 'start' | 'center';
}

/**
 * The canon (CBETA's: some 4,500 works in 部類, its own categories), on the CDN only: tens of thousands of 卷 files,
 * written by scripts/cbeta-import.py. The shelf's index names the version it reads.
 */
export interface Canon {
  version: string;
  source: string;
  /** Where CBETA's terms are (non-profit use; shown with the version, as they ask). */
  notice: string;
  categories: { title: string; works: string[] }[];
  /** By work id: title, translator, 卷 (a count, or the list where they don't run 1…n), characters, has contents (toc.json). */
  works: Record<string, [title: string, byline: string, juans: number | number[], chars: number, toc: 0 | 1]>;
}

export interface AudioEntry {
  id: string;
  title: LocalText;
  /** .mp3 / .ogg / .m4a, relative to the manifest's folder */
  file: string;
  lang?: string;
  /** The folder of the list it's shown in (a ListFolder's id); none, or one the list doesn't have: on its own, above them. */
  folder?: string;
  /**
   * Kept on the CDN only: its content fingerprint there. (The chant library: full-length recordings, over a gigabyte,
   * too large for the repository, so the build never sees them to fingerprint. See scripts/chant-library.mjs.)
   */
  cdn?: string;
  /** Original source filename (often Chinese), kept for cataloguing; not used for playback. */
  original?: string;
}

/** A folder of a list (the chants'): entries name it by its id, and are shown under it in the list's order. */
export interface ListFolder {
  id: string;
  title: LocalText;
}

export interface ThangkaEntry {
  /** Image relative to /assets/thangkas/ (portrait, ~2:3, ≤ 2048px tall). Full-size for the E viewer. */
  file: string;
  title?: LocalText;
  /** Restrict to one hall id (see config/layout.ts); omit to use anywhere. */
  hall?: string;
  /**
   * Exact hang position facing the altar (independent of the hall's world facing):
   * ```
   * 1 2   back wall behind the statues (1 left / 2 right; skip on one-deity halls)
   * 3 6   side walls, nearest the altar
   * 4 7   side walls, middle
   * 5 8   side walls, nearest the door (or 3rd of 4)
   * 11 12 side walls, 4th row nearest the door (halls with `thangkas: 4`, e.g. dongmi)
   * 9 10  the entrance wall, either side of the door
   * ```
   * Left column 3–5, 11; right column 6–8, 12. Omit to keep the painting in the catalog but not hang it.
   */
  slot?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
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
/** Where the CDN is, even in a build that links nothing through it (local dev): for what is kept there only. */
const CDN_HOME = __ASSET_CDN__ || 'https://assets.chenlin9.com';
const cdnOnly = (folder: string, e: AudioEntry) => `${CDN_HOME}/${e.cdn}/${folder}/${e.file}`;
/**
 * A chant's (or any listed recording's) link: one kept on the CDN only, by the fingerprint its entry carries. (In local
 * dev it's tried from this computer first: the CDN hasn't got a new one until it's uploaded.)
 */
/**
 * A chant's link. Library recordings (`file: "library/…"`) stay CDN-only via `cdn`.
 * Git-tracked rituals live under /assets/rituals/ (`file: "rituals/…"`), outside the chants folder.
 */
export const audioUrl = (folder: string, e: AudioEntry) => {
  if (e.cdn && !import.meta.env.DEV) return cdnOnly(folder, e);
  if (e.file.startsWith('rituals/')) return assetUrl('rituals', e.file.slice('rituals/'.length));
  return assetUrl(folder, e.file);
};
/** Where else to try a recording that failed from `url`: our own server after the CDN; for one kept on the CDN only, the CDN after our own. */
export const audioAltUrl = (folder: string, e: AudioEntry, url: string) => ownServerUrl(url) ?? (e.cdn && !url.startsWith(`${CDN_HOME}/`) ? cdnOnly(folder, e) : null);
/** For a file that failed from the CDN (not uploaded yet, say): the same file from our own server (null if it wasn't a CDN one). */
export const ownServerUrl = (url: string) => {
  if (!url.startsWith(`${CDN_HOME}/`)) return null;
  const rest = url.slice(CDN_HOME.length + 1).split('?')[0]; // <hash>/<folder>/<file>
  return bust(`${BASE}/${rest.slice(rest.indexOf('/') + 1)}`);
};
/**
 * A phone's copy of a model (scripts/phoneModels.mjs): its pictures without the sizes larger than the phone keeps (cap:
 * core/phoneMemory.ts pictureCap), a third to a half the download, and the same to see. Null where there's none: a
 * computer, a model with no pictures that large, or not from the CDN (which alone keeps them; in local dev, the dev
 * server makes them).
 */
export function phoneModelUrl(url: string, cap: number) {
  const m = cap ? /^(.*\/models\/)([^/?]+)\.glb(\?.*)?$/.exec(url) : null;
  if (!m || !((__PHONE_MODELS__[`models/${m[2]}.glb`] ?? 0) > cap) || !(url.startsWith(`${CDN_HOME}/`) || import.meta.env.DEV)) return null;
  return `${m[1]}${m[2]}.p${cap}.glb${m[3] ?? ''}`;
}
/** fetch() an asset, from our own server if the CDN fails. */
export async function fetchAsset(url: string) {
  const r = await fetch(url).catch(() => null);
  if (r?.ok) return r;
  const own = ownServerUrl(url);
  if (!own) throw new Error(`could not load ${url}`);
  return fetch(own);
}

export const loadSutras = () => getJson<{ folders?: ListFolder[]; items: SutraEntry[]; cbeta?: { version: string } }>(`${BASE}/sutras/index.json`, { items: [] }).then((m) => ({ folders: m.folders ?? [], items: m.items ?? [], cbeta: m.cbeta }));
/** A file of the canon: from the CDN, under its version (or, where it's on this computer, from our own server: local dev). */
export async function fetchCanon(version: string, path: string) {
  if (import.meta.env.DEV) { // (local dev: from this computer if it's here, without waiting on the CDN, which may not have this version yet)
    const here = await fetch(`${BASE}/sutras/cbeta/${path}`).catch(() => null);
    if (here?.ok && !(here.headers.get('content-type') ?? '').includes('text/html')) return here; // (vite answers a missing file with the page)
  }
  const r = await fetchAsset(`${CDN_HOME}/cbeta-${version}/sutras/cbeta/${path}`);
  // (a server that answers a missing file with the page itself: not the text)
  return (r.headers.get('content-type') ?? '').includes('text/html') ? new Response(null, { status: 404 }) : r;
}
/** One audio catalogue: folders + items (chants/index.json or rituals/index.json). */
export type AudioCatalog = { folders: ListFolder[]; items: AudioEntry[] };

const loadAudioCatalog = (path: string) =>
  getJson<{ folders?: ListFolder[]; items: AudioEntry[] }>(`${BASE}/${path}`, { items: [] }).then((m) => ({
    folders: m.folders ?? [],
    items: m.items ?? [],
  }));

/**
 * Chants and rituals as two separate catalogues (two sections in the 梵唄 panel).
 * Ritual files sit under /assets/rituals/; paths in that index are relative to it.
 */
export const loadChantLibrary = () =>
  Promise.all([loadAudioCatalog('chants/index.json'), loadAudioCatalog('rituals/index.json')]).then(([chants, rituals]) => ({
    chants,
    rituals: {
      folders: rituals.folders,
      items: rituals.items.map((e) => ({
        ...e,
        file: e.file.startsWith('rituals/') || e.file.startsWith('library/') ? e.file : `rituals/${e.file}`,
      })),
    },
  }));
export const loadAmbient = () => getJson<{ items: AudioEntry[] }>(`${BASE}/ambient/index.json`, { items: [] }).then((m) => m.items ?? []);
export const loadThangkas = () => getJson<{ items: ThangkaEntry[] }>(`${BASE}/thangkas/index.json`, { items: [] }).then((m) => m.items ?? []);
/** deity id → .glb file in /assets/models/ */
export const loadModelMap = () => getJson<Record<string, string>>(`${BASE}/models/index.json`, {});

/** One plaque / doorway-mantra variant under /assets/plaques/. */
export interface DoorMantraVariant {
  file: string;
  /** Width ÷ height of the picture. */
  aspect: number;
  /** i18n key for the E prompt / full-screen title. */
  nameKey: string;
  /**
   * Where it hangs: omit / `lintel` = flat banner inside above the door;
   * `flanking` = shaped plaques either side of the front door (十相自在).
   */
  hang?: 'lintel' | 'flanking';
  note?: string;
}
/** /assets/plaques/index.json: variants + which hall door gets which. */
export interface DoorMantraCatalog {
  default: string;
  variants: Record<string, DoorMantraVariant>;
  halls: Record<string, { frontDoorMantra?: string; backDoorMantra?: string; flanking?: string }>;
}
export const loadDoorMantras = () =>
  getJson<DoorMantraCatalog>(`${BASE}/plaques/index.json`, { default: 'zhoupai', variants: {}, halls: {} });
