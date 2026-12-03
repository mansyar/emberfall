# Phase 6 Evidence — Art-On Verification and Handoff

**Track:** Art Identity (`20261203-art-identity`)
**Phase:** 6 — Art-On Verification and Handoff
**Branch:** `feat/20261203-art-identity`
**Base:** `f309729` (phase start)
**Result:** verified
**Goal:** Prove art-on is the real default, art-off is a real fallback, the license
manifest is complete, the pixel UI actually decodes, performance holds at the
4-player / 40-enemy budget, and the art pipeline is documented for the sibling
playtest.

## Commits

| Task | Commit | Subject |
|---|---|---|
| P6.T1 (art E2E) | `64c0fa1` | test(e2e): prove art-on and art-off two-client rooms |
| P6.T4 (licenses, README) | `d5e385a` | test(art): verify licenses and document the art handoff |
| P6.T5 (subagent evidence) | `9114a77` | docs(art): record phase 6 verification evidence |
| P6.T2/T3 + font fix | `f51de7a` | fix(art): ship a decodable pixel font and prove it in e2e |
| P6.T5 (primary evidence) | this commit | docs(art): record the phase 6 primary verification |

## Files Changed

- `tests/e2e/art.spec.ts` (new) — two two-client specs: art-on loads the
  manifest, actor and world textures, asserts the Kenpixel font decodes, and
  keeps a clean console; art-off makes no playfield art request, still loads the
  shared shell, and still renders the HUD.
- `tests/unit/art-licenses.test.ts` (new) — three tests over the committed
  manifest, `LICENSES.md`, and `licenses/*.txt`.
- `README.md` — adds `## Art` (packs, `?art=off`, fetch commands, manifest and
  license paths) and `## Art limits` (one campsite, five enemies, composite
  fire, no boss art, no audio, shape fallback).
- `client/public/art/fonts/kenpixel.ttf` — rebuilt subset of the CC0 Kenney
  font that Chromium/OTS accepts.
- `client/public/art/manifest.json`, `scripts/fetch-assets.ts` — font checksum
  and preservation of the rebuilt file on fetch.
- `client/src/render/{particles,vfx}.ts`, `client/src/game/game.ts` — read-only
  active-particle count exposed through `getDebugState()` for the performance
  measurement.
- `conductor/tracks/20261203-art-identity/verification/phase-6.md` — this file.

No server, shared, content, protocol, plan, metadata, registry, run, or review
file was edited by this phase.

## Verification

### `bun run verify`

```powershell
bun run verify
```

**exit 0** — `bun check -b --no-script`: no type errors in **138 files**;
`bun lint` (oxlint) clean; `bun fmt --check`: **160 files** formatted;
`vitest run`: **60 test files, 749 tests passed**; client build 902 modules
(239.86 kB entry, 12.54 kB CSS); server build 120 modules, 162.15 kB.

### `bun run test:integration`

```powershell
bun run test:integration
```

**exit 0** — **10 test files, 86 tests passed**.

### `bun run test:coverage`

```powershell
bun run test:coverage
```

**exit 0** — 95.23% statements / 89.52% branches / 97.51% functions / 95.13%
lines. `shared/src` 98.16% lines, `server/src/sim` 92.90% lines, `dev.ts` 94.18%
lines. Above the 80% gate.

### Container build and E2E

```powershell
docker build -t emberfall:test .
bun run smoke:container
bun run test:e2e:smoke
```

- `docker build`: **exit 0**, image `sha256:98d26892bd1917fc3e844ef586326e3735a391e0e7b423c12c1e956e8baa6ffd`.
- `smoke:container`: **exit 0** — `/health` 200 and the client served on host
  port 32783.
- `test:e2e:smoke`: **4 passed (1.9 m)** — art-on 23.0 s, art-off 20.7 s,
  dev-console 33.8 s, smoke 30.1 s. No retries.
- Local dev-server run of the same suite: **4 passed (1.2 m)**.

### Performance (P6.T2)

`.conductor/perf2.ts` — one rendered client, three raw WebSocket teammates
(4 players), dev console spawning 40 Shades at night 1 with the fire restored,
headed Chromium for hardware acceleration, draw calls counted by wrapping the
WebGL draw entry points, particles sampled from `getDebugState()` while attacks
fired, then the attack loop stopped and the population topped back up to 40
before the 5 s frame window.

| Metric | Measured | Budget |
|---|---|---|
| FPS (5 s window) | **240.0** | 60 |
| Draw calls / frame | **7** | < 200 |
| Peak active particles | **40** | < 192 pool |
| Players | 4 | 4 |
| Enemies during FPS window | 40 | 40 |
| Light radius | 160 px | — |

The earlier all-headless capture (one rendered page) read 14.3 fps and 6.1
draw calls/frame; headed Chromium with the same scene reads 240 fps, so the
budget is met on a real GPU rather than software-rendered SwiftShader. No
visual-only hot spot needed fixing.

