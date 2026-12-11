# Phase 2 — Harden Polls and Budgets: verification evidence

- **Track:** `20261210-e2e-flake-hardening`
- **Phase:** 2 (Harden Polls and Budgets) — tasks P2.T1, P2.T2, P2.T3
- **Branch:** `t3/e2e-flake-hardening`, base `984202b32269a7576794151987a0f37a2c54875e`
- **Scope honored:** `tests/e2e/**` only (12 spec/helper files). No product code, no Playwright config, no CI changes. No `.skip`/`.only`/`test.fixme` introduced.
- **Normative source:** `verification/phase-1.md` tables (a)–(c); derivation rules R-A (next rung up the ladder 5s/10s/15s/20s/60s/120s for observed-failure polls), R-B (cap = Σ sequential internal budgets + largest single poll; parallelized duplicate-client polls count once), R-C (observed-duration pricing), R-D (product ceiling). Parallelize before raising; no blanket inflation (FR-6).

## Verification commands

Both commands named in the brief were run synchronously to completion in the foreground.

| Command (exact) | Environment | Result |
|---|---|---|
| `bun run test:e2e:smoke` | Self-contained: builds a Docker image from the current tree (`emberfall:e2e-…-984202b-…`) and runs each spec file against a container on port 3000, mirroring `.github/workflows/ci.yml`. | **28 passed, 0 failed** (exit 0). Per-file durations all far under caps (e.g. chapel 40.2s vs 600s cap, pond 34.9s vs 410s, Warden 1.7m vs 480s retained). |
| `bun run test:e2e` | `playwright.config.ts` declares no `webServer`, so the app was served the CI way locally: `bun install`, `bun run build`, then `bun server/dist/index.js` with `DEV_TOOLS=1` on `http://127.0.0.1:3000`. | **28 passed, 0 failed (10.3m)** (exit 0). Slowest: Warden 2.0m (cap 480s), stoke hold 1.0m (cap 240s), chapel 46.3s (cap 600s), pond 35.7s (cap 410s). |

### Environment attempts before the passing runs (honesty note, not verification results)

- First `bun run test:e2e` attempt: fresh worktree had no `node_modules` (`playwright: command not found`). Fixed with `bun install` (setup only; no dependency changes, lockfile untouched in git status).
- Second attempt against `bun run dev`: all 23 browser tests failed with `ERR_CONNECTION_REFUSED`→placeholder page "Emberfall server is running." Root cause: the dev script's port-3000 server serves a placeholder until the client is built; CI runs the suite against the built Docker image. Diagnosed from `playwright.config.ts` (no `webServer`), `Dockerfile`, and `ci.yml`; the run was stopped and re-run against the built server as above. This was an environment/setup defect, not a product timing bug and not a test failure of the hardened waits; no product code was touched.

## Per-site changes (trace: inventory ID → rule → kind)

Kinds: **convert** (fixed sleep → condition poll), **parallelize**, **raise** (R-A next rung), **cap-recompute** (R-B/R-C), **retain** (justified, no edit).

### Shared helpers — `dev-fixtures.ts`, `fixtures.ts` (P2.T1)

| Inventory | Site | Old → New | Rule / kind |
|---|---|---|---|
| S-2, S-4, S-5 | `createDevRoom`/`joinDevRoom` debug-hook waits | 10s → **15s** rung | R-A setup-class unification — raise |
| S-1 | `createRoom`/`joinRoom` canvas-visible (was implicit config timeout) | implicit → explicit **20s** | setup-class; canvas rung retained — raise (explicit) |
| — | `waitForNight`/`waitForClock` 50ms sleeps (dev-fixtures.ts:104,116) | unchanged | poll-interval mechanism inside deadline loops — retain |

### `restart.spec.ts` (P2.T1.1)

| Inventory | Site | Old → New | Rule / kind |
|---|---|---|---|
| R-1 | `prepareDuo` | sequential 5s polls → parallelized at **15s** | parallelize + R-A |
| R-2 | wipe `ended` visible | sequential 15s → parallelized at **60s** | parallelize + R-A (observed failure: restart HP poll never landed in-window) |
| R-3 | `expectFreshRun` HP/ready polls ×2 pages | sequential → per-page chains via `Promise.all`, explicit **60s** | parallelize + R-A |
| R-4 | caps: wipe / back-to-lobby / camera | 90s/120s/90s → **360s/600s/120s** | R-B recomputed from table (c) targets |
| R-6 | post-wipe revive-grace fixed sleep 1300ms | fixed sleep → sim-clock condition poll (`remainingMs` baseline, poll `<= baseline-1000`, 60s budget); `remainingMs` added to local `DebugState` | convert (FLAKE-1 pattern from `conductor/workflow.md`) |
| R-9 | camera spec 5s polls | → **15s**, parallelized | R-A / parallelize |
| — | lobby/roster polls | → **60s** | R-A cross-client class |

