# Phase 3 Verification — Evidence Budgets and CI Speed

Track: `20261212-e2e-speed-determinism` · Phase 3 of 4 · Branch: `t3/e2e-speed-determinism`
Base SHA: `781192535269015d3ed73117198784699faccc97` · HEAD at start: `d216859`

## Estimator and headroom rule (FR-4)

Samples per test are the local observations already on disk plus this
phase's two Docker runs (per-test durations from the Playwright list
reporter):

- **P1** = phase-1 run (pre-poll-conversion; per-test values only for arenas)
- **P2** = phase-2 run (per-test values for smoke)
- **F** = fresh full-suite Docker run this phase (pre-change budgets,
  `E2E_ALL_SPECS=1 bun run test:e2e:smoke`, HEAD `d216859` image reused)
- **R** = post-change shard reruns this phase (Docker, first-pass budgets)

**p95e (estimated p95)** uses the nearest-rank estimator,
rank = ceil(0.95 × n). With n = 2–4 samples per test the nearest-rank p95
is the observed maximum, so p95e = max(samples) throughout. This is
labeled an estimate: it is not a large-sample percentile, and the headroom
factor below is sized for that small-sample underestimation.

**Budget rule:** `budgetSec = ceil(2 × p95e)`, rounded up to whole seconds.

- If `budgetSec ≤ 30`, the explicit `test.setTimeout` is **removed** and
  the proven-sufficient Playwright config default (`timeout: 30_000` in
  `playwright.config.ts`, unchanged) applies — the default is at or above
  the rule-derived budget by construction.
- Otherwise the test keeps an explicit cap of `budgetSec × 1000` ms.

Why ×2: (a) the sample max over n≤4 underestimates a true p95, and
(b) GitHub-hosted runners run these specs materially slower than this
workstation — recent green docker jobs' E2E steps took 22m20s
(run 48712245658) and 23m54s (run 48700003199) against 14.13m local serial
elapsed for the same suite (ratio ≈1.6×; the RM-33 proof jobs were
22m36s/24m47s/23m06s). A budget must clear CI-typical duration (~1.6×
local) with margin, so ×2 over the local observed max is the smallest
round factor that does both jobs. Run-to-run local variance observed this
phase reached +29% over the derivation max (stoke real), which ×2 absorbs.

Reporter precision note: durations ≥1m print rounded to 0.1m (±3s); those
rows are marked ≈. Budgets are ceilings derived from the rounded values.

## Per-test budget table (all 28 former caps)

| Spec · test | Samples (s) | p95e=max | ×2 budget | Disposition (old → new) |
|---|---|---|---|---|
| arenas · chapel | P1 156, F ≈138, R ≈168 | 168 | 336s | keep 600s → `336_000` |
| arenas · pond | P1 102, F ≈84, R ≈96 | 102 | 204s | keep 410s → `204_000` |
| arenas · campsite | P1 41.3, F 32.8, R 39.3 | 41.3 | 83s | keep 150s → `83_000` |
| art · art on | F 7.3, R 7.2 | 7.3 | 15s | remove 90s (default 30s) |
| art · art off | F 5.4, R 5.4 | 5.4 | 11s | remove 90s |
| audio · lobby volume | F 14.3, R 15.4 | 15.4 | 31s | keep 120s → `31_000` |
| audio · live telemetry | F 12.5, R 13.4 | 13.4 | 27s | remove 240s |
| boss · Warden | F ≈96, R ≈102 | 102 | 204s | keep 480s → `204_000` |
| boss · Gaunt victory | F 40.5, R 36.2 | 40.5 | 81s | keep 480s → `81_000` |
| boss · Gaunt edge cases | F 0.031, R 0.020 | 0.031 | 1s | remove 60s |
| boss · identical seeds | F 0.056, R 0.049 | 0.056 | 1s | remove 60s |
| boss · snapshot <2KB | F 0.009, R 0.004 | 0.009 | 1s | remove 60s |
| boss · 20 Hz loop | F 0.020, R 0.015 | 0.020 | 1s | remove 60s |
| boss · mid-boss join | F 0.231, R 0.185 | 0.231 | 1s | remove 120s |
| dev-console · forced night | F 29.5, R 31.9 | 31.9 | 64s | keep 180s → `64_000` |
| host · host leaves | F 16.0, R 19.1 | 19.1 | 39s | keep 240s → `39_000` |
| host · late joiner | F 20.6, R 24.6 | 24.6 | 50s | keep 360s → `50_000` |
| reconnect · socket drop | F 5.7, R 5.6 | 5.7 | 12s | remove 120s |
| restart · wipe restarts | F 39.8, R 44.0 | 44.0 | 88s | keep 360s → `88_000` |
| restart · back to lobby | F 57.6, R 59.8 | 59.8 | 120s | keep 600s → `120_000` |
| restart · camera modes | F 13.6, R 12.6 | 13.6 | 28s | remove 120s |
| revive · downed revived | F ≈60, R ≈60 | 60 | 120s | keep 240s → `120_000` |
| revive · Help ping | F 23.6, R 20.5 | 23.6 | 48s | keep 180s → `48_000` |
| smoke · two players/share | P2 44.7, F 49.5, R 56.0 | 56.0 | 112s | keep 240s → `112_000` |
| smoke · preset locks | P2 7.4, F 9.4, R 10.3 | 10.3 | 21s | remove 120s |
| smoke · solo Esc freeze | P2 6.0, F 5.6, R 6.8 | 6.8 | 14s | remove 120s |
| stoke · real stoke hold | F 40.9, R 52.6 | 52.6 | 106s | keep 240s → `106_000` |
| stoke · sub-34 charge | F 15.7, R 19.5 | 19.5 | 39s | keep 240s → `39_000` |

