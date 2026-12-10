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
