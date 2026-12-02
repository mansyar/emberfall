# Phase 3 — Client Lobby, Playfield, and Sync — Verification

- **Track:** `20261202-m0-foundation`
- **Branch:** `feat/20261202-m0-foundation` (phase base `75f8821`)
- **Code head:** `ab2f30e` (`test(client): cover movement and interpolation math`)
- **Date:** 2026-12-02
- **Bun:** 1.4.5
- **PixiJS:** 8.23.0 (exact, as the brief requires)

## Commits

| Task | Commit | Message |
|---|---|---|
| P3.T1 | `1a49642` | `feat(client): add lobby shell, styles, and PixiJS dependency` |
| P3.T2 | `a6bfac2` | `feat(client): add WebSocket connection, HUD roster, and error states` |
| P3.T3 | `aa064a1` | `feat(client): add playfield, local movement, aim, and integer scaling` |
| P3.T4 | `01b7935` | `feat(client): interpolate remote avatars at 100 ms with a 250 ms cap` |
| P3.T5 | `ab2f30e` | `test(client): cover movement and interpolation math` |

P3.T4 landed before P3.T3 because `game.ts` imports the interpolation module; each
commit typechecks and builds on its own.

## Commands

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `bun install` (after adding `pixi.js@8.23.0` to `client/package.json`) | 0 | Resolved and installed 12 packages; lockfile saved |
| 2 | `bun run verify` | 0 | Typecheck, lint, format, 93 tests, client + server build |

Exact `bun run verify` tail at code head `ab2f30e`:

```
✓ No type errors in 27 files across 1 project [371.97ms]
$ oxlint
$ bun fmt --no-script --check
All 40 files are formatted.
$ vitest run
 Test Files  5 passed (5)
      Tests  93 passed (93)
$ bun run build:client && bun run build:server
client/dist/assets/index-gLZM4Zie.js  305.31 kB │ gzip: 95.28 kB
```
`bun run build:client` transformed 765 modules (Pixi included) and emitted the
hashed CSS bundle; `bun run build:server` bundled 6 modules into an 11.1 KB entry
point.

## Requirement trace

| Requirement | Proof |
|---|---|
| FR-4 — create or join a room by code and show the roster | `client/src/ui/lobby.ts` trims and validates a 1–16 character name, uppercases the optional code, requires exactly 4 characters to join, sends `roomCode: ''` to create, disables both buttons while connecting, and renders server `error.message` in a `role="alert"` element. `client/src/net/connection.ts` opens same-origin `/ws`, encodes via the shared codec, and routes `welcome`, `snapshot`, `error`, `pong`, and close. `client/src/ui/hud.ts` rebuilds the roster only when the id/name signature changes, with a stable color dot and `n/4` count. |
| FR-6 — local movement at 150 px/s and remotes at `now − 100 ms` with a 250 ms cap | `client/src/game/movement.ts` normalizes diagonals, clamps each step to 50 ms, and keeps the avatar 12 px inside 1280×720. `client/src/game/input.ts` reads WASD/arrows and ignores keys while a form control has focus. `client/src/game/interpolation.ts` buffers frames by tick with caller-supplied arrival times, samples at `now − 100 ms`, extrapolates at most 250 ms, omits players missing from a bracketing frame, and interpolates aim along the shortest arc. `client/src/game/game.ts` draws the local avatar from local simulation and skips the local id when sampling remotes. |
| Supporting — fixed playfield, scaling, HUD | `client/src/render/playfield.ts` draws the `#0B0A14` background, 80 px `#151327` grid, `#2A2740` border, 12 px avatars with outline, 18 px aim line, and 12 px name tags. `game.ts` sets `--playfield-scale` to an integer ≥ 1 on resize; `hud.css` sizes the letterboxed playfield from that token. |

Test evidence (23 new cases, no DOM and no timers):

- `tests/unit/client-movement.test.ts` — 10 cases: 150 px/s step, normalized
  diagonal, 50 ms clamp, idle, opposite-key cancel, vertical, three edge clamps,
  negative delta.
- `tests/unit/client-interpolation.test.ts` — 13 cases: empty timeline, single
  frame, exact 100 ms delay, oldest-frame clamp, exact frame boundary, 250 ms
  extrapolation cap, player missing from each side, aim interpolation, angle wrap,
  local-id skip, out-of-order ticks, duplicate tick replacement.

## Files changed

