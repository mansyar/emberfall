## Summary

Establishes Emberfall's data-driven Arsenal foundation and ships the first two dawn-card weapons beyond the starter Ember Pistol: **Scattergun** (6-pellet 30° cone burst) and **Needle Bow** (high-velocity base-2 piercing bolt). Upgrades the content weapon/card schemas, shared weapon-aware stat resolution, wire protocol v8 (1-byte `weaponId`), server multi-pellet hit validation and permanent per-run weapon offer exclusion, client cone firing/dynamic ammo/distinct visuals, HUD weapon readout, procedural weapon fire audio, and the `DEV_TOOLS=1`-gated `weapon <id>` dev console command.

## Track

- **ID:** `20261207-arsenal-foundation`
- **Type:** `feature`
- **Spec:** [`conductor/archive/20261207-arsenal-foundation/spec.md`](conductor/archive/20261207-arsenal-foundation/spec.md)
- **Plan:** [`conductor/archive/20261207-arsenal-foundation/plan.md`](conductor/archive/20261207-arsenal-foundation/plan.md)
- **Review:** [`conductor/archive/20261207-arsenal-foundation/review.md`](conductor/archive/20261207-arsenal-foundation/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Content Weapon Schema, Catalog, and Weapon Cards | Discriminated `weaponSchema`, `ember_pistol`/`scatter`/`needle` catalog, `w_scatter`/`w_needle` cards | verified | `a00a847` | Updated hard-coded 8-card count in `dev-inspect.test.ts` to `CARDS.length` |
| 2: Shared Loadout Resolution and Protocol v8 | Weapon-aware `computeStats` and `PROTOCOL_VERSION = 8` with 1-byte `weaponId` | verified | `01ebfc8` | Minimal `weaponId`/`PlayerStats` field updates across 7 callers/factories |
| 3: Server Weapon Switching, Offer Exclusion, and Multi-Pellet Hit Validation | Authoritative player `weaponId`, neutral `tag: 0` handling, multi-pellet `acceptHit` | verified | `1650310` | Wired `server.ts`, `dev.ts`, `revive.ts`, and `CardDefinition.replacesWeaponId` |
| 4: Client Multi-Pellet Firing, Dynamic Ammo, and Weapon Visuals | Cone pellet spread, swap ammo reset/reload cancel, weapon-distinct local/remote visuals | verified | `884f7a7` | Zero deviations |
| 5: HUD Weapon Readout, Dawn Card Tag Support, and Weapon Fire Audio | HUD weapon name, Dawn neutral-tag badge, `weapon.fire.scatter`/`needle` SFX | verified | `c2e2ba0` | Zero outside-touches deviations |
| 6: Dev Console `weapon <id>` Command and End-to-End Verification | `DEV_TOOLS=1` `weapon <id>` verb, tab-completion, full E2E verification | verified | `293f7fa` | Wired immediate loadout/snapshot push in `server.ts` |
| R1: Review Fixes | Resolve Round 1 findings F1–F4 (multi-target Scattergun budget, `MAX_LOADOUT_CARDS=32`, unpicked weapon offers, stale comments) | verified | `3bf818b` | Zero deviations; verified PASS in Round 2 delta review |

## Requirements

- [x] `FR-1` — Discriminated `weaponSchema`, `ember_pistol`/`scatter`/`needle` catalog and lookups (test: `tests/unit/content.test.ts`)
- [x] `FR-2` — `cardSchema` neutral `tag: 0` + `replacesWeaponId`, `w_scatter` & `w_needle` cards (test: `tests/unit/content.test.ts`)
- [x] `FR-3` — Weapon-aware `computeStats`, weapon replacement keeping passive stacks, permanent per-run offer exclusion (test: `tests/unit/loadout.test.ts`, `tests/unit/loadout-offers.test.ts`, `tests/unit/world.test.ts`)
- [x] `FR-4` — `PROTOCOL_VERSION = 8` with 1-byte `weaponId` and v7 rejection (test: `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts`)
- [x] `FR-5` — Server weapon-aware multi-pellet & pierce `acceptHit` validation (test: `tests/unit/damage.test.ts`)
- [x] `FR-6` — Client multi-pellet cone firing, dynamic magazine/reload swap reset, distinct visuals (test: `tests/unit/client-ammo.test.ts`, `tests/unit/client-projectiles.test.ts`, `tests/unit/client-pierce.test.ts`, `tests/unit/client-conditions.test.ts`)
- [x] `FR-7` — HUD active weapon readout, Dawn neutral-tag badge, distinct local/remote weapon fire audio (test: `tests/unit/client-ui-art.test.ts`, `tests/unit/client-audio-events.test.ts`, `tests/unit/audio-manifest.test.ts`)
- [x] `FR-8` — `DEV_TOOLS=1`-gated `weapon <id>` dev command and tab-completion (test: `tests/unit/dev-edits.test.ts`, `tests/unit/client-dev-autocomplete.test.ts`, `tests/integration/dev-console.test.ts`)
- [x] `NFR-1`–`NFR-4` — >= 80% coverage (92.80% stmts), v8 snapshot budget (1225 bytes), canonical copy, 4-bus mixer audio
- [x] `AC-1`–`AC-9` — All acceptance criteria verified, including 2-client Playwright E2E smoke on v8

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | pass | `conductor/archive/20261207-arsenal-foundation/verification/integrated.md` |
| unit & integration | `bun run test` | pass | 80 files / 1289 tests |
| coverage | `bun run test:coverage` | pass | 92.80% stmts / 86.31% branches / 96.01% funcs / 92.77% lines |
| e2e | `bun run test:e2e:smoke` | pass | 8 Playwright specs / 14 two-client tests |
| smoke | `bun run smoke` | pass | `/health 200` |

## Media

Scattergun equipped via dev console (`weapon scatter`) showing the active weapon HUD readout (`Scattergun`, 6-round magazine) and 6-pellet cone burst at commit `3bf818b`:

![Scattergun HUD readout and 6-pellet cone burst](https://github.com/user-attachments/assets/6ed196e5-3803-4b29-a4f5-26c3e3b30993)

## Review

- **Verdict:** `PASS`
- **Rounds:** 2
- **Fixed:** 4 findings (`F1`, `F2`, `F3`, `F4` in Phase R1 `3bf818b`)
- **Accepted/deferred:** 0 (see `review.md`)

## Deviations and risks

- Wire protocol bumped from v7 to v8 (`PROTOCOL_VERSION = 8`); older v7 clients cleanly receive `version_mismatch`.
- Minor out-of-Touches updates in Phases 1, 2, 3, and 6 were strictly limited to required field plumbing (`server.ts`, `debug-bridge.ts`, `dev.ts`, `revive.ts`, `shared/src/loadout.ts`, and test fixtures).

## Follow-ups

- none (downstream weapons `Flame Wand`/`Chain Spark` live in `RM-16` and `Dawn Bell` in `RM-22`)

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

Reverting restores `PROTOCOL_VERSION = 7` and the single starter `PISTOL` loadout; no database migration is affected.
