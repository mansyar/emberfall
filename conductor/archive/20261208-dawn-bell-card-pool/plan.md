# Dawn Bell and the full ~22-card pool — Implementation Plan

> **Branch:** `feat/20261208-dawn-bell-card-pool`
> **Base:** `main` @ `102c2c7ab605df8c02b959b77e6eb198d7f40c57`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Content Catalog & Shared Loadout Stats

- **Goal:** Define the `pulse` weapon schema, Dawn Bell (`wireId: 6`), all 8 remaining cards (22 total), and full `computeStats` resolution in `@emberfall/content` and `@emberfall/shared`.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-3, FR-9, NFR-3, AC-1, AC-2
- **Touches:** `content/src/schemas.ts`, `content/src/weapons.ts`, `content/src/cards.ts`, `content/src/index.ts`, `shared/src/loadout.ts`, `shared/src/index.ts`, `tests/unit/content*.test.ts`, `tests/unit/loadout*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P1.T1: Add `pulseWeaponSchema` and `DAWN_BELL` (`wireId: 6`) to content schemas and weapons** — covers: FR-1
- [x] **P1.T2: Add `w_bell` and the 7 remaining upgrade cards, update `CARDS_PER_BUNDLE` to `22`, and extend `cardModifiersSchema`** — covers: FR-1, FR-2
- [x] **P1.T3: Extend `computeStats` in `shared/src/loadout.ts` for pulse stats, magazine scaling, Split Shot per-archetype scaling, Ember Sight crit math, Kind Hands, Shared Warmth, Second Dawn, and Ember Pact `maxHp >= 10` clamp** — covers: FR-3, FR-9
- [x] **P1.T4: Add/update unit tests for 6-weapon / 22-card content validation and `computeStats` coverage** — covers: AC-1, AC-2, NFR-3

**Result:** verified
**Checkpoint:** 921e13e
**Evidence:** conductor/tracks/20261208-dawn-bell-card-pool/verification/phase-1.md

## Phase 2: Wire Protocol v10 & Codec

- **Goal:** Bump `PROTOCOL_VERSION` to `10` with `ENEMY_STATUS_FLAG.slowed`, `bellPulse`, player `shield`, and 4-card `OfferMessage` encoding/decoding.
- **Depends on:** Phase 1
- **Covers:** FR-4, NFR-1, NFR-3, AC-3
- **Touches:** `shared/src/protocol.ts`, `shared/src/codec.ts`, `shared/src/index.ts`, `server/src/sim/world.ts`, `server/src/sim/world-types.ts`, `server/src/rooms.ts`, `client/src/net/connection.ts`, `client/src/game/game-types.ts`, `client/src/game/entity-sync.ts`, `client/src/game/simulation-controller.ts`, `tests/unit/codec*.test.ts`, `tests/unit/protocol*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P2.T1: Bump `PROTOCOL_VERSION` to `10` and add `ENEMY_STATUS_FLAG.slowed`, `bellPulse`, player `shield`, revive shield payload, and 4-card `OfferMessage` support in `protocol.ts` and `codec.ts`** — covers: FR-4, NFR-1
- [x] **P2.T2: Update server/client message producers and consumers to compile cleanly against v10 message shapes** — covers: FR-4
- [x] **P2.T3: Add codec round-trip, v9 rejection, and snapshot byte-budget unit tests** — covers: AC-3, NFR-1, NFR-3

**Result:** verified
**Checkpoint:** 552ebcc
**Evidence:** conductor/tracks/20261208-dawn-bell-card-pool/verification/phase-2.md

## Phase 3: Server Simulation — Pulse, Slow, Crits, Kind Hands, Ember Pact & Second Dawn

