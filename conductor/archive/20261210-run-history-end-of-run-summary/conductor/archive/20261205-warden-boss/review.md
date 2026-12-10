# Review: Boss Framework and the Warden (Night 5)

- **Track:** `20261205-warden-boss`
- **Type:** `feature`
- **Branch:** `feat/20261205-warden-boss`
- **Range:** `55c4f62..259dad9`
- **Date:** `2026-12-05T17:10:00+11:00`
- **Verdict:** `PASS` (round 3; N1/N4 fixed in Phase R2, N2/N3 recorded as debt)

## Summary

The server-side Warden framework, v7 wire, dev verbs, and rebuilt-container fight are
sound: the full gate passes (1,115 tests, 92.7% statements), the two-client container
suite is 12/12 including the 1.2 m boss spec, and the start/win/death paths are well
covered.

Round 1 returned BLOCK on one High correctness defect: after the 60% phase transition
clears the current attack, the client kept the pending `bossAttack`, kept drawing its
telegraph, and still applied its player damage and knockback at the old impact. Phase R1
fixed that plus F2, F4, F5, F6, F7, and F9, and added a load-bearing guard so a
post-impact snapshot can never synthesize a second damage instance.

Round 2 re-reviewed the fix delta against the real runtime path: all seven findings are
fixed, and the duplicate-impact guard is demonstrably required. The re-review found one
new Medium, N1: the 520 px Shield Wall tell is drawn from `radius * 0.35`, leaving a
182 px inner hole over the 40 px standoff zone where players actually shoot, so the
server rejects a shot with no red on the shooter. Phase R2 fixes N1 and tightens N4's
under-asserted radius test. N2 (the F5 tests still compose helpers rather than executing
`applyBossImpact`) and N3 (a bounded one-snapshot cancel window) are recorded as debt
with proposed issues below. F3, F8, and F10 remain debt as before.

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| Static + unit + build | `bun run verify` | pass — 163 files, lint/format clean, 72 files / 1,105 tests, both builds | primary and reviewer |
| Coverage | `bun run test:coverage` | pass — 92.7% statements / 86.48% branches / 95.6% functions / 92.66% lines; server 82.89/79.47/85.24; sim 93.74/86.21; shared 98.23/95.42 | primary and reviewer |
| Assets | `bun run fetch-assets:check` | pass — 57 assets / 1,397,867 bytes | primary (reviewer denied) |
| Container | `docker build -t emberfall:test .` | pass — `sha256:8633683…` | primary |
| Container E2E | `bun run test:e2e:smoke` | pass — 12/12 across 7 specs, boss 1.2 m | primary |
| Base ancestry | `git merge-base --is-ancestor 55c4f62 d8adc93` | pass (exit 0) | primary |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1.T1 | `content.test.ts` | covered |
| FR-2 | P2.T1 | `boss.test.ts`, `night-loop.test.ts` | covered |
| FR-3 | P1.T2 | `protocol.test.ts` | covered |
| FR-4 | P2.T1 | `boss.test.ts` | covered |
| FR-5 | P3.T1 | `boss.test.ts` | covered |
| FR-6 | P3.T2 | `boss.test.ts` | covered (F4 tell gap) |
| FR-7 | P3.T1 | `boss.test.ts` | covered |
| FR-8 | P4.T1 | `boss.test.ts`, `pressure.test.ts` | covered |
| FR-9 | P2.T2 | `boss.test.ts` | partial — client canceled-attack bug (F1) |
| FR-10 | P3.T3 | `boss.test.ts` | covered |
| FR-11 | P4.T2 | `boss.test.ts`, `client-boss.test.ts` | partial — HUD countdown (F6) |
| FR-12 | P2.T3 | `boss.test.ts`, `night-loop.test.ts` | covered |
| FR-13 | P4.T2 | `pressure.test.ts`, `night-loop.test.ts` | covered |
| FR-14 | P5.T3 | `client-boss.test.ts`, `boss.spec.ts` | covered |
| FR-15 | P5.T3 | `client-boss.test.ts`, `boss.spec.ts` | partial — F2/F3/F4 |
| FR-16 | P5.T1 | `art-boss.test.ts` | covered |
| FR-17 | P6.T1 | `dev-console.test.ts`, `dev-edits.test.ts` | covered |
| FR-18 | P4.T3 | `bun run verify`, `pressure.test.ts` | covered |
| NFR-1 | P1.T2/P1.T3 | `protocol.test.ts`, `snapshot-budget.test.ts` | covered (u32 wrap F8) |
| NFR-2 | P2/P3 | `boss.test.ts` | covered |
| NFR-3 | P2/P3/P4 | `boss.test.ts` | covered |
| NFR-4 | P4/P6 | `boss.spec.ts`, `snapshot-budget.test.ts` | partial — no load evidence (F10) |
| NFR-5 | P5.T3 | `client-boss.test.ts` | covered |
| NFR-6 | P1–P6 | `bun run test:coverage` | covered |
| NFR-7 | P6.T1 | `dev-console.test.ts` | covered |
| NFR-8 | P5.T1 | `art-boss.test.ts`, `fetch-assets:check` | covered |
| AC-1 | P2.T4 | `night-loop.test.ts`, `boss.test.ts` | covered |
| AC-2 | P1.T3 | `content.test.ts` | covered |
| AC-3 | P3.T4 | `boss.test.ts`, `client-boss.test.ts` | partial — no HP-subtraction test (F5) |
| AC-4 | P3.T4 | `boss.test.ts`, `boss.spec.ts` | covered (F4 tell gap) |
| AC-5 | P3.T4 | `boss.test.ts`, `client-boss.test.ts` | partial — no HP-subtraction test (F5) |
| AC-6 | P4.T4 | `boss.test.ts`, `pressure.test.ts` | covered |
| AC-7 | P2.T4/P3.T4 | `boss.test.ts` | partial — F1 |
| AC-8 | P3.T4 | `boss.test.ts`, `boss.spec.ts` | covered |
| AC-9 | P4.T4 | `boss.test.ts`, `client-boss.test.ts` | covered |
| AC-10 | P2.T4 | `boss.test.ts`, `night-loop.test.ts` | covered |
| AC-11 | P4.T4 | `pressure.test.ts`, `night-loop.test.ts` | covered |
| AC-12 | P5.T4 | `client-boss.test.ts`, `boss.spec.ts` | covered |
| AC-13 | P5.T4 | `client-boss.test.ts` | partial — F2/F3/F4/F5 |
| AC-14 | P5.T4 | `art-boss.test.ts`, `art.spec.ts` | covered |
| AC-15 | P6.T1 | `dev-console.test.ts`, `dev-edits.test.ts` | covered |
| AC-16 | P1.T3 | `protocol.test.ts`, `snapshot-budget.test.ts` | covered |
| AC-17 | P6.T2 | `bun run verify`, `boss.spec.ts` | covered (primary container run) |

