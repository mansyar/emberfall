# Review — Dev Console

- **Track:** `20261203-dev-console`
- **Type:** chore
- **Branch:** `chore/20261203-dev-console`
- **Range:** `9f5f9613580f41be2f8507d76f642f1665ffd03a..0c3ddc2`
- **Date:** 2026-12-03
- **Verdict:** PASS WITH FINDINGS

## Summary

The DEV_TOOLS gate, allowlist, validation-before-mutation, and enemy-HP codec fix
are sound. The review blocks on a flaky AC-3 pause test that made `bun run verify`
fail once at HEAD, plus untested timescale behaviour, wall-clock enemy deadlines
that ignore pause/timescale, and a missing "dev tools disabled" message when the
client has `?dev=1` but the server is gated off.

## Verification

| Check                   | Result | Notes                                                               |
| ----------------------- | ------ | ------------------------------------------------------------------- |
| `bun run verify`        | fail   | 634/635; `dev-console.test.ts:259` expected 1 > 2 (timing-dependent) |
| `bun run verify` (rerun)| pass   | 635/635, typecheck, lint, format, build                              |
| `bun run test`          | pass   | 52 files / 635 tests                                                 |
| `bun run test:integration` | pass | 84 tests                                                             |
| `bun run test:coverage` | pass   | 95.18 / 89.42 / 97.51 / 95.08; `dev.ts` 94.18% lines                 |
| Focused AC-3 test       | pass   | failure is a test defect, not a product regression                   |

## Requirements

FR-1..FR-4, FR-6..FR-13, NFR-1..NFR-8, and AC-1, AC-2, AC-4..AC-10 are covered.
FR-5 / AC-3 are partial (timescale effect unproven). AC-11 is partial because
verify flaked.

## Findings

### F1 — High — flaky pause test

- **File:** `tests/integration/dev-console.test.ts:255-259`
- **What:** the second predicate is `snapshot.tick !== frozen.tick`, which matches
  the oldest unclaimed pre-pause snapshot (tick 1), then `toBeGreaterThan` fails.
- **Fix:** match `snapshot.tick > frozen.tick && snapshot.remainingMs === frozenMs`,
  or drain frames through `frozen.tick` first.
- **Requirement:** AC-3, AC-11.

### F2 — Medium — timescale effect unverified

- **File:** `tests/integration/dev-console.test.ts:237-260`
- **What:** the test only reads `state.paused` / `state.timeScale`; a regression
  that stores the value but ignores it would pass.
- **Fix:** sample `remainingMs` drift at 1x and at 0.25x over a fixed window, and
  add a unit test that `stepWorld` honours the scaled `dtMs`.
- **Requirement:** AC-3, FR-5, NFR-4.

### F3 — Medium — pause/timescale do not cover absolute sim timers

- **File:** `server/src/sim/world.ts:1220-1222, 1327, 1718-1720`
- **What:** attack cooldowns, contact cooldowns, projectile expiry, cinder fuses,
  and flow-field rebuilds compare wall-clock `nowMs`. Pausing past a cooldown
  causes a burst on resume; 4x does not accelerate combat cadence.
- **Fix:** advance a simulation clock only by the scaled `dtMs` and use it for
  those deadlines. Add a pause-past-cooldown regression and a 1x/2x cadence test.
- **Requirement:** FR-5.

### F4 — Medium — gate-off feedback is a timeout

- **File:** `client/src/main.ts:342-345`
- **What:** with `?dev=1` against a server without `DEV_TOOLS`, the command is
  answered with the legacy `protocol_error` "Frames must be binary."; the console
  waits 5 s and reports a generic timeout instead of "dev tools disabled".
- **Fix:** detect that error while a dev console is active, fail pending requests,
  and append an explicit disabled message; cover it with a test.
- **Requirement:** FR-12, NFR-8, spec edge case.

### F5 — Low — stale SHAs in plan/evidence

- **File:** `conductor/archive/20261203-dev-console/plan.md:141`,
  `verification/phase-5.md`, `verification/integrated.md`
- **What:** evidence cites pre-squash commits absent from the branch.
- **Fix:** add a squash mapping note and point checkpoints at `ac660be`; refresh
  integrated HEAD after the final commit.
- **Requirement:** none.

### F6 — Low — global dev log

- **File:** `server/src/server.ts:132, 738`
- **What:** one `DevLog` is shared by all rooms, so `log` leaks commands across
  dev rooms.
- **Fix:** keep one log per room and drop it with the room; add a two-room test.
- **Requirement:** FR-11 (interpretation).

## Plan compliance

All five phases and 20 tasks are present and marked verified; no out-of-scope
change beyond the disclosed enemy-HP codec fix and launcher.

## Debt

- Documented timescale/absolute-timer limitation (being removed by F3).
- `boss` unsupported until M2.
- Any joined player in a dev room may command; no rate limit.

## Round 2 (delta re-review)

- **Verdict:** PASS WITH FINDINGS
- **Range reviewed:** `9f57903..abc46e0` plus docs `283a1dc`, `0c3ddc2`
- **Checks:** `bun run verify` pass (642 tests), `bun run test:integration` pass (86), `bun run test:coverage` pass (95.13% lines).
- **Previous findings:** F1-F6 all fixed with cited lines.
- **New findings (all Low):**
  - F7: `client/src/main.ts:342-353` gate-off detection branch has no wiring test.
  - F8: `verification/phase-R1.md` cites unreachable pre-squash SHAs and lacks the `abc46e0` mapping.
  - F9: no test for per-room dev-log cleanup on room sweep.
  - F10: `shared/src/codec.ts:886-895` `readEnemyHp` accepts NaN.
- **Resolution plan:** fix F7, F8, F10 in Phase R2; F9 recorded as debt (cleanup is implemented, test seam absent).

## Round 3 (final delta re-review)

- **Verdict:** PASS
- **Range reviewed:** `fee0b21..0b03061` plus docs `fcfd7d9`, `292205c`
- **Checks:** `bun run verify` pass (646), `bun run test:integration` pass (86), `bun run test:coverage` pass (95.13% lines).
- **Previous findings:** F1-F6 fixed; F7, F8, F10 fixed; F9 accepted Low debt.
- **New findings:** none (no Critical/High/Medium).
- **Decision:** track may proceed to PR and completion.

