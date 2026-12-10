# Review: Run History and the End-of-Run Summary (RM-19)

- **Track:** `20261210-run-history-end-of-run-summary`
- **Type:** `feature`
- **Branch:** `feat/20261210-run-history-end-of-run-summary`
- **Range:** `f0a9f1881c628878f2a642ec48fd5d7e3ac217c1..c6813da` (code; `ede6926` is a docs-only commit after the reviewed tree)
- **Date:** `2026-12-10`
- **Verdict:** `PASS`

## Summary

The track faithfully implements RM-19: exactly-once transactional run
recording keyed by a server-minted `run_id`, correct damage/downs attribution,
token-scoped capped records with SQL-derived bests, shared-run-safe clear,
completed summaries on both endings, and the lobby Records panel — with the
full check suite green (verify, integration 187/187, coverage above the 80
gate, smoke, E2E 28/28, Docker first-run). Three issues remain, none blocking
data integrity or gameplay: the persisted `runs.version` stores the wire
protocol version (18) instead of the spec's schema version 1 (F1); personal-best
callouts are suppressed on the first run of a page session when the Records
panel was never opened, because the pre-run baseline snapshot is null (F2);
and the client identity storage shape omits the display name FR-2 specifies
(F3, documented deviation). F1/F2 go to review-fix phase R1; F3 is resolved
by a spec amendment at post-review doc sync.

## Verification

Reused from `verification/integrated.md` (tree `c6813da`; zero non-conductor
code changed since, only `conductor/tech-stack.md` at `ede6926`).

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| test | `bun run verify` | pass | `verification/integrated.md` |
| integration | `bun run test:integration` | pass (187/187) | `verification/integrated.md` |
| coverage | `bun run test:coverage` | pass (88.48/80.13/91.19/88.37) | `verification/integrated.md` |
| smoke | `bun run smoke` | pass | `verification/integrated.md` |
| E2E | `bun run test:e2e` | pass (28/28) | `verification/integrated.md` |
| Docker | build + boot + restart + bad-path boot | pass | `verification/phase-6.md` |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P2 | `tests/integration/run-history.test.ts` | covered (store-open sessions) |
| FR-2 | P2, P4 | `run-history.test.ts`, `tests/unit/client-identity.test.ts` | covered except storage shape (F3) |
| FR-3 | P2 | `run-history.test.ts` (exactly-once) | covered |
| FR-4 | P2 | `run-history.test.ts` (row fields) | partial — version value (F1) |
| FR-5 | P1 | `tests/unit/sim-counters.test.ts` | covered |
| FR-6 | P3 | `tests/integration/run-records.test.ts`, store probe | covered |
| FR-7 | P3 | `run-records.test.ts` (shared-run survival) | covered |
| FR-8 | P5 | `tests/unit/client-summary-records.test.ts`, phase-6 manual pass | partial — first-session baseline (F2) |
| FR-9 | P4 | `tests/unit/client-records.test.ts`, phase-6 manual pass | covered |
| FR-10 | P2, P6 | `tests/unit/run-store.test.ts`, Docker boot | covered |
| AC-1 | P2 | phase-2 evidence | covered |
| AC-2 | P2, P6 | phase-2/6 evidence | covered |
| AC-3 | P2 | phase-2 evidence | covered |
| AC-4 | P2 | phase-2 evidence | covered |
| AC-5 | P2 | phase-2 evidence | covered |
| AC-6 | P2 | phase-2 evidence | covered |
| AC-7 | P1 | phase-1 evidence | covered |
| AC-8 | P3 | phase-3 evidence | covered |
| AC-9 | P3 | phase-3 evidence | covered |
| AC-10 | P3, P6 | phase-3/6 evidence | covered |
| AC-11 | P4, P5, P6 | phase-4/5/6 evidence (manual pass) | covered except F2 path |
| AC-12 | P6 | `verification/integrated.md` | covered |

## Findings

### Critical

- <none>

### High

- <none>

### Medium

