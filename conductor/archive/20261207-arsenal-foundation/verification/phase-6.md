# Phase 6 Verification — Dev Console `weapon <id>` Command and End-to-End Verification

- Track: 20261207-arsenal-foundation
- Phase: 6
- Date: 2026-12-08
- Branch: feat/20261207-arsenal-foundation
- Base commit: 46e62a544f16db6d60dee2ecec159943a8e18a8c
- Head commit: cd0c824847cba108d6504a8d6f97d7897f7e8883
- Task commits: `cd0c824847cba108d6504a8d6f97d7897f7e8883` (P6.T1)
- Result: verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Failing tests (test-first) | `bunx vitest run tests/unit/dev-edits.test.ts tests/unit/dev-parser.test.ts tests/unit/client-dev-autocomplete.test.ts tests/integration/dev-console.test.ts` | 1 | 8 expected failures: missing `weapon` verb, missing `weaponId` in loadout/help, missing `weapon` autocomplete, and missing integration push/gate coverage. |
| Targeted tests (after implementation) | `bunx vitest run tests/unit/dev-edits.test.ts tests/unit/dev-parser.test.ts tests/unit/client-dev-autocomplete.test.ts tests/integration/dev-console.test.ts` | 0 | 4 test files passed; 110 tests passed. |
| Typecheck | `bun check -b` | 0 | No type errors in 203 files across 1 project. |
| Lint | `bun lint` | 0 | oxlint found no findings. |
| Format | `bun fmt --check` | 0 | All 229 files are formatted. |
| Tests | `bun run test` | 0 | 80 test files passed; 1283 tests passed. |
| Build | `bun run build` | 0 | Client Vite build (931 modules) and server Bun build (128 modules) succeeded. |
| Full verification | `bun run verify` | 0 | All five layers above passed in sequence. |
| Coverage | `bun run test:coverage` | 0 | 80 files / 1283 tests passed; statements 92.77%, branches 86.31%, functions 96.02%, lines 92.73% (all >= 80% thresholds). |
| E2E image | `docker build -t emberfall:test .` | 0 | Rebuilt the `emberfall:test` image from the committed Phase 6 sources before E2E. |
| E2E smoke | `bun run test:e2e:smoke` | 0 | All 8 Playwright specs passed (14 tests): art, audio, boss, dev-console, restart, revive, smoke, stoke. |
| Final chain | `bun run verify && bun run test:coverage && bun run test:e2e:smoke` | 0 | Exact required command passed synchronously with no retries. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-8 | Server-authoritative `weapon <id>` dev command, gated by `DEV_TOOLS=1`, equips any valid weapon, pushes an updated `LoadoutMessage` and snapshot immediately, and supports client tab-completion. | `server/src/dev.ts` `DEV_COMMANDS` entry, `case 'weapon'` (exact `weaponById`, `ensurePlayer` + `state.weaponId`, summary data `{playerId, weaponId, wireId, name}`), and `weaponId` in loadout/player inspections; `server/src/server.ts` `handleDevText` pushes room loadouts and a fresh snapshot for `weapon`; `client/src/dev/autocomplete.ts` `DEV_VERBS` entry and `WEAPON_IDS` first-argument completion; tests in `tests/unit/dev-edits.test.ts`, `tests/integration/dev-console.test.ts`, `tests/unit/client-dev-autocomplete.test.ts`. | pass |
| AC-8 | With `DEV_TOOLS=1`, `weapon scatter`/`weapon needle` equip immediately and unknown IDs get a clear error; with `DEV_TOOLS` unset, no dev handler exists. | Unit tests equip all three valid ids while preserving passive stacks/tag and reject unknown, missing, extra-token and case-mismatched ids with `invalid_args` listing valid ids and no state change; integration tests assert a loadout frame with `weaponId: 2`, a snapshot player with `weaponId: 2`, and `state.weaponId === 'scatter'`; production-gate test sends the new verb with `DEV_TOOLS: ''` and receives `protocol_error` (`Frames must be binary.`) with no `devResult`. | pass |
| AC-9 | 2-client Playwright E2E smoke passes against protocol v8. | `docker build -t emberfall:test .` rebuilt the test image; `bun run test:e2e:smoke` passed all 8 specs / 14 two-client tests, including `dev-console.spec.ts` and `smoke.spec.ts`. | pass |
| NFR-1 | New shared/server logic meets the >= 80% coverage gate and passes `bun run verify`. | `bun run test:coverage` global metrics: statements 92.77%, branches 86.31%, functions 96.02%, lines 92.73%; `bun run verify` typecheck, lint, format, tests and build all exit 0; `server/src/dev.ts` statements 81.5%, lines 81.59%. | pass |

