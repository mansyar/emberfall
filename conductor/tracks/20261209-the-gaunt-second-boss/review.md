# Review: The Gaunt: second boss and its night-7 fight

- **Track:** `20261209-the-gaunt-second-boss`
- **Type:** feature
- **Branch:** `t3/c75a1ee4` (metadata.branch names `feat/20261209-the-gaunt-second-boss`; the control tower directed work on the current branch — reviewer found no substantive issue)
- **Range:** `b4ff412..1cbd26f`
- **Date:** 2026-12-09
- **Verdict:** `PASS` (round 3 delta re-review; F1/F2 fixed in R1, F4 fixed in R2, F3 fixed in post-review integrated update)

## Summary

The Gaunt implementation satisfies the spec and plan across Phases 1–4 with all configured checks green on the final tree. No Critical or High findings. One Medium finding (F1): the phase-2 `triple_grave` attack emits a single client event whose telegraph only covers the first of three sequential circles, leaving circles 2–3 dependent on snapshot re-synthesis with a shortened tell — server damage remains correct. Two Low documentation defects (F2 stale comment, F3 misnumbered acceptance sweep in integrated.md). F1 and F2 go to fix Phase R1; F3 is corrected in the post-review integrated-verification update.

## Verification

Checks reused from `verification/integrated.md` at HEAD `1cbd26f` (zero non-conductor code changed since integrated verification ran).

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| typecheck | `bun check -b` | pass | integrated.md (Phase 3 primary, checkpoint bd6d8be) |
| lint | `bun lint` | pass | integrated.md |
| format | `bun fmt --check` | pass | integrated.md |
| build | `bun run build` | pass | integrated.md (Phase 3 primary) |
| test | `bun run test` | pass | integrated.md (1527 tests); reviewer coverage run also green |
| integration | `bun run test:integration` | pass | integrated.md (133 tests, Phase 4 primary) |
| e2e smoke | `bun run test:e2e:smoke` | pass | integrated.md (20 tests / 8 specs, Phase 4 primary) |
| smoke | `bun run smoke` | pass | integrated.md (`/health` 200) |
| art | `bun run fetch-assets:check` | pass | integrated.md (58 assets) |
| coverage | `bun run test:coverage` | pass | reviewer-run: boss.ts 92.54% stmts, nights.ts 91.3%, shared/src 98.52% |

## Requirements

All FR-1–FR-12, NFR-1–NFR-8, AC-1–AC-14 covered per reviewer table, except FR-12/AC-12 `partial` due to F1 (sequential-circle telegraph truncation). Full per-requirement evidence pointers are in the phase evidence files (`verification/phase-1.md` … `phase-4.md`).

## Findings

### Critical

- <none>

### High

- <none>

### Medium

- **F1 — triple_grave circles 2–3 telegraphs truncated on client**
  - **File:** `client/src/game/boss-controller.ts:49-63,168`; `server/src/sim/boss.ts:259-262,505-512`; `client/src/game/boss.ts:231`
  - **What:** Server emits one `bossAttack` event for `triple_grave` anchored to the first circle's impact; the client shows the telegraph only before that impact and clears pending at impact+100ms. Circles 2–3 appear only via mid-join re-synthesis in `noteSnapshot` when pending is null (~200ms tell instead of the 350ms interval), with a race where a late clear can skip a circle.
  - **Why:** FR-12/AC-12 require telegraphed attacks for the phase-2 signature. Server fire damage is correct (3×); the defect is client telegraph/impact scheduling only.
  - **Fix:** Emit one bossAttack event per circle server-side (new attackId each, startedAt = previous impact, impactAt = +intervalMs), so each circle gets a full telegraph through the existing client path.
  - **Requirement:** FR-12, AC-12
  - **Test gap:** Controller/sim test driving all three impacts asserting 3 damages and a visible telegraph in each interval.

### Low

