# Phase 1 Verification — Modularize `server/src/sim/world.ts`

- Track: `20261207-sim-client-cleanup`
- Phase: 1 — Modularize `server/src/sim/world.ts`
- Date: 2026-12-07
- Branch: `chore/20261207-sim-client-cleanup`
- Base commit: `15383ac96c46c88e75ab861e6bcf77577d633375`
- Head commit: `1f4454df42b7cefac3f58977c7912fcf0242d061`
- Result: **verified**

## Summary

`server/src/sim/world.ts` was 2,927 lines; it is now 520 lines of room lifecycle
(`createWorld`, `removePlayer`, `applyReport`, `restartRun`, `stepWorld`) plus a
backward-compatible barrel. Behaviour was moved verbatim into acyclic domain
modules: `world-types.ts`, `world-helpers.ts`, `stoke.ts`, `revive.ts`,
`enemies.ts`, `boss.ts`, `nights.ts`, and `combat.ts`. No file outside
`server/src/sim/**` was changed, and no test assertion was weakened.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| static | `bun check -b` (final) | 0 | No type errors in 192 files. |
| static | `bun lint` (final) | 0 | No warnings or errors. |
| static | `bun fmt --check` (final) | 0 | All 218 tracked files formatted. |
| static | `bun run build` (via verify) | 0 | Client Vite build and server Bun bundle succeeded. |
| unit | `vitest run` (via verify) | 0 | 79/79 test files, 1216/1216 tests passed. |
| integration | `vitest run` (via verify, includes `tests/integration/**`) | 0 | Same 79/79 run; no integration regressions. |
| coverage | `bun run test:coverage` | 0 | 92.74% statements / 86.46% branches / 95.6% functions / 92.7% lines overall. |
| structural | `bun .conductor/evidence/phase-1-analyze.mjs` | 0 | Line counts, runtime import graph with zero cycles, and 77/77 export parity. |

The exact phase command `bun run verify && bun run test:coverage` was run
synchronously twice against the final tree and exited 0 both times. Earlier
iterations failed during extraction (unexported helpers, missing imports); those
were resolved before the final runs.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-1 | `world.ts` decomposed into cohesive domain modules, ≤ 600 LOC, all public exports re-exported, no breaking import changes | 520 lines; 8 new sibling modules; structural script reports 77 original exports, 0 missing, 0 added; `server.ts`, `dev.ts`, and all tests compile unchanged | pass |
| NFR-1 | Zero wire/protocol changes | `git status` shows no changes under `shared/`; `shared/src/protocol.ts`, `shared/src/codec.ts`, and `PROTOCOL_VERSION` untouched | pass |
| NFR-2 | Behavior preserved; existing tests unweakened | No test files modified; 1216/1216 tests pass, including integration | pass |
| NFR-3 | `bun run verify` clean; `bun run test:coverage` ≥ 80% on new/modified `server/` code | verify exit 0 with zero errors/warnings; sim coverage 93.83% statements; per-file minimum among new/modified sim files: `enemies.ts` 88.43%, `nights.ts` 90.61%, `world-helpers.ts` 91.81%, `boss.ts` 91.54%, `combat.ts` 95.14%, `revive.ts` 94.11%, `stoke.ts` 100%, `world.ts` 98.75% (`world-types.ts` is types-only, no runtime statements) | pass |
| NFR-4 | Acyclic module graph in `server/src/sim/` | Runtime import DFS reports `CYCLES: none`; graph: `world-types → embers`; `world-helpers → embers, loadout, world-types`; `stoke/revive → world-helpers`; `enemies → flow-field, stoke, world-helpers`; `boss → flow-field, enemies, stoke, world-helpers`; `nights → embers, enemies, boss, loadout, stoke, world-helpers`; `combat → loadout, boss, nights, world-helpers`; `world → all` | pass |
| AC-1 | `world.ts` ≤ 600 lines; every existing import compiles and tests pass | 520 lines; `bun check -b` exit 0; `vitest run` 1216/1216 pass | pass |

## Line counts (`server/src/sim/**/*.ts`)

| File | Lines |
| --- | --- |
| `boss.ts` | 501 |
| `combat.ts` | 260 |
| `embers.ts` (unchanged) | 97 |
| `enemies.ts` | 519 |
| `flow-field.ts` (unchanged) | 234 |
| `loadout.ts` (unchanged) | 196 |
| `nights.ts` | 439 |
| `revive.ts` | 133 |
| `stoke.ts` | 194 |
| `world-helpers.ts` | 326 |
| `world-types.ts` | 308 |
| `world.ts` | **520** (≤ 600) |

## Evidence paths

- Structural checker: `.conductor/evidence/phase-1-analyze.mjs`
- Refactored barrel: `server/src/sim/world.ts`
- Extracted modules: `server/src/sim/world-types.ts`, `world-helpers.ts`, `stoke.ts`,
  `revive.ts`, `enemies.ts`, `boss.ts`, `nights.ts`, `combat.ts`
- Commit: `1f4454df42b7cefac3f58977c7912fcf0242d061`
  (`refactor(sim): modularize world.ts into acyclic domain modules`)

## Deviations

None. All changes stayed inside `server/src/sim/**` plus this evidence file and
the artifact under `.conductor/evidence/`.

## Notes

- `closeStokeChannel` lives in `stoke.ts`; `killBoss` lives in `nights.ts` and
  `enterPhaseTwo` in `boss.ts`. This placement is what keeps the boss/nights
  relationship acyclic.
- Sibling imports are runtime imports only where needed; shared types are
  imported with `import type` / re-exported with `export type` under
  `verbatimModuleSyntax`.
- The Vite build emits a pre-existing `INEFFECTIVE_DYNAMIC_IMPORT` advisory for
  PixiJS; it is unrelated to this phase and does not fail the build.
- This report is intentionally left uncommitted for the primary state commit;
  the code commit above contains all task-level changes.


## Primary verification

- Command: `(Get-Content server/src/sim/world.ts).Count; bun run verify && bun run test:coverage`
- Exit code: `0`
- Result: **pass** — `world.ts` is 519 lines (≤ 600); `bun check -b` (192 files), `oxlint` (0 warnings/errors), `bun fmt --check` (218 files), `vitest run` (79/79 files), `bun run build`, and `bun run test:coverage` (every new/modified runtime file in `server/src/sim/` ≥ 88.43% statements) all passed cleanly.
- Checkpoint: `fcac196`
