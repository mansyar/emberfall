## Summary

test-only track: adds a real-client e2e regression for the create-room drop → auto-reconnect path (issue #18, #19 follow-up) and deflakes the boss e2e spec test-side. Zero production files changed.

## Track

- **ID:** `20261209-e2e-reliability-reconnect-boss`
- **Type:** `chore`
- **Spec:** [`conductor/archive/20261209-e2e-reliability-reconnect-boss/spec.md`](conductor/archive/20261209-e2e-reliability-reconnect-boss/spec.md)
- **Plan:** [`conductor/archive/20261209-e2e-reliability-reconnect-boss/plan.md`](conductor/archive/20261209-e2e-reliability-reconnect-boss/plan.md)
- **Review:** [`conductor/archive/20261209-e2e-reliability-reconnect-boss/review.md`](conductor/archive/20261209-e2e-reliability-reconnect-boss/review.md) (PASS WITH FINDINGS; fix round 1 complete)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Create-Room Drop → Auto-Reconnect Regression Test | Severable `/ws` helper + spec proving same-seat auto-rejoin; mutation-sensitive to `handleWelcome` adoption | verified | `1e2cb8a` | Mutation red→revert green recorded in phase-1.md; `app.ts` diff empty |
| 2: Boss-Spec Deflake and Cross-Run Stability | Root-cause `shootBoss` timeout, fix test-side, assertions unchanged | verified | `fcbca31` | Root cause proven locally: stale prebuilt smoke image (protocol v14) vs checkout codec (v12); `decodeHitResult()` normalises only the version byte for `hitResult` frames |
| Review fix round 1 | F1–F4 | complete | `65b7b04`, `890e28e`, `0120751` | Explicit timeouts, `sever()` robustness, evidence scoping |
| Post-review main merge | Integrate settings track (protocol v14) | complete | `7d02be8` | Registry conflicts resolved by union; post-merge verify + reconnect spec green |

## Requirements

- [x] `FR-1`/`AC-1` — Real client drops after create and auto-rejoins the same seat/code, no manual entry (`tests/e2e/reconnect.spec.ts`)
- [x] `FR-2`/`AC-2` — Spec fails when the `withAuthoritativeRoomCode` adoption is removed (mutation recorded, reverted)
- [x] `FR-3`/`AC-3` — Boss flake root-caused and fixed test-side; assertions byte-preserved (CI-scope caveat below)
- [x] `FR-4`/`AC-4` — Boss spec ≥2 consecutive green (×3, 7/7 incl. inside smoke); full-smoke green pending CI (caveat below)
- [x] `NFR-1` — No production diff vs base
- [x] `NFR-2` — Reuses existing fixtures; no new harness
- [x] `NFR-3` — Closes #18 (below)

## Verification

- `bun run verify` green at HEAD (integrated + post-merge); intermittent local load flakes in untouched integration files disclosed in phase evidence
- `bun run test:e2e -- tests/e2e/reconnect.spec.ts` green locally, in docker smoke, and post-merge
- Boss spec 7/7 three consecutive runs (phase-2.md)
- Reviewer: `bun check -b`, `bun lint`, `bun fmt --check` pass

## Notes

- **F1 / CI gate:** the boss root cause is proven for the local stale-image reproduction. CI builds the smoke image from the checkout, so versions match there and `decodeHitResult`'s retry is inert in CI — this PR's CI docker-smoke run (boss + full smoke green) is the confirmation gate for AC-3/AC-4 in CI. If boss flakes in CI, reopen shot-pacing investigation.
- Local smoke's remaining red is the pre-existing out-of-scope `audio.spec.ts` failure against the stale v14 image; passes isolated against a checkout-built server.

Closes #18
