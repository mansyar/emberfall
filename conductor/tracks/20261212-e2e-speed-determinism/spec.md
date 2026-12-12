# Spec: E2E Speed and Determinism: Smoke Hang, Poll-Only Waits, Budget Caps

## Overview

The E2E suite is the slowest and least deterministic layer of the test
strategy. A 2026-12-12 critique (see References) measured: 11 specs / 28
cases run fully serial (`workers: 1`), 12 remaining `waitForTimeout` sites
(50-600ms), 28 `test.setTimeout` ceilings up to 600,000ms, and a local
`bun run test:e2e:smoke` run that exceeded 900s against a documented ~60s —
cause undiagnosed. RM-32 (poll/budget audit) and RM-33 (harness clock
control for probes) hardened the suite and proved 3 consecutive green
docker jobs, but scenarios still race real-time fire/night clocks outside
probe sequences, and timeout budgets still absorb variance instead of
measuring it.

This track retires the residual E2E debt: root-cause and fix the smoke
hang, convert every remaining wall-clock wait to a condition poll, extend
clock control to full scenarios, replace budget ceilings with measured
evidence, and bring full-suite CI wall time under 15 minutes.

## Goals

- Local `bun run test:e2e:smoke` completes in under 2 minutes, with the
  previous >900s hang root-caused (fixed, or proven environment-only and
  guarded so it fails fast instead of hanging silently).
- Zero `waitForTimeout` in `tests/e2e/**`.
- Every per-test timeout budget is derived from measured durations with a
  documented headroom rule — no arbitrary 10-minute ceilings.
- Full E2E suite in docker CI completes in under 15 minutes wall time.
- Proof bar (house standard since RM-32/RM-33): 3 consecutive green docker
  CI jobs on the PR.

## Scope

### In Scope
- Diagnosis and fix of the local smoke hang (harness/config fixes; product
  fixes require a tower decision — see NFR-1).
- Converting all 12 `waitForTimeout` sites to condition polls.
- Extending RM-33 clock-control primitives (pause/step/debug-state) to
  full scenarios whose real-time lifetimes were the flake driver.
- Measured timeout budgets with an evidence table (per-spec timings).
- CI speed: sharding and/or worker parallelism where clock-control
  isolation makes it safe; per-run wall-time recording.
- Fail-fast guard for the smoke runner so a hang surfaces as a timed
  failure with output, not a silent multi-hundred-second stall.

