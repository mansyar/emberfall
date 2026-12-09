# Phase 3 verification — client arena picker, snapshot arena, hazard telegraphs, slippery movement

Track: `20261209-arenas-chapel-frozen-pond` · Branch: `t3/arenas-chapel-frozen-pond`
Base: `768a24c` (Phases 1–2 verified)

## Commits

| Commit | Subject |
|---|---|
| `f4b3f50` | feat(client): add arena picker to lobby (P3.T1) |
| `74460bb` | feat(client): render locked snapshot arena (P3.T2) |
| `3a79582` | feat(client): hazard telegraphs and slippery movement (P3.T3/P3.T4) |

## Red → green

- Red 1 (test-first): `bunx vitest run tests/unit/client-arena-hazards.test.ts`
  failed to load — `Cannot find module '../../client/src/game/arena-selection'`
  (0 tests run), before any implementation existed.
- Red 2 (fixture): first green attempt failed 1/11 — "omits the arena entirely
  when joining by code" — because the fixture room code `EMBER` (5 chars) fails
  lobby `ROOM_CODE_LENGTH` (4) validation and `submit('join')` returned
  `undefined`. Fixture corrected to `EMBR`; the lobby validation was correct.
- Red 3 (first `bun run verify`): typecheck clean; failures were format on the
  3 new files (fixed with `bun fmt`), two unused `PLAYFIELD_*_PX` imports in
  `render/playfield.ts` (removed), then 2 failures in
  `client-phase4-cards.test.ts` — its hand-built `GameInternals` fake lacked
  the new `arenaContent` field (`Cannot read properties of undefined (reading
  'obstacles')` in `combat-controller.ts`). Fixture gained
  `arenaId`/`arenaContent`/`latestHazards`/`localSlowed`; production code was
  not defensively patched.
- Green: targeted `bunx vitest run` on the 3 touched test files — 33 passed;
  full `bun run verify` — typecheck clean (273 files), lint clean, format
  clean, unit **1540 passed (98 files)**, client + server build OK.

## Per-FR / AC evidence (`tests/unit/client-arena-hazards.test.ts`, 11 tests)

- **FR-5 / P3.T1 picker**: `#arena-select` beside `#difficulty-preset` in
  `client/index.html` (campsite selected, chapel, pond; display names per
  product guidelines; same `lobby-input pixel-inset` classes).
  `LobbyForm.submit` reads it, validates with shared `isArenaId`, falls back
  to `DEFAULT_ARENA_ID` (campsite) on empty/invalid, and spreads `arenaId`
  only on create — tests assert create includes the selection, invalid/empty
  defaults to campsite, and join omits it entirely. `sendJoin` gained a 5th
  `arenaId` parameter, create-only spread (mirrors preset); `setBusy`
  disables the select. `app.ts` threads `pendingJoin.arenaId` like preset.
- **FR-6 / P3.T2 snapshot arena**: pure resolver
  `client/src/game/arena-selection.ts` (`normalizeArenaId` via `isArenaId` →
  campsite fallback; `resolveArena` via content `arenaById`) — tests map
  chapel→chapel, pond→pond, absent/unknown→campsite. `app.ts` tracks
  `currentArenaId` (default campsite, reset on lobby screen), set from
  welcome and passed into `gameFactory` options (`GameOptions.arenaId`) so
  `Game` constructs on the locked arena; snapshot adopts too (snapshot is
  source of truth — if a later snapshot ever differed, snapshot wins for
  resolver/physics; already-built Pixi props/background are not rebuilt,
  documented in `run-controller.ts`). All selected-arena paths now use
  `self.arenaContent`: `game.ts` (createArena, background, stoke arc, camera
  snap, `isInsideLight`), `simulation-controller.ts` (fire, light, dash,
  collision), `combat-controller.ts` (knockback, projectile obstacles),
  `presentation.ts` (camera, flare fire), `entity-sync.ts` (cinder fuse),
  `boss.ts`/`boss-controller.ts` (fire angle via arena parameter),
  `run-controller.ts` (`centeredState(arena)` spawn). Remaining `CAMPSITE`
  references are defaults/fallbacks only (field init in `game.ts`,
  `centeredState`/`createPlayfieldBackground`/`synthesizeBossAttack` default
  parameters). All arenas share 1280×720 and fire {640,380}, so campsite
  behaviour is unchanged.
