# The Gaunt (Night 7) — Implementation Plan

> **Branch:** `feat/20261209-the-gaunt-second-boss`
> **Base:** `main` @ `b4ff41291bcd9995783c10073582027f7989ff5a`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Gaunt Content Definition

- **Goal:** A strictly-validated Gaunt boss definition exists in content, is
  referenced by night 7, and carries the two-phase contract as data.
- **Depends on:** none
- **Covers:** FR-1, FR-9, FR-2 (night marking)
- **Touches:** `content/src/bosses.ts`, `content/src/nights.ts`, `content/src/schemas.ts`, `tests/unit/boss.test.ts`
- **Verification:** `bun run test`
- **Status:** verified
**Result:** verified
**Checkpoint:** 92b593b
**Evidence:** conductor/tracks/20261209-the-gaunt-second-boss/verification/phase-1.md

- [x] **P1.T1: Gaunt boss definition** — covers: FR-1, FR-9
  - [x] **P1.T1.1: Pick sprite/manifest entry and assign unique boss id/kind**
  - [x] **P1.T1.2: Encode 1P base HP (+50%/extra player), phase threshold, speeds, attack patterns/cooldowns as tuning constants**
- [x] **P1.T2: Night-7 reference and schema validation** — covers: FR-1, FR-2
  - [x] **P1.T2.1: Mark night 7 with the Gaunt in `content/src/nights.ts`**
  - [x] **P1.T2.2: Validation rejects duplicate boss ids/kinds and invalid night references (unit tests)**

## Phase 2: Server Sim — Spawn, Attacks, Phases, Victory

- **Goal:** The Gaunt fights server-authoritatively on night 7: spawns,
  escalates once at threshold, unlocks its phase-2 attack, and its death
  pays once and ends the run in victory.
- **Depends on:** Phase 1
- **Covers:** FR-2, FR-4, FR-5, FR-6, FR-7, FR-8, FR-10, FR-11 (server side)
- **Touches:** `server/src/sim/boss.ts`, `server/src/sim/nights.ts`, `server/src/sim/world.ts`, `server/src/sim/combat.ts`, `tests/unit/boss.test.ts`, `tests/integration/boss-entry.ts`
- **Verification:** `bun run test && bun run test:integration`
- **Status:** verified
**Result:** verified
**Checkpoint:** a23c3b7
**Evidence:** conductor/tracks/20261209-the-gaunt-second-boss/verification/phase-2.md

- [x] **P2.T1: Night-7 boss spawn** — covers: FR-2, FR-8
  - [x] **P2.T1.1: Spawn after 1 s warning at least-occupied clear point; untargetable until active**
  - [x] **P2.T1.2: Night-7 trash roster continues; Gaunt summons nothing**
- [x] **P2.T2: Attacks, phase transition, enrage** — covers: FR-4, FR-5, FR-6, FR-7, FR-10
  - [x] **P2.T2.1: Fire-only aggro, standoff pathing, soft push-out, no contact damage**
  - [x] **P2.T2.2: Cone + circle attacks resolve post-telegraph against shapes only, cooldown-gated**
  - [x] **P2.T2.3: Threshold stagger + speed-up once; phase-2 signature attack locked before transition; enrage parity**
- [x] **P2.T3: Death payout and run victory** — covers: FR-11
  - [x] **P2.T3.1: Payout exactly once; run ends in victory exactly once**
  - [x] **P2.T3.2: Fire-0 and full-wipe defeat paths pay nothing and clear the boss**

## Phase 3: Protocol and Client Presentation

- **Goal:** The Gaunt, its telegraphs, and phase state render on the client at
  Warden parity through the existing v7 boss block.
- **Depends on:** Phase 2
- **Covers:** FR-3, FR-12
- **Touches:** `shared/src/protocol.ts`, `client/src/render/boss.ts`, `client/src/game/boss.ts`, `client/src/ui/hud.ts`, `scripts/fetch-assets.ts`
- **Verification:** `bun check -b && bun lint && bun fmt --check && bun run build`
- **Status:** verified
**Result:** verified
**Checkpoint:** bd6d8be
**Evidence:** conductor/tracks/20261209-the-gaunt-second-boss/verification/phase-3.md

