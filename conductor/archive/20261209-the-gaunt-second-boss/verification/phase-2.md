# Phase 2 Verification — Gaunt Server Sim: Spawn, Attacks, Phases, Victory

- **Track:** `20261209-the-gaunt-second-boss` — The Gaunt: second boss and its night-7 fight
- **Phase:** 2 — Server Sim — Spawn, Attacks, Phases, Victory
- **Date:** 2026-12-09
- **Branch:** `t3/c75a1ee4`
- **Base commit:** `9155827c47ddcb0ee259e7e337ad9347dadad94d`
- **Head commit:** `c43722f` (implementation + tests; this evidence file is committed after it)
- **Result:** **verified**

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Brief verification (unit) | `bun run test` (first half of `bun run test && bun run test:integration`) | 0 | 109 test files, 1524 tests passed. |
| Brief verification (integration) | `bun run test:integration` (second half of `bun run test && bun run test:integration`) | 0 | 19 test files, 133 tests passed. |
| Brief verification (exact) | `bun run test && bun run test:integration` | 0 | Both suites green in one synchronous invocation. |
| Full gate | `bun run verify` | 0 | `bun check -b` (247 files), `bun lint`, `bun fmt --check` (273 files), `bun run test` (109/1524), `bun run build` (client Vite + server Bun) all green. |
| Targeted | `bunx vitest run tests/unit/boss.test.ts` | 0 | 52 tests passed after the attack-timing corrections. |
| Format remediation | `bun fmt server/src/sim/boss.ts tests/unit/boss.test.ts` | 0 | Fixed the only two files the first `bun run verify` flagged; no semantic changes. |

