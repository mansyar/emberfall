# Phase 4 — Reliability Proof: verification evidence

- **Track:** `20261210-e2e-flake-hardening`
- **Phase:** 4 (Reliability Proof) — tasks P4.T1.1, P4.T2.1, re-attempt post-Rework-2
- **Branch:** `t3/e2e-flake-hardening`
- **PR:** #27 — https://github.com/mansyar/emberfall/pull/27 (draft, left draft; do not merge yet)
- **Code frozen:** the re-attempt tested the phases 1–3 tree plus Rework 2 at head `edaa4698c64a6c81bd77fab810eaea3e70b3fe1a`; the only delta between the two re-attempt runs is the evidence-only commit to this file. No product/code/config/conductor-state changes in this re-attempt.
- **Historical note:** two pre-Rework-2 runs (`48490484344`, `48494596054`) failed and motivated Rework 2 (see `verification/phase-3.md` Rework 2). Their blocked evidence is preserved in git history at `616f28e`/`efbf5ae`.

## Statement — BLOCKED (not proven)

3 consecutive successful docker CI jobs are **not proven**. Both re-attempt docker jobs failed on the same chapel HP surface (below). Per the brief, the single allowed restart was used after run 1 and no further restart, rerun, or code fix was attempted after the second failure. This final evidence commit ends with `[skip ci]` so it triggers no fourth run.

## Per-run table (docker job is what counts) — re-attempt

| Attempt | Run ID | Head SHA tested | Docker job | Conclusion | Duration | Run URL |
|---|---|---|---|---|---|---|
| 1 (post-Rework-2) | 48516049086 | edaa4698c64a6c81bd77fab810eaea3e70b3fe1a | 149046279737 | failure | 18m51s | https://github.com/mansyar/emberfall/actions/runs/48516049086 |
| 1 after restart (single allowed restart) | 48519492769 | 9e6000c754508e093e6b4bfb796b9575422c1321 | 149058190768 | failure | 15m41s | https://github.com/mansyar/emberfall/actions/runs/48519492769 |

Static and unit jobs succeeded in both runs; the failing step in both was `Run bun run test:e2e:smoke` (`error: script "test:e2e:smoke" exited with code 1`).

## Failure record (both runs, identical signature)

Diagnostics via `gh run view <id> --log-failed`. In both runs the only failing spec was `tests/e2e/arenas.spec.ts`; chapel test `arenas.spec.ts:268` ("creator-picked chapel: both clients play the chapel, restart keeps it") failed on attempt 1 and on retry #1 with the same assertion:

- `expect(locator).toContainText('HP 100')` on `#hp-label` (`arenas.spec.ts:326`) — `Received: "HP 0"`, `Timeout: 60000ms`.
- Call log: 65 × `HP 0`, then `HP 50`, then 28–29 × `HP 0`. I.e. after Rework 2's `#ended`-hidden-before-invulnerability-re-arm ordering, the avatar HP still read 0/50 sustained and never `HP 100`.

All other specs passed in both runs (art 2/2, audio 2/2, boss 7/7, dev-console 1/1, host 2/2, reconnect 1/1, restart 3/3, revive 2/2, smoke 3/3, stoke 2/2; arenas pond and campsite tests also passed).

Assessment: the chapel restart/HP surface remains fragile under CI load despite Rework 2 — the same signature as pre-Rework-2 run `48494596054`. Per brief this is recorded as blocked; no product or test code was changed in this phase. Whether the root cause is harness ordering or a product timing behavior is a follow-up decision for the primary (Rework 3), not fixed here.

## Acceptance mapping

| Criterion | Result |
|---|---|
| AC-4: 3 consecutive successful docker CI jobs, run IDs recorded | **Not proven — 0/3.** Runs `48516049086` and `48519492769` (after the single allowed restart) both failed the docker job on the chapel HP assertion above. No third run was started. |
| AC-5: local `bun run verify`, `bun run test:e2e:smoke`, full `bun run test:e2e` green | **Partial (this phase):** `bun run verify` PASS on the tested tree (typecheck 286 files, lint clean, format check 313 files, unit 1611/1611 tests, client+server build). Local smoke/full e2e were not re-run in this evidence-only phase; the docker-job smoke suite is the CI proof surface and failed as above. (Phase 3 local greens are recorded in `verification/phase-3.md`.) |
| AC-6: no `.skip`/`.only`/quarantine/expected-fail annotations introduced | **Pass.** Grep pattern `\.skip\(\|\.only\(\|fixme\|test\.describe\.parallel` over `tests/e2e` at HEAD (superset of the track diff vs base `59e9bcdb9e3e2ce7d9d899156b6f29c771a7d132`): no matches. A separate word grep for `quota\|skipped` found only one prose comment ("the poll is skipped", `tests/e2e/revive.spec.ts:235`) — no quota/skipped annotation. |

