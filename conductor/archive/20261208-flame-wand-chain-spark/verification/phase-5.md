# Phase 5 Verification — Client Firing, Cone/Arc/Burn Visuals, HUD, and Audio

- Track: 20261208-flame-wand-chain-spark
- Phase: 5 — Client Firing, Cone/Arc/Burn Visuals, HUD, and Audio
- Date: 2026-12-08
- Branch: feat/20261208-flame-wand-chain-spark
- Phase base: 72360a429752634e5b922968557056551149b41d
- Verified code head: b7fac53c4795007fecc2dc08a23da434790e6702
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Type check | `bun check -b` | 0 | No type errors in 210 files across 1 project |
| Lint | `bun lint` | 0 | oxlint clean, no warnings |
| Format (first attempt) | `bun fmt --check` | 1 | Five edited files needed formatting |
| Format fix | `bun fmt` | 0 | Formatted 5 files; 231 unchanged |
| Format (final) | `bun fmt --check` | 0 | All 236 files formatted |
| Tests | `bun run test` | 0 | 86 files, 1367 tests passed |
| Build | `bun run build` | 0 | Vite client build + Bun server bundle succeeded |
| Verification (first attempt) | `bun run verify` | 1 | Stopped at `bun fmt --check` on five edited files |
| Verification (final retry) | `bun run verify` | 0 | All five layers passed: typecheck, lint, format, 1367 tests, client + server builds |
| Focused unit tests | `bun run test --run tests/unit/client-phase5-firing.test.ts tests/unit/client-phase5-visuals.test.ts tests/unit/client-phase5-audio.test.ts` | 0 | 3 files, 14 tests passed |

The first full `bun run verify` failed only at the format gate. `bun fmt` was applied and the second (final) run exited 0; one retry was used, within the two-retry limit. All commands ran synchronously in the foreground.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| P5.T1 / FR-8 — cone firing | Flame Wand consumes one round per cadence tick at `fireRatePerSecond` (in-light bonus included), sends `ShotMessage`, spawns no local projectile, and plays the local flame cue; repeat calls inside one cadence window are ignored | `tests/unit/client-phase5-firing.test.ts` → "Flame Wand consumes one round per cadence tick without spawning a projectile", "does not fire twice inside one cadence window"; `client/src/game/combat-controller.ts` `tryFire` cone early return | Pass |
| P5.T1 / FR-8 — swap reset | A mid-stream weapon swap cancels the old cone, refills the new magazine (40 / 10), and lets the new weapon fire immediately | `tests/unit/client-phase5-firing.test.ts` → "a weapon swap cancels the old stream, resets the magazine, and fires immediately"; `combat-controller.ts` `combatWeaponId` reset + `equipWeapon` in `game/run-controller.ts` | Pass |
| P5.T1 / FR-8 — Chain Spark primary bolt | Fast cyan-white bolt (`#8CF4FF` / `#FFFFFF`, speed 680, range 520) is captured with `pierce: 0` even when `through_and_through` raises `stats.pierce`, so server conversion adds chain hops rather than extra primary hits | `tests/unit/client-phase5-firing.test.ts` → "Chain Spark's primary bolt stops at its first hit even with Through and Through"; `combat-controller.ts` chain `pierce` branch; `render/combat.ts` `spark` branch in `ProjectileVisual` / `ShotTrailVisual` | Pass |
| P5.T2 / FR-8 — cone VFX | Local and remote cones draw three pixel-snapped amber bands (`#E8622C` / `#FFB347` / `#FFE9B0`) from the muzzle/player along aim, 180 px / 50°, fading over ~160 ms, with embers inside the cone | `tests/unit/client-phase5-firing.test.ts` → "a remote cone shot draws a cone and plays an attenuated cue"; `tests/unit/client-phase5-visuals.test.ts` → "builds a pixel-snapped 50-degree cone starting at the muzzle"; `render/combat.ts` `coneBurstPolygon` / `ConeBurstVisual`; `render/vfx.ts` `cone` group | Pass |
| P5.T2 / FR-8 — chainArc | Each consecutive pair of `ChainArcMessage.points` becomes a jagged, pixel-snapped cyan-white segment; arcs fade over 200 ms and are wired from `onChainArc` through `Game` into the controller | `tests/unit/client-phase5-firing.test.ts` → "a chain arc with at least two points creates one visual"; `tests/unit/client-phase5-visuals.test.ts` → "produces one jagged three-point segment per consecutive arc pair"; `render/combat.ts` `chainArcSegments` / `ChainArcVisual`; `client/src/main.ts` `onChainArc` | Pass |
| P5.T2 / FR-8, NFR-4 — burning embers | `burning` survives snapshot interpolation; burning enemies and boss emit rising `#E8622C` / `#FFB347` embers at most 3 Hz per actor, using the existing fixed 192-particle pool and existing art manifest | `tests/unit/client-phase5-visuals.test.ts` → "carries the burning flag through enemy interpolation", "gates ember emission to at most 3 Hz per burning actor", "emits cone and burn particle groups from the existing art manifest"; `game/interpolation.ts`, `game/entity-sync.ts` `dueBurnIds`, `render/vfx.ts` `burn` group | Pass |
| NFR-3 — HUD | `Flame Wand` / `Chain Spark` use canonical sentence-case names from `weaponById`, with magazine capacity 40 / 10 on swap and no exclamation marks | `tests/unit/client-phase5-visuals.test.ts` → "shows canonical weapon names and correct magazine capacities"; `client/src/ui/hud.ts` unchanged — existing `formatWeaponName` / `setAmmo` already satisfy the readout | Pass |
| P5.T3 / FR-8, AC-8 — audio cues | Distinct `weapon.fire.flamewand` (warm whoosh/crackle) and `weapon.fire.spark` (electric snap) cues are registered as procedural recipes, play locally, and are attenuated at 0.45 gain for remote shots; no new audio files | `tests/unit/client-phase5-audio.test.ts` → "registers distinct flame and spark cues with canonical resolution", "attenuates both remote cues while keeping local cues at full gain"; `client/src/audio/cues.ts`, `client/src/audio/synth.ts`; `combat-controller.ts` local cue + `{ remote: true }` in `handleShotEvent` | Pass |
| AC-8 — end-to-end client behaviors | Client renders local+remote cones, chain arcs and burning embers; HUD updates name/mag on swap; both cues play locally and attenuated remotely | Full `bun run verify` exit 0 (86 files / 1367 tests, client + server builds) plus the three focused Phase 5 test files | Pass |

