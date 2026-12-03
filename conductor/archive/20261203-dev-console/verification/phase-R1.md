# Phase R1 — Review Fixes

| Field | Value |
| --- | --- |
| Track | `20261203-dev-console` |
| Phase | R1 |
| Date | 2026-12-03 |
| Branch | `chore/20261203-dev-console` |
| Base | `9f57903f33654f558f23ce0e79c187b4950c2567` |
| Head | `7de442e` (implementation; this evidence file is the final commit) |
| Result | verified |

## Goal

Close the six findings in `review.md` without changing the dev protocol:
stabilise the pause test, prove timescale affects simulation, move combat
deadlines onto a scaled simulation clock, settle pending client requests when
the server gate is off, scope the dev log per room, and record the squash
mapping.

## Commit mapping

The pre-squash commits cited below and in the review trail — `f94f8f4`,
`4cef6ee`, `46cdd54`, `44920ae`, `7de442e`, `e2827a4`, and `90a87f1` — were
squashed into checkpoint `abc46e0`
(`fix(dev-console): resolve the review findings (F1-F6)`). Only `abc46e0` is
reachable on the branch; the earlier SHAs are kept here as historical evidence
labels.

## Findings

| Finding | Severity | Fix commit | Status | Evidence |
| --- | --- | --- | --- | --- |
| F1 — flaky pause test | High | `f94f8f4` | resolved | Predicate now matches a strictly later paused snapshot with the frozen remaining time; final assertions unchanged. |
| F2 — timescale effect unverified | Medium | `4cef6ee` | resolved | Unit assertions that `stepWorld` decrements by 50 ms and 12.5 ms and by nothing while paused; integration measures a 700 ms drop at 1x and 0.25x. |
| F3 — absolute sim timers ignore pause/timescale | Medium | `46cdd54` | resolved | `WorldState.simTimeMs` advances only by scaled `dtMs`; attack, contact, fuse, projectile, and field deadlines use it. Pause/wall-jump regression added. |
| F4 — gate-off feedback is a timeout | Medium | `44920ae` | resolved | `DevConsole.failPending` rejects pending requests and appends one `error disabled:` line; `main.ts` detects the legacy `protocol_error` only when a dev console is active. Unit tests cover pending and no-pending cases. |
| F5 — stale SHAs in plan/evidence | Low | this commit | resolved in phase evidence | `verification/phase-5.md` maps the seven pre-squash commits to checkpoint `ac660be` and replaces the stale timescale limitation. `plan.md` and `integrated.md` are primary-owned and were not edited. |
| F6 — global dev log | Low | `7de442e` | resolved | `devLogs` is a per-room map created by `devLogFor`; the sweep drops the room log, and `executeDevCommand` receives its room's log. Two-room integration test proves isolation. |

## What changed

### F1 — pause test

`tests/integration/dev-console.test.ts` now waits for
`snapshot.tick > frozen.tick && snapshot.remainingMs === frozenMs`. The oldest
unclaimed pre-pause frame can no longer satisfy the predicate, and the final
`later.tick > frozen.tick` / `later.remainingMs === frozenMs` assertions are
unchanged.

### F2 — timescale proof

- `tests/unit/dev-progression.test.ts` calls `stepWorld` with wall times but
  scaled `dtMs`: a 50 ms step removes 50 ms and a 12.5 ms step removes 12.5 ms;
  a paused world removes nothing.
- `tests/integration/dev-console.test.ts` resets `clock 30`, waits 700 ms at
  `timescale 1` and then at `timescale 0.25`, and asserts
  `atOne > 300` and `atQuarter < atOne * 0.6`. No exact tick count is assumed.

### F3 — simulation clock

`WorldState.simTimeMs` starts at 0 in `createWorld` and in `restartRun`.
`stepWorld` keeps its ended/paused/empty/!started guards, then captures
`const simNowMs = world.simTimeMs` and adds the scaled `dtMs`. `simNowMs` is
passed to `advanceEnemies`, `stepProjectiles`, `collectContacts`,
`advanceCharger`, `advanceRanged`, and `fireProjectile`, and drives
`nextFieldAtMs`. All deadline reads and writes (`nextAttackAtMs`,
`nextContactAtMs`, `fuseAtMs`, projectile `expiresAtMs`, `nextFieldAtMs`) now use
that clock. `acceptHit` and `registerShot` still use wall time for player damage
and hit registration.

`tests/unit/behaviors.test.ts` adds a paused-world wall jump of 5,000,000 ms,
then unpauses and steps 1 ms twice: `simTimeMs` goes 0 → 1 → 2, the spitter with
`nextAttackAtMs = 1000` fires no projectile, and the swarmling with
`nextContactAtMs = 1000` deals no contact. Existing timing tests were expressed
in simulation-clock terms without weakening their damage, radius, or cadence
assertions.

### F4 — disabled-server feedback

`client/src/dev/console.ts` adds `failPending(message)`, which clears each
pending timer, deletes the entry, rejects the request with `Error(message)`, and
appends one `error disabled: <message>` transcript line even when nothing is
pending. `client/src/main.ts` calls it when a joined client has an active dev
console and receives `protocol_error` / `Frames must be binary.`, then keeps the
normal HUD status and returns. The server's error text and gate are unchanged.

