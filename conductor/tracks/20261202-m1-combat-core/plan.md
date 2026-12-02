# M1a: Combat Core — Implementation Plan

> **Branch:** `feat/20261202-m1-combat-core`
> **Base:** `main` @ `edb3ca1`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Protocol v2, Content, and Shared Geometry

- **Goal:** protocol v2, the pistol/Shade/campsite definitions, and shared collision and dash math typecheck and pass unit tests.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-3, FR-5 (dash math), NFR-2
- **Touches:** `shared/src/**`, `content/src/**`, `tests/unit/**`, `package.json`, `bun.lock`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P1.T1: Extend the protocol to version 2** - covers: FR-1
  - [x] **P1.T1.1:** Add fire, enemy, and player HP/downed fields to the snapshot with bounds.
  - [x] **P1.T1.2:** Add `shot` and `hit` messages plus server `shot`/`hitResult` events.
  - [x] **P1.T1.3:** Reject version-1 frames with the existing version error path.
- [x] **P1.T2: Add data-driven pistol, Shade, and campsite definitions** - covers: FR-2
  - [x] **P1.T2.1:** Add zod schemas and validated exports in `content/`.
  - [x] **P1.T2.2:** Fail startup on invalid content and cover it with a test.
- [x] **P1.T3: Add shared collision and dash helpers** - covers: FR-3, FR-5
  - [x] **P1.T3.1:** Circle-versus-rect resolution and arena clamping.
  - [x] **P1.T3.2:** Point-versus-rect projectile blocking and dash distance/cooldown helper.
- [x] **P1.T4: Unit tests for codec, content, and geometry** - covers: FR-1, FR-2, FR-3

**Result:** Protocol v2 with `state.hp/downed`, snapshot fire/enemy/player fields, and `shot`/`hit`/`shotEvent`/`hitResult` messages; zod-validated pistol, Shade, and campsite content; shared collision, segment, and dash math; 174 unit tests green.

**Checkpoint:** `4203e03`

**Evidence:** `verification/phase-1.md`

## Phase 2: Server Fire, Player HP, and Room End

- **Goal:** the server owns the fire, player HP/downed state, and an ended room, and exposes them in snapshots while applying arena collision.
- **Depends on:** Phase 1
- **Covers:** FR-1, FR-3, FR-7, FR-8, NFR-6
- **Touches:** `server/src/sim/**`, `server/src/server.ts`, `tests/integration/**`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **P2.T1: Add the fire entity** - covers: FR-7
  - [x] **P2.T1.1:** 100 HP, damage entry point, and snapshot fields.
- [x] **P2.T2: Add player HP and downed state** - covers: FR-8
  - [x] **P2.T2.1:** Accept HP/downed from the client state with range checks.
  - [x] **P2.T2.2:** Retarget enemies away from downed players (hook for Phase 3).
- [x] **P2.T3: Extend snapshots to v2** - covers: FR-1
  - [x] **P2.T3.1:** Include fire HP, enemy list, and per-player HP/downed.
- [x] **P2.T4: Add the ended room state** - covers: FR-7, FR-8
  - [x] **P2.T4.1:** End once when fire hits 0 or every player is downed; stop spawning.
- [x] **P2.T5: Integration tests for rooms, fire, and downed** - covers: FR-3, FR-7, FR-8

**Result:** server-owned `WorldState` with fire HP/damage/end, per-player HP/downed/kills, arena-resolved state reports, snapshot fields, disconnect and sweep cleanup; 204 tests and 51 integration tests green.

**Checkpoint:** `212d4a3`

**Evidence:** `verification/phase-2.md`

## Phase 3: Shade Simulation

- **Goal:** Shades spawn, path around obstacles toward players or the fire, emit contact hitboxes, die, and respawn.
- **Depends on:** Phase 2
- **Covers:** FR-1, FR-4, FR-7, AC-1, AC-2 (setup)
- **Touches:** `shared/src/protocol.ts`, `shared/src/codec.ts`, `client/src/net/connection.ts`, `server/src/sim/**`, `tests/unit/**`, `tests/integration/**`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **P3.T1: Spawn Shades at weighted edge points** - covers: FR-4
  - [x] **P3.T1.1:** Cap at six, retry points that overlap obstacles, 8 s respawn.
