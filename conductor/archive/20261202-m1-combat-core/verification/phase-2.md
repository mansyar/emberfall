# Phase 2 — Server Fire, Player HP, and Room End

- **Track:** 20261202-m1-combat-core — M1a: Combat Core
- **Phase:** 2 — Server Fire, Player HP, and Room End
- **Date:** 2026-12-02
- **Branch:** `feat/20261202-m1-combat-core`
- **Base commit:** `5c48531` (Phase 2 marked in progress)
- **Head commit:** `23693c6`
- **Result:** verified

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Setup | `bun install` | 0 | Lockfile updated for the new `@emberfall/content` server dependency; 79 installs across 140 packages, no package changes |
| Typecheck | `bun check -b` | 0 | No type errors in 43 files across 1 project |
| Lint | `bun lint` | 0 | `oxlint` clean |
| Format | `bun fmt --check` | 0 | All 60 files formatted |
| Unit + integration | `bun run test` | 0 | 10 files, 204 tests passed (was 8 files / 174 tests in Phase 1) |
| Build | `bun run build` | 0 | Vite client 766 modules, Bun server bundle 107.80 KB |
| Verification | `bun run verify` | 0 | Typecheck → lint → format → unit → build all green (re-run on `23693c6`) |
| Integration | `bun run test:integration` | 0 | 3 files, 51 tests passed (rooms, room manager, combat state) |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-1 | Two clients in one room receive the same fire HP and the same enemy IDs within 3 seconds of joining | `tests/integration/combat-state.test.ts`: "relays a reported HP of 60 in the next snapshot" joins two clients, then observes `fireHp: 100`, `fireMaxHp: 100`, `ended: false`, and the shared per-player HP in snapshots; "starts with a full fire and the room running" asserts the fire/player defaults. Enemy IDs remain `enemies: []` until Phase 3, as the brief requires | Advanced (server fire/player fields verified); enemy IDs deferred to Phase 3 |
| AC-4 | An obstacle stops a walking player, a dashing player, and a pistol projectile; a player cannot leave the arena bounds | `tests/unit/world.test.ts`: "stops a walking player at the campsite wall" (y resolves to `100 − 6 = 94`), "resolves a report from inside an obstacle to the nearest face", "clamps a position outside the arena to the player inset" (`6, 714`). `tests/integration/combat-state.test.ts`: server returns `1274, 6` for `(5000, −500)` and `270, 94` for a point inside the wall. Dash and projectile blocking reuse the Phase 1 shared resolver (`tests/unit/geometry.test.ts`) | Verified at runtime for reported player movement; dash/projectile runtime wiring lands in Phases 3–5 |
| AC-5 | A Shade that reaches the fire reduces its HP at 4 per second, and the room ends with an ended overlay when it reaches 0 | `tests/unit/world.test.ts`: `damageFire` subtracts 30/70 exactly, clamps at 0, ends once, ignores later or non-finite/negative damage; `evaluateEnd` ends when every player is downed, ends when the fire is out, never ends an empty room, and never returns to running. `tests/integration/combat-state.test.ts`: "ends once when every player is downed and stays ended" observes `ended: true` and a later snapshot still ended; fire starts at `100/100` | Verified at unit and room level; the Shade damage source is Phase 3 |

## Evidence paths

- `server/src/sim/world.ts` — `PLAYER_RADIUS_PX`, `PlayerCombatState`, `WorldState`, `createWorld`, `ensurePlayer`, `removePlayer`, `applyReport`, `damageFire`, `isTargetable`, `evaluateEnd`, `recordKill`
- `server/src/server.ts` — per-room `worlds` map, world creation on room creation and `ensurePlayer` on join, collision-resolved state reports, world-backed snapshots, disconnect cleanup, end evaluation, sweep cleanup
- `server/package.json`, `bun.lock` — `@emberfall/content` workspace dependency
- `tests/unit/world.test.ts` — new unit suite (approved deviation)
- `tests/integration/combat-state.test.ts` — live-server HP, downed, collision, fire, and end tests
- `tests/integration/rooms.test.ts` — existing state-relay test now reports an in-bounds `y`

