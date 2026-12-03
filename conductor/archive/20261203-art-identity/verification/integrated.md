# Integrated Verification — Art Identity

**Track:** `20261203-art-identity`
**Branch:** `feat/20261203-art-identity`
**Base:** `572f6d5`
**Head:** `9f0199b` (code at `b4dbec2`; review record after)
**Date:** 2026-12-03

## Layer results

| Layer | Command | Result |
|---|---|---|
| Static | `bun check -b`, `oxlint`, `bun fmt --check` | 140 files typechecked, lint clean, 162 files formatted |
| Unit | `bun run test` | 62 files / 763 tests passed |
| Coverage | `bun run test:coverage` | 95.23% statements / 89.52% branches / 97.51% functions / 95.13% lines (gate 80) |
| Integration | `bun run test:integration` | 10 files / 86 tests passed |
| Container build | `docker build -t emberfall:test .` | exit 0, `sha256:7e31a6ec8c20…994053` |
| E2E | `bun run test:e2e:smoke` | 4 passed in 1.9 min (art on 8.8 s, art off 4.1 s, dev console 57.0 s, smoke 40.3 s) |
| Performance | `.conductor/perf2.ts` (headed) | 240 fps, 7 draw calls/frame, 40 peak particles, 4 players / 40 enemies |
| Assets | `bun run fetch-assets:check` | 55 assets verified, 1,397,398 bytes |

`bun run verify`, `bun run test:integration`, coverage, the final image build, and
the four-test container E2E were rerun at the R2 code head. The review record
commit after it changes no runtime code.

## Requirement trace

| ID | Status | Evidence |
|---|---|---|
| FR-1 pinned manifest | covered | `client/public/art/manifest.json`, `tests/unit/art-manifest.test.ts`, `fetch-assets:check` |
| FR-2 four palette survivors | covered | `client/src/render/actors.ts`, `tests/unit/client-player-color.test.ts`, `phase-6-night.png` |
| FR-3 five enemy silhouettes | covered | `client/src/render/combat.ts`, `actor-silhouette-sheet.png`, `tests/unit/art-actors.test.ts` |
| FR-4 composite fire, three states | covered | `client/src/render/fire.ts`, `fire-healthy/low/dying.png`, `tests/unit/art-world.test.ts` |
| FR-5 campsite tiles/props | covered | `client/src/render/world.ts`, `tests/unit/art-world.test.ts`, `phase-6-night.png` |
| FR-6 motion language | covered | `client/src/render/motion.ts`, `phase-2-motion.mp4`, `tests/unit/art-motion.test.ts` |
| FR-7 combat VFX | covered | `client/src/render/vfx.ts`, `tests/unit/art-vfx.test.ts` |
| FR-8 projectile/glob/ember sprites | covered | `client/src/render/combat.ts`, `tests/unit/client-projectiles.test.ts` |
| FR-9 pixel UI shell | covered | `client/src/styles/*`, `tests/unit/client-ui-art.test.ts`, `ui-*.png` |
| FR-10 `?art=off` fallback | covered | `client/src/render/assets.ts`, `tests/e2e/art.spec.ts` art-off, `fire-fallback.png` |
| FR-11 accessibility | covered | reduced-motion and flash-latch tests; `art-motion`, `art-vfx`, `client-feedback`, `client-ui-art` |
| FR-12 performance budget | covered | performance run above |
| NFR-1 no server/wire/content change | covered | phase diffs touch client, art data, tests, docs only; no `shared/`, `server/`, `content/` changes |
| NFR-2 60 fps at 4p/40e | covered | 240 fps headed; headless software rendering (14.3 fps) recorded as an environment limit |
| NFR-3 integer scaling/letterboxing | covered | existing `--playfield-scale` integer scaling retained; no CSS scaling change |
| NFR-4 offline deterministic assets | covered | committed `client/public/art/**`; manifest preload sorted by id |
| NFR-5 source/license/checksum | covered | `art-licenses.test.ts`, `LICENSES.md`, `fetch-assets:check` |
| NFR-6 URL-selected fallback | covered | `readArtMode`, `tests/e2e/art.spec.ts` |
| NFR-7 accessibility floor | covered | focus-visible, reduced motion, shape plus motion telegraphs, color plus name |
| NFR-8 no per-frame allocation hot path | covered | fixed 192-sprite pool, reused sprites, pure state updates |
| NFR-9 data-driven art | covered | manifest ids, palette tokens, per-kind sprite ids |
| AC-1 no raw shapes in art-on play | covered | `phase-6-night.png`, E2E art-on |
| AC-2 enemy silhouettes at 16 px | covered | `actor-silhouette-sheet.png` |
| AC-3 four distinguishable players | covered | seat colors ring plus name in `phase-6-night.png` |
| AC-4 fire states and light radius | covered | `fire-*.png`, `art-world.test.ts` |
| AC-5 props align, edge readable | covered | `art-world.test.ts`, `phase-6-night.png` |
| AC-6 step/bob/lean/dust/afterimages | covered | motion clip and `art-motion.test.ts` |
| AC-7 VFX on correct events | covered | `art-vfx.test.ts`, motion clip |
| AC-8 shared UI shell | covered | `ui-lobby/hud/dawn/victory/defeat.png`, `client-ui-art.test.ts` |
| AC-9 art-off playable | covered | `art.spec.ts` art-off, `fire-fallback.png` |
| AC-10 reduced motion, no >3 Hz flash | covered | reduced-motion tests, 80 ms flash latch |
| AC-11 performance budget | covered | performance run above |
| AC-12 manifest/licenses/checksums | covered | `art-licenses.test.ts`, `fetch-assets:check` |
| AC-13 tests pass, no protocol/content diff | covered | verify 749, integration 86, container E2E 4 passed |

## Known limits and deviations

- **Font rebuild.** Upstream Kenney `kenpixel.ttf` fails Chromium OTS
  (`cmap: Range glyph reference too high (138 > 137)`). The committed font is a
  `fontTools.subset --unicodes="*"` rebuild (16,160 bytes) that decodes; the E2E
  asserts `document.fonts.check('12px Kenpixel')` and the computed family, so a
  future refresh cannot silently fall back.
- **Art-off shell.** `?art=off` disables the playfield loader; the DOM shell
  still loads the font and four 9-slice panels. The E2E allowlists exactly those
  five paths and forbids every other `/art/` request.
- **Boss art deferred.** Warden and Gaunt keep shape placeholders until their
  gameplay tracks.
- **UI scale setting absent.** The 1×/1.5×/2× setting remains RM-6; this track
  only proves the shell at the default scale.
- **Headless performance.** Software-rendered SwiftShader reads ~14 fps; the
  budget is proven on headed hardware acceleration (240 fps), which is the
  mid-range desktop target.
- **One arena.** Only the campsite is dressed; chapel and pond remain shapes.
- **No audio.** Audio is out of scope for this track.
- **Lifecycle debt.** If `app.init` rejects or the canvas append throws, the
  local `Application` is not disposed; and the N1/N2 start guards are proven by
  typecheck/inspection rather than a dedicated regression test. Both are Low
  review findings (R3-1, R3-2) accepted for this track.

## Commands run

```powershell
bun run verify
bun run test:integration
bun run test:coverage
bun run fetch-assets:check
docker build -t emberfall:test .
bun run smoke:container
bun run test:e2e:smoke
$env:PERF_HEADED='1'; bun run .conductor/perf2.ts
```
