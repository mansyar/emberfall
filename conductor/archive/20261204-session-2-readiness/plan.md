# Implementation Plan: Session-2 Readiness - Legibility and End-of-Run Actions

## Phase 1: Camera, Body, and Bullets

- **Goal:** The local player is followed by a smoothed, arena-clamped camera at a
  readable zoom, the body is ~1.7x larger, and the pistol shot is traceable -
  with aim, cadence, reload, movement, and dash untouched.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-3, FR-4, FR-10, FR-11, FR-12, NFR-1, NFR-3, AC-1,
  AC-2, AC-3, AC-4
- **Touches:** `client/src/game/constants.ts`, `client/src/game/game.ts`,
  `client/src/render/camera.ts` (new), `client/src/render/playfield.ts`,
  `client/src/render/combat.ts`, `client/src/render/world.ts`, `client/src/main.ts`,
  `client/src/debug.ts`, `tests/unit/client-camera.test.ts` (new),
  `tests/unit/client-ui-art.test.ts`, `tests/unit/client-movement.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P1.T1: Build the pure camera module** - covers: FR-1, NFR-3
  - [x] **P1.T1.1:** Add `client/src/render/camera.ts` with a `FollowCamera`
        that takes the local player position, viewport, zoom, dead zone, and a
        smoothing factor, and returns the clamped world offset.
  - [x] **P1.T1.2:** Clamp so the visible rect never leaves the arena on either
        axis; when the arena is smaller than the view, centre instead.
  - [x] **P1.T1.3:** Unit-test dead zone, smoothing step, edge clamping, and the
        smaller-than-view case.
- [x] **P1.T2: Wire the camera into the renderer** - covers: FR-1, FR-11
  - [x] **P1.T2.1:** Apply the camera to the world/player layers only; leave the
        HUD, markers, and overlays screen-space.
  - [x] **P1.T2.2:** Read `reducedMotion` and snap instead of smoothing, keeping
        zoom and dead zone.
  - [x] **P1.T2.3:** Keep aim conversion correct: pointer -> world must invert
        the camera transform so shots land where the crosshair points.
- [x] **P1.T3: Add the fixed-camera fallback** - covers: FR-2
  - [x] **P1.T3.1:** Parse `?camera=fixed` in `main.ts` and pass a mode to the
        renderer; fixed mode is the current transform unchanged.
  - [x] **P1.T3.2:** Unit-test that the flag does not alter any gameplay value
        (speed, damage, cooldowns) and that both modes share the same arena
        bounds.
- [x] **P1.T4: Scale the player body** - covers: FR-3, AC-1
  - [x] **P1.T4.1:** Raise the visual radius to ~10 px and scale the sprite or
        shape to match while leaving the collision/movement radius at 6.
  - [x] **P1.T4.2:** Check the wisp, spectate, and downed poses still read at the
        new size.
- [x] **P1.T5: Widen the shot** - covers: FR-4, AC-3
  - [x] **P1.T5.1:** Widen the projectile core from 3 px and lengthen the trail,
        keeping the content-owned damage, speed, and cadence.
  - [x] **P1.T5.2:** Assert the weapon content values are unchanged.
- [x] **P1.T6: Expose camera state to the debug bridge** - covers: FR-12
  - [x] **P1.T6.1:** Add camera mode, zoom, and the resolved offset to
        `getDebugState()`.

**Result:** verified. Follow camera at zoom 1.75 with a 48 px dead zone, 90 ms
smoothing (dt clamped at 64 ms), arena clamping, and `?camera=fixed`; body
visual radius 10 with collision still 6; shot core 5 px with a 24x2 trail;
camera state in `getDebugState()`. `bun run verify` exit 0 with 66 files / 884
tests and both builds.
**Checkpoint:** 879e425
**Evidence:** conductor/tracks/20261204-session-2-readiness/verification/phase-1.md

## Phase 2: VFX Scale

- **Goal:** Effects read as part of the same world as the larger body - no
  particle group, revive ring, or wisp glow dwarfs a character.
- **Depends on:** Phase 1
- **Covers:** FR-5, AC-5
- **Touches:** `client/src/render/vfx.ts`, `client/src/render/playfield.ts`,
  `tests/unit/client-ui-art.test.ts`, `tests/unit/art-vfx.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P2.T1: Introduce one effect scale factor** - covers: FR-5
  - [x] **P2.T1.1:** Derive the factor from the body radius so future size
        changes carry the effects with them.
  - [x] **P2.T1.2:** Apply it to the muzzle, impact, hit, and death groups and
        cap the largest spawn at the proportional budget.
