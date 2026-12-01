// The chant library: full-length recordings in client/public/assets/chants/library/ (over a gigabyte: not in the
// repository, see .gitignore). They're listed in chants/index.json like any chant, with `file: "library/<id>.m4a"` and
// `cdn`: the file's content fingerprint, which is how the game links it on the CDN (the build never sees the file, so
// it can't fingerprint it itself). This writes those fingerprints:
//   node scripts/chant-library.mjs        (after adding or re-encoding a library chant; then upload-assets.mjs sends it)
// To add one: encode it as the add-chant skill says, into chants/library/, and list it in index.json with its folder.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetHashes } from './assetHashes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../client/public/assets'), path = join(root, 'chants/index.json');
const index = JSON.parse(readFileSync(path, 'utf8'));
let stamped = 0, same = 0, absent = 0;
for (const e of index.items) {
  if (!e.file.startsWith('library/')) continue;
  const rel = `chants/${e.file}`;
  if (!existsSync(join(root, rel))) { // (not on this computer: its fingerprint stays as it is)
    absent++;
    if (!e.cdn) console.warn(`  ${e.file}: not here and never fingerprinted: it won't play`);
    continue;
  }
  const hash = assetHashes(root, [rel])[rel];
  if (e.cdn === hash) same++;
  else (e.cdn = hash), stamped++;
}
if (stamped) writeFileSync(path, JSON.stringify(index, null, 2) + '\n');
console.log(`library chants: ${stamped} fingerprinted, ${same} unchanged, ${absent} not on this computer`);
