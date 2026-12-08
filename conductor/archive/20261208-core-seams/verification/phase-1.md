# Phase 1 Verification — Shared contract constants and math

- Track: 20261208-core-seams — Refactor: server seams, shared constants, thin client entry
- Phase: 1 — Shared contract constants and math
- Date: 2026-12-08
- Branch: `refactor/20261208-core-seams`
- Base commit: `b386a4786741737a264d5d2dd2ff1e7da2ab2f29`
- Head commit: `dba83d3fa78adef89784767c94630f8f8b7080ff`
- Result: **verified**

## Summary

`ROOM_CODE_LENGTH`, `MAX_DISPLAY_NAME_LENGTH`, `PLAYER_RADIUS_PX`, and `DEV_COMMAND_MAX`
are now declared once in `shared/src/constants.ts`; every former declaration site re-exports
the shared binding. `clamp` and `lerp` are declared once in `shared/src/math.ts`, with an
inverted-range (`min > max`) rule documented as returning `min`; all former local copies were
replaced by imports, and the server's exported `clamp` shim was repointed so its consumers
(`stoke.ts`, `world.ts`) keep working. Both modules are exported through the `export *` barrel
in `shared/src/index.ts`. No wire format, gameplay tuning, public export, or pre-existing test
changed.

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| types | `bun check -b` | 0 | No type errors in 218 files across 1 project |
| lint | `bun lint` | 0 | oxlint clean |
| format | `bun fmt --check` | 0 | All 244 files formatted |
| build | `bun run build` | 0 | Vite client build + Bun server bundle succeeded |
| unit | `bun run test` | 0 | 92 files, 1474 tests passed |
| integration | `bun run test:integration` | 0 | 15 files, 133 tests passed |
| smoke | `bun run smoke` | 0 | `/health` 200 on port 55533 (rooms 0, players 0) |

Full verification command, run synchronously:
`bun check -b && bun lint && bun fmt --check && bun run build && bun run test && bun run test:integration && bun run smoke`
(exit 0).

Test-first check: `bun run test tests/unit/shared-contract.test.ts` failed as expected before
implementation, then passed 15/15 after implementation.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-1 | Four contract constants declared once in `@emberfall/shared`; former sites re-export | `shared/src/constants.ts`; re-export shims in `client/src/game/constants.ts`, `client/src/dev/frames.ts`, `server/src/rooms.ts`, `server/src/dev.ts`, `server/src/sim/world-helpers.ts`; `shared-contract.test.ts` identity + source-scan tests | pass |
| FR-2 | One shared `clamp`/`lerp`; local copies replaced by imports | `shared/src/math.ts`; imports in `shared/src/geometry.ts`, `client/src/game/movement.ts`, `client/src/game/interpolation.ts`, `client/src/render/particles.ts`, `client/src/render/world.ts`; `grep` found no other generic `clamp`/`lerp` definitions | pass |
| AC-1 | Identity from shared and every former site; no numeric literal assignment outside shared | `tests/unit/shared-contract.test.ts` — 5 identity tests (inverted-range shim identity included) and the `readFileSync` source-scan test | pass |
| AC-2 | `clamp`/`lerp` in-range, below-min, above-max, inverted range documented and tested | JSDoc in `shared/src/math.ts`; 10 math tests covering in-range, below-minimum, above-maximum, inverted range, extrapolation, and `NaN` | pass |
| AC-5 | Full existing suite passes unchanged; typecheck, lint, build clean | Commands table above; no pre-existing test file modified | pass |

## Evidence paths

- `shared/src/constants.ts` — single source of the four contract constants, with a comment naming the dependent package for each.
- `shared/src/math.ts` — single `clamp`/`lerp` with documented inverted-range behavior.
- `tests/unit/shared-contract.test.ts` — 15 contract tests (identity, source scan, math edges).
- `conductor/tracks/20261208-core-seams/verification/phase-1.md` — this report.

## Commits

- `4fe58c3` — `test(shared): cover contract constants and clamp/lerp edge cases`
- `dba83d3` — `refactor(shared): declare contract constants and math helpers once`

## Deviations

None. All edits stayed inside the phase `Touches` paths.

## Notes

- `server/src/sim/world-helpers.ts` exported its own `clamp` in addition to `PLAYER_RADIUS_PX`; both were turned into re-exports of shared bindings so `stoke.ts` and `world.ts` keep importing from the shim. This follows P1.T2.2/P1.T2.3 and preserves the "one implementation" contract.
- The initial test draft wrongly expected `DEV_COMMAND_MAX` from `client/src/game/constants.ts`; the brief confirms it only ever lived in `client/src/dev/frames.ts` and `server/src/dev.ts`. The test was corrected before the final run; no source behavior changed.
- `clamp`'s inverted-range rule is `min > max` → `min`, which matches the former `Math.min(Math.max(...))` copies for all valid ranges. `NaN` still passes through.
- Domain-specific helpers (`clamp01`, `clampZoom`, `clampDashCooldown`, etc.) were left alone; they are not copies of the generic `clamp`.
- E2E was not required for this phase (no protocol, rooms, or sync changes beyond constant re-exports).

## Primary verification

Run by the primary agent after the squash, on checkpoint `fd885fb`
(`refactor(shared): declare contract constants and math helpers once`).

| Layer | Command | Exit | Result |
|---|---|---|---|
| types | `bun check -b` | 0 | No type errors in 218 files |
| lint | `bun lint` | 0 | oxlint clean |
| format | `bun fmt --check` | 0 | All 244 files formatted |
| build | `bun run build` | 0 | Vite client build + Bun server bundle |
| unit | `bun run test` | 0 | 92 files, 1474 tests passed |
| integration | `bun run test:integration` | 0 | 15 files, 133 tests passed |
| smoke | `bun run smoke` | 0 | `/health` 200 on port 56208 |

Guard checks: working tree clean; `git diff --name-only b386a47..HEAD` limited to
the 14 `Touches` paths plus this evidence file; no state or secret violations;
squash guard reported no merge or unreported commits.

Independent code review notes:

- Every replaced copy was semantically identical for valid ranges: the three
  `Math.min(Math.max(...))` copies, the two branch-form copies, and the
  `Math.max(min, Math.min(...))` form in `client/src/render/world.ts` agree with
  the shared helper whenever `min <= max`. `NaN` passes through in all of them.
- Call-site audit for inverted ranges: `clampCircleToArena` guards `maxX < minX`
  explicitly; `geometry.ts` rect clamps only invert for a negative-width rect;
  `movement`, `interpolation`, `world.ts` player/shield clamps, and `stoke.ts`'s
  `ceiling` clamp all use fixed ranges with `min <= max`. `stoke.ts`'s
  `remaining = maxCharge - flareCharge` is the only computed bound; it can only
  invert if charge exceeded the cap, which the cap enforcement prevents, and the
  shared rule (`min`) is the safe reading there.
- `shared/src/index.ts` keeps the `export *` barrel style; the two new modules
  add no name collisions (`clamp`/`lerp`/the four constants were previously
  unexported from the barrel).
- Re-export shims compile to identical values, so the contract test comparing
  bindings by identity is a real guard rather than a tautology.
