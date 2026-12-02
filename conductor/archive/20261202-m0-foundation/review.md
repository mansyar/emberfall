# Review: M0 Foundation: Rooms, Sync, and Deploy

- **Track:** `20261202-m0-foundation`
- **Type:** `mvp`
- **Branch:** `feat/20261202-m0-foundation`
- **Range:** `7cf68e6..09b7ebf`
- **Date:** `2026-12-02`
- **Verdict:** `PASS`

## Summary

M0 is functionally complete: every primary check is green, the six phases are verified, and
the two-client container E2E passes locally and in CI. Round 1 returned BLOCK on six
findings: a non-finite `state` frame could stop room snapshots (High), the CI E2E filter
missed client and static changes, the cadence test was too loose, the WebSocket had no
payload cap, the workspace dependency edges were implicit, and the integrated FR trace was
mis-keyed. Phase R1 fixed all six with tests or configuration. The delta re-review returned
PASS with no new findings; the reviewer independently ran the suite (105 tests). AC-7 and
AC-8 remain merge-gated on the `main` run.

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| test | `bun run test` | pass, 105 tests | run at `5011757` |
| integration | `bun run test:integration` | pass, 45 tests | run at `5011757` |
| coverage | `bun run test:coverage` | pass, 96.53% lines | run at `5011757` |
| lint | `bun run lint` | pass | oxlint clean |
| typecheck | `bun run check` | pass, 33 files | run at `5011757` |
| build | `bun run build` | pass | 765 client modules, 12.36 KB server |
| E2E | `bun run test:e2e:smoke` | pass, 1 test 8.5 s | container image |
| container | `bun run smoke:container` | pass | `/health` 200, client served |
| CI | PR run 46828039719 | pass | static 9 s, unit 9 s, docker 43 s, deploy skipped |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | `package.json`, root scripts | clean clone, `verify` | covered |
| FR-2 | `shared/src/protocol.ts`, `codec.ts` | codec tests incl. non-finite rejection | covered |
| FR-3 | `server/src/rooms.ts` | `tests/integration/rooms.test.ts` | covered |
| FR-4 | `client/src/ui/lobby.ts`, `main.ts`, `hud.ts` | E2E | covered |
| FR-5 | 20 Hz client/server timers | integration cadence (6-12 per 400 ms) | covered |
| FR-6 | `client/src/game/movement.ts`, `interpolation.ts` | 23 unit tests | covered |
| FR-7 | `server/src/server.ts` `/health` | integration, smoke, container | covered |
| FR-8 | `Dockerfile`, `ci.yml`, container smoke | PR docker job; `main` publish merge-gated | partial |
| FR-9 | `ci.yml` deploy job | PR has no deploy; `main` paths merge-gated | partial |
| FR-10 | `README.md` | clean clone at `c7059b8` | covered |
| NFR-1 | 20 Hz, 100 ms, 250 ms cap | code and unit tests | covered |
| NFR-2 | verify ~3.3 s; CI under 2 min | runs above | covered |
| NFR-3 | no persistence/accounts/PII | no database code | covered |
| NFR-4 | versioned protocol, safe alphabet | codec and room tests | covered |
| NFR-5 | fixed 1280×720, keyboard/mouse | playfield and E2E viewports | covered |
| NFR-6 | strict TS, 80% on shared/server | 96.5% lines; `server.ts` behavioral only | partial |
| AC-1 | dev servers | clean-clone 200/200 | covered |
| AC-2 | two contexts through the image | container E2E | covered |
| AC-3 | codec round-trip/rejection | 26 tests | covered |
| AC-4 | `bun run verify` | exit 0 | covered |
| AC-5 | `/health` server and container | smoke runs | covered |
| AC-6 | PR docker job | runs 46824753078, 46825728200 | covered |
| AC-7 | `main` GHCR tags | PR publishes nothing; `main` unexecuted | partial |
| AC-8 | `main` deploy skip/call | PR has no deploy; `main` unexecuted | partial |
| AC-9 | clean-clone commands | install, verify, dev at `c7059b8` | covered |

## Findings

### Critical

- None.

### High

- **F1 — A non-finite state frame permanently stops a room's snapshots**
  - **File:** `server/src/server.ts:191-210` (with `shared/src/codec.ts:59-63` and `:303-308`)
  - **What:** `handleState` stores `x`, `y`, and `aim` without a finiteness check.
    `Reader.f32` does not reject NaN or Infinity, and `assertFinite` runs only on encode
    against the double. A raw state frame with a NaN float is accepted; every later
    `broadcastSnapshot` then throws inside `encodeMessage`, the catch returns, and no
    player in the room receives another snapshot. Float32 overflow (`x = 1e39`) passes
    the double check, is written as Infinity, and peers interpolate it into NaN.
  - **Why:** This is a remote denial of the core multiplayer loop for up to four players,
    caused by one small frame, and it violates FR-2's "malformed input is rejected
    without crashing".
  - **Fix:** Reject non-finite floats in `Reader.f32`, require
    `Number.isFinite(Math.fround(value))` in `assertFinite`, and guard
    `handleState` before assigning.
  - **Requirement:** FR-2
  - **Test gap:** Unit test that `encodeMessage` rejects `x = 1e39`; integration test
    that a hand-built NaN state frame is rejected and the room keeps receiving finite
    snapshots.

