# Plan: E2E Speed and Determinism: Smoke Hang, Poll-Only Waits, Budget Caps

## Phase 1: Smoke Hang Diagnosis and Fix

- Goal: Local `bun run test:e2e:smoke` completes under 2 minutes with the
  >900s hang root-caused.
- Depends on: `none`
- Covers: FR-1, FR-6, AC-1
- Touches: `tests/e2e/run-smoke.ts`, `playwright.config.ts`,
  `tests/e2e/smoke.spec.ts`
- Verification: `bun run test:e2e:smoke` timed locally; root-cause note in
  `verification/phase-1.md`
- Status: verified

### Tasks

- [x] **P1.T1: Reproduce and root-cause the smoke hang** — covers: FR-1
  - [x] **P1.T1.1: Timed local repro with live output capture** — compare
    against the CI path (`E2E_BASE_URL` set vs unset, webServer build+serve)
  - [x] **P1.T1.2: Classify the cause** — harness/config bug, build/port
    contention, output buffering, or environment-only; record in
    `verification/phase-1.md`
- [x] **P1.T2: Fix or guard** — covers: FR-1, FR-6
  - [x] **P1.T2.1: Apply the harness/config fix** (or, if environment-only,
    add the fail-fast guard + documented cause; product-bug root cause =
    stop-and-report per NFR-1)
  - [x] **P1.T2.2: Timed verification runs** — smoke under 2 minutes,
    output visible on failure

## Phase 2: Poll-Only Waits and Scenario Clock Control

- Goal: Zero `waitForTimeout` in `tests/e2e/**`; lifetime-sensitive
  scenarios run under harness clock control.
- Depends on: Phase 1
- Covers: FR-2, FR-3, AC-2, AC-6, NFR-2, NFR-3
- Touches: `tests/e2e/*.spec.ts`, `tests/e2e/dev-fixtures.ts`
- Verification: grep `waitForTimeout` = 0; converted specs green locally
  (`bun run test:e2e` scoped runs + `bun run test:e2e:smoke`)
- Status: verified

### Tasks

- [x] **P2.T1: Convert the 12 waitForTimeout sites to condition polls** —
  covers: FR-2
  - [x] **P2.T1.1: Inventory the sites** (arenas, stoke, smoke, revive,
    restart, dev-fixtures) with the assertion each one guards
  - [x] **P2.T1.2: Replace each sleep with an equivalent condition poll** —
    no assertion removed or weakened (NFR-2)
- [x] **P2.T2: Extend clock control to full scenarios** — covers: FR-3
  - [x] **P2.T2.1: Pause/step around lifetime-sensitive sequences** in
    restart/revive/arenas journeys; confirm state via debug fixtures
  - [x] **P2.T2.2: Confirm no scenario outcome depends on wall-clock**
    lifetime (repeat runs green)
- [x] **P2.T3: Determinism sweep** — covers: AC-2, NFR-3
  - [x] **P2.T3.1: Grep-verify zero `waitForTimeout`** and record in
    `verification/phase-2.md`

## Phase 3: Evidence Budgets and CI Speed

- Goal: Every timeout budget traces to measurements; docker CI E2E wall
  time under 15 minutes.
- Depends on: Phase 2
- Covers: FR-4, FR-5, AC-3, AC-6
- Touches: `tests/e2e/*.spec.ts`, `playwright.config.ts`,
  `.github/workflows/*.yml`
- Verification: budget table in `verification/phase-3.md`; a timed docker
  CI run under 15 minutes
- Status: verified

### Tasks

- [x] **P3.T1: Measure per-spec durations** — covers: FR-4
  - [x] **P3.T1.1: Collect local + CI durations** for all 11 specs
  - [x] **P3.T1.2: Derive budgets** (measured p95 × stated headroom) and
    record the table in `verification/phase-3.md`
  - [x] **P3.T1.3: Apply the budgets** — replace or remove all 28
    `test.setTimeout` ceilings (600s/480s/410s included)
- [x] **P3.T2: CI speed configuration** — covers: FR-5
  - [x] **P3.T2.1: Shard and/or parallelize** in `playwright.config.ts` +
    workflow where clock-control isolation makes it safe
  - [x] **P3.T2.2: Timed docker run** — record wall time against the 15m bar

## Phase 4: Proof — Three Consecutive Green Docker Jobs

- Goal: AC-4 proof under the phase-4 protocol; local gates green; no
  product diff.
- Depends on: Phase 3
- Covers: AC-4, AC-5, NFR-1
- Touches: `conductor/tracks/20261212-e2e-speed-determinism/verification/**`
- Verification: 3 consecutive green docker CI jobs; `bun run verify`,
  `bun run test:integration`, `bun run test:coverage` green;
  `git diff --name-only <base>` has no product paths
- Status: blocked (hard stop) — round-3 proof run 1 (48982865740) failed
  attempts 1+2 on docker (1) arenas chapel cap-censoring; see
  verification/phase-4.md

### Tasks

- [ ] **P4.T1: Run the 3-consecutive-green proof** — covers: AC-4 (BLOCKED
    hard stop: round-3 proof run 1 (48982865740) failed both attempts on
    docker (1) chapel censoring; awaiting fresh tower/user decision)
  - [ ] **P4.T1.1: Proof runs on the PR** (failed job restarts count once;
    second failure stops as `blocked`); record per-run wall times
- [x] **P4.T2: Final gates** — covers: AC-5
  - [x] **P4.T2.1: Local verify/integration/coverage green** on the final
    tree; no-product-diff and no-skip greps recorded in
    `verification/phase-4.md`
