# Phase R1 — Review fixes F1–F8

- Track: `20261204-session-2-readiness`
- Branch: `feat/20261204-session-2-readiness`
- Phase base: `8fcbef0`
- Date: 2026-12-04

R1.T4 (performance) stays with the primary; this phase does not run Docker or the
perf probe and claims no fps number.

## Fixes

### F1 — client restart leftovers

- `SnapshotTimeline.reset(nowMs)` (`client/src/game/interpolation.ts`) drops every
  frame whose `receivedAtMs` predates `nowMs` (prefix splice; clear when none is
  kept). Without it, the 100 ms delayed render time bracketed pre-restart frames,
  so the first frames of a restarted night interpolated from old positions.
- `Game.resetRun()` (`client/src/game/game.ts`) now destroys and clears
  `enemyVisuals`, `enemyMotion`, `emberVisuals`, and `globVisuals` (projectiles and
  trails were already reset there), resets `latestPlayers`, `latestEnemies`,
  `latestEmbers`, `latestGlobs`, `lastCarriedEmbers`, and calls
  `timeline.reset(performance.now())`.
- Server ids restart at 1. A recycled enemy id with a different max HP rebuilt its
  sprite only on a kind change, so a reused id could keep the old frame size.
  `syncEnemies` now rebuilds when the kind **or** max HP differs. `EnemyVisual.maxHp`
  is private and `client/src/render/combat.ts` is outside the phase Touches, so the
  game records the value it constructed each visual with in a
  `WeakMap<EnemyVisual, number>`; destroyed visuals leave the map with GC, so no
  extra cleanup state is needed.

### F2 — restart presses are idempotent

- Client (`client/src/main.ts`): module-level `restartInFlight` and `endShown`.
  `requestRestart` returns early when not joined or already in flight, otherwise it
  sets the flag, disables both Restart and both Back-to-lobby buttons
  (`setEndActionsBusy(true)`), and sends. The flag and buttons clear in
  `handleRunRestarted`, `handleWelcome`, `showLobbyScreen`, and on a fresh ended
  transition in `applyPhase`. `handleRunRestarted` also clears `#hud-status`, so a
  stale `invalid_phase` banner cannot survive a successful restart.
- Server (`server/src/server.ts`): a second Restart inside the post-restart
  stale-report grace is a silent no-op — no `error`, no `runRestarted`.
  `restartRun` arms `REVIVE_STALE_REPORT_GRACE_MS` on every roster player at one
  instant, so a restarted room is recognisable by run age. `createServer` keeps
  `restartedRooms`, adds a code on a successful restart, and treats a restart as a
  no-op while `world.simTimeMs < REVIVE_STALE_REPORT_GRACE_MS`. After the window
  the code is removed and a live run still answers
  `invalid_phase: The run has not ended yet.` The sweep drops the code with the
  room. Guarding on "some player has an armed grace" instead would not work: a
  client's first alive state report clears its own grace within one 50 ms tick, and
  a freshly joined room is younger than the window but must still error.
  `REVIVE_STALE_REPORT_GRACE_MS` is therefore exported from
  `server/src/sim/world.ts` (deviation below) instead of duplicating 1000 in the
  server shell.

### F3 — aim extraction