## Findings

### Critical

None.

### High

- **F1 — The client resolves an attack the phase transition canceled**
  - **File:** `client/src/game/game.ts:508-510, 918-944, 1520`
  - **What:** `enterPhaseTwo` clears the server attack, but a snapshot with
    `boss.attackKind === none` leaves `latestBossAttack` intact. `syncBoss` still draws
    the tell and `applyBossImpact` applies 18/25 and 80 px knockback at the old impact.
  - **Why:** FR-9/AC-7 require the transition to cancel the current attack; player HP is
    client-resolved, so the canceled Bash/Slam can still hurt a player.
  - **Fix:** Clear `latestBossAttack` when the snapshot boss is gone or `attackKind` is
    `none`, or when it differs from the pending kind; add a regression crossing 60% during
    a Bash windup and asserting no local damage/knockback.
  - **Requirement:** FR-9, AC-7
  - **Test gap:** No cross-60%-during-attack client test.

### Medium

- **F2 — A mid-attack joiner gets no telegraph**
  - **File:** `client/src/game/game.ts:1507-1524`
  - **What:** The snapshot has `attackKind/attackImpactMs` but no geometry; the client only
    builds `latestBossAttack` from the event, so a joiner sees no tell.
  - **Why:** The spec edge case requires a mid-boss joiner to receive the boss state and
    current attack.
  - **Fix:** Synthesize the current attack from the snapshot boss/fire and the content
    kind (or carry geometry in the snapshot), render on join, and test snapshot-only
    rendering.
  - **Requirement:** FR-15 edge case
  - **Test gap:** No snapshot-only current-attack client test.

- **F3 — Receipt-time clock offset delays every tell by the one-way latency**
  - **File:** `client/src/game/game.ts:489-495`
  - **What:** `serverTimeOffsetMs = serverTimeMs - performance.now()` treats receive time
    as send time; the telegraph and impact are late by the one-way latency.
  - **Why:** FR-15/AC-13 require the tell to land within 100 ms of the server fire damage;
    WAN links above ~100 ms one-way violate it, and the same-host E2E cannot catch it.
  - **Fix:** Estimate the offset with ping RTT (or NTP-style sampling) and test with an
    injected one-way delay.
  - **Requirement:** FR-15, AC-13
  - **Test gap:** No delayed-clock test.

