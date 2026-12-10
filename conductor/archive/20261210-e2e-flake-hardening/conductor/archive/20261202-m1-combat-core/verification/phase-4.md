# Phase 4 — Damage Pipeline

- **Track:** 20261202-m1-combat-core — M1a: Combat Core
- **Phase:** 4 — Damage Pipeline
- **Date:** 2026-12-02
- **Branch:** `feat/20261202-m1-combat-core`
- **Base commit:** `f886292` (Phase 4 marked in progress)
- **Head commit:** `2b3a5fa` (implementation; this evidence file is committed next)
- **Result:** verified

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Verification | `bun run verify` | 0 | Typecheck clean (49 files), oxlint clean, 66 files formatted, 249 tests in 15 files, client 766 modules / 309.61 kB, server 115.57 KB |
| Integration | `bun run test:integration` | 0 | 5 files, 58 tests passed (rooms, room manager, combat state, shades, damage) |

Detail from `bun run verify`:

- `bun check -b` — no type errors in 49 files across 1 project.
- `bun lint` — `oxlint` clean, no warnings.
- `bun fmt --check` — all 66 files formatted.
- `bun run test` — 15 files, 249 tests passed (Phase 3: 13 files / 234 tests; this phase adds 11 unit and 4 integration tests).
- `bun run build` — Vite client 766 modules, Bun server bundle 115.57 KB.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-2 | Three pistol hits (8 damage each) remove a 24 HP Shade, and the killer's kill count increments | `tests/integration/damage.test.ts` "kills a Shade with three hits and counts the kill (AC-2)": two clients join one room, A reports a position 100 px from the first spawned Shade, then sends three `hit` reports (seq 1–3, `PISTOL.damage`, 50 ms apart). The three `hitResult` frames must be `accepted: [true, true, true]`, `enemyHp: [24−8, 24−16, 0]` (from `SHADE.hp` and `PISTOL.damage`), `killed: [false, false, true]`; a later snapshot no longer contains the target and A's `kills === 1`. `tests/unit/damage.test.ts` "applies pistol damage until the Shade dies and counts the kill once" covers the same HP curve and asserts `world.enemies` is empty and `kills` is 1, with a fourth report returning `no_enemy` and no second kill | Verified |
| AC-3 | A hit on a dead enemy, a hit out of pistol range, and the ninth hit within one second are rejected without changing enemy HP | Integration: "rejects a hit on the killed enemy and leaves survivors untouched (AC-3)" kills one Shade, records every surviving enemy's HP, sends a fourth `hit` for the killed id (seq 4, accepted) and asserts `accepted: false`, `enemyHp: 0`, `killed: false`, then a later snapshot shows every survivor's HP unchanged. "rejects a hit from beyond pistol range and leaves HP untouched (AC-3)" places the player at `PISTOL.range + 80` px, waits for a snapshot confirming the reported position and an enemy farther than `PISTOL.range`, and asserts the `hitResult` is `accepted: false` with `enemyHp` equal to the snapshot HP and unchanged on a later tick. Unit: "accepts five hits in a rolling second and rejects the rest" sends nine reports 50 ms apart at a 100 HP Shade, accepts exactly `HIT_RATE_LIMIT` (5), rejects four with `rate`, and leaves HP at `100 − 5 × PISTOL.damage`; "rejects an enemy just outside pistol range and accepts the edge" rejects at `PISTOL.range + 1` and accepts at `PISTOL.range`; "rejects damage above the pistol cap without touching HP" and "rejects zero and non-finite damage without touching HP" leave HP unchanged and record no timestamp; "rejects a downed shooter and an unknown shooter" returns `downed` with unchanged HP | Verified |

## Evidence paths

