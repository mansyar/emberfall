# Phase 2 Verification — Script Restructure and Workflow Docs

- Track: `20261209-test-speed-flake-hardening` (Test speed and flake hardening)
- Phase: 2 — Script Restructure and Workflow Docs
- Date: 2026-12-09
- Branch: `t3/test-speed-flake-hardening`
- Base commit: `56df223210c55ec42a2ca623fa57cf0e9093062f`
- Head commit: `94a6ad7fa75a2151066b94a4b54ae626eb7fac06`
- Result: verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| static | `bun check -b` (via `verify`) | 0 | No type errors in 260 files, 428.89 ms |
| static | `bun lint` (via `verify`) | 0 | `oxlint` clean |
| static | `bun fmt --check` (via `verify`) | 0 | All 287 files formatted |
| unit | `bun run test:unit` (via `verify`) | 0 | 95 files / 1507 tests passed in **53.92 s**; no integration files in the run |
| build | `bun run build` (via `verify`) | 0 | client Vite build 3.34 s; server bundle 116 ms |
| verification | `bun run verify` | 0 | All steps green; `vitest run tests/unit` only. Wall ≈ 58 s (0.43 s typecheck + 53.92 s unit + 3.34 s client build + 0.12 s server build; lint/format negligible) |

Timing comparison for the inner loop: Phase 1 baseline `bun run verify` took
113.9 s wall / 98.82 s Vitest over 116 files and 1660 tests (unit **plus**
integration); Phase 2 `bun run verify` is ≈ 58 s wall / 53.92 s Vitest over 95
files and 1507 tests (unit only). Integration and coverage were deliberately
not repeated inside `verify` (FR-4/FR-5), so the wall-time drop reflects both
scoping and the Phase 1 worker/timeout hardening.

## Task results

- **P2.T1 — done** (`3b186f4`): added `"test:unit": "vitest run tests/unit"` to `package.json`.
- **P2.T2 — done** (`3b186f4`): `verify` is now `bun check -b && bun lint && bun fmt --check && bun run test:unit && bun run build`. `test`, `test:integration`, `test:coverage` are unchanged.
- **P2.T3 — done** (`94a6ad7`): `conductor/workflow.md` Workflow Config now lists `test:unit` and `test:integration`; Development Commands, Before Committing, and the Verification Strategy commands table state the single-run sequence (`verify` = static + unit + build; integration once via `test:integration`; coverage once via `test:coverage`) and explicitly forbid running the full `test` suite inside `verify` and again as integration.
- **P2.T4 — done** (`94a6ad7`): added the Known-Flake Registry (FLAKE-1 restart-leave grace race resolved in Phase 1; FLAKE-2 dawn-cards 7000 ms frame waits known transient, Phase 4 watch) and the Targeted-Rerun Protocol (one targeted `bunx vitest run <file>` rerun; green → record flake, red → real failure; never weaken assertions).
- **P2.T5 — done (audit only, no file change)**: `.github/workflows/ci.yml` references `bun run check` (static job), `bun run lint`, `bun run fmt -- --check`, `bun run test:coverage` (unit job, 80 % gate intact), and `bun run test:e2e:smoke` (wire-change step). None of those script names are renamed or removed by this phase, and CI already runs coverage once, so `ci.yml` was left untouched as the brief expects.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-4 | `test:unit` runs only `tests/unit`; `verify` = check + lint + fmt-check + unit + build with no integration | `package.json` scripts; `bun run verify` output (`vitest run tests/unit`, 95 files, no integration) | done |
| FR-5 | Integration and coverage each run once per layering; workflow docs and CI layering match | `conductor/workflow.md` Workflow Config, Development Commands, Before Committing, Verification Strategy commands table; `ci.yml` audit above | done |
| FR-7 / AC-5 | Known-flake registry and targeted-rerun protocol documented; command list matches `package.json` | `conductor/workflow.md` §§ Known-Flake Registry, Targeted-Rerun Protocol, Verification Strategy Commands | done |
| AC-3 | `verify` executes unit only; documented sequence runs integration exactly once; before/after timings recorded | 113.9 s / 98.82 s Vitest baseline (Phase 1 evidence) vs ≈ 58 s / 53.92 s here; phase-1.md and this report | done (timings); integration-once proof is the documented sequence, gauntlet in Phase 4 |
| CI gate | CI 80 % coverage gate and script references unchanged | `ci.yml` audit (P2.T5), `test:coverage` script unchanged | done |

## Evidence paths

- `conductor/tracks/20261209-test-speed-flake-hardening/verification/phase-2.md`
- Task commits: `3b186f4` (scripts), `94a6ad7` (workflow docs)

## Deviations

None. All changes are inside the phase `Touches` except the evidence file,
which the brief requires. `.github/workflows/ci.yml` is in `Touches` but
intentionally unchanged (P2.T5 audit).

## Notes

- `bun run verify` was run exactly as written, synchronously, and exited 0. The
  Vitest duration (53.92 s) is reported by Vitest itself; total wall time is
  the sum of the reported step durations (no separate stopwatch was run).
- Integration and coverage were not re-run in this phase: layering assigns them
  to later phases (Phase 4 gauntlet), and the brief lists only `bun run verify`
  as this phase's verification command. Their scripts were left unchanged.
- The `bun run check` → `bun check -b --no-script -b` and `bun fmt --check` →
  `bun fmt --no-script --check` expansions in the output are Bun's script
  resolution; both are pre-existing behavior.

## Primary verification

- Guard: ok except generic conductor-state flag on `conductor/workflow.md`, which is an explicit Phase 2 Touches file (not primary-owned state); accepted with that documented reason. No secret/touches violations; squashable.
- Diff reviewed: `test:unit` added; `verify` = static + unit + build; workflow.md single-run layering + FLAKE-1/FLAKE-2 registry + rerun protocol; ci.yml untouched after audit (no renamed references).
- Independently re-ran `bun run verify`: exit 0.
- Squashed 3b186f4+94a6ad7+d3fa615 to 31140e2.