## Local layers (final tested tree)

- `bun run verify` — PASS (exit 0): typecheck clean, lint clean, format check clean (313 files), unit tests 1611 passed (104 files), client build and server bundle succeeded.
- AC-6 grep — see mapping above: no skip/only/fixme/parallel annotations; diff base `59e9bcdb9e3e2ce7d9d899156b6f29c771a7d132`.

## Primary verification (blocked acceptance #2, re-attempt)

- Independent check by the primary implementer (2026-12-10): re-read the revised evidence above; `gh run view 48519492769 --log-failed` confirms the identical signature (chapel `arenas.spec.ts:326` HP 0/50 sustained, attempt + retry; all other specs green). Tree at the tested code head `aa9fc3c` was primary-verified before push (`bun run verify` PASS; local smoke 28/28 after one load-transient pond failure - see `verification/phase-3.md`).
- **Refined diagnosis:** line 326 is the post-restart HP assert. Rework 2 ordered the re-arm after `#ended` hidden, which proves `restartRun`'s reset landed - but the avatar is killable from that reset until the `makeInvulnerable` evaluate actually lands. On the slow runner that window stretches enough for shades to land 50-damage hits (call log: HP 0, then 50, then 0); invulnerability prevents further damage but does not restore HP, so the assert never sees HP 100. The ordering fix narrowed the window; it did not close it.
- **Acceptance:** Phase 4 accepted as **blocked** again. Phase 3 rework attempts are exhausted (2/2: V-7/R-6, chapel/smoke) and the tower's rework authorization forbids unbounded looping, so no Rework 3 is launched from this thread. Proposed follow-up (needs user/tower authorization): pause the sim the moment `#ended` hides, re-arm invulnerability, confirm via debug state, then unpause - or poll re-arm until HP is stable above 0 after a heal. AC-4 remains not proven (0/3 in this re-attempt; 0/5 across all post-hardening docker attempts on this branch).

## Re-attempt 2 (post-Rework-3) — proof in progress

Rework 3 (`00ebb7f`, pause handshake; primary verification in `verification/phase-3.md` "Primary verification (Rework 3)") was authorized and pushed by the primary at head `07e2f4426fb0ce6993d092c2b43ee067b1b5fa2e`. That push triggered proof run 1 automatically; this re-attempt collects 3 consecutive successful docker CI jobs on PR #27, strictly sequentially, with a single restart allowed after a failure. Evidence-only commits between runs; no code changes in this re-attempt.

| Attempt | Run ID | Head SHA tested | Docker job | Conclusion | Duration | Run URL |
|---|---|---|---|---|---|---|
| 1 (post-Rework-3) | 48578604062 | 07e2f4426fb0ce6993d092c2b43ee067b1b5fa2e | 149265789654 | failure | 29m24s | https://github.com/mansyar/emberfall/actions/runs/48578604062 |

Static and unit jobs succeeded; the failing step was `Run bun run test:e2e:smoke`.

### Run 1 failure record (48578604062)

Diagnostics via `gh run view 48578604062 --log-failed` (GitHub API returned transient 502/503/504s during collection; recovered). The only ultimately-failing spec was again `tests/e2e/arenas.spec.ts`, but the signature moved earlier than the pre-Rework-3 runs: chapel test `arenas.spec.ts:305` ("creator-picked chapel: both clients play the chapel, restart keeps it") failed on attempt 1 (2.9m) and on retry #1 (2.8m) at the Rework-3 `#ended`-hidden await:

- `expect(bram.locator('#ended')).toBeHidden()` (`arenas.spec.ts:372`) — `Received: visible`, `Timeout: 60000ms`; call log: 87 × locator resolved to visible `#ended` div. I.e. after the restart click + immediate pause attempt, Bram's `#ended` overlay never hid within 60s in either attempt (the prior HP-100 assertion at old line 326 was never reached).
- Pond (3.1m) and campsite (32.0s) passed. All other specs passed: art 2/2, audio 2/2, boss 7/7, dev-console 1/1, host 2/2, reconnect 1/1, restart 3/3, revive 2/2, smoke 3/3. Stoke test 1 was **flaky** (`#flare-value` expected `100%`, received `48%`, `stoke.spec.ts:208`, 20s timeout) but passed on retry #1, so it did not fail the job.

Per the brief, the single allowed restart is now used: this evidence commit is pushed to trigger the next run and the consecutive-success count restarts. No code changes, no reruns.

Local layer on the tested tree: `bun run verify` PASS (typecheck 286 files, lint clean, format check 313 files, unit 1611/1611 passed, client+server build green). AC-6 grep is recorded at finalization below once the proof concludes.
