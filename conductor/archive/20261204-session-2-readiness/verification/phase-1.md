# Phase 1 evidence — Camera, Body, and Bullets

Track: `20261204-session-2-readiness`
Branch: `feat/20261204-session-2-readiness`
Base: `e25e60f453c00aaa009925e931ae5295060d00ef`
Scope: FR-1, FR-2, FR-3, FR-4, FR-10, FR-11, FR-12 (camera portion), NFR-1,
NFR-3, AC-1..AC-4.

## Goal

Follow the local player with a smoothed, arena-clamped camera at a readable
zoom, render the body ~1.7x larger, and make the pistol shot traceable, without
moving aim, cadence, reload, movement, dash, contact damage, or content values.

## Settled numbers

| Decision | Value |
| --- | --- |
| Default follow zoom | **1.75** (inside the spec's 1.6-2.0) |
| Dead zone | **48 px** world space, box around the view centre |
| Smoothing | **90 ms** exponential, dt clamped at 64 ms |
| Long-frame clamp | 64 ms |
| Fixed fallback | zoom 1, offset (0,0), position = shake |
| Body radius | visual **10 px**, collision/movement **6 px** |

Transform (offset = world coordinate of the visible rect's top-left):

```
screen = (world - offset) * zoom + shake
world  = (screen - shake) / zoom + offset
```

## What changed per file

- `client/src/render/camera.ts` (new): exported constants
  (`DEFAULT_CAMERA_ZOOM`, `CAMERA_DEAD_ZONE_PX`, `CAMERA_SMOOTHING_MS`,
  `CAMERA_MIN_ZOOM`, `CAMERA_MAX_ZOOM`), pure `cameraTarget`,
  `clampCameraOffset`, `stepCameraOffset`, `readCameraMode`, and `FollowCamera`
  (`update`, `snap`, `offset`, `zoom`, `screenToWorld`, `applyTo`). No Pixi
  runtime import; the container parameter is structural, so it runs on Node.
- `client/src/game/game.ts`: owns a `FollowCamera` from `GameOptions.cameraMode`
  (default `'follow'`), snaps once at start, updates per frame with the local
  position, `CAMPSITE`, `deltaMS`, and `reducedMotion`, then applies the
  transform plus shake to `this.world` only. Pointer aim now inverts the camera
  (including shake) before computing `dx/dy`. `render` takes `deltaMS`.
  `getDebugState()` returns `camera: { mode, zoom, x, y }`.
- `client/src/main.ts`: passes `readCameraMode(window.location.search)` into the
  `Game` options; `updatePointer` and HUD design-space math are unchanged.
- `client/src/game/constants.ts`: adds `PLAYER_VISUAL_RADIUS_PX = 10`; keeps
  `PLAYER_RADIUS_PX = 6` for collision/movement. Playfield comment updated.
- `client/src/render/playfield.ts`: body shape, outline, ground ring, shadow,
  aim-line start, label offset, bleedout ring (`visual + 6`), revive bar
  (`-visual - 26`), and sprite width (`2 * visual`) use the visual radius. Wisp
  tint/alpha, burst ring, and `REVIVE.wispLightRadiusPx` are untouched.
- `client/src/render/combat.ts`: projectile core 3 → 5 px, local trail 14×1 →
  24×2, art spark 8 → 12 px, `ShotTrailVisual` stroke 1 → 2. Length, alpha, and
  fade are unchanged.
- `client/src/debug.ts`: `EmberfallDebugState.camera` (`mode`, `zoom`, `x`, `y`).
- Tests: `tests/unit/client-camera.test.ts` (new), body/pistol pins in
  `tests/unit/client-ui-art.test.ts`, collision-radius pin in
  `tests/unit/client-movement.test.ts`.

`client/src/render/world.ts`, `content/**`, `shared/**`, `server/**`,
`client/src/net/**`, `client/src/ui/**`, and `client/src/styles/**` are untouched.

## Pointer -> world proof

`FollowCamera.screenToWorld(point, shake)` is `(point - shake) / zoom + offset`.
The camera test builds a screen point from a known world point with
`offset != 0`, `zoom = 1.75`, and a non-zero shake, then asserts the inverse
returns the world point. Game aim calls it before `atan2`, so the crosshair and
the shot agree at the follow zoom.

## Verification

All commands run on the phase branch at the stated commit.

| Command | Exit | Result |
| --- | --- | --- |
| `bun run verify` | 0 | typecheck 148 files; oxlint clean; `fmt --check` 170 files; Vitest **66 files / 884 tests passed**; client and server builds succeeded |
| `bun run test tests/unit/client-camera.test.ts tests/unit/client-ui-art.test.ts tests/unit/client-movement.test.ts` | 0 | **3 files / 44 tests passed** |

The pre-existing Vite `INEFFECTIVE_DYNAMIC_IMPORT` warning for Pixi is unchanged
and non-fatal. No integration suite, Docker E2E, image rebuild, or browser run
was needed for this phase.

## Acceptance criteria

- **AC-1** — Body draws at 10 px radius (`PLAYER_VISUAL_RADIUS_PX`), 1.67x the
  shipped 6 px, and clamping keeps the local avatar inside the visible rect.
  Pinned by unit tests.
- **AC-2** — `?camera=fixed` yields zoom 1, offset (0,0), and `position = shake`
  (today's transform). `readCameraMode` only affects presentation; the pistol,
  movement, and collision values are pinned unchanged.
- **AC-3** — The shot is visibly wider and longer (core 5 px, trail 24×2, spark
  12 px, remote trail 2 px). Pistol damage/cadence/speed/reload/magazine are
  asserted unchanged.
- **AC-4** — Reduced motion snaps to the clamped desired offset instead of
  smoothing; unit-tested with a far target so the clamp is exercised.

## FR-10 non-change statement

No gameplay number changed. `content/src/weapons.ts` is untouched (`damage 8`,
`fireRatePerSecond 3`, `projectileSpeed 600`, `projectileRadius 3`,
`magazineSize 12`, `reloadMs 1200`, verified by test). Movement speed, dash,
contact damage, audio, and authority are untouched. `PLAYER_RADIUS_PX` remains
6 and `moveWithCollision` still receives it; only presentation uses the visual
radius.

## FR-12 partial

This phase exposes camera mode, zoom, and the resolved offset through
`getDebugState()`. Restart/leave actions are Phase 3 scope and are not present
here.

## Deviations

None. `readCameraMode` lives in `client/src/render/camera.ts` (both listed in
`Touches`) instead of inline in `main.ts` so it is unit-testable; `main.ts` still
does the plumbing.

## Primary verification

Checked independently by the primary at HEAD `6a99e52`, range `e25e60f..HEAD`.

| Check | Result |
| --- | --- |
| Working tree | clean except untracked `.conductor/` and this evidence directory |
| Files vs Touches | 10 committed files, all inside Phase 1 Touches; `world.ts` listed but not needed, no file outside the list |
| Range contents | exactly the two reported commits `8c4f31a`, `6a99e52`; 9 source/test files plus this evidence file |
| `bun run verify` | exit 0 - typecheck 148 files, lint, 168+ formatted, 66 files / 884 tests, client and server builds |
| `bun run test` | 66 files / 884 tests passed in 9.6 s |
| AC-1 | `PLAYER_VISUAL_RADIUS_PX = 10` vs collision 6 (1.67x body) times zoom 1.75 = ~2.9x on screen; `client-ui-art` and `client-movement` pin both radii |
| AC-2 | `FollowCamera` fixed mode is zoom 1 / offset 0 / `position = shake`; `readCameraMode` unit-tested; pistol values pinned unchanged |
| AC-3 | core 3 -> 5 px, trail 14x1 -> 24x2, spark 8 -> 12 px, shot trail 1 -> 2 px stroke; damage 8, cadence 3, reload 1200 asserted |
| AC-4 | reduced motion takes the snapped clamped offset; test drives a far target so the clamp runs |
| FR-10 | no diff in `content/**`, `shared/**`, `server/**`, movement, dash, or contact; `PLAYER_RADIUS_PX` stays 6 |
| Transform | `camera.ts` composes `screen = (world - offset) * zoom + shake`; `game.ts` applies it to `this.world` after `shake.sample`, so shake is composed rather than overwritten |
| Pointer inversion | `game.ts` converts the design-space pointer with `screenToWorld(pointer, shake)` before `atan2`; no other world-space use of `this.pointer` exists |

No deviations were reported and none were found. The only observation is a
one-frame ordering detail: `simulate` computes aim with the previous frame's
camera offset and `render` then advances the camera. The angle error is bounded
by one smoothed step (~16% of the frame's offset delta) and is not visible at
1.75x; it is accepted, not reworked.