## Deviations

| File | Reason |
|---|---|
| `tests/unit/world.test.ts` | Approved by the brief: the plan listed only integration tests, but the pure simulation module needs unit coverage |
| `server/package.json`, `bun.lock` | Required by the brief: `@emberfall/content` added to the server workspace as `workspace:*`; `bun install` saved the lockfile (CI installs with `--frozen-lockfile`) |
| `tests/integration/rooms.test.ts` | The existing state-relay test sent `y: -8.25`; the server now clamps reported positions, so it reports `y: 240.25` and stays in bounds. No wire or protocol change |

## Notes

- Task commits landed in dependency order: P2.T1 (`108e075`), P2.T2 (`8a2fa84`), P2.T4 (`ec3aa1c`), P2.T3 (`ba9e700`), P2.T5 (`23693c6`). P2.T4 precedes P2.T3 because the server calls `evaluateEnd` as soon as it is wired.
- `damageFire` is not reachable over the wire in this phase; no message calls it, and no fire damage source exists until Phase 3. The smoke/integration path cannot reduce fire HP.
- `enemies` stays `[]`; no spawning or targeting runs yet. `isTargetable` is the Phase 3 retarget hook and is unit-tested.
- Ended rooms keep ticking and still accept `state` reports; `ended` never returns to false. An empty room does not end itself and stays rejoinable until the 10-minute sweep.
- No changes to `shared/**`, `content/**`, `server/src/rooms.ts`, `client/**`, the protocol version (still 2), or message tags.
- `vitest.config.ts` still scopes coverage to `shared/src/**`, `server/src/rooms.ts`, and `server/src/static.ts`; `server/src/sim/world.ts` is not yet in the coverage include list. The 80% gate is Phase 6 scope and was not lowered.

## Primary verification

Independently re-run by the primary on `5c48531..b2b819f`, working tree clean apart from `.conductor/`.

| Layer | Command | Exit | Result |
|---|---|---|---|
| Verification | `bun run verify` | 0 | 43 files typechecked, oxlint clean, 60 files formatted, 204 tests in 10 files, client 766 modules, server 107.80 KB |
| Integration | `bun run test:integration` | 0 | 3 files, 51 tests passed |

Diff audit: 8 files, +706/−12. All paths sit inside Phase 2 Touches (`server/src/sim/**`, `server/src/server.ts`, `tests/integration/**`) or a reported deviation (`tests/unit/world.test.ts`, `server/package.json`, `bun.lock`). `rooms.ts`, `shared/**`, `content/**`, and `client/**` are untouched; `PROTOCOL_VERSION` stays 2.

Code review:

- `applyReport` clamps HP to `[0, MAX_HP]`, forces `downed` when HP is 0, and resolves position with `resolveCircleObstacles` from the shared module against `CAMPSITE`, so the server cannot store a position inside a wall or outside the arena.
- `evaluateEnd` returns early when already ended, never ends an empty room, and ends when the fire is 0 or every present player is not targetable.
- `handleState` keeps the finite and forged-id guards, writes the resolved position, and evaluates the end after each report; disconnect removes combat state, evaluates the end, and broadcasts.
- Snapshots read fire HP, `ended`, and per-player HP/downed/kills from the world; `enemies` remains `[]` as scoped.
- `damageFire` and `recordKill` are server-side entry points with no wire path yet; both are unit-tested.

Acceptance spot checks: AC-1 server fire/player fields verified and enemy IDs explicitly deferred to Phase 3; AC-4 runtime clamping verified by live-socket tests; AC-5 fire/end verified at unit level, with the Shade damage source deferred to Phase 3. The `rooms.test.ts` expectation change is legitimate: the server now clamps a former out-of-bounds report.
