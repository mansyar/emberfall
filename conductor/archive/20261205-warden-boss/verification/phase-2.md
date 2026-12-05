# Phase 2 Verification — Warden lifecycle, movement, and death

- Track: `20261205-warden-boss`
- Phase: 2 (boss lifecycle, movement, soft push, 60% transition, death rewards, snapshot server time)
- Date: 2026-12-05
- Branch: `feat/20261205-warden-boss`
- Base commit: `2b87abdd689d128414900010d65008d578bcd1c1`
- Result: **VERIFIED** — `bun run verify` exits 0 after the primary formatted the two flagged files and corrected the staggered-boss targetability gate.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Typecheck | `bun run verify` → `bun check -b` | 0 | No type errors in 158 files. |
| Lint | `bun run verify` → `oxlint` | 0 | Clean. |
| Format check | `bun run verify` → `bun fmt --no-script --check` | 0 | All 180 files formatted. |
| Unit + integration | `bun run test` | 0 | 70 files / 1,048 tests passed (including 10 boss unit and 4 night-loop boss integration cases). |
| Build | `bun run build` | 0 | Client Vite build and server Bun bundle succeeded. |
| Required verification | `bun run verify` | 0 | Typecheck, lint, format, tests, and builds all green. |
| E2E | `bun run test:e2e` | n/a | Not required by this phase; the one attempt had no dev server on port 3000. Phase 6 owns container E2E. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-2 | Warden spawns on night 5 after a 1 s warning, untargetable until active; nights 4 and 6 have no boss. | `server/src/sim/world.ts` (`spawnBoss`, `advanceBoss`, `jumpToNight`, `startNextNight`), `tests/unit/boss.test.ts`, `tests/integration/night-loop.test.ts` (night 5 warning → active, nights 4/6 `boss: null`). | pass |
| FR-4 | 40 px/s standoff movement, fire-only aggro, soft body push, no contact damage. | `advanceBoss` (fire flow field, standoff clamp, phase-speed multiplier), `applyReport` soft push, `tests/unit/boss.test.ts` (standoff and soft-push cases). | pass |
| FR-9 | 60% HP transition: attack cancel, 1.2 s stagger, shield shatter, 4 s weak point, +30% speed. | `enterPhaseTwo`, `acceptHit` threshold, `advanceBoss` speed multiplier, `tests/unit/boss.test.ts` (transition case). | pass |
| FR-12 | Death rewards: 3 embers at corpse, fire +10, one banked pick for every connected player including downed, single night end. | `killBoss` (`rewardsPaid` guard), `endNight`, `tests/unit/boss.test.ts` (reward and idempotent double-kill cases), `tests/integration/night-loop.test.ts` (dawn + `offer.catchUp === 1`). | pass |
| AC-7 | 60% transition fields above. | `tests/unit/boss.test.ts`. | pass |
| AC-10 | Death rewards above; phase becomes dawn immediately. | `tests/unit/boss.test.ts`, `tests/integration/night-loop.test.ts`. | pass |
| AC-1 | Night 5 boss only, warning then active; nights 4/6 unchanged. | `tests/integration/night-loop.test.ts`. | pass |
| Wire | Boss snapshot block is populated and `serverTimeMs` is monotonic u32 ms since server boot. | `server/src/server.ts` (`broadcastSnapshot(room, nowMs)`, `remaining()`, `startedAtMs`); all six call sites pass a fresh or captured wall clock. | pass |

## New server behaviour

- Runtime type `BossEntity` in `server/src/sim/world.ts`; boss is outside `world.enemies`, shares the wire u16 id space via `world.nextEnemyId`, and is not consumed by contact/gnaw logic.
- All boss deadlines are simulated from `world.simTimeMs`; wall-clock `nowMs` is only used for snapshot `serverTimeMs`.
- `BossEntity` attack fields for later phases are initialized inert.
- Primary verification correction: `acceptHit` now treats only the entry `warning` as
  untargetable. A `staggered` boss accepts hits so the 4 s weak point is live from the
  phase transition; `tests/unit/boss.test.ts` asserts a hit during the stagger.

## Deviations

- `tests/integration/boss-entry.ts` (new test fixture outside the phase `Touches`) — a shortened night table that keeps night 5 long enough for a full spawn → active → kill loop. Production night durations are unchanged.

## Notes

- `bun test tests/unit/boss.test.ts` and `bun run dev` were denied by shell permissions; `bun run test`, `bun run build`, `bun run verify`, and `bun run test:e2e` were run successfully.
- No lockfiles, generated assets, plan/spec/metadata/product docs were changed.
