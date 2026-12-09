# E2E Reliability: Reconnect Regression Test and Boss-Spec Deflake — Implementation Plan

> **Branch:** `chore/20261209-e2e-reliability-reconnect-boss`
> **Base:** `main` @ `c6c642c`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Create-Room Drop → Auto-Reconnect Regression Test

- **Goal:** e2e proof that a host whose connection drops right after room creation auto-reconnects to the same seat with no manual code entry (issue #18), mutation-sensitive to the `handleWelcome` roomCode adoption.
- **Depends on:** none
- **Covers:** FR-1, FR-2, AC-1, AC-2
- **Touches:** `tests/e2e/reconnect.spec.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/dev-fixtures.ts`
- **Verification:** `bun run verify && bun run test:e2e:smoke && bun run test:e2e -- tests/e2e/reconnect.spec.ts`
- **Status:** pending

- [ ] **P1.T1: Severable-connection harness** — covers: FR-1
  - [ ] **P1.T1.1: Add an e2e helper that severs and restores the client `/ws` connection deterministically (websocket route abort or offline emulation, whichever is reliable locally and in docker)**
  - [ ] **P1.T1.2: Drive the host flow through existing fixtures: create a room from the lobby and capture seat identity (wire roomCode, playerUuid) from welcome/state**
- [ ] **P1.T2: Regression assertions** — covers: FR-1, AC-1
  - [ ] **P1.T2.1: New spec: sever after create, assert automatic reconnect rejoins the same seat/code with no manual entry, well within the 60 s window**
- [ ] **P1.T3: Mutation sensitivity** — covers: FR-2, AC-2
  - [ ] **P1.T3.1: Temporarily remove the `withAuthoritativeRoomCode` adoption in `handleWelcome`; confirm the new spec fails; record evidence and revert**
- [ ] **P1.T4: Phase verification** — covers: AC-1, AC-2
  - [ ] **P1.T4.1: Run verify, e2e smoke, and the new spec green with the mutation reverted**

## Phase 2: Boss-Spec Deflake

- **Goal:** root-cause the intermittent 240 s Warden timeouts and fix pacing test-side so the two-browser boss spec passes reliably under load, assertions unchanged.
- **Depends on:** Phase 1
- **Covers:** FR-3, FR-4, AC-3, AC-4
- **Touches:** `tests/e2e/boss.spec.ts`, `tests/e2e/dev-fixtures.ts`
- **Verification:** `bun run verify && bun run test:e2e:smoke && bun run test:e2e -- tests/e2e/boss.spec.ts`
- **Status:** pending

- [ ] **P2.T1: Diagnose the flake** — covers: FR-3
  - [ ] **P2.T1.1: Run the boss spec and identify which step/waits time out under load (fixed sleeps vs polling, cold-load, server pacing); record evidence**
  - [ ] **P2.T1.2: Write down the root cause in verification notes before changing anything**
- [ ] **P2.T2: Fix pacing test-side** — covers: FR-3, AC-3
  - [ ] **P2.T2.1: Replace fragile fixed waits with condition polling / per-step budgets inside the existing timeout envelope; keep every assertion**
  - [ ] **P2.T2.2: No production-code change unless a genuine bug is proven — then smallest fix plus explicit deviation note (NFR-1)**
- [ ] **P2.T3: Stability evidence** — covers: FR-4, AC-4
  - [ ] **P2.T3.1: Boss spec green in ≥2 consecutive runs and e2e smoke green; record timings in verification**
