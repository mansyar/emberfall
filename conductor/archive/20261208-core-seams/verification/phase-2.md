# Phase 2 Verification — Server broadcast seam

- Track: 20261208-core-seams — Refactor: server seams, shared constants, thin client entry
- Phase: 2 — Server broadcast seam
- Date: 2026-12-08
- Branch: `refactor/20261208-core-seams`
- Base commit: `673ce16333c29821b38019ad1959972d93e6332e`
- Head commit (implementation): `1701e3c19020b9f0ddea60fd5cc50da9f30d54e2`
- Result: **verified**

## Summary

`server/src/broadcast.ts` now owns the room-scoped encode-and-send seam: it looks up the
socket set, encodes once, skips closed or excluded sockets, and isolates each `send` in its
own try/catch. All seven named broadcast functions plus the four handler-embedded room
sends (shot, revive burst, help ping, run restart) call it; `server/src/server.ts` has no
remaining hand-rolled broadcast loop. The module is covered by eight unit tests and is in
the Vitest coverage allowlist at 100% statements/branches/functions/lines. Wire bytes, send
order, per-contact framing, and the private single-socket paths are unchanged; integration,
smoke, and E2E suites all pass.

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| types | `bun check -b` | 0 | No type errors in 220 files across 1 project |
| lint | `bun lint` | 0 | oxlint clean |
| format | `bun fmt --check` | 0 | All 246 files formatted |
| build | `bun run build` | 0 | Vite client build + Bun server bundle succeeded |
| unit | `bun run test` | 0 | 93 files, 1482 tests passed |
| integration | `bun run test:integration` | 0 | 15 files, 133 tests passed |
| smoke | `bun run smoke` | 0 | `/health` 200 on port 58013 (rooms 0, players 0) |
| E2E | `bun run test:e2e:smoke` | 0 | 14 browser tests across 8 specs passed |
| coverage | `bun run test:coverage` | 0 | `broadcast.ts` 100% across all four metrics; global 93.45% stmts / 86.38% branches / 96.65% funcs / 93.41% lines |

Full verification command, run synchronously in the foreground:
`bun check -b && bun lint && bun fmt --check && bun run build && bun run test && bun run test:integration && bun run smoke && bun run test:e2e:smoke`
(exit 0).

Test-first check: `bun run test` failed before implementation with
`Cannot find module '../../server/src/broadcast.ts' imported from tests/unit/server-broadcast.test.ts`;
after adding the module it passed 93 files / 1482 tests.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-4 | Every room-scoped send uses one encode-and-loop helper; no hand-rolled copy remains in `server.ts` | `server/src/broadcast.ts` is the only room send loop; 11 call sites in `server/src/server.ts`; `grep` after refactor found only the module-level single-socket `send`, private loadout/offer loops, and the dev-result single send | pass |
| FR-4 | Closed or throwing socket is skipped without aborting remaining sends | Helper checks `readyState !== 1` and wraps `socket.send` per socket; `server-broadcast.test.ts` closed-socket and throwing-socket tests | pass |
| AC-3 | `server.ts` contains no broadcast loop | `grep` for `socket.send(` / `other.send(` / `recipient.send(` found no room broadcast send; diff removes all 11 loops | pass |
| AC-3 | Helper unit-tested with open sockets, empty room, closed socket, throwing socket | 8 tests in `tests/unit/server-broadcast.test.ts`, including empty/missing socket sets and both failure modes | pass |
| AC-3 | `server.ts` ≤ 400 lines | Deferred to Phase 3 by plan (Phase 3 extracts handlers); this phase owns the "no broadcast loop" half | deferred (Phase 3) |
| NFR-2 | New `server/` module in coverage allowlist, 80% gate holds | `vitest.config.ts` adds exactly `server/src/broadcast.ts`; `coverage/coverage-summary.json` reports 17/17 lines, 8/8 branches, 1/1 function for it; all thresholds cleared | pass |
| Spec | Identical wire bytes, socket set, and iteration order | `encodeMessage` calls unchanged; helper iterates the same `Set` in order; unit test asserts both sockets receive the same frame object and `decodeMessage` round-trips to the original message; integration + E2E pass | pass |

