# Phase 3 — Shade Simulation

- **Track:** 20261202-m1-combat-core — M1a: Combat Core
- **Phase:** 3 — Shade Simulation
- **Date:** 2026-12-02
- **Branch:** `feat/20261202-m1-combat-core`
- **Base commit:** `78eb7f3` (Phase 3 marked in progress)
- **Head commit:** `753ee3b`
- **Result:** verified

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Verification | `bun run verify` | 0 | Typecheck clean (47 files), oxlint clean, 64 files formatted, 234 tests in 13 files, client 766 modules / 309.61 kB, server 113.19 KB |
| Integration | `bun run test:integration` | 0 | 4 files, 54 tests passed (rooms, room manager, combat state, shades) |

Detail from `bun run verify`:

- `bun check -b` — no type errors in 47 files across 1 project.
- `bun lint` — `oxlint` clean, no warnings.
- `bun fmt --check` — all 64 files formatted.
- `bun run test` — 13 files, 234 tests passed (Phase 2: 10 files / 204 tests).
- `bun run build` — Vite client 766 modules, Bun server bundle 113.19 KB.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-1 | Two clients in one room receive the same fire HP and the same enemy IDs within 3 seconds of joining | `tests/integration/shades.test.ts` "reports the same enemies to both clients on the same tick (AC-1)": both clients join one room, the second waits up to 3 s for a snapshot with `players.length === 2 && enemies.length > 0`, the first waits for the same `tick`, then `firstSnapshot.enemies` must `toEqual` `secondSnapshot.enemies` (same id, kind, x, y, hp). The same test asserts `fireHp === 100`, `fireMaxHp === 100`, `ended === false`. "stays quiet before a join, then spawns the opening pack" shows the empty-room baseline (`enemies: []`) and three Shades of kind 1 / hp 24 after the join | Verified |
| AC-2 | Three pistol hits (8 damage each) remove a 24 HP Shade, and the killer's kill count increments | Setup verified only: `tests/integration/shades.test.ts` observes Shades with `kind: 1` and `hp: 24` (the content `SHADE.hp`); `server/src/sim/world.ts` exposes `killEnemy` and `tests/unit/shade.test.ts` "respawns a killed Shade eight seconds after its death" covers removal, idempotence, and the respawn queue. Hit reports (`hit`) and `recordKill` wiring remain Phase 4, as the brief requires; `killEnemy` is not reachable over the wire | Setup verified; damage/kill gate deferred to Phase 4 |
| AC-5 | A Shade that reaches the fire reduces its HP at 4 per second, and the room ends with an ended overlay when it reaches 0 | `tests/unit/shade.test.ts` "deals four fire damage per second while adjacent, then clears at zero": a Shade 20 px from the fire loses exactly 4 HP over 1 s of 50 ms `stepWorld` calls (100 → 96); a second pass sets `fireHp = 0.1` and asserts `fireHp === 0`, `world.ended === true`, and `world.enemies.length === 0`. "closes the distance to an open-arena target within one second" and "routes around an obstacle without entering it" cover approach; "freezes an empty room rather than letting the fire die" covers the empty-room guard. The client ended overlay is M0 behavior already exercised by `tests/integration/combat-state.test.ts` | Verified server-side; overlay is existing client behavior |

## Evidence paths

- `shared/src/protocol.ts` — `MESSAGE_TAG.enemyContact = 12`, `EnemyContactMessage`, added to `ServerMessage` only; `PROTOCOL_VERSION` stays 2.
- `shared/src/codec.ts` — 18-byte payload (`u16` enemyId, four `f32`), encode/decode with uint16, finite, and non-negative validation.
- `client/src/net/connection.ts` — exhaustive `case 'enemyContact'` that ignores the frame until Phase 5.
- `server/src/sim/flow-field.ts` — new pure `GRID_SIZE = 16`, `FLOW_UNREACHABLE = 0xffff`, `buildFlowField`, `sampleDirection`.
- `server/src/sim/world.ts` — `EnemyState`, `EnemyContactEvent`, `ChaseablePlayer`; `INITIAL_SHADES`, `MAX_SHADES`, `SPAWN_INTERVAL_MS`, `FIELD_INTERVAL_MS`, `SPAWN_MIN_PLAYER_DISTANCE_PX`, `FIRE_DAMAGE_RANGE_PX`, `FIRE_DAMAGE_PER_SECOND`, `CONTACT_RADIUS_PX`; `spawnShade`, `startCombat`, `killEnemy`, `stepWorld`; extended `WorldState` and `createWorld(random)`.
- `server/src/server.ts` — `startCombat` after `ensurePlayer`, 50 ms `stepWorld` call, `enemyContact` broadcast, enemy snapshots, ended-room clearing.
- `tests/unit/flow-field.test.ts` — open field, detour, blocked cell, target inside a wall, fully blocked arena, arena edges, unit length.
- `tests/unit/shade.test.ts` — spawn count/cap/ramp, spawn legality and player distance, downed retarget, open-field and obstacle routing, fire gnaw, contact cadence, ended/empty rooms.
- `tests/unit/protocol.test.ts` — tag 12 / 18-byte frame, round trip, truncated frame, non-finite, negative radius/damage, encode rejections.
- `tests/integration/shades.test.ts` — two-client enemy equality (AC-1), fire fields, empty-room quiet, enemy movement over ticks.

