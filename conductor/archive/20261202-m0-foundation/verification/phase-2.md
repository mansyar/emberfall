# Phase 2 — Rooms and Health — Verification

- **Track:** `20261202-m0-foundation`
- **Branch:** `feat/20261202-m0-foundation` (base `b26f1ea`)
- **Code head:** `648f9ce` (`fix(smoke): reap the child process on every exit path`)
- **Date:** 2026-12-02
- **Bun:** 1.4.5
- **Vitest:** 5.1.2; workers run on Node 24.22.2, not Bun (see Deviations)

## Commands

| # | Command | Exit | Output |
|---|---------|------|--------|
| 1 | `bun run test:integration` | 0 | `Test Files 2 passed (2)` — `Tests 44 passed (44)` |
| 2 | `bun run smoke` | 0 | `smoke: ok — /health 200 on port 53062 (rooms 0, players 0, uptime 0s)` |
| 3 | `bun run verify` | 0 | `check` ✓ 15 files, `lint` ✓, `fmt --check` ✓ 24 files, `test` 70 passed, `build` client + server ✓ |

Exact `bun run verify` tail:

```
$ bun check -b && bun lint && bun fmt --check && bun run test && bun run build
✓ No type errors in 15 files across 1 project [68.63ms]
$ oxlint
$ bun fmt --no-script --check
All 24 files are formatted.
$ vitest run
 Test Files  3 passed (3)
      Tests  70 passed (70)
$ bun run build:client && bun run build:server
client/dist/assets/index-BSv95lFF.js  0.85 kB │ gzip: 0.48 kB
Bundled 6 modules in 16ms
  index.js  11.1 KB  (entry point)
```

`bun run verify` also runs the integration suite (`vitest run` has no path filter), so
command 1 is covered twice.

## Requirement trace

| Requirement | Proof |
|---|---|
| FR-3 — unique 4-character code, up to 4 players, 5th rejected with an `error` | `tests/integration/room-manager.test.ts` → `room codes > uses the unambiguous four-symbol alphabet`, `generates unique codes across many rooms`; `RoomRegistry > rejects the fifth player`; `tests/integration/rooms.test.ts` → `creates a room with a generated code and welcomes the creator`, `rejects a fifth player with room_full`, `rejects an unknown room code` |
| FR-5 — 20 Hz snapshot broadcast to every player in the room | `rooms.test.ts` → `the 20 Hz tick > advances the tick and broadcasts to every player`, `broadcasts roughly twenty snapshots a second` (≥4 distinct, strictly increasing ticks in 400 ms) |
| FR-7 — `GET /health` returns 200 with a small JSON body | `rooms.test.ts` → `health and static routes > serves /health as JSON with empty counts`, `counts live rooms and players`; `bun run smoke` boots the real entry point and asserts 200 + `status: "ok"` |
| AC-5 — `/health` returns 200 from the running server | `health and static routes` boots the real `server/src/index.ts` on port 0 and asserts 200 + `status: "ok"` + counts + `uptimeSeconds`; `bun run smoke` repeats it against a spawned process. The container half of AC-5 is out of scope for Phase 2. |

Supporting behaviour proven in `rooms.test.ts`: join by lowercase code, duplicate display
names, per-room isolation, immediate snapshot on join and on leave, `room_not_found`,
`invalid_join`, `room_full`, `invalid_message`, `protocol_error`, socket survival after a
bad frame, ping/pong nonce echo, `state` relay and spoofed-`playerId` rejection, 426 on a
plain `GET /ws`, 404 for unknown paths, Phase 1 `/` text preserved.

## Files changed

| File | Change |
|---|---|
| `server/src/rooms.ts` | New: `RoomRegistry`, `validateJoin`, `normalizeRoomCode`, code alphabet, TTL constants |
| `server/src/server.ts` | New: `createServer()` — `/health`, `/`, `/ws` upgrade, room routing, 20 Hz tick, 60 s sweep, guarded sends |
| `server/src/index.ts` | Boots `createServer()` only under `import.meta.main`, reads `PORT` (default 3000) |
| `tests/integration/helpers.ts` | New: subprocess server harness + `TestClient` with frame waiters |
| `tests/integration/rooms.test.ts` | New: 26 end-to-end cases over a real socket |
| `tests/integration/room-manager.test.ts` | New: 18 unit cases over the registry |
| `scripts/smoke.ts` | New: boot, poll `/health`, exit non-zero on failure; reaps the child on every exit path |
| `package.json` | Added only `test:integration` and `smoke` (see Deviations) |

## Deviations

| File | Reason |
|---|---|
| `package.json` | Added the two scripts named in the brief, nothing else: `"test:integration": "vitest run tests/integration"`, `"smoke": "bun run scripts/smoke.ts"`. |
| — (design) | Vitest workers execute on **Node**, so `Bun.serve` is unavailable in tests. The harness therefore spawns the real `bun server/src/index.ts` with `PORT=0` and parses the listening line. This keeps `createServer()` unmodified and makes the suite exercise the production boot path; `scripts/smoke.ts` runs under Bun with `Bun.spawn`. |

No changes to `shared/`, `client/`, `content/`, tsconfig, lockfiles, or conductor files
other than this evidence file.

## Primary verification

The phase subagent's sandbox denied `bun run smoke` (`permission.rejected`), so the primary
ran it directly, then closed the remaining gaps:

1. `bun run smoke` → exit 0: `smoke: ok — /health 200 on port 53062 (rooms 0, players 0, uptime 0s)`.
2. Deleted the untracked `tests/integration/scratch.test.ts` diagnostic placeholder, which
   removes the one skipped test file.
3. Found that `fail()` calls `process.exit(1)` without killing the spawned server; added a
   `process.once('exit')` reaper (`648f9ce`) so every failure path cleans up too.
4. Re-ran `bun run test:integration` → 44 passed; `bun run verify` → exit 0 with 70 tests,
   15 typechecked files, 24 formatted files, and both builds green.

Diff `b26f1ea..HEAD` matched the phase `Touches` plus the allowed `package.json` scripts
and this evidence file. AC-5 and FR-3/FR-5/FR-7 are satisfied.

## Not covered

- **Container `/health` (AC-5 second half).** Docker is out of scope for this phase.
- **Coverage gate.** `bun run verify` does not enable coverage, so no gate ran here.
- **Reconnect, host migration, persistence** are explicitly out of scope for M0.
