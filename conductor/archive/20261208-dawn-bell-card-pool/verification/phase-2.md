# Phase 2 Verification — Wire Protocol v10 & Codec

- **Track:** 20261208-dawn-bell-card-pool — Dawn Bell and the full ~22-card pool
- **Phase:** 2 — Wire Protocol v10 & Codec
- **Date:** 2026-12-08
- **Branch:** `feat/20261208-dawn-bell-card-pool`
- **Base commit:** `87cf3ece80d38b9685d6c2d2c1a1a1dcceb286fa`
- **Head commit:** `552ebccda9906bd47ee338c5b9b1b2b9c6eee6f5`
- **Result:** **verified**

## Commands

| Layer | Command | Exit | Summary |
|-------|---------|------|---------|
| repo | `bun check -b` (first reconnaissance) | 1 | 51 type errors in 21 files; all new required v10 fields missing from producers/fixtures and `bellPulse` missing from the exhaustive connection dispatch. |
| repo | `bun check -b` | 0 | No type errors in 210 files after the v10 shapes were wired. |
| shared/unit | `bun test tests/unit/protocol.test.ts tests/unit/snapshot-budget.test.ts` (first run) | 1 | 148 pass / 1 fail: encode did not reject a zero `bellPulse` seq. |
| repo | `bun lint` | 1 | One warning: unused `BellPulseMessage` type import in `shared/src/codec.ts`. |
| repo | `bun fmt` | 0 | Formatted `shared/src/codec.ts` and `tests/unit/protocol.test.ts`. |
| repo | `bun run verify` | 0 | Typecheck (210 files), oxlint (clean), format check (236 files), 86 test files / 1,405 tests passed, client Vite build and server Bun build succeeded. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|----|-----------|----------|--------|
| FR-4 | `PROTOCOL_VERSION = 10`, `ENEMY_STATUS_FLAG.slowed = 1 << 1`, `bellPulse` tag 29, `shield` on state/snapshot players/revive messages, four-card offers | `shared/src/protocol.ts` (version history, flags, tags, message shapes, `ServerMessage` union), `shared/src/codec.ts` (`MAX_OFFER_CARDS = 4`, payload lengths, writers/readers, validation, status bitmask) | verified |
| P2.T2 | Server/client producers and consumers compile against v10 shapes | `client/src/net/connection.ts` (optional `onBellPulse`, optional upload shield, exhaustive dispatch case), `client/src/game/interpolation.ts` (`slowed` on `InterpolatedEnemy` and all four construction sites), `server/src/server.ts` (neutral placeholder values until Phase 3) | verified |
| AC-3 | Round-trip tests cover version 10, slow flag, bellPulse, shield, four-card offers and reject v9 frames | `tests/unit/protocol.test.ts`: `v10 dawn bell wire additions` (8 tests), `rejects a v9 frame with version_mismatch`, `round-trips burning status on enemies and the boss`, `masks reserved status flag bits on decode`, plus the full `messages` round-trip table | verified |
| NFR-1 | Snapshot stays under 8 KB and targets < 2 KB at 4 players + 40 enemies | `tests/unit/snapshot-budget.test.ts`: worst-case snapshot is 1,270 bytes (1,266 + 4 shield bytes) against `MAX_FRAME_BYTES = 8192`; enemies/boss reuse the existing status byte, so `slowed` adds zero bytes | verified |
| NFR-3 | New shared/server code meets the ≥80% coverage gate | All new codec branches have unit tests, but `bun run verify` does not run a coverage gate; numeric enforcement is deferred to the Phase 6 coverage check | partial |

## Evidence paths

