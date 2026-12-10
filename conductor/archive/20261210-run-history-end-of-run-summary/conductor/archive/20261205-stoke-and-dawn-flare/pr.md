# Stoke and the Dawn Flare

Hold `E` at the fire to build one shared charge, then let the dawn burn what is left.

## Track

- Spec: [conductor/archive/20261205-stoke-and-dawn-flare/spec.md](conductor/archive/20261205-stoke-and-dawn-flare/spec.md)
- Plan: [conductor/archive/20261205-stoke-and-dawn-flare/plan.md](conductor/archive/20261205-stoke-and-dawn-flare/plan.md)
- Review: [conductor/archive/20261205-stoke-and-dawn-flare/review.md](conductor/archive/20261205-stoke-and-dawn-flare/review.md)
- Integrated verification: [conductor/archive/20261205-stoke-and-dawn-flare/verification/integrated.md](conductor/archive/20261205-stoke-and-dawn-flare/verification/integrated.md)

Source: `docs/playtest` findings plus GDD §6.3 (the stoke channel and the flare charge). Roadmap RM-11.

## What happened

| Phase | Goal | Result | Checkpoint |
| --- | --- | --- | --- |
| 1 — Tuning and Wire Protocol v6 | `STOKE` content, tags 25/26, `flareCharge` in the snapshot | verified | `080f77c` |
| 2 — Server Authority | One shared charge, ordered refusals, dawn settlement and payout | verified | `73e9888` |
| 3 — Client Channel and Presentation | Pure channel module, `E` priority under revive, gauge, prompt, arc, burst | verified | `88183f1` |
| 4 — Container E2E, Docs, and Performance | Two-client flare proof, README/GDD, frame rate | verified | `eea797c`, `5a91c39` |
| R1 — Review Fixes | One channel per fire, tick-owned clock, silent late stop, allocation-free arc | verified | `4eb084f` |
| R2 — Review Fixes (Round 2) | Pre-tick receipt sentinel and backfill, spec constant, evidence truth | verified | `ec86a6f` |

The work found five defects that the original plan could not have predicted, each fixed with its own task:

1. **The payout was pity-gated.** `awardKillEmbers` only returns drops when a pity threshold is crossed, so a full-charge flare usually healed nothing, contradicting FR-7 and AC-8. `endNight` now pays `STOKE.emberHealPerCleared` per in-tier clear, clamped to the fire's maximum, reports only the heal it actually applied, and still advances pity without paying its drops twice.
2. **Two stokers filled the gauge twice as fast.** The channel was per player while the gauge was shared. The fire now owns one channel and each grant is `ceiling(elapsed) − already granted`.
3. **The clock was read inside the sim.** `Date.now()` in `world.ts` broke the style guide's replay rule. The tick loop now stamps `world.wallClockMs` and a source scan keeps `Date.now(` out of `server/src/sim/`.
4. **A stoke started before the room's first tick bought the whole flare.** With the tick-owned clock, a room created between ticks sat at `0`; a receipt of `0` read as 1970 and saturated the ceiling. A `0` sentinel now means "no clock yet", and the first tick backfills the receipt so a starved hold keeps wall-clock protection.
5. **The idle prompt needed the key it was prompting for.** The start gate required `held`, so "Hold E to stoke the fire" could never appear. Availability and intent are now separate predicates.

## Requirements

**Functional**

- [x] FR-1 Hold `E` within 40 px of the fire, 100 charge per 3,000 ms, no fire or dash while channelling
- [x] FR-2 Release, damage, range, down, dawn and fire death stop the channel; earned charge stays
- [x] FR-3 One shared charge per fire, persisted across nights, spent once
- [x] FR-4 Revive outranks stoke on `E`
- [x] FR-5 Charge is in the snapshot for every client
- [x] FR-6 Tiered clearance: <34 trash, 34–66 + Shade/Cinder, ≥67 + Brute; leftovers leave either way
- [x] FR-7 One ember per in-tier clear, clamped, credited to the last stoker
- [x] FR-8 `flareFired` reports charge, tier, cleared and the applied heal
- [x] FR-9 Legible with art on and off, and under reduced motion
- [x] FR-10 Protocol v6; a v5 client is rejected at join
- [x] FR-11 Dev `charge <0-100>` plus `flareCharge`/`stoking` in the debug state
- [x] FR-12 Aim, fire, reload, movement, dash, contact damage and existing tuning unchanged
- [ ] FR-9 / FR-12 fully: the burst, `?art=off` and reduced-motion paths are unit-level; AC-12's literal "no content file modified" cannot hold for a track that adds `STOKE` (recorded as accepted partials in `review.md`)

