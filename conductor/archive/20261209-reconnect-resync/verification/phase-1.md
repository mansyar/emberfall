# Phase 1 Verification — Server session, token, and away window

- **Track:** `20261209-reconnect-resync`
- **Phase:** 1
- **Date:** 2026-12-09
- **Branch:** `t3/complete-reconnect-resync`
- **Base commit:** `a2402ac422d34290a68af844262f35f1e863fa67`
- **Head commit:** `0ee4afd700910dfa59cf4e2703c18f9892478d8e`
- **Result:** verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Setup | `bun install --frozen-lockfile` | 0 | Installed dev dependencies (vitest was missing in the fresh worktree). |
| Unit (test-first, red) | `bun run test` | 1 | 10 new reconnect tests failed as expected: missing token/away/expiry seam. |
| Unit | `bun run test` | 0 | 110 files, 1514 tests passed. |
| Typecheck + lint + format + unit + build | `bun run verify` | 0 | No type errors in 248 files; oxlint clean; 274 files formatted; 1514 tests passed; client and server builds succeeded. |
| Coverage | `bun run test:coverage` | 0 | Statements 89.35%, branches 81.58%, functions 91.66%, lines 89.3% (80% gate). |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-1 / AC-1 | Opaque per-run reconnect token issued on join; hash only server-side; raw value never stored or logged | `tests/unit/reconnect-session.test.ts` ("issues an opaque token on join and stores only its hash", "issues a distinct token per join", "hashes raw tokens with SHA-256"); `server/src/session.ts` `hashReconnectToken`, `attach`, `ReconnectSeat` | pass |
| FR-2 / AC-2 | Socket close marks the seat away immediately; entity out of play; 60 s server-clock window | `tests/unit/reconnect-session.test.ts` ("reserves the seat, removes it from play", "keeps the rest of the run live", "does not forfeit before the full 60 s window"); `server/src/session.ts` `markSeatAway`, `activePlayers`, `expireAwaySeats`; `server/src/server.ts` `handleDisconnect` | pass |
| AC-4 | Downed/bleedout and revive timers frozen while away | `tests/unit/reconnect-session.test.ts` ("reserves the seat, removes it from play, and freezes downed timers"): two 1000 ms ticks leave `bleedoutMs` and `reviveGraceUntilMs` unchanged and the phase in night | pass |
| FR-8 / AC-6 | Window expiry forfeits the seat, invalidates the token, frees the scaling slot | `tests/unit/reconnect-session.test.ts` ("forfeits the seat, invalidates its token, and frees the scaling slot"): seat removed from room and world, `reconnects` entry deleted, a previously `room_full` join succeeds | pass |
| AC-10 | Solo expiry ends the run via the existing flow; non-solo expiry keeps it alive | `tests/unit/reconnect-session.test.ts` ("ends a solo run through the existing run-end flow at expiry", "does not end the run when another player still holds a seat"); `server/src/session.ts` `expireAwaySeats` calls `endRun` / `evaluateEnd` | pass |
| NFR-1 | Server-owned state and server clock; no client-trusted timers | Away window is injected as `nowMs` and checked in the 20 Hz tick (`server/src/server.ts`); no per-socket timers added | pass |
| NFR-3 | Sim authority unchanged; away seats excluded from the roster handed to `stepWorld` | `server/src/server.ts` tick loop and `broadcastSnapshot` use `activePlayers(ctx, room)`; sim modules unchanged except the `endRun` re-export | pass |
| FR-9 | No wire/protocol change in Phase 1 | No files under `shared/src/` touched; protocol/codec unchanged | pass |

## Evidence paths

- `tests/unit/reconnect-session.test.ts` — 10 unit tests for token lifecycle, away transitions, frozen timers, expiry and forfeit.
- `server/src/session.ts` — token hashing/issuance, reconnect registry, `activePlayers`, `markSeatAway`, `expireAwaySeats`; snapshots and welcome rosters omit away seats.
- `server/src/server.ts` — disconnect marks the seat away; 20 Hz tick drives expiry; health reports players in play.
- `server/src/sim/world.ts` — re-exports `endRun` so solo expiry uses the existing run-end flow.
- Coverage summary: `bun run test:coverage` (80% gate satisfied).

## Deviations

None. All edits stayed within the Phase 1 `Touches` paths.

## Notes

- `ctx.attach` now returns the raw token as the minimal Phase 2 seam. Phase 2 can send it in the welcome message without redesigning issuance; Phase 1 does not alter any message schema.
- Away seats remain in `room.players` to reserve the scaling slot and keep the room joinable, but are excluded from snapshots, welcome rosters, health counts, and the roster passed into the sim. This is why two pre-existing integration assertions (health `players: 0`, roster shrinking) still pass without changing those tests.
- `markSeatAway` sets `room.emptySinceMs` when no active players remain, so the existing room sweep still reaps rooms while their seats are away (10 min TTL > 60 s window). Swept rooms also drop their reconnect records.
- Earned stoke charge is settled when a seat goes away; the combat state itself is kept so Phase 2 can reactivate it.
