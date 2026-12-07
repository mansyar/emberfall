# Modularize world.ts and game.ts + Resolve RM-8 Tech Debt — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Decompose the two largest runtime files in Emberfall — `server/src/sim/world.ts`
(2,928 LOC) and `client/src/game/game.ts` (2,038 LOC) — into cohesive domain
modules with a strict `≤ 600` LOC ceiling on each root file, and resolve all
five accumulated tech-debt items tracked in roadmap entry `RM-8` before starting
`RM-4` (Arsenal foundation).

## Problem / Motivation

`world.ts` and `game.ts` have absorbed every gameplay system added across M1–M2
(combat, waves, embers, revives, stoke/dawn flare, and the Warden boss). Adding
five new weapons, burn/chain mechanics, ~14 new cards, and a second boss on top
of 2,000–3,000-line monoliths increases regression risk, slows code review, and
bloat-taxes agent context. At the same time, five small tech-debt items (`RM-8`)
from earlier tracks remain open across CI, tests, shot-origin relay, and flare
layering.

## Goals & Success Metrics

- **Goal:** Establish clean, modular server simulation and client game
  boundaries ahead of `RM-4`, and retire `RM-8`.
- **Metric:** `server/src/sim/world.ts` ≤ 600 LOC; `client/src/game/game.ts`
  ≤ 600 LOC; all 5 `RM-8` items resolved with automated verification;
  `bun run verify`, `bun run test:coverage` (≥ 80% on new `server/` code), and
  `bun run test:e2e:smoke` pass cleanly.

## Scope

### In Scope

- Extract cohesive domain modules from `server/src/sim/world.ts` (types, stoke,
  revive/bleedout, combat/shots/hits, boss AI/attacks, enemy movement/spawning,
  night/dawn progression) while preserving `world.ts` as the core lifecycle +
  backward-compatible barrel export.
- Extract focused controllers/helpers from `client/src/game/game.ts` (types,
  boss controller, combat/projectile controller, entity sync/tells, visual
  motion smoothing, debug bridge) while preserving the `Game` public API and
  `aimRadFromPointer` export.
- Resolve all five `RM-8` items:
  1. Upgrade Node 20 GitHub Actions (`actions/checkout`, `actions/cache`) in
     `.github/workflows/ci.yml` to Node 24-compatible majors.
  2. Eliminate the `hp 50 vs 100` ordering flake in
     `tests/integration/revive.test.ts`.
  3. Add a test seam and integration test proving `server/src/server.ts` deletes
     per-room `devLogs` on room sweep (`20261203-dev-console` F9).
  4. Relay the clamped shot origin in broadcast `SHOT_EVENT` frames in
     `server/src/server.ts` (`20261202-m1-combat-core` N6).
  5. Render dawn-flare burst rings on a ground-effects layer below all actors
     (above `arena.container`, below `emberLayer`, `enemyLayer`, `bossLayer`,
     `playerLayer`).

### Out of Scope

- New weapons, cards, enemies, bosses, or arenas (`RM-4`, `RM-16`, `RM-22`,
  `RM-5`, `RM-21`).
