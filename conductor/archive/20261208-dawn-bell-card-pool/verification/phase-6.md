# Phase 6 Verification — Wire E2E Smoke & Coverage Verification

- **Track:** 20261208-dawn-bell-card-pool — Dawn Bell and the full ~22-card pool
- **Phase:** 6 — Wire E2E Smoke & Coverage Verification
- **Date:** 2026-12-08
- **Branch:** `feat/20261208-dawn-bell-card-pool`
- **Base commit:** `698a37716185b2e9f52849027b5fd8946d7058b3`
- **Head commit at verification:** `698a37716185b2e9f52849027b5fd8946d7058b3` (unchanged from base; no source or test changes were needed in this phase)
- **Evidence commit:** the conventional task commit containing this report (`test(e2e): verify protocol v10 smoke and coverage gate`)
- **Result:** **verified**

## Commands

| Layer | Command | Exit | Summary |
|-------|---------|------|---------|
| infra | `docker build -t emberfall:test .` | 0 | Rebuilt the test image from the current branch (`sha256:c8858ac99381f219b1a000625a554547e56ef863a5eb4b85e1812ac125219feb`); the previous image was stale (2026-12-07). Client Vite build and server Bun build succeeded inside the image. |
| test | `bun run test:coverage` | 0 | 90 test files / 1,446 tests passed. Coverage: statements 93.41% (3121/3341), branches 86.29% (1921/2226), functions 96.63% (316/327), lines 93.38% (3061/3278). |
| e2e | `bun run test:e2e:smoke` | 0 | All 8 spec files / 14 tests passed against the rebuilt `emberfall:test` image with two WebGL browser clients per test (`DEV_TOOLS=1`). |
| verify | `bun run verify && bun run test:e2e:smoke && bun run test:coverage` | 0 | Exact phase command, run synchronously. Typecheck (214 files), oxlint, format check (240 files), Vitest (90 files / 1,446 tests), client + server builds, all E2E specs (14 tests), and the coverage gate all passed. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|----|-----------|----------|--------|
| FR-4 | Wire protocol v10 across server and clients (`PROTOCOL_VERSION = 10`, `slowed` flag, `bellPulse`, `shield`, 4-card offers) | `tests/unit/protocol.test.ts` (v10 round trips, v9 rejection, 1–4 card offer validation); E2E `tests/e2e/smoke.spec.ts` (two real clients join one room, share snapshots, see each other move and the same kill) and `tests/e2e/dev-console.spec.ts` (real `/ws` dev commands, forced night/spawn, dawn on both clients); all 14 E2E tests in the exact-command log | verified |
| FR-10 | Second Dawn yields 4 unique valid cards with the tag-synergy guarantee and a clean 4-card dawn overlay | `tests/unit/phase-3-cards.test.ts:292` (four-card offer with Second Dawn, exclusions intact); `tests/unit/client-phase5-card-pool.test.ts` (four-card UI and `card second_dawn` command); `tests/e2e/dev-console.spec.ts:81-82` (dawn visible on both clients) | verified |
| NFR-1 | Binary snapshots well under 8 KB and targeting < 2 KB at 4 players + 40 enemies | `tests/unit/snapshot-budget.test.ts:88` (four-player, forty-enemy boss snapshot encodes in 1270 bytes, under the 2 KB cap; `MAX_FRAME_BYTES = 8192`); `tests/unit/protocol.test.ts:625,665`; covered by both Vitest runs in the exact-command log | verified |
| NFR-3 | New `shared/` and `server/` code meets the >= 80% coverage gate | `bun run test:coverage` and the exact-command log: aggregate statements 93.41%, branches 86.29%, functions 96.63%, lines 93.38%, all >= 80%. All included `shared/src/**` and `server/src/**` files are >= 80% on all four metrics except branch coverage in the pre-existing `server/src/dev.ts` (78.19%) and `server/src/sim/nights.ts` (76.31%); neither file was newly added by this track, and the configured gate is aggregate. No new file fell below 80%. | verified |
| AC-8 | Server tests verify 4 unique Second Dawn cards with the tag guarantee; 2-client E2E smoke passes on protocol v10 | `tests/unit/phase-3-cards.test.ts:292`; `bun run test:e2e:smoke` exit 0 (8 specs / 14 tests, including smoke and dev-console specs with two real browsers); full log at `.conductor/evidence/phase-6-verify.log` | verified |
| AC-9 | Client build, visual verification and dev console card commands succeed cleanly | `bun run verify` exit 0 (client Vite build + server Bun build); `tests/unit/client-phase5-card-pool.test.ts` (pulse ring, slowed markers, overshield, 4-card dawn UI, bell cooldown, all 22 card commands including `w_bell`); E2E art/audio/boss/restart/stoke specs and dev-console spec passed with zero page errors | verified |

