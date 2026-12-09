## Summary

Adds the co-op verb the shipped build was missing: at 0 HP a player becomes a wisp, bleeds out on a server-owned 20 s clock that slows inside the firelight, and can be revived by an ally's held `E` at 50% HP. Survivors get Last Ember while two or more are down, expired wisps spectate until dawn, the all-down wipe still ends the run, and downed players can tap `Q` to call for help. The wire protocol moves to v4.

## Track

- **ID:** `20261203-down-revive`
- **Type:** `feature`
- **Spec:** [`conductor/archive/20261203-down-revive/spec.md`](conductor/archive/20261203-down-revive/spec.md)
- **Plan:** [`conductor/archive/20261203-down-revive/plan.md`](conductor/archive/20261203-down-revive/plan.md)
- **Review:** [`conductor/archive/20261203-down-revive/review.md`](conductor/archive/20261203-down-revive/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Tuning and Wire Protocol v4 | `REVIVE` content and protocol v4 | verified | `c4811f3` | 1,176-byte snapshot budget (+3/player) |
| 2: Server Authority | bleedout, revive grant, ping, dev verb | verified | `c5deb90` | stale-report grace added after primary verification caught a re-down race |
| 3: Client Wisp and Revive Channel | wisp movement, channel, Last Ember | verified | `52ec403` | E-press action leak closed in R1 |
| 4: Client Presentation and Summary | rings, prompts, markers, toast, revives | verified | `4a0ad73` | art-on and `?art=off` |
| 5: Two-Client E2E, Docs, and Handoff | container proof and docs | verified | `aebb7dc` | 6/6 E2E, README/GDD reconciled |
| R1: Review Fixes | 7 findings | verified | `88b627a` | 1 High, 2 Medium, 4 Low |

## Requirements

- [x] `FR-1` — wisp at 40% speed, dim 20 px light, no attack, ignored by enemies — `client/src/game/control.ts`, `client-movement`
- [x] `FR-2` — 20 s server-owned bleedout, half speed in light, broadcast per player — `server/src/sim/world.ts`, `client-revive`
- [x] `FR-3` — held `E` revive, 1.5/1.25/1.0 s by party size, damage interrupt, 75%/s decay — `client-revive`, `world.test.ts`
- [x] `FR-4` — server validates and grants 50% max HP — `tests/integration/revive.test.ts`
- [x] `FR-5` — Last Ember +25% damage, +50% revive speed at 2+ down — `client-revive`, `world.test.ts`
- [x] `FR-6` — spectate at bleedout 0; dawn restores 50% — `client-health`, `client-revive`
- [x] `FR-7` — all-down wipe preserved — `world.test.ts`
- [x] `FR-8` — `Q` Help ping, 2 s cooldown, 3 s TTL, both clients — `revive.test.ts`, `revive.spec.ts`
- [x] `FR-9` — revives in the run summary — `client-revive-ui`, `revive.spec.ts`
- [x] `FR-10` — protocol v4 messages and fields, malformed payloads rejected — `protocol.test.ts`, `snapshot-budget.test.ts`
- [x] `FR-11` — wisp/rings render with existing art and shapes; reduced motion — `client-ui-art`, `client-revive-ui`
- [x] `FR-12` — `dev bleedout <0-20>` — `dev-edits.test.ts`, README
- [x] `NFR-1` — 20 Hz cadence, ≤3 bytes/player growth — snapshot budget 1,176 bytes
- [x] `NFR-2` — server-authoritative bleedout and grant — integration matrix
- [x] `NFR-3` — no new art assets or economy changes
- [x] `NFR-4` — fake timers and deterministic fixtures
- [x] `NFR-5` — text + ring + icon, not color-only
- [x] `AC-1`–`AC-13` — see `verification/integrated.md`

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | pass | 146 files typechecked, 168 formatted, both builds |
| unit | `bun run test` | pass | 65 files / 863 tests |
| integration | `bun run test:integration` | pass | 11 files / 93 tests |
| e2e | `bun run test:e2e:smoke` | pass | 6/6 on `emberfall:test` `sha256:8980e9d0...` |
| coverage | `bun run test:coverage` | pass | 95.28% lines (2,043/2,144) |
| smoke | `bun run smoke` | pass | `/health` 200 |

Full record: [`verification/integrated.md`](conductor/archive/20261203-down-revive/verification/integrated.md).

## Media

Captured against `88b627a` from the container build.

![Downed ally becomes a wisp, is revived by an ally, and the toast confirms it](https://github.com/user-attachments/assets/fa712641-8bdf-48a5-94f9-35b110cc3fcd)

![Reviver toast after the revive](https://github.com/user-attachments/assets/22d9147a-5a12-4ce5-8c9c-a4c041dd6461)

## Review

- **Verdict:** `PASS`
- **Rounds:** 2
- **Fixed:** 7 findings (1 High, 2 Medium, 4 Low)
- **Accepted/deferred:** 0

## Deviations and risks

- **Phase 1 placeholders:** `server.ts` emitted zeroed revive fields and `connection.ts` no-op'd the new events until Phases 2 and 4 wired them.
- **Stale-report grace:** a 1 s server grace absorbs an in-flight down report after a revive or dawn; without it the report re-downed the player and the self-revive guard then stranded them.
- **Presentation substitutions:** `COLOR_COLD_HIGHLIGHT` replaces the non-existent brief color; art-off wisps keep their seat color and use alpha; HUD formatter view types were extracted for formatter stability.
- **Residual Last Ember race:** a shot fired inside the one-snapshot window after a revive can still be rejected because the server's down count updates first. Narrower than the pre-fix always-reject behavior and inherent to a server-owned count.
- **Test level:** the F5 action-gate reorder and F7 contact-down transition are covered by pure-helper tests plus the documented reordering, not a browser `Game` harness.

## Follow-ups

- none; the next roadmap item is RM-1, the first sibling playtest on this build.

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

Protocol v4 requires the client and server to deploy together; there is no stored data migration.
