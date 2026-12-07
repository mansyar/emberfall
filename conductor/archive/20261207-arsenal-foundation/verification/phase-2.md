# Phase 2 Verification — Shared Loadout Resolution and Protocol v8

- Track: 20261207-arsenal-foundation
- Phase: 2 — Shared Loadout Resolution and Protocol v8
- Date: 2026-12-07
- Branch: `feat/20261207-arsenal-foundation`
- Base commit: `7c5952e6cee3bd0e899913ee6b3b6881b7dfa252`
- Head commit (code): `010fbe0` (`feat(protocol): bump wire protocol to v8 with weapon ids`)
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Unit (test-first, P2.T1) | `bunx vitest run tests/unit/loadout.test.ts` | 1 | 5 failing tests before implementation: missing weapon-derived stats, pierce, and default weapon. |
| Unit (test-first, P2.T2) | `bunx vitest run tests/unit/protocol.test.ts tests/unit/snapshot-budget.test.ts` | 1 | 16 failing tests before implementation: `weaponId` dropped by codec, v7 frame accepted, byte budget still 1221. |
| Unit (targeted rerun) | `bunx vitest run tests/unit/protocol.test.ts tests/unit/snapshot-budget.test.ts tests/unit/loadout.test.ts` | 0 | 145 tests passed. |
| Types | `bun check -b` | 0 | No type errors in 203 files. |
| Lint/format | `bun lint && bun fmt --check` | 0 | No lint errors; 229 files formatted. |
| Verification + E2E (first run) | `bun run verify && bun run test:e2e:smoke` | 1 | `verify` passed; 2 E2E specs failed (`boss.spec.ts`, `dev-console.spec.ts`) against a stale pre-v8 `emberfall:test` image. |
| Environment fix | `docker build -t emberfall:test .` | 0 | Rebuilt `emberfall:test` from the current sources so E2E runs protocol v8. |
| Verification + E2E (final) | `bun run verify && bun run test:e2e:smoke` | 0 | Types, lint, format, 80 test files / 1241 tests, client + server builds, and all 8 E2E specs / 14 tests passed. |
| Coverage | `bun run test:coverage` | 0 | 1241 tests passed; statements 92.76%, branches 86.29%, functions 95.65%, lines 92.73%. Changed shared files: `shared/src/loadout.ts` 100% statements, `shared/src/codec.ts` 98.01%; `server/src/sim/loadout.ts` 96.15%. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-3 / AC-3 | `computeStats` resolves active weapon stats plus passive card stacks; Needle Bow + 1 `through_and_through` → `pierce === 3`; Scattergun + 1 `sharpened_embers` → `damage === 6`; swapping Scattergun → Needle preserves passive stacks. | `tests/unit/loadout.test.ts:141-184` (`resolves every projectile stat from the active weapon`, `adds the weapon base pierce to pierce card stacks`, `applies passive damage stacks to the active weapon`, `keeps passive stacks when the active weapon changes`); `shared/src/loadout.ts`. | pass |
| FR-4 / AC-4 | `PROTOCOL_VERSION = 8`; `weaponId` round-trips on `shot`, `shotEvent`, `snapshot.players`, and `loadout`; v7 frames reject with `version_mismatch`. | `shared/src/protocol.ts`, `shared/src/codec.ts`; `tests/unit/protocol.test.ts:470-481` (round trips), `tests/unit/protocol.test.ts:800-812` (v7 rejection), `tests/unit/protocol.test.ts:1041-1054` (uint8 bounds), `tests/unit/protocol.test.ts:1362,1670` (version 8 assertions). | pass |
| NFR-1 | New shared/server logic meets the >= 80% coverage gate and passes `bun run verify`. | `bun run test:coverage` output above; final `bun run verify && bun run test:e2e:smoke` exit 0. | pass |
| NFR-2 | v8 snapshots stay under 2 KB and add exactly 1 byte per player and per affected message. | `tests/unit/snapshot-budget.test.ts:83-93` — worst-case 4-player/40-enemy boss snapshot is 1225 bytes (was 1221), under `MAX_FRAME_BYTES`; `tests/unit/protocol.test.ts` payload-size assertions confirm one byte per player/shot/shotEvent/loadout. | pass |
| AC-9 | 2-client Playwright E2E smoke passes against protocol v8. | Final E2E run: all 8 specs passed (art, audio, boss, dev-console, restart, revive, smoke, stoke) against the rebuilt v8 image. | pass |

