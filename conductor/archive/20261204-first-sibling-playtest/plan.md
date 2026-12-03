# Implementation Plan: Run the First Sibling Playtest on the Co-op Build

## Phase 1: Readiness Pack and Deploy Proof

- **Goal:** The reusable protocol and the session log template exist, and the
  deployed build is proven to be `a44a3b2`.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-8, NFR-1, NFR-3, AC-1, AC-2, AC-8, AC-10
- **Touches:** `docs/playtest/protocol.md`, `docs/playtest/session-1/log.md`
- **Verification:** `bun fmt --check` plus a recorded production probe
  (`/health` and bundle markers).
- **Status:** verified

- [x] **P1.T1: Verify the deployed build** - covers: FR-1
  - [x] **P1.T1.1:** Request `/health` and the served page, then fetch the
        referenced bundle and confirm it contains `Revives` and `Bleedout`.
  - [x] **P1.T1.2:** Paste the status, byte counts, and marker results into the
        log header as deploy proof.
- [x] **P1.T2: Write the reusable facilitator protocol** - covers: FR-2, FR-8, NFR-3
  - [x] **P1.T2.1:** Write `docs/playtest/protocol.md` with the setup checklist,
        session script, controls card, known issues, restart procedure, five
        debrief questions, log template, and rerun notes (what carries over and
        what is replaced).
  - [x] **P1.T2.2:** State the blocker policy verbatim: log, restart the room,
        change no code or tuning mid-session.
- [x] **P1.T3: Create the session log from the template** - covers: FR-3, FR-4
  - [x] **P1.T3.1:** Create `docs/playtest/session-1/log.md` with date,
        participants, start and end, outcome, and per-night rows left to fill.
  - [x] **P1.T3.2:** Add the debrief answer slots for all four participants.

**Result:** verified
**Checkpoint:** 56b70d3
**Evidence:** conductor/tracks/20261204-first-sibling-playtest/verification/phase-1.md

## Phase 2: Run the Session and Log It

- **Goal:** One 40–60 minute four-player session on production, logged night by
  night and debriefed.
- **Depends on:** Phase 1, plus the family session being scheduled.
- **Covers:** FR-3, FR-4, FR-5, NFR-4, AC-3, AC-4, AC-5
- **Touches:** `docs/playtest/session-1/log.md`
- **Verification:** Manual (workflow `manual_exceptions`): the log fields are
  complete and the user confirms the session ran; `bun fmt --check`.
- **Status:** verified

**Capture note:** the host ran the session and reported four points instead of
the per-night table and all four debriefs. The log records the host report
verbatim and marks the uncaptured rows as not recorded; the gap is carried as
accepted debt in `review.md`.

- [x] **P2.T1: Run the session** - covers: FR-3
  - [x] **P2.T1.1:** Create the room, share the code over Discord, confirm all
        four players are in, and start.
  - [x] **P2.T1.2:** Restart the room only for a run-ending blocker, recording
        the trigger and the restart.
- [x] **P2.T2: Fill the per-night log** - covers: FR-4
  - [x] **P2.T2.1:** Record each night's outcome, wipes, revives, and drops with
        timestamps, or mark the row explicitly as not captured.
  - [x] **P2.T2.2:** Record confusion moments and direct quotes as they happen
        or at each dawn break.
- [x] **P2.T3: Collect the debrief** - covers: FR-5
  - [x] **P2.T3.1:** Ask the five questions and paste each participant's answers
        into the log.
  - [x] **P2.T3.2:** Note any participant who could not answer, with the reason.

**Result:** verified (partial capture, accepted)
**Checkpoint:** 295b499
**Evidence:** conductor/tracks/20261204-first-sibling-playtest/verification/phase-2.md

## Phase 3: Findings and Roadmap Deltas

- **Goal:** A severity-ranked findings report with dispositions, and a roadmap
  that reflects the session.
- **Depends on:** Phase 2
- **Covers:** FR-6, FR-7, NFR-2, AC-6, AC-7, AC-9
- **Touches:** `docs/playtest/session-1/findings.md`, `conductor/roadmap.md`
- **Verification:** `bun fmt --check`, section and link check, and
  `git diff --stat main...HEAD` confined to `docs/playtest/**` and
  `conductor/**`.
- **Status:** verified

