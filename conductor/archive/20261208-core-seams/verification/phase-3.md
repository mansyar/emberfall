# Phase 3 Verification — Server handler extraction

- Track: 20261208-core-seams — Refactor: server seams, shared constants, thin client entry
- Phase: 3 — Server handler extraction
- Date: 2026-12-08
- Branch: `refactor/20261208-core-seams`
- Base commit: `07fa47fc039a96d8641e15d021c0cf328d4ca0cd`
- Head commit (implementation): `b4c8feb` (phase checkpoint; squashed from `a1fbf49`, `df34398`, `c33e186`)
- Result: **verified**

## Summary

`createServer` now wires dependencies and socket events only: `session.ts` owns the single
copy of `devLogs`, `socketsByRoom`, `worlds`, and `restartedRooms` plus every message and
room-broadcast helper, and `handlers.ts` owns the protocol dispatch behind an explicit
`SessionContext`. The server keeps HTTP routes, the `/ws` upgrade, WebSocket hooks, the
20 Hz tick, the disconnect hook, and the room sweep. `server/src/server.ts` is **281
lines** (≤ 400) with no broadcast loop and no message handler. `SocketData` remains the
`Bun.serve<SocketData>` / `Server<SocketData>` generic. Eighteen unit tests drive the
handlers through a fake socket and an in-place-patched context; wire bytes, room
lifecycle, and gameplay rules are unchanged, and every existing test passes untouched.

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| types | `bun check -b` | 0 | No type errors in 223 files across 1 project |
| lint | `bun lint` | 0 | oxlint clean (one unused-import warning found and fixed before the final run) |
| format | `bun fmt --check` | 0 | All 249 files formatted (`handlers.ts` and the new test were formatted once) |
| build | `bun run build` | 0 | Vite client build + Bun server bundle succeeded |
| unit | `bun run test` | 0 | 94 files, 1500 tests passed |
| integration | `bun run test:integration` | 0 | 15 files, 133 tests passed |
| smoke | `bun run smoke` | 0 | `/health` 200 on port 54544 (rooms 0, players 0) |
| E2E | `bun run test:e2e:smoke` | 0 | 14 browser tests across 8 specs passed |
| coverage | `bun run test:coverage` | 0 | 94 files, 1500 tests passed; global 89.32% stmts / 81.75% branches / 90.86% funcs / 89.27% lines |

The brief's full verification command, run synchronously in the foreground as its
individual steps (no shell chaining):
`bun check -b && bun lint && bun fmt --check && bun run build && bun run test && bun run test:integration && bun run smoke && bun run test:e2e:smoke`
— every step exited 0.

Test-first check: `bun run test tests/unit/server-handlers.test.ts` failed before
implementation with `Cannot find module '../../server/src/handlers.ts' imported from
tests/unit/server-handlers.test.ts`; after adding the module it passed 18/18 tests.

One `bun run test:coverage` attempt hit a pre-existing timing flake in
`tests/integration/night-loop.test.ts` (`Timed out after 3000 ms waiting for a frame`
under 94-worker load). The immediate re-run passed 1500/1500 and cleared the gate; no
code change was made for it.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-3 | `server.ts` retains bootstrap, socket lifecycle, and tick wiring only | `server/src/server.ts` holds HTTP routes, `/ws` upgrade, WS hooks, tick loop, disconnect, sweep; `grep` finds only `handlers.handleFrame` (no other message handler) and five `ctx.broadcast*` delegations | pass |
| FR-3 | Message handling lives in a dedicated module with an explicit context | `server/src/handlers.ts` exports `createHandlers(ctx: SessionContext)` with `handleFrame`, `handleClientMessage`, `handleLeave`; all 13 message tags dispatch there; `server/src/session.ts` builds `SessionContext` | pass |
| FR-3 | One source of truth for maps and callbacks | `createSessionContext` creates all four maps once; `createServer` destructures them from the same context and never copies them; handlers read only through `ctx` | pass |
| FR-3 | `SocketData` and `Bun.serve` generic typing intact | `SocketData` exported from `session.ts`; `Bun.serve<SocketData>` and `GameServer = Server<SocketData>` in `server.ts`; structural `Socket` keeps fakes assignable | pass |
| AC-3 | `server.ts` ≤ 400 lines | 281 lines after formatting (`(Get-Content server/src/server.ts).Count`), down from 1,419 | pass |
| AC-3 | No broadcast loop in `server.ts`; helper unit-tested with open, closed, throwing sockets | No `socket.send(` loop remains; every room send delegates via `broadcast()` through `ctx.broadcastToRoom`; `tests/unit/server-broadcast.test.ts` retains its 8 tests (including closed and throwing sockets) | pass |
| NFR-1 | No pre-existing test modified; identical wire bytes and behavior | `git diff` against the phase base touches only the four `Touches` paths plus `vitest.config.ts`; existing suites unchanged and all pass; the new test decodes real `encodeMessage` frames | pass |
| NFR-2 | New `server/` modules in coverage include and meet 80% gate | `vitest.config.ts` adds `server/src/handlers.ts` and `server/src/session.ts`; `bun run test:coverage` reports global branches 81.75% ≥ 80% and all other global metrics above gate | pass |
| NFR-3 | All configured verification layers pass | Commands table above: types, lint, format, build, unit, integration, smoke, E2E smoke all exit 0 | pass |

