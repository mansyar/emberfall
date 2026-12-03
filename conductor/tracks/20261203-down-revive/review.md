# Review: Down, Bleedout, and Revive

- **Track:** `20261203-down-revive`
- **Type:** `feature`
- **Branch:** `feat/20261203-down-revive`
- **Range:** `cc3dd146468e498f35003e460b535ab52e56cfff..dea383e`
- **Date:** `2026-12-03`
- **Verdict:** `BLOCK`

## Summary

The track is coherent, well-tested at the unit and container layers, and its
checks are green. One High correctness defect blocks it: Last Ember's +25% shot
damage exceeds the server's damage ceiling, so every boosted shot is rejected and
the last survivor cannot damage enemies while two or more are down. Two Medium
gaps follow: the revive bar decays at 50%/s instead of the specified 75%/s, and
the Help marker's 3 s expiry has no test despite the evidence claiming one. Four
Low findings cover the duplicate revive toast, a one-frame fire leak on the
E-press frame, dev downs not clearing the revive grace, and a contact-down that
does not arm the optimistic bleedout timer. All seven are fixable in Phase R1.

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | pass (146 files, 168 formatted) | `verification/integrated.md` |
| unit | `bun run test` | pass (65 files / 857 tests) | `verification/integrated.md` |
| integration | `bun run test:integration` | pass (11 files / 93 tests) | `verification/integrated.md` |
| e2e | `bun run test:e2e:smoke` | pass (6/6, 1.8 m) | `verification/integrated.md` |
| smoke | `bun run smoke` | pass (`/health` 200) | `verification/integrated.md` |
| coverage | `bun run test:coverage` | pass (95.27% lines; 80% gate) | `verification/integrated.md` |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P3.T1, P3.T2 | `client-control`, `client-health`, `client-movement`, `world` | covered (contact-down timer gap: F7) |
| FR-2 | P1.T1, P2.T1, P3.T2 | `world` bleedout, `protocol`, `client-health` | covered |
| FR-3 | P1.T1, P3.T3 | `client-revive` durations/interrupt/intent | partial (decay rate: F2) |
| FR-4 | P2.T2 | `world` matrix, `integration/revive` | covered |
| FR-5 | P1.T1, P3.T4 | `client-revive` 1.5× speed only | broken end-to-end (F1) |
| FR-6 | P3.T2 | `client-health`, `client-revive`, `world` dawn | covered |
| FR-7 | P2.T1 | `world` wipe, E2E both-down | covered |
| FR-8 | P1.T2, P2.T3, P4.T2 | `integration/revive` reach/cooldown; E2E toast | partial (3 s TTL: F3) |
| FR-9 | P2.T2, P4.T2 | `client-revive-ui`, E2E summary | covered (toast ordering: F4) |
| FR-10 | P1.T2, P1.T3 | `protocol`, `snapshot-budget` | covered |
| FR-11 | P4.T3, P4.T4 | `client-ui-art`, `client-revive-ui`, `art.spec` | covered |
| FR-12 | P2.T4 | `dev-edits` | covered (grace interaction: F6) |
| NFR-1 | P1.T3 | `snapshot-budget` (1,176 B) | covered |
| NFR-2 | P2 | `world`, `integration/revive` | covered |
| NFR-3 | all | diff inspection | covered |
| NFR-4 | tests | fake timers, explicit dt | covered (E2E waits are inherent) |
| NFR-5 | P4 | `client-ui-art` | covered |
| AC-1 | P3 | `client-control`, `client-health`, `client-movement` | covered |
| AC-2 | P2 | `world`, `protocol`, `client-health` | covered |
| AC-3 | P3 | `client-revive` | partial (F2) |
| AC-4 | P2 | `integration/revive` | covered |
| AC-5 | P3 | `client-revive` | partial (F1) |
| AC-6 | P3 | `client-health`, `client-revive` | covered |
| AC-7 | P2 | `world`, E2E | covered |
| AC-8 | P2, P4 | `integration/revive`, E2E toast | partial (F3) |
| AC-9 | P4 | `client-revive-ui`, E2E | covered |
| AC-10 | P1 | `protocol`, `snapshot-budget` | covered |
| AC-11 | P4 | `client-ui-art`, `client-revive-ui` | covered |
| AC-12 | P2 | `dev-edits` | covered |
| AC-13 | P5 | all layers green | covered |