- **F1 — Persisted `runs.version` writes PROTOCOL_VERSION (18) instead of the spec's schema version 1**
  - **File:** `server/src/session.ts:485`
  - **What:** `recordEndedRun` passes `version: PROTOCOL_VERSION` when inserting the runs row; FR-4 requires `version = 1` (schema version for future migration gating, FR-10).
  - **Why:** Conflates wire-protocol and schema version domains; the stored data contradicts the spec and would mislead a later migration. No runtime break today (nothing reads the column back).
  - **Fix:** Write a named `RUN_RECORD_SCHEMA_VERSION = 1` constant from `server/src/store.ts` instead.
  - **Requirement:** FR-4
  - **Test gap:** `tests/integration/run-history.test.ts` asserts the stored version equals PROTOCOL_VERSION; change expectation to 1 (and update any probe assertions).
  - **Resolution:** fixed in R1 (`2f65b1e`) — `RUN_RECORD_SCHEMA_VERSION = 1` in `server/src/store.ts`, used by the session insert; expectations updated to 1. Confirmed fixed by delta re-review round 2.

- **F2 — Summary callouts silently suppressed on the first run of a page session (null pre-run baseline)**
  - **File:** `client/src/app.ts:858`
  - **What:** `captureRunStartBests` snapshots `runStartBests = lastRecordsBests` before its own fetch; `lastRecordsBests` is null until a records response arrives, and `refresh()` no-ops while the panel is closed (`client/src/ui/records.ts:149`), so the startup socket-open refresh never populates it. `computeRecordCallouts` returns `[]` for a null prior, so a first victory/new best night in the first run after page load (panel never opened) shows no callout, at the end edge or after refinement.
  - **Why:** FR-8/AC-11 require the callout on exactly that most-common path. Unit tests pass priors directly and miss the wiring order; the Phase 6 manual pass masked it by opening the panel first.
  - **Fix:** Adopt the run-start fetch as the baseline when `runStartBests === null`: in `onRecordsResponse`, if the response predates this run's recording (its runs do not contain `currentRunId`), set `runStartBests = message.bests`; if it already contains `currentRunId` (summary-mount refinement race), derive the prior bests from the runs list excluding that row.
  - **Requirement:** FR-8, AC-11
  - **Test gap:** App-level test: welcome with no prior records response, end in victory, expect `First victory!` after the records response refines the summary.
  - **Resolution:** fixed in R1 (`5bcec56`) — baseline adoption in `onRecordsResponse` plus `deriveBestsExcluding` in `records.ts`, with app-level regressions for both branches. Confirmed fixed by delta re-review round 2.

### Low

- **F3 — Stored client identity is `{token}` only, not FR-2's `{token, name}`**
  - **File:** `client/src/settings/identity.ts:68`
  - **What:** `storeIdentityToken` persists only the token; FR-2/P4.T1.1 specify `{token, name}`. Phase 4 documented this as a deliberate deviation (name lives in the lobby form and is sent at every join).
  - **Why:** No functional impact today; the persisted shape diverges from spec/plan text.
  - **Fix:** Amend spec.md FR-2 (and plan P4.T1.1) to record token-only storage as intentional — resolved at post-review doc sync; no code change.
  - **Requirement:** FR-2
  - **Test gap:** none (shape stays).

## Overrides

- <none>

## Plan compliance

Every phase has Result/Checkpoint/Evidence; tasks P4.T1.1–P6.T2.1 were
implemented and verified (`verification/phase-4.md` … `phase-6.md`) but their
plan checkboxes were never ticked — ticked by the primary in the review
commit. P4.T1.1's tick reflects the token-only storage deviation recorded as
F3. P2.T1.1's "`version = 1` rows" was not followed (F1). Per-phase diffs
match plan task boundaries; reported deviations are recorded in the phase
evidence files. The Phase 6 fix commits (`79e1f73`, `886adb7`, `e41d4e6`,
`8d53698`) address defects found by verification.

## Out of scope

- Token spoofing under the local trust model (accepted, documented).
- Dev-console restart staying unrecorded (by design).
- `server/src/store.ts` outside Vitest coverage include (Bun subprocess probe substitutes).

## Debt

- **F3** — resolved at post-review doc sync (2026-12-10): spec FR-2 amended to
  record token-only identity storage as intentional (the plan's P4.T1.1 text is
  superseded by that amendment). Reason: deliberate Phase 4 deviation, zero
  functional impact.

## Doc sync

`updated` — 2026-12-10: spec FR-2 amended for F3 (token-only identity
storage); `conductor/tech-stack.md` was already synchronized pre-review
(`ede6926`, `DATABASE_PATH` correction). No product/guideline changes.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | PASS WITH FINDINGS | 0 | 0 | 2 | 1 | 0 |
| 2 | PASS | 0 | 0 | 0 | 1 | F1, F2 confirmed fixed (delta re-review); F3 resolved via spec amendment |
