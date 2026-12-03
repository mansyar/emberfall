# Phase R1 Evidence — Review Fixes F1-F8

**Track:** Art Identity (`20261203-art-identity`)
**Phase:** R1 — Review Fixes
**Branch:** `feat/20261203-art-identity`
**Base:** `75e2de4`
**Result:** verified

## Commits

| Task | Commit | Subject |
|---|---|---|
| R1.T1, R1.T2, R1.T5 | `d7c351c` | fix(art): cap hit flashes and respect reduced motion |
| R1.T3, R1.T4, R1.T6, R1.T7, R1.T8 | `dffb8fa` | fix(client): keep seat colors, crisp sampling, and clean teardown |
| R1 evidence | this commit | docs(art): record phase R1 verification |

## Files Changed

- `client/src/game/constants.ts` — `ENEMY_HIT_FLASH_MIN_INTERVAL_MS = 340`.
- `client/src/render/combat.ts` — pure `createFlashGate` used by
  `EnemyVisual.flash`; pure `enemyIdleTransform` used by `EnemyVisual.animate`
  (identity under reduced motion); `emberPulseScale` and an `EmberVisual`
  reduced-motion flag.
- `client/src/render/fire.ts` — `firePulseScale`; `ShapeFireVisual` takes the
  reduced-motion flag; `createFireVisual` forwards it on both fallback paths.
- `client/src/game/player-color.ts` — `createPlayerColors()` registry with
  `colorFor`, `get`, and `remove`; hash helper shared with `playerColor`.
- `client/src/game/game.ts` — optional shared `PlayerColors` in `GameOptions`;
  `ensureVisual`, afterimage fallbacks, and `setRoster` use the registry;
  `EmberVisual` gets `this.reducedMotion`; `start` awaits `loadUiFont` before
  `Application.init`; `destroy` removes the ticker and DOM listeners, destroys
  VFX, afterimages, input, every visual map, trails, the arena container, and
  the Pixi app once.
- `client/src/main.ts` — one `createPlayerColors()` shared by welcome and every
  HUD roster; `handleWelcome` is synchronous; start failure logs, destroys the
  session, and shows the disconnect overlay; `handleClose` destroys the game.
- `client/src/render/assets.ts` — `scaleModeForKind` and `applyScaleMode`;
  preload sets nearest on tile/prop/actor/enemy sources and leaves fx/ui/font
  linear.
- `client/src/render/actors.ts` — recolored survivor textures use nearest.
- `client/src/render/world.ts` — corrected prop-sorting comment.
- `tests/unit/client-flash.test.ts` (new) — flash gate cadence, enemy idle
  identity, shape-fire and ember pulse freeze.
- `tests/unit/client-sampling.test.ts` (new) — kind → scale-mode mapping.
- `tests/unit/client-player-color.test.ts` — stable-seat assignment, seat
  shifts, and next-free-entry fallback.

No server, shared, content, protocol, plan, metadata, registry, run, review, or
integrated file was edited.

## Verification

### `bun run verify`

```powershell
bun run verify
```

**exit 0** — `bun check -b`: no type errors in **140 files**; `bun lint`
(oxlint) clean; `bun fmt --check`: **162 files** formatted; `vitest run`:
**62 test files, 763 tests passed**; client build 902 modules (242.17 kB
entry, 12.54 kB CSS); server build 120 modules, 162.15 kB.

### `bun run test:integration`

```powershell
bun run test:integration
```

**exit 0** — **10 test files, 86 tests passed**.

## Fix coverage

