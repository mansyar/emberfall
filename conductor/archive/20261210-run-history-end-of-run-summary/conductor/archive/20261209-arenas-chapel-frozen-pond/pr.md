## Summary

Adds two new arenas — the Ruined Chapel and the Frozen Pond — alongside the existing Campsite, selectable by the room creator at creation time. The locked arena is carried in protocol v16 welcome/snapshot messages and generalizes the simulation (movement, flow field, spawns, projectile blocking, fire/light, boss entry), with full GDD §13.2 hazards: telegraphed falling debris near chapel pillars and cracking thin ice with slippery movement on the pond.

## Track

- **ID:** `20261209-arenas-chapel-frozen-pond`
- **Type:** `feature`
- **Spec:** [`conductor/archive/20261209-arenas-chapel-frozen-pond/spec.md`](conductor/archive/20261209-arenas-chapel-frozen-pond/spec.md)
- **Plan:** [`conductor/archive/20261209-arenas-chapel-frozen-pond/plan.md`](conductor/archive/20261209-arenas-chapel-frozen-pond/plan.md)
- **Review:** [`conductor/archive/20261209-arenas-chapel-frozen-pond/review.md`](conductor/archive/20261209-arenas-chapel-frozen-pond/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Arena content registry | Chapel/Frozen Pond definitions + registry with campsite fallback | verified | `af5eefd` | Pond ships 6 obstacles (4 boulders + 2 pines); ice sheet is ground dressing |
| 2: Protocol + server generalization + hazards | v16 arenaId wire, sim generalized off `CAMPSITE`, debris/thin-ice simulation | verified | `53d5893` | Protocol bumped 15→16 (spec's "v14→v15" predates shipped v15) |
| 3: Client picker, rendering, telegraphs | Create-form arena picker, snapshot-driven arena, hazard telegraphs, slippery movement | verified | `12dcc5a` | Debris slow factor 0.5; slip via 220ms exponential approach inside open patches only |
| 4: E2E + integrated + doc-sync | Two-client e2e spec, full suites, GDD D23/§13 + README sync | verified | `6fe7830` | Full e2e 28/28 (2 load timeouts on first primary rerun; targeted reruns pass) |
| Review R1 | Fix F1–F6 from round-1 BLOCK review | verified | `2e3c671..8c3d6eb` | Debris anchors moved onto reachable floor beside pillars; coverage gate restored tests-only |

## Requirements

- [x] `FR-1` — Arena registry `{campsite, chapel, pond}` with campsite fallback; campsite byte-identical (test: `tests/unit/content-arenas.test.ts`)
- [x] `FR-2` — Creator-only optional `arenaId` at room creation; unknown/absent → campsite; join ignores it (test: `tests/integration/arenas.test.ts`)
- [x] `FR-3` — Welcome + snapshot carry the locked arena; additive protocol bump (test: `tests/unit/protocol-codec.test.ts`)
- [x] `FR-4` — Simulation generalized to the locked arena everywhere campsite was hardcoded (test: `tests/integration/arenas.test.ts`)
- [x] `FR-5` — Create-form arena picker, default Campsite (test: `tests/unit/client-app.test.ts`, `tests/e2e/arenas.spec.ts`)
- [x] `FR-6` — Client renders/plays on the snapshot arena (test: `tests/unit/client-arena-hazards.test.ts`, e2e)
- [x] `FR-7` — Chapel debris: 18–22s seeded cycle, 3 telegraphed 48px strikes near pillars, 20 dmg + brief slow, caps, boss immune (test: `tests/integration/arenas.test.ts`)
- [x] `FR-8` — Pond thin ice: 3×64px patches, crack 1.5s → open 3s, player 5 dmg/s + slippery inside open patches only, enemy cap, boss immune (test: integration + client unit)
- [x] `FR-9` — Hazard telegraph state in snapshots, client shape+motion rendering (test: codec + client unit + e2e)
- [x] `FR-10` — In-place Restart keeps the arena; new room re-picks (test: integration + e2e)
- [x] `FR-11` — Doc-sync: GDD D23 amended (creator-pick supersedes random), §13/§13.2, README
- [x] `NFR-1..4`, `AC-1..AC-8` — covered per `review.md` requirements table

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| unit/lint/typecheck/build | `bun run verify` | pass (1557 unit tests) | `conductor/archive/20261209-arenas-chapel-frozen-pond/verification/phase-4.md` |
| integration | `bun run test:integration` | pass (177 tests) | `verification/review-r1.md` |
| coverage | `bun run test:coverage` | pass — branches 81.08% (gate 80%) | `verification/review-r1.md` |
| e2e | `bun run test:e2e` | pass (28/28; primary rerun 26/28 with 2 load timeouts, targeted reruns pass; arenas spec 3/3 post-R1) | `verification/phase-4.md`, `verification/review-r1.md` |
| smoke | `bun run smoke` | pass | `verification/phase-4.md` |

## Media

![Arena picker on the create-room form](https://github.com/user-attachments/assets/50b0c98d-12df-4b97-8ea1-85b8228eb8f6)
Create-room form with the new Arena picker (captured at `44e74f1`).

![Chapel run at Night 1](https://github.com/user-attachments/assets/1fa606b3-9319-4772-8ebd-da304fac602a)
Solo chapel room created with the picker set to Ruined Chapel (captured at `44e74f1`); arena identity is server-locked and asserted via snapshot/e2e probes.

## Review

- **Verdict:** `APPROVED` (round 2 delta re-review)
- **Rounds:** 1 fix round (round 1: BLOCK with F1–F6)
- **Fixed:** 6 findings (F1 debris anchors inert inside pillars; F6 coverage gate regression; F2 sentinel contact radius; F3 per-frame redraws; F4 dev `spawnAt` arena; F5 thin-ice fallbacks)
- **Accepted/deferred:** 0 (see `review.md`)

## Deviations and risks

- Protocol bumped **15→16** (spec FR-3 said v14→v15; base already shipped v15). Additive; client and server ship together from this repo.
- Pond obstacle count follows the plan (6: 4 boulders + 2 pines); the ice sheet is ground dressing, not a blocking rect.
- Campsite prop/background dressing index-maps onto chapel/pond obstacles (existing asset pipeline); arena geometry, collision, and identity are data-driven and e2e-asserted. Visual dressing per arena is a possible follow-up, not a blocker.
- E2E under heavy machine load showed timeout flakes (arenas chapel probe, boss Warden); targeted reruns pass consistently. Unrelated pre-existing load sensitivity.

## Follow-ups

- none

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

Reverting restores protocol v15 and campsite-only play; client and server revert together (single repo, no saved-state compatibility concerns — rooms are ephemeral).