- **F4 — The Shield Wall tell understates the server's front-arc block**
  - **File:** `client/src/game/boss.ts:26, 141-153`
  - **What:** The wall event has `radius: 0`; the client draws a 40 px annulus while the
    server rejects any shot origin in the 120° front arc at any distance.
  - **Why:** A player farther than 40 px in front is blocked without the red tell covering
    them; the shape cue is misleading.
  - **Fix:** Draw the wall at the actual engagement range (or cap the server rejection to
    the displayed radius and document it); test a far-front shooter.
  - **Requirement:** FR-6, FR-15, AC-4
  - **Test gap:** No far-front shooter test.

- **F5 — No behavioral player-damage/timing evidence**
  - **File:** `tests/unit/client-boss.test.ts:176-211`
  - **What:** Tests cover only the pure hit/knockback helpers; `applyBossImpact` HP
    subtraction once per attack, knockback, and telegraph-to-impact timing are untested.
    The E2E is invulnerable.
  - **Why:** AC-3/AC-5 require 18/25 removed from a player; AC-13 requires 100 ms timing;
    neither has behavioral evidence, which hides F1.
  - **Fix:** Add Game-level tests for Bash/Slam HP −18/−25 exactly once plus knockback,
    a second update not reapplying, and a timing/offset assertion.
  - **Requirement:** AC-3, AC-5, AC-13
  - **Test gap:** Missing behavioral HP/once-only/timing tests.

### Low

- **F6 — Enrage HUD starts at 2:00 instead of 1:30**
  - **File:** `client/src/game/boss.ts:111`
  - **What:** `enrageLabel` always shows the full countdown; FR-11 says the HUD reports
    the countdown from 90 s; the unit test codifies 2:00.
  - **Why:** Literal FR-11 mismatch; the HUD warns 30 s early.
  - **Fix:** Show the countdown only once `enrageMs <= 90_000` (or start at 1:30); update
    the test.
  - **Requirement:** FR-11
  - **Test gap:** Test asserts the wrong start.

- **F7 — Attack priority preempts Shield Wall**
  - **File:** `server/src/sim/world.ts:2170-2173`
  - **What:** Phase 1 order is `[summon, bash, wall]`; the spec assumption is
    Summon > Wall > Slam > Bash, so a ready Bash preempts a ready Wall.
  - **Why:** Spec/plan inconsistency; Shield Wall can be delayed behind Bash.
  - **Fix:** Use `[summon, wall, slam, bash]` filtered by phase/availability; add a
    priority-preemption test.
  - **Requirement:** spec assumption (attack priority)
  - **Test gap:** No priority test.

- **F8 — u32 clock wrap drops boss attacks after 49.7 days**
  - **File:** `server/src/server.ts:250, 352`; `shared/src/codec.ts:448, 822`
  - **What:** `serverTimeMs` and attack timestamps are u32 ms since boot; the snapshot
    wraps while `broadcastBossAttack` throws on an out-of-range value.
  - **Why:** A long-lived deployment loses telegraphs and player damage; the client
    offset jumps.
  - **Fix:** Carry 64-bit time or re-anchor at wrap; add a near-wrap codec/server test.
  - **Requirement:** FR-3, NFR-1
  - **Test gap:** No wrap test.

- **F9 — The client hardcodes the Warden's name and art**
  - **File:** `client/src/game/boss.ts:73-75, 106`
  - **What:** `bossHudModel` always names `WARDEN.name`; `bossSpriteForKind` maps only
    `WARDEN.kind`; a future boss would show "The Warden".
  - **Why:** The track is a reusable framework; content is data.
  - **Fix:** Resolve name/sprite from `boss.kind` via the content map, with the shape
    fallback; test a non-Warden kind.
  - **Requirement:** FR-14 (framework)
  - **Test gap:** No non-Warden kind test.

- **F10 — NFR-4 has no 4-player/12-add/40-enemy load evidence**
  - **File:** `tests/e2e/boss.spec.ts:79-125`
  - **What:** The only container evidence is two clients; no 20 Hz frame-time budget under
    four players, 12 adds, and the 40-enemy cap.
  - **Why:** A regression in `advanceBoss`, summon placement, or snapshot building would
    not be caught.
  - **Fix:** Add a headless load/tick timing test (or scripted full-room E2E) with a
    budget; record it.
  - **Requirement:** NFR-4
  - **Test gap:** No load/frame-time evidence.

