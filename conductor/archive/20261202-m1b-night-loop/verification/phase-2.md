# Phase 2 Verification — Night Clock and Pressure Spawning

| Field | Value |
|---|---|
| Track | `20261202-m1b-night-loop` |
| Phase | 2 — Night Clock and Pressure Spawning |
| Date | 2026-12-02 |
| Branch | `feat/20261202-m1b-night-loop` |
| Base | `a0c548f` |
| Head | `dccf5d5` |
| Result | **verified** — `bun run verify` and `bun run test:integration` both exit 0 |

## Goal

The room simulation advances through the ten-night table on a timer, spawns scaled
pressure from each night's threat points, runs all five trash behaviours (chase,
charger, ranged), applies fire damage from the right sources, and ends in defeat or
victory. Client rendering, dawn offers, embers, and loadout effects stay out of scope;
the snapshot only carries the neutral fields the protocol already defines.

## Commits

| Task | Commit | Summary |
|---|---|---|
| P2.T1–P2.T4 | `47f1461` | `feat(server): simulate nights, pressure pulses, and trash behaviours` |
| P2.T5 | `9a83d8c` | `test(server): cover night clock, pressure, behaviours, and the shared loop` |
| cleanup | `dccf5d5` | `refactor(server): drop the unused Shade spawn wrapper and start time` |

P2.T1–P2.T4 share one commit because all four land in the same two files
(`server/src/sim/world.ts`, `server/src/server.ts`); splitting them would leave
partially working clocks. P2.T5 is the unit and integration suite, and the cleanup
removes an M1a-only wrapper and parameter the new spawn API made dead.

Diff against `a0c548f`: 12 files, +1737 / −234 (see `git diff --stat a0c548f`),
limited to `server/src/**`, `tests/unit/**`, `tests/integration/**`, and this file.

## Commands

| Command | Exit | Notes |
|---|---|---|
| `bun check -b` | 0 | no type errors in 81 files |
| `bun lint` (`oxlint`) | 0 | clean, no warnings |
| `bun fmt --check` | 0 | all 98 files formatted |
| `bun run test` (`vitest run`) | 0 | 31 files, 410 tests passed |
| `bun run build` | 0 | Vite client 881 modules; server bundle 131.90 kB |
| `bun run verify` | **0** | typecheck → lint → format → unit → build |
| `bun run test:coverage` | 0 | statements 96.48 %, branches 90.82 %, functions 98.13 %, lines 96.40 %; `server/src/sim/world.ts` 92.80 / 84.55 / 98.11 / 92.63 (gate 80 %) |
| `bun run test:integration` | **0** | 7 files, 62 tests passed |

## Acceptance criteria notes

- **AC-1 (shared night state):** `tests/integration/night-loop.test.ts` runs the real
  server through `tests/integration/night-entry.ts` (400 ms nights, 300 ms dawn), puts
  two clients in one room, and proves both see the same night and phase, that the
  active timer agrees within one second at dawn, that the field is empty at dawn, and
  that both advance to night 2 with the light at 160 − 5 px. In-process,
  `tests/unit/night.test.ts` proves night 1 starts once with five Swarmlings and one
  Shade, dawn heals +15 clamped, revives at 50 % HP, shrinks the light 5 px (floor
  40), dawn expiry starts the next night, the last dawn is victory, fire death and a
  full roster wipe are defeat exactly once with the right phase, and an empty roster
  freezes both clocks.
- **AC-3 (pressure scaling):** `tests/unit/pressure.test.ts` proves a 4-point pulse
  buys two Shades, carried points are spent first, `capCarriedPoints` holds the 20
  point cap, 40 live enemies queue the pulse and free capacity drains it one kind at a
  time, `firstNight` gates Cinder (3) and Brute (4), four players get seven points (4
  spawns vs 2), and spawn HP is exactly
  `hp × (1 + 0.185 × (night − 1)) × (1 + 0.5 × (players − 1))`. One seed replays the
  same spawn sequence and a different seed does not.
