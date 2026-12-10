# Phase 3 verification — Client Channel and Presentation

Phase base: `869df0b`. Branch: `feat/20261205-stoke-and-dawn-flare`.

## Task work

- **P3.T1** — `client/src/game/stoke.ts` (new) and `tests/unit/client-stoke.test.ts` (new): pure `IDLE_STOKE`, `stokeChargeAt`, `canStartStoke`, `stepStoke`. Edge-triggered start/stop, integer 0–100 charge, revive priority, no allocation churn. Committed as `e1603f7`.
- **P3.T2** — `client/src/game/game.ts`: `GameCallbacks.sendStoke?(phase, charge)`; authoritative `flareCharge` clamped/floored to 0–100 from snapshots; `fireAlive` from `fireHp`; `stepStoke` after `stepRevive` with the same revive target; `blocked` includes charging but movement still uses `frozen`; `getStokeState(nowMs)` returns `max(snapshotCharge, stokeChargeAt(nowMs, state))` while charging; `getStokeEligible()`, `showFlareBurst()`, `getDebugState()` additions (`flareCharge`, `stoking`); `resetRun()` clears channel/gauge/arc/bursts.
- **P3.T3** — `client/src/render/playfield.ts`: `FlareBurstVisual` and `StokeArcVisual` (Graphics only), `FLARE_BURST_MS = 450`, tier-scaled width/radius, static flash under reduced motion. `game.ts` anchors both at `CAMPSITE.fire` in `effectLayer`, prunes expired bursts in `render()`, destroys them in `destroy()`.
- **P3.T4** — `client/src/ui/hud.ts` + `client/index.html` + `client/src/styles/hud.css`: `#flare-meter`, `#flare-fill`, `#flare-value`, `#stoke-prompt` (+ `#stoke-prompt-text`), separate from `#hud-prompt`; `setStokeGauge`, `setStokePrompt`, `formatStokePrompt`, `formatFlareToast`; class-based CSS with `--meter-fill`, `pointer-events: none`, warm fire palette, reduced-motion overrides. `client/src/main.ts` and `client/src/net/connection.ts` wire `sendStoke`, `onFlareFired`, gauge/prompt refresh on snapshot and the 20 Hz state timer, and gauge/prompt reset on welcome, restart, and lobby. `client/src/debug.ts` exposes `flareCharge` and `stoking`.

Exact player-facing strings:

- `charge === 0` → `The flare sputters — nothing to burn.`
- `cleared > 0` → `Dawn flare: cleared <n> — fire +<emberHeal>.`
- `charge > 0 && cleared === 0` → `Dawn flare: nothing left to burn.`
- Prompt: `Hold E to stoke the fire` / `Stoking — <n>%`.

Reduced motion and reset: the flare burst radius is constant (static flash) and all flare HUD transitions are disabled under `prefers-reduced-motion`; `resetRun()` clears the channel, gauge, arc, and bursts, and the HUD resets are applied on welcome/restart/lobby.

## Test-first

`bunx vitest run tests/unit/client-stoke.test.ts` was denied by shell permissions (`Permission denied: shell`), so the red phase could not be measured (failure count 0 observed). The committed test file was written before the module. Verification later found two incorrect assertions in that test file (damage is not a start gate per brief rule 3; an idle held key is a valid new start edge per brief rule 5); both were corrected to match the brief. Two later unit-test fixes were necessary: `noUncheckedIndexedAccess` guard in the flare burst prune, and `bun fmt` on three files.

## Verification

`bun run verify` (exact command, run four times):

- Typecheck: pass (153 files, no errors).
- Lint: pass (`oxlint`).
- Format check: pass (175 files formatted, after `bun fmt`).
- Unit tests: pass — client stoke, client revive boundary, and client UI-art assertions all green.
- Integration tests: **failing, out of scope** — `tests/integration/stoke.test.ts > stoke channel > spends the charge exactly once at dawn` reports `flare.charge === 0` at line 106; `tests/integration/restart-leave.test.ts > restart stale-report grace` intermittently reports `downed === false` at line 271. Neither touches Phase 3 files, and the brief forbids server/integration edits.
- Build: not reached because the test script exits non-zero.

Final run: 986 passed, 1 failed (69 files). Exit code 1.

## Deviations

- Player-facing strings live in `hud.ts` rather than `client/src/strings/en.ts` because the brief explicitly names `main.ts`/HUD formatters and `en.ts` is outside the allowed file list.
- `canStartStoke` is exported for frame wiring and tests.
- No `client/src/game/input.ts`, `client/src/game/control.ts`, or `client/src/game/constants.ts` edit was needed: `readInteract()` and the separate `canPlayerAct`/`canPlayerMove` gates already satisfy the brief, and `STOKE` values stay in content.

## Acceptance criteria

- AC-1–AC-5: covered locally by unit tests for the pure channel and the revive boundary.
- AC-6: covered locally via reducer/state assertions.
- AC-9: covered locally via HUD/art unit assertions.
- AC-11: partially covered locally (no browser E2E in this phase per brief).

## Status

`failed` — the only remaining failure is the pre-existing/out-of-scope server integration test above; all Phase 3-scoped checks pass.

## Rework

Assigned P3.T6 after the primary confirmed the `flare.charge === 0` failure was a server billing defect, not a test bug. Only `server/src/sim/world.ts`, `tests/integration/stoke.test.ts`, and this evidence file were touched.

