# Stoke and the Dawn Flare — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Give the campfire its second verb. Today the fire is a health bar you walk into:
embers heal it on deposit, and at dawn `endNight` silently deletes every enemy
still standing. This track adds the hold-`E` stoke channel from GDD §6.3 — a
0–100 charge built over ~3 s, interrupted by damage, retained on the fire,
persistent across nights — and makes the dawn flare pay out by tier: a weak
flare clears only trash, a full one also clears the heavies, and every enemy the
flare reaches converts into fire HP plus pity progress. Home defence becomes a
job, and the night's leftovers stop disappearing for free.

## Problem / Motivation

The product summary promises "spend embers to stoke the fire and build a dawn
flare", and GDD D08 makes stoking a locked decision, but no stoke or flare code
exists (`rg -i "stoke|flare"` over the source returns only the README limits
line). The consequences:

- The fire has no interaction beyond walking within 40 px, so "hold the fire"
  is only ever shooting away from it.
- `endNight` (`server/src/sim/world.ts:1626`) deletes every enemy regardless of
  what the players did, so the last seconds of a night have no consequence and
  leftover heavies cost nothing.
- Embers are capped at 3 and only ever heal, so the fire economy has one lever.
- The 10-night loop has no role divergence: everybody does the same thing.

## Goals & Success Metrics

- **Goal:** a player can hold `E` at the fire, watch a charge build, and see a
  visible, mechanically different dawn flare as a result.
- **Metric:** charge reaches 100 in 3.0 s on a clean channel; a sub-34 charge and
  a full charge produce measurably different fire HP and pity after the same
  night; no aim, fire-rate, reload, movement, or dash value changes.

## Scope

### In Scope

- Server-owned flare charge, stoke validation, interruption settlement, and dawn
  tier resolution with ember payout and pity progress.
- Protocol v6: a `stoke` client message, a `flareFired` server event, and a
  `flareCharge` field on the snapshot. A v5 client is rejected at join.
- Client channel: hold `E` near the fire, revive priority, local progress arc at
  the fire, HUD prompt and gauge, dawn burst and toast, `?art=off` shapes, and
  reduced-motion handling.
- Dev verbs to set charge and to observe it; README and GDD reconciliation.
- Unit, integration, and container E2E coverage, including a two-client
  stoke→dawn run.

### Out of Scope

