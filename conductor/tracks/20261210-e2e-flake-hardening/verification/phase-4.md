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
| 1 (restart) | 48494596054 | 1b9ca9e7252c709ed92f65fcb2c1383390fa671d | failure | 29m44s (job 148973630528, 07:19:05Z–07:48:49Z) | https://github.com/mansyar/emberfall/actions/runs/48494596054 |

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

3 consecutive successful docker CI jobs are **not proven** by the restart either — see below. Two docker jobs failed (initial + the one allowed restart); per brief the phase stops here as blocked. This evidence file is pushed with a `[skip ci]` subject so the final tree stays clean without launching an unwatched run.

## Restart attempt 1 failure record (48494596054) — second failure, phase blocked

- Failed step: `Run bun run test:e2e:smoke` (exit 1); static and unit jobs succeeded. Final line: `failed: tests/e2e/arenas.spec.ts` — only the chapel test failed this run; smoke, stoke, and boss (7/7 first attempt) all passed.
- Key log lines (`gh run view 48494596054 --log-failed`):
  - chapel attempt 1 (2.4m): `expect(locator).toContainText('HP 100')` on `#hp-label` — `Received: "HP 0"` with `HP 50`/`HP 0` values over 60s (arenas.spec.ts:278); i.e. the avatar was dead/dying, not at full HP.
  - chapel retry #1 (10.0m): `Test timeout of 600000ms exceeded` — `locator.click: Test ended`, `.playfield-canvas` click blocked because `<div id="ended" …>` intercepts pointer events, via `focusCanvas` (arenas.spec.ts:127) → `holdKeyUntilStalled` (:142) → `expectBlockedByChapelPews` (:195).
- Pattern across both runs: the chapel test failed on both attempts in both runs (run 1: `#ended` visible 60s, stall at y=460 vs >465; restart: HP 0/50, `#ended` overlay blocking clicks), while the other run-1 failures (smoke fire HP, stoke hold) passed on the restart. The chapel test is systematically fragile under CI slowness (avatar damage/death during slow driven movement), but root-causing/fixing it is out of scope for this proof phase (no product or test changes allowed here).

## Local layers

- `bun run verify`: not run as a final gate — the phase blocked at the second docker failure before the success-path local layers; static + unit CI jobs were green on both runs.
- AC-6 diagnostic grep over `tests/e2e/**` for `.skip(`, `.only(`, `fixme`, `test.describe.parallel`: no matches (grep tool, this tree). The formal full-track-diff grep remains for the eventual successful completion.

## Acceptance mapping

- AC-4 (3 consecutive green docker jobs): FAILED — 0 of 3; two docker failures recorded above.
- AC-5 local layer (`bun run verify` on final tree): not established on the blocked path.
- AC-6 (no skip/only/quarantine/expected-fail): diagnostic grep clean (see above); formal gate pending a successful proof.
