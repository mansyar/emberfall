# Phase 1 Verification — Content Weapon Schema, Catalog, and Weapon Cards

- **Track:** 20261207-arsenal-foundation — Arsenal foundation: weapon schema, Scattergun, and Needle Bow
- **Phase:** 1 — Content Weapon Schema, Catalog, and Weapon Cards
- **Date:** 2026-12-07
- **Branch:** `feat/20261207-arsenal-foundation`
- **Base commit:** `683ae434235509ed9cfc1b61851df332eeae3073`
- **Head commit:** `4a55cc219f26c303dc875925e83a13f5fc31774b`
- **Result:** **verified**

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Red (test-first) | `bun run test -- tests/unit/content.test.ts` | 1 | 10 of 75 tests failed before implementation: missing weapon exports/catalog/lookups, missing weapon cards, 8-card assertion, missing wire-id validation. |
| Green (targeted) | `bun run test -- tests/unit/content.test.ts tests/unit/dev-inspect.test.ts` | 0 | 84 tests passed across 2 files. |
| Verify gate | `bun run verify` | 0 | `bun check -b` clean (203 files), `oxlint` clean, `bun fmt --check` clean (229 files), 1234 tests passed (80 files), client and server builds succeeded. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-1 | Discriminated `weaponSchema` on `kind: 'projectile'` with locked fields and unique uint8 `wireId`; catalog with `ember_pistol`, `scatter`, `needle` and id/wire-id lookups. | `content/src/schemas.ts:48`, `content/src/schemas.ts:69`, `content/src/schemas.ts:427`, `content/src/weapons.ts:4-58`, `content/src/index.ts:67-118`; tests at `tests/unit/content.test.ts:70-146`. | verified |
| FR-2 | `cardSchema` allows `tag: 0` and optional `replacesWeaponId` validated against weapons; `w_scatter` and `w_needle` added; eight-card assertion relaxed. | `content/src/schemas.ts:18`, `content/src/schemas.ts:244-247`, `content/src/schemas.ts:434-443`, `content/src/cards.ts:73-90`; tests at `tests/unit/content.test.ts:226-270`, `tests/unit/content.test.ts:596-616`. | verified |
| AC-1 | Content validates the three weapons with exact stats and rejects duplicate wire ids, non-positive pellets, negative spread/pierce, out-of-range wire ids, and unknown kinds. | `tests/unit/content.test.ts:70-127`, `tests/unit/content.test.ts:541-569`; `bun run verify` exit 0. | verified |
| AC-2 | Content validates `w_scatter` (`tag: 0`) and `w_needle` (`tag: 2`) and rejects an unresolvable `replacesWeaponId`. The `buildOffer` re-offer half of AC-2 is Phase 2 work per `plan.md:26-46`. | `tests/unit/content.test.ts:248-270`, `tests/unit/content.test.ts:602-616`; `bun run verify` exit 0. | partial (Phase 1 scope only) |
| NFR-3 | Canonical weapon names and terse, sentence-case card copy with no exclamation marks. | `content/src/weapons.ts:9,27,45`; `content/src/cards.ts:75-89`; exact-copy assertions at `tests/unit/content.test.ts:248-270`. | verified |

## Evidence paths

- `content/src/schemas.ts` — discriminated projectile schema, wire-id range, card tag/replacement fields, referential and uniqueness refinements.
- `content/src/weapons.ts` — `EMBER_PISTOL`, `SCATTER`, `NEEDLE`, and `WEAPONS` catalog.
- `content/src/cards.ts` — `w_scatter` (tag 0) and `w_needle` (tag 2) weapon cards.
- `content/src/index.ts` — validated public exports, `DEFAULT_WEAPON_ID`, `weaponById`, `weaponByWireId`, and the legacy `PISTOL` alias.
- `tests/unit/content.test.ts` — 10 new failing-first tests plus updates to existing card/weapon assertions.
- `tests/unit/dev-inspect.test.ts` — card-count assertion updated for the expanded pool.
- `bun run verify` console output captured during this phase (exit 0).

## Deviations

- `tests/unit/dev-inspect.test.ts` — changed `expect(data.cards).toHaveLength(8)` to `expect(data.cards).toHaveLength(CARDS.length)`. This file is outside the phase's `Touches`; the change was strictly necessary because the card pool grew from 8 to 10 and the hard-coded count made the verify gate fail.

## Notes

- Followed test-first ordering: the new tests were written and observed failing (10 failures), then implementation made them pass.
- `CARDS_PER_BUNDLE` was raised from 8 to 10 so the exact-length bundle check still guards the shipped pool.
- `PISTOL` remains exported from `@emberfall/content`, now pointing at `EMBER_PISTOL` with `id: 'ember_pistol'`, so `shared/`, `server/`, and `client/` still compile until Phases 2–4 migrate them.
- No product or design decision was required. No subagents, user questions, or web access were used; all verification ran synchronously in the foreground.
- All code and test changes are committed as `4a55cc219f26c303dc875925e83a13f5fc31774b`. This evidence file is intentionally left uncommitted for the primary state commit, per the phase brief.

## Primary verification

- **Command:** `bun run verify`
- **Exit code:** `0`
- **Result:** PASS (`bun check -b` 203 files clean, `oxlint` 0 warnings / 0 errors, `bun fmt --check` 229 files formatted, `vitest run` 80 files / 1234 tests passed, client & server builds succeeded)
- **Deviation accepted:** `tests/unit/dev-inspect.test.ts` updated hard-coded `8` to `CARDS.length` (minimal necessary change).
- **Checkpoint:** `a00a847`
