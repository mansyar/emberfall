# Phase 2 — Server Authority: verification

Track: `20261203-down-revive`
Phase base: `d4c4769eeb4cce628f93e34894faa3234bbc5392`
Branch: `feat/20261203-down-revive`
Date: 2026-12-03

## Commands

| Command | Exit | Result |
|---|---|---|
| `bun run verify` (`bun check -b`, `bun lint`, `bun fmt --check`, `bun run test`, `bun run build`) | 0 | 811 unit/integration tests in 63 files passed; 163 files formatted; client and server builds succeeded |
| `bun run test:integration` | 0 | 92 tests in 11 files passed |

`bun run test:coverage` was not run: it is not named in the phase brief and the coverage
gate applies to new `shared/`/`server/` code, which this phase only consumes.

## Acceptance criteria

| AC | Covers | Evidence | Status |
|---|---|---|---|
| AC-2 | FR-2 | `world.test.ts` → `tickBleedout` "removes one ms per ms outside the firelight" (1,000 → 0 removed 1,000), "removes half speed inside the firelight" (1,000 → 500 removed), "clamps at zero and leaves the player downed"; `bleedout lifecycle` arms 20,000 ms on the down transition; `server.ts` snapshot emits `Math.max(0, Math.round(combat.bleedoutMs))`; integration `revive.test.ts` sees a positive `bleedoutMs` after the down report and 0 after the grant | pass |
| AC-4 | FR-4, NFR-2 | `world.test.ts` → `revivePlayer` grants `Math.floor(maxHp * run.reviveHpPercent)` and every rejection (`alive`, `self`, `no_target`, `target_alive`, `expired`, `phase`, `range`), 32 px boundary accepted, double call grants once; integration `revive.test.ts` proves the valid grant over real sockets plus out-of-range, self, and expired refusals; self-revive guard tests prove a downed player cannot report themselves alive and that the next report after a grant is accepted | pass |
| AC-7 | FR-7 | `world.test.ts` → `tickBleedout` "still wipes the run when every timer expires on one tick"; `evaluateEnd` all-down tests unchanged and still pass | pass |
| AC-8 | FR-8 | `server.ts` `handleHelpPing` requires downed and enforces `pingCooldownMs`; integration `revive.test.ts` observes the ping on both sockets with the server-tracked position and no second ping inside the cooldown; a ping from an up player is ignored | pass |
| AC-12 | FR-12 | `dev-edits.test.ts` → `dev edits: bleedout` sets 5,000 ms and downs, expires at 0 while staying downed, re-arms on `down`, clears on `revive`/`heal`; `dev-inspect.test.ts` help list includes `bleedout` | pass |

## Sim and protocol notes (FR-2, FR-4, FR-7, FR-8, NFR-2)

- `tickBleedout(world, players, dtMs)` runs once per night tick after projectiles and
  contacts, before `checkDefeat`; dawn, pause, unstarted, and ended rooms stay gated by
  the existing `stepWorld` branches.
- `revivePlayer(world, requesterId, targetId, positions)` is the only grant path; the
  client's `state` report can no longer clear `downed`. `endNight` clears `bleedoutMs`
  for dawn revives without changing the 50% dawn HP rule.
- `server.ts` builds positions from `room.players` (server-tracked), sends `revived` only
  to the target socket, and encodes one `reviveBurst` frame for the room.
- Snapshot placeholders replaced with the live `bleedoutMs` and `revives` counters.

## Files changed

- `server/src/sim/world.ts`
- `server/src/server.ts`
- `server/src/dev.ts`
- `tests/unit/world.test.ts`
- `tests/unit/dev-edits.test.ts`
- `tests/unit/dev-inspect.test.ts` (deviation, see below)
- `tests/integration/revive.test.ts` (new)

## Deviations

- `tests/unit/dev-inspect.test.ts`: the help-inventory test asserts the exact dev verb
  list, so adding the brief-mandated `bleedout` verb required one line in the expected
  array. No behavior change beyond the golden list.

## Commits

- `b8b677e` feat(sim): drain bleedout and validate server revives
- `66102e8` feat(server): send revived, revive burst, and help ping frames
- `5510e39` feat(dev): add bleedout command and report bleedout state
- `e0d1ff1` test: cover bleedout drain, revive grants, and help pings

## Rework

Problem: the client sends `state` every heartbeat even while downed, so after a server
grant (or a dawn revive) a report already in flight arrives as `downed: true, hp: 0`.
`applyReport` re-downed the player, armed a fresh 20 s bleedout, and the self-revive
guard then ignored the client's corrective alive report, leaving the player stuck down.

Fix (`server/src/sim/world.ts` only):

- `PlayerCombatState.reviveGraceUntilMs`, initialised to 0 in `ensurePlayer`.
- `REVIVE_STALE_REPORT_GRACE_MS = 1000` with a comment explaining it absorbs a state
  packet sent before the client learned of the revive.
- A successful `revivePlayer` grant and each dawn revive in `endNight` set the grace to
  `world.simTimeMs + 1000`.
- In `applyReport` (inside the non-invulnerable branch) an active grace absorbs a
  `downed` or `hp <= 0` report, leaving `hp`, `downed`, and `bleedoutMs` untouched and
  not arming the bleedout. An alive report, or any report after the grace expires,
  clears the grace and is processed normally, including the self-revive guard.

Tests: unit `stale reports after a revive` (stale down absorbed then alive clears grace
then a real down arms 20 s; down accepted after 1,000 ms; dawn stale down absorbed) and
integration "ignores a down report that was already in flight when the grant landed"
(real sockets: stale down, next snapshot still up at 50%, alive report, then a real down
still works).

Commands after the rework: `bun run verify` exit 0 (815 tests in 63 files, 163 files
formatted, client and server builds OK) and `bun run test:integration` exit 0 (93 tests
in 11 files).

## Primary verification

| Check | Command | Result |
|---|---|---|
| Working tree | `git status --porcelain` | Clean except this evidence file and `.conductor/`; allowed. |
| Files changed | `git diff --name-only d4c4769..HEAD` | 7 files. `tests/unit/dev-inspect.test.ts` is outside Touches but reported: its exact dev-verb inventory needed the new `bleedout` entry. Accepted as the smallest necessary change. |
| Phase gate | `bun run verify` | Exit 0: typecheck 141 files, lint, 163 files formatted, 815 tests in 63 files, client and server builds. |
| Integration | `bun run test:integration` | Exit 0: 93 tests in 11 files. |
| AC-2 | `tests/unit/world.test.ts` bleedout lifecycle + light tests | 1,000 ms out / 500 ms in, clamp at 0, snapshot value, expiry keeps `downed`. |
| AC-4 | `revivePlayer` unit matrix + `tests/integration/revive.test.ts` | 50% grant; alive/self/no-target/target-alive/expired/phase/range rejections; double grant counts once. |
| AC-7 | existing all-down wipe test | Still green. |
| AC-8 | help-ping unit + integration | Downed-only, 2 s cooldown, server position broadcast. |
| AC-12 | `tests/unit/dev-edits.test.ts` | `bleedout 5` arms 5,000 ms and downs; `bleedout 0` expires; revive/heal clear. |
| Rework | `git show 3fb370c` | Grace is set on grant and dawn, absorbed a stale down without re-arming bleedout, and cleared on an alive report or expiry. Unit and real-socket integration tests prove the sequence. |

## Notes

- Docker E2E was not run; Phase 5 owns it.
- This evidence file is intentionally left uncommitted for the primary state commit.
