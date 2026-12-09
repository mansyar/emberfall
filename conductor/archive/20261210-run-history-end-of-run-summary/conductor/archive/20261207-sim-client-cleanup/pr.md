## Summary

Modularizes Emberfall's two largest runtime files (`server/src/sim/world.ts` and `client/src/game/game.ts`) ahead of `RM-4` (Arsenal foundation) and resolves all five tech-debt items tracked in `RM-8`.

- **Server simulation split (`fcac196`):** Reduced `server/src/sim/world.ts` from 2,928 LOC to **519 LOC** (≤ 600) by extracting 8 acyclic domain modules (`world-types.ts`, `world-helpers.ts`, `stoke.ts`, `revive.ts`, `combat.ts`, `boss.ts`, `enemies.ts`, `nights.ts`) while preserving all 77 original exports.
- **Client game split + flare z-order (`f2dc69f`):** Reduced `client/src/game/game.ts` from 2,038 LOC to **593 LOC** (≤ 600) across 10 focused controllers/helpers (`game-types.ts`, `world-layers.ts`, `presentation.ts`, `run-controller.ts`, `boss-controller.ts`, `combat-controller.ts`, `entity-sync.ts`, `simulation-controller.ts`, `visual-motion.ts`, `debug-bridge.ts`) and mounted dawn-flare bursts on a dedicated `groundEffectLayer` strictly after `arena` and before actor layers.
- **Server tech debt (`49d6081`):** `handleShot` now relays the server-clamped origin from `clampShotOrigin` in broadcast `SHOT_EVENT` frames, and room sweeping is unified in `sweepRooms` with a dev-gated `POST /__dev/sweep` integration test seam proving per-room `devLogs` cleanup.
- **CI & revive test hardening (`f48d8ad`):** Upgraded `.github/workflows/ci.yml` off Node 20 majors (`actions/checkout@v7`, `actions/cache@v6`) and fixed the `hp 50 vs 100` ordering flake in `tests/integration/revive.test.ts` via tick-gated `revivedSnapshot()` (verified 10/10 consecutive runs).
- **Review fixes (`8fd07f2`):** Added a production-gate test for `POST /__dev/sweep`, exercised `createWorldLayers(arena)` directly in `client-layer-order.test.ts`, switched `game-types.ts` to `import type`, and removed unused `insertArenaLayer`.

## Track

- **ID:** `20261207-sim-client-cleanup`
- **Type:** `chore` | **Priority:** `high`
- **Roadmap:** retires `RM-8`
- **Protocol / wire changes:** none (`shared/` untouched)

## Verification

| Layer | Command | Result |
| --- | --- | --- |
| Static & Build | `bun check -b && bun lint && bun fmt --check && bun run build` | pass (203 files, 0 warnings, 229 formatted) |
| Unit & Integration | `bun run test` | pass (80/80 files, 1,221/1,221 tests) |
| Coverage | `bun run test:coverage` | pass (92.74% statements overall; 82.89% `server/src`; all new/modified `server/src/sim/*.ts` ≥ 88.43%) |
| Revive Flake Check | `bunx vitest run tests/integration/revive.test.ts` × 10 | pass (10/10 runs, 7/7 tests each) |
| Smoke | `bun run smoke` | pass (`/health` 200) |
| E2E | `bun run test:e2e:smoke` (+ `dev-console.spec.ts` retry) | pass (8/8 specs, 14/14 tests) |

## Review

- **Verdict:** `PASS` (Round 1: 0 Critical, 0 High, 2 Medium fixed, 2 Low fixed, 1 Low accepted — see `review.md`).
