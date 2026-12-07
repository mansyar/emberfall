# Review: Modularize world.ts and game.ts + Resolve RM-8 Tech Debt

- **Track:** `20261207-sim-client-cleanup`
- **Type:** `chore`
- **Branch:** `chore/20261207-sim-client-cleanup`
- **Range:** `a1f5ac7..8fd07f2`
- **Date:** 2026-12-07T19:07:00+11:00
- **Verdict:** `PASS`

## Summary

Round 1 read-only review returned `PASS WITH FINDINGS` (0 Critical, 0 High, 2 Medium, 3 Low). All four actionable findings (`F-1` production gate test for `POST /__dev/sweep`, `F-2` arena-populated `createWorldLayers(arena)` assertion, `F-3` `import type` in `game-types.ts`, and `F-4` removal of unused `insertArenaLayer`) were resolved in `8fd07f2` and verified with a clean `bun run verify` (80/80 test files, 1,221/1,221 tests). One Low note (`F-5`: additive `GameServer.sweepRooms`/`hasDevLog` in-process seam) is accepted as harmless.

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | pass | `verification/integrated.md` (post-fix `8fd07f2`: 203 files, 0 warnings, 229 formatted, Vite + Bun builds green) |
| unit + integration | `bun run test` | pass | `verification/integrated.md` (post-fix `8fd07f2`: 80/80 files, 1,221/1,221 tests) |
| coverage | `bun run test:coverage` | pass | `verification/phase-3.md` (92.74% statements overall, 82.89% `server/src`, all new/modified `server/src/sim/*.ts` ≥ 88.43%) |
| smoke | `bun run smoke` | pass | `verification/phase-4.md` (`/health` 200) |
| e2e | `bun run test:e2e:smoke` + retry of `dev-console.spec.ts` | pass | `verification/integrated.md` (8/8 specs, 14/14 tests passed) |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 / AC-1 | P1.T1–P1.T3 | `verification/phase-1.md`, `bun run verify` | covered |
| FR-2 / AC-2 | P2.T1–P2.T2 | `verification/phase-2.md`, `bun run verify` | covered |
| FR-3 / AC-3 | P4.T1 | `verification/phase-4.md`, `.github/workflows/ci.yml` | covered |
| FR-4 / AC-4 | P4.T2 | `verification/phase-4.md`, 10/10 runs of `revive.test.ts` | covered |
| FR-5 / AC-5 | P3.T2 | `verification/phase-3.md`, `tests/integration/dev-console.test.ts` | covered |
| FR-6 / AC-6 | P3.T1 | `verification/phase-3.md`, `tests/integration/damage.test.ts` | covered |
| FR-7 / AC-7 | P2.T3 | `verification/phase-2.md`, `tests/unit/client-layer-order.test.ts` | covered |
| NFR-1 | P1–P4 | `git diff a1f5ac7..8fd07f2 -- shared/` empty | covered |
| NFR-2 | P1–P4 | 1,221/1,221 tests + 14/14 E2E | covered |
| NFR-3 | P1–P4 | `bun run verify` exit 0, coverage ≥ 88.43% on new sim files | covered |
| NFR-4 | P1, P2 | Zero runtime import cycles in `server/src/sim/` and `client/src/game/` | covered |

## Findings

### Critical
- none

### High
- none

### Medium
- none *(F-1 and F-2 resolved in `8fd07f2`)*

### Low
- **F-5** (`server/src/server.ts:99-104`, `1389-1392`): `GameServer` exposes additive `sweepRooms` / `hasDevLog` properties alongside the dev-gated `POST /__dev/sweep` endpoint. Accepted as a harmless in-process test seam. *(F-3 and F-4 resolved in `8fd07f2`.)*

## Overrides
- none

## Plan compliance

All 4 phases (`fcac196`, `f2dc69f`, `49d6081`, `f48d8ad`) are verified with checkpoints and evidence reports. Review fixes landed in `8fd07f2`.

## Out of scope
- none

## Debt
- `F-5` (Low): additive `GameServer.sweepRooms` / `hasDevLog` in-process seam kept for future in-process server tests; no issue needed.

## Doc sync

`none` — behavior-preserving modularization and `RM-8` tech-debt cleanup; no changes required to `product.md`, `tech-stack.md`, or `product-guidelines.md`.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | PASS WITH FINDINGS → PASS | 0 | 0 | 2 → 0 | 3 → 1 | 4 (`8fd07f2`) |
