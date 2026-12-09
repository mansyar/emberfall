# Review: Arenas — Chapel and Frozen Pond with per-run selection

- **Track:** `20261209-arenas-chapel-frozen-pond`
- **Type:** `feature`
- **Branch:** `t3/arenas-chapel-frozen-pond`
- **Range:** `6c35fa25faa0ecd6173b408078eb7c9fab33a628..e62de86` (HEAD; range-top state commit `e62de86` carries only plan/metadata/evidence, last code checkpoint `6fe7830`)
- **Date:** `2026-12-10`
- **Verdict:** `APPROVED`

## Summary

The track is structurally sound — arena registry/content (P1), protocol v16 + room-locked
arena + server hazards (P2), client picker/rendering/slippery (P3), and the two-client e2e +
doc-sync (P4) all landed with passing per-phase verification. One High defect blocks: chapel
debris anchors are pillar centres *inside* the pillar obstacles, so no legitimately positioned
player or enemy can ever be inside the 24px strike radius — FR-7 is inert in real play, masked
by an AC-4 test that teleports entities into the obstacle interior every tick. Two Medium
issues follow (hazard contact radius double-counted on the client; hazard telegraphs fully
redrawn every frame), two Low issues (dev-console `spawnAt` still validates against campsite
obstacles; practically-unreachable thin-ice anchor fallbacks), and the branch-coverage gate
regressed below 80% on this track's new branches (baseline at base passes — see F6).

## Verification

Primary-run at HEAD `e62de86` (checkpoints through `6fe7830`):

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| test | `bun run verify` (unit 1540) | pass | `verification/phase-4.md` Primary verification |
| integration | `bun run test:integration` (174) | pass | `verification/phase-4.md` |
| e2e | `bun run test:e2e` | pass with noted load flakes (26/28 full; 2 targeted reruns pass) | `verification/phase-4.md` |
| smoke | `bun run smoke` | pass | `verification/phase-4.md` |
| coverage | `bun run test:coverage` | pass — **branches 81.08%** (2388/2945; 1734 tests) after R1 (round 1: 79.62% FAIL, F6) | `verification/review-r1.md` |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1 | `tests/unit/content-arenas.test.ts` | covered |
| FR-2 | P2 | `tests/integration/arenas.test.ts` | covered |
| FR-3 | P2 | `tests/unit/protocol-codec.test.ts`, `tests/unit/protocol-messages.test.ts`, integration | covered |
| FR-4 | P2/P3 | `tests/integration/arenas.test.ts` | covered |
| FR-5 | P3 | `tests/unit/client-app.test.ts`, `tests/e2e/arenas.spec.ts` | covered |
| FR-6 | P3 | `tests/unit/client-arena-hazards.test.ts`, e2e | covered |
| FR-7 | P2 | `tests/integration/arenas.test.ts` (teleport placement) | **partial — F1** |
| FR-8 | P2/P3 | integration + `tests/unit/client-arena-hazards.test.ts` | covered |
| FR-9 | P2/P3 | protocol-codec + client-arena-hazards + e2e | covered |
| FR-10 | P2/P4 | integration + e2e (restart-keeps-chapel) | covered |
| FR-11 | P4 | `docs/GDD.md`, `README.md` | covered |
| NFR-1..4 | P1/P2 | content tests + integration | covered |
| AC-1 | P1 | `tests/unit/content-arenas.test.ts` | covered |
| AC-2 | P2 | integration | covered |
| AC-3 | P2 | codec/messages unit + integration | covered |
| AC-4 | P2 | integration (teleport placement) | **partial — F1** |
| AC-5 | P2/P3 | integration + client unit | covered |
| AC-6 | P3/P4 | e2e | covered |
| AC-7 | P2/P4 | integration + e2e | covered |
| AC-8 | P4 | GDD/README | covered |

## Findings

### F1 — High — Debris anchors inside pillars make FR-7 inert (`server/src/sim/hazards.ts:80-86`)

Anchors are pillar centres; strikes only hit within 24px (`hazards.ts:189,207`). Pillar
centres lie inside the 48×48 obstacle rects, so collision-resolved entities stay ≥30px
(player, radius 6) / ≥32–38px (enemies, radii 8–14) from the centre — nothing legitimate is
ever struck. The AC-4 test masks this by teleporting player/enemy/boss onto the anchor and
resetting into the obstacle every tick (`tests/integration/arenas.test.ts:326-353`). GDD §13.2
describes strikes "near pillars" — reachable floor beside pillars.

**Fix:** offset each anchor from its pillar centre toward the fire by pillar half-width + 12px
(36px from centre; reachable band hugging the fire-side face), keeping radius 24px, 20 damage,
1.5s telegraph. Rewrite the AC-4 placement to collision-reachable spots beside the pillar
(face-hugging points resolved/stable under `resolveCircleObstacles`) and add a negative case
just outside the 24px circle.

