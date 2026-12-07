# Integrated Verification — `20261207-sim-client-cleanup`

- **Track:** `20261207-sim-client-cleanup` — Modularize `world.ts` and `game.ts` + Resolve `RM-8` Tech Debt
- **Branch:** `chore/20261207-sim-client-cleanup`
- **Base:** `main` @ `a1f5ac7f3ddf74cb0320238170199313e9e5d586`
- **Code Head:** `f48d8ad`
- **Date:** 2026-12-07
- **Result:** **pass**

## Verification Layers

| Layer | Command | Exit | Source / Evidence | Summary |
| --- | --- | --- | --- | --- |
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | 0 | Reused from Phase 4 (`f48d8ad`, `verification/phase-4.md`) | 203 files typechecked, 0 lint warnings/errors, 229 files formatted, client Vite + server Bun builds green |
| unit + integration | `bun run test` | 0 | Reused from Phase 4 (`f48d8ad`, `verification/phase-4.md`) | 80/80 test files, 1,220/1,220 tests passed |
| coverage | `bun run test:coverage` | 0 | Reused from Phase 3 (`49d6081`, `verification/phase-3.md`; no `server/` or `shared/` changes in Phase 4) | 92.74% statements overall; 82.89% `server/src`; all new/modified `server/src/sim/*.ts` ≥ 88.43% statements |
| smoke | `bun run smoke` | 0 | Reused from Phase 4 (`f48d8ad`, `verification/phase-4.md`) | `/health` 200 |
| e2e | `bun run test:e2e:smoke` + targeted retry of `tests/e2e/dev-console.spec.ts` | 0 | Integrated run on `f48d8ad` | 8/8 specs, 14/14 tests passed (`art` 2/2, `audio` 2/2, `boss` 1/1, `dev-console` 1/1 on retry, `restart` 3/3, `revive` 2/2, `smoke` 1/1, `stoke` 2/2) |

## Acceptance Criteria Matrix

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | `server/src/sim/world.ts` ≤ 600 LOC; all imports compile and tests pass | 519 LOC; 8 acyclic domain modules; 77/77 exports preserved (`verification/phase-1.md`, `fcac196`) | pass |
| AC-2 | `client/src/game/game.ts` ≤ 600 LOC; typecheck, client build, and client tests pass | 593 LOC; 10 acyclic controllers/helpers; 8/8 exports preserved (`verification/phase-2.md`, `f2dc69f`) | pass |
| AC-3 | `.github/workflows/ci.yml` has no `@v4` for `actions/checkout` or `actions/cache`; uses Node 24-compatible majors | 3× `actions/checkout@v7`, 4× `actions/cache@v6`, `oven-sh/setup-bun@v2` kept (`verification/phase-4.md`, `f48d8ad`) | pass |
| AC-4 | `tests/integration/revive.test.ts` passes 10 consecutive runs without `hp 50 vs 100` failure | 10/10 consecutive runs exited 0 with 7/7 tests passing (`verification/phase-4.md`, `f48d8ad`) | pass |
| AC-5 | Integration test proves expired room sweep deletes per-room `devLogs` entry | `sweepRooms` + dev-gated `POST /__dev/sweep` seam tested in `tests/integration/dev-console.test.ts` (`verification/phase-3.md`, `49d6081`) | pass |
| AC-6 | Out-of-range shot origin relays clamped `SHOT_EVENT` origin | `handleShot` relays `clampShotOrigin` output; verified in `tests/integration/damage.test.ts` (`verification/phase-3.md`, `49d6081`) | pass |
| AC-7 | Client unit test asserts dawn-flare `groundEffectLayer` z-order | `tests/unit/client-layer-order.test.ts` (2/2 pass) asserts `groundEffects` follows `arena` and precedes `ember`/`enemy`/`boss`/`player` (`verification/phase-2.md`, `f2dc69f`) | pass |

## Notes

- Zero changes to `shared/src/protocol.ts`, `shared/src/codec.ts`, or `PROTOCOL_VERSION` (`NFR-1`).
- During the sequential `bun run test:e2e:smoke` run, 7 of 8 specs (13/14 tests) passed on the first attempt; `tests/e2e/dev-console.spec.ts` hit a local software-WebGL timeout before `pause on` ran and passed cleanly (`1 passed (1.3m)`) when re-run against the built server (`DEV_TOOLS=1 bun server/dist/index.js`).

## Post-Review Verification (`8fd07f2`)

- Command: `bun run verify`
- Exit code: `0`
- Summary: Re-verified after resolving review findings `F-1`..`F-4` (`8fd07f2`): 203 files typechecked, 0 lint warnings/errors, 229 files formatted, 80/80 test files / 1,221/1,221 tests passed, client Vite + server Bun builds green.
