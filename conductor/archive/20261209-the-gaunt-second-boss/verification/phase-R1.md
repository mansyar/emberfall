# Phase R1 Verification — Review Fixes (F1, F2)

- **Track:** `20261209-the-gaunt-second-boss` — The Gaunt: second boss and its night-7 fight
- **Phase:** R1 — Review Fixes
- **Date:** 2026-12-09
- **Branch:** `t3/c75a1ee4`
- **Base commit:** `d0a63ba`
- **Implementation commit:** `8f79af4` (this evidence file is committed separately afterwards)
- **Result:** **verified**

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Brief verification (exact chain) | `bun run test && bun run test:integration && bun run test:e2e:smoke` | 0 | 109 unit files / 1529 tests passed; 19 integration files / 133 tests passed; all 8 e2e specs (20 tests) passed, including the night-7 Gaunt browser test and the AC-13 replay test. |
| Supporting | `bun run verify` | 0 | No type errors in 247 files; oxlint clean; 273 files formatted; 109 unit files / 1529 tests passed; Vite client + Bun server builds succeeded. |
| Targeted | `bun run test tests/unit/boss.test.ts` | 0 | 53 server boss tests passed, including the extended 3-circle event test. |
| Targeted | `bun run test tests/unit/client-boss.test.ts` | 0 | 31 client boss tests passed, including the new sequential-circle controller test. |
| Individual legs | `bun run test`, `bun run test:integration`, `bun run test:e2e:smoke` | 0 each | All three legs also passed individually before the exact chained run. |

Early full-suite attempts hit two timing-only integration failures (`night-loop.test.ts` frame timeout, `restart-leave.test.ts` downed assertion) under 109 parallel workers; the affected files pass on their own and the exact chain passed twice afterwards. No source was changed for those failures; no check was retried more than twice before being re-run successfully as part of the passing chain.

## F1 — telegraph every `triple_grave` circle

**Server (`server/src/sim/boss.ts`, `advanceBoss`, triple_grave branch):** when a circle impact resolves and another circle remains, the sim now writes a fresh `BossAttackEvent` to `world.lastBossAttack` and increments `world.nextBossAttackId`:

- `attackId`: next counter value (new id per circle);
- `startedAtSimMs`: the just-resolved circle's impact (the next circle's windup start);
- `impactAtSimMs`: `startedAtSimMs + intervalMs`;
- shape/damage fields copied from the first-circle event content (`radiusPx`, `playerDamage`, `fireDamage`, summon wire kind, full 360° arc).

Emission happens at the moment each windup begins; the existing per-tick damage progression (`attackImpactMs += intervalMs`, fire HP −12 per circle, 700/350/350 ms timing) is untouched. `PROTOCOL_VERSION` and the `BossAttackEvent` shape are unchanged.

**Client (`client/src/game/boss-controller.ts`):** the single `latestBossAttack` slot is kept as the public mirror of the newest pending attack (so the existing telegraph path in `sync`/`setAttack` is unchanged), but the controller now keeps a private `queuedAttacks` array. `pushAttack` dedupes across the queue and carries applied markers from provisional synthesized tells; `applyImpact` resolves every queued attack (once-per-attack guard remains `appliedBossAttacks`); `sync` prunes only entries more than 100 ms past their own impact; `noteSnapshot`/`reset`/`destroy` clear the whole queue on boss death, cancellation, or restart. This prevents a circle-2 broadcast at circle-1 impact from replacing the pending circle-1 event and dropping its damage.

**Tests:**

- `tests/unit/boss.test.ts` — extended `locks triple_grave until phase two, then resolves three sequential circles` to drain `world.lastBossAttack` each tick and assert 3 unique ascending ids, `startedAtMs` of circles 2/3 equal to the previous circle's impact, 350 ms between start and impact for each, unchanged 20/12 damage fields, and the original fire HP progression (−12/−24/−36) with `attackResolved` still set at the final impact.
- `tests/unit/client-boss.test.ts` — new `triple grave sequential events on the client (R1-F1)` drives `BossController.pushAttack` → `noteSnapshot` → `applyImpact` → `sync` over 3 circles with GAUNT content values, asserting a visible circle telegraph (`bossAttackView`) in each interval for ids 1/2/3, all 3 ids in `appliedBossAttacks`, and total damage `3 * playerDamage`.

## F2 — comment correction

`WIRE_KIND_FOR_ATTACK` in `server/src/sim/boss.ts` now states that Gaunt intentionally reuses the protocol's cone/circle/third-slot primitives and that the client mirrors the mapping (`client/src/game/boss.ts`). The stale "Phase 3 replaces this table" claim was removed. No behavior change; `client/src/game/boss.ts` needed no edit.

## Acceptance criteria / determinism

- **FR-12 / AC-12 (phase-2 signature telegraph):** each circle is a real server event with its own windup; the client shows a full `circle` telegraph in every interval, and the night-7 Gaunt browser test passes.
- **AC-13 (same-seed replay):** `identical seeds replay the same Gaunt fight with no wall-clock dependence (AC-13/NFR-3)` passes in the exact chain. Event ids come from the deterministic world counter and both timestamps from `simTimeMs`; no `Date.now()` or `Math.random()` was introduced, and no snapshot/protocol field changed.
- **One damage per attack:** retained via `appliedBossAttacks` keyed by the new per-circle ids; the new client test asserts exactly 3 hits for 3 circles.

## Deviations

None. All edits stayed inside the brief's Touches; `client/src/game/boss.ts` was intentionally left untouched.

## Evidence paths

- `conductor/tracks/20261209-the-gaunt-second-boss/review.md` (F1/F2 contract)
- `conductor/tracks/20261209-the-gaunt-second-boss/spec.md` (FR-12, AC-12)
- `tests/unit/boss.test.ts`, `tests/unit/client-boss.test.ts`
- `tests/e2e/boss.spec.ts` (night-7 Gaunt browser test and AC-13 replay)
- This file: `conductor/tracks/20261209-the-gaunt-second-boss/verification/phase-R1.md`

## Primary verification (independent)

- **Command:** `bun run test && bun run test:integration && bun run test:e2e:smoke`
- **Exit code:** 0
- **Result:** verified on independent re-run (unit green, integration 19 files / 133 tests, e2e smoke all 8 specs). Deterministic guard `ok: true`, tree clean, no state/secret violations, `can_squash: true`. Phase squashed to checkpoint `889bb99`.
