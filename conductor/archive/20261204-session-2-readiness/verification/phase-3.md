# Phase 3 verification — End-of-Run Actions (protocol v5)

- Track: `20261204-session-2-readiness`
- Branch: `feat/20261204-session-2-readiness`
- Phase base: `9b8beee8881d0216d991fcdcf364e5c5f5d22400`
- Date: 2026-12-04

## Design

### Protocol v5

`PROTOCOL_VERSION` is 5. Three zero-payload messages are appended without
renumbering: tag 22 `restart` and tag 23 `leave` (client → server), tag 24
`runRestarted` (server → room). `RestartMessage`, `LeaveMessage`, and
`RunRestartedMessage` join the `ClientMessage` / `ServerMessage` unions, and the
shared codec writes and reads them with a zero-length payload. A v4 frame still
fails in the existing header check and yields `version_mismatch` with
`receivedVersion: 4`; no second version check was added at join.

### Restart

`handleRestart` requires an attached room and world. Before the run has ended it
sends `invalid_phase` ("The run has not ended yet.") and mutates nothing.
Otherwise it calls the existing `restartRun(world, room.players.values())` once,
broadcasts one snapshot, then broadcasts `runRestarted` to every socket in the
room. There is no host or vote, so a downed or spectating player restarts it.

### Stale-report hazard

Clients report state every 50 ms. A `downed: true, hp: 0` report already in
flight when the restart lands would re-down a fresh roster player and re-arm
bleedout. `restartRun` therefore arms every roster player's
`reviveGraceUntilMs` to `world.simTimeMs + REVIVE_STALE_REPORT_GRACE_MS` after
`startCombat`, reusing the constant and the `applyReport` absorption rule. A
stale down inside the grace is absorbed; a real down after the grace arms
normally. No new acknowledgement message was introduced.

### Leave

`handleLeave` reuses `handleDisconnect` (drop from `socketsByRoom`,
`registry.leaveRoom`, `removePlayer`, `evaluateEnd`, `broadcastSnapshot`) and
then closes the socket. The last player leaves an empty room that the broadcast
path skips, and a socket that leaves before joining has both fields null, so the
reused path returns early and the close still happens. `handleDisconnect`
semantics are unchanged.

### Client

`GameConnection` gains `sendRestart()`, `sendLeave()`, and a required
`onRunRestarted` handler dispatched from the `runRestarted` case; the
client-only tags are ignored in the server-message switch. `main` handles
`runRestarted` directly rather than per snapshot: `Game.resetRun()` restores the
base loadout and stats, full HP, zero bleedout, idle revive/dash, a full
magazine, clears projectiles and their visuals, trails, revive bursts, the help
ping, local kills, aim/position, and the ended flag; the HUD is reset in the
same handler.

The defeat overlay now shows `formatSummary` (`Nights N · Kills K · Revives R`)
and both end overlays expose Restart and Back to lobby. Restart sends `restart`
in place; Back to lobby sets a `leaving` flag, sends `leave`, and the
server-initiated close renders a clean lobby (canvas hidden, overlays hidden,
room code input cleared) instead of the "lost room" overlay. No page reload is
used for either action. `window.__emberfallDebug.restartRun()` and
`leaveRoom()` expose the same paths, guarded by the joined state.

## Files changed

- `shared/src/protocol.ts`, `shared/src/codec.ts`
- `server/src/server.ts`, `server/src/sim/world.ts`
- `client/src/net/connection.ts`, `client/src/main.ts`,
  `client/src/game/game.ts`, `client/src/ui/hud.ts`, `client/src/debug.ts`,
  `client/index.html`, `client/src/styles/hud.css`
- `tests/unit/protocol.test.ts`, `tests/unit/client-ui-art.test.ts`
- `tests/integration/restart-leave.test.ts` (new)
- `tests/e2e/revive.spec.ts` (summary assertion only)

## Tests

New integration suite `tests/integration/restart-leave.test.ts` (7 tests):