## Evidence paths

- `server/src/broadcast.ts` — `BroadcastSocket`, `BroadcastSockets`, `BroadcastSpec`, `BroadcastFrame`, and `broadcast()`.
- `server/src/server.ts` — all 11 room sends now call `broadcast({...})`; assembly and log labels preserved.
- `tests/unit/server-broadcast.test.ts` — 8 behavior tests for the helper.
- `vitest.config.ts` — coverage include adds exactly `server/src/broadcast.ts`.
- `coverage/coverage-summary.json` — generated coverage evidence for the new module (gitignored).
- `conductor/tracks/20261208-core-seams/verification/phase-2.md` — this report.

## Commits

- `1701e3c` — `refactor(server): route room sends through a single broadcast seam`

## Deviations

None. All edits stayed inside the phase `Touches` paths.

## Notes

- `server/src/rooms.ts` is listed in `Touches` but holds no socket or broadcast code; no change was needed. It remains untouched.
- FR-4 says "every room-scoped send", so the four handler-embedded loops were routed too, not just the seven named broadcast functions. The module-level `send()`/`sendError()`, the per-player loadout/offer loops, and the dev-result single send are not broadcasts and were left unchanged.
- `broadcastContacts` still encodes and sends one frame per contact, exactly as before.
- The helper uses one log label per call site. For the snapshot, encode failures log "Could not encode the snapshot…" as before; drop warnings now read "Dropped the snapshot…" instead of "Dropped a snapshot…". No test or product contract depends on that string.
- `broadcastSnapshot` keeps its early socket-set check so its expensive player/boss assembly is still skipped when a room has no sockets. Other call sites rely on the helper's equivalent check.
- The helper checks `readyState === 1` before sending, as required by P2.T1.1; `bun check -b` confirms Bun's `ServerWebSocket` exposes `readyState`. Closed sockets are skipped rather than caught on `send`, which preserves the required isolation.
- Dev events still send a pre-built JSON string frame; the helper accepts `string | Uint8Array`.
- The ≤400-line half of AC-3 is explicitly Phase 3 scope per the plan and remains open there.

## Primary verification

Run by the primary agent after the squash, on checkpoint `046802f`
(`refactor(server): funnel room broadcasts through one seam`).

| Layer | Command | Exit | Result |
|---|---|---|---|
| types | `bun check -b` | 0 | No type errors in 220 files |
| lint | `bun lint` | 0 | oxlint clean |
| format | `bun fmt --check` | 0 | All 246 files formatted |
| build | `bun run build` | 0 | Vite client build + Bun server bundle |
| unit | `bun run test` | 0 | 93 files, 1482 tests passed |
| integration | `bun run test:integration` | 0 | 15 files, 133 tests passed |
| smoke | `bun run smoke` | 0 | `/health` 200 on port 55768 |
| e2e | `bun run test:e2e:smoke` | 0 | `smoke.spec.ts` 1 passed; `stoke.spec.ts` 2 passed |

Guard checks: working tree clean; changed files limited to the four `Touches`
paths plus this evidence file; no state or secret violations; squash guard
reported no merge or unreported commits.

Independent review notes:

- `broadcast()` encodes once, then skips an excluded or non-`OPEN` socket and
  isolates each `send` in its own try/catch, so one bad socket cannot abort the
  room. Encoding is still attempted only when the room has sockets, matching the
  former early return.
- `broadcastSnapshot` deliberately keeps its own socket-set guard before the
  player/boss assembly, so a populated-room-only optimization is not lost; the
  subsequent helper call re-checks harmlessly.
- `broadcastContacts` calls the helper once per contact, preserving one encoded
  frame per contact rather than merging them.
- Only two direct `socket.send` calls remain in `server/src/server.ts`: the
  module-level single-socket `send()` helper and the dev-result reply to the
  requesting socket. Neither is a room broadcast, so FR-4 is satisfied.
- `server/src/broadcast.ts` is a leaf module with no imports, so no cycle risk
  against `server.ts`.
- The one intentional string change ("Dropped the snapshot" vs "Dropped a
  snapshot") is log text only; no test asserts it.