| Fix | Change | Test |
|---|---|---|
| F1 — flash ≤ 3 Hz | 340 ms gate on flash onsets, 80 ms latch kept | `client-flash.test.ts`: 0/400/800 accepted, ≤3 per rolling second, interval boundary |
| F2 — reduced-motion enemy idle | `enemyIdleTransform` returns identity; tells and flash unchanged | identity for every kind and frame; motion still animates when allowed |
| F3 — stable seat colors | shared `createPlayerColors`; assignment fixed per id; freed colors reusable | A/B/C seats, remove A, D unique; seat shift keeps B's color; occupied-seat fallback |
| F4 — nearest sampling | tile/prop/actor/enemy nearest, fx/ui/font linear, keyed survivor copies too | kind mapping for all manifest kinds; duck-typed source assignment incl. null |
| F5 — freeze fire/ember pulses | reduced motion freezes glow/scale at 1 | shape-fire child scale 1 at 0/200/400 ms; ember pulse 1 |
| F6 — welcome font | `Game.start` awaits `loadUiFont` before Pixi init; welcome synchronous | typecheck/build; no unit seam without a browser |
| F7 — destroy on close | `handleClose` destroys the game; `Game.destroy` idempotent and complete | typecheck/build; teardown reviewed for listener/ticker/app symmetry |
| F8 — comment | prop sorting wording corrected | text only |

## Deviations and notes

- `setRoster` now removes departed players before assigning new ones, so a
  player joining into a vacated seat reuses the freed palette entry.
- `PlayerColors.remove` was added beyond the brief's `colorFor`/`get` so a
  departed id does not permanently pin a palette entry.
- `Game.destroy` destroys the arena via `arena.container.destroy({children:true})`
  because `ArenaVisual` exposes only `container`, `fire`, and `light`; no
  interface change was needed.
- F6 and F7 are verified by typecheck/build and by the container browser run;
  no new unit seam was invented for the font or the Pixi app lifecycle.

## Primary verification

| Command | Result |
|---|---|
| `bun run verify` | exit 0 — 140 files typechecked, oxlint clean, 162 formatted, 62 files / 763 tests, client 902 modules / 242.17 kB, server 162.15 kB |
| `bun run test:integration` | exit 0 — 10 files / 86 tests |
| `docker build -t emberfall:test .` | exit 0 — image `sha256:8c7ada23d58282e45860e17d69d1de81352cfeb2a91558b011165ca9932b3ef8` |
| `bun run test:e2e:smoke` | exit 0 — 4 passed (1.3 m): art on 9.8 s, art off 4.0 s, dev console 32.0 s, smoke 28.5 s |
| `bun run smoke:container` | exit 0 — `/health` 200 and the client served on host port 32786 |

Diff `75e2de4..HEAD` is 13 files, +599/−79, all inside the phase Touches plus
the phase evidence. No server, shared, content, or protocol change.

Finding-by-finding primary audit:

- **F1:** `createFlashGate(340)` accepts 0/400/800 and rejects 100/500; a 10 s
  sweep with 10 ms requests never exceeds 3 onsets in a rolling second. The
  visual latch remains 80 ms.
- **F2:** `enemyIdleTransform(..., true, lean=0.7, bob=6)` returns
  `{bodyY:0, rotationRad:0, scale:1}` for Swarmling, Cinder, Spitter, and an
  unknown kind at 0/137/900/3333 ms; allowed motion still peaks at 0.65 rad and
  1.08 scale.
- **F3:** `createPlayerColors` pins a color per id, reclaims on remove, and
  falls forward to the next free palette entry; `Game.setRoster` removes
  departed ids before assigning joiners, and HUD, avatar, and afterimages share
  the registry.
- **F4:** `scaleModeForKind` maps tile/prop/actor/enemy to `nearest` and
  fx/ui/font to `linear`; `AssetLoader` applies it after decode and the
  recolored survivor canvas texture also uses nearest.
- **F5:** shape fire glow stays at scale 1 and `emberPulseScale` returns 1 under
  reduced motion at 0/200/400 ms.
- **F6:** `handleWelcome` is synchronous again; `Game.start` awaits
  `loadUiFont()` before `Application.init`, and the start promise has an explicit
  catch that logs, destroys the session, and shows the disconnect overlay.
- **F7:** `handleClose` calls `game.destroy()`, which removes the ticker and DOM
  listeners, destroys VFX/afterimages/input, all visual maps, trails, the arena,
  and the Pixi app once. F7 is verified by typecheck and code inspection; the
  Playwright contexts are discarded rather than observed, so the container run
  does not prove the close handler ran.
- **F8:** the prop comment now states props sort against each other and actors
  draw above the arena layer; no behavior changed.

AC-3, AC-7, AC-10 and FR-2/FR-3/FR-7/FR-11 are now covered at the claimed level.