## Evidence paths

- `tests/unit/client-phase5-firing.test.ts` — 6 tests: cone cadence/ammo/no projectile, cadence gate, swap reset, Chain Spark `pierce: 0`, remote cone cue, `chainArc` handler state.
- `tests/unit/client-phase5-visuals.test.ts` — 6 tests: cone polygon, arc segments, particle groups, burning interpolation, 3 Hz gate, HUD names/magazines.
- `tests/unit/client-phase5-audio.test.ts` — 2 tests: cue registration/resolution and local vs remote mixer gain through the injected voice renderer.
- `client/src/game/combat-controller.ts` — cone early return, chain `pierce: 0`, swap cancellation, `handleChainArc`, remote cone branch, visual lifecycle.
- `client/src/game/game-types.ts`, `client/src/game/game.ts` — `ConeBurst` / `ChainArc` state, `burnGateAtMs`, `handleChainArc` delegate.
- `client/src/render/combat.ts`, `client/src/render/vfx.ts` — `ConeBurstVisual`, `ChainArcVisual`, `coneBurstPolygon`, `chainArcSegments`, `spark` projectile/trail branch, `cone` / `burn` particle groups.
- `client/src/game/entity-sync.ts`, `client/src/game/interpolation.ts` — `burning` propagation and `dueBurnIds` 3 Hz gate.
- `client/src/audio/cues.ts`, `client/src/audio/synth.ts` — cue ids/catalog entries and procedural recipes.
- `client/src/main.ts` — `onChainArc` handler wiring (outside `Touches`; see Deviations).

## Deviations

- `client/src/main.ts` is outside the brief's `Touches` list. The `GameConnection` handler table lives there, so `onChainArc: (message) => game?.handleChainArc(message)` was required to deliver server `chainArc` frames to the new renderer. The smallest possible change was made (one line); no other handler changed.
- `client/src/game/interpolation.ts` is outside `Touches`. The brief explicitly anticipates this file: `burning` must be carried on `InterpolatedEnemy` for `entity-sync.ts` to emit embers from sampled enemies. One field was added to the interface and four `SnapshotEnemy` projections.
- `client/src/audio/types.ts`, `client/src/audio/events.ts`, `client/src/ui/hud.ts`, `client/src/render/particles.ts`, `client/src/render/actors.ts`, `client/src/render/boss.ts`, `client/src/game/presentation.ts` and `client/src/game/ammo.ts` are in `Touches` but needed no change: remote cue options, HUD canonical naming/magazine sizing, the fixed particle pool and existing visual lifecycle already satisfy the acceptance criteria.

## Notes

- No product or design decisions were required; no blockers.
- Cone bursts use three nested bands at the product palette (`#E8622C`, `#FFB347`, `#FFE9B0`) and fade in 160 ms; lightning fades in 200 ms. Both are pixel-snapped to 4 px, matching the game's pixel-art guideline.
- Remote cones reuse `ConeBurstVisual` from the event's origin/aim and call `playWeaponFire(weapon.id, { remote: true })`, so attenuation follows the existing 0.45 remote-player gain.
- Chain Spark client `pierce` is forced to zero even with `through_and_through`; the server's `basePierce` → `chainJumps` conversion is therefore the only source of extra hits.
- Burning ember emission is capped to 3 Hz per actor through a pure `dueBurnIds` selector and a shared gate map, cleared on reset. The renderer keeps the fixed 192-slot particle pool and loads only existing `fx.flame_01` / `fx.flame_02` assets; no new runtime art/audio dependencies were added, so `audio-manifest.test.ts` remains untouched and green.
- Implementation commits: `66c72af` (P5.T1), `08c7551` (P5.T2), `b7fac53` (P5.T3). This report is committed separately after the verified code head.


## Primary verification

- Command: `bun run verify`
- Exit code: `0`
- Result: **verified** (210 files typechecked, 0 lint warnings/errors, 236 files formatted, 86 test files / 1367 tests passed, client and server builds succeeded; two minimal deviations in `client/src/main.ts` and `client/src/game/interpolation.ts` accepted).
- Checkpoint: `c1520a5`
