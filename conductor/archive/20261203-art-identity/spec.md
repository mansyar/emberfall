# Art Identity: CC0 Sprites, Tiles, and Lighting — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Replace Emberfall's placeholder shape renderer with a coherent CC0 pixel-art
identity: one tinted survivor, five readable shadow creatures, a composite
campfire, a dressed campsite, a deliberate motion language, combat VFX, and the
full UI shell. Gameplay, protocol, content stats, and balance stay untouched.

The art family is Kenney Tiny Dungeon and Tiny Town for the world and survivor,
Tiny Creatures for the five enemies, Kenney Particle Pack for fire and effects,
and Kenney Pixel UI plus the pixel font for the shell. The fire base is an
authored 16x16 derivative, because neither Tiny pack contains a campfire.

## Problem / Motivation

The game is mechanically complete through the night loop, but every actor is a
colored primitive. That blocks the first real sibling playtest: players cannot
judge the fantasy, threat readability, or whether the fire feels like the center
of the game. The motion lab showed that static Tiny sprites need a deliberate
motion language, not just a sprite swap.

## Goals & Success Metrics

- **Goal:** an art-on build with no visible placeholder shapes in normal play.
- **Goal:** all five enemies are identifiable in silhouette at 16 px.
- **Goal:** the fire reads healthy, low, and dying without reading a number.
- **Goal:** the full UI shell shares one pixel identity.
- **Metric:** 60 fps at 4 players and 40 enemies.
- **Metric:** `bun run verify` is green and the art-on two-client E2E passes.
- **Metric:** `?art=off` restores the shape renderer and the game remains playable.

## Scope

### In Scope

- A pinned, checksummed CC0 asset subset with a committed manifest and licenses.
- One Tiny Dungeon survivor, palette-derived into four player colors.
- Five Tiny Creatures enemy sprites with distinct silhouettes.
- Campsite ground, edge, trees, rocks, and props aligned to existing obstacles.
- A composite campfire with stone ring, logs, layered flames, embers, and smoke.
- The motion language selected in the motion lab: 2-frame step, idle bob, lean,
  down-beat dust, and dash afterimages.
- Combat VFX for muzzle, tracer, recoil, impact, glob, ember pickup/deposit,
  fire hit, and low fire.
- Projectile, glob, and ember sprites with glow, trail, and shadow.
- The full UI shell: lobby/landing, HUD, dawn cards, victory/defeat, dev console.
- `?art=off` and per-asset fallback to the shape renderer.
- Reduced-motion support, 3 Hz flash limit, and color-plus-name identity.
- Performance budgets and screenshot evidence.

### Out of Scope