## Round 2 (delta re-review)

Range `8422bb1..79e08f8` (fix commit `5eb0a5c`, state `79e08f8`). Verdict: **PASS WITH
FINDINGS**. All seven round-1 findings are fixed in the code that actually runs:

| ID | Round-1 finding | Round-2 status | Evidence |
| --- | --- | --- | --- |
| F1 | Pending attack survives a server phase transition | Fixed | `shouldCancelBossAttack` (`client/src/game/boss.ts:294-305`) is applied in `pushSnapshot` before synthesis (`client/src/game/game.ts:516-520`); regression `tests/unit/client-boss.test.ts:314-338` asserts no HP loss, zero knockback, no re-synthesis. |
| F2 | Mid-join player gets no telegraph | Fixed | `synthesizeBossAttack` rebuilds from snapshot geometry and fire-facing angle with a negative client-only id (`boss.ts:324-383`), superseded by real events; tests `client-boss.test.ts:340-394`. |
| F4 | 40 px wall tell understated the server block | Fixed (far case) | `BOSS_TELEGRAPH_WALL_RADIUS_PX` 520 = pistol range (`boss.ts:33-37`); test `client-boss.test.ts:183-205`. Near-field hole is N1. |
| F5 | No behavioral player-damage/once-only/timing evidence | Fixed in the real path; test helper-level | `applyBossImpact` calls `resolveBossImpact` with `PLAYER_RADIUS_PX` (`game.ts:956-980`); tests `client-boss.test.ts:396-445`. Residual is N2. |
| F6 | Enrage HUD started at 2:00 | Fixed | `BOSS_ENRAGE_TELL_MS = 90_000` (`boss.ts:83-84,131-136`); test `client-boss.test.ts:117-123`. |
| F7 | Phase-1 order let Bash preempt Wall | Fixed | One filtered order `[summon, wall, slam, bash]` with the phase gate retained (`server/src/sim/world.ts:1825-1833,2172-2177`); test `tests/unit/boss.test.ts:729-746`. |
| F9 | Client hardcoded the Warden | Fixed | `bossNameForKind` / `bossSpriteForKind` with a shape fallback; `BossVisual` takes `boss.kind`; test `client-boss.test.ts:258-266`. |

The `attackImpactMs <= 0` guard is load-bearing: `syncBoss` drops the pending attack
100 ms after impact while the server keeps reporting the same active kind for another
~0.5 s, and without the guard a fresh negative id would apply a second 18 HP + 80 px
Bash. The regression `client-boss.test.ts:446-486` fails without it.

New findings:

- **N1 (Medium) — Shield Wall tell has a 182 px inner hole.** `client/src/render/boss.ts:243-246`
  draws the arc band from `view.radius * 0.35` (182 px at 520 px), but the server rejects
  any origin in the 120° arc at any distance and the boss fights at 40 px, so the fire and
  its defenders shoot from inside the hole and are rejected with no red on them. Fix:
  clamp the inner radius to the boss body or draw from 0; assert a point ~80 px in front
  is inside the tell. Requirement FR-15/AC-13. Phase R2.
- **N2 (Low) — F5 evidence bypasses `applyBossImpact`.** `tests/unit/client-boss.test.ts:284-312`
  composes the pure helpers in a test-only `resolvePending`; the real wiring
  (`PLAYER_RADIUS_PX`, `applyLocalContact` → `applyContact` HP subtraction and knockback
  move) is read, not executed. Proposed issue: "Test the real boss impact wiring".
  Requirement AC-3/AC-5. Debt.
- **N3 (Low) — One-snapshot cancel window.** Cancellation runs on snapshots (20 Hz) while
  impacts resolve per frame, so a Bash canceled at the 60% transition can land if its
  impact falls in the ~50 ms before the transition snapshot. Bounded and inherent to
  client-resolved HP; document in the spec edge cases. Requirement FR-9/AC-7. Debt.
- **N4 (Low) — F4 test under-asserts the radius.** `client-boss.test.ts:206` checks
  `>= 200` rather than pinning `BOSS_TELEGRAPH_WALL_RADIUS_PX >= PISTOL.range`. Fix in
  Phase R2 with N1.

### Round 3 (final delta review)

Range `79e08f8..259dad9` (fix commit `092c705`). Verdict: **PASS**, no findings.

- N1 is fixed at the real draw path (`client/src/render/boss.ts:245` calls
  `bossTelegraphInnerRadiusPx`), and the inner edge is 24 px: the Warden body radius is
  20 px plus the 6 px player radius, so no reachable player centre can sit inside the
  hole. A 40 px standoff shooter and an 80 px defender are inside the filled band.
