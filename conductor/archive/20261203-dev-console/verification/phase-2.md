# Phase 2 Evidence — Progression and Time Control

| Field | Value |
| --- | --- |
| Track | `20261203-dev-console` |
| Phase | 2 |
| Date | 2026-12-03 |
| Branch | `chore/20261203-dev-console` |
| Base | `bdc1a1522605571c47ed9e8a6ce366be3ac71730` |
| Code head | `d8be30d468c2bca4036efc6c720db3686a1b4681` |
| Result | verified |

## Verification

Run on Windows as two commands, per the brief.

| Command | Exit | Result |
| --- | --- | --- |
| `bun run verify` | 0 | typecheck 106 files; oxlint clean; 124 files formatted; 46 test files / 549 tests passed; client + server build |
| `bun run test:integration` | 0 | 10 test files / 77 tests passed |

The first `bun run verify` run failed only on `bun fmt --check` (3 files). `bun fmt`
was run, then the full command above passed; no test or type change was needed.

## AC-3 evidence

`night`, `skip`, `phase`, `clock`, `pause`, and `timescale` all run through the
real world transitions, and the effect is observed by every client in the room:

- `tests/unit/dev-progression.test.ts` — `night 5` establishes night 5 (night
  timer, pulse timer, light radius, cleared enemies/spawn queue/projectiles/
  dropped embers, reset carried points and offers) while keeping loadouts, HP,
  kills, embers, tags, and banked picks, and refusing out-of-range/invalid/ended
  input without mutation. `skip` enters dawn from a night, advances dawn into the
  next night, and ends the run in victory at the last dawn. `phase` forces dawn
  and night, is a no-op in the same phase, and rejects unknown words. `clock`
  sets the active timer from fractional seconds (3.5 → 3500 ms), accepts 0, and
  rejects negative, over-range, non-numeric, and missing values. `pause` toggles
  and is reported by `state`; `timescale` accepts 0.25 and 4 and rejects 0.24,
  4.01, and non-numeric input. `help` lists all six verbs.
- `tests/integration/dev-console.test.ts` — two joined clients both receive a
  snapshot at night 4 after client A runs `night 4`, and A's `devResult`
  acknowledges within 250 ms. `pause on` followed by `timescale 0.5` is reported
  by `state` while later snapshots keep arriving with a frozen timer. `skip`
  produces a dawn snapshot and `phase night` returns to night 2. `clock 1`
  shortens the snapshot timer to at most 1000 ms. The production gate still
  rejects text frames when `DEV_TOOLS` is unset.

## What changed

- `server/src/sim/world.ts` — added `paused` and `timeScale` to `WorldState`,
  initialized them in `createWorld`, added `jumpToNight`, and made `stepWorld`
  return early while paused (without changing the ended-room clearing path).
- `server/src/dev.ts` — added the six progression verbs with strict token
  parsing and no mutation before validation, plus `paused`/`timeScale` in
  `state` and the new entries in the `help` table.
- `server/src/server.ts` — skips the pre-dawn auto-pick while paused and scales
  the simulation step by `world.timeScale`; `nowMs` stays wall-clock and the
  tick interval is unchanged.
- `tests/unit/dev-progression.test.ts` — new unit coverage.
- `tests/integration/dev-console.test.ts` — new progression integration tests.

No changes to `shared/`, `content/`, `client/`, the binary codec, the snapshot
layout, or `PROTOCOL_VERSION`. No new dependencies. No persistence (NFR-7).
Every accepted/rejected command is recorded once by the Phase 1 transport.

## Deviations

- `tests/unit/dev-inspect.test.ts` (outside the brief's Touches) — the existing
  `help` test asserted the exact verb list, so it was extended with the six new
  verbs. No behavior changed; the assertion is the only edit.

## Notes

- Pausing during a live night is legal; snapshots continue broadcasting while
  `stepWorld` holds the clock and entities still.
- `jumpToNight` establishes a real night state (the ordinary simulation then
  advances it) rather than a display-only flag, so clients see the same state a
  real run reaches.

## Primary verification

Re-run independently at the phase head after the loadout-broadcast fix:

| Command | Result |
| --- | --- |
| `bun run verify` | exit 0 - 106 files typechecked, oxlint clean, 124 files formatted, 46 test files / 549 tests, client and server builds |
| `bun run test:integration` | exit 0 - 10 files / 77 tests |

Diff audit: `bdc1a15..HEAD` changed only `server/src/dev.ts`,
`server/src/server.ts`, `server/src/sim/world.ts`,
`tests/unit/dev-progression.test.ts`, `tests/unit/dev-inspect.test.ts`,
`tests/integration/dev-console.test.ts`, and this evidence file. All commits
were reported by the phase agent; no merge or user commit was present.

Primary fix: `skip` and `phase` can leave dawn through `autoPickPending` without
the normal tick's `sendRoomLoadouts`, which left the client showing the pre-pick
build. `handleDevText` now pushes room loadouts after a successful `skip` or
`phase`, and the integration test waits for the non-empty loadout frame after
`phase night`. Re-verified with the commands above.

AC-3: two clients observed night 4 in the same snapshot, and pause/timescale
changes appeared in `state` while snapshots kept arriving. AC-9 regression
coverage stayed green. FR-5 is implemented end to end.
