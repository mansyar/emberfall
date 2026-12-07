# Arsenal foundation: weapon schema, Scattergun, and Needle Bow — Implementation Plan

> **Branch:** `feat/20261207-arsenal-foundation`
> **Base:** `main` @ `864f36cd016d3539f2653541681c87763b96a47d`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Content Weapon Schema, Catalog, and Weapon Cards

- **Goal:** Define the discriminated `weaponSchema`, ship `ember_pistol`, `scatter`, and `needle` in `@emberfall/content`, and add `w_scatter` and `w_needle` weapon cards with full Zod validation.
- **Depends on:** none
- **Covers:** FR-1, FR-2, AC-1, AC-2, NFR-3
- **Touches:** `content/src/schemas.ts`, `content/src/weapons.ts`, `content/src/cards.ts`, `content/src/index.ts`, `tests/unit/content.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** a00a847
- **Evidence:** conductor/tracks/20261207-arsenal-foundation/verification/phase-1.md

- [x] **P1.T1: Add discriminated `weaponSchema` and weapon catalog (`ember_pistol`, `scatter`, `needle`)** — covers: FR-1
  - [x] **P1.T1.1: Write failing content schema tests for weapon fields, unique `wireId`, and lookup helpers**
  - [x] **P1.T1.2: Implement `weaponSchema` (`kind: 'projectile'`), `WEAPONS`, `PISTOL` alias, `DEFAULT_WEAPON_ID`, `weaponById`, and `weaponByWireId`**
- [x] **P1.T2: Extend `cardSchema` for weapon replacement and neutral tag (`tag: 0`) and add `w_scatter` and `w_needle`** — covers: FR-2
  - [x] **P1.T2.1: Write failing content tests for `replacesWeaponId` referential validation and neutral-tag weapon cards**
  - [x] **P1.T2.2: Update `cardSchema`, `contentSchema`, and `CARDS_DATA` with `w_scatter` and `w_needle`**

## Phase 2: Shared Loadout Resolution and Protocol v8

- **Goal:** Make `computeStats` weapon-aware and bump the binary wire protocol to v8 carrying 1-byte `weaponId` on `shot`, `shotEvent`, `snapshot.players`, and `loadout` across shared, server, and client.
- **Depends on:** Phase 1
- **Covers:** FR-3, FR-4, AC-3, AC-4, NFR-1, NFR-2
- **Touches:** `shared/src/loadout.ts`, `shared/src/protocol.ts`, `shared/src/codec.ts`, `shared/src/index.ts`, `server/src/rooms.ts`, `server/src/sim/world.ts`, `server/src/sim/world-types.ts`, `server/src/sim/loadout.ts`, `client/src/net/connection.ts`, `client/src/game/game.ts`, `client/src/game/combat-controller.ts`, `client/src/game/entity-sync.ts`, `client/src/game/run-controller.ts`, `tests/unit/loadout.test.ts`, `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts`, `tests/integration/helpers.ts`, `tests/integration/rooms.test.ts`, `tests/integration/combat-loop.test.ts`, `tests/integration/dawn-cards.test.ts`
- **Verification:** `bun run verify && bun run test:e2e:smoke`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 01ebfc8
- **Evidence:** conductor/tracks/20261207-arsenal-foundation/verification/phase-2.md

- [x] **P2.T1: Extend `shared/src/loadout.ts` for active weapon profiles** — covers: FR-3
  - [x] **P2.T1.1: Write failing unit tests for `computeStats` combining active weapon (`basePierce`, `magazineSize`, `reloadMs`, `pellets`, `spreadDeg`, `range`, `projectileSpeed`, `projectileRadius`) with passive card stacks**
  - [x] **P2.T1.2: Implement weapon-aware `WeaponProfile`, `PlayerStats`, and `computeStats`**
- [x] **P2.T2: Bump wire protocol to `PROTOCOL_VERSION = 8` with 1-byte `weaponId`** — covers: FR-4
  - [x] **P2.T2.1: Write failing codec round-trip, v7 rejection, and snapshot byte-budget tests**
  - [x] **P2.T2.2: Update `protocol.ts`, `codec.ts`, and server/client callers to encode and decode `weaponId` on `shot`, `shotEvent`, `snapshot.players`, and `loadout`**

## Phase 3: Server Weapon Switching, Offer Exclusion, and Multi-Pellet Hit Validation

- **Goal:** Track each player's active weapon and picked-weapon history in the server sim, enforce permanent per-run weapon offer exclusion and neutral-tag rules, and validate multi-pellet / per-weapon combat hits in `acceptHit`.
- **Depends on:** Phase 2
- **Covers:** FR-3, FR-5, AC-2, AC-3, AC-5, NFR-1
- **Touches:** `server/src/sim/loadout.ts`, `server/src/sim/combat.ts`, `server/src/sim/world.ts`, `server/src/sim/world-types.ts`, `server/src/sim/world-helpers.ts`, `server/src/sim/nights.ts`, `server/src/rooms.ts`, `tests/unit/loadout-offers.test.ts`, `tests/unit/damage.test.ts`, `tests/unit/world.test.ts`, `tests/integration/combat-loop.test.ts`, `tests/integration/dawn-cards.test.ts`, `tests/integration/restart-leave.test.ts`
- **Verification:** `bun run verify && bun run test:coverage`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 1650310
- **Evidence:** conductor/tracks/20261207-arsenal-foundation/verification/phase-3.md

- [x] **P3.T1: Implement weapon replacement, offer exclusion, neutral tag handling, and run-restart reset** — covers: FR-3
  - [x] **P3.T1.1: Write failing unit/integration tests for weapon swap keeping passive stacks, permanent weapon card exclusion per run, neutral `tag: 0` handling in `buildOffer`/`autoPickCard`/snapshot, and reset to `ember_pistol` on restart**
  - [x] **P3.T1.2: Update `server/src/sim/loadout.ts`, `world.ts`, `nights.ts`, and `rooms.ts` to track `weaponId` and handle weapon card picks**
- [x] **P3.T2: Implement weapon-aware multi-pellet and pierce validation in `acceptHit`** — covers: FR-5
  - [x] **P3.T2.1: Write failing unit/integration tests for 6-pellet Scattergun same-target bursts, 7th-pellet rejection, base-2 Needle Bow pierce + `Through and Through`, per-weapon range/damage ceilings, and Warden shield interaction**
  - [x] **P3.T2.2: Update `server/src/sim/combat.ts` and `world-helpers.ts` to validate per-sequence pellet/pierce hit budgets, weapon range/damage ceilings, and hit rate-limit headroom**

## Phase 4: Client Multi-Pellet Firing, Dynamic Ammo, and Weapon Visuals

- **Goal:** Drive client firing, cone pellet spread, projectile stepping, magazine/reload resets on swap, and weapon-distinct local/remote projectile visuals from the active weapon.
- **Depends on:** Phase 3
- **Covers:** FR-6, AC-6
- **Touches:** `client/src/game/ammo.ts`, `client/src/game/conditions.ts`, `client/src/game/combat-controller.ts`, `client/src/game/projectiles.ts`, `client/src/game/game.ts`, `client/src/game/game-types.ts`, `client/src/game/run-controller.ts`, `client/src/render/combat.ts`, `tests/unit/client-ammo.test.ts`, `tests/unit/client-projectiles.test.ts`, `tests/unit/client-pierce.test.ts`, `tests/unit/client-conditions.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 884f7a7
- **Evidence:** conductor/tracks/20261207-arsenal-foundation/verification/phase-4.md

