## Summary

Hardens the test pipeline: Vitest workers are bounded (default 4, invalid values fall back to 4), unit/integration projects carry separate 5s/30s timeouts, `bun run verify` is now static+unit+build (integration and coverage run as separate single-run layers), the restart-leave grace flake is fixed with a condition wait, and the Chromium smoke runner builds per-worktree images (worktree + HEAD + Dockerfile + working-tree hash) so parallel worktrees never share or go stale. A known-flake registry and targeted-rerun protocol are documented in `conductor/workflow.md`.

## Track

- **ID:** `20261209-test-speed-flake-hardening`
- **Type:** `chore`
- **Spec:** [`conductor/archive/20261209-test-speed-flake-hardening/spec.md`](conductor/archive/20261209-test-speed-flake-hardening/spec.md)
- **Plan:** [`conductor/archive/20261209-test-speed-flake-hardening/plan.md`](conductor/archive/20261209-test-speed-flake-hardening/plan.md)
- **Review:** [`conductor/archive/20261209-test-speed-flake-hardening/review.md`](conductor/archive/20261209-test-speed-flake-hardening/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Baseline and Vitest Hardening | Bound workers, project timeouts, restart-leave condition wait | verified | `e5b08ef` | Baseline verify 113.9s/116 workers/13 failures; post-change 1660 tests green |
| 2: Script Restructure and Workflow Docs | `test:unit`, slim `verify`, single-run layering, flake registry | verified | `31140e2` | `ci.yml` audited, no renamed references (untouched) |
| 3: Smoke Runner Parallel Isolation | Per-worktree image tag, build-if-stale, clear Docker errors | verified | `d2acf2f` | `playwright.config.ts` audited, no collision (untouched) |
| 4: Integrated Verification Under Load | Gauntlet, restart-leave 10× loop, timings/coverage, clean-tag smoke | verified | `53e9a52` | FLAKE-2 did not recur in 9 runs; conditional fix not triggered |
| R1: Review Fixes (round 1) | F1–F5 from review round 1 | verified | `dca9b45` | Working-tree hash in tag, catch-all Vitest project, live Docker-failure runs |
| Review round 2 fast path | N1/N2 Low findings | verified | `d107f03` | `-z` untracked listing; success-path build stderr |

## Requirements

- [x] `FR-1` — Bounded Vitest workers via `VITEST_MAX_WORKERS` (default 4, invalid → 4)
- [x] `FR-2` — Separate timeouts: unit 5s, integration 30s (test + hook)
- [x] `FR-3` — Restart-leave grace race fixed with a condition wait (assertions unchanged)
- [x] `FR-4` — `test:unit` script; `verify` = static + unit + build
- [x] `FR-5` — Single-run integration/coverage layering documented in `conductor/workflow.md`
- [x] `FR-6` — Smoke runner per-worktree tag incl. working-tree hash, build-if-stale, clear Docker-unavailable failures
- [x] `FR-7` — Known-flake registry + targeted-rerun protocol in `conductor/workflow.md`
- [x] `NFR-1` — No product changes; no weakened assertions (test-infra files only)
- [x] `NFR-2` — Parallel-safe: bounded shared pool, ephemeral ports, per-worktree images
- [x] `NFR-3` — CI 80% coverage gate intact (88.18/80.19/91.45/88.11)
- [x] `AC-1` — Load gauntlet: 3× verify + concurrent integration pairs, zero retries
- [x] `AC-2` — Restart-leave 10/10 loop under concurrent load
- [x] `AC-3` — Verify wall 113.9s → ~13–29s; Vitest 98.82s → 11–25s
- [x] `AC-4` — Clean-tag smoke builds fresh and passes (22/22, 8 specs); distinct tags per worktree
- [x] `AC-5` — Workflow docs updated (commands, layering, flake registry, protocol)
- [x] `AC-6` — Coverage above the intact 80% gate

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| unit | `bun run test:unit` (in `bun run verify`) | pass | `conductor/archive/20261209-test-speed-flake-hardening/verification/integrated.md` — 1507 tests |
| integration | `bun run test:integration` | pass | integrated.md — 3× gauntlet + restart-leave 10×, zero retries |
| coverage | `bun run test:coverage` | pass | 88.18/80.19/91.45/88.11 vs 80 gate |
| static | `bun check -b && bun lint && bun fmt --check` | pass | phase evidence files |
| build | `bun run build` | pass | phase evidence files |
| smoke | `bun run test:e2e:smoke` | pass | fresh-tag builds, 22/22 tests |

## Review

- **Verdict:** `PASS WITH FINDINGS`
- **Rounds:** 2
- **Fixed:** 7 findings (F1–F5 via Phase R1; N1–N2 via trivial fast path)
- **Accepted/deferred:** 0 (see `review.md`)

## Deviations and risks

- Phase 4 carried a conditional smallest-fix clause for the dawn-cards frame-wait flake (FLAKE-2). It never recurred across nine full integration runs, so the clause was not exercised; the registry protocol in `conductor/workflow.md` governs any future recurrence.
- `tests/integration/helpers.ts` and `.github/workflows/ci.yml` were audited and intentionally left unchanged (no collision found; no renamed script references).
- One transient `dev-console.spec.ts` failure during primary Phase 3 verification passed on immediate rerun; the runner change cannot affect in-container app code. Phase 4 and R1 smokes were green.

## Follow-ups

- none filed; FLAKE-2 remains registry-documented with the targeted-rerun protocol

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

Test-infrastructure only (Vitest config, package scripts, one integration test's wait strategy, smoke runner, Conductor docs). No product code, migrations, or data changes; reverting restores the previous test configuration exactly.
