# Phase 3 evidence — Findings and Roadmap Deltas

**Commit:** `f15724f` (`docs(playtest): rank session 1 findings and update the roadmap`).

## Findings

`docs/playtest/session-1/findings.md` ranks four items and cites the code location
behind each:

| ID | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| F1 | High | Defeat screen has no restart or lobby control (`client/index.html:123-128`; only `#victory-restart` exists, `client/src/main.ts:238`). | RM-13 |
| F2 | High | View too wide; player is 12 px in a 1280×720 space (`client/src/game/constants.ts:10-14`). | RM-12 |
| F3 | Medium | VFX out of scale: burst ring to 26 px radius vs a 6 px player (`client/src/render/playfield.ts:281,137`). | RM-12 scale pass |
| F4 | — | Aim, fire, and reload feel good. | Keep; no retune in RM-12 |

## Roadmap

`conductor/roadmap.md` now has `next-rm-id: 14`, RM-12 (legibility) and RM-13
(end-of-run actions) at the top of Now, and RM-11 depends on both. RM-1 is left
for the completion commit to remove.

## Verification

| Check | Result |
| --- | --- |
| `bun fmt --check` | exit 0, 168 files formatted |
| Findings severity + disposition per item | yes (table above) |
| Roadmap rows added, `next-rm-id` bumped | RM-12, RM-13; 12 → 14 |
| Diff scope | `docs/playtest/session-1/findings.md`, `conductor/roadmap.md` only |
| No app code changed | `git diff --name-only main...HEAD` shows docs and conductor paths only |