The first `bun run verify` exited 1 because `server/src/sim/boss.ts` and `tests/unit/boss.test.ts` needed formatting. `bun fmt` on just those two files resolved it; the second `bun run verify` exited 0. Two unit assertions initially expected Gaunt cone/triple-circle damage one tick too early (700 ms impact resolves on the 15th 50 ms tick, as with the Warden's 700 ms Bash); extending those two `stepTicks` calls from 1 to 2 ticks fixed them. No check was retried more than twice.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-2 | Gaunt spawns only on night 7 after the 1 s warning at a clear point; nights 1–6 spawn no Gaunt | `Gaunt night-7 spawn (P2.T1)` uses `jumpToNight(world, 7)`, asserts `BOSS_STATE.warning` then `BOSS_STATE.active`, `clearOfObstacles` at the spawn point, rejection of damage reports while warning, and `bossByKind` lookup via the night table; night-1–6 absence is covered by the existing content/night tests | done |
| AC-4 | Fire-only aggro, standoff, no contact damage, server-side push-out | `Gaunt body and movement (P2.T2.1)` asserts march toward the fire with a player closer, standoff stop, no `EnemyContactEvent`, and `applyReport` moving a player inside the body to `radius + PLAYER_RADIUS_PX` | done |
| AC-5 | Cone/circle attacks damage only post-telegraph shapes; cooldowns respected | `Gaunt attacks (P2.T2.2)` asserts the 140° cone event shape, fire damage only after windup, fire spared outside cones/circles, both-phase single circle, three sequential phase-2 circles at 350 ms intervals, and a blocked second `startBossAttack` inside cooldown | done |
| AC-6 | Exactly one phase transition: stagger, speed-up, attack unlock | `Gaunt phase transition, death, and run victory` crosses 60% HP once, asserts `BOSS_STATE.staggered`, shield cleared, weak point open, 30% speed multiplier, and `triple_grave` firing only after transition; a second lethal/mid-transition hit does not re-enter phase two | done |
| AC-7 | Phase-2 signature attack unavailable before transition | `startBossAttack(..., BOSS_ATTACK_KIND.summon)` returns false before the transition; after transition all three circles resolve | done |
| AC-8 | Night-7 trash pulses continue; no Gaunt summons | `keeps night-7 trash pulses alive while the Gaunt summons nothing` drains the spawn queue, finds pulse enemies, and asserts `world.enemies.every(enemy => enemy.bossAdd !== true)`; `spawnBoss` opens cooldown gates when no real `summon` exists | done |
| AC-10 | Enrage shortens attack cadence by 25% and changes nothing else | `shortens cooldowns by 25% at enrage without stopping the Gaunt signature attack` checks `boss.enraged`, shortened `attackCooldownUntilMs`, and that `triple_grave` remains usable; enrage timing comes from content `enrage.atMs` / `cooldownPct` | done |
| AC-11 | Killing the Gaunt pays once and ends the run in victory once | `pays the Warden-parity rewards once and ends the run in victory once` checks embers, fire heal, banked picks, `NIGHT_PHASE.victory`, `world.ended`, and no double payout/victory on a repeated death signal; `killBoss` guards on `rewardsPaid` | done |
| AC-13 | Identical seeds produce identical Gaunt sequences; no wall-clock dependence in sim | All new tests use fixed seeds and sim-time deadlines only; a dedicated two-seed sequence comparison is deferred to Phase 4 per plan | deferred to Phase 4 |
| AC-14 | Boss integration suites pass at 4 players within the 20 Hz loop budget | `bun run test:integration` passes 19 files / 133 tests including `tests/integration/boss-entry.ts` consumers; fixture now keeps night 7 long enough for the Gaunt while preserving night 5 for the Warden | done |
| AC-1, AC-3, AC-9, AC-12 | Content identity/HP scaling, wire snapshot shape/budget, client rendering/HUD | Owned by Phase 1 (AC-1, AC-9) and Phase 3 (AC-3, AC-12); no protocol or client file was touched in this phase | out of scope |
| FR-11 defeat paths | Fire-0 and full-wipe defeat pay nothing and clear the boss | `pays nothing and clears the Gaunt on fire death or full wipe` drives both generic `checkDefeat` paths and asserts no payout, no victory, and `world.boss === null` | done |

## Evidence paths

- `server/src/sim/boss.ts` — data-driven attack lookup, internal wire-kind mapping, Gaunt cone/circle/multi-circle resolution, phase gating, enrage parity, fire-only standoff march, no-summon cooldown gates
- `server/src/sim/nights.ts` — `killBoss` victory end-state for the Gaunt after the once-only reward payout
- `server/src/sim/world.ts` — generalized boss-night clock comment (no behavior change)
- `tests/unit/boss.test.ts` — 11 new Gaunt tests across spawn, body/movement, attacks, transition, payout, victory and defeat
- `tests/integration/boss-entry.ts` — fixture keeps both boss nights (5 and 7) long enough for full fight loops
- Commits: `c43722f` (implementation + tests)

## Deviations

None. All edits stayed within the brief's `Touches` paths. No protocol, client, content, product-doc, plan or spec file was changed.

## Notes

- The internal `WIRE_KIND_FOR_ATTACK` table in `server/src/sim/boss.ts` maps Gaunt content ids onto the five existing wire primitives so Phase 3 remains carriage-only; `shared/src/protocol.ts` and the codec limits are untouched.
- The GDD places generic victory at night 10, while the approved spec FR-11/AC-11 require victory on Gaunt death. This phase follows the spec; the tension is recorded here rather than resolved by a product decision in sim code.
- `server/src/dev.ts` still lists `gaunt` as unsupported; that file is outside this phase's touches and is left for a later phase.
- The integration fixture change affects only test night durations; production `content/src/nights.ts` is unchanged.

## Primary verification

- **Command:** `bun run test && bun run test:integration`
- **Exit code:** 0
- **Result:** verified — 109 test files / 1524 unit tests passed; 19 integration files / 133 tests passed. Deterministic guard `ok: true`, tree clean, no state/secret violations, `can_squash: true`. Phase squashed to checkpoint `a23c3b7`.
