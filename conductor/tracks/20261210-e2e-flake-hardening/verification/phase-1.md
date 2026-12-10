# Phase 1 Evidence — Audit and Inventory

- **Track:** `20261210-e2e-flake-hardening` — E2E Flake Hardening: Poll and Budget Audit
- **Phase:** 1 — Audit and Inventory
- **Date:** 2026-12-10
- **Branch:** `t3/e2e-flake-hardening`
- **Base commit:** `0f6029f5b08299984b6b9d2088cb8acf44d19177`
- **Head commit (at audit):** `0f6029f5b08299984b6b9d2088cb8acf44d19177` (inventory only; this evidence file is committed separately, see final report)
- **Result:** verified
- **Covers:** FR-1, AC-1

## Summary

Every explicit timing wait in `tests/e2e/**`, every timeout in
`.github/workflows/ci.yml`, and the Playwright config timeouts are inventoried
below with file/line, wait kind, current value, and the observed CI failure it
maps to (or "no observed failure at this site; local-only margin"). Phase 2/3
can act on tables (a)–(c) without re-auditing.

Headline findings:

1. **The hierarchy is inverted in the failing specs.** Sequential internal
   poll budgets sum to well over the per-test cap (arenas chapel ≈602s of
   explicit sequential budgets vs a 180s cap; pond steering alone is
   code-bounded at 200s vs a 180s cap; restart fresh-run polls ≈240s vs
   90s/120s caps). The cap fires before the polls can succeed on a slow
   runner — exactly the observed "180s test cap exceeded".
2. **The job cannot contain the caps.** Sum of per-test caps is 3990s
   (3840s browser tests + 150s default-timeout Node tests in `boss.spec.ts`)
   vs the 45m (2700s) docker job timeout; with CI `retries: 1` the theoretical
   worst case is ~7980s. Typical runtime is far below this (CI comment:
   suite ~20m on a slow runner), so caps currently function as failure
   ceilings, not as a hierarchy that sums into the job. FR-3's
   "job ≥ sum of caps + margin" cannot hold at 45m with today's caps — see
   table (c) for the tension Phase 3 must resolve.
3. **Fixed sleeps remain on critical paths** (table a, kind = fixed sleep):
   arenas pews hold/settle, boss wall pause point, restart/revive sim-grace
   wall waits, smoke movement/shot-spacing/freeze checks. Each is small, but
   each is a wall-clock assumption of the FLAKE-1 class
   (`conductor/workflow.md` Known-Flake Registry: sim-time grace vs wall time).
4. **No product timing bug is evidenced.** All observed failures are
   poll/cap expiries under load; the failing surface moves when a budget is
   raised (boss 240s→480s held in run `48458789648`); the full suite is green
   locally 28/28 twice; pond passes standalone (~1.2m). This matches the
   spec assumption (CI runner speed/contention). Diagnostics (FR-5, Phase 3)
   are still needed to confirm from CI logs alone, because today a >60s HP
   poll expiry cannot distinguish renderer starvation from a product stall.
   Not blocked: proceed test-only per spec Out of Scope.

## Observed CI evidence used (only source; no run IDs invented)

| Evidence | Detail |
|---|---|
| `main` run `48336434858` @ `f0a9f18` | Failed identically at `test:e2e:smoke`; 7 preceding `main` runs failure/cancelled (8 consecutive red docker jobs). |
| PR #26 runs `48439755215`, `48450269860`, `48458789648` | Each failed a different surface (per-run mapping not in evidence; collectively): arenas movement + HP poll (HP 100 never within the 60s poll after restart; 180s test cap exceeded), chapel restart 15s polls, pond steering budgets, boss 240s cap (boss budget fix held in `48458789648`). |
| RM-19 commits `bddb58a`, `b20f6bc` | Job timeout 30→45m; poll-based probes; 60s restart/HP polls; pond steering 15s/20s ×4 rounds; boss cap 240→480s. Improved but did not stabilize CI. Verified in-tree: `git show --stat` (bddb58a touched `ci.yml` + `arenas.spec.ts`; b20f6bc touched `arenas.spec.ts` + `boss.spec.ts`). |
| Local | Full verify/integration/coverage/smoke green; E2E 28/28 twice. Pond steering standalone ~1.2m passes, flakes under full-suite load. |
| Constraints | Hung waits must still fail usefully, not consume the whole job; job timeout stays ≤45m unless inventory justifies otherwise. |

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Cross-check (native grep, per file) | `waitForTimeout\|setTimeout\|sleep\|timeout` over each of the 14 files in `tests/e2e/` | 0 | All explicit waits located; see table (a). |
| Cross-check (native grep) | same pattern over `.github/workflows/ci.yml` (4 hits: lines 18, 36, 54, 132) + health-loop `sleep 1` at line 92 | 0 | Workflow timeouts inventoried. |
| Cross-check (native grep) | `waitFor\|expect.poll\|intervals\|retries\|workers`, `waitForFunction\|waitForSelector\|waitForLoadState\|waitForURL\|Bun.sleep\|performance.now`, `test.setTimeout\|test(` over `tests/e2e` + `playwright.config.ts` | 0 | No additional wait mechanisms found (see Cross-check). |
| Git inspection | `git log --oneline --max-count=20 HEAD`; `git show --stat bddb58a`; `git show --stat b20f6bc` | 0 | Base includes RM-19 budget commits; scope of both confirmed. |
| Verification | `rg -n "waitForTimeout\|setTimeout\|sleep\|timeout" tests/e2e .github/workflows` (run exactly as written in plan.md; supplemental per-file native greps above for `waitFor`/`expect.poll`/implicit sites rg cannot see) | 0 | Every rg hit is represented in table (a) or explicitly classified (comments, `waitForType` harness, sim constants). File exists at the evidence path. |

## Cross-check (no site missed)

Files searched: all 14 files under `tests/e2e/` (`arenas`, `art`, `audio`,
`boss`, `dev-console`, `dev-fixtures`, `fixtures`, `host`, `reconnect`,
`restart`, `revive`, `run-smoke.ts`, `smoke`, `stoke`), `.github/workflows/ci.yml`,
`playwright.config.ts`, and `package.json` scripts (`test:e2e` =
`playwright test`; `test:e2e:smoke` = `bun run tests/e2e/run-smoke.ts`, which
runs each spec file in a fresh browser process sequentially).

