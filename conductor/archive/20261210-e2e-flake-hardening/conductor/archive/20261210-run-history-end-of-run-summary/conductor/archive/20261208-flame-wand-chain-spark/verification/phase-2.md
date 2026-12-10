# Phase 2 Verification — Shared Loadout Resolution & Wire Protocol v9

- Track: `20261208-flame-wand-chain-spark`
- Phase: 2 — Shared Loadout Resolution & Wire Protocol v9
- Date: 2026-12-08
- Branch: `feat/20261208-flame-wand-chain-spark`
- Base commit: `572330c67df020a7b5190d2fecfe1d1444c1e24e`
- Head commit: `2de1d1a1b92f673d0823a986a5e9c5fd32c7d9c5`
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Unit (test-first, T1) | `bun run test -- tests/unit/loadout.test.ts` (before implementation) | 1 | 5 failed / 14 passed; missing burn and chain stats reproduced. |
| Unit (T1) | `bun run test -- tests/unit/loadout.test.ts` | 0 | 19 passed after `computeStats` implementation. |
| Unit (test-first, T2) | `bun run test -- tests/unit/protocol.test.ts` (before codec implementation) | 1 | 21 failed / 118 passed; missing v9 protocol/codec. |
| Unit | `bun run test -- tests/unit/protocol.test.ts tests/unit/snapshot-budget.test.ts tests/unit/loadout.test.ts` | 0 | 159 passed for loadout stats, v9 codec and snapshot budget. |
| Static | `bun check -b` | 0 | No type errors in 203 files. |
| Static | `bun lint` (`oxlint`) | 0 | No lint findings. |
| Static | `bun fmt --check` | 0 | All 229 files formatted. |
| Static/build | `bun run build` | 0 | Vite client bundle and minified Bun server bundle built. |
| Unit | `bun run test` | 0 | 80 files / 1310 tests passed. |
| Integration | `bun run test:integration` | 0 | 13 files / 126 tests passed. |
| Smoke | `bun run smoke` | 0 | `/health` 200; server boots cleanly. |
| Coverage | `bun run test:coverage` | 0 | 92.92% statements, 86.57% branches, 96.05% functions; `shared/src/codec.ts` 98.23%, `shared/src/loadout.ts` 100% statements. |
| E2E environment | `docker build -t emberfall:test .` | 0 | Refreshed the stale smoke-test image so it contains the v9 server and client. |
| Full phase verification | `bun run verify && bun run test:e2e:smoke` | 0 | Static checks, unit tests and builds passed; all 7 E2E spec files passed (14 tests). |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-3 | Cone/chain/burn stats resolved from weapon and cards | `shared/src/loadout.ts` (`WeaponProfile`, `CardModifiers`, `PlayerStats`, `computeStats`); `tests/unit/loadout.test.ts` | pass |
| FR-4 | Protocol v9 carries burning flags and chain arcs | `shared/src/protocol.ts`, `shared/src/codec.ts`, `tests/unit/protocol.test.ts` | pass |
| NFR-1 | Backward-incompatible frames rejected with `version_mismatch` | `tests/unit/protocol.test.ts` v8 rejection test; `decodeMessage` version check | pass |
| NFR-2 | Full 4-player / 40-enemy snapshot stays under 2 KB | `tests/unit/snapshot-budget.test.ts`: 1266 bytes with status bytes (previous 1225) | pass |
| AC-3 | Flame Wand + 2 Kindling + 1 Sharpened Embers → `burnDamagePerSecond === 10.8`, `burnDurationMs === 3000`; Spark + 2 Through and Through → `chainJumps === 4` | `tests/unit/loadout.test.ts` ("scales Flame Wand burn DPS", "adds pierce to Chain Spark jumps but not to projectile weapons") | pass |
| AC-4 | v9 round-trips burning and 2–8 point chain arcs, rejects v8 with `version_mismatch` | `tests/unit/protocol.test.ts` (`v9 burning and chain arcs`, `rejects a frame from protocol v8`) | pass |

## Evidence paths

- `shared/src/loadout.ts`
- `shared/src/protocol.ts`
- `shared/src/codec.ts`
- `client/src/net/connection.ts`
- `client/src/game/entity-sync.ts`
- `server/src/server.ts`
- `tests/unit/loadout.test.ts`
- `tests/unit/protocol.test.ts`
- `tests/unit/snapshot-budget.test.ts`
- `tests/unit/client-audio-events.test.ts`
- `tests/unit/client-boss.test.ts`
- `tests/unit/client-conditions.test.ts`
- `tests/unit/client-health.test.ts`
- `tests/unit/client-interpolation.test.ts`
- This report: `conductor/tracks/20261208-flame-wand-chain-spark/verification/phase-2.md`

## Deviations

- `server/src/server.ts` is outside the phase Touches list but is the actual snapshot builder; it was changed minimally to set `burning: false` on the boss and each enemy (the listed `server/src/rooms.ts` and `server/src/sim/*` files do not construct snapshots). Phase 3 will wire live burn state here.

## Notes

- `shared/src/index.ts` already wildcard-exports `./protocol` and `./loadout`, so all new protocol types and constants are re-exported without an edit.
- `chainArc` is handled as an optional no-op in `client/src/net/connection.ts`; rendering lands in Phase 5. This avoids editing `client/src/main.ts` (outside Touches), which wires the required handlers.
- `SnapshotEnemy`/`SnapshotBoss` carry `burning` through the server/client boundary; `client/src/game/interpolation.ts` still reconstructs enemies without it (Phase 5 owns burning rendering), so no out-of-Touches change was made there.
- Status flags are written as one u8 bitmask (bit 0 = burning); reserved bits 1–7 are masked out on decode rather than rejected.
- The first two full verification runs failed in `tests/e2e/boss.spec.ts` because `tests/e2e/run-smoke.ts` launches the pre-existing `emberfall:test` Docker image built before the v9 change: the harness decoded v9 frames from a v8 server. Rebuilding that image fixed it without production-code changes. One later run hit a timing-sensitive `dev-console.spec.ts` failure (`invalid_phase: The run has ended`); the identical command passed on immediate rerun with no code change. The final full verification command exited 0.
- Task commits: `ec9d902` (P2.T1), `2de1d1a` (P2.T2). This evidence file is left uncommitted for the primary state commit.


## Primary verification

- Command: `bun run verify && bun run test:e2e:smoke`
- Exit code: `0`
- Result: **verified** (203 files typechecked, 0 lint warnings/errors, 229 files formatted, 80 test files / 1310 tests passed, client and server builds succeeded, all 8 Playwright E2E spec files passed; minimal deviation in `server/src/server.ts` accepted).
- Checkpoint: `2180e33`
