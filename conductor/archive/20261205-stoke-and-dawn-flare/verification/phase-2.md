# Phase 2 verification — Server Authority

Branch: `feat/20261205-stoke-and-dawn-flare`
Base: `649be53d0307e785e234692f75d1ad2e18f26142`

## What changed

- `server/src/sim/world.ts`: added `flareCharge`, `flareLastStokerId`, `lastFlare`
  to `WorldState`, `lastPosition`/`stokeStartMs` to `PlayerCombatState`, and the
  `FlareResolution` type. Added `startStoke`, `stopStoke`, `settleStoke`,
  `flareTier`, and `kindsClearedByTier`. Sessions credit under the elapsed-time
  ceiling and are settled on down, disconnect, fire death, and dawn. `endNight`
  resolves the flare once (charge → tier → pity/ember payout → `flareFired`
  payload) before the existing clear and dawn heal. `restartRun` clears all flare
  state; `startCombat`/`jumpToNight` clear open sessions and keep charge.
- `server/src/server.ts`: wired the `stoke` frame to rejection-to-error mapping,
  broadcast `flareFired` once per resolved flare after `stepWorld`, and put the
  live rounded charge in snapshots.
- `server/src/dev.ts`: added the `charge <0-100>` verb, help-table entry, and
  `flareCharge` in `state`.
- Tests: extended `tests/unit/world.test.ts`, `tests/unit/dev-edits.test.ts`,
  `tests/unit/dev-inspect.test.ts`; added `tests/integration/stoke.test.ts`.

## Dawn flare tier table

| Charge | Tier | Enemy kinds cleared |
|---|---|---|
| 0 | 0 | nothing — the flare sputters (no payout) |
| 1–33 | 0 | swarmling (2), spitter (4) |
| 34–66 | 1 | shade (1), swarmling (2), cinder (3), spitter (4) |
| 67–100 | 2 | shade (1), swarmling (2), cinder (3), spitter (4), brute (5) |

Payout: each cleared enemy advances the chosen receiver's ember pity via
`awardKillEmbers`; each drop restores `STOKE.emberHealPerCleared` (5) fire HP,
clamped to `fireMaxHp`. Charge is spent exactly once at dawn.

## Verification

Command: `bun run verify && bun run test:integration` — exit code 0.

- Typecheck: 151 files, no errors.
- Lint: clean; format check: 173 files formatted.
- Unit/build test suite: 68 files, 955 tests passed.
- Integration suite: 13 files, 104 tests passed (includes 3 new stoke socket tests).
- No Docker and no E2E run, per the brief.

## Deviations

None.

## Notes

Scope stayed inside the brief's Touches. No client, shared, content, or docs files
were changed; the only `conductor/` write is this evidence file, left uncommitted.

## Rework

Commit: `79d35cd` (new commit; earlier commits kept, nothing amended).

### Fixes

1. **Zero charge pays nothing.** `endNight` now treats a charge of 0 as no
   cleared enemies: `cleared: 0`, `emberHeal: 0`, no ember-pity advance, no flare
   heal (only the normal +15 dawn heal). This holds even when tier-zero enemies
   (Swarmlings/Spitters) are on the field. Non-zero 20/50/80 tier behavior is
   unchanged.
2. **Proximity is bounded for the whole channel.** Exported
   `settleIneligibleStoke(world)`, which credits the elapsed ceiling and closes
   any open session that is no longer eligible (room paused/ended/unstarted,
   non-night phase, dead fire, missing/downed/targetability failure, or distance
   from `lastPosition` to the fire above `rangePx + rangeTolerancePx`). It is
   called in `stepWorld` in the paused branch before the early return and once
   after the empty-roster/unstarted guard before the night timer decrements.
   An in-range, alive channel stays open and can still be stopped normally.

### New and updated tests

- `stoke sessions > settles an out-of-range stoker with the part already earned`
- `stoke sessions > settles an open session while the room is paused`
- `stoke sessions > leaves an in-range, alive stoker open`
- `dawn flare tiers > spends nothing at zero charge even with tier-zero enemies on the field`
  (three Swarmlings; asserts cleared/ember heal 0, pity preserved, fire HP changed
  only by the dawn heal, and an empty enemy field)

The existing 20/50/80 charge tier tests remain intact.

### Re-verification

Command: `bun run verify && bun run test:integration` — exit code 0.

- Typecheck: 151 files, no errors; lint clean; format: 173 files.
- Unit/build suites: 68 files, 958 tests passed (3 more than the first pass).
- Integration suite: 13 files, 104 tests passed.
- No Docker or E2E run. No extra files touched; this evidence section is uncommitted.

## Primary verification

| Check | Command / method | Result |
|---|---|---|
| Tree | `git status --porcelain` | only `?? .conductor/` and the uncommitted evidence file |
| Scope | `git diff --stat 649be53..HEAD` | 7 files, +791/−5, exactly the brief's Touches; commits `f390348`, `ff9f424`, `d959434`, `79d35cd` |
| Gate | `bun run verify` | exit 0 — 151 typecheck files, oxlint clean, 173 formatted, 68 files / **958 tests**, both builds |
| Integration | `bun run test:integration` | 104/104 passed on 4 of 5 runs (see flake note); 13 files |
| Rework diff | `git show 79d35cd` | adds `settleIneligibleStoke` (paused branch + post-roster-guard call in `stepWorld`), the `charge <= 0 → []` guard in `endNight`, and 4 new/updated unit tests; 2 files, +85/−5 |
| AC-2 | `world.test.ts` ceiling tests | 3,000 ms → 100; 1,000 ms → 33; oversized release 90 → 50 |
| AC-3 | persistence tests | `startNextNight` keeps 50; `jumpToNight` clears the open session but keeps the charge |
| AC-4 | cap test | second session at 3,000 ms on top of 50 tops out at 100, never above |
| AC-7 | tier tests | 20 → trash only; 50 → + shade/cinder; 80 → + brute; enemies always emptied |
| AC-8 | payout test | 3 Shade-class → +5 fire HP and pity +3; above-tier leftovers pay 0 |
| AC-11 | dev tests | `charge 80` sets the value and `state` reports it; `charge 101` rejected |
| NFR-2 | rework | grant ceiling is elapsed-time-bounded; proximity settled every tick, not only at start |
| NFR-4 | rework + tests | charge spent once (`flareCharge = 0`), duplicate stop returns `not_stoking` without credit, `lastFlare` drained once in the tick |

**Known pre-existing flake (not caused by this phase):** one of five
`bun run test:integration` runs failed in `tests/integration/revive.test.ts >
ignores a down report that was already in flight when the grant landed`. That
suite is unchanged by this track; the failure is the documented `TestClient.waitFor`
ordering issue where a later `snapshotWhere(downed === false)` can match a frame
queued before the down report. The next run passed 104/104 twice. Carried as a
known harness flake for the integrated run and CI, not accepted as a Phase 2 defect.