- **Goal:** Implement server-authoritative slow timers, Dawn Bell pulse resolution, crit hit-validation ceiling, Kind Hands revive speed + 5 s overshield, Ember Pact HP clamp, Second Dawn 4-card offers, and Dev Console support.
- **Depends on:** Phase 2
- **Covers:** FR-5, FR-6, FR-7, FR-8, FR-9, FR-10, FR-12, NFR-3, AC-4, AC-5, AC-6, AC-7, AC-8
- **Touches:** `server/src/sim/combat.ts`, `server/src/sim/enemies.ts`, `server/src/sim/boss.ts`, `server/src/sim/revive.ts`, `server/src/sim/loadout.ts`, `server/src/sim/nights.ts`, `server/src/sim/world.ts`, `server/src/sim/world-types.ts`, `server/src/sim/world-helpers.ts`, `server/src/rooms.ts`, `server/src/dev.ts`, `tests/unit/*.test.ts`, `tests/integration/*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P3.T1: Add enemy/boss slow state (40% enemy / 20% boss for 3 s, refreshing on reapply) and Dawn Bell pulse resolution + `bellPulse` broadcast** — covers: FR-5
- [x] **P3.T2: Update server hit validation ceiling to accept valid `Ember Sight` crits while keeping Burn DoT non-critting** — covers: FR-6
- [x] **P3.T3: Implement `Kind Hands` revive speed bonus (additive with Last Ember) and 5 s 25% max-HP overshield grant on revive completion (reviver + revived)** — covers: FR-7
- [x] **P3.T4: Implement `Ember Pact` HP clamp on pick, `Second Dawn` 4-card offer generation (with pool exhaustion fallback), and Dev Console `card` / `loadout` support for all 22 cards** — covers: FR-9, FR-10, FR-12
- [x] **P3.T5: Add unit and integration tests covering Dawn Bell pulse/slow, crit validation, Kind Hands revive/shield, Ember Pact clamp, and Second Dawn 4-card offers** — covers: AC-4, AC-5, AC-6, AC-8, NFR-3

**Result:** verified
**Checkpoint:** cefa594
**Evidence:** conductor/tracks/20261208-dawn-bell-card-pool/verification/phase-3.md

## Phase 4: Client Combat, Overshield & Shared Warmth Aura

- **Goal:** Wire client-side Dawn Bell cooldown firing & self/ally pulse healing, Split Shot per-archetype firing, Ember Sight crit rolls, Kind Hands overshield absorption/decay, Shared Warmth self + 80 px ally aura regen, and Ember Pact HP clamp.
- **Depends on:** Phase 3
- **Covers:** FR-5, FR-6, FR-7, FR-8, FR-9, AC-4, AC-5, AC-6, AC-7
- **Touches:** `client/src/game/ammo.ts`, `client/src/game/combat-controller.ts`, `client/src/game/projectiles.ts`, `client/src/game/health.ts`, `client/src/game/revive.ts`, `client/src/game/simulation-controller.ts`, `client/src/game/entity-sync.ts`, `client/src/game/game.ts`, `client/src/game/game-types.ts`, `client/src/game/feedback.ts`, `tests/unit/*.test.ts`, `client/**/*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P4.T1: Support cooldown-based Dawn Bell firing (no ammo/reload, fire-rate & light-bonus scaling) and `bellPulse` self/ally heal handling** — covers: FR-5
- [x] **P4.T2: Support `Split Shot` extra pellets (8° default fan spread on zero-spread weapons), Flame Wand widened cone, Dawn Bell widened pulse radius, and `Ember Sight` direct/chain/pulse crit rolls** — covers: FR-6
- [x] **P4.T3: Implement client-side 5 s overshield absorption (depletes before HP, clears on expiry/down) and `Kind Hands` revive channel speed** — covers: FR-7
- [x] **P4.T4: Implement `Shared Warmth` continuous self regen (+1 HP/s anywhere) + stacking +1 HP/s ally aura within 80 px, and `Ember Pact` HP clamp on loadout update** — covers: FR-8, FR-9
- [x] **P4.T5: Add unit tests for client ammo/cooldown, crit rolls, overshield damage absorption, and Shared Warmth aura regen** — covers: AC-4, AC-5, AC-6, AC-7

**Result:** verified
**Checkpoint:** a2079af
**Evidence:** conductor/tracks/20261208-dawn-bell-card-pool/verification/phase-4.md

## Phase 5: Client Visuals, 4-Card Dawn UI, HUD, Audio & Dev Autocomplete

