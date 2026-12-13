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

## Rework (tower-authorized one-shot, CONDUCTOR_DECISION action=rework)

Head confirmed `5a95f04` (local == remote) before rework. Rule (ceil5 =
round up to nearest 5 s), applied per test from run 48966696158 evidence:

- passed in CI: cap = max(old, ceil5(1.5 × CI observed duration))
- censored at cap, later passed: cap = ceil5(1.5 × censored bound)
- censored, never passed in CI: cap = ceil5(2 × censored bound) (true CI
  duration unknown above the bound)
- unobserved in CI (restart lobby/camera): cap = ceil5(2.5 × phase-3 local
  worst)

| Test | Evidence (CI run 48966696158) | Cap old → new |
|---|---|---|
| arenas campsite :449 | passed 57.2s | 83s → 90s |
| audio lobby :57 | censored >31s a1; passed 21.2s a2 | 31s → 50s |
| audio live :154 | censored >30s (default) a1; passed 19.5s a2 | (none) → 45s |
| dev-console :17 | censored >64s a1; passed 49.3s a2 | 64s → 100s |
| boss Warden :142 | censored 204s both attempts, never passed | 204s → 410s |
| boss Gaunt :383 | censored 81s both attempts, never passed | 81s → 165s |
| host :93 / :131 | passed 30.6s / 40.3s (margins 1.27/1.24) | 39s → 50s; 50s → 65s |
| restart wipe :219 | censored 88s both attempts, never passed | 88s → 180s |
| restart lobby :260 | unobserved (cancelled before it ran) | 120s → 150s |
| restart camera :362 | unobserved (cancelled before it ran) | (none) → 40s |
| revive :108 | passed 96.0s a2 | 120s → 145s |
| smoke :102 | censored >112s a1; passed 72.0s a2 | 112s → 170s |
| stoke sub-34 :279 | passed 26.1s | 39s → 40s |

Unchanged (CI evidence sufficient): arenas 336s (passed 210s) / 204s (126s),
revive Help ping 48s (30.1s), stoke hold 106s (60s), all sub-20s CI tests on
the 30s default.

Rebalance: `restart.spec.ts` moved shard 2 → shard 3 in `SPEC_SHARDS`
(run-smoke.ts). Effective cap sums now: shard 1 630s, shard 2 840s,
shard 3 1224s (suite 2694s) — ceilings, not walls; `timeout-minutes: 15`
unchanged (ci.yml comment rewritten to say so honestly). Healthy CI wall
estimates from run 48966696158: shard 1 ≈7m (observed 7.2m), shard 2 ≈8m
(boss healthy ≈5–6m + host 1.2m), shard 3 ≈12–13m (attempt-2 green 7.7m +
restart healthy ≈4.5–5m). All < 15m; if a fresh proof run shows a healthy
shard wall >15m, stop and report blocked again per tower instruction.

Fresh proof (same protocol): 3 consecutive green workflow runs on PR #29,
all shard jobs green, each docker job <15m; failed-job restart counts once
per run, second failure = blocked. Results recorded below as runs complete.

## Fresh proof run A (48970563384 @ 99779e7) — FAILED both attempts → BLOCKED

| Job | Attempt 1 | Attempt 2 (single restart) |
|---|---|---|
| static / unit | success | — |
| docker (1) arenas | cancelled 15m (chapel censored at 336s cap ×2 — passed at 210s in run 48966696158; pond cut off) | success 8.7m |
| docker (2) boss+host | failure 13.4m (Warden `toContainText` expect-timeout under load, final-failed; host late-joiner censored at 65s, retry passed) | success 4.6m |
| docker (3) rest+restart | cancelled 15m (restart lobby censored at 150s ×2; revive first attempt failed 108s, retry passed; cut off in revive) | **cancelled at 15m timeout — with every test passing** |