- [x] **P4.T1: Drive `ammo.ts`, `conditions.ts`, and `CombatController.tryFire` from the active weapon** — covers: FR-6
  - [x] **P4.T1.1: Add unit tests for dynamic `reloadDurationMs(inLight, reloadMs)`, weapon swap magazine reset/reload cancel, and deterministic cone pellet angles**
  - [x] **P4.T1.2: Update `ammo.ts`, `conditions.ts`, `combat-controller.ts`, `game.ts`, and `run-controller.ts` to spawn multi-pellet cones and track per-projectile weapon parameters**
- [x] **P4.T2: Render distinct local projectiles and remote `ShotEventMessage` trails per weapon** — covers: FR-6
  - [x] **P4.T2.1: Update `render/combat.ts` and `combat-controller.ts` for Ember Pistol bolt, Scattergun 6-pellet cone trails, and Needle Bow long piercing bolt**

## Phase 5: HUD Weapon Readout, Dawn Card Tag Support, and Weapon Fire Audio

- **Goal:** Show the active weapon name in the HUD, render neutral-tag weapon cards cleanly in the dawn overlay, and add distinct local and remote-attenuated fire audio cues for Scattergun and Needle Bow.
- **Depends on:** Phase 4
- **Covers:** FR-7, AC-7, NFR-3, NFR-4
- **Touches:** `client/index.html`, `client/src/main.ts`, `client/src/ui/hud.ts`, `client/src/ui/dawn.ts`, `client/src/ui/tags.ts`, `client/src/styles/hud.css`, `client/src/styles/dawn.css`, `client/src/audio/cues.ts`, `client/src/audio/synth.ts`, `client/src/audio/index.ts`, `client/src/game/combat-controller.ts`, `tests/unit/client-audio-events.test.ts`, `tests/unit/client-ui-art.test.ts`, `tests/unit/audio-manifest.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** c2e2ba0
- **Evidence:** conductor/tracks/20261207-arsenal-foundation/verification/phase-5.md

- [x] **P5.T1: Add active weapon readout to HUD and neutral-tag styling to Dawn overlay** — covers: FR-7
  - [x] **P5.T1.1: Update `client/index.html`, `hud.ts`, `dawn.ts`, `tags.ts`, `main.ts`, and HUD/Dawn CSS; add unit tests for HUD weapon formatting and tag 0 rendering**
- [x] **P5.T2: Add `weapon.fire.scatter` and `weapon.fire.needle` audio cues and wire local/remote playback** — covers: FR-7
  - [x] **P5.T2.1: Register `weapon.fire.scatter` and `weapon.fire.needle` in `cues.ts`, `synth.ts`, and `audio/index.ts`, wire `combat-controller.ts` for both local and remote weapon fire, and add unit tests**

## Phase 6: Dev Console `weapon <id>` Command and End-to-End Verification

- **Goal:** Add the `DEV_TOOLS=1`-gated `weapon <id>` dev console command with client tab-completion and verify the complete Arsenal foundation end-to-end.
- **Depends on:** Phase 5
- **Covers:** FR-8, AC-8, AC-9, NFR-1
- **Touches:** `server/src/dev.ts`, `client/src/dev/autocomplete.ts`, `client/src/dev/console.ts`, `tests/unit/dev-parser.test.ts`, `tests/unit/dev-edits.test.ts`, `tests/unit/client-dev-autocomplete.test.ts`, `tests/integration/dev-console.test.ts`
- **Verification:** `bun run verify && bun run test:coverage && bun run test:e2e:smoke`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 293f7fa
- **Evidence:** conductor/tracks/20261207-arsenal-foundation/verification/phase-6.md

- [x] **P6.T1: Add server `weapon <id>` dev command and client tab-completion** — covers: FR-8
  - [x] **P6.T1.1: Write failing unit/integration tests for `weapon <id>` (valid IDs, invalid ID error, immediate loadout/snapshot update, and tab-completion)**
  - [x] **P6.T1.2: Implement `weapon` verb in `server/src/dev.ts` and autocomplete in `client/src/dev/autocomplete.ts`**


## Phase R1: Review Fixes

- **Goal:** Resolve review findings F1, F2, F3, and F4 from Round 1 review.
- **Depends on:** Phase 6
- **Covers:** F1, F2, F3, F4
- **Touches:** `server/src/sim/combat.ts`, `shared/src/codec.ts`, `server/src/sim/loadout.ts`, `client/src/game/game.ts`, `client/src/game/game-types.ts`, `client/src/render/combat.ts`, `shared/src/protocol.ts`, `tests/unit/damage.test.ts`, `tests/unit/protocol.test.ts`, `tests/unit/loadout-offers.test.ts`, `tests/unit/world.test.ts`
- **Verification:** `bun run verify && bun run test:coverage`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 3bf818b
- **Evidence:** conductor/tracks/20261207-arsenal-foundation/verification/phase-R1.md

- [x] **R1.T1: Resolve F1 (multi-target Scattergun cone hit budget in `acceptHit`)** — covers: F1
- [x] **R1.T2: Resolve F2 (raise `MAX_LOADOUT_CARDS` from 8 to 32 in `codec.ts`)** — covers: F2
- [x] **R1.T3: Resolve F3 (allow unpicked weapon cards in `buildOffer` while excluding picked ones)** — covers: F3
- [x] **R1.T4: Resolve F4 (clean up stale phase-scaffolding and protocol-version comments)** — covers: F4
