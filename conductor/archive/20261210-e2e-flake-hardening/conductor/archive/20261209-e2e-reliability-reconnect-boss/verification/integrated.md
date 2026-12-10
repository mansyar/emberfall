# Integrated Verification — E2E reliability: reconnect regression test and boss-spec deflake

- Track: 20261209-e2e-reliability-reconnect-boss
- Branch: t3/e2e-reliability-reconnect-boss
- Base: c6c642c151afc0012981ab3fcd50daa12d14a2a1 (merge-base with origin/main)
- Head at verification: 8137ec5 (code identical to fcbca31; state-only commit after)
- Date: 2026-12-09
- Result: **pass with recorded deviations** (see below)

## Track diff

`git diff --stat c6c642c..HEAD`: 12 files, +684/−8.

Code/test changes (the only non-conductor files):

- `tests/e2e/fixtures.ts` (+44) — severable `/ws` route helper and room-seat capture (Phase 1)
- `tests/e2e/reconnect.spec.ts` (new, +47) — create-room drop → auto-reconnect regression for issue #18 (Phase 1)
- `tests/e2e/boss.spec.ts` (+26/−5) — `decodeHitResult()` protocol-version normalisation in the test listener (Phase 2)

No production code changed (`client/src/app.ts` diff vs base is empty; the Phase 1 mutation was temporary and reverted). All other changed files are conductor track state and phase evidence.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| static+unit+integration+build | `bun run verify` | 0 | typecheck, lint, format check, full vitest suite, client + server builds — green at HEAD on the primary's integrated run |
| e2e (targeted) | `bun run test:e2e -- tests/e2e/reconnect.spec.ts` | 0 | 1 passed (6.0 s) at HEAD |
| e2e (targeted, Phase 2 evidence) | boss spec ×3 consecutive (incl. inside `bun run test:e2e:smoke` against the v14 image) | 0 | 7/7 each time (2.5 m, 1.5 m, 2.6 m); see phase-2.md |
| e2e smoke (full) | `bun run test:e2e:smoke` | 1 locally | Sole failure is the pre-existing, out-of-scope `audio.spec.ts:56` timeout against the stale prebuilt `emberfall:test` image (v14 server vs v12 checkout); `audio.spec.ts` passes isolated against a checkout-built server. CI builds the image from the checkout, so this is expected to clear there — confirm on the PR. See phase-1.md/phase-2.md deviations. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | Real client drops after create, rejoins same seat automatically | `tests/e2e/reconnect.spec.ts` green locally at HEAD (6.0 s) and in the docker smoke image (phase-1.md) | pass |
| AC-2 | Spec fails when the `handleWelcome` roomCode adoption is removed | Mutation run: `#game` hidden + "That reconnect token is not valid for this room."; reverted green (phase-1.md) | pass |
| AC-3 | Boss spec root cause identified and fixed test-side, assertions unchanged | phase-2.md: protocol-version mismatch (v14 image vs v12 codec) in the spec's own frame listener; `shootBoss()`/assertions byte-identical | pass |
| AC-4 | Boss spec green ≥2 consecutive runs; e2e smoke green | 7/7 three consecutive times incl. inside smoke (phase-2.md); smoke's only remaining failure is the unrelated pre-existing audio spec vs the stale local image — CI recheck pending PR | pass with deviation |

