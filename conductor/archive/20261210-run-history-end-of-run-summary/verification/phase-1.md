# Phase 1 Verification — Per-player damage and downs counters in the sim

- Track: 20261210-run-history-end-of-run-summary — Run history and the end-of-run summary
- Phase: 1 — Per-player damage and downs counters in the sim
- Date: 2026-12-10
- Branch: feat/20261210-run-history-end-of-run-summary
- Base commit: b97bbb1
- Head commit: 5a7e4dc (code); test commit a6b49aa precedes it; this evidence file is committed separately on top
- Result: verified

## Summary

Every player state now carries `damage` and `downs`. Weapon/ability hits credit the
exactly-clamped HP-removed amount to the shooter in `applyResolvedDamage`; burn
ticks (enemy and boss) credit `Math.min(tick, hpBefore)` to `burn.applierId` in
`stepBurn`; ambient damage (arena hazards, dawn flare/stoke, fire) credits nobody.
`downs` increments once at the single alive→downed transition in `applyReport`
(`!wasDowned && state.downed`). Fields are optional with `(state.x ?? 0) + n` reads
(following the established `shield`/`weaponId` pattern) and `ensurePlayer`
initializes both to 0, so older test literals stay valid.

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Unit (test-first, red) | `bunx vitest run tests/unit/sim-counters.test.ts` | 1 | 12/12 failed before implementation as expected (counters undefined, boss burn credit 0) |
| Unit (targeted, green) | `bunx vitest run tests/unit/sim-counters.test.ts` | 0 | 12/12 passed |
| Unit (brief verification) | `bun run test:unit` | 0 | 100 files, 1569 tests passed |
| Full gate | `bun run verify` | 0 | Typecheck (276 files), lint, format check (303 files), unit (1569 tests), client+server build — all passed |
| E2E (attempt 1, no server) | `bun run test:e2e` | 1 | 23 failed / 5 passed — all `ERR_CONNECTION_REFUSED` at 127.0.0.1:3000; `playwright.config.ts` has no `webServer`, expects an external server. Environment, not code |
| E2E (attempt 2, plain dev server) | `bun run test:e2e` | 1 | 20 failed / 8 passed — server lacked `DEV_TOOLS=1` ("Dev tools are disabled on this server") and died at its 120 s shell timeout mid-run. Environment, not code |
| E2E (attempt 3, `$env:DEV_TOOLS="1"; bun run dev`) | `bun run test:e2e` | 0 | 28/28 passed (12.3 m) against the `DEV_TOOLS=1` server |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-5 | Every player state carries `damage`/`downs`; hits and own burn ticks credit the source player (clamped to HP removed); ambient damage credits nobody; each alive→downed transition counts once | `PlayerCombatState.damage`/`downs` in `world-types.ts`, init in `ensurePlayer` (`world-helpers.ts`), credit in `applyResolvedDamage` (`combat.ts`) and `stepBurn` enemy+boss branches (`burn.ts`), single increment in `applyReport` (`world.ts`); `tests/unit/sim-counters.test.ts` | Met |
| AC-7 | Solo/co-op attribution totals; burn credit to applier incl. boss; hazard/stoke exclusion; one down→revive cycle yields `downs=1` and reviver `revives=1` | `tests/unit/sim-counters.test.ts` (12 tests): init defaults; solo + overkill-clamped attribution; co-op split attribution; rejected-hit no-credit; burn-to-applier on enemy and boss; chapel debris hazard and dawn-flare exclusion credit nobody; down→revive cycle `downs=1`/`revives=1`, stale grace report not counted, second genuine down `downs=2`. Passed in `bun run test:unit` and `bun run verify` | Met |

## Evidence paths

- `tests/unit/sim-counters.test.ts` — new counter test suite (12 tests)
- `conductor/tracks/20261210-run-history-end-of-run-summary/verification/phase-1.md` — this file
- Commits: `a6b49aa` test(sim) counters (test-first), `5a7e4dc` feat(sim) damage/downs credit

## Deviations

- `tests/unit/world-fixtures.ts` (outside Touches): `freshPlayer()` gained
  `damage: 0, downs: 0`. Required because `ensurePlayer` now initializes both
  fields and world-lifecycle tests assert `toEqual(freshPlayer())` against
  `ensurePlayer` output; smallest possible change (2 lines).
- Dev `down` path in `server/src/dev.ts` (`forceDown`) intentionally does not
  count a down: it bypasses `applyReport` and is dev-only. Per the brief's
  preferred option, counting happens only via the `world.ts` transition; the
  dev path is noted here instead of touching a file outside Touches.

## Notes

- Fields are optional (`damage?: number`, `downs?: number`) with `?? 0`
  accumulation at every credit site, so pre-existing player-state literals
  without the fields remain type-valid and credit correctly; `ensurePlayer`
  always initializes them to 0 in the live simulation.
- No credit sites were added to `hazards.ts`, the flare clear in `nights.ts`,
  or `damageFire` in `stoke.ts`; those files are untouched.
- The named verification command (`bun run test:unit`) and the E2E run itself
  were executed synchronously in the foreground. Only the external E2E dev
  server process was backgrounded (Playwright config has no `webServer` and
  requires a `DEV_TOOLS=1` server on port 3000); it was killed after the run.