- Splitting `server/src/dev.ts`, `server/src/server.ts`, or `shared/src/codec.ts`.
- Any `PROTOCOL_VERSION` bump or binary wire-format changes.
- Gameplay balance tuning or new client UI screens.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | `server/src/sim/world.ts` is decomposed into cohesive domain modules under `server/src/sim/` so `world.ts` is ≤ 600 LOC while re-exporting all existing public types and functions with zero breaking import changes. | must |
| FR-2 | `client/src/game/game.ts` is decomposed into focused modules under `client/src/game/` so `game.ts` is ≤ 600 LOC while preserving the `Game` public API and `aimRadFromPointer` export. | must |
| FR-3 | `.github/workflows/ci.yml` upgrades `actions/checkout` and `actions/cache` off Node 20 majors to Node 24-compatible major versions without altering CI job topology or triggers. | must |
| FR-4 | `tests/integration/revive.test.ts` deterministically synchronizes on post-revive state so the `hp 50 vs 100` ordering flake cannot occur across repeated runs. | must |
| FR-5 | `server/src/server.ts` exposes a clean sweep seam (or injectable sweep trigger) and an integration test proves per-room `devLogs` entries are removed when an expired room is swept. | must |
| FR-6 | `server/src/server.ts` relays the server-clamped shot origin (from `clampShotOrigin` / `registerShot`) in broadcast `SHOT_EVENT` messages instead of the raw client-reported origin. | must |
| FR-7 | `client/src/game/` mounts dawn-flare burst visuals on a ground-effects layer positioned above `arena.container` and below `emberLayer`, `enemyLayer`, `bossLayer`, and `playerLayer`. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Zero wire/protocol changes: `shared/src/protocol.ts` and `shared/src/codec.ts` remain unchanged and `PROTOCOL_VERSION` does not change. |
| NFR-2 | Behavior preservation: all existing unit, integration, and E2E tests pass without weakening product assertions. |
| NFR-3 | Quality & coverage gates: `bun run verify` passes with zero errors/warnings, and `bun run test:coverage` meets ≥ 80% coverage on new/modified `server/` code. |
| NFR-4 | Acyclic module graph: extracted modules in `server/src/sim/` and `client/src/game/` introduce no circular runtime dependencies. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | `server/src/sim/world.ts` has ≤ 600 lines; every existing import from `server/src/sim/world.ts` compiles under `bun check -b` and passes `bun run test`. | FR-1 |
| AC-2 | `client/src/game/game.ts` has ≤ 600 lines; `bun check -b`, `bun run build:client`, and all client unit tests pass. | FR-2 |
| AC-3 | `.github/workflows/ci.yml` contains no `@v4` references for `actions/checkout` or `actions/cache` and uses Node 24-compatible major versions. | FR-3 |
| AC-4 | `tests/integration/revive.test.ts` passes cleanly across 10 consecutive runs without the `hp 50 vs 100` failure. | FR-4 |
| AC-5 | A dedicated integration test triggers room sweep on a room with recorded dev-console entries and asserts the room's `devLogs` entry is deleted. | FR-5 |
| AC-6 | A unit or integration test sends an out-of-range shot origin and asserts the relayed `SHOT_EVENT` carries the clamped origin within avatar tolerance. | FR-6 |
| AC-7 | A client unit test asserts the ground-effects layer holding dawn-flare bursts is ordered after `arena.container` and before `emberLayer`/`enemyLayer`/`bossLayer`/`playerLayer` in the world container. | FR-7 |

## Edge Cases

- `server/src/sim/world.ts` barrel re-exports must keep type-only vs. value exports compatible with `verbatimModuleSyntax: true`.
- Client `Game.destroy()` must clean up the new ground-effects layer and any extracted controllers idempotently, including when called mid-`start()`.
- Out-of-bounds or far-offset shot origins still clamp identically for both hit validation (`registerShot`) and relayed `SHOT_EVENT` trails.
- Room sweep with no dev-console entries must remain a no-op without throwing.

## Dependencies

- **Tracks:** none (merges to `main` before `RM-4`).
- **External:** GitHub Actions major version tags (`actions/checkout`, `actions/cache` Node 24-compatible releases — verified during Phase 4).

## Open Questions & Assumptions

- **Assumption:** Existing unit tests importing from `server/src/sim/world.ts` do not need to be rewritten if `world.ts` re-exports the extracted symbols; new tests may import from either `world.ts` or the focused submodule.
- **Assumption:** `stokeArc` remains on `effectLayer` (or moves to `groundEffectLayer` only if visually consistent); `FR-7` specifically governs dawn-flare burst rings per `RM-8`.

## References

- `conductor/roadmap.md` (`RM-8`, `RM-4`)
- `conductor/archive/20261202-m1-combat-core/review.md` (N6 shot-trail clamp)
- `conductor/archive/20261203-dev-console/review.md` (F9 dev-log sweep)
- `conductor/archive/20261205-stoke-and-dawn-flare/review.md` (revive flake note)
