# Review: Refactor: server seams, shared constants, thin client entry

- **Track:** `20261208-core-seams`
- **Type:** `refactor`
- **Branch:** `refactor/20261208-core-seams`
- **Range:** `0c333e7..65e045d` (round 1), fix delta `65e045d..HEAD`
- **Date:** `2026-12-09`
- **Verdict:** `PASS`

## Summary

The refactor does what its spec promised, and the moved code is a faithful port: the
reviewer compared the snapshot, join, shot, leave and restart paths against `0c333e7` and
found them identical, including the sender-exclusion rule and the `sockets.size <= 1`
shot guard. All five functional requirements are met with real tests, and
`server/src/server.ts` went from 1422 to 281 lines while `client/src/main.ts` went to 17.

Round 1 returned `PASS WITH FINDINGS`: one Medium (the spec claimed "no pre-existing test
modified", which two source-path retargets made literally false) and four Low findings.
All five were resolved — the spec wording was corrected with the user's approval, the
`audio` export surface was restored, and three artifacts were corrected. The fix delta
passed every configured layer again, so the track is `PASS`.

## Verification

Layers below were recorded at `8c92ef1` in `verification/integrated.md`, reused at
`65e045d` because no application code changed in between, and re-run in full after the
review fixes (see `verification/phase-R1.md`).

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| typecheck | `bun check -b` | pass | 226 files, no errors |
| lint | `bun lint` | pass | clean |
| format | `bun fmt` | pass | 252 files, 0 changed |
| build | `bun run build` | pass | Vite + Bun bundle |
| unit | `bun run test` | pass | 95 files / 1504 tests |
| integration | `bun run test:integration` | pass | 15 files / 133 tests |
| coverage | `bun run test:coverage` | pass | 89.32 / 81.75 / 90.86 / 89.27 vs gate 80 |
| smoke | `bun run smoke` | pass | `/health` 200 |
| e2e | `bun run test:e2e:smoke` | pass | 14 tests |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1.T1 (`shared/src/constants.ts` + five re-export shims) | `tests/unit/shared-contract.test.ts`; `toBe` identity on the shared binding | covered |
| FR-2 | P1.T2 (`shared/src/math.ts`; six call sites) | `tests/unit/shared-contract.test.ts` | covered |
| FR-3 | P3.T1/T2 (`session.ts`, `handlers.ts`; `server.ts` 281 lines) | `tests/unit/server-handlers.test.ts`; integration suites | covered |
| FR-4 | P2.T1/T2 (`server/src/broadcast.ts`; 11 room sends) | `tests/unit/server-broadcast.test.ts` | covered |
| FR-5 | P4.T1/T2 (`client/src/app.ts`; `main.ts` 17 lines) | `tests/unit/client-app.test.ts` | covered |
| NFR-1 | Behaviour preserved; two source-path retargets disclosed | full suite; deviations below | covered (revised wording) |
| NFR-2 | New server modules added to the Vitest allowlist | `bun run test:coverage` | covered |
| NFR-3 | Every configured layer green | integrated.md, phase-R1.md | covered |
| NFR-4 | Additive only; `AudioView` restored to the previous surface | typecheck + suite | covered |
| NFR-5 | No dependency changes | `git diff 0c333e7..HEAD -- package.json bun.lock` empty | covered |
| AC-1 | P1.T1 | `tests/unit/shared-contract.test.ts` (identity + source scan) | covered |
| AC-2 | P1.T1 | same file (range, below, above, inverted, NaN, extrapolation) | covered |
| AC-3 | P2, P3 | 281 lines, no send loop, 8 socket-case tests | covered |
| AC-4 | P4 | `main.ts` 17 lines; import-inert factory; fake join→welcome→snapshot | covered |
| AC-5 | all phases | suite + typecheck + lint + build clean | covered (revised wording) |

## Findings

### Critical

- <none>

### High

- <none>

### Medium

- **F1 — Two pre-existing tests had source paths retargeted, so NFR-1/AC-5 were literally unmet** — `fixed`
  - **File:** `tests/unit/review-round1.test.ts:49` (also `:182`, `:190`; `tests/unit/client-ui-art.test.ts:366`)
  - **What:** Four source-text reads moved from `client/src/main.ts` to `client/src/app.ts`.
  - **Why:** The spec said the existing suite passes "with no pre-existing test modified"; the
    record would have claimed an acceptance criterion the branch did not meet.
  - **Fix:** With the user's approval, NFR-1 and AC-5 were revised to the invariant actually
    enforced (expected text unchanged; paths may follow moved code; retargets recorded),
    with the original wording quoted and marked superseded. Both retargets are recorded under
    Deviations.
  - **Requirement:** NFR-1, AC-5
  - **Test gap:** none — the assertions were never weakened.

### Low

- **F2 — `main.ts`'s `audio` export narrowed to a smaller `AudioView`** — `fixed` (`setMuted`, `setHidden`, `setMusicState` added)
- **F3 — `integrated.md` described geometry.ts as re-exporting `clamp`** — `fixed` (reworded: private copy deleted, no export added)
- **F4 — New `client/src/app.ts` was 1049 lines against the ~300-line guide** — `fixed` (162-line injectable type surface moved to `client/src/app-types.ts`; `app.ts` is 911 lines)
- **F5 — Phase 3/4 evidence cited pre-squash SHAs as head commits** — `fixed` (checkpoints named, pre-squash SHAs labelled)

## Overrides

- <none>

## Plan compliance

Every phase has a Result, Checkpoint and Evidence. All 34 tasks are implemented and
ticked. The diff stays inside the union of the phases' `Touches` with three recorded
deviations: `vitest.config.ts` (Phase 3's edit; Phase 2 already listed the file),
and the two test retargets. Phase 4's Verification line omits `bun run test:integration`
although NFR-3 requires every layer; the integrated verification ran it fresh and it
passed, so the gap was in the plan's command list rather than the evidence. Phase 4
depends on Phase 1 rather than Phase 3, which is correct: the client seam shares only the
shared-package constants.

## Deviations accepted

| File | Why |
| --- | --- |
| `vitest.config.ts` | NFR-2 requires new server modules in the coverage allowlist |
| `tests/unit/client-ui-art.test.ts` | Source path follows the moved weapon-label snippet; assertion unchanged |
| `tests/unit/review-round1.test.ts` | Source path follows three moved snippets; assertions unchanged |

## Out of scope

- Splitting `client/src/render/combat.ts` or `client/src/game/game-types.ts`, converting the
  `server/src/dev.ts` switches to a command table, splitting oversized test files, and
  removing unused exports were deferred by the spec itself.
- `clamp` inverted-range semantics differ from the old `Math.min(Math.max(...))` copies, but
  every call site is constant-bounded and traced to an identical result; `stoke.ts`'s
  negative `remaining` yields 0 under both.
- The new `readyState !== OPEN` skip in `broadcast.ts` cannot drop a frame in practice
  because leave and disconnect delete the socket first.
- `README.md:251-252` describes the CI E2E trigger more narrowly than `ci.yml:76` actually
  fires (any `shared/`, `client/`, or `server/` change). Pre-existing, disclosed in
  `verification/integrated.md`, not changed here.
- `client/src/main.ts`'s `audio` export now has no in-repo consumer; dead-export cleanup was
  deferred.

## Debt

- <none>

## Doc sync

`none` — no product, design, or guideline document describes the internal module layout. Post-review sync on 2026-12-09 found nothing further to update.
The only spec change is the NFR-1/AC-5 wording correction recorded above.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | PASS WITH FINDINGS | 0 | 0 | 1 | 4 | 5 |
