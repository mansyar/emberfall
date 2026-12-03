# Down, Bleedout, and Revive - Implementation Plan

> **Branch:** `feat/20261203-down-revive`
> **Base:** `main` @ `cc3dd14`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Tuning and Wire Protocol v4

- **Goal:** `REVIVE` content exists and protocol v4 round-trips every new message
  and field.
- **Depends on:** none
- **Covers:** FR-2, FR-3, FR-5, FR-8, FR-10, NFR-1, NFR-3, AC-10
- **Touches:** `content/src/**`, `shared/src/**`,
  `tests/unit/content.test.ts`, `tests/unit/tuning.test.ts`,
  `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P1.T1: Add ReviveSettings and REVIVE tuning** - covers: FR-2, FR-3, FR-5, FR-8
  - [x] **P1.T1.1:** Add `reviveSchema`, wire it into `contentSchema` and the content index, strict-validated.
  - [x] **P1.T1.2:** Add 20,000 ms bleedout, 0.5 light factor, 24 px range + 8 px tolerance, 1,500/1,250/1,000 ms channels, 0.75/s decay, 25%/50% Last Ember, 0.4 wisp speed, 20 px wisp light, 2,000 ms ping cooldown, 3,000 ms TTL.
- [x] **P1.T2: Protocol v4** - covers: FR-10
  - [x] **P1.T2.1:** Bump `PROTOCOL_VERSION` to 4; add `revive`/`helpPing` client messages and `revived`/`reviveBurst`/`helpPing` server messages.
  - [x] **P1.T2.2:** Add `bleedoutMs` and `revives` to `SnapshotPlayer`.
- [x] **P1.T3: Codec** - covers: FR-10, NFR-1
  - [x] **P1.T3.1:** Encode/decode/validate the new messages and fields (u16 bleedout, u8 revives).
  - [x] **P1.T3.2:** Update the snapshot budget test for <=3 bytes/player growth.
- [x] **P1.T4: Tests** - covers: AC-10
  - [x] **P1.T4.1:** Content/tuning validation tests.
  - [x] **P1.T4.2:** Protocol/codec round-trip and malformed-payload tests.

**Result:** verified
**Checkpoint:** c4811f3
**Evidence:** conductor/tracks/20261203-down-revive/verification/phase-1.md

## Phase 2: Server Authority

- **Goal:** The server owns bleedout, grants or denies revives, broadcasts pings
  and bursts, counts revives, and exposes `dev bleedout`.
- **Depends on:** Phase 1
- **Covers:** FR-2, FR-4, FR-7, FR-8, FR-12, NFR-2, AC-2, AC-4, AC-7, AC-8, AC-12
- **Touches:** `server/src/sim/world.ts`, `server/src/server.ts`,
  `server/src/dev.ts`, `tests/unit/world.test.ts`, `tests/unit/dev-edits.test.ts`,
  `tests/integration/**`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **P2.T1: Bleedout simulation** - covers: FR-2, FR-7
  - [x] **P2.T1.1:** Set 20 s on the down transition; drain at 0.5 inside the light and 1.0 outside; clear on dawn revive; keep the all-down wipe.
  - [x] **P2.T1.2:** Emit `bleedoutMs` for every player in the snapshot.
- [x] **P2.T2: Revive grant** - covers: FR-4, NFR-2
  - [x] **P2.T2.1:** Validate alive, range + tolerance, downed, unexpired, night, live run; grant 50% max HP; count once.
  - [x] **P2.T2.2:** Send `revived` to the target and broadcast `reviveBurst`.
- [x] **P2.T3: Help ping** - covers: FR-8
  - [x] **P2.T3.1:** Accept only from downed players, enforce the 2 s cooldown, broadcast the server position.
- [x] **P2.T4: Dev command** - covers: FR-12
  - [x] **P2.T4.1:** Add `bleedout <seconds>` with an optional target and advertise it in help/autocomplete.
- [x] **P2.T5: Tests** - covers: AC-2, AC-4, AC-7, AC-8, AC-12
  - [x] **P2.T5.1:** Unit: timer math, light-slow, validation matrix, wipe preserved, dev command.
  - [x] **P2.T5.2:** Integration: real-socket down -> revive; rejection cases; ping cooldown.

**Result:** verified
**Checkpoint:** c5deb90
**Evidence:** conductor/tracks/20261203-down-revive/verification/phase-2.md

## Phase 3: Client Wisp and Revive Channel

- **Goal:** Downed avatars move as wisps, cannot act, honour bleedout/spectate,
  and channel a revive with decay and Last Ember.
- **Depends on:** Phase 1
- **Covers:** FR-1, FR-3, FR-5, FR-6, NFR-4, AC-1, AC-3, AC-5, AC-6
- **Touches:** `client/src/game/**`, `client/src/debug.ts`,
  `tests/unit/client-health.test.ts`, `tests/unit/client-control.test.ts`,
  `tests/unit/client-movement.test.ts`, `tests/unit/client-revive.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P3.T1: Wisp control** - covers: FR-1
  - [x] **P3.T1.1:** Split movement from action gating; wisp speed 0.4; block fire, reload, and dash.
  - [x] **P3.T1.2:** Expose bleedout/wisp state to the debug bridge for E2E.
- [x] **P3.T2: Bleedout and spectate** - covers: FR-2, FR-6
  - [x] **P3.T2.1:** Adopt `bleedoutMs`; derive spectating at 0; freeze input.
  - [x] **P3.T2.2:** Restore input and 50% HP on the dawn revive.
- [x] **P3.T3: Revive channel** - covers: FR-3
  - [x] **P3.T3.1:** Select the nearest downed ally within 24 px + tolerance and the party-size duration.
  - [x] **P3.T3.2:** Progress on held `E`, decay at 0.75/s on release, cancel on damage, block fire/dash, emit one intent on completion.
- [x] **P3.T4: Last Ember** - covers: FR-5
  - [x] **P3.T4.1:** Apply 1.25x damage while 2+ are down.
  - [x] **P3.T4.2:** Apply 1.5x revive speed while 2+ are down.
- [x] **P3.T5: Tests** - covers: AC-1, AC-3, AC-5, AC-6
  - [x] **P3.T5.1:** New `client-revive` suite: duration, decay, interrupt, one intent.
  - [x] **P3.T5.2:** Update health/control/movement suites for wisp and spectate.

**Result:** verified
**Checkpoint:** 52ec403
**Evidence:** conductor/tracks/20261203-down-revive/verification/phase-3.md

## Phase 4: Client Presentation and Summary

- **Goal:** Wisp, bleedout ring, revive prompt/bar, ping marker, toast, spectate
  overlay, and summary revives render in art-on and art-off.
- **Depends on:** Phase 3
- **Covers:** FR-9, FR-11, NFR-5, AC-9, AC-11
- **Touches:** `client/src/net/**`, `client/src/ui/**`, `client/src/render/**`,
  `client/src/game/game.ts`, `client/src/styles/**`, `client/src/main.ts`,
  `client/index.html`, `tests/unit/client-ui-art.test.ts`,
  `tests/unit/client-revive-ui.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P4.T1: Net wiring** - covers: FR-10
  - [x] **P4.T1.1:** Handle `revived`, `reviveBurst`, `helpPing`; feed snapshot bleedout/revives into the game.
- [x] **P4.T2: HUD and overlays** - covers: FR-2, FR-3, FR-6, FR-8, FR-9
  - [x] **P4.T2.1:** Bleedout ring, revive prompt, and channel bar.
  - [x] **P4.T2.2:** Spectate overlay, revived toast, and world ping marker.
  - [x] **P4.T2.3:** Revives in the victory and defeat summary.
- [x] **P4.T3: Render** - covers: FR-1, FR-11
  - [x] **P4.T3.1:** Wisp tint/alpha + 20 px glow from the existing survivor sprite.
  - [x] **P4.T3.2:** Revive burst, art-off shapes, reduced-motion variants.
- [x] **P4.T4: Styles and markup** - covers: FR-11
  - [x] **P4.T4.1:** Pixel-UI styles and `index.html` elements for the new HUD.
- [x] **P4.T5: Tests** - covers: AC-9, AC-11
  - [x] **P4.T5.1:** UI state tests for rings, overlay, toast, summary.
  - [x] **P4.T5.2:** Art-on/art-off and reduced-motion render tests.

**Result:** verified
**Checkpoint:** 4a0ad73
**Evidence:** conductor/tracks/20261203-down-revive/verification/phase-4.md

## Phase 5: Two-Client E2E, Docs, and Handoff

- **Goal:** Container E2E proves down -> revive -> summary and the help ping;
  docs and evidence match.
- **Depends on:** Phases 2-4
- **Covers:** FR-1-FR-12, AC-13, NFR-3
- **Touches:** `tests/e2e/**`, `README.md`, `docs/GDD.md`,
  `conductor/tracks/20261203-down-revive/verification/**`
- **Verification:** `bun run verify && bun run test:integration && bun run test:e2e:smoke`
- **Status:** verified

- [x] **P5.T1: E2E revive** - covers: AC-13
  - [x] **P5.T1.1:** Two clients: down B, hold `E` as A in range, assert B is up at 50% and the summary counts one revive.
- [x] **P5.T2: E2E ping** - covers: AC-8
  - [x] **P5.T2.1:** Downed B taps `Q`; both pages see the marker.
- [x] **P5.T3: Docs** - covers: NFR-3
  - [x] **P5.T3.1:** README controls and dev command.
  - [x] **P5.T3.2:** Reconcile GDD §8/§17.3 wording with shipped behavior.
- [x] **P5.T4: Evidence** - covers: AC-13
  - [x] **P5.T4.1:** Write `verification/phase-5.md` with command output and numbers.

**Result:** verified
**Checkpoint:** aebb7dc
**Evidence:** conductor/tracks/20261203-down-revive/verification/phase-5.md

## Phase R1: Review Fixes

- **Goal:** Resolve review findings F1-F7.
- **Depends on:** Phase 5
- **Covers:** F1, F2, F3, F4, F5, F6, F7
- **Touches:** `server/src/sim/world.ts`, `server/src/dev.ts`,
  `client/src/game/revive.ts`, `client/src/game/game.ts`, `client/src/main.ts`,
  `tests/unit/world.test.ts`, `tests/unit/client-revive.test.ts`,
  `tests/unit/client-revive-ui.test.ts`, `tests/unit/dev-edits.test.ts`,
  `tests/e2e/revive.spec.ts`
- **Verification:** `bun run verify && bun run test:integration && bun run test:e2e:smoke`
- **Status:** verified

- [x] **R1.T1: Fix the Last Ember server damage ceiling** - covers: F1
- [x] **R1.T2: Decay revive progress at 75%/s** - covers: F2
- [x] **R1.T3: Prove the Help marker 3 s TTL** - covers: F3
- [x] **R1.T4: Keep the target's personal revive toast** - covers: F4
- [x] **R1.T5: Close the E-press fire leak** - covers: F5
- [x] **R1.T6: Clear the revive grace in dev downs** - covers: F6
- [x] **R1.T7: Arm bleedout on contact down** - covers: F7

**Result:** verified
**Checkpoint:** 88b627a
**Evidence:** conductor/tracks/20261203-down-revive/verification/phase-R1.md
