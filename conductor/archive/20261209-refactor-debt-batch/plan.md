# Refactor debt batch: RM-25–RM-29 — Implementation Plan

> **Branch:** `refactor/20261209-refactor-debt-batch`
> **Base:** `main` @ `8ab5b0c8bd88c4ae0248bcf83a1dc4aa99f1ed69`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Split oversized test files by subject (RM-28)

- **Goal:** Every test file >1,000 lines split by subject; assertions and test count preserved.
- **Depends on:** none
- **Covers:** FR-1, AC-1
- **Touches:** `tests/unit/protocol.test.ts`, `tests/unit/world.test.ts`, `tests/unit/dev-edits.test.ts`, `tests/unit/content.test.ts`, `tests/integration/dev-console.test.ts`, `tests/unit/protocol-*.test.ts`, `tests/unit/world-*.test.ts`, `tests/unit/dev-edits-*.test.ts`, `tests/unit/content-*.test.ts`, `tests/integration/dev-console-*.test.ts`
- **Verification:** `bun run verify` + test-count ≥ 1,504 baseline check
- **Status:** verified

- [x] **P1.T1: Split protocol.test.ts** — covers: FR-1
  - [x] **P1.T1.1: Codec/round-trip/malformed/range/encode describes → `protocol-codec.test.ts`**
  - [x] **P1.T1.2: Version-typed message-tag describes (v4–v10) → `protocol-messages.test.ts`**
- [x] **P1.T2: Split world.test.ts** — covers: FR-1
  - [x] **P1.T2.1: Lifecycle/damage/end/bleedout/revive describes → `world-lifecycle.test.ts`**
  - [x] **P1.T2.2: Determinism/stoke/flare/loadout describes → `world-systems.test.ts`**
- [x] **P1.T3: Split dev-edits.test.ts and dev-console.test.ts by subject** — covers: FR-1
- [x] **P1.T4: Split content.test.ts by subject (weapons/cards/enemies/bosses/nights)** — covers: FR-1
- [x] **P1.T5: Confirm identical test count/names vs baseline; shared helpers extracted once, imported by splits** — covers: AC-1

## Phase 2: Remove dead exports (RM-29)

- **Goal:** Provably unused exports removed from shared constants and content schemas; nothing else removed.
- **Depends on:** Phase 1
- **Covers:** FR-2, AC-2
- **Touches:** `shared/src/constants.ts`, `shared/src/index.ts`, `content/src/schemas.ts`, `content/src/index.ts`
- **Verification:** `bun run verify` + zero-reference grep per removed symbol
- **Status:** verified

- [x] **P2.T1: Inventory exports and usages across src, tests, scripts — including barrel re-exports** — covers: FR-2
- [x] **P2.T2: Remove proven-unused constants exports** — covers: FR-2
- [x] **P2.T3: Remove proven-unused content-schema exports** — covers: FR-2
- [x] **P2.T4: Confirm typecheck + full suite clean with removals; ambiguous exports retained and listed** — covers: AC-2

## Phase 3: Split game-types.ts into core and visuals (RM-26)

- **Goal:** `game-types.ts` replaced by core/visuals type modules; `game-types → render/combat` coupling removed.
- **Depends on:** Phase 2
- **Covers:** FR-3, AC-3
- **Touches:** `client/src/game/game-types.ts`, `client/src/game/*-types.ts`, `client/src/game/boss-controller.ts`, `client/src/game/combat-controller.ts`, `client/src/game/debug-bridge.ts`, `client/src/game/entity-sync.ts`, `client/src/game/presentation.ts`, `client/src/game/game.ts`, `client/src/game/run-controller.ts`, `client/src/game/simulation-controller.ts`, `client/src/game/visual-motion.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P3.T1: Classify every exported type as core or visuals; map the 9 importers** — covers: FR-3
- [x] **P3.T2: Create core/visuals modules; move types with no semantics change** — covers: FR-3
- [x] **P3.T3: Update importers; break the game-types → render/combat import direction** — covers: FR-3
- [x] **P3.T4: Delete game-types.ts; typecheck + suite green** — covers: AC-3

## Phase 4: Split render/combat.ts arena vs FX (RM-25)

- **Goal:** Arena construction and combat-FX geometry in separate modules; render order unchanged.
- **Depends on:** Phase 3
- **Covers:** FR-4, AC-4
- **Touches:** `client/src/render/combat.ts`, `client/src/render/arena*.ts`, `client/src/render/fx*.ts`, `client/src/game/combat-controller.ts`, `client/src/game/entity-sync.ts`, `client/src/game/presentation.ts`, `client/src/game/game.ts`
- **Verification:** `bun run verify` (includes e2e/smoke render checks)
- **Status:** verified

- [x] **P4.T1: Inventory combat.ts sections: arena construction vs FX geometry vs shared helpers** — covers: FR-4
- [x] **P4.T2: Extract arena-construction module; update importers** — covers: FR-4
- [x] **P4.T3: Extract combat-FX geometry module; update remaining importers** — covers: FR-4
- [x] **P4.T4: Confirm canvas layer ordering unchanged via e2e/smoke; delete superseded sections** — covers: AC-4

## Phase 5: dev.ts command table (RM-27)

- **Goal:** Verb dispatch is table-driven (reusing the existing verb-metadata table); commands/help/output identical.
- **Depends on:** Phase 4
- **Covers:** FR-5, AC-5
- **Touches:** `server/src/dev.ts`
- **Verification:** `bun run verify` (dev-console unit/integration/e2e tests pin output)
- **Status:** verified

- [x] **P5.T1: Inventory every verb, its handler, help text, and pinned test expectations** — covers: FR-5
- [x] **P5.T2: Build command table keyed by verb; migrate dispatch off switch; unknown-verb error preserved** — covers: FR-5
- [x] **P5.T3: Confirm dev-console tests green with zero expectation changes** — covers: AC-5