`tests/unit/client-dev-console.test.ts` proves two pending requests reject with
the disabled message, both timers are cleared, and the transcript contains the
single disabled line; a second test proves the line is recorded when no request
is pending.

### F5 — evidence freshness

`verification/phase-5.md` now states that its seven commit SHAs are pre-squash
and map to checkpoint `ac660be`; its known-limits section now points at this
phase instead of claiming absolute timers remain on wall time.

### F6 — per-room log

`server/src/server.ts` replaces the single `DevLog` with
`Map<string, DevLog>`. `devLogFor(roomCode)` creates a log on demand,
`recordDevAttempt` writes to the sender's room (and skips a sender with no room),
`executeDevCommand` receives `devLogFor(room.code)`, and the sweep deletes the
log with the world and sockets. The integration test joins two unrelated rooms,
runs `state` in the first, and proves the second room's `log` has no entry for
the first player while the first room's log does.

## Command outcomes

Run separately on the implementation head.

| Command | Exit | Summary |
| --- | --- | --- |
| `bun run verify` | 0 | 119 files typechecked, oxlint clean, 138 files formatted, 52 test files / 642 tests, client 893 modules (446.29 kB), server 162.12 KB |
| `bun run test:integration` | 0 | 10 files / 86 tests |
| `bun run test:coverage` | 0 | overall 95.23% stmts / 89.51% branch / 97.51% funcs / 95.13% lines; `server/src/dev.ts` 94.18% lines; `server/src/sim/world.ts` 91.29% lines |

No Docker command and no browser E2E were run in this phase, per the phase
brief; the Phase 5 container evidence remains the E2E record.

## Acceptance criteria

| ID | Evidence | Status |
| --- | --- | --- |
| AC-3 | Pause test waits for a later tick with unchanged remaining time; unit tests prove scaled `dtMs` decrements while running and not while paused; integration proves the 1x drop exceeds the 0.25x drop (`atQuarter < atOne * 0.6`) across two 700 ms windows. | pass |
| AC-11 | `bun run verify` and `bun run test:integration` both pass separately at the implementation head: 642 unit/component tests across 52 files and 86 integration tests across 10 files. | pass |
| FR-5 | `timescale` values still validate and are stored, and now also change combat cadence and deadline timers through `simTimeMs`. | pass |
| FR-11 | Dev attempts remain attributed and bounded, now per room; a room's `log` cannot read another room's commands. | pass |
| FR-12 | A gated-off server still answers the legacy binary error; the active client now reports "Dev tools are disabled on this server" instead of waiting for the 5 s request timeout. | pass |
| NFR-4 | Integration timescale polling uses 700 ms windows and coarse ordering assertions, not exact 50 ms tick counts. | pass |
| NFR-8 | No protocol version or binary layout change; only the transcript feedback path changed. | pass |

## Remaining limitations

- `plan.md` checkboxes and `verification/integrated.md` still carry the stale
  pre-squash SHAs and the old timescale limitation; both are primary-owned and
  must be refreshed by the primary after this phase.
- `verification/phase-2.md` and `integrated.md` describe the historical
  wall-clock timer behavior. They were left as phase records rather than
  rewritten.
- The dev log is capped and per room, but a joined player in a dev room can
  still command; no rate limit was added (unchanged debt).
- `boss` remains `unsupported` until M2.

## Deviations

1. **Existing timing tests were re-expressed in simulation time.** The brief
   allowed edits only where a test constructs `WorldState`, but tests such as
   the Cinder fuse and projectile expiry passed absolute wall `nowMs` values
   that no longer drive deadlines. Their assertions were shifted to the
   simulation clock with the same damage, radius, and cadence expectations;
   nothing was weakened or deleted.
2. **Dev attempt logging now requires a room.** Parse failures for a joined
   socket are still attributed to its room, but a frame from a socket with no
   room (including `not_joined`) is not written to any transcript because there
   is no room log to own it. No test or product acceptance criterion relied on
   the old global attribution.
3. **`plan.md` and `integrated.md` were not edited.** The phase brief and the
   primary's ownership rules exclude them; F5's edits are limited to
   `verification/phase-5.md` and this file.

## Primary verification

Independent re-run at the R1 head (before squash):

| Command | Result |
| --- | --- |
| `bun run verify` | exit 0: 119 files typechecked, oxlint clean, 138 files formatted, 52 files / 642 tests, client 893 modules (446.29 kB), server 162.12 kB |
| `bun run test:integration` | exit 0: 10 files / 86 tests |
| `bun run test:coverage` | exit 0: 95.23% statements / 89.51% branches / 97.51% functions / 95.13% lines; `server/src/dev.ts` 94.18% lines |
| Focused AC-3 test, 5 consecutive runs | all exit 0 (`1 passed | 18 skipped`) |

Review of the fixes: `stepWorld` now advances `simTimeMs` only by the
already-scaled `dtMs`, and every enemy/contact/fuse/projectile/field deadline
reads and writes that clock, so pause freezes deadlines and timescale scales
them. Hit-rate limiting intentionally stays on wall time. Per-room `DevLog`
creation and sweep cleanup are correct. The client `failPending` path rejects
in-flight requests and records one disabled line without changing the server's
error text. No assertions were skipped or weakened; the re-expressed timing
tests keep their original damage/radius/cadence expectations.
