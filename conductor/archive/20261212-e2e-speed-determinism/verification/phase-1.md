# Phase 1 Verification — Smoke Hang Diagnosis and Fix

Track: `20261212-e2e-speed-determinism` · Phase 1 of 4
Branch: `t3/e2e-speed-determinism` · Base SHA: `781192535269015d3ed73117198784699faccc97`
Verification command: `bun run test:e2e:smoke` timed locally (AC-1)

## Reproduction (timed, live output)

Environment: Windows worktree, Docker 28.3.0 (daemon up), Bun 1.4.5, after
`bun install --frozen-lockfile`. Command: `bun run test:e2e:smoke` with
`E2E_BASE_URL` unset (local Docker path), run with live streamed output.

Result (pre-fix): **exit 0, all 29 tests in 11 specs passed — no spec hung.**
Total wall ≈ 15 minutes (sum of Playwright-reported durations 892s plus
image/container overhead), which crosses the reported >900s threshold while
every spec is visibly progressing in the list reporter.

Per-spec durations (pre-fix, sequential one-process-per-spec):

| Spec | Tests | Duration |
|---|---|---|
| arenas.spec.ts | 3 | 5.0m (2.6m + 1.7m + 41.3s) |
| art.spec.ts | 2 | 14.6s |
| audio.spec.ts | 2 | 30.0s |
| boss.spec.ts | 7 | 2.4m |
| dev-console.spec.ts | 1 | 32.3s |
| host.spec.ts | 2 | 38.9s |
| reconnect.spec.ts | 1 | 11.3s |
| restart.spec.ts | 3 | 2.0m |
| revive.spec.ts | 2 | 1.4m |
| smoke.spec.ts | 3 | 59.2s |
| stoke.spec.ts | 2 | 57.9s |

`smoke.spec.ts` alone is 59.2s, matching the "~60s" figure documented for the
2-client smoke spec in `conductor/workflow.md`.

## Root-cause classification

**Primary: harness/config scope bug.** `test:e2e:smoke` →
`tests/e2e/run-smoke.ts` globbed **all** `tests/e2e/*.spec.ts` and ran them
sequentially, so the "smoke" command actually ran the full 29-test suite
(~892s of test time locally). The dominant cost is real-time gameplay waits
in long specs (arenas 5.0m), not per-spec process overhead (seconds per spec)
and not build/port contention: the Docker image was warm/reused, the
container became healthy immediately, and ephemeral port publishing worked.
So the reported >900s "hang" is the full-suite duration presenting as a
hang, not a stuck process. Parallelizing would still leave arenas.spec.ts
alone at 5.0m > 2m, so the local default scope is the only lever that meets
AC-1 without touching other specs.

**Secondary: output buffering.** `buildImage` captured `docker build` output
and printed it only after the build finished, so a cold build showed minutes
of silence — indistinguishable from a hang.

**Secondary (environment fragility, found during repro):** in a fresh
worktree without `node_modules`, `bun x playwright` fetched an unpinned
`playwright@latest` into a temp bunx directory and every spec failed fast
with `ERR_MODULE_NOT_FOUND` for `@playwright/test` imported from
`playwright.config.ts`. This mode is fast-failing, not the >900s hang, but it
is misleading and version-unpinned.

**Not a product bug:** all 29 tests pass against unmodified
`server/src`/`client/src`/`shared/src` (NFR-1 upheld; no product code touched).

## CI path comparison

`.github/workflows/ci.yml` (docker job) starts its own container and runs
with `E2E_BASE_URL=http://127.0.0.1:3000`; `run-smoke.ts` then skips Docker
and runs every spec. The CI comment records ~7–10m full-suite wall time,
Σcaps=6380s across specs, and a 117m job timeout. Locally the same full
scope measured 892s of test time (~15m wall) on this workstation — same
scope, slower hardware. The spec's "~60s" figure matches `smoke.spec.ts`
alone (59.2s locally), not the full suite routed through this script.

## Fix applied (tests/e2e/run-smoke.ts only)

1. **Scope:** local Docker path (`E2E_BASE_URL` unset) now defaults to
   `tests/e2e/smoke.spec.ts` only. `E2E_ALL_SPECS=1` restores the full local
   suite. The external/CI path (`E2E_BASE_URL` set) still runs every spec,
   unchanged — no CI coverage removed.
2. **Fail-fast guard:** `ensurePlaywrightInstalled()` runs before any Docker
   or Playwright work and exits immediately with a `bun install` remedy when
   `node_modules/@playwright/test/cli.js` is missing, instead of letting
   `bun x playwright` fetch an unpinned temp copy.
3. **Live build output:** `docker build` is spawned with `stdio: 'inherit'`
   so cold-build progress and failures stream immediately.

No assertions were changed, nothing was skipped or quarantined in CI
(NFR-2), and `playwright.config.ts` / `smoke.spec.ts` needed no changes.

## Verification (post-fix timed runs)

- **Timed run** (`Measure-Command { bun run test:e2e:smoke }`, new image tag
  under the edited tree hash, all build layers cache hits, build output now
  streamed live): **TotalSeconds 65.12s** — under the 120s AC-1 budget
  including the Docker build step.
- **Plain warm run** (`bun run test:e2e:smoke`, existing image reused):
  only `tests/e2e/smoke.spec.ts` executed; 3 passed (48.0s + 8.3s + 4.1s;
  Playwright reported 1.0m). Output visible throughout.
- **`bun run verify`: PASS** — typecheck clean (286 files), oxlint clean,
  format check clean (313 files), 1611 unit tests passed, client+server
  build succeeded.
- **Cleanup:** `docker ps` after the runs shows no `emberfall-e2e-*`
  container from these runs. One pre-existing container
  (`emberfall-e2e-34264`, another worktree's image, ~1h old) predates this
  session and was left untouched.
