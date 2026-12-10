# Phase 4 — Reliability Proof: verification evidence

- **Track:** `20261210-e2e-flake-hardening`
- **Phase:** 4 (Reliability Proof) — tasks P4.T1.1, P4.T2.1, re-attempt post-Rework-2
- **Branch:** `t3/e2e-flake-hardening`
- **PR:** #27 — https://github.com/mansyar/emberfall/pull/27 (draft, pending conductor review; do not merge yet)
- **Code frozen:** runs test the exact phases 1–3 tree plus Rework 2; only evidence commits to this file between runs (evidence-only delta). No product/code/config/conductor-state changes in this re-attempt.
- **Historical note:** two pre-Rework-2 runs (`48490484344`, `48494596054`) failed and motivated Rework 2 (see `verification/phase-3.md` Rework 2). Their blocked evidence is preserved in git history at `616f28e`/`efbf5ae`.

## Per-run table (docker job is what counts) — re-attempt

| Attempt | Run ID | Head SHA tested | Docker job conclusion | Duration | Run URL |
|---|---|---|---|---|---|
| 1 (post-Rework-2) | 48516049086 | edaa4698c64a6c81bd77fab810eaea3e70b3fe1a | failure | 18m51s (docker job 149046279737) | https://github.com/mansyar/emberfall/actions/runs/48516049086 |

## Run 1 failure record (48516049086)

- Failed step: `Run bun run test:e2e:smoke` (`error: script "test:e2e:smoke" exited with code 1`); static and unit jobs succeeded. Final line: `failed: tests/e2e/arenas.spec.ts` — only the chapel test failed; all other specs (art 2/2, audio 2/2, boss 7/7, dev-console 1/1, host 2/2, reconnect 1/1, restart 3/3, revive 2/2, smoke 3/3, stoke 2/2) passed.
- Key log lines (`gh run view 48516049086 --log-failed`):
  - chapel attempt 1 (2.2m) and retry #1 (2.2m), both identical: `expect(locator).toContainText('HP 100')` on `#hp-label` — `Received: "HP 0"`, `Timeout: 60000ms`, call log `50 × HP 0`, then `HP 50`, then `23 × HP 0` (arenas.spec.ts:326). I.e. after Rework 2's `#ended`-hidden-then-re-arm ordering, the avatar still read HP 0/50 sustained, never HP 100.
- Assessment: the chapel HP surface failed on both attempts again (same signature as pre-Rework-2 run `48494596054` attempt 1). Per brief, this records the failure, uses the single allowed restart (this evidence push starts a fresh consecutive count), and fixes no product or test code. A second failed docker job stops the re-attempt as blocked.

## Statement (interim)

3 consecutive successful docker CI jobs are **not yet proven**: re-attempt run 1 failed (above). This evidence push is the single allowed restart trigger; the consecutive count restarts from the run it triggers.
