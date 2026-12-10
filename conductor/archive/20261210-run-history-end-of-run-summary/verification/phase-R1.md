# Phase R1 Verification — Review fixes (F1, F2)

- **Track:** 20261210-run-history-end-of-run-summary
- **Phase:** R1 — review-fix round 1
- **Date:** 2026-12-10
- **Branch:** `feat/20261210-run-history-end-of-run-summary`
- **Base:** `2a0e1ff`
- **Head:** `5bcec56` + this evidence commit
- **Result:** verified

## Summary

F1: persisted `runs.version` now stores schema version 1 via a named
constant instead of the wire `PROTOCOL_VERSION`. F2: first-session personal-best
callouts (FR-8) are restored — the client adopts a run-start records baseline
from the first records response when the captured snapshot was null, deriving
it excluding the just-finished run when the response already contains it.

## Commits

| Commit | Subject |
|---|---|
| `8b0ac5d` | test: cover run-record schema version and first-session callout baseline (F1, F2) |
| `2f65b1e` | fix(server): store schema version 1 in runs.version (F1) |
| `5bcec56` | fix(client): adopt run-start records baseline for first-session callouts (F2) |

## Commands run

| Command | Exit | Notes |
|---|---|---|
| `bun run verify` (attempt 1) | 1 | Typecheck `TS2722` in new `client-app.test.ts` test: handler invoked possibly-undefined; fixed at both call sites with the repo's non-null handler pattern |
| `bun run verify` (attempt 2) | 1 | Same TS2722 class at the second new app test site; fixed |
| `bun run fmt` (after typecheck clean) | 0 | Reformatted `tests/unit/client-summary-records.test.ts` (1 file) |
| `bun run verify` (attempt 3) | 0 | Typecheck 286 files, lint, format check (313 files), unit tests, client+server build — all green (pre-existing pixi ineffective-dynamic-import warning only) |
| `bunx vitest run tests/integration/run-history.test.ts tests/unit/run-store.test.ts` | 0 | 2 files, 5 tests passed |

## Per-finding resolution

### F1 — persisted `runs.version` must be schema version 1 (R1.T1)

- `server/src/store.ts`: added `export const RUN_RECORD_SCHEMA_VERSION = 1;`
  with a one-line doc comment (schema version of the runs row per FR-4/FR-10,
  distinct from the wire protocol version).
- `server/src/session.ts`: `recordEndedRun` now passes
  `version: RUN_RECORD_SCHEMA_VERSION`; the now-unused `PROTOCOL_VERSION`
  import was removed after confirming it had no other use in the file.
- Test expectations updated to `1`: `run-history.test.ts` victory-row
  `matchObject` (the separate `expect(PROTOCOL_VERSION).toBe(18)` pin stays),
  `run-store-probe.ts` literal versions (18→1, 17→1),
  `run-store.test.ts` `EXPECTED_RUNS` (17→1 both rows).
- No DB migration added (brief: fresh installs only at this project stage).

### F2 — first-session callout baseline (R1.T2)

- `client/src/ui/records.ts`: added pure exported
  `deriveBestsExcluding(runs, excludedRunId)` mirroring the store SQL
  derivation — `bestNight` = max `nightsReached` (0 when none),
  `mostRevives` = max `revives` (0 when none), `fastestVictoryS` = min
  `durationS` over victory rows (`null` when none), `totalRuns` = included
  count.
- `client/src/app.ts` `onRecordsResponse`: before `refineEndCallouts`, when
  `runStartBests === null` the baseline is adopted — `message.bests` when
  there is no current run id or the response lacks its row (response predates
  this run's recording), else `deriveBestsExcluding(message.runs,
  currentRunId)`. Existing `lastRecordsBests` update and
  `refineEndCallouts` behavior unchanged; `captureRunStartBests` and
  `computeRecordCallouts` untouched. Note: `currentRunId` is `''` (not null)
  in code on a fresh/reset run, so the null branch maps to `=== ''`.
- Tests: helper unit tests (empty list zeroed + null fastest, only-row
  excluded zeroed, mixed victory/defeat maxes with victory-only fastest,
  defeats excluded from fastest) and two app-level regressions — derive
  branch (welcome with no prior records response, victory with `runId
  'run-42'`, summary-mount response containing that run → refined victory
  summary shows `First victory!`) and adoption branch (response delivered
  before any run id arrives → baseline adopts `message.bests`, later victory
  shows `First victory!`).
- Fixture adjustment justified: the derive-branch assertion uses
  `arrayContaining` because the fixture run finishes on night 1 with a zeroed
  derived baseline, so `New best night: 1` correctly accompanies
  `First victory!` (the locked semantics: a first run's night exceeds a
  baseline of 0). No production behavior changed by this.

## Acceptance criteria

| ID | Evidence | Status |
|---|---|---|
| F1 (FR-4) | `run-history.test.ts` asserts stored row `version: 1`; store probe seeds/expects 1; `bun run verify` + integration command green | resolved |
| F2 (FR-8, AC-11) | App regression tests prove first-session `First victory!` via both adoption branches; helper tests cover `deriveBestsExcluding` semantics; all existing tests green | resolved |

## Deviations

None. All changes stayed inside Touches; the only fixture expectation
relaxation is the justified `arrayContaining` noted above (test-only, both
callouts are correct per locked semantics).

## Notes

- Verification stayed within the brief's retry budget: `bun run verify`
  failed twice on the same TS2722 class in the new test code (both sites
  fixed), then passed after one `bun run fmt`.
- E2E was not run: the brief's verification list is exactly the two commands
  above, and neither change alters wire protocol or gameplay behavior.