## Evidence paths

- `server/src/dev.ts` — new `weapon` verb, `DEV_COMMANDS` help entry, `weaponId` in `PlayerSummary`, `loadout`, `players` and `state` results.
- `server/src/server.ts` — `handleDevText` push conditions for immediate loadout and snapshot delivery.
- `client/src/dev/autocomplete.ts` — `weapon` verb and `WEAPON_IDS` completion.
- `tests/unit/dev-edits.test.ts` — verb behavior, invalid inputs, loadout/help inspection.
- `tests/unit/dev-parser.test.ts` — dev frame parsing for the new verb.
- `tests/unit/client-dev-autocomplete.test.ts` — verb list and id completion.
- `tests/unit/dev-inspect.test.ts` — updated strict expectations for `weaponId` and the help verb list.
- `tests/integration/dev-console.test.ts` — socket-level equip, immediate loadout/snapshot push, and production gate.
- Commit `cd0c824847cba108d6504a8d6f97d7897f7e8883` — all task-level code and test changes.

## Deviations

- `server/src/server.ts`: added `weapon` to the `sendRoomLoadouts` condition and to the `broadcastSnapshot` condition in `handleDevText`. This file is outside the phase Touches but is required for FR-8's immediate loadout and snapshot push; `restart` retains its existing loadout push.
- `tests/unit/dev-inspect.test.ts`: added `weaponId` to two strict result shapes and inserted `'weapon'` into the expected help verb list. This file is outside the phase Touches but its strict equality assertions would otherwise fail on the intended new inspection field and help entry.

## Notes

- `client/src/dev/console.ts` needed no change: Tab already calls `completeDevCommand` generically, so the new verb and argument suggestions work without console edits.
- `tests/unit/dev-parser.test.ts` passed before implementation because `devVerb` is generic; the test remains as explicit coverage for the new verb's dev frame.
- Two early test-expectation mistakes were corrected rather than changing production behavior: a trailing space after a completed argument completes the next argument (consistent with `card `), and `sendRoomLoadouts` sends each socket only its own private loadout. The room-wide assertion now uses the shared snapshot, which does report every player's weapon wire id.
- `weapon` is caller-only and uses exact-match `weaponById` like the `card` verb; equipping sets `state.weaponId` directly via `ensurePlayer` so passive card stacks are preserved.
- The Vite build emitted a pre-existing `INEFFECTIVE_DYNAMIC_IMPORT` advisory for PixiJS; it is not an error and the build exited 0.
- The evidence file is intentionally left uncommitted for the primary state commit.

## Primary verification

- **Command:** `bun run verify && bun run test:coverage && bun run test:e2e:smoke`
- **Exit code:** `0`
- **Result:** PASS (`bun check -b` 203 files clean, `oxlint` 0 warnings / 0 errors, `bun fmt --check` 229 files formatted, `vitest run` 80 files / 1283 tests passed, client & server builds succeeded, coverage gate met [92.77% stmts / 86.31% branches / 96.02% funcs / 92.73% lines], all 8 Playwright E2E specs / 14 tests passed)
- **Deviations accepted:** 2 minimal updates (`server/src/server.ts`, `tests/unit/dev-inspect.test.ts`: +15/-5 lines total).
- **Checkpoint:** `293f7fa`
