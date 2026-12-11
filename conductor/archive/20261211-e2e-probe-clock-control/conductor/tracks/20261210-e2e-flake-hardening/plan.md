# E2E Flake Hardening: Poll and Budget Audit — Implementation Plan

> **Branch:** `t3/e2e-flake-hardening`
> **Base:** `main` @ `59e9bcdb9e3e2ce7d9d899156b6f29c771a7d132`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Audit and Inventory

- **Goal:** Complete inventory of every E2E timing wait and workflow timeout,
  each mapped to observed CI failure evidence.
- **Depends on:** none
- **Covers:** FR-1, AC-1
- **Touches:** `tests/e2e/**` (read), `.github/workflows/**` (read),
  `conductor/tracks/20261210-e2e-flake-hardening/verification/**`
- **Verification:** `verification/phase-1.md` exists and cross-checks against
  `rg -n "waitForTimeout|setTimeout|sleep|timeout" tests/e2e .github/workflows`
- **Status:** verified
- **Result:** Inventory complete: inverted hierarchy confirmed (internal worst-case sums exceed per-test caps in 8 tests; caps sum 3990s vs 2700s job). No product timing bug evidenced — proceed test-only. FR-3 job-sum tension deferred to Phase 3 with parallelization-first recommendation.
- **Checkpoint:** `6086014` (PhaseComplete: Audit and Inventory)
- **Evidence:** `verification/phase-1.md` (tables a–c, run evidence `48336434858`, `48439755215`, `48450269860`, `48458789648`)

- [x] **P1.T1: Inventory all timing waits with run evidence** — covers: FR-1
  - [x] **P1.T1.1: List every fixed sleep, poll, and budget per spec with file/line**
  - [x] **P1.T1.2: Attach observed CI failures (run ID + failing surface) to each site**
- [x] **P1.T2: Map the timeout hierarchy and set per-spec budget table** — covers: FR-1
  - [x] **P1.T2.1: Document job timeout, Playwright timeouts, per-test caps, internal budgets**
  - [x] **P1.T2.2: Derive target budgets from observed CI timings (no arbitrary multiples)**

## Phase 2: Harden Polls and Budgets

- **Goal:** No fixed sleeps on critical paths; every wait is a condition poll
  with an evidence-sized budget (FR-6: no blanket inflation).
- **Depends on:** Phase 1
- **Covers:** FR-2, FR-6, AC-2, AC-5
- **Touches:** `tests/e2e/**`
- **Verification:** `bun run test:e2e` green locally; `bun run test:e2e:smoke` green
- **Status:** verified
- **Result:** All four fixed assertion sleeps (A-4/A-5, B-6, R-6, V-7) converted to condition polls; duplicate-client waits parallelized; every per-test cap recomputed from internal budgets (R-B/R-C); boss 480s and reconnect (R-D ceiling) retained; no product/config/workflow changes.
- **Checkpoint:** `42f3c97cef64113eef2599acc88b276af04b46fb`
- **Evidence:** `verification/phase-2.md`

- [x] **P2.T1: Harden restart/reconnect/host and dev-fixture waits** — covers: FR-2
  - [x] **P2.T1.1: Replace restart HP/ready polls with condition polls at inventory budgets**
  - [x] **P2.T1.2: Audit reconnect/host spec waits the same way**
- [x] **P2.T2: Harden arenas waits (movement, HP, pond steering)** — covers: FR-2
  - [x] **P2.T2.1: Fix arenas movement/HP poll budgets for contended runs**
  - [x] **P2.T2.2: Fix pond steering budgets or isolate the spec with recorded justification**
- [x] **P2.T3: Sweep boss and remaining specs (stoke, revive, dev-console, art, audio, smoke)** — covers: FR-2, FR-6
  - [x] **P2.T3.1: Apply inventory budgets; confirm no fixed sleep remains (grep evidence)**

## Phase 3: Timeout Alignment and Diagnostics

- **Goal:** Workflow, Playwright config, and per-test caps form a consistent,
  documented hierarchy; poll timeouts dump diagnostic state.
- **Depends on:** Phase 2
- **Covers:** FR-3, FR-5, AC-3
- **Touches:** `.github/workflows/**`, `playwright.config.*`, `tests/e2e/**`
- **Verification:** `bun run smoke:container` succeeds locally; hierarchy table
  recorded in `verification/phase-3.md`
- **Status:** verified
- **Result:** Σcaps 6170s→6380s (boss Node tests B-13 now explicit: 60s×4 + 120s); docker job 45m→117m = ceil(Σcaps×1.10) with inventory justification (no cap shrunk); wire gate extended so test-only changes run E2E (was vacuous green); `expect.timeout` 15s (P-2); env-gated `webServer`; FR-5 poll diagnostics (return-form) + container log tail; dev-console pause-at-creation. Rework 1: V-7/R-6 phase-exit after primary-verification failure (ended-run unsatisfiable poll).
- **Checkpoint:** `f2dc09ba5b6303539fff6cf54a056d18805f078a`
- **Evidence:** `verification/phase-3.md`

- [x] **P3.T1: Align job/test/internal timeouts per the inventory hierarchy** — covers: FR-3
  - [x] **P3.T1.1: Adjust workflow job timeout and Playwright config timeouts**
  - [x] **P3.T1.2: Adjust per-test caps to exceed internal budgets + margin**
- [x] **P3.T2: Add diagnostic state dumps on poll timeouts** — covers: FR-5
  - [x] **P3.T2.1: Shared poll helper dumps relevant state on timeout**

## Phase 4: Reliability Proof

- **Goal:** 3 consecutive successful docker CI jobs on the track branch, with
  run-ID evidence; local suite re-verified end to end.
- **Depends on:** Phase 3
- **Covers:** FR-4, AC-4, AC-5, AC-6
- **Touches:** `conductor/tracks/20261210-e2e-flake-hardening/verification/**`
- **Verification:** 3 consecutive green docker jobs recorded in
  `verification/phase-4.md`; `bun run verify` green
- **Status:** blocked
- **Result:** Blocked three times. Attempts: runs `48490484344` + `48494596054` (pre-Rework-2), `48516049086` + `48519492769` (post-Rework-2), `48578604062` + `48585543773` (post-Rework-3 pause handshake; failure moved earlier - run ends during live probes / `#ended`-hidden await under extreme CI latency). AC-4 not proven (0/6 docker jobs). No product code touched; `bun run verify` PASS. Draft PR #27 open; Rework 4 requires a fresh tower/user decision (product pacing vs deeper harness pause vs follow-up track - see phase-4.md Primary verification blocked #3).
- **Evidence:** `verification/phase-4.md`

- [ ] **P4.T1: Run CI until 3 consecutive docker jobs pass** — covers: FR-4
  - [x] **P4.T1.1: Push and observe; record each run ID and verdict**
  - [x] **P4.T1.2: If a run fails on a new surface, return to Phase 2/3 scope and report**
- [ ] **P4.T2: Final local verification and diff audit** — covers: FR-6, NFR-2
  - [ ] **P4.T2.1: Full local suite green; confirm no skip/quarantine annotations in diff**
