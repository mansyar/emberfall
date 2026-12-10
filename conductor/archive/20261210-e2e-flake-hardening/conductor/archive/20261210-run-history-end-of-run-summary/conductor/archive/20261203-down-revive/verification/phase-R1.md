# Phase R1 verification — Review Fixes

Track: `20261203-down-revive`
Phase: R1 — Review Fixes (round 1)
Branch: `feat/20261203-down-revive`
Phase base: `6831740d029af245773570033022a9b468f9fc81`
Verified HEAD: `88b627a` (the task commits named below were squashed)

## Commands

| # | Command | Exit | Notes |
|---|---|---|---|
| 1 | `bun run verify` | 0 | 146 files typecheck, oxlint, 168 files fmt check, 65 test files / **863 tests** (from 857), client + server build |
| 2 | `bun run test:integration` | 0 | 11 files / 93 tests |
| 3 | `bun run test:e2e:smoke` | not run | Deliberately skipped per the brief: app changes make `emberfall:test` stale. The primary rebuilds and runs it after this commit. |

## Findings

| ID | Fix | Commit | Test evidence |
|---|---|---|---|
| F1 | `acceptHit` lifts the damage ceiling by `world.revive.lastEmberDamagePct` only when `downedCount >= 2`; otherwise the existing `stats.damage * outsideLightDamageMultiplier` cap stands. | `258d8d5` | `world.test.ts` › `acceptHit Last Ember ceiling`: a 3-player room with 2 down accepts 1.25x inside and 1.25x outside (Night Eyes); with 1 down both are rejected with `reason: 'damage'`. |
| F2 | `stepRevive` decays `dt * releaseDecayPerSecond * (durationMs / 1000)`, i.e. 75% of the bar per second. | `6129ea4` | `client-revive.test.ts`: 1,500 ms bar 1,000 → 550 over 400 ms; new 1,250 ms case 1,000 → 625; damage/out-of-range cases corrected to 775. |
| F3 | Extracted `helpPingRemainingMs(untilMs, nowMs)` and used it in `updateHelpPing` (clear at exactly 0). | `6129ea4` | `client-revive.test.ts` › `helpPingRemainingMs`: positive, exactly 0, past 0. E2E comment now names the unit test instead of claiming integration coverage. |
| F4 | `onReviveBurst` skips the toast when `message.targetId === playerId`; the burst visual still runs for the target. | `d678dee` | `revive.spec.ts` now asserts Aria's toast matches `/Bram revived you — \d+ HP/` (HP ≥ 50 check kept). E2E not run this phase (see command 3). |
| F5 | `simulate` advances `stepRevive` before computing `blocked`, so the E-press frame's target blocks fire/dash; channel math unchanged. | `6129ea4` | No unit harness for `Game` (vitest runs in node; `Game`'s field initialisers need `window`/`matchMedia`). Documented by the ordering comment in `simulate`; not faked. |
| F6 | Added `forceDown(state, bleedoutMs)` (hp 0, downed, bleedout, `reviveGraceUntilMs = 0`) and used it in `down`, `bleedout > 0`, and `hp 0`; also the `set <target> hp 0` branch that shares the same direct-down pattern. | `258d8d5` | `dev-edits.test.ts` › `clears the post-revive grace so a dev down sticks`: real `revivePlayer` grant arms the grace, then each of `down`, `bleedout 5`, `hp 0` leaves the player down with grace 0. |
| F7 | `handleEnemyContact` captures `wasDowned` and arms `REVIVE.bleedoutMs` via `bleedoutOnDown` on the alive → downed edge before assigning `this.health`. | `6129ea4` | `client-revive.test.ts` › `bleedoutOnDown`: arms only on the alive → downed edge. No `Game` harness (same reason as F5). |

## Files changed

- `server/src/sim/world.ts` — Last Ember damage ceiling (F1).
- `server/src/dev.ts` — `forceDown` helper and four direct-down branches (F6).
- `client/src/game/revive.ts` — decay rate (F2), `helpPingRemainingMs` (F3), `bleedoutOnDown` (F7).
- `client/src/game/game.ts` — channel-before-gate ordering (F5), help TTL helper (F3), contact-down arm (F7).
- `client/src/main.ts` — target keeps the personal revive toast (F4).
- `tests/unit/world.test.ts` — F1 cases.
- `tests/unit/client-revive.test.ts` — F2/F3/F7 cases and corrected F2 expectations.
- `tests/unit/dev-edits.test.ts` — F6 case.
- `tests/e2e/revive.spec.ts` — F4 toast assertion and F3 comment correction.