### Medium

- **F2 — The E2E trigger misses movement, interpolation, and static-serving changes**
  - **File:** `.github/workflows/ci.yml:76`
  - **What:** The filter only matches `shared/`, `client/src/net/`, and
    `server/src/(rooms|server).ts`. Changes under `client/src/game/`, `client/src/main.ts`,
    and `server/src/static.ts` skip the E2E, so the docker job only builds and probes
    `/health`.
  - **Why:** A PR that breaks movement, interpolation, the 20 Hz upload, or static
    serving still goes green.
  - **Fix:** Broaden the regex to `^(shared/|client/|server/)` (content and docs stay
    excluded).
  - **Requirement:** AC-2
  - **Test gap:** CI regression coverage for movement/interpolation/static changes.

- **F3 — The 20 Hz cadence test passes at 10 Hz**
  - **File:** `tests/integration/rooms.test.ts:339-352`
  - **What:** The 400 ms window asserts only `ticks.length >= 4`; a halved tick still
    passes.
  - **Why:** FR-5 and NFR-1's headline rate have no test that fails on a 2× regression.
  - **Fix:** Assert 6-12 snapshots in the 400 ms window and keep the increasing-tick
    check.
  - **Requirement:** FR-5
  - **Test gap:** Tighten the existing test.

- **F4 — WebSocket frames can buffer 16 MB before the 8 KB protocol check**
  - **File:** `server/src/server.ts:329-336`
  - **What:** No `maxPayloadLength` is set, so Bun buffers up to its 16 MB default before
    `decodeMessage` rejects the frame.
  - **Why:** The public endpoint is unauthenticated; repeated 16 MB frames are a cheap
    memory-pressure path on a single small replica. Legit frames are under 200 bytes.
  - **Fix:** Set `maxPayloadLength: MAX_FRAME_BYTES + 4` in the WebSocket options.
  - **Requirement:** none (hardening)
  - **Test gap:** none; the decoder already rejects oversized frames.

### Low

- **F5 — Workspace packages do not declare `@emberfall/shared`**
  - **File:** `client/package.json:9-11`, `server/package.json`
  - **What:** Both import the shared package but only the root declares it as a
    devDependency.
  - **Why:** Resolution relies on the root hoist; package-scoped installs and dependency
    tools cannot see the edge.
  - **Fix:** Declare `"@emberfall/shared": "workspace:*"` in client and server
    dependencies; keep or drop the root entry based on what Bun needs for the root tests.
  - **Requirement:** none
  - **Test gap:** none.

- **F6 — The integrated FR trace is keyed to different requirements than the spec**
  - **File:** `conductor/archive/20261202-m0-foundation/verification/integrated.md:26-35`
  - **What:** FR-1..FR-10 are relabelled (join, players, playfield, roster, ...), so the
    milestone artifact does not trace to the approved IDs.
  - **Why:** A reader cannot map evidence to the spec; FR-2 and FR-7 look unverified.
  - **Fix:** Re-key the table to the spec definitions.
  - **Requirement:** FR-1..FR-10
  - **Test gap:** none.

## Overrides

- None.

## Plan compliance

All six phases have a Result, Checkpoint, and Evidence; 25/25 tasks are checked and the
union of phase diffs matches the Touches plus documented deviations. Phase 3's task order
(T4 before T3) is documented. Coverage became a hard gate in Phase 5; the final number is
green and CI enforces it. `metadata.json` still shows `in_progress` and `pr_url: null`,
which is expected until completion.

## Out of scope

Combat, enemies, fire, waves, upgrades, audio, SQLite, accounts, reconnect, host
migration, PWA/Tauri, gamepad, mobile, AFK badges, and the full 2-4 client suite on
`main`. AC-7/AC-8 remain merge-gated.

## Debt

- None. F5 is fixed in Phase R1; if the root workspace link cannot be removed without
  breaking root test resolution, the reason is recorded in the Phase R1 evidence.

## Doc sync

Complete: integrated evidence refreshed to `5011757`; Phase R1 evidence headers completed.
No product or guideline changes. Tech-stack was synced in the pre-review pass (`4bb828a`).

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 1 | 3 | 2 | 0 |
| 2 | PASS | 0 | 0 | 0 | 0 | 6 |
