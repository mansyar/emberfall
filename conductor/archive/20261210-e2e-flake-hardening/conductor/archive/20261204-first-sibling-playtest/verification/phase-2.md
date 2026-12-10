# Phase 2 evidence — Run the Session and Log It

**Session:** 1, 2026-12-04, production build `a44a3b2`, host plus three siblings.
**Outcome:** fire went out (defeat).
**Commit:** `295b499` (`docs(playtest): record the session 1 host report`).

## What was captured

- Header: date, host, participant count, build, URL, outcome.
- Host report verbatim, four points: view too wide, VFX oversized, no restart or
  lobby after the fire is out, aim/shoot/reload feel good.
- P2–P4 non-answers recorded as not asked, satisfying P2.T3.2.

## What was not captured (accepted debt)

- Per-night rows: the host reported after the run, not during it. The table is
  explicitly labelled "not captured" rather than left to imply "not reached".
- The five structured debrief questions for all four players: only the host's
  summary exists.

This is recorded as accepted debt in `review.md` and repeated in
`docs/playtest/session-1/findings.md` ("Gate status"). The fun gate is **not**
measured.

## Verification

| Check | Result |
| --- | --- |
| `bun fmt --check` | exit 0, 168 files formatted |
| Log sections present | header, deploy proof, nights, restarts, drops, host report, debrief slots |
| `git diff --stat` for the phase | 1 file, `docs/playtest/session-1/log.md` |
