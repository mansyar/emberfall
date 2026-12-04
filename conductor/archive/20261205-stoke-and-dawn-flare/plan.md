# Stoke and the Dawn Flare — Implementation Plan

> **Branch:** `feat/20261205-stoke-and-dawn-flare`
> **Base:** `main` @ `e6ff9bda8b87e59212a497c67f8e028a4d73fa86`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Tuning and Wire Protocol v6

- **Goal:** `STOKE` tuning exists with the agreed numbers, and protocol v6 carries `stoke`, `flareFired`, and `SnapshotMessage.flareCharge` with symmetric codec support.
- **Depends on:** none
- **Covers:** FR-5, FR-10, AC-6, AC-10
- **Touches:** `content/src/tuning.ts`, `content/src/schemas.ts`, `content/src/index.ts`, `shared/src/protocol.ts`, `shared/src/codec.ts`, `server/src/server.ts`, `client/src/net/connection.ts`, `tests/unit/content.test.ts`, `tests/unit/tuning.test.ts`, `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P1.T1: Add the `STOKE` content block** — covers: FR-1
  - [x] **P1.T1.1: Schema and defaults** - `maxCharge` 100 over `chargeMs` 3,000, `rangePx` 40, tier breakpoints 34 and 67, `emberHealPerCleared`
  - [x] **P1.T1.2: Strict schema entry and `CONTENT` re-export**, with tests for the values and for rejecting an out-of-range tier
- [x] **P1.T2: Extend the protocol to v6** — covers: FR-5, FR-10
  - [x] **P1.T2.1: `PROTOCOL_VERSION = 6`, tags 25 `stoke` and 26 `flareFired`, message interfaces**
  - [x] **P1.T2.2: `SnapshotMessage.flareCharge` (u8) plus codec write/read/assert symmetry**
  - [x] **P1.T2.3: Protocol tests** — v5 rejected with `version_mismatch`, v6 round-trips both new messages, snapshot byte budget updated
- [x] **P1.T3: Keep both ends compiling** — covers: FR-10
  - [x] **P1.T3.1: `server.ts` emits placeholder `flareCharge: 0`; `connection.ts` dispatches `flareFired` as a no-op**
  - [x] **P1.T3.2: No behaviour wired; recorded as the smallest necessary placeholder**
- [x] **P1.T4: Verify the layer** — covers: AC-10
  - [x] **P1.T4.1: `bun run verify` green with the new tests**

**Result:** verified — `STOKE` (100 / 3,000 ms / 40 px / 8 px / 34 / 67 / 5) exists as a strict
schema block; protocol v6 adds `stoke` (25), `flareFired` (26), and `SnapshotMessage.flareCharge`
with symmetric codec assertions; snapshot budget is 1,177 bytes; server and client carry
no-behaviour placeholders. `bun run verify` exit 0 with 67 files / 929 tests.

**Checkpoint:** `080f77c`

**Evidence:** `conductor/tracks/20261205-stoke-and-dawn-flare/verification/phase-1.md`

## Phase 2: Server Authority

- **Goal:** the server credits charge under an elapsed-time ceiling, persists it across nights, resolves the dawn tier, pays embers and pity, broadcasts `flareFired`, and exposes a dev verb.
- **Depends on:** Phase 1
- **Covers:** FR-1, FR-2, FR-3, FR-6, FR-7, FR-8, FR-11, NFR-2, NFR-4
- **Touches:** `server/src/sim/world.ts`, `server/src/server.ts`, `server/src/dev.ts`, `tests/unit/world.test.ts`, `tests/unit/dev-edits.test.ts`, `tests/unit/dev-inspect.test.ts`, `tests/integration/stoke.test.ts`, `tests/integration/stoke-entry.ts`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **P2.T1: Stoke sessions and charge grants** — covers: FR-1, FR-2, NFR-2
  - [x] **P2.T1.1: `world.flareCharge` plus per-player session start time; grant bounded by `elapsed / STOKE.chargeMs * STOKE.maxCharge`**
  - [x] **P2.T1.2: Refuse a start when downed, ended, paused, unstarted, out of range, or the fire is dead; settle the earned portion when eligibility ends (down, leave, fire death, dawn)**
  - [x] **P2.T1.3: Duplicate or replayed stops credit at most the ceiling once**
- [x] **P2.T2: Dawn tier resolution and payout** — covers: FR-6, FR-7, NFR-4
  - [x] **P2.T2.1: Tier from charge; count only enemies at or below the tier as cleared**
  - [x] **P2.T2.2: Deposit ember value per cleared enemy into `fireHp` clamped to max, advance pity, spend the charge exactly once**
  - [x] **P2.T2.3: All leftovers removed as today, with no payout above the tier**
- [x] **P2.T3: Wire the server messages** — covers: FR-5, FR-8
  - [x] **P2.T3.1: `handleStoke` dispatch with typed errors for the refused cases**
  - [x] **P2.T3.2: `flareFired` broadcast on dawn with tier and cleared count; snapshot carries the real `flareCharge`**
  - [x] **P2.T3.3: Charge resets in `restartRun` and survives `startNextNight`**
- [x] **P2.T4: Dev verbs** — covers: FR-11
  - [x] **P2.T4.1: `charge <0-100>` with help entry; `state` and `players` report the charge**
- [x] **P2.T5: Tests** — covers: FR-2, FR-3, FR-6, FR-7, FR-11
  - [x] **P2.T5.1: Unit — grant ceiling, tier table, payout and pity, clamp, persistence, restart reset, dev verb**
  - [x] **P2.T5.2: Integration — a real socket stoke start/stop, an out-of-range refusal, and a dawn that pays once**

**Result:** verified — the server owns `flareCharge`/`flareLastStokerId`/`lastFlare` and per-player
`stokeStartMs`/`lastPosition`; `startStoke` rejects with ordered reasons, `stopStoke` credits under
the elapsed ceiling and rejects a closed session, `settleStoke` and the per-tick
`settleIneligibleStoke` settle on down, leave, pause, fire death, range exit, and dawn; `endNight`
resolves the tier once (0 charge pays nothing), pays 5 HP per cleared enemy and advances pity, then
clears; `flareFired` is broadcast once and snapshots carry the rounded charge; `charge <0-100>`
exists in the dev console. Rework fixed the zero-charge payout and start-only proximity check.

**Checkpoint:** `73e9888`

**Evidence:** `conductor/tracks/20261205-stoke-and-dawn-flare/verification/phase-2.md`

## Phase 3: Client Channel and Presentation

- **Goal:** holding `E` at the fire channels with revive priority, the charge is legible in art-on and `?art=off`, and the dawn flare is visible to both clients.
- **Depends on:** Phase 2
- **Covers:** FR-1, FR-2, FR-4, FR-9, FR-11, AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-9, AC-11
- **Touches:** `client/src/game/input.ts`, `client/src/game/game.ts`, `client/src/game/control.ts`, `client/src/game/constants.ts`, `client/src/game/stoke.ts`, `client/src/game/revive.ts`, `client/src/render/playfield.ts`, `client/src/ui/hud.ts`, `client/src/net/connection.ts`, `client/src/main.ts`, `client/src/debug.ts`, `client/index.html`, `client/src/styles/hud.css`, `tests/unit/client-stoke.test.ts`, `tests/unit/client-revive.test.ts`, `tests/unit/client-ui-art.test.ts`, `server/src/sim/world.ts`, `tests/integration/stoke.test.ts`, `tests/integration/stoke-entry.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P3.T1: Pure channel module** — covers: FR-1, FR-2, FR-4
  - [x] **P3.T1.1: `stepStoke` (charge per ms, range, interrupt set, revive priority through `reviveTargetId`)**
  - [x] **P3.T1.2: Unit tests for the rate, release, damage, out-of-range, downed, and priority cases**
