# Refactor debt batch: RM-25–RM-29 — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Execute the five captured refactor items as one behavior-preserving track: split oversized test files, remove dead exports, split the `game-types.ts` hub, split `client/src/render/combat.ts` (1,017 lines) into arena construction vs combat-FX geometry, and replace `server/src/dev.ts` (1,636 lines) verb switches with a command table. No player-visible change.

## Problem / Motivation

Oversized modules concentrate review cost, merge conflicts, and phase-subagent context. Tests: `protocol.test.ts` 2,242 lines, `world.test.ts` 1,419. The type hub couples core and visuals so every render change touches simulation types. Dead exports in shared constants/content schemas mislead readers about the live API (deferred from `20261208-core-seams`). `dev.ts` verb switches are the most-touched playtest tool and the hardest to extend safely.

## Goals & Success Metrics

- **Goal:** Each targeted file split or cleaned with zero behavior change.
- **Metric:** `bun run verify` green at every phase; test count ≥ 1,504 baseline with no deleted/skipped tests; no tuning, wire-format, or gameplay file touched beyond imports/moves.

## Scope

### In Scope

- RM-28: split oversized test files by subject (moves/imports only).
- RM-29: remove provably unused exports from shared constants and content schemas.
- RM-26: split `client/src/game/game-types.ts` into core and visuals modules.
- RM-25: split `render/combat.ts` — arena construction vs combat-FX geometry.
- RM-27: `dev.ts` verb switches → command table dispatch.

### Out of Scope

- Any feature/content work (Gaunt RM-5, arenas RM-21), tuning or wire changes.
- New tooling (e.g. knip), doctor-marker repair, the missing `sim` script.
- Doc rewrites beyond path references forced by a move.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Oversized test files split by subject; assertions, names, and count preserved | must |
| FR-2 | Dead exports removed from `@emberfall/shared` constants and `@emberfall/content` schemas, each proven unused across src, tests, and scripts | must |
| FR-3 | `game-types.ts` split into core and visuals modules; importers updated, no type semantics changed | must |
| FR-4 | `render/combat.ts` split: arena construction separate from combat-FX geometry; layer/canvas ordering preserved | must |
| FR-5 | `dev.ts` dispatches through a command table instead of verb switches; commands, help text, and output unchanged | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Behavior-preserving: identical gameplay, wire bytes, dev-console commands/output, and render output |
| NFR-2 | Existing test assertions unchanged; test edits limited to moves, splits, and imports |
| NFR-3 | Strict typecheck passes (`bun check -b`); no public export removed except FR-2 removals proven unused |
| NFR-4 | Coverage gate (80, new code, excl. client) per workflow config, run at integrated verification |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | Split test files pass; total test count ≥ 1,504 and no test skipped/deleted vs baseline | FR-1 |
| AC-2 | Each removed export has zero remaining references (`grep` + typecheck clean); no other export removed | FR-2 |
| AC-3 | `game-types.ts` gone; core/visuals modules compile; importers resolve | FR-3 |
| AC-4 | `render/combat.ts` arena-construction and FX geometry live in separate modules; e2e/smoke render checks pass | FR-4 |
| AC-5 | `dev.ts` dispatch is table-driven; every prior verb/help/output reproduced by dev-console tests | FR-5 |
| AC-6 | `bun run verify` green at every phase and at integration | FR-1..FR-5, NFR-1 |

## Edge Cases

- Split introduces circular imports or a barrel cycle — resolved by dependency direction, not new shims.
- Re-export shims mask "unused" exports — usage search covers barrel re-exports in src, tests, scripts.
- Test split drops shared helpers/fixtures — helpers move with their consumers, setup semantics identical.
- Dev command table changes help/output ordering — treated as behavior; tests pin current output.
- Render split flips canvas layer order — visual diff caught by e2e/smoke checks.

## Dependencies

- **Tracks:** none — all 16 prior tracks complete on `main`.
- **External:** none.

## Open Questions & Assumptions

- **Assumption:** monorepo packages are unpublished, so removing a proven-unused export has no external consumers.
- **Assumption:** one unidentified flaky test observed 2026-12-09 (1,504 tests; failed once, green twice after) is pre-existing; a phase failing only that test must reproduce it on base before being charged to the phase.

## References

- `conductor/roadmap.md` RM-25–RM-29; `conductor/archive/20261208-core-seams/spec.md` (deferred dead exports); `conductor/workflow.md` (verify/coverage config).
