# Review — E2E reliability: reconnect regression test and boss-spec deflake

- Track: 20261209-e2e-reliability-reconnect-boss
- Reviewer: `conductor-reviewer` subagent (read-only), session `ses_da61dc7e6ffeZJjc7rLtTYphiD`
- Diff reviewed: `c6c642c..8e0a084` (merge-base with origin/main → HEAD)
- Date: 2026-12-09
- **Verdict: PASS WITH FINDINGS** (PASS WITH WARNINGS) — no Critical/High findings; PR not blocked.

## Summary

Test-only track: the reconnect regression and its mutation sensitivity are sound as written and no production code changed (NFR-1 verified by diff). The boss deflake is proven for the local stale-image reproduction; its applicability to the CI environment where the flake was originally observed remains a CI confirmation gate (F1).

## Requirements coverage

| ID | Status | Basis |
| --- | --- | --- |
| FR-1 / AC-1 | covered | `tests/e2e/reconnect.spec.ts` — same-seat rejoin, empty `#room-code` asserted pre/post, no manual entry path |
| FR-2 / AC-2 | covered (attested) | phase-1.md mutation log: red under removal of the `withAuthoritativeRoomCode` adoption in `handleWelcome`, green after revert; reviewer confirmed the logic by inspection and empty prod diff |
| FR-3 / AC-3 | partial | Root cause instrumented/proven for the local stale-image (protocol v14) vs checkout codec (v12) mismatch; fix test-side, assertions byte-preserved. CI causation unproven — F1 |
| FR-4 / AC-4 | partial | Boss 7/7 three consecutive runs incl. inside smoke; full smoke green pending CI (pre-existing local audio failure vs stale image) — F1 |
| NFR-1 | covered | Zero production diff vs base |
| NFR-2 | covered | Reuses `createRoom` fixture and `run-smoke.ts` glob; no new harness |
| NFR-3 | partial | `Closes #18` in PR body — process step at PR time |

Reviewer independently ran: `bun check -b` pass, `bun lint` pass, `bun fmt --check` on the three changed test files pass. Mutation re-run and docker smoke were attested from evidence, not re-run (read-only mandate).

## Findings

### F1 (Medium) — Boss root-cause claim is scoped to the local reproduction; fix is inert under CI
`verification/phase-2.md:59-71`. CI builds the smoke image from the checkout (`.github/workflows/ci.yml` docker build), so versions match there and `decodeHitResult`'s retry path is unreachable. The original Gaunt-PR CI flake may have a different cause (e.g. the 5 s poll under load).
**Disposition (fix round 1):** scope the claim in phase-2.md/integrated.md and the PR body — root cause proven locally; the PR's CI docker-smoke run is the confirmation gate for AC-3/AC-4; if boss flakes in CI, reopen pacing investigation. No code change.

### F2 (Medium) — Reconnect spec relies on Playwright default ~5 s timeouts
`tests/e2e/reconnect.spec.ts:22,31,32`. On a loaded docker runner these could flake despite correct app behaviour — the exact class this track removes.
**Disposition (fix round 1):** explicit timeouts consistent with `REJOIN_TIMEOUT_MS` on the `localPlayerId` poll, `#disconnect` visibility, and `opened() > 1` poll; re-run targeted spec.

### F3 (Low) — `sever()` does not clear `active.page`
`tests/e2e/fixtures.ts:59-63`. A second `sever()` would close an already-closed route.
**Disposition (fix round 1):** capture-and-clear before awaiting close.

### F4 (Low) — integrated.md diff stat stale
`verification/integrated.md:12` says 11 files +624/−8; actual vs base is 12 files +672/−8 (delta is integrated.md itself).
**Disposition (fix round 1):** correct the stat to the final diff after F2/F3 edits.

## Review-fix rounds

- Round 1 (complete): F2+F3 code fixes in `65b7b04` (explicit `REJOIN_TIMEOUT_MS` budgets on the three reconnect-spec waits; `sever()` capture-and-clear); F1 scope-correction notes in `890e28e` (phase-2.md + integrated.md); F4 stat correction in `0120751` (12 files, +684/−8 vs base; empty `client/src/app.ts` diff re-confirmed). Fix-round verification: targeted reconnect spec green (10.8 s), `bun check -b`/`bun lint`/`bun fmt --check` green; its `bun run verify` was red only on the two known load flakes in untouched integration files (1561/1563), recorded honestly.
- Post-review branch update: `origin/main` had advanced 24 commits (settings-presets track, protocol v14); merged in `7d02be8` resolving only `conductor/roadmap.md`/`tracks.md` by union (boss.spec auto-merged; diff vs main is exactly the `decodeHitResult` helper). Post-merge primary verification: `bun run verify` green; reconnect spec green (5.6 s) against a fresh merged-checkout server — an initial post-merge red was a stale pre-merge local server (protocol v12) answering the v14 client, not a code defect.

All findings addressed or dispositioned above. Verdict stands: **PASS WITH FINDINGS**, no unresolved Critical/High/Medium code findings; F1 remains an explicit CI confirmation gate on the PR (boss + smoke green on the checkout-built image) rather than a blocking defect.

## Checks

| Command | Result |
| --- | --- |
| `bun check -b` / `bun lint` / `bun fmt --check` (reviewer) | pass |
| `bun run verify` at HEAD (primary, integrated) | pass (intermittent local load flakes disclosed in evidence) |
| `bun run test:e2e -- tests/e2e/reconnect.spec.ts` (primary, HEAD) | pass, 1 passed (6.0 s) |
| Post-merge (`7d02be8`) `bun run verify` + reconnect spec (primary) | pass / pass (5.6 s, fresh merged server on :3000) |
| Mutation re-run / full smoke | attested in phase evidence; CI confirmation pending on PR (F1) |
| Review-fix round 1 (`65b7b04`, `890e28e`, `0120751`) | targeted spec + check/lint/fmt green; verify red only on known flakes |
| Post-merge `origin/main` (`7d02be8`) | `bun run verify` green; reconnect spec green (5.6 s, fresh server) |
| PR CI (run 48261307090, head `b3f5858`) | static/unit/docker pass, deploy skipped; docker smoke step **skipped** (wire-change gate: no `shared/`/`client/`/`server/` changes) — F1 boss-in-CI confirmation not exercised on this PR, remains the gate on the next wire-touching run |
