# Phase 3 Verification — Server Burn DoT and Wildfire Spread

- Track: 20261208-flame-wand-chain-spark
- Phase: 3 — Server Burn DoT and Wildfire Spread
- Date: 2026-12-08
- Branch: feat/20261208-flame-wand-chain-spark
- Phase base: 9ec0ce0ac0a0105eaad42544223ebe5050a68c06
- Verified code head: 9a00733d22d8ded54df2291cb29aa710e6703a02
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Red test (TDD) | `bunx vitest run tests/unit/burn.test.ts` | 1 | 20 failed / 2 passed before implementation; expected red phase |
| Type check | `bun check -b` | 0 | No type errors in 205 files |
| Lint | `bun lint` | 0 | oxlint clean, no warnings |
| Format | `bun fmt --check` | 0 | All 231 files formatted |
| Tests | `bun run test` | 0 | 81 files, 1335 tests passed |
| Build | `bun run build` | 0 | Vite client build + Bun server bundle succeeded |
| Verification | `bun run verify` | 0 | All five layers above passed (final run) |
| Coverage | `bun run test:coverage` | 0 | 92.87% statements / 86.32% branches / 96.16% functions / 92.83% lines |
| Focused test | `bunx vitest run tests/unit/burn.test.ts` | 0 | 25 tests passed |

Notes on command retries: the first full `bun run verify` after implementation failed at `bun fmt --check` (burn.ts needed formatting, plus two oxlint warnings); formatting and the unused import were fixed and verify then passed. Teardown tests were added afterwards; one expectation about `restartRun` spawning a new wave was corrected, and a transient unused-import lint warning was removed. The final two `bun run verify` runs exited 0 (the last with no warnings); no fix exceeded two retries.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-6 / AC-6 — burn state | Burn state stores dps, remainingMs, applierId, spreadCount; reapply refreshes time, keeps max dps and max spreadCount, credits latest applier; non-positive dps/duration ignored | `tests/unit/burn.test.ts` → "Burn state and duration" (4 tests); `server/src/sim/burn.ts` `applyBurnToEnemy` / `applyBurnToBoss` | Pass |
| FR-6 / AC-6 — DoT ticking | Continuous `dps * dt` damage during night ticks, expiry clears burn, downed applier keeps burning, snapshot flag reflects live state | `tests/unit/burn.test.ts` → "Burn ticking" (6 tests, including `stepWorld` integration); `stepBurn` called from `stepWorld`; `isBurning` wired into `server/src/server.ts` | Pass |
| FR-6 / AC-6 — lethal credit | Lethal tick kills enemy, `recordKill` + `awardEmberDrop` credit latest applier (including ember pity); burning Cinder dies without fuse detonation | `tests/unit/burn.test.ts` lethal-tick and Cinder tests; `server/src/sim/burn.ts` `stepBurn` | Pass |
| FR-6 / AC-6 — boss burn | Burn bypasses Warden Shield Wall once ignited, applies phase-two transition, kills and ends night on lethal tick, clears on expiry | `tests/unit/burn.test.ts` → "Boss burn" (3 tests, with an explicit shielded-hit control) | Pass |
| FR-6 / AC-6 — Wildfire | On initial apply and on burning death, spreads to 1 nearest unburned live enemy within `BURN_SPREAD_RANGE_PX` (120 px); spread targets do not cascade; stats-driven application and direct-hit death spread covered | `tests/unit/burn.test.ts` → "Wildfire spread" (9 tests); `server/src/sim/burn.ts` `spreadBurnFrom` / `spreadBurnOnDeath`; wired in `server/src/sim/combat.ts` `acceptHit` | Pass |
| FR-6 — teardown | Burn clears on night clear, run restart, wipe/end-run and night jump; dead entities cannot remain burning | `tests/unit/burn.test.ts` → "Burn teardown" (3 tests); `clearBurn` in `endNight`, `jumpToNight`, `endRun`, `restartRun` | Pass |
| NFR-1 | New shared/server logic meets >= 80% coverage and `bun run verify` passes | Coverage table in `.conductor/evidence/phase-3-coverage.txt` (burn.ts 88.88% stmts, 82.6% branches, 100% funcs, 88.57% lines); verify exit 0 | Pass |

## Evidence paths

- `tests/unit/burn.test.ts` — 25 failing-first then passing unit tests for all Phase 3 behaviors.
- `server/src/sim/burn.ts` — new Burn module (apply, spread, step).
- Existing test literals updated with `burn: null`: `tests/unit/behaviors.test.ts`, `damage.test.ts`, `loadout-offers.test.ts`, `night.test.ts`, `pressure.test.ts`, `shade.test.ts`, `world.test.ts`.
- `.conductor/evidence/phase-3-coverage.txt` — transcribed final coverage summary.

## Deviations

- `server/src/server.ts` is outside the brief's `Touches` list. The smallest necessary change replaced the two hardcoded `burning: false` snapshot fields with `isBurning(...)` (boss and enemy), required by FR-6/AC-6 so clients observe live burn state.
- `clearBurn` was added to `server/src/sim/world-helpers.ts` (inside `Touches`) and called from `server/src/sim/nights.ts` and `server/src/sim/world.ts` to satisfy the death/restart/night-clear teardown requirement.
- `.conductor/` is gitignored in this repository, so `.conductor/evidence/phase-3-coverage.txt` is left uncommitted; this report file is under the tracked `conductor/` tree.

## Notes

- No product or design decisions were required; no blockers.
- Burn spreading is bounded to one hop: initial/death apply uses `spreadCount > 0`, spread targets receive `spreadCount = 0` and `allowSpread = false`.
- Boss Shield Wall is bypassed by DoT only after ignition; direct hits into a raised, active wall are still rejected (verified by control assertion).
- Client rendering of the `burning` flag is not part of this phase; the wire protocol already carries the field from v9.


## Primary verification

- Command: `bun run verify`
- Exit code: `0`
- Result: **verified** (205 files typechecked, 0 lint warnings/errors, 231 files formatted, 81 test files / 1335 tests passed, client and server builds succeeded; minimal deviation in `server/src/server.ts` accepted).
- Checkpoint: `08e105c`