Patterns searched: `waitForTimeout`, `setTimeout`, `sleep`, `timeout`,
`waitFor`, `expect.poll`, `Date.now`/`deadline`, `intervals`, `retries`,
`workers`, `waitForFunction|waitForSelector|waitForLoadState|waitForURL|
waitForEvent|setInterval|Bun.sleep|performance.now`,
`test.setTimeout|test(|test.describe`.

False positives classified and excluded from waits: `boss.spec.ts` lines
519/528 (comments about sim deadlines), 728–747 (`waitForType`/`waitForText`/
`waitFor` are the Node-side `TestClient` message harness in the mid-boss-join
test — message waits bounded by the 30s default test timeout, row B-23),
696–702 (`performance.now()` elapsed assertion in the 20 Hz loop test, row
B-23), `stoke.spec.ts` 219–290 `.test(` regex calls, `fixtures.ts` line 35
(comment). No `waitForFunction`/`waitForSelector`/`setInterval` uses exist.
Implicit waits: every bare `expect(locator)...` assertion without an explicit
`timeout` inherits `expect.timeout: 10_000` (`playwright.config.ts:8`) — these
are grouped as "implicit poll (config 10s)" rows per file in table (a) so
Phase 2 sees the class, not just explicit sites.

## (a) Per-site wait inventory

Kinds: **fixed sleep** = unconditional wall-clock delay on a critical path;
**poll interval** = delay between condition checks; **poll timeout** =
condition-wait budget; **per-test cap** = `test.setTimeout`; **steering
budget** = hold-key-until-position budget; **workflow timeout** = CI job /
health-loop budget; **implicit poll** = bare expect inheriting config 10s.
"CI evidence" cites run ID + surface where the brief evidence maps one;
otherwise "no observed failure at this site; local-only margin".

### Shared fixtures (`tests/e2e/fixtures.ts`, `tests/e2e/dev-fixtures.ts`)

| # | File:line | Kind | Current | CI evidence |
|---|---|---|---|---|
| S-1 | `fixtures.ts:12`, `fixtures.ts:30` | implicit poll | canvas visible, config 10s | No observed failure; local-only margin. Used by reconnect/art paths. |
| S-2 | `dev-fixtures.ts:32` (`createDevRoom`, opt-in) | poll timeout | debug-hook poll 10_000 | No observed failure; local-only. Note inconsistency with S-4 (5s). |
| S-3 | `dev-fixtures.ts:41`, `dev-fixtures.ts:74` | poll timeout | canvas visible 20_000 | No observed failure; cold-start class (smoke test comment L85). |
| S-4 | `dev-fixtures.ts:51` (`makeInvulnerable`) | poll timeout | debug-hook poll 5000 | No observed failure; tightest shared poll — same class as chapel restart 15s failures at smaller scale. |
| S-5 | `dev-fixtures.ts:70` (`joinDevRoom`, invuln) | poll timeout | debug-hook poll 10_000 | No observed failure; local-only. Inconsistent with S-4. |
| S-6 | `dev-fixtures.ts:98–104` (`waitForNight`, inside `setLongClock`) | poll timeout + interval | budget 2500ms default, `waitForTimeout(50)` interval | No observed failure. Called once per restart-retry round (S-8). |
| S-7 | `dev-fixtures.ts:108–116` (`waitForClock`) | poll timeout + interval | budget 2500ms default, 50ms interval | No observed failure. |
| S-8 | `dev-fixtures.ts:121–151` (`setLongClock` loop) | steering-like retry budget | 3 attempts × (S-7 2.5s + optional S-6 2.5s) + final S-7 2.5s ⇒ worst ≈17.5s per call | No observed failure; called in arenas/host/revive/smoke/stoke/audio/boss setups, amplifies setup time on slow runners. |
| S-9 | `dev-fixtures.ts:161,163,177–178,186` (`openDevConsole`/`runDevCommand`/`closeDevConsole`) | implicit poll | visible/focused/containText ×2 per command, config 10s each | No observed failure; boss/dev-console spend these per dev command. |

### `tests/e2e/arenas.spec.ts`