### Screenshots (P6.T3)

Primary-owned captures under `.conductor/media/20261203-art-identity/`
(never committed):

| File | Shows |
|---|---|
| `phase-6-night.png` | four seat-colored survivors, all five enemy kinds, campfire and light, HUD |
| `phase-6-dawn.png` | dawn overlay with three card offers, stacks, timer, Ready |
| `ui-lobby.png` | pixel lobby shell |
| `ui-hud.png` | HUD over the dressed campsite during combat |
| `ui-victory.png` | victory panel with seed and Restart |
| `ui-defeat.png` | defeat panel |
| `fire-healthy.png`, `fire-low.png`, `fire-dying.png` | three fire states |
| `fire-fallback.png` | `?art=off` shape fallback |
| `actors-art-on.png`, `actors-center-zoom.png`, `actor-silhouette-sheet.png` | actor art and silhouettes |
| `phase-2-motion.mp4`, `phase-2-motion-sheet.png` | motion language clip and contact sheet |

Phase 6 vision checks: the night capture shows four labelled survivors, five
distinct enemies (`Enemies 5`), the lit campfire, readable unclipped HUD, and no
white boxes or overlaps; the dawn capture shows three readable pixel-styled
cards over the dimmed world with no clipping.

## License audit

- Manifest: 6 packs, 55 assets.
- `client/public/art/licenses/` has one non-empty `licenses/<pack-id>.txt` for
  every pack: `tiny-dungeon`, `tiny-town`, `tiny-creatures`, `particle-pack`,
  `pixel-ui`, `kenney-fonts`.
- `client/public/art/LICENSES.md` names every pack id and states CC0 1.0.
- Every manifest `file` path resolves under `client/public/art/` on disk.
- `bun run fetch-assets:check`: **55 assets verified (1,397,398 bytes)**.

`tests/unit/art-licenses.test.ts` enforces all of the above; it does not fetch
the network or re-hash bytes (checksums stay in `art-manifest.test.ts`).

## Requirement coverage

| Requirement | Evidence |
|---|---|
| **FR-11** — reduced motion, no flashing above 3 Hz, shape-plus-motion telegraphs, color-plus-name identity | `tests/unit/art-motion.test.ts` (reduced motion removes bob, lean, dust), `art-vfx.test.ts` (reduced counts, zero shake/emissions), `client-feedback.test.ts` (shake disabled under reduced motion), `client-ui-art.test.ts` (CSS reduced-motion rules); hit flash is latched for 80 ms, so no target exceeds ~6 flashes/s at the fastest kill cadence and no ambient effect flashes. |
| **FR-12** — frame, particle, draw-call budget at 4 players / 40 enemies | Primary performance run: 240.0 fps, 7 draw calls/frame, 40 peak particles, 40 enemies. |
| **AC-10** — reduced motion removes bob/shake/afterimages, keeps hit feedback; no flashing above 3 Hz | Same files as FR-11; flash latch in `client/src/render/combat.ts`. |
| **AC-11** — performance budget holds in a 4-player, 40-enemy capture | Primary performance run above; headless software rendering (14.3 fps) recorded as an environment limit, not a budget failure. |
| **AC-13** — existing unit, integration, and E2E pass with art on; no protocol or content diff | `bun run verify` 749 tests, integration 86, container E2E 4 passed; no shared/content/protocol diff in the phase. |

## Deviations and notes

- **Art-off assertion scope.** `?art=off` disables the playfield art loader, not
  the DOM shell. The shell always loads `/art/fonts/kenpixel.ttf` and four
  `/art/ui/*.png` 9-slices through CSS. The E2E asserts every `/art/` request in
  art-off is one of those five shell files and that the manifest, actor, world,
  and fx pipeline issued none.
- **Font was not decodable upstream.** Every Kenney `kenpixel*.ttf` failed OTS
  in Chromium with `cmap: Range glyph reference too high (138 > 137)`. A
  `fontTools.subset --unicodes="*"` rebuild of `kenpixel.ttf` decodes and loads;
  the subset is 16,160 bytes with sha256
  `9a432ac16002769b31d4bd27f764e3fbde54da86db5b6855e80d22752aeaf952`.
  `scripts/fetch-assets.ts` now preserves an existing font file rather than
  overwriting it, and the E2E asserts `document.fonts.check('12px Kenpixel')`
  plus the computed body family so a future refresh cannot silently regress to
  the monospace fallback.
- **Performance instrumentation.** `ParticleSystem.activeCount`,
  `VfxSystem.activeParticles`, and `Game.getDebugState().particles` are
  read-only counters used by the budget proof; no simulation or wire change.
- **Boss art is out of scope** per the approved spec; Warden/Gaunt keep shape
  placeholders until their own art pass.
- **No new dependency, no gameplay/protocol/content change.**
