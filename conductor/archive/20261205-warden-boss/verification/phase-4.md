# Phase 4 verification — Summons, enrage, pressure, and regressions

Branch: `feat/20261205-warden-boss`
Base: `b6504927b7b5792bda812a8e64109e41f51ae2ad`

## Commands

| Command | Exit code | Result |
| --- | --- | --- |
| `bun check -b` | 0 | No type errors in 158 files. |
| `bun lint` | 0 | oxlint clean. |
| `bun fmt --check` (via `bun run verify`) | 0 | 180 files formatted; the primary applied `bun fmt` to the three files the phase agent flagged. |
| `bun run test` | 0 | 70 files / 1074 tests passed. |
| `bun run test:integration` | 0 | 13 files / 110 tests passed (isolated integration sanity run). |
| `bun run build` | 0 | Client Vite build and server Bun bundle succeeded. |
| `bun run verify` | 0 | Typecheck, lint, format, tests, and builds all green after the primary formatted `server/src/sim/world.ts`, `tests/integration/combat-loop.test.ts`, and `tests/unit/boss.test.ts`. |

The primary applied `bun fmt` to exactly those three files and re-ran the full gate; `bun run verify` now exits 0 with 158 typechecked files, 180 formatted, 70 test files / 1074 tests, and both builds. The phase agent correctly did not run the formatter itself.

## Task commits

| Task | Commit | Scope |
| --- | --- | --- |
| P4.T1 + P4.T2 | `d7c4f09` | `server/src/sim/world.ts` — summons, caps, 50% pressure, boss-night clock, enrage, id-based attack lookup. |
| P4.T3 | `7e32db6` | `tests/integration/victory-entry.ts`, `tests/integration/night-entry.ts` — fast-night fixtures no longer spawn the Warden. |
| P4.T4 | `523a317` | `tests/unit/boss.test.ts`, `tests/unit/pressure.test.ts`, `tests/integration/combat-loop.test.ts` — summon/cap, enrage, pressure/clock rules and the new first-attack kind. |

P4.T1 and P4.T2 share one file and were committed together; splitting them would require patch-level staging the phase rules do not provide.

## Requirements coverage

| Requirement | Evidence |
| --- | --- |
| FR-8, AC-6: capped summons | `resolveSummon` spawns 3 marked phase-1 Swarmlings / 2 Cinders in phase 2; 6-living phase-1 cap, 12-living total cap; pulse trash is unmarked and uncounted; `MAX_ENEMIES` still bounds the shared pool. Tests: `boss summons and caps (AC-6)` (6 cases). |
| FR-11, AC-9: 120 s enrage | `advanceBoss` flips `enraged` at `enragedAtMs` and shortens remaining cooldowns by `enrage.cooldownPct`; new attacks use shortened cooldowns; summons stop while enraged; wind-up/active windows, phase transition and weak-point timing unchanged; existing snapshot `enrageMs` continues to report remaining time. Tests: `boss enrage (AC-9)` (3 cases). |
| FR-13, AC-11: boss-night pressure and clock | `spendPulse` scales night points by `bossNightPressurePct` while the Warden lives and restores full points when it is gone; `stepWorld` clamps the night clock at 0 but does not end a boss night; `killBoss` still ends it. Tests: `boss-night pressure and clock (AC-11)` (4 cases). |
| FR-18, AC-11: non-boss regressions | Non-boss nights keep the table duration, normal pressure, flare/stoke/revive/dawn behaviour; all 1074 tests pass including flare, stoke, revive and dawn suites. Dedicated regression: `ends a non-boss night at its table duration with normal pressure`; `full-run` victory still passes. |
| FR-5/FR-7: boss attack frames | `combat-loop.test.ts` now accepts summon as the first broadcast attack (it is prioritized and its gate is due before Bash/Wall). |

## Deviations

1. `tests/integration/victory-entry.ts` (in the plan's Touches): the fast-night fixture destructures `bossId` out of each `NIGHTS` entry instead of spreading it, so a boss whose night no longer ends on the table clock cannot stall the victory run. Production night table unchanged.
2. `tests/integration/night-entry.ts` (outside the plan's Touches): the same fixture fix was required because `night-loop.test.ts` observes nights 4 and 6 through this short-clock server; without it the run stopped at night 5. Smallest necessary change; recorded here.
3. `tests/integration/combat-loop.test.ts` (outside the plan's Touches): the first-boss-attack assertion now accepts `BOSS_ATTACK_KIND.summon`, which is prioritized and ready at ~12.5 s sim time. Assertion strength is unchanged; no wire or codec fields changed.
4. The brief names `tests/integration/pressure.test.ts` for allocator rules. That file does not exist; `tests/unit/pressure.test.ts` was used for allocator/clock rules and `tests/integration/full-run.test.ts` (unchanged) provides the run-level regression.
5. Summon cooldowns run from the end of the 500 ms wind-up, matching every other boss attack (`untilMs + phaseNCooldownMs`): 12 500 ms in phase 1 and 15 500 ms in phase 2. Tests assert the same convention.
6. Attack lookups now use content ids via `bossAttack`/`bossAttackForKind` instead of `attacks[kind - 1]`; content validation allows any array order, so the old indexing was a latent bug.
7. `bun run verify` initially exited 1 at `bun fmt --check` only; the primary applied the formatter to the three listed files and re-ran the gate, which exited 0.
8. During intermediate full-suite runs, `revive.test.ts > ignores a down report that was already in flight when the grant landed` failed twice under full parallel load; `bun run test:integration` (110/110) and the final `bun run test` (1074/1074) passed. No assertion was loosened and no revive code was changed. Flake appears load/timing related and is reported for visibility.

## Notes

- No `shared/**`, `client/**`, codec, or wire field changes. No product docs or Conductor state files edited.
- Player HP and downed state are never mutated by a boss attack; the summon damage/fire/knockback fields are zero.
- All gameplay timers use `world.simTimeMs`; no `Date.now()` was added to sim logic.
- The primary committed this evidence with the squashed phase commit after independent verification.