- [x] **P3.T2: Build the 16 px flow field** - covers: FR-4
  - [x] **P3.T2.1:** Recompute every 200 ms toward the nearest alive player or the fire.
- [x] **P3.T3: Chase and contact hitboxes** - covers: FR-4
  - [x] **P3.T3.1:** Move along the field with obstacle collision, emit contact every 500 ms.
- [x] **P3.T4: Death, respawn, and fire gnaw** - covers: FR-4, FR-7
  - [x] **P3.T4.1:** Remove at 0 HP and apply 4 damage per second within 24 px of the fire.
- [x] **P3.T5: Unit and integration tests for pathing and spawning** - covers: FR-4

**Result:** Shades spawn at edge points (3 opening, cap 6, 5 s ramp, 8 s respawn), path on a
16 px BFS flow field rebuilt every 200 ms toward the nearest targetable player or the fire,
gnaw the fire at 4 HP/s within 24 px, and emit `enemyContact` hitboxes every 500 ms. The
server clears enemies on an ended room and freezes on an empty one.
**Checkpoint:** `93fc0d1`
**Evidence:** `verification/phase-3.md`

## Phase 4: Damage Pipeline

- **Goal:** a client hit report is validated, applied to server enemy HP, and broadcast, with kills counted.
- **Depends on:** Phase 3
- **Covers:** FR-6, FR-4 (death), AC-2, AC-3
- **Touches:** `server/src/sim/**`, `server/src/server.ts`, `tests/integration/**`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **P4.T1: Broadcast accepted shots** - covers: FR-6
  - [x] **P4.T1.1:** Validate the player and shot sequence, then fan out to the room.
- [x] **P4.T2: Validate hit reports** — covers: FR-6
  - [x] **P4.T2.1:** Live enemy, pistol range, damage cap, and 5/s per-player bucket.
- [x] **P4.T3: Apply damage, death, and kill count** — covers: FR-4, FR-6
  - [x] **P4.T3.1:** Idempotent death, result event, and kill counter in the snapshot.
- [x] **P4.T4: Integration tests for accepted and rejected reports** — covers: FR-6

**Result:** `registerShot` rejects non-integer or non-advancing sequences; `handleShot` relays one `shotEvent` to every socket except the sender. `acceptHit` checks rate -> downed -> no_enemy -> damage (<= 8) -> range (<= 520), clamps HP, kills idempotently, and counts the kill; `handleHit` always answers exactly one `hitResult`. 249 unit tests and 58 integration tests pass.
**Checkpoint:** `6d886c0`
**Evidence:** `verification/phase-4.md`

## Phase 5: Client Combat

