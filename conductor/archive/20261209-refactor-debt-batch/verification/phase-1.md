# Phase 1 Verification — Split oversized test files by subject (RM-28)

- **Track:** 20261209-refactor-debt-batch (Refactor debt batch: RM-25–RM-29)
- **Phase:** 1 — Split oversized test files by subject (P1.T1–P1.T5)
- **Date:** 2026-12-09
- **Branch:** `refactor/20261209-refactor-debt-batch`
- **Base:** `07ef35a95386271dc2f451760d4dc1fc472ff8a5`
- **Head (before this evidence file):** `5ccf22084fa616056f8aa38e3315c8e11ff267d2`

## Result

PASS. All five oversized test files were split by subject into same-directory files
(no test file reaches 1,000 lines), test-name conservation holds exactly (393 `it`
names before = after, per-file multisets identical), and the full `bun run verify`
suite passes with the baseline test total unchanged: **109 test files, 1,504 tests**
(baseline at base `8ab5b0c`: 95 files, 1,504 tests; +14 files from the splits, +0 tests).

## Commits

| Commit | Subject |
| --- | --- |
| `4c70d37` | refactor(tests): split protocol tests into codec and messages files |
| `32747f6` | refactor(tests): split world tests into lifecycle and systems files |
| `13067c9` | refactor(tests): split dev-edits tests by verb group |
| `35ecf34` | refactor(tests): split dev-console integration tests by subject |
| `5ccf220` | refactor(tests): split content tests by subject |

## Commands

| Command | Where | Result |
| --- | --- | --- |
| `bunx vitest run tests/unit/protocol-codec.test.ts tests/unit/protocol-messages.test.ts` | per-split (protocol) | 2 files, 150 tests passed |
| `bunx vitest run tests/unit/world-lifecycle.test.ts tests/unit/world-systems.test.ts` | per-split (world) | 2 files, 92 tests passed |
| `bunx vitest run tests/unit/dev-edits-{spawn,set,player,world,loadout}.test.ts` | per-split (dev-edits) | 5 files, 57 tests passed |
| `bunx vitest run tests/integration/dev-console-{inspection,progression,edits,boss,gate}.test.ts` | per-split (dev-console) | 5 files, 33 tests passed (8.86s) |
| `bunx vitest run tests/unit/content-{weapons,enemies,cards,world,bosses}.test.ts` | per-split (content) | 5 files, 86 tests passed |
| `bun run fmt` | repo-wide format of new files | only new files changed; tracked files untouched |
| `bun run check` | typecheck (`bun check -b --no-script`) | No type errors in 245 files |
| `bun run lint` | oxlint | clean (9 initial unused-import warnings from word-filter false positives removed before commit) |
| `bun run verify` (foreground, synchronous) | `bun check -b` → `bun lint` → `bun fmt --check` → `bun run test` → `bun run build` | **PASS** — No type errors in 245 files; All 271 files formatted; Test Files 109 passed (109); Tests 1504 passed (1504); client + server builds succeed |

## Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| AC-1 | No test file exceeds 1,000 lines; every split file is under the limit | Repo-wide scan after fmt: 0 files ≥1,000 lines; largest is `protocol-messages.test.ts` at 915 lines (table below) |
| FR-1 | Tests preserved 1:1 — same `it` names, same total count, no assertion changes | Static `it(` name extraction before/after: protocol 125=125, world 92=92, dev-edits 57=57, content 86=86, dev-console 33=33 (multisets identical, 0 missing / 0 extra); full suite 1,504 tests passed before-break baseline and after |
| AC-1 (supporting) | Verify pipeline green | `bun run verify` exit 0 in foreground: typecheck, lint, fmt-check, 109 files / 1,504 tests, build |

Note on the known flake protocol: the single full verify run was green on the first
attempt (1,504/1,504), so no re-run or base-reproduction was needed.

## Before / after test counts and line counts

### protocol.test.ts (2,242 lines, 125 its) →

| File | Lines | `it` count |
| --- | ---: | ---: |
| `tests/unit/protocol-codec.test.ts` | 897 | 62 |
| `tests/unit/protocol-messages.test.ts` | 915 | 63 |
| `tests/unit/protocol-fixtures.ts` (shared helpers) | 500 | — |

### world.test.ts (1,419 lines, 92 its) →

| File | Lines | `it` count |
| --- | ---: | ---: |
| `tests/unit/world-lifecycle.test.ts` | 671 | 50 |
| `tests/unit/world-systems.test.ts` | 669 | 42 |
| `tests/unit/world-fixtures.ts` (shared helpers) | 99 | — |

