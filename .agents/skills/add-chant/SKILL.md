---
name: add-chant
description: >-
  Import a chant audio file into Chenlin Academy / temple: copy into
  client/public/assets/chants, match loudness to the reference chant,
  encode as English-named .m4a, and register in index.json. Use when the
  user adds a chant, mantra, 梵唄, mp3/m4a for /assets/chants, or asks to
  normalize/loudness-match a chant to om-mani-padme-hum.
---

# Add chant

## Goal

Land a new playable chant in `client/public/assets/chants/` with loudness matched to the house reference, an English kebab-case filename, and an `index.json` entry.

## Target loudness

Hardcoded **−24.13 LUFS** (from `om-mani-padme-hum.m4a`). Do not re-measure that file. Do not use a generic −16 LUFS target.

## Steps

1. **Resolve source** — path the user gave, or `~/Downloads/<name>` (Windows: `$env:USERPROFILE\Downloads`). Confirm the file exists.
2. **Choose English id / filename** — ASCII kebab-case, Sanskrit or English preferred (e.g. `ksitigarbha-ten-wheels.m4a`). `id` in JSON = basename without extension. Mirror existing ids (`yaoshi-bhaisajyaguru`, `om-mani-padme-hum`).
3. **Measure source + encode** — run the helper (requires `ffmpeg` on PATH):

   ```bash
   python .agents/skills/add-chant/scripts/normalize_chant.py "<source>" "client/public/assets/chants/<id>.m4a"
   ```

   Script measures source `input_i`, applies `gain = −24.13 − src_i`, encodes AAC LC 44100 stereo ~96k.
4. **Cleanup** — if a Chinese-named or `.mp3` copy was left in `chants/`, delete it after a successful encode. Leave the Downloads original alone unless the user asks.
5. **Register** — append to `client/public/assets/chants/index.json` `items`:

   ```json
   {
     "id": "<id>",
     "title": {
       "en": "<English title>",
       "zh-Hant": "<繁體>",
       "zh-Hans": "<简体>",
       "ja": "<日本語>",
       "ko": "<한국어>"
     },
     "file": "<id>.m4a"
   }
   ```

   Keep JSON valid (comma before the new object). Prefer titles consistent with nearby entries (mantra / 咒 / 真言 wording).
6. **Verify** — file exists under `chants/`; `file` in index matches; optional: LUFS ≈ −24.13 (±0.5).

## The library (many, or long, recordings)

The chants above live in git. A batch of full-length recordings does not: `client/public/assets/chants/library/` is
gitignored (over a gigabyte) and reaches players from the CDN only. For one of those:

1. Encode it the same way, into `chants/library/<id>.m4a`.
2. List it in `index.json` with `"file": "library/<id>.m4a"` and a `"folder"` (one of the ids under `folders`).
3. Run `node scripts/chant-library.mjs`: it writes the file's fingerprint into the entry (`cdn`), which is how the game links it.
4. `node scripts/upload-assets.mjs` sends it before a push.

## Do not

- Skip `index.json` (UI loads only listed tracks)
- Keep non-ASCII filenames in `chants/`
- Re-read `om-mani-padme-hum.m4a` for loudness
- Commit unless the user asks

## Example

User: `downloads/地藏十輪咒.mp3 add to chants`

→ `ksitigarbha-ten-wheels.m4a`, titles en **Kṣitigarbha Ten Wheels Mantra** / zh-Hant **地藏十輪咒**, ~−24.13 LUFS.
