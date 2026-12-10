# chore(playtest): run the first sibling playtest and record its findings

## Summary

The first real four-player session on the production co-op build happened, and
this track records it: the facilitator protocol, the session log, a
severity-ranked findings report, and the roadmap changes the findings justify.
Documentation only — no app code, no runtime change.

The session ran about five minutes and ended in defeat on night 4. The host
reported four things, two of them High: the view is too wide for the character
and bullet size, and after the fire goes out there is no way to restart or
return to the lobby without reloading the page. Aiming, shooting, and reload
feel good.

## Track

- [Spec](./spec.md)
- [Plan](./plan.md)
- [Review](./review.md)

## What happened

| Phase | Result | Checkpoint | Notes |
| --- | --- | --- | --- |
| 1. Readiness pack and deploy proof | verified | `56b70d3` | Protocol with setup, script, controls, known issues, restart rules, debrief, and log template; production probe: `/health` 200, bundle markers present |
| 2. Run the session and log it | verified | `295b499` | Host report recorded verbatim; nights 1–4 captured, night-4 defeat; P2–P4 not asked (reason stated) |
| 3. Findings and roadmap deltas | verified | `f15724f` | F1–F4 ranked with dispositions; RM-12 and RM-13 added; RM-11 re-pointed |
| R1. Review fixes | verified | `0feea7e` | Findings header, deploy proof, AC table, citations, roadmap dependency, and evidence commit ids |
| R2. Round-2 review fixes | verified | `fe17dd6` | AC-3 settled as accepted debt in every artefact, progress counters, log citations |

## Requirements

- [x] FR-1 — production deploy proven (`/health` 200, bundle carries the revive loop)
- [x] FR-2 — seven-section facilitator protocol
- [x] FR-3 — one session ran (partial: ~5 minutes, under the 40–60 minute window; recorded)
- [x] FR-4 — per-night outcomes recorded for nights 1–4 (partial: revive counts not captured)
- [x] FR-5 — debrief captured (P2–P4 not asked, reason stated)
- [x] FR-6 — findings ranked with dispositions
- [x] FR-7 — roadmap deltas applied
- [x] FR-8 — blocker policy written
- [x] NFR-1 — no `DEV_TOOLS` in production (server default off; rejecting test cited)
- [x] NFR-2 — no app code changed
- [x] NFR-3 — protocol reusable
- [x] NFR-4 — first names only

- [x] AC-1 – AC-2, AC-4 – AC-10
- [ ] AC-3 — partial, accepted debt: start/end clock times were not noted by the host; the log records the date, four participants, ~5 minutes, and the outcome

## Verification

| Layer | Command | Result |
| --- | --- | --- |
| Static | `bun run verify` | pass — 146 typecheck files, 168 formatted, client + server builds |
| Unit | `bun run test` | pass — 863 tests / 65 files |
| Integration | `bun run test:integration` | pass — 93 tests / 11 files |
| E2E | `bun run test:e2e:smoke` | pass — 6/6 in 2.1 m (branch had no runnable change after this run) |
| Smoke | `bun run smoke` | pass — `/health` 200 |
| Coverage | `bun run test:coverage` | 95.28% lines (gate 80%) |
| Links | relative-link check | pass — all links resolve |

## Media

None — text-only track; no UI or runtime change to capture.

## Review

- Verdict: **PASS WITH FINDINGS**, 3 rounds (2 BLOCK, then PASS WITH FINDINGS).
- Fixed: 14 findings across R1 and R2 (AC capture, evidence tables, citations, counters, roadmap).
- Debt: AC-3 clock times (host could not supply), FR-4 revive counts, and both product gates (session was too short and ended in defeat). Recorded in `review.md`.

## Deviations and risks

- The host could not supply clock times, so AC-3 is carried as accepted debt rather than invented.
- The session was about five minutes, so the fun and social gates are **not measured**. This is a first-contact read, not a difficulty verdict.
- The four findings are the main difficulty/UX signal: night 4 defeat and the camera scale matter for RM-7 and RM-11.

## Follow-ups

- RM-12 — legibility: follow camera, player scale, and VFX scale (includes the GDD D04/§5.4 delta).
- RM-13 — end-of-run restart and return-to-lobby actions.
- Session 2 — rerun with the same protocol and capture the per-night table, revive counts, and all four debriefs.

## Rollback

Docs-only. Revert the merge commit; nothing in the running game changes.