| # | File:line | Kind | Current | CI evidence |
|---|---|---|---|---|
| A-1 | `arenas.spec.ts:99` (`prepareDuo`) | poll timeout | canvas visible 20_000 | No observed failure; local-only margin. |
| A-2 | `arenas.spec.ts:106–107` | implicit poll | roster count 2, config 10s ×2 | No observed failure; local-only margin. |
| A-3 | `arenas.spec.ts:133` (`holdKeyFor`) | fixed sleep (mechanism) | sleep = caller `ms` | See A-4 call site. |
| A-4 | `arenas.spec.ts:170` (chapel pews probe) | fixed sleep | hold `s` 1400ms | PR #26 arenas movement surface (collectively). Fixed wall hold travels less on slow runners (noted in-code at L182–184 for the campsite variant, which was converted to a poll; the chapel probe was not). |
| A-5 | `arenas.spec.ts:171` | fixed sleep | settle 250ms after key-up | Same surface as A-4; local-only margin beyond that. |
| A-6 | `arenas.spec.ts:152` (`holdKeyUntil`) | poll interval | `waitForTimeout(150)` between position reads | Mechanism for A-7/A-8; interval itself not a failure site. |
| A-7 | `arenas.spec.ts:185` (campsite south probe) | steering budget | holdKeyUntil `s` until y>540, 9000ms | No observed failure (already poll-based since `bddb58a`); local-only margin. |
| A-8 | `arenas.spec.ts:197,199,201,203` (pond pine probe) | steering budget | per round: `w` 15_000 (+15_000 correction) + `a` 20_000; up to 4 rounds ⇒ worst ≈200s | **Pond steering budgets** (PR #26 runs collectively); passes standalone ~1.2m locally, flakes under full-suite load. Budget is code-bounded above the 180s cap (A-11). |
| A-9 | `arenas.spec.ts:220–221,271–272,300–301` | poll timeout | initial arena-id poll 15_000 ×2 clients | No observed failure for pond/campsite lines; chapel initial poll same class as chapel restart 15s failures. |
| A-10 | `arenas.spec.ts:230–231,243–248,254–255` (chapel wipe/restart) | poll timeout | `#ended` visible/hidden, night, HP, arena-id: 60_000 each, sequential aria→bram (8 polls) | **Arenas movement + HP poll: HP 100 never within the 60s poll after restart; 180s cap exceeded** (PR #26 runs collectively; `main` 48336434858 failed at `test:e2e:smoke` chain containing this spec). Sequential-duplicate design: worst-case sum alone is 480s. |
| A-11 | `arenas.spec.ts:215` chapel test | per-test cap | `test.setTimeout(180_000)` | Cap exceeded in observed failure (with A-10). Cap < summed internal budgets (≈602s worst-case explicit). |
| A-12 | `arenas.spec.ts:284` (pond thin-ice) | poll timeout | 60_000 | No observed failure at this line; local-only margin. Adds 60s after A-8 in the same 180s test. |
| A-13 | `arenas.spec.ts:267` pond test | per-test cap | `test.setTimeout(180_000)` | Pond steering surface: A-8 worst-case (200s) + A-12 (60s) + setup (≈88s worst, S-2/S-3/S-8) exceeds cap before margin. |
| A-14 | `arenas.spec.ts:296` campsite test | per-test cap | `test.setTimeout(120_000)` | No observed failure; local-only margin. Worst-case setup+A-9+A-7 ≈127s > cap (marginal inversion). |

### `tests/e2e/restart.spec.ts`

| # | File:line | Kind | Current | CI evidence |
|---|---|---|---|---|
| R-1 | `restart.spec.ts:65,70` (`prepareDuo`) | poll timeout | debug-hook poll 5000; roster count 5000 (×2 pages) | No observed failure; local-only margin. Tightest setup polls in suite. |
| R-2 | `restart.spec.ts:90` (`wipe`) | poll timeout | `#ended` visible 15_000 ×2 pages sequential | Chapel restart 15s polls surface (PR #26, collectively) — same restart-sequence class; this spec still carries the pre-`b20f6bc` 15s values arenas was raised from. |
| R-3 | `restart.spec.ts:101,103,104,108,116` (`expectFreshRun`) | poll timeout | `#ended` hidden / night / HP / night-poll / not-downed-poll: 15_000 each, per page, sequential (×2 pages = 150s worst) | Chapel restart 15s polls surface (collectively). HP poll here is the same assertion that failed at 60s in arenas — 15s is strictly weaker. |
| R-4 | `restart.spec.ts:102,105,143,148` | implicit poll | victory hidden / room code / ended-summary visible, config 10s | No observed failure; local-only margin. |
| R-5 | `restart.spec.ts:136` wipe-restart test | per-test cap | `test.setTimeout(90_000)` | No run-specific evidence; cap < R-2+R-3 worst-case (≈240s incl. setup). |
| R-6 | `restart.spec.ts:182` (back-to-lobby test) | fixed sleep | `waitForTimeout(1_300)` to clear 1000ms sim-time restart grace | No observed CI failure at this site; known sim-vs-wall class (workflow.md FLAKE-1: fixed wall wait for a sim-time grace under tick starvation). Local-only margin / latent risk. |
| R-7 | `restart.spec.ts:169` back-to-lobby test | per-test cap | `test.setTimeout(120_000)` | Repeats R-2+R-3, then R-6 + second wipe + lobby polls (187–195, 15_000 ×3). Worst-case >> cap. |
| R-8 | `restart.spec.ts:211` camera test | per-test cap | `test.setTimeout(90_000)` | No observed failure; local-only margin. |
| R-9 | `restart.spec.ts:220,223,227,230` | poll timeout | camera mode/zoom polls 5000 ×4 | No observed failure; local-only margin. Setup (R-1) + 20s polls ≈ 80s worst vs 90s cap — only restart test whose worst case fits its cap. |

### `tests/e2e/host.spec.ts`

| # | File:line | Kind | Current | CI evidence |
|---|---|---|---|---|
| H-1 | `host.spec.ts:84` | per-test cap | file-level `test.setTimeout(180_000)` (both tests) | No observed failure; local-only margin. |
| H-2 | `host.spec.ts:47–48,65,111,116,148,154,159` | poll timeout | roster/badge/lobby/toast polls 15_000 | No observed failure; local-only margin. 15s class as R-2/R-3. |
| H-3 | `host.spec.ts:66,70,75,97–98,112,149,155–156,160–161,165` | implicit poll | badge text/roster names/toast hidden, config 10s | No observed failure; local-only margin. Note H-2 toast poll (L106–108, 15s) races the 2500ms toast TTL by design (in-code comment L16–20) — poll must start before slower checks; budget itself is not TTL-bound. |
| H-4 | `host.spec.ts:42–50` (`preparePair`, ×3 clients in test 2) | setup budgets | S-2/S-3/S-5/S-8 + H-2 roster 15s×2 | No observed failure; setup worst-case ≈88s+ per pair, ×2 pairs in late-joiner test vs 180s cap. |

### `tests/e2e/reconnect.spec.ts`

| # | File:line | Kind | Current | CI evidence |
|---|---|---|---|---|
| C-1 | `reconnect.spec.ts:5` | poll timeout (constant) | `REJOIN_TIMEOUT_MS = 20_000`, used at L22,31,32,35,39 (5 polls, sequential worst 100s) | No observed failure; local-only margin. 20s is deliberately inside the server 60s away window (comment L4) — budget has a product-derived ceiling. |
| C-2 | `reconnect.spec.ts:11` | per-test cap | `test.setTimeout(120_000)` | Worst-case polls (100s) + S-1 setup ≈ cap; no margin. No observed failure. |
| C-3 | `reconnect.spec.ts:36–38` | implicit poll | lobby/disconnect hidden, room code, config 10s | No observed failure; local-only margin. |

### `tests/e2e/revive.spec.ts`

| # | File:line | Kind | Current | CI evidence |
|---|---|---|---|---|
| V-1 | `revive.spec.ts:62` | poll timeout | roster count 5000 ×2 | No observed failure; local-only margin. |
| V-2 | `revive.spec.ts:85,233` | per-test cap | `test.setTimeout(180_000)` ×2 tests | No observed failure; local-only margin. |
| V-3 | `revive.spec.ts:105,124,180,185,203` | poll timeout | teleport-distance / downed-state / movement polls 5000 | No observed failure; 5s class (see R-9). |
| V-4 | `revive.spec.ts:115,149,241` | poll timeout | `#downed` visible/hidden 15_000 | No observed failure; local-only margin. |
| V-5 | `revive.spec.ts:121,161,175` | poll timeout | bleedout-drain / HP≥50 / toast-log polls 10_000 | No observed failure; local-only margin. |
| V-6 | `revive.spec.ts:195` | fixed sleep | movement hold 300ms (then V-3 poll) | No observed failure; hold is an input, assertion is polled — lower risk. |
| V-7 | `revive.spec.ts:209` | fixed sleep | `waitForTimeout(1_200)` to clear revive grace before wipe | Same latent sim-vs-wall class as R-6; no observed CI failure at this site. |
| V-8 | `revive.spec.ts:215–218` | poll timeout | `#ended`/summary 5000 ×4 sequential | No observed failure; 5s polls at the end of a long test (cap pressure). |
| V-9 | `revive.spec.ts:246,254` (help-ping test) | poll timeout | downed poll 15_000; toast 10_000 ×2 | No observed failure; local-only margin. |
| V-10 | `revive.spec.ts:116` | implicit poll | bleedout label regex, config 10s | No observed failure; local-only margin. |

### `tests/e2e/stoke.spec.ts`

| # | File:line | Kind | Current | CI evidence |
|---|---|---|---|---|
| T-1 | `stoke.spec.ts:73–78` (`walkToFire`) | steering budget + poll interval | deadline `Date.now()+1500` total, `waitForTimeout(100)` interval; **returns silently if deadline passes without reaching range** (no throw) | No observed failure; latent risk noted: on a thinned-frame runner 1.5s wall may not cover ~80px at ~150px/s sim (comment L72); the following T-2 poll (10s) is the actual guard. |
| T-2 | `stoke.spec.ts:181,183,185,201,208,229,231,234` | poll timeout | distance/prompt/charge/fire polls 10_000 | No observed failure; local-only margin. |
| T-3 | `stoke.spec.ts:197` | poll timeout | flare 100% locator 20_000 (E held during poll) | No observed failure; the one 20s poll in this spec. |
| T-4 | `stoke.spec.ts:220,225,281,286` | poll timeout | dawn-flare toast-log polls 15_000 ×2 per test | No observed failure; local-only margin. |
| T-5 | `stoke.spec.ts:167,250` | per-test cap | `test.setTimeout(180_000)` ×2 | Worst-case explicit sum ≈190s incl. setup (S-8 + V-1-class roster 5000 at L145) — marginal inversion; no observed failure. |
| T-6 | `stoke.spec.ts:145` | poll timeout | roster count 5000 ×2 | No observed failure; local-only margin. |

### `tests/e2e/smoke.spec.ts` (runs in the `test:e2e:smoke` chain that failed on `main`)

| # | File:line | Kind | Current | CI evidence |
|---|---|---|---|---|
| M-1 | `smoke.spec.ts:57–72` (`waitForEnemyNear`) | poll timeout + interval | 75 attempts × `waitForTimeout(200)` ≈15s ceiling, then throws | `main` run `48336434858` failed identically at `test:e2e:smoke` (8 consecutive red docker jobs). The smoke chain runs every spec file (`run-smoke.ts`), so the failing surface within the chain is not isolated by the evidence; this helper is part of the chain's critical path. |
| M-2 | `smoke.spec.ts:86` main test | per-test cap | `test.setTimeout(180_000)` | Same `main` evidence as M-1 (chain-level). Explicit worst-case ≈ setup 88s + M-1 15s + movement/down polls ≈180s — at cap. |
| M-3 | `smoke.spec.ts:153,170,191,223` | poll timeout | light-radius / roster-seen / movement-x / enemy-gone polls 5000 | Chain-level evidence as M-1; 5s class. |
| M-4 | `smoke.spec.ts:129,186,232,235` | poll timeout | fire-label / bram-sees-move / downed-visible / downed-class 15_000 | Chain-level evidence as M-1. |
| M-5 | `smoke.spec.ts:181` | fixed sleep | movement hold `d` 400ms (then M-4 poll) | Chain-level evidence as M-1; input hold, assertion polled. |
| M-6 | `smoke.spec.ts:212` | fixed sleep | 300ms between debug shots (≤6 shots) | Chain-level evidence as M-1; shot spacing, not a condition wait. |
| M-7 | `smoke.spec.ts:248,284` preset/Esc tests | per-test cap | `test.setTimeout(120_000)` ×2 | No isolated observed failure; local-only margin. |
| M-8 | `smoke.spec.ts:264,272,294` | poll timeout | canvas visible 20_000 ×3 | No observed failure; cold-start class. |
| M-9 | `smoke.spec.ts:297,309,312` | poll timeout | Esc overlay visible/hidden + clock-resume poll 10_000 | No observed failure; local-only margin. |
| M-10 | `smoke.spec.ts:305` | fixed sleep | 600ms freeze check (`remainingMs` unchanged) | No observed failure; the sleep *is* the assertion window — safe only while truly paused; on a starved runner a false pass is possible, a false fail is not (clock cannot advance while paused). |
| M-11 | `smoke.spec.ts:108–111,121–122,146–148,237–238,265–266,273–274,298–301` | implicit poll | room code / roster / enemy-count / night / ammo / hidden / preset assertions, config 10s (19 sites) | Chain-level evidence as M-1 for the main test; local-only margin for preset/Esc tests. |

### `tests/e2e/boss.spec.ts`

| # | File:line | Kind | Current | CI evidence |
|---|---|---|---|---|
| B-1 | `boss.spec.ts:142` Warden test | per-test cap | `test.setTimeout(480_000)` (raised from 240_000 in `b20f6bc`) | **Boss 240s cap** (PR #26 collectively); raised budget **held in run `48458789648`**. |
| B-2 | `boss.spec.ts:330` Gaunt test | per-test cap | `test.setTimeout(480_000)` (same raise) | Boss 240s cap surface; fix held in `48458789648`. |
| B-3 | `boss.spec.ts:191` (`shootBoss`) | poll timeout | hit-verdict poll 5000, per shot (×~4 shots/test) | No observed failure at this site after raise; local-only margin / 5s class. |
| B-4 | `boss.spec.ts:209,224,309,310` | poll timeout | boss state/null polls 10000 | No observed failure; local-only margin. |
| B-5 | `boss.spec.ts:242` | poll timeout | march-into-light poll 60_000, `intervals:[250]` | No observed failure; already at the raised 60s rung. |
| B-6 | `boss.spec.ts:255` | fixed sleep | `waitForTimeout(1500)` at 0.25 timescale (=375ms sim, inside 300ms–3.3s window; rationale L251–254) | No observed failure; deliberate sim-window pause point, but still a wall-clock assumption. Phase 2 must convert or justify. |
| B-7 | `boss.spec.ts:271` | implicit poll | phase-2 poll, no timeout ⇒ config 10s | No observed failure; local-only margin. |
| B-8 | `boss.spec.ts:357,375,383,388,412` | poll timeout | Gaunt warning/id/active/phase/null polls 15_000/20_000/20_000/10_000/10_000 | No observed failure; local-only margin. |
| B-9 | `boss.spec.ts:409` | poll timeout | attack-in-range poll 120_000, `intervals:[500]` (fires dev verb per iteration) | No observed failure; largest single poll in suite. Era of the 240s-cap failure: this poll + B-8 sum made 240s untenable. |
| B-10 | `boss.spec.ts:415` | poll timeout | victory visible 10_000 | No observed failure; local-only margin. |
| B-11 | `boss.spec.ts:212–216,267,276–278,289,298,311–314,366–370,377–378,391–392,414` | implicit poll | boss HUD name/meta/hidden/dawn assertions, config 10s (25 sites) | No observed failure; local-only margin. Sequential implicit polls are the hidden tail inside the 480s caps. |
| B-12 | `boss.spec.ts:201–206,246,270,281–282,292,304` via S-9 | implicit poll | `runDevCommand` ×~9 calls, 10s×2 each | No observed failure; local-only margin. |
| B-13 | `boss.spec.ts:470,602,611,686,708` Node-side tests | per-test cap (default) | **no `test.setTimeout`** ⇒ config default 30_000 each (`playwright.config.ts:7`) | No observed failure; these run inside the smoke chain on `main` (in-code comment L425–428) — 5×30s=150s of job budget with no explicit cap. Includes `performance.now()` 20-tick <1000ms assertion (L696–702), itself load-sensitive by design. |
| B-14 | `boss.spec.ts:219,249,257,350–354,380–381,386–387,395` | sim-time controls (not waits) | pause/timescale dev verbs | Listed for completeness: timescale 0.5/0.25 buys wall-window before boss attacks expire; not sleeps. |

### `tests/e2e/audio.spec.ts`, `tests/e2e/art.spec.ts`, `tests/e2e/dev-console.spec.ts`

| # | File:line | Kind | Current | CI evidence |
|---|---|---|---|---|
| U-1 | `audio.spec.ts:59,139` | per-test cap | `test.setTimeout(120_000)` ×2 | No observed failure; local-only margin. |
| U-2 | `audio.spec.ts:127,151,152,154,163,168,199` | implicit poll | muted/unlocked/music/cues polls, **no timeout ⇒ config 10s** | No observed failure; inconsistency: sibling polls in same test use explicit 15_000 (U-3). |
| U-3 | `audio.spec.ts:177,181,191,196,204,209,212,216` | poll timeout | mix/cue/music/lobby polls 15_000 (×8 sequential = 120s worst in test 2) | No observed failure; worst-case explicit sum + U-2 exceeds the 120s cap (inversion, unobserved). |
| U-4 | `audio.spec.ts:70–122` | implicit poll | popover/value/pressed/Esc assertions, config 10s (~20 sites) | No observed failure; local-only margin. |
| U-5 | `art.spec.ts:54,111` | per-test cap | `test.setTimeout(45_000)` ×2 — **tightest caps in suite** | No observed failure; local-only margin. |
| U-6 | `art.spec.ts:46–48,78–81,133–134` | implicit poll | canvas/enemy/fire/room-code/roster assertions, config 10s (9 sites, all implicit; no explicit poll in file) | No observed failure. Worst-case setup (S-1 ×2) + 9 implicit polls can exceed 45s cap on a cold runner; unobserved. |
| U-7 | `dev-console.spec.ts:19` | per-test cap | `test.setTimeout(150_000)` | No observed failure; local-only margin. |
| U-8 | `dev-console.spec.ts:46` | poll timeout | debug-hook poll 5000 ×2 pages | No observed failure; 5s class (cf. S-4). |
| U-9 | `dev-console.spec.ts:53–58,78` via S-9; `61–62,81–82` | implicit poll | 5 `runDevCommand` calls (10s×2 each) + night/enemy/dawn assertions 10s | No observed failure; worst-case ≈100s commands + setup vs 150s cap — fits, thin margin. |

### `tests/e2e/run-smoke.ts` (local/container runner, not used by CI docker job)

| # | File:line | Kind | Current | CI evidence |
|---|---|---|---|---|
| K-1 | `run-smoke.ts:210,218` (`waitForHealth`) | poll timeout + interval | deadline 20_000, `Bun.sleep(250)` interval | No observed failure; local-only. Mirrors workflow health loop (W-2) at finer interval. |
| K-2 | `run-smoke.ts:230–252` | workflow-level budget | per-spec-file fresh browser process, sequential; **no overall timeout** | The CI docker job runs `bun run test:e2e:smoke` (`ci.yml:112`), i.e. this file, bounded only by the 45m job timeout (W-1). Relevant to hierarchy (table b). |

### `.github/workflows/ci.yml` + `playwright.config.ts`

| # | File:line | Kind | Current | CI evidence |
|---|---|---|---|---|
| W-1 | `ci.yml:54` docker job | workflow timeout | `timeout-minutes: 45` (2700s on E2E step; raised 30→45 in `bddb58a`) | 8 consecutive red `main` runs; suite ~20m on slow runner leaves <25m for build/start/retries (comment L52–53). |
| W-2 | `ci.yml:90–93` health loop | poll timeout + interval | 30 attempts × `sleep 1` ≈30s ceiling, then logs + exit 1 | No observed failure at this site; local-only margin. |
| W-3 | `ci.yml:18` static job | workflow timeout | `timeout-minutes: 10` | No E2E evidence; out of E2E hierarchy except as job-timeout precedent. |
| W-4 | `ci.yml:36` unit job | workflow timeout | `timeout-minutes: 10` | As W-3. |
| W-5 | `ci.yml:132` deploy job | workflow timeout | `timeout-minutes: 5` | As W-3 (webhook only). |
| W-6 | `ci.yml:112` | workflow step | `bun run test:e2e:smoke` only when wire changed; full chain per K-2 | `main` run `48336434858` failed identically at this step. |
| P-1 | `playwright.config.ts:7` | per-test cap (global default) | `timeout: 30_000` — applies to any test without `test.setTimeout` (B-13 ×5) | No isolated observed failure; hierarchy input. |
| P-2 | `playwright.config.ts:8` | implicit poll timeout | `expect.timeout: 10_000` for every bare expect (S-1, S-9, A-2, R-4, H-3, C-3, V-10, M-11, B-7, B-11, U-2, U-4, U-6, U-9) | No site-specific observed failure; suite-wide class. Several specs' explicit 15s polls show the codebase already treats 10s as too small for cross-client waits. |
| P-3 | `playwright.config.ts:11` | retry budget | `retries: process.env.CI ? 1 : 0` | Doubles worst-case per-test consumption in CI (hierarchy table b). No observed failure attributed to retries themselves. |
| P-4 | `playwright.config.ts:10` | parallelism | `workers: 1`, `fullyParallel: false` (L9) | Sequential execution is why internal sequential polls sum directly into wall time; also why pond passes standalone but flakes under suite load (contention, spec edge case). |
| P-5 | `playwright.config.ts:13–32` | config gaps | **no** `actionTimeout`/`navigationTimeout` set (Playwright defaults apply); long waits rely on per-test caps | No observed failure; local-only margin. Phase 3 should set/document explicitly. |

## (b) Timeout hierarchy (current, with numbers)

Levels, top to bottom. A consistent hierarchy requires each level to exceed
the sum of the level below plus margin (FR-3). Current state violates this
at every level except boss.

| Level | Value | Source | vs level below |
|---|---|---|---|
| Docker job timeout | 2700s (45m) | `ci.yml:54` | **< sum of caps (3990s)**; < caps×retries (~7980s worst). Typical suite ~1200s (slow runner, `ci.yml:52–53` comment) fits only because most polls resolve far below budget. |
| Static / unit / deploy job timeouts | 600s / 600s / 300s | `ci.yml:18,36,132` | Parallel jobs; not on E2E path. |
| Health-wait budgets | CI ≈30s (30×1s); local runner 20s (250ms interval) | `ci.yml:90–93`; `run-smoke.ts:210,218` | Inside job, before E2E step. No observed failure. |
| Playwright global test timeout | 30s default | `playwright.config.ts:7` | Applies only to B-13 tests (no explicit cap). |
| Playwright expect timeout | 10s | `playwright.config.ts:8` | Below many explicit 15s/20s/60s polls — two competing "standard" poll sizes (10s implicit vs 15s explicit) with no documented rule. |
| Retries (CI) | 1 retry/test | `playwright.config.ts:11` | Worst-case multiplier ×2 on every cap below. |
| Workers | 1 (fully sequential) | `playwright.config.ts:10,9` | All internal budgets sum linearly into job wall time. |
| Per-test caps (browser) | 45s (art ×2) … 480s (boss ×2); full list in table (a) | per file | Sum = **3840s**. |
| Per-test caps (default) | 30s ×5 (boss Node tests) | P-1/B-13 | Sum = 150s. **Total caps = 3990s > 2700s job.** |
| Internal poll budgets | 5s…120s per poll; worst-case sequential sums per test computed in (c) | table (a) | Exceed caps in: arenas chapel (≈602s vs 180s), arenas pond (≈348s vs 180s), arenas campsite (≈127s vs 120s), restart wipe (≈240s vs 90s), restart back-to-lobby (>>120s), audio test 2 (>120s vs 120s), stoke (≈190s vs 180s), smoke main (≈180s vs 180s, at cap). Fit in: boss both tests (<480s), restart camera (≈80s vs 90s), dev-console (≈150s vs 150s, at cap), reconnect (≈120s vs 120s, at cap, at product ceiling C-1). |

Key structural defects for Phase 2/3:

1. **Sequential duplicate-client polls** (A-10: 8×60s; R-3: 10×15s) double
   wall time for no information gain — the two clients' assertions are
   independent and can run concurrently (`Promise.all`).
2. **Pond steering worst-case (A-8, 200s) exceeds its own test cap** — the
   retry loop can never succeed on its last rounds within 180s.
3. **Two standard poll sizes** (10s implicit, 15s explicit) plus ad-hoc
   5s/20s/60s/120s, with the 5s size used for cross-client setup relations
   (R-1, S-4, V-1, U-8) that the 15s-failure evidence already indicts.
4. **Fixed sleeps A-4/A-5, B-6, R-6, V-7** encode wall-clock assumptions
   about sim/render progress (FLAKE-1 class).

## (c) Per-spec target budgets (derivation per row)

Derivation rules (no blanket multiples; every target below is computed from
these):

- **R-A (observed-bound rule):** a poll that observed-failed at budget *B*
  under CI load has target = next rung of the suite's existing ladder
  (5s, 10s, 15s, 20s, 60s, 120s — rungs already in use in-tree) above *B*.
  HP-after-restart failed at 60s ⇒ target 120s rung. The 15s restart-class
  polls failed ⇒ 60s rung (the rung `b20f6bc` already applied in arenas;
  restart.spec was not raised).
- **R-B (cap-from-sum rule):** target cap = Σ(target internal budgets,
  sequential) + largest single internal poll (margin = one poll, so one
  slow-but-legitimate wait cannot eat the whole cap). Where duplicate-client
  polls are parallelized (`Promise.all`), they count once.
- **R-C (observed-duration rule):** where a standalone duration is observed
  (pond ≈72s standalone, spec edge case), target cap must also exceed
  observed duration + the post-steering polls in the same test (thin-ice
  60s) — i.e. cap ≥ 72s + 60s + setup headroom; combined with R-B below.
- **R-D (product-ceiling rule):** reconnect polls stay ≤20s-class because the
  server away window is 60s (C-1 comment); target comes from parallelizing
  setup, not raising polls.

| Spec / test | Current cap | Current internal worst-case | Target internal budgets (derivation) | Target cap (R-B) | Notes for Phase 2/3 |
|---|---|---|---|---|---|
| arenas chapel (A-11) | 180s | ≈602s explicit sequential | Parallelize A-10 pairs (wipe/hidden/arena ×2 → once each): 60+60+60(HP→120 per R-A)+60(night)+arena 60 = 360s; A-4/A-5 convert to `holdKeyUntil` poll (budget = A-7's 9s rung) ×3 probes ≈27s; A-9 stays 15s×2=30 (parallel →15); setup ≈88s worst (S-rows) | 88+15+27+360 + 120 (largest poll) ≈ **610s → propose 600s** | Alternatively Phase 2 may cut setup worst-case (S-8) — recompute R-B with measured setup then. Observed HP>60s is the binding constraint either way. |
| arenas pond (A-13) | 180s | ≈348s (A-8 200 + A-12 60 + setup 88) | A-8 rounds are the problem: cap rounds at observed need (standalone pass ≈72s total test, R-C) — either reduce to 2 rounds (worst 100s) or keep 4 rounds and price them in. A-12 stays 60s. | 4 rounds: 88+200+60+200(margin=largest-round-sum/… use 60 thin-ice) ≈ **410s**; 2 rounds: ≈ **310s**. Recommend 2-round + 300s cap, fallback 4-round pricing if Phase 2 evidence needs it. | Job-sum impact flagged in (b): this spec alone at worst-case exceeds old 45m/9-spec share — typical (72s) is what fits. |
| arenas campsite (A-14) | 120s | ≈127s | A-9 parallel →15s; A-7 9s; setup 88s | 88+15+9+15 ≈ **127s → 150s** | Marginal; setup S-8 dominates. |
| restart wipe (R-5) | 90s | ≈240s | R-2/R-3 → 60s rung (R-A), parallel per page: wipe 60 + fresh-run (hidden60+night60+HP60+polls60, parallel pages) ≈240… sequential-per-page assertions within a page remain sequential: ≈300s with setup ≈60s | ≈ **360s** | Fresh-run per-page chain is 5 sequential polls; Phase 2 should parallelize pages and consider merging night+downed polls. |
| restart back-to-lobby (R-7) | 120s | >>120s (R-5 chain ×2 + R-6) | As above ×2 cycles + R-6 → condition poll on grace expiry (downed-flag wait, FLAKE-1 pattern) budget 60s rung | ≈ **600s** worst-case; typical far less. Phase 2 may instead split assertions to cut one cycle's cost — R-B recomputed then. | Largest target-cap growth; consider whether second wipe cycle can reuse fresh-run helper budgets (already does). |
| restart camera (R-8) | 90s | ≈80s | R-1 5s→15s rung (setup-class, R-A failed class) ×2 + R-9 5s→15s ×4 (parallel aria/bram →15s once per assertion pair… keep sequential count 2×15) + setup | ≈ **120s** | Small spec; cheap to fix properly. |
| host (H-1) | 180s (file) | test1 ≈88s setup+15s×~6 ≈180s; test2 ≈2× setup + polls >300s worst | H-2 15s→60s rung only where cross-client (roster/toast/badge-move); late-joiner setup dominates | test1 **240s**, test2 **360s** (per-test caps replace file-level) | No observed failure — targets are R-B arithmetic on current budgets, not evidence of need to grow typical runtime. |
| reconnect (C-2) | 120s | ≈120s at cap | R-D: keep 20s polls (product ceiling); parallelize nothing (sequential narrative) — reduce setup S-1 risk by explicit 20s canvas timeout | **120s retained**, margin recovered by explicit setup timeouts | Only spec where target cap = current cap. |
| revive (V-2) | 180s ×2 | test1 ≈190s; test2 ≈80s | V-8 5s→15s rung (end-of-test summary, cross-client); V-7 → condition poll (downed-flag, 15s rung); V-3/V-5 retained | test1 **240s**, test2 **180s retained** | No observed failure. |
| stoke (T-5) | 180s ×2 | ≈190s | T-1 steering budget: price from in-code speed (≈150px/s, 80px walk <1s local) — budget 1500ms→15s rung? No: R-B needs budget ≥ observed-ish walk under load; no CI observation exists. Recommend condition wait with 10s rung (matches T-2) and **throw on expiry** instead of silent return | **240s** both (T-3 20s retained) | Silent-return in T-1 is a diagnostics defect (FR-5) regardless of budget. |
| smoke main (M-2) | 180s | ≈180s at cap | M-1: 75×200ms ceiling retained (throws loudly — good pattern); M-3 5s→15s rung on cross-client polls (M-4 already 15s); M-5 hold retained as input | **240s** | Chain-level `main` evidence (48336434858) — this spec is in every smoke-chain run until fixed. |
| smoke preset / Esc (M-7) | 120s ×2 | ≈90s each | M-8 retained; M-10 retained (pause-guaranteed) but documented | **120s retained** | No isolated observed failure. |
| boss Warden (B-1) | 480s | ≈180s explicit + implicit tail | Keep 480s (held in 48458789648 — observed sufficient). B-6 fixed sleep → condition poll on boss attack state within existing window, budget from B-5 rung (60s) | **480s retained** | Only spec with CI-proven target. Do not shrink. |
| boss Gaunt (B-2) | 480s | ≈295s | Keep 480s (same held fix). B-9 120s retained | **480s retained** | As above. |
| boss Node tests (B-13) | 30s default ×5 | n/a (in-process) | Explicit `test.setTimeout` per test sized by measured local duration + one-rung margin; 20Hz-loop test (L686) keeps <1000ms elapsed assertion but cap must not be 30s-default-invisible | **explicit caps set in Phase 3** (suggest 60s until measured) | Invisible defaults are a hierarchy hole. |
| audio (U-1) | 120s ×2 | test2 >120s worst (U-2 implicit + U-3 120s) | U-2 implicit polls → explicit 15s (align with U-3 rung, removes dual-standard) | test1 **120s retained**; test2 **240s** | No observed failure; R-B on aligned budgets. |
| art (U-5) | 45s ×2 | worst >45s (U-6 9×10s implicit + S-1×2) | U-6 critical canvas/roster → explicit 20s rung (S-3); keep 45s only if Phase 2 measures cold-start ≪45s locally in container | **90s** recommended floor (2×~45s observed-class startup+assertions; smallest cap that contains S-3×2 + 4 implicit polls sequentially) | No observed failure — flag as tightest cap; verify with container run in Phase 2. |
| dev-console (U-7) | 150s | ≈150s at cap | U-8 5s→15s rung ×2; S-9 implicit retained | **180s** | No observed failure. |
| Shared fixtures (S-1…S-9) | — | setup worst ≈88s/pair | One debug-hook rung everywhere: 15s (replaces 5s/10s split S-2/S-4/S-5, R-A failed class); canvas 20s retained; S-8 retained (throws loudly) | counts inside per-test R-B above | Phase 2 fixture pass removes inconsistency class-wide. |
| Implicit class (P-2) | 10s global | — | Phase 3: either raise `expect.timeout` to 15s rung (aligns with explicit standard) or require explicit timeouts on cross-client assertions; document choice in config comment | — | Decision recorded here as Phase 3 input; either option satisfies FR-3 if documented. |
| Docker job (W-1) | 45m | caps sum 3990s (→ ~5500s+ at targets above, typical ~1200s) | **Tension to resolve in Phase 3:** FR-3 sum-rule at target caps implies job ≈ sum(target caps)+margin ≈ 95m — violates the ≤45m edge-case constraint. Options: (i) justify >45m from this inventory (edge case permits), (ii) keep 45m and document hierarchy as "typical-runtime-based with caps as failure ceilings, retries bounded", (iii) reduce worst-case internal sums further (parallelization) until sum fits. Inventory recommends (iii) first, then re-price; if sum still >2700s, (i) with these tables as justification. | **decide in Phase 3** | Do not silently pick (i) or (ii) in Phase 2. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-1 | Phase-1 inventory committed under `verification/`, covering all timing waits and workflow timeouts with run-ID evidence. | This file: table (a) per-site inventory (14 e2e files + `ci.yml` + config), observed-evidence table with run IDs `48336434858`, `48439755215`, `48450269860`, `48458789648`, commits `bddb58a`/`b20f6bc`; cross-check section listing patterns/files. | Pass (this file; commit recorded in final report) |
| FR-1 (via AC-1) | Inventory mapped to observed CI failure evidence. | Table (a) "CI evidence" column; sites without run evidence explicitly marked "no observed failure at this site; local-only margin". | Pass |
| P1.T2 hierarchy + budgets | Job/Playwright/cap/internal map + derived targets, no arbitrary multiples. | Tables (b) and (c) with rules R-A…R-D and per-row derivations. | Pass |

## Evidence paths

- This report: `conductor/tracks/20261210-e2e-flake-hardening/verification/phase-1.md`
- Audited (read-only): `tests/e2e/{arenas,art,audio,boss,dev-console,dev-fixtures,fixtures,host,reconnect,restart,revive,run-smoke.ts,smoke,stoke}.*`, `.github/workflows/ci.yml`, `playwright.config.ts`, `package.json` (scripts).
- No artifacts under `.conductor/evidence/` (no binaries needed for inventory).

## Deviations

None. No files outside `Touches` were modified; `tests/e2e` and workflows
were read only. Implicit (config-10s) assertion sites are grouped per file
with line lists rather than one row per assertion — every line is cited, and
the actionable unit for Phase 2/3 is the class (P-2), not individual lines.

## Notes

- **Product-bug check (spec Out of Scope trigger):** not triggered. No site's
  evidence distinguishes a product stall from test starvation, and the
  budget-raise-held pattern (boss) plus local green suite point to test
  sizing. Phase 3 diagnostics (FR-5) remain the way to prove this from CI
  logs on the next failure.
- **Do not re-litigate in Phase 2:** boss 480s caps are CI-proven
  (`48458789648`) — keep. Reconnect 20s polls are product-ceiling-bound
  (60s away window) — keep. Pond needs a rounds-vs-cap decision priced in
  table (c), not another blind widening.
- **Biggest Phase 2 lever:** parallelizing duplicate-client sequential polls
  (A-10, R-3) cuts worst-case wall time ~40% in restart-class tests without
  raising any single budget — preferable to cap growth for the 45m job.
- **Known-flake registry cross-ref:** R-6/V-7 are the same sim-grace vs
  wall-clock class as `conductor/workflow.md` FLAKE-1 (already resolved
  there by condition wait); Phase 2 should apply the identical pattern.

## Primary verification

Verified independently by the primary (2026-12-10), not only the subagent report:

| Check | Command | Result |
|---|---|---|
| Working tree clean (ignoring gitignored `.conductor/`) | `git status --porcelain` | Clean at head `728f3d2` |
| Scope vs phase_base `0f6029f` | `git diff --name-only 0f6029f..HEAD` | Only `verification/phase-1.md`; no `tests/e2e/**`, workflow, or product changes |
| Phase verification (plan.md) | `rg -n "waitForTimeout\|setTimeout\|sleep\|timeout" tests/e2e .github/workflows` | Exit 0; every hit is represented in table (a) or classified (comments, `waitForType` harness, sim constants) |
| Squash guard | `phase_guard.py --phase 1 --phase-base 0f6029f --reported-commits 728f3d2` | `ok: true`, `can_squash: true`, no state/secret violations (evidence's `has_primary_verification` flips true with this section) |
| Inventory plausibility | Spot cross-check of cited lines vs primary rg output (arenas 133/152/171, smoke 72/181/212/305, boss 255, restart 182, revive 195/209, dev-fixtures 104/116, ci.yml 18/36/54/92/132) | Matches |

Notes carried to later phases: (1) no product timing bug evidenced — not blocked, test-only per spec Out of Scope; (2) FR-3 tension recorded in table (c): target caps sum ≈5500s > 2700s job — Phase 3 must parallelize first, then decide 45m justification vs documented typical-runtime hierarchy; (3) boss 480s caps and reconnect 20s polls are do-not-shrink constraints.
