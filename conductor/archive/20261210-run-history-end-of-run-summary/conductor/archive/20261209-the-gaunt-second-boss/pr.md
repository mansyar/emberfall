## Summary

Adds the Gaunt as the game's second boss: a content-defined night-7 boss ported onto the existing boss pipeline (spawn warning, standoff movement, phased attacks, enrage, victory payout), with a dedicated sprite, telegraphed cone/circle attacks, and a phase-2 signature attack (`triple_grave`). Killing the Gaunt ends the run in victory on night 7.

## Track

- **ID:** `20261209-the-gaunt-second-boss`
- **Type:** feature
- **Spec:** [`conductor/archive/20261209-the-gaunt-second-boss/spec.md`](conductor/archive/20261209-the-gaunt-second-boss/spec.md)
- **Plan:** [`conductor/archive/20261209-the-gaunt-second-boss/plan.md`](conductor/archive/20261209-the-gaunt-second-boss/plan.md)
- **Review:** [`conductor/archive/20261209-the-gaunt-second-boss/review.md`](conductor/archive/20261209-the-gaunt-second-boss/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Content & Schema | Gaunt content definition, night 7, strict validation | verified | `92b593b` | Sprite interim reuse `enemy.brute` pending Phase 3 |
| 2: Server Sim | Spawn, attacks, phases, victory | verified | `a23c3b7` | Night-10 GDD victory tension resolved per spec FR-11 (recorded in evidence) |
| 3: Protocol & Client | Wire carriage, sprite `actor.gaunt`, telegraphs/HUD | verified | `bd6d8be` | No protocol bump (`PROTOCOL_VERSION` stays 10); sprite `tile_0167` |
| 4: Integration & E2E | Entry fixtures, determinism (AC-13), budgets | verified | `f4f5797` | Snapshot 1270 B; 20 ticks @4P+Gaunt+40 enemies in 9.34 ms |
| R1: Review fixes | F1 per-circle telegraph events, F2 comment | verified | `889bb99` | One bossAttack event per `triple_grave` circle |
| R2: Review fix | F4 synthesis carry-over race | verified | `859ae74` | Marker transfer gated on kind+impact match |

## Requirements

- [x] `FR-1` — Two-boss content definitions + night 7 with strict schema validation (test: `tests/unit/content-bosses.test.ts`)
- [x] `FR-2` — Gaunt spawns night 7 only, after 1 s warning, clear point, outside enemy cap (test: `tests/unit/boss.test.ts`)
- [x] `FR-3` — Boss path reused data-driven; no new protocol types or version bump (snapshot 1270 B)
- [x] `FR-4` — Fire-standoff movement, no aggro/contact damage, server push-out (test: `tests/unit/boss.test.ts`)
- [x] `FR-5` — Cone/circle attacks, post-telegraph shape damage, cooldowns (test: `tests/unit/boss.test.ts`)
- [x] `FR-6` — Phase transition at 60% HP exactly once, stagger + weak point (test: `tests/unit/boss.test.ts`)
- [x] `FR-7` — `triple_grave` locked until phase 2 (test: `tests/unit/boss.test.ts`)
- [x] `FR-8` — Night-7 trash continues; Gaunt spawns no adds (test: `tests/unit/boss.test.ts`)
- [x] `FR-9` — HP scales base/+50%/+100%/+150% by player count (test: `tests/unit/boss.test.ts`)
- [x] `FR-10` — Enrage at 120 s, cooldowns ×0.75 only (test: `tests/unit/boss.test.ts`; e2e enrage-in-stagger)
- [x] `FR-11` — Kill pays once, run ends in victory once (test: `tests/unit/boss.test.ts`; e2e payout cases)
- [x] `FR-12` — Client renders Gaunt, telegraphs in shape+color (≤3 Hz), HUD phase (test: `tests/unit/client-boss.test.ts`; e2e night-7 browser)
- [x] `NFR-3` / `AC-13` — Same-seed replay byte-identical with wall-clock offset (e2e)
- [x] `AC-14` — Suites green at 4 players within 20 Hz budget (integration + e2e smoke)

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| typecheck/lint/format/build | `bun run verify` | pass | `conductor/archive/20261209-the-gaunt-second-boss/verification/integrated.md` |
| unit | `bun run test` | pass (1531 tests) | integrated.md |
| integration | `bun run test:integration` | pass (133 tests) | integrated.md |
| e2e smoke | `bun run test:e2e:smoke` | pass (20 tests / 8 specs) | integrated.md |
| server smoke | `bun run smoke` | pass (`/health` 200) | integrated.md |
| art | `bun run fetch-assets:check` | pass (58 assets) | integrated.md |

## Review

- **Verdict:** `PASS`
- **Rounds:** 3 (round 1 PASS WITH FINDINGS → R1; round 2 delta found F4 → R2; round 3 PASS)
- **Fixed:** 4 findings (F1 Medium, F2/F3 Low, F4 Medium)
- **Accepted/deferred:** 0 (see `review.md`)

## Deviations and risks

- Work landed on branch `t3/c75a1ee4` at the control tower's direction instead of the metadata-named `feat/20261209-the-gaunt-second-boss`; reviewer recorded no substantive issue.
- No media captured in this PR: a faithful capture needs a Docker image rebuild from the final tree plus a long dev-console drive to night 7; the e2e browser suite already drives the real HUD fight. Say the word and a capture can follow.
- Gaunt death ends the run in victory on night 7 per spec FR-11, superseding the GDD's night-10 victory text (tension recorded in Phase 2 evidence).
- Guards: review-fix scope stayed inside recorded Touches; no protocol/version change.

## Follow-ups

- none filed (no debt accepted in review)

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

No migrations or feature flags: revert restores the Warden-only content bundle; the `actor.gaunt` art entry becomes inert once content registration is reverted.