- [x] **P3.T1: Write the findings report** - covers: FR-6
  - [x] **P3.T1.1:** Rank observations by severity and give each a disposition:
        RM-11 tuning, RM-7 balance, new bug track, or dropped.
  - [x] **P3.T1.2:** Record the deploy proof and the AC evidence table in the
        findings file.
- [x] **P3.T2: Update the roadmap** - covers: FR-7
  - [x] **P3.T2.1:** Clear RM-1's `depends_on: RM-2` and mark the playtest as
        done through the normal completion flow.
  - [x] **P3.T2.2:** Add or reorder rows the findings justify, linking any track
        ids that already exist.
- [x] **P3.T3: Record the evidence trail** - covers: FR-6, AC-6
  - [x] **P3.T3.1:** Put the deploy proof and the AC evidence table in the
        findings file.
  - [x] **P3.T3.2:** State the session date, player count, and outcome at the top
        so the report stands alone without the log.

**Result:** verified
**Checkpoint:** f15724f
**Evidence:** conductor/tracks/20261204-first-sibling-playtest/verification/phase-3.md

## Phase R1: Review Fixes

- **Goal:** Resolve review findings F1-F10.
- **Depends on:** Phase 3
- **Covers:** F1, F2, F3, F4, F5, F6, F7, F8, F9, F10
- **Touches:** `docs/playtest/session-1/log.md`, `docs/playtest/session-1/findings.md`, `conductor/roadmap.md`, `conductor/tracks/20261204-first-sibling-playtest/verification/phase-1.md`, `conductor/tracks/20261204-first-sibling-playtest/verification/phase-R1.md`
- **Verification:** `bun fmt --check`, section and link check, and a re-read of the AC table against the artefacts.
- **Status:** verified

- [x] **R1.T1: Record the defeat night and the run's start and end** - covers: F1
  - [x] **R1.T1.1:** Ask the host for the night the fire went out and approximate
        start/end, or amend AC-3/AC-4 with explicit approval.
  - [x] **R1.T1.2:** Fill the Header and the Nights row, then re-check the Phase 2
        gate.
- [x] **R1.T2: Add the findings header, deploy proof, and AC table** - covers: F2
- [x] **R1.T3: Mark restarts and drops as none** - covers: F3
- [x] **R1.T4: Clear RM-1's dependency in the roadmap** - covers: F4
- [x] **R1.T5: Note the GDD D04 supersession in F2** - covers: F5
- [x] **R1.T6: Correct the projectile citation** - covers: F6
- [x] **R1.T7: Record NFR-1 evidence in the deploy proof** - covers: F7
- [x] **R1.T8: Correct the VFX ranges and the restart grep claim** - covers: F8, F9
- [x] **R1.T9: Fix the phase-1 commit ids** - covers: F10

**Result:** verified
**Checkpoint:** 0feea7e
**Evidence:** conductor/tracks/20261204-first-sibling-playtest/verification/phase-R1.md

## Phase R2: Round-2 Review Fixes

- **Goal:** Resolve round-2 findings: settle AC-3 once, commit the acceptance
  record, refresh progress counters, and fix the two log/findings citations.
- **Depends on:** Phase R1
- **Covers:** F1 (residual), N1, N2, N3, N4
- **Touches:** `docs/playtest/session-1/findings.md`,
  `docs/playtest/session-1/log.md`,
  `conductor/tracks/20261204-first-sibling-playtest/verification/integrated.md`,
  `conductor/tracks/20261204-first-sibling-playtest/verification/phase-R2.md`,
  `conductor/tracks/20261204-first-sibling-playtest/metadata.json`
- **Verification:** `bun fmt --check`, `bun run verify`, relative-link check,
  and an AC-status consistency check across `findings.md`, `integrated.md`, and
  `review.md`.
- **Status:** verified

- [x] **R2.T1: Settle AC-3 as partial accepted debt everywhere** - covers: F1, N1
  - [x] **R2.T1.1:** Mark AC-3 partial in `findings.md` and `integrated.md`, with
        the same wording, and commit both.
  - [x] **R2.T1.2:** Keep the accepted-debt entry in `review.md` naming the host's
        unavailable clock times as the cause.
- [x] **R2.T2: Refresh the progress counters** - covers: N2
- [x] **R2.T3: Correct the AC-4 citation** - covers: N3
- [x] **R2.T4: Correct the night-4 fire HP cell** - covers: N4

**Result:** verified
**Checkpoint:** fe17dd6
**Evidence:** conductor/tracks/20261204-first-sibling-playtest/verification/phase-R2.md
