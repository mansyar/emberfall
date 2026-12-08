# The Gaunt (Night 7) — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Night 7 currently uses the ordinary trash roster. This track adds **the Gaunt**
and puts it on the data-driven boss framework built by the Warden track
(`20261205-warden-boss`, already merged): a new boss definition and sprite,
night-7 wiring, a two-phase fight with a phase-2 attack unlock, new attack
patterns built from the existing telegraph primitives, and the run-victory
flow on its death. The ordinary night-7 trash roster continues to spawn around
the boss.

## Problem / Motivation

Night 5 has a boss identity; the run's finale does not. Night 7 is the last
night, yet it plays like any other trash night, so the run ends without a
capstone encounter and the "wait for the opening, then focus fire" lesson the
Warden teaches at midpoint never gets its final exam. If the Gaunt is not
built on the framework now, a later finale boss would need new scaffolding
anyway — the framework exists precisely to carry a second boss cheaply.

## Goals & Success Metrics

- **Goal:** Night 7 plays as a finale boss night at full parity with the
  Warden night, for a 1–4 player party, under server authority.
- **Metric:** A seeded room can be fought through night 7: the Gaunt spawns,
  escalates, and dies under the contract below; killing it ends the run in
  victory exactly once. Verified by the unit/integration/e2e suites in the plan.

## Scope

### In Scope

- A strictly-validated Gaunt boss definition extending the existing boss
  content schema (unique id/kind, night-7 reference), with its own sprite from
  the pinned asset manifest.
- Night-7 wiring mirroring the Warden night: spawn warning, untargetable until
  active, ordinary trash roster otherwise unchanged.
- Two-phase escalation: phase 2 begins once at the HP threshold, staggers,
  speeds up, and unlocks a signature attack.
- Phase-1 attack patterns (cone sweep, single ground circle) and the phase-2
  signature attack (assumption: triple sequential circle slams), all built
  from existing telegraph primitives and resolved server-side.
- Encounter-wide contract parity: fire-only aggro, standoff pathing, soft
  push-out, no contact damage, enrage timing, player-count HP scaling.
- Death payout at Warden parity, paid exactly once, followed by the run
  ending in victory.
- Client parity: Gaunt sprite/rendering, telegraphs, boss HUD with phase
  indication.

### Out of Scope

- New telegraph types or arena hazards (RM-21 owns arenas).
- Boss rotation between nights; the Gaunt owns night 7 uniquely.
- Boss summons: night trash pressure provides the adds; the Gaunt summons none.
- Reconnect or mid-run join beyond the snapshot parity the framework already
  provides (RM-6 owns reconnect).
- Balance/onboarding pass over tuning values (RM-7); numbers here are tuning
  constants, not a balance pass.

## Gaunt Contract

Concrete damage/HP/cooldown numbers are tuning constants carried in the boss
definition (product.md leaves boss tuning open); the *shape* below is the
contract the acceptance criteria verify. Values mirror the Warden contract
where noted as assumptions.

**Identity:** unique boss id/kind (next free values, validated at load);
distinct gaunt silhouette sprite from the pinned manifest at boss scale;
solid body with soft push, no contact damage.

**HP:** base tuned for the finale (open tuning), +50% per extra player
(assumption: mirrors Warden scaling). No night scaling.

**Movement:** fire-only aggro; paths to a standoff from the fire; phase 2
speeds up (assumption: +30%, mirroring Warden).

**Attacks (existing telegraph primitives, new patterns):**

| Attack | Phase | Shape | Notes |
| --- | --- | --- | --- |
| Reaping Sweep | 1–2 | wide cone | replaces Shield Bash role |
| Grave Slam | 1–2 | single ground circle | replaces Ground Slam role |
| Triple Grave (assumption) | 2 only | three sequential circles | signature phase-2 unlock |

**Phases:**

| Phase | HP | Behavior |
| --- | --- | --- |
| 1 | 100–60% (assumption threshold) | Sweep + Grave Slam; night trash roster continues. |
| 2 | 60–0% | One stagger at transition, speed up, Triple Grave unlocks. |

