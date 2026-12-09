# Arenas: Chapel and Frozen Pond with per-run selection — Implementation Plan

> **Branch:** `t3/arenas-chapel-frozen-pond`
> **Base:** `main` @ `6c35fa25faa0ecd6173b408078eb7c9fab33a628`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Arena content registry and Chapel/Pond data

- **Goal:** `content/` exports a by-id arena registry with valid Chapel and Frozen Pond data; campsite untouched.
- **Depends on:** none
- **Covers:** FR-1, AC-1
- **Touches:** `content/src/arenas/chapel.ts`, `content/src/arenas/pond.ts`, `content/src/index.ts`, `tests/unit/content-arenas.test.ts`
- **Verification:** `bun run test:unit`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** af5eefd
- **Evidence:** conductor/tracks/20261209-arenas-chapel-frozen-pond/verification/phase-1.md

- [x] **P1.T1: Arena registry export** — covers: FR-1
  - [x] **P1.T1.1: Add `ARENAS` record keyed by id plus a by-id lookup with campsite fallback in `content/src/index.ts`; keep the existing `CAMPSITE` export working**
- [x] **P1.T2: Chapel and Frozen Pond data** — covers: FR-1
  - [x] **P1.T2.1: Author `chapel.ts` — 6-pillar ring + 1 pews rect (≤7 obstacles), 8 spawn points ≥220px from fire, fire near center, 1280×720**
  - [x] **P1.T2.2: Author `pond.ts` — 4 boulders + 2 frozen trees (6 obstacles), 8 spawn points ≥220px from fire, fire near center**
- [x] **P1.T3: Content unit tests** — covers: AC-1
  - [x] **P1.T3.1: Assert every registered arena passes `arenaSchema.parse`, ids are exactly `{campsite, chapel, pond}`, and campsite deep-equals its pre-track data**

## Phase 2: Protocol, server generalization, and hazard simulation

- **Goal:** Rooms lock an arena at creation; the sim plays on it; chapel debris and pond thin-ice hazards run server-side with snapshot telegraphs.
- **Depends on:** Phase 1
- **Covers:** FR-2, FR-3, FR-4, FR-7, FR-8, FR-9 (server), AC-2, AC-3, AC-4, AC-5
- **Touches:** `shared/src/**`, `server/src/**`, `tests/integration/**`
- **Verification:** `bun run test:integration`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 53d5893
- **Evidence:** conductor/tracks/20261209-arenas-chapel-frozen-pond/verification/phase-2.md

- [x] **P2.T1: Protocol `arenaId`** — covers: FR-2, FR-3
  - [x] **P2.T1.1: Add create-only optional `arenaId` (absent/unknown → campsite); carry locked arena on welcome + snapshot; additive protocol version bump (v14 → v15; implemented as v15 → v16 — base already shipped 15)**
- [x] **P2.T2: Server/sim generalization** — covers: FR-4
  - [x] **P2.T2.1: Thread the room arena through rooms/handlers into `World`; replace hardcoded `CAMPSITE` in movement collision, flow field, spawns, projectile blocking, fire, and boss edge entry**
- [x] **P2.T3: Hazard simulation** — covers: FR-7, FR-8, FR-9
  - [x] **P2.T3.1: Chapel debris cycle (18–22s, 3× 48px telegraphed circles near pillars, 20 dmg + slow via contact pipeline, enemy per-activation cap, bosses immune)**
  - [x] **P2.T3.2: Pond thin-ice cycle (3× 64px patches, crack 1.5s → open 3s at 5 dmg/s, enemy per-activation cap, bosses immune), seed-deterministic scheduling**
  - [x] **P2.T3.3: Encode hazard telegraph state (anchor, radius, phase/timing) into snapshots**
- [x] **P2.T4: Integration tests** — covers: AC-2, AC-3, AC-4, AC-5
  - [x] **P2.T4.1: Arena lock/fallback/joiner-convergence protocol tests**
  - [x] **P2.T4.2: Chapel blocking/spawn/flow tests; debris and thin-ice phase, damage, cap, boss-immunity, and same-seed determinism tests**

