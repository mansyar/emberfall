# Review — 20261204-first-sibling-playtest

**Track:** Run the first sibling playtest on the co-op build
**Type:** chore
**Branch:** `chore/20261204-first-sibling-playtest`
**Range:** `a44a3b2..aa54982`
**Date:** 2026-12-04
**Verdict:** BLOCK

## Summary

The track is scope-clean (every path under `docs/playtest/**` or `conductor/**`,
no app code) and its four findings are well-grounded in the code. It blocks on
one High: AC-3 and AC-4 are unmet — the log has no start/end time and no
per-night entry, so the night the fire went out is recorded nowhere — and the
spec grants deviation clauses only where it intends them (AC-4 "none observed",
AC-5 "fewer with the reason", AC-8 "explicitly not needed"), not for these two.
Six Medium and three Low findings are also recorded; all but F1 are fixable in
this docs-only track.

## Verification

| Layer | Command | Result |
| --- | --- | --- |
| Static | `bun run verify` | pass — 146 typecheck files, 168 formatted, builds clean |
| Unit | `bun run test` | pass — 863 tests / 65 files |
| Integration | `bun run test:integration` | pass — 93 tests / 11 files |
| E2E | `bun run test:e2e:smoke` | pass — 6/6 in 2.1 m |
| Smoke | `bun run smoke` | pass — `/health` 200 |
| Coverage | `bun run test:coverage` | 95.33% lines (gate 80%) |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1.T1.1/T1.2 | `log.md` deploy proof | covered |
| FR-2 | P1.T2.1 | `protocol.md` §1–§7 | covered |
| FR-3 | P2.T1.1 | none — duration unknown | partial |
| FR-4 | P2.T2.1/T2.2 | none — nights table empty | missing |
| FR-5 | P2.T3.1/T3.2 | host report; P2–P4 reason stated | partial (AC-5 passes) |
| FR-6 | P3.T1.1 | `findings.md` F1–F4 | covered |
| FR-7 | P3.T2.1/T2.2 | `roadmap.md` RM-12/RM-13; RM-1 dependency | partial |
| FR-8 | P1.T2.2 | `protocol.md` blocker policy | covered |
| NFR-1 | P1.T1 | none | partial |
| NFR-2 | P3.T2 | diff scope | covered |
| NFR-3 | P1.T2.1 | `protocol.md` §7 | covered |
| NFR-4 | P2 | no names, no recordings | covered |
| AC-1 | P1.T1.2 | deploy proof | covered |
| AC-2 | P1.T2.1 | seven sections | covered |
| AC-3 | P2.T1 | start/end absent | missing |
| AC-4 | P2.T2 | no per-night entry | missing |
| AC-5 | P2.T3.2 | "P2–P4 were not asked" | covered |
| AC-6 | P3.T1.1 | findings table | covered |
| AC-7 | P3.T2.1 | roadmap | partial |
| AC-8 | P1.T2.2 | procedure written; no "not needed" line | partial |
| AC-9 | — | diff scope | covered |
| AC-10 | P1.T2.1 | `protocol.md` §7 | covered |

## Findings

### High

**F1 — AC-3/AC-4 unmet; the defeat night is unknown.**
`docs/playtest/session-1/log.md:15-17,45-56`.
Start/End read "not recorded" and the Nights table is blank, labelled "not
captured". Consequently FR-3's 40–60 minute requirement cannot be checked and the
difficulty datum RM-7/RM-11 need (how far four players got) does not exist.
Fix: recover the defeat night and approximate start/end from the host (Discord
timestamps are enough), fill the Header and the Nights row, or amend AC-3/AC-4 in
`spec.md` with the user's explicit agreement. Not silently waivable in `plan.md`.

### Medium

**F2 — Three Phase-3 tasks are checked but absent from their artefact.**
`docs/playtest/session-1/findings.md:1-5`. P3.T1.2, P3.T3.1, and P3.T3.2 name
`findings.md` as the place for the deploy proof, AC table, and session header;
none were there. Fix: added a session header, deploy proof, and AC table.

**F3 — AC-8's "explicitly not needed" was never stated.**
`docs/playtest/session-1/log.md:58-68`. Restarts and Drops were blank rows, which
read as "not captured", not "none". Fix: both tables now say none, with the
reason.

**F4 — AC-7 evidence was anticipatory; RM-1 kept a dangling dependency.**
`conductor/roadmap.md:21` still read `depends_on: RM-2` while no RM-2 exists.
Fix: set to `—`; the completion commit removes the row regardless.

**F5 — F2's fix shape contradicts GDD D04/§5.4 without saying so.**
`docs/playtest/session-1/findings.md:57-59` proposed a follow camera and zoom
while the GDD locks a fixed 1280×720 view. Fix: the finding now states the zoom
supersedes D04/§5.4 and that RM-12 must carry a GDD delta.

**F6 — F2's projectile citation pointed at the enemy renderer.**
`client/src/render/combat.ts:205-224` is the `Enemy` constructor. Fix: cite the
actual projectile visual at `combat.ts:555-570` and
`content/src/weapons.ts:10` (3 px core, `projectileRadius = 3`).

**F7 — NFR-1 (no `DEV_TOOLS` in production) had no evidence.**
`spec.md:67` states it; nothing recorded it. Fix: the deploy proof now records
that `DEV_TOOLS` is unset, the server defaults it off
(`server/src/server.ts:143`), and dev frames are rejected
(`tests/integration/dev-console.test.ts:636`).

### Low

**F8 — VFX scale citation used the defaults block.** `findings.md` cited
`vfx.ts:25-30` (`scaleMin: 1`) for a 0.5–0.9 range. Fixed to the four group
blocks, 0.35–0.9.

**F9 — "grep finds exactly that one control" was false as written.**
`client/src/dev/autocomplete.ts:39` also matches. Fixed to "the only restart
*control*; the dev verb is `DEV_TOOLS`-gated".

**F10 — Phase-1 evidence cited unreachable commits.** `50a0001` and `02aa98a`
were squashed into `56b70d3`. Fixed; the forward reference to this file is now
accurate.

## Plan compliance

- Every phase has Result, Checkpoint, and Evidence; checkpoints `56b70d3`,
  `295b499`, `f15724f` exist; `tasks_done: 9/9` matches nine tasks.
- Files changed stay inside the union of the phases' Touches plus Conductor
  artefacts.
- P3.T1.2/T3.1/T3.2 were checked without their artefact content (F2).

## Out of scope

The findings themselves (F1–F4 in `findings.md`) are product defects for RM-12
and RM-13, not this track's work.

## Debt

- **F1** — accepted only after the host supplies the night and times, or after an
  explicit spec amendment. Recorded here until then.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 1 | 6 | 3 | 9 pending |

## Doc sync

pending
