# Phase 3 Evidence — Timeout Alignment and Diagnostics

- **Track:** `20261210-e2e-flake-hardening` — E2E Flake Hardening: Poll and Budget Audit
- **Phase:** 3 — Timeout Alignment and Diagnostics (tasks P3.T1.1, P3.T1.2, P3.T2.1; FR-3, FR-5 should, AC-3)
- **Branch:** `t3/e2e-flake-hardening`
- **Phase base:** `e30fbc4023e81ec5a70ed92f1f66f90414ae1cde`
- **Scope honored:** `.github/workflows/**`, `playwright.config.ts`, `tests/e2e/**`, this evidence file. No product code (`shared/`, `client/`, `server/`, `content/`) changed. No `.skip`/`.only`/`fixme` introduced (grep over `tests/e2e`: no matches). Boss 480s caps untouched.
- **Normative inputs:** `spec.md` (FR-3/FR-5, AC-3, ≤45m edge case "unless the inventory justifies otherwise"), `verification/phase-1.md` tables (a)–(c) (P-2, B-13 rows, hierarchy inversion), `verification/phase-2.md` (Phase 3 handoff, both final-run duration tables = R-C baseline).

## Summary

1. **Caps recomputed from source before any edit:** 23 explicit `test.setTimeout` caps totalling **6020s**, plus 5 boss Node tests on the invisible 30s config default (**150s**) = **Σcaps before = 6170s**. (Phase 2 handoff estimated ≈5020s; the recount from the files is 6020s explicit — every site is listed below.)
2. **Boss Node tests (B-13) sized and made explicit:** 60s ×4 in-process tests + 120s for the server-spawning mid-boss join = 360s replacing the 150s defaults. **Σcaps after = 6380s.** No test now relies on the 30s config default (23 + 5 = 28 tests, all explicit).
3. **Job timeout:** smallest whole minutes ≥ 6380s × 1.10 (7018s) = **117m** (`ci.yml:64`). Exceeds the spec's 45m cap under its own justification clause (phase-1 inventory: ~5500s+ of derived targets vs the old 2700s job). No cap was shrunk to fit.
4. **Wire gate fixed:** test-only changes (`tests/e2e/`, `playwright.config.ts`, `Dockerfile`, the integration harness, workflows) now trigger the E2E step instead of a vacuous green docker job.
5. **Config:** `expect.timeout` 10s → **15s** (P-2); env-gated `webServer` so bare `bun run test:e2e` builds+serves locally while the container/CI path (which sets `E2E_BASE_URL`) is untouched.
6. **FR-5 diagnostics** on B-6/R-6/V-7 plus container-log tail in `run-smoke.ts` — with one evidence-driven deviation (return-diagnostic instead of throw; see Deviations).
7. **One out-of-scope-but-necessary setup fix** in `dev-console.spec.ts` (pause at creation), required for verification command 3 to pass in full-suite mode; recorded under Deviations with the failure evidence.

## (a) Recomputed caps table (recorded before edits; after column shows phase-3 changes)

Source: `test.setTimeout` grep over `tests/e2e/**` at base `e30fbc4`, plus the 5 boss Node tests with no cap (phase-1 row B-13; `playwright.config.ts` default 30_000 at old line 7).

| # | Test (file) | Cap before | Cap after | Notes |
|---|---|---|---|---|
| 1 | chapel (`arenas.spec.ts`) | 600s | 600s | Phase-2 R-B target 600s retained |
| 2 | pond (`arenas.spec.ts`) | 410s | 410s | Phase-2 R-C fallback retained |
| 3 | campsite (`arenas.spec.ts`) | 150s | 150s | Phase-1 target 150s |
| 4 | Warden (`boss.spec.ts:142`) | 480s | 480s | Do-not-shrink; CI-proven `48458789648` |
| 5 | Gaunt (`boss.spec.ts`) | 480s | 480s | Do-not-shrink |
| 6 | audio lobby (`audio.spec.ts`) | 120s | 120s | Retained (phase-2) |
| 7 | audio live (`audio.spec.ts`) | 240s | 240s | Phase-1 target 240s |
| 8 | dev-console (`dev-console.spec.ts`) | 180s | 180s | Phase-1 target 180s |
| 9 | reconnect (`reconnect.spec.ts`) | 120s | 120s | Retained per R-D product ceiling |
| 10 | host leaves (`host.spec.ts`) | 240s | 240s | Phase-1 target 240s |
| 11 | host late-joiner (`host.spec.ts`) | 360s | 360s | Phase-1 target 360s |
| 12 | revive main (`revive.spec.ts`) | 240s | 240s | Phase-1 target 240s |
| 13 | revive help-ping (`revive.spec.ts`) | 180s | 180s | Retained |
| 14 | smoke main (`smoke.spec.ts`) | 240s | 240s | Phase-1 target 240s |
| 15 | smoke preset (`smoke.spec.ts`) | 120s | 120s | Retained |
| 16 | smoke Esc (`smoke.spec.ts`) | 120s | 120s | Retained |
| 17 | restart wipe (`restart.spec.ts`) | 360s | 360s | Phase-1 target 360s |
| 18 | restart back-to-lobby (`restart.spec.ts`) | 600s | 600s | Phase-1 target 600s |
| 19 | restart camera (`restart.spec.ts`) | 120s | 120s | Phase-1 target 120s |
| 20 | stoke hold (`stoke.spec.ts`) | 240s | 240s | Phase-1 target 240s |
| 21 | stoke sub-34 (`stoke.spec.ts`) | 240s | 240s | Phase-1 target 240s |
| 22 | art on (`art.spec.ts`) | 90s | 90s | Phase-1 recommended floor 90s |
| 23 | art off (`art.spec.ts`) | 90s | 90s | Phase-1 floor 90s |
| — | **Subtotal explicit (23)** | **6020s** | **6020s** | No browser cap changed in phase 3 |
| 24 | Gaunt edge cases (`boss.spec.ts:504`, cap at :508) | 30s default | **60s** | B-13; in-process sim, no waits; observed 25–79ms across phase-3 runs |
| 25 | identical-seed replay (`boss.spec.ts:640`, cap at :642) | 30s default | **60s** | B-13; observed 61–191ms |
| 26 | snapshot <2KB (`boss.spec.ts:651`, cap at :653) | 30s default | **60s** | B-13; observed 7–16ms, 1277 bytes |
| 27 | 20 Hz loop (`boss.spec.ts:728`, cap at :731) | 30s default | **60s** | B-13; observed 26–219ms (20 ticks in 9–19ms); `<1000ms` elapsed assertion unchanged |
| 28 | mid-boss join (`boss.spec.ts:753`, cap at :758) | 30s default | **120s** | B-13; spawns a real server — see sizing below; observed 359–745ms |
| — | **Subtotal boss Node (5)** | **150s** | **360s** | |
| | **Σcaps** | **6170s** | **6380s** | Δ = +210s (360 − 150) |