### dev-edits.test.ts (1,117 lines, 57 its) →

| File | Lines | `it` count |
| --- | ---: | ---: |
| `tests/unit/dev-edits-spawn.test.ts` | 175 | 11 |
| `tests/unit/dev-edits-set.test.ts` | 143 | 8 |
| `tests/unit/dev-edits-player.test.ts` | 235 | 13 |
| `tests/unit/dev-edits-world.test.ts` | 253 | 13 |
| `tests/unit/dev-edits-loadout.test.ts` | 233 | 12 |
| `tests/unit/dev-edits-fixtures.ts` (shared helpers) | 86 | — |

### content.test.ts (1,017 lines, 86 its) →

| File | Lines | `it` count |
| --- | ---: | ---: |
| `tests/unit/content-weapons.test.ts` | 293 | 24 |
| `tests/unit/content-enemies.test.ts` | 87 | 9 |
| `tests/unit/content-cards.test.ts` | 187 | 12 |
| `tests/unit/content-world.test.ts` | 265 | 28 |
| `tests/unit/content-bosses.test.ts` | 168 | 13 |
| `tests/unit/content-fixtures.ts` (shared helpers) | 66 | — |

### dev-console.test.ts (1,142 lines, 33 its) →

| File | Lines | `it` count |
| --- | ---: | ---: |
| `tests/integration/dev-console-inspection.test.ts` | 156 | 7 |
| `tests/integration/dev-console-progression.test.ts` | 139 | 5 |
| `tests/integration/dev-console-edits.test.ts` | 365 | 9 |
| `tests/integration/dev-console-boss.test.ts` | 268 | 8 |
| `tests/integration/dev-console-gate.test.ts` | 100 | 4 |
| `tests/integration/dev-console-fixtures.ts` (harness + helpers) | 220 | — |

Originals `protocol.test.ts`, `world.test.ts`, `dev-edits.test.ts`, `content.test.ts`,
and `dev-console.test.ts` were deleted in their respective task commits; all splits
live in the same directories as their originals, so relative import paths are unchanged.

## Deviations

1. **Shared `*-fixtures.ts` helper files (smallest necessary outside-Touches change).**
   The brief's Touches globs name the split `*.test.ts` outputs and the five originals.
   Shared pre-describe helpers (fixtures, raw-frame writers, context builders, harness
   functions) were extracted once into same-directory `protocol-fixtures.ts`,
   `world-fixtures.ts`, `dev-edits-fixtures.ts`, `content-fixtures.ts`, and
   `dev-console-fixtures.ts`, imported by the splits — rather than duplicating helpers
   per file. These five files fall outside the literal Touches globs and are recorded
   here as the smallest necessary deviation. Fixtures contain no tests and are not
   picked up as test files (109 test files = 95 baseline − 5 originals + 19 splits).
2. **Dev-console harness state lives in the fixtures module.**
   The original harness used module-level `harness`/`clients` globals plus top-level
   `beforeEach`/`afterEach`. The fixtures module now holds that state behind
   `devConsoleHarness` with `currentHarness()`, `startDevConsoleHarness()`, and
   `stopDevConsoleHarness()`; each split file keeps an identical
   `beforeEach(start)` / `afterEach(stop)` pair, preserving per-test server lifecycle
   semantics exactly. This was required so five files can share one harness definition
   without duplicating it.
3. **Content split at `it`-block level, keeping original describe names.**
   `content definitions` / `content validation` describes span multiple subjects, so
   those describes were split by test subject while preserving each original describe
   name in its destination file and the original relative order of tests. The whole
   `warden boss content` describe moved intact to `content-bosses.test.ts`.

## Notes

- Splits were produced mechanically from the original files (describe/`it` blocks moved
  verbatim, imports filtered per output file, then `bun fmt`); no assertion, title, or
  ordering changes inside any test.
- Type-only fixture exports (`SpawnData`, `SpawnAtData`, `StateData`, `HelpData`,
  `RawSnapshotOptions`, `DevResponse`, `SweepResponse`) are imported with `import type`
  in the split files to satisfy `verbatimModuleSyntax` (TS1484).
- Nine unused fixture imports caused by identifier matches inside test-name strings were
  removed (`ping`, `messages`, `welcome`, `flareFired`, `chainArc`, `bellPulse`, `join`,
  `dev`); final lint run is warning-free.
- Evidence paths: this file; baseline `it`-name inventory captured pre-split at
  `.conductor/evidence/phase1-baseline-it-names.json` (untracked working evidence);
  task commits `4c70d37`…`5ccf220` on `refactor/20261209-refactor-debt-batch`.
