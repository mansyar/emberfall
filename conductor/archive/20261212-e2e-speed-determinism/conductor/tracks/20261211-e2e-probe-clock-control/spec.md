# E2E Probe Clock Control: Deterministic Sim Time for Probes — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Restructure the E2E probe sequences to run under deterministic sim-time
control (pause/step via existing dev fixtures) so test-side driving stretched
by CI latency no longer races the real-time fire/night clocks. Lifetime-pressure
assertions move to specs designed for controlled time.

## Problem / Motivation

RM-32 (`20261210-e2e-flake-hardening`, merged via PR #27 with AC-4 waived)
proved three bounded poll/budget reworks cannot close the exposure (0/6 docker
CI attempts green). The failure signature moved earlier each rework — post-restart
HP assert → `#ended` never hidden → run already ended during the live pre-restart
probes — because the exposure is total run lifetime: sim clocks (fire fuel, night
length) run in real time while slow CI runners stretch wall-clock test driving to
600s-scale timeouts. Stoke-between-probes cannot cover a probe while it is live.
The remaining fix is structural: probes that assert spatial/logic outcomes should
not race lifetime clocks at all. The docker CI job has been red on `main`
continuously; until this is closed, CI signal stays unusable.

## Goals & Success Metrics

- **Goal:** Docker CI job reliably green with probes decoupled from live clocks.
- **Metric:** 3 consecutive successful docker CI jobs on the track PR branch;
  zero unconverted live-clock probes on critical paths; local suite green
  without material runtime regression.

## Scope

### In Scope

- Classify every E2E probe sequence by clock sensitivity (reuse RM-32's
  Phase 1 inventory and Phase 4 diagnoses): must-run-live vs clock-controlled.
- Pause/step the sim via existing dev fixtures around probe sequences
  (pause → confirm paused via debug state → drive/assert → unpause), covering
  live probes themselves — the gap RM-32's stoke-between-probes did not cover.
- Move lifetime-pressure assertions (fire fuel drain, night progression,
  run-ended) into specs designed for controlled time (stepped clocks,
  deterministic budgets).
- Shared harness helpers encoding pause/step/run-live primitives, replacing
  per-spec ad-hoc clock handling.
- Reliability proof: 3 consecutive green docker CI jobs, run IDs recorded.

### Out of Scope

- Product pacing changes: sim clock behavior for real players is unchanged.
- Expanding the dev-fixture server surface beyond existing hooks (pause, step,
  debug state, invulnerability). If existing fixtures prove insufficient, stop
  and report for a tower decision instead of expanding scope.
- New E2E coverage beyond restructuring existing probes/assertions.
- CI provider/runner changes.
- Skipping, quarantining, or marking tests expected-fail to reach green.
- Re-auditing poll budgets already landed in RM-32 beyond what conversion touches.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Inventory and classify every probe sequence by clock sensitivity (must-run-live vs clock-controlled), reusing RM-32 evidence. | must |
| FR-2 | Convert non-lifetime probes (movement, stall, restart sequences) to run under paused/stepped sim via dev fixtures, with the pause confirmed via debug state before driving and held across the entire sequence. | must |
| FR-3 | Exercise lifetime-pressure assertions (fire fuel, night progression, run-ended) under stepped deterministic clocks in specs designed for controlled time. | must |
| FR-4 | Encode pause/step/run-live as shared harness helpers; no per-spec ad-hoc clock handling on converted paths. | must |
| FR-5 | Prove reliability with 3 consecutive successful docker CI jobs on the track branch. | must |
| FR-6 | Local suite stays green without material runtime regression; every probe converted from live to paused mode is recorded with rationale (no silent fidelity loss). | should |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | No product behavior changes for real players. Test/harness scope only; dev-fixture changes limited to the existing surface. |
| NFR-2 | No skipping, quarantining, or expected-fail marking of tests as a path to green. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | Phase-1 classification artifact committed, covering all probe sequences with live/controlled disposition and rationale. | FR-1 |
| AC-2 | Converted probes run under confirmed-paused/stepped sim via shared helpers (code + grep evidence; zero ad-hoc clock handling on converted paths). | FR-2, FR-4 |
| AC-3 | Lifetime assertions pass under stepped clocks locally with deterministic budgets (repeated local runs recorded). | FR-3 |
| AC-4 | 3 consecutive successful docker CI jobs on the track branch, run IDs recorded as evidence. | FR-5 |
| AC-5 | Local `bun run verify`, `bun run test:e2e:smoke`, and full `bun run test:e2e` green. | FR-6 |
| AC-6 | No `.skip`, `.only`, quarantine, or expected-fail annotations introduced (diff evidence). | NFR-2 |

## Edge Cases

- The pause handshake itself is latency-subject (RM-32 Rework 3 run 1 failed on
  the `#ended`-hidden await): pause must be confirmed via debug-state poll before
  probes start, with budgets from RM-32's inventory.
- Unpause ordering vs invulnerability re-arm after restart (RM-32 kill-window
  lesson): re-arm while paused, confirm, then unpause.
- Combined-load-only failures (pond steering passes standalone, flakes under
  full-suite load) still need evidence-sized budgets under clock control.
- Paused-mode probes must not silently stop exercising what they claim: spatial
  and stall assertions remain meaningful under paused clocks; any probe whose
  meaning depends on live time stays live (FR-1 classification) with hardening
  from RM-32 budgets.

## Dependencies

- **Tracks:** RM-32 `20261210-e2e-flake-hardening` merged via PR #27 (merge
  commit `ca2ccfbb29f57d771cc6c51e3292071008fe2ca8`); its Phase 1 inventory and
  Phase 4 blocked diagnoses are the evidence base. No unmerged dependency.
- **External:** GitHub Actions runners (docker job).

## Open Questions & Assumptions

- **Assumption:** Existing dev fixtures (pause, step, debug state,
  invulnerability) suffice for deterministic probe control; verified in Phase 1
  (gap → stop-and-report per Out of Scope).
- **Assumption:** Movement/stall/restart proofs retain their meaning under
  paused clocks (they assert spatial/logic outcomes, not wall-clock lifetime);
  lifetime assertions are better served by stepped deterministic time than by
  racing real clocks.
- **Assumption:** 3 consecutive green docker jobs remains the reliability bar
  (user decision at scaffold).

## References

- RM-32 track (`20261210-e2e-flake-hardening`): spec, `verification/phase-1.md`
  inventory, `verification/phase-4.md` blocked diagnoses #1–#3, AC-4 waiver.
- PR #27 docker runs `48490484344`, `48494596054`, `48516049086`, `48519492769`,
  `48578604062`, `48585543773`.