NFR-1 (no production change without a proven bug): honoured — zero production diff.
NFR-2 (follow existing fixtures): severing reuses the `createRoom` fixture and debug mode; `dev-fixtures.ts` needed no change.
NFR-3 (close #18 from the PR): to be honoured in the PR body (`Closes #18`); the spec title references issue #18.

## Deviations and notes

- Full-suite `bun run verify` on this machine is intermittently red on load-sensitive integration timing flakes (night-loop, restart-leave, dawn-cards, stoke, dev-console-boss; shifting subsets, every implicated file passing isolated). The integrated run at HEAD was green; both phase subagents also recorded green full runs on identical code. CI is the arbiter.
- Local smoke runs the prebuilt `emberfall:test` image (protocol v14) rather than a checkout build; this caused both the boss-spec root cause (fixed test-side) and the remaining local audio-spec failure (out of scope, pre-existing).
- Boss root-cause scope (F1): proven for the local stale-image reproduction only; CI builds the image from the checkout so `decodeHitResult`'s retry path is inert there, making the PR's CI docker-smoke run the AC-3/AC-4 confirmation gate.
- No other deviations. No production code changed anywhere in the track diff.

## Addendum — post-review merge of origin/main

After review (fix round 1: `65b7b04`, `890e28e`, `0120751`), `origin/main` had advanced 24 commits (settings-presets track; checkout protocol now v14). Merged in `7d02be8`; conflicts only in `conductor/roadmap.md`/`tracks.md`, resolved by union. `tests/e2e/boss.spec.ts` auto-merged — diff vs `origin/main` is exactly the `decodeHitResult` helper. Post-merge primary verification: `bun run verify` green; `bun run test:e2e -- tests/e2e/reconnect.spec.ts` green (5.6 s) against a fresh merged-checkout server on :3000 (an initial red was a stale pre-merge v12 local server, killed and restarted). The F1 CI gate is unchanged: boss + smoke green on the checkout-built CI image confirms AC-3/AC-4 in CI.

## Review-fix round 1 (F1–F4)

- F2: `tests/e2e/reconnect.spec.ts` now gives the `localPlayerId` poll, `#disconnect` visibility and `opened() > 1` poll explicit `{ timeout: REJOIN_TIMEOUT_MS }` budgets. F3: `sever()` captures then clears `active.page` before awaiting close. Code commit `65b7b04`.
- Verification: `bun run test:e2e -- tests/e2e/reconnect.spec.ts` exit 0 (1 passed, 10.8 s); `bun check -b`, `bun lint`, `bun fmt --check` exit 0; `bun run verify` exit 1 on the two known load-sensitive integration flakes in untouched files (`night-loop.test.ts:149` timeout, `restart-leave.test.ts:282` assertion), 1561/1563 passing.

## Addendum — tower rework: merge RM-31 (test-speed/flake hardening)

PR #23 went CONFLICTING after RM-31 merged to main (PR #22). Tower decision: rework — merge `origin/main` (no force-push), preserve both tracks' intent, re-verify, push new head, do not merge.

- Merge commit `28fbbfb` (on top of completion `b520502`). Conflicts only in `conductor/roadmap.md` (both RM-30 and RM-31 rows removed — both tracks complete) and `conductor/tracks.md` (union: gaunt, settings, this track, test-speed — all `[x]` archived). Code auto-merged: vs `origin/main` the only diffs are this track's `tests/e2e/boss.spec.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/reconnect.spec.ts`; RM-31's `tests/e2e/run-smoke.ts`, `package.json` scripts, and `vitest.config.ts` are byte-identical to main (no revert).
- Re-verification on the merged tree: `bun run verify` (RM-31 slim layer: check/lint/fmt/unit/build) exit 0 after one flaky unit red that passed on rerun; reconnect spec green targeted (6.4 s); boss spec green targeted (7/7, 1.6 m); full `bun run test:e2e:smoke` through RM-31's per-worktree runner exit 0 — boss 7/7 (2.1 m) and reconnect 1/1 inside the checkout-built docker image, all other specs green.
- FR-2 mutation re-checked post-merge: removing the 5-line `withAuthoritativeRoomCode` adoption in `handleWelcome`, rebuilding the client, and re-running the reconnect spec fails with the original signature (`That reconnect token is not valid for this room.`); after `git restore` + rebuild the spec is green (6.2 s). Mutation not committed; `client/src/app.ts` diff vs merged HEAD is empty.
- F1 note: this local smoke run used a checkout-built image (protocol versions match), so boss green here is the normal-path confirmation; CI's wire-gated smoke remains the standing gate.
