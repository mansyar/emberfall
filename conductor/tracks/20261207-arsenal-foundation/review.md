# Review: Arsenal foundation: weapon schema, Scattergun, and Needle Bow

- **Track:** `20261207-arsenal-foundation`
- **Type:** `feature`
- **Branch:** `feat/20261207-arsenal-foundation`
- **Range:** `864f36cd016d3539f2653541681c87763b96a47d..7ece1e8b5ab62971871eae4b2effd124d88934bd`
- **Date:** `2026-12-08T05:40:00+11:00`
- **Verdict:** `BLOCK`

## Summary

The Arsenal foundation cleanly establishes the discriminated weapon schema, weapon catalog (`ember_pistol`, `scatter`, `needle`), protocol v8 wire encoding, client multi-pellet cone firing, dynamic ammo/reload resets, weapon-distinct visuals/HUD/audio, and the `DEV_TOOLS=1`-gated `weapon <id>` dev command. Round 1 review (large-diff volume strategy across 59 changed files, +2113/-202 lines) identified three High-severity correctness defects — multi-target Scattergun cone rejection (`F1`), `MAX_LOADOUT_CARDS = 8` dropping 9–10 card loadouts (`F2`), and `buildOffer` locking out unpicked weapon cards (`F3`) — plus one Low-severity stale comment cleanup (`F4`).

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | pass | Reused from `verification/integrated.md` (`7ece1e8` / `293f7fa`) |
| unit & integration | `bun run test` | pass | 80 files / 1283 tests (`verification/integrated.md`) |
| coverage | `bun run test:coverage` | pass | 92.77% stmts / 86.31% branches / 96.02% funcs / 92.73% lines (`verification/integrated.md`) |
| e2e | `bun run test:e2e:smoke` | pass | 8 Playwright specs / 14 tests (`verification/integrated.md`) |
| smoke | `bun run smoke` | pass | `/health 200` (`verification/integrated.md`) |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1.T1 | `tests/unit/content.test.ts` | covered |
| FR-2 | P1.T2 | `tests/unit/content.test.ts` | partial (F2) |
| FR-3 | P2.T1, P3.T1 | `tests/unit/loadout.test.ts`, `tests/unit/loadout-offers.test.ts`, `tests/unit/world.test.ts` | partial (F3) |
| FR-4 | P2.T2 | `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts` | partial (F2) |
| FR-5 | P3.T2 | `tests/unit/damage.test.ts` | partial (F1) |
| FR-6 | P4.T1, P4.T2 | `tests/unit/client-ammo.test.ts`, `tests/unit/client-projectiles.test.ts`, `tests/unit/client-pierce.test.ts`, `tests/unit/client-conditions.test.ts` | covered |
| FR-7 | P5.T1, P5.T2 | `tests/unit/client-ui-art.test.ts`, `tests/unit/client-audio-events.test.ts`, `tests/unit/audio-manifest.test.ts` | covered |
| FR-8 | P6.T1 | `tests/unit/dev-parser.test.ts`, `tests/unit/dev-edits.test.ts`, `tests/unit/client-dev-autocomplete.test.ts`, `tests/integration/dev-console.test.ts` | covered |
| NFR-1 | P1–P6 | `verification/integrated.md` | covered |
| NFR-2 | P2.T2 | `tests/unit/snapshot-budget.test.ts` | covered |
| NFR-3 | P1, P5 | `tests/unit/content.test.ts`, `tests/unit/client-ui-art.test.ts` | covered |
| NFR-4 | P5.T2 | `tests/unit/client-audio-events.test.ts`, `tests/unit/audio-manifest.test.ts` | covered |
| AC-1 | P1.T1 | `tests/unit/content.test.ts` | covered |
| AC-2 | P1.T2, P3.T1 | `tests/unit/content.test.ts`, `tests/unit/loadout-offers.test.ts` | partial (F3) |
| AC-3 | P2.T1, P3.T1 | `tests/unit/loadout.test.ts`, `tests/unit/loadout-offers.test.ts` | partial (F3) |
| AC-4 | P2.T2 | `tests/unit/protocol.test.ts` | partial (F2) |
| AC-5 | P3.T2 | `tests/unit/damage.test.ts` | partial (F1) |
| AC-6 | P4.T1, P4.T2 | `tests/unit/client-ammo.test.ts`, `tests/unit/client-projectiles.test.ts`, `tests/unit/client-pierce.test.ts` | covered |
| AC-7 | P5.T1, P5.T2 | `tests/unit/client-ui-art.test.ts`, `tests/unit/client-audio-events.test.ts` | covered |
| AC-8 | P6.T1 | `tests/unit/dev-edits.test.ts`, `tests/integration/dev-console.test.ts` | covered |
| AC-9 | P2, P6 | `bun run test:e2e:smoke` | covered |

