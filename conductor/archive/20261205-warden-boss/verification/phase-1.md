# Phase 1 Verification — Warden content and v7 wire contract

- Track: `20261205-warden-boss`
- Phase: 1 (content schema/data, night 5 marker, v7 boss snapshot and attack wire contract, codec hardening)
- Date: 2026-12-05
- Branch: `feat/20261205-warden-boss`
- Base commit: `48bdab6d278a9511eb49bf41879171ddd7a0f4e1`
- Head commit: `d553d46` (implementation; this evidence file is committed separately)
- Result: **VERIFIED** — `bun run verify` exits 0: no type errors in 156 files, lint clean, all 178 files formatted, 1,035 tests pass across 69 files, and both client and server builds succeed.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Typecheck | `bun run verify` → `bun check -b` | 0 | No type errors in 156 files. |
| Lint | `bun run verify` → `oxlint` | 0 | Clean. |
| Format check | `bun run verify` → `bun fmt --no-script --check` | 0 | All 178 files are formatted. |
| Unit + integration | `bun run verify` → `bun run test` | 0 | 69 files / 1,035 tests passed. |
| Build | `bun run verify` → `bun run build` | 0 | Client Vite build and server Bun bundle succeeded. |
| Required verification | `bun run verify` | 0 | Full chain green. |

The primary formatted `tests/unit/content.test.ts` after the initial phase implementation; that formatting fix is included in commit `d5d110f` and the format stage is now green. An earlier `bun run test` run had one timing-sensitive failure in `tests/integration/revive.test.ts` ("ignores a down report that was already in flight when the grant landed"); it passed unchanged on the next run with no code change.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-1 | Strict boss content schema and validated Warden definition; unique ids/kinds and night references checked at load. | `content/src/schemas.ts` (`bossSchema`, `bosses` refines), `content/src/bosses.ts` (`WARDEN`, `bossHpForPlayers`), `content/src/nights.ts`, `tests/unit/content.test.ts` (locked values, night 5 marker, invalid-data cases). | pass |
| FR-3 | Protocol v7 with server time, boss block (runtime id, kind, geometry, HP, state, timers, attack), and `bossAttack` event. | `shared/src/protocol.ts`, `shared/src/codec.ts`, `tests/unit/protocol.test.ts` (tag 27, version 7, round-trips, v6 rejection, range rejections, inactive attack kind rejection, non-finite float rejection, boss id cases). | pass |
| AC-2 | Warden HP 1,600 / 2,400 / 3,200 / 4,000 for 1–4 players. | `bossHpForPlayers` test in `tests/unit/content.test.ts`. | pass |
| AC-16 | v7 codec round-trips boss snapshot and attack, rejects v6, snapshot under 2 KB. | `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts` (actual encoded size 1,221 bytes; 6-byte header + 1,215-byte payload). | pass |
| NFR-1 | Older peer rejected; boss snapshot stays under 2 KB. | `shared/src/codec.ts` (`version_mismatch` on v6), budget test at 1,221 < 8,192 bytes. | pass |

## Evidence paths

- `content/src/schemas.ts`, `content/src/bosses.ts`, `content/src/nights.ts`, `content/src/index.ts`
- `shared/src/protocol.ts`, `shared/src/codec.ts`
- `tests/unit/content.test.ts`, `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts`
- `server/src/server.ts`, `client/src/net/connection.ts` (compile-only placeholders)
- Commits: `eeefaa9` (content), `e897e53` (protocol/codec/build cascade), `d5d110f` (codec hardening, raw-frame tests, primary's format fix), `d553d46` (boss runtime id correction)

## Hardening follow-up

- `bossAttack` decoding now rejects `attackKind` 0 through `readActiveBossAttackKind`; snapshot boss `attackKind` still accepts 0 via `readBossAttackKind`.
- `readBossHp` and `readBossMaxHp` now explicitly reject non-finite values. All boss/attack float fields are read via `Reader.f32`, which rejects non-finite Float32 values, so boss `x`/`y` and attack `x`/`y`/`angle`/`radius`/`arcDeg`/`damage`/`fireDamage`/`knockback` are covered without changing the wire layout or sizes.
- New raw-frame tests assert `invalid_payload` for boss attack kind 0, NaN boss fields (`x`, `y`, `hp`, `maxHp`), and NaN attack fields (`x`, `y`, `angle`, `radius`, `arcDeg`, `damage`, `fireDamage`, `knockback`); a regression test confirms a snapshot boss may still report `attackKind` 0.

## Correction

- FR-3 requires a runtime boss id in the snapshot block. `SnapshotBoss` now has a numeric `id` written/read as `u16` immediately before `kind`; the content id `'warden'` is unchanged. `assertBossFields` validates it with `assertUint16(boss.id, 'boss id')`.
- `BOSS_BLOCK_BYTES` is 39 (was 37); the documented snapshot payload delta is +39 and the four-player/forty-enemy budget snapshot is 1,221 bytes total (6-byte header + 1,215-byte payload).
- New tests cover a nonzero id round-trip, rejection of `id: 0x10000` before encoding, and rejection of an out-of-range id on the raw wire; the boss fixture and budget snapshot use `id: 1`.

## Deviations

- `server/src/server.ts` — added `serverTimeMs: 0` and `boss: null` to `broadcastSnapshot` so the v7 `SnapshotMessage` compiles; real server clock and boss simulation belong to Phase 2.
- `client/src/net/connection.ts` — added a no-op `bossAttack` switch arm because `ServerMessage` is exhaustively matched; attack presentation belongs to a later phase.

## Notes

- An interim standalone `bun run check` was denied by tool permissions; typecheck was confirmed as the first stage of `bun run verify` instead.
- All feature code and tests are committed on the phase branch; no lockfiles or generated files were changed.