## Findings

### Critical

- none

### High

- **F1 — Last Ember damage is rejected by the server ceiling**
  - **File:** `client/src/game/game.ts:1052,1085`; `server/src/sim/world.ts:833,857`
  - **What:** `tryFire` stores `conditions.damage * damageMultiplier` and the
    projectile sends it as `HitMessage.damage`. `acceptHit` caps damage at
    `stats.damage * stats.outsideLightDamageMultiplier` and rejects anything
    above. With the same loadout, `1.25 × stats.damage` (inside) and
    `1.25 × stats.damage × outsideMultiplier` (outside) are both above the cap,
    so every Last Ember shot is rejected. `handleHitResult` returns early, so the
    enemy takes no damage and no hit feedback appears.
  - **Why:** FR-5's +25% damage is not merely inert; in a 3+ player run the last
    survivor cannot damage enemies precisely when Last Ember should help. This
    can soft-lock the run.
  - **Fix:** In `acceptHit`, count downed roster players and allow
    `stats.damage * stats.outsideLightDamageMultiplier * (1 + REVIVE.lastEmberDamagePct)`
    only when at least two are down; keep the current cap otherwise.
  - **Requirement:** FR-5, AC-5
  - **Test gap:** Add a server test: 1.25× damage accepted with two down,
    rejected with one down.

### Medium

- **F2 — Revive progress decays at 50%/s, not 75%/s**
  - **File:** `client/src/game/revive.ts:120`
  - **What:** `progressMs - dt * REVIVE.releaseDecayPerSecond` treats `0.75` as
    0.75 ms/ms, so a 1,500 ms channel drains in 2,000 ms (50%/s). Only the
    1,000 ms channel matches 75%/s. `tests/unit/client-revive.test.ts:110-114`
    encodes the wrong rate (1,000 → 700 over 400 ms).
  - **Why:** Release is far too forgiving in the common two-player case and the
    test locks the deviation in; AC-3 is not met.
  - **Fix:** Decay by a fraction of the bar per second:
    `dt * REVIVE.releaseDecayPerSecond * (current.durationMs / 1000)`, and update
    the test to 1,000 → 550 over 400 ms at a 1,500 ms duration; add a 1,250 ms
    case.
  - **Requirement:** FR-3, AC-3
  - **Test gap:** The updated and additional duration cases above.

- **F3 — Help marker 3 s expiry has no test; evidence overclaims**
  - **File:** `tests/integration/revive.test.ts:229-265`;
    `client/src/game/game.ts:1283-1294`; `verification/phase-5.md:53`
  - **What:** Integration covers reach, cooldown, and the standing-player
    rejection, but never the 3 s TTL. No client unit or E2E test asserts the
    marker disappears. The E2E comment and phase-5 evidence claim the
    integration suite covers the TTL.
  - **Why:** An AC-8 clause has no test or true evidence artifact; a regression
    in `updateHelpPing` would go unnoticed.
  - **Fix:** Extract a pure `helpPingRemainingMs(untilMs, nowMs)` used by
    `updateHelpPing`, unit-test it at 0/positive/past, and correct the evidence
    comment to name that test.
  - **Requirement:** FR-8, AC-8
  - **Test gap:** The TTL unit test and the corrected evidence references.

### Low