## Evidence paths

- `.conductor/evidence/phase-6-verify.log` — full raw stdout/stderr of the exact verification chain, including the three coverage summaries and per-file tables.
- `conductor/tracks/20261208-dawn-bell-card-pool/verification/phase-6.md` — this report.
- `tests/e2e/run-smoke.ts` — harness: builds no image itself; requires `emberfall:test`, starts it with `DEV_TOOLS=1`, polls `/health`, and runs every `tests/e2e/*.spec.ts` in a separate browser process.
- `tests/e2e/smoke.spec.ts` — two-client v10 room join, roster/fire/enemy parity, movement propagation, shared kill and downed teammate.
- `tests/e2e/dev-console.spec.ts` — two-client real `/ws` dev commands, forced night/spawn and dawn overlay on both clients.
- `tests/unit/protocol.test.ts`, `tests/unit/phase-3-cards.test.ts`, `tests/unit/snapshot-budget.test.ts`, `tests/unit/client-phase5-card-pool.test.ts` — unit evidence for the criteria above.
- `vitest.config.ts` — coverage include/exclude list and aggregate 80% thresholds for statements, branches, functions and lines.

## Deviations

| File | Reason |
|------|--------|
| `package.json` / `scripts/sim.ts` | No `sim` script or `scripts/sim.ts` exists in this repo (only `scripts/dev.ts`, `smoke.ts`, `container-smoke.ts`, `fetch-assets.ts`). The brief's sim check is conditional ("if so, run it"), so no balance-sim harness or package script was invented. Likewise `tests/e2e/*.spec.ts` and `scripts/sim.ts` needed no edits: grep found no hardcoded card-count assertions affected by the 22-card pool (`Ammo 12/12` in `smoke.spec.ts` is the default pistol magazine), and the existing 2-client smoke plus dev-console dawn tests already cover protocol v10 end to end. |
| `tests/e2e/*` | No new E2E assertion was added. The brief permits keeping smoke fast and focused on v10 connectivity and movement; that coverage already exists and passed against a freshly rebuilt image. Adding a Dawn Bell/4-card browser assertion would duplicate the server unit evidence and lengthen the smoke run without changing the verification result. |

No files outside the brief's `Touches` were modified in source or tests. No plan, spec, metadata, track registry, product doc, review or PR file was edited.

## Notes

- Docker image `emberfall:test` was rebuilt from the current branch before E2E. Testing against the pre-existing image (created 2026-12-07, before all branch commits) would not have exercised the v10 / 22-card code.
- `bun run verify` and `bun run test:coverage` were each run twice (independently and inside the exact chain); both runs passed with identical results, so no failing fix was retried.
- Coverage uses one aggregate threshold, not per-file gates (`vitest.config.ts`): 80% each for statements, branches, functions and lines over `shared/src/**/*.ts`, `server/src/dev.ts`, `server/src/rooms.ts`, `server/src/static.ts` and `server/src/sim/**/*.ts`. `client/**`, `tests/e2e/**`, `node_modules` and `dist` are excluded.
- `server/src/sim/nights.ts` was modified (not introduced) by track commit `cefa594`; its 76.31% branch figure is below 80% only at per-file granularity and does not affect the aggregate gate. `server/src/dev.ts` is a long-standing pre-existing file (78.19% branches). No newly added `shared/` or `server/` file is below 80%.
- No product or design decision was required. No subagents, user questions, web access, or git push/merge/rebase/reset/clean/switch/checkout/tag/stash were used.

## Primary verification

- **Command:** `bun run verify && bun run test:e2e:smoke && bun run test:coverage`
- **Exit code:** `0`
- **Summary:** Independently verified typecheck (214 files), oxlint (0 warnings, 0 errors), format check (240 files), Vitest (90 files / 1,446 tests), client Vite build, server Bun build, 8 E2E specs / 14 Playwright tests with 2 real browsers each, and coverage (93.41% statements, 86.29% branches, 96.63% functions, 93.38% lines — all >= 80%).
- **Result:** verified (checkpoint `45a9551`)
