# Phase 2 verification — server arena locking, hazards, snapshot telegraphs

Track: `20261209-arenas-chapel-frozen-pond` · Branch: `t3/arenas-chapel-frozen-pond`
Base: `95f6f44` (Phase 1 verified)

## Commits

| Commit | Subject |
|---|---|
| `96a3112` | feat(shared): protocol v16 arena wire format and snapshot hazards (P2.T1) |
| `d63f7b3` | style(shared): apply formatter to protocol v16 additions |
| `b2778e1` | feat(server): thread locked room arena through sim, add chapel debris and pond thin ice (P2.T2, P2.T3) |
| `952e188` | test(integration): arena locking, chapel debris and pond thin ice coverage (P2.T4) |
| `e1b15c2` | test(unit): update welcome and snapshot expectations for v16 wire growth (deviation, see below) |

## Red → green

- Red 1: `bunx vitest run tests/integration/arenas.test.ts` failed to load —
  `Cannot find module '../../server/src/sim/hazards.ts'` (0 tests run).
- Red 2 (first implementation): 9/12 arena tests passed; failures were test-side
  `rect.w`/`rect.h` field errors (content Rects use `width`/`height`), a too-broad
  contact filter, and two real semantics fixes (thin-ice damage now starts the
  tick after opening, never on the crack tick; determinism test stands on a
  pillar so the strike is observable).
- Red 3 (unit): 6 unit failures — fire `hp` leaking into `lastPosition`, an
  added `slowedUntilMs: 0` literal field, and two wire-forced exact-match
  expectations. Fixed in `world-helpers.ts` (explicit `{x, y}` position, optional
  slow field) and the two deviation test files.
- AC-3 flow-field test initially passed trivially against a NaN inflated rect;
  rewritten to the strict non-penetration invariant (`closest distance >= radius`,
  mirroring `overlapsRectStrictly` in `shared/src/geometry.ts`) and verified green.
- Green: targeted arena suite 12/12, integration suite 174/174, unit suite
  1529/1529, `bun run verify` (typecheck + lint + format + unit + build) clean.

## Per-AC evidence (`tests/integration/arenas.test.ts`)

- **AC-2** (socket, real server): chapel create → welcome + snapshot carry
  `chapel`; joiner with no/different `arenaId` still lands on chapel; absent and
  unknown-byte creates default to campsite; join-sent arenaId ignored.
- **AC-3** (world): player reports resolve against chapel pillar rects; enemy
  projectiles blocked by pillars; spawns only at chapel spawn points; flow
  field routes the enemy around a pillar with strict non-penetration.
- **AC-4** (world): 1500 ms telegraph of 3 distinct pillar centres damages
  nobody; strike deals 20 + 2000 ms slow to players (contact `slowMs` + snapshot
  bit), capped 20/enemy to enemies with `slowPct`/`slowRemainingMs`, boss
  untouched; next telegraph 18–22 s after strike; same seed → identical anchors.
- **AC-5** (world): crack phase (1500 ms) deals nothing; open deals 5/s to
  players (contacts) and enemies capped 10/enemy/patch; boss immune; closes
  after 3000 ms and recracks after a seeded 6–10 s rest; anchors respect
  bounds/fire-distance/obstacle constraints; same-seed determinism.

## Design notes