- **F2 — stale WIRE_KIND_FOR_ATTACK comment**
  - **File:** `server/src/sim/boss.ts:36-40`
  - **What:** Comment says Phase 3 replaces the table with real wire kinds; Phase 3 deliberately kept kind reuse (mirrored client-side at `client/src/game/boss.ts:337-345`).
  - **Why:** Misstates the shipped protocol design (no bump; shape disambiguation at `client/src/game/boss.ts:190-191`).
  - **Fix:** Reword comment to state intentional primitive reuse with client mirroring.
  - **Requirement:** none
  - **Test gap:** none

- **F4 — synthesis marker carry-over can swallow the next triple_grave circle (delta re-review, R1-introduced)**
  - **File:** `client/src/game/boss-controller.ts:94-101`
  - **What:** `pushAttack` transfers an applied synthesized (negative-id) marker to ANY incoming real attack while any synthesized entry is queued. The real circle N+1 event arrives exactly at circle N's impact while the synthesized circle-N tell stays queued until impact+100ms; if `applyImpact` resolved the synth first, circle N+1's id is marked applied and silently deals no client damage (telegraph and server fire damage unaffected).
  - **Why:** Mid-join clients intermittently take 0 damage for one circle depending on frame/message ordering. FR-12/AC-12 partial again.
  - **Fix:** Transfer the marker (and drop the synthesized entry) only when the synthesized entry matches the incoming event by attackKind and impactAtMs; never mark a distinct next-circle attack applied. Assigned to Phase R2 (trivial-fix fast path) with the ordering test from the re-review.
  - **Requirement:** FR-12, AC-12
  - **Test gap:** Synthesize via noteSnapshot → applyImpact past impact → pushAttack next circle before prune → assert next id not applied and deals damage.

- **F3 — integrated.md acceptance sweep misnumbered vs spec AC IDs**
  - **File:** `conductor/tracks/20261209-the-gaunt-second-boss/verification/integrated.md:19-34`
  - **What:** Sweep labels do not match spec.md AC-1–AC-14 (e.g. its "AC-9 sprite distinctness" is spec AC-12; spec AC-9 is HP scaling).
  - **Why:** Misdirects traceability audits; phase evidence itself covers the correct criteria.
  - **Fix:** Renumber sweep to spec AC IDs. Disposition: corrected in the post-review integrated-verification update commit.
  - **Requirement:** none
  - **Test gap:** none

## Overrides

- <none>

## Plan compliance

Every phase has Result/Checkpoint/Evidence; no unchecked tasks remain. Recorded deviations re-verified by reviewer (content registration, content-bosses test updates, boss.ts default guard, boss-controller impact SFX, generated art, spawn-only integration fixture). No Touches violations beyond recorded deviations. Branch-name deviation from metadata noted above.

## Out of scope

- Spec prose labels protocol "v7" while current version is later — stale prose, no code impact (reviewer-noted, not a finding).
- Weak-point window opens only on Warden slam (boss.ts:502-503); spec silent, phase-transition weak point applies to both bosses — not a defect.
- Pre-existing client `appliedBossAttacks` growth — unchanged by this diff.

## Debt

- <none accepted; F1/F2 assigned to Phase R1, F3 to post-review doc update>

## Doc sync

`none` — no product/tech-stack/guideline changes needed (all three already describe the Gaunt and boss nights 5/7). Track-evidence fix landed with the review: F3 (integrated.md AC sweep renumbered to spec IDs) in the post-review integrated-verification update.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | PASS WITH FINDINGS | 0 | 0 | 1 | 2 | 0 (R1 appended) |
| 2 | PASS WITH FINDINGS | 0 | 0 | 1 (F4 new) | 1 (F3 carried) | F1, F2 fixed by R1 (889bb99); F4 → R2 |
| 3 | PASS | 0 | 0 | 0 | 0 | F4 fixed by R2 (859ae74); F3 fixed post-review |
