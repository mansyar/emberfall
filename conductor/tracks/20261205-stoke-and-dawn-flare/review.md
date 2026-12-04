# Review — 20261205-stoke-and-dawn-flare

Track: Stoke and the Dawn Flare
Branch: `feat/20261205-stoke-and-dawn-flare`
Range reviewed: `e6ff9bd..a1b004b` (50 files, +3,438/−68)
Round: 1
Verdict: **BLOCK**

## Summary

The track delivers what it set out to do — a hold-`E` channel, a server-owned shared charge, a tiered dawn flare that pays one ember per clear, protocol v6, a legible HUD, and a container E2E that shows the whole loop on two clients. Two defects stop it, and both are correctness rather than polish:

1. The channel is opened **per player** but credited into one shared gauge, so two friends stoking together fill it at double rate (four at quadruple). FR-3 forbids that and AC-4 states it precisely; no test exercises concurrency, and the evidence claims one does.
2. `server/src/sim/world.ts` reads `Date.now()` inside the fixed-step simulation, which `conductor/code_styleguides/typescript.md` §"Fixed-step server sim" forbids in as many words: "No `Date.now()` inside simulation logic; the tick loop passes time in." The charge is no longer replayable from seed plus inputs, and the wall term can only inflate, so the pinned unit assertions can drift under a stalled runner.

Three Medium issues ride along: a spurious error banner for anyone who holds `E` across a dawn, a per-frame `Graphics` rebuild plus a per-frame object allocation in the stoke presentation that NFR-1 called out, and an unexplained 1 %-low frame-rate regression reported as parity.

## Verification run at this HEAD

| Layer | Command | Result |
| --- | --- | --- |
| Static + unit + build | `bun run verify` | pass — 155 files typechecked, oxlint clean, 177 formatted, 69 files / 997 tests, both builds |
| Integration | `bun run test:integration` | pass — 13 files / 105 tests (×2) |
| Coverage | `bun run test:coverage` | pass — lines 95.54% (2,189/2,291), statements 95.63%, branches 90.64% (×3) |
| E2E | `bun run test:e2e:smoke` | pass — 11 of 11 specs on `emberfall:test` `sha256:e83f8df928fd` |
| Smoke | `bun run smoke` | pass — `/health` 200 |
| Perf | base `e6ff9bd` vs track | median parity (238.1 single, 120.5 four); 1 %-low 217.4 → 202.7 single client |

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

## Requirements

| ID | Status | Verified by |
| --- | --- | --- |
| FR-1 | partial | client-stoke rate/gates, world ceiling, E2E — but the server bound is 48 px (F6) |
| FR-2 | covered | client-stoke release/damage/down/range/fire; world settle cases |
| FR-3 | **partial** | persistence and restart covered; **rate stacking broken** (F1) |
| FR-4 | covered | client-stoke revive gate; client-revive suite unchanged |
| FR-5 | covered | protocol + snapshot-budget tests; E2E reads the same value on both clients |
| FR-6 | covered | world tier/kind tables; E2E sub-34 case |
| FR-7 | covered | exact heals, pity, clamp, above-tier zero; E2E literal `fire +10.` |
| FR-8 | covered | protocol, integration, both-client toasts |
| FR-9 | partial | unit and CSS assertions; no E2E burst, no `?art=off` or reduced-motion E2E |
| FR-10 | covered | v6 round-trip, v5 `version_mismatch` |
| FR-11 | covered | dev `charge`, debug `flareCharge`/`stoking` |
| FR-12 | partial | gameplay suites unchanged; the literal "no content file modified" is false |
| NFR-1 | partial | median parity; per-frame allocation unmet, low-percentile drop unexplained (F4) |
| NFR-2 | covered | ceiling and proximity settle each tick; out-of-range integration case |
| NFR-3 | covered | Graphics/CSS only; no art asset added |
| NFR-4 | covered | exactly-once unit and integration; `lastFlare` drained once |
| NFR-5 | covered | 95.54 % lines |
| AC-1 | covered | 3,000 ms → 100, plus E2E |
| AC-2 | covered | 1,000 ms → 33 on release and on damage |
| AC-3 | covered | charge survives the boundary and is spent at the next dawn |
| AC-4 | **missing** | no concurrent-stoker test exists (F1, F5) |
| AC-5 | covered | client-revive boundary case |
| AC-6 | covered | E2E `flareCharge` 100 on the second client |
| AC-7 | covered | tier tables; E2E 20 clears two trash, Brute removed unpaid |
| AC-8 | covered | three Shades → +15 with pity +3; above-tier pays nothing |
| AC-9 | partial | toasts on both clients; burst not asserted in E2E |
| AC-10 | covered | v6 accepted, v5 rejected |
| AC-11 | covered | `charge 80` reaches the snapshot; 101 refused |
| AC-12 | partial | behaviour suites unchanged; the literal criterion cannot be met by a track that adds tuning |
| AC-13 | covered | container E2E full loop |

## Plan compliance

Phases 1–4 and the container E2E landed as planned. The plan grew four fix tasks during implementation (P4.T4 payout, T5/T7 clock and walk, T6 idle prompt, T8 per-spec browser) and one during integration (P4.T9 wait budget), all recorded before their code. `metadata.json` says 24 tasks while the plan carries 26; that counter is corrected at completion.

## Out of scope but noted

- The E2E harness now needs one browser per spec file on this machine; that is a local GPU limitation, documented in `verification/integrated.md`.
- `tests/integration/revive.test.ts`'s `hp 50 vs 100` ordering flake remains pre-existing and untouched.

## Debt

None accepted at round 1. F1–F4 must be fixed; F5–F8 are cheap and are folded into the same fixes phase because leaving false evidence in place is how the F1 gap stayed hidden.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 2 | 3 | 3 | 0 |

## Doc sync

`pending`