- **AC-4 (roster and fire):** `tests/unit/behaviors.test.ts` proves a Cinder lights a
  1.2 s fuse within 20 px of the fire, detonates for 20 fire damage with a 48 px
  contact, and never detonates when killed first; the Spitter lobs an 8-damage glob
  that emits a 4 px contact and leaves the fire untouched; Shade gnaws 5/s and Brute
  15/s while Swarmling and Spitter do nothing; contacts use each kind's own radius,
  damage, and cooldown; the tick caps at 64 contacts; globs die on obstacles, walls,
  and expiry. Night 1 spends no pulse points and the tutorial roster covers Swarmling,
  Shade, Cinder, Spitter, and Brute across the table.
- **Snapshot wiring:** `server/src/server.ts` now reports the world's `night`,
  `phase`, `remainingMs` (`ceil` of the active clock), `lightRadius`, and
  `projectiles` (`id`, `x`, `y`, `radius`). `embers` and per-player `embers`/`tag`
  remain neutral placeholders, and defeat and victory both set `ended` with `phase`
  distinguishing them.

## Deviations

- P2.T1–P2.T4 are one commit because the night clock, allocator, behaviours, and
  snapshot wiring are interleaved in `server/src/sim/world.ts`; a partial commit
  would not compile or pass the night suite.
- The cleanup commit is green at head; `9a83d8c` alone calls the pre-cleanup
  `startCombat(world, players, 0)` signature, so the sequence is buildable at
  `dccf5d5`, not at that intermediate point.
- `tests/integration/helpers.ts` gained a defaulted `entry` argument so the night-loop
  fixture can reuse the production harness. `tests/integration/night-entry.ts` is a
  test-only entry point under the allowed `tests/integration/**` path.
- `tests/unit/shade.test.ts` now asserts the Shade's own `fireDamage` (5/s) instead of
  the M1a `FIRE_DAMAGE_PER_SECOND` (4/s), because per-kind fire rates are the phase's
  point; all other M1a movement, obstacle, contact, defeat, and empty-room cases are
  unchanged in intent. Its spawn/respawn cases became the night-one tutorial,
  final-death, and per-kind scaling cases.
- `tests/unit/damage.test.ts` only gained the three new `EnemyState` fields.
- No protocol, content, client, shared, plan, metadata, spec, or docs file changed. No
  dependency or lockfile change. `Math.random` is still absent from the simulation;
  every choice uses `world.random`.

## Primary verification

Independently re-run at head `8a009b6`, base `a0c548f`, working tree clean except
untracked `.conductor/`.

| Check | Result |
| --- | --- |
| `bun run verify` | exit 0 — 81 files typechecked, oxlint clean, 98 formatted, 31 test files / 410 tests, client 422.17 kB + server 131.90 kB builds |
| `bun run test:integration` | exit 0 — 7 files / 62 tests in 6.04 s |
| Diff audit | 13 files, +1843/−234; only `server/src/sim/world.ts`, `server/src/server.ts`, the named unit suites, the integration harness/fixtures, and this evidence; no protocol, content, client, or shared change |
| Commit audit | `47f1461`, `9a83d8c`, `dccf5d5`, `8a009b6` — all reported by the phase agent, no merges or user commits |

Code review of `world.ts` at this head: `endNight` clears enemies, queue, and
projectiles, heals the fire, revives downed players at 50%, shrinks the light, and
enters a dawn phase for `RUN.dawnDurationMs`; `startNextNight` advances or ends in
victory after night 10; `checkDefeat` ends once on fire 0 or an all-down roster and
never during dawn; `stepWorld` freezes on an empty/unstarted room, spends pulses on
a 5 s cadence with a 40-enemy drain cap, gnaws the fire only for non-chargers with
`fireDamage > 0`, steps globs against walls/obstacles/players, and caps contacts at
64. `server.ts` reports the live clock (`ceil` of night or dawn), light radius,
projectiles, and per-enemy HP from the world. AC-1, AC-3, and AC-4 are met at the
server level; AC-2/AC-5/AC-6 belong to later phases.

Accepted deviations: the combined T1–T4 commit (interleaved code), the test-only
`night-entry.ts` fixture and defaulted harness entry, per-kind Shade fire damage
(5/s per spec FR-4), and the removal of the dead M1a `spawnShade` wrapper.