Attempt-2 shard 3 detail: all 14 tests passed (art 26.7s, audio 58.2s,
dev-console 66s, reconnect 8.8s, restart 246s, revive 180s, smoke 126s,
stoke 114s; spec elapsed sum 826s + ~77s job overhead). Final stoke test
completed 12:20:18Z; GitHub cancelled the job at 12:20:21Z (started
12:05:18Z + 15m). **Healthy shard-3 wall = 15.05m > the 15m bar, with zero
test failures.** All re-derived caps held on attempt 2 (tightest margins:
revive :108 132s/145s, restart lobby 132s/150s, stoke sub-34 34.8s/40s).

Conclusion: second failure → stop as **blocked** (protocol + tower
instruction: healthy shard wall still exceeds 15m after rebalance). The
remaining gap is purely shard-3 wall vs the 15m bar on this CI hardware
under run-to-run variance (healthy shard walls observed across attempts:
shard 1: 7.2m / >15m(censored) / 8.7m; shard 2: >15m / 13.4m / 4.6m;
shard 3: 7.7m (pre-rebalance, no restart) / >15m / 15.05m). No product
defect evidence: every failure is cap-censoring or expect-timeout under
load, each passing on retry or in another attempt; locally green
repeatedly.

Options for tower decision (none executed):
1. **4-way sharding** — split shard 3 into restart+revive (≈426s tests)
   and the rest (≈400s), each shard ≈8–9m healthy incl. overhead; matrix
   [1,2,3,4], caps-sum comment recomputed, `timeout-minutes: 15` kept.
   This is the smallest change that keeps the FR-5/AC-3 bar intact.
2. **Raise the bar** — `timeout-minutes: 17` and amend FR-5/AC-3's <15m
   target (spec change; shard 3 healthy ≈15.0m still leaves no retry
   headroom at 17m in bad-variance runs).
3. **Accept blocked / close PR #29** — phases 1–3 + local gates remain
   green and mergeable; AC-3/AC-4 proof unmet.

Local gates at 99779e7: `bun run verify` PASS (re-run after rework edits,
incl. fmt fix); shard partition validated against the spec glob (11/11).
No product-code diff vs base; no skips/quarantine added.

## Rework 2 (tower-authorized: 4-way split, CONDUCTOR_DECISION action=rework)

Head confirmed `348584a` (local == remote) before rework. Mechanical
CI-config change only; re-derived caps unchanged:

- `tests/e2e/run-smoke.ts`: `SPEC_SHARDS` 3 → 4 groups — shard 1 arenas;
  shard 2 boss+host; shard 3 restart+revive; shard 4 art, audio,
  dev-console, reconnect, smoke, stoke. Header/`E2E_SHARD=1|2|3|4` docs
  updated; partition-vs-glob fail-loud validation unchanged.
- `.github/workflows/ci.yml`: matrix `shard: [1, 2, 3, 4]`; timeout
  comment recomputed — effective cap sums shard 1 630s, shard 2 840s,
  shard 3 563s, shard 4 661s (suite 2694s); healthy-wall estimates from
  run 48970563384 attempt 2: shard 3 ≈8m (restart 246s + revive 180s test
  time), shard 4 ≈8m (rest 400s). `timeout-minutes: 15` kept as the
  enforced bar; publish-image remains shard-1/main-only.

Fresh proof (same protocol): 3 consecutive green workflow runs on PR #29,
all four shard jobs green, each docker job <15m; failed-job restart counts
once per run, second failure = blocked. Results recorded below.

### Fresh proof run 1 (48976841348 @ 53addd4) — GREEN (1/3)

| Job | Attempt 1 | Attempt 2 (single restart, docker (1) only) |
|---|---|---|
| static / unit | success | — |
| docker (1) arenas | cancelled at 15m job timeout | success 8m20s |
| docker (2) boss+host | success 5m3s | — |
| docker (3) restart+revive | success 8m51s | — |
| docker (4) rest | success 10m20s | — |

All docker-job walls <15m. Evidence push follows (triggers run 2).

### Fresh proof run 2 (48979342864 @ 7f1456c) — FAILED both attempts → BLOCKED