## Deviations

| File | Reason |
|---|---|
| `server/src/server.ts` | Not listed in the phase Touches, but the brief's "server.ts" section requires `startCombat` on join, the tick `stepWorld` call, contact broadcast, and enemy snapshots. Smallest necessary change; no unrelated edits |
| `server/src/sim/world.ts` | `MAX_SHADES = 6` as a literal rather than aliasing `MAX_ENEMIES` (8). The brief says "MAX_SHADES = MAX_ENEMIES (6 usable)"; `MAX_ENEMIES` is 8 for the wire/snapshot cap, so the Shade cap is the content-usable 6 |
| `bun fmt` run | The five files written by hand (`server.ts`, `flow-field.ts`, `world.ts`, `flow-field.test.ts`, `shades.test.ts`) needed formatter-normalized wrapping; no semantic change |

## Notes

- Task commits landed in dependency order: P3.T1/T3/T4 sim in `d4fa8f5`, P3.T2 flow field in `1b6ee67`, the wire tag in `e8d27cb`, tick wiring and P3.T5 integration coverage in `753ee3b`. Tests for a layer ship in the same commit as that layer's code.
- `stepWorld` returns `[]` for an ended room after clearing `enemies` once, and for an empty room, so the fire cannot die while nobody is present.
- Fields are rebuilt every 200 ms for each targetable player plus `'fire'`; enemy movement uses `SHADE.speed * dtMs / 1000` resolved by `resolveCircleObstacles` at `SHADE.radius`.
- Contact events fire at most once per 500 ms per enemy, carry `radius: 16` and `damage: SHADE.contactDamage` (10), and are encoded once per frame in the tick; encode/send failures are guarded like snapshots.
- `killEnemy` is exported and unit-tested but not wired to any message; Phase 4 owns `hit` reports.
- No changes to `content/**`, `server/src/rooms.ts`, `client/src/main.ts`, renderers, `PROTOCOL_VERSION` (2), or existing message layouts. `client/src/net/connection.ts` only gained the exhaustive ignore case.
- Working tree clean except `.conductor/` at handoff. `.conductor/` is untracked run state and is left in place per the brief.

## Primary verification

Run by the primary at `83bb6de` after a clean-tree check (only untracked `.conductor/`):

| Command | Exit | Observed |
|---|---|---|
| `bun run verify` | 0 | 47 files typechecked, oxlint clean, 64 files formatted, 234 tests in 13 files, client 766 modules / 309.61 kB, server 113.19 kB |
| `bun run test:integration` | 0 | 4 files, 54 tests (rooms, room manager, combat state, shades) |

Diff audit `78eb7f3..83bb6de`: 11 files, +1309/−7. Files are the five brief targets plus `server/src/server.ts`, the two unit suites, `shades.test.ts`, and the evidence file; no `content/**`, `rooms.ts`, `client/src/main.ts`, renderer, or plan edits.

AC review: AC-1 is proven by `shades.test.ts` (both clients, same tick, identical enemy arrays, fire 100). AC-5 is proven server-side by the 4 HP/s gnaw test and the zero-fire clear. AC-2 remains setup-only (kind 1, hp 24, `killEnemy` + respawn unit test) because hit reports are Phase 4 by design.

Accepted deviations: `server.ts` integration is required by the brief's server section, and `MAX_SHADES = 6` is the content-usable cap (`MAX_ENEMIES = 8` stays the wire cap). The literal is correct despite the brief's misleading alias wording; no change.

