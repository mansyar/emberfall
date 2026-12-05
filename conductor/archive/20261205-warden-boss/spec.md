# Boss Framework and the Warden (Night 5) — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Night 5 currently uses the ordinary trash roster. This track adds **the Warden**
and the **boss framework** that will carry the Gaunt: a data-driven boss
definition, a server-owned phase/attack state machine, a v7 wire contract for
boss state and telegraphed attacks, and the client rendering, telegraphs, and
HUD the fight needs. The framework is the reusable part; the Warden is its first
complete user.

## Problem / Motivation

The run has no midpoint identity. Night 5 is the same pressure curve as every
other night, so the GDD's "wait for the opening, then focus fire" lesson has
nowhere to happen, and the Gaunt would have to be built from scratch. The README
explicitly lists bosses as absent. The M2 milestone cannot be evaluated until a
real boss exists.

## Goals & Success Metrics

- **Goal:** Night 5 spawns a complete two-phase Warden with shield, weak point,
  summons, enrage, and death rewards.
- **Goal:** The boss module is data-driven enough that adding the Gaunt is
  content work, not engine work.
- **Metric:** Unit and integration tests prove every Warden state transition,
  attack value, cap, and reward; the v7 codec round-trips; a container E2E
  drives a scripted kill.
- **Metric:** Snapshots stay under 2 KB and the 20 Hz loop holds with the boss,
  12 adds, and the trash cap.
- **Deferred metric:** The four-player night-5 clear is recorded as deferred to
  the balance track (RM-7), not claimed here.

## Scope

### In Scope

- Boss content schema and the Warden definition: stats, attacks, phases,
  summons, enrage, rewards.
- Night 5 boss marker, entry warning, and the boss-night clock.
- Server boss state machine: movement, fire-only aggro, shield, attacks, weak
  point, summons, enrage, death.
- Protocol v7: boss snapshot block, server time, and telegraphed `bossAttack`
  events.
- Client boss sprite and shield, telegraphs, warning marker, boss HP bar,
  phase/shield/enrage state, death FX.
- The Kenney Tiny Dungeon knight and shield in the pinned art manifest, with the
  shape fallback.
- Dev-console boss controls under `DEV_TOOLS=1`.
- Unit, integration, codec, and container E2E coverage.

### Out of Scope

- The Gaunt, night 7, endless, and boss alternation.
- Audio, SFX, and music (RM-15). The sound half of the telegraph guideline is
  deferred; the visual half ships.
- Reconnect, host migration, settings, difficulty presets.
- New arenas, hazards, weapons, or cards. The guaranteed card uses the existing
  eight-card pool.
- Manual four-player playtest and final balance tuning (RM-7).
- Flare chip damage (withdrawn; see assumptions).

## Warden Contract

**Identity:** kind `6`; 16×16 knight sprite at 2×; separate shield sprite;
collision radius 20 px; cold-shadow tint with an amber weak point.

**HP:** 1,600 at one player, 2,400 at two, 3,200 at three, 4,000 at four
(base + 50% per extra player). No night scaling.

**Movement:** fire-only aggro; marches to a 40 px standoff from the fire; solid
body with a soft push; no contact damage. Phase 1 speed 45 px/s; phase 2 speed
58.5 px/s.

| Attack | Wind-up | Active | Recovery | Cooldown | Player | Fire | Shape | Notes |
|---|---|---|---|---|---|---|---|---|
| Shield Bash | 0.7 s | 0.12 s | 0.5 s | 3.5 s | 18 | 10 | 90° cone, 70 px | 80 px knockback |
| Shield Wall | 0.3 s | 3.0 s | 0.4 s | 12 s | — | — | front arc | Blocks front projectiles; 50% move speed |
| Ground Slam (P2) | 0.8 s | 0.15 s | 0.9 s | 6 s | 25 | 15 | 90 px circle | Weak point opens 4 s after impact |
| Summon | 0.5 s | — | — | 12 s / 15 s | — | — | boss radius | Adds capped at 12 alive |

| Phase | HP | Behavior |
|---|---|---|
| 1 | 100–60% | Bash + Wall; summons 3 Swarmlings every 12 s, max 6 alive. |
| 2 | 60–0% | 1.2 s stagger, shield shatters, 4 s weak point, +30% speed; Slam; summons 2 Cinders every 15 s. |

- **Weak point:** 2× damage, applied server-side after the base hit is validated.
- **Enrage:** at 120 s, +25% attack speed and no new summons.
- **Death:** 3 embers, fire +10, one banked dawn pick for every connected player,
  and the night ends immediately.
- **Boss nights:** trash pulses at 50% pressure while the Warden lives; boss
  summons are capped at 12 alive and do not count pulse trash.
- **Flare:** withdrawn for this track. The dawn flare resolves after the Warden
  is dead, so no interaction is implemented.

