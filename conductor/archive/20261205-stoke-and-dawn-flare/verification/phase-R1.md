# Phase R1 verification — Review Fixes

Base `fc45872`; commits `679fd49`, `882c875`, `3e2986a`, `338480f` on
`feat/20261205-stoke-and-dawn-flare`.

## F1 — one channel per fire (High)

**Wrong:** each player stamped their own `stokeStartMs` and `creditStoke` granted
that session's ceiling into the single `world.flareCharge`. Two players holding
from the same moment filled the gauge in ~1.5 s; four did it in ~750 ms.

**Changed:** `WorldState` now owns `stokeChannelStartMs`,
`stokeChannelReceiptMs`, `stokeChannelGranted` and `wallClockMs`. `startStoke`
opens the channel once while still allowing every player to channel; billing
uses one shared ceiling minus what the channel has already granted, and closes
the channel when the last session settles. `endNight`, `startCombat`,
`jumpToNight`, `restartRun` and world creation reset the channel fields.

**Proof:** `tests/unit/world.test.ts` — two stokers at 1,500 ms grant 50 (not
100); at 2,999 ms grant 99; a fresh sequential channel grants the full rate
again; four stokers at 1,500 ms grant 50. These cases failed before the fix
(`expected 100 to be 50`, `expected 100 to be 99`, `expected 100 to be 50`)
and pass afterwards.

## F2 — the tick loop owns the clock (High)

**Wrong:** `startStoke` and `creditStoke` called `Date.now()` from simulation
code, breaking the fixed-step rule and allowing wall-clock drift to change the
billed charge.

**Changed:** both reads removed. `stepWorld(world, players, nowMs, dtMs)` stores
the supplied tick clock in `world.wallClockMs` before any early return; billing
takes `max(simElapsed, wallReceiptElapsed)` with both terms guarded at >= 0.
The server tick loop already passed `nowMs`, so no caller signature changed.
The unused `stokeStartedAtMs` player field was removed.

**Proof:** a source scan beside the `Math.random` scan in
`tests/unit/world.test.ts` asserts no file under `server/src/sim/` contains a
direct wall-clock read, with the fixed-step reason in the failure message; it
failed before the fix and passes after. Existing 3,000 ms -> 100 and
1,000 ms -> 33 fixtures remain unchanged and green (unit fixtures never step,
so the sim term wins).

## F3 — a settled session is not an error (Medium)

**Wrong:** when dawn, a down, fire death or a disconnect settled a session
first, the client's in-flight `stop` returned `not_stoking`, was mapped to
`invalid_message` and rendered a spurious error banner.

**Changed:** `handleStoke` now returns without a frame for a `stop` rejected as
`not_stoking`. Starts and every other rejection keep their current mapping.

**Proof:** `tests/integration/stoke.test.ts` — a late stop after `endNight`
settled a held session produces zero error frames, exactly one `flareFired`
and a final charge of 0; a duplicate stop with no intervening settle is still a
silent no-op with no second credit. Both tests failed before the server change
with `invalid_message` and pass afterwards.

## F4 — the channel allocates nothing per frame (Medium)

**Wrong:** `StokeArcVisual.setProgress` cleared and redrew the guide ring and
arc every frame for a merely eligible player; `Game.getStokeState` returned a
fresh object on each of its two per-frame calls.

**Changed:** the 40 px guide ring is drawn once in the constructor. The arc is
a separate Graphics object, redrawn only when the whole-percent value changes
or visibility flips. `Game` holds one `{ charge, charging }` object and mutates
it on read; both callers (`refreshStoke` in `main.ts` and the game frame loop)
read it synchronously and store nothing.

**Proof:** `tests/unit/client-ui-art.test.ts` constructs `StokeArcVisual` in
node (Pixi Graphics/Container construct headlessly) and asserts one guide draw,
no redraw for a sub-percent change, a redraw per whole-percent change and per
visibility flip. It failed before the change (`undefined` counters) and passes
afterwards.

## F6 — the written rule matches the enforced rule (Low)

**Wrong:** `STOKE.rangeTolerancePx = 8` widened the 40 px client gate to 48 px
but was undocumented and only the refusal past 48 px was tested.

**Changed:** kept the tolerance and added a §6.3 line recording it as a
latency allowance for late position reports.

**Proof:** `tests/unit/world.test.ts` now accepts a start at
`rangePx + 1` and refuses one at `rangePx + rangeTolerancePx + 1`.

## F8 — zero charge pays nothing, dawn still clears (Low)

