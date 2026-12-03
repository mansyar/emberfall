# Review — 20261204-first-sibling-playtest

**Track:** Run the first sibling playtest on the co-op build
**Type:** chore
**Branch:** `chore/20261204-first-sibling-playtest`
**Range:** `a44a3b2..068424d`
**Date:** 2026-12-04
**Verdict:** PASS WITH FINDINGS (round 3)

## Summary

Round 1 blocked on F1: AC-3 and AC-4 were unmet (no start/end, no per-night
entry). Round 2 re-reviewed the R1 delta and found F2–F10 fixed, AC-4 genuinely
satisfied by the host's night-4 report, but AC-3 still unmet as written while the
fix labelled it "pass (duration only)". It also found an uncommitted acceptance
edit (N1), stale progress counters (N2), a wrong section citation (N3), and a
"fire HP at dawn" contradiction in the defeat row (N4). All were resolved in R2;
round 3 verified the delta as PASS WITH FINDINGS: no High or Medium code defect, AC-3 carried as accepted debt, and four traceability nits (N2 recurrence, N5-N7) corrected in this record.

## Verification

| Layer | Command | Result |
| --- | --- | --- |
| Static | `bun run verify` | pass — 146 typecheck files, 168 formatted, builds clean |
| Unit | `bun run test` | pass — 863 tests / 65 files |
| Integration | `bun run test:integration` | pass — 93 tests / 11 files |
| E2E | `bun run test:e2e:smoke` | pass — 6/6 in 2.1 m |
| Smoke | `bun run smoke` | pass — `/health` 200 |
| Coverage | `bun run test:coverage` | 95.33% lines (gate 80%) |

Round-2 delta checks: `bun fmt --check` pass (168 files), `bun run verify` pass
(863 tests), `git diff --stat main...HEAD` confined to `docs/playtest/**` and
`conductor/**`. The tree was dirty on `verification/integrated.md` (N1); it is
committed in R2.

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1.T1.1/T1.2 | `log.md` deploy proof; `findings.md` copy | covered |
| FR-2 | P1.T2.1 | `protocol.md` §1–§7 | covered |
| FR-3 | P2.T1.1 | `log.md` Header — ~5 minutes, night-4 defeat | partial — recorded, far under the 40–60 min window |
| FR-4 | P2.T2.1/T2.2 | `log.md` Nights 1–4 | partial — revive counts/timestamps not captured |
| FR-5 | P2.T3.1/T3.2 | host report; P2–P4 reason stated | partial (AC-5 passes) |
| FR-6 | P3.T1.1 | `findings.md` F1–F4 | covered |
| FR-7 | P3.T2.1/T2.2 | `roadmap.md` RM-12/RM-13; RM-1 dependency cleared | covered |
| FR-8 | P1.T2.2 | `protocol.md` blocker policy | covered |
| NFR-1 | P1.T1 | deploy proof (DEV_TOOLS off, dev frames rejected) | covered |
| NFR-2 | P3.T2 | diff scope | covered |
| NFR-3 | P1.T2.1 | `protocol.md` §7 | covered |
| NFR-4 | P2 | no names, no recordings | covered |
| AC-1 | P1.T1.2 | deploy proof | covered |
| AC-2 | P1.T2.1 | seven sections | covered |
| AC-3 | P2.T1 | date, participants, ~5 min, outcome; clock times unavailable | partial — accepted debt |
| AC-4 | P2.T2 | nights 1–4; night-4 defeat | covered |
| AC-5 | P2.T3.2 | "P2–P4 were not asked" | covered |
| AC-6 | P3.T1.1 | findings table | covered |
| AC-7 | P3.T2.1 | roadmap | covered |
| AC-8 | P1.T2.2 | procedure written; restarts/drops "none" | covered |
| AC-9 | — | diff scope | covered |
| AC-10 | P1.T2.1 | `protocol.md` §7 | covered |

## Findings

### High

**F1 — AC-3 unmet as written while labelled pass (round 2 residual).**
`docs/playtest/session-1/findings.md:116`, `verification/integrated.md:28`,
`spec.md:78`. Round 1's data gap is closed for AC-4 (night 4 recorded) and for
duration (~5 minutes). Clock times cannot be recovered: the host says they were
not noted. Round 2 correctly rejected declaring AC-3 a pass without a spec
amendment. Fix in R2: mark AC-3 partial in both artefacts and record it as
accepted debt here, since the host's limitation is the cause, not the agent's
omission.

### Medium

**F2 — Three Phase-3 tasks were checked but absent from their artefact.**
Fixed in R1: `findings.md` now carries the session header, deploy proof, and AC
table.

**F3 — AC-8's "explicitly not needed" was never stated.** Fixed in R1: restarts
and drops now say "none" with the reason.

**F4 — RM-1 kept a dangling `depends_on: RM-2`.** Fixed in R1 (`roadmap.md:21`).

**F5 — F2's fix shape contradicted GDD D04/§5.4 silently.** Fixed in R1: the
finding names D04/§5.4 and requires a GDD delta inside RM-12.

**F6 — F2's projectile citation pointed at the enemy renderer.** Fixed in R1:
`combat.ts:555-570`, `weapons.ts:10`.

**F7 — NFR-1 had no evidence.** Fixed in R1: deploy proof records `DEV_TOOLS`
off and the rejecting test.

**N1 — Uncommitted acceptance edit under review (round 2).**
`verification/integrated.md` was modified but uncommitted; the reviewed tree and
the committed tree disagreed. Fixed in R2: committed inside the phase, with the
same AC status as `findings.md`.

**N2 — Progress counters stale after R1 (round 2).**
`metadata.json` read 3/3 phases and 9/9 tasks while the plan had 4 phases and 18
tasks. Fixed in R2: 4/4 and 18/18.

### Low

**F8 — VFX citation used the defaults block.** Fixed in R1: 0.35–0.9 with the
group lines.

**F9 — "grep finds exactly one control" was false.** Fixed in R1: "the only
restart *control*", dev verb named.

**F10 — Phase-1 evidence cited squashed commits.** Fixed in R1: `56b70d3`.

**N3 — AC-4 evidence cited a non-existent "Notes" section.** Fixed in R2:
cites `log.md` § Debrief → Host report.

**N4 — Night 4 recorded "fire HP at dawn" although no dawn occurred.** Fixed in
R2: the cell reads "0 (fire out during the night; no dawn)".

## Plan compliance

- Phases P1, P2, P3, and R1 have Result, Checkpoint, and Evidence; R2 added for
  the round-2 findings.
- Every changed file is inside the union of the phases' Touches.
- R1's task checkboxes match the delta content after the AC-3 correction.

## Out of scope

The findings in `findings.md` are product defects owned by RM-12 (legibility and
VFX scale) and RM-13 (end-of-run restart), not this track's work.

## Debt

- **AC-3 / FR-3 duration** — the run's clock times were not noted by the host;
  the log records an approximate five minutes and the defeat on night 4. Accepted
  because no artefact can recover the times.
- **FR-4 revive counts** — per-night fire HP and revive counts were not captured;
  revisit in session 2 with the same protocol.
- **Social/fun gates** — not measured; the session was ~5 minutes and ended in a
  night-4 defeat. The next session must run the per-night table and all four
  debriefs.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 1 | 6 | 3 | 9 in R1 |
| 2 | BLOCK | 0 | 1 | 2 | 2 | 5 in R2 |
| 3 | PASS WITH FINDINGS | 0 | 0 | 0 | 0 | 5 resolved |

## Doc sync

none — README/GDD untouched by this track; the GDD camera delta is scoped to
RM-12.