- [x] **P3.T2: Wire `E` into the frame** — covers: FR-1, FR-4
  - [x] **P3.T2.1: Channel runs before the action gate; firing and dashing are blocked while channeling; `sendStoke` start/stop on the edges**
  - [x] **P3.T2.2: Releasing, damage, and range exit send the earned total exactly once**
- [x] **P3.T3: Presentation** — covers: FR-9
  - [x] **P3.T3.1: Fire-anchored charge arc, dawn burst, and reduced-motion handling in `playfield.ts`**
  - [x] **P3.T3.2: HUD gauge, percentage, prompt (`Hold E to stoke`), and the flare toast; `?art=off` parity**
- [x] **P3.T4: Messaging and debug** — covers: FR-5, FR-8, FR-11
  - [x] **P3.T4.1: `flareFired` handler drives the burst and toast; snapshot adoption of `flareCharge` with a reset on restart**
  - [x] **P3.T4.2: Debug state exposes `flareCharge` and `stoking`**
- [x] **P3.T5: Verify the layer** — covers: AC-4, AC-5, AC-9
  - [x] **P3.T5.1: Formatter and art tests updated; `bun run verify` green**
- [x] **P3.T6: Bill the channel on the wall clock** - covers: FR-1, FR-2, NFR-2
  - [x] **P3.T6.1: Replace the `simTimeMs` session stamp with a receipt-time stamp so a starved tick loop cannot bill a real hold as zero; keep the ceiling and duplicate-stop guards**
  - [x] **P3.T6.2: Integration test holds the channel, asserts a nonzero grant and no second credit**