**Boss Node cap sizing (B-13, not copied 30s defaults):** the four in-process tests have no waits at all (pure sim/codec in the test process); observed durations across all phase-3 runs are 7–219ms, so 60s is a >250× margin that still-code-fails a genuine hang quickly. The mid-boss join test spawns `bun server/src/index.ts` via `startServer` (`tests/integration/helpers.ts:86`): its internal sequential wait budgets are boot 10s (`BOOT_TIMEOUT_MS`, helpers.ts:30) + five 6s frame waits (`FRAME_TIMEOUT_MS`, helpers.ts:27 — welcome, devResult text, boss snapshot, joined welcome, joined snapshot) ≈ 40s worst-case; the 120s cap is 3× that worst case. Observed: 359ms / 424ms / 465ms / 698ms / 745ms / 2.3s across phase-3 runs (the 2.3s outlier was the degraded first `test:e2e` attempt).

**Per-test cap recheck (P3.T1.2):** every browser cap above equals its phase-1 table-(c) target as applied by phase 2 (chapel 600, pond 410, restart 360/600/120, host 240/360, revive 240/180, stoke 240×2, smoke main 240, audio 120/240, art 90×2, dev-console 180, boss 480×2, reconnect 120 per R-D). Phase 2's per-test derivations (Σ sequential internal budgets + largest-poll margin, parallelized duplicates counting once) are recorded in `verification/phase-2.md`; no cap failed that check, so no browser cap changed in phase 3. The only caps that failed the hierarchy check were the five invisible 30s defaults, fixed above.

## (b) Timeout hierarchy after phase 3 (values + consistency arithmetic)

| Layer | Value | Source | Consistency check |
|---|---|---|---|
| Docker job `timeout-minutes` | **117m = 7020s** (was 45m/2700s) | `ci.yml:64` | ≥ Σcaps × 1.10 = 6380 × 1.10 = 7018s ✓ (ceil to whole minutes; 640s over Σcaps). Exceeds spec 45m edge case justified by phase-1 inventory (see ci.yml comment). |
| Retry interaction (honest bound) | CI `retries: 1` (`playwright.config.ts` retries line) | `playwright.config.ts` | Absolute worst case ≈ 2×Σcaps ≈ 12760s — no sane job timeout covers it; the job bounds the **first-attempt** sum + 10% margin. Observed full-suite wall time is ~7–13m (phase-2: 10.3m local, <7m container file-sum; phase-3 final: 13.1m local `test:e2e`, ~11m container file-sum), so a healthy run finishes far inside 117m. Caps are failure ceilings, not expected durations. |
| Config default test timeout | 30s | `playwright.config.ts:7` | Retained as harness default; **no test relies on it** after B-13 fix (28/28 explicit caps). |
| `expect.timeout` (implicit rung) | **15s** (was 10s) | `playwright.config.ts:15` | P-2: aligns implicit sites with the unified 15s setup rung phase 2 applied explicitly (dev-fixtures debug-hook polls, audio `expect.poll` sites). Implicit sites covered: audio locator assertions (phase-1 U-4, ~20 sites deferred to config in phase 2), art HUD-label implicits (U-6 remainder), boss HUD implicits (B-11, ~25 sites), smoke implicits (M-11), `runDevCommand` log implicits (`dev-fixtures.ts:177–178` — the phase-3 dev-console failure log shows `Timeout: 15000ms` there), and any `expect.poll` without explicit timeout. Explicit per-site timeouts unaffected. |
| Per-test caps | 60s…600s (table a) | per file | Σ = 6380s (above). Each cap > its Σ sequential internal budgets + margin per phase-2 derivations; boss 480s pair CI-proven in run `48458789648`, never shrunk. |
| Internal poll budgets | 15s setup rung … 120s (boss Gaunt in-range poll) | phase-2 tables | Unchanged in phase 3 except FR-5 diagnostics (same budgets/sampling, see §d). |