## Evidence paths

- `server/src/session.ts` — `SocketData`, `SessionSocket`, `SessionContext`, `createSessionContext`, and the single-copy session maps/broadcast helpers.
- `server/src/handlers.ts` — `MessageHandlers`, `createHandlers(ctx)` and all protocol handlers.
- `server/src/server.ts` — wiring only: HTTP routes, WS hooks, tick loop, disconnect hook, room sweep.
- `tests/unit/server-handlers.test.ts` — 18 behavior tests for join, leave, hit, restart, unknown tag, dispatch default, ping, dev channel, state, pick, ready, revive and help ping through the context.
- `tests/unit/server-broadcast.test.ts` — unchanged broadcast-helper coverage (open/closed/throwing sockets).
- `vitest.config.ts` — coverage include adds the two new server modules.
- `coverage/coverage-summary.json` — generated coverage evidence (gitignored).
- `conductor/tracks/20261208-core-seams/verification/phase-3.md` — this report.

## Commits

- `a1fbf49` — `refactor(server): extract session context and message handlers` (pre-squash)
- `df34398` — `refactor(server): wire session seams in the server entry point` (pre-squash)
- `533a515` — `test(server): cover message handlers through session context` (pre-squash)

## Deviations

- `vitest.config.ts` is outside this phase's `Touches`, but NFR-2 requires new `server/`
  modules to enter the Vitest coverage include list. Two lines were added for
  `server/src/handlers.ts` and `server/src/session.ts`; this is the only out-of-scope
  edit.

## Notes

- `bun fmt` reformatted `server/src/handlers.ts` and `tests/unit/server-handlers.test.ts`
  before the final verification pass; `server/src/server.ts` was already formatted.
- Tests patch the context **in place** (`Object.assign`) instead of spreading it: every
  session helper closes over the same context object, so a spread copy would leave
  `sendError`/`sendWelcome` writing to the original socket.
- One legacy `result.data as {...}` assertion in dev-text handling was preserved from the
  original `server.ts`; no new assertions or `any` were introduced.
- Room lifecycle is unchanged: maps are created on join/first use, cleared on leave/sweep,
  and preserved across restart. The dawn offer still goes privately to each socket.
- The `/__dev/sweep` endpoint, `/health`, static serving, `GameServer.sweepRooms`,
  `GameServer.hasDevLog`, and `server.stop` cleanup are unchanged from the phase base.
- `bun check -b` initially rejected imports of `autoPickPending` and `beginDawnOffer`
  from `@emberfall/shared`; both are exported by `server/src/sim/world.ts` and are now
  imported from there.

## Primary verification

Re-run by the primary agent on the pre-squash phase head `c33e186` (now `b4c8feb`) (working tree clean, no
files outside `Touches` except the reported `vitest.config.ts` deviation).

| Layer | Command | Exit | Result |
| --- | --- | --- | --- |
| Types | `bun check -b` | 0 | No type errors in 223 files |
| Lint | `bun lint` | 0 | oxlint clean |
| Format | `bun fmt --check` | 0 | All 249 files formatted |
| Build | `bun run build` | 0 | Vite client + Bun server bundle OK |
| Unit | `bun run test` | 0 | 94 files / 1500 tests |
| Integration | `bun run test:integration` | 0 | 15 files / 133 tests |
| Smoke | `bun run smoke` | 0 | `/health` 200 on an ephemeral port |
| E2E | `bun run test:e2e:smoke` | 0 | 13 tests across art, audio, boss, dev-console, restart, revive, smoke, stoke |

Guard review:

- Tree clean; `can_squash: true`; no state or secret violations.
- Sole out-of-`Touches` file is `vitest.config.ts` (reported deviation, +2 lines) and is
  required by NFR-2, so it is accepted as the smallest necessary change.
- `server/src/server.ts` is 281 lines (target ≤400) and contains no message handlers or
  room broadcast loops; the dispatch switch keeps all thirteen tags plus the
  `invalid_message` default.
- The maps have one owner (`createSessionContext`); `createServer` destructures them and
  hands the context to `createHandlers`, so no state is duplicated.
- Behaviour spot-checks against the phase base: join validation error codes, the
  sender-excluded shot broadcast, `leave` routing through `ctx.disconnect`, and the idle
  sweep clearing `socketsByRoom`/`worlds`/`devLogs`/`restartedRooms` all match.
