# Phase 4 Verification — Client Multi-Pellet Firing, Dynamic Ammo, and Weapon Visuals

- Track: 20261207-arsenal-foundation
- Phase: 4 — Client Multi-Pellet Firing, Dynamic Ammo, and Weapon Visuals
- Date: 2026-12-08
- Branch: `feat/20261207-arsenal-foundation`
- Base commit: `3d89f0d5891f008243f88a38bbd6eb02f6a02f6e`
- Task commit: `2370855` (P4.T1 + P4.T2)
- Head commit (code): `23708551e5bc4c4bf34959b75cc094e23d983e29`
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Full verification (attempt 1) | `bun run verify` | 1 | `bun check -b` found 6 type errors: optional `WeaponProfile.id` in two call sites, three untyped optional textures in `render/combat.ts`, and an unchecked indexed read in a pellet-angle test. |
| Fix | `bun fmt client/src/game/combat-controller.ts client/src/game/projectiles.ts` | 0 | Formatted the two files flagged by the formatter gate. |
| Full verification (attempt 2) | `bun run verify` | 1 | Types and lint passed; `bun fmt --check` failed on the two files above. |
| Full verification (attempt 3) | `bun run verify` | 1 | Types, lint, and format passed; 4 unit assertions failed (reload setup, outside-light multiplier expectation, fan-gap arithmetic, target placed inside the pellet's path). |
| Full verification (final) | `bun run verify` | 0 | `bun check -b` 203 files clean; `oxlint` clean; `bun fmt --check` 229 files formatted; `vitest run` 80 files / 1266 tests passed; client Vite build and server Bun build succeeded. |

`bun run verify` expands to `bun check -b && bun lint && bun fmt --check && bun run test && bun run build`. The final passing run was synchronous and in the foreground. The only build diagnostic is the pre-existing `[INEFFECTIVE_DYNAMIC_IMPORT]` Pixi notice in `client/src/render/assets.ts`, which does not affect the build exit code.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-6 / AC-6 | One `ShotMessage` per trigger pull carrying the active weapon's wire id; `weapon.pellets` projectiles share one `seq` and fan evenly across `spreadDeg` centred on `aimRad`, each capturing its own speed, range, radius, damage, and pierce so a mid-flight swap cannot change it. | `client/src/game/combat-controller.ts:141-176` (one `nextSeq()`, one `sendShot` with `weaponId: self.stats.weaponWireId`, `pelletAngles` loop, per-shot `ProjectileWeaponParams`); `client/src/game/projectiles.ts:14-24,58-89` (`pelletAngles`, `projectileEnvironment`); `tests/unit/client-projectiles.test.ts:117-158` (single-pellet aim, six-pellet 30° fan, captured weapon stepping). | pass |
| FR-6 / AC-6 | Ammo uses the active weapon's `magazineSize` and `reloadMs` (0.8× inside the light); switching weapons immediately refills the new magazine and cancels any reload. | `client/src/game/ammo.ts:10-35,107-126` (`weaponId`, `equipWeapon`, two-argument `reloadDurationMs`); `client/src/game/run-controller.ts:46-56,101-112` (`equip` on snapshot wire id); `client/src/game/combat-controller.ts:135` (weapon reload ms passed in); `tests/unit/client-ammo.test.ts:54-62,86-107` (dynamic reload times, swap reset/cancel, same-weapon no-op). | pass |
| FR-6 / AC-6 | Distinct local projectiles and remote `ShotEventMessage` trails: amber Ember Pistol bolt, short fanned six-pellet orange Scattergun cone, long ivory/cyan piercing Needle Bow bolt. | `client/src/render/combat.ts:34-39,561-650` (`ProjectileVisual` and `ShotTrailVisual` weapon branches; local visual constants); `client/src/game/combat-controller.ts:73-92` (remote trail uses the message's weapon id, pellets, and spread); `tests/unit/client-conditions.test.ts:55-79` (Scattergun 6 pellets / 30° / magazine 6, Needle Bow pierce 2 / 820 px/s / 680 px range). | pass |

## Evidence paths

- `conductor/tracks/20261207-arsenal-foundation/verification/phase-4.md` (this report)
- `client/src/game/ammo.ts` — dynamic magazine and reload duration, weapon swap reset/cancel
- `client/src/game/projectiles.ts` — captured weapon parameters and deterministic pellet fan
- `client/src/game/combat-controller.ts` — one-shot/one-seq firing, remote trail selection, stepped damage from the projectile
- `client/src/game/game.ts`, `client/src/game/game-types.ts`, `client/src/game/run-controller.ts`, `client/src/game/conditions.ts` — active weapon wiring through stats and snapshots
- `client/src/render/combat.ts` — weapon-distinct local projectiles and remote trails
- `tests/unit/client-ammo.test.ts`, `tests/unit/client-projectiles.test.ts`, `tests/unit/client-pierce.test.ts`, `tests/unit/client-conditions.test.ts` — weapon-aware coverage
- Commit: `23708551e5bc4c4bf34959b75cc094e23d983e29`

## Deviations

None. All 12 edited files are inside the Phase 4 Touches set; no HUD, dawn, CSS, audio, `client/index.html`, Conductor state, or product-doc files were changed.

| File | Reason |
| --- | --- |
| — | No out-of-Touches edits were required. |

## Notes

- Active weapon resolution is driven from `SnapshotPlayer.weaponId` via `weaponByWireId` in `run-controller.ts`; `Game.applyLoadout` accepts an optional wire id so Phase 5 can forward `LoadoutMessage.weaponId` from `main.ts`, which is outside this phase's Touches.
- Unknown wire ids fall back to the Ember Pistol rather than crashing; re-applying the same weapon is a no-op so a redundant snapshot cannot erase a half-spent magazine.
- New visual color/length constants live in `client/src/render/combat.ts` because `client/src/game/constants.ts` is outside Touches.
- `reloadDurationMs(inLight, reloadMs)` takes the active weapon's reload time; existing `canFire`, `consumeRound`, `stepAmmo`, `cancelReload`, `resetAmmo`, and `resolveConditions` signatures were kept so out-of-Touches `simulation-controller.ts` keeps compiling unchanged.
- Verification retries fixed distinct causes (type errors, formatting, then four test expectations); no production behavior was changed after the final green run except a docstring wording tweak, which was followed by another green `bun run verify`.

## Primary verification

- **Command:** `bun run verify`
- **Exit code:** `0`
- **Result:** PASS (`bun check -b` 203 files clean, `oxlint` 0 warnings / 0 errors, `bun fmt --check` 229 files formatted, `vitest run` 80 files / 1266 tests passed, client & server builds succeeded)
- **Deviations:** none
- **Checkpoint:** `884f7a7`
