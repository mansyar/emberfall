# Phase 3 Verification — Server Weapon Switching, Offer Exclusion, and Multi-Pellet Hit Validation

- Track: 20261207-arsenal-foundation
- Phase: 3 — Server Weapon Switching, Offer Exclusion, and Multi-Pellet Hit Validation
- Date: 2026-12-07
- Branch: `feat/20261207-arsenal-foundation`
- Base commit: `5077bad85edaa08143823e064918be07e5c1d846`
- Task commits: `22c6b2d` (P3.T1), `1f08159` (P3.T2)
- Head commit (code): `1f081591d874afdbeeb335ed9d922790cca05f65`
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Unit (test-first, P3.T1) | `bunx vitest run tests/unit/loadout-offers.test.ts tests/unit/world.test.ts --reporter=dot` | 1 | Six failures before implementation: missing `weaponId`, neutral-tag bias, and weapon cards re-offered after a pick. |
| Unit (test-first, P3.T2) | `bunx vitest run tests/unit/damage.test.ts --reporter=dot` | 1 | Seven failures before implementation: no Scattergun burst budget, no per-weapon pierce, damage/range ceiling ignored, hit-rate headroom missing, shield fixture inactive. |
| Unit (targeted, P3.T1) | `bunx vitest run tests/unit/loadout-offers.test.ts tests/unit/world.test.ts --reporter=dot` | 0 | 114 tests passed. |
| Unit (targeted, P3.T2) | `bunx vitest run tests/unit/damage.test.ts --reporter=dot` | 0 | 27 tests passed. |
| Integration (targeted) | `bunx vitest run tests/integration/dawn-cards.test.ts tests/integration/restart-leave.test.ts tests/integration/combat-loop.test.ts --reporter=dot` | 0 | 13 tests passed, including wire-id assertions and restart reset. |
| Full verification | `bun run verify && bun run test:coverage` | 0 | Passed on the first run: types, lint, format, 80 files / 1258 tests, client + server builds, coverage gate. |

`bun run verify` expands to `bun check -b && bun lint && bun fmt --check && bun run test && bun run build`. No verification retry was needed.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-3 / AC-2 | `PlayerCombatState` carries an active `weaponId`; every player starts on `ember_pistol`, a weapon-card pick swaps it, and restart/late join reset to the pistol. Authoritative wire id is emitted on snapshot, loadout, and shotEvent. | `tests/unit/world.test.ts:1333-1403` (`starts every player on the pistol`, `equips a picked weapon without erasing a nonzero badge tag`, `restores the pistol and clears picked history on restart`); `tests/integration/combat-loop.test.ts` (`weapon wire state`) forged client `weaponId` is replaced by the server's; `tests/integration/restart-leave.test.ts` asserts `EMBER_PISTOL.wireId` after `runRestarted`; `server/src/server.ts:wireIdFor`. | pass |
| FR-3 / AC-3 | Picked weapon cards are excluded from all later offers for the run; neutral `tag: 0` never becomes a badge or wins an offer tie; passive stacks survive a weapon swap. | `tests/unit/loadout-offers.test.ts` (offer exclusion, neutral auto-pick, weapon-aware `statsFor`, stacks preserved across swap); `tests/unit/world.test.ts:1371-1389` (15 seeds never re-offer a picked weapon); `server/src/sim/loadout.ts` (`weaponPicked`, `ownedTags`, `autoPickCard` tag 0 scoring). | pass |
| FR-5 / AC-5 | Six Scattergun pellets on one body are accepted and the seventh is `duplicate`; Needle Bow pierces two bodies, or three with `through_and_through`, then rejects a fourth as `pierce`; per-weapon damage and range ceilings hold; Warden shield and weak point still work. | `tests/unit/damage.test.ts:412-572` — seven per-weapon cases; `server/src/sim/combat.ts` (`acceptHit`, per-enemy counts, per-weapon ceilings, scaled rate bucket). | pass |
| NFR-1 | Changed `shared/` and `server/` code meets the >= 80% gate on all four metrics. | `bun run test:coverage`: statements 92.70%, branches 86.34%, functions 95.68%, lines 92.66%; `server/src/sim/combat.ts` 95.28% stmts / 94.69% branches, `server/src/sim/loadout.ts` 96.25% / 91.37%, `shared/src/loadout.ts` 100% / 86.66%. | pass |

## Evidence paths

- `conductor/tracks/20261207-arsenal-foundation/verification/phase-3.md` (this report)
- `tests/unit/loadout-offers.test.ts` — offer exclusion, neutral-tag rules, weapon-aware `statsFor`
- `tests/unit/world.test.ts` — active weapon, pick history, restart reset
- `tests/unit/damage.test.ts` — pellet, pierce, ceiling, shield, and weak-point validation
- `tests/integration/combat-loop.test.ts`, `tests/integration/restart-leave.test.ts` — wire ids and restart
- Commits: `22c6b2d` (P3.T1), `1f08159` (P3.T2)

## Deviations

| File | Reason |
| --- | --- |
| `server/src/server.ts` | Outside Touches; the three pistol/client-supplied `weaponId` placeholders had to use the authoritative player weapon so the protocol v8 field is trustworthy. |
| `server/src/dev.ts` | Outside Touches; dev `card` must route through the shared pick path so a weapon card equips without clobbering a badge tag, and `clearCards` must reset the weapon. |
| `server/src/sim/revive.ts` | Outside Touches; `statsFor` call site needs the active weapon argument. |
| `shared/src/loadout.ts` | Outside Touches; `CardDefinition` gained optional `replacesWeaponId` so the server can identify weapon cards without importing content types. |

`server/src/sim/world-helpers.ts`, `server/src/rooms.ts`, and `tests/integration/dawn-cards.test.ts` were in Touches but needed no further edits: `ensurePlayer` already seeds the pistol default (committed with P3.T1), join paths flow through it, and existing dawn coverage passed unchanged.

## Notes

- Test-first was followed for both tasks: failing tests were captured before implementation, then targeted suites were rerun green before the full verification pair.
- The rolling hit bucket keeps `HIT_RATE_LIMIT = 20` as a per-pellet base and scales the effective ceiling by `pellets * (pierce + 1)`, so existing pistol rate assertions stay valid while three Scattergun bursts remain accepted.
- Per-sequence hit counts are now a map of enemy id to hit count, bounded like shot origins; a repeat body is rejected only after its pellet allowance is spent, and a new body is rejected only once the distinct-body budget is full.
- The Warden shield test advances sim time into the active wall window (windup 300 ms, impact 3300 ms), since a wall does not block before windup completes.

## Primary verification

- **Command:** `bun run verify && bun run test:coverage`
- **Exit code:** `0`
- **Result:** PASS (`bun check -b` 203 files clean, `oxlint` 0 warnings / 0 errors, `bun fmt --check` 229 files formatted, `vitest run` 80 files / 1258 tests passed, client & server builds succeeded; coverage gate met: `combat.ts` 95.28%, `loadout.ts` 96.25%, `world.ts` 98.75%, `shared/src/loadout.ts` 100%)
- **Deviations accepted:** 4 minimal updates (`server/src/server.ts`, `server/src/dev.ts`, `server/src/sim/revive.ts`, `shared/src/loadout.ts`: +23/-9 lines total).
- **Checkpoint:** `1650310`
