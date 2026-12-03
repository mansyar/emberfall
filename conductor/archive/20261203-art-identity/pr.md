## Summary

Replaces Emberfall's placeholder shapes with a pinned CC0 pixel-art identity:
one palette-swapped survivor per player, five enemy sprites, a tiled campsite
with props, a composite three-state campfire, the 2-frame motion language,
pooled combat VFX, and a shared Kenpixel/9-slice UI shell. `?art=off` restores
the old shape renderer, and the full four-test container E2E passes with art on
and off.

## Track

- **ID:** `20261203-art-identity`
- **Type:** `feature`
- **Spec:** [`conductor/archive/20261203-art-identity/spec.md`](conductor/archive/20261203-art-identity/spec.md)
- **Plan:** [`conductor/archive/20261203-art-identity/plan.md`](conductor/archive/20261203-art-identity/plan.md)
- **Review:** [`conductor/archive/20261203-art-identity/review.md`](conductor/archive/20261203-art-identity/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Asset Pipeline and Fallback | Pinned CC0 subset, manifest, fetch script, `?art=off` | verified | `99fc520` | 55 assets, 1,397,398 bytes; Tiny Town archive repack re-pinned |
| 2: Motion and VFX Foundation | 2-frame step, bob, lean, dust, pooled VFX, shake, afterimages | verified | `66cd3f2` | Particle Pack rays keyed black-to-alpha and tinted |
| 3: World and Fire | Tiled campsite, props, three-state fire, warm light, vignette | verified | `8245893` | Opaque rock/log tiles replaced with authored fire art |
| 4: Actors and Combat | Four palette survivors, five enemies, gem/glob/ember/projectile art | verified | `9f36362` | Runtime background keying; first avatars upgrade after art loads |
| 5: UI Shell | Kenpixel font and 9-slice panels across every screen | verified | `6868222` | Font rebuilt with fontTools after Chromium OTS failure |
| 6: Verification and Handoff | Art E2E, license tests, README, performance | verified | `3d7a539` | 240 fps headed, 7 draw calls, 40 peak particles |
| R1: Review Fixes | Flash cap, reduced motion, colors, sampling, teardown | verified | `59989e9` | 340 ms flash gate; nearest sampling; stable seat colors |
| R2: Round-2 Fixes | Destroy-safe start, post-font roster | verified | `b4dbec2` | Roster applied once after `loadUiFont` |

## Requirements

- [x] `FR-1` — Pinned CC0 manifest with source, license, dimensions, checksum (`tests/unit/art-manifest.test.ts`)
- [x] `FR-2` — One survivor palette-swapped into four distinct players (`tests/unit/client-player-color.test.ts`)
- [x] `FR-3` — Five enemy silhouettes, nearest-sampled (`tests/unit/art-actors.test.ts`, `tests/unit/client-sampling.test.ts`)
- [x] `FR-4` — Composite fire with healthy/low/dying/out states (`client/src/render/fire.ts`, `tests/unit/art-world.test.ts`)
- [x] `FR-5` — Campsite tiles and obstacle-aligned props (`tests/unit/art-world.test.ts`)
- [x] `FR-6` — 2-frame step, idle bob, lean, dust (`tests/unit/art-motion.test.ts`)
- [x] `FR-7` — Muzzle, tracer, impact, hit, death, dash, spawn, ember VFX (`tests/unit/art-vfx.test.ts`)
- [x] `FR-8` — Projectile, glob, ember, and enemy sprites (`tests/unit/client-projectiles.test.ts`)
- [x] `FR-9` — Kenpixel font and 9-slice shell on every screen (`tests/unit/client-ui-art.test.ts`)
- [x] `FR-10` — `?art=off` restores shapes with no page errors (`tests/e2e/art.spec.ts`)
- [x] `FR-11` — Reduced motion and <=3 Hz flash cap (`tests/unit/client-flash.test.ts`, `tests/unit/art-motion.test.ts`)
- [x] `FR-12` — 60 fps at 4 players / 40 enemies (`verification/integrated.md`)
- [x] `NFR-1` — No server, wire, content, or gameplay change
- [x] `NFR-2` — 240 fps headed at 4p/40e
- [x] `NFR-3` — Integer scaling and letterboxing retained
- [x] `NFR-4` — Assets committed for offline deterministic builds
- [x] `NFR-5` — Licenses, checksums, and `fetch-assets:check`
- [x] `AC-1` through `AC-13` — see the integrated trace

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static | `bun run check -b`, `bun lint`, `bun fmt --check` | pass — 140 files, 162 formatted | `conductor/archive/20261203-art-identity/verification/integrated.md` |
| unit | `bun run test` | pass — 62 files / 763 tests | same |
| coverage | `bun run test:coverage` | pass — 95.13% lines | same |
| integration | `bun run test:integration` | pass — 10 files / 86 tests | same |
| build | `bun run build` | pass — client 902 modules, server 162.15 kB | same |
| container | `docker build -t emberfall:test .` | pass — `sha256:7e31a6ec8c20…994053` | same |
| e2e | `bun run test:e2e:smoke` | pass — 4 tests in 1.9 min | same |
| assets | `bun run fetch-assets:check` | pass — 55 assets / 1,397,398 bytes | same |

## Media

Night scene with four palette survivors, five enemy kinds, props, and fire at
`9f0199b`:
![Night scene](.conductor/media/20261203-art-identity/phase-6-night.png)

Private dawn offer with three pixel cards at `9f0199b`:
![Dawn cards](.conductor/media/20261203-art-identity/phase-6-dawn.png)

Pixel lobby shell at `9f0199b`:
![Lobby](.conductor/media/20261203-art-identity/ui-lobby.png)

Four player variants and five enemy silhouettes at `9f0199b`:
![Actor sheet](.conductor/media/20261203-art-identity/actor-silhouette-sheet.png)

Motion clip (treadmill, firing, dash, death) at `9f0199b`:
[Motion clip](.conductor/media/20261203-art-identity/phase-2-motion.mp4)

## Review

- **Verdict:** `PASS WITH FINDINGS`
- **Rounds:** 3
- **Fixed:** 11 findings (F1-F8, N1-N3)
- **Accepted/deferred:** 2 Low (R3-1 failed-init renderer cleanup, R3-2 lifecycle regression test) — see `review.md`

## Deviations and risks

- The upstream Kenney `kenpixel.ttf` fails Chromium OTS; the committed 16,160-byte
  font is a `fontTools.subset` rebuild, and the E2E asserts it decodes.
- `?art=off` still loads the shared shell font and four 9-slice panels; the E2E
  allowlists exactly those five paths and forbids all other `/art/` requests.
- Bosses, audio, and the chapel/pond arenas stay out of scope; boss art remains a
  shape placeholder until its gameplay track.
- Low lifecycle debt: a rejected `app.init` can leak its renderer, and the start
  guards have no dedicated regression test.

## Follow-ups

- None opened; RM-1 sibling playtest and RM-2 co-op pillars remain on the roadmap.

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

No migration, feature flag, or data change. `?art=off` remains available if the
art loader misbehaves in production.
