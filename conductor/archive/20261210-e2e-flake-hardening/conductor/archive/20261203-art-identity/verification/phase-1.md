# Phase 1 Verification — Asset Pipeline and Fallback

## Goal

A pinned, checksummed CC0 art subset is committed under `client/public/art`,
described by a manifest, reproducible through a fetch script, and loadable at
runtime. `?art=off` keeps the shape renderer, and a missing texture falls back
instead of breaking the client. No sprites are rendered in this phase.

## Commits

| Task | Commit | Summary |
| --- | --- | --- |
| P1.T1 | `a4cc6b7` | `feat(art): add pinned CC0 asset subset and manifest` |
| P1.T3 | `f301a6b` | `feat(art): add manifest loader and art toggle` |
| P1.T2 | `37411a2` | `feat(art): add asset fetch, checksum, and license pipeline` |
| P1.T4 | this commit | `test(art): prove manifest checksums and shape fallback` (adds the test and this file) |

T3 committed before T2 because `scripts/fetch-assets.ts` imports
`validateManifest` / `verifyManifestFiles` from `client/src/render/assets.ts`.

## Commands and result

| Command | Result |
| --- | --- |
| `bun run verify` | exit 0 — 122 files typecheck, oxlint clean, 143 files formatted, 53 test files / 665 tests passed, client and server build |
| `bun run fetch-assets:check` | exit 0 — `art: 55 assets verified (1399306 bytes)` |
| `bun run fetch-assets` | exit 0 after the Tiny Town archive pin was refreshed — downloads all six archives, verifies every archive hash, extracts, recopies, and re-verifies all 55 files |
| `bun x vitest run tests/unit/art-manifest.test.ts` | exit 0 — 19 focused tests |

`bun run fetch-assets:check` is the declared package script and runs the same
command (`bun run scripts/fetch-assets.ts --check`); the first sandbox attempt
rejected that exact colon-form invocation, so the equivalent `bun run
fetch-assets --check` was used first. The colon form was then run by the primary
and passed.

## Asset footprint

- **55 assets** across six packs (`tiny-dungeon`, `tiny-town`, `tiny-creatures`,
  `particle-pack`, `pixel-ui`, `kenney-fonts`).
- **1,399,306 bytes** committed under `client/public/art` for manifest-listed
  assets. This excludes `LICENSES.md` and the six `licenses/*.txt` copies.

Largest five committed files:

| Bytes | File |
| --- | --- |
| 100,419 | `fx/spark_02.png` |
| 96,339 | `fx/fire_01.png` |
| 86,644 | `fx/smoke_02.png` |
| 86,394 | `fx/fire_02.png` |
| 86,344 | `fx/smoke_01.png` |

Dimensions recorded in the manifest come from the PNG IHDR: 16x16 tiles,
props, and actors; 512x512 particle effects; 48x48 UI panels (44x44 inset);
`font.kenpixel` is recorded as 0x0. The manifest lists packs in the brief's
table order and assets sorted by id.

## Art-on / art-off and fallback

- `readArtMode('')` and `readArtMode('?art=on')` return `'on'`; only
  `?art=off` returns `'off'`. Unrelated params (`?debug=1`) and unknown values
  (`?art=maybe`) keep art on. Covered by `readArtMode` tests in
  `tests/unit/art-manifest.test.ts`.
- `AssetLoader.preload()` preloads in sorted-id order with `Promise.allSettled`;
  successful textures are kept, per-asset failures are recorded in `missing`,
  and `get(id)` returns `null` for a failed, null, or unknown id. A caller can
  therefore keep drawing its shape for that id; the loader never throws and
  never aborts the remaining assets.
- A missing or unreadable manifest surfaces as a thrown load error at the call
  site (`loadArtManifest`); nothing is loaded at module import time, so importing
  the module in Node does not touch `window`, `document`, or WebGL.

## AC mapping

- **AC-9 (`?art=off` restores shapes; game remains playable):** `readArtMode`
  is URL-selected (not a build flag, NFR-6) and tested for on/off/unrelated
  values. `AssetLoader.get` returning `null` gives every consumer a
  per-asset shape fallback, so one bad file cannot take down the renderer.
- **AC-12 (manifest, licenses, checksums complete; fetch verification passes):**
  all 55 files are in `manifest.json` with pack, source path, dimensions, and
  sha256; `LICENSES.md` names all six packs (including the Pixel UI Pack and
  Kenney Fonts), authors, CC0 1.0, archive URLs, and optional attribution;
  original license texts are copied under `licenses/`. `verifyManifestFiles`
  hashes every committed file and reports zero mismatches.

## Deviations

- `.gitignore` gained `.cache/` (outside the listed `Touches`) so the fetch
  cache stays untracked as the brief requires.
- License files are copied as `licenses/<pack-id>.txt` instead of their source
  names, because six packs would otherwise collide on `License.txt` /
  `license.txt`. Contents are unchanged.
- `scripts/fetch-assets.ts` also accepts `--source <dir>` (copy from
  pre-extracted packs) and `--write` (regenerate manifest dimensions and
  checksums). These bootstrap the manifest without network access; the default
  `bun run fetch-assets` path still downloads, verifies archive sha256, extracts,
  copies, and re-verifies. Neither flag is part of `bun run verify`.
- The first `bun run fetch-assets` run found that the live OpenGameArt Tiny Town
  archive had been repacked: same selected tile bytes, new archive bytes
  (`861e7385…`, 182,262 bytes, license text says 1.0). The pin was refreshed in
  `scripts/fetch-assets.ts` and `manifest.json`, and `licenses/tiny-town.txt`
  was recopied. No committed sprite changed.
- No `server/`, `shared/`, `content/`, gameplay, UI, or existing render module
  was touched.

## Primary verification

Independent rerun by the primary at the head that includes the Tiny Town pin
refresh.

| Check | Result |
| --- | --- |
| `git diff --stat f390ef5..HEAD` | 69 files, +2,074; only `client/public/art/**`, `client/src/render/assets.ts`, `scripts/fetch-assets.ts`, `package.json`, `.gitignore`, `tests/unit/art-manifest.test.ts`, and this evidence |
| `bun run fetch-assets:check` | exit 0 — 55 assets, 1,399,306 bytes |
| `bun run fetch-assets` | exit 0 after pin refresh — all six archives downloaded, hashes matched, extraction and recopy clean |
| `bun x vitest run tests/unit/art-manifest.test.ts` | exit 0 — 19 tests |
| `bun run verify` | exit 0 — 122 files typechecked, oxlint clean, 143 formatted, 53 files / 665 tests, client 893 modules / 446.34 kB, server 162.15 kB |

Diff audit: no `server/`, `shared/`, `content/`, gameplay, UI, or existing render
module changed. The only primary fix is the Tiny Town archive pin (live archive
repacked, selected sprite bytes identical) plus its license recopy. The manifest
has 55 unique sorted ids, six packs, and a matching sha256 for every file.
`?art=off` is URL-selected and the loader returns `null` per missing asset, so
AC-9 and AC-12 are proven at pipeline level. Visual art integration is
intentionally absent until Phase 2+.
