# Phase 2 verification: Poll-Only Waits and Scenario Clock Control

- Track: `20261212-e2e-speed-determinism`
- Branch: `t3/e2e-speed-determinism`
- Base SHA: `781192535269015d3ed73117198784699faccc97`
- Date: 2026-12-12

## P2.T1 — Inventory and conversion (12 sites)

Every former fixed sleep was replaced by a condition poll over the same
debug-state / locator observable the following assertion already used. No
assertion was removed, skipped, or weakened (NFR-2); poll budgets are the
site's former ceiling expressed as the poll timeout (evidence-based sizing
is Phase 3 / FR-4, deliberately not done here).

| # | Site (file, helper) | Former sleep | Guarded assertion / condition | Replacement |
|---|---|---|---|---|
| 1 | `arenas.spec.ts` `holdKeyUntilStalled` | 150 ms loop cadence | Two consecutive position polls within 1 px on y past `minY`, then caller range asserts (`end.y` blocked vs travelled) | `expect.poll` of the stall condition, `intervals: [150]`, timeout = caller's `timeoutMs`; on timeout returns last observed position so caller asserts still report it |
| 2 | `arenas.spec.ts` `holdKeyUntil` | 150 ms loop cadence | Avatar position satisfies `reached(pos)`, then caller range asserts | `expect.poll(reached(pos))`, `intervals: [150]`, timeout = `timeoutMs`; timeout returns last position as before |
| 3 | `dev-fixtures.ts` `setPausedUntilConfirmed` | 250 ms between verb attempts | Server `state.paused === target` read back through the dev fixture | `expect.poll` re-issuing the idempotent pause verb and reading state each rung, `intervals: [250]`, timeout = `timeoutMs` (15 s rung); returns the confirmed `ServerDevState` |
| 4 | `dev-fixtures.ts` `setLongClock` `waitForNight` | 50 ms loop cadence | Client debug `phase === 0` (night) | `expect.poll(phase === 0)`, `intervals: [50]`, 2 500 ms budget; callback errors read as "not yet", timeout returns `false` as before |
| 5 | `dev-fixtures.ts` `setLongClock` `waitForClock` | 50 ms loop cadence | `phase === 0 && remainingMs >= seconds*900` | `expect.poll` of the same predicate, `intervals: [50]`, 2 500 ms; timeout returns `false` as before |
| 6 | `restart.spec.ts` wipe loop | 500 ms between down re-issues | Both players downed in the teammate (server-copy) views, then `#ended` visible on both pages | Single `expect.poll`: reads both views, re-issues `down` only for a player the server still sees alive, `intervals: [500]`, timeout `steppedTimeoutMs(1_000, 4)` (the loop's former stepped deadline) |
| 7 | `revive.spec.ts` movement proof | 300 ms key hold | Revived avatar moves ≥10 px in its own view after revive | Key held until `expect.poll` observes ≥10 px displacement (15 s), released in `finally`; the two pre-existing ≥10 px polls remain asserted unchanged |
| 8 | `smoke.spec.ts` `waitForEnemyNear` | 200 ms × 75 attempts | Healthiest enemy within `maxDistancePx` of the avatar, then that enemy's id is hunted | `expect.poll(distanceToHealthiest <= maxDistancePx)`, 15 s ceiling (75×200 ms); missing self/enemy reads as `+∞` (never throws, which would abort the poll); same selection and same throw afterwards |
| 9 | `smoke.spec.ts` movement hold (`d` key) | 400 ms hold | Bram's view of Aria ≥ `bramStart + 30`, Aria's own view ≥ `ariaStart + 30` | Key held until Bram-view poll reaches `bramStart + 30` (15 s), released in `finally`; both following polls retained verbatim |
| 10 | `smoke.spec.ts` kill-shot spacing | 300 ms between shots | Shade dies; `acceptedShots >= 3` floor | Per-shot HP-drop poll (`hp < beforeHp`, gone reads 0), 15 s rung; a shot is counted only when the snapshot proves it landed — stronger than before, and paces shots far under the server hit-rate bucket (20 accepted hits / 1 s, `server/src/sim/world-helpers.ts`) |
| 11 | `smoke.spec.ts` solo Esc freeze | 600 ms, then one-shot equality | Paused night clock does not move; after resume it decreases | Server-confirmed pause via `confirmServerPaused` (debug readback poll), baseline `remainingMs` taken after the freeze is confirmed, then a poll requiring 3 consecutive samples equal to the baseline (`intervals: [100]`, 10 s); post-resume decrease poll unchanged |
| 12 | `stoke.spec.ts` `walkToFire` | 100 ms loop cadence | Avatar within 30 px of the fire (≤40 px tolerance accepted at expiry), else the existing throw | `expect.poll(distanceToFire <= 30)`, `intervals: [100]`, 10 s rung; on timeout the original ≤40 px re-check and throw run unchanged |

Poll-callback note: this Playwright version propagates a callback throw
immediately (documented in `revive.spec.ts`), so every converted callback
returns a sentinel/diagnostic value instead of throwing; side-effecting
callbacks (re-issuing pause/down verbs) follow the existing `boss.spec.ts`
precedent.

## P2.T2 — Clock control around lifetime-sensitive sequences

Audit conclusion: the RM-33 primitives (`runLiveBurst`, `runSteppedBurst`,
`pauseConfirmed`, `pinClockWhilePaused`, `setTimeScaleWhilePaused`,
`confirmServerPaused`, `steppedTimeoutMs`) already wrap every
lifetime-sensitive journey, so the phase work was (a) removing the residual
wall-clock sleeps *inside* those bursts and (b) closing the one unconfirmed
gap:

- `restart.spec.ts`: wipe runs inside `runSteppedBurst` (timescale 4,
  3 600 s clock pin, fire HP 100); the converted wipe poll takes the stepped
  budget, not a wall-clock rung.
- `revive.spec.ts`: movement proof runs inside `runLiveBurst`
  (timescale 1, 3 600 s pin); the room is paused with the clock pinned
  (`prepareDuo` → `pinClockWhilePaused`) before the teleport/distance reads.
- `arenas.spec.ts`: chapel/campsite/pond holds run inside `runLiveBurst`
  segments in rooms paused and pinned via `pinClockWhilePaused` +
  `armInvulnerableWhilePaused`; only the deliberately-live segments run
  unpaused, under the burst timescale.
- `smoke.spec.ts`: movement/kill inside `runLiveBurst`; the solo Esc test was
  the one journey asserting on an unconfirmed pause — it now confirms the
  server pause through the debug fixture before sampling the frozen clock.
- `stoke.spec.ts`: `walkToFire` runs inside `runLiveBurst`.

No new product hooks were needed, and no product code was touched (NFR-1).

P2.T2.2 (no wall-clock dependence): `restart + revive + arenas` were run
twice consecutively, fully green both times (see Runs below).

## P2.T3 — Determinism sweep

- `grep waitForTimeout tests/e2e` → **0 matches** (code and comments).

## Runs (this worktree, local)

| Command | Result |
|---|---|
| `bun run verify` | pass — typecheck (286 files), oxlint, format check, unit 1611 passed (104 files), client+server build |
| `bun run test:e2e tests/e2e/smoke.spec.ts` (local webServer) | 3 passed (44.7 s / 7.4 s / 6.0 s; 1.0 m total) |
| `bun run test:e2e tests/e2e/stoke.spec.ts tests/e2e/restart.spec.ts` | 5 passed (2.8 m) |
| `bun run test:e2e tests/e2e/revive.spec.ts tests/e2e/arenas.spec.ts` | 5 passed (5.6 m) |
| repeat: `bun run test:e2e tests/e2e/restart.spec.ts tests/e2e/revive.spec.ts tests/e2e/arenas.spec.ts` | 8 passed (7.3 m) — second consecutive green |
| `bun run test:e2e:smoke` (Docker runner, smoke spec) | 3 passed (57.7 s test time; cached image build) |

Notes: `bun run verify` needed one fix iteration (a `null → ServerDevState`
cast widened through `unknown`) and one `bun fmt` pass over the two edited
files it flagged; no assertion or behaviour changed by those fixes. All
servers/containers started by the runs were torn down by the runners
themselves; no stray processes or files remained (`git status` clean apart
from the six converted specs).
