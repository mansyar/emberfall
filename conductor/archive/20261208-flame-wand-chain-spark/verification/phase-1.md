# Phase 1 Verification — Content Schemas, Weapons, and Burn Cards

- Track: 20261208-flame-wand-chain-spark — Flame Wand and Chain Spark: burn and chain mechanics
- Phase: 1
- Date: 2026-12-08
- Branch: feat/20261208-flame-wand-chain-spark
- Base commit: `068b162553b67e53013f39c4ca7d8f66854f5877`
- Head commit: `4531ff27e2f37dfc3ce961b94c9ff12b15b78a0a`
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Tests (targeted, red) | `bun run test tests/unit/content.test.ts` | 1 | 5 failed / 76 passed before schemas and catalog were added |
| Tests (targeted, green) | `bun run test tests/unit/content.test.ts` | 0 | 81 passed after P1.T1 implementation |
| Tests (targeted, red) | `bun run test tests/unit/content.test.ts tests/unit/loadout-offers.test.ts` | 1 | 2 failed / 106 passed before cards were added |
| Tests (targeted, green) | `bun run test tests/unit/content.test.ts tests/unit/loadout-offers.test.ts` | 0 | 108 passed after P1.T2 implementation |
| Static | `bun check -b` | 0 | No type errors in 203 files |
| Lint | `bun lint` (oxlint) | 0 | No diagnostics |
| Format | `bun fmt --check` | 0 | All 229 files formatted (after formatting `content/src/weapons.ts`) |
| Unit | `bun run test` | 0 | 80 files, 1298 tests passed |
| Build | `bun run build` | 0 | Client Vite build and server Bun bundle succeeded |
| Full verification | `bun run verify` | 0 | `bun check -b && bun lint && bun fmt --check && bun run test && bun run build` all green |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-1 | `coneWeaponSchema` and `chainWeaponSchema` added to the discriminated `weaponSchema`; `FLAME_WAND` (wireId 4) and `CHAIN_SPARK` (wireId 5) registered with locked values | `content/src/schemas.ts`, `content/src/weapons.ts`, `tests/unit/content.test.ts` (exact-value and five-weapon tests) | verified |
| FR-2 | Burn card modifiers added, `CARDS_PER_BUNDLE = 14`, four new cards appended | `content/src/schemas.ts`, `content/src/cards.ts`, `tests/unit/content.test.ts` (14-card, weapon-card, burn-card tests) | verified |
| NFR-1 | `bun run verify` passes; no new `shared/` or `server/` logic added in this phase (only optional-field defaulting) | `bun run verify` exit 0 above | verified |
| NFR-3 | Player-facing names and descriptions use canonical names, sentence case, no exclamation marks | `content/src/weapons.ts`, `content/src/cards.ts`, `tests/unit/content.test.ts` (exact strings) | verified |
| AC-1 | `contentSchema` accepts `flamewand`/`spark` with exact values; rejects angle <= 0 or > 360, non-positive `chainRangePx`, non-integer/`<1` `baseChainCount`, non-positive cone burn values, and duplicate wire ids | `tests/unit/content.test.ts` validation describe block | verified |
| AC-2 | `contentSchema` validates all four new cards in a 14-card bundle, rejects negative burn modifiers, and `buildOffer` excludes picked `w_flame`/`w_spark` | `tests/unit/content.test.ts`, `tests/unit/loadout-offers.test.ts` | verified |

## Evidence paths

- `content/src/schemas.ts`
- `content/src/weapons.ts`
- `content/src/cards.ts`
- `content/src/index.ts`
- `shared/src/loadout.ts`
- `client/src/game/combat-controller.ts`
- `tests/unit/content.test.ts`
- `tests/unit/loadout-offers.test.ts`

## Deviations

- `shared/src/loadout.ts` — `WeaponProfile`'s projectile-only fields (`projectileSpeed`, `projectileRadius`, `pellets`, `spreadDeg`, `basePierce`) were made optional and defaulted to `0` in `computeStats`. Widening the `Weapon` union with `cone` (which has no projectile fields) otherwise broke every caller typed against `WeaponProfile`. This is a temporary bridge; Phase 2 will replace it with real cone stat resolution.
- `client/src/game/combat-controller.ts` — the `weaponByWireId` result is narrowed with `kind !== 'cone'` before reading `pellets`/`spreadDeg` for remote shot trails; cone trails fall back to 1 pellet and 0 spread. This is the smallest safe narrowing needed for `bun check -b` after the union widened.

## Notes

- Tests were written first: P1.T1 red (5 failures) then green (81 tests); P1.T2 red (2 failures) then green (108 tests).
- `content/src/index.ts` exports `EMBER_PISTOL`, `SCATTER`, `NEEDLE`, and `PISTOL` as `ProjectileWeapon` via a type guard so existing projectile callers keep their property types. The new `FLAME_WAND` and `CHAIN_SPARK` exports remain typed as `Weapon`.
- `bun run verify` does not execute the coverage gate; no new `shared/` or `server/` behavior was introduced in this phase beyond defaulting optional fields.
- The formatting-only commit `4531ff2` was required because the first `bun run verify` failed on `bun fmt --check` for `content/src/weapons.ts`; the second run passed with exit 0.
- This evidence file is intentionally left uncommitted for the primary state commit.
- No product or design decisions were required; no blockers.


## Primary verification

- Command: `bun run verify`
- Exit code: `0`
- Result: **verified** (203 files typechecked, 0 lint warnings/errors, 229 files formatted, 80 test files / 1298 tests passed, client and server builds succeeded; two minimal type-narrowing deviations in `shared/src/loadout.ts` and `client/src/game/combat-controller.ts` accepted).
- Checkpoint: `81255e9`