### F2 — Medium — Client double-counts hazard contact radius (`client/src/game/health.ts:39-48`, `game.ts:564-565`)

Server hazard contacts use plain centre distance (debris ≤24px, thin ice ≤32px), but the
client rechecks with `contact.radius + PLAYER_RADIUS_PX`, and `handleEnemyContact` forwards
sentinel `enemyId 0` hazard contacts through the same path. A player 24–30px (debris) or
32–38px (thin ice) from the anchor — visibly outside the drawn circle — still takes damage.

**Fix:** in `Game.handleEnemyContact`, special-case `enemyId === 0` with effective radius
`Math.max(0, message.radius - PLAYER_RADIUS_PX)`; enemy contacts unchanged. Add a unit test
(sentinel contact at radius+3 → no damage; at exactly radius → damage).

### F3 — Medium — Hazard telegraphs fully redrawn every frame (`client/src/game/presentation.ts:193-211`)

`updateHazardVisuals` runs per frame and unconditionally clears/redraws up to 3 Pixi Graphics,
while `latestHazards` only changes on snapshot arrival and `phaseRemainingMs` is not
interpolated — identical geometry rebuilt 60×/s. The comment claims smooth motion the code
doesn't deliver.

**Fix:** cache last drawn hazard fields per pooled visual and skip redraw when unchanged
(or interpolate remaining time so redraws are justified). Add a unit test (same hazard applied
twice → no redraw / params-equality helper).

### F4 — Low — Dev-console `spawnAt` validates against campsite (`server/src/dev.ts:1191-1198`)

`spawnAt` (and extent clamps at 921-923/1489) use `CAMPSITE` regardless of the room's locked
arena; on chapel/pond it can accept spawns inside pillars/boulders or reject open floor.
Extents are harmless (all arenas 1280×720); obstacle lists differ.

**Fix:** resolve via `arenaById(world.arenaId)` for clamps and the blocked check. Add a
dev-console test (spawn inside a chapel pillar rejected in a chapel room; campsite-obstacle-only
spot accepted there).

### F5 — Low — Unreachable thin-ice anchor fallbacks (`server/src/sim/hazards.ts:117-137`)

The 200-attempt rejection loop essentially always succeeds, making the grid scan and the
arena-centre return dead branches; the centre return would also violate the ≥160px-from-fire
invariant. Dead branches also feed F6.

**Fix:** keep bounded rejection + grid scan; replace the centre return with a loud invariant
failure (throw) if no valid anchor exists. Add a unit test with a stub RNG forcing all
rejection samples invalid, asserting the grid fallback anchor is ≥160px from fire and outside
obstacles.

### F6 — High — Branch-coverage gate regressed below 80% (primary baseline comparison)

`bun run test:coverage` at HEAD: all 1714 tests pass, branches **79.62% < 80%**. Baseline at
base `6c35fa2` (clean worktree, `bun install` + coverage): branches **80.33% PASS**
(2231/2777) — so the failure is introduced by this track's new branches, not pre-existing.
Biggest drop: `shared/src/codec.ts` branch 94.44% → 88.67% (new arena/hazard decode asserts);
also `server/src/sim/world-helpers.ts` 80.48% → 79.54%, `server/src/rooms.ts` 89.13% → 87.75%.
HEAD totals 2345/2945 covered branches.

**Fix:** add targeted tests for the new branches (codec arena/hazard decode bounds and invalid
bytes, thin-ice grid fallback per F5, room arena throw, arena-defaulting helpers) until
`bun run test:coverage` passes with buffer (≥80% branches). No threshold changes, no coverage
suppression comments.

## Round 2 (delta re-review, `37f080a..44e74f1`): APPROVED

Review-fix round R1 resolved F1–F6 (`verification/review-r1.md`): debris anchors offset
36px off pillar centres onto reachable floor with a rewritten reachable-placement AC-4 test
(F1); sentinel hazard contacts resolve by plain centre distance on the client (F2); unchanged
hazard telegraphs skip redraw (F3); dev-console `spawnAt` resolves the room arena (F4);
thin-ice fallback throws on invariant violation with a stub-RNG grid test (F5); branch
coverage restored to 81.08% by tests only, no threshold/config changes (F6). Primary-run at
code-identical HEAD: coverage PASS, `verify` PASS, integration 177 PASS, arenas e2e 3/3 PASS.
No new findings in the delta.

## Debt

None recorded. F1–F6 were resolved in review-fix round R1 (see Round 2 above); nothing was
deferred to follow-up issues.