**Wrong:** the zero-charge toast said "nothing to burn" while `endNight`
always emptied the field; GDD §6.3's zero row had the same contradiction.

**Changed:** toast is `Dawn flare: no charge — no embers earned.`; the GDD row
now reads "Pays nothing by tier; dawn still removes every leftover." (The spec
text is the primary's.)

**Proof:** `tests/unit/client-ui-art.test.ts` pins all three toast strings,
including the new zero-charge text; it failed before the change and passes
afterwards.

## Verification

- `bun run verify` — exit 0 on the final attempt. Typecheck 155 files, lint
  clean, format clean, 69 unit files / 1005 tests passed, client and server
  builds succeeded. An earlier attempt failed only on formatting of
  `world.ts`; `bun fmt` was applied and the command re-run green. A later
  attempt hit the pre-existing `revive.test.ts` `hp 50 vs 100` timing flake;
  the immediate re-run was green (counts above).
- `bun run test:integration` — exit 0 on the final attempt, 13 files /
  106 tests passed.

No Docker,
frame-rate measurement, E2E, `git push`, `conductor/**` edits outside this
file, or `content/src/**` edits were made.

## Primary verification

Independent re-check by the primary at `f3b224b` (phase base `fc45872`).

| Check | Result |
| --- | --- |
| Tree at review time | only `?? .conductor/` and this evidence file |
| Scope | `fc45872..f3b224b` = 11 files, +261/-65; two of them are mine (`plan.md`, `spec.md`), one is the F5 test rewrite (`f3b224b`) |
| `bun run verify` | exit 0 - 155 files typechecked, oxlint clean, 177 formatted, 69 files / **1,005 tests**, client and server builds |
| `bun run test:integration` | exit 0 - 13 files / **106 tests** |
| `bun run test:e2e:smoke` | exit 0 - **11 of 11** on `emberfall:test` `sha256:149132fb` (art 2, dev-console 1, restart 3, revive 2, smoke 1, stoke 2) |
| `Date.now(` under `server/src/sim/` | none; `tests/unit/world.test.ts` now scans for it beside the `Math.random` scan |
| NFR-1 (stoke arc allocation) | unchanged: 1 client / 40 enemies **238.1** median, 1%-low 224.7 and 226.8 (was 202.7); 4 clients with 360 px teammates **120.5** / 60.0 (was 120.5 / 59.8); 4 full 720p windows 79.4 - the compositing tier seen on every build |

### Diff review

- **F1** `creditStoke` reads `world.stokeChannelStartMs` / `stokeChannelReceiptMs`, bills `ceiling - stokeChannelGranted` clamped by the remaining gauge, accumulates into both, and closes the channel only when no session remains open. `startStoke` opens the channel once and keeps the idempotent early return. Reset points: `createWorld`, `startCombat`, `jumpToNight`, `restartRun`, `endNight`.
- **F2** `stepWorld` writes `world.wallClockMs = nowMs` before the ended/empty gates, so a paused room still advances the receipt clock; no simulation file reads `Date.now(`.
- **F3** `handleStoke` returns early when `message.phase === 'stop'` and the rejection is `'not_stoking'`; every other rejection keeps its mapping.
- **F4** `StokeArcVisual` draws the guide ring once in the constructor, redraws the arc only on a whole-percent change, and exposes draw counters; `Game.getStokeState` mutates one reused object.
- **F6** `docs/GDD.md` now states the latency allowance; unit tests cover `rangePx + 1` accepted and `rangePx + rangeTolerancePx + 1` refused.
- **F8** the zero-charge toast reads `Dawn flare: no charge - no embers earned.` (em dash in source) and the GDD zero row says dawn still removes every leftover.

### Corrections the primary made (F5, F7)

- `tests/integration/stoke.test.ts` derived `expectedCleared` from the reply's own tier, so it could never disagree with the code. `f3b224b` stages three Swarmlings - inside every tier - and asserts `cleared === 3` and `emberHeal === 3 * STOKE.emberHealPerCleared` against the field that was spawned. The dusk tier table stays covered by the unit suites and the container E2E.
- `spec.md` FR-6 now says leftovers are removed including at zero charge, FR-7 says exactly one `EMBER.healPerEmber` per in-tier clear for every kind, NFR-2 names the range allowance; plan `P3.T1.1` no longer references a `stokeTarget` that does not exist.

### Carried

- `tests/integration/revive.test.ts` `hp 50 vs 100` flake is pre-existing (documented in the session-2 track); it appeared once in the subagent's runs and the immediate re-run was green. Not a phase defect.