- [x] **P2.T2: Bring the revive visuals into proportion** - covers: FR-5
  - [x] **P2.T2.1:** Scale the revive burst ring and the wisp glow with the same
        factor.
  - [x] **P2.T2.2:** Keep the bleedout arc and revive bar legible at the new
        size.
- [x] **P2.T3: Pin the budget in tests** - covers: AC-5
  - [x] **P2.T3.1:** Unit-test the factor and the per-group clamp.

**Result:** verified. `fx.*` textures are 512x512 and were sized by texture
fraction, so a 0.5 muzzle drew 256 px; all groups now size from the 20 px body
via `bodyScale()`. Largest group is death smoke at 22 px, spawn ring ends at
32 px, ceiling 40 px. Revive burst 8-26 px -> 10-20 px radius; wisp glow stays
20 px, now derived and pinned to `REVIVE.wispLightRadiusPx`. `bun run verify`
exit 0 with 66 files / 887 tests and both builds.
**Checkpoint:** 0abb129
**Evidence:** conductor/tracks/20261204-session-2-readiness/verification/phase-2.md

## Phase 3: End-of-Run Actions

- **Goal:** A finished run can be restarted in place or left for the lobby,
  without a reload, from any player state.
- **Depends on:** Phase 1 (the overlay and canvas geometry must be stable)
- **Covers:** FR-6, FR-7, FR-8, FR-9, FR-12, NFR-2, NFR-5, AC-6, AC-7, AC-8,
  AC-9, AC-10
- **Touches:** `shared/src/protocol.ts`, `shared/src/codec.ts`,
  `server/src/server.ts`, `server/src/sim/world.ts`, `client/src/net/connection.ts`,
  `client/src/main.ts`, `client/src/ui/hud.ts`, `client/src/debug.ts`,
  `client/index.html`,
  `client/src/styles/hud.css`, `tests/unit/protocol.test.ts`,
  `tests/integration/restart-leave.test.ts` (new),
  `tests/unit/client-ui-art.test.ts`, `tests/e2e/revive.spec.ts`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **P3.T1: Bump the protocol to v5** - covers: FR-6, FR-8, NFR-2
  - [x] **P3.T1.1:** Add `restart` and `leave` client messages and the server
        reset/roster events, with codec round-trip tests.
  - [x] **P3.T1.2:** Reject a v4 client at join with the version-mismatch error
        and cover it.
- [x] **P3.T2: Reset the run in place server-side** - covers: FR-6, NFR-5
  - [x] **P3.T2.1:** Reuse the existing run reset so restart clears night, fire,
        enemies, projectiles, cards, downed, bleedout, and spectate for every
        roster player, keeping the room code and seed policy.
  - [x] **P3.T2.2:** Reject restart outside the ended state with a typed error
        and no partial mutation.
- [x] **P3.T3: Remove a leaver cleanly** - covers: FR-8
  - [x] **P3.T3.1:** Drop the player from the room, close the socket, and
        broadcast the new roster.
  - [x] **P3.T3.2:** Cover the last-player case and the pre-start case in
        integration tests.
- [x] **P3.T4: Add the defeat-overlay actions** - covers: FR-9
  - [x] **P3.T4.1:** Add Restart and Back to lobby to `#ended`, keeping the
        nights/kills/revives line.
  - [x] **P3.T4.2:** Wire them to the new messages; leave clears the room code
        and returns to the lobby screen.
- [x] **P3.T5: Reset the client on restart** - covers: FR-6, AC-7
  - [x] **P3.T5.1:** On the reset event, return the client to night 1 with full
        HP, cleared revive state, and the same roster.
  - [x] **P3.T5.2:** Integration-test restart from a downed and from a spectating
        player.

**Result:** verified. Protocol v5 adds `restart` (22), `leave` (23), and
`runRestarted` (24); v4 peers still fail the existing header check. Restart
reuses `restartRun`, rejects a live run with `invalid_phase`, and arms the
1,000 ms stale-report grace for every roster player so an in-flight down cannot
re-down anyone (tested, including a real down after the grace). Leave reuses the
disconnect path and closes the socket. Both overlays carry Restart and Back to
lobby; the client resets through `Game.resetRun()` on `runRestarted` because
snapshots alone cannot heal a downed client. `bun run verify` exit 0 (900 unit)
and `bun run test:integration` exit 0 (100 tests).
**Checkpoint:** ded7144
**Evidence:** conductor/tracks/20261204-session-2-readiness/verification/phase-3.md

## Phase 4: Docs, E2E, and Performance

- **Goal:** The new view and the end-of-run actions are proven in the container
  E2E, documented, and measured against the frame-rate baseline.