**Counts: 16 kept (replaced), 12 removed, 28 addressed.** The 600s/480s/410s
ceilings are gone (largest remaining cap is arenas chapel at 336s). Every
remaining `test.setTimeout` is a row above; each kept-cap site carries a
comment citing its observed worst. One disposition changed during the
phase: audio lobby was removed on first-pass samples (2×14.3=28.6s ≤30s),
then restored when the rerun observed 15.4s (2×15.4=30.8s >30s). Budgets
were finally re-derived over the full sample set (including the R runs);
the R runs executed under first-pass caps that were ≤ final caps wherever
raised, and no test approached its cap (smallest first-pass margin:
stoke real, 52.6s observed under an 82s cap = 1.56×).

Spec-total cross-check (F vs P1): arenas 255s vs 300s, boss 137s vs 144s,
restart 111s vs 120s, revive 84s vs 84s, smoke 65s vs 59s, stoke 57s vs
58s, host 37s vs 39s, dev-console 30s vs 32s, audio 27s vs 30s, art 13s vs
15s, reconnect 6s vs 11s — fresh per-spec sums track phase-1 within ~15%,
supporting n=1-per-test freshness at spec level.

## CI durations (FR-4, labeled by source)

`gh run view --json jobs` exposes step/job timings, not per-spec reporter
durations, so **per-spec CI durations are not available** without log
mining; none are fabricated here. What CI shows:

- Run 48712245658 (success): docker job E2E step 22m20s; job 23m06s.
- Run 48700003199 (success, attempt 2): docker job E2E step 23m54s; job 24m47s.
- Run 48696908941 (success): docker job 22m36s (RM-33 phase-4 record).
- The `~7-10m` figure in the old ci.yml comment is stale against these
  step timings and was replaced.
- Local serial elapsed 14.13m (below) → CI/local stretch ≈1.55–1.7×.

## Timed Docker runs (P3.T2.2, FR-5 bar: 15m)

| Run | Path | Result | Wall |
|---|---|---|---|
| Serial baseline | `E2E_ALL_SPECS=1 bun run test:e2e:smoke` (pre-change budgets) | 29/29 pass | **14.13m elapsed** (stopwatch) — under 15m locally even serially, but CI serial is 22–24m, over the bar |
| Shard 1 (arenas) | `E2E_SHARD=1 bun run test:e2e:smoke` | 3/3 pass | 5.13m (incl. all-layers-cached image build) |
| Shard 2 (boss+host+restart) | `E2E_SHARD=2` | 12/12 pass | 5.10m |
| Shard 3 (art+audio+dev-console+reconnect+revive+smoke+stoke) | `E2E_SHARD=3` | 14/14 pass | 5.34m |
| Invalid shard | `E2E_SHARD=9 bun run tests/e2e/run-smoke.ts` | exit 1 immediately, no Docker started | — |

**CI wall estimate (labeled estimate, Phase 4 proves it):** longest local
shard elapsed 5.34m × CI stretch ≈1.56 ≈ 8.3m, plus CI-only overhead
(bun install + Playwright install, ~1m) ≈ **9–10m per shard job < 15m**.
Local serial already measures under 15m, so the honest statement is:
the 15m bar was only breached on CI runners, and sharding puts the
projected CI wall at roughly 60% of the bar with the longest shard
(arenas, spec-bound at ~255s local test time) as the floor.

