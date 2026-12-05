# Phase 3 Verification — Warden attacks, shield wall, weak point

- Track: `20261205-warden-boss`
- Phase: 3 (P3.T1 attack scheduling + hitboxes, P3.T2 Shield Wall, P3.T3 weak-point damage, P3.T4 combat tests)
- Date: 2026-12-05
- Branch: `feat/20261205-warden-boss`
- Base commit: `19c94bf1fbe92439aaabc4f2df97eb910ad391d2`
- Result: **VERIFIED** - the primary formatted the three flagged files with `bun run fmt` and re-ran the full gate. `bun run verify` exits 0: 158 files typechecked, lint clean, 180 files formatted, 70 test files / 1,061 tests passed, client and server builds green.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Typecheck | `bun run verify` → `bun check -b` | 0 | No type errors in 158 files. |
| Lint | `bun run verify` → `oxlint` | 0 | Clean. |
| Format check | `bun run verify` → `bun fmt --no-script --check` | 0 | All 180 files formatted after the primary ran `bun run fmt`. |
| Unit + integration | `bun run test` | 0 | 70 files / 1,061 tests passed (was 1,048 at the end of phase 2; +13 new tests). |
| Build | `bun run build` | 0 | Client Vite build and server Bun bundle succeeded. |
| Required verification | `bun run verify` | 0 | Typecheck, lint, format, tests, and builds all green. |
| E2E | `bun run test:e2e` | n/a | Not required by this phase brief; Phase 6 owns container E2E. |

Primary verification output:

```text
$ bun run verify
$ bun check -b --no-script -b
No type errors in 158 files across 1 project
$ oxlint
$ bun fmt --no-script --check
All 180 files are formatted.
$ vitest run
Test Files  70 passed (70)
Tests       1061 passed (1061)
$ bun run build
client: 907 modules transformed; built in 470ms
server: 121 modules bundled; index.js 192.12 KB
```

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-5 / P3.T1 | Phase 1 Bash then Shield Wall (Bash cooldown 3.5 s, Wall 12 s), phase 2 Slam then Bash (6 s / 3.5 s), 700/120/500, 300/3000/400, 800/150/900 ms timings, boss faces the fire, Bash/Slam stop movement, Wall moves at 50%. | `server/src/sim/world.ts` (`startBossAttack`, `advanceBoss`, `marchBoss`, `bossAttackReady`, `bossAttackReadyIgnoringCooldown`, `BossEntity.attackCooldownUntilMs`), `tests/unit/boss.test.ts` (attack lifecycle, cooldown, facing, movement cases). | pass |
| FR-3 / AC-16 | Server computes front-arc / circle hitboxes and broadcasts the v7 `bossAttack` event with server-clock `startedAtMs` and `impactAtMs`; no protocol/codec change. | `server/src/sim/world.ts` (`bossAttackContains`, `withinArc`, `BossAttackEvent`, `world.lastBossAttack`), `server/src/server.ts` (`broadcastBossAttack`, tick drain), `tests/integration/combat-loop.test.ts` (encoded frame on a real server). | pass |
| FR-6 / AC-4 | Shield Wall is front-only (120°) and rejects front-arc hit reports during phase 1 only. | `acceptHit` shield rejection keyed on the phase-one shield, `boss.attackKind === 'wall'`, sim-time in the Wall active window, and `withinArc`; `tests/unit/boss.test.ts` (front rejected, rear accepted, wall expiry, phase 2 rejected). | pass |
| FR-10 / AC-8 | Weak point doubles validated hits for exactly 4 s after the 60% transition; rejected hits do not consume the bonus. | `acceptHit` multiplier applied after all validation gates; `enterPhaseTwo` sets `weakPointUntilMs = simNowMs + config.weakPointMs`; `tests/unit/boss.test.ts` (2x inside window, 1x after expiry, 1x on rejected report). | pass |
| Authority (FR-5/7, AC-3/5 server half) | Fire damage applied server-side at impact via `damageFire`; player HP/downed and knockback are never mutated by boss attacks (client resolves in Phase 5). | `startBossAttack` schedules `fireDamage`; `advanceBoss` impact calls `damageFire(world, event.fireDamage)` exactly once via `attackResolved`; no writes to `PlayerCombatState`; `tests/unit/boss.test.ts` (fire damage and player-state assertions). | pass |
| Sim time | All boss timings use `world.simTimeMs`; `Date.now()` only maps sim deadlines to `serverTimeMs` in the server shell. | `server/src/sim/world.ts` deadlines, `server/src/server.ts` (`broadcastBossAttack` rebasing), `tests/unit/boss.test.ts`. | pass |

## New server behaviour

- `BossAttackEvent` is a sim-only shape produced by `startBossAttack` and drained from `world.lastBossAttack` after `stepWorld`; `broadcastBossAttack` encodes the existing v7 `BossAttackMessage` tag and rebases sim deadlines onto the server clock.
- Attack cadence is gated on the boss being within `standoffPx + 1` of the fire. This preserves the phase-2 movement acceptance criteria (the boss must march to the standoff before it attacks) and keeps fire-only aggro intact. Outside that gate the boss moves; inside it, it cycles Bash/Wall or Slam/Bash with per-kind cooldowns.
- Shield Wall rejection is deliberately narrow: front 120° arc, Wall active window, phase 1 only. It does not block flank/rear reports, out-of-window reports, or phase-2 hits.
- `acceptHit` applies weak-point 2x only after every rejection gate has passed, prevents double resolution via `attackResolved`, and `enterPhaseTwo` cancels any in-flight attack so the stagger and weak point start cleanly.
- All sim resets (`endRun`, `endNight`, `restartRun`, `jumpToNight`, `startCombat`, `startNextNight`) clear `lastBossAttack`; `restartRun` also resets `nextBossAttackId`.

## Deviations

- `server/src/sim/world.ts` — added a standoff-distance gate before an attack can start. The phase brief did not specify an attack-range gate; without it the two existing phase-2 movement tests (`marches to the fire standoff`, `moves thirty percent faster in phase two`) fail because the boss stops to attack at spawn range. Movement to the standoff is an explicit spec assumption, so this was treated as a necessary reconciliation rather than a design change.
- `tests/integration/combat-loop.test.ts` — used the existing `tests/integration/boss-entry.ts` fixture with `DEV_TOOLS=1` and the `clock 60` / `timescale 4` dev commands to make the Warden reach standoff and emit a `bossAttack` frame within the test timeout. No production configuration changed.

## Notes

- Commits: `adbc3ec` (sim), `33d44d8` (server shell), `a98c7a5` (tests).
- No contract conflict was found; no failing assertion was left unexplained.
- No lockfiles, generated client/server builds, plan/spec/metadata/product docs, or `client/**` files were changed.
- Primary verification: `bun run fmt` formatted `server/src/server.ts`, `server/src/sim/world.ts`, and `tests/integration/combat-loop.test.ts`; `bun run verify` then passed with 1,061 tests. The implementation and tests are green.
