# Phase 3 Verification — Controlled-Time Lifetime Specs

- Track: 20261211-e2e-probe-clock-control — E2E probe clock control: deterministic sim time for probes
- Phase: 3 — Controlled-Time Lifetime Specs
- Date: 2026-12-11
- Branch: t3/e0a65f04
- Base: 77018e1 (Phase 2 checkpoint c4c634c)
- Head: 09c23e2 (code) + this evidence commit
- Result: verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| typecheck | `bun run check` | 0 | No type errors in 286 files (run before and after the diagnosed fix) |
| format | `bun fmt --check tests/e2e/dev-fixtures.ts tests/e2e/revive.spec.ts tests/e2e/restart.spec.ts tests/e2e/arenas.spec.ts` | 0 | All 4 files formatted |
| lint | `bun run lint` | 0 | oxlint clean |
| e2e (pre-fix run 1) | `bun run test:e2e -- tests/e2e/revive.spec.ts tests/e2e/restart.spec.ts tests/e2e/arenas.spec.ts` | 0 | 8 passed (7.7m) |
| e2e (pre-fix run 2) | same | 1 | 7 passed, 1 failed (10.3m); see Targeted-Rerun disclosure |
| e2e (post-fix A) | same | 0 | 8 passed (8.2m); also the targeted rerun of the affected specs |
| e2e (post-fix B) | same | 0 | 8 passed (8.3m) |
| e2e (post-fix C) | same | 0 | 8 passed (9.4m) |
| container | `bun run smoke:container` | 0 | `container-smoke: ok — /health 200 and the client served on host port 32770` |
| verify | `bun run verify` | 0 | typecheck clean; lint clean; fmt clean (313 files); unit 1611 passed (104 files); client+server build ok |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-3 / AC-3 | Fire fuel, night progression, and run-ended assertions run under stepped deterministic clocks with reproducible budgets derived from sim math | Conversion table below; stepped helper budgets in `tests/e2e/dev-fixtures.ts`; 3 consecutive post-fix green runs of the affected spec files | Met (with the one documented non-conversion in §4) |
| FR-6 (via P3.T2) | Local determinism of controlled-time specs proven by repeated runs | §2 repeated-run record (3 consecutive 8/8 post-fix) | Met |

## 1. Lifetime conversion table

New harness-only composition in `tests/e2e/dev-fixtures.ts` (no server change):
`runSteppedBurst(page, fn, { simMs, timeScale, ... })` validates an explicit sim
budget plus a timescale in [0.25, 4] and delegates to the Phase 2 `runLiveBurst`
(confirmed-paused pins, timescale set while paused, confirmed unpause/re-pause).
`steppedTimeoutMs(simMs, timeScale) = ceil(simMs / timeScale) +
3 × STEPPED_TRANSITION_ALLOWANCE_MS (5,000) + STEPPED_DELIVERY_ALLOWANCE_MS (5,000)`
— i.e. wall time for the sim budget at the burst timescale, plus three
confirmed-transition round-trips (pause confirm, timescale set, unpause confirm)
and one snapshot-delivery allowance. No flat wall-clock rung is used for a
lifetime poll. `remainingMs`/`bleedoutMs` are never forced with the `clock` dev
verb in these conversions; they fall only via ordinary sim ticks at the burst
timescale, so the drained quantity remains a genuine clock proof.