`aimRadFromPointer(pointer, camera, local, shake)` in `client/src/game/game.ts`
inverts the camera transform (including this frame's shake) and returns
`Math.atan2(dy, dx)`, or `null` when the pointer sits exactly on the player, where
the previous aim is kept. `simulate` assigns only a non-null result. Tests import
the function directly from `game.ts`.

### F5 — dialog semantics and focus on `#ended`

- `client/index.html`: `#ended` is `role="dialog" aria-modal="true"
  aria-labelledby="ended-title"`; the title already had `id="ended-title"`.
- `HudElements` gains `endedRestart` (wired in `main.ts`). `Hud.setEnded` records
  `document.activeElement` when the card opens, focuses the Restart button, and on
  close restores focus only if the previous element is still connected.

### F6 — camera zoom clamp

`FollowCamera`'s constructor takes `zoom = DEFAULT_CAMERA_ZOOM`; follow mode clamps
it to `[CAMERA_MIN_ZOOM, CAMERA_MAX_ZOOM]` (1.6–2.0), fixed mode stays 1. Tests
cover both bounds, the unchanged 1.75 default, and fixed-mode identity.

### F7 — suite labels

`restart stale-report grace (FR-7, FR-10, NFR-5)` and
`leaving the room (FR-8, AC-8)` in `tests/integration/restart-leave.test.ts`.

### F8 — `TestClient.closed()`

`tests/integration/helpers.ts` exposes `closed(): Promise<void>` (resolves at once
when the socket is already `CLOSED`, otherwise on its `close` event). The
`closedWhenServerCloses` double assertion of the private socket is gone and all
three leave tests await `client.closed()`.

## Tests

1. `drops every frame older than the reset` (unit, `client-interpolation`)
2. `keeps frames from the reset onwards so pre-restart positions cannot bracket`
   (unit, `client-interpolation`)
3. `aims at the world point under the pointer at the default zoom` (unit,
   `client-camera`)
4. `inverts the fixed mode exactly at zoom 1` (unit, `client-camera`)
5. `cancels this frame's shake before aiming` (unit, `client-camera`)
6. `aims correctly from a clamped arena edge` (unit, `client-camera`)
7. `keeps the current aim when the pointer sits on the player` (unit,
   `client-camera`)
8. `clamps a requested zoom to the documented minimum` / `… maximum` /
   `keeps the default zoom and the fixed mode identity` (unit, `client-camera`)
9. `marks the defeat card as a labelled modal dialog` (unit, `client-ui-art`)
10. `treats a restart inside the post-restart grace as an idempotent no-op`
    (integration, `restart-leave`): ends the run, restarts, presses Restart again,
    asserts the run stays on night 1 and that neither `error` nor a second
    `runRestarted` arrives. The existing
    `refuses a restart before the run has ended` covers the live rejection.

## Commands

| Command | Result |
| --- | --- |
| `bun run verify` | exit 0 — no type errors in 150 files; oxlint clean; 172 files formatted; **913 tests in 67 files**; client 260.28 kB and server 168.79 kB builds |
| `bun run test:integration` | exit 0 — **101 tests in 12 files** |

Observed flake: the first `verify` of this session failed once in
`tests/integration/revive.test.ts:161` (`hp` expected 50, got 100). Cause is
pre-existing and untouched by R1: `TestClient.waitFor` splices only the matched
message, so the later `snapshotWhere(downed === false)` can match a frame queued
before the down report was processed. It passed in isolation and on the re-run
above; reported for the primary rather than papered over.

## Files changed

- `client/index.html`
- `client/src/game/game.ts`
- `client/src/game/interpolation.ts`
- `client/src/main.ts`
- `client/src/render/camera.ts`
- `client/src/ui/hud.ts`
- `server/src/server.ts`
- `server/src/sim/world.ts` (deviation)
- `tests/integration/helpers.ts`
- `tests/integration/restart-leave.test.ts`
- `tests/unit/client-camera.test.ts`
- `tests/unit/client-interpolation.test.ts` (deviation, required by the brief)
- `tests/unit/client-ui-art.test.ts`

## Deviations

- `server/src/sim/world.ts`: `REVIVE_STALE_REPORT_GRACE_MS` is now exported (same
  value). The server's idempotent-restart window must be measured against the grace
  `restartRun` arms; duplicating 1000 in `server.ts` would let the two drift.
- `tests/unit/client-interpolation.test.ts`: outside the R1 Touches but the brief
  requires the reset test at that file.
## Primary verification

| Check | Command | Result |
| --- | --- | --- |
| Tree | `git log 8fcbef0..HEAD`, `git status` | one commit `e517ec9`, 13 files; clean except `.conductor/` and this file |
| Scope | Touches comparison | 11 files in Touches; two reported deviations (`server/src/sim/world.ts` export, `tests/unit/client-interpolation.test.ts`) accepted as the smallest necessary changes |
| Static + unit | `bun run verify` | exit 0 — 150 typecheck files, 172 formatted, 913 unit tests in 67 files, both builds |
| Integration | `bun run test:integration` | exit 0 — 101 tests in 12 files |
| Container E2E | `docker build -t emberfall:test .` then `bun run test:e2e:smoke` | exit 0 — 9 passed in 2.8 min, image `sha256:b372c37d99d8…` |

Diff review at `e517ec9`: `resetRun` destroys and clears `enemyVisuals`,
`enemyMotion`, `emberVisuals`, `globVisuals`, calls `timeline.reset(performance.now())`,
and clears `latestPlayers/Enemies/Embers/Globs` plus `lastCarriedEmbers`;
`syncEnemies` rebuilds a recycled id when its kind **or** maxHp changes (WeakMap);
`aimRadFromPointer` is pure and is the only aim path in `simulate`; `FollowCamera`
clamps a supplied zoom into `[1.6, 2.0]`; `#ended` carries `role="dialog"`,
`aria-modal`, `aria-labelledby="ended-title"` and focus moves to `#ended-restart`
via `Hud`; `requestRestart` guards on `restartInFlight`, disables all four end
buttons, and `handleRunRestarted` clears the flag, re-enables them, and clears
`#hud-status`; the server keeps `restartedRooms` so a second press inside the grace
is a silent no-op while a live run still gets `invalid_phase`.

## R1.T4 — matched NFR-1 measurement (primary)

Both images run on the same machine, alternating order, four 1280x720 clients in
one room with 40 enemies, 5 s sample each, `PERF_CLIENTS=4 PERF_TEAMMATE_SIZE=0`:

| Run | Branch `e517ec9` (per client) | Base `fc9146d` (per client) |
| --- | --- | --- |
| A | 81.3 / 117.6 / 117.6 / 119.0 | 80.0 / 80.0 / 80.0 / 80.0 |
| B | 80.6 / 80.6 / 80.6 / 80.6 | 117.6 / 80.6 / 81.3 / 81.3 |
| C | 80.0 / 80.0 / 80.0 / 80.0 | 80.0 / 80.0 / 80.0 / 80.0 |

Single client, 40 enemies: base **238.1** (1%-low 223.9), branch **238.1**
(1%-low 220.6).

Interpretation: per-client frame rate in the four-window configuration lands on the
display's 80 or 120 vsync tier depending on window compositing on the integrated
GPU, and the same build produces both tiers across runs. The earlier "80 branch vs
119 base" pair was an unmatched single sample, not a regression. At matched
settings both commits occupy the same distribution, so **NFR-1 is covered as
parity**; AC-13 stays partial because four full-size clients cannot reach the
240 fps single-client baseline on this iGPU.
