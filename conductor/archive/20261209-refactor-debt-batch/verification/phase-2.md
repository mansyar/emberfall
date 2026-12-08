# Phase 2 Verification — Remove dead exports (RM-29)

- **Track:** 20261209-refactor-debt-batch — Refactor debt batch: RM-25–RM-29
- **Phase:** 2 — Remove dead exports (RM-29)
- **Date:** 2026-12-09
- **Branch:** `refactor/20261209-refactor-debt-batch`
- **Base commit:** `521bfb6cdf3363a1384d08dac249811fa267c22f`
- **Head commit:** `33a23cce68855cd36881a532cc6f19c2dfe9ef85`
- **Result:** verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Inventory scan (all-text) | custom Bun script, exact-word scan of 768 files | 0 | Export/use counts for every candidate in `shared/src/constants.ts` and `content/src/schemas.ts` |
| Inventory scan (code+config) | custom Bun script, exact-word scan of 270 files (ts/tsx/js/json/toml/yml/html/css; excl. `.git`, `node_modules`, `dist`) | 0 | Confirmed zero external references for each removed symbol in src/tests/scripts/config |
| Import audit | custom Bun script over import/export-from statements | 0 | No namespace imports of `@emberfall/content`, `@emberfall/shared`, `schemas`, or `constants` anywhere; no barrel re-export beyond the two `index.ts` wildcards |
| String/dynamic reference check | exact-name scan for `'name'` / `"name"` literals and `Object.keys`/`Object.values` over `CONTENT`/module namespace | 0 | No string-literal hits for any removal candidate; no reflective enumeration of the content module |
| Verify | `bun run verify` | 0 | Typecheck clean (245 files); lint clean; format clean (271 files); tests 109 files / 1,504 passed; client (Vite) and server (Bun) builds succeeded |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-2 | Provably unused exports removed from `shared/src/constants.ts` and `content/src/schemas.ts`; nothing else removed | Inventory below; single-file diff in `content/src/schemas.ts` (30 de-exports, 8 type deletions); `bun run verify` exit 0 | Met |
| AC-2 | Typecheck + full suite clean with removals; ambiguous exports retained and listed | `bun run verify` exit 0 (typecheck 245 files, 109 test files / 1,504 tests, both builds); retained-ambiguous list below | Met |

## Export inventory

Proof standard applied per removed symbol: zero references repo-wide (src, tests, scripts, tooling configs) by exact-name search, including barrel re-exports and string-literal/dynamic references. Anything with any reference, or any doubt, was retained.

### Removed — value exports de-exported in `content/src/schemas.ts` (kept as private consts; internal uses only)

Each symbol below: zero genuine external imports; no string-literal reference; no namespace import of the module exists anywhere. Internal-use counts are occurrences within `schemas.ts` including the definition.

| Symbol | Internal uses | External references |
| --- | --- | --- |
| `MIN_ARENA_SPAWN_DISTANCE_PX` | 3 | none |
| `MIN_ARENA_OBSTACLES` | 2 | none |
| `MAX_ARENA_OBSTACLES` | 2 | none |
| `ARENA_SPAWN_POINTS` | 2 | none |
| `NIGHTS_PER_RUN` | 5 | none |
| `projectileWeaponSchema` | 3 | none |
| `coneWeaponSchema` | 3 | none |
| `chainWeaponSchema` | 3 | none |
| `pulseWeaponSchema` | 3 | none |
| `weaponSchema` | 3 | none |
| `enemyBehaviorSchema` | 3 | none |
| `enemySchema` | 3 | none |
| `BOSS_ATTACK_IDS` | 4 | none |
| `bossBashAttackSchema` | 3 | none |
| `bossWallAttackSchema` | 3 | none |
| `bossSlamAttackSchema` | 3 | none |
| `bossSummonAttackSchema` | 3 | none |
| `bossAttackSchema` | 3 | none |
| `bossEnrageSchema` | 3 | none |
| `bossRewardsSchema` | 3 | none |
| `bossSchema` | 3 | none |
| `cardModifiersSchema` | 3 | none |
| `cardSchema` | 3 | none |
| `runSchema` | 3 | none |
| `lightSchema` | 3 | none |
| `emberSchema` | 3 | none |
| `stokeSchema` | 3 | none |
| `reviveSchema` | 3 | none |
| `nightSchema` | 3 | none |
| `arenaSchema` | 3 | none |

Several of these names appear only in historical conductor prose (`.conductor/runs/*`, `conductor/archive/*`) from the tracks that created them — no code, test, script, or config import. FR-2 scope is src/tests/scripts.