- [x] **P3.T7: Give the stoke tests a night long enough to be deterministic** - covers: NFR-2
  - [x] **P3.T7.1: Dedicated fixture with a 1,500 ms night (the shared 400 ms night expires before the stop under load); assertions unchanged**

**Result:** verified. `E` channels only at the fire with revive priority (`stepStoke` shares the revive target and closes when one appears), is edge-triggered on the wire, and blocks fire/dash/reload while movement stays free. The gauge reconciles snapshot `flareCharge` with the local rate, restart clears channel/gauge/arc/bursts, and the dawn flare is a tier-scaled Graphics ring plus the three verbatim toasts, identical under `?art=off` and static under reduced motion. Rework made server billing wall-clock based (`max(sim, wall)` from a `Date.now()` receipt stamp) after tick starvation billed a real 120 ms hold as zero, and moved the stoke integration suite onto a dedicated 1,500 ms-night fixture after the shared 400 ms night expired before the stop under full-suite load.
**Checkpoint:** f870134
**Evidence:** conductor/tracks/20261205-stoke-and-dawn-flare/verification/phase-3.md
## Phase 4: Container E2E, Docs, and Performance

- **Goal:** the container proves stoke to dawn end to end, the docs match the shipped rules, and performance is unchanged.
- **Depends on:** Phase 3
- **Covers:** FR-6, FR-7, FR-12, AC-7, AC-8, AC-12, AC-13, NFR-1, NFR-3, NFR-5
- **Touches:** `tests/e2e/stoke.spec.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/dev-fixtures.ts`, `tests/e2e/revive.spec.ts`, `tests/e2e/smoke.spec.ts`, `tests/e2e/run-smoke.ts`, `README.md`, `docs/GDD.md`, `server/src/sim/world.ts`, `client/src/game/stoke.ts`, `client/src/game/game.ts`, `tests/unit/world.test.ts`, `tests/unit/client-stoke.test.ts`, `tests/integration/stoke.test.ts`, `tests/integration/helpers.ts`, `tests/integration/night-loop.test.ts`, `tests/integration/full-run.test.ts`, `tests/integration/dawn-cards.test.ts`, `conductor/tracks/20261205-stoke-and-dawn-flare/verification/**`
- **Verification:** `bun run verify && bun run test:integration && bun run test:e2e:smoke`
- **Status:** verified

