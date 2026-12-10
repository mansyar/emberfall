# Test Speed and Flake Hardening — Implementation Plan

> **Branch:** `chore/20261209-test-speed-flake-hardening`
> **Base:** `main` @ `4bd82c4092b87aa39f429ee17d1fd040a46fd62a`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Baseline and Vitest Hardening

- **Goal:** Record baseline timings/flake repro; bound Vitest workers (env-tunable, default 4); give integration load-sized timeouts; fix the restart-leave grace race at the root.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-3, AC-1, AC-2
- **Touches:** `vitest.config.ts`, `tests/integration/restart-leave.test.ts`, `tests/integration/helpers.ts`, `conductor/tracks/20261209-test-speed-flake-hardening/verification/phase-1.md`
- **Verification:** `bun run test:integration`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** e5b08ef
- **Evidence:** `conductor/tracks/20261209-test-speed-flake-hardening/verification/phase-1.md`

- [x] **P1.T1: Record baseline timings and flake repro** — covers: FR-1
  - Time `bun run verify` and `bun run test:integration` on a clean tree; attempt one parallel-load reproduction (concurrent integration runs) and record which files time out. Write results to `verification/phase-1.md`.
- [x] **P1.T2: Bound Vitest workers via `VITEST_MAX_WORKERS`** — covers: FR-1
  - [x] **P1.T2.1: Invalid env values fall back to default 4** — non-integer/zero/negative `VITEST_MAX_WORKERS` parses to 4.
- [x] **P1.T3: Load-sized integration timeouts** — covers: FR-2
  - [x] **P1.T3.1: Confirm Vitest projects API live; fall back to single-config include-scoped settings if awkward** — unit keeps 5s default either way.
- [x] **P1.T4: Fix restart-leave grace race with condition waits** — covers: FR-3
  - Replace the fixed wall-clock grace assertion with a wait on the downed-flag transition (generous budget); assertion semantics unchanged.

## Phase 2: Script Restructure and Workflow Docs

- **Goal:** `test:unit` script exists; `verify` is unit-fast; integration/coverage run once per layering; `workflow.md` documents the single-run sequence plus the flake registry/protocol.
- **Depends on:** Phase 1
- **Covers:** FR-4, FR-5, FR-7, AC-3, AC-5
- **Touches:** `package.json`, `conductor/workflow.md`, `.github/workflows/ci.yml`
- **Verification:** `bun run verify`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 31140e2
- **Evidence:** `conductor/tracks/20261209-test-speed-flake-hardening/verification/phase-2.md`

- [x] **P2.T1: Add `test:unit` script (tests/unit only)** — covers: FR-4
- [x] **P2.T2: Restructure `verify` to static + unit + build** — covers: FR-4
- [x] **P2.T3: Update workflow verification commands (single-run integration/coverage layering)** — covers: FR-5
- [x] **P2.T4: Add known-flake registry + targeted-rerun protocol to workflow.md** — covers: FR-7
- [x] **P2.T5: Audit ci.yml script references; touch only if renames require it** — covers: FR-5

## Phase 3: Smoke Runner Parallel Isolation

- **Goal:** `run-smoke.ts` builds a per-worktree-tagged image when stale and errors clearly without Docker; fixtures audited for fixed ports/tags.
- **Depends on:** Phase 2
- **Covers:** FR-6, AC-4
- **Touches:** `tests/e2e/run-smoke.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/dev-fixtures.ts`, `tests/integration/helpers.ts`
- **Verification:** `bun run test:e2e:smoke`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** d2acf2f
- **Evidence:** `conductor/tracks/20261209-test-speed-flake-hardening/verification/phase-3.md`

- [x] **P3.T1: Per-worktree image tag with HEAD/Dockerfile hash labels** — covers: FR-6
  - [x] **P3.T1.1: Build-if-stale in run-smoke; external `E2E_BASE_URL` path unchanged**
- [x] **P3.T2: Clear non-zero failure when Docker is unavailable or build fails** — covers: FR-6
- [x] **P3.T3: Audit fixtures for fixed host ports, shared image/container names** — covers: FR-6
- [x] **P3.T4: Verify clean-state smoke passes and a second worktree yields a different tag** — covers: FR-6

## Phase 4: Integrated Verification Under Load

- **Goal:** Prove AC-1–AC-6: green runs under parallel load, restart-leave 10× loop, timings vs baseline, coverage gate intact, clean-tag smoke.
- **Depends on:** Phase 3
- **Covers:** FR-1, FR-2, AC-1, AC-2, AC-3, AC-6
- **Touches:** `conductor/tracks/20261209-test-speed-flake-hardening/verification/integrated.md`, `conductor/tracks/20261209-test-speed-flake-hardening/verification/phase-4.md`, `tests/integration/dawn-cards.test.ts` (conditional, see P4.T1), `tests/integration/helpers.ts` (conditional, see P4.T1)
- **Verification:** `bun run verify && bun run test:integration && bun run test:coverage`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 53e9a52
- **Evidence:** `conductor/tracks/20261209-test-speed-flake-hardening/verification/integrated.md`

- [x] **P4.T1: Parallel-load gauntlet — 3× verify+integration with 2 concurrent integration runs, zero retries** — covers: AC-1
  - Conditional FLAKE-2 clause: if a gauntlet round fails only on `dawn-cards` frame waits expiring under load (registry FLAKE-2), apply the smallest load-sized fix — replace the literal 7000 ms waits with a shared load-sized frame budget consistent with the 30 s integration project (assertions unchanged) — record it as a deviation in the evidence, update the FLAKE-2 registry row in `conductor/workflow.md` only if the fix lands (that file then joins Touches for this phase), and restart the 3× count from zero. Any other failure stops the gauntlet as failed evidence.
- [x] **P4.T2: restart-leave 10× consecutive loop under load** — covers: AC-2
- [x] **P4.T3: Timings vs Phase 1 baseline; coverage gate run** — covers: AC-3, AC-6
- [x] **P4.T4: Clean-tag smoke re-check; write integrated evidence** — covers: AC-4

## Phase R1: Review Fixes (round 1)

- **Goal:** Resolve review findings F1, F2, F3, F4, F5 from `review.md` round 1.
- **Depends on:** Phase 4
- **Covers:** F1, F2, F3, F4, F5 (FR-6, FR-2/NFR-1)
- **Touches:** `tests/e2e/run-smoke.ts`, `vitest.config.ts`
- **Verification:** `bun run verify && bun run test:integration && bun run test:e2e:smoke` plus the F1/F2 probes and F3 failure-path evidence runs recorded in `verification/phase-R1.md`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** dca9b45
- **Evidence:** `conductor/tracks/20261209-test-speed-flake-hardening/verification/phase-R1.md`

- [x] **R1.T1: Resolve F1 — include working-tree state in smoke image identity** — covers: F1
- [x] **R1.T2: Resolve F2 — catch-all Vitest project for package-level tests** — covers: F2
- [x] **R1.T3: Resolve F3 — live Docker-failure evidence runs** — covers: F3
- [x] **R1.T4: Resolve F4/F5 — buildImage spawn-error/stdio handling; worktree label stores hash only** — covers: F4, F5