- **Version**: base already shipped `PROTOCOL_VERSION = 15`, so the bump is
  v15→v16 (spec's "v14→v15" wording predates the v15 away-host work). v16 header
  note added in `shared/src/protocol.ts`.
- **Wire**: join arena byte after preset byte (campsite=1, chapel=2, pond=3;
  0/unknown on join decode → omitted → server defaults campsite, deliberately
  tolerant per AC-2; locked welcome/snapshot bytes assert on unknown values).
  Snapshot tail appends locked arena byte + hazards block after the paused
  byte; hazard entry = kind byte, phase byte, x/y/radius f32, phaseRemainingMs
  u32 (18 bytes), count capped at `MAX_SNAPSHOT_HAZARDS = 3`. Player `slowed`
  rides the flags byte at `1<<3`. Enemy contact gains trailing `slowMs` u32.
- **Snapshot budget**: 1273 → 1275 bytes (+1 arena byte, +1 hazards count byte;
  empty hazards write no entries). Measured by `tests/unit/snapshot-budget.test.ts`.
- **Threading**: `Room.arenaId` (optional on the type, always assigned by the
  registry — hand-built test literals omit it, same precedent as `joinSeq`),
  `createRoom(…, preset, arenaId)` mirrors preset validation; handlers resolve
  create-only arena (absent/unknown → campsite); `worldFor` passes
  `arenaId: room.arenaId ?? campsite` into `createWorld`; `WorldState.arenaId?`
  + `arenaOf(world)` helper (content `arenaById`). All gameplay `CAMPSITE` uses
  in `world.ts`, `enemies.ts`, `boss.ts`, `world-helpers.ts`, `revive.ts`,
  `combat.ts`, `stoke.ts`, `handlers.ts` now resolve via the world/room arena.
  Campsite behaviour unchanged (same 1280×720, fire {640,380} in all arenas).
- **`dev.ts`**: remaining `CAMPSITE` uses are extent-only clamps for dev edits
  (enemy x/y set, `spawnAt` bounds/obstacle checks, player clamp). All three
  arenas share 1280×720 so behaviour is identical; left as-is and noted here.
- **Hazards** (`server/src/sim/hazards.ts`): `dtMs` countdowns advanced only in
  the night tick, seeded via `world.random()` — pause/dawn freeze schedules,
  no wall-clock. Debris: 3 distinct centres sampled from chapel
  `obstacles[0..5]` without replacement; enemy damage capped once per strike
  via a per-strike set; enemy slow 0.5 / 2000 ms via existing slow fields.
  Thin ice: 3 patches, seeded anchors (margin ≥ radius, ≥160 px from fire,
  centre outside obstacles, bounded rejection + grid fallback), staggered
  initial rests, per-patch per-enemy damage map capped at 10. Hazard player
  contacts use sentinel `enemyId: 0` (renderer work is Phase 3). Hazard kills
  call `killEnemy` with no player credit. `restartRun` re-seeds via
  `initHazards`; room arena survives restarts.
- **Client safety**: new protocol fields are all optional; client builds
  unchanged and `bun run verify` typechecks the whole repo.

## Verification commands (final runs, post-format)

- `bun run test:integration` — 23 files, **174 passed**.
- `bun run test:unit` — 97 files, **1529 passed**.
- `bun run verify` — typecheck clean (269 files), lint clean, format clean,
  unit 1529 passed, client + server build OK.

## Deviations (outside brief touches, smallest necessary)

1. `tests/unit/protocol-fixtures.ts`, `tests/unit/protocol-messages.test.ts`,
   `tests/unit/protocol-codec.test.ts`, `tests/unit/presets.test.ts` — recorded
   deviation in the brief: version literal 15→16, fixture trailing bytes
   (arena byte, hazards count, contact `slowMs`), enemyContact payload
   18→22 bytes, welcome literals gain `arenaId: 'campsite'`.
2. `tests/unit/server-handlers.test.ts` — exact welcome expectation gains
   `arenaId: 'campsite'` (welcome always carries the locked arena in v16).
3. `tests/unit/snapshot-budget.test.ts` — expected size 1273→1275 (measured;
   +arena byte +hazards count byte) and budget fixture gains `arenaId`.

No `client/`, `content/`, GDD, or Conductor state files were modified.

## Primary verification

- Primary independently re-ran `bun run test:integration` at the reported head 9a6ce71 — 23 files, 174 passed. Phase guard: ok, can_squash true; outside-touches limited to the six deviation test files above.
- Round-0 commits squashed into checkpoint `53d5893` (`feat(server): lock arena per room, generalize sim, add debris and thin-ice hazards`).
- Design points accepted: protocol bump is v15→v16 (base already shipped 15; spec wording predates v15 — FR-11 doc-sync in Phase 4 records this); tolerant join-byte decode per AC-2; hazard contacts use sentinel enemyId 0 with client rendering delegated to Phase 3; dev.ts keeps extent-only CAMPSITE clamps (all arenas 1280×720).