| File | Change |
|---|---|
| `client/package.json`, `bun.lock` | Added `pixi.js@8.23.0` and its lock entries |
| `client/index.html` | Lobby form, playfield/HUD markup, disconnect overlay, stylesheet links |
| `client/src/styles/tokens.css` | Palette, spacing, type, playfield-scale tokens |
| `client/src/styles/base.css` | Reset, focus-visible, buttons, reduced motion |
| `client/src/styles/lobby.css` | Lobby panel, fields, actions, error line |
| `client/src/styles/hud.css` | Integer-scaled playfield, roster/room/ping/hint/status, disconnect panel |
| `client/src/main.ts` | Lobby → connection → welcome → game wiring, 20 Hz state, 2 s ping, close/error states |
| `client/src/net/connection.ts` | `/ws` socket, binary codec, message routing, stale-socket guard |
| `client/src/ui/lobby.ts` | Name/code validation and create/join submission |
| `client/src/ui/hud.ts` | Signature-gated roster DOM, room code, ping, status |
| `client/src/game/constants.ts` | Playfield, movement, interpolation, cadence, palette constants |
| `client/src/game/movement.ts` | Pure movement math |
| `client/src/game/input.ts` | WASD/arrow keyboard state with focus guard |
| `client/src/game/interpolation.ts` | Pure snapshot timeline and sampler |
| `client/src/game/player-color.ts` | Stable FNV-1a color per player id |
| `client/src/game/game.ts` | Pixi application, local simulation, remote visuals, integer scaling |
| `client/src/render/playfield.ts` | Background/grid/border drawing and avatar visuals |
| `tests/unit/client-movement.test.ts` | 10 movement cases |
| `tests/unit/client-interpolation.test.ts` | 13 interpolation cases |

## Deviations

| File / area | Reason |
|---|---|
| `client/package.json`, `bun.lock` | Approved by the brief: `pixi.js` pinned to exactly 8.23.0 and installed with `bun install` (12 packages total). No other dependency changed. |
| `client/src/game/player-color.ts`, `client/src/ui/hud.ts` | Small additions to the suggested layout: color hashing is shared by the renderer and the roster DOM, and HUD DOM belongs outside the Pixi loop. Both stay inside `client/src/**`. |
| `client/src/game/constants.ts` | Duplicates the 4-character room code and 16-character name limits because `client/` may not import `server/`; the server still validates and owns the error text. |
| `client/vite.config.ts` | Listed in `Touches` but unchanged: Phase 1 already proxies `/ws` to `localhost:3000`. |

No changes to `shared/`, `server/`, `content/`, the protocol, or server behaviour.

## Not covered

- **Full two-browser E2E (AC-2)** is Phase 5. The primary drove two real tabs
  through the lobby and playfield (see below); the automated Playwright suite
  remains Phase 5.
- **Reconnect, mobile, audio, sprites, combat, dash, PWA** remain out of scope.
- **Coverage gate** applies to new `shared/` and `server/` code; this phase adds
  none, and `bun run verify` does not enable coverage.

## Primary verification

The primary re-ran the phase checks and drove two real browser tabs at
`http://localhost:5173` on Bun 1.4.5.

| Check | Result |
|---|---|
| `bun run verify` | exit 0: typecheck 27 files, oxlint clean, 40 files formatted, 93 tests in 5 files, Vite client 765 modules, server 11.1 kB |
| Create/join | Tab A created room `MFMR`; tab B joined the same code; both showed `Aria`, `Bram`, count `2/4` |
| Latency | Ping 1-16 ms in both tabs |
| Console | No errors in either tab |
| Movement | Holding `d` for 1.4 s moved Aria about 265 px locally, and Bram's interpolated view showed the same position (before/after screenshots) |

WebGL does not preserve the drawing buffer, so `canvas.toDataURL()` returns a
stale frame; screenshots were used instead.

Fixes applied after the subagent report (`329ff9e`):

- `--color-text` and `COLOR_TEXT` now use the locked palette's fire core
  `#FFE9B0`; the player outline keeps the GDD's 1 px near-white `#f4f0ff` via
  `COLOR_PLAYER_OUTLINE`.
- The `PLAYER_COLORS` comment no longer claims seat order; colors hash from id.
- The Pixi canvas gets a `.playfield-canvas` class, so CSS uses a class selector.

Code head at this check: `329ff9e`.