### `host.spec.ts` (P2.T1.2)

| Inventory | Site | Old → New | Rule / kind |
|---|---|---|---|
| H-1 | file-level cap 180s | removed → per-test caps **240s / 360s** | R-B (file-level silently truncated per-test internal sums) |
| H-2 | explicit 15s polls | → **60s** (failed cross-client class) | R-A |
| — | `preparePair` roster counts | sequential → parallelized | parallelize |

### `reconnect.spec.ts` (P2.T1.2) — no edits

| Inventory | Site | Disposition |
|---|---|---|
| C-1 | 20s polls, 120s cap | **Retain** per R-D: the server's away window is 60s; shrinking would contradict the product ceiling. Benefits only from the explicit 20s canvas wait in `fixtures.ts`. Passed in 6.7s. |

### `arenas.spec.ts` (P2.T2)

| Inventory | Site | Old → New | Rule / kind |
|---|---|---|---|
| A-4, A-5 | chapel pews probe: 1400ms key hold + 250ms settle sleep | `holdKeyFor` deleted; new `holdKeyUntilStalled(page,'s',465,9000)` polls position every 150ms until y stalls (<1px over 2 polls past 465) | convert (position condition, 9s rung) |
| A-10 | arena-entry / ended / roster poll pairs | sequential → parallelized | parallelize |
| A-8 | pond steering rounds (4) | kept 4 rounds with cap priced at the R-C fallback (see Deviations) | cap-recompute |
| — | caps: chapel / pond / campsite | 180s/180s/120s → **600s / 410s / 150s** | R-B from table (c) targets (pond: R-C fallback arithmetic) |

### `boss.spec.ts` (P2.T3.1)

| Inventory | Site | Old → New | Rule / kind |
|---|---|---|---|
| B-3 | hit-verdict poll 5s | → **15s** | R-A |
| B-6 | `waitForTimeout(1500)` after starting the wall attack at timescale 0.25 | condition poll: `attackKind===wall && shieldUp && simTimeMs-attackStartedAtMs>=300`, 60s budget, 250ms sampling (B-5 rung) | convert — the 3.3s sim window is ~13s wall at 0.25×, so 250ms sampling cannot step over it |
| — | caps 480s ×2 | unchanged | do-not-shrink (CI-proven in run `48458789648`) — retain |

### `revive.spec.ts` (P2.T3.1)

| Inventory | Site | Old → New | Rule / kind |
|---|---|---|---|
| V-1, V-3, V-8 | `timeout: 5000` polls | → **15_000** | R-A per brief rule 4 failed-class treatment (see Deviations re V-3) |
| V-7 | fixed 1200ms revive-grace sleep | → `remainingMs(page)` helper; baseline poll `<= baseline-1200`, 15s budget | convert (R-6 pattern) |
| V-8 | ended/summary waits | parallelized | parallelize |
| — | caps: test1 / test2 | 180s → **240s** / 180s retained | R-B |
| V-6 | 300ms movement hold (revive.spec.ts:204) | unchanged — the following assertion is polled | retain |

### `stoke.spec.ts` (P2.T3.1)

| Inventory | Site | Old → New | Rule / kind |
|---|---|---|---|
| T-1 | `walkToFire` deadline 1500ms, silent return on expiry | deadline → **10_000ms**; expiry now throws `walkToFire did not reach the fire within 10s` (after a `<= STOKE_RANGE_PX` tolerance return preserving prior pass semantics) | diagnostics defect fix + 10s rung |
| T-6 | roster poll 5s | → **15s**, parallelized | R-A / parallelize |
| — | caps both tests | 180s → **240s** | R-B |
| — | `walkToFire` 100ms loop sleep (stoke.spec.ts:81) | unchanged | poll-interval mechanism — retain |

### `smoke.spec.ts` (P2.T3.1)

