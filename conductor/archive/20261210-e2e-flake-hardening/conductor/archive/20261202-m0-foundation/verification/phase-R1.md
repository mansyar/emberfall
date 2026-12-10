# Phase R1 — Review Fixes

- **Track:** `20261202-m0-foundation`
- **Phase:** `R1` (review fixes)
- **Date:** `2026-12-02`
- **Branch:** `feat/20261202-m0-foundation`
- **Base:** `64d5fc7`
- **Head:** `5011757`
- **Result:** verified — all six findings fixed; both re-review rounds returned PASS after the fixes.

## Goal

Resolve review findings F1-F6 from `review.md`.

## Findings and fixes

| Finding | Fix |
| --- | --- |
| F1 (High) | `shared/src/codec.ts` now rejects non-finite float32 values in `Reader.f32` and rejects values that overflow float32 in `assertFinite` (`Math.fround`). `server/src/server.ts` also refuses non-finite state coordinates. New tests: encode rejects `x = 1e39`, decode rejects a raw NaN state frame, and the integration suite proves the room keeps broadcasting after a bad frame. |
| F2 (Medium) | The CI wire filter is now `^(shared/\|client/\|server/)`, so lobby, renderer, and static-serving changes also run the container E2E. |
| F3 (Medium) | The cadence test asserts 6-12 snapshots in 400 ms instead of `>= 4`, which catches a 10 Hz regression. |
| F4 (Medium) | `Bun.serve` is configured with `maxPayloadLength: MAX_FRAME_BYTES + 4` (8,196 bytes) instead of Bun's 16 MB default. |
| F5 (Low) | `client/package.json` and `server/package.json` now declare `@emberfall/shared` as `workspace:*`. The root devDependency stays because root-level tests import the package directly and Bun 1.4.5 does not hoist it for them; the workspace edges are now explicit. |
| F6 (Low) | The integrated requirement trace now maps FR-1 through FR-10 to the spec's definitions. |

## Verification

| Command | Result |
| --- | --- |
| `bun run verify` | Pass: 33 files, oxlint clean, 50 files formatted, 105 tests, client and 12.36 kB server builds |
| `bun run test:integration` | Pass: 2 files, 45 tests (new non-finite frame case) |
| `bun run test:coverage` | Pass: 96.57% statements, 93.39% branches, 95.45% functions, 96.53% lines |
| `docker build -t emberfall:test .` | Pass: image `sha256:104b29e271e0dc318d24f8c66d1a4f2e0bb86718270544868d3ab6be044a2540` |
| `bun run smoke:container` | Pass: `/health` 200 and the client served on host port 32773 |
| `bun run test:e2e:smoke` | Pass: two players share a room and see each other move (8.5 s) |

## Outcome

All six findings are fixed with tests or configuration. No acceptance criterion changed.

## Acceptance criteria

| AC | Result |
| --- | --- |
| AC-2 container E2E | Pass after the fixes (8.5 s) |
| AC-3 codec rejection | Pass, extended with non-finite and overflow cases |
| AC-4 `verify` 0 | Pass, 105 tests |
| AC-5 `/health` | Pass from the rebuilt container |
| AC-6 PR container job | Pass, run 46828039719 |
| AC-7/AC-8 | Merge-gated on `main` |
| AC-9 clean clone | Pass at `c7059b8`; no install or script change since |

## Deviations

- The root `@emberfall/shared` devDependency is kept for root-level test resolution while
  `client/` and `server/` now declare explicit `workspace:*` edges (F5). Removing the root
  edge broke `tests/unit` imports under Bun 1.4.5.
