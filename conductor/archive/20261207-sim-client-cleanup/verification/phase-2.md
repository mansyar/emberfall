# Phase 2 Verification — Modularize `client/src/game/game.ts`

- Track: `20261207-sim-client-cleanup`
- Phase: 2 — Modularize `client/src/game/game.ts`
- Date: 2026-12-07
- Branch: `chore/20261207-sim-client-cleanup`
- Base commit: `d80478fd073e4ffa688bd9356099cd45ab0a6921`
- Head commit: `6c3304f` (`refactor(client): modularize game.ts and add ground-effects layer`)
- Result: **verified**

## Summary

`client/src/game/game.ts` was 2,037 lines; it is now 593 lines (≤ 600) of
lifecycle, wiring, and public API delegation. Behaviour was moved into focused
sibling modules: `game-types.ts`, `visual-motion.ts`, `debug-bridge.ts`,
`world-layers.ts`, `combat-controller.ts`, `boss-controller.ts`,
`entity-sync.ts`, `simulation-controller.ts`, `run-controller.ts`, and
`presentation.ts`. All eight original public exports (`Game`, `LocalState`,
`ShotUpload`, `HitUpload`, `GameCallbacks`, `GameAudio`, `GameOptions`,
`aimRadFromPointer`) remain exported with unchanged signatures. The runtime
import graph under `client/src/game/` is acyclic. Dawn-flare bursts now mount on
a dedicated `groundEffectLayer` inserted between `arena.container` and the
ember/enemy/boss/player layers, with a headless unit test asserting that order.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| static | `bun check -b` (final) | 0 | No type errors in 203 files across 1 project. |
| static | `bun lint` (final) | 0 | `oxlint` produced no warnings or errors. |
| static | `bun fmt --check` (final) | 0 | All 229 files are formatted. |
| unit | `vitest run` (via verify) | 0 | 80/80 test files, 1218/1218 tests passed, including `tests/unit/client-layer-order.test.ts` (2 tests). |
| integration | `vitest run` (via verify, includes `tests/integration/**`) | 0 | Same 80/80 run; no integration regressions. |
| build | `bun run build` (via verify) | 0 | Client Vite build (931 modules) and server Bun bundle (128 modules) succeeded. |
| phase | `bun run verify` (final, twice on the final tree) | 0 | Exit 0 cleanly in both runs; zero lint warnings after removing an unused type import. |
| structural | `bun .conductor/evidence/phase-2-cycle-check.mjs` | 0 | Runtime import DFS reports `cycles: (none)` across all 27 `client/src/game/*.ts` modules. |
| structural | export-parity check vs. `d80478fd` | 0 | 8 original exports, 0 missing, 0 added. |
| structural | line count of `client/src/game/*.ts` | 0 | `game.ts` 593 lines (≤ 600); all 27 files counted below. |

The exact phase command `bun run verify` was run synchronously in the foreground
against the final tree and exited 0. Earlier iterations failed during extraction
(missing type imports, unresolved value exports, a lint warning); all were
resolved before the final runs. No E2E command was run: the phase brief excludes
E2E from this phase's verification.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-2 | `game.ts` decomposed into focused modules, ≤ 600 LOC, preserving the `Game` API and `aimRadFromPointer` | 593 lines; 10 new sibling modules; export-parity check reports 8/8 original exports with 0 missing/added; `client/src/main.ts`, `client/src/debug.ts`, and all tests compile unchanged; idempotent `destroy()` retained with `destroyed` guard and mid-`start()` guards after each await | pass |
| FR-7 | Dawn-flare bursts mounted on a ground-effects layer above `arena.container` and below ember/enemy/boss/player layers | `createWorldLayers()` yields `background, arena, groundEffects, ember, enemy, boss, player, glob, projectile, effect`; `showFlareBurst` delegates to `attachFlareBurst(self.groundEffectLayer, visual)`; `tests/unit/client-layer-order.test.ts` asserts the ordering and that the flare container is attached only to `groundEffectLayer` | pass |
| NFR-1 | Zero wire/protocol changes | No changes under `shared/`; `shared/src/protocol.ts`, `shared/src/codec.ts`, and `PROTOCOL_VERSION` untouched; no client code changes a packet shape | pass |
| NFR-2 | Behavior preservation; existing tests unweakened | No existing test assertions were changed; the only test change is the added `client-layer-order.test.ts`; 1218/1218 unit + integration tests pass (E2E excluded by the brief and deferred to integration verification) | pass (E2E deferred) |
| NFR-3 | `bun run verify` clean; coverage gate on new/modified `server/` code | `bun run verify` exit 0 with zero errors/warnings; no `server/` code was modified in Phase 2, so the ≥ 80% gate is unchanged from Phase 1 and remains satisfied; client code is excluded from the coverage gate | pass |
| NFR-4 | Acyclic module graph in `client/src/game/` | `.conductor/evidence/phase-2-cycle-check.log` reports `cycles: (none)`; controllers depend on the type-only `GameInternals` host, erased at runtime; `boss-controller.ts → combat-controller.ts` is one-directional | pass |
| AC-2 | `game.ts` ≤ 600 lines; `bun check -b`, `bun run build:client`, and all client unit tests pass | 593 lines; `bun check -b` 203 files / 0 errors; Vite client build succeeded; 80/80 test files and 1218/1218 tests pass | pass |
| AC-7 | Client unit test asserts ground-effects layer order relative to arena and actor layers | `tests/unit/client-layer-order.test.ts` compares `worldLayerOrder()` to `WORLD_LAYER_ORDER` and asserts `groundEffects` immediately follows `arena` and precedes `ember`, `enemy`, `boss`, and `player`; 2/2 tests pass | pass |

