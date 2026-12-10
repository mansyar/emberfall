# E2E Flake Hardening: Poll and Budget Audit — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Audit and harden every timing wait in the Playwright E2E suite and its Docker
CI job so the docker check passes reliably, instead of failing on a different
timing surface on every run.

## Problem / Motivation

The docker CI job is red on 8 consecutive `main` runs (run `48336434858` @
`f0a9f18` failed identically at `test:e2e:smoke`; the 7 preceding runs are
failure/cancelled) and on RM-19's PR #26 runs `48439755215`, `48450269860`,
`48458789648` — each failing a different surface: arenas movement + HP poll
(HP 100 never within the 60s poll after restart; 180s test cap exceeded),
chapel restart 15s polls, pond steering budgets, boss 240s cap. Two bounded
fix rounds on RM-19 (`bddb58a`, `b20f6bc`: job timeout 30→45m, poll-based
probes, 60s restart/HP polls, pond steering 15s/20s ×4 rounds, boss cap
240→480s) improved budgets but did not stabilize CI. Locally the full
verify/integration/coverage/smoke suite is green and E2E passes 28/28
(twice). The root pattern is fixed sleeps and short wall-clock polls sized
for local speed, not slow contended CI runners. Cost: a permanently red
`main` trains everyone to ignore CI, real regressions hide behind the
flake, and every PR needs an exceptional merge-anyway decision.

## Goals & Success Metrics

- **Goal:** Docker CI job reliably green on the E2E suite.
- **Metric:** 3 consecutive successful docker CI jobs on the track PR branch;
  zero fixed sleeps on E2E critical paths; local suite still green without
  material runtime regression.

## Scope

### In Scope

- Inventory of every timing wait in `tests/e2e/**` (fixed sleeps, poll
  intervals/timeouts, per-test caps, steering budgets) and every timeout in
  the Docker CI workflow, each tied to observed CI failure evidence.
- Replacing fixed sleeps and short polls on critical paths with
  condition-based polls whose budgets derive from observed CI timings.
- Aligning the timeout hierarchy: workflow job timeout, Playwright config,
  per-test caps, and internal poll budgets.
- Diagnostics on poll timeouts (state dump) so future failures are triaged
  from logs alone.
- Reliability proof: consecutive green docker CI runs with recorded run IDs.

### Out of Scope

- Product/gameplay code changes. If the audit finds a real product timing
  bug, stop and report instead of fixing it here.
- New E2E coverage or new specs.
- CI provider migration or runner changes.
- Skipping, quarantining, or marking tests expected-fail to reach green.
- Reworking RM-19's budget commits beyond what this audit's findings justify.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Inventory every timing wait in `tests/e2e/**` and every timeout in the docker workflow, each mapped to observed CI failure evidence (run ID + failing surface). | must |
| FR-2 | Replace fixed sleeps on E2E critical paths with condition-based polls; budgets are generous-but-finite and derived from observed CI timings, not arbitrary multiples. | must |
| FR-3 | Align the timeout hierarchy so job timeout ≥ sum of per-test caps + margin, and each per-test cap > its internal poll budgets + margin; document the hierarchy. | must |
| FR-4 | Prove reliability with 3 consecutive successful docker CI jobs on the track branch. | must |
| FR-5 | Poll timeouts fail with a diagnostic state dump sufficient to triage from CI logs. | should |
| FR-6 | Local runtime does not materially regress: no blanket budget inflation; standalone spec runs stay comparable. | should |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Test/CI scope only — no product-code behavior changes. |
| NFR-2 | No skipping, quarantining, or expected-fail marking of tests as a path to green. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | Phase-1 inventory committed under `verification/`, covering all timing waits and workflow timeouts with run-ID evidence. | FR-1 |
| AC-2 | Zero fixed sleeps remain on E2E critical paths (grep evidence recorded). | FR-2, FR-5 |
| AC-3 | Timeout hierarchy documented and consistent across workflow, Playwright config, and per-test caps. | FR-3 |
| AC-4 | 3 consecutive successful docker CI jobs on the track branch, run IDs recorded as evidence. | FR-4 |
| AC-5 | Local `bun run verify`, `bun run test:e2e:smoke`, and full `bun run test:e2e` green. | FR-6 |
| AC-6 | No `.skip`, `.only`, quarantine, or expected-fail annotations introduced (diff evidence). | NFR-2 |

## Edge Cases

- Combined-load-only failures: pond steering passes standalone (~1.2m) but
  flakes under full-suite load — budgets must cover contended runs, or the
  spec must be isolated with justification.
- Genuinely hung waits must still fail usefully rather than consume the
  whole job timeout silently.
- Widening budgets trades against total suite duration; the job timeout
  stays ≤45m unless the inventory justifies otherwise.

## Dependencies

- **Tracks:** none. Base `main` @ `59e9bcd` already includes RM-19
  (`20261210-run-history-end-of-run-summary`, merged via PR #26) and its CI
  budget commits `bddb58a` / `b20f6bc`.
- **External:** GitHub Actions runners (docker job).

## Open Questions & Assumptions

- **Assumption:** The variance source is CI runner speed/contention; product
  timing is correct (entire suite green locally; boss budget fix held in CI
  run `48458789648`).
- **Assumption:** 3 consecutive green docker jobs is sufficient reliability
  evidence for a flake (a single green run can be luck).
- **Assumption:** Local container smoke (`bun run smoke:container`)
  approximates CI, but AC-4 proof is CI runs.

## References

- PR #26 (RM-19) runs `48439755215`, `48450269860`, `48458789648`; commits
  `bddb58a`, `b20f6bc`.
- `main` run `48336434858` @ `f0a9f18` and 7 preceding red runs.
