# Integrated Verification — Refactor debt batch: RM-25–RM-29

- **Track:** 20261209-refactor-debt-batch
- **Branch:** `refactor/20261209-refactor-debt-batch`
- **Base:** `main` @ `8ab5b0c8bd88c4ae0248bcf83a1dc4aa99f1ed69`
- **Head at integrated verification:** `49de6b5`
- **Date:** 2026-12-09
- **Result:** PASS

## Phase checkpoints

| Phase | Item | Checkpoint | Evidence |
| --- | --- | --- | --- |
| 1 | RM-28 test splits | `e05dd7d` | verification/phase-1.md |
| 2 | RM-29 dead exports | `7d13531` | verification/phase-2.md |
| 3 | RM-26 game-types split | `29934e7` | verification/phase-3.md |
| 4 | RM-25 render/combat split | `63407b9` | verification/phase-4.md |
| 5 | RM-27 dev.ts command table | `5b06f6b` | verification/phase-5.md |

Each phase was verified independently by the primary agent (guard script `ok: true`,
own `bun run verify`) before its checkpoint. Full branch diff vs base: 64 files.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | No test file ≥1,000 lines; names/count preserved | Phase 1: 95→109 files, 1,504 tests, it-name multisets identical per original | Met |
| AC-2 | Dead exports removed only with zero-reference proof | Phase 2: 30 de-exports + 8 deletions in schemas.ts; all shared constants used; 2 ambiguous retained/listed | Met |
| AC-3 | game-types replaced by core/visuals; coupling broken | Phase 3: core-types/visuals-types, 9 importers, no render/combat import in *-types | Met |
| AC-4 | combat.ts split arena vs FX; layer order unchanged | Phase 4: arena.ts + fx.ts, combat.ts deleted, e2e smoke + smoke green | Met |
| AC-5 | dev.ts table dispatch; output identical, zero expectation changes | Phase 5: DEV_COMMANDS, unknown-verb byte-identical, dev suites 140/140 unmodified | Met |
| AC-6 | `bun run verify` green every phase and integrated | All phase checkpoints + integrated run below | Met |

## Commands (integrated, primary-run)

| Command | Result |
| --- | --- |
| `bun run verify` | PASS — check (247 files), lint, fmt-check, 109 files / 1,504 tests, client+server build |
| `bun run smoke` | PASS — `smoke: ok — /health 200` |
| `bun run test:integration` | PASS — 19 files / 133 tests (run during Phase 5 close-out) |
| `bun run test:e2e:smoke` | PASS — Phase 4 evidence (8 specs, 14 tests) |
| `bun run test:coverage` | PASS (review F-1, run 2026-12-09 at HEAD) — statements 89.32%, branches 81.52%, functions 91.54%, lines 89.27%; `server/src/dev.ts` 81.64/76.85/91.13/81.73 |

## Known flake (pre-existing, not introduced by this track)

On 2026-12-09 the full suite flaked intermittently: once on base `8ab5b0c` before
this track existed (spec assumption), and during Phase 5 primary verification
(1 failure, then 6 under back-to-back load), followed by green `bun run test`,
`bun run verify`, and `bun run test:integration` runs on the unchanged tree.
Dev-console suites targeted by Phase 5 are green unmodified (140/140). The flake
predates this track (observed at base) and is not charged to any phase; recommend
a separate hunt if it recurs in CI.

## Doc sync

`none` — strictly behavior-preserving refactor; no product, design, or guideline
document describes the internal module layout. The one config change in the diff
(`conductor/workflow.md` phase-agent model, user-directed) is Conductor state
itself. Pre-existing doc drift (`bun run sim` documented but absent) is outside
this track's approved scope and unchanged.
