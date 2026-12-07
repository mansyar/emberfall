# Review: Arsenal foundation: weapon schema, Scattergun, and Needle Bow

- **Track:** `20261207-arsenal-foundation`
- **Type:** `feature`
- **Branch:** `feat/20261207-arsenal-foundation`
- **Range:** `864f36cd016d3539f2653541681c87763b96a47d..bc676f1f29d46ac613c5c3f5744ce058e29ece1b`
- **Date:** `2026-12-08T05:50:00+11:00`
- **Verdict:** `PASS`

## Summary

Round 2 delta re-review verified that fix commit `3bf818b` cleanly resolved all four Round 1 findings (`F1` multi-target Scattergun cone hit budget, `F2` `MAX_LOADOUT_CARDS` raised from `8` to `32`, `F3` `buildOffer` allowing unpicked weapon cards while keeping picked ones excluded, and `F4` stale comment cleanup) at their root causes with targeted regression tests and zero new defects. All requirements (`FR-1`–`FR-8`, `NFR-1`–`NFR-4`, `AC-1`–`AC-9`) are covered and all verification layers pass.

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | pass | `verification/phase-R1.md` (`3bf818b`) |
| unit & integration | `bun run test` | pass | 80 files / 1289 tests (`verification/phase-R1.md`) |
| coverage | `bun run test:coverage` | pass | 92.80% stmts / 86.31% branches / 96.01% funcs / 92.77% lines (`verification/phase-R1.md`) |
| e2e | `bun run test:e2e:smoke` | pass | 8 Playwright specs / 14 tests (`verification/integrated.md`) |
| smoke | `bun run smoke` | pass | `/health 200` on `3bf818b` (`verification/integrated.md`) |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1.T1 | `tests/unit/content.test.ts` | covered |
| FR-2 | P1.T2, R1.T2 | `tests/unit/content.test.ts`, `tests/unit/protocol.test.ts` | covered |
| FR-3 | P2.T1, P3.T1, R1.T3 | `tests/unit/loadout.test.ts`, `tests/unit/loadout-offers.test.ts`, `tests/unit/world.test.ts` | covered |
| FR-4 | P2.T2, R1.T2 | `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts` | covered |
| FR-5 | P3.T2, R1.T1 | `tests/unit/damage.test.ts` | covered |
| FR-6 | P4.T1, P4.T2 | `tests/unit/client-ammo.test.ts`, `tests/unit/client-projectiles.test.ts`, `tests/unit/client-pierce.test.ts`, `tests/unit/client-conditions.test.ts` | covered |
| FR-7 | P5.T1, P5.T2 | `tests/unit/client-ui-art.test.ts`, `tests/unit/client-audio-events.test.ts`, `tests/unit/audio-manifest.test.ts` | covered |
| FR-8 | P6.T1 | `tests/unit/dev-parser.test.ts`, `tests/unit/dev-edits.test.ts`, `tests/unit/client-dev-autocomplete.test.ts`, `tests/integration/dev-console.test.ts` | covered |
| NFR-1 | P1–P6, R1 | `verification/integrated.md` | covered |
| NFR-2 | P2.T2 | `tests/unit/snapshot-budget.test.ts` | covered |
| NFR-3 | P1, P5 | `tests/unit/content.test.ts`, `tests/unit/client-ui-art.test.ts` | covered |
| NFR-4 | P5.T2 | `tests/unit/client-audio-events.test.ts`, `tests/unit/audio-manifest.test.ts` | covered |
| AC-1 | P1.T1 | `tests/unit/content.test.ts` | covered |
| AC-2 | P1.T2, P3.T1, R1.T3 | `tests/unit/content.test.ts`, `tests/unit/loadout-offers.test.ts` | covered |
| AC-3 | P2.T1, P3.T1, R1.T3 | `tests/unit/loadout.test.ts`, `tests/unit/loadout-offers.test.ts`, `tests/unit/world.test.ts` | covered |
| AC-4 | P2.T2, R1.T2 | `tests/unit/protocol.test.ts` | covered |
| AC-5 | P3.T2, R1.T1 | `tests/unit/damage.test.ts` | covered |
| AC-6 | P4.T1, P4.T2 | `tests/unit/client-ammo.test.ts`, `tests/unit/client-projectiles.test.ts`, `tests/unit/client-pierce.test.ts` | covered |
| AC-7 | P5.T1, P5.T2 | `tests/unit/client-ui-art.test.ts`, `tests/unit/client-audio-events.test.ts` | covered |
| AC-8 | P6.T1 | `tests/unit/dev-edits.test.ts`, `tests/integration/dev-console.test.ts` | covered |
| AC-9 | P2, P6 | `bun run test:e2e:smoke` | covered |

## Findings

### Critical

- none

### High

- none (Round 1 findings `F1`, `F2`, `F3` resolved in `3bf818b` and verified in Round 2)

### Medium

- none

### Low

- none (Round 1 finding `F4` resolved in `3bf818b` and verified in Round 2)

## Overrides

- none

## Plan compliance

All 6 planned phases (`Phase 1`–`Phase 6`), all 30 planned tasks (`P1.T1`–`P6.T1`), and the review-fix phase (`Phase R1`, `R1.T1`–`R1.T4`) are verified with checkpoints and evidence files.

## Out of scope

- none

## Debt

- none

## Doc sync

`none` — Phase R1 restored the contracted behavior already specified in `spec.md`; no product, guideline, or tech-stack docs needed changes.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 3 | 0 | 1 | 0 |
| 2 | PASS | 0 | 0 | 0 | 0 | 4 |