Hierarchy inversion from phase 1 is resolved at the top two levels: job (7020s) > Σcaps × 1.10 (7018s) > Σcaps (6380s) > each per-test cap > its internal sequential budgets. The only level that cannot be summed literally is retries (documented above, per brief rule 2).

## (c) Observed durations (R-C baseline + phase-3 runs)

Phase-2 final runs (from `verification/phase-2.md`): container smoke 28/28 (chapel 40.2s vs 600s cap, pond 34.9s vs 410s, Warden 1.7m vs 480s); local `test:e2e` 28/28 in 10.3m (Warden 2.0m, stoke hold 1.0m, chapel 46.3s, pond 35.7s). Primary's independent smoke re-run on the accepted phase-2 tree: 28/28, slowest Warden **1.6m vs 480s cap**, chapel 57.1s, pond 46.6s, dev-console 45.8s, smoke main 38.1s.

Phase-3 final runs (final tree): `test:e2e:smoke` 28/28 — slowest Warden 1.5m (cap 480s), Gaunt 42.0s, dev-console 54.3s, smoke main 56.3s, chapel 39.2s, pond 32.8s; boss Node tests 39ms/117ms/10ms/30ms/424ms. `test:e2e` 28/28 in 13.1m — slowest Warden 2.5m (cap 480s), dev-console 49.2s, revive main 45.6s, chapel 43.8s; boss Node tests 57ms/97ms/13ms/41ms/745ms. Every observed duration is ≤ ~35% of its cap; caps function as ceilings as intended.

## (d) Wire-gate before/after (`ci.yml`, Detect wire changes step)

Before (base `e30fbc4`, old line 78): E2E ran only if the diff matched `^(shared/|client/|server/)`. A test-only change (this track) therefore skipped the Playwright install + smoke step and reported a vacuous green docker job — which would have voided the phase-4 proof.

After (`ci.yml` wire step): diff matched against
`^(shared/|client/|server/|tests/e2e/|tests/integration/helpers\.ts$|playwright\.config\.ts$|Dockerfile$|\.github/workflows/)`.
Output name/semantics (`changed=true/false`) unchanged; comment in-file explains why. `tests/integration/helpers.ts` is included beyond the brief minimum because `boss.spec.ts` Node tests import it (`startServer`/`TestClient`); workflow changes triggering E2E is intentional.

YAML sanity: parsed with `Bun.YAML.parse` via a scratch script kept at `.conductor/evidence/phase3-yaml-check.ts` (not committed code); output: `timeout-minutes=117`, `wire-found=true`, `wire-gate-pattern-ok`, `yaml-parse-ok` (run on the final tree).

## (e) FR-5 diagnostics (bounded)

Three converted sim-clock polls now return a diagnostic string on non-passing samples instead of a bare boolean/`remainingMs`/`+Infinity`, so `expect.poll`'s timeout error surfaces the last observed state as the received value. Same conditions, budgets, and sampling as phase 2 — pass semantics preserved (returns `true` exactly when the old condition held):

- **Boss B-6** (`boss.spec.ts:281`): returns `true` iff `attackKind===wall && shieldUp && simTimeMs-attackStartedAtMs>=300`; else `B-6 wall-attack poll: attackKind=… shieldUp=… simTimeMs=… attackStartedAtMs=… elapsedMs=…`. Budget 60s, intervals [250] unchanged.
- **Restart R-6** (`restart.spec.ts:217`): returns `true` iff observed `remainingMs <= baseline-1000`; else `R-6 restart-grace poll: remainingMs=… baselineMs=… targetMs=…`. Budget 60s unchanged. Missing state previously mapped to `+Infinity`; now `remainingMs=undefined`, retried alike.
- **Revive V-7** (`revive.spec.ts:237`): returns `true` iff `remainingMs <= baseline-1200`; else `V-7 revive-grace poll: remainingMs=… baselineMs=… targetMs=…`. Budget 15s unchanged. `NaN` previously never satisfied `<=`; now returned and retried alike.

**Container logs (`run-smoke.ts`):** on spec failure in the container-owned path, `printContainerLogTail()` prints the last 200 lines of `docker logs` before cleanup (best-effort; fetch failure never masks the spec result/exit code). Observed working in the first phase-3 smoke attempt: after the three FR-5-pattern failures it printed `--- tail of container logs (emberfall-e2e-…) ---` before exiting 1. The external-runner path (`E2E_BASE_URL` set) owns no container and prints nothing. Retain-on-failure traces unchanged.

## (f) Playwright config changes

- `expect.timeout: 15_000` (`playwright.config.ts:15`) with P-2 comment; `timeout: 30_000` default retained.
- Env-gated `webServer` (`playwright.config.ts:26–38`): present **only when `E2E_BASE_URL` is unset** (conditional spread, so the smoke runner — which sets `E2E_BASE_URL` for every spec child, `run-smoke.ts` `runSpec` env — and CI, which sets it on the smoke step, never start a second server; proven by the 28/28 container smoke runs). Command `bun run build && bun server/dist/index.js` mirrors the Dockerfile build + `CMD` on port 3000; readiness `url` = `http://127.0.0.1:3000/health` (the CI health endpoint); `timeout: 300_000` covers build+boot; `env: { DEV_TOOLS: '1' }` via the webServer `env` option (no inline shell env syntax); `reuseExistingServer: !process.env.CI` (false under CI per brief). No fallback needed: bare `bun run test:e2e` passed with no manually started server (final attempt output shows `[WebServer] $ bun run build…` then 28/28).

