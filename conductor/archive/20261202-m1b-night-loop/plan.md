# M1b: Night Loop - Implementation Plan

> **Branch:** `feat/20261202-m1b-night-loop`
> **Base:** `main` @ `1f3be70`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Protocol v3, Night Content, and Modifier Math

- **Goal:** The wire, content bundle, and pure stat math exist and validate; no gameplay behavior changes yet.
- **Depends on:** none
- **Covers:** FR-1 (data), FR-3 (definitions), FR-7 (definitions), FR-13 (seed math), FR-14
- **Touches:** `shared/src/**`, `content/src/**`, `client/src/net/connection.ts`, `server/src/server.ts`, `tests/unit/**`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P1.T1: Bump to protocol v3 with night, ember, projectile, loadout, and pick messages** — covers: FR-1, FR-14
  - [x] P1.T1.1: Add night phase/timer, carried and dropped embers, enemy projectiles, and per-player tags to snapshots
  - [x] P1.T1.2: Add `pick`, `ready`, private `offer`, and private `loadout` messages with strict codec range checks
  - [x] P1.T1.3: Reject v2 frames with `version_mismatch` and raise caps (`MAX_ENEMIES` 40, ember/projectile caps)
- [x] **P1.T2: Expand content with the night table, five trash enemies, eight cards, and light/ember tuning** — covers: FR-3, FR-7
  - [x] P1.T2.1: Add `nights`, `cards`, `ember`, and `light` sections to the zod schema with cross-field validation
  - [x] P1.T2.2: Author Swarmling, Spitter, Cinder, Brute alongside the Shade with first-night unlocks and fire damage
  - [x] P1.T2.3: Author the 8 cards with tag, max stacks, and declarative modifiers; add pistol magazine/reload fields
- [x] **P1.T3: Implement shared modifier resolution and light geometry** — covers: FR-7, FR-9
  - [x] P1.T3.1: `computeStats(base, loadout)` with additive-within-stat, multiplicative-across-stat stacking and caps
  - [x] P1.T3.2: `isInsideLight(position, fire, radius)` and per-night radius shrink helper
  - [x] P1.T3.3: Seeded offer/spawn derivation helpers on top of `createRng`
- [x] **P1.T4: Unit tests for protocol v3, content validation, modifiers, and seeding** — covers: FR-13, FR-14
- [x] **P1.T5: Compile-only adaptation of the client dispatch and server placeholders; evidence file** — covers: FR-14

**Result:** Protocol v3 (`MAX_ENEMIES` 40, ember/projectile caps, pick/ready/offer/loadout tags, night/phase/timer/light/embers/projectiles in snapshots), five-enemy content with behaviour-conditional validation, 10-night table, ember/light/run tuning, eight cards over four tags, and shared `computeStats`/`computeLight`/seeding helpers. No gameplay behaviour change.
**Checkpoint:** `507ea8e`
**Evidence:** `conductor/tracks/20261202-m1b-night-loop/verification/phase-1.md`

## Phase 2: Night Clock and Pressure Spawning

- **Goal:** A room advances through nights on a timer, spawning scaled pressure from all five trash kinds, and ends on defeat.
- **Depends on:** Phase 1
- **Covers:** FR-1, FR-2, FR-3, FR-4, AC-1, AC-3, AC-4
- **Touches:** `server/src/sim/**`, `server/src/server.ts`, `tests/unit/**`, `tests/integration/**`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **P2.T1: Night state machine with a content-overridable clock** - covers: FR-1
  - [x] P2.T1.1: `night`, `phase`, `remainingMs`, with `createServer` accepting a night-table override for tests
  - [x] P2.T1.2: Night 1 scripted tutorial (swarmlings + one Shade); nights 2-10 from the table
- [x] **P2.T2: Threat-point pulse allocator** - covers: FR-2
  - [x] P2.T2.1: Spend pulse points every 5 s, carry leftovers, respect first-night unlocks and the 40 cap
  - [x] P2.T2.2: Apply night HP scaling and 1-4 player HP/spawn scaling; pause while the room is empty
- [x] **P2.T3: Trash enemy simulation** - covers: FR-3, FR-4
  - [x] P2.T3.1: Swarmling swarm chase and Brute heavy chase with per-kind contact damage
  - [x] P2.T3.2: Spitter keep-distance behavior and server-simulated glob projectiles
  - [x] P2.T3.3: Cinder fire charge and detonation; fire damage only from Shade/Cinder/Brute
- [x] **P2.T4: Server snapshot and fire-damage wiring for the new state** - covers: FR-1, FR-4
- [x] **P2.T5: Unit and integration tests for pulses, scaling, roster behaviors, and shared night state** - covers: AC-1, AC-3, AC-4

