## Summary

M1b turns the combat sandbox into a run: ten nights of pressure-scaled enemies, a campfire that can be lost, embers that heal it, private dawn card picks, ammo and reload, a functional light radius, and a real victory/defeat ending. The server now owns night state, embers, spawns, and loadouts; clients render the full night HUD and dawn flow.

## Track

- **ID:** `20261202-m1b-night-loop`
- **Type:** `mvp`
- **Spec:** [`conductor/archive/20261202-m1b-night-loop/spec.md`](conductor/archive/20261202-m1b-night-loop/spec.md)
- **Plan:** [`conductor/archive/20261202-m1b-night-loop/plan.md`](conductor/archive/20261202-m1b-night-loop/plan.md)
- **Review:** [`conductor/archive/20261202-m1b-night-loop/review.md`](conductor/archive/20261202-m1b-night-loop/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Protocol v3, Night Content, and Modifier Math | Night/ember/loadout wire and data, light math | verified | `507ea8e` | Compile-only server/client adaptation |
| 2: Night Clock and Pressure Spawning | Ten-night clock, threat pulses, five behaviours | verified | `820943a` | Test-overridable night timings |
| 3: Embers, Dawn, and Upgrade Loadouts | Ember pity/deposit, private offers, server picks | verified | `9037886` | `MAX_HP` 200 with `BASE_MAX_HP` 100 |
| 4: Client Night HUD, Dawn Cards, Reload, and Light | HUD, reload, light, dawn/victory overlays | verified | `0bda83f` | Dawn resets the magazine; overlay focus handling |
| 5: End-to-End Proof, Determinism, and Docs | Ten-night run, determinism, budget, E2E, README | verified | `7cb34c1` | Debug-assisted playtest recorded PARTIAL |
| R1: Review Fixes | Pierce guard, v2 code, scaled bars, layout, focus | verified | `a208d17` | All eight review findings fixed |

## Requirements

- [x] `FR-1` - Ten-night state machine with night/dawn/victory/defeat and identical client view
- [x] `FR-2` - Five-second threat pulses, carried points, 40 cap, night/player scaling
- [x] `FR-3` - Five trash kinds with `firstNight` unlocks; server simulation
- [x] `FR-4` - Only Shade/Cinder/Brute damage the fire; per-kind contact and fuse rules
- [x] `FR-5` - Ember pity, Swarmling half weight, pickup/cap/deposit/drop, HUD carried
- [x] `FR-6` - Dawn clears trash, heals +15, revives at 50%, shrinks light, all-ready skip
- [x] `FR-7` - Eight cards, private 1-of-3 valid offers, tag guarantee, server picks, stacking
- [x] `FR-8` - 12-round magazine, 1.2 s auto-reload, fire lock, in-light 20% faster reload
- [x] `FR-9` - 160 px light, 5 px/night shrink, inside regen after 3 s, +10% fire rate
- [x] `FR-10` - Immediate defeat at fire 0/team wipe; night-10 victory, no endless
- [x] `FR-11` - Late-join catch-up banking and dawn-join handling
- [x] `FR-12` - Night HUD, bottom-centre teammate pips, private dawn overlay, Ready
- [x] `FR-13` - Room-code seed reproduces spawns and offers; seed shown on victory
- [x] `FR-14` - Protocol v3; v2 rejected with `version_mismatch` while v3 serves
- [x] `NFR-1` - 20 Hz snapshots; 1164/8192 bytes at four players and forty enemies
- [x] `NFR-2` - Malformed frames rejected without stopping the tick
- [x] `NFR-3` - 95.34% line coverage on the measured `shared/`/`server/` scope
- [x] `NFR-4` - Verify 19.1 s locally and the PR CI budget is respected
- [x] `NFR-5` - Remap/labels/contrast; roster and focus probes at 1280×720
- [x] `NFR-6` - M0/M1a room, movement, codec, and E2E suites still pass
- [x] `NFR-7` - Run/sim tuning lives in `content/src/tuning.ts`
- [x] `NFR-8` - Server-authoritative phase, embers, offers, picks, and loadouts
- [x] `AC-1` - Two clients share night, phase, and timer
- [x] `AC-2` - Dawn effects are visible and correct
- [x] `AC-3` - Pressure budget, cap, and scaling hold
- [x] `AC-4` - Unlocks and fire-damage sources match content
- [x] `AC-5` - Ember rules hold across kills, pickup, deposit, down, and full fire
- [x] `AC-6` - Offers are valid; maxed picks are refused; pierce lands all bodies
- [x] `AC-7` - Ammo and reload behave; E2E shows `Ammo 12/12`
- [x] `AC-8` - Light regen and fire-rate conditions match the rules
- [x] `AC-9` - Defeat and victory overlays; no continuation after victory
- [x] `AC-10` - Night-4 catch-up is unit-proven; integration covers night 2
- [x] `AC-11` - A real v2 frame gets `version_mismatch`; v3 still joins
- [x] `AC-12` - Local verification and the two-client E2E pass
- [x] `AC-13` - Same seed reproduces offers, queue, spawns, and stepped movement

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static | `bun run verify` | pass - 101 files, 119 formatted, 42 files / 492 tests, 22.76 s | `conductor/archive/20261202-m1b-night-loop/verification/integrated.md` |
| integration | `bun run test:integration` | pass - 9 files / 67 tests | same |
| coverage | `bun run test:coverage` | pass - 95.46 / 90.02 / 98.46 / 95.34 | same |
| container | `bun run smoke:container` | pass - `/health` 200 on port 32819 | same |
| e2e | `bun run test:e2e:smoke` | pass - `1 passed (16.4 s)` | same |

## Media

Night HUD and private dawn offer captured at `51054a5`:

![Night HUD with fire, night timer, enemies, ammo, embers, and the bottom-centre teammate row](../../../.conductor/media/20261202-m1b-night-loop/night-hud.png)

![Private dawn offer with three cards, stack counts, tags, countdown, and Ready](../../../.conductor/media/20261202-m1b-night-loop/dawn-cards.png)

## Review

- **Verdict:** `PASS WITH FINDINGS`
- **Rounds:** 2
- **Fixed:** 8 findings
- **Accepted/deferred:** 2 Low residuals (socket-layer pierce test depth; an evidence citation corrected during doc sync)

## Deviations and risks

- `MAX_HP` is 200 as the wire ceiling, with `BASE_MAX_HP` 100 for unmodified players, so Thicker Cloak can exceed 100.
- The manual browser playthrough is recorded PARTIAL: it used `?debug=1`, invulnerability, and auto-targeting to verify progression and UI, not balance or feel. The sibling Blaze playtest remains the human exit check.
- The two-client E2E timeout is 45 s because the full night-HUD/kill/downed flow takes ~25 s.
- 60 fps remains unmeasured; snapshot budget and the E2E are the performance proof.
- The dawn/victory modals trap focus; the lobby and defeat overlay keep the existing M1a behavior.

## Follow-ups

- Add a socket-level three-body single-shot/cadence test (L1).
- Run the sibling Blaze balance/feel playtest through night 3.
- Measure 60 fps on a mid-range desktop.

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

No migrations or persisted data; protocol v3 is a clean version break, so rollback must also revert the client and server together.
