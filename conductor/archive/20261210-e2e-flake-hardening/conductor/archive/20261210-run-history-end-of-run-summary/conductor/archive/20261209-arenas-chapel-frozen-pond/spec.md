# Arenas: Chapel and Frozen Pond with per-run selection — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Emberfall's v1 scope promises three arenas (Campsite, Chapel, Frozen Pond;
`conductor/product.md`), but only the Campsite ships: the arena is hardcoded
as `CAMPSITE` across the server sim, handlers, dev scenario, and client
game/render code. This track adds the Chapel and Frozen Pond as data-driven
arenas, generalizes the sim and client to run on the room's selected arena,
lets the room creator pick the arena at creation (locked for the run, the
same pattern as difficulty presets), and implements the telegraphed arena
hazards from GDD §13.2 (chapel falling debris, pond thin ice). It promotes
roadmap item RM-21.

## Problem / Motivation

Players get exactly one arena despite the product promise, every run plays
identically, and the balance pass (RM-7) cannot be tuned or playtested
against two of the three v1 layouts. The hardcoded `CAMPSITE` references
also block any future arena work. If unsolved, v1 ships with a third of its
promised content missing and RM-7 stays blocked.

## Goals & Success Metrics

- **Goal:** Three playable arenas selectable per room at creation, with
  GDD §13.2 hazards, and the sim/client fully arena-generalized.
- **Metric:** AC-1…AC-8 pass; existing campsite suites pass without
  campsite-expectation edits; RM-7 unblocked.

## Scope

### In Scope

- Arena registry in `content/` with Chapel and Frozen Pond data satisfying
  the existing `arenaSchema`.
- Protocol: create-only optional `arenaId` (absent/unknown → campsite),
  locked on welcome + snapshot (RM-17 preset pattern), additive version bump.
- Server sim generalized to the room's arena (movement collision, flow
  field, spawns, projectile blocking, boss edge entry) replacing hardcoded
  `CAMPSITE` references.
- Chapel falling-debris and pond thin-ice hazards simulated server-side,
  telegraph state carried in snapshots.
- Client: arena picker in the create form, rendering of the snapshot arena,
  hazard telegraph rendering, slippery movement on open thin ice.
- Unit, integration, and e2e coverage for selection, generalization, and
  hazards.
- Doc-sync: GDD D23/§13 selection wording and README arena line.

### Out of Scope

- Lobby / start gate: combat still starts at room creation (solo included).
  A lobby start gate remains a possible future track.
- Random per-run arena selection — superseded by the creator-picks decision
  (see Open Questions); D23 is amended in-track.
- Destructible cover (post-v1 per GDD §13.2).
- New external art assets; arenas render from data through the existing
  obstacle-aligned prop/texture system (missing textures skip with shape
  fallback, as today).
