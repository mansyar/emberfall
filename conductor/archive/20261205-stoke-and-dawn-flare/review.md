# Review — 20261205-stoke-and-dawn-flare

Track: Stoke and the Dawn Flare
Branch: `feat/20261205-stoke-and-dawn-flare`
Range reviewed: `e6ff9bd..b1b057a` (50 files, +3,438/−68; runtime last touched at `ec86a6f`, tests at `b1b057a`)
Round: 3
Verdict: **PASS WITH FINDINGS**

## Summary

The track delivers what it set out to do — a hold-`E` channel, a server-owned shared charge, a tiered dawn flare that pays one ember per clear, protocol v6, a legible HUD, and a container E2E that shows the whole loop on two clients.

Round 1 **BLOCKed** on two correctness defects: the channel was opened *per player* but credited into one shared gauge (two friends filled it at double rate), and the sim read `Date.now()` where the style guide requires the tick loop to pass time in.

Round 2 **BLOCKed** again on a High that the round-1 clock fix itself introduced: `wallClockMs` is only assigned inside `stepWorld`, so a room created between ticks sat at `0`; a stoke started in that window stored a receipt of `0` and `creditStoke` read it as 1970, saturating the ceiling so a single tap bought the whole flare.

Round 3 **PASSes with two Low findings recorded as debt**: F12 (shared-channel attribution can be claimed by a partner's short tap — rate-correct, needs a lying client) and F13 (my new backfill branch was executed but not asserted — fixed after the verdict, with red proof). Final state: one world-level channel, a tick-owned clock with a null sentinel and first-tick backfill, one ember per in-tier clear, and 1,007 unit / 106 integration / 11-of-11 container tests green.

## Verification run at this HEAD

| Layer | Command | Result |
| --- | --- | --- |
| Static + unit + build | `bun run verify` | pass — 155 files typechecked, oxlint clean, 177 formatted, 69 files / 1,007 tests, both builds |
| Integration | `bun run test:integration` | pass — 13 files / 106 tests |
| Coverage | `bun run test:coverage` | pass — lines 95.54% (2,189/2,291), statements 95.63%, branches 90.64% (×3) |
| E2E | `bun run test:e2e:smoke` | pass — 11 of 11 specs on `emberfall:test` `sha256:942941b3`, rebuilt after the last runtime commit |
| Smoke | `bun run smoke` | pass — `/health` 200 |
| Perf | base `e6ff9bd` vs track | median parity (238.1 single, 120.5 four); 1 %-low 217.4 → 224.7 on the fixed build |

## Findings

### F1 — High — concurrent stokers stack the rate

`server/src/sim/world.ts:355-411`

`startStoke` refuses only when **the caller's own** `state.stokeStartMs !== null`, and `creditStoke` derives a ceiling from **that session's** elapsed time and adds it to the single `world.flareCharge`. Two players who start together therefore each earn 100 per 3,000 ms, so the room reaches 100 in about 1.5 s (four players: 750 ms). Whoever's grant lands last also becomes `flareLastStokerId`, so the ember recipient becomes an artefact of message order.

FR-3: "no two stokers stack the rate". AC-4: "Two players channeling together do not exceed 100 or reach it in under 3,000 ms." Both are violated. The suite opens two sessions at once only in *settles every open session before the fire death ends the run*, both at 3,000 ms, which carries no rate signal.

**Fix:** bill the union of open sessions against one world-level channel stamp — the fire has one gauge, so it has one clock — or make the channel world-owned and refuse a second start. Add a test asserting two sessions at 1,500 ms stay at or below 50 and reach 100 only at 3,000 ms.

### F2 — High — `Date.now()` inside the fixed-step sim

`server/src/sim/world.ts:367, 409`

`startStoke` stores a wall receipt and `creditStoke` bills `max(simElapsed, Date.now() - receipt)`. `conductor/code_styleguides/typescript.md` is binding here: fixed-step server sim, 20 Hz, "No `Date.now()` inside simulation logic; the tick loop passes time in." A GDD decision cannot lift a style-guide boundary. Consequences: `flareCharge` is no longer replayable from seed plus inputs (`world.test.ts`'s determinism suite only steps enemies, so it does not notice), and the wall term can only inflate, so a >1 s stall between start and assertion turns the pinned 33 into 66 under exactly the parallel load the coverage run creates.

**Fix:** pass the receipt in. `server.ts` already computes `nowMs` per tick; `stepWorld` already receives it. Stamp it on the world (or thread it through `startStoke`/`stopStoke`/`settleStoke`) so the sim only uses time it was given, and add a source-scan test beside the existing `Math.random` scan forbidding `Date.now()` in `server/src/sim/`.

### F3 — Medium — a legitimate hold-across-dawn shows an error banner

`server/src/server.ts:527-541`, `client/src/main.ts:456-473`

When the server settles the session first (dawn via `endNight`, a down report, fire death), the client's in-flight `stop` — sent from the same snapshot edge in `mustClose` — hits `stopStoke → 'not_stoking' → invalid_message`, and `hud.setStatus` renders "That stoke request cannot be accepted." Every player who holds `E` to 100 % and watches the flare fire sees it; so does anyone downed mid-channel. The integration suite currently pins this error as the correct behaviour for a duplicate stop.

**Fix:** treat `'not_stoking'` on a stop as an idempotent no-op with no error frame (the credit already happened and cannot double-pay), and assert zero error frames plus exactly one `flareFired`.

### F4 — Medium — NFR-1's "no per-frame allocation" is unmet

`client/src/render/playfield.ts:369-371`, `client/src/game/game.ts:684-690, 1556-1557`

`StokeArcVisual.setProgress` is called every frame and unconditionally clears then rebuilds a 40 px circle (plus an arc) whenever the player is merely *eligible* — most of a night near the fire. `getStokeState` allocates a fresh object per call and is called from both `refreshStoke` (20 Hz) and the frame loop. The evidence reports median parity but also a 1 %-low drop from 217.4 to 202.7 on a single run, recorded as parity.

**Fix:** build the guide ring once or only on visibility transitions, redraw the arc only when the whole percent changes, cache the `getStokeState` shape, then re-measure three runs and report the low percentile with them.

### F5 — Low — the evidence asserts tests that do not exist

`conductor/tracks/20261205-stoke-and-dawn-flare/verification/integrated.md:67`, `phase-2.md:107`, `phase-3.md:93`

AC-4 is reported "pass … the gauge cannot be beaten by two stokers (`creditStoke` tests)". No such test exists: `phase-2.md:107`'s "second session at 3,000 ms on top of 50 tops out at 100" is **one** player re-stoking, and `phase-3.md:93` maps AC-4 onto `tests/integration/revive.test.ts`'s `FR-4, AC-4` — a different track's AC-4 that merely shares the number. `tests/integration/stoke.test.ts:165` also derives `expectedCleared` from `flare.tier`, so a tier-mapping bug moves the expectation with it. The FR-12 evidence claims `content/src` is untouched in the diff, but `tuning.ts` and `schemas.ts` changed (a `stoke` section was added; no existing constant moved).

**Fix:** land the F1 test and point AC-4 at it; assert the known spawned field in the integration test; reword FR-12's evidence to "no existing constant changed".

### F6 — Low — the server accepts 48 px while the spec says 40 px

`content/src/tuning.ts:89`, `server/src/sim/world.ts:403, 443`

`STOKE.rangeTolerancePx = 8` widens the server gate to `rangePx + rangeTolerancePx`; the spec's stated rule is 40 px, the client gates at 40 px, and the plan only mentions the tolerance in a phase-1 result line. `world.test.ts:946` asserts refusal at `+1` past the tolerance, i.e. the test was written to the implementation.

**Fix:** either drop the tolerance and bill from `rangePx`, or record it as a deliberate latency allowance and test both bounds — accepted at 41 px, refused past 48 px.

### F7 — Low — spec text invites the payout regression back

`conductor/tracks/20261205-stoke-and-dawn-flare/spec.md:74`, `plan.md:90`

FR-7 says each clear deposits "its ember value", but the code, GDD §6.3, the README and the E2E all pay a flat `emberHealPerCleared` even for a Swarmling whose pity weight is 0.5. Plan `P3.T1.1` also names a `stokeTarget` that does not exist, and the plan's tuning line omits `rangeTolerancePx`. (`chargePerMs` survives only in the untracked draft under `.conductor/` and in a phase-1 note — the plan itself already says `maxCharge`/`chargeMs`, so there is no code drift on that name.)

**Fix:** state FR-7 as "one ember (`STOKE.emberHealPerCleared`) per cleared enemy"; correct the plan naming.

### F8 — Low — zero-charge spec contradicts itself

`conductor/tracks/20261205-stoke-and-dawn-flare/spec.md:73` vs `:115`, `docs/GDD.md:346`

FR-6 says "Every leftover enemy is removed either way" while the edge case says a zero charge "clears nothing", and the toast reads "The flare sputters — nothing to burn." `endNight` empties the field in every case, so the Brute disappears while the player is told nothing burned.

**Fix:** reword the zero row to "pays nothing by tier; dawn still removes every leftover", or change the toast to say no embers were earned.

## Round 2 and round 3 resolution

Phase R1 (`fc45872..4eb084f`) closed the eight round-1 findings; Phase R2 (`e200b08..ec86a6f`) closed the High that R1 introduced.

| ID | Round | Status | Proof |
| --- | --- | --- | --- |
| F1 | 1 | fixed | One channel per fire: `closeStokeChannel`, `allowance = clamp(ceiling − stokeChannelGranted, 0, remaining)`, opened once in `startStoke`, reset at both night starts, restart and dawn. `world.test.ts` two stokers at 1,500 ms ⇒ 50, at 2,999 ms ⇒ 99, a later stoker gets a fresh channel, four stokers cannot beat the ceiling |
| F2 | 1 | fixed | `stepWorld` stamps `world.wallClockMs = nowMs` before every gate; no `Date.now(` under `server/src/sim/`; source scan beside the `Math.random` scan |
| F3 | 1 | fixed | `handleStoke` treats `stop` + `not_stoking` as a silent no-op; integration holds `E` across `skip` and asserts zero error frames and one `flareFired` |
| F4 | 1 | fixed | Ring built once, arc redrawn only on whole-percent or visibility change, one reused state object; `guideDraws === 1` asserted. 1 %-low 202.7 → 224.7 |
| F5 | 1 | fixed | The circular `cleared = tier + 1` assertion is gone; the integration test stages three Swarmlings and asserts `cleared === 3`, `emberHeal === 15` |
| F6 | 1 | fixed | The 8 px tolerance is documented as a latency allowance in the GDD and both bounds are tested (`rangePx + 1` accepted, `rangePx + tolerance + 1` rejected) |
| F7 | 1, 2 | fixed | Spec FR-6 states leftovers leave at zero charge; FR-7 names `STOKE.emberHealPerCleared` and its equality to `EMBER.healPerEmber`; the phantom `stokeTarget` is gone |
| F8 | 1 | fixed | `Dawn flare: no charge — no embers earned.` in the HUD, the GDD and a unit assertion |
| F9 | 2 | fixed | A room created between ticks no longer stores a `0` receipt: `wallClockMs > 0 ? wallClockMs : null`, `stepWorld` backfills the receipt on the first tick, `creditStoke` takes `max(sim, wall)` and never a sum. `world.test.ts` "bills a stoke opened before the first tick from the sim clock" (100 requested ⇒ 33) plus a starved window (⇒ 100). Primary red proof: revert the sentinel ⇒ `expected 100 to be 33`; revert the backfill ⇒ `expected 6 to be 100` |
| F10 | 2 | fixed | `spec.md` FR-7 cites the constant the code pays |
| F11 | 2 | fixed | `integrated.md` AC-4 names the concurrency and pre-tick cases; FR-12 says no existing `content/src` constant changed |
| F13 | 3 | fixed | The backfill branch is now asserted (stamped receipt plus a starved ceiling); both red states reproduced by the primary |

## Requirements

| ID | Status | Verified by |
| --- | --- | --- |
| FR-1 | partial | client-stoke rate/gates, world ceiling, E2E — but the server bound is 48 px (F6) |
| FR-2 | covered | client-stoke release/damage/down/range/fire; world settle cases |
| FR-3 | covered | one world channel, `ceiling − granted` sharing, pre-tick sentinel (R1.T1, R2.T1); `world.test.ts` 50 / 99 / 33 cases |
| FR-4 | covered | client-stoke revive gate; client-revive suite unchanged |
| FR-5 | covered | protocol + snapshot-budget tests; E2E reads the same value on both clients |
| FR-6 | covered | world tier/kind tables; E2E sub-34 case |
| FR-7 | covered | exact heals, pity, clamp, above-tier zero; E2E literal `fire +10.` |
| FR-8 | covered | protocol, integration, both-client toasts |
| FR-9 | partial (accepted) | gauge, prompt, toast and charge reset proven on two clients; burst, `?art=off` and reduced motion are unit-level |
| FR-10 | covered | v6 round-trip, v5 `version_mismatch` |
| FR-11 | covered | dev `charge`, debug `flareCharge`/`stoking` |
| FR-12 | partial (accepted) | no existing constant or behaviour changed; the literal AC text cannot hold for a track that adds `STOKE` |
| NFR-1 | partial | median parity; per-frame allocation unmet, low-percentile drop unexplained (F4) |
| NFR-2 | covered | ceiling, proximity, out-of-range settle and the pre-first-tick receipt (F9) are all bounded server-side |
| NFR-3 | covered | Graphics/CSS only; no art asset added |
| NFR-4 | covered | exactly-once unit and integration; `lastFlare` drained once |
| NFR-5 | covered | 95.54 % lines |
| AC-1 | covered | 3,000 ms → 100, plus E2E |
| AC-2 | covered | 1,000 ms → 33 on release and on damage |
| AC-3 | covered | charge survives the boundary and is spent at the next dawn |
| AC-4 | covered | two stokers 50 at 1,500 ms and 99 at 2,999 ms, four cannot beat the ceiling, a pre-tick hold bills 33 |
| AC-5 | covered | client-revive boundary case |
| AC-6 | covered | E2E `flareCharge` 100 on the second client |
| AC-7 | covered | tier tables; E2E 20 clears two trash, Brute removed unpaid |
| AC-8 | covered | three Shades → +15 with pity +3; above-tier pays nothing |
| AC-9 | partial (accepted) | both clients see the toast and the gauge; the burst itself is asserted in `client-ui-art` |
| AC-10 | covered | v6 accepted, v5 rejected |
| AC-11 | covered | `charge 80` reaches the snapshot; 101 refused |
| AC-12 | partial (accepted) | aim/fire/reload/movement/dash suites pass unchanged; the literal wording is unsatisfiable by design |
| AC-13 | covered | container E2E full loop |

## Plan compliance

Phases 1–4, R1 and R2 landed as planned. The plan grew four fix tasks during implementation (P4.T4 payout, T5/T7 clock and walk, T6 idle prompt, T8 per-spec browser) and one during integration (P4.T9 wait budget), then R1 (eight tasks) and R2 (four tasks), every one recorded before its code. Final counters: 6 phases, 36 top-level tasks, all checked.

## Out of scope but noted

- The E2E harness now needs one browser per spec file on this machine; that is a local GPU limitation, documented in `verification/integrated.md`.
- `tests/integration/revive.test.ts`'s `hp 50 vs 100` ordering flake remains pre-existing and untouched.
- AC-9's burst, `?art=off` and reduced-motion paths are covered at unit level rather than in the container; the stoke E2E proves the gauge, the toast and the charge reset on two clients.
- AC-12's literal text ("no `content` tuning file is modified") cannot be satisfied by a track that adds `STOKE`; FR-12's intent — no existing behaviour changes — is proven by the unchanged gameplay suites.

## Debt

| ID | Severity | Item | Reopen if |
| --- | --- | --- | --- |
| F12 | Low | Shared-channel attribution: `flareLastStokerId` goes to whoever grants charge last, so a partner's short tap can take the dawn payout credit. The room total stays within `100` per 3,000 ms and an honest client reports its own gauge, which is 0 at a fresh tap. | Per-player attribution becomes a product rule, or a run can exceed the rate cap. |

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 2 | 3 | 3 | 0 |
| 2 | BLOCK | 0 | 1 | 0 | 3 | 8 |
| 3 | PASS WITH FINDINGS | 0 | 0 | 0 | 2 | 3 |

## Doc sync

`none` — `product.md` and `product-guidelines.md` already promised stoking and the dawn flare (including "no flashing above 3 Hz; the dawn flare is a warm pulse"), `tech-stack.md` names no protocol version, and README/GDD were reconciled in Phase 4 and corrected in R1. No conductor document needs an edit.