- Warden and Gaunt, including their sprites and attack effects.
- Chapel and Frozen Pond arenas.
- Audio, music, and sound effects.
- Gameplay, protocol, authority, content stats, or balance changes.
- Switching to Puny Characters or Ninja Adventure.
- PWA, mobile, gamepad, or meta-progression.
- New enemies, weapons, cards, nights, or arenas.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | The client loads a pinned, checksummed CC0 art subset from a committed manifest; no runtime CDN is used. | must |
| FR-2 | Players render from one survivor silhouette in four palette variants, each with a white outline, colored ground ring, and name tag; no class-coded heroes. | must |
| FR-3 | The five enemies render with distinct silhouettes, desaturated bodies, cold outlines, ground shadows, and HP bars. | must |
| FR-4 | The fire renders as a composite of stone ring, logs, layered flame, embers, and smoke, with at least three HP-driven visual states. | must |
| FR-5 | The campsite renders ground tiles, a readable arena edge, trees, rocks, and props aligned to the existing obstacle rectangles. | must |
| FR-6 | Movement uses the motion-lab language: 2-frame step, idle bob, movement lean, down-beat dust, and dash afterimages. | must |
| FR-7 | Action VFX render for muzzle flash, tracer, recoil, impact, glob, ember pickup/deposit, fire hit, and low-fire state. | must |
| FR-8 | Projectiles, globs, and embers render with sprites, glow, trail, and shadow without changing their simulation. | must |
| FR-9 | Lobby/landing, HUD, dawn cards, victory/defeat, and dev console use one pixel font, 9-slice panel, and palette treatment. | must |
| FR-10 | `?art=off` restores the shape renderer; a missing or corrupt texture falls back per asset instead of crashing. | must |
| FR-11 | The art layer respects reduced motion, never flashes above 3 Hz, keeps telegraphs shape-plus-motion, and keeps identity color-plus-name. | must |
| FR-12 | Visible art stays inside the frame, particle, and draw-call budget at 4 players and 40 enemies. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | No change to server authority, wire protocol, content stats, or balance. |
| NFR-2 | 60 fps on a mid-range desktop at 1280x720 with 4 players and 40 enemies. |
| NFR-3 | The playfield uses integer scaling and letterboxing; no fractional canvas scaling. |
| NFR-4 | The game loads offline from committed assets with deterministic load order. |
| NFR-5 | Every committed asset has a source, license, and checksum in the manifest. |
| NFR-6 | The shape fallback remains testable and is selected by URL, not a build flag. |
| NFR-7 | The accessibility floor in GDD sections 17.8 and 22 remains intact. |
| NFR-8 | The VFX hot path avoids long-lived per-frame allocations. |
| NFR-9 | Art choices are data-driven where practical: manifest, palette, and sprite ids. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | In art-on play, no visible actor, fire, projectile, or world prop is a raw shape. | FR-1, FR-2, FR-3, FR-4, FR-5 |
| AC-2 | All five enemies are identifiable as silhouettes in a screenshot at 16 px. | FR-3 |
| AC-3 | Four players are distinguishable by color, ring, and name, with no class implication. | FR-2 |
| AC-4 | Fire shows healthy, low, and dying states, and its light matches the server radius. | FR-4 |
| AC-5 | Campsite props align with obstacles and the arena edge stays readable. | FR-5 |
| AC-6 | Movement shows step, bob, lean, dust, and dash afterimages; it has no walk-cycle dependency. | FR-6 |
| AC-7 | Each listed action VFX fires on the correct event and does not obscure telegraphs. | FR-7, FR-8 |
| AC-8 | Lobby, HUD, dawn, victory/defeat, and dev console share font, panels, and palette. | FR-9 |
| AC-9 | `?art=off` restores shapes and the game remains playable. | FR-10 |
| AC-10 | Reduced motion removes bob, shake, and afterimages while keeping hit feedback; no flashing above 3 Hz. | FR-11 |
| AC-11 | The performance budget holds in a 4-player, 40-enemy capture. | FR-12 |
| AC-12 | Manifest, licenses, and checksums are complete; fetch verification passes. | FR-1 |
| AC-13 | Existing unit, integration, and E2E tests pass with art on; no protocol or content diff. | NFR-1 |

## Edge Cases

- A texture is missing, corrupt, or fails to decode.
- The atlas or manifest fails to load.
- The browser tab is hidden during a VFX burst and resumes later.
- Dev pause and timescale change while particles are alive.
- Four name tags overlap in a small area.
- Fire reaches 0 while fire VFX are mid-animation.
- A player is downed and revived while afterimages are alive.
- The dawn overlay opens over active combat VFX.
- UI scale is 1x, 1.5x, or 2x.
- The window is 720p or 1440p and letterboxing changes.
- Reduced motion is enabled while `?art=off` is also set.
- `?dev=1` is combined with `?art=off`.

## Dependencies

- **Tracks:** none.
- **External:** CC0 asset packs only; no credentials or services.

## Open Questions & Assumptions

- **Assumption:** one Tiny Dungeon survivor is palette-derived into four variants.
- **Assumption:** enemy sprites are chosen from Tiny Creatures with a silhouette
  review; no new enemy behavior is added.
- **Assumption:** the fire base is an authored 16x16 derivative; flames, sparks,
  smoke, and light come from the Particle Pack.
- **Assumption:** Kenney Pixel UI and the Kenney pixel font are the shell family.
- **Assumption:** only the campsite is dressed in this track.
- **Assumption:** bosses are deferred until their gameplay tracks.
- **Assumption:** the existing shape renderer is kept behind `?art=off`.

## References

- `docs/GDD.md` sections 17.2, 17.8, 18, 18.1, 22, and Appendix B.
- `conductor/product-guidelines.md` sections 1, 2, and 4.
- Motion lab: `.conductor/motion-lab/` (temporary, not committed).
- Kenney Tiny Dungeon, Tiny Town, Particle Pack, Pixel UI.
- Clint Bellanger Tiny Creatures.
