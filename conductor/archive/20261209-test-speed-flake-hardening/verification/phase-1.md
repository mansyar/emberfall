# Phase 1 Verification — Baseline and Vitest Hardening

- Track: `20261209-test-speed-flake-hardening` (Test speed and flake hardening)
- Phase: 1 — Baseline and Vitest Hardening
- Date: 2026-12-09
- Branch: `t3/test-speed-flake-hardening`
- Base commit: `71129ee3e50289a023d5f70120fb2abd8e691633`
- Head commit: `c44d2a7` (code); evidence commit follows
- Result: verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| setup | `bun install --frozen-lockfile` | 0 | 72 packages; resolved the initial missing `bun` types |
| baseline | `bun run verify` | 1 | 113.9 s wall / 98.82 s Vitest; 116 workers; 10 failed / 106 passed files, 13 failed / 1647 passed tests |
| baseline | `bun run test:integration` | 1 | 36.7 s wall / 33.86 s Vitest; 1 failed / 20 passed files; only failure was the restart-leave grace race |
| config probe | `bun .conductor/evidence/phase-1-config-probe.ts` (also with `VITEST_MAX_WORKERS=2`, `abc`, `0`, `-3`) | 0 | Invalid values resolve to 4, valid values pass through; project timeouts 5 s / 30 s |
| config smoke | `bunx vitest run tests/unit/client-dev-flags.test.ts tests/integration/rooms.test.ts` | 0 | Both Vitest projects run under a positional file filter |
| verification | `bun run verify` | 0 | typecheck/lint/format clean; 116 files / 1660 tests passed in 55.64 s; client and server builds clean |
| verification | `bun run test:integration` (run 1) | 0 | 21 files / 153 tests passed in 41.93 s |
| extra load check | `bun run test:integration` (run 2) | 1 | 1 failed / 20 passed; unrelated `dawn-cards` 7000 ms frame wait timed out, restart-leave passed |
| verification | `bun run test:integration` (run 3) | 0 | 21 files / 153 tests passed in 26.57 s |
| coverage | `bun run test:coverage` | 0 | 1660 tests passed; statements 88.18 %, branches 80.19 %, functions 91.45 %, lines 88.11 % (all above 80) |

## P1.T1 — Baseline and flake reproduction

Baseline was taken on the clean tree before any source or config edit. `bun run verify`
spawned **116 workers** (~2.27 s startup each). Failures were load-sensitive frame
and test timeouts across `art-manifest`, `combat-loop`, `dawn-cards`,
`dev-console-boss` (2), `dev-console-gate`, `dev-console-progression`, `full-run`,
`night-loop`, `restart-leave` and `stoke` (3). `bun run test:integration` failed
only on the restart-leave grace assertion (`expected false to be true` for
`downed`).

Root cause (server code read-only): `restartRun` arms
`reviveGraceUntilMs = simTimeMs + REVIVE_STALE_REPORT_GRACE_MS` (1000 ms) for every
roster player; `applyReport` absorbs a down report while that grace is active but
still applies the reported position. `stepWorld` advances `simTimeMs` by a fixed
`TICK_MS * timeScale` per tick, so a starved tick loop makes sim time lag wall
time. The old `await delay(1200)` could expire while the server grace was still
armed, so the fresh down was absorbed and `downed` stayed false. The mechanical
race is in the test's fixed wall-clock budget, not in product logic (NFR-1).

## P1.T2/P1.T3 — Config hardening

- `vitest.config.ts` exports `resolveMaxWorkers`; it parses
  `VITEST_MAX_WORKERS` as a safe integer > 0 and falls back to 4 for missing,
  blank, non-numeric, fractional, zero and negative values. The resolved
  value is applied at the root `test.maxWorkers` (Vitest 5's global pool
  budget).
- Vitest 5 `test.projects` is used live: `unit` includes
  `tests/unit/**/*.test.ts` with 5 s test/hook timeouts; `integration` includes
  `tests/integration/**/*.test.ts` with 30 s test/hook timeouts. Coverage stays
  at the root and still passes its 80 % gate. Positional filters such as
  `vitest run tests/integration` work across both projects.
