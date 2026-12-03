# Specification: Run the First Sibling Playtest on the Co-op Build

## Overview

Run the first real four-player session on the production build now that the down,
bleedout, and revive loop has shipped (`a44a3b2`, PR #6). Produce a reusable
facilitator protocol and a severity-ranked findings report that drives the next
features — starting with RM-11 (stoke and the dawn flare) and the later balance
pass (RM-7).

## Problem

Every number in the co-op loop is still untested by real players: the 20 s
bleedout, the 1.5 s revive channel, the 40% wisp speed, night pacing, and
difficulty. The product's fun gate (roughly 50% of competent four-player runs
reach night 10) and social gate (at least one full family session finishes a run
together) have never been measured. Building stoke/flare or a boss on top of
unvalidated pacing is guessing.

## Goals & Success Metrics

- One 40–60 minute session with four players (the user plus three siblings) on
  the production URL, over Discord voice, in a private room.
- A reusable facilitator protocol, not a one-off script.
- Findings with explicit dispositions: RM-11 tuning, RM-7 balance, a new bug
  track, or dropped.

Success is a completed session with a populated log and a findings file — a run
that ends early is data, not failure.

## Scope

**In scope**

- Deploy verification of the shipped build.
- Facilitator protocol: setup, script, controls card, known issues, restart
  procedure, debrief questions, blank log template.
- One session, logged night by night.
- A five-question debrief from each participant.
- Findings report and roadmap deltas.

**Out of scope**

- Application code changes, tuning, or hot fixes.
- Event telemetry or analytics.
- Screen or voice recording.
- More than one session.
- Reconnect or host-migration work.

## Functional Requirements

| ID   | Requirement                                                                                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-1 | Verify the deployed build is `a44a3b2`: `/health` returns 200 and the served bundle contains the revive markers (`Revives`, `Bleedout`).                             |
| FR-2 | Write `docs/playtest/protocol.md` with: setup checklist, session script, controls card, known issues, restart procedure, five debrief questions, and a log template. |
| FR-3 | Run one 40–60 minute session with four players on the production URL; stop at victory, defeat, or the 60 minute cap.                                                |
| FR-4 | Log each night's outcome, wipes, revives, drops, and confusion moments with timestamps.                                                                             |
| FR-5 | Collect the five-question debrief from each participant: fun 1–5, best moment, worst moment, revive feel, would play again.                                         |
| FR-6 | Write `docs/playtest/session-1/findings.md` with severity-ranked observations, each carrying a disposition.                                                         |
| FR-7 | Update `conductor/roadmap.md`: clear RM-1's dangling `depends_on: RM-2` and add or reorder rows the findings justify.                                               |
| FR-8 | Document the blocker policy: log the defect, restart the room, change no code or tuning mid-session.                                                                |

## Non-Functional Requirements

| ID    | Requirement                                                                                                     |
| ----- | --------------------------------------------------------------------------------------------------------------- |
| NFR-1 | The session runs on production with no `DEV_TOOLS` exposure.                                                    |
| NFR-2 | No application-code changes in this track; a run-ending defect becomes its own bug track.                        |
| NFR-3 | The protocol is reusable for later sessions (RM-7): only the log and findings change between runs.               |
| NFR-4 | Committed docs contain first names or Discord handles only — no recordings and no other personal information.    |

## Acceptance Criteria

| ID    | Criterion                                                                                          | Maps to |
| ----- | -------------------------------------------------------------------------------------------------- | ------- |
| AC-1  | Deploy proof (health status and bundle markers) is recorded in the findings file.                   | FR-1    |
| AC-2  | `protocol.md` contains all seven sections named in FR-2.                                           | FR-2    |
| AC-3  | The log records date, four participants, start and end time, and the final outcome.                | FR-3    |
| AC-4  | The log has a per-night entry and at least one revive, drop, or confusion note — or an explicit "none observed". | FR-4 |
| AC-5  | Four debrief responses are recorded, or fewer with the reason stated.                              | FR-5    |
| AC-6  | Every finding carries a severity and a disposition.                                                | FR-6    |
| AC-7  | The roadmap diff clears RM-1's dependency and links any new rows.                                   | FR-7    |
| AC-8  | The restart procedure is written and was followed, or explicitly not needed.                        | FR-8    |
| AC-9  | `git diff --stat main...HEAD` touches only `docs/playtest/**` and `conductor/**`.                   | NFR-2   |
| AC-10 | The protocol states what carries over and what is replaced for a rerun.                             | NFR-3   |

## Edge Cases

- **Fewer than three siblings available:** run with three players total and
  record the deviation; the log and findings remain valid.
- **Run ends before night 10:** the night reached is the finding, not a failure.
- **Run-ending desync or crash:** log it, restart the room, continue if time
  remains; the defect becomes a separate bug track.
- **A player drops:** there is no reconnect, so record the drop and restart.
- **Production unhealthy or stale:** stop and reschedule; repairing the deploy is
  not part of this track.
- **Session slips past the planned date:** filenames stay `session-1`; the real
  date lives inside the files.

## Dependencies

- `20261203-down-revive` — complete and merged at `a44a3b2`.
- External: three available siblings, Discord voice, and a 60 minute window.

## Open Questions & Assumptions

- Assumed four players total, including the user.
- Assumed the production URL is the play URL; there is no staging environment.
- Assumed the debrief happens on Discord right after the session and is pasted
  into the findings file.
- Assumed no recording, per NFR-4.

## References

- `conductor/product.md` — fun and social gates, core flows.
- `docs/GDD.md` §2, §4, §6.3 — loop, revive, and stoke intent.
- `README.md` — controls and known limits.
- `conductor/roadmap.md` — RM-1, RM-11, RM-7.
- PR #6 — the shipped revive loop.