| Spec / test | Assertion (unchanged meaning) | Before: live-wait shape | After: stepped-clock shape | Sim-math budget derivation |
| --- | --- | --- | --- | --- |
| `revive.spec.ts` — "a downed player is revived by an ally…" bleedout segment | Downed overlay visible; `bleedoutMs` drains | `runLiveBurst` at timescale 1; `expect.poll` any drop (`< before`), 10,000 ms wall | `runSteppedBurst` timescale 4, 3,600 s clock + fire-100 pins held while paused; poll `<= before − 1,000` at `steppedTimeoutMs(4,000, 4)` (strengthened: a ≥1,000 ms drop, not any drop) | Inside fire light `bleedoutMs` drains at `revive.lightDrainFactor` 0.5, so a 1,000 ms drop needs ≥2,000 ms sim (1,000 ms at full-speed drain outside the light); budget 4,000 ms sim = 2× the inside-light minimum, covering tick rounding |
| `revive.spec.ts` — V-7 stale-report grace | ≥1,200 ms of server `remainingMs` passes since the accepted revive (past the 1,000 ms grace), or the phase exits | `runLiveBurst` timescale 1; 15,000 ms wall poll, baseline read paused before the burst | `runSteppedBurst` `{simMs: 2,400, timeScale: 4}`; poll at `steppedTimeoutMs(2,400, 4)`; ≥1,200 ms drop threshold and phase-exit pass unchanged | Grace is `REVIVE_STALE_REPORT_GRACE_MS` = 1,000 ms sim; proving ≥1,200 ms needs ≥1,200 ms sim at any timescale; budget 2,400 ms sim = 2× the required drop |
| `revive.spec.ts` — summary wipe → `#ended` | Both clients show `#ended`; reviver summary `Revives 1`, downed summary `Revives 0` | `runLiveBurst` timescale 1, `leaveRunning`; 15,000 ms wall waits on both pages | `runSteppedBurst` `{simMs: 1,000, timeScale: 4, clockSeconds: 3600, fireHp: 100, leaveRunning: true}`; if the run already ended unattended, the same surfaces/assertions are read directly instead of re-wiping (see §2 diagnosis) | Defeat is evaluated per sim tick (`evaluateEnd`/`checkDefeat`); 1,000 ms sim = 20 ticks, 250 ms wall at timescale 4, covers down reports + ended snapshot delivery |
| `restart.spec.ts` — `wipe()` → `#ended` | After both players are downed (client report + server dev verb), both clients show `#ended` | `runLiveBurst` timescale 1, `leaveRunning`; re-down loop deadline `Date.now() + 60,000`; flat 60,000 ms `#ended` waits | `runSteppedBurst` `{simMs: 1,000, timeScale: 4, clockSeconds: 3600, fireHp: 100, leaveRunning: true}`; re-down loop deadline and `#ended` waits at `steppedTimeoutMs(1,000, 4)` | Same per-tick defeat derivation: 1,000 ms sim = 20 ticks; the re-down loop only has to land one report round-trip inside that stepped window |
| `restart.spec.ts` — R-6 fresh-run grace | ≥1,000 ms of server `remainingMs` passes since restart (past the stale-report grace), or the phase exits | `runLiveBurst` timescale 1; flat 60,000 ms wall poll | `runSteppedBurst` `{simMs: 2,000, timeScale: 4}`; poll at `steppedTimeoutMs(2,000, 4)`; ≥1,000 ms threshold unchanged | Required proof is ≥1,000 ms sim (the grace); budget 2,000 ms sim = 2× the required drop |
| `arenas.spec.ts` — chapel wipe → `#ended` | Both clients show `#ended` after the scripted wipe | `runLiveBurst` timescale 1, `leaveRunning`; flat 60,000 ms waits on both clients | `runSteppedBurst` `{simMs: 1,000, timeScale: 4, clockSeconds: 3600, fireHp: 100, leaveRunning: true}`; both `#ended` waits at `steppedTimeoutMs(1,000, 4)` | Same per-tick defeat derivation: 1,000 ms sim = 20 ticks |

Already-stepped rows (documented, deliberately unchanged — converting them
would weaken or break the proof, and they contain no live-wait lifetime poll):

| Spec / test | Assertion | Why already stepped |
| --- | --- | --- |
| `boss.spec.ts` — Warden entry / Gaunt night 7 | Boss becomes active; night progression reads | Paused dev verbs (`boss warden`, `night 7`, `clock 600`) jump the phase deterministically, then timescale-set bursts (0.5 / 0.25) run the observation windows. Raising the timescale to 4 would skip the warning/wind-up windows the assertions observe (B-6 sim poll `simTimeMs − attackStartedAtMs ≥ 300` at 0.25) |
| `stoke.spec.ts` — dawn flare | Fire 40 → +10 at dawn | Paused dev verbs (`clear`, `fire`, `spawn`) followed by the `skip` verb, an instant stepped phase advance; no wall-clock waiting |
| `smoke.spec.ts` — fire HP parity | Fire HP reads 100 pinned while paused | Paused-pin readback (Phase 2 pin); asserts no drain. See §4 for the fire-out gap |

