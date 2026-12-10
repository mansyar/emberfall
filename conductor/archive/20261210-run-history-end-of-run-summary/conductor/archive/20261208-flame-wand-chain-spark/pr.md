## Summary

Expands Emberfall's Arsenal with **Flame Wand** (short-range continuous fire cone applying Burn DoT) and **Chain Spark** (electric bolt chaining across nearby enemies), alongside Burn/Wildfire cards (`w_flame`, `w_spark`, `kindling`, `wildfire`), wire protocol v9 (`burning` status flags and `chainArc` visual events), distinct client cone/lightning/ember visuals and weapon SFX, and dev console support.

## Track

- **ID:** `20261208-flame-wand-chain-spark`
- **Type:** `feature`
- **Spec:** [`conductor/archive/20261208-flame-wand-chain-spark/spec.md`](conductor/archive/20261208-flame-wand-chain-spark/spec.md)
- **Plan:** [`conductor/archive/20261208-flame-wand-chain-spark/plan.md`](conductor/archive/20261208-flame-wand-chain-spark/plan.md)
- **Review:** [`conductor/archive/20261208-flame-wand-chain-spark/review.md`](conductor/archive/20261208-flame-wand-chain-spark/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Content Schemas, Weapons, and Burn Cards | Discriminated `cone` and `chain` weapon schemas, `FLAME_WAND` / `CHAIN_SPARK`, `w_flame` / `w_spark` / `kindling` / `wildfire` (`CARDS_PER_BUNDLE = 14`) | verified | `81255e9` | Minimal type narrowing in `shared/src/loadout.ts` and `client/src/game/combat-controller.ts` |
| 2: Shared Loadout Resolution & Wire Protocol v9 | Cone/chain/burn stats in `computeStats` + `PROTOCOL_VERSION = 9` (`burning` status bit, `ChainArcMessage`) | verified | `2180e33` | Snapshot builder wired in `server/src/server.ts` |
| 3: Server Burn DoT and Wildfire Spread | Server-authoritative Burn DoT on enemies/bosses (Shield Wall bypass once ignited) + non-recursive 120 px Wildfire spread | verified | `08e105c` | Live `isBurning(...)` snapshot flags wired in `server/src/server.ts` |
| 4: Server Flame Wand Cone & Chain Spark Jump Resolution | Server-side Flame Wand cone hits on `ShotMessage` + Chain Spark nearest-unvisited jumps + `chainArc` broadcast | verified | `00bb6a1` | Wired in `server/src/server.ts` |
| 5: Client Firing, Cone/Arc/Burn Visuals, HUD, and Audio | Flame Wand cone VFX (local + remote), Chain Spark bolt + jagged `ChainArcVisual`, 3 Hz burning embers, HUD readout, `weapon.fire.flamewand` / `weapon.fire.spark` cues | verified | `c1520a5` | `onChainArc` in `client/src/main.ts`; `burning` in `client/src/game/interpolation.ts` |
| 6: Dev Console Support & Protocol v9 E2E Verification | `DEV_TOOLS=1` weapon/card command & autocomplete tests + 2-client Playwright E2E smoke on protocol v9 | verified | `f27238c` | Zero deviations |
| R1: Review Fixes | Resolve Round 1 findings `F1`–`F8` + Round 2 trivial fix `N1` | verified | `9d572cf` / `7356a8a` | Lethal cone snapshot iteration, forged cone/chain hit rejection, suppressed throttled `shotEvent`, `chainArc` seq guard, `restartRun` cone reset, `kindling` copy, JSDoc, `burnGateAtMs` cleanup |

## Requirements

- [x] `FR-1` / `AC-1` — Discriminated `cone` and `chain` weapon schemas + `FLAME_WAND` / `CHAIN_SPARK` (`tests/unit/content.test.ts`)
- [x] `FR-2` / `AC-2` — Burn card modifiers + `w_flame`, `w_spark`, `kindling`, `wildfire` (`tests/unit/content.test.ts`, `tests/unit/loadout-offers.test.ts`)
- [x] `FR-3` / `AC-3` — Weapon/burn/chain stat resolution in `computeStats` (`tests/unit/loadout.test.ts`)
- [x] `FR-4` / `AC-4` — Protocol v9 `burning` flags + `ChainArcMessage` + v8 rejection (`tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts`)
- [x] `FR-5` / `AC-5` — Server Flame Wand cone resolution, Shield Wall, multipliers, rate guard (`tests/unit/cone-chain.test.ts`, `tests/integration/cone-chain.test.ts`)
- [x] `FR-6` / `AC-6` — Server Burn DoT + non-recursive Wildfire spread (`tests/unit/burn.test.ts`)
- [x] `FR-7` / `AC-7` — Server Chain Spark hops + `chainArc` broadcast (`tests/unit/cone-chain.test.ts`, `tests/integration/cone-chain.test.ts`)
- [x] `FR-8` / `AC-8` — Client firing, flame cone / chain arc / burning ember visuals, HUD, weapon SFX (`tests/unit/client-phase5-*.test.ts`)
- [x] `FR-9` / `AC-9` — Dev console `weapon`/`card` commands and autocomplete (`tests/unit/dev-edits.test.ts`, `tests/unit/client-dev-autocomplete.test.ts`)
- [x] `NFR-1`..`NFR-4` / `AC-10` — Coverage >= 80% (92.99% overall, 98.36% `shared/src`), snapshot < 2 KB, accessibility <= 3 Hz, 2-client Playwright E2E smoke on protocol v9

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| Static + Unit + Integration + Build | `bun run verify` | pass | `conductor/archive/20261208-flame-wand-chain-spark/verification/integrated.md` (210 files typechecked, 0 lint diagnostics, 236 files formatted, 86 test files / 1379 tests passed, client + server builds green) |
| Coverage | `bun run test:coverage` | pass | 92.99% statements, 86.5% branches (`shared/src` 98.36%, `burn.ts` 88.88%, `combat.ts` 95.23%) |
| Smoke | `bun run smoke` | pass | `/health 200` |
| E2E Smoke | `bun run test:e2e:smoke` | pass | 8 specs / 14 tests passed on protocol v9 |

## Media

Captured at commit `ffa2197` against `feat/20261208-flame-wand-chain-spark`: Flame Wand firing its short amber cone into Shades with Burn/Wildfire active and HUD showing `Flame Wand` (40-round magazine).

![Flame Wand cone and HUD readout](https://github.com/user-attachments/assets/aa8a9ac6-5d99-433c-a25a-9ed30eb9b2c7)

## Review

- **Verdict:** `PASS`
- **Rounds:** 2
- **Fixed:** 9 findings (`F1`–`F8` in Phase R1 `9d572cf`, `N1` in `7356a8a`)
- **Accepted/deferred:** 0 (see `review.md`)

## Deviations and risks

- `server/src/server.ts` was touched across Phases 2, 3, 4, and R1 (outside initial `Touches`) because snapshot construction and `shot`/`hit` socket dispatch live in `server.ts` rather than `rooms.ts`.
- `client/src/main.ts` and `client/src/game/interpolation.ts` received minimal 1-line / field-propagation wiring in Phase 5 for `onChainArc` and `burning`.
- Wire protocol bumps from v8 to v9; older clients are cleanly rejected with `version_mismatch`.

## Follow-ups

- none (unblocks `RM-22` Dawn Bell and the full ~22-card pool)

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>
```