- Boss chipping by the flare (no bosses exist; RM-3 owns it).
- Audio for the channel or the flare.
- Enemies surviving into the next night.
- Spending embers to stoke; ember deposit keeps its current +5 HP behaviour.
- Difficulty presets, new arenas, weapons, or cards.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Holding `E` within 40 px of a live fire channels flare charge at 100 per 3,000 ms; the stoker cannot fire or dash while channeling. | must |
| FR-2 | Releasing `E`, taking any damage, leaving the fire radius, being downed, or the fire dying stops the channel; charge already earned stays on the fire. | must |
| FR-3 | The fire holds one shared charge: it persists across nights, no two stokers stack the rate, and it resets to 0 only when a dawn flare spends it or the run restarts. | must |
| FR-4 | If a downed ally is in range, `E` revives; the fire is stoked only when no downed ally is in reach. | must |
| FR-5 | Every snapshot carries `flareCharge` (integer 0–100) so both clients show the same value. | must |
| FR-6 | At dawn the flare clears by tier: below 34 clears Swarmling and Spitter only; 34-66 also clears Shade and Cinder; 67 and above also clears Brute. Every leftover enemy is removed either way, including at zero charge — the tier only decides what pays. | must |
| FR-7 | Each enemy the flare clears inside the tier pays exactly one ember — `STOKE.emberHealPerCleared`, the same for every kind and equal to `EMBER.healPerEmber` at the shipped tuning — into fire HP, clamped to the maximum, and advances the ember pity counter without also paying the pity drop. Leftovers above the tier are removed with no payout. | must |
| FR-8 | A `flareFired` event carrying the tier and cleared count reaches every client and drives the burst and toast. | must |
| FR-9 | Charge is legible: an arc at the fire while channeling, a HUD percentage and prompt when in range, and identical clarity with `?art=off` and reduced motion. | must |
| FR-10 | Protocol v6 with a `stoke` message and a `flareFired` event; a v5 frame is rejected at join with `version_mismatch`. | must |
| FR-11 | Dev verbs expose the feature: `charge <0-100>` sets the fire's charge, and the debug state reports it. | should |
| FR-12 | Aim, fire rate, reload, movement speed, dash, contact damage, ember pickup, deposit heal, and all `content` tuning values are unchanged. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | No frame-rate regression: the 240 fps single-client baseline and the existing 120/80 vsync tiers stay as measured, and the channel adds no per-frame allocation. |
| NFR-2 | A client cannot gain charge it did not earn: the server bounds each grant by elapsed channel time and by fire proximity (the start gate is `STOKE.rangePx` plus one stated latency allowance), and refuses stoke from downed, dead, or out-of-range players. |
| NFR-3 | No new art assets; the arc, gauge, and burst are Graphics/CSS only. |
| NFR-4 | Dawn resolution is atomic: a charge is spent exactly once, and a reconnect or duplicate message cannot double-pay embers. |
| NFR-5 | Coverage stays at or above the configured gate (80% on new `shared/` and `server/` code, `client/` excluded). |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | A clean 3,000 ms channel takes the fire from 0 to 100. | FR-1 |
| AC-2 | Releasing at 1,000 ms leaves about 33 charge; taking damage at the same point leaves the same value. | FR-2 |
| AC-3 | Charge survives a night boundary and is spent at the next dawn. | FR-3 |
| AC-4 | Two players channeling together do not exceed 100 or reach it in under 3,000 ms. | FR-3 |
| AC-5 | With a downed ally and the fire both in range, `E` revives and leaves the charge untouched. | FR-4 |
| AC-6 | Both clients read the same `flareCharge` from consecutive snapshots. | FR-5 |
| AC-7 | With identical leftovers, charge 20 clears only trash, 50 also clears Shade/Cinder, and 80 also clears Brute; all leftovers are removed in every case. | FR-6 |
| AC-8 | A flare that clears three Shade-class enemies adds three embers of fire HP (clamped) and advances pity three times; leftovers above the tier add nothing. | FR-7 |
| AC-9 | Both clients see the dawn burst and a toast naming the cleared count; the same holds with `?art=off` and with reduced motion. | FR-8 |
| AC-10 | A v5 client is rejected at join; the v6 client joins and exchanges a `stoke` message and a `flareFired` event. | FR-10 |
| AC-11 | `dev('charge 80')` sets the snapshot value, and the debug state reports it. | FR-11 |
| AC-12 | The aim, fire-rate, reload, movement, dash, and contact suites pass unchanged, and no `content` tuning file is modified. | FR-12 |
| AC-13 | In the container E2E, two clients take the fire to full charge, a night with leftover heavies ends, the fire heals by the tier payout, and the charge reads 0 afterwards. | FR-6, FR-7 |

## Edge Cases

- Charge at 100: further channel time is a no-op and the snapshot stays 100.
- Stoking at full fire HP: still allowed; ember payout is clamped and pity still advances.
- Downed or disconnected mid-channel: the earned portion is settled at the moment
  eligibility ends, never past the elapsed-time ceiling.
- Zero charge at dawn: the flare sputters, clears nothing by tier, and pays nothing.
- Dawn, defeat, pause, or an unstarted run: stoking is refused, and the existing
  phase gates stay authoritative.
- Restart in place: charge returns to 0 with the rest of `restartRun`.
- Fire destroyed during a channel: the channel stops and the charge is frozen.
- Solo: the rate is unchanged, so one player reaches the top tier in 3.0 s.
- Duplicate or replayed `stoke` stop messages: the server credits at most the
  elapsed-time ceiling for that session.

## Dependencies

- **Tracks:** none (RM-11 has no dependencies; `20261203-down-revive` and
  `20261204-session-2-readiness` are merged and supply the channel precedent).
- **External:** none.

## Open Questions & Assumptions

- **Assumption:** the stoke range is 40 px, matching `EMBER.depositRadiusPx`.
- **Assumption:** the charge is displayed as an integer percentage.
- **Assumption:** boss chipping stays deferred to RM-3; the tier table has no
  boss branch in this track.
- **Assumption:** the existing dawn toast/duration is reused for the flare event
  rather than introducing a new overlay.
- **Question (deferred):** whether the flare should also refund fire HP per
  cleared Swarmling, which would double the trash payout; not in this track.

## References

- `docs/GDD.md` §6 (fire table), §6.2 (embers and pity), §6.3 (stoking and the
  dawn flare), D08, D40.
- `conductor/product.md` — summary and core flow 2.
- `conductor/roadmap.md` — RM-11.
- `server/src/sim/world.ts` — `endNight`, `applyReport`, ember deposit.
- `shared/src/protocol.ts` — v5, tags 22–24, `SnapshotMessage.fireHp`.