## Sharding / parallelism decision (FR-5)

**Decision: 3-way CI matrix sharding at job level; no worker parallelism.**
`playwright.config.ts` keeps `workers: 1` and the 30s/15s defaults
unchanged. Each matrix job runs its own container on its own runner via
`E2E_SHARD` (`tests/e2e/run-smoke.ts` — runner support was required
because the runner spawns one Playwright process per spec file, so
Playwright's `--shard` cannot be applied per file without re-partition semantics).

Partition (balanced on F-run per-spec test-time sums; union validated
against the spec glob at startup, failing loud on drift):

| Shard | Specs | Local test-time sum |
|---|---|---|
| 1 | arenas | 255s |
| 2 | boss, host, restart | 285s |
| 3 | art, audio, dev-console, reconnect, revive, smoke, stoke | 282s |

Safety rationale: shards never share a server — each job owns its
container, so no new cross-spec interference is introduced versus
today's serial path (each test already builds a fresh room through the
UI; rooms are keyed by server-assigned codes; dev verbs act on the
caller's own room/page). Within a shard, execution stays sequential
(one browser process per file, `workers: 1`) exactly as today. The
rejected alternative — `workers > 1` against one shared container —
would contend a single 20 Hz server and multiple WebGL renderers on one
runner CPU and risk tick lag; matrix isolation avoids that entirely at
the cost of two extra cached image builds (~15s each in CI step timings).
`fail-fast: false` keeps other shards' results visible on a failure;
image publish on `main` is gated to shard 1 only. Every spec runs
exactly once across shards (runner-validated partition; the three local
shard runs above executed 3+12+14 = 29 tests covering all 11 specs).

## Job timeout recompute (ci.yml)

Effective caps (explicit cap, else 30s default) after this phase:
shard 1 = 623s, shard 2 = 762s, shard 3 = 700s; suite total **2085s**
(explicit caps sum 1725s + 12 removed × 30s defaults). Old Σcaps was
6380s with a 117m job timeout. New uniform job timeout:
largest shard 762s × 1.10 + 60s overhead = 898s → **15m** (smallest whole
minutes ≥ 898s), recomputed in the ci.yml comment. Caps remain failure
ceilings, not expected durations; with CI `retries: 1` the absolute worst
case (~2× shard sum) is knowingly uncovered, as before.

## Verification

| Command | Result |
|---|---|
| `bun run verify` (×2: after first-pass budgets, after final re-derivation) | pass — typecheck 286 files, oxlint clean, fmt check 313 files, 1611 unit tests, client+server build |
| `E2E_ALL_SPECS=1 bun run test:e2e:smoke` (timed) | 29/29 pass, 14.13m elapsed (table above) |
| `E2E_SHARD=1/2/3 bun run test:e2e:smoke` (timed) | 29/29 pass under new budgets, 5.13m/5.10m/5.34m |
| `E2E_SHARD=9 bun run tests/e2e/run-smoke.ts` | exit 1 fail-fast (`E2E_SHARD must be an integer in 1..3`), no Docker work |
| grep `waitForTimeout` in `tests/e2e` | **0 matches** (NFR-3 held) |
| grep `test.setTimeout` in `tests/e2e` | before: 28 sites (600s×2, 480s×2, 410s, 360s×2, …) → after: **16 sites**, every one a table row above |
| `git diff --name-only <base>` | no `server/src`, `client/src`, or `shared/src` paths (NFR-1); this phase touches only the 11 specs, `tests/e2e/run-smoke.ts`, `.github/workflows/ci.yml` |

No assertion was removed or weakened, nothing skipped or quarantined
(NFR-2); only cap lines and their rationale comments changed in specs.
Containers started by the runs were cleaned up by the runner; the
pre-existing unrelated `emberfall-e2e-34264` container was left alone.

## Deviations / notes

- `tests/e2e/run-smoke.ts` shard support (partition table + `E2E_SHARD`
  selection + fail-fast validation): required for job-level sharding,
  as the brief allows; explained above. `playwright.config.ts` needed
  no change.
- CI per-spec durations unavailable from `gh` job metadata (step totals
  only); recorded as such rather than estimated per spec.
- Two budget values were raised after the shard reruns produced larger
  samples than the derivation set (and one removal reversed, audio
  lobby) so the stated rule holds over the full sample set; see Counts.
