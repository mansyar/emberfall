## Summary

Test-only reliability track (zero production diff). Adds the missing e2e regression for issue #18: a real browser host drops its socket immediately after creating a room and must auto-reconnect to the same seat with no manual code entry — proven mutation-sensitive to the `handleWelcome` wire-`roomCode` adoption. Also deflakes the boss e2e spec test-side: its frame listener now tolerates a smoke image whose protocol version lags the checked-out codec (retry with only the version byte normalised, full codec validation retained; `shootBoss()` and every assertion byte-identical).

Closes #18

## Track

- **ID:** `20261209-e2e-reliability-reconnect-boss`
- **Type:** `chore`
- **Spec:** [`conductor/tracks/20261209-e2e-reliability-reconnect-boss/spec.md`](conductor/tracks/20261209-e2e-reliability-reconnect-boss/spec.md)
- **Plan:** [`conductor/tracks/20261209-e2e-reliability-reconnect-boss/plan.md`](conductor/tracks/20261209-e2e-reliability-reconnect-boss/plan.md)
- **Review:** [`conductor/tracks/20261209-e2e-reliability-reconnect-boss/review.md`](conductor/tracks/20261209-e2e-reliability-reconnect-boss/review.md) — PASS WITH FINDINGS, all findings dispositioned

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Create-Room Drop → Auto-Reconnect Regression Test | Severable `/ws` helper + regression spec + mutation proof | verified | `1e2cb8a` | Mutation (remove `withAuthoritativeRoomCode` adoption) turns spec red; reverted green; empty prod diff |
| 2: Boss-Spec Deflake and Cross-Run Stability | Root-cause the boss flake, fix test-side, stability runs | verified | `fcbca31` | Root cause: stale prebuilt smoke image (protocol v14) vs checkout codec (v12) — every `hitResult` failed `version_mismatch` in the spec listener though delivered in 130–270 ms. Boss 7/7 ×3 consecutive |
| Review fix round 1 | F2 explicit wait budgets, F3 `sever()` robustness, F1/F4 evidence corrections | verified | `65b7b04`, `890e28e`, `0120751` | Targeted spec + check/lint/fmt green |
| Post-review main merge | Absorb settings track (protocol v14 in checkout) | verified | `7d02be8` | Conflicts only in conductor registries (union-resolved); post-merge `bun run verify` + reconnect spec green |

## Requirements

- [x] `FR-1`/`AC-1` — Real client drops after create, rejoins same seat automatically, no manual entry (`tests/e2e/reconnect.spec.ts`)
- [x] `FR-2`/`AC-2` — Spec fails when the `handleWelcome` roomCode adoption is removed (mutation recorded in phase-1 evidence, reverted)
- [x] `FR-3`/`AC-3` — Boss flake root-caused and fixed test-side, assertions unchanged — **scoped (F1): proven for the local stale-image reproduction; CI builds the image from the checkout so the retry path is inert there. This PR's CI docker-smoke run is the confirmation gate; a CI boss flake would reopen the shot-pacing/5 s-poll investigation.**
- [x] `FR-4`/`AC-4` — Boss spec green ≥2 consecutive runs (7/7 ×3 incl. inside smoke); full-smoke green pending CI confirmation per F1 (sole local failure is the pre-existing audio spec vs the stale local image)
- [x] `NFR-1` — No production change (zero production diff vs base)
- [x] `NFR-2` — Reuses existing fixtures (`createRoom`, debug mode, `run-smoke.ts` glob)
- [x] `NFR-3` — This PR closes #18

## Verification

- `bun run verify` green at HEAD (primary integrated run and post-merge run); intermittent local full-suite load flakes in untouched integration files are documented in phase evidence — every implicated file passes isolated.
- `bun run test:e2e -- tests/e2e/reconnect.spec.ts` green repeatedly (locally ~5–6 s, in docker smoke image per phase-1 evidence).
- Boss spec 7/7 three consecutive times including inside `bun run test:e2e:smoke` against the v14 image (phase-2 evidence).
- Reviewer independently ran `bun check -b`, `bun lint`, `bun fmt --check` on changed test files — all pass.

## Notes

- The boss-spec fix is inert when image and checkout protocols match (the CI case); it removes the local/smoke-image version-skew failure class without weakening any assertion. See review finding F1 in `review.md`.
- Local `bun run test:e2e:smoke` remains red only on the pre-existing `audio.spec.ts` timeout against the stale prebuilt local image; CI builds from the checkout.