**Result:** Night clock, dawn/victory flow, pressure allocator, five trash behaviours, globs, per-kind fire damage, and live snapshot fields landed. `bun run verify` 410 tests; integration 62 tests.
**Checkpoint:** `820943a`
**Evidence:** `conductor/tracks/20261202-m1b-night-loop/verification/phase-2.md`

## Phase 3: Embers, Dawn, and Upgrade Loadouts

- **Goal:** Kills feed embers, dawn heals/revives and offers private cards, and the server owns validated loadouts.
- **Depends on:** Phase 2
- **Covers:** FR-5, FR-6, FR-7, FR-11, AC-2, AC-5, AC-6, AC-10
- **Touches:** `shared/src/protocol.ts`, `server/src/sim/**`, `server/src/server.ts`, `tests/unit/**`, `tests/integration/**`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **P3.T1: Ember drops, pickup, carry cap, deposit, and downed drop** - covers: FR-5
  - [x] P3.T1.1: Pity counter with low-fire threshold and swarmling half-count
  - [x] P3.T1.2: 24 px pickup, 40 px auto-deposit for +5 HP, drop on downed
- [x] **P3.T2: Dawn transition** - covers: FR-6
  - [x] P3.T2.1: Clear trash, heal fire +15, revive downed at 50%, shrink light 5 px
  - [x] P3.T2.2: 20 s dawn with all-ready skip, then next night or victory
- [x] **P3.T3: Offers, picks, stacking, and catch-up** - covers: FR-7, FR-11
  - [x] P3.T3.1: D19 offer algorithm: valid pool, tag guarantee, duplicate fallback
  - [x] P3.T3.2: Server-side pick validation, max stacks, private loadout broadcast, tag-only visibility
  - [x] P3.T3.3: Smart auto-pick on timeout; banked catch-up picks offered at the next dawn
- [x] **P3.T4: Server-side loadout stats for damage caps and HP; client movement/dash/light applied in Phase 4** - covers: FR-7, FR-9
- [x] **P3.T5: Unit and integration tests for embers, dawn, offers, stacking, and catch-up** - covers: AC-2, AC-5, AC-6, AC-10

**Result:** Embers drop on pity and are carried/deposited or lost on down; dawn heals,
revives at half the loadout max HP, shrinks the light, and owes picks; offers are
private, validated, stack-capped, tag-guaranteed, auto-picked on timeout, and catch-up
banked for late joiners. Server hit caps use the loadout damage ceiling.
**Checkpoint:** `9037886`
**Evidence:** `conductor/tracks/20261202-m1b-night-loop/verification/phase-3.md`

## Phase 4: Client Night HUD, Dawn Cards, Reload, and Light

- **Goal:** The client shows the run and lets each player pick cards, reload, and read the light.
- **Depends on:** Phase 3
- **Covers:** FR-6 (UI), FR-8, FR-9, FR-12, AC-7, AC-8, AC-9 (UI)
- **Touches:** `client/src/**`, `client/index.html`, `tests/unit/client-*.test.ts`, `client/src/styles/**`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P4.T1: Render the new world state** - covers: FR-3, FR-5
  - [x] P4.T1.1: Four new enemy silhouettes by kind, spitter globs, ground embers
  - [x] P4.T1.2: Fire light radius with per-night shrink and dropped-ember pickup feedback
- [x] **P4.T2: Ammo and reload state machine** - covers: FR-8
  - [x] P4.T2.1: 12-round magazine, auto-reload, fire lock, movement retained, in-light reload bonus
  - [x] P4.T2.2: HUD rounds and reload progress
- [x] **P4.T3: Functional light conditions** - covers: FR-9, AC-8
  - [x] P4.T3.1: Inside/outside detection from snapshot fire and radius; +2 HP/s after 3 s, +10% fire rate
  - [x] P4.T3.2: Slow Warmth, Wider Hearth, and Night Eyes conditions applied from the local loadout
- [x] **P4.T4: Night HUD, dawn overlay, and end overlays** - covers: FR-6, FR-12
  - [x] P4.T4.1: Night number, timer, fire HP, embers, teammate pips with downed state
  - [x] P4.T4.2: Private 3-card overlay with stacks, tags, Ready, countdown, and smart auto-pick
  - [x] P4.T4.3: Victory overlay (nights, kills, seed copy, Restart) and defeat variants
- [x] **P4.T5: Unit tests for ammo, light conditions, card stat display, and overlay state** - covers: AC-7

**Result:** The client now renders the night HUD, all five enemy silhouettes,
spitter globs, dropped embers and the light circle; the pistol has a 12-round
magazine with auto-reload and an inside-light bonus; light conditions drive
regeneration, fire rate, damage, speed and dash cooldown; and private dawn
offers plus victory/defeat overlays are wired to the v3 wire. A dawn transition
resets the magazine and releasing a hidden overlay returns keyboard focus.

