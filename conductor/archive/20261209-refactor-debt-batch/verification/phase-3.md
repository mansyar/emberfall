# Phase 3 Verification — Split game-types.ts into core and visuals (RM-26)

- **Track:** `20261209-refactor-debt-batch` — Refactor debt batch: RM-25–RM-29
- **Phase:** 3 — Split game-types.ts into core and visuals (RM-26)
- **Date:** 2026-12-09
- **Branch:** `refactor/20261209-refactor-debt-batch`
- **Base commit:** `4ba9957c90898ebaa45700bdd3501e237d78a25d` (Phase 2 checkpoint)
- **Head commit:** `f87b208e6051330ca1d4fce752cff88da8e83376`
  - `04e1909b38d983784a20343c4cb269db731515e2` — refactor(game): add core/visuals type modules (RM-26)
  - `f87b208e6051330ca1d4fce752cff88da8e83376` — refactor(game): point importers at core/visuals types, delete hub (RM-26)
- **Result:** verified

## Commands

| Layer | Command | Exit | Summary |
|---|---|---:|---|
| typecheck (intermediate, after P3.T2) | `bun run check` | 0 | No type errors in 247 files across 1 project |
| typecheck | `bun run check` | 0 | No type errors in 246 files across 1 project (hub deleted) |
| verify (check + lint + fmt + test + build) | `bun run verify` | 0 | `bun check -b`: no type errors in 246 files. `oxlint`: clean. `bun fmt --check`: all 272 files formatted. Vitest: 109 test files passed, 1,504 tests passed. `bun run build`: client (vite) and server (bun build) succeeded |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-3 | `game-types.ts` replaced by core/visuals type modules; `game-types → render/combat` coupling removed | `client/src/game/core-types.ts` and `client/src/game/visuals-types.ts` added; `game-types.ts` deleted (`git rm`, commit `f87b208`); neither new module imports `../render/combat` (grep: no matches); combat visuals referenced only via structural shapes in `visuals-types.ts` | pass |
| AC-3 | `game-types.ts` gone; core/visuals modules compile; importers resolve | Hub file absent from tree; repo-wide grep finds no code import of `game-types` (only historical mentions in the new modules' header comments); `bun run check` green (246 files); `bun run verify` green including 1,504 tests | pass |

## Classification (P3.T1)

All 20 types formerly exported from `game-types.ts`:

| Type | Module | Rationale |
|---|---|---|
| `LocalState` | core | Plain local-sim position/aim/velocity data |
| `ShotUpload`, `HitUpload` | core | Shared-protocol `Omit` wire shapes |
| `GameCallbacks` | core | Wire send channels (`sendShot`/`sendHit`/`sendRevive`/`sendHelpPing`/`sendStoke`) |
| `GameAudio` | core | Narrow structural audio surface; public `Game` construction API, not a render visual |
| `GameOptions` | core | Public `Game` construction options (`CameraMode` is the pure `'follow' \| 'fixed'` union) |
| `PendingBossAttack` | core | Scheduled protocol attack message + local receipt time |
| `BellPulseEvent` | core | Server-confirmed event data (plain numbers), queued for the renderer |
| `LocalShot` | core | Wraps core `Projectile` simulation state |
| `DebugState` | core | Plain telemetry data shape (camera sub-shape is plain data) |
| `DebugPlayer`, `DebugEnemy` | core | Plain telemetry data shapes |
| `Trail`, `ConeBurst`, `ChainArc` | visuals | Wrappers around fading combat-FX visuals; retyped to structural `FadingFxVisual` |
| `FlareBurst` | visuals | Wrapper around `FlareBurstVisual` (playfield) |
| `BossBurst` | visuals | Wrapper around `BossBurstVisual` (boss) |
| `VisualMotion`, `LocalMotionTracker` | visuals | Rendered-velocity trackers over `MotionState` |
| `GameInternals` | visuals | Aggregate runtime-state contract spanning core + presentation (Pixi layers, visual maps, camera, vfx, arena). Placed in visuals so the dependency direction stays visuals → core and `core-types.ts` never imports render/Pixi visual types |

New structural shapes introduced in `visuals-types.ts` (replacing the seven
`render/combat` class/interface imports; concrete classes satisfy them
structurally, and the modules are used only where game state references the
visuals): `FadingFxVisual` (container/expired/update/destroy), `EnemyVisualShape`,
`EmberVisualShape`, `GlobVisualShape`, `ProjectileVisualShape`,
`ArenaVisualShape`, `ArenaFireShape`, `ArenaLightShape`. Member lists cover
exactly the accesses made through `GameInternals`/wrapper-typed references
across the controllers and `Game` (e.g. enemy `setState`/`setMotion`/`setTell`/
`setSlowed`/`flash`/`update`, ember/glob/projectile `setPosition`, arena fire
`setHp`/`update`, light `setRadius`).

Dependency direction after the split: `core-types.ts` imports only
`@emberfall/shared`, audio cue types, the `CameraMode` union, `PlayerColors`,
and `Projectile`. `visuals-types.ts` imports `core-types.ts` plus render/Pixi
type surfaces — but never `render/combat`. No cycle is created (all
cross-imports are `import type`).

## Per-importer updates (P3.T3)

| Importer | Change |
|---|---|
| `client/src/game/boss-controller.ts` | `GameInternals` ← `visuals-types` |
| `client/src/game/combat-controller.ts` | `ChainArc`, `ConeBurst`, `GameInternals`, `Trail` ← `visuals-types`; `LocalShot` ← `core-types` |
| `client/src/game/debug-bridge.ts` | `DebugEnemy`, `DebugPlayer`, `DebugState`, `LocalState` ← `core-types`; `GameInternals` ← `visuals-types` |
| `client/src/game/entity-sync.ts` | `GameInternals` ← `visuals-types`; `updateEnemyMotion(visual: EnemyVisual)` parameter retyped to `EnemyVisualShape` (callers pass map-retrieved visuals); concrete `EnemyVisual` construction unchanged |
| `client/src/game/game.ts` | Import block split between `core-types` (10 types) and `visuals-types` (8 types); public re-exports (`GameAudio`, `GameCallbacks`, `GameOptions`, `HitUpload`, `LocalState`, `ShotUpload`) now sourced from `core-types` with identical export names |
| `client/src/game/presentation.ts` | `GameInternals` ← `visuals-types` |
| `client/src/game/run-controller.ts` | `GameInternals` ← `visuals-types` |
| `client/src/game/simulation-controller.ts` | `GameInternals` ← `visuals-types` |
| `client/src/game/visual-motion.ts` | `LocalMotionTracker`, `VisualMotion` ← `visuals-types` |
| `tests/unit/client-phase4-cards.test.ts` | **Deviation (outside Touches):** `GameInternals` import retargeted `game-types` → `visuals-types` |
| `tests/unit/client-phase5-firing.test.ts` | **Deviation (outside Touches):** same one-line retarget |
| `tests/unit/review-round1.test.ts` | **Deviation (outside Touches):** same one-line retarget |

## Evidence paths

- `conductor/tracks/20261209-refactor-debt-batch/verification/phase-3.md` (this file)
- `client/src/game/core-types.ts`
- `client/src/game/visuals-types.ts`
- Commits `04e1909` (P3.T2) and `f87b208` (P3.T3/P3.T4) on `refactor/20261209-refactor-debt-batch`

## Deviations

- `tests/unit/client-phase4-cards.test.ts`, `tests/unit/client-phase5-firing.test.ts`, `tests/unit/review-round1.test.ts` — outside the phase Touches list. Each had a single `import type { GameInternals } from '../../client/src/game/game-types'` that would not resolve after the hub deletion; retargeted to `../../client/src/game/visuals-types`. Smallest change necessary; no test logic touched. Typecheck and the full suite pass with it.

## Notes

- Types only: no runtime values changed. The diff is the two new type modules, import-line updates in the 9 importers, deletion of `game-types.ts`, and the three one-line test import retargets. Test count is unchanged from the Phase 2 baseline (1,504 passed).
- `Trail`/`ConeBurst`/`ChainArc` visual fields changed from the concrete `ShotTrailVisual`/`ConeBurstVisual`/`ChainArcVisual` classes to the structural `FadingFxVisual`; `GameInternals` visual-map fields (`enemyVisuals`, `enemyVisualMaxHp`, `projectileVisuals`, `emberVisuals`, `globVisuals`, `arena`) changed from concrete `render/combat` types to the `*Shape` interfaces. All other `GameInternals` members keep their exact previous types (including concrete `PlayerVisual`, `BossVisual`, `VfxSystem`, `FollowCamera`, `AssetLoader` from non-combat render modules). `Game implements GameInternals` and all controller constructions typecheck unchanged because the concrete classes satisfy the shapes.
- `bun run verify` output included a pre-existing Vite `INEFFECTIVE_DYNAMIC_IMPORT` warning for pixi.js (dynamic import in `render/assets.ts`); it is a warning, not an error, and unrelated to this change.

## Files changed

- `client/src/game/core-types.ts` (added)
- `client/src/game/visuals-types.ts` (added)
- `client/src/game/game-types.ts` (deleted)
- `client/src/game/boss-controller.ts`, `client/src/game/combat-controller.ts`, `client/src/game/debug-bridge.ts`, `client/src/game/entity-sync.ts`, `client/src/game/game.ts`, `client/src/game/presentation.ts`, `client/src/game/run-controller.ts`, `client/src/game/simulation-controller.ts`, `client/src/game/visual-motion.ts` (import updates; `entity-sync.ts` also the `updateEnemyMotion` parameter type)
- `tests/unit/client-phase4-cards.test.ts`, `tests/unit/client-phase5-firing.test.ts`, `tests/unit/review-round1.test.ts` (deviation, see above)