- **Depends on:** Phases 1-3
- **Covers:** FR-12, NFR-1, NFR-4, AC-11, AC-12, AC-13
- **Touches:** `tests/e2e/restart.spec.ts` (new), `tests/e2e/smoke.spec.ts`,
  `client/src/styles/hud.css`, `README.md`, `docs/GDD.md`,
  `conductor/tracks/20261204-session-2-readiness/verification/**`
- **Verification:** `bun run verify && bun run test:integration && bun run test:e2e:smoke`
- **Status:** verified

- [x] **P4.T1: Prove the restart loop end to end** - covers: AC-6, AC-11
  - [x] **P4.T1.1:** Two clients: wipe, restart from the overlay, assert night 1,
        full HP, same room code, and a readable canvas.
  - [x] **P4.T1.2:** Leave from the lobby action and assert the lobby screen and
        the remaining roster.
  - [x] **P4.T1.3:** Make the defeat-card actions reachable: the overlay sits in
        the `pointer-events: none` HUD, so the canvas currently eats the clicks.
- [x] **P4.T2: Update the docs** - covers: AC-12
  - [x] **P4.T2.1:** README controls and limits: `?camera=fixed`, restart,
        back to lobby, and the dev surface.
  - [x] **P4.T2.2:** GDD D04 and §5.4: replace the fixed-view description with
        the follow camera, dead zone, zoom range, and clamp rule.
- [x] **P4.T3: Measure the frame-rate budget** - covers: AC-13, NFR-1
  - [x] **P4.T3.1:** Run four players and forty enemies headed at the same
        settings as the 240 fps baseline and record the result. Measured
        238 fps for one client, 120 fps tier with four renderers on the iGPU;
        base commit matches, AC-13 absolute target recorded as partial.
- [x] **P4.T4: Write the phase evidence** - covers: AC-11 to AC-13
  - [x] **P4.T4.1:** Record commands, numbers, image, and deviations in
        `verification/phase-4.md`.

**Result:** verified — container E2E green at 9/9 after the defeat-card hit-test
fix; static, unit (901), and integration (100) green. AC-13 is partial: a single
client holds the 238 fps refresh cap and the base commit matches the branch at
matched four-renderer settings, but four full-size clients on the laptop iGPU sit
on the 120 fps vsync tier, so the literal "every client ≥ 240 with four players"
cannot be reproduced on this hardware.
**Checkpoint:** b930ed4
**Evidence:** conductor/tracks/20261204-session-2-readiness/verification/phase-4.md
**Evidence:**

## Phase R1: Review Fixes

- **Goal:** Resolve review findings F1-F8: a clean client restart presentation, an
  idempotent restart press, a game-level aim test, an honest NFR-1 measurement, and
  the dialog/zoom/test-hygiene cleanup.
- **Depends on:** Phases 1-4
- **Covers:** FR-2, FR-10, NFR-1, NFR-5, AC-2
- **Touches:** `client/src/game/game.ts`, `client/src/game/interpolation.ts`,
  `client/src/main.ts`, `client/src/ui/hud.ts`, `client/src/render/camera.ts`,
  `client/src/render/playfield.ts`, `client/index.html`,
  `server/src/server.ts`, `tests/unit/client-camera.test.ts`,
  `tests/unit/client-ui-art.test.ts`, `tests/integration/restart-leave.test.ts`,
  `tests/integration/helpers.ts`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **R1.T1: Clear the leftover visuals on restart** - covers: NFR-5, FR-6
  - [x] **R1.T1.1:** `resetRun` destroys and clears `enemyVisuals`,
        `enemyMotion`, `emberVisuals`, and `globVisuals`, and resets
        `latestPlayers`, `latestEnemies`, `latestEmbers`, and `lastCarriedEmbers`.
  - [x] **R1.T1.2:** `SnapshotTimeline` gains `reset(nowMs)` so interpolation
        cannot sample pre-restart frames.
  - [x] **R1.T1.3:** Rebuild a visual when its kind or maxHp changes for a
        recycled id, and add a test for the clear-and-rebuild path.
- [x] **R1.T2: Make restart presses idempotent** - covers: FR-6, NFR-5
  - [x] **R1.T2.1:** Client: `requestRestart` ignores a press while one is in
        flight and disables the overlay buttons until `runRestarted` or a new
        ended state.
  - [x] **R1.T2.2:** Server: a `restart` inside the post-restart grace window is
        an idempotent no-op; a genuinely live run still returns `invalid_phase`.
  - [x] **R1.T2.3:** Clear `#hud-status` on `runRestarted` so no error can
        survive a successful restart.