<!--
The primary appends after acceptance:
**Result:** verified
**Checkpoint:** <short-sha>
**Evidence:** conductor/tracks/<track-id>/verification/phase-2.md
-->

## Phase 3: Client picker, arena rendering, telegraphs, and slippery movement

- **Goal:** Creators pick an arena in the create form; every client renders and plays on the snapshot arena with visible hazard telegraphs and pond slipperiness.
- **Depends on:** Phase 2
- **Covers:** FR-5, FR-6, FR-8 (client), FR-9 (client), AC-6 (client half)
- **Touches:** `client/index.html`, `client/src/**`, `tests/unit/**`
- **Verification:** `bun run verify`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 12dcc5a
- **Evidence:** conductor/tracks/20261209-arenas-chapel-frozen-pond/verification/phase-3.md

- [x] **P3.T1: Arena picker UI** — covers: FR-5
  - [x] **P3.T1.1: Add arena select beside the preset select in the create form (default Campsite); send the pick as create `arenaId`**
- [x] **P3.T2: Client arena selection and rendering** — covers: FR-6
  - [x] **P3.T2.1: Drive `createArena`/bounds/obstacles/spawns from the snapshot arena id; remove `CAMPSITE` hardcodes from client game/render paths for the selected arena**
- [x] **P3.T3: Hazard telegraphs and slippery movement** — covers: FR-8, FR-9
  - [x] **P3.T3.1: Render shape+motion telegraphs from snapshot hazard state**
  - [x] **P3.T3.2: Apply slippery movement while inside open thin-ice patches only**
- [x] **P3.T4: Client unit tests** — covers: AC-6
  - [x] **P3.T4.1: Picker payload test; snapshot-arena selection test; slipperiness-inside-patch vs normal-snow test**

<!--
The primary appends after acceptance:
**Result:** verified
**Checkpoint:** <short-sha>
**Evidence:** conductor/tracks/<track-id>/verification/phase-3.md
-->

## Phase 4: E2E verification, integrated run, and doc-sync

- **Goal:** Two-client e2e proves arena pick/render/hazards end to end; full suites green; GDD and README record the selection decision.
- **Depends on:** Phase 3
- **Covers:** FR-10, FR-11, AC-6, AC-7, AC-8
- **Touches:** `tests/e2e/**`, `docs/GDD.md`, `README.md`
- **Verification:** `bun run test:e2e`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 6fe7830
- **Evidence:** conductor/tracks/20261209-arenas-chapel-frozen-pond/verification/phase-4.md

- [x] **P4.T1: E2E arena spec** — covers: AC-6, AC-7
  - [x] **P4.T1.1: Two-client spec — creator picks Chapel and Frozen Pond via the picker; both clients render the arena and see hazard telegraphs; in-place Restart keeps the arena**
- [x] **P4.T2: Integrated verification run** — covers: AC-8
  - [x] **P4.T2.1: Run `bun run verify`, `bun run test:integration`, `bun run test:e2e`, `bun run smoke`; record evidence under `verification/`**
- [x] **P4.T3: Doc-sync** — covers: FR-11
  - [x] **P4.T3.1: Amend GDD D23 (random → creator-picked at creation, 2026-12-09) and §13 selection wording; update the README arena line**

<!--
The primary appends after acceptance:
**Result:** verified
**Checkpoint:** <short-sha>
**Evidence:** conductor/tracks/<track-id>/verification/phase-4.md
-->

<!--
Review fixes are appended by `conductor-review` as:

## Phase R1: Review Fixes

- **Goal:** Resolve review findings ...
- **Depends on:** Phase 4
- **Covers:** review findings
- **Touches:** ...
- **Verification:** ...
- **Status:** pending

- [ ] **R1.T1: Resolve <finding ID>** — covers: <finding ID>
-->
