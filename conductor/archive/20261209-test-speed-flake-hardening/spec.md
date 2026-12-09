# Test Speed and Flake Hardening — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Make the Vitest suite load-robust and parallel-safe, give `bun run verify` a fast unit-only inner loop, make the E2E smoke runner build its own per-worktree Docker image, and codify flake triage in `conductor/workflow.md` — so up to three tower worktrees can develop and test concurrently without load flakes, stale images, or duplicated suite runs.

## Problem / Motivation

Recent track evidence (RM-17 verification, phases 1/2/4 + integrated) shows wall-clock-sensitive integration tests (`night-loop` boss, `restart-leave` grace race, `stoke`, `dev-console-boss`) timing out under parallel load in 4 separate phases, burning the phase retry budget and forcing targeted re-runs. `vitest.config.ts` sets no worker bound (evidence cites ~113 fork workers on this machine) and relies on the 5s default test timeout, while integration tests wait on real WebSocket servers and timers with tight budgets. With up to 3 tower worktrees running concurrently, each spawning its own worker army, CPU oversubscription multiplies the flake rate. Additionally: `bun run verify` already includes integration via `bun run test`, yet phase commands run `test:integration` again (duplicate full-suite run per verification); `tests/e2e/run-smoke.ts` uses a fixed `emberfall:test` image tag and never builds, causing stale-image false failures and cross-worktree image clobbering (manual `docker build` is repeated tribal knowledge in every verification report); `test:coverage` re-runs the whole suite per phase for a gate scoped to shared/server code; and flake triage ("targeted re-run passes ⇒ known flake") is practiced but nowhere codified.

## Goals & Success Metrics

- **Goal:** Load flakes stop taxing every track; verification runs each suite once; parallel worktrees cannot interfere through workers, Docker tags, or ports.
- **Metric:** 3 consecutive green `bun run verify` + `bun run test:integration` runs while 2 extra concurrent integration runs load the machine, with zero retries; `verify` wall time recorded against the Phase 1 baseline; restart-leave green 10× consecutively under load.

## Scope

### In Scope

- Bounded, env-tunable Vitest workers (`VITEST_MAX_WORKERS`, default 4).
- Integration-scoped timeouts (~30s test/hook) sized for load; unit keeps the 5s default.
- Root-cause fix of the `restart-leave` grace race (condition-based waits instead of the racy wall-clock assertion).
- `test:unit` script; `verify` becomes static + unit + build (no integration inside); integration and coverage each run once per verification layering; `conductor/workflow.md` commands/verification strategy updated to match.
- Smoke runner: per-worktree Docker image tag (HEAD + Dockerfile content hash labels), build-if-stale, clear error when Docker is unavailable; audit of E2E/integration fixtures for fixed ports and tags.
- Known-flake registry + targeted-rerun protocol documented in `conductor/workflow.md`.

### Out of Scope

- Playwright parallelism/sharding (serial, one browser per spec file stands — GPU hang constraint).
- The RM-30 e2e chore's boss-spec deflake and reconnect regression test; this track never touches `tests/e2e/*.spec.ts`.
- CI matrix restructuring beyond what script renames require in `.github/workflows/ci.yml`.
- Production (`client/`, `server/`, `shared/`, `content/`) code changes; the only test-code changes are the restart-leave race fix and fixture port/tag audit fixes if found.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Vitest worker count is bounded and env-tunable via `VITEST_MAX_WORKERS` (default 4, invalid values fall back to the default). | must |
| FR-2 | Integration tests get load-sized timeouts (~30s test and hook) via Vitest projects or equivalent per-include config; unit tests keep the 5s default. | must |
| FR-3 | The `restart-leave` grace race is fixed at the root: the grace-expiry assertion waits on the downed-flag condition instead of a fixed wall-clock budget. | must |
| FR-4 | A `test:unit` script runs only `tests/unit`; `bun run verify` = check + lint + fmt-check + unit + build, with no integration suite inside. | must |
| FR-5 | Integration and coverage each execute once per verification layering; `conductor/workflow.md` verification commands describe the single-run sequence; the CI unit job keeps the full `test:coverage` 80% gate. | must |
| FR-6 | `tests/e2e/run-smoke.ts` builds a per-worktree-tagged Docker image when the current HEAD/Dockerfile is not already built under that tag, and fails with a clear message when Docker is unavailable; fixtures use no fixed host ports or shared image/container names. | must |
| FR-7 | `conductor/workflow.md` contains a known-flake registry and the targeted-rerun protocol (when a targeted re-run may confirm a flake vs. when a phase must be reported failed). | should |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | No product-code changes; no test deleted and no assertion weakened (timeout/wait changes only where the race is mechanical). |
| NFR-2 | Parallel-safe: 3 concurrent worktree test runs do not contend on Vitest worker oversubscription, Docker image tags, container names, or host ports. |
| NFR-3 | CI gates unchanged in substance: the 80% coverage gate on shared/server code still runs in CI; `verify` remains the local inner-loop gate. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | 3 consecutive green `bun run verify` + `bun run test:integration` runs under artificial parallel load (2 concurrent integration runs), zero retries. | FR-1, FR-2 |
| AC-2 | `tests/integration/restart-leave.test.ts` passes 10 consecutive runs under load. | FR-3 |
| AC-3 | `bun run verify` executes the unit suite only (no integration files in its Vitest run); the documented phase sequence runs integration exactly once; before/after timings recorded in verification evidence. | FR-4, FR-5 |
| AC-4 | From a clean state (per-worktree tag absent), `bun run test:e2e:smoke` builds the correct image itself and passes; two worktrees produce different image tags. | FR-6 |
| AC-5 | `conductor/workflow.md` contains the known-flake registry and targeted-rerun protocol, and its command list matches `package.json` scripts. | FR-7 |
| AC-6 | `bun run test:coverage` still enforces the 80% thresholds locally/CI-equivalently (gate intact, run green). | NFR-3 |

## Edge Cases

- Docker daemon unavailable or image build fails during smoke: clear actionable error, non-zero exit, no silent skip or stale-image run.
- `VITEST_MAX_WORKERS` set to a non-integer, zero, or negative value: fall back to default 4 (warning acceptable).
- CI runner without the env var: defaults apply; raising the env var changes parallelism without code edits.
- Smoke runner invoked with external `E2E_BASE_URL`: unchanged behavior (no image build).
- Concurrent smoke runs in two worktrees: distinct tags and container names, no port collisions (ephemeral published ports).

## Dependencies

- **Tracks:** none. Parallel-safe with `20261209-e2e-reliability-reconnect-boss` (RM-30) by disjoint touches: this track never modifies `tests/e2e/*.spec.ts`.
- **External:** Docker (already required by `test:e2e:smoke`).

## Open Questions & Assumptions

- **Assumption:** Vitest 5.1.2 supports per-project pool/timeout configuration (`projects` with per-project `test` options) sufficient for FR-1/FR-2; Phase 1 verifies live and falls back to a single config with include-scoped settings if projects are awkward.
- **Assumption:** The restart-leave grace race is mechanical (assertion budget vs. server grace timer under load), fixable test-side with condition waits; if Phase 1 shows a product-side race, that becomes a recorded deviation/follow-up, not a silent product change (NFR-1).

## References

- `conductor/archive/20261209-settings-presets-solo-pause/verification/phase-1.md`, `phase-2.md`, `phase-4.md`, `integrated.md` (load-flake evidence).
- `conductor/workflow.md` Verification Strategy; `vitest.config.ts`; `tests/e2e/run-smoke.ts`; `.github/workflows/ci.yml`.