## Line counts (`client/src/game/*.ts`)

| File | Lines |
| --- | --- |
| `ammo.ts` (unchanged) | 107 |
| `boss-controller.ts` (new) | 210 |
| `boss.ts` (unchanged) | 446 |
| `collision.ts` (unchanged) | 28 |
| `combat-controller.ts` (new) | 252 |
| `conditions.ts` (unchanged) | 53 |
| `constants.ts` (unchanged) | 79 |
| `control.ts` (unchanged) | 35 |
| `dash.ts` (unchanged) | 99 |
| `debug-bridge.ts` (new) | 131 |
| `entity-sync.ts` (new) | 401 |
| `feedback.ts` (unchanged) | 30 |
| `game-types.ts` (new) | 286 |
| `game.ts` | **593** (≤ 600) |
| `health.ts` (unchanged) | 135 |
| `input.ts` (unchanged) | 135 |
| `interpolation.ts` (unchanged) | 387 |
| `movement.ts` (unchanged) | 76 |
| `player-color.ts` (unchanged) | 93 |
| `presentation.ts` (new) | 113 |
| `projectiles.ts` (unchanged) | 121 |
| `revive.ts` (unchanged) | 171 |
| `run-controller.ts` (new) | 199 |
| `simulation-controller.ts` (new) | 229 |
| `stoke.ts` (unchanged) | 119 |
| `visual-motion.ts` (new) | 91 |
| `world-layers.ts` (new) | 108 |

## Evidence paths

- Final `bun run verify` output: `.conductor/evidence/verify-p2-final.log`
- Verify exit code: `.conductor/evidence/verify-p2-exit.txt`
- Runtime import graph / cycle check: `.conductor/evidence/phase-2-cycle-check.mjs`
- Cycle-check output: `.conductor/evidence/phase-2-cycle-check.log`
- Line counts: `.conductor/evidence/phase-2-line-counts.txt`
- Refactored entry point: `client/src/game/game.ts`
- New client modules: `client/src/game/game-types.ts`, `visual-motion.ts`,
  `debug-bridge.ts`, `world-layers.ts`, `combat-controller.ts`,
  `boss-controller.ts`, `entity-sync.ts`, `simulation-controller.ts`,
  `run-controller.ts`, `presentation.ts`
- New test: `tests/unit/client-layer-order.test.ts`
- Task commit: `6c3304f` (`refactor(client): modularize game.ts and add ground-effects layer`)

## Deviations

- E2E tests were not run: the phase brief explicitly excludes them. NFR-2 is
  therefore evidenced by the full unit + integration run (1218 tests) and E2E
  is deferred to integration verification.
- No `bun run test:coverage` re-run: Phase 2 touches only client code, which the
  coverage config excludes; the ≥ 80% gate on `server/` code is unchanged from
  Phase 1.
- The code for all three tasks is in one task-level commit. The extraction is
  mutually dependent, so splitting it into non-verifying intermediate commits
  would not improve reviewability.

## Notes

- `Game implements GameInternals`; `GameInternals` is imported as a type only by
  every controller, so there is no runtime dependency back into `game.ts`.
- `createWorldLayers(arena?)` is the single source of truth for world layer
  order; `game.ts` assigns all ten layers from it, and `attachFlareBurst` is the
  only path that mounts a flare burst container.
- `aimRadFromPointer` moved to `simulation-controller.ts` and is re-exported
  from `game.ts`, preserving the original import path for consumers.
- `resetRun()` and `destroy()` delegate to each controller's `reset()` /
  `destroy()`; `destroy()` keeps its idempotence guard and the mid-`start()`
  cancellation checks after each await.
- The Vite build emits a pre-existing `INEFFECTIVE_DYNAMIC_IMPORT` advisory for
  PixiJS; it is unrelated to this phase and does not fail the build.
- This evidence file is committed separately from the task-level code commit so
  the code commit remains a self-contained conventional commit.


## Primary verification

- Command: `(Get-Content client/src/game/game.ts).Count; bun run verify`
- Exit code: `0`
- Result: **pass** — `game.ts` is 593 lines (≤ 600); `bun check -b` (203 files), `oxlint` (0 warnings/errors), `bun fmt --check` (229 files), `vitest run` (80/80 files, 1,218/1,218 tests including `client-layer-order.test.ts`), and `bun run build` all passed cleanly.
- Checkpoint: `f2dc69f`
