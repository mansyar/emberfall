# Phase 1 — Tuning and Wire Protocol v4

- Track: 20261203-down-revive — Down, Bleedout, and Revive
- Phase: 1 — Tuning and Wire Protocol v4
- Date: 2026-12-03
- Branch: `feat/20261203-down-revive`
- Base: `b7a8739937c25d4808a91ec96a1cd2d76e44c552`
- Head: `28cfbd2` (phase work; evidence file left for the primary state commit)
- Result: PASS

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Types | `bun check -b` | 0 | 140 files, no type errors |
| Lint/format | `bun run verify` | 0 | oxlint clean; all 162 files formatted |
| Unit | `bun run verify` | 0 | 62 files, 782 tests passed |
| Build | `bun run verify` | 0 | client Vite build and server Bun build succeeded |
| Phase gate | `bun run verify` | 0 | Full configured gate passed |

The first `bun run verify` attempt failed only at `bun fmt --check` on the two
edited test files; `bun fmt` reformatted them and the rerun passed. No test or
type failure occurred.

## Acceptance criteria

| Criterion | Status | Evidence |
|---|---|---|
| AC-10: codec round-trips every new message and field; snapshot growth ≤3 bytes/player | Met | `tests/unit/protocol.test.ts` (tags 17–21, payload sizes, five message round-trips, both snapshot fields at wire limits, malformed HP/name/tag cases); `tests/unit/snapshot-budget.test.ts` (1176 bytes = 1164 + 4×3) |
| FR-2: 20,000 ms bleedout, 50% light drain, remaining time per snapshot | Data/wire only | `REVIVE.bleedoutMs`, `REVIVE.lightDrainFactor`; `SnapshotPlayer.bleedoutMs` (u16) |
| FR-3: 24 px range + 8 px tolerance, 1.5/1.25/1.0 s channels, 75%/s decay | Data/wire only | `REVIVE.rangePx`, `rangeTolerancePx`, `channelMsByParty`, `releaseDecayPerSecond`; `revive` intent |
| FR-5: 25% damage and 50% faster revive with 2+ down | Data only | `REVIVE.lastEmberDamagePct`, `lastEmberSpeedPct` |
| FR-8: Help ping, 2,000 ms cooldown, 3,000 ms TTL | Data/wire only | `REVIVE.pingCooldownMs`, `pingTtlMs`; `helpPing`/`helpPingEvent` messages |
| FR-10: protocol v4 with all new messages/fields and malformed rejection | Met | `shared/src/protocol.ts`, `shared/src/codec.ts`, protocol tests |
| NFR-1: 20 Hz budget, ≤3 bytes/player growth | Met | snapshot budget test at 1176 bytes vs 8192 cap |
| NFR-3: no new art/assets, no economy change | Met | content and wire changes only |

## Changes

- `content/src/schemas.ts`: `reviveSchema`, `contentSchema.revive`, `ReviveSettings`.
- `content/src/tuning.ts`: `REVIVE` with the specified values.
- `content/src/index.ts`: `CONTENT.revive`, re-export `REVIVE`.
- `shared/src/protocol.ts`: `PROTOCOL_VERSION = 4`, tags 17–21, five message
  interfaces and unions, `SnapshotPlayer.bleedoutMs`/`revives`.
- `shared/src/codec.ts`: payload sizes, writes, assertions, and reads for the new
  messages; 3-byte player record growth (`u16` bleedout, `u8` revives).
- Tests: `tests/unit/content.test.ts`, `tests/unit/tuning.test.ts`,
  `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts`.

## Deviations

| File | Reason |
|---|---|
| `server/src/server.ts` | Required snapshot fields break typecheck; snapshots now carry `bleedoutMs: 0, revives: 0` until Phase 2 supplies live sim values. No revive behavior added. |
| `client/src/net/connection.ts` | Exhaustive dispatch switch must acknowledge the five new message types; they are no-ops until Phase 4 wires presentation. |
| `tests/unit/client-interpolation.test.ts` | `SnapshotPlayer` fixture needed the two new required fields. |

## Notes

- No server, client, or UI behavior was wired; this phase is data and wire format.
- `bleedoutMs` stays within uint16 (20,000); no new wire cap was introduced.
- Coverage output is not part of `bun run verify`; the new shared code is
  exercised by the round-trip and budget tests.
- Docker E2E was not run, per the phase contract (Phase 5 owns E2E).

## Primary verification

| Check | Command | Result |
|---|---|---|
| Working tree | `git status --porcelain` | Clean except the phase evidence file and `.conductor/`; allowed. |
| Files changed | `git diff --name-only b7a8739..HEAD` | 12 files. The 3 deviations (`server/src/server.ts`, `client/src/net/connection.ts`, `tests/unit/client-interpolation.test.ts`) are reported and accepted as the smallest typecheck fixes; no behavior was added. |
| Phase gate | `bun run verify` | Exit 0: typecheck, lint, format, 782 unit tests, client and server builds. |
| Unit | `bun run test` | 62 files, 782 tests passed. |
| AC-10 | `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts` | Round-trips pass; snapshot is 1,176 bytes = 1,164 + 4×3, within the 8,192 cap. |
| AC-10 (review) | Diff read of `shared/src/protocol.ts` and `shared/src/codec.ts` | Tags 17–21, both snapshot fields, HP/uint16/uint8 assertions, and finite checks are present and symmetric. |

Accepted deviations: `server.ts` emits placeholder `bleedoutMs: 0`/`revives: 0` until Phase 2; `connection.ts` ignores the three new server events until Phase 4; the interpolation fixture gains the two required fields.
