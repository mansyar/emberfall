# E2E Probe Clock Control: Deterministic Sim Time for Probes — Implementation Plan

> **Branch:** `t3/e0a65f04`
> **Base:** `main` @ `ca2ccfbb29f57d771cc6c51e3292071008fe2ca8`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Probe Clock Audit

- **Goal:** Classify every probe sequence as must-run-live vs clock-controlled,
  reusing RM-32 evidence; verify existing dev fixtures suffice for pause/step.
- **Depends on:** none
- **Covers:** FR-1, AC-1
- **Touches:** `tests/e2e/**` (read), RM-32 verification artifacts (read),
  `conductor/tracks/20261211-e2e-probe-clock-control/verification/**`
- **Verification:** `verification/phase-1.md` exists, covering all probe
  sequences with disposition + rationale; fixture-gap check recorded (gap →
  stop-and-report before Phase 2)
- **Status:** verified
**Result:** verified
**Checkpoint:** 66e3094
**Evidence:** conductor/tracks/20261211-e2e-probe-clock-control/verification/phase-1.md

- [x] **P1.T1: Inventory and classify probe sequences by clock sensitivity** — covers: FR-1
  - [x] **P1.T1.1: Map each probe (arenas, stoke, smoke, restart, others) to live/controlled with rationale**
  - [x] **P1.T1.2: Attach RM-32 failure evidence (run IDs, surfaces) to each classification**
- [x] **P1.T2: Verify existing dev fixtures suffice for pause/step control** — covers: FR-2
  - [x] **P1.T2.1: Confirm pause-confirm/unpause and stepped-clock primitives via debug state**
  - [x] **P1.T2.2: If a primitive is missing, stop and report (no dev-surface expansion in scope)**

## Phase 2: Convert Probes to Clock Control

- **Goal:** Non-lifetime probes run under confirmed-paused/stepped sim via shared
  helpers, held across entire sequences including live movement probes.
- **Depends on:** Phase 1
- **Covers:** FR-2, FR-4, FR-6, AC-2, AC-5
- **Touches:** `tests/e2e/**`
- **Verification:** `bun run test:e2e` green locally; `bun run test:e2e:smoke` green
- **Status:** verified
**Result:** verified
**Checkpoint:** c4c634c
**Evidence:** conductor/tracks/20261211-e2e-probe-clock-control/verification/phase-2.md

- [x] **P2.T1: Add shared pause/step/run-live harness helpers** — covers: FR-4
  - [x] **P2.T1.1: Pause-confirm (debug-state poll), stepped-clock, and unpause primitives**
  - [x] **P2.T1.2: Re-arm-while-paused ordering for restart sequences (RM-32 kill-window lesson)**
- [x] **P2.T2: Convert arenas probe sequences (movement, stall, restart)** — covers: FR-2
  - [x] **P2.T2.1: Hold pause across live movement/pew probes; confirm before driving**
- [x] **P2.T3: Convert stoke/smoke and remaining classified probes** — covers: FR-2, FR-6
  - [x] **P2.T3.1: Apply helpers; record every live→paused conversion with rationale**

## Phase 3: Controlled-Time Lifetime Specs

- **Goal:** Fire fuel, night progression, and run-ended assertions run under
  stepped deterministic clocks with reproducible budgets.
- **Depends on:** Phase 2
- **Covers:** FR-3, AC-3
- **Touches:** `tests/e2e/**`
- **Verification:** `bun run smoke:container` succeeds locally; repeated local
  runs recorded in `verification/phase-3.md`
- **Status:** verified
**Result:** verified
**Checkpoint:** c9c2bfc
**Evidence:** conductor/tracks/20261211-e2e-probe-clock-control/verification/phase-3.md

- [x] **P3.T1: Move lifetime assertions under stepped clocks** — covers: FR-3
  - [x] **P3.T1.1: Fire-fuel and night-progression assertions with deterministic step budgets**
  - [x] **P3.T1.2: Run-ended surface assertions without racing real clocks**
- [x] **P3.T2: Prove local determinism of controlled-time specs** — covers: FR-3, FR-6
  - [x] **P3.T2.1: Repeated local runs green; record counts/timings as evidence**

## Phase 4: Reliability Proof

- **Goal:** 3 consecutive successful docker CI jobs on the track branch;
  local suite re-verified end to end.
- **Depends on:** Phase 3
- **Covers:** FR-5, AC-4, AC-5, AC-6
- **Touches:** `conductor/tracks/20261211-e2e-probe-clock-control/verification/**`
- **Verification:** 3 consecutive green docker jobs recorded in
  `verification/phase-4.md`; `bun run verify` green
- **Status:** verified

- [x] **P4.T1: Run the proof sequence on the track PR** — covers: FR-5
  - [x] **P4.T1.1: Collect 3 consecutive green docker jobs; record run IDs**
  - [x] **P4.T1.2: On failure, restart count once per protocol; second failure stops as blocked**
- [x] **P4.T2: Final local verification and diff audit** — covers: FR-6, NFR-2
  - [x] **P4.T2.1: Full local suite green; confirm no skip/quarantine annotations in diff**
