# Boss Framework and the Warden (Night 5) — Implementation Plan

> **Branch:** `feat/20261205-warden-boss`
> **Base:** `main` @ `55c4f62220f18de254f2f3661ca1f91634e1570c`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Content contract and v7 wire

- **Goal:** The Warden is validated content, night 5 references it, and the v7 boss snapshot/event round-trips.
- **Depends on:** none
- **Covers:** FR-1, FR-3, AC-2, AC-16
- **Touches:** `content/src/**`, `shared/src/**`, `tests/unit/content.test.ts`, `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P1.T1: Boss schema and Warden data** — covers: FR-1
  - [x] **P1.T1.1:** Add strict boss, attack, phase, summon, enrage, and reward schemas; validate unique boss ids/kinds and night references at load.
  - [x] **P1.T1.2:** Add `content/src/bosses.ts` with the Warden contract: kind 6, HP base and per-player rule, radius, speeds, standoff, four attacks, phases, caps, enrage, rewards.
  - [x] **P1.T1.3:** Mark night 5 with `bossId: 'warden'`; leave nights 1–4 and 6–10 untouched; export the boss data from `content/src/index.ts`.
- [x] **P1.T2: Protocol v7** — covers: FR-3
  - [x] **P1.T2.1:** Bump `PROTOCOL_VERSION` to 7; add `SnapshotBoss`, `BossAttackMessage`, and `serverTimeMs` to the shared types and message union.
  - [x] **P1.T2.2:** Implement the boss snapshot block and boss attack event in `codec.ts`; reject v6 with `version_mismatch`.
  - [x] **P1.T2.3:** Extend the snapshot budget test to include a populated boss block.
- [x] **P1.T3: Content and wire unit coverage** — covers: AC-2, AC-16
  - [x] **P1.T3.1:** Prove the Warden HP rule yields 1,600 / 2,400 / 3,200 / 4,000.
  - [x] **P1.T3.2:** Prove invalid boss data (duplicate kind, unknown night boss, missing attack field) fails load.
  - [x] **P1.T3.3:** Prove a v7 boss snapshot and attack event round-trip and a v6 header is rejected.

## Phase 2: Boss lifecycle, movement, and death

- **Goal:** Night 5 spawns the Warden after its warning, paths to standoff, transitions at 60%, and pays its death rewards exactly once.
- **Depends on:** Phase 1
- **Covers:** FR-2, FR-4, FR-9, FR-12, AC-1, AC-7, AC-10
- **Touches:** `server/src/sim/**`, `server/src/server.ts`, `tests/unit/boss.test.ts`, `tests/integration/night-loop.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P2.T1: Boss state and entry** — covers: FR-2, FR-4
  - [x] **P2.T1.1:** Add `BossState` and `world.boss`; create, clear, and reset it on start, jump, restart, end, and defeat.
  - [x] **P2.T1.2:** Spawn the Warden on the marked night after a 1 s warning at the least-occupied clear spawn point; keep it untargetable until active; choose deterministically from the room seed.
  - [x] **P2.T1.3:** Path to the 40 px standoff with the flow field; fire-only aggro; no gnaw; soft-push reported player positions out of the boss radius.
  - [x] **P2.T1.4:** Publish the boss block and `serverTimeMs` in every snapshot; keep non-boss snapshots at the v7 shape with `boss: null`.
- [x] **P2.T2: Phase transition** — covers: FR-9
  - [x] **P2.T2.1:** At 60% HP, cancel the current attack, enter a 1.2 s stagger, shatter the shield permanently, and raise speed by 30%.
  - [x] **P2.T2.2:** Open the 4 s weak-point window at the transition and expose phase, shield, and weak-point state in the snapshot.
- [x] **P2.T3: Death and rewards** — covers: FR-12
  - [x] **P2.T3.1:** On death, drop 3 embers at the corpse, heal the fire 10, bank one pick for every connected player, and end the night immediately.
  - [x] **P2.T3.2:** Guarantee the death path is idempotent: a second killing hit in the same tick pays nothing and does not end dawn twice.
- [x] **P2.T4: Lifecycle tests** — covers: AC-1, AC-7, AC-10
  - [x] **P2.T4.1:** Integration test the night-5 warning, untargetable window, active entry, and nights 4/6 regression.
  - [x] **P2.T4.2:** Unit test the 60% transition, stagger, shield shatter, speed change, and weak-point timer.
  - [x] **P2.T4.3:** Unit test death rewards, banked picks for downed players, and the single night-end.

## Phase 3: Shield, weak point, and attacks

- **Goal:** Bash, Wall, and Slam resolve with the GDD geometry and timings, and weak-point damage is doubled only inside its window.
- **Depends on:** Phase 2
- **Covers:** FR-5, FR-6, FR-7, FR-10, AC-3, AC-4, AC-5, AC-8
- **Touches:** `server/src/sim/**`, `server/src/server.ts`, `tests/unit/boss.test.ts`, `tests/integration/combat-loop.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P3.T1: Bash and Slam geometry** — covers: FR-5, FR-7
  - [x] **P3.T1.1:** Resolve Bash against a 90° / 70 px cone and Slam against a 90 px circle after their wind-ups; emit the player hitbox event and apply fire damage only when the fire is inside the shape.
  - [x] **P3.T1.2:** Apply the 3.5 s and 6 s cooldowns, the active/recovery windows, the 80 px Bash knockback, and the phase-2-only Slam gate.
- [x] **P3.T2: Shield Wall** — covers: FR-6
  - [x] **P3.T2.1:** Hold the wall for 3 s, halve movement speed, and reject hit reports whose shot origin is inside the front arc.
  - [x] **P3.T2.2:** Expose the shield state and wall timing in the snapshot and attack event.
- [x] **P3.T3: Weak-point damage** — covers: FR-10
  - [x] **P3.T3.1:** Double accepted damage after validation while the window is open; leave it at 1× outside; clamp the result and run the death check once.
  - [x] **P3.T3.2:** Open the window on the phase transition and 4 s after each Slam impact.
- [x] **P3.T4: Combat tests** — covers: AC-3, AC-4, AC-5, AC-8
  - [x] **P3.T4.1:** Prove cone/circle inclusion, fire-only-if-inside, knockback, and cooldown boundaries.
  - [x] **P3.T4.2:** Prove a front-arc hit is rejected and a rear-arc hit is accepted during the wall.
  - [x] **P3.T4.3:** Prove weak-point 2× and non-window 1× against the validated ceiling.

## Phase 4: Summons, enrage, pressure, and regressions

- **Goal:** Boss adds, the 50% pressure rule, the 120 s enrage, and non-boss nights all behave exactly as specified.
- **Depends on:** Phase 3
- **Covers:** FR-8, FR-11, FR-13, FR-18, AC-6, AC-9, AC-11
- **Touches:** `server/src/sim/**`, `content/src/tuning.ts`, `tests/unit/boss.test.ts`, `tests/unit/pressure.test.ts`, `tests/integration/full-run.test.ts`, `tests/integration/victory-entry.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P4.T1: Summons and caps** — covers: FR-8
  - [x] **P4.T1.1:** Phase 1 summons 3 Swarmlings every 12 s with a 6-alive cap; phase 2 summons 2 Cinders every 15 s.
  - [x] **P4.T1.2:** Cap boss adds at 12 alive, keep pulse trash outside that cap, and place summons in clear space around the boss.
- [x] **P4.T2: Pressure and enrage** — covers: FR-11, FR-13
  - [x] **P4.T2.1:** Spend 50% of pulse points while the Warden lives and stop the 70 s night timer from ending the boss night.
  - [x] **P4.T2.2:** At 120 s, shorten attack cooldowns by 25%, stop summons, and expose the enrage timer in the snapshot.
- [x] **P4.T3: Non-boss regressions** — covers: FR-18
  - [x] **P4.T3.1:** Prove nights without a boss still end at their table duration and spawn their normal roster.
  - [x] **P4.T3.2:** Re-run the flare, stoke, revive, and dawn regression suites.
- [x] **P4.T4: Rule tests** — covers: AC-6, AC-9, AC-11
  - [x] **P4.T4.1:** Prove the summon caps, including a summon attempted at the cap.
  - [x] **P4.T4.2:** Prove the enrage cooldown change and summon stop.
  - [x] **P4.T4.3:** Prove 50% pressure and the boss-night clock.

## Phase 5: Client presentation

- **Goal:** The Warden, shield, telegraphs, warning, HUD, and death FX render from the v7 snapshot and events, with the shape fallback intact.
- **Depends on:** Phase 4
- **Covers:** FR-14, FR-15, FR-16, AC-12, AC-13, AC-14
- **Touches:** `client/public/art/**`, `client/src/**`, `tests/unit/art-*.test.ts`, `tests/unit/client-*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P5.T1: Boss art and fallback** — covers: FR-16
  - [x] **P5.T1.1:** Add the Tiny Dungeon knight and shield entries to the manifest and license note; prove `fetch-assets:check` still validates.
  - [x] **P5.T1.2:** Load the boss and shield textures, apply the cold-shadow tint and amber weak-point overlay, and fall back to shapes when art is off or missing.
- [x] **P5.T2: Snapshot and event plumbing** — covers: FR-3, FR-14, FR-15
  - [x] **P5.T2.1:** Handle the boss snapshot and `bossAttack` event in `connection.ts`.
  - [x] **P5.T2.2:** Store the boss, current attack, and server-time offset in `game.ts`/`main.ts`; expose the boss to the HUD and renderers.
- [x] **P5.T3: Rendering and HUD** — covers: FR-14, FR-15
  - [x] **P5.T3.1:** Draw the boss, separate shield, weak-point glow, entry warning marker, and death/shield-shatter FX.
  - [x] **P5.T3.2:** Draw cone, circle, front-arc, and summon telegraphs in danger red with a white edge, timed to the server impact within 100 ms.
  - [x] **P5.T3.3:** Add the boss HP bar, phase, shield state, and enrage countdown; hide the night countdown on boss nights.
- [x] **P5.T4: Client tests** — covers: AC-12, AC-13, AC-14
  - [x] **P5.T4.1:** Prove the manifest and fallback paths.
  - [x] **P5.T4.2:** Prove telegraph scheduling from a server-timed event and the warning marker.
  - [x] **P5.T4.3:** Prove the HUD state mapping (phase, shield, enrage, hidden night clock).

## Phase 6: Dev tools, container E2E, and docs

- **Goal:** The boss is drivable from the dev console, the rebuilt container E2E proves the critical path, and docs match the shipped behavior.
- **Depends on:** Phase 5
- **Covers:** FR-17, AC-15, AC-17
- **Touches:** `server/src/dev.ts`, `client/src/dev/**`, `tests/e2e/**`, `tests/integration/dev-console.test.ts`, `README.md`, `docs/GDD.md`
- **Verification:** `bun run verify && docker build -t emberfall:test . && bun run test:e2e:smoke`
- **Status:** verified

- [x] **P6.T1: Boss dev verbs** — covers: FR-17
  - [x] **P6.T1.1:** Implement `boss warden`, `boss hp <n>`, `boss phase <1|2>`, `boss attack <bash|wall|slam|summon>`, and `boss weakpoint <on|off>` under `DEV_TOOLS=1`.
  - [x] **P6.T1.2:** Update autocomplete and dev-console tests; prove every verb is refused without the flag.
- [x] **P6.T2: Container E2E** — covers: AC-17
  - [x] **P6.T2.1:** Add a two-client boss spec that drives warning, shield block, phase transition, weak point, and death.
  - [x] **P6.T2.2:** Register the spec in `run-smoke.ts`, rebuild `emberfall:test`, and run the container suite.
- [x] **P6.T3: Documentation** — covers: AC-17
  - [x] **P6.T3.1:** Update README limits: night 5 has a Warden; night 7 remains trash; audio and Gaunt remain absent.
  - [x] **P6.T3.2:** Record the GDD deltas: 40 px standoff, boss-night clock, flare withdrawal, deferred attack audio.

## Phase R1: Review Fixes

- **Goal:** Resolve review findings F1, F2, F4, F5, F6, F7, and F9; record F3, F8, and F10 as debt.
- **Depends on:** Phase 6
- **Covers:** F1, F2, F4, F5, F6, F7, F9
- **Touches:** `client/src/game/game.ts`, `client/src/game/boss.ts`, `tests/unit/client-boss.test.ts` (or a new Game-level client test), `server/src/sim/world.ts`, `tests/unit/boss.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **R1.T1: Cancel the client attack on a server-side phase transition (F1)** - covers: F1
- [x] **R1.T2: Synthesize the current attack on a mid-join snapshot (F2)** - covers: F2
- [x] **R1.T3: Size the Shield Wall tell to the engagement range (F4)** - covers: F4
- [x] **R1.T4: Add Game-level player-damage/timing tests (F5)** - covers: F5
- [x] **R1.T5: Start the enrage HUD countdown at 90 s (F6)** - covers: F6
- [x] **R1.T6: Use the spec attack priority (F7)** - covers: F7
- [x] **R1.T7: Resolve the boss by kind in the client (F9)** - covers: F9

**Result:** verified
**Checkpoint:** 5eb0a5c
**Evidence:** conductor/tracks/20261205-warden-boss/verification/phase-R1.md

## Phase R2: Review Fixes (Round 2)

- **Goal:** Resolve the round-2 finding N1 (Shield Wall tell has an inner hole over the standoff zone) and tighten N4's radius assertion; record N2 and N3 as debt.
- **Depends on:** Phase R1
- **Covers:** N1, N4
- **Touches:** `client/src/render/boss.ts`, `tests/unit/client-boss.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **R2.T1: Cover the near-field Shield Wall zone in the tell (N1)** - covers: N1
- [x] **R2.T2: Pin the wall telegraph radius to the pistol engagement range (N4)** - covers: N4

**Result:** verified. N1 and N4 fixed; Touches extended to `client/src/game/boss.ts` for the pure inner-radius helper (recorded as a deviation).
**Checkpoint:** 092c705
**Evidence:** conductor/tracks/20261205-warden-boss/verification/phase-R2.md