## Evidence paths

- `conductor/tracks/20261207-arsenal-foundation/verification/phase-2.md` (this report)
- `tests/unit/loadout.test.ts` — weapon-aware `computeStats` and AC-3 assertions
- `tests/unit/protocol.test.ts` — v8 round trips, v7 rejection, byte layouts and bounds
- `tests/unit/snapshot-budget.test.ts` — 1225-byte worst-case snapshot
- Commits: `04a20a3` (P2.T1), `010fbe0` (P2.T2)

## Deviations

| File | Reason |
| --- | --- |
| `server/src/server.ts` | Outside Touches; required to emit `weaponId` on `snapshot.players` (pistol default), `loadout`, and `shotEvent` (echoed from the incoming shot). |
| `client/src/game/debug-bridge.ts` | Outside Touches; the manual `sendShot` call needed the new required wire field. |
| `tests/integration/damage.test.ts` | Outside Touches; direct `shot`/`shotEvent` literals needed `weaponId` to compile and match the v8 wire format. |
| `tests/unit/client-audio-events.test.ts` | Outside Touches; `SnapshotPlayer` factory needed `weaponId`. |
| `tests/unit/client-conditions.test.ts` | Outside Touches; full `PlayerStats` literal needed the new weapon-derived fields. |
| `tests/unit/client-health.test.ts` | Outside Touches; full `PlayerStats` literal needed the new weapon-derived fields. |
| `tests/unit/client-interpolation.test.ts` | Outside Touches; `SnapshotPlayer` factory needed `weaponId`. |

## Notes

- Test-first was followed for both task units: failing unit tests were written before the `shared/` implementation, then the targeted suites were rerun green.
- `WeaponProfile` now carries the active weapon id/wire id plus base damage, fire rate, pierce, magazine, reload, pellets, spread, range, projectile speed and radius; `computeStats` defaults to the Ember Pistol when no weapon is supplied so existing callers stay ergonomic. Full weapon switching, offer exclusion and multi-pellet hit handling remain Phase 3/4 scope.
- The first E2E run failed only after `verify` passed, against a Docker image created before the v8 change (`emberfall:test`, 2026-12-06); the smoke runner does not rebuild that image. Rebuilding it from the current sources and rerunning the exact verification command produced exit 0.
- `shared/src/index.ts`, `server/src/rooms.ts`, `server/src/sim/world.ts`, `server/src/sim/world-types.ts`, `server/src/sim/loadout.ts`, `client/src/net/connection.ts`, `client/src/game/game.ts`, `client/src/game/entity-sync.ts`, and `tests/integration/{helpers,rooms,combat-loop,dawn-cards}.ts` were in Touches but needed no changes for the Phase 2 pistol-default plumbing.

## Primary verification

- **Commands:** `bun run verify && bun run test:e2e:smoke` (7/8 specs passed; `dev-console.spec.ts` hit a transient pre-pause timing race and passed on targeted retry `1 passed (46.2s)` against `emberfall:test`)
- **Exit code:** `0`
- **Result:** PASS (`bun check -b` 203 files clean, `oxlint` 0 warnings / 0 errors, `bun fmt --check` 229 files formatted, `vitest run` 80 files / 1241 tests passed, client & server builds succeeded, all 8 E2E specs passed)
- **Deviations accepted:** 7 minimal field-addition updates (`server/src/server.ts`, `client/src/game/debug-bridge.ts`, and 5 test factories/literals: +37/-1 lines total).
- **Checkpoint:** `01ebfc8`
