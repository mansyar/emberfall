# Phase 4 verification — proof run 1 FAILED (attempts 1+2), track BLOCKED per protocol

Status: **BLOCKED.** Proof requires 3 consecutive green docker CI jobs (FR-5/AC-3,
AC-4). Run 1 failed on attempt 1 and on the single permitted failed-job restart
(attempt 2). Per the phase-4 protocol (failed job restarts count once; second
failure stops as blocked), no further rework was attempted in this session.
Phases 1–3 and the local gates (P4.T2) are complete and green; only the CI
proof is outstanding. This file is the evidence for the tower's decision.

## Proof run 1 — PR #29 @ 7fa60dd

Run: https://github.com/mansyar/emberfall/actions/runs/48966696158

| Job | Attempt 1 | Attempt 2 (single restart) |
|---|---|---|
| static | success 13s | — |
| unit | success 58s | — |
| docker (1) arenas | success 11:05:50→11:13:04Z (7.2m) | — |
| docker (2) boss+host+restart | **cancelled at 15m job timeout** | **cancelled at 15m job timeout** (11:27:04→11:42:19Z) |
| docker (3) rest | **cancelled at 15m job timeout** | success 11:27:04→11:34:48Z (7.7m) |
| deploy | skipped (docker not green) | skipped |

Run conclusion: cancelled. This is proof run 1 of 3 — **failed**. Stop here.

## What failed, and why (CI logs, both attempts)

Attempt 1, shard 2 (boss): Warden test exceeded its 204000ms cap on both
in-run attempts (retries: 1); Gaunt phase-two test exceeded its 81000ms cap on
both attempts. Host passed (1.4m); restart was mid-run at cancellation.
Attempt 1, shard 3: audio 2 tests timed out at 31000/30000ms; dev-console 1
timed out at 64000ms (+ a `toBeFocused()` assertion failure); revive 1 failed
`toBeHidden()` after retry; smoke 1 exceeded its 112000ms cap on both
attempts; reconnect passed (9.8s); stoke was mid-run at cancellation.

Attempt 2, shard 2: boss 5 passed (9.7m elapsed incl. retries), host 2 passed
(1.2m), restart (3 tests) started 11:38:38Z and was cancelled mid-spec at
11:42:19Z by the 15m job timeout. Attempt 2, shard 3: all green in 7.7m.

## Root cause (evidence-based, not a product bug)

1. **Caps derived from local durations are falsified by CI.** Phase 3 set
   budget = ceil(2 × local p95e), assuming CI/local stretch ≈1.6×. Observed
   CI stretch is 2–4× (software-GL runners; `GPU stall due to ReadPixels`
   warnings in logs): Warden needs >204s in CI vs ~102s local cap basis;
   Gaunt >81s vs ~40s; smoke big test >112s once vs 56–69s local. Tests are
   mid-progress at their caps (not stuck), pass locally on repeated runs,
   and the same suite was green serially in CI at 22–24m under the pre-track
   caps (runs 48712245658 / 48700003199). No product-defect evidence: the
   two assertion-form failures (dev-console `toBeFocused`, revive
   `toBeHidden`) are expect-timeout-shaped under the same slow-render
   conditions, and shard 3 (containing both specs) passed clean on attempt 2.
2. **Shard 2 is misbalanced for CI even when tests pass.** Healthy CI walls:
   boss ≈9.7m + host ≈1.2m + restart ≈4–6m ≈ 15–17m > the 15m job timeout.
   Shard 3 finished in 7.7m with ~7m slack. The 15m `timeout-minutes` is
   enforced by GitHub, so a passing shard 2 is currently impossible whenever
   retries burn time.

This is a harness/CI sizing error in Phase 3's derivation inputs (local-only
measurements; CI per-spec durations were unavailable then), not a Phase 1/2
regression: smoke local run is 60–77s, all 12 poll conversions are in place
(grep `waitForTimeout` = 0), and every spec has passed in CI in at least one
attempt at this head.

## Proposed one-shot rework (for tower's decision — not executed)

1. Re-derive caps from CI evidence: use the observed CI lower bounds above
   (Warden >204s, Gaunt >81s, smoke >112s) with ×1.5 headroom, or ×3 local
   p95e where no CI bound exists; restore explicit caps where the 30s default
   timed out in CI (audio lobby/UI tests).
2. Rebalance shards: move restart (or host) from shard 2 to shard 3 so each
   shard's healthy CI wall is ≤ ~12m (shard 2 ≈10–11m, shard 3 ≈12–13m);
   recompute Σcaps and keep `timeout-minutes: 15` (FR-5 bar unchanged).
3. Then restart the proof from run 1: 3 consecutive green workflow runs,
   all shard jobs green, each docker job <15m, recorded here.

Alternative if the bar itself is judged wrong for CI hardware: tower may
revisit the 15m target — but note shard 1 (7.2m) and shard 3 (7.7m) already
meet it; only shard 2's balance and the boss/smoke caps are out of line.

## P4.T2 local gates (all PASS at 7fa60dd)

- `bun run verify` — PASS (typecheck 286 files, oxlint, fmt 313 files, 1611
  unit tests, build).
- `bun run test:integration` — PASS (25 files, 187 tests).
- `bun run test:coverage` — PASS (129 files, 1798 tests; lines 88.37%,
  branches 80.13% — above the 80% gate).
- No product-code diff vs base `7811925…` (only `tests/e2e/`,
  `.github/workflows/ci.yml`, conductor track files).
- Greps: `waitForTimeout` in tests/e2e = 0; no `.skip`/fixme/quarantine
  markers added; no assertions weakened (review round 1 verdict
  pass_with_notes, findings F1–F8/F11 fixed in 7fa60dd).

## Protocol accounting

- Proof run 1 attempt 1: FAILED (docker 2+3 cancelled at job timeout after
  cap timeouts). Run 1 attempt 2 (the one permitted failed-job restart,
  via ci_rerun): FAILED (docker 2 cancelled at job timeout; docker 3 green).
- Second failure → stop as **blocked**. No cap rework, no further reruns,
  no budget inflation performed in this session. Awaiting tower decision:
  authorize the proposed rework above, order a protocol rerun anyway, or
  accept blocked/close.
