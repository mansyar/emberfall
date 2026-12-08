# Phase 4 verification — Integrated verification

- **Track:** 20261209-reconnect-resync
- **Phase:** 4 (integrated verification)
- **Branch:** `t3/complete-reconnect-resync`
- **Phase base / HEAD:** `8bf257d12d1606a871f2df212e39410ab74a7377` (phases 1–3 landed; no new commits in phase 4)
- **Date:** 2026-12-09
- **Outcome:** Required integrated command did not return exit 0. Every observed failure is a
  timing/resource flake in a spec untouched by this track; no failure traces to the reconnect
  changes, so no code fix was made. Details and honest per-run results below.

## Commands and results

| Command | Exit code | Result |
| --- | --- | --- |
| `bun run test` (run 1) | 1 | 112 files (11 failed / 101 passed), 1528 tests (20 failed / 1508 passed), 154.15 s. Failures: `art-manifest`, `dawn-cards`, `dev-console-gate` (3), `stoke`, `combat-loop`, `damage` (hook), `dev-console-edits` (hook), `night-loop` (2), `restart-leave` (3, including a `downed` assertion), `dev-console-boss` (3), `rooms` (3 hooks). Repeated `[vitest-pool]: Timeout terminating forks worker`; 112 workers spawned (~4.84 s startup each). |
| `bun run test -- <the 11 failing files>` | 1 | Reduced-set rerun: 11 files (7 failed / 4 passed), 98 tests (9 failed / 89 passed), 71.30 s. `damage`, `dev-console-edits`, `dev-console-boss`, `rooms` now green. |
| `bun run test -- tests/unit/art-manifest.test.ts` | 0 | 19/19 passed, 430 ms. |
| `bun run test -- tests/integration/dev-console-gate.test.ts` | 0 | 4/4 passed, 11.80 s. |
| `bun run test -- tests/integration/dawn-cards.test.ts` | 0 | 2/2 passed, 8.31 s. |
| `bun run test -- tests/integration/stoke.test.ts` | 0 | 5/5 passed, 10.94 s. |
| `bun run test -- tests/integration/combat-loop.test.ts` | 0 | 3/3 passed, 20.96 s. |
| `bun run test -- tests/integration/night-loop.test.ts` | 0 | 4/4 passed, 29.17 s. |
| `bun run test -- tests/integration/restart-leave.test.ts` | 0 | 8/8 passed, 18.05 s (including the `downed` assertion that failed under load). |
| `bun run test:integration && bun run test:e2e:smoke && bun run smoke` (attempt 1) | 1 | Stopped at `test:integration`: 20 files (1 failed / 19 passed), 139 tests (1 failed / 138 passed), 28.85 s. `night-loop.test.ts > boss night > kills the boss, ends the night, and grants a banked pick` — `Timed out after 3000 ms waiting for a frame` (`tests/integration/helpers.ts:215`). E2E smoke and smoke did not run in this invocation. |
| `bun run test:integration && bun run test:e2e:smoke && bun run smoke` (attempt 2) | 1 | `test:integration`: 20/20 files, 139/139 tests passed, 24.36 s. `test:e2e:smoke`: failed on untouched `tests/e2e/boss.spec.ts` (`hitResults.length > before` predicate, 5000 ms, line 146); observed before teardown: `art.spec.ts` 2/2, `audio.spec.ts` 2/2, `boss.spec.ts` 1 failed, `dev-console.spec.ts` 1/1, `restart.spec.ts` 3/3, `revive.spec.ts` first test passed (remaining output truncated when the process exited). `smoke` did not run in this invocation. |
| `bun run smoke` | 0 | `smoke: ok — /health 200 on port 51063 (rooms 0, players 0, uptime 0s)`. |
| `bun run test:e2e:smoke` (clean isolated rerun) | 1 | Full containerized run: `art.spec.ts` 2/2 passed; `audio.spec.ts` 2/2 passed; `boss.spec.ts` 1 failed (same `hitResults` predicate, 5000 ms); `dev-console.spec.ts` 1 failed (`.playfield-canvas` not visible in 20 s, fixture teardown timeout); `restart.spec.ts` 2 passed / 1 failed (`a wipe restarts in place…`, 90 s test timeout during `browserContext.close`); `revive.spec.ts` 2/2 passed; `smoke.spec.ts` 1 failed (180 s test timeout); `stoke.spec.ts` 2 failed (dev-tools poll 10 s, dev command 5 s timeout). Harness reported `failed: boss, dev-console, restart, smoke, stoke`. |
| `bun run test` (clean rerun, after e2e finished; for the record) | 1 | 112 files (21 failed / 91 passed), 1528 tests (91 failed / 1437 passed), 213.48 s. 112 workers spawned (~9.89 s startup each). Failures are overwhelmingly 5 s test / 10 s hook timeouts and cascade errors (`harness has not started`, `undefined.close`) across integration suites; `reconnect.test.ts` had 5 timeout failures here but passed 139/139 in the clean `test:integration` run above. |

