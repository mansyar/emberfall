# Phase 1 verification — Tuning and Wire Protocol v6

Branch: `feat/20261205-stoke-and-dawn-flare`
Phase base: `4af07cf2d98efa8f30f226edc96bb84ff942bfda`
Commits: `aaba73f` (content tuning + tests), `19deb2f` (protocol v6 + tests)

## What changed

- **Content tuning**: added `stokeSchema` (strict) with `maxCharge`, `chargeMs`, `rangePx`,
  `rangeTolerancePx`, `clearsShadeCharge`, `clearsBruteCharge`, `emberHealPerCleared`, plus the
  tier-order refine (`clearsShadeCharge <= clearsBruteCharge <= maxCharge`); exported
  `StokeSettings`; added required `stoke` to `contentSchema`. Added `STOKE` values
  (100 / 3000 ms / 40 px / 8 px / 34 / 67 / 5) and wired `stoke: STOKE` into `CONTENT` and the
  public exports. No existing tuning value was changed.
- **Protocol v6**: `PROTOCOL_VERSION = 6`; tags `stoke = 25`, `flareFired = 26` (1–24 untouched).
  Added `StokeMessage` (client → server), `FlareFiredMessage` (server → everyone), and
  `SnapshotMessage.flareCharge` (0–100) with the corresponding union membership.
- **Codec**: snapshot payload grew by one byte; `flareCharge` is written/read after `lightRadius`
  and before `ended`. `stoke` encodes as u8 phase (0/1) + u8 charge = 2 payload bytes;
  `flareFired` encodes as u8 charge + u8 tier + u16 cleared + u8 emberHeal = 5 payload bytes.
  Encode-time range assertions and symmetric decode-time bounded reads were added, including a
  v5-tagged frame rejection path (unchanged version check).
- **Placeholders only**: server snapshot broadcasts `flareCharge: 0` with a Phase 2 comment and
  `handleClientMessage` ignores `stoke` with a Phase 2 comment; client dispatch ignores
  `flareFired` with a Phase 3 comment. No stoke behaviour, validation, input, HUD, or docs.
- **Tests**: added content/tuning value + inverted-tier rejection tests; protocol v6 tag,
  payload-size, round-trip, encode/wire range and legacy-tag tests; snapshot fixture now includes
  `flareCharge` and a v5-tagged frame rejection test.

## Test counts

- Test-first baseline (targeted run of the four affected test files, before implementation):
  **4 files failed, 23 failed / 144 passed (167)**.
- Final `bun run verify`: **67 files passed, 929 tests passed (929)**, 0 failed.

## `bun run verify` output summary

```
$ bun check -b && bun lint && bun fmt --check && bun run test && bun run build
✓ No type errors in 150 files across 1 project
$ oxlint                                    (no findings)
$ bun fmt --no-script --check
All 172 files are formatted.
$ vitest run
 Test Files  67 passed (67)
      Tests  929 passed (929)
$ bun run build:client && bun run build:server
✓ built in 2.04s                            (Vite, 905 modules)
Bundled 120 modules in 42ms                 (Bun server build)
```

Exit code: **0**. First attempt failed on formatter output for two test files and one
new encode-validation expectation; both were fixed in the code/tests and the command was re-run
cleanly. No E2E or Docker suite was run (deferred to Phase 4).

## Snapshot byte total

`snapshot-budget.test.ts` fixture encodes to **1177 bytes** — 6-byte length/version header +
1171-byte payload (previous 1176 bytes plus the `flareCharge` u8). Still well under the
8,192-byte frame cap.

## Deviations

- Added encode-time validation for `stoke.phase` (`start` | `stop`) in `assertStokeAndFlareFields`.
  The brief listed charge/tier/cleared/emberHeal explicitly but not phase; rejecting an invalid
  phase is needed for a symmetric codec and is covered by the new protocol test.
- The plan names a `chargePerMs` field while the brief specifies `maxCharge`/`chargeMs`; followed
  the brief as the authoritative assignment.
- Ran `bun fmt tests/unit/content.test.ts tests/unit/protocol.test.ts` (a configured project
  command) to satisfy the format gate after the test edits.
- No files outside the brief's 11-file Touches were committed; the evidence file is uncommitted.

## Primary verification

| Check | Command / method | Result |
|---|---|---|
| Tree | `git status --porcelain` | only `?? .conductor/` and the uncommitted evidence dir; no modified tracked files |
| Scope | `git diff --stat 4af07cf..HEAD` | 11 files, +326/−17 — exactly the brief's Touches; commits `aaba73f`, `19deb2f` |
| Gate | `bun run verify` | exit 0 — 150 typecheck files, oxlint clean, 172 formatted, 67 files / 929 tests, client `index-BP2x99t7.js` 261.95 kB + server 170.41 kB |
| Unit | `bun run test` | `Test Files 67 passed (67)`, `Tests 929 passed (929)`, exit 0 |
| AC-10 | read `shared/src/protocol.ts` diff | `PROTOCOL_VERSION = 6`; tags `stoke: 25`, `flareFired: 26`; 1–24 untouched; `SnapshotMessage.flareCharge` documented 0–100 |
| AC-6 (wire half) | read `shared/src/codec.ts` diff | snapshot `+1` byte, `flareCharge` written/read after `lightRadius`, `boundedU8(100)` on read and `assertIntInRange` on write; `stoke` = 2 payload bytes (u8 phase + u8 charge); `flareFired` = 5 (u8 charge, u8 tier, u16 cleared, u8 emberHeal) with tier 0–2 assertions |
| Snapshot budget | `tests/unit/snapshot-budget.test.ts` | 1,177 bytes (6-byte header + 1,171 payload), under the 8,192 cap |
| Placeholders | diff of `server/src/server.ts`, `client/src/net/connection.ts` | `flareCharge: 0` in `broadcastSnapshot`; server ignores `stoke`; client returns on `flareFired` — no behaviour, no validation |
| Tuning | diff of `content/src/tuning.ts`, `content/src/schemas.ts` | `STOKE` = 100 / 3,000 ms / 40 px / 8 px / 34 / 67 / 5; strict schema with tier-order refine; no existing value changed |

Deviations accepted as the smallest necessary changes: encode-time `stoke.phase` validation
(symmetric codec), and the field-name alignment in this plan (the plan said `chargePerMs`; the
schema and brief use `maxCharge`/`chargeMs`). Formatting was fixed with the permitted
`bun fmt` script. No E2E/Docker run: behaviour is unchanged by this phase and the container
suite is Phase 4's.
