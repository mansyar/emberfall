# Modularize world.ts and game.ts + Resolve RM-8 Tech Debt — Implementation Plan

> **Branch:** `chore/20261207-sim-client-cleanup`
> **Base:** `main` @ `a1f5ac7f3ddf74cb0320238170199313e9e5d586`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Modularize `server/src/sim/world.ts`

- **Goal:** Split `server/src/sim/world.ts` into acyclic domain modules so `world.ts` is ≤ 600 LOC with full barrel re-exports and zero behavioral regressions.
- **Depends on:** none
- **Covers:** FR-1, NFR-1, NFR-2, NFR-3, NFR-4, AC-1
- **Touches:** `server/src/sim/**`
- **Verification:** `bun run verify && bun run test:coverage`
- **Status:** verified

- [x] **P1.T1: Extract sim types, stoke, and revive modules** — covers: FR-1
  - [x] **P1.T1.1: Extract shared types and state interfaces into `server/src/sim/world-types.ts`**
  - [x] **P1.T1.2: Extract stoke and dawn-flare logic into `server/src/sim/stoke.ts`**
  - [x] **P1.T1.3: Extract bleedout, revive, and defeat evaluation into `server/src/sim/revive.ts`**
- [x] **P1.T2: Extract combat and boss simulation modules** — covers: FR-1
  - [x] **P1.T2.1: Extract shot registration, origin clamping, and hit validation into `server/src/sim/combat.ts`**
  - [x] **P1.T2.2: Extract boss spawning, phase transitions, attacks, and boss stepping into `server/src/sim/boss.ts`**
- [x] **P1.T3: Extract enemy and night-progression modules and trim `world.ts` ≤ 600 LOC** — covers: FR-1, NFR-4, AC-1
  - [x] **P1.T3.1: Extract enemy spawning, flow movement, fire gnaw, and globs into `server/src/sim/enemies.ts`**
  - [x] **P1.T3.2: Extract night/dawn transitions, pressure pulses, and card offer/pick helpers into `server/src/sim/nights.ts`**
  - [x] **P1.T3.3: Keep `server/src/sim/world.ts` ≤ 600 LOC as core lifecycle + barrel re-exports with zero circular runtime imports**

**Result:** verified
**Checkpoint:** fcac196
**Evidence:** conductor/tracks/20261207-sim-client-cleanup/verification/phase-1.md

## Phase 2: Modularize `client/src/game/game.ts` & Fix Flare Z-Order

- **Goal:** Split `client/src/game/game.ts` into focused controllers so `game.ts` is ≤ 600 LOC and render dawn-flare bursts on a ground-effects layer below all actors.
- **Depends on:** none
- **Covers:** FR-2, FR-7, NFR-1, NFR-2, NFR-3, NFR-4, AC-2, AC-7
- **Touches:** `client/src/game/**`, `tests/unit/client-*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P2.T1: Extract client types, visual motion, and debug bridge** — covers: FR-2
  - [x] **P2.T1.1: Extract public/internal interfaces into `client/src/game/game-types.ts`**
  - [x] **P2.T1.2: Extract local/remote/enemy motion smoothing into `client/src/game/visual-motion.ts`**
  - [x] **P2.T1.3: Extract debug inspection helpers into `client/src/game/debug-bridge.ts`**
- [x] **P2.T2: Extract boss, combat, and entity-sync controllers and trim `game.ts` ≤ 600 LOC** — covers: FR-2, NFR-4, AC-2
  - [x] **P2.T2.1: Extract boss telegraph, impact, and burst handling into `client/src/game/boss-controller.ts`**
  - [x] **P2.T2.2: Extract firing, projectile advancement, and hit/contact feedback into `client/src/game/combat-controller.ts`**
  - [x] **P2.T2.3: Extract enemy/ember/glob sync and tell derivation into `client/src/game/entity-sync.ts` and keep `game.ts` ≤ 600 LOC with idempotent `destroy()`**
- [x] **P2.T3: Move dawn-flare bursts to ground-effects layer below actors** — covers: FR-7, AC-7
  - [x] **P2.T3.1: Add `groundEffectLayer` after `arena.container` and before `emberLayer`/`enemyLayer`/`bossLayer`/`playerLayer` and attach `FlareBurstVisual` to it**
  - [x] **P2.T3.2: Add unit test asserting dawn-flare layer z-order relative to arena and actor layers**

**Result:** verified
**Checkpoint:** f2dc69f
**Evidence:** conductor/tracks/20261207-sim-client-cleanup/verification/phase-2.md

## Phase 3: Server Tech Debt — Shot-Trail Clamp & Dev-Log Sweep

- **Goal:** Relay clamped shot origins in `SHOT_EVENT` broadcasts and prove per-room `devLogs` cleanup on room sweep.
- **Depends on:** Phase 1
- **Covers:** FR-5, FR-6, NFR-1, NFR-2, NFR-3, AC-5, AC-6
- **Touches:** `server/src/server.ts`, `tests/integration/combat-state.test.ts`, `tests/integration/dev-console.test.ts`
- **Verification:** `bun run verify && bun run test:coverage`
- **Status:** verified

- [x] **P3.T1: Relay server-clamped shot origin in `SHOT_EVENT`** — covers: FR-6, AC-6
  - [x] **P3.T1.1: Write regression test sending an out-of-range shot origin and asserting the relayed `SHOT_EVENT` origin is clamped**
  - [x] **P3.T1.2: Update `server/src/server.ts` shot handler to relay the clamped origin returned by `registerShot` / `clampShotOrigin`**
- [x] **P3.T2: Add dev-log room-sweep test seam and integration test** — covers: FR-5, AC-5
  - [x] **P3.T2.1: Expose a minimal sweep trigger/seam on the server instance in `server/src/server.ts` for room cleanup**
  - [x] **P3.T2.2: Add integration test in `tests/integration/dev-console.test.ts` proving expired room sweep deletes its `devLogs` entry and handles empty rooms safely**

**Result:** verified
**Checkpoint:** 49d6081
**Evidence:** conductor/tracks/20261207-sim-client-cleanup/verification/phase-3.md

## Phase 4: CI Actions Upgrade & Revive Flake Hardening

- **Goal:** Upgrade GitHub Actions off Node 20 majors and eliminate the `hp 50 vs 100` ordering flake in `tests/integration/revive.test.ts`.
- **Depends on:** none
- **Covers:** FR-3, FR-4, NFR-2, NFR-3, AC-3, AC-4
- **Touches:** `.github/workflows/ci.yml`, `tests/integration/revive.test.ts`
- **Verification:** `bun run verify && bun run smoke`
- **Status:** verified

- [x] **P4.T1: Upgrade CI workflow actions off Node 20 majors** — covers: FR-3, AC-3
  - [x] **P4.T1.1: Verify latest Node 24-compatible major versions of `actions/checkout` and `actions/cache` and update `.github/workflows/ci.yml`**
- [x] **P4.T2: Eliminate `hp 50 vs 100` ordering flake in `tests/integration/revive.test.ts`** — covers: FR-4, AC-4
  - [x] **P4.T2.1: Diagnose and fix the message-ordering race in `tests/integration/revive.test.ts` without weakening revive HP assertions**
  - [x] **P4.T2.2: Verify `tests/integration/revive.test.ts` passes 10 consecutive runs cleanly**

**Result:** verified
**Checkpoint:** f48d8ad
**Evidence:** conductor/tracks/20261207-sim-client-cleanup/verification/phase-4.md