**Non-functional**

- [x] NFR-1 No frame-rate regression — 238.1 median single client (1 %-low 224.7, up from 217.4 at base); 120.5 with four 360 px clients; arc built once, redrawn on whole-percent change
- [x] NFR-2 The client cannot gain charge it did not earn — ceiling, proximity, out-of-range settle and the pre-tick receipt are all bounded server-side
- [x] NFR-3 Graphics/CSS only, no new assets
- [x] NFR-4 The charge is spent exactly once; the flare is drained once
- [x] NFR-5 Coverage gate — 95.54 % lines

## Verification

| Layer | Command | Result |
| --- | --- | --- |
| Static + unit + build | `bun run verify` | pass — 155 files typechecked, oxlint clean, 177 formatted, 69 files / **1,007 tests**, both builds |
| Integration | `bun run test:integration` | pass — 13 files / **106 tests** |
| Coverage | `bun run test:coverage` | pass — lines 95.54 %, statements 95.63 %, branches 90.64 % |
| Container E2E | `bun run test:e2e:smoke` | pass — **11 of 11** on `emberfall:test` `sha256:942941b3` (`art 2`, `dev-console 1`, `restart 3`, `revive 2`, `smoke 1`, `stoke 2`) |
| Smoke | `bun run smoke` | pass — `/health` 200 |
| NFR-1 | headed rAF probe | 238.1 median / 224.7 1 %-low single; 120.5 with four clients — parity with base |

The container suite runs one browser per spec file: churning a dozen WebGL contexts through a single browser hangs a renderer on an integrated GPU, which showed up as frozen snapshots rather than as a test failure.

## Media

![The flare gauge at full charge](https://github.com/user-attachments/assets/f031202b-de6c-42d0-b10e-974ea8b1a279)

`FLARE 100%` while a channel is open.

![The dawn flare toast](https://github.com/user-attachments/assets/c2c621a8-cb43-48a3-978b-e7bf27c64a45)

`DAWN FLARE: CLEARED 8 — FIRE +40.` — eight leftovers burned, forty HP returned.

![The dawn after the flare](https://github.com/user-attachments/assets/a32b000e-6e0f-4ed5-8189-ffc9ec177284)

The dawn card opens over the fire; the flare banner is the top-centre toast.

## Review

| Round | Verdict | Findings | Outcome |
| --- | --- | --- | --- |
| 1 | BLOCK | 2 High, 3 Medium, 3 Low | Phase R1 |
| 2 | BLOCK | 1 High (introduced by R1), 3 Low | Phase R2 |
| 3 | PASS WITH FINDINGS | 2 Low | F13 fixed, F12 accepted as debt |

Fourteen findings closed. The two that mattered were invisible from the outside: the shared gauge could be filled at double rate, and the clock fix I wrote to satisfy the style guide opened a one-tap window for the whole flare. Both have red-before/green-after evidence in `review.md`.

Accepted debt: **F12** — the shared-channel allowance is `ceiling − granted`, so a partner's short tap during another player's hold can take the dawn payout credit. The room total cannot exceed 100 per 3,000 ms and an honest client reports its own gauge (0 at a fresh tap), so this is attribution only. Reopen if per-player attribution becomes a product rule.

## Deviations and risks

- The 8 px server range tolerance is a latency allowance, not a second reach rule: the client gates at 40 px and the server accepts to 48, both bounds tested.
- The E2E harness now needs one browser process per spec file. It is slower on a fast machine and reliable on a slow one; the alternative was intermittent false failures.
- `tests/integration/revive.test.ts` keeps its pre-existing `hp 50 vs 100` ordering flake (a `TestClient.waitFor` ordering artifact, untouched here).
- The flare burst is drawn behind the dawn card, which opens on the same tick. The banner carries the outcome, so the information is never lost, but the visual is mostly hidden. Worth reconsidering with the dawn-card work.

## Follow-ups

- RM-3 (bosses, audio, juice) now unblocks.
- Roadmap: consider stacking the flare burst above the dawn card, and revisit F12 if attribution ever matters to the player.
- Session 2's playtest feedback (RM-12/RM-13) is already merged and should be re-checked in the next family session, alongside the first look at stoke.

## Rollback

Revert the merge commit. Protocol returns to v5 and old clients reconnect; the `STOKE` content section becomes unused and the snapshot loses one byte. No player data, no migration.