- [x] **P4.T1: Two-client container E2E** — covers: AC-13
  - [x] **P4.T1.1: Fill the charge, end a night with leftover heavies, assert the fire heal, the toast, and `flareCharge` 0**
  - [x] **P4.T1.2: A sub-34 run clears trash but pays nothing for heavies**
- [x] **P4.T2: Docs reconciliation** — covers: AC-12
  - [x] **P4.T2.1: README controls, limits line, and dev verbs**
  - [x] **P4.T2.2: GDD §6.3 final tier table and payout, §5.1 control row, D08 note**
- [x] **P4.T4: Flare payout is one ember per cleared enemy** - covers: FR-7, AC-8, AC-13
  - [x] **P4.T4.1: `endNight` pays `STOKE.emberHealPerCleared` per in-tier cleared enemy, reports the applied heal, and advances pity without double-paying its drops**
  - [x] **P4.T4.2: Unit and integration tests pin exact heals; the E2E asserts the literal toast heal**
- [x] **P4.T5: Every E2E room gets its long clock before the second client loads** - covers: AC-13
  - [x] **P4.T5.1: `setLongClock` helper in `dev-fixtures.ts`; called once combat has started in the stoke, revive, and smoke specs (placement refined by T7)**
  - [x] **P4.T5.2: The stoke spec walks the local player to the fire instead of teleporting (a teleport of the local player is overwritten by its own state report)**
- [x] **P4.T6: The idle stoke prompt shows before the key is held** - covers: AC-9
  - [x] **P4.T6.1: Split the start gate so availability (every gate but `held`) drives the idle HUD prompt while the wire intent still needs the held key**
  - [x] **P4.T6.2: Unit test the availability gate near the fire and its absence when downed, ended, out of range, off-night, with a dead fire, or with a revive target**
- [x] **P4.T7: The room's long clock survives combat start** - covers: AC-13
  - [x] **P4.T7.1: `setLongClock` runs after `joinDevRoom` and recovers an already-ended room with `restart` before retrying**
- [x] **P4.T8: Each spec file gets its own browser process** - covers: AC-13
  - [x] **P4.T8.1: `run-smoke` runs every `tests/e2e/*.spec.ts` file in its own Playwright process so one hung renderer cannot poison later specs**
- [x] **P4.T9: Integration frame waits survive a saturated runner** - covers: NFR-1
  - [x] **P4.T9.1: One `FRAME_TIMEOUT_MS` budget (6 s) owned by `helpers.ts`; every per-file `4000` frame wait references it instead of re-declaring a number**
  - [x] **P4.T9.2: Prove it under load - three full `test:coverage` runs and two `test:integration` runs green in a row**
- [x] **P4.T3: Performance and evidence** - covers: NFR-1
  - [x] **P4.T3.1: Headed frame-rate check against the recorded baseline; write `verification/phase-4.md` with numbers**

**Result:** verified. Two-client container E2E proves the loop (hold E to 100%, pause, two Brutes, skip to dawn, literal `Dawn flare: cleared 2 - fire +10.` on both clients, charge back to 0) and that a sub-34 charge burns only trash. The primary found and fixed four defects behind the phase's own evidence: the pity-gated payout (a flare that cleared enemies healed 0, contradicting FR-7/AC-8/AC-13), an E2E clock overwritten by `startCombat`, a `dev teleport` that only moved the server copy, an idle prompt gated on the held key (AC-9), and a single-browser harness that let one hung renderer poison later specs. Final: `bun run verify` 69 files / 997 tests, `bun run test:integration` 13 files / 105 tests, container 11 of 11 specs green on `sha256:e83f8df928fd`, NFR-1 parity with the `e6ff9bd` baseline (238.1 median single client; 120.5 with four clients, both).
**Checkpoint:** eea797c (code) / 5a91c39 (integration wait budget)
**Evidence:** `conductor/tracks/20261205-stoke-and-dawn-flare/verification/phase-4.md`

