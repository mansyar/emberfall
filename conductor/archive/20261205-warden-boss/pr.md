# The Boss Framework and the Warden

Night 5 stops being a trash placeholder. A cursed suit of armor walks out of the dark, raises a tower shield, and teaches the table to wait for the opening.

## Track

- Spec: [conductor/archive/20261205-warden-boss/spec.md](conductor/archive/20261205-warden-boss/spec.md)
- Plan: [conductor/archive/20261205-warden-boss/plan.md](conductor/archive/20261205-warden-boss/plan.md)
- Review: [conductor/archive/20261205-warden-boss/review.md](conductor/archive/20261205-warden-boss/review.md)
- Integrated verification: [conductor/archive/20261205-warden-boss/verification/integrated.md](conductor/archive/20261205-warden-boss/verification/integrated.md)

Source: GDD §15.1/§15.3 and roadmap RM-3.

## What happened

| Phase | Goal | Result | Checkpoint |
| --- | --- | --- | --- |
| 1 — Content contract and v7 wire | Warden content, night-5 marker, boss snapshot/event, protocol 7 | verified | `a409b03` |
| 2 — Boss lifecycle, movement, and death | Spawn/warning, standoff, soft push, phase transition, rewards, night end | verified | `ea6ff65` |
| 3 — Shield, weak point, and attacks | Bash, Shield Wall, Slam, weak-point damage, front-arc rejection | verified | `c8cf997` |
| 4 — Summons, enrage, pressure, regressions | Summon caps, 120 s enrage, 50% boss-night pressure, boss clock | verified | `64597ae` |
| 5 — Client presentation | Knight/shield art, boss HUD, server-timed telegraphs, FX, art-off fallback | verified | `d776df5` |
| 6 — Dev tools, container E2E, and docs | `boss` verbs, two-client boss spec, README/GDD | verified | `49da438` |
| R1 — Review fixes | Cancel reconciliation, mid-join synthesis, wall range, impact tests, HUD, priority, kind lookup | verified | `5eb0a5c` |
| R2 — Review fixes (round 2) | Near-field Shield Wall tell, exact radius assertion | verified | `092c705` |

Three defects were only visible once the thing ran:

1. **The Warden was immune to ordinary fire.** Projectile targets were built from the enemy list, and the boss lives outside it, so the two-client container spec could never kill him. Projectiles now include the active (not warning) boss and the debug attack hook resolves him by kind.
2. **A post-impact snapshot could deal the Bash twice.** The client clears the pending attack 100 ms after impact, but the server keeps reporting the active kind for another ~0.5 s. Synthesis with zero remaining impact time produced an instant second hit; `attackImpactMs <= 0` now refuses synthesis. The regression fails without the guard.
3. **The Shield Wall tell hid the players who needed it.** Widening the tell to the 520 px pistol range left a 182 px hole at `radius * 0.35`, exactly over the 40 px standoff and the defence ring, where the server still rejects shots. The band now starts at 24 px.

## Requirements

All 18 functional requirements, 8 non-functional requirements, and 17 acceptance criteria are covered. The load-bearing ones:

- [x] FR-2 Night 5 carries the Warden; 1 s edge warning, least-occupied spawn, untargetable until active; other nights unchanged
- [x] FR-3 v7 snapshot carries `serverTimeMs` and the boss block (`id`, kind, position, HP, phase, state, shield, weak point, enrage, warning, attack); a v6 peer is rejected
- [x] FR-4 Fire-only aggro, 40 px standoff, no gnaw, soft push, no contact damage
- [x] FR-5/6/7 Bash (0.7 s, 90°/70 px, 18 + 10 fire, 80 px knockback), Shield Wall (phase 1, 120° front, 3 s, 50% speed, blocks projectiles), Slam (phase 2, 90 px circle, 25 + 15 fire, 4 s weak point)
- [x] FR-9 At 60%: cancel the attack, 1.2 s stagger, permanent shield shatter, 4 s weak point, +30% speed
- [x] FR-8/11 Summons (3 Swarmlings, 6 cap; 2 Cinders in phase 2; 12 total), 120 s enrage (+25% attack speed, no more summons)
- [x] FR-12 Death pays 3 embers, +10 fire, one banked pick per connected player (including downed), and ends the night immediately
- [x] FR-13 The night clock never ends a boss night; boss-night trash runs at 50% pressure
- [x] FR-14/15/16 Boss HUD replaces the countdown, server-timed telegraphs in danger red with a white edge, knight + separate shield, amber weak point, shape fallback for `?art=off`
- [x] FR-17 `boss <warden|hp|phase|attack|weakpoint>` dev verbs; `boss gaunt` is still a clean rejection
- [x] FR-18 Non-boss nights, cards, stoke, revive, restart, and contact damage are unchanged
- [x] NFR-1 Snapshot 1,221 bytes (well under 8 KB); NFR-3 boss timers use `simTimeMs`, no wall-clock reads in the sim
- [x] NFR-6 Coverage gate — 92.74% statements / 86.46% branches / 95.6% functions / 92.70% lines