- **Rendering choices (existing assets, shape-based)**:
  `createPlayfieldBackground(loader, arena)` passes the selected arena to
  `createWorldLayer`; new `createArenaDressing(arena)` in
  `render/playfield.ts` — chapel: stone floor inset + central aisle rect;
  pond: pale ice ellipse centred on the playfield with crack strokes;
  campsite returns `null` (background untouched). Obstacle identity (chapel
  pillar ring + pews rect, pond boulders + pines) already renders through the
  generic `createArena` obstacle shapes/props layout.
- **FR-9 telegraphs**: `client/src/render/hazards.ts` — pure
  `hazardDrawParams(hazard)` (tested: debris ring fraction derives from
  `phaseRemainingMs`, shrinking radius→35% with alpha pulse; thin-ice crack
  grows 0→1 with 2→6 crack lines; open is a distinct descriptor) plus a Pixi
  `HazardVisual` (debris: target circle + ticks + shrinking inner ring;
  crack: pale sheet + growing crack lines; open: dark hole + pale rim).
  Presentation pools ≤3 visuals on `groundEffectLayer`, redrawn per frame
  from `latestHazards` (adopted in `pushSnapshot`), surplus hidden. Shape +
  motion, not colour alone (GDD §22 / AC-6 client half). Client phase totals
  (`DEBRIS_TELEGRAPH_MS=1500`, `THIN_ICE_CRACK_MS=1500`,
  `THIN_ICE_OPEN_MS=3000`) are local constants mirroring the server — the
  client never imports `server/`. Sentinel contact `enemyId: 0` verified
  safe by inspection: `applyLocalContact` performs no enemy lookup and
  `handleHitResult` falls back to snapshot/local position; full suite green.
- **FR-8 slippery movement + debris slow**: `client/src/game/hazards.ts`
  `isOnOpenThinIce(position, hazards)` (thinIce + open + distance <
  `radiusPx`) and `stepHazardMovement`, integrated in the simulation
  controller's non-dash branch (dash unchanged) before collision.
  Slipperiness: exponential velocity approach toward desired velocity with
  `SLIP_TIME_CONSTANT_MS = 220` — momentum carries the player and stopping
  takes distance; outside patches, and during crack/telegraph, the step
  delegates to the unchanged normal `stepMovement`. Debris slow: snapshot
  `slowed` for the local player (`localSlowed`, adopted in `pushSnapshot`,
  cleared on `resetRun`) scales speed by **`DEBRIS_SLOW_FACTOR = 0.5`** in
  the same step. Feel only — the server stays authoritative for damage.
  Tests cover inside-open slippery branch, outside/crack/debris normal
  movement, and slowed scaling.

## Verification commands (final runs)

- `bunx vitest run tests/unit/client-arena-hazards.test.ts tests/unit/client-app.test.ts tests/unit/client-phase4-cards.test.ts` — 3 files, **33 passed**.
- `bun run verify` — typecheck clean (273 files), lint clean, format clean,
  unit **1540 passed (98 files)**, client + server build OK.

## Deviations

None. All changes are within the brief's Touches (`client/index.html`,
`client/src/**`, `tests/unit/**`, this evidence file). The two existing-test
edits (`client-app.test.ts` sendJoin gains the 5th argument;
`client-phase4-cards.test.ts` fake gains the new `GameInternals` arena
fields) are inside `tests/unit/**`. No `shared/`, `server/`, or `content/`
changes were needed — Phase 2 exports (`ARENA_IDS`/`ArenaId`/`isArenaId`/
`DEFAULT_ARENA_ID`, `SnapshotHazard`, optional `arenaId`/`hazards`/`slowed`)
and Phase 1 content exports (`arenaById`) were already reachable from the
client.

## Primary verification

- Primary independently re-ran `bun run verify` at reported head 94f728e — typecheck clean (273 files), lint/format clean, unit 98 files / 1540 tests passed, client + server build OK. Phase guard: ok, can_squash true, no outside-touches.
- Round-0 commits squashed into checkpoint `12dcc5a` (`feat(client): arena picker, snapshot arena rendering, hazard telegraphs and slippery movement`).
- Design points accepted: debris slow factor 0.5 (`DEBRIS_SLOW_FACTOR`); slippery via exponential approach (220ms time constant) in the non-dash movement branch; snapshot arena wins over welcome if they ever differ; Pixi background/props are built once for the locked arena (arena cannot change mid-room).