### Removed — type exports deleted in `content/src/schemas.ts` (definition-only, never referenced)

| Symbol | Occurrences | External references |
| --- | --- | --- |
| `ConeWeapon` | 1 (definition) | none |
| `ChainWeapon` | 1 (definition) | none |
| `BossBashAttack` | 1 (definition) | none |
| `BossWallAttack` | 1 (definition) | none |
| `BossSlamAttack` | 1 (definition) | none |
| `BossSummonAttack` | 1 (definition) | none |
| `BossEnrage` | 1 (definition) | none |
| `BossRewards` | 1 (definition) | none |

### Retained — ambiguous (retained per brief's exact-name standard; listed here)

| Symbol | Reason retained |
| --- | --- |
| `MAX_CARRIED_EMBERS` (`content/src/schemas.ts`) | Internally used for the ember `carryCap` bound. The only exact-name code hit is a homonym local `const MAX_CARRIED_EMBERS = 3` in `shared/src/codec.ts` (zero imports of the content export anywhere). Ambiguous under the literal exact-name standard, so retained exported. |
| `CardModifiers` type (`content/src/schemas.ts`) | The only exact-name hit is a homonym `export interface CardModifiers` in `shared/src/loadout.ts` (zero imports of the content type anywhere). Ambiguous under the literal exact-name standard, so retained exported. |

### Retained — genuinely used exports (not candidates for removal)

`shared/src/constants.ts` — all four exports genuinely imported (client/server/tests, including re-export shims in `client/src/game/constants.ts`, `client/src/dev/frames.ts`, `server/src/sim/world-helpers.ts`): `ROOM_CODE_LENGTH`, `MAX_DISPLAY_NAME_LENGTH`, `PLAYER_RADIUS_PX`, `DEV_COMMAND_MAX`. No change made (P2.T2: no proven-unused constants).

`content/src/schemas.ts` values: `CARDS_PER_BUNDLE` (genuine import in `tests/unit/content-cards.test.ts` from `@emberfall/content`), `contentSchema` (imported by `content/src/index.ts`), plus the two ambiguous symbols above.

`content/src/schemas.ts` types with genuine imports (all retained): `ProjectileWeapon` (content index), `PulseWeapon` (content index, `content/src/weapons.ts`), `Weapon` (content index, `content/src/weapons.ts`), `Enemy` (5 sites), `EnemyBehavior` (`server/src/sim/world-types.ts`), `Arena` (4 sites), `Card` (content index, `content/src/cards.ts`), `RunSettings` (3 sites), `LightSettings` (3 sites), `ReviveSettings` (3 sites), `EmberSettings` (`content/src/tuning.ts`), `StokeSettings` (`content/src/tuning.ts`), `Night` (7 sites), `BossAttackId` (`client/src/game/boss.ts`), `BossAttack` (3 sites), `Boss` (5 sites), `Content` (content index), and `CardModifiers` (ambiguous, above). Retained exported types infer from the now-private schemas inside `schemas.ts`, so de-exporting the schemas does not affect them.

Barrels `shared/src/index.ts` and `content/src/index.ts` use `export *` wildcards and required no changes.

## Evidence paths

- This report: `conductor/tracks/20261209-refactor-debt-batch/verification/phase-2.md`
- Inventory scratch (distilled scan results): `.conductor/evidence/phase-2-inventory.md`
- Phase commit: `33a23cce68855cd36881a532cc6f19c2dfe9ef85` (`refactor(content): remove proven-unused schema exports (RM-29)`)

## Deviations

None. Only `content/src/schemas.ts` was modified, within the phase Touches list. P2.T2 (constants) required no edit because every shared constant export is genuinely used.

## Notes

- Inventory was taken against the current tree (post Phase 1 checkpoint `e05dd7d`, base `521bfb6`), including Phase 1's split test files.
- De-exported schema consts remain as module-private consts because each is still used internally within `schemas.ts` (composition into `contentSchema` and inference of retained types); only the `export` keyword was dropped. The 8 deleted types were definition-only and referenced nowhere, including internally.
- No namespace imports of `@emberfall/content`, `@emberfall/shared`, `content/src/schemas`, or `shared/src/constants` exist anywhere in the repo, and no string-literal or reflective (`Object.keys`/`Object.values` over the module/`CONTENT`) reference to their members was found — so de-exporting cannot break a dynamic consumer.
- The two retained-ambiguous symbols (`MAX_CARRIED_EMBERS`, `CardModifiers`) are provably unimported but retained because same-name homonyms exist in `shared/src/codec.ts` and `shared/src/loadout.ts` respectively; a future cleanup may remove them once the homonym question is adjudicated.
