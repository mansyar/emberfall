# Phase 2 verification — 20261209-reconnect-resync

Completed-by: conductor-phase (ses ses_da882bd2fffeAKchCv476NgBuj, model opencode/muse-ember-1.1-free)
Reviewed-by: conductor (ses ses_856c26ec8ffeL0ehjzvbVMMaI6)

Checkpoint: `b7fdf1a feat(server): validate reconnect rejoin and resync full snapshot`
Base: `49485d6b191a17b25716a6d695ddb615e53e0a66`

## Implemented

- **FR-3 / AC-3, AC-5:** `handleJoin` routes token-bearing joins through a server-authoritative
  `handleRejoin`: SHA-256 token hashed and matched against `ctx.reconnects` for the same room,
  expired/forfeited entries rejected (`invalid_token` / `expired_token`). The newest session wins:
  the previous socket is neutralized (`socket.data = undefined`, removed from `socketsByRoom`)
  before `close()`, so its disconnect cannot re-mark the seat away; its token is rotated and a stale
  socket receives no state. A third rejoin retires the second socket the same way.
- **FR-4 / AC-6:** the rejoin respawns at `CAMPSITE.fire` with `hp = floor(maxHp * 0.5)`; loadout,
  embers and player id are preserved. A drop that was downed returns downed (`downed` flag retained,
  existing bleedout/revive model untouched). Verified with a second alive seat so the run stays live.
- **FR-5 / AC-7:** rejoin sends welcome + loadout (+ dawn offer when applicable) and rebroadcasts the
  same full `SnapshotMessage` used by normal ticks (no new message type, no delta replay). Integration
  test asserts the rejoin snapshot has the same shape as a fresh join's snapshot and that an observer
  sees identical restored state.
- **FR-9:** existing `join` / `welcome` messages were extended with a trailing optional `token`
  (`encode ?? ''`, decode omits the field when empty so tokenless fixtures remain valid). Because the
  wire layout changed, `PROTOCOL_VERSION` was bumped 10 -> 11 with documented v11 history in
  `shared/src/protocol.ts`. Codec guards and snapshot budget tests pass.
- **FR-10 / AC-11:** integration tests rejoin during a night-5 Warden fight (boss id/kind/maxHp/phase
  preserved, boss ticks continue) and on night 7. No boss, arena or card code was changed.
- `SessionOptions.reconnectWindowMs` is an optional test seam (production default 60 s) so expiry is
  exercised in 300 ms without touching `server.ts`; no client-trusted clock, HP or timers.

## Verification commands (exact, in this worktree)

| Command | Result |
|---|---|
| `bun run check` | exit 0 (250 files) |
| `bun run lint` | exit 0 (after removing one `unicorn(no-useless-spread)` warning) |
| `bun run test -- tests/integration/reconnect.test.ts` | exit 0 (6 reconnect tests) |
| `bun run test -- tests/integration/night-loop.test.ts tests/integration/restart-leave.test.ts tests/integration/dev-console-boss.test.ts tests/integration/dawn-cards.test.ts` | exit 0 (4 files / 22 tests) |
| `bun run test && bun run test:integration` | **exit 0 before the final lint-only edit**: 111 files / 1520 tests, then 20 files / 139 tests |
| `bun run test && bun run test:integration` (three reruns after the lint-only `[...sockets]` -> `sockets` edit) | exit 1: 4, 4 and 9 unrelated integration timeouts/assertions, varying per run |
| `bun run test:e2e` (dev server started with `DEV_TOOLS=1`, stopped afterwards) | exit 0 (14 passed) |

The repeated full-suite failures are pre-existing timing flakes under heavy concurrent load: each run
failed a different subset of `night-loop`, `dev-console-boss`, `dev-console-gate`, `dawn-cards`,
`stoke` and `restart-leave` tests (5–7 s waitFor / test timeouts, one snapshot-race assertion), and all
of those files pass together in an isolated rerun. External Playwright smoke processes were running
concurrently on this machine during the failing runs. No Phase 2 test failed in any run.

## Deviations

- `tests/unit/protocol-messages.test.ts` — bumped five literal version-10 assertions to 11 after the
  FR-9 wire bump; no other assertions changed.
- `tests/unit/server-handlers.test.ts` — exact-match welcome expectation now accepts the 64-hex
  reconnect token field; no other assertions changed.

Both files are outside the listed Touches but were required to keep `bun run test` green after the
mandatory protocol version bump. No conductor state files were edited.

## Artifacts

- `tests/integration/reconnect.test.ts` — 6 real-socket tests: happy path, duplicate/latest-wins,
  downed drop, expiry rejection, Warden rejoin, night-7 rejoin.
- `tests/integration/reconnect-entry.ts` — short-window server fixture (300 ms).

## Primary re-verification (conductor)

- `phase_guard.py --phase 2`: `ok: true`, `can_squash: true`, no state/secret
  violations. The two `tests/unit/*` deviation files are accepted: both were
  forced by the mandatory FR-9 protocol version bump (10 -> 11) and change no
  behavioural assertions.
- Primary rerun of `bun run test && bun run test:integration`: first attempt
  hit the same environmental flakes (`night-loop` 5 s timeout,
  `restart-leave` assertion; both pass 12/12 in isolation). Clean rerun:
  unit exit 0 (111 files / 1520 tests), integration exit 0 (20 files /
  139 tests).
