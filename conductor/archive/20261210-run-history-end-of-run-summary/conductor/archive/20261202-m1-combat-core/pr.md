## Summary

M1a is the first playable slice of Emberfall: two to four players join a private room, move and dash around the campsite, shoot Shades with the pistol, watch the campfire drain under contact, see teammates' HP and kills in the HUD, go down, and lose the room when the last player falls. The server owns enemies, the fire, HP, kills, and room end; clients own movement and projectiles but every hit is range-, damage-, liveness-, and rate-checked.

This is the combat core only. Waves, nights, upgrades, revive, audio, and the Gaunt remain M1b/M2.

## Track

- **ID:** `20261202-m1-combat-core`
- **Type:** `mvp`
- **Spec:** [`conductor/archive/20261202-m1-combat-core/spec.md`](conductor/archive/20261202-m1-combat-core/spec.md)
- **Plan:** [`conductor/archive/20261202-m1-combat-core/plan.md`](conductor/archive/20261202-m1-combat-core/plan.md)
- **Review:** [`conductor/archive/20261202-m1-combat-core/review.md`](conductor/archive/20261202-m1-combat-core/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Protocol v2, Content, and Shared Geometry | v2 wire, typed content, collision math | verified | `4203e03` | additive `enemyContact` follows in Phase 3 |
| 2: Server Fire, Player HP, and Room End | server-owned fire, HP, downed, ended | verified | `212d4a3` | reported positions resolved against obstacles |
| 3: Shade Simulation | spawn, flow-field chase, contact, respawn | verified | `93fc0d1` | 16 px field every 200 ms; 6-shade cap |
| 4: Damage Pipeline | validated hits, kills, shot relay | verified | `6d886c0` | reject order rate → downed → enemy → damage → range |
| 5: Client Combat | render, pistol, dash, HUD, overlays | verified | `f5ec9a9` | contact radius fixed to the enemy body |
| 6: End-to-End Proof | integration loop, container E2E, README, coverage | verified | `3ae3d97` | snapshot budget 473 B of 8 KiB |
| R1: Review Fixes | F1–F8 from the round-1 review | verified | `4cad89b` | seeded RNG, E2E kill, codec ranges |
| R2: Round-2 Review Fixes | N1–N4 from the delta re-review | verified | `c9447f8` | clamp shot origin, gate debug bridge |

## Requirements

- [x] `FR-1` — protocol v2 carries HP/downed, fire HP, bounded enemies; v1 rejected (`tests/unit/protocol.test.ts`)
- [x] `FR-2` — pistol, Shade, campsite are typed, validated content (`tests/unit/content.test.ts`)
- [x] `FR-3` — shared collision stops players, enemies, projectiles (`tests/unit/geometry.test.ts`)
- [x] `FR-4` — ≤ 6 Shades spawn, flow-field chase, contact, 8 s respawn (`tests/integration/shades.test.ts`)
- [x] `FR-5` — pistol 3/s, dash 320 px/s × 0.16 s, 1.4 s cooldown, no i-frames (`tests/unit/client-projectiles.test.ts`, `client-dash.test.ts`)
- [x] `FR-6` — server-validated hits, damage, kills, clamped shot origin (`tests/integration/damage.test.ts`)
- [x] `FR-7` — fire 100 HP, 4/s per adjacent Shade, ends at 0 (`tests/unit/shade.test.ts`, `world.test.ts`)
- [x] `FR-8` — players 100 HP, 10 per contact tick, downed at 0, all-down ends (`tests/integration/combat-loop.test.ts`)
- [x] `FR-9` — arena, fire, Shades, trails, hit flash, HUD, overlays (`client/src/render/combat.ts`, browser + E2E)
- [x] `FR-10` — two clients demonstrate the loop from the built container (`tests/e2e/smoke.spec.ts`)
- [x] `NFR-1` — 20 Hz, ≤ 6 enemies, 473 B snapshot; 60 fps unmeasured (debt)
- [x] `NFR-2` — malformed, oversized, non-finite, and out-of-order frames rejected without stopping the tick
- [x] `NFR-3` — 97.71% lines on `shared/`/`server/`, 80% gate; `client/` excluded
- [x] `NFR-4` — verify ~7 s, PR CI under 5 min, no PR deploy
- [x] `NFR-5` — WASD/arrows, mouse aim, hold LMB, Space dash; text and motion cues, not colour alone
- [x] `NFR-6` — M0 room behavior intact (309 unit / 61 integration tests)
- [x] `AC-1` — same fire HP and enemy ids on two clients (`tests/integration/combat-loop.test.ts`)
- [x] `AC-2` — three 8-damage hits kill a 24 HP Shade and credit one kill
- [x] `AC-3` — dead, out-of-range, over-damage, and rate-limited hits rejected with HP unchanged
- [x] `AC-4` — obstacles stop walks, dashes, and projectiles; bounds hold
- [x] `AC-5` — Shades gnaw the fire at 4/s and the room ends at 0
- [x] `AC-6` — downed stops play; all-down ends; E2E shows the downed marker
- [x] `AC-7` — v1 frames rejected, v2 room keeps serving
- [x] `AC-8` — dash ≈51 px; a second dash inside 1.4 s is ignored
- [x] `AC-9` — verify, integration, coverage, container smoke, and the two-client E2E pass

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static + unit + build | `bun run verify` | pass — 67 files, 309 tests, both builds | `conductor/archive/20261202-m1-combat-core/verification/integrated.md` |
| integration | `bun run test:integration` | pass — 61 tests | same |
| coverage | `bun run test:coverage` | pass — 97.71% lines (gate 80%) | same |
| container | `docker build -t emberfall:test .` + `bun run smoke:container` | pass — `/health` 200 on port 32782 | same |
| two-client E2E | `bun run test:e2e:smoke` | pass — `1 passed (11.0 s)` | same |

## Media

Night one in the campsite: Aria alone, four Shades closing on the fire (90/100), HP and dash in the HUD, captured at `c9447f8`.

![Night one in the campsite](https://github.com/user-attachments/assets/80beafc8-f8d6-4c5e-a177-2efb7a077082)

## Review

- **Verdict:** `PASS WITH FINDINGS`
- **Rounds:** 3
- **Fixed:** 12 findings (F1–F8, N1–N4)
- **Accepted/deferred:** 2 (N5 E2E count-poll flake, N6 unclamped cosmetic trail — see `review.md`)

## Deviations and risks

- Tag 12 `enemyContact` was added without bumping `PROTOCOL_VERSION`; it is additive and ignored by older clients in the same room.
- Phase 3 widened its Touches to `server/src/server.ts` for spawn/contact broadcasting; Phase 5 widened to `server/src/sim/world.ts` to send the enemy body radius.
- `MAX_SHADES = 6` is the gameplay cap; `MAX_ENEMIES = 8` remains the snapshot cap.
- Player movement and positions stay client-owned (spec design); the shot-origin clamp closes the origin-only exploit but not a client that lies about its position. Anti-cheat is out of scope for private rooms.
- The `?debug=1` bridge grants auto-aim at the server's 5/s hit bucket. It is unauthenticated but PvE-only with no persisted score; it exists so the container E2E can drive a real kill.
- N5: the E2E count poll can false-fail if a Shade spawns mid-sequence; the target-id assertion is the actual proof. CI retries mask it; local runs can flake.

## Follow-ups

- N5: remove the redundant count polls, keep the target-id assertion.
- N6: relay the clamped origin in `shotEvent` or comment the intentional raw trail.
- Measure NFR-1's 60 fps target and add client render coverage.
- M1b: waves, nights, upgrade cards, revive, 5 enemies, Warden, audio.

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>
```

No migrations or persisted data. Reverting removes the combat loop and returns the room to the M0 movement-only state.