| Inventory | Site | Old → New | Rule / kind |
|---|---|---|---|
| M-3 | four `timeout: 5000` polls | → **15_000** | R-A |
| — | main test cap | 180s → **240s**; preset/Esc caps 120s retained | R-B |
| M-5/V-6 class | 400ms movement hold (smoke.spec.ts:181) | unchanged — assertion after it is polled | retain |
| M-6 | 300ms shot spacing (smoke.spec.ts:212) | unchanged — spacing is the behavior under test | retain |
| M-10 | 600ms sleep (smoke.spec.ts:305) | unchanged — the sleep is the paused-clock assertion window (`remainingMs` must stay frozen while paused; equality asserted right after) | retain |
| — | `waitForEnemyNear` 200ms sleep (smoke.spec.ts:72) | unchanged | poll-interval mechanism — retain |

### `audio.spec.ts` (P2.T3.1)

| Inventory | Site | Old → New | Rule / kind |
|---|---|---|---|
| U-2 | implicit-config `expect.poll` sites: muted, unlocked, `musicState`, `recentCues`, night_start cue, dash cue, dawn_jingle cue | implicit 10s → explicit **{timeout: 15_000}** | R-A (failed class made explicit) |
| — | caps: test1 / test2 | 120s retained / 120s → **240s** | retain / R-B |
| U-4 | locator implicits | unchanged | Phase 3 (config owns) |

### `art.spec.ts` (P2.T3.1)

| Inventory | Site | Old → New | Rule / kind |
|---|---|---|---|
| U-5 | caps both tests | 45s → **90s** | R-B |
| U-6 | critical canvas (`expectPlayfieldAndHud`) + roster counts | implicit → explicit **{timeout: 20_000}**; roster pair parallelized | explicit critical-path rung / parallelize |
| — | HUD label implicits | unchanged | Phase 3 (config owns) |

### `dev-console.spec.ts` (P2.T3.1)

| Inventory | Site | Old → New | Rule / kind |
|---|---|---|---|
| U-8 | poll 5s | → **15s** | R-A |
| — | cap | 150s → **180s** | R-B |

## Fixed-sleep proof (P2.T3.1)

Final `rg -n "waitForTimeout|setTimeout|sleep" tests/e2e` (via grep tool). All four fixed assertion sleeps from the inventory (A-4/A-5 1400ms+250ms, B-6 1500ms, R-6 1300ms, V-7 1200ms) are converted. Every remaining hit is dispositioned below; `test.setTimeout(...)` hits are the recomputed caps listed above, not sleeps.

| Hit | Disposition |
|---|---|
| `dev-fixtures.ts:104,116` `waitForTimeout(50)` | Retain — poll interval inside `waitForNight`/`waitForClock` deadline loops. |
| `arenas.spec.ts:149,177` `waitForTimeout(150)` | Retain — poll interval inside `holdKeyUntil`/`holdKeyUntilStalled` position loops. |
| `smoke.spec.ts:72` `waitForTimeout(200)` | Retain — `waitForEnemyNear` poll interval. |
| `smoke.spec.ts:181` `waitForTimeout(400)` | Retain — input hold; following movement assertion is polled (M-5 class). |
| `smoke.spec.ts:212` `waitForTimeout(300)` | Retain — shot spacing under test (M-6). |
| `smoke.spec.ts:305` `waitForTimeout(600)` | Retain — paused-clock assertion window (M-10). |
| `revive.spec.ts:204` `waitForTimeout(300)` | Retain — input hold; following assertion polled (V-6). |
| `stoke.spec.ts:81` `waitForTimeout(100)` | Retain — `walkToFire` poll interval. |
| `run-smoke.ts:218` `Bun.sleep(250)` | Retain — runner poll interval (K-1 mechanism). |

## Acceptance mapping

| Plan item | Evidence |
|---|---|
| P2.T1.1 restart HP/ready condition polls at inventory budgets | R-2/R-3/R-6 rows above; restart.spec passed 3/3 in both commands (25.0s/22.1s/7.0s vs 360s/600s/120s caps). |
| P2.T1.2 reconnect/host audit | Host caps/polls hardened (H-1/H-2); reconnect retained per R-D with recorded reason. Both passed in both commands. |
| P2.T2.1 arenas movement/HP budgets | A-4/A-5 converted to stall-condition poll; chapel passed (46.3s) in both commands. |
| P2.T2.2 pond steering budgets / isolation | 4 rounds retained and priced at 410s via R-C fallback (see Deviations); pond passed (35.7s) in both commands. No isolation/quarantine used. |
| P2.T3.1 inventory budgets everywhere; no fixed sleep remains | Per-site tables above + fixed-sleep proof grep. Full suite 28/28 green twice (container runner + local server). |