- N4 pins `view.radius === BOSS_TELEGRAPH_WALL_RADIUS_PX` and
  `BOSS_TELEGRAPH_WALL_RADIUS_PX >= PISTOL.range`.
- No new defect: the helper is wall-only, inner < outer for every positive radius, and
  the cone/circle/ring branches are unchanged.
- `bun run verify`: first run hit the known timing-sensitive `tests/integration/revive.test.ts`
  flake (hp 100 vs 50) under parallel load; the file passed 7/7 in isolation and the full
  rerun passed 163 files / 1,116 tests with both builds. The delta touches no server or
  revive code. Not a finding.
- FR-15 and AC-13 move to covered. AC-17 stays partial until the primary rebuilds the
  container and reruns the smoke suite after doc sync. N2 and N3 remain accepted debt.

## Overrides

None.

## Plan compliance

All six phases are verified with `verification/phase-1.md` … `phase-6.md` and the
integrated evidence. No task was silently dropped. The code diff stays within the union
of phase `Touches` except the reported deviations (`scripts/fetch-assets.ts`,
`client/src/game/game.ts`, `tests/integration/night-entry.ts`,
`tests/unit/dev-edits.test.ts`, `tests/integration/boss-entry.ts`). P6.T2.2's "register
the spec" is satisfied by the `tests/e2e/*.spec.ts` glob.

## Out of scope

- Audio and per-attack sounds (RM-15).
- The Gaunt and night-7 boss content (RM-5).
- The human four-player night-5 clear (RM-7).
- The withdrawn dawn-flare chip on the boss.
- Client unit coverage is excluded from the 80% gate by `conductor/workflow.md`.

## Debt

| ID | Severity | Item | Reason / proposed issue | Reopen if |
| --- | --- | --- | --- | --- |
| F3 | Medium | Receipt-time server clock offset delays tells by the one-way latency | Needs a ping/RTT clock-sync exchange (new message/tag and tests) beyond this track; proposed issue "Add RTT clock sync for boss telegraphs". The same-host E2E cannot measure WAN latency. | Any playtest on a real WAN shows a tell >100 ms late, or RM-18 networking work starts. |
| F8 | Low | u32 server-time wrap drops boss attacks after 49.7 days | Needs 64-bit time or a re-anchor policy and a near-wrap test; no product requirement yet; proposed issue "Handle u32 server clock wrap for boss events". | The deployment uptime approaches 49 days or the clock is reused for another timed feature. |
| F10 | Low | NFR-4 lacks 4-player/12-add/40-enemy load evidence | A timing test is machine-sensitive; the current container E2E proves the two-client path; proposed issue "Add a boss-night load/tick budget test". | A performance regression is suspected or RM-7 balance work begins. |
| N2 | Low | F5 tests compose pure helpers instead of executing `applyBossImpact` | The impact logic itself is the tested helper called by the method, and the container E2E exercises the client path end to end; a full wiring test needs a Game harness; proposed issue "Test the real boss impact wiring". | The impact wiring changes (`applyBossImpact`, `applyContact`, knockback) or a client HP regression appears. |
| N3 | Low | One-snapshot cancel window (~50 ms at 20 Hz) | Bounded by snapshot cadence and inherent to client-resolved HP; recorded in the spec edge cases; proposed issue "Document the boss cancel snapshot window". | Client HP authority or snapshot cadence changes, or a playtest shows an unfair post-transition hit. |

No issues were filed in this autonomous run (`review.issues.auto_create` is false); the
proposals above are recorded for the merge decision.

## Doc sync

`updated` - README and GDD already carried the as-built Phase 6 text (night-5 Warden,
boss HUD/telegraphs, 40 px standoff, frozen night clock, banked pick, deferred audio and
Gaunt); the final code adds no product-facing text. This sync added the N3 snapshot-window
edge case to `spec.md` and the post-review container/verification results to
`verification/integrated.md`. No code changed, so no verification was re-run for the sync.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 1 | 4 | 5 | 0 |
| 2 | PASS WITH FINDINGS | 0 | 0 | 1 | 3 | 7 |
| 3 | PASS | 0 | 0 | 0 | 0 | 2 |

Round 2 also confirmed F3, F8, F10 unchanged as accepted debt. The new Medium N1 and Low
N4 were fixed in Phase R2; N2 and N3 were added to debt. Round 3 confirmed the fix and
returned PASS with no findings.
