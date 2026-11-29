// Content fingerprints of the game's assets (client/public/assets), shared by the build (vite.config.ts: the links it
// bakes in) and scripts/upload-assets.mjs (the keys it stores them under on R2), so the two always agree:
//   'models/cundi.glb' → 'a1b2c3d4e5' (the first 10 hex of the file's SHA-256)
// A file is linked as <cdn>/<hash>/<folder>/<file>: the link changes only when the file does, so browsers keep it from
// one deploy to the next, and a file not uploaded yet is simply missing there (the game then fetches it from our server).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Never on the CDN: raw/zip sources, mac clutter, names with spaces, and the dev-only texture comparisons. */
export const skipAsset = (rel) =>
  /(^|\/)\.|\.raw\.glb$|\.zip$|\.pdf$| /.test(rel) || rel.startsWith('texture-mocks/');

/** Every asset file under `root` (relative, '/'-separated), or just `only` if given. */
export function assetHashes(root, only) {
  const out = {};
  const files = only ?? (function walk(dir) {
    return readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : [relative(root, p).split(sep).join('/')];
    });
  })(root);
  for (const rel of files) {
    if (skipAsset(rel)) continue;
    out[rel] = createHash('sha256').update(readFileSync(join(root, rel))).digest('hex').slice(0, 10);
  }
  return out;
}
