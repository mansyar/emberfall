# Phase R1 Verification — Review Findings F1–F8

- Track: 20261208-flame-wand-chain-spark
- Phase: R1 — Review Fixes
- Date: 2026-12-08
- Branch: `feat/20261208-flame-wand-chain-spark`
- Base commit: `ddf1468161fbc6e4a5ff2e686173694c40fb40a7`
- Head commit: `ec6997059e9381e60d82b14c1e903ecc52765b46`
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Format (targeted) | `bun fmt --no-script <touched files>` | 0 | All 11 initially touched files formatted/unchanged. |
| Full verification (attempt 1) | `bun run verify` | 1 | Typecheck failed: `TS2339: Property 'killed' does not exist on type 'HitOutcome'` in the new lethal-cone test. Fixed with an `accepted`-guarded `killed` mapping. |
| Format (targeted) | `bun fmt --no-script tests/unit/cone-chain.test.ts` | 0 | One file reformatted after the typecheck fix. |
| Full verification (attempt 2) | `bun run verify` | 1 | Oxlint warning `unicorn(no-useless-spread)` on the cone snapshot; 2/1379 tests failed (`tests/unit/burn.test.ts` Wildfire spread and the non-chain chain-spark test) because forged-hit rejection invalidated their Flame Wand shooter. Replaced spread with `.slice()` and switched those two legitimate direct-hit tests to `EMBER_PISTOL`. |
| Format (targeted) | `bun fmt --no-script server/src/sim/combat.ts tests/unit/burn.test.ts tests/unit/cone-chain.test.ts` | 0 | 3 unchanged. |
| Full verification (final) | `bun run verify` | 0 | `bun check -b`: 0 type errors in 210 files; `oxlint`: clean; `bun fmt --check`: 236 files formatted; `vitest run`: 86 files / 1379 tests passed; client Vite build and server Bun build succeeded. |

## Findings

| ID | Fix | Test | Status |
| --- | --- | --- | --- |
| F1 | `resolveConeShot` iterates `world.enemies.slice()` so splicing a lethal hit cannot skip the next enemy. | `tests/unit/cone-chain.test.ts` — `hits the next enemy after a lethal hit removes the first one from the cone` (two adjacent 3 HP enemies both die in one tick). | Verified |
| F2 | `acceptHit` rejects `weaponKind === 'cone'` before rate buckets/HP mutation (`HitRejection` extended with `'weapon'`), and chain shots force `pierce = 0` so one `seq` admits only one primary hit. | `tests/unit/cone-chain.test.ts` — `rejects a client-reported hit while holding a Flame Wand` and `rejects a second primary Chain Spark hit on the same sequence` (`through_and_through`); legitimate direct-hit tests use `EMBER_PISTOL`. | Verified |
| F3 | `handleShot` returns early after sending hit results when a cone tick is rejected for any reason other than `'weapon'`, suppressing peer VFX/audio. | `tests/integration/cone-chain.test.ts` — `does not broadcast a shotEvent for a rate-limited Flame Wand shot` (peer `waitFor` times out on the throttled shot). | Verified |
| F4 | `resolveChainHops` normalizes non-positive/omitted `seq` to `1` before constructing `ChainArcMessage`, satisfying `encodeMessage`'s positive-seq assertion. | `tests/unit/cone-chain.test.ts` — `encodes the chain arc when the hit sequence is zero or omitted`. | Verified |
| F5 | `restartRun` clears `world.coneLastTickAtMs`. | `tests/unit/cone-chain.test.ts` — `clears the cone rate guard when the run restarts` (re-equips Flame Wand after default-weapon reset). | Verified |
| F6 | `kindling` description is now exactly `Hits ignite for 3 s. +3 burn damage per second per stack.` | `tests/unit/content.test.ts` — exact-string assertion updated; full content suite passes. | Verified |
| F7 | Both `coneAngleDeg` JSDocs now say full cone angle; `ChainArcMessage.points[0]` doc now says primary target's position. | Comment-only changes; no runtime behavior. Verified by diff review and full typecheck. | Verified |
| F8 | Enemy despawn in `EntitySync` also deletes `burnGateAtMs` via `burnGateKey('enemy', id)`. | Existing burn-gate/entity-sync unit coverage plus full suite; phase contract required no new test. | Verified |

## Evidence paths

- `server/src/sim/combat.ts` — F1, F2, F4 source fixes.
- `server/src/sim/world.ts` — F5 source fix.
- `server/src/server.ts` — F3 source fix.
- `content/src/cards.ts` — F6 source fix.
- `shared/src/loadout.ts`, `shared/src/protocol.ts` — F7 JSDoc fixes.
- `client/src/game/entity-sync.ts` — F8 source fix.
- `tests/unit/cone-chain.test.ts` — F1, F2, F4, F5 regression tests.
- `tests/integration/cone-chain.test.ts` — F3 regression test.
- `tests/unit/content.test.ts` — F6 assertion update.
- `tests/unit/burn.test.ts` — F2 fallout: legitimate direct-hit shooter switched to `EMBER_PISTOL`.
- `server/src/sim/world-types.ts` — F2 fallout: `HitRejection` extended with `'weapon'`.
- Commits: `4a65835afa3051fe41241dcbf8a2fe1e204cc816` (`fix(sim): harden cone and chain hit validation and restart guard`), `8fd989a17541a19addb4e605eec3491ab060ce49` (`fix(server): suppress shotEvent for rejected cone ticks`), `ec6997059e9381e60d82b14c1e903ecc52765b46` (`fix(content): correct kindling copy, docs and burn gate cleanup`).
- `conductor/tracks/20261208-flame-wand-chain-spark/verification/phase-R1.md` — this report.

## Deviations

- `server/src/sim/world-types.ts` — outside Touches; added `'weapon'` to `HitRejection` so F2's forged-cone rejection is a typed outcome reason.
- `tests/unit/burn.test.ts` — outside Touches; the Wildfire spread test used a Flame Wand for a legitimate direct hit, which F2's forged-hit rejection now correctly refuses. Switched the shooter to `EMBER_PISTOL` with no change to the test's intent.

## Notes

- No Conductor state files (`plan.md`, `review.md`, `spec.md`, `metadata.json`, `tracks.md`, `conductor/index.md`) or product docs were edited.
- Snapshot iteration uses `.slice()` rather than a spread because oxlint flags `[...world.enemies]` as `unicorn(no-useless-spread)` even though the copy is required.
- `HitOutcome` is a discriminated union: `killed` is readable only on accepted outcomes, so the F1 assertion guards on `accepted`.
- The final `bun run verify` was run synchronously after all edits and before commits; its green result applies to the committed source. Non-blocking build output remains: Vite's `INEFFECTIVE_DYNAMIC_IMPORT` notice for `pixi.js` and Vitest's `isolate: false` suggestion.
- No push, merge, rebase, reset, clean, switch, checkout, tag, or stash was performed.


## Primary verification

- Command: `bun run verify`
- Exit code: `0`
- Result: **verified** (210 files typechecked, 0 lint warnings/errors, 236 files formatted, 86 test files / 1379 tests passed, client and server builds succeeded; two minimal deviations in `server/src/sim/world-types.ts` and `tests/unit/burn.test.ts` accepted).
- Checkpoint: `9d572cf`
