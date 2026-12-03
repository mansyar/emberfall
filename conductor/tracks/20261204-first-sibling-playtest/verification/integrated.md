# Integrated verification — 20261204-first-sibling-playtest

**Branch:** `chore/20261204-first-sibling-playtest`
**Base:** `main` at `a44a3b2`
**Head:** `fe17dd6` plus this file (R2 fixes)
**Date:** 2026-12-04

## Strategy results

| Layer | Command | Result |
| --- | --- | --- |
| Static | `bun run verify` (typecheck, lint, fmt, build) | exit 0 — 146 typecheck files, 168 formatted, client and server builds |
| Unit | `bun run test` (inside verify) | 863 tests, 65 files, all pass |
| Integration | `bun run test:integration` | 93 tests, 11 files, all pass |
| E2E | `bun run test:e2e:smoke` | 6/6 passed in 2.1 m (art on/off, dev console, revive down/revive/summary, revive Help ping, smoke) |
| Smoke | `bun run smoke` | `/health` 200 on port 55887 |
| Coverage | `bun run test:coverage` | 95.33% lines (2,044/2,144); gate is 80% |

No application code changed; the suite is unchanged from the merged revive build
and passes on the same Docker image.

## Acceptance criteria

| AC | Status | Evidence |
| --- | --- | --- |
| AC-1 | pass | `docs/playtest/session-1/log.md` deploy proof: `/health` 200, bundle 254,452 bytes, `Revives` and `Bleedout` true. |
| AC-2 | pass | `protocol.md` sections 1–7. |
| AC-3 | partial — accepted debt | Date, four participants, approximate five minutes, and outcome recorded; clock times were not noted by the host, so start/end are explicitly "not recorded". Debt in `review.md`. |
| AC-4 | pass | Nights 1-4 recorded with the night-4 defeat; fire HP and revive counts are marked "not recorded"; host quotes captured. |
| AC-5 | pass | The log states that P2–P4 were not asked; the host's four-point report is recorded verbatim. |
| AC-6 | pass | `findings.md` F1–F4 each carry a severity and disposition. |
| AC-7 | pass | `roadmap.md`: RM-1 dependency cleared, RM-12/RM-13 added, RM-11 re-pointed. |
| AC-8 | pass | The restart procedure is written; no restart was needed (the run ended in defeat, not a blocker). |
| AC-9 | pass | `git diff --stat main...HEAD` lists only `docs/playtest/**` and `conductor/**`. |
| AC-10 | pass | `protocol.md` §7 states what carries over and what is replaced. |

## Open items carried as accepted debt

1. **AC-3 duration only.** Clock times were not noted; the log records a five-minute estimate, states the limitation, and `review.md` carries the debt.
   The session still produced the findings that matter, but the fun gate is
   unmeasured. `findings.md` says so explicitly.
2. **Replay intent.** The next session should reuse `protocol.md` and fill the
   per-night table and all four debriefs.
3. **Findings promoted to roadmap.** RM-12 (legibility) and RM-13 (end-of-run
   actions) are the actionable outputs of this track.
