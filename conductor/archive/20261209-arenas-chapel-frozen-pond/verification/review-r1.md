# Review-fix round R1 — verification evidence

Track: `20261209-arenas-chapel-frozen-pond`
Base: `37f080a` · Branch: `t3/arenas-chapel-frozen-pond`
Findings: F1–F6 from `conductor/tracks/20261209-arenas-chapel-frozen-pond/review.md`, brief `.conductor/runs/20261209-arenas-chapel-frozen-pond/review-r1-brief.md`.

## Commits

| Sha | Subject |
| --- | --- |
| `2e3c671` | fix(server): offset chapel debris anchors onto reachable floor (F1) |
| `26afb93` | fix(server): throw when no valid thin-ice anchor exists (F5) |
| `b952b03` | fix(client): resolve hazard sentinel contacts by centre distance (F2) |
| `597b6ec` | perf(client): cache unchanged hazard telegraph redraws (F3) |
| `c753455` | fix(server): resolve dev spawnAt against the room arena (F4) |
| `638e342` | test: cover arena and hazard codec branches (F6) |
| `8c3d6eb` | style: format review-fix changes |

## Findings

### F1 (High) — debris anchors offset off pillar centres

- `server/src/sim/hazards.ts`: `pillarCentres` replaced by `pillarStrikeAnchors`.
  Each anchor is the pillar centre offset toward the fire by the pillar's
  half-width + 12 px (36 px for the 48×48 chapel pillars), so anchors sit on
  reachable fire-side floor outside every obstacle rect. Seeded distinct-pillar
  selection (`pickPillarAnchors`), 24 px radius, 20 damage, 1500 ms telegraph,
  enemy cap/slow, and boss immunity unchanged.
- `tests/integration/arenas.test.ts` (AC-4 rewritten): anchors asserted ~36 px
  from their nearest pillar centre, from three distinct pillars, outside every
  obstacle rect. Player/enemy/boss are placed at collision-reachable
  face-hugging spots (centre + unit(fire − centre) × (24 + bodyRadius + 2)),
  never teleported into the pillar; after the strike tick the enemy and boss
  are asserted inside the 24 px circle. New negative case: a player 26 px from
  the anchor (just outside the strike circle) takes no debris contact through
  the strike (marked by the enemy at the face-hugging spot taking its 20).
- Test-first: AC-4 failed on the old code (anchor distance 0 vs 36; face-hug
  placement produced no strike), passes after the offset.

### F2 (Medium) — sentinel contact radius correction

- `client/src/game/game.ts` `handleEnemyContact`: for `enemyId === 0` (hazard
  sentinel) the applied radius is `Math.max(0, radius − PLAYER_RADIUS_PX)`, so
  `applyContact`'s reach (`radius + playerRadius`) reproduces the server's
  plain centre-distance rule. Real enemy contacts unchanged.
  `client/src/game/health.ts` untouched.
- Unit tests in `tests/unit/client-arena-hazards.test.ts` drive the real
  `Game.handleEnemyContact` (prototype instance, no Pixi/DOM boot): sentinel at
  centre distance `radius + 3` takes no damage, at exactly `radius` takes the
  damage; enemy contact at `radius + playerRadius − 1` hits, `+ 1` beyond misses.
- Test-first: the outside-sentinel case failed before the fix (80 HP vs 100).

### F3 (Medium) — hazard redraw caching

- `client/src/render/hazards.ts`: new pure `isSameHazard(a, b)` helper
  (kind/phase/x/y/radius/phaseRemainingMs). `HazardVisual.setHazard` skips
  `Graphics.clear`/redraw when the incoming hazard equals the cached copy
  (stored as a copy so caller mutation cannot alias the cache).
- `client/src/game/presentation.ts`: comment corrected — `phaseRemainingMs`
  steps at snapshot cadence; motion is not interpolated between snapshots.
- Unit tests: helper equality per field, and a `Graphics.clear` spy proving
  setting the same snapshot hazard twice (and `null` twice) redraws once,
  while a stepped `phaseRemainingMs` redraws.
- Test-first: spy counted 2 clears for two identical hazards before the fix.

### F4 (Low) — dev commands resolve the room arena

- `server/src/dev.ts`: new `arenaOfWorld(world)` via `arenaById(world.arenaId)`
  (campsite fallback). `spawnAt` bounds + obstacle check, enemy `set x/y`
  clamps, and `teleport` clamping now use the world's arena instead of the
  hardcoded campsite. Campsite behaviour unchanged.
- Test (`tests/unit/dev-edits-spawn.test.ts`, fixture gains an optional arena):
  in a chapel world, `spawnAt` at the east pillar centre (900, 380) is
  rejected, and (270, 130) — inside a campsite wall but clear chapel floor —
  succeeds.