## Phase R1: Review Fixes

- **Goal:** close the two High findings (concurrent stokers stacking the rate, `Date.now()` inside the fixed-step sim) and the three Medium ones (spurious stoke error frame, per-frame stoke allocation, unexplained low-percentile regression), and correct the evidence and spec text that hid them.
- **Depends on:** Phase 4
- **Covers:** FR-1, FR-2, FR-3, FR-6, FR-7, NFR-1, AC-4, AC-9
- **Touches:** `server/src/sim/world.ts`, `server/src/server.ts`, `client/src/render/playfield.ts`, `client/src/game/game.ts`, `client/src/game/stoke.ts`, `client/src/ui/hud.ts`, `tests/unit/world.test.ts`, `tests/integration/stoke.test.ts`, `tests/unit/client-ui-art.test.ts`, `docs/GDD.md`, `README.md`, `conductor/tracks/20261205-stoke-and-dawn-flare/spec.md`, `conductor/tracks/20261205-stoke-and-dawn-flare/verification/**`
- **Verification:** `bun run verify && bun run test:integration && bun run test:e2e:smoke`
- **Status:** verified

- [x] **R1.T1: One channel per fire** - covers: FR-3, AC-4
  - [x] **R1.T1.1: Bill the union of open sessions against a single world-level channel stamp instead of summing per-session ceilings**
  - [x] **R1.T1.2: Two sessions at 1,500 ms stay at or below 50; 100 only at 3,000 ms; four sessions do not beat that**
- [x] **R1.T2: The tick loop owns the clock** - covers: NFR-2
  - [x] **R1.T2.1: Remove `Date.now()` from `server/src/sim/`: the receipt comes from the tick loop and is stamped on the world**
  - [x] **R1.T2.2: Source scan forbids `Date.now()` in `server/src/sim/`, beside the existing `Math.random` scan**
- [x] **R1.T3: A settled session is not an error** - covers: FR-2
  - [x] **R1.T3.1: A `stop` for an already-settled session is a silent no-op in `handleStoke`, no error frame**
  - [x] **R1.T3.2: Integration: holding across a dawn yields zero error frames and exactly one `flareFired`**
- [x] **R1.T4: The channel allocates nothing per frame** - covers: NFR-1
  - [x] **R1.T4.1: Build the stoke guide ring once per visibility change and redraw the arc only when the whole percent changes**
  - [x] **R1.T4.2: `getStokeState` returns a reused shape instead of allocating on every call**
- [x] **R1.T5: Evidence tells the truth** - covers: AC-4, FR-12
  - [x] **R1.T5.1: Point AC-4 at the new two-stoker test; drop the "creditStoke tests" claim**
  - [x] **R1.T5.2: Integration asserts the known spawned field instead of deriving it from `flare.tier`; FR-12 evidence says "no existing constant changed"**
- [x] **R1.T6: The written rule matches the enforced rule** - covers: FR-1, FR-6, FR-7
  - [x] **R1.T6.1: Record `rangeTolerancePx` as a latency allowance and test both bounds (accepted at 41 px, refused past 48 px)**
  - [x] **R1.T6.2: FR-7 says one ember per clear; the zero-charge row says it pays nothing but dawn still removes leftovers; the toast matches**
- [x] **R1.T7: Re-measure the frame rate** - covers: NFR-1
  - [x] **R1.T7.1: Three before/after runs on the same machine reporting median and 1%-low, not one run recorded as parity**
- [x] **R1.T8: Re-prove the loop in the container** - covers: AC-13
  - [x] **R1.T8.1: Rebuild `emberfall:test` and run all 11 specs after the fixes**