## Functional Requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-1 | Add a strict boss content schema and a Warden definition carrying the contract above; validate unique boss ids/kinds and night references at load. | must |
| FR-2 | Mark night 5 with the Warden; spawn it after a 1 s edge warning at the least-occupied clear spawn point; keep it untargetable until active; leave all other nights unchanged. | must |
| FR-3 | Bump the protocol to v7: add server time to snapshots, a boss block (id, kind, position, HP, phase, state, shield, weak-point/enrage/warning timers, current attack kind and impact time), and a `bossAttack` event with geometry and server timestamps. | must |
| FR-4 | Boss aggro is fire-only; it paths to a 40 px standoff, does not gnaw, and its body softly pushes players out of its radius. | must |
| FR-5 | Shield Bash resolves after 0.7 s against a 90° / 70 px cone; it deals 18 to players and 10 to the fire only when the fire is inside the cone, applies 80 px knockback, and respects its cooldowns. | must |
| FR-6 | Shield Wall lasts 3 s at 50% move speed; the server rejects hit reports whose shot origin is inside the front arc; it ends on phase transition or expiry. | must |
| FR-7 | Ground Slam is available only in phase 2; it resolves after 0.8 s against a 90 px circle, deals 25 to players and 15 to the fire only when the fire is inside, and respects its cooldown. | must |
| FR-8 | Summon spawns the phase-appropriate adds around the boss: 3 Swarmlings every 12 s with a 6-alive cap in phase 1; 2 Cinders every 15 s in phase 2; never more than 12 boss adds alive. | must |
| FR-9 | At 60% HP the Warden enters phase 2: cancels the current attack, staggers 1.2 s, shatters the shield permanently, opens a 4 s weak point, and gains 30% speed. | must |
| FR-10 | During a weak-point window the server doubles accepted damage after validation; outside the window it does not. | must |
| FR-11 | At 120 s the Warden enrages: attack cooldowns drop 25%, summons stop, and the HUD reports the enrage countdown from 90 s. | must |
| FR-12 | On death the Warden drops 3 embers, heals the fire 10, banks one pick for every connected player, and ends the night immediately; the 70 s night timer never ends a boss night. | must |
| FR-13 | Boss-night trash pulses spend 50% of their normal threat points while the Warden lives; pulse trash and boss adds share the 40-enemy cap but only boss adds count toward the 12-add cap. | must |
| FR-14 | Add a boss HUD: name, HP bar, phase, shield state, and enrage countdown; it replaces the night countdown during a boss night. | must |
| FR-15 | Draw server-timed telegraphs for Bash, Wall, Slam, Summon, and the entry warning using shape and color (danger red with a white edge), aligned to server time so the visual impact matches the server's fire damage within 100 ms. | must |
| FR-16 | Add the knight and shield sprites to the pinned manifest, render the shield separately, tint the boss per the GDD, and keep the shape fallback for `?art=off` and missing assets. | must |
| FR-17 | Replace the `boss` dev stub with working verbs under `DEV_TOOLS=1`: spawn, set HP, force phase 2, force an attack, and open/close the weak point. | must |
| FR-18 | Non-boss nights, the existing five enemies, the flare, stoke, revive, and dawn flows keep their current behavior. | must |

## Non-Functional Requirements

| ID | Requirement |
|---|---|
| NFR-1 | Protocol v7 only: an older peer is rejected with `version_mismatch`; a snapshot with the boss block stays under 2 KB. |
| NFR-2 | The server owns boss position, HP, phase, shield, cooldowns, and rewards; a malformed or replayed hit cannot exceed the validated damage ceiling, bypass the shield, or claim weak-point damage outside the window. |
| NFR-3 | Boss logic is deterministic under the room seed: no wall-clock reads in the simulation, seeded spawn points and summon placement. |
| NFR-4 | The 20 Hz loop holds with four players, the boss, 12 boss adds, and the 40-enemy cap on the existing mid-range target. |
| NFR-5 | Telegraphs use shape and color, never flashing above 3 Hz; every critical cue keeps a visual equivalent while audio is deferred. |
| NFR-6 | New `shared/` and `server/` code meets the 80% coverage gate; `client/**` remains excluded by workflow config. |
| NFR-7 | All boss test verbs and state inspection remain gated by `DEV_TOOLS=1`; production never exposes them. |
| NFR-8 | No new external services or asset packs; the only new assets are entries in the existing pinned manifest. |

## Acceptance Criteria