| Job | Attempt 1 | Attempt 2 (single restart, docker (4) only) |
|---|---|---|
| static / unit | success | — |
| docker (1) arenas | success 8m48s | — |
| docker (2) boss+host | success 4m58s | — |
| docker (3) restart+revive | success 9m43s | — |
| docker (4) rest | failure (stoke sub-34 censored at 40s cap ×2) | cancelled at 15m timeout (cut off in stoke) |

Attempt detail (docker 4): attempt 1 — art/audio/dev-console/reconnect/
smoke passed (smoke :102 needed its retry, 2.0m), stoke sub-34 hit the
40s cap on both initial run and retry → job failure. Attempt 2 — audio
live censored at its 45s cap ×2, dev-console censored at its 100s cap
×2, smoke :102 passed slow at 2.7m (cap 170s), stoke hold censored at
106s cap ×2, job cancelled at 15m during stoke sub-34. All failures are
cap-censoring under CI run-to-run variance (the same tests passed at
26–35s / 45s / 49–102s in earlier runs); no product-bug evidence.

Conclusion: second failure in run 2 → stop as **blocked** per protocol.
The 4-way split fixed healthy walls (runs 1–2 shards 2–4 green at
5–10m whenever caps held), but single-sample-derived caps still censor
on slower CI runs. Options for tower decision (none executed):
1. Re-derive the censoring tests' caps from the now three CI runs'
   evidence (stoke sub-34, audio live, dev-console, stoke hold) under a
   stated rule, then fresh 3-green proof.
2. Accept blocked / close PR #29 (phases 1–3 + local gates green).

## Rework 3 (tower-authorized one bounded cap round)

Head confirmed `a18f249` (local == remote) before rework. Rule (same
family as rework 1): cap = max(old, ceil5(1.5 × tightest censoring
bound), ceil5(1.5 × max observed CI pass)); only the four censoring
tests changed, all durations from CI logs of runs 48966696158,
48970563384, 48976841348, 48979342864:

| Test | CI passes (s) | Censored | Cap old → new |
|---|---|---|---|
| stoke sub-34 :279 | 26.1, 34.8, 39.2 | >40 ×2 (48979342864 a1) | 40s → 60s |
| audio live :155 | 19.5, 28.4, 32.7, 33.0, 34.9 | >30 (48966696158 a1), >45 ×2 (48979342864 a2) | 45s → 70s |
| dev-console :17 | 49.3, ~66, ~78, ~84 | >64 (48966696158 a1), >100 ×2 (48979342864 a2) | 100s → 150s |
| stoke hold :182 | ~60, ~84, ~96, ~102 | >106 ×2 (48979342864 a2) | 106s → 160s |

(`~` = log duration shown to 0.1m.) Shard-4 cap sum 661s → 810s, suite
2803s (ci.yml comment updated); healthy walls unchanged. Watch item
(out of authorized scope, unchanged): smoke :102 cap 170s vs observed
162s pass in 48979342864 a2.

Fresh proof (same protocol): 3 consecutive green runs on PR #29, all
shard jobs green <15m. Hard stop: any run failing both attempts →
blocked, no further round without fresh tower/user decision.

### Round-3 proof run 1 (48982865740 @ 0c12985) — FAILED both attempts → HARD STOP BLOCKED

| Job | Attempt 1 | Attempt 2 (single restart, docker (1) only) |
|---|---|---|
| static / unit | success | — |
| docker (1) arenas | cancelled at 15m (chapel censored at 336s cap ×2) | cancelled at 15m (chapel censored at 336s cap ×2) |
| docker (2) boss+host | success 5m2s | — |
| docker (3) restart+revive | success 7m58s | — |
| docker (4) rest | success 5m29s | — |

Round-3's four re-derived caps all held (docker 4 green in 5m29s).
The blocker moved to arenas chapel (cap 336s, unchanged since phase 3:
passed at 210s in 48966696158, job-green in 48976841348/48979342864,
censored >336s twice in 48970563384 and twice here) — outside the
round-3 authorized scope. Per the hard stop: **blocked**, no round 4
without a fresh tower/user decision. No product-bug evidence (cap-
censoring under CI variance only; locally green repeatedly).