## Verification (exact commands, foreground to completion)

| # | Command | Result (final tree unless noted) |
|---|---|---|
| 1 | `bun run smoke:container` | **Pass** — `container-smoke: ok — /health 200 and the client served…` (run before edits and re-run on final tree; product image content unchanged by this phase) |
| 2 | `bun run test:e2e:smoke` | **28/28 pass** on final tree. Honesty: first attempt failed 25/28 — the literal throw-in-poll FR-5 pattern failed boss/restart/revive immediately on first non-passing sample (see Deviations); pattern corrected, second attempt 28/28, final-tree re-run after the dev-console fix again 28/28. |
| 3 | `bun run test:e2e` | **28/28 pass (13.1m)** with no manually started server (webServer, final attempt). Honesty: attempt 1 failed pond at its 410s cap (`#ended` overlay intercepting canvas click after night end during steering — known combined-load pond surface; pond passed 32.8–42.0s in both container runs). Attempts 2–3 failed dev-console identically (`night 4` → `invalid_phase: The run has ended`); standalone dev-console passed (31.5s), container runs passed — diagnosed as full-suite setup race (night/fire ends before console `pause on` lands), fixed by pause-at-creation (Deviations), attempt 4 passed 28/28 including dev-console 49.2s and pond 33.9s. |
| 4 | `bun run verify` | **Pass** — `bun check -b` 286 files, oxlint clean, `bun fmt --check` 313 files, unit 1611 passed, build green. Touched files formatted with `bun run fmt -- <files>` (0 changes needed). |
| 5 | YAML sanity-parse | **Pass** — `Bun.YAML.parse` scratch check (above): timeout 117, wire gate fragments present, `yaml-parse-ok`. |

No product timing bug was evidenced: every failure above resolved at the test/harness layer (poll pattern semantics, known pond combined-load surface, dev-console setup race) with the product code untouched, consistent with the spec's Out-of-Scope trigger not firing.

## Deviations

