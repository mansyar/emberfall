# Phase R1 Verification — Review Findings F1–F4

- Track: 20261207-arsenal-foundation
- Phase: R1
- Date: 2026-12-08
- Branch: feat/20261207-arsenal-foundation
- Base commit: 270dacbf49853333dc1771802b738d127334a74b
- Head commit: 8ac242591e3403b5d025532f18a1d3a0ec42173a
- Task commits: `caecafd45a578f4e0cbe58976178597ae3923ff6` (R1.T1), `10dda819ceb2a54c53503155c4f924ecda777e8e` (R1.T2), `577f5fb960a0af916392ef81b7b8a8be9abd3e9d` (R1.T3), `8ac242591e3403b5d025532f18a1d3a0ec42173a` (R1.T4)
- Result: verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Targeted unit tests | `bun test tests/unit/damage.test.ts tests/unit/protocol.test.ts tests/unit/loadout-offers.test.ts tests/unit/world.test.ts` | 0 | 4 test files passed; 276 tests passed, 1006 assertions. |
| Full verification + coverage | `bun run verify && bun run test:coverage` | 0 | Exact required command passed synchronously: `bun check -b` (203 files, no type errors), `bun lint`, `bun fmt --check` (229 files formatted), `vitest run` (80 files / 1289 tests), client and server builds, then `vitest run --coverage` (80 files / 1289 tests; statements 92.8%, branches 86.31%, functions 96.01%, lines 92.77%). |

## Findings resolved

| Finding | Evidence | Status |
| --- | --- | --- |
| F1 — multi-target Scattergun cone hits rejected by `bodies.size >= pierce + 1` | `server/src/sim/combat.ts` `acceptHit` now sums `bodies.values()` into `totalHits` and rejects with `'pierce'` only at `hitsPerShot = pellets * (pierce + 1)`; JSDoc item 3 describes the total-hit budget. `tests/unit/damage.test.ts` proves one Scattergun `seq` hits 6 distinct enemies and rejects the 7th as `'pierce'`, and that 6 hits may split 3+3 across two enemies before the 7th is rejected. Commit `caecafd45a578f4e0cbe58976178597ae3923ff6`. | resolved |
| F2 — `MAX_LOADOUT_CARDS = 8` rejected valid 10-card bundles | `shared/src/codec.ts` `MAX_LOADOUT_CARDS` raised to 32, tightening both encoder and decoder limits. `tests/unit/protocol.test.ts` adds a 10-card `LoadoutMessage` round trip with `weaponId: 2` and a 33-card rejection (`/at most 32 cards/`). Commit `10dda819ceb2a54c53503155c4f924ecda777e8e`. | resolved |
| F3 — `weaponPicked` filter removed all unpicked weapon cards from offers | `server/src/sim/loadout.ts` `buildOffer` drops the `weaponPicked` filter and relies on `stacksOf < maxStacks`, with a comment recording that picked weapon cards stay in `loadout` at `maxStacks: 1` as permanent exclusion history. `tests/unit/loadout-offers.test.ts` proves `w_scatter` is never re-offered from `{ w_scatter: 1 }` while `w_needle` is offered and can be picked; `tests/unit/world.test.ts` now asserts only the picked `w_needle` is excluded while `w_scatter` remains offerable. Commit `577f5fb960a0af916392ef81b7b8a8be9abd3e9d`. | resolved |
| F4 — stale phase-scaffolding and protocol-version comments | `client/src/game/game.ts`, `client/src/game/game-types.ts`, `client/src/render/combat.ts` comments no longer reference Phase 5 or a phase touch set; `shared/src/protocol.ts` history ends at v8 without the stale v6-server clause. Commit `8ac242591e3403b5d025532f18a1d3a0ec42173a`. | resolved |

## Evidence paths

- `server/src/sim/combat.ts` — total per-sequence hit budget and updated validation JSDoc.
- `shared/src/codec.ts` — `MAX_LOADOUT_CARDS = 32`.
- `server/src/sim/loadout.ts` — `buildOffer` valid-card filter and exclusion-history comment.
- `client/src/game/game.ts`, `client/src/game/game-types.ts`, `client/src/render/combat.ts`, `shared/src/protocol.ts` — comment cleanup.
- `tests/unit/damage.test.ts`, `tests/unit/protocol.test.ts`, `tests/unit/loadout-offers.test.ts`, `tests/unit/world.test.ts` — regression coverage for F1–F4.
- Task commits: `caecafd45a578f4e0cbe58976178597ae3923ff6`, `10dda819ceb2a54c53503155c4f924ecda777e8e`, `577f5fb960a0af916392ef81b7b8a8be9abd3e9d`, `8ac242591e3403b5d025532f18a1d3a0ec42173a`.

## Deviations

- None. All edits are within the phase Touches and limited to F1–F4.

## Notes

- Tests were written first for each finding, then implementations followed; targeted tests and the exact full verification chain both passed on the first run with no retries.
- No existing test asserted the old 9-card limit, so a 33-card rejection test was added alongside the required 10-card round trip.
- The Vite build emitted a pre-existing `INEFFECTIVE_DYNAMIC_IMPORT` PixiJS advisory; it is not an error and the build exited 0.
- The evidence file is intentionally left uncommitted for the primary state commit.

## Primary verification

- **Command:** `bun run verify && bun run test:coverage`
- **Exit code:** `0`
- **Result:** PASS (`bun check -b` 203 files clean, `oxlint` 0 warnings / 0 errors, `bun fmt --check` 229 files formatted, `vitest run` 80 files / 1289 tests passed, client & server builds succeeded; coverage gate met: `combat.ts` 95.41%, `loadout.ts` 96.15%, `codec.ts` 98.14%)
- **Deviations:** none
- **Checkpoint:** `3bf818b`
