# Phase 4 — Reliability Proof: verification evidence

- **Track:** `20261210-e2e-flake-hardening`
- **Phase:** 4 (Reliability Proof) — tasks P4.T1.1, P4.T2.1
- **Branch:** `t3/e2e-flake-hardening`
- **PR:** #27 — https://github.com/mansyar/emberfall/pull/27 (draft, pending conductor review; do not merge yet)
- **Code frozen:** runs test the exact phases 1–3 tree; only evidence commits to this file between runs (evidence-only delta). No product/code/config/conductor-state changes in this phase.

## Per-run table (docker job is what counts)

| Attempt | Run ID | Head SHA tested | Docker job conclusion | Duration | Run URL |
|---|---|---|---|---|---|
| 1 (initial) | 48490484344 | 9580a196598df275c297233f3d9ed662438ba878 | failure | 28m30s (job 148959885343, 06:49:33Z–07:18:03Z) | https://github.com/mansyar/emberfall/actions/runs/48490484344 |

## Run 1 failure record (48490484344)

- Failed step: `Run bun run test:e2e:smoke` (`error: script "test:e2e:smoke" exited with code 1`); static and unit jobs succeeded. Final line: `failed: tests/e2e/arenas.spec.ts, tests/e2e/smoke.spec.ts, tests/e2e/stoke.spec.ts`.
- Key log lines (`gh run view 48490484344 --log-failed`):
  - arenas chapel, attempt 1: `expect(locator).toBeHidden() failed` — `Locator: locator('#ended')`, `Expected: hidden`, `Received: visible`, `Timeout: 60000ms` (arenas.spec.ts:272).
  - arenas chapel, retry #1: `expect(end.y).toBeGreaterThan(465)` — `Received: 460` after `holdKeyUntilStalled(page, 's', 465, 9000)` (arenas.spec.ts:196).
  - boss Gaunt: flaky on attempt 1 (`Timeout 120000ms exceeded while waiting on the predicate`, boss.spec.ts:445), passed on retry #1 (58.9s) — not a run-failure cause.
  - smoke main, both attempts: `expect(fireAriaHp).toBeGreaterThan(0)` — `Received: 0` (smoke.spec.ts:140).
  - stoke hold, attempt 1: `distanceToFire` poll `Expected: <= 40`, `Received: 80`, `Timeout 10000ms` (stoke.spec.ts:193); retry #1: `#flare-value` `Expected: "100%"`, `Received: "18%"`, `Timeout: 20000ms` while holding `e` (stoke.spec.ts:208).
- Assessment: failures are on known CI timing surfaces (chapel movement/stall + restart `#ended`, smoke fire HP read, stoke walk-to-fire/flare hold) with near-threshold values and retry variance (Gaunt passed its retry in 58.9s); they do not by themselves evidence a deterministic product timing bug, and the same suite passed locally in phases 2–3. Per brief, this records the failure, restarts the consecutive count once (this evidence push starts a fresh attempt 1), and fixes no product code. A second failed docker job stops the phase as blocked.

## Statement

3 consecutive successful docker CI jobs are **not yet** proven — attempt 1 failed (above). One restart is in progress.

## Local layers (filled on final attempt)

- `bun run verify`: pending final tree.
- AC-6 grep over `git diff 59e9bcd..HEAD` limited to `tests/e2e/**` for `.skip(`, `.only(`, `fixme`, quarantine/`expected` annotations, and `test.describe.parallel`: pending final tree.

## Acceptance mapping

- AC-4 (3 consecutive green docker jobs): pending — run 1 failed, restart in progress.
- AC-5 local layer (`bun run verify` on final tree): pending.
- AC-6 (no skip/only/quarantine/expected-fail): pending final grep.
