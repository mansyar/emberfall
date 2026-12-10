# Phase R1 Verification — Review Fixes F1–F8

- Track: 20261208-dawn-bell-card-pool — Dawn Bell and the full ~22-card pool
- Phase: R1 — Review Fixes
- Date: 2026-12-08
- Branch: `feat/20261208-dawn-bell-card-pool`
- Base commit: `3d449b60f86d813154ce877dc736e276a18fcd20`
- Head commit: `06f85a95d56869cc18e396f20f4b822b62064d36`
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
|-------|---------|------|---------|
| Unit (targeted) | `bunx vitest run tests/unit/review-round1.test.ts` | 0 | F1/F2 regressions pass (3 tests) |
| Unit (targeted) | `bunx vitest run tests/unit/review-round1.test.ts tests/unit/phase-3-cards.test.ts` | 0 | F3/F8 regressions and updated exact-interval test pass (19 tests) |
| Unit (targeted) | `bunx vitest run tests/unit/review-round1.test.ts` | 0 | F4/F5/F7 regressions pass (12 tests) |
| Unit (targeted) | `bunx vitest run tests/unit/review-round1.test.ts tests/unit/protocol.test.ts` | 0 | F6 codec regression plus protocol suite pass (163 tests) |
| Verify | `bun run verify` | 1 | First run: 4 TS errors in the new regression test (shadowed `statsFor`, 3-arg call, possibly-undefined `marker`) |
| Verify | `bun run verify` | 1 | Second run: unused `WorldState` import warning from oxlint; `bun fmt --check` flagged `client/src/ui/hud.ts` and `server/src/sim/combat.ts` |
| Verify | `bun run verify` | 0 | Final run on head: type check clean (215 files), lint clean, 241 files formatted, 91 test files / 1459 tests pass, client Vite build and server Bun build succeed |
| Format | `bun fmt client/src/ui/hud.ts server/src/sim/combat.ts tests/unit/review-round1.test.ts` | 0 | Formatted the two touched source files and the regression test |

`bun run verify` expands to `bun check -b && bun lint && bun fmt --check && bun run test && bun run build`. Both failing runs were fixed and re-run synchronously in the foreground; the final clean run is the evidence of record. The client build emits a pre-existing, non-fatal `INEFFECTIVE_DYNAMIC_IMPORT` warning for `pixi.js`.

## Acceptance criteria / findings

| ID | Finding | Evidence | Status |
|----|---------|----------|--------|
| F1 | Reviver's Kind Hands overshield was announced but never applied locally | `client/src/game/game.ts` `applyReviverShield`; `client/src/main.ts` `onReviveBurst` grants the shield before its early return and refreshes the HUD; test asserts grant/cap/zero-no-op and main.ts wiring | Fixed |
| F2 | `deep_pockets` grew `stats.magazineSize` but left `ammo.magazineSize` stale | `client/src/game/run-controller.ts` `applyLoadout` now calls `equipWeapon` after recomputing stats; test asserts magazine size and rounds grow with no weapon swap | Fixed |
| F3 | Server-resolved cone/pulse hits never rolled Ember Sight crits; `acceptHit` rejected `cone` but not `pulse` | `server/src/sim/combat.ts` `rolledCritMultiplier` applied to direct damage in `resolveConeShot`/`resolveBellPulse` (Burn stays flat), `acceptHit` rejects both server kinds; tests assert forged pulse rejection and ~1.5× crit ratio for bell and cone | Fixed |
| F4 | Dawn Bell cooldown bar never drained because `status.progress` is always 0 for cooldown weapons | `client/src/main.ts` `syncAmmo` overrides `progress` with `cooldownProgress`; `client/src/ui/hud.ts` `formatWeaponStatus` prefers `cooldownProgress ?? progress`; test asserts 0% → 50% → 100% fill | Fixed |
| F5 | Shield flickered at 20 Hz and the striped shield strip was clipped with collapsed gradient stops | `client/src/main.ts` `sendState` passes `health.shield ?? 0`; `client/src/styles/hud.css` makes `.hud-meter` relative and absolutely positions the strip with explicit 4px/6px stops; tests assert the call signature and CSS | Fixed |
| F6 | `assertHpFields` validated `revived.shield` but not `reviveBurst.shield` | `shared/src/codec.ts` validates `reviveBurst` shield in `[0, MAX_HP]`; test asserts valid shield encodes and negative/over-max shields throw | Fixed |
| F7 | Local aura ring stayed visible after the player went down | `client/src/game/presentation.ts` `updateAuraRings` guards with `&& !self.health.downed`; test adds a ring while alive and asserts it is removed when downed | Fixed |
| F8 | Pulse rate guard enforced an exact interval with no tolerance for normal arrival jitter | `server/src/sim/combat.ts` pulse ceiling gains 5% headroom (`* 1.05`); existing exact-millisecond boundary test updated; regression test asserts a 30 ms early pulse passes while obvious spam is still rejected | Fixed |

## Evidence paths

- `tests/unit/review-round1.test.ts` — targeted F1–F8 regression tests (behavioral where practical, source assertions for UI wiring/CSS)
- `tests/unit/phase-3-cards.test.ts` — updated exact-millisecond pulse interval test for the F8 jitter grace
- `client/src/game/game.ts`, `client/src/main.ts`, `client/src/game/run-controller.ts`, `client/src/ui/hud.ts`, `client/src/styles/hud.css`, `client/src/game/presentation.ts` — client fixes F1, F2, F4, F5, F7
- `server/src/sim/combat.ts` — server fixes F3, F8
- `shared/src/codec.ts` — fix F6
- Task commits: `874a7b3` (R1.T1), `70cebef` (R1.T2), `3941364` (R1.T3), `e57cf38` (R1.T4), `06f85a9` (type/format cleanup)

## Deviations

- None. All fixes stayed inside the phase's Touches. The F6 codec change was already listed in Touches (`shared/src/codec.ts`), so no files outside Touches were modified.

## Notes

- RNG usage in `rolledCritMultiplier` is conditional on `critChance > 0`, so existing deterministic RNG-driven tests keep their behavior; Burn remains non-critting because `applyResolvedDamage` multiplies only direct damage by the rolled multiplier.
- The pulse fix uses rate headroom rather than a fixed millisecond grace, matching the review's "~5% rate headroom" option; the pre-existing cone guard already had its own 1.25 headroom.
- Targeted tests initially could not import `pixi.js` from `tests/unit`; the F7 test uses a minimal fake display layer instead. Two verify retries were needed for test-file type/lint/format issues; all checks pass on the final head commit.


## Primary verification

- **Command:** `bun run verify`
- **Exit code:** `0`
- **Summary:** Independently verified typecheck (215 files), oxlint (0 warnings, 0 errors), format check (241 files), Vitest (91 test files, 1,459 tests passed), client Vite build, and server Bun build.
- **Deviations reviewed:** None — all changes stayed strictly inside `Touches`.
- **Result:** verified (checkpoint `59c0e46`)