1. restarts from a downed player and returns both to night one at full HP
2. also restarts from a player who is spectating
3. refuses a restart before the run has ended and changes nothing
4. absorbs an in-flight downed report and still applies a fresh down after the grace
5. removes the leaver, broadcasts the smaller roster, and closes the socket
6. closes the last player without broadcasting or throwing
7. closes a socket that leaves before joining

Protocol unit coverage: v5 tags 22–24, two-byte frames, round-trips for both
client messages and the broadcast, and a v4-tagged `restart` frame yielding
`version_mismatch` with `receivedVersion: 4`; the unknown-tag probe moved to 25.
`tests/unit/snapshot-budget.test.ts` was not edited and passes.

UI markup coverage in `tests/unit/client-ui-art.test.ts`: both end overlays
contain their restart/lobby controls and summary element, and `hud.ts` uses
`formatSummary(summary)`.

## Commands

| Command | Result |
| --- | --- |
| `bun run verify` | exit 0 — typecheck 149 files, lint, format check 171 files, 900 unit tests in 67 files, client + server build |
| `bun run test:integration` | exit 0 — 100 tests in 12 files |

No Docker E2E and no image rebuild were run in this phase.

## Acceptance criteria

- **AC-6** — two clients land at night 1, full HP, same room code and roster:
  integration test 1 asserts `roomCode`, two players, `night: 1`, and full HP.
- **AC-7** — a downed and a spectating player can each restart: integration
  tests 1 and 2.
- **AC-8** — leaving removes the player from the roster and the client returns
  to a lobby with no room code: integration tests 5–7 plus the in-place
  `showLobbyScreen` path in `main.ts`.
- **AC-9** — both end overlays show the run summary and Restart / Back to lobby:
  `client-ui-art` markup test and `hud.setEnded` using `formatSummary`.
- **AC-10** — a v4 peer is refused with a version mismatch (including the new
  tags): protocol unit test for a v4-tagged `restart`.

## Deviations

- `tests/e2e/revive.spec.ts` asserted the old defeat summary text exactly
  (`Revives 1`). The summary now also carries nights and kills, so the two
  assertions use `toContainText`. This file is outside the phase `Touches`; the
  change is required by the specified summary line and does not alter the E2E
  flow. No Docker E2E was run in this phase. Accepted by the primary, and the
  file was added to the phase `Touches` so the plan matches the diff.

## Primary verification

Verified independently by the primary at `30c8845` (before the phase squash).

| Check | Command / read | Result |
| --- | --- | --- |
| Tree | `git status --porcelain` | Only `?? .conductor/` and the uncommitted `verification/phase-3.md`. |
| Files | `git diff --name-only 9b8beee..HEAD` | 15 files: exactly the Touches plus the reported `tests/e2e/revive.spec.ts` deviation. No unreported file. |
| Gate | `bun run verify` | Exit 0: typecheck 149 files, 900 unit tests, client and server builds. |
| Integration | `bun run test:integration` | Exit 0: **100 tests** in 12 files. |
| Protocol | diff of `shared/src/protocol.ts` | `PROTOCOL_VERSION = 5`; tags 22 `restart`, 23 `leave`, 24 `runRestarted` appended, existing tags untouched; unions and doc header updated. |
| Stale-report guard | diff of `server/src/sim/world.ts` | `restartRun` arms `reviveGraceUntilMs = simTimeMs + REVIVE_STALE_REPORT_GRACE_MS` for every roster player after `startCombat`; reuses the revive constant and `applyReport` absorption, no new ack. |
| Server handlers | diff of `server/src/server.ts` | `handleRestart` rejects `!world.ended` with `invalid_phase` and no mutation, then one `restartRun` + one snapshot + `runRestarted`; `handleLeave` reuses `handleDisconnect` and closes; both dispatched. |
| Client | diff of `main.ts`, `game.ts`, `connection.ts`, `debug.ts` | `resetRun()` restores loadout/stats, full HP, idle revive/dash, full magazine, clears projectiles/trails/bursts/ping/kills; `handleRunRestarted` resets every HUD field and hides both overlays; four overlay buttons wired; lobby path clears the room code and never reloads. |