## Verification

| Layer | Command | Result |
| --- | --- | --- |
| Static + unit + build | `bun run verify` | pass — 163 files typechecked, oxlint clean, 185 formatted, 72 files / **1,116 tests**, both builds |
| Coverage | `bun run test:coverage` | pass — 92.74% statements / 86.46% branches / 95.6% functions / 92.70% lines; `world.ts` 92.94% |
| Assets | `bun run fetch-assets:check` | pass — 57 assets / 1,397,867 bytes |
| Container E2E | `docker build -t emberfall:test .` + `bun run test:e2e:smoke` | pass — **12/12** across 7 specs on the final code, including the two-client night-five Warden spec at 1.3 m |
| Production health | `GET /health` | 200 at deploy check |

The Warden spec proves both clients see the entry warning and boss HUD, a front shot is rejected by Shield Wall, the 60% transition shatters the shield, weak-point damage is 2×, and death opens dawn on both clients with no console errors.

## Media

No screenshot is attached to this autonomous PR. The visual proof is the two-client container boss spec (warning marker, boss HUD, 120° Shield Wall tell, shield shatter, weak point, death → dawn) plus the client unit tests for telegraph geometry and art resolution. The Warden art is the CC0 Tiny Dungeon knight (`actors/warden.png`) and separate shield (`actors/warden_shield.png`), cold-tinted with an amber weak point and a drawn-shape fallback under `?art=off`.

## Review

| Round | Verdict | Findings | Outcome |
| --- | --- | --- | --- |
| 1 | BLOCK | 1 High, 4 Medium, 5 Low | Phase R1 |
| 2 | PASS WITH FINDINGS | 1 Medium, 3 Low | Phase R2 |
| 3 | PASS | 0 | N1/N4 closed |

Nine findings closed. The High was real: after the server canceled the attack at the 60% transition, the client kept the pending event and still applied its damage. The round-2 Medium was the near-field telegraph hole described above. Accepted debt: **F3** (receipt-time clock offset adds one-way latency to tells), **F8** (u32 server clock wrap after 49.7 days), **F10** (no 4-player/12-add load budget), **N2** (F5 tests exercise the impact helpers, not the Game wiring), **N3** (one-snapshot cancel window, now documented in the spec edge cases).

## Deviations and risks

- **Protocol 7 is a breaking change.** v6 peers are rejected at join. All clients must reload together; there is no mixed-version grace.
- **Player HP stays client-resolved**, per the approved spec. The server owns boss HP, fire damage, the weak-point multiplier, shield rejection, and rewards; the client applies boss attack damage once per `attackId`.
- **Boss-night clock.** The 70 s timer is clamped and ignored while the Warden lives; the enrage at 120 s is the pressure valve instead.
- **No audio.** Attack sounds and the boss theme are RM-15; every critical cue has a visual equivalent (shape + color + the HUD), so the fight is legible silent.
- **The dawn flare does not chip the Warden.** Boss death ends the night before dawn resolves; the earlier chip idea was withdrawn.
- `tests/integration/revive.test.ts` keeps its pre-existing `hp 50 vs 100` ordering flake under parallel load; it passed 7/7 in isolation and on the final full rerun.

## Follow-ups

- RM-5: the Gaunt and the night-7 fight now depend on this framework.
- RM-15: audio foundation (boss telegraphs need their distinct sound).
- RM-7: the human four-player night-5 clear and balance.
- Revisit F3 with RTT clock sync if WAN playtests show late tells; handle F8 before the deployment approaches 49 days of uptime.

## Rollback

Revert the merge commit. Protocol returns to v6 and v7 clients reconnect after a reload; the Warden content and assets become unused, and nights 5/7 return to trash placeholders. No player data, no migration.
