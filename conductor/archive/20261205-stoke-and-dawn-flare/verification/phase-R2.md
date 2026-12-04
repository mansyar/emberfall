# Phase R2 verification - Review Fixes (Round 2)

Base `e200b08`; runtime commit `ec86a6f` on `feat/20261205-stoke-and-dawn-flare`.

## F9 (High) - a stoke opened before the first tick bought the whole gauge

**Wrong:** round 1 replaced the per-session `Date.now()` receipt with
`world.wallClockMs`, which only `stepWorld` assigns. A room is created inside the
join handler, between ticks, so `wallClockMs` is 0 until the room's first tick.
A client that joined, reported state and sent `stoke start` in that window stored
`stokeChannelReceiptMs = 0`, and `creditStoke` then computed
`wallClockMs - 0` from an epoch clock: the ceiling saturated to 100 and one stop
claimed the full allowance. That defeats NFR-2's "a client cannot gain charge it
did not earn" and the FR-3/AC-4 rate cap, and every new room has the window.

**Changed:** a receipt of 0 now means "no clock yet" and is stored as `null`, so
`creditStoke` falls back to the sim term. `stepWorld` backfills
`stokeChannelReceiptMs` on the first tick after a channel opened without one, so
a hold that starts pre-tick keeps wall-clock protection for the rest of its
window. No other path changed.

**Proof:** `tests/unit/world.test.ts` "bills a stoke opened before the first tick
from the sim clock" - a fresh world (`wallClockMs === 0`), `startStoke`, one
`stepWorld(..., 1_700_000_000_000, 50)`, `simTimeMs = 1000`, then a 100-charge
stop must grant 33. Reverting only the sentinel line makes it fail with
`AssertionError: expected 100 to be 33`; with the fix it passes.

## F10 (Low) - the requirement named a different constant

**Changed:** FR-7 cites `STOKE.emberHealPerCleared` (and notes it equals
`EMBER.healPerEmber` at the shipped tuning), which is what `endNight` pays.
Retuning either constant can no longer make the spec silently false.

## F11 (Low) - the integrated evidence credited tests that do not exist

**Changed:** `verification/integrated.md` AC-4 now names the concurrency cases
(two stokers 50 at 1,500 ms, 99 at 2,999 ms, four cannot beat the ceiling) plus
the pre-tick case, and FR-12 says no existing `content/src` constant changed
rather than claiming the directory was untouched.

## F12 (Low) - attribution of a shared channel

**Decision:** accepted as documented debt, not fixed. The allowance is
`ceiling(channel) - stokeChannelGranted`, so a short second session can claim
charge the room has already earned and take `flareLastStokerId` with it. The
room total still cannot exceed 100 per 3,000 ms, so this is not a rate
violation; reaching a meaningful amount requires a modified client that reports
a charge it does not hold, and the honest client sends only its local gauge
(0 at a fresh tap). Recorded in `review.md` Debt with the reasoning and the
condition that would reopen it (per-player attribution becoming a product rule).

## Primary verification

| Check | Result |
| --- | --- |
| Tree | only `?? .conductor/` at each commit |
| Scope | `e200b08..ec86a6f` = 4 files, +31/-9 (`world.ts`, `world.test.ts`, `spec.md`, `integrated.md`) |
| `bun run verify` | exit 0 - 155 files typechecked, oxlint clean, 177 formatted, 69 files / **1,006 tests**, both builds |
| `bun run test:integration` | exit 0 - 13 files / **106 tests** |
| `bun run test:e2e:smoke` | exit 0 - **11 of 11** on `emberfall:test` `sha256:942941b3` (art 2, dev-console 1, restart 3, revive 2, smoke 1, stoke 2) |
| Red proof | sentinel reverted => `expected 100 to be 33`; restored => 1 passed |
| `Date.now(` under `server/src/sim/` | none (granted at the edge per F2); the source scan still passes |
