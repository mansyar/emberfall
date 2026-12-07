# Review: Flame Wand and Chain Spark: burn and chain mechanics

- **Track:** `20261208-flame-wand-chain-spark`
- **Type:** `feature`
- **Branch:** `feat/20261208-flame-wand-chain-spark`
- **Range:** `9f3a70658310c8282cb81357dd7a4c303b4ea07c..f27238c`
- **Date:** `2026-12-08T10:13:00+11:00`
- **Verdict:** `BLOCK`

## Summary

Implementation across Phases 1–6 is well-structured, adheres cleanly to the architecture and TypeScript style guide, and passes all 1373 unit/integration tests, 92.99% coverage, static checks, builds, health smoke, and 14 two-client Playwright E2E tests on `f27238c`. However, Round 1 review identified 2 High bugs in `server/src/sim/combat.ts` (`resolveConeShot` mutating `world.enemies` during iteration on lethal ticks, and `acceptHit` accepting forged `cone` hits and forged `chain` pierce multi-triggers) plus 3 Medium and 3 Low findings. All 8 findings are local, objective, and scheduled in Phase R1.

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static | `bun run verify` | pass | Reused from `verification/integrated.md` (`f27238c`): 210 files typechecked, 0 lint diagnostics, 236 files formatted, client + server builds green |
| unit & integration | `bun run test` | pass | Reused from `verification/integrated.md` (`f27238c`): 86 files, 1373 tests passed |
| coverage | `bun run test:coverage` | pass | Reused from `verification/integrated.md` (`f27238c`): 92.99% statements, 86.5% branches (`shared/src` 98.36%, `burn.ts` 88.88%, `combat.ts` 95.23%) |
| smoke | `bun run smoke` | pass | Reused from `verification/integrated.md` (`f27238c`): `/health 200` |
| e2e | `bun run test:e2e:smoke` | pass | Reused from `verification/integrated.md` (`f27238c`): 8 specs / 14 tests passed on protocol v9 |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1.T1 | `tests/unit/content.test.ts` | covered |
| FR-2 | P1.T2 | `tests/unit/content.test.ts`, `tests/unit/loadout-offers.test.ts` | covered |
| FR-3 | P2.T1 | `tests/unit/loadout.test.ts` | covered |
| FR-4 | P2.T2 | `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts` | covered |
| FR-5 | P4.T1 | `tests/unit/cone-chain.test.ts`, `tests/integration/cone-chain.test.ts` | partial (F1, F2, F3) |
| FR-6 | P3.T1, P3.T2 | `tests/unit/burn.test.ts` | covered |
| FR-7 | P4.T2 | `tests/unit/cone-chain.test.ts`, `tests/integration/cone-chain.test.ts` | partial (F2, F4) |
| FR-8 | P5.T1–P5.T3 | `tests/unit/client-phase5-*.test.ts` | covered |
| FR-9 | P6.T1 | `tests/unit/dev-edits.test.ts`, `tests/unit/client-dev-autocomplete.test.ts` | covered |
| NFR-1 | P1–P6 | `bun run verify`, `bun run test:coverage` | covered |
| NFR-2 | P2.T2 | `tests/unit/snapshot-budget.test.ts` | covered |
| NFR-3 | P1.T2, P5.T1 | `tests/unit/content.test.ts`, `tests/unit/client-phase5-visuals.test.ts` | partial (F6) |
| NFR-4 | P5.T2, P5.T3 | `tests/unit/client-phase5-visuals.test.ts`, `tests/unit/client-phase5-audio.test.ts` | covered |
| AC-1..AC-4, AC-6, AC-8..AC-10 | P1–P6 | Phase verification reports + `integrated.md` | covered |
| AC-5, AC-7 | P4.T1, P4.T2 | `tests/unit/cone-chain.test.ts`, `tests/integration/cone-chain.test.ts` | partial (F1, F2) |

## Findings

### Critical

- none

### High

- **F1 — `resolveConeShot` mutates `world.enemies` during iteration, skipping enemies after a lethal hit**
  - **File:** `server/src/sim/combat.ts:484-495`
  - **What:** `resolveConeShot` iterates `for (const enemy of world.enemies)` while `applyResolvedDamage` calls `killEnemy` (`world.enemies.splice`), skipping the enemy shifted into the spliced index.
  - **Why:** A lethal Flame Wand cone tick on a Swarmling pack skips the immediately following enemy in the cone (no damage, no Burn, no `HitResult`).
  - **Fix:** Iterate over a snapshot (`for (const enemy of [...world.enemies])`).
  - **Requirement:** FR-5, AC-5
  - **Test gap:** Add a regression test in `tests/unit/cone-chain.test.ts` with two adjacent low-HP enemies in the cone where the first dies and verify both are killed.