- `server/src/sim/world.ts` — `HIT_RATE_LIMIT = 5`, `HIT_RATE_WINDOW_MS = 1000`, `HitRejection`, `HitOutcome`; `WorldState.shotSeq` / `hitTimes` and their `createWorld` initialization; `registerShot` (integer `>= 1`, strictly increasing per player, first shot may be any positive value); `acceptHit` with fixed check order `rate → downed → no_enemy → damage → range`, `min(damage, hp)` clamp, idempotent `killEnemy` + `recordKill` on death, and only accepted hits pushed onto the rolling bucket.
- `server/src/server.ts` — `handleShot` ignores unjoined/mismatched panics, missing room/world, ended worlds, and refused sequences; otherwise encodes one `shotEvent` and sends it to every room socket except the sender, with guarded encode/send. `handleHit` resolves the sender's room position from `room.players`, calls `acceptHit(world, playerId, enemyId, damage, from, Date.now())`, and always sends exactly one `hitResult` (`killed: false` on rejection); `shot` and `hit` cases added to the message switch.
- `tests/unit/damage.test.ts` — 11 tests: shot sequences (increasing, first above one, equal/lower/0/negative/fractional/NaN, per-player), full kill and kill count, damage cap and non-finite damage, range edge, the 5-per-second bucket and its window expiry, downed/unknown shooter, unknown enemy `enemyHp: 0`.
- `tests/integration/damage.test.ts` — 4 tests over the real server: AC-2 kill and kill count, shot fanout (B receives the exact `shotEvent`, A receives none within 300 ms), AC-3 dead-enemy rejection with survivors untouched, AC-3 out-of-range rejection with unchanged HP.

## Deviations

| File | Reason |
|---|---|
| `tests/unit/damage.test.ts` | Pre-approved by the brief (same precedent as Phase 2's `world.test.ts`): the plan lists only integration tests, and the pure validator deserves direct unit coverage for the rate, damage, range, and downed branches |
| `bun fmt` run | The hand-written sim, server, and test changes needed formatter-normalized wrapping; no semantic change |

## Notes

- Task commits landed in dependency order: P4.T2/T3 validator in `b401849`, P4.T1 shot fanout plus `hit` wiring in `a1348e7`, P4.T4 integration coverage in `2b3a5fa`, evidence last. T2 and T3 share one validator function, so they share a commit; the unit suite ships with its implementation.
- `registerShot` records no time: the pistol cadence is client-side (GDD §16), and the sequence check is what stops replays. `acceptHit` prunes the bucket on every call, so a player whose last accepted hits aged out can fire again without waiting for a tick.
- Rejections never touch `enemy.hp` and never push a timestamp; `enemyHp` reports current HP, or `0` when the enemy is gone. A rejected `rate` report also reports the current HP rather than `0` (the enemy still exists).
- `stepWorld` clears enemies once when a room ends, so a later `hit` finds `no_enemy`; `handleShot` additionally ignores ended worlds outright.
- No changes to `PROTOCOL_VERSION` (2), protocol layouts, `content/**`, `client/**`, or `rooms.ts`. `PISTOL`/`SHADE` values are read from `@emberfall/content`, not hardcoded.
- Working tree clean except untracked `.conductor/` at handoff.

## Primary verification

Independently rerun on the phase HEAD before squashing (tree clean except `.conductor/`):

| Command | Exit | Result |
|---|---|---|
| `bun run verify` | 0 | `bun check -b` 49 files no errors; oxlint clean; 66 files formatted; Vitest 15 files / 249 tests passed; client 766 modules (309.61 kB); server 115.57 kB |
| `bun run test:integration` | 0 | 5 files / 58 tests passed |

Diff `f886292..HEAD` was 5 files (+821/-1): `server/src/server.ts`, `server/src/sim/world.ts`, `tests/unit/damage.test.ts`, `tests/integration/damage.test.ts`, and this evidence file. It matched the Touches (plus the pre-approved unit test) with no protocol, content, client, or `rooms.ts` change.

Code review of `acceptHit`: the check order is rate -> downed -> no_enemy -> damage -> range; rejections never mutate `enemy.hp` and never push a timestamp; accepted damage is clamped by `min(damage, hp)`; death calls idempotent `killEnemy` then `recordKill`. `handleShot` ignores unjoined, mismatched, ended, and replayed sequences, and fans out one `shotEvent` to every socket except the sender. `handleHit` always answers exactly one `hitResult`, with `killed: false` on rejection.

AC-2 is proven by `tests/integration/damage.test.ts:128` (three accepted 8-damage hits on a 24 HP Shade, kill count 1). AC-3 is proven by the dead-enemy and out-of-range integration cases plus the unit rate/sequence/damage cases. AC-4/AC-8 are Phase 5; AC-9 is Phase 6.
