# Phase 1 Verification — Content Catalog & Shared Loadout Stats

- **Track:** 20261208-dawn-bell-card-pool — Dawn Bell and the full ~22-card pool
- **Phase:** 1 — Content Catalog & Shared Loadout Stats
- **Date:** 2026-12-08
- **Branch:** `feat/20261208-dawn-bell-card-pool`
- **Base commit:** `04c62f1fd873698cbae9dcf27b637daf173c26ac`
- **Head commit:** `9d9065d6f1977e35b8bc92473218dbf4cdba6510`
- **Result:** **verified**

## Commands

| Layer | Command | Exit | Summary |
|-------|---------|------|---------|
| repo | `bun check -b` (pre-fix reconnaissance) | 1 | Four type errors in three files: remote shot-trail narrowing in `client/src/game/combat-controller.ts` and two client `PlayerStats` fixtures missing the new resolved fields. |
| repo | `bun run verify` (first attempt) | 1 | Typecheck and lint passed; `bun fmt --check` flagged `shared/src/loadout.ts` (1 file needed formatting). |
| shared | `bun fmt shared/src/loadout.ts` | 0 | Formatted 1 file. |
| repo | `bun run verify` | 0 | Typecheck (210 files), oxlint, format check (236 files), 86 test files / 1395 tests passed, client Vite build and server Bun build succeeded. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|----|-----------|----------|--------|
| FR-1 | `pulse` weapon schema plus Dawn Bell (`wireId: 6`) and all 22 catalog entries | `content/src/schemas.ts`, `content/src/weapons.ts`, `content/src/index.ts`, `tests/unit/content.test.ts` (Dawn Bell exact values, six weapons, wire ids 1–6, lookups, pulse validation) | verified |
| FR-2 | Eight new cards with declared tags, stack caps, and modifiers | `content/src/cards.ts`, `content/src/schemas.ts`, `tests/unit/content.test.ts` (w_bell and seven upgrade cards, 22 unique cards, all five tags) | verified |
| FR-3 | `computeStats` resolves all new modifiers and pulse stats | `shared/src/loadout.ts`, `tests/unit/loadout.test.ts` (Deep Pockets, Split Shot per archetype, Ember Sight, Kind Hands, Shared Warmth, Second Dawn, pulse profile, non-negative damage) | verified |
| FR-9 | Ember Pact lowers max HP but clamps at 10 | `shared/src/loadout.ts` (`Math.max(10, ...)`), `tests/unit/loadout.test.ts` (100 → 90, 5 → 10) | verified |
| NFR-3 | New shared/server code meets ≥80% coverage | All new `shared/src/loadout.ts` branches have unit tests; `bun run verify` does not run a coverage gate, so the numeric threshold is deferred to the Phase 6 coverage check | partial |
| AC-1 | Validation passes with 6 weapons (bell pulse, wire id 6) and 22 unique cards including w_bell | `tests/unit/content.test.ts`: "ships six weapons with unique ids and wire ids", "carries twenty-two cards covering every tag", "defines Dawn Bell with the locked pulse tuning values" | verified |
| AC-2 | Unit tests cover every new card, additive stacking, Split Shot per-archetype scaling, Ember Sight crit math, Deep Pockets mag scaling and pulse no-op, Ember Pact clamp | `tests/unit/loadout.test.ts`: `describe('new loadout cards')` (13 tests) plus the updated identity test | verified |

## Evidence paths

- `content/src/schemas.ts` — `pulseWeaponSchema`, `PulseWeapon`, union member, extended `cardModifiersSchema`, `CARDS_PER_BUNDLE = 22`
- `content/src/weapons.ts` — `DAWN_BELL`, six-entry `WEAPONS`
- `content/src/cards.ts` — 22-entry `CARDS_DATA`
- `content/src/index.ts` — typed `DAWN_BELL` export via `firstPulseById`
- `shared/src/loadout.ts` — extended `CardModifiers`, `WeaponProfile`, `PlayerStats`, and `computeStats`
- `tests/unit/content.test.ts` — 6-weapon / 22-card catalog tests and pulse validation
- `tests/unit/loadout.test.ts` — full new-card and pulse stat resolution tests
- `client/src/game/combat-controller.ts` — narrowed remote shot-trail alias (deviation)
- `tests/unit/client-conditions.test.ts`, `tests/unit/client-health.test.ts` — updated `PlayerStats` fixtures (deviations)

## Deviations

| File | Reason |
|------|--------|
| `client/src/game/combat-controller.ts` | Adding `kind: 'pulse'` to the discriminated union made `weapon.pellets` / `weapon.spreadDeg` a type error after the cone early return. Restricted the local `projectile` alias to `projectile`/`chain` kinds, preserving prior trail behavior for all existing weapons and keeping pulse on the default trail. Commit `9089b53`. |
| `tests/unit/client-conditions.test.ts` | New `PlayerStats` fields are required, so the local literal needed 14 neutral resolved values (`critChance: 0`, `critMultiplier: 1`, etc.). Commit `9d9065d`. |
| `tests/unit/client-health.test.ts` | Same required-field fixture update. Commit `9d9065d`. |

## Notes

- Task commits: `6306b1c` (content), `63b6364` (shared), `92ae7f1` (tests), `9089b53` (client fix), `9d9065d` (client fixtures).
- Pulse magazines are always `0` in `computeStats`, even with Deep Pockets; Split Shot instead grows `pulseRadiusPx` by 20% per stack.
- Damage is clamped to a non-negative floor so Split Shot's `-10%` per stack can never produce negative damage.
- `critChance` is clamped to 1; Kind Hands and Shared Warmth duration/radius properties use the maximum across stacks rather than summing.
- No plan, spec, metadata, track registry, review, PR, or product documentation files were modified. No subagents, user questions, or web access were used.


## Primary verification

- **Command:** `bun run verify`
- **Exit code:** `0`
- **Summary:** Typecheck (210 files), oxlint (0 warnings, 0 errors), format check (236 files), Vitest (86 test files, 1,395 tests passed), client Vite build, and server Bun build all passed independently.
- **Deviations reviewed:** Accepted minimal type-fix deviations in `client/src/game/combat-controller.ts`, `tests/unit/client-conditions.test.ts`, and `tests/unit/client-health.test.ts`.
- **Result:** verified (checkpoint `921e13e`)