- [x] **R1.T3: Test the aim inversion at game level** - covers: FR-2, FR-10, AC-2
  - [x] **R1.T3.1:** Extract `aimRadFromPointer(pointer, camera, local, shake)`
        as a pure helper and use it in `Game.simulate`.
  - [x] **R1.T3.2:** Test zoom 1.75, zoom 1, shake, and a clamped arena edge.
- [x] **R1.T4: Re-measure NFR-1 at matched settings** - covers: NFR-1, AC-13
  - [x] **R1.T4.1:** Run base `fc9146d` and the branch at identical four-client
        1280x720 tiling, alternating runs, and record both distributions.
  - [x] **R1.T4.2:** Record NFR-1 as covered only if the gap closes; otherwise
        keep it partial and name the four-window cost as open debt.
- [x] **R1.T5: Dialog semantics for the defeat card** - covers: AC-9
  - [x] **R1.T5.1:** `#ended` gets `role="dialog"`, `aria-modal="true"`, and
        `aria-labelledby`; focus moves to `#ended-restart` on show.
- [x] **R1.T6: Enforce the documented zoom range** - covers: FR-1
  - [x] **R1.T6.1:** Clamp the follow zoom against `CAMERA_MIN_ZOOM` /
        `CAMERA_MAX_ZOOM` with a test at both bounds.
- [x] **R1.T7: Fix the test-hygiene findings** - covers: traceability
  - [x] **R1.T7.1:** Relabel the restart-leave suites to their real requirement
        ids and replace the private-socket assertion with a public
        `TestClient.closed()` helper.

**Result:** verified. All eight findings fixed: restart clears the stale visuals and
the interpolation buffer, recycled enemy ids rebuild on a kind/maxHp change, restart
presses are debounced on the client and idempotent on the server for the grace
window, `aimRadFromPointer` is a pure tested helper, the defeat card is a labelled
dialog with focus management, the follow zoom is clamped to 1.6-2.0, the
restart-leave suites cite the right requirements, and `TestClient.closed()` replaces
the private-socket assertion. Matched alternating measurements show the four-window
tier split is compositing-dependent on both commits, so NFR-1 is parity; AC-13 stays
partial.
**Checkpoint:** e517ec9
**Evidence:** conductor/tracks/20261204-session-2-readiness/verification/phase-R1.md
## Phase R2: Review Fixes (Round 2)

- **Goal:** Resolve the two Low findings from the round-2 review: keep the fresh post-restart snapshot when the timeline resets, and give the restart debounce an error exit so a refused restart cannot strand the defeat card.
- **Depends on:** Phase R1
- **Covers:** NFR-5, FR-9
- **Touches:** `client/src/game/interpolation.ts`, `client/src/game/game.ts`, `client/src/main.ts`, `tests/unit/client-interpolation.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

### Tasks

- [x] **R2.T1: Keep the fresh frame across a timeline reset** - covers: NFR-5
  - [x] R2.T1.1: In `SnapshotTimeline.reset`, when no buffered frame is newer than the boundary, retain the newest existing frame instead of dropping the whole buffer.
  - [x] R2.T1.2: Add a test in the real call order (push a frame, then `reset(performance.now())`) asserting `frameCount === 1` and that `sample()` returns the pushed positions.
  - [x] R2.T1.3: Keep the existing "drops every pre-restart frame" case green; a frame older than a newer kept frame must still go.
- [x] **R2.T2: Re-arm the end-of-run actions after a refused restart** - covers: FR-9
  - [x] R2.T2.1: Clear `restartInFlight` and call `setEndActionsBusy(false)` in `handleError` when joined, so a refused restart re-enables Restart and Back to lobby.
  - [x] R2.T2.2: Cover the transition with a test if it extracts cleanly; otherwise record in the evidence why `main.ts` is not unit-testable (browser globals) and what was read instead.

**Result:** verified. F9: `SnapshotTimeline.reset` keeps the newest buffered frame when no
frame is newer than the boundary, so the post-restart snapshot that arrived moments
before `runRestarted` survives the reset and remote avatars no longer freeze for up to
50 ms; a test in the real order (push, then reset) asserts `frameCount === 1`, and the
older-than-kept-frame drop still holds. F10: `handleError`'s joined branch clears
`restartInFlight` and re-arms the end actions, so a refused restart cannot strand the
defeat card with dead buttons; `main.ts` is not unit-testable (browser globals at module
load), so the five transitions were verified by reading and recorded in the evidence.
Container E2E re-ran 9/9 on an image rebuilt from this phase's client code.
**Checkpoint:** 118f800
**Evidence:** conductor/tracks/20261204-session-2-readiness/verification/phase-R2.md