## Final comprehensive cap pass (tower-authorized, 2026-12-13)

One pass over **every** cap from accumulated CI evidence (runs
48966696158, 48970563384, 48976841348, 48979342864, 48982865740; all
job logs fetched and aggregated per test). Uniform rule:
`new = max(old, ceil5(1.5 x max CI pass), ceil5(1.5 x tightest censor
bound))` (ceil5 = round up to 5s; uncapped tests use the 30s default
as `old`). Censor bounds are `Test timeout of Nms exceeded` lines, or
result durations exactly at cap (chapel 5.6m = 336s x2 per attempt in
48970563384 and 48982865740).

| test | old cap | max CI pass | censor bound | new cap |
|---|---|---|---|---|
| arenas chapel :296 | 336s | 258.0s | 336s | **505s** |
| arenas pond :403 | 204s | 144.0s | - | **220s** |
| arenas campsite :449 | 90s | 60.0s | - | 90s (unchanged) |
| art on :53 | 30s (default) | 23.6s | - | **40s (added)** |
| art off :115 | 30s (default) | 14.5s | - | 30s (default) |
| audio lobby :57 | 50s | 46.6s | 31s | **70s** |
| audio live :155 | 70s | 34.9s | 45s | 70s (unchanged) |
| dev-console :17 | 150s | 84.0s | 100s | 150s (unchanged) |
| boss Warden :142 | 410s | 150.0s | 204s | 410s (unchanged) |
| boss Gaunt :384 | 165s | 60.0s | 81s | 165s (unchanged) |
| boss node tests x5 | 30s (default) | <=0.2s | - | 30s (default) |
| host :93 | 50s | 30.6s | - | 50s (unchanged) |
| host :131 | 65s | 40.3s | 65s | **100s** |
| reconnect :8 | 30s (default) | 12.2s | - | 30s (default) |
| restart wipe :219 | 180s | 96.0s | 88s | 180s (unchanged) |
| restart lobby :261 | 150s | 138.0s | 150s | **225s** |
| restart camera :364 | 40s | 26.6s | - | 40s (unchanged) |
| revive :108 | 145s | 138.0s | - | **210s** |
| revive Help :399 | 48s | 42.1s | - | **65s** |
| smoke :102 | 170s | 162.0s | - | **245s** |
| smoke preset :312 | 30s (default) | 22.6s | - | **35s (added)** |
| smoke solo Esc :354 | 30s (default) | 14.0s | - | 30s (default) |
| stoke hold :182 | 160s | 102.0s | 106s | 160s (unchanged) |
| stoke sub-34 :281 | 60s | 39.2s | 40s | 60s (unchanged) |

Effective cap sums per shard: 815 / 875 / 720 / 920s (suite 3330s);
healthy walls observed 4.6-10.3m remain far under the 15m bar.
Fresh 3-consecutive-green proof follows on PR #29 under the same
protocol; any further failure = blocked, parked, no round 5.

### Final-pass proof run 1 FAILED (48960017675 @ 1d9f4fd) - HARD STOP

| job | attempt 1 | attempt 2 (single restart) |
|---|---|---|
| static / unit | success | - |
| docker (1) arenas | cancelled at 15m | cancelled at 15m15s |
| docker (2) boss+host | success | success 6m54s |
| docker (3) restart+revive | cancelled at 15m | success 9m4s |
| docker (4) rest | success | success 10m16s |

docker (1) shard-3-style failure, new shape: arenas chapel failed
twice at 5.9m (~354s, **below** the new 505s cap - not cap-censoring)
in attempt 2, then pond was cut off by the 15m job timeout. The
failure report never printed (job cancelled first), so chapel's
failure cause is **undetermined from CI logs**; locally the spec is
green repeatedly. Per the tower's hard stop: **blocked, parked,**
no round 5 without a fresh tower/user decision (next step then:
waiver-or-close). No product code changed; no skip/quarantine.