- Balance retuning of hazards/arenas — RM-7.
- Mid-run arena switching.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Content exports an arena registry keyed by id (`campsite`, `chapel`, `pond`) with a by-id lookup falling back to campsite. Chapel: ring of 6 pillars plus broken pews; Frozen Pond: ice sheet with 4 boulders and 2 frozen trees. Every arena satisfies the existing `arenaSchema` (5–7 obstacles, exactly 8 spawn points ≥220px from the fire, fire inside the 1280×720 field); campsite data is byte-identical to today. | must |
| FR-2 | The create message may carry an optional `arenaId` (create-only, like `preset`). The creator's valid pick locks the arena for the room; absent or unknown values default to `campsite`. An `arenaId` sent on join is ignored. | must |
| FR-3 | Welcome and snapshot messages carry the room's locked arena id so late joiners and reconnectors converge on the same arena. The protocol change is additive with a version bump (current v14 → v15). | must |
| FR-4 | The server sim runs on the room's arena everywhere `CAMPSITE` was hardcoded — player movement collision, enemy flow field, spawn points, projectile-vs-obstacle blocking (D83), fire position/HP, and boss edge entry (D86). Campsite behavior is unchanged (NFR-1). | must |
| FR-5 | The create form offers an arena picker (Campsite / Chapel / Frozen Pond) beside the difficulty-preset select, defaulting to Campsite; the pick rides the create message. Joining never overrides the locked arena. | must |
| FR-6 | The client builds and renders the arena indicated by the snapshot/welcome arena id (bounds, obstacles, fire, spawn dressing) through the existing data-driven render path; no campsite constants remain in the selected arena's game/render paths. | must |
| FR-7 | Chapel hazard — falling debris: on an 18–22s cycle, 3 telegraphed 48px circles anchored near pillars strike after their telegraph for 20 damage plus a brief slow to players and enemies in radius. Enemy damage is capped per activation; bosses are immune (D84). Player damage rides the existing contact pipeline (server emits, client applies, as with enemy globs). Schedule derives deterministically from the run seed. | must |
| FR-8 | Pond hazard — thin ice: 3 telegraphed 64px patches cycle crack (1.5s, no damage) → open (3s) → closed. While open, players inside take 5 damage/s and movement is slippery inside the patch only (rest of the pond is normal snow, D82); enemies inside take damage capped per activation window; bosses are immune. | must |
| FR-9 | Snapshot protocol carries hazard telegraph state (anchor, radius, phase/timing) for the active arena, and the client renders shape+motion telegraphs readable at 4P (GDD §22 accessibility). | must |
| FR-10 | Lifecycle: in-place Restart keeps the room's arena; Run It Back / a new room creation picks again; empty-room expiry and last-leave behavior are unchanged. | must |
| FR-11 | Doc-sync: GDD D23 amended from random-per-run to creator-picked at creation (user decision, 2026-12-09) with §13 selection wording updated; README arena line updated. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Campsite regression-free: existing unit/integration/e2e assertions for campsite runs pass without expectation edits (tests may re-point at the registry, assertions unchanged). |
| NFR-2 | Protocol change is additive and versioned (preset v13 / solo-pause v14 pattern); mismatched-version clients are rejected as today. |
| NFR-3 | Determinism: hazard placement and timing derive from the run seed; the same seed on the same arena replays the same hazard schedule. |
| NFR-4 | Performance: hazard state is O(3) circles per snapshot; 20Hz server tick and 60fps client budgets unchanged. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | Unit: all three registered arenas validate against `arenaSchema`; registry ids are exactly `{campsite, chapel, pond}`; the campsite export deep-equals pre-track campsite data. | FR-1 |
| AC-2 | Integration: create with `arenaId: chapel` → welcome and snapshots carry chapel; a joiner sending no `arenaId` (or a different one) still receives chapel; absent/unknown `arenaId` on create locks campsite. | FR-2, FR-3 |
| AC-3 | Integration: on chapel, obstacles block player movement and enemy projectiles per chapel rects; spawns occur only at chapel spawn points; the flow field routes around pillars. | FR-4 |
| AC-4 | Sim/integration: debris telegraph damages nobody; the strike deals 20 + slow to players, capped damage to enemies, and nothing to bosses; the cycle repeats every 18–22s; same-seed runs produce identical schedules. | FR-7 |
| AC-5 | Sim/integration: thin-ice crack phase deals no damage; while open, a player inside takes 5 dmg/s, enemies inside take capped-per-activation damage, bosses take none; after 3s the patch closes and cycles. | FR-8 |
| AC-6 | E2E (two clients): creator picks Frozen Pond (and separately Chapel) in the picker; both clients render that arena and its hazard telegraphs; client movement inside open thin ice is slippery versus normal snow outside patches. | FR-5, FR-6, FR-8, FR-9 |
| AC-7 | Integration/e2e: in-place Restart keeps the room arena; a new room via Run It Back honors the new pick. | FR-10 |
| AC-8 | Full suites green (`verify`, integration, affected e2e, smoke) and GDD D23/§13 + README updated. | FR-11, NFR-1 |

## Edge Cases

- `arenaId` sent on join, or an unknown id on create: ignored/defaulted per FR-2; the room's locked arena always wins.
- Host migration mid-run: arena is room state, unaffected by host change.
- Solo pause during a hazard telegraph: the sim clock freezes, so hazard schedules resume unchanged on unpause.
- Hazard damage to a downed player rides the same contact/damage path as enemy contacts (no new downed-state rules introduced here).
- Hazard anchors overlapping the fire or obstacles: placement is chosen to avoid the fire center; standing in a telegraph is safe until it strikes/opens.
- Empty-room expiry during a telegraph: room teardown is unchanged.

## Dependencies

- **Tracks:** none formally (`depends_on` empty). Builds on patterns already on `main`: creator-picked preset at creation (RM-17, archived) and authoritative host identity (RM-23, archived).
- **External:** none. No new assets, services, or credentials.

## Open Questions & Assumptions

- **Decision (user, 2026-12-09):** arena is picked by the creator at room creation (superseding GDD D23's random-per-run selection); FR-11 records the GDD amendment in-track.
- **Assumption:** Play Solo uses the create-form picker values; the default selection is Campsite.
- **Assumption:** GDD §13.2's "5/s slow-damage" means 5 damage/second while inside open thin ice, plus slippery movement on patches (D82). If playtesting wants a slow status instead, RM-7 retunes.
- **Assumption:** enemies take hazard damage but are not slipped — slipperiness is player-movement feel; enemy steering is unchanged.
- **Assumption:** chapel pews fit the existing 7-obstacle schema budget (6 pillars + 1 pews rect, or pews merged into pillar rects) so `arenaSchema` needs no range change.

## References

- Roadmap RM-21 (`conductor/roadmap.md`)
- GDD §13 Arenas, §13.1 (D83/D85/D86), §13.2 hazards (D82/D84), D23 (amended by FR-11)
- `conductor/product.md` §In v1 (three-arena scope); `conductor/tech-stack.md` (content/arena validation)
- Archived RM-17 (preset-at-creation pattern), RM-23 (authoritative host)
