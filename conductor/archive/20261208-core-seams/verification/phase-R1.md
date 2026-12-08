# Phase R1: Review Fixes

- **Track:** 20261208-core-seams
- **Date:** 2026-12-09
- **Range:** `65e045d..HEAD` (fix commit)
- **Result:** verified

Fixes for review round 1, executed on the primary agent under the trivial-fix fast path
(two code findings in two files) plus three artifact corrections. No behaviour moved.

## Findings resolved

| ID | Sev | Fix applied |
| --- | --- | --- |
| F1 | Medium | `spec.md` NFR-1 and AC-5 revised to the invariant actually enforced: a pre-existing assertion's expected text may not change, but a source path may follow moved code, and each retarget must be recorded as a deviation. The original wording is quoted and marked superseded inside NFR-1 so the change is auditable. Both retargets are recorded as accepted deviations in `review.md`. |
| F2 | Low | `AudioView` in `client/src/app-types.ts` widened with `setMuted`, `setHidden`, and `setMusicState`, restoring the `AudioEngine` surface `main.ts` exported before the split. |
| F3 | Low | `verification/integrated.md` reworded: `shared/src/geometry.ts` imports `clamp` from `./math` and its private copy was deleted; no export was added there. |
| F4 | Low | The 162-line injectable type surface moved to `client/src/app-types.ts` (181 lines) and is re-exported from `client/src/app.ts`, which is now 911 lines. `createApp`, `main.ts`, and every runtime path are unchanged. |
| F5 | Low | `verification/phase-3.md` and `phase-4.md` now name the squash checkpoints (`b4c8feb`, `8c92ef1`) as the head commits and label the pre-squash SHAs as such. |

## Checks

| Layer | Command | Exit | Result |
| --- | --- | --- | --- |
| Types | `bun check -b` | 0 | No type errors in 226 files |
| Lint | `bun lint` | 0 | Clean, no warnings |
| Format | `bun fmt` | 0 | 252 files formatted, 0 changed on re-run |
| Build | `bun run build` | 0 | Vite client + Bun bundle (same pre-existing Pixi warning) |
| Unit | `bun run test` | 0 | 95 files / 1504 tests |
| Integration | `bun run test:integration` | 0 | 15 files / 133 tests |
| Smoke | `bun run smoke` | 0 | `/health` 200 on port 60154 |
| E2E | `bun run test:e2e:smoke` | 0 | 14 tests: art 2, audio 2, boss 1, dev-console 1, restart 3, revive 2, smoke 1, stoke 2 |

## Notes

- The extraction is declaration-only: `app-types.ts` imports types and exports interfaces
  and `Pick` aliases; nothing in it runs. `client-app.test.ts` still constructs fakes
  against the same names because `app.ts` re-exports them.
- The first splice attempt corrupted `client/src/app.ts` line endings and was discarded
  with `git checkout HEAD -- client/src/app.ts` before any commit; the retry wrote the
  file through a checked script that asserts the block markers. No corrupted content ever
  reached the branch.
- `bun fmt` normalised the two edited files; re-running it reports zero changes.