- `shared/src/protocol.ts` — v10 version history, `slowed` flag, `bellPulse` tag and message, `shield` fields, `ServerMessage` union
- `shared/src/codec.ts` — four-card offer limit, `bellPulse` encode/decode and validation, shield bytes and bounds, burning/slowed bitmask encode/decode
- `client/src/net/connection.ts` — `StateUpload.shield?`, default upload shield 0, optional `onBellPulse` handler and dispatch case
- `client/src/game/interpolation.ts` — `InterpolatedEnemy.slowed` propagated through project/interpolate/extrapolate (deviation)
- `server/src/server.ts` — snapshot player/boss/enemy and revive/reviveBurst v10 fields with neutral placeholders (deviation)
- `tests/unit/protocol.test.ts` — v10 fixtures, raw-frame builders, version/tag/byte-size/validation tests and v9 rejection (in Touches)
- `tests/unit/snapshot-budget.test.ts` — 1,270-byte budget assertion and deep-equality round-trip (deviation)
- `tests/integration/*.test.ts` (10 files), `tests/unit/client-*.test.ts` (4 files) — required-field fixture updates (deviations)

## Deviations

| File | Reason |
|------|--------|
| `client/src/game/interpolation.ts` | `InterpolatedEnemy` mirrors `SnapshotEnemy`; the new required `slowed` field had to be carried through all four construction sites so `entity-sync.ts` can keep calling `tellFor`. Commit `552ebcc`. |
| `server/src/server.ts` | This file (not `world.ts`) constructs all snapshot and revive messages. Added neutral `shield: 0` and `slowed: false` placeholders because the sim state has no shield/slow timers yet; Phase 3 replaces them with authoritative values. Commit `552ebcc`. |
| `tests/unit/snapshot-budget.test.ts` | Required `shield`/`slowed` fields added to fixtures and the exact byte assertion moved from 1,266 to 1,270. Commit `552ebcc`. |
| `tests/integration/combat-loop.test.ts`, `combat-state.test.ts`, `cone-chain.test.ts`, `damage.test.ts`, `dev-console.test.ts`, `night-loop.test.ts`, `restart-leave.test.ts`, `revive.test.ts`, `rooms.test.ts`, `shades.test.ts`, `stoke.test.ts` | Required `shield: 0` added to state upload literals after `StateMessage` gained the field. Commit `552ebcc`. |
| `tests/unit/client-audio-events.test.ts`, `client-boss.test.ts`, `client-interpolation.test.ts`, `client-phase5-visuals.test.ts` | Required `shield`/`slowed` added to player, boss and enemy factories/literals. Commit `552ebcc`. |

## Notes

- Task commit: `552ebcc` — `feat(protocol): add wire v10 bell pulse, slow, shield and four-card offers` (22 files, 427 insertions, 67 deletions). This evidence file is left uncommitted for the primary state commit.
- `shared/src/index.ts` already re-exports all of `protocol.ts` via `export *`; no edit was needed. `world.ts`, `world-types.ts`, `rooms.ts`, `game-types.ts`, `entity-sync.ts` and `simulation-controller.ts` required no changes for this phase.
- Shield is required on the wire types; the client upload boundary keeps it optional and defaults to 0 so `client/src/main.ts` needs no change. `bellPulse` dispatch is an optional handler because rendering and pulse emission arrive in Phase 3.
- The legacy v9 message family is still decodable only under the v10 header; a v9-tagged frame is rejected with `version_mismatch`, and reserved status bits remain masked on decode.
- Round-trip and byte-budget tests pass with 1,270 bytes, leaving ~6.7 KB of headroom below `MAX_FRAME_BYTES` and well under the 2 KB target.
- No plan, spec, metadata, track registry, review, PR, or product documentation files were modified. No subagents, user questions, web access, git push/merge/rebase/reset/clean/switch/checkout/tag/stash were used.

## Primary verification

- **Command:** `bun run verify`
- **Exit code:** `0`
- **Summary:** Independently verified typecheck (210 files), oxlint (0 warnings, 0 errors), format check (236 files), Vitest (86 test files, 1,405 tests passed), client Vite build, and server Bun build.
- **Deviations reviewed:** Accepted minimal required-field propagation into `client/src/game/interpolation.ts`, `server/src/server.ts`, `tests/unit/snapshot-budget.test.ts`, and existing unit/integration test fixtures.
- **Result:** verified (checkpoint `552ebcc`)