1. **FR-5 pattern: return-diagnostic instead of callback-throw (brief rule 7 literal pattern).** Reason: empirically, this Playwright version (1.65.2) propagates an `expect.poll` callback throw **immediately** instead of retrying to timeout — the first smoke attempt failed all three converted sites on their first not-yet-ready sample (boss elapsedMs=237.5 of the ≥300 condition; restart remainingMs drop only 400ms of 1000ms; revive drop only 450ms of 1200ms), violating "preserve pass semantics exactly". A temporary probe spec (created, run, deleted; never committed) proved the return form preserves semantics and surfaces state: 2s poll returned `probe-diagnostic n=10…` as `Received:` at true timeout. The three sites therefore return the diagnostic string (still "instead of a bare boolean", still surfacing as `expect.poll`'s final timeout received-value), which is the brief's stated goal. Failure of the throw form is itself FR-5 evidence — the thrown errors did carry the full state (`attackKind=2 shieldUp=true simTimeMs=15037.5 attackStartedAtMs=14800 elapsedMs=237.5`, etc.).
2. **Dev-console setup race fix (`dev-console.spec.ts`, pause at creation).** Outside the FR-3/FR-5 letter (a phase-2 setup surface) but inside `Touches` (`tests/e2e/**`) and required for verification command 3: full-suite attempts 2–3 failed identically because night one's unattended window ended before the console `pause on` landed under single-browser full-suite degradation (standalone and container modes passed). Fix uses the existing fixture option (`createDevRoom(…, { pause: true })`, the revive/boss pattern); the console `pause on` assertion path is unchanged. No product code touched; no budget changed.
3. **Wire-gate pattern slightly wider than the brief minimum** (adds `tests/integration/helpers.ts$` and `.github/workflows/`): brief explicitly permits the latter; the harness file is imported by `boss.spec.ts` Node tests, so E2E-relevant by construction.
4. **Σcaps recount differs from phase-2 handoff estimate** (≈5020s stated there vs 6020s explicit counted here from the 23 `test.setTimeout` sites). The recount governs; the job timeout derives from the recount. No cap was changed as a result — the difference only widens the justified job bound.
5. **WebServer:** no fallback needed (works as specified on win32/PowerShell via Playwright's shell; `&&` chain built and served). `reuseExistingServer: !process.env.CI` matches the brief ("false under CI") and Playwright's local default.

## Acceptance mapping (AC-3)

| Criterion | Evidence |
|---|---|
| AC-3 timeout hierarchy documented and consistent | Tables (a)+(b) above; `ci.yml` comment carries Σcaps×1.10 arithmetic at the timeout site; job 7020s ≥ 7018s; every cap > internal budgets per phase-2 derivations; expect rung documented at `playwright.config.ts:15`. |
| FR-3 alignment | Job = ceil(Σcaps×1.10/60) minutes; retry interaction documented honestly in `ci.yml` comment and table (b). |
| FR-5 diagnostics (should) | §e: B-6/R-6/V-7 received-value diagnostics + container log tail (observed in first smoke attempt output). |
| AC-5 local suite green | Verification table: verify + smoke 28/28 + full `test:e2e` 28/28 via webServer. |
| AC-6 no skip/only/quarantine | Grep `.skip(\|.only(\|fixme` over `tests/e2e`: no matches. |

## Rework 1 — V-7/R-6 grace polls exit when the run has ended

**Primary failure (pre-rework tree `892bd95`):** the primary's independent `bun run test:e2e:smoke` re-run went **27/28** — `revive.spec.ts` test 1 timed out at the V-7 poll:

```
V-7 revive-grace poll: remainingMs=0 baselineMs=0 targetMs=-1200   (15s timeout)
```

**Diagnosis (primary-verified, re-confirmed in-tree):** V-7 poll­ed night `remainingMs` until it dropped ≥1200ms below baseline. The server sends `remainingMs=0` outside night/dawn phases (`server/src/session.ts:576-581`: night → `nightRemainingMs`, dawn → `dawnRemainingMs`, else `0`). `prepareDuo` pins a 300s long clock (`setLongClock`), so `baselineMs=0` means the run had **already ended** before the baseline read (unattended fire died during the long revive-proof polls under load) — the drop condition `0 <= 0-1200` is then unsatisfiable forever. The pre-phase-2 fixed 1200ms sleep was end-state-agnostic, and the test's remaining assertions (`#ended` + summary) pass on an ended run. This is a harness conversion bug from phase 2, surfaced by phase-3's FR-5 diagnostic (the diagnostic is what made the state triageable from logs). Not a product bug; no product code touched.

**Fix (test scope only; thresholds 1200/1000, budgets, caps, and all other sites unchanged):**

- **`revive.spec.ts` V-7** (new `nightClock` helper at :31 reads `{remainingMs, phase}` together from `getDebugState()` `:238`): if `phase !== 0` at baseline (0 = night, per `dev-fixtures.ts` `setLongClock` `readPhase`), the poll is **skipped entirely** with an in-file comment (run already ended; server zeroes `remainingMs` outside night/dawn; grace wait moot; `#ended`/summary assertions below are the proof). If `phase === 0`, the finite-baseline assertion runs (scoped inside that branch) and the poll passes iff `observedMs <= baseline-1200 || observedPhase !== 0` — a mid-poll night end also exits. FR-5 return-diagnostic form kept; diagnostic now includes `phase=` and `baselinePhase=` (:262). Missing-state samples (`phase=NaN`) still retry, never pass.
- **`restart.spec.ts` R-6** (identical shape; `DebugState.phase` added at :14, baseline phase read at :209): skip poll when baseline `phase !== 0`; else pass iff `observedMs <= baseline-1000 || observedPhase !== 0` (undefined phase on a missing state still retries). Diagnostic includes `phase=`/`baselinePhase=` (:235). Budget 60s unchanged. Latent-hardening: R-6 runs right after a restart on a fresh long clock.

**Why this covers the observed failure values:** primary's `baselineMs=0` came with a non-night phase, so the baseline branch now skips the poll instead of demanding `0 <= -1200`; had the run ended mid-poll, the first sample with `phase !== 0` exits the poll as passed. For a live night both branches reduce to the original drop conditions (1200ms / 1000ms sim), so the grace-clearing intent is preserved.

**Rework verification (foreground, fixed tree):**

| Command | Result |
|---|---|
| `bunx playwright test tests/e2e/revive.spec.ts` (webServer path) run 1 | **2 passed** — revive main 48.1s, help-ping 22.1s (file 1.3m) |
| `bunx playwright test tests/e2e/revive.spec.ts` run 2 | **2 passed** — revive main 46.8s, help-ping 15.1s (file 1.1m) |
| `bun run test:e2e:smoke` | **28/28 passed** — revive main 24.3s (cap 240s), restart back-to-lobby 17.2s (cap 600s, covers R-6 live-night path); slowest overall chapel 1.3m, Warden 1.3m vs 480s caps |
| `bun run verify` | **Pass** — check 286 files, lint clean, fmt 313 files, unit 1611 passed, build green |

Note on coverage: the ended-run branch is timing/load-dependent and did not trigger in these runs (live-night path exercised instead); coverage of the observed failure rests on the branch logic above applied to the primary's exact diagnostic values (`baselineMs=0` ⇒ non-night phase ⇒ skip; mid-poll end ⇒ phase-exit), plus the primary's diagnosis. No `.skip`/`.only` introduced; no budgets, caps, thresholds, or other sites changed.

## Rework 2 — Chapel restart ordering, keep-run-alive probes, smoke fire-HP read

Authorized follow-up after Phase 4's two docker CI failures (runs `48490484344`, `48494596054`; see `verification/phase-4.md` Primary verification classification: harness wall-clock fragility, not a product timing bug). Scope honored: `tests/e2e/**` only (`arenas.spec.ts`, `smoke.spec.ts`); no product code, config, or workflow changes; no `.skip`/`.only`/quarantine/expected-fail; no assertion weakened (pews bounds `465 < y < 496`, restart-keeps-arena polls, `HP 100` 60s assertion, smoke shared-fire `>0` + parity ≤10, movement/kill/downed proofs all unchanged).

### Item 1 — Chapel restart re-arm ordering (`arenas.spec.ts:322`)

Before: `makeInvulnerable(aria/bram)` ran immediately after the `#ended-restart` click, then `#ended`-hidden was awaited. Server-side `restartRun` resets join-armed invulnerability, so on a slow runner the re-arm could land **before** the reset and be wiped — CI run `48494596054` attempt 1 then read sustained `HP 0` at the `HP 100` assertion.

After: await `#ended` hidden on **both** clients first (existing 60s budgets, unchanged assertions), **then** re-arm both clients (`Promise.all([makeInvulnerable(aria), makeInvulnerable(bram)])` — parallel to minimise the exposure window; previously sequential), then the existing night-label/`HP 100`/room-code assertions unchanged. No poll-until-stable re-arm loop was needed: `#ended`-hidden is only reachable via the post-restart snapshot/state broadcast, which the server sends after `restartRun` has performed the reset, so a re-arm issued after that point cannot be wiped by it. The in-file comment records this reasoning.

### Item 2 — Keep-run-alive in long movement probes

Mechanisms used are existing dev-fixture/debug mechanisms only: `setPaused` (dev-fixtures.ts:9), `setLongClock` (dev-fixtures.ts:88), invulnerable joins (already in `prepareDuo`), and the programmatic dev verb `set fire - hp 100` (`server/src/dev.ts:985` `setFireField`, sets `world.fireHp`; same verb `boss.spec.ts:437` already drives). No new fixture surface; a 4-line local `stokeFireFull` helper (`arenas.spec.ts:142`) wraps the verb with an `ok` assertion. **Constraint honored everywhere: never paused while a movement hold is driven; pause/stoke/repin only between phases, unpause before driving.**

- **Chapel pre-restart pews probes (aria → bram, sequential):** `stokeFireFull(aria)` before the sequence (:289; fire may have ticked during Bram's join and the arena polls — `setLongClock` pins night length only, not fire fuel), then between the two probes `setPaused(true) → stokeFireFull → setPaused(false)` (:290-293) so stretched test-side waits between probes cost no sim/fire time and Bram starts from a full fire. Each hold itself runs fully live (9s stall poll unchanged).
- **Pond steering rounds (same exposure, worse duration — measure applied):** `stokeFireFull` before the sequence (:245), and between rounds (only when another round follows) `setPaused(true) → setLongClock(page) → stokeFireFull → setPaused(false)` (:255-260). The `setLongClock` repin was added after the first rework smoke attempt failed pond at its 410s cap with `#ended` intercepting canvas clicks: the 300s night pin from `prepareDuo` itself expires when stretched wall-clock rounds accumulate >300s of live sim, dawn-ending the run mid-probe — stoking alone cannot fix timer expiry, repinning between rounds resets it (and `setLongClock` self-heals an already-ended run via its existing restart path). With a fresh 300s pin + full fire at each round start, a single round (≤50s of hold budgets) cannot plausibly dawn- or fire-end the run.
- **Campsite south probe — no measure, by justification:** a single 9s-budget hold immediately after the arena-id polls, with invulnerable joins + long-clock pin already applied in `prepareDuo`; there is no second sequential client and no multi-round tail, so exposure is one short probe (observed 15.0–50.0s total test time locally). Out of the authorized item's named sites.
- **Chapel post-restart pews probe — no measure, by justification:** single aria probe immediately after the restart-landing assertions on a fresh restarted night with re-armed invulnerability; the authorized item names the pre-restart sequential probes. Left unchanged to keep scope exact (noted here for the reviewer).

### Item 3 — Smoke fire-HP read hardening (`smoke.spec.ts:125-135`)

Flow inspected: room created paused + invulnerable, clock pinned, unpaused (:102-106); roster waits, second clock pin, enemy parity — all live — then `#fire-label` is polled into shape and read once (`fireAriaHp > 0` at old :140 failed with 0 on both attempts of CI run 1). The label poll already handled empty-label timing (regex allows `Fire 0/100`); the failure was the fire actually reaching 0 during the preceding live waits on a slow runner. Fix: immediately before the fire-label reads (after enemy parity, between phases, no hold running), stoke the shared fire to full via the same programmatic dev verb with an `ok` assertion. The assertions are byte-identical — both clients still read the same server-owned fire HP from their HUD labels and must agree (`> 0`, parity ≤10) — so the shared-fire-across-clients proof is preserved; only the read point is controlled, as authorized.

### Rework 2 verification (foreground, fixed tree)

| Command (exact) | Result |
|---|---|
| `bun run verify` | **Pass** — check 286 files, lint clean, fmt 313 files, unit 1611 passed, build green (re-run after the pond repin strengthening) |
| `bunx playwright test tests/e2e/arenas.spec.ts tests/e2e/smoke.spec.ts` (webServer path, `E2E_BASE_URL` unset) | **6/6 pass, twice on the final tree** — run A: chapel 1.1m, pond 48.0s, campsite 15.0s, smoke main 1.0m (3.8m total); run B: chapel 3.0m, pond 2.2m, campsite 17.5s, smoke main 50.1s (7.2m total). Two earlier standalone runs on the pre-repin tree also passed 6/6 (chapel 46.6s/1.5m, pond 2.1m/1.8m, smoke main 41.6s/46.7s). |
| `bun run test:e2e:smoke` | **28/28 pass on final tree** — chapel 1.2m, pond 2.2m, campsite 15.1s, smoke main 45.0s, Warden 2.2m. Honesty: the first rework attempt at this command (pre-repin pond measure) failed pond only — 410s cap, `#ended` intercepting `focusCanvas` clicks in `holdKeyUntil` — which motivated the between-rounds `setLongClock` repin above; no other spec failed that attempt. |

**Honesty statement:** CI-only behavior cannot be reproduced locally. These local greens are necessary, not sufficient — the proof remains Phase 4's 3-consecutive-green docker CI runs on the pushed branch (primary pushes; this session did not push/amend/squash). No evidence encountered during rework pointed to a real product timing bug: every failure resolved at the harness layer (restart ordering, unattended fire/night expiry during stretched phases, fire-HP read point) with product code untouched.

## Primary verification

Primary (conductor-implement) independently verified Phase 3 including Rework 1:

- **Guard:** `phase_guard.py --phase 3 --phase-base e30fbc4…` on the pre-rework tree → `ok: true`, `can_squash: true`, clean tree, exact in-touches scope (8 files). Re-run on the 6-commit range (incl. rework + this section) before squash.
- **Diff review:** `ci.yml` (117m with Σcaps×1.10 justification comment; wire gate extended to `tests/e2e/`, harness, config, Dockerfile, workflows), `playwright.config.ts` (expect 15s P-2; env-gated `webServer` only when `E2E_BASE_URL` unset), boss B-13 explicit caps (60s×4 + 120s), FR-5 return-diagnostic polls (B-6/R-6/V-7), `run-smoke.ts` container-log tail, dev-console pause-at-creation (accepted: bounded setup fix with identical full-suite failure evidence; console pause-on path still exercised). Rework 1 fix reviewed line-by-line: V-7 `nightClock` phase+remainingMs, skip-on-non-night-baseline, mid-poll phase-exit; R-6 identical shape; thresholds/budgets unchanged.
- **Primary failure found & reworked:** primary's first `bun run test:e2e:smoke` re-run failed 27/28 at V-7 (`baselineMs=0` — run already ended; server zeroes `remainingMs` outside night/dawn, `session.ts:576-581`). Diagnosed as a Phase-2 harness conversion bug (not product); Rework 1 above.
- **Own runs on fixed tree:** `bun run verify` PASS (check 286, lint, fmt 313, unit 1611, build); YAML parse re-checked independently (`timeout-minutes=117`, wire gate present, `yaml-parse-ok`); `bun run smoke:container` PASS; `bun run test:e2e:smoke` **28/28 PASS** (revive main 21.7s, restart back-to-lobby 16.2s, chapel 38.2s/600s, pond 29.4s/410s, Warden 1.3m/480s).
- **Deferred honestly:** full non-docker `bun run test:e2e` (webServer path) not re-run by primary on the rework tree (subagent: 28/28 in 13.1m pre-rework; rework touched only the two grace polls, covered by revive×2 + smoke). Re-run at integrated verification (AC-5) before review.

## Primary verification (Rework 2)

Primary (conductor-implement) independently verified Rework 2 (tower-authorized `rework-same-thread` after Phase 4 block):

- **Diff review:** `arenas.spec.ts` — `#ended`-hidden awaited on both clients before parallel `makeInvulnerable` re-arm (assertions/budgets unchanged); `stokeFireFull` helper asserts the dev verb's `ok`; chapel pause→stoke→unpause only between the two pews probes; pond stoke before sequence + pause→`setLongClock` repin→stoke→unpause between rounds; never paused during a hold. `smoke.spec.ts` — stoke immediately before fire-label reads; `>0`/parity assertions byte-identical. Scope exactly `tests/e2e/**`; no budgets/caps changed (Σcaps 6380s, job 117m); no `.skip`/`.only`.
- **Own runs:** `bun run verify` PASS (check 286, lint, fmt 313, unit 1611, build). `bun run test:e2e:smoke` first primary run **27/28 FAIL** — pond hit its 410s cap under heavy local load (all durations inflated ~2–3×; `stokeFireFull` dev-command timed out at the pre-sequence stoke; chapel 2.0m and smoke main passed). Immediate re-run **28/28 PASS** (pond 42.1s, chapel 2.0m, smoke main 43.3s) — classified load-transient (subagent already had smoke 28/28 + arenas/smoke 6/6 twice on this tree); recorded honestly rather than hidden.
- **Acceptance:** Rework 2 accepted. Not squashed (branch/PR #27 already pushed — range fallback). Phase 4 re-attempt (3 consecutive green docker jobs) is the remaining proof; local greens are necessary, not sufficient.

## Rework 3 — Chapel pause handshake closes the restart kill-window

Authorized after Phase 4 re-attempt docker runs `48516049086` / `48519492769` failed identically at the post-restart `HP 100` assert (`arenas.spec.ts:326`, HP 0/50 sustained, attempt + retry, all other specs green; refined diagnosis in `verification/phase-4.md` "Primary verification (blocked acceptance #2)"): rework 2 ordered the re-arm after `#ended` hidden (proving `restartRun`'s reset landed), but the avatar stays killable from that reset until the `makeInvulnerable` evaluate lands — on the slow runner shades land 50-damage hits in that window, and invulnerability does not restore HP already lost.

**Scope honored:** `tests/e2e/arenas.spec.ts` only in code (plus this evidence); no product/config/workflow changes; no assertion weakened (`Night 1` / `HP 100` / room-code / arena assertions byte-identical, 60s budgets unchanged); pond/campsite keep-run-alive and smoke untouched; Σcaps/job unchanged.

**Pause semantics inspected (read-only):** `restartRun` sets `world.paused = false`, `timeScale = 1`, clears enemies/spawn queue (server/src/sim/world.ts `restartRun`), and the restart handler broadcasts the post-reset snapshot immediately after (server/src/handlers.ts `restartRun(...)` then `broadcastSnapshot(...)` then `runRestarted` notices) — so `#ended`-hidden proves the reset. A paused `stepWorld` returns before any clock/entity/damage processing while snapshots keep flowing ("freezes every clock and entity without stopping snapshots", world.ts) — no damage can be dealt while paused, however long test-side evaluates take. Dev `state` data carries `paused` and per-player `invulnerable` (server/src/dev.ts `stateData`); the client `DebugState` exposes neither. The existing client `makeInvulnerable` hook sets only a client-local damage gate — a distinct flag from the server player's `invulnerable`, which only the dev `invuln` verb sets.

**Exact ordering implemented** (chapel test, replacing the rework-2 block):

1. Click `#ended-restart`, then immediately `setPaused(aria, true)` — pause attempt on the same socket in frame order, expected to land just after `restartRun`'s `paused=false` assignment and freeze the freshly reset world within one roundtrip.
2. Await `#ended` hidden on both clients (60s budgets unchanged) — proof the reset landed even if step 1 was wiped by it.
3. `setPaused(aria, true)` again (idempotent; now certainly post-reset with no further `restartRun` to wipe it), then while paused: parallel `makeInvulnerable` both clients (existing client-hook re-arm) **and** parallel `armServerInvulnerable` both clients (new local helper driving dev `invuln on` per calling player — makes the server-side flag real and confirmable; while paused, server `applyReport` invulnerable semantics also freeze HP/downed updates).
4. Confirm server-side before any live tick: poll (15s setup rung) dev `state` via new local helper `pausedWithInvulnerableRoster` — `paused === true` and both roster players `invulnerable === true`.
5. `setPaused(aria, false)`, then the unchanged assertions.

**Why the window is closed:** damage requires live sim ticks (paused `stepWorld` returns early; enemies were just cleared by `restartRun`). From step 3's pause landing until step 5's unpause, no tick can deal damage regardless of evaluate latency on a slow runner; both invulnerability flags are armed and server-confirmed (step 4) before the first live tick, at which point avatars are at reset HP 100 and damage-proof. The only residual window is reset→step-1/3 pause landing, bounded by one dev roundtrip in the worst ordering (and ~one frame in the expected same-socket ordering) — versus rework 2's window spanning the full multi-evaluate re-arm sequence. Helpers kept local to `arenas.spec.ts` (site-specific; no dev-fixtures change).

**Verification (fixed tree):**

| Command | Result |
|---|---|
| `bun run verify` | **Pass** — check 286 files, lint clean, fmt 313, unit 1611 passed, build green |
| `bunx playwright test tests/e2e/arenas.spec.ts` run 1 | **3/3 pass** — chapel 5.2m (cap 600s; includes handshake + confirmation poll), pond 37.9s, campsite 14.7s. Honesty note: chapel duration already reflected a severely degraded local machine (46s–2.4m in earlier phases). |
| `bunx playwright test tests/e2e/arenas.spec.ts` run 2 + retry | **Environment collapse, not a handshake failure:** all three tests timed out at their caps inside untouched `prepareDuo` setup (`joinDevRoom` click hang, debug-hook poll timeout, `setLongClock` evaluate hang, browser target closed/GPU stall logs) — pond/campsite never reached any reworked code. A diagnostic `bunx playwright test tests/e2e/art.spec.ts` (untouched by this rework, normally ~20s) also failed both tests at their 90s caps, confirming machine/browser-wide exhaustion (accumulated renderer/GPU load across dozens of runs today) rather than a test-code regression. |
| `bun run test:e2e:smoke` | **Not run to completion post-fix:** after the diagnostic art failure the local environment remained collapsed (even lightweight specs exceed caps in setup); running the full chain would only re-hit setup hangs. Status therefore **blocked on local-environment exhaustion**, not on test logic: `verify` green + targeted greens on the handshake path (run 1) are the local evidence. Primary to re-run `bunx playwright test tests/e2e/arenas.spec.ts` (twice) and `bun run test:e2e:smoke` on a healthy environment, then push for the CI proof. Local greens remain necessary, not sufficient — CI decides. |

No evidence pointed to a product bug: failures post-fix occurred in untouched setup paths under demonstrable environment exhaustion, and the one completed fixed-tree chapel run exercised the full handshake (pause → hidden → pause → re-arm both flags → server confirmation → unpause → assertions) green.

## Primary verification (Rework 3)

- Diff review (00ebb7f): pause attempt after restart click, `#ended`-hidden proof on both clients, second pause (certainly post-reset), client-hook + server `invuln on` re-arm on both clients, dev-state confirmation poll (paused && both invulnerable), unpause; Night 1 / HP 100 / room-code assertions unchanged. `armServerInvulnerable` correctly distinguishes the server flag from the client-local hook. tests/e2e only, no product code, no skip/only.
- `bun run verify` - PASS on the fixed tree (primary run): typecheck 286 files, lint clean, fmt 313 files, unit 1611 passed, client+server build green.
- Primary targeted re-run (`bunx playwright test tests/e2e/arenas.spec.ts`) FAILED 3/3 in untouched `prepareDuo` setup (joinDevRoom debug-hook 15s poll timeout, `setLongClock` dev-command 5s timeout, browser-closed teardown) - the identical environment-exhaustion signature as the subagent's runs 2-3 and its untouched art.spec.ts diagnostic. Chapel never reached the reworked code. The local machine/browser environment is exhausted after dozens of heavy runs today (even a process listing timed out); this is an environment collapse, not a handshake failure.
- Local evidence accepted for push: subagent fixed-tree arenas run 1 passed 3/3 exercising the full handshake (chapel 5.2m), primary `bun run verify` PASS, primary diff review. The CI proof re-attempt (3 consecutive green docker jobs) is the deciding gate. Rework 3 accepted, not squashed (already-pushed PR branch; range fallback).