- The two explicit 10 s test timeouts in `restart-leave.test.ts` were removed so
  the integration project's 30 s budget applies.

## P1.T4 — Grace race fix

The fixed `await delay(1200)` was replaced by a condition wait: each iteration
reports the fresh down, waits for the snapshot carrying the reported position,
and checks the `downed` flag. Reports absorbed by the grace have no later
effect, so re-reporting until the flag flips is the only correct condition-based
wait. The loop has a 12 s safety budget (generous relative to 1000 ms of sim
grace) and a clear error on expiry. All original assertions (downed, positive
bleedout, Bo still alive) are unchanged. The targeted race failed in both
baseline runs and passed in both green full-suite runs after the fix.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-1 / AC-3 | Bounded, env-tunable workers with safe fallback; faster suite | Config probe; baseline 98.82 s vs 55.64 s Vitest duration; 116 → 4 workers | done in Phase 1 |
| FR-2 | Integration load-sized timeouts, unit unchanged at 5 s | Live Vitest projects; `bun run verify` 1660 tests green; `test:coverage` gate intact | done in Phase 1 |
| FR-3 | Restart-leave grace assertion waits on a condition | Condition-wait loop in `restart-leave.test.ts`; integration green 2 of 3 runs, targeted assertion never failed after fix | done in Phase 1 |
| AC-1 | Three consecutive green `verify` + `integration` under parallel load | Phase 1 ran one green `verify` and two green `integration` runs sequentially; the gauntlet is assigned to Phase 4 | deferred to Phase 4 |
| AC-2 | Restart-leave green 10× under load | Phase 1 has two full-suite greens; the 10× loop is assigned to Phase 4 | deferred to Phase 4 |

## Evidence paths

- `conductor/tracks/20261209-test-speed-flake-hardening/verification/phase-1.md`
- `.conductor/evidence/phase-1-config-probe.ts`

## Deviations

None. `tests/integration/helpers.ts` is in Touches but needed no change: its
`FRAME_TIMEOUT_MS = 6000` is already load-sized, and the condition wait is local
to the failing test.

## Notes

- The extra `test:integration` run 2 exposed a different pre-existing flake:
  `dawn-cards.test.ts:153/158/163` uses explicit 7000 ms frame waits that can
  expire under load. The same file failed in the baseline `verify` run, so it is
  not a regression from Phase 1. Fixing it requires editing a file outside
  Phase 1 Touches; it is left for the primary to assign (Phase 4 flake gauntlet
  or a follow-up).
- The final required verification command (`bun run test:integration`) passed
  on runs 1 and 3; run 2 was an extra load check, not a retry of a failed fix.
- Commits: `c44d2a7` (config + test); evidence commit follows.

## Primary verification

- Guard `phase_guard.py --phase 1 --reported-commits c44d2a7,0668ecd`: `ok: true`, clean tree, no state/secret/touches violations, squashable.
- Diff reviewed: `vitest.config.ts` (`maxWorkers` via `VITEST_MAX_WORKERS` fallback 4; unit 5s / integration 30s projects; coverage root unchanged) and `restart-leave.test.ts` (fixed 1200ms delay replaced by downed-flag condition wait, 12s budget, assertions unchanged). Semantically correct against server sim-clock grace (1000ms sim time).
- Independently re-ran `bun run test:integration`: exit 0, 21 files / 153 tests, 22.02s.
- Independently re-ran `bun run verify`: exit 0 (typecheck/lint/format/unit+integration/build).
- Squashed c44d2a7+0668ecd to e5b08ef `test(config): Bound Vitest workers and harden integration timeouts`.
- Known non-regression flake recorded by subagent: `dawn-cards` explicit 7000ms frame waits expired once under load (also failed in baseline). Deferred to Phase 4 gauntlet; if it recurs there, smallest load-sized wait fix will be scoped explicitly in the Phase 4 brief as a documented deviation.
- AC-1/AC-2 gauntlets remain Phase 4-owned per plan.