- **F2 — `acceptHit` accepts forged `HitMessage`s for `cone` weapons and allows `pierce` multi-triggers on `chain` weapons**
  - **File:** `server/src/sim/combat.ts:275-299`
  - **What:** `acceptHit` does not reject `stats.weaponKind === 'cone'`, and uses `stats.pierce` instead of `0` for `stats.weaponKind === 'chain'`.
  - **Why:** Forged `HitMessage`s while holding `flamewand` deal extra direct damage + Burn alongside server cone resolution; forged `HitMessage`s with the same `seq` while holding `spark` + `through_and_through` trigger `resolveChainHops` multiple times per shot.
  - **Fix:** Reject `stats.weaponKind === 'cone'` early in `acceptHit`, and compute `const pierce = stats.weaponKind === 'chain' ? 0 : Math.max(0, stats.pierce);`.
  - **Requirement:** FR-5, FR-7
  - **Test gap:** Add unit tests in `tests/unit/cone-chain.test.ts` asserting (a) `acceptHit` rejects hits when holding `flamewand`, and (b) `acceptHit` rejects a second primary hit on the same `seq` for `spark` + `through_and_through`.

### Medium

- **F3 — Rate-limited or rejected Flame Wand `ShotMessage` still broadcasts `ShotEventMessage`**
  - **File:** `server/src/server.ts:721-764`
  - **What:** `handleShot` ignores `cone.reason` and unconditionally broadcasts `ShotEventMessage` to other sockets.
  - **Why:** Throttled/downed/wrong-phase Flame Wand spam still floods remote clients with cone VFX and audio.
  - **Fix:** Return early without broadcasting `ShotEventMessage` when `cone.reason !== undefined && cone.reason !== 'weapon'`.
  - **Requirement:** FR-5, AC-5
  - **Test gap:** Add an integration test in `tests/integration/cone-chain.test.ts` verifying a throttled Flame Wand shot does not emit `shotEvent` to peers.

- **F4 — `ChainArcMessage` fails to encode if `HitMessage.seq === 0` or omitted**
  - **File:** `server/src/sim/combat.ts:434-439`, `shared/src/codec.ts:737-739`
  - **What:** `resolveChainHops` builds `ChainArcMessage` with `seq: seq ?? 0`, while `codec.ts` requires `chainArc.seq >= 1`.
  - **Why:** A `HitMessage` with `seq: 0` (or omitted) throws in `encodeMessage`, dropping the `chainArc` broadcast.
  - **Fix:** Use `seq: seq !== undefined && seq > 0 ? seq : 1` in `resolveChainHops`.
  - **Requirement:** FR-4, FR-7
  - **Test gap:** Add a unit test ensuring `resolveChainHops` produces an encodable `ChainArcMessage` when `seq` is `0` or omitted.

- **F5 — `restartRun` does not clear `world.coneLastTickAtMs`**
  - **File:** `server/src/sim/world.ts:362-380`
  - **What:** `restartRun` clears `shotSeq`, `shotOrigins`, `hitBodies`, and `hitTimes`, but omits `world.coneLastTickAtMs.clear()`.
  - **Why:** Stale cone rate-guard timestamps leak across run restarts.
  - **Fix:** Call `world.coneLastTickAtMs.clear()` inside `restartRun`.
  - **Requirement:** Edge case (Run restart)
  - **Test gap:** Add a unit test in `tests/unit/cone-chain.test.ts` verifying `restartRun` resets the cone rate guard.

### Low

- **F6 — `kindling` card description says "last three seconds longer"**
  - **File:** `content/src/cards.ts:112`
  - **What:** `kindling` sets burn duration to `max(weapon.burnDurationMs, 3000)` (`3 s`), not `+3 s` per stack.
  - **Why:** Misleads players about Flame Wand + Kindling duration stacking.
  - **Fix:** Reword to `'Hits ignite for 3 s. +3 burn damage per second per stack.'` (and update any exact-string test in `tests/unit/content.test.ts`).
  - **Requirement:** NFR-3, FR-2, FR-3
  - **Test gap:** Update `tests/unit/content.test.ts` if it asserts the description string.

- **F7 — Inaccurate JSDoc comments in `shared/src/loadout.ts` and `shared/src/protocol.ts`**
  - **File:** `shared/src/loadout.ts:53,97`, `shared/src/protocol.ts:269`
  - **What:** `coneAngleDeg` JSDoc says "half-angle" (it is the full cone angle); `ChainArcMessage.points[0]` JSDoc says "the shot origin" (it is the primary target's position).
  - **Why:** Misleading internal documentation.
  - **Fix:** Update the three JSDoc comments.
  - **Requirement:** TypeScript style guide
  - **Test gap:** none

- **F8 — `burnGateAtMs` is not pruned when enemies despawn**
  - **File:** `client/src/game/entity-sync.ts:206-218`
  - **What:** Enemy despawn cleanup deletes from `enemyVisuals` and `enemyMotion` but not `burnGateAtMs`.
  - **Why:** Stale map entries accumulate over a 10-night run until `reset()`.
  - **Fix:** Call `self.burnGateAtMs.delete(burnGateKey('enemy', id))` in the enemy despawn loop.
  - **Requirement:** Resource hygiene
  - **Test gap:** none

## Overrides

- none

## Plan compliance

All 6 phases and all 37 tasks are implemented, verified, and backed by checkpoints and evidence files. All deviations (`shared/src/loadout.ts`, `client/src/game/combat-controller.ts`, `server/src/server.ts`, `client/src/main.ts`, `client/src/game/interpolation.ts`) were minimal and reported.

## Out of scope

- none

## Debt

- none

## Doc sync

`pending`

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 2 | 3 | 3 | 0 |