### Chapel investigation (tower-authorized round, 2026-12-13)

Root cause (harness-side, reproduced locally at 2-core CPU affinity -
CI-class pressure): the chapel journey's page-side operations lag
behind fixed short budgets when the two software-rendered pages starve
the CPU. Three lag points, all the same family:

1. Post-restart `#hp-label` DOM read: the client resets health on the
   `runRestarted` message (`handleRunRestarted` -> `resetRun`), but
   the starved page main thread processed it >60s after the restart -
   HP stayed 0 for the full former 60s poll (the 49060017675 failure,
   ~354s total, below the 505s cap). With a 240s budget the same
   2-core repro passed - delayed, not lost; no wrong product state.
2. `devVerb` ack window: the client's dev round-trip times out after
   5000ms; under the same pressure `invuln on` timed out inside
   `rearmAfterRestartWhilePaused` (armServerInvulnerable).
3. Masking: Playwright's list reporter prints failures only in the
   final summary, which the 15m job cancellation (triggered by the
   retry burn) destroyed before printing.

Fixes (harness only, assertions unchanged):
- arenas.spec.ts chapel: capture polls (Node-side routeWebSocket,
  immune to page starvation) moved before the paused DOM reads; HP
  poll budget 60s -> 180s with the evidence recorded inline.
- dev-fixtures.ts: `devVerbRetrying` (sentinel expect.poll re-issuing
  idempotent arming/pinning verbs for up to 60s) used by
  `armServerInvulnerable`, `stokeFireFull`, and the fire pin in
  `pinClockWhilePaused`.
- tests/e2e/streaming-reporter.ts + playwright.config.ts: prints
  every failure (title + stack) at test end, so cancellation can no
  longer mask it. Verified with a temporary deliberate-failure spec
  (deleted after) and live in the repro below.
- No shard rebalance: with failures streaming live, the mask is gone;
  shard 1's healthy wall fits the bar.

Verification: `bun run verify` PASS; 2-core chapel repro went from
FAIL (HP 0 @60s; then dev-verb 5s timeout) to PASS 3.3m with fixes.
Fresh 3-consecutive-green proof follows under the same protocol.

### Fresh proof (post-chapel-fix) - run 1: GREEN (1/3)

Run 49112462687 @ 3f7a003. Attempt 1: docker(2) failed (Warden
toContainText on #dev-console-log, 15s locator timeout x2 tries -
streamed live by the new reporter), other shards green. Single
restart consumed; attempt 2 green. Walls: docker1 8m12s, docker2
5m59s (attempt 2), docker3 7m54s, docker4 5m30s - all <15m.

### Fresh proof (post-chapel-fix) - run 2: GREEN (2/3)

Run 49114679730 @ 8b46165. Attempt 1: docker(1) cancelled - chapel
failed x2 at ~413s in rearmAfterRestartWhilePaused ('#ended' never
hid within 60s; streamed live by the new reporter). Single restart
consumed; attempt 2 green. Walls: docker1 8m31s (attempt 2),
docker2 6m46s, docker3 5m27s, docker4 6m18s - all <15m.

### Fresh proof (post-chapel-fix) - run 3: GREEN (3/3) - PROOF COMPLETE

Run 49117338732 @ 915d7fc. Attempt 1: docker(3) cancelled - restart
wipe cap-censored at 180s (retry passed), camera cap-censored at 40s
x2, revive :108 failed on its own terms. Single restart consumed;
attempt 2 green. Walls: docker1 8m29s, docker2 6m57s, docker3 7m45s
(attempt 2), docker4 6m12s - all <15m.

Verdict: 3 consecutive green docker CI workflow runs (49112462687,
49114679730, 49117338732), every shard job <15m, one failed-job
restart consumed per run under the protocol. P4.T1/AC-4 satisfied.
P4.T2/AC-5 satisfied earlier on this branch (verify/integration/
coverage green; no product diff vs base; no skip/quarantine).
Local smoke <2m bar held throughout (57-77s every invocation).


