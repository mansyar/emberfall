# Flame Wand and Chain Spark: burn and chain mechanics — Implementation Plan

> **Branch:** `feat/20261208-flame-wand-chain-spark`
> **Base:** `main` @ `9f3a70658310c8282cb81357dd7a4c303b4ea07c`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Content Schemas, Weapons, and Burn Cards

- **Goal:** Add discriminated `cone` and `chain` weapon schemas, register `FLAME_WAND` (`wireId: 4`) and `CHAIN_SPARK` (`wireId: 5`), extend `cardModifiersSchema` with burn fields, and add `w_flame`, `w_spark`, `kindling`, and `wildfire` (`CARDS_PER_BUNDLE = 14`).
- **Depends on:** none
- **Covers:** FR-1, FR-2, NFR-1, NFR-3, AC-1, AC-2
- **Touches:** `content/src/schemas.ts`, `content/src/weapons.ts`, `content/src/cards.ts`, `content/src/index.ts`, `content/src/*.test.ts`, `tests/unit/*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 81255e9
- **Evidence:** conductor/tracks/20261208-flame-wand-chain-spark/verification/phase-1.md

- [x] **P1.T1: Extend weapon schema and catalog with Flame Wand and Chain Spark** — covers: FR-1, AC-1
  - [x] **P1.T1.1: Write failing schema and lookup tests for `cone` and `chain` weapons (including invalid cone angle, chain range, and duplicate `wireId` rejections)**
  - [x] **P1.T1.2: Add `coneWeaponSchema` and `chainWeaponSchema` to `weaponSchema` and export `FLAME_WAND` and `CHAIN_SPARK` in `content/src/weapons.ts`**
- [x] **P1.T2: Extend card modifiers and add weapon/burn cards** — covers: FR-2, NFR-3, AC-2
  - [x] **P1.T2.1: Write failing content tests for `w_flame`, `w_spark`, `kindling`, `wildfire`, and negative burn modifier validation**
  - [x] **P1.T2.2: Add optional `burnDamagePerSecond`, `burnDurationMs`, `burnSpreadCount` to `cardModifiersSchema`, update `CARDS_PER_BUNDLE` to `14`, and append the four cards to `CARDS_DATA`**

## Phase 2: Shared Loadout Resolution & Wire Protocol v9

- **Goal:** Resolve `cone`/`chain`/burn stats in `shared/src/loadout.ts`, bump `PROTOCOL_VERSION` to `9` with `burning` enemy/boss status flags and `ChainArcMessage` (`MESSAGE_TAG.chainArc = 28`), and plumb the wire types through server and client boundaries.
- **Depends on:** Phase 1
- **Covers:** FR-3, FR-4, NFR-1, NFR-2, AC-3, AC-4
- **Touches:** `shared/src/loadout.ts`, `shared/src/protocol.ts`, `shared/src/codec.ts`, `shared/src/index.ts`, `shared/src/*.test.ts`, `server/src/rooms.ts`, `server/src/sim/world.ts`, `server/src/sim/enemies.ts`, `server/src/sim/boss.ts`, `client/src/net/connection.ts`, `client/src/game/entity-sync.ts`, `client/src/game/game.ts`, `tests/unit/*.test.ts`
- **Verification:** `bun run verify && bun run test:e2e:smoke`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 2180e33
- **Evidence:** conductor/tracks/20261208-flame-wand-chain-spark/verification/phase-2.md

- [x] **P2.T1: Resolve cone, chain, and burn stats in `computeStats`** — covers: FR-3, AC-3
  - [x] **P2.T1.1: Write failing unit tests for `flamewand` + `kindling` + `sharpened_embers` burn DPS scaling and `spark` + `through_and_through` `chainJumps` calculation**
  - [x] **P2.T1.2: Extend `WeaponProfile`, `CardModifiers`, `PlayerStats`, and `computeStats` in `shared/src/loadout.ts`**
- [x] **P2.T2: Bump protocol to v9 with `burning` status flags and `ChainArcMessage`** — covers: FR-4, NFR-2, AC-4
  - [x] **P2.T2.1: Write failing codec round-trip tests for `burning` on `SnapshotEnemy`/`SnapshotBoss`, `ChainArcMessage` (2–8 points), and v8 `version_mismatch` rejection**
  - [x] **P2.T2.2: Update `shared/src/protocol.ts`, `shared/src/codec.ts`, and wire-boundary callers in `server/` and `client/`**

## Phase 3: Server Burn DoT and Wildfire Spread

- **Goal:** Implement server-authoritative Burn DoT ticking on enemies and bosses (with Shield Wall bypass once ignited, duration refresh, lethal kill/ember credit, and clean teardown) plus non-recursive `wildfire` spread on initial apply and burning death.
- **Depends on:** Phase 2
- **Covers:** FR-6, NFR-1, AC-6
- **Touches:** `server/src/sim/world-types.ts`, `server/src/sim/world-helpers.ts`, `server/src/sim/burn.ts`, `server/src/sim/world.ts`, `server/src/sim/enemies.ts`, `server/src/sim/boss.ts`, `server/src/sim/combat.ts`, `server/src/sim/nights.ts`, `tests/unit/*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 08e105c
- **Evidence:** conductor/tracks/20261208-flame-wand-chain-spark/verification/phase-3.md

- [x] **P3.T1: Add Burn state, ticking, and lethal kill credit for enemies and bosses** — covers: FR-6, AC-6
  - [x] **P3.T1.1: Write failing unit tests covering Burn duration refresh, `max(existingDps, newDps)`, boss Shield Wall bypass once burning, Cinder non-detonation on Burn kill, ember pity credit, downed-shooter persistence, and snapshot `burning` flag**
  - [x] **P3.T1.2: Implement `server/src/sim/burn.ts`, store burn state on `EnemyState` and `BossEntity`, tick Burn in world step, and clear burn on death/restart/night-clear**
- [x] **P3.T2: Implement non-recursive Wildfire spread** — covers: FR-6, AC-6
  - [x] **P3.T2.1: Write failing unit tests verifying `wildfire` spreads to 1 nearest unburned enemy within `120 px` on initial apply and on burning death, without recursive cascading**
  - [x] **P3.T2.2: Wire `applyBurn` and `spreadBurn` into hit application and burning-enemy death handling**

## Phase 4: Server Flame Wand Cone & Chain Spark Jump Resolution

- **Goal:** Resolve Flame Wand `kind: 'cone'` ticks server-side on `ShotMessage` and resolve Chain Spark `kind: 'chain'` secondary jumps on primary `acceptHit` with `chainArc` broadcasts.
- **Depends on:** Phase 3
- **Covers:** FR-5, FR-7, NFR-1, AC-5, AC-7
- **Touches:** `server/src/sim/combat.ts`, `server/src/sim/world-types.ts`, `server/src/sim/world-helpers.ts`, `server/src/sim/world.ts`, `server/src/rooms.ts`, `tests/unit/*.test.ts`, `tests/integration/*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 00bb6a1
- **Evidence:** conductor/tracks/20261208-flame-wand-chain-spark/verification/phase-4.md

- [x] **P4.T1: Resolve Flame Wand cone attacks on `ShotMessage`** — covers: FR-5, AC-5
  - [x] **P4.T1.1: Write failing unit/integration tests for cone angle/range inclusion, Warden Shield Wall blocking, outside-light/Last Ember multipliers, Burn application, `HitResult` emission, and per-player cone tick rate guard**
  - [x] **P4.T1.2: Implement server-side cone hit resolution in `server/src/sim/combat.ts` and wire it in `server/src/rooms.ts` when handling `ShotMessage`**
- [x] **P4.T2: Resolve Chain Spark secondary hops and broadcast `chainArc`** — covers: FR-7, AC-7
  - [x] **P4.T2.1: Write failing unit/integration tests for nearest-unvisited jumps within `160 px`, `2 + pierceFlat` hop cap, 100% damage, primary-kill origin preservation, zero-neighbor suppression, Kindling Burn on jumped targets, and `chainArc` broadcast**
  - [x] **P4.T2.2: Implement chain-hop resolution in `server/src/sim/combat.ts` and broadcast `ChainArcMessage` from `server/src/rooms.ts`**

## Phase 5: Client Firing, Cone/Arc/Burn Visuals, HUD, and Audio

- **Goal:** Support Flame Wand continuous cone firing/VFX, Chain Spark bolt + `chainArc` lightning renderer, burning ember particles on enemies and bosses, HUD weapon readouts, and distinct `weapon.fire.flamewand` / `weapon.fire.spark` audio cues.
- **Depends on:** Phase 4
- **Covers:** FR-8, NFR-3, NFR-4, AC-8
- **Touches:** `client/src/game/combat-controller.ts`, `client/src/game/ammo.ts`, `client/src/game/entity-sync.ts`, `client/src/game/game.ts`, `client/src/game/game-types.ts`, `client/src/game/presentation.ts`, `client/src/render/combat.ts`, `client/src/render/vfx.ts`, `client/src/render/particles.ts`, `client/src/render/actors.ts`, `client/src/render/boss.ts`, `client/src/ui/hud.ts`, `client/src/audio/cues.ts`, `client/src/audio/events.ts`, `client/src/audio/synth.ts`, `client/src/audio/types.ts`, `tests/unit/*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** c1520a5
- **Evidence:** conductor/tracks/20261208-flame-wand-chain-spark/verification/phase-5.md

- [x] **P5.T1: Update client firing, ammo, and HUD for Flame Wand and Chain Spark** — covers: FR-8, NFR-3, AC-8
  - [x] **P5.T1.1: Update `combat-controller.ts` so `kind === 'cone'` sends `ShotMessage` at `fireRatePerSecond` without spawning local projectiles, cancels cleanly on weapon swap, and `kind === 'chain'` fires the cyan-white spark bolt**
  - [x] **P5.T1.2: Verify HUD displays `Flame Wand` / `Chain Spark` and updates magazine capacity (40 / 10) on swap**
- [x] **P5.T2: Render flame cones, lightning arcs, and burning enemy/boss particles** — covers: FR-8, NFR-4, AC-8
  - [x] **P5.T2.1: Add local and remote Flame Wand cone VFX in `render/combat.ts` / `render/vfx.ts`**
  - [x] **P5.T2.2: Render jagged lightning segments on `chainArc` events and rising ember/flame particles on burning enemies and bosses (respecting particle caps and <= 3 Hz flash rules)**
- [x] **P5.T3: Add `weapon.fire.flamewand` and `weapon.fire.spark` audio cues** — covers: FR-8, NFR-4, AC-8
  - [x] **P5.T3.1: Add procedural/sample cues for `weapon.fire.flamewand` and `weapon.fire.spark` wired to both local fire and remote `ShotEventMessage` with distance attenuation, plus unit tests**

## Phase 6: Dev Console Support & Protocol v9 E2E Verification

- **Goal:** Verify `DEV_TOOLS=1` dev console commands and tab-completion for the new weapons and cards, and confirm 2-client Playwright E2E smoke passes on protocol v9.
- **Depends on:** Phase 5
- **Covers:** FR-9, NFR-1, AC-9, AC-10
- **Touches:** `server/src/dev.ts`, `client/src/dev/autocomplete.ts`, `tests/unit/*.test.ts`, `tests/e2e/*.spec.ts`
- **Verification:** `bun run verify && bun run test:e2e:smoke`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** f27238c
- **Evidence:** conductor/tracks/20261208-flame-wand-chain-spark/verification/phase-6.md

- [x] **P6.T1: Verify dev console weapon/card commands and autocomplete** — covers: FR-9, AC-9
  - [x] **P6.T1.1: Add unit tests confirming `weapon flamewand`, `weapon spark`, `card kindling`, `card wildfire`, `card w_flame`, and `card w_spark` work under `DEV_TOOLS=1` and appear in client autocomplete**
  - [x] **P6.T1.2: Update `server/src/dev.ts` or `client/src/dev/autocomplete.ts` if any static lists need the new IDs**
- [x] **P6.T2: Verify 2-client Playwright E2E smoke on protocol v9** — covers: AC-10
  - [x] **P6.T2.1: Run `bun run test:e2e:smoke` and fix any protocol v9 fixture expectations**

## Phase R1: Review Fixes

- **Goal:** Resolve Round 1 review findings F1–F8 with regression tests.
- **Depends on:** Phase 6
- **Covers:** F1, F2, F3, F4, F5, F6, F7, F8
- **Touches:** `server/src/sim/combat.ts`, `server/src/sim/world.ts`, `server/src/server.ts`, `content/src/cards.ts`, `shared/src/loadout.ts`, `shared/src/protocol.ts`, `client/src/game/entity-sync.ts`, `tests/unit/cone-chain.test.ts`, `tests/unit/content.test.ts`, `tests/integration/cone-chain.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 9d572cf
- **Evidence:** conductor/tracks/20261208-flame-wand-chain-spark/verification/phase-R1.md

- [x] **R1.T1: Fix lethal cone iteration (F1), forged cone/chain hit validation (F2), chainArc seq guard (F4), and restartRun cone rate reset (F5)** — covers: F1, F2, F4, F5
- [x] **R1.T2: Suppress ShotEventMessage broadcast on rejected/throttled cone shots (F3)** — covers: F3
- [x] **R1.T3: Fix kindling card copy (F6), JSDoc comments (F7), and burnGateAtMs despawn cleanup (F8)** — covers: F6, F7, F8