### Out of Scope
- Product pacing/behavior changes (fire/night lifetime tuning belongs to
  RM-7's product decision space).
- Coverage-hole work (RM-35) and unit-suite hygiene (RM-36).
- New E2E scenarios or changed assertions — waits are replaced, checks are
  not removed or weakened.
- Removing the docker CI gate.

## Functional Requirements

- **FR-1 (Smoke hang)**: Root-cause why `bun run test:e2e:smoke` exceeded
  900s locally while CI completes in ~60s (webServer build+serve lifecycle,
  build/port contention, buffered output are the hypotheses to test).
  Fix the cause in harness/config, or prove it environment-only and add a
  fail-fast guard. Record the cause and evidence in
  `verification/phase-1.md`.
- **FR-2 (Poll-only waits)**: Replace all 12 `waitForTimeout` sites across
  `tests/e2e/*.spec.ts` and `tests/e2e/dev-fixtures.ts` with condition
  polls (`expect.poll`, locator auto-waiting assertions) whose budgets are
  sized by FR-4 evidence.
- **FR-3 (Scenario clock control)**: Extend the RM-33 harness clock-control
  primitives to the full scenarios that still race real-time clocks
  (restart, revive, arenas journeys): pause/step around lifetime-sensitive
  sequences and confirm state via debug fixtures, so no scenario outcome
  depends on wall-clock lifetime.
- **FR-4 (Evidence budgets)**: Measure per-spec/per-test durations (local
  and CI), derive each `test.setTimeout` from measured p95 with a stated
  headroom rule, and record the table in `verification/phase-3.md`. Remove
  timeouts entirely where harness defaults suffice.
- **FR-5 (CI speed)**: Full E2E docker CI wall time under 15 minutes,
  via sharding and/or safe worker parallelism in `playwright.config.ts`
  and the CI workflow. Record per-run durations in the proof table.
- **FR-6 (Local smoke speed)**: Local `bun run test:e2e:smoke` under
  2 minutes (timed, warm build), with live output visible on failure.

## Non-Functional Requirements

- **NFR-1**: No product code changes (`server/src`, `client/src`,
  `shared/src` untouched). If the smoke root cause is a product bug, stop
  and report `blocked` for a tower decision instead of fixing it in-track.
- **NFR-2**: No skip/quarantine/expected-fail, and no weakened or removed
  assertions — every check a wait previously guarded must still be asserted.
- **NFR-3**: Deterministic waits only: no wall-clock sleeps anywhere in
  E2E; all waiting is condition-based, and sim-time-sensitive sequences run
  under harness clock control.

## Acceptance Criteria

- **AC-1** (FR-1, FR-6): `bun run test:e2e:smoke` timed locally completes
  under 2 minutes; `verification/phase-1.md` documents the hang's cause
  and the fix/guard applied.
- **AC-2** (FR-2, NFR-3): `waitForTimeout` count in `tests/e2e/**` is zero
  (grep-verified in evidence).
- **AC-3** (FR-4): `verification/phase-3.md` contains the measured
  per-spec duration table and the headroom rule; every remaining
  `test.setTimeout` traces to a table row.
- **AC-4** (FR-5): 3 consecutive green docker CI jobs on the PR follow the
  phase-4 protocol (a failed job may restart once; a second failure stops
  as `blocked`). Per-run wall times recorded; each under 15 minutes.
- **AC-5** (NFR-1, NFR-2): `bun run verify`, integration, and coverage
  gates green locally on the final tree; `git diff --name-only` against
  base shows no product paths; no `.skip`/quarantine introduced.
- **AC-6** (FR-3): Scenario specs named in FR-3 run under harness clock
  control (pause/step confirmed via debug state) — visible in the spec
  diffs and the phase-2 evidence.

## Edge Cases & Failure Modes

- Smoke hang proves environment-only (e.g., local dev-server lifecycle):
  FR-1 closes via documented cause + fail-fast guard; CI behavior unchanged.
- Sharding/parallelism exposes cross-spec interference (shared server
  state, port/build contention): fall back to serial with evidence budgets
  and report the achieved wall time honestly against FR-5.
- A poll conversion reveals a real product timing bug: stop-and-report
  per NFR-1; do not paper over it with a bigger budget.

## Dependencies

- None. RM-32 (poll/budget audit, merged PR #27) and RM-33 (clock control,
  merged PR #28) are merged ancestors whose primitives this track extends.

## Assumptions

- Roadmap RM-34 supplies title/type (`chore`)/priority (`medium`)/
  `depends_on` (none), per promotion prefill.
- Spec source: the 2026-12-12 test-suite critique measurements are imported
  as requirements evidence (user decision).
- The smoke hang is treated as diagnose-and-fix in-track; a product-bug
  root cause converts to stop-and-report (NFR-1).
- Speed targets adopted from the interview: CI suite <15m, local smoke
  <2m; proof bar = 3 consecutive green docker jobs.

## References

- Roadmap RM-34 (`conductor/roadmap.md`).
- Critique measurements 2026-12-12: unit 1,611 cases / 45s wall (~89%
  overhead), integration 187 cases, coverage branches 80.13% (gate 80),
  E2E 11 specs / 28 cases serial, 12 `waitForTimeout` sites, 28
  `test.setTimeout` sites up to 600,000ms, local smoke >900s vs ~60s CI.
- RM-32 `20261210-e2e-flake-hardening` and RM-33
  `20261211-e2e-probe-clock-control` (merged; clock-control primitives and
  the 3-consecutive-green proof protocol).
- `tests/e2e/dev-fixtures.ts`, `playwright.config.ts`,
  `tests/e2e/run-smoke.ts`.