- **F4 — The target's personal revive toast is immediately overwritten**
  - **File:** `client/src/main.ts:197-212`
  - **What:** `onRevived` sets `${byName} revived you — ${hp} HP`, then the
    `reviveBurst` broadcast replaces it with `${by} revived ${target}` on the
    target's own page. The personal message is never visible.
  - **Why:** The target loses the HP detail and sees a third-person line about
    themselves.
  - **Fix:** In `onReviveBurst`, skip the toast when
    `message.targetId === playerId`; keep the burst visual.
  - **Requirement:** FR-9
  - **Test gap:** Tighten the E2E to assert the personal toast after the fix.

- **F5 — One shot can fire on the E-press frame**
  - **File:** `client/src/game/game.ts:862-866,967,984`
  - **What:** `blocked` is computed from the previous frame's `revive.targetId`
    before `stepRevive` runs, so pressing E and fire together can fire once.
  - **Why:** Contradicts FR-3's "firing/dash are disabled while channeling";
    impact is small but real.
  - **Fix:** Compute the channel gate from the current frame (`held` and
    `target !== null`) before `blocked`, or move `stepRevive` above it.
  - **Requirement:** FR-3
  - **Test gap:** Add a press-frame case or document the guard.

- **F6 — Dev downs do not clear the revive grace**
  - **File:** `server/src/dev.ts:1057-1063,1089-1105,1128-1134`
  - **What:** `bleedout > 0`, `down`, and `hp 0` set the state directly but
    leave `reviveGraceUntilMs` set; an in-flight alive report can un-down the
    player, so the dev command silently no-ops after a revive.
  - **Why:** Flaky dev/E2E downs; the E2E already waits 1.2 s around it.
  - **Fix:** Clear `reviveGraceUntilMs` in those branches, or add a
    `forceDown(state, bleedoutMs)` helper.
  - **Requirement:** FR-12
  - **Test gap:** Down a just-revived player and assert the down survives a
    following state report.

- **F7 — A contact down does not arm the optimistic bleedout timer**
  - **File:** `client/src/game/game.ts:611-618`
  - **What:** `handleEnemyContact` applies the down but not `bleedoutMs`; only
    `debugDown` arms it. Until the next snapshot, `isSpectating` sees
    `{downed: true, bleedoutMs: 0}` and freezes the wisp, hiding the ring.
  - **Why:** A real Shade down briefly freezes the wisp, contradicting FR-1 and
    the `adoptBleedout` promise.
  - **Fix:** When the contact transition is alive → downed, set
    `this.bleedoutMs = REVIVE.bleedoutMs` before assigning `this.health`.
  - **Requirement:** FR-1, FR-6
  - **Test gap:** Apply a lethal contact without a snapshot and assert
    `spectating === false`.

## Overrides

- none

## Plan compliance

Phases 1–5 are marked verified with checkpoints `c4811f3`, `c5deb90`, `52ec403`,
`4a0ad73`, `aebb7dc`, matching the reviewed range. All tasks and subtasks are
checked. Deviations are recorded in the phase evidence. Two plan/code naming
drifts are noted but not blocking: the plan says the server event is `helpPing`
while the code ships `helpPingEvent`, and `P3.T4.1` ("apply 1.25× damage") was
implemented client-side only (F1). `P5.T2.1` says both pages see the marker but
the E2E asserts the toast (F3).

## Out of scope

- Key remapping (D28): the new `E`/`Q` bindings follow the existing hardcoded
  input design.
- Server-side channel timing and `revive` rate-limiting: the client-timed,
  server-validated design was accepted at planning time; the server still checks
  requester, target, range, phase, and double-grant.
- Playwright real-time waits: inherent; the fake-timer rule applies to unit and
  integration.
- GDD §17.3 "audible" pings: pre-existing prose; the M1b note scopes it.

## Debt

- none yet; all seven findings are assigned to Phase R1. Any Low left unfixed
  after R1 will be recorded here.

## Doc sync

`pending`

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 1 | 2 | 4 | 0 |