## Deviations

- `server/src/dev.ts` also routes `set <target> hp 0` through `forceDown`. The brief listed three branches, but this fourth branch had the identical direct-down/grace-leak pattern; outputs are unchanged.
- F5 and F7 could not be unit-tested through `Game`: the vitest environment is node and `Game` needs browser globals at construction. F7's transition logic was extracted into a pure helper and tested; F5 is covered by the reordered code and its inline comment.

## Notes

- The task commits `258d8d5`, `6129ea4`, and `d678dee` were squashed into
  `88b627a` at phase acceptance; the per-fix table keeps them as the original
  task commits.
- `verification/phase-5.md` still overclaims that integration covers the Help TTL; per the brief the primary corrects it. The E2E comment in `revive.spec.ts` now names the unit test.
- The `tests/unit/world.test.ts` F1 cases use `statsFor` with one Night Eyes stack so the outside-light multiplier is distinct from the inside cap; both cap paths are asserted.
- E2E is expected to pass unchanged except the tightened toast regex; the docker image must be rebuilt first.

## Primary verification

| Check | Command | Result |
|---|---|---|
| Working tree | `git status --porcelain` | Only `.conductor/` and this evidence file. |
| Commits | `git log --oneline 6831740..HEAD` | Exactly `258d8d5`, `6129ea4`, `d678dee`; 9 files, all in Touches. |
| Phase gate | `bun run verify` | Exit 0: 146 typecheck files, lint, 168 formatted, 65 files / 863 tests, client + server builds. |
| Integration | `bun run test:integration` | Exit 0: 11 files / 93 tests. |
| Container E2E | `docker build -t emberfall:test .` then `bun run test:e2e:smoke` | Exit 0; image `sha256:8980e9d02dd386ac7aee207e327f0935aaa9e94060f5709293389b57a16d8e1c`; 6 passed in 1.9 m including both `revive.spec.ts` cases with the tightened toast. |
| F1 | Diff read of `acceptHit`; `world.test.ts` | Server lifts the cap by `lastEmberDamagePct` only at `downedCount >= 2`; accept/reject tests for 2-down and 1-down pass. |
| F2 | Diff read of `stepRevive`; `client-revive.test.ts` | Decay is `dt * 0.75 * durationMs/1000`; 1,500 ms → 550 and 1,250 ms → 625 over 400 ms. |
| F3 | Diff read of `helpPingRemainingMs`/`updateHelpPing`; unit test | Positive, exactly 0, past 0; `updateHelpPing` clears at 0. |
| F4 | Diff read of `onReviveBurst`; E2E | Target skips the burst toast; Aria's toast matched `/Bram revived you — \d+ HP/` in the rebuilt-image run. |
| F5 | Diff read of `simulate` ordering | `stepRevive` runs before `blocked`; no unit harness (documented). |
| F6 | Diff read of `forceDown`; `dev-edits.test.ts` | `down`, `bleedout > 0`, `hp 0`, and `set hp 0` clear the grace; test exercises all three commands after a real grant. |
| F7 | Diff read of `bleedoutOnDown`/`handleEnemyContact`; unit test | Arms `REVIVE.bleedoutMs` only on alive → downed. |

Accepted deviations: the fourth direct-down branch (`set <target> hp 0`) also
uses `forceDown` (same leak, outputs unchanged); F5 and F7 have no `Game`
harness in the node test environment, so F7's edge logic was extracted and
tested as a pure helper and F5 is covered by the reordering plus comment.

### E2E output (rebuilt image)

```text
$ bun run tests/e2e/run-smoke.ts

Running 6 tests using 1 worker

  ok 1 tests\e2e\art.spec.ts:51:1 › art on: two clients load the manifest, actor and world textures, and the HUD (8.5s)
  ok 2 tests\e2e\art.spec.ts:108:1 › art off: two clients request no playfield art and still render the HUD (3.8s)
  ok 3 tests\e2e\dev-console.spec.ts:16:1 › two clients see a forced night, a forced spawn, and dawn from the dev console (31.4s)
  ok 4 tests\e2e\revive.spec.ts:82:1 › a downed player is revived by an ally and the summary counts the revive (25.7s)
  ok 5 tests\e2e\revive.spec.ts:196:1 › a downed player Help ping reaches both clients (10.8s)
  ok 6 tests\e2e\smoke.spec.ts:82:1 › two players share a room, see each other move, kill the same Shade, and see a downed teammate (29.5s)

  6 passed (1.9m)
```