`bun run verify` was not run: the brief's verification commands for this phase are `bun run test:e2e` and `bun run test:e2e:smoke` only, and no `shared/`/`server/` logic changed. No flaky-looking failures were observed in the final runs; the earlier failures were the documented environment setup defects (missing install; unbuilt-client placeholder server), diagnosed and resolved without touching product code.

## Deviations

1. **V-3 raised 5s → 15s** (`revive.spec.ts`), where phase-1 table (c) marked V-3 "retained". The phase-2 brief's rule 4 explicitly lists V-3 in the failed-class treatment ("same failed-class treatment for flagged 5s cross-client polls R-9, V-1/V-3/V-8, U-8, M-3, B-3"), so the brief was followed over the table cell. Recorded here for the primary/reviewer.
2. **Pond kept at 4 steering rounds, cap 410s** (R-C fallback ≈410s) instead of cutting to 2 rounds at 300s. Reason: preserving the contended-runner resilience the 4-round structure provides; the cap is a failure ceiling, not an expected duration (observed 34.9–35.7s in both final runs). This is a deliberate, priced choice, not silent widening — flagging for reviewer awareness since it contributes to the cap-sum tension handed to Phase 3.
3. **Stoke `walkToFire` tolerance return kept before the throw**: on deadline expiry, if the avatar is already within `STOKE_RANGE_PX` it still returns (preserving prior pass semantics); only true non-arrival throws. The prior silent-return-on-any-expiry defect is fixed.
4. **Local verification environment**: `bun run test:e2e` has no `webServer` in `playwright.config.ts` (Phase 3 owns config), so the suite was run against a locally built server (`bun run build` + `DEV_TOOLS=1 bun server/dist/index.js`), the local equivalent of CI's Docker job. Production server process was stopped after the runs; build outputs are gitignored.

## Phase 3 handoff

- **Cap-sum tension (known, unresolved by design):** per-test caps now sum to ≈5020s vs the 2700s CI job timeout. Caps are failure ceilings, not expected durations (observed full-suite wall time 10.3m locally, <7m in the container runner). Phase 3 owns the CI job timeout and any config-level reconciliation; do not shrink proven caps (boss 480s) to fit the sum.
- **Playwright config (P-2):** `expect.timeout` 10s default and the implicit-timeout sites deliberately left in Phase 2 (U-4 locator implicits in audio, HUD label implicits in art, remaining implicit polls) belong to Phase 3's config decision; Phase 2 only made observed-failure-class sites explicit.
- **Boss Node-test explicit caps (B-13)** and any `webServer` block for `bun run test:e2e` are Phase 3 items; their absence is why local runs needed the manual built-server setup documented above.
- **Observed durations** from both final runs are in the commands table — use them as the R-C baseline for any Phase 3 budget reconciliation.

## Primary verification

- Independent re-runs by the primary on the accepted tree (`dd5ccd7` plus a fmt-only fix, `6d6264f`):
  - `bun run verify` — **pass**: `bun check -b` (286 files), oxlint, `bun fmt --check` (primary ran `bun fmt` on `restart.spec.ts`/`revive.spec.ts`, the two files the subagent shell could not fully format), unit tests 1611 passed, build green.
  - `bun run test:e2e:smoke` — **pass: 28/28, exit 0.** Slowest durations vs caps: Warden 1.6m (cap 480s), chapel 57.1s (600s), pond 46.6s (410s), dev-console 45.8s (180s), smoke main 38.1s (240s).
  - `bun run test:e2e` (non-docker) was not re-run by the primary: the subagent ran it 28/28 (10.3m) on the same code before the fmt-only deltas, and the primary's docker-smoke re-run above is the CI-shaped chain. It will be re-run at integrated verification (AC-5).
- Own greps: every remaining `waitForTimeout` hit is dispositioned in the fixed-sleep proof table above; diff grep for `.skip`/`.only`/`fixme` APIs is clean (AC-6).
- Diff review: B-6 sim-clock condition (`simTimeMs - attackStartedAtMs >= 300` inside the quarter-speed window), R-6/V-7 grace polls (baseline then ≥ grace-window sim drop), `holdKeyUntilStalled`, and `Promise.all` parallelization restricted to independent duplicate-client waits all checked; boss 480s caps and reconnect (R-D product ceiling) correctly retained. Deviations adjudicated: V-3 raise follows brief rule 4 over the table-(c) cell; pond 410s is the brief-allowed priced fallback (observed 34.9–57.1s, cap is a failure ceiling); stoke tolerance return preserves prior pass semantics while the silent-expiry defect is fixed.
- `phase_guard.py` (phase 2, base `984202b`): re-run after this section; result recorded with the squash checkpoint.
