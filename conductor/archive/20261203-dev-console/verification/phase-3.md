# Phase 3 Verification — Entity, Player, Loadout, and World Edits

| Field | Value |
|---|---|
| Track | `20261203-dev-console` |
| Phase | 3 — Entity, Player, Loadout, and World Edits |
| Date | 2026-12-03 |
| Branch | `chore/20261203-dev-console` |
| Base | `d150a26` |
| Head | `0276a21` |
| Result | verified |

## Goal

Expose entity, player, loadout, and world edit verbs through the real server simulation, with
strict argument validation, no second simulation, no `eval`, and protocol v3 unchanged.

## Commits

- `1f640a8` feat(sim): add spawn-at, clear, collision toggle and restart helpers
- `6c69283` feat(dev): add entity, player, loadout and world edit verbs
- `c5aca44` test(dev): cover edit verbs in unit and integration suites

## Files changed

- `server/src/sim/world.ts`
- `server/src/dev.ts`
- `server/src/server.ts`
- `tests/unit/dev-edits.test.ts` (new)
- `tests/unit/dev-inspect.test.ts`
- `tests/integration/dev-console.test.ts`

## Command outcomes

| Command | Exit | Result |
|---|---|---|
| `bun run verify` | 0 | typecheck, lint, format check pass; 47 test files / 598 tests pass; client and server builds pass |
| `bun run test:integration` | 0 | 10 test files / 83 tests pass |

The unit suite (`bun run test` inside `verify`) reports 598 tests, up from 549 with 49 new
unit tests. The integration suite reports 83 tests, up from 77 with 6 new tests.

## Requirements evidence

| Requirement | Evidence |
|---|---|
| FR-6 `spawn`, `spawnAt`, `clear`, `boss`, `set` edit live entities through real sim; boss fails cleanly until M2 | `tests/unit/dev-edits.test.ts` covers spawn by id and numeric kind, case-insensitive ids, count bounds, `MAX_ENEMIES` stop with reported skipped count, exact `spawnAt` placement and scaling, out-of-arena and obstacle rejection, player overlap, cap error, clear keeps dropped embers and fire, boss `unsupported` with no spawn, and `set` for player/enemy/fire allowlists and bounds. Integration `dev console entity edits (AC-4)` shows spawn, spawnAt, set hp 0, and clear on two clients and in snapshots. |
| FR-7 player verbs edit caller or named/id target | `tests/unit/dev-edits.test.ts` covers `heal`, `down`, `revive`, `hp`, `teleport`, and `invuln` against caller, exact id, case-insensitive display name, and ambiguous name rejection. Integration `dev console player edits (AC-5)` verifies teleport/down/revive/hp in snapshots and the invulnerability dev event. |
| FR-8 `card`, `clearCards`, `embers` respect stack and carry limits | Unit tests cover adding a card, updating tag, refusing an unknown card, refusing a maxed card, clearing loadout/offer/picks/ready while retaining banked picks, and the ember carry cap. Integration verifies the loadout frame after `card` and after `clearCards`. |
| FR-9 `collision` toggles obstacle resolution and is recorded in state | Unit test shows a position inside an obstacle resolves while collision is on and is accepted while off; `state` reports `collisionEnabled`. Integration `dev console collision and restart (AC-7)` crosses an obstacle with collision off and is blocked with it on. |
| FR-10 `seed`/`restart` deterministic, seed visible in state | Unit tests confirm `seed` replaces the RNG (matching `createRng(seedFromString(...))`) and that restart resets night, fire, entities, loadouts, pause, timescale, and collision override while preserving room membership. `state` reports `seed`. Integration verifies restart resets night 1, seed, and loadouts for connected sockets. |
| AC-4 entity edits | Integration entity test above. |
| AC-5 player edits visible in snapshots | Integration player test above. |
| AC-6 loadout and embers | Integration loadout frame test; unit card/embers tests. |
| AC-7 collision, seed, restart deterministic and in state | Unit and integration tests above. |
| AC-9 errors without stopping tick | Every new verb returns one `devResult` with an error code and the server keeps broadcasting; unit validation matrix covers invalid kind, count, arity, bounds, targets, and limits. |
| AC-10 two clients | Entity, loadout, player, and restart integration tests read the same effects from both sockets. |
| Production gate unchanged | Existing production gate integration test still expects `protocol_error` / "Frames must be binary." with `DEV_TOOLS` unset. |

## Deviations

None. All edits are inside the brief's Touches.

## Known limits

- Live-room snapshots advance at 20 Hz and night spawn timers keep adding enemies, so
  integration assertions use ids and lower bounds rather than exact live counts.
- `spawnAt` positions are asserted in unit tests; the integration check tolerates one tick of
  enemy movement.

## Primary verification

Independent rerun on 2026-12-03 at `0276a21`, after inspecting the full diff
`d150a26..0276a21` (7 files, +2160/-54; only Touches plus this evidence file):

| Command | Exit | Result |
|---|---|---|
| `bun run verify` | 0 | 107 files typechecked, oxlint clean, 125 files formatted, 47 test files / 598 tests, client 887 modules (438.05 kB), server 161.67 kB |
| `bun run test:integration` | 0 | 10 files / 83 tests |
| `bun run test:coverage` | 0 | 95.47% statements / 89.81% branches / 98.50% functions / 95.36% lines; `server/src/sim/world.ts` 91.08% lines |

Code review confirmed every argument is parsed before mutation; `spawn` and
`spawnAt` share the night/roster scaling path; `restartRun` resets in place and
preserves the room sockets; `applyReport` keeps HP/downed while invulnerable
and clamps to the arena when collision is off; and the invulnerability event
and loadout refreshes are emitted only after a successful command. AC-4 to
AC-7 and AC-9/AC-10 are supported by the named unit and two-client integration
cases. The production gate is unchanged because the text-frame branch still
depends on `DEV_TOOLS=1`.