The designated LIVE probes (smoke Esc freeze #8, boss 20 Hz throughput #17,
reconnect away window #21) were not touched.

## 2. Repeated-run determinism record

Affected spec files: `tests/e2e/revive.spec.ts`, `tests/e2e/restart.spec.ts`,
`tests/e2e/arenas.spec.ts` (8 tests). Command for every run:
`bun run test:e2e -- tests/e2e/revive.spec.ts tests/e2e/restart.spec.ts tests/e2e/arenas.spec.ts`.

| Run | When | Result | Timing |
| --- | --- | --- | --- |
| Pre-fix run 1 | before any fix | 8 passed | 7.7m |
| Pre-fix run 2 | before any fix | 7 passed, 1 failed, exit 1 | 10.3m |
| Post-fix A | after diagnosed fix | 8 passed | 8.2m |
| Post-fix B | consecutive | 8 passed | 8.3m |
| Post-fix C | consecutive | 8 passed | 9.4m |

Three consecutive post-fix green runs (A, B, C) satisfy P3.T2.1.

### Targeted-Rerun Protocol disclosure

Pre-fix run 2 failed in
`revive.spec.ts` › "a downed player is revived by an ally and the summary
counts the revive":

- Locator: `locator('#ended-summary')`; expected substring `"Revives 1"`.
- Received string (static across all 38 polls):
  `"Nights 1 · Kills 0 · Revives 0 · Blaze · The Campsite · Embers 0"`.
- Timeout: `20250ms` (= `steppedTimeoutMs(1_000, 4)`), at
  `expect(bram.locator('#ended-summary')).toContainText('Revives 1', …)`.

Diagnosis (server/client reads, no code change yet): the server credits the
revive at grant time (`revivePlayer` increments the reviver's `revives` in the
same call, `server/src/sim/revive.ts`), and `endNight` does not reset
`revives`. The only harness path that resets the credit is a room restart:
`pinClockWhilePaused` calls `setLongClock`, which restarts an ended run
internally to pin a fresh night. So in run 2 the run had already ended
unattended during the revive proof (fire died under load — the V-7 block's
pre-existing comment anticipates exactly this), and the wipe burst's pin
restarted the room before the scripted wipe, resetting Bram's credit to 0.

Diagnosed fix (harness only, `revive.spec.ts` summary segment): read the
server clock before the wipe; if the run is already ended
(`Number.isFinite(phase) && phase !== 0`), assert the same `#ended` /
`#ended-summary` surfaces and values directly instead of entering the pinning
burst that would restart the room. Otherwise the converted stepped wipe runs
unchanged. No assertion was weakened: the same expected strings on the same
locators with the same budgets.

Targeted rerun: post-fix run A above ran the affected spec files once after
the fix (8 passed, 8.2m), recorded here as the targeted rerun under the
protocol; runs B and C are the additional consecutive determinism runs.
First-run vs rerun outcomes are recorded honestly: pre-fix run 2 failed with
the diagnostic string preserved above; all post-fix runs passed.

## 3. Container smoke

`bun run smoke:container` exited 0:
`container-smoke: ok — /health 200 and the client served on host port 32770`.

## 4. Non-converted lifetime assertion

**Fire-out → run-ended has no existing E2E assertion to convert.** In
`smoke.spec.ts` the fire assertions are paused-pin reads only (clock/fire
pinned at 3,600 s / 100 while confirmed paused, fire HP parity read back);
no spec sets fire HP low and waits for gnaw drain to 0 → `#ended`. Driving
that proof would need an enemy positioned at the fire: `gnawFire`
(`server/src/sim/enemies.ts`) drains fire only for non-charger enemies with
`fireDamage > 0` inside `FIRE_DAMAGE_RANGE_PX`, and the server dev surface has
no teleport-enemy-to-fire primitive (player teleport only). Creating such a
probe is new coverage, which the brief scopes out ("no new coverage beyond
restructuring"), and inventing one risks a flaky probe. Per the guardrail
("if a lifetime assertion cannot be driven deterministically … keep the probe
as-is and report it explicitly"), the fire-out path is recorded here as a gap
rather than converted or invented. The server-side fire-out end is covered by
the unit/integration suite (`fireHp <= 0 → endRun` in `world.ts`); the E2E
run-ended surface is proven by the wipe conversions above.

## Deviations

- `tests/e2e/revive.spec.ts` summary segment: added the already-ended branch
  described in §2. This is a harness robustness fix inside `Touches`
  (`tests/e2e/**`), required by the diagnosed run-2 failure; the assertions
  are identical in the branch.

## Notes

- No server, shared, content, or product code was touched; the dev surface is
  unchanged. The only new harness surface is the `runSteppedBurst` /
  `steppedTimeoutMs` composition over the existing `runLiveBurst`.
- Phase 2 invariants preserved: pins are set while server-confirmed paused,
  timescale is set while paused before unpause, invulnerability re-arm after
  restart is unchanged, and lifetime segments that end the run use
  `leaveRunning` so the ended state is left running for the surface reads.
- Post-restart delivery waits that are not sim-lifetime budgets (fresh-run
  surface rungs in `restart.spec.ts`, `#ended`-hidden handshake in
  `rearmAfterRestartWhilePaused`) were left as-is.

## Primary verification

- Commands run by primary on HEAD `b7ecadb` (pre-squash): `bun run smoke:container` → exit 0
  (`container-smoke: ok — /health 200 and the client served on host port 32771`);
  `bun run test:e2e -- tests/e2e/revive.spec.ts tests/e2e/restart.spec.ts tests/e2e/arenas.spec.ts`
  → exit 0, **8 passed (9.3m)**, 1 worker.
- Deterministic guard: `phase_guard.py --phase 3` → `ok: true`, clean tree, no state/secret
  violations, changed files = `tests/e2e/**` (4 files) + this evidence only, `can_squash: true`.
- Deviation (§2 already-ended branch) reviewed by primary: identical `#ended`/`#ended-summary`
  assertions and budgets; harness-only; no server-surface change. §4 fire-out non-conversion
  accepted as documented gap (no existing E2E assertion to convert; unit coverage cited).