- **Enrage:** assumption: parity timing (120 s) — attack speed up, no other change.
- **Death:** Warden-style payout (embers/fire/pick), paid once; run ends in victory.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Add the Gaunt to the strict boss content schema with a unique id/kind and a valid night-7 reference; load-time validation rejects duplicates and bad night references. | must |
| FR-2 | Mark night 7 with the Gaunt; spawn it after a 1 s edge warning at the least-occupied clear spawn point; keep it untargetable until active; leave all other nights unchanged. | must |
| FR-3 | Carry the Gaunt and its attack ids through the existing v7 boss block/`bossAttack` event data-driven; bump the protocol only if a new field proves necessary. | must |
| FR-4 | Gaunt aggro is fire-only; it paths to a standoff, does not gnaw, has no contact damage, and its body softly pushes players out of its radius. | must |
| FR-5 | Phase-1 cone-sweep and ground-circle attacks resolve server-side after their telegraphs, against their shapes only (players/fire inside take damage), respecting cooldowns. | must |
| FR-6 | At the HP threshold (assumption: 60%) the Gaunt transitions exactly once: stagger, speed-up, and phase-2 attack unlock. | must |
| FR-7 | The phase-2 signature attack is unavailable before the transition; the server rejects/resolves nothing for it while in phase 1. | must |
| FR-8 | The ordinary night-7 trash roster keeps spawning around the Gaunt; the Gaunt itself never summons adds. | must |
| FR-9 | Gaunt HP scales +50% per extra player over the 1-player base (assumption: Warden formula; exact base is open tuning). | must |
| FR-10 | Enrage parity (assumption: 120 s) increases attack speed without other behavior changes. | must |
| FR-11 | Boss death pays Warden-style rewards exactly once and ends the run in victory exactly once. | must |
| FR-12 | Client renders the Gaunt sprite and telegraphed attacks, and reuses the boss HUD with a phase indication. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Protocol stays v7 unless a new boss-block field is required; a snapshot with the boss block stays under 2 KB. |
| NFR-2 | The server owns Gaunt position, HP, phase, cooldowns, and rewards; a malformed or replayed hit cannot claim damage outside validated windows or trigger the phase-2 attack early. |
| NFR-3 | Boss logic is deterministic under the room seed: no wall-clock reads in the simulation; seeded spawn points. |
| NFR-4 | The 20 Hz loop holds with four players, the Gaunt, and the enemy cap on the existing mid-range target. |
| NFR-5 | Telegraphs use shape and color, never flashing above 3 Hz; every critical cue keeps a visual equivalent while audio is deferred. |
| NFR-6 | New `shared/` and `server/` code meets the 80% coverage gate; `client/**` remains excluded by workflow config. |
| NFR-7 | All boss test verbs and state inspection remain gated by `DEV_TOOLS=1`; production never exposes them. |
| NFR-8 | No new external services or asset packs; the only new asset is one sprite entry in the existing pinned manifest. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | Loading content with a duplicate boss id/kind, or a night reference to a non-existent night/boss, fails validation. | FR-1 |
| AC-2 | A seeded room spawns the Gaunt only on night 7, after the 1 s warning at a clear spawn point; nights 1–6 spawn no Gaunt. | FR-2, FR-8 |
| AC-3 | Snapshots during the fight carry the Gaunt boss block (id, kind, HP, phase, current attack) without a protocol bump, and stay under 2 KB. | FR-3, NFR-1 |
| AC-4 | The Gaunt paths to its standoff from the fire, ignores players for aggro, deals no contact damage, and pushes players out of its radius server-side. | FR-4 |
| AC-5 | Cone and circle attacks damage only players/fire inside their post-telegraph shapes; entities outside take none; cooldowns are respected. | FR-5 |
| AC-6 | Crossing the phase threshold triggers exactly one stagger/transition; phase 2 speed and attack set apply afterwards. | FR-6 |
| AC-7 | The phase-2 signature attack cannot fire or resolve before the transition. | FR-7 |
| AC-8 | Night-7 trash spawns continue during the boss fight; the Gaunt spawns no adds of its own. | FR-8 |
| AC-9 | Gaunt max HP at 1/2/3/4 players follows base, +50%, +100%, +150%. | FR-9 |
| AC-10 | After the enrage time, attack cadence increases and no other boss behavior changes. | FR-10 |
| AC-11 | Killing the Gaunt pays rewards once and ends the run in victory once; no double payout on repeated death signals. | FR-11 |
| AC-12 | Client renders the Gaunt, its telegraphs in shape+color (≤3 Hz flashing), and a boss HUD showing phase. | FR-12, NFR-5 |
| AC-13 | Identical seeds produce identical Gaunt spawn/attack sequences; no wall-clock dependence in sim tests. | NFR-3 |
| AC-14 | Integration/e2e boss suites pass at 4 players within the 20 Hz loop budget (existing perf assertions hold). | NFR-4 |

## Edge Cases

- The boss dies while players are downed: the banked pick is still granted; the
  run still ends in victory.
- The fire reaches 0 while the Gaunt lives: the run ends in defeat, no payout,
  boss cleared.
- Every player is downed: the existing wipe check ends the run; no separate
  boss defeat path needed.
- Boss death and the night clock land in the same tick: death wins, rewards
  paid once, run ends once.
- Enrage lands during the phase-transition stagger: the stagger finishes
  first; enrage affects the next action.
- A hit report arrives during the entry warning, or after death: rejected.
- A player stands inside the Gaunt: the server resolves the reported position
  out of the boss radius; the client also pushes locally.
- The boss is blocked on the way to standoff: flow field routes around; if no
  clear path exists, it attacks from the nearest clear point.
- A player joins mid-boss: the snapshot gives them the boss state and current
  attack; reconnect itself is out of scope.
- An attack impact and the phase transition land between snapshots: the client
  resolves the impact at most once (one 50 ms snapshot window at 20 Hz).
- Night 7 reached with the Gaunt definition missing/invalid: content load
  fails fast (FR-1) rather than silently spawning trash.

## Dependencies

- **Tracks:** none. The boss framework from `20261205-warden-boss` is merged
  into the base branch; this track consumes it.
- **External:** the pinned Kenney Tiny Dungeon archive for the Gaunt sprite
  (one manifest entry); no new services or credentials.

## Open Questions & Assumptions

- **Assumption:** phase threshold 60% and enrage at 120 s mirror the Warden
  contract; both are tuning constants in the definition, not framework rules.
- **Assumption:** exact HP, damage, cooldown, and speed numbers are open
  tuning (per `product.md`); the definition carries them as data so RM-7 can
  tune without code changes.
- **Assumption:** the phase-2 signature attack is a triple sequential circle
  slam pattern on the existing circle telegraph; the plan may rename/repattern
  it without changing FR-7's observable contract.
- **Assumption:** the existing run-victory flow is reused for FR-11; if no
  victory end-state exists, wiring it is in scope for Phase 2 of the plan.
- **Question:** which pinned-manifest sprite becomes the Gaunt? Decided during
  Phase 1 content work; identity requirement is only "distinct from the Warden
  knight" (FR-12).

## References

- `conductor/archive/20261205-warden-boss/spec.md` — boss framework contract
  this track extends.
- `conductor/roadmap.md` RM-5 — origin of this track (promoted 2026-12-09).
- `conductor/product.md` — open tuning assumptions.