## Findings

### Critical

- none

### High

- **F1 — Multi-target Scattergun cone hits rejected as `pierce`**
  - **File:** `server/src/sim/combat.ts:176-184`
  - **What:** `acceptHit` checks `bodies.size >= pierce + 1`, so for Scattergun (`pellets: 6, pierce: 0`), hitting a 2nd distinct enemy in the same `seq` is rejected as `'pierce'` even though `hitsPerShot` is `6`.
  - **Why:** Breaks Scattergun crowd clearing and violates FR-5 (`pellets * (pierce + 1)` total hits per `seq`, `pellets` per distinct enemy).
  - **Fix:** Sum the accepted hit counts in `bodies` and compare `totalHits >= hitsPerShot` instead of `bodies.size >= pierce + 1`, and update the JSDoc on lines 123–124.
  - **Requirement:** FR-5, AC-5
  - **Test gap:** Add unit test in `tests/unit/damage.test.ts` verifying one Scattergun `seq` can hit 6 distinct enemies (or split across enemies) and rejects the 7th hit as `'pierce'`.

- **F2 — `MAX_LOADOUT_CARDS = 8` drops `LoadoutMessage` on 9–10 card loadouts**
  - **File:** `shared/src/codec.ts:58`
  - **What:** `MAX_LOADOUT_CARDS` remains `8` while `CARDS_PER_BUNDLE` grew to `10` and picked weapon cards remain in `state.loadout`.
  - **Why:** Once a player owns all 8 passive cards plus 1–2 weapon cards, `encodeMessage` throws and `server/src/server.ts:460` silently drops every subsequent `LoadoutMessage`.
  - **Fix:** Increase `MAX_LOADOUT_CARDS` in `shared/src/codec.ts:58` from `8` to `32`.
  - **Requirement:** FR-2, FR-4, AC-4
  - **Test gap:** Add round-trip test for a 10-card `LoadoutMessage` in `tests/unit/protocol.test.ts`.

- **F3 — `buildOffer` excludes all unpicked weapon cards after one weapon is picked**
  - **File:** `server/src/sim/loadout.ts:64-73`
  - **What:** `weaponPicked` filters out *all* cards with `replacesWeaponId !== undefined` once any single weapon card is in `loadout`.
  - **Why:** Prevents replacing Scattergun with Needle Bow (or vice versa) during a run, violating FR-3, AC-2, and AC-3; `stacksOf(loadout, card.id) < card.maxStacks` already excludes each previously picked weapon card permanently.
  - **Fix:** Remove the `weaponPicked` filter in `server/src/sim/loadout.ts:64-73` and rely on `stacksOf(loadout, card.id) < card.maxStacks`.
  - **Requirement:** FR-3, AC-2, AC-3
  - **Test gap:** Add test in `tests/unit/loadout-offers.test.ts` with `loadout = { w_scatter: 1 }` proving `w_scatter` is never re-offered while `w_needle` remains eligible.

### Medium

- none

### Low

- **F4 — Stale phase-scaffolding and protocol-version comments**
  - **File:** `client/src/game/game.ts:511`, `client/src/game/game-types.ts:247`, `client/src/render/combat.ts:34-35`, `shared/src/protocol.ts:17`
  - **What:** Comments still reference `"Phase 5"`, `"outside this phase's touch set"`, and `"a v6 server"`.
  - **Why:** Misleads future readers after integration.
  - **Fix:** Replace with concise invariant comments and update `v6` to `v8` in `shared/src/protocol.ts:17`.
  - **Requirement:** none
  - **Test gap:** none

## Overrides

- none

## Plan compliance

All 6 phases (`Phase 1`–`Phase 6`) and all 30 tasks (`P1.T1`–`P6.T1`) are verified with checkpoints and evidence files. All deviations were reported and minimal.

## Out of scope

- none

## Debt

- none

## Doc sync

`pending` — awaiting Round 1 review fixes and delta re-review.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 3 | 0 | 1 | 0 |