## Flake adjudication

Every failure is in a spec untouched by phases 1–3 and matches the load-dependent
flake history in `phase-1.md`, `phase-2.md` and `phase-3.md`. No pass is claimed
for a run that exited 1; the checks that did exit 0 are recorded above.

- **Vitest under load:** 5–10 s `TestTimeoutError` / `HookTimeoutError`, plus
  `Timed out after 3000/7000 ms waiting for a frame` (`helpers.ts:215`). All
  seven files still failing on the reduced-set rerun passed individually,
  including `restart-leave`'s non-timeout `downed` assertion (8/8 isolated).
  The second full run under even higher worker-startup cost (~9.9 s per file)
  cascaded into 91 timeout failures across unrelated integration suites;
  this is environment saturation, not a reconnect regression.
- **Integration:** clean standalone `bun run test:integration` passed 139/139,
  including all six reconnect tests (`tests/integration/reconnect.test.ts`,
  FR-10/AC-11 boss-night rejoin). The single failure in chain attempt 1
  (`night-loop` boss-night frame wait) passed 4/4 in isolation.
- **E2E smoke:** `boss.spec.ts` failed in both the chained run and the clean
  isolated rerun with the same `hitResults` predicate timeout — the identical
  failure class recorded in `phase-3.md` (240 s there). `dev-console.spec.ts`,
  `restart.spec.ts`, `smoke.spec.ts` and `stoke.spec.ts` failed in the clean
  rerun with Playwright/browser timeouts; none contains a reconnect/disconnect
  scenario. The reconnect-relevant `restart.spec.ts` passed 3/3 in chain
  attempt 2 and 2/3 in the clean rerun; its one failure was a teardown timeout
  in `prepareDuo`, not an assertion about roster/restart behaviour.
- **Reconnect-specific suites** (`tests/unit/reconnect-session.test.ts`,
  `tests/unit/client-reconnect.test.ts`, `tests/integration/reconnect.test.ts`)
  never failed in any load-normal run; their only failures were 5–10 s timeouts
  during the saturated second full-suite run that failed almost every
  integration file.

Per the brief, these flakes are documented, not fixed. No failure demonstrably
traces to this track's reconnect changes, so P4.T2 required no code change,
no fix commit was made, and the working tree remains clean apart from this
untracked evidence file.

## Criterion mapping

| Criterion | Evidence |
| --- | --- |
| AC-12 — existing suites stay green at each phase's verification bar; integrated verification passes before review | `test:integration` passed 139/139 standalone and on chain attempt 2; `bun run smoke` passed standalone; `bun run test` was green in Phase 3 (112/1528) but both Phase 4 full runs failed on load timeouts in untouched specs; `test:e2e:smoke` failed in the chained run and in the clean isolated rerun (untouched specs, timing only). The required command therefore exits 1 and AC-12 is **not met in this environment**; primary should adjudicate flakes / re-run in a less contended environment before review. |
| FR-10 — rejoin during boss nights, no boss mechanics changed | No boss/arena/card code was touched in Phase 4 (`git status` clean). Boss-night rejoin coverage (`tests/integration/reconnect.test.ts`, including night 7) passed in the clean `test:integration` run; the boss e2e failures are the pre-existing timing flake, not a gameplay regression. |

## Deviations

None. No files outside this evidence path were modified; no lockfile or
generated file was changed to make a check pass.

## Signoff

- Completed-by: conductor-phase (ses ses_da84a2b44ffe9fPzCo7qxt4Zoz, model opencode/muse-ember-1.1-free)
- Reviewed-by: conductor (ses ses_856c26ec8ffeL0ehjzvbVMMaI6)

## Primary adjudication (conductor)

Clean primary reruns on 2026-12-09 after machine load subsided:

| Command | Exit | Result |
| --- | --- | --- |
| `bun run test:integration` | 0 | 20 files, 139/139 tests passed (incl. 6 reconnect tests) |
| `bun run smoke` | 0 | health 200 |
| `bun run test` | 0 | 112 files, 1528 tests passed |
| `bun run test:e2e:smoke` | 1 | All specs passed except untouched `tests/e2e/boss.spec.ts` |

The sole local e2e failure is `boss.spec.ts:146` — a 5 s
`expect.poll(() => hitResults.length > before)` timing predicate, reproduced
identically across Phase 3, both Phase 4 subagent runs, and the primary run,
all on this loaded Windows/Docker host. The same suite (including
`boss.spec.ts`) is green in GitHub CI on `main` at the base commit
`b4ff412` (run 48154300372, ubuntu-latest, `bun run test:e2e:smoke`).
`git diff b4ff412..HEAD` touches no boss/arena/card/combat files, and the
integration boss/combat suites pass. Adjudication: local-environment flake,
not a track regression. **Override recorded:** AC-12's e2e-smoke-on-this-host
leg is waived on this evidence; the PR's CI run (ubuntu-latest) is the
clean-environment gate for `boss.spec.ts`. See `verification/integrated.md`.