- **Goal:** the client renders the arena, interpolated Shades, fire, projectiles, and HUD, and supports aiming, firing, and dashing.
- **Depends on:** Phase 4
- **Covers:** FR-5, FR-9, AC-4, AC-5, AC-8
- **Touches:** `client/src/**`, `client/index.html`, `client/package.json`, `bun.lock`, `tests/unit/**`, `server/src/sim/world.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P5.T1: Render obstacles and the fire** — covers: FR-9
  - [x] **P5.T1.1:** Static arena geometry from content plus the fire HP bar.
- [x] **P5.T2: Render and interpolate Shades** — covers: FR-9
  - [x] **P5.T2.1:** Reuse the snapshot timeline with enemy identity and death removal.
- [x] **P5.T3: Pistol, projectiles, and dash** — covers: FR-5
  - [x] **P5.T3.1:** Local projectiles at 600 px/s, hit detection, shot and hit messages.
  - [x] **P5.T3.2:** Dash on Space with collision and cooldown.
- [x] **P5.T4: HUD and overlays** — covers: FR-9
  - [x] **P5.T4.1:** HP, fire, enemy count, kills, downed marker, ended overlay.
- [x] **P5.T5: Hit feedback** — covers: FR-9
  - [x] **P5.T5.1:** Hit flash, hit-stop on kill, and a shake that respects the setting.

**Result:** Arena collision, interpolated Shades, pistol projectiles with server hit reports, dash with cooldown, client-owned HP with contact damage, the fire/HP/enemy/kill HUD, roster downed state, defeat overlays, and hit feedback are live. Primary verification fixed the defeat title, fire readout rounding, spawn placement, and contact radius semantics.
**Checkpoint:** `f5ec9a9`
**Evidence:** `verification/phase-5.md`

## Phase 6: End-to-End Proof

- **Goal:** two clients clear combat through the built container, and the evidence and docs record it.
- **Depends on:** Phase 5
- **Covers:** FR-10, NFR-1, NFR-3, NFR-4, NFR-6, AC-1, AC-9
- **Touches:** `tests/**`, `README.md`, `vitest.config.ts`, `conductor/tracks/20261202-m1-combat-core/verification/**`
- **Verification:** `bun run verify && bun run test:integration && docker build -t emberfall:test . && bun run smoke:container && bun run test:e2e:smoke`
- **Status:** verified

- [x] **P6.T1: Two-client integration combat scenario** — covers: FR-10
  - [x] **P6.T1.1:** Join, spawn, hit, kill, fire damage, and room end in one test flow.
- [x] **P6.T2: Two-client container E2E** — covers: FR-10
  - [x] **P6.T2.1:** Assert the same enemy and fire are visible in both tabs.
- [x] **P6.T3: README combat section** — covers: FR-10
  - [x] **P6.T3.1:** Controls, pistol, dash, fire, downed, and how to test locally.
- [x] **P6.T4: Coverage, snapshot budget, and phase evidence** — covers: NFR-1, NFR-3, NFR-4

**Result:** Two-client integration flow proves shared enemies/fire, three-hit kill, kill credit, and
the all-downed end; the container Playwright smoke proves `Shades n` and `Fire 100/100` parity plus
remote movement; coverage now gates `server/src/sim/**` at 97.58% lines; a worst-case snapshot is 473
bytes against an 8192-byte cap; README documents combat and the M1a limits.

**Checkpoint:** `3ae3d97`

**Evidence:** [phase-6.md](./verification/phase-6.md)

## Phase R1: Review Fixes

- **Goal:** resolve every round-1 review finding and make FR-10's container proof honest.
- **Depends on:** Phase 6
- **Covers:** FR-2, FR-4, FR-6, FR-8, FR-10, NFR-1, NFR-2, AC-4, AC-6, AC-9
- **Touches:** `shared/src/**`, `server/src/**`, `client/src/**`, `content/src/**`, `tests/**`, `README.md`
- **Verification:** `bun run verify && bun run test:integration && bun run test:coverage && docker build -t emberfall:test . && bun run test:e2e:smoke`
- **Status:** verified

- [x] **R1.T1: Seeded simulation RNG (F1)** — covers: FR-4
  - [x] **R1.T1.1:** `shared/src/rng.ts` with `createRng(seed)` and `seedFromString(value)`; required random source in `createWorld`; server seeds from the room code.
  - [x] **R1.T1.2:** Same-seed worlds spawn identically; no `Math.random` under `server/src/sim`.
- [x] **R1.T2: Snapshot encode range checks (F4)** — covers: NFR-2
  - [x] **R1.T2.1:** Reject out-of-range `SnapshotEnemy.id` and `kind` on encode.
- [x] **R1.T3: Shot-origin hit range (F7)** — covers: FR-6
  - [x] **R1.T3.1:** Validate range from the accepted shot origin with a collision-radius tolerance; fall back to the avatar when no shot is recorded.
- [x] **R1.T4: Respawn retention (F6)** — covers: FR-4
  - [x] **R1.T4.1:** Keep a due respawn when the spawn attempt fails and retry shortly.
- [x] **R1.T5: Content load path (F8)** — covers: FR-2
  - [x] **R1.T5.1:** `loadContent(raw)` rejects invalid data on the startup path.
- [x] **R1.T6: Downed control gate and marker (F5)** — covers: FR-8, AC-6
  - [x] **R1.T6.1:** Pure `canAct` predicate with unit tests; two-client debug downed check.
- [x] **R1.T7: Honest container E2E (F2, F3)** — covers: FR-10, AC-4
  - [x] **R1.T7.1:** Assert remote coordinates through a debug hook instead of a canvas diff.
  - [x] **R1.T7.2:** Deterministic target hook fires three real 8-damage reports; both tabs lose the enemy.
- [x] **R1.T8: Docs and evidence (NFR-1)** — covers: NFR-1, AC-9
  - [x] **R1.T8.1:** README fire fallback, additive-tag comment, integrated AC-6/60 fps honesty, phase evidence.

**Result:** All eight review findings fixed with tests: seeded room RNG, snapshot id/kind checks, shot-origin hit range, respawn retry, validated content loader, one control gate plus debug hook, honest container E2E, and docs/evidence. `bun run verify` 302 tests, integration 60, coverage 97.69% lines, container smoke and two-client E2E green.

**Checkpoint:** `4cad89b`

**Evidence:** [phase-R1.md](./verification/phase-R1.md)
## Phase R2: Round-2 Review Fixes

- **Goal:** close N1-N4 from the delta re-review without weakening the F1-F8 fixes.
- **Depends on:** Phase R1
- **Covers:** FR-6, FR-8, FR-10, NFR-2, AC-6, AC-9
- **Touches:** `shared/src/**`, `server/src/**`, `client/src/**`, `tests/**`, `conductor/tracks/20261202-m1-combat-core/verification/**`
- **Verification:** `bun run verify && bun run test:integration && bun run test:coverage && docker build -t emberfall:test . && bun run smoke:container && bun run test:e2e:smoke`
- **Status:** verified

- [x] **R2.T1: Clamp the shot origin to the tracked avatar (N1)** - covers: FR-6
  - [x] **R2.T1.1:** `SHOT_ORIGIN_TOLERANCE_PX = 64`; `clampShotOrigin` returns the avatar for a missing, non-finite, or farther origin; `handleShot` uses it.
  - [x] **R2.T1.2:** Unit and integration cases: a forged origin 500 px from the avatar cannot land a hit; a real 8 px muzzle origin does.
- [x] **R2.T2: Opt-in debug bridge (N2)** - covers: FR-8, AC-6
  - [x] **R2.T2.1:** `isDebugEnabled(search)` accepts only `debug=1`; `main.ts` installs only then; `debugAttackEnemy` uses `canPlayerAct`; E2E fixtures navigate with `?debug=1`.
  - [x] **R2.T2.2:** Unit test the gate; E2E proves the hook exists with the flag.
- [x] **R2.T3: Clear per-player maps on leave (N3)** - covers: NFR-2
  - [x] **R2.T3.1:** `removePlayer` deletes `shotSeq`, `shotOrigins`, and `hitTimes`; unit test asserts all maps are clean.
- [x] **R2.T4: Ramp-proof E2E kill proof (N4)** - covers: FR-10, AC-9
  - [x] **R2.T4.1:** Wait for an enemy within pistol range of the avatar, attack with the real origin, poll `<= beforeCount - 1`, and assert the target id is gone from `debugEnemies()` on both tabs.
  - [x] **R2.T4.2:** Correct the `phase-R1.md` debug-hook and flake claims; record this phase's evidence.

**Result:** N1: shot origins are clamped to within 64 px of the server-tracked avatar; a forged 700 px origin is rejected with HP unchanged and the real 8 px muzzle is accepted. N2: the debug bridge installs only with `?debug=1`, the E2E uses that flag, and `attackEnemy` goes through `canPlayerAct` and pistol range from the real muzzle. N3: leaving clears all four per-player maps. N4: the E2E waits for a Shade in range, lands three real hits, polls the count to `<= beforeCount - 1`, and asserts the target id is gone from both tabs. Primary re-run: verify 309 tests, integration 61, coverage 97.71% lines, container image built, container smoke `/health` 200, two-client E2E `1 passed (11.0 s)`.

**Checkpoint:** c9447f8

**Evidence:** [phase-R2.md](./verification/phase-R2.md)

