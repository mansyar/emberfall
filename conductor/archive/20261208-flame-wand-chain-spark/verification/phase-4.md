# Phase 4 Verification — Server Flame Wand Cone & Chain Spark Jump Resolution

- Track: 20261208-flame-wand-chain-spark
- Phase: 4 — Server Flame Wand Cone & Chain Spark Jump Resolution
- Date: 2026-12-08
- Branch: feat/20261208-flame-wand-chain-spark
- Phase base: 024394dbe5279c2edc0c00e90311cb50d55e2840
- Verified code head: 041ca61eb7ba9491aead53019ba8631ce7fe48a2
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Red test (TDD) | `bunx vitest run tests/unit/cone-chain.test.ts` | 1 | 15 failed / 1 passed before implementation (`resolveConeShot is not a function`); expected red phase |
| Type check | `bun check -b` | 0 | No type errors in 207 files |
| Lint | `bun lint` | 0 | oxlint clean, no warnings |
| Format | `bun fmt --check` | 0 | All 233 files formatted (after formatting 3 edited files) |
| Tests | `bun run test` | 0 | 83 files, 1353 tests passed |
| Build | `bun run build` | 0 | Vite client build + Bun server bundle succeeded |
| Verification | `bun run verify` | 0 | All five layers above passed (final run) |
| Coverage | `bun run test:coverage` | 0 | 92.99% stmts / 86.5% branches / 96.26% funcs / 92.95% lines |
| Focused unit test | `bunx vitest run tests/unit/cone-chain.test.ts` | 0 | 16 tests passed |
| Focused integration test | `bunx vitest run tests/integration/cone-chain.test.ts` | 0 | 2 tests passed |

Notes on command retries: the first post-implementation `bun run check` surfaced three TypeScript errors (widening of the chosen chain target, a test fixture's `burn: undefined`, and a union-member `killed` read); all three were fixed in one pass. The first full `bun run verify` then failed on two index-access errors in the integration test; fixed with optional chaining. The second full verify failed only at `bun fmt --check` on the three edited files; `bun fmt` was applied and the final `bun run verify` exited 0. No fix exceeded two retries.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-5 / AC-5 — cone hit resolution | Server resolves `kind:'cone'` shots from a clamped origin with a `coneAngleDeg / 2` half-angle, `range + radius` reach and radius-grazing slack; enemies behind/outside the cone are missed, active Warden Shield Wall blocks, Last Ember/outside-light multipliers and weak points apply, Burn applies, one `HitResult` per struck body | `tests/unit/cone-chain.test.ts` → "resolveConeShot (FR-5 / AC-5)" (8 tests); `server/src/sim/combat.ts` `resolveConeShot` / `coneContains` / `applyResolvedDamage`; `tests/integration/cone-chain.test.ts` cone wire test | Pass |
| FR-5 / AC-5 — forged burst throttling | Per-player cone tick guard uses `floor(1000 / (fireRatePerSecond * (1 + light.fireRateBonusPct) * 1.25))`; legitimate 6/s + Quick Hands + in-light fire is not false-rejected, repeat ticks in the window are refused and produce no hits | `tests/unit/cone-chain.test.ts` rate-guard, phase and downed-shooter tests; `WorldState.coneLastTickAtMs` in `server/src/sim/world-types.ts`, initialized in `createWorld` and cleaned in `removePlayer` (`server/src/sim/world.ts`) | Pass |
| FR-7 / AC-7 — chain jumps | Accepted primary `kind:'chain'` hit jumps to the nearest unvisited live enemy/boss within `chainRangePx` (160), up to `2 + pierce` hops with lowest-id tie break; each jump deals 100% primary damage, honours Shield Wall and weak point, applies Kindling Burn, emits a `HitResult`, and an ordered `chainArc` is broadcast only when at least one jump occurred | `tests/unit/cone-chain.test.ts` → "chain spark jumps (FR-7 / AC-7)" (8 tests); `server/src/sim/combat.ts` `resolveChainHops`; `tests/integration/cone-chain.test.ts` chain wire test with a second observer client | Pass |
| AC-7 — edge cases | Primary id is marked visited before hops, so a lethal primary kill cannot be re-hit; the primary position is captured before damage/removal and is the first arc point; no neighbours means no degenerate 1-point arc; non-chain outcomes retain their original exact shape | `tests/unit/cone-chain.test.ts` primary-kill-origin, zero-neighbour, no-double-hit and unchanged-outcome tests | Pass |
| NFR-1 | New `server/` code meets >= 80% coverage and `bun run verify` passes | `.conductor/evidence/phase-4-coverage.txt`: `combat.ts` 95.23% stmts / 91.66% branches / 100% funcs / 95.14% lines; `world.ts` 98.19% / 88.42% / 100% / 98.18%; totals 92.99% / 86.5% / 96.26% / 92.95%; verify exit 0 | Pass |

## Evidence paths

- `tests/unit/cone-chain.test.ts` — 16 failing-first then passing unit tests covering all Phase 4 server behaviors.
- `tests/integration/cone-chain.test.ts` — 2 real-server wire tests: cone `shot` → `hitResult`, chain `hit` → `hitResult` + room `chainArc`.
- `server/src/sim/combat.ts` — new `resolveConeShot`, `resolveChainHops`, shared `shieldBlocks` / `bodyRadius` / `applyResolvedDamage` helpers.
- `server/src/sim/world-types.ts` — new `ResolvedHit`, `ChainResult`, `HitOutcomeWithChain`, `ConeRejection`, `ConeTickResult` and `coneLastTickAtMs`.
- `server/src/sim/world.ts` — new-map initialization/teardown and barrel re-export of `resolveConeShot`.
- `server/src/server.ts` — wire-in of cone resolution, chain secondary `HitResult`s and `broadcastChainArc` (outside `Touches`; see Deviations).
- `.conductor/evidence/phase-4-coverage.txt` — transcribed final coverage summary (gitignored).

## Deviations

- `server/src/server.ts` is outside the brief's `Touches` list. It is the only place where client `shot` and `hit` frames are handled, so wiring `resolveConeShot`, secondary chain `HitResult`s and the `chainArc` room broadcast there was required by FR-5/FR-7. Room socket lookup uses the existing `socketsByRoom` map; no behavior outside those handlers changed.
- `server/src/rooms.ts` is in `Touches` but needed no change: it owns room lifecycle/registration, not message handling.
- `.conductor/` is gitignored in this repository, so `.conductor/evidence/phase-4-coverage.txt` is left uncommitted; this report file is under the tracked `conductor/` tree.

## Notes

- No product or design decisions were required; no blockers.
- Cone half-angle is `coneAngleDeg / 2` (spec), implemented by extending `withinArc`'s arc degrees with the body-radius slack so grazing hits still count.
- Chain hops cap at `min(stats.chainJumps, MAX_CHAIN_ARC_POINTS - 1 = 7)`; `chainArc` carries 2–8 points as the codec requires.
- Lethal primary position is captured before `applyResolvedDamage`; `killEnemy` leaves the corpse in `world.enemies`, so `visited` excludes the primary id and every other body is hit at most once.
- Shield Wall and weak-point logic is shared by direct hits, cone hits and chain hops, so all three paths behave identically.

## Primary verification

- Command: `bun run verify`
- Exit code: `0`
- Result: **verified** (207 files typechecked, 0 lint warnings/errors, 233 files formatted, 83 test files / 1353 tests passed, client and server builds succeeded; minimal deviation in `server/src/server.ts` accepted).
- Checkpoint: `00bb6a1`