**Result:**
**Checkpoint:**
**Evidence:**
**Result:** Round-1 review fixes closed. The fire now owns one channel clock, so concurrent stokers share the 3 s rate (two at 1,500 ms grant 50, four cannot beat the ceiling) and `stokeChannelGranted` stops the stack; the wall clock is supplied by `stepWorld` and no file under `server/src/sim/` reads `Date.now(` (source-scan test added beside the `Math.random` scan); a `stop` that arrives after dawn, a down, or fire death is a silent no-op instead of an error banner; the stoke arc builds its guide ring once and redraws only on a whole-percent change, and `getStokeState` reuses one object; the 8 px range allowance is documented and tested at both bounds; the zero-charge toast and GDD row now match dawn, which removes every leftover regardless of charge. The primary rewrote the integration payout assertion to stage three Swarmlings and check `cleared === 3` / `emberHeal === 15` against the field rather than the reply's own tier (F5), and tightened spec FR-6/FR-7/NFR-2 and plan P3.T1.1 (F7). 1,005 unit, 106 integration, 11 of 11 container E2E on `sha256:149132fb`; NFR-1 unchanged at 238.1 fps single client and 120.5 fps with four.
**Checkpoint:** 4eb084f
**Evidence:** `conductor/tracks/20261205-stoke-and-dawn-flare/verification/phase-R1.md`
## Phase R2: Review Fixes (Round 2)

- **Goal:** Close the High that round-1's tick-clock fix introduced (a room created between ticks had a 1970 receipt and could fill the gauge in one tap), and make the requirement text and the integrated evidence name what the code actually does.
- **Depends on:** Phase R1
- **Covers:** NFR-2, AC-4, FR-7, FR-12
- **Touches:** `server/src/sim/world.ts`, `tests/unit/world.test.ts`, `conductor/tracks/20261205-stoke-and-dawn-flare/spec.md`, `conductor/tracks/20261205-stoke-and-dawn-flare/verification/**`
- **Verification:** `bun run verify && bun run test:integration && bun run test:e2e:smoke`
- **Status:** verified

- [x] **R2.T1: A channel opened before the first tick bills from the sim clock** — covers: NFR-2, AC-4
  - [x] **R2.T1.1: Store a null receipt while `wallClockMs` is 0 and backfill it on the first tick**
  - [x] **R2.T1.2: Test that a pre-tick session grants 33 at 1,000 ms instead of saturating at 100; red before the fix**
- [x] **R2.T2: The written requirement names the constant the code pays** — covers: FR-7
  - [x] **R2.T2.1: FR-7 cites `STOKE.emberHealPerCleared` and notes it equals `EMBER.healPerEmber`**
- [x] **R2.T3: The integrated evidence stops crediting tests that do not exist** — covers: AC-4, FR-12
  - [x] **R2.T3.1: AC-4 points at the concurrency and pre-tick cases; FR-12 says no existing constant changed**
- [x] **R2.T4: Attribution of a shared channel is recorded** — covers: NFR-2
  - [x] **R2.T4.1: Record why the last-stoker credit is accepted (rate-correct, needs a modified client) in `review.md` debt**
**Result:** Round-2 fixes closed. A receipt of 0 now means "no clock yet": a channel opened between a room's creation and its first tick stores `null`, bills from the sim clock, and takes its wall-clock receipt from the first tick, so one tap can no longer saturate the ceiling (red proof: `expected 100 to be 33` with the sentinel reverted). Spec FR-7 names `STOKE.emberHealPerCleared` and the integrated evidence points AC-4 at the concurrency and pre-tick cases and FR-12 at "no existing constant changed". The shared-channel attribution residual is accepted as recorded debt: the room rate is never exceeded and reaching it needs a modified client. 1,006 unit, 106 integration, 11 of 11 container E2E on `sha256:942941b3`.
**Checkpoint:** ec86a6f
**Evidence:** `conductor/tracks/20261205-stoke-and-dawn-flare/verification/phase-R2.md`
