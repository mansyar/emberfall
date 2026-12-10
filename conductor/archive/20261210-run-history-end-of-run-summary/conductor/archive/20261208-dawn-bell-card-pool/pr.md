## Summary

Completes Emberfall's v1 six-weapon roster and 22-card upgrade pool by shipping **Dawn Bell** (`kind: 'pulse'`, `wireId: 6`) alongside the remaining seven dawn upgrade cards (**Deep Pockets**, **Split Shot**, **Ember Sight**, **Kind Hands**, **Shared Warmth**, **Ember Pact**, and **Second Dawn**). Bumps the binary wire protocol to `PROTOCOL_VERSION = 10` (adding enemy/boss `slowed` status, `bellPulse` broadcasts, player `shield`, zero-byte `aura` flags, and 4-card offers) while keeping the worst-case snapshot at 1,270 bytes.

## Track

- **ID:** `20261208-dawn-bell-card-pool`
- **Type:** `feature`
- **Spec:** [`conductor/archive/20261208-dawn-bell-card-pool/spec.md`](conductor/archive/20261208-dawn-bell-card-pool/spec.md)
- **Plan:** [`conductor/archive/20261208-dawn-bell-card-pool/plan.md`](conductor/archive/20261208-dawn-bell-card-pool/plan.md)
- **Review:** [`conductor/archive/20261208-dawn-bell-card-pool/review.md`](conductor/archive/20261208-dawn-bell-card-pool/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Content Catalog & Shared Loadout Stats | Add `pulse` weapon schema, Dawn Bell (`wireId: 6`), 8 new cards (22 total), and `computeStats` extensions | verified | `921e13e` | Narrowed remote shot-trail alias in `combat-controller.ts` for `'pulse'` |
| 2: Wire Protocol v10 & Codec | Bump `PROTOCOL_VERSION` to 10 (`slowed`, `bellPulse`, `shield`, 4-card offers) | verified | `552ebcc` | Worst-case snapshot: 1,270 bytes (`< 2 KB` target) |
| 3: Server Simulation | Implement Dawn Bell pulse/slow, crit validation ceiling, Kind Hands revive speed + 5 s overshield, Ember Pact clamp, Second Dawn 4-card offers, Dev Console 22-card support | verified | `cefa594` | Wired authoritative snapshot/broadcast fields in `server/src/server.ts` |
| 4: Client Combat, Overshield & Shared Warmth Aura | Wire Dawn Bell cooldown firing & pulse healing, Split Shot per-archetype scaling, Ember Sight crits, overshield absorption, Shared Warmth aura, Ember Pact clamp | verified | `a2079af` | Packed `aura` flag into existing `downed` byte (0 extra wire bytes) |
| 5: Client Visuals, 4-Card Dawn UI, HUD, Audio & Dev Autocomplete | Deliver pulse ring, slowed frost/diamond markers, 80 px aura ring, crit flash/hit-stop, overshield/cooldown HUD, 4-card Dawn overlay (`1`–`4`), Web Audio cues | verified | `fae4158` | All 22 cards auto-discovered by dev autocomplete |
| 6: Wire E2E Smoke & Coverage Verification | Verify protocol v10 across 2 real browser clients and confirm `>= 80%` coverage gate | verified | `45a9551` | 14/14 Playwright E2E tests passed on rebuilt `emberfall:test` |
| R1: Review Fixes | Resolve Round 1 review findings `F1`–`F8` with 13 targeted regression tests | verified | `59c0e46` | Round 2 delta re-review: `PASS` (0 open findings) |

## Requirements

- [x] `FR-1` — `pulse` weapon schema and Dawn Bell (`wireId: 6`) + `w_bell` card (`tests/unit/content.test.ts`)
- [x] `FR-2` — Full 22-card pool (`deep_pockets`, `split_shot`, `ember_sight`, `kind_hands`, `shared_warmth`, `ember_pact`, `second_dawn`) (`tests/unit/content.test.ts`)
- [x] `FR-3` — `computeStats` resolution for pulse, magazine scaling, Split Shot per-archetype scaling, crits, Kind Hands, Shared Warmth, Second Dawn, and HP clamp (`tests/unit/loadout.test.ts`)
- [x] `FR-4` — Wire protocol v10 (`ENEMY_STATUS_FLAG.slowed`, `bellPulse`, `shield`, `aura`, 4-card `OfferMessage`) (`tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts`)
- [x] `FR-5` — Dawn Bell cooldown pulse, area damage, 40% enemy / 20% boss slow for 3 s, and self/ally heal (`tests/unit/phase-3-cards.test.ts`, `tests/integration/phase-3-cards.test.ts`, `tests/unit/client-phase4-cards.test.ts`)
- [x] `FR-6` — `Ember Sight` crits on projectile/cone/chain/pulse direct hits (non-critting Burn DoT) + server hit-validation ceiling (`tests/unit/phase-3-cards.test.ts`, `tests/unit/review-round1.test.ts`)
- [x] `FR-7` — `Kind Hands` additive revive speed + 5 s 25% max-HP overshield for reviver and revived (`tests/unit/phase-3-cards.test.ts`, `tests/unit/client-phase4-cards.test.ts`, `tests/unit/review-round1.test.ts`)
- [x] `FR-8` — `Shared Warmth` +1 HP/s self regen anywhere + stacking +1 HP/s ally aura within 80 px (`tests/unit/client-phase4-cards.test.ts`)
- [x] `FR-9` — `Ember Pact` max-HP clamp (`>= 10`) and current-HP clamp (`tests/unit/loadout.test.ts`, `tests/unit/phase-3-cards.test.ts`)
- [x] `FR-10` — `Second Dawn` 4-card offers and 4-card Dawn UI (`1`–`4`) (`tests/unit/phase-3-cards.test.ts`, `tests/unit/client-phase5-card-pool.test.ts`)
- [x] `FR-11` — Accessible visuals, overshield/cooldown HUD, Web Audio bell chime & crit accent (`tests/unit/client-phase5-card-pool.test.ts`, `tests/unit/review-round1.test.ts`)
- [x] `FR-12` — Dev Console `card` / `loadout` / autocomplete for all 22 cards (`tests/unit/phase-3-cards.test.ts`, `tests/unit/client-phase5-card-pool.test.ts`)
- [x] `NFR-1`..`NFR-4`, `AC-1`..`AC-9` — Snapshot budget 1,270 B, accessible non-color-only markers, `>= 80%` coverage gate met, zero new runtime deps

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | pass | `conductor/archive/20261208-dawn-bell-card-pool/verification/integrated.md` |
| unit & integration | `bun run test` | pass | 91 test files / 1,459 tests passed |
| coverage | `bun run test:coverage` | pass | All `>= 80%` thresholds met (`shared/src` 98.51% / 93.64%, `combat.ts` 94.46% / 90.80%) |
| e2e | `bun run test:e2e:smoke` | pass | 8 specs / 14 Playwright tests on rebuilt `emberfall:test` |
| smoke | `bun run smoke` | pass | `/health` 200 |

## Media

- Dawn Bell HUD cooldown readout and 80 px Shared Warmth aura ring (captured at `59c0e46`):
  ![Dawn Bell HUD and Shared Warmth aura ring](https://github.com/user-attachments/assets/eb6228bd-7863-4441-8f2e-cb53c30daff3)
- Second Dawn 4-card Dawn overlay at 1280×720 with keyboard shortcuts 1–4 (captured at `59c0e46`):
  ![Second Dawn 4-card overlay](https://github.com/user-attachments/assets/16de864e-59fa-4ee6-ae02-06b954147c74)

## Review

- **Verdict:** `PASS`
- **Rounds:** 2
- **Fixed:** 8 findings (`F1`–`F8`)
- **Accepted/deferred:** 0

## Deviations and risks

- Wire protocol bumped from v9 to v10 (`PROTOCOL_VERSION = 10`); older clients are rejected cleanly with `version_mismatch`.
- `Shared Warmth` `aura` flag packed into bit 1 of the existing `SnapshotPlayer.downed` byte so snapshot size stays at 1,270 bytes.

## Follow-ups

- none (holistic balance tuning across the 22-card pool is already tracked in `RM-7`).

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```
