# Phase 4 Verification — CI Actions Upgrade & Revive Flake Hardening

- **Track:** 20261207-sim-client-cleanup — Modularize world.ts and game.ts + Resolve RM-8 Tech Debt
- **Phase:** 4 — CI Actions Upgrade & Revive Flake Hardening
- **Date:** 2026-12-07
- **Branch:** `chore/20261207-sim-client-cleanup`
- **Base commit:** `69a15ade575bb5369661a05ec7110293f4e118a6`
- **Head commit (task changes):** `4176abaaf98061752a1a1df7fbac23abb7f20b1c`
- **Result:** verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| static | `bun check -b` | 0 | No type errors in 203 files across 1 project |
| static | `bun lint` (oxlint) | 0 | No lint findings |
| static | `bun fmt --check` | 0 | All 229 files are formatted |
| static | `bun run build` | 0 | Client built (931 modules transformed); server bundled (128 modules, 198.0 KB) |
| unit + integration | `bun run test` | 0 | 80 test files passed, 1220 tests passed |
| integration | `bunx vitest run tests/integration/revive.test.ts` | 0 | 1 file passed, 7 tests passed (single run) |
| integration (flake loop) | `bunx vitest run tests/integration/revive.test.ts` × 10 | 0 (×10) | 7 passed (7) on every one of the 10 consecutive runs; no `hp 50 vs 100` failure |
| smoke | `bun run smoke` | 0 | `smoke: ok — /health 200 on port 58711` |
| phase command | `bun run verify && bun run smoke` | 0 | All of the above passed in one synchronous foreground run |

### 10 consecutive revive-test runs

| Run | Exit | Tests |
| --- | --- | --- |
| 1 | 0 | 7 passed (7) |
| 2 | 0 | 7 passed (7) |
| 3 | 0 | 7 passed (7) |
| 4 | 0 | 7 passed (7) |
| 5 | 0 | 7 passed (7) |
| 6 | 0 | 7 passed (7) |
| 7 | 0 | 7 passed (7) |
| 8 | 0 | 7 passed (7) |
| 9 | 0 | 7 passed (7) |
| 10 | 0 | 7 passed (7) |

Raw log: `.conductor/evidence/phase-4-revive-10x.log`.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-3 / AC-3 | `.github/workflows/ci.yml` has no `@v4` for `actions/checkout` or `actions/cache`; uses Node 24-compatible majors | 3 × `actions/checkout@v7`, 4 × `actions/cache@v6` in `ci.yml`; `oven-sh/setup-bun@v2` and all job definitions, triggers and inputs unchanged; commit `d24ff64` | Verified |
| FR-4 / AC-4 | `tests/integration/revive.test.ts` passes 10 consecutive runs without the `hp 50 vs 100` failure | 10/10 runs exit 0 with 7/7 tests passing; `.conductor/evidence/phase-4-revive-10x.log`; commit `4176aba` | Verified |
| NFR-2 | Behavior preservation; no weakened product assertions | `bun run test`: 1220/1220 passed; hp 50, bleedout, revive-count and event assertions retained in `revive.test.ts` | Verified |
| NFR-3 / AC-3 / AC-4 quality gates | `bun run verify` clean plus smoke | `bun run verify && bun run smoke` exit 0 (typecheck, lint, format, 1220 tests, builds, `/health` 200) | Verified |

## Evidence paths

- `conductor/tracks/20261207-sim-client-cleanup/verification/phase-4.md` (this report)
- `.conductor/evidence/phase-4-revive-10x.log` (raw 10-run transcript summaries)

## Deviations

None. Changes stayed within `.github/workflows/ci.yml` and `tests/integration/revive.test.ts`; no Conductor state or product files were edited by this subagent.

## Notes

- **P4.T1:** Used the brief's pre-fetched 2026-12-07 release data (`actions/checkout` v7.0.1 → `@v7`, `actions/cache` v6.1.0 → `@v6`); `oven-sh/setup-bun@v2` was intentionally kept. No web access was used, per the brief.
- **P4.T2 root cause:** `TestClient.waitFor` removes only the *first* matching frame from its unclaimed queue. A wait for `downed === true` therefore leaves earlier pre-down snapshots (`hp: 100, downed: false`) queued; a later `downed === false` wait can match one of those stale frames before the downed → revived transition arrives.
- **Fix:** Added `revivedSnapshot()`, which requires `snapshot.tick > downed.tick` (strictly newer than the downed snapshot observed on that socket) **and** `downed === false` **and** `hp === floor(BASE_MAX_HP * 0.5)`. Both revive-success tests use it; the "down again" wait is likewise tick-gated relative to the post-revive snapshot. No HP or revive assertion was removed or relaxed — the `hp === 50` check moved into the synchronization predicate and remains asserted in the `toMatchObject` checks.
- The Vite build emitted a pre-existing `INEFFECTIVE_DYNAMIC_IMPORT` notice for `pixi.js` (static + dynamic imports in unrelated client modules). It is unrelated to this phase and non-fatal; `bun run verify` exited 0.
- Commits: `d24ff64` (CI actions), `4176aba` (revive flake fix). This evidence file is committed separately as a docs commit.


## Primary verification

- Command: `bun run verify && bun run smoke`
- Exit code: `0`
- Result: **pass** — `bun check -b` (203 files), `oxlint` (0 warnings/errors), `bun fmt --check` (229 files), `vitest run` (80/80 files, 1,220/1,220 tests), `bun run build`, and `bun run smoke` (`/health 200`) all passed cleanly.
- Checkpoint: `f48d8ad`