- Test-first: the chapel pillar spawn was accepted before the fix.

### F5 (Low) — thin-ice fallback throws

- `server/src/sim/hazards.ts` `sampleThinIceAnchor`: bounded rejection (200)
  and the deterministic grid scan are unchanged; the arena-centre return is
  replaced with a throw. Comment records the invariant: shipped content
  always leaves a valid anchor (≥160 px from the fire, outside obstacles),
  so exhaustion means broken arena data.
- Test (`tests/unit/server-hazards.test.ts`): stub `world.random = () => 0.5`
  always samples (640, 360), 20 px from the pond fire, exhausting rejection;
  the grid fallback anchors all pass ≥160 px-from-fire and outside-obstacle
  assertions. (The fallback already returned valid anchors, so this test is
  regression/branch cover for the grid path; the throw guards the
  content-invariant violation.)

### F6 (High) — branch-coverage gate restored (tests only)

No production code, thresholds, or config changed. Added tests:

- `tests/unit/protocol-codec.test.ts` + `protocol-fixtures.ts` raw hazard
  entries: locked arena bytes 0–3 decode (pond/chapel/campsite/default),
  unknown locked arena byte rejected on snapshot and welcome, unknown join
  arena byte reads as absent, join unknown arena encodes as absent; valid
  debris/thin-ice hazard round-trips on snapshots; sentinel enemyContact with
  `slowMs` round-trips; encode rejects unknown arena, hazard kind/phase,
  non-positive hazard radius, non-finite hazard x, negative
  `phaseRemainingMs`, and hazard lists over `MAX_SNAPSHOT_HAZARDS`; decode
  rejects hazard count over cap and kind/phase bytes 0/9; truncated hazard
  entries and cut hazard frames rejected as `truncated`.
- `tests/unit/boss.test.ts`: `bossAttackContains` at the attack centre and
  across the ±π angle wrap.
- `tests/integration/room-manager.test.ts`: `createRoom` unknown-preset and
  unknown-arena throws; host passes to the earliest join sequence rather than
  insertion order (`earliestJoined`).

## Verification commands

| Command | Result |
| --- | --- |
| `bun run test:coverage` | **Pass.** Branches **81.08% (2388/2945)** (gate 80%), statements 89.13%, functions 92.50%, lines 89.03%. 1734 tests passed. Per-file branches: `shared/src/codec.ts` 94.16% (was 88.67%), `server/src/rooms.ts` 93.87% (was 87.75%), `server/src/sim/world-helpers.ts` 84.09% (was 79.54%). Baseline at R1 start was 79.62–79.83% branches. |
| `bun run verify` | **Pass.** Typecheck clean (275 files), lint clean, format check clean (after `bun fmt`, committed as `8c3d6eb`), 1557 unit tests passed, client + server build succeeded. |
| `bun run test:integration` | **Pass.** 23 files, 177 tests passed. |
| `bunx playwright test tests/e2e/arenas.spec.ts` | **Pass with one retry.** The config has no `webServer`, so the built server was started externally with `DEV_TOOLS=1` (`bun server/dist/index.js`). First full run: chapel and campsite passed; pond timed out (180 s) with the run-ended dialog intercepting canvas clicks. Single-test retry of the pond case passed (46.8 s). No e2e specs were edited. |

Targeted red/green runs during development: AC-4 falling-debris tests,
`client-arena-hazards` sentinel/redraw tests, dev `spawnAt` arena test, and
the thin-ice grid-fallback test each failed (or, for F5's pre-existing grid
behaviour, passed as regression cover) before their fixes and pass after.

## Scope notes

- Files touched stay within the brief's acceptable set. `client/src/game/health.ts`,
  `shared/` and `content/` product code, e2e specs, and coverage
  config/thresholds were not changed (codec work is tests/fixtures only).
- No deviations from the locked fixes.

## Primary verification

Re-run independently by the primary agent at HEAD `0bf9896` (2026-12-10):

| Command | Result |
| --- | --- |
| `bun run test:coverage` | **Pass.** Branches 81.08% (2388/2945), statements 89.13%; codec 94.16%, rooms 93.87%, world-helpers 84.09%; 1734 tests passed. |
| `bun run verify` | **Pass.** Typecheck/lint/format/unit/build clean. |
| `bun run test:integration` | **Pass.** 23 files, 177 tests. |
| `bunx playwright test tests/e2e/arenas.spec.ts` (built server, `DEV_TOOLS=1`) | **Pass.** 3/3 (chapel 38.1s, pond 50.2s, default campsite 11.9s), no retries needed. |

R1 accepted by primary pending delta re-review (base `37f080a`).
