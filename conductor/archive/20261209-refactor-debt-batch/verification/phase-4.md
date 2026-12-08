# Phase 4 Verification — Split render/combat.ts arena vs FX (RM-25)

- Track: 20261209-refactor-debt-batch — Refactor debt batch: RM-25–RM-29
- Phase: 4
- Date: 2026-12-09
- Branch: `refactor/20261209-refactor-debt-batch`
- Base commit: `3b3e92b60a06f3bf6a3f6d48b416f30bcd66baed`
- Head commit (verified tree): `b21e5870bc65de980a867751b20a14b2c456faf4`
- Result: **verified**

## Section inventory (P4.T1)

`client/src/render/combat.ts` at base was 1,017 lines. Sections classified by what they draw:

### Arena construction → `client/src/render/arena.ts`

- `ArenaVisual` (interface)
- `createArena` — builds the arena container: static light, obstacle shapes or props layer, fire; `addChild` order is light → obstacle shapes → props → fire
- `createObstacleShapes` (internal)

Moved verbatim (50-line section, lines 243–292 at base) so canvas layer order is byte-for-byte preserved.

Arena-only imports moved with it: `type Arena` (`@emberfall/content`), `COLOR_COOL_MID`, `./fire`, `./light`, `./world`.

### Combat-FX geometry → `client/src/render/fx.ts`

- Constants: `BELL_PULSE_FADE_MS`, `CRIT_SPARK_FADE_MS`, `CRIT_HIT_STOP_MS`, and the other fade/geometry constants
- Pure helpers: `bellPulseRadius`, `bellPulseAlpha`, `bellPulseSpokes`, `critSparkPolygon`, `coneBurstPolygon`, `chainArcSegments`, `enemyBarRatio`, `createFlashGate` / `FlashGate`, `enemyIdleTransform` / `EnemyIdlePose`, `emberPulseScale`, internal `polygonPoints`
- Visual classes: `BellPulseVisual`, `CritSparkVisual`, `EnemyVisual`, `EmberVisual`, `GlobVisual`, `ProjectileVisual`, `ShotTrailVisual`, `ConeBurstVisual`, `ChainArcVisual`

`COLOR_MUTED_STONE` stayed in `fx.ts` (used by `EnemyVisual.drawShape`). Arena-only imports (`type Arena`, `./fire`, `./light`, `./world`) were dropped from `fx.ts`.

### Shared helpers

None crossed the boundary. The arena section referenced no FX symbol, and no FX code referenced an arena symbol; the only shared items were file-level imports, split by actual usage.

### Line counts (before → after)

| Module | Lines |
| --- | --- |
| `client/src/render/combat.ts` (base, deleted) | 1,017 |
| `client/src/render/arena.ts` (new) | 64 |
| `client/src/render/fx.ts` (new; git rename from combat.ts, 99% similar) | 963 |

Net +10 lines: two file headers/import blocks replacing one, minus arena-only imports pruned from `fx.ts`.

## Importer retargeting

| Importer | Symbols | New source |
| --- | --- | --- |
| `client/src/game/game.ts` | `createArena`, `ArenaVisual` | `../render/arena` |
| `client/src/game/game.ts` | `EmberVisual`, `EnemyVisual`, `GlobVisual`, `ProjectileVisual` (types) | `../render/fx` |
| `client/src/game/combat-controller.ts` | `ChainArcVisual`, `ConeBurstVisual`, `CRIT_HIT_STOP_MS`, `ProjectileVisual`, `ShotTrailVisual` | `../render/fx` |
| `client/src/game/entity-sync.ts` | `EmberVisual`, `EnemyVisual`, `GlobVisual` | `../render/fx` |
| `client/src/game/presentation.ts` | `BELL_PULSE_FADE_MS`, `BellPulseVisual`, `CRIT_SPARK_FADE_MS`, `CritSparkVisual` | `../render/fx` |

No `render/combat` references remain in `client/src` or `tests` (grep-verified). The concrete classes still satisfy the structural `*Shape` / `FadingFxVisual` interfaces in `client/src/game/visuals-types.ts` (Phase 3), confirmed by typecheck.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| typecheck | `bun check -b` | 0 | No type errors in 247 files (run after P4.T2 and again after P4.T3/T4, and inside verify) |
| lint | `bun lint` (oxlint, via verify) | 0 | No findings |
| format | `bun fmt --check` (via verify) | 0 | All 273 files formatted |
| unit/integration | `bun run test` (vitest, via verify) | 0 | 109 test files passed, 1504 tests passed |
| build | `bun run build` (via verify) | 0 | Client vite build (936 modules) and server bundle (134 modules) succeeded |
| full verification | `bun run verify` | 0 | `bun check -b && bun lint && bun fmt --check && bun run test && bun run build` — all layers pass |
| e2e smoke | `bun run test:e2e:smoke` | 0 | 8 specs, 14 tests passed (art 2, audio 2, boss 1, dev-console 1, restart 3, revive 2, smoke 1, stoke 2) — render-path specs (art, smoke, boss, stoke) pass, confirming canvas/layer behavior unchanged |
| smoke | `bun run smoke` | 0 | `smoke: ok — /health 200` |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-4 | `render/combat.ts` split: arena construction separate from combat-FX geometry; layer/canvas ordering preserved | `arena.ts` (arena construction, verbatim `createArena` body incl. `addChild` order) and `fx.ts` (FX geometry) created; `combat.ts` deleted; e2e render-path specs pass | Pass |
| AC-4 | `render/combat.ts` arena-construction and FX geometry live in separate modules; e2e/smoke render checks pass | Separate modules as above; `bun run test:e2e:smoke` exit 0 (14 tests), `bun run smoke` exit 0, `bun run verify` exit 0 (1504 tests) | Pass |

## Evidence paths

- This file: `conductor/tracks/20261209-refactor-debt-batch/verification/phase-4.md`
- Commits: `b5e42c264bd37076a6f6921ae40d795dce6fe2c3` (P4.T2), `b21e5870bc65de980a867751b20a14b2c456faf4` (P4.T3/P4.T4)

## Deviations

- `tests/unit/art-actors.test.ts`, `tests/unit/client-flash.test.ts`, `tests/unit/client-enemy-bar.test.ts`, `tests/unit/client-phase5-visuals.test.ts`, `tests/unit/client-phase5-card-pool.test.ts` — import retargeted `render/combat` → `render/fx` (outside Touches; import-path-only, same pattern as Phase 3). `client-phase5-card-pool.test.ts` also retargets its two `source('src/render/combat.ts')` path strings to `src/render/fx.ts` (it asserts `class BellPulseVisual` and `setSlowed(` in that source).
- `client/src/game/visuals-types.ts` — comment-only retarget of `render/combat` references to `render/fx` (and the `ArenaVisual` reference to `render/arena`); no code changed (outside Touches).
- Historical docs/archive references to `render/combat.ts` left unchanged (out of scope).

## Notes

- Extraction was done by slicing exact line ranges from `combat.ts` with asserted boundaries (no hand transcription); declaration order within each new module is the original order minus the extracted section, so internal cross-references in `fx.ts` (e.g. `bellPulseSpokes` used by `EnemyVisual`, `createFlashGate` used by `EnemyVisual`, `emberPulseScale` used by `EmberVisual`) resolve unchanged. No circular-import risk: `arena.ts` does not depend on `fx.ts`.
- `client/src/render/combat.ts` was deleted in P4.T4 after the FX extraction; git records `combat.ts → fx.ts` as a 99%-similar rename.
- This evidence file is left uncommitted for the primary state commit, as the brief permits.