- `server/src/sim/world.ts`: stamped open sessions with an optional receipt-time `Date.now()` value `stokeStartedAtMs` and bill `max(simElapsedMs, wallElapsedMs)`. The wall-clock term prevents tick starvation from billing a real 120 ms hold as zero (the client gauge also uses real elapsed ms); the fixed-step sim term keeps the existing hand-advanced unit fixtures meaningful. The stamp is deleted when the session closes and on `startCombat`/`jumpToNight`/`restartRun`, so player-state shape fixtures stay unchanged. All guards are intact: ordered `startStoke` rejections, elapsed ceiling, remaining-gauge clamp, exactly-once credit, `settleIneligibleStoke`, and zero-charge sputter.
- `tests/integration/stoke.test.ts`: kept the 120 ms hold case and added `does not credit a duplicate stop and echoes the credited charge`, which asserts the first credit is > 0, a duplicate `stop` is rejected with `invalid_message`, and the next snapshot still reports exactly the credited charge.

Command counts:

- `bun run test:integration` — 5 runs. Run 1: 13 files / 105 tests passed. Run 2: 13 / 105 passed. Run 3: 12 passed, 1 failed (104 passed / 1 failed) in `tests/integration/revive.test.ts > server-authorized revive (FR-4, AC-4) > ignores a down report that was already in flight when the grant landed`, `AssertionError: expected { … } to match object { hp: 50, bleedoutMs: +0 }` (received `hp: 100`) — unrelated flake, no loosened assertions. Run 4: 13 / 105 passed. Run 5 (after the final `delete`-based stamp cleanup): 13 / 105 passed.
- `bun run verify` — 2 final runs after the fix: both 69 files / 988 tests passed, typecheck/lint/format/build all green. An earlier verify run failed only because the newly added optional field appeared in `tests/unit/world.test.ts` deep-equality fixtures (4 tests); resolved by making the receipt stamp optional and deleting it when idle instead of creating an enumerable key, without editing out-of-scope unit tests.

Status after rework: `verified` (last `bun run verify` exit code 0; last `bun run test:integration` exit code 0).

## Rework 2

Assigned P3.T7: the shared 400 ms night fixture (`tests/integration/night-entry.ts`) was too short for the stoke tests under a loaded 69-file vitest run. No assertions were loosened and no production behaviour changed.

- `tests/integration/stoke-entry.ts` (new): modelled exactly on `night-entry.ts` — same imports, `createServer` shape, and `PORT` env — with `SHORT_NIGHT_MS = 1_500` and `SHORT_DAWN_MS = 300`. Its comment explains that a 1,500 ms night leaves time for a billed 120–150 ms hold plus several snapshots while dawn still lands inside the tests' 4 s waits, and that the shared 400 ms night expires before the stop once the room's join/snapshot chain is delayed under parallel load.
- `tests/integration/stoke.test.ts`: only the `startServer(...)` path changed to `tests/integration/stoke-entry.ts`.
- `night-entry.ts` and `night-loop.test.ts` untouched; `server/src/sim/world.ts` unchanged because no new defect was found.

Command counts:

- `bun run test:integration` — 6 runs. Run 1: 12 files passed / 1 failed, 104 tests passed / 1 failed — unrelated flake `tests/integration/revive.test.ts > server-authorized revive (FR-4, AC-4) > ignores a down report that was already in flight when the grant landed`, `AssertionError: expected { … } to match object { hp: 50, bleedoutMs: +0 }` (received `hp: 100`). Runs 2–6: each 13 files / 105 tests passed. Both previously intermittent stoke failures disappeared.
- `bun run verify` — 3 runs, all green: each 69 files / 988 tests passed, with typecheck (154 files), lint, format check (176 files), client and server builds all passing.

Status after rework 2: `verified` — the last `bun run test:integration` and the last three `bun run verify` runs were all green (exit code 0).

## Primary verification

| Check | Result |
| --- | --- |
| Tree before acceptance | only ?? .conductor/ and this evidence file |
| Phase range | 869df0b..HEAD = 15 code/test files + plan.md; all inside the updated Touches |
| un run verify | exit 0 - 153 typecheck files, lint clean, 176 formatted, 69 files / 988 tests, client + server builds |
| un run test:integration | 13 files / 105 tests, twice in a row after the fixture change |
| AC-1/AC-2 | client-stoke covers rate 3,000 ms -> 100, 1,000 -> 33, 500 -> 16, release/damage/range/downed closes |
| AC-3/AC-4 | client-revive boundary case proves a downed ally inside STOKE.rangePx wins E and no stoke starts |
| AC-5/AC-6 | client-ui-art pins the new ids, the three toast strings, and pointer-events: none on the gauge wrappers |
| AC-9 | ?art=off shares the Graphics-only path; reduced motion fixes the burst radius |
| AC-10 | protocol v6 tags 25/26 already verified in Phase 1; client sends/decodes them here |
| AC-11 | debug exposes lareCharge and stoking; container E2E is Phase 4 |
| Rework (P3.T6) | server/src/sim/world.ts bills max(simElapsed, wallElapsed) from a Date.now() receipt stamp; optional and deleted when idle so deep-equality fixtures stay valid |
| Rework 2 (P3.T7) | new 	ests/integration/stoke-entry.ts (night 1,500 ms, dawn 300 ms); 
ight-entry.ts untouched; assertions unchanged |

Flake carried (not a Phase 3 defect): 	ests/integration/revive.test.ts intermittently reports hp 100 where 50 was expected, the documented TestClient.waitFor frame-ordering issue in a file this track does not touch. Observed 1 in 6 integration runs; recorded for the integrated report.