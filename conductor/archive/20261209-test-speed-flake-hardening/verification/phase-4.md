# Phase 4 Verification — Integrated Verification Under Load

- Track: `20261209-test-speed-flake-hardening`
- Phase: 4 — Integrated Verification Under Load
- Date: 2026-12-09
- Branch: `t3/test-speed-flake-hardening`
- Base / head commit (code under test): `01a3ff02ac70ecc08a81e49c74790318cbbe3e7e`
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | ---: | --- |
| verification | `bun run verify && bun run test:integration && bun run test:coverage` | 0 | verify: 95 files / 1507 unit tests + static + build; integration: 21 files / 153 tests; coverage: 116 files / 1660 tests, 88.18 / 80.19 / 91.45 / 88.11 % (all ≥ 80) |
| gauntlet | 3 rounds × (`bun run verify` + 2 concurrent `bun run test:integration`) | 0 | 3/3 rounds green, zero retries; no FLAKE-2 recurrence |
| loop | `bunx vitest run tests/integration/restart-leave.test.ts` ×10 under concurrent integration load | 0 | 10/10 green, 8 tests each |
| smoke | `bun run test:e2e:smoke` from clean per-worktree tag | 0 | Built `emberfall:e2e-44b15f3f9a77-01a3ff0-841629e517f4`; 8 spec files / 22 tests green on first attempt |

## Acceptance criteria

| ID | Evidence | Status |
| --- | --- | --- |
| AC-1 | 3× gauntlet table in `integrated.md` | pass |
| AC-2 | 10× restart-leave table in `integrated.md` | pass |
| AC-3 | verify unit-only + timings vs baseline in `integrated.md` | pass |
| AC-4 | Clean-tag build + smoke result in `integrated.md`; Phase 3 distinct-tag probe | pass |
| AC-5 | Phase 2 evidence (workflow.md registry/protocol + commands) | pass (by reference) |
| AC-6 | Coverage numbers in `integrated.md` (80 % gate intact) | pass |

## Evidence

Substantive evidence: `conductor/tracks/20261209-test-speed-flake-hardening/verification/integrated.md`.

## Deviations

None. Conditional FLAKE-2 fix did not apply; no `conductor/workflow.md` change.

## Notes

No product or test code changed in this phase; only the two evidence files were added. FLAKE-1 resolved (Phase 1) confirmed by the 10× loop; FLAKE-2 known transient and did not recur in nine full integration runs.

## Primary verification

- Guard: `phase_guard.py --phase 4 --reported-commits a5b1002` — clean tree, squashable; the `integrated.md` state-violation flag is a false positive (explicit Phase 4 Touches evidence file, same class as Phase 2 `workflow.md`), out-of-touches empty, no secret violations.
- Primary independently re-ran `bun run verify && bun run test:integration && bun run test:coverage` on the squashed checkpoint `53e9a52`: exit 0 — 1507 unit tests, 153 integration tests (29.02s), 1660 coverage tests, 88.18/80.19/91.45/88.11% (gate 80 intact).
- Squashed to `53e9a52` (`test(conductor): Record integrated verification for track 'Test speed and flake hardening'`); tree identical to the subagent's verified state.