- **Goal:** Deliver accessible visuals, HUD, 4-card Dawn overlay, Web Audio cues, and dev-console autocomplete for Dawn Bell and all 7 new cards.
- **Depends on:** Phase 4
- **Covers:** FR-10, FR-11, FR-12, NFR-2, NFR-4, AC-9
- **Touches:** `client/src/render/combat.ts`, `client/src/render/vfx.ts`, `client/src/render/actors.ts`, `client/src/render/boss.ts`, `client/src/render/markers.ts`, `client/src/ui/dawn.ts`, `client/src/ui/hud.ts`, `client/src/styles/dawn.css`, `client/src/styles/hud.css`, `client/src/audio/cues.ts`, `client/src/audio/synth.ts`, `client/src/audio/events.ts`, `client/src/dev/autocomplete.ts`, `client/src/game/debug-bridge.ts`, `client/src/game/presentation.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P5.T1: Render Dawn Bell expanding warm-gold pulse ring (`?art=off` fallback), slowed enemy frost/indigo tint + shape marker, Shared Warmth 80 px subtle ring, and crit hit-flash/hit-stop accent** — covers: FR-11, NFR-2
- [x] **P5.T2: Add overshield segment to player HP bar/HUD and Dawn Bell cooldown indicator in weapon HUD (omitting ammo count)** — covers: FR-11, NFR-2
- [x] **P5.T3: Update Dawn overlay (`dawn.ts`, `dawn.css`) to lay out 3 or 4 cards cleanly at 1280×720 with keyboard shortcuts `1`–`4`** — covers: FR-10, NFR-2
- [x] **P5.T4: Add Web Audio Dawn Bell chime and crit accent cues (procedural synth fallback, zero new deps) and update dev-console card autocomplete for all 22 cards** — covers: FR-11, FR-12, NFR-4

**Result:** verified
**Checkpoint:** fae4158
**Evidence:** conductor/tracks/20261208-dawn-bell-card-pool/verification/phase-5.md

## Phase 6: Wire E2E Smoke & Coverage Verification

- **Goal:** Verify protocol v10 end-to-end across 2 real browser clients and confirm the headless simulation and coverage gate (`>= 80%`) remain green with the full 22-card pool.
- **Depends on:** Phase 5
- **Covers:** FR-4, FR-10, NFR-1, NFR-3, AC-8, AC-9
- **Touches:** `tests/e2e/*.spec.ts`, `scripts/sim.ts`, `server/src/sim/*.ts`
- **Verification:** `bun run verify && bun run test:e2e:smoke && bun run test:coverage`
- **Status:** verified

- [x] **P6.T1: Run and update any E2E smoke or headless simulation assertions affected by protocol v10 and the 22-card pool** — covers: FR-4, FR-10, AC-8, AC-9
- [x] **P6.T2: Verify `bun run test:coverage` meets the `>= 80%` gate on new `shared/` and `server/` code and `bun run test:e2e:smoke` passes cleanly** — covers: NFR-3, AC-8, AC-9

**Result:** verified
**Checkpoint:** 45a9551
**Evidence:** conductor/tracks/20261208-dawn-bell-card-pool/verification/phase-6.md


## Phase R1: Review Fixes

- **Goal:** Resolve Round 1 review findings F1–F8 across client HUD/loadout/revive/aura, server combat crits/jitter/hit-guard, and codec validation.
- **Depends on:** Phase 6
- **Covers:** F1, F2, F3, F4, F5, F6, F7, F8
- **Touches:** `client/src/main.ts`, `client/src/game/game.ts`, `client/src/game/run-controller.ts`, `client/src/game/presentation.ts`, `client/src/ui/hud.ts`, `client/src/styles/hud.css`, `server/src/sim/combat.ts`, `shared/src/codec.ts`, `tests/unit/*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **R1.T1: Resolve F1 & F2 — apply Kind Hands reviver overshield in `onReviveBurst` and sync `ammo.magazineSize` in `applyLoadout` for `deep_pockets`** — covers: F1, F2
- [x] **R1.T2: Resolve F3 & F8 — roll `Ember Sight` crits in `resolveConeShot`/`resolveBellPulse`, reject `pulse` in `acceptHit`, and add small arrival-jitter grace in `resolveBellPulse`** — covers: F3, F8
- [x] **R1.T3: Resolve F4, F5 & F7 — wire `cooldownProgress` into Dawn Bell HUD bar, preserve shield in `sendState()` and fix `.hud-meter-fill--shield` positioning/gradient, and hide local aura ring when downed** — covers: F4, F5, F7
- [x] **R1.T4: Resolve F6 & add regression tests for F1–F8** — covers: F6, F1, F2, F3, F4, F5, F7, F8

**Result:** verified
**Checkpoint:** 59c0e46
**Evidence:** conductor/tracks/20261208-dawn-bell-card-pool/verification/phase-R1.md