| ID | Criterion | Verifies |
|---|---|---|
| AC-1 | Night 5 spawns the Warden after a 1 s warning and becomes targetable only when active; nights 4 and 6 keep their current spawns. | FR-2, FR-18 |
| AC-2 | Warden max HP is 1,600 / 2,400 / 3,200 / 4,000 for one to four players. | FR-1 |
| AC-3 | A Bash hit removes 18 from a player in the cone and 10 from the fire only when the fire is inside it; the knockback is 80 px; the cooldown is 3.5 s. | FR-5 |
| AC-4 | During Shield Wall, a hit report from the front arc is rejected and one from behind is accepted; the boss moves at 50% speed; the wall ends at 3 s. | FR-6 |
| AC-5 | A phase-2 Slam removes 25 from a player in the 90 px circle and 15 from the fire only when inside; a 4 s weak point follows. | FR-7, FR-10 |
| AC-6 | Phase 1 summons at most 6 living Swarmlings; phase 2 summons Cinders; boss adds never exceed 12 alive; pulse trash does not consume the add cap. | FR-8, FR-13 |
| AC-7 | At 60% HP the boss cancels its attack, staggers 1.2 s, loses the shield permanently, opens a 4 s weak point, and moves 30% faster. | FR-9 |
| AC-8 | A hit inside the weak point removes 2× the validated base damage; outside it removes 1×. | FR-10 |
| AC-9 | At 120 s the boss's cooldowns are 25% shorter, summons stop, and the HUD shows the enrage state. | FR-11, FR-14 |
| AC-10 | On death the boss drops 3 embers, the fire gains 10, every connected player's banked pick rises by one, and the phase becomes dawn. | FR-12 |
| AC-11 | Boss-night pulses spend half their points; a boss night does not end at 70 s; a non-boss night still ends at its table duration. | FR-13, FR-18 |
| AC-12 | The boss HUD shows name, HP ratio, phase, shield, and the enrage countdown; the night countdown is hidden on boss nights. | FR-14 |
| AC-13 | Each attack draws its telegraph before impact, uses the specified shape and colors, and lands within 100 ms of the server's fire damage. | FR-15 |
| AC-14 | The knight and shield resolve from the manifest; `?art=off` and a missing texture both fall back to shapes. | FR-16 |
| AC-15 | Every dev boss verb works under `DEV_TOOLS=1` and is refused otherwise. | FR-17 |
| AC-16 | The v7 codec round-trips a boss snapshot and a boss attack; a v6 peer is rejected; the snapshot stays under 2 KB. | FR-3, NFR-1 |
| AC-17 | `bun run verify` is green and the rebuilt container E2E drives spawn, shield block, phase transition, weak point, and death. | NFR-4, NFR-6 |

## Edge Cases

- The boss dies while players are downed: the banked pick is still granted; dawn
  revives them normally.
- The fire reaches 0 while the boss lives: the run ends in defeat and the boss is
  cleared.
- Every player is downed: the existing wipe check ends the run; the boss does not
  need a separate defeat path.
- Boss death and the night clock land in the same tick: death wins, rewards are
  paid once, and the night ends once.
- A summon fires at the add cap: no spawn, and the summon cooldown restarts.
- Enrage lands during a stagger: the stagger finishes first; enrage affects the
  next action.
- A hit report arrives during the entry warning: rejected as untargetable.
- A hit report arrives after death: rejected as no target.
- A player stands inside the boss: the server resolves the reported position out
  of the boss radius; the client also pushes locally for smoothness.
- The boss is blocked by an obstacle on the way to standoff: the flow field
  routes it around; if no clear path exists, it attacks from the nearest clear
  point.
- A player joins mid-boss: the snapshot gives them the boss state and current
  attack; reconnect is still out of scope.
- An attack impact and the 60% phase transition land between snapshots: the client may
  resolve the impact once before the next snapshot cancels the telegraph (at most one
  50 ms snapshot window at 20 Hz). Player HP is client-resolved, so this bounded window
  is accepted and covered by the cancellation-ordering test.

## Dependencies

- **Tracks:** none.
- **External:** the pinned Kenney Tiny Dungeon archive for the knight and shield;
  no new services or credentials.

## Open Questions & Assumptions

- **Assumption:** Warden phase-1 speed is 45 px/s and the standoff is 40 px; both
  are tuning values to confirm in the scripted fight.
- **Assumption:** the shield blocks a 120° front arc; the GDD says "front"
  without a number.
- **Assumption:** attack priority is Summon, then Wall, then Slam, then Bash; a
  ready higher-priority action preempts a lower one.
- **Assumption:** the 70 s night value becomes the pulse cadence only; the boss's
  120 s enrage timer is the fight clock.
- **Assumption:** the guaranteed card is drawn from the existing eight-card pool;
  no new cards are added here.
- **Assumption:** the four-player night-5 clear is deferred to RM-7. This track
  proves mechanics, not the fun gate.
- **Withdrawn:** the GDD's flare-chip rule is not implemented because the flare
  resolves after the Warden is dead. Revisit if a boss can ever survive into
  dawn.
- **Deferred:** the "distinct sound per attack" half of the telegraph guideline
  moves to RM-15; the visual telegraph is the critical cue here.

## References

- `docs/GDD.md` §15 (bosses), §16 (networking), §17 (UI), §19 (audio).
- `conductor/product-guidelines.md` (telegraphs, no flashing above 3 Hz, visual
  equivalents).
- `conductor/roadmap.md` RM-3; `conductor/workflow.md` verification config.
- `README.md` "Limits in M1b" (bosses absent).