- [x] **P3.T1: Protocol carriage** — covers: FR-3
  - [x] **P3.T1.1: Gaunt/attack ids flow through the v7 boss block data-driven; bump only if a new field is required**
- [x] **P3.T2: Client rendering and HUD** — covers: FR-12
  - [x] **P3.T2.1: Manifest sprite entry fetched and rendered at boss scale**
  - [x] **P3.T2.2: Telegraphs (shape+color, ≤3 Hz) and boss HUD phase indication**

## Phase 4: Integrated Boss-Night Verification

- **Goal:** The full night-7 encounter is proven end-to-end, including edge
  cases, determinism, snapshot size, and loop performance.
- **Depends on:** Phase 3
- **Covers:** AC-1–AC-14 sweep, NFR-1, NFR-2, NFR-3, NFR-4
- **Touches:** `tests/integration/boss-entry.ts`, `tests/integration/victory-entry.ts`, `tests/e2e/boss.spec.ts`, `tests/unit/client-boss.test.ts`
- **Verification:** `bun run test:integration && bun run test:e2e:smoke && bun run smoke`
- **Status:** verified
**Result:** verified
**Checkpoint:** f4f5797
**Evidence:** conductor/tracks/20261209-the-gaunt-second-boss/verification/phase-4.md

- [x] **P4.T1: Edge-case suite** — covers: AC-4, AC-6, AC-7, AC-11, edge cases
  - [x] **P4.T1.1: Same-tick death/clock, enrage-in-stagger, warning/death hit rejection**
  - [x] **P4.T1.2: Mid-boss join snapshot; downed-players-on-kill payout**
- [x] **P4.T2: Determinism and budgets** — covers: AC-3, AC-13, AC-14, NFR-1–NFR-4
  - [x] **P4.T2.1: Same-seed replay equality; snapshot < 2 KB assertion**
  - [x] **P4.T2.2: 20 Hz loop sanity at 4 players + Gaunt + caps (e2e smoke)**

## Phase R1: Review Fixes

- **Goal:** Resolve review findings F1, F2 (see review.md).
- **Depends on:** Phase 4
- **Covers:** F1, F2
- **Touches:** `server/src/sim/boss.ts`, `client/src/game/boss-controller.ts`, `client/src/game/boss.ts`, `tests/unit/boss.test.ts`, `tests/unit/client-boss.test.ts`
- **Verification:** `bun run test && bun run test:integration && bun run test:e2e:smoke`
- **Status:** verified
**Result:** verified
**Checkpoint:** 889bb99
**Evidence:** conductor/tracks/20261209-the-gaunt-second-boss/verification/phase-R1.md

- [x] **R1.T1: Resolve F1** — covers: F1
  - [x] **R1.T1.1: Emit one bossAttack event per triple_grave circle server-side (new attackId each, startedAt = previous impact, impactAt = +intervalMs); add sim/controller test asserting 3 damages and a visible telegraph in each interval**
- [x] **R1.T2: Resolve F2** — covers: F2
  - [x] **R1.T2.1: Reword WIRE_KIND_FOR_ATTACK comment to state intentional primitive reuse with client mirroring**

## Phase R2: Review Fixes (round 2)

- **Goal:** Resolve review finding F4 (delta re-review, introduced by R1).
- **Depends on:** Phase R1
- **Covers:** F4
- **Touches:** `client/src/game/boss-controller.ts`, `tests/unit/client-boss.test.ts`
- **Verification:** `bun run test`
- **Status:** verified
**Result:** verified
**Checkpoint:** see fix commit atop 5379a42
**Evidence:** conductor/tracks/20261209-the-gaunt-second-boss/verification/phase-R2.md

- [x] **R2.T1: Resolve F4** — covers: F4
  - [x] **R2.T1.1: Transfer synthesized applied marker only on kind+impact match (drop matched synth entry); add ordering test (synth applied → push next circle → damage lands)**