**Checkpoint:** `0bda83f`

**Evidence:** [verification/phase-4.md](./verification/phase-4.md)

## Phase 5: End-to-End Proof, Determinism, and Docs

- **Goal:** The full 10-night loop is proven automatically and documented.
- **Depends on:** Phase 4
- **Covers:** FR-10, FR-13, AC-9, AC-12, AC-13, NFR-1, NFR-3, NFR-4, NFR-6
- **Touches:** `tests/**`, `README.md`, `client/src/debug.ts`, `client/src/game/game.ts`
- **Verification:** `bun run verify && bun run test:integration && bun run test:coverage && docker build -t emberfall:test . && bun run smoke:container && bun run test:e2e:smoke`
- **Status:** verified

- [x] **P5.T1: Fast-forward integration test from night 1 to victory with shortened content timings** - covers: FR-10, AC-9
- [x] **P5.T2: Same-seed determinism test for card offers and spawn picks** - covers: FR-13, AC-13
- [x] **P5.T3: Snapshot budget test at 40 enemies and four players** - covers: NFR-1
- [x] **P5.T4: Extend the two-client E2E for night HUD, ammo, and light presence** - covers: FR-12, NFR-6
- [x] **P5.T5: README night loop, controls, limits, and measurement of verify time** - covers: NFR-4

**Result:** `tests/integration/full-run.test.ts` drives a real two-client server through
all ten shortened nights to `phase === victory`; same-seed offers and spawn picks are
proven deterministic; the four-player/forty-enemy snapshot is 1004 bytes under the
8192 cap; the container two-client smoke covers the night HUD, ammo, and light; and
the README documents the loop, controls, and M1b limits. The primary's first E2E run
exposed an inherited late-invulnerability race (the room ended as defeat before the
night-state assertions); invulnerability is now installed immediately after join, and
the final smoke passed in 25.3 s. All verification commands, the container build, the
container smoke, and the browser smoke pass.

**Checkpoint:** `7cb34c1`

**Evidence:** [verification/phase-5.md](./verification/phase-5.md)

## Phase R1: Review Fixes

- **Goal:** Resolve the round-1 review findings, including the High pierce rate-limit bug.
- **Depends on:** Phase 5
- **Covers:** FR-3, FR-7, FR-12, FR-14, NFR-5, NFR-7, AC-6, AC-10, AC-11
- **Touches:** `server/src/**`, `client/src/**`, `shared/src/**`, `content/src/**`, `tests/**`, `conductor/tracks/20261202-m1b-night-loop/verification/**`
- **Verification:** `bun run verify && bun run test:integration && bun run test:coverage`
- **Status:** verified

- [x] **R1.T1: Make pierce hits pass the hit-rate guard** - covers: FR-7, AC-6
  - [x] R1.T1.1: Allow up to `pierce + 1` distinct bodies per shot sequence, dedupe `(seq, enemyId)`, and keep a cadence-safe global cap
  - [x] R1.T1.2: Add a three-body single-shot regression and update the rate-limit tests
- [x] **R1.T2: Send the real decode error code** - covers: FR-14, AC-11
  - [x] R1.T2.1: Reply with `version_mismatch` for a v2 frame and add an integration test
- [x] **R1.T3: Render scaled enemy HP bars correctly** - covers: FR-3, NFR-5
  - [x] R1.T3.1: Carry `maxHp` in `SnapshotEnemy`, populate it server-side, and use it in the visual
- [x] **R1.T4: Correct the exit-proof and catch-up evidence** - covers: AC-10
  - [x] R1.T4.1: Mark the browser playtest PARTIAL for balance/feel, cite `night.test.ts` for night-4/dawn catch-up, and keep the sibling playtest as the human check
- [x] **R1.T5: Put teammate pips at bottom center** - covers: FR-12, NFR-5
- [x] **R1.T6: Move sim tuning into content** - covers: NFR-7
- [x] **R1.T7: Trap and restore focus in the dawn modal** - covers: NFR-5
- [x] **R1.T8: Re-run all gates and record `verification/phase-R1.md`** - covers: AC-12

**Result:** All eight review findings are fixed. Pierce hits are deduped per `(seq, enemyId)` and capped at `pierce + 1` bodies per sequence behind a 20/s global bucket; codec failures forward their real code (`version_mismatch`); scaled enemy `maxHp` rides the snapshot and drives the HP bar; the debug playtest is recorded as PARTIAL; the roster sits bottom-centre; sim tuning lives in `content/src/tuning.ts`; the dawn modal traps and restores focus; AC-10 cites the correct tests.
**Checkpoint:** `a208d17`
**Evidence:** `verification/phase-R1.md`

