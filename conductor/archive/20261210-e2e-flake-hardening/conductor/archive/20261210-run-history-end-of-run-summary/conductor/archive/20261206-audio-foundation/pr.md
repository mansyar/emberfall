## Summary

Delivers Emberfall's native Web Audio engine (`client/src/audio/`), a pinned CC0 Kenney audio asset pipeline (`353.8 KB / 2.0 MB` budget, offline SHA-256 verified), procedural campfire/wind ambience and 6-state dynamic music, full gameplay cue wiring for all shipped systems (combat, co-op down/revive, campfire/stoke/Dawn Flare, progression, Warden boss), read-only `?debug=1` audio telemetry, and a compact, accessible Lobby/HUD mute toggle and 4-bus volume popover persisted in `localStorage`.

## Track

- **ID:** `20261206-audio-foundation`
- **Type:** `feature`
- **Spec:** [`conductor/archive/20261206-audio-foundation/spec.md`](conductor/archive/20261206-audio-foundation/spec.md)
- **Plan:** [`conductor/archive/20261206-audio-foundation/plan.md`](conductor/archive/20261206-audio-foundation/plan.md)
- **Review:** [`conductor/archive/20261206-audio-foundation/review.md`](conductor/archive/20261206-audio-foundation/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Audio Settings, Bus Mixer, and Lifecycle Core | Build `emberfall.audio.v1` persistence, 26-cue registry, 4-bus mixer, gesture unlock, visibility suspend/resume, voice cap, and ducking | verified | `d609098` | Pre-existing formatting drift in `AGENTS.md` normalized for `bun fmt --check` |
| 2: Pinned CC0 Audio Asset Pipeline and Sample Loader | Extend `scripts/fetch-assets.ts` with 4 pinned CC0 Kenney packs, commit 26 verified samples + manifest/licenses, add buffer loader & procedural fallback | verified | `32c441b` | 26 samples = 353,800 bytes (<= 2,000,000 budget), offline `fetch-assets:check` green |
| 3: Procedural Ambience and Adaptive Music Engine | Implement allocation-free dynamic mix math, procedural campfire crackle + night wind, 6-state adaptive music, and `AudioEngine` facade | verified | `59037d2` | Minimal bus gain/ducking accessors added to `mixer.ts` for clean engine wiring |
| 4: Gameplay Cue Wiring and Debug Telemetry | Map snapshot transitions to gameplay cues, wire `game.ts` / `main.ts`, expose read-only `getAudioState()` on `window.__emberfallDebug` | verified | `7d430d8` | Zero `shared/` or `server/` changes; hit confirms inferred from local snapshot deltas |
| 5: Lobby & HUD Mute Toggle and Collapsible Volume Popover | Add reusable `AudioControls` controller, token-only pixel CSS, input-safe `M` shortcut, and two-way Lobby/HUD sync | verified | `231529a` | Built to mount cleanly inside future `RM-17` Settings without schema changes |
| 6: Browser E2E Verification and Audio Telemetry Proof | Add `tests/e2e/audio.spec.ts` covering reload persistence, `M` input suppression, Lobby/HUD sync, live telemetry, Dawn/Night 10/restart/leave | verified | `556fbcd` | All 8 E2E spec files (14 tests) green with zero console or page errors |
| R1: Review Fixes (F1–F12) | Fix all 12 Round 1 findings (SFX voice auto-release, Warden boss edges, played-only cue log, single attenuation, `.hud-room` clearance, unlock retry, listener cleanup) | verified | `0255872` | Added unit + Playwright bounding-box non-overlap regression tests |
| R2: Trivial-Fix Fast Path (F13) | Guard SFX voice-slot release against synchronous completion or mid-recipe procedural throw | verified | `4a67401` | Added 2 unit regression tests; Round 2 review verdict `PASS` |

## Requirements

- [x] `FR-1` — 4-bus Web Audio mixer (`master`, `sfx`, `ambience`, `music`), input-safe `M` mute toggle, smooth gain ramps, and `emberfall.audio.v1` persistence (test: `tests/unit/client-audio-settings.test.ts`, `tests/unit/client-audio-mixer.test.ts`, `tests/unit/client-audio-ui.test.ts`)
- [x] `FR-2` — Lazy autoplay unlock on user gesture with retry, visibility suspend/resume, and clean reset on leave/disconnect/restart (test: `tests/unit/client-audio-mixer.test.ts`, `tests/unit/client-audio-mix.test.ts`, `tests/e2e/audio.spec.ts`)
- [x] `FR-3` — Offline-verified pinned CC0 Kenney audio pipeline (`scripts/fetch-assets.ts`, `client/public/audio/manifest.json` + licenses) with procedural Web Audio fallback on fetch/decode failure (test: `tests/unit/audio-manifest.test.ts`, `tests/unit/client-audio-loader.test.ts`)
- [x] `FR-4` — Procedural campfire crackle + night wind ambience and 6-state adaptive music (`lobby`, `night`, `dawn`, `night10`, `victory`, `defeat`) reacting to campfire HP and enemy count (test: `tests/unit/client-audio-mix.test.ts`, `tests/e2e/audio.spec.ts`)
- [x] `FR-5` — Typed 26-cue registry wired to all shipped combat, co-op, campfire/stoke/Dawn Flare, progression, and Warden boss mechanics plus extensible `weapon.fire.<id>` and `ping.<id>` hooks (test: `tests/unit/client-audio-events.test.ts`, `tests/unit/client-audio-mixer.test.ts`)
- [x] `FR-6` — Co-op mix ergonomics: ~45% remote shot/hit attenuation, per-cue cooldowns, <= 16 auto-releasing normal voices, and priority alert bypass + brief music/ambience ducking (test: `tests/unit/client-audio-mixer.test.ts`, `tests/unit/client-audio-loader.test.ts`)
- [x] `FR-7` — Reusable pixel-styled Lobby & HUD mute button and collapsible 4-bus volume popover with ARIA attributes, keyboard navigation, and focus rings (test: `tests/unit/client-audio-ui.test.ts`, `tests/e2e/audio.spec.ts`)
- [x] `FR-8` — Read-only `window.__emberfallDebug.getAudioState()` telemetry with bounded (<= 50) recent-cue ring buffer (test: `tests/unit/client-debug.test.ts`, `tests/e2e/audio.spec.ts`)
- [x] `NFR-1` — Zero new runtime npm dependencies (native Web Audio API only)
- [x] `NFR-2` — Committed CC0 audio assets total 353,800 bytes (<= 2.0 MB), include CC0-1.0 licenses, and pass `bun run fetch-assets:check` offline
- [x] `NFR-3` — Zero console errors or uncaught rejections when `AudioContext` is blocked/unavailable, `localStorage` is corrupt/blocked, or sample decoding fails
- [x] `NFR-4` — Cached decoded `AudioBuffer`s, allocation-free dynamic mix math, <= 16 concurrent normal SFX voices, and <= 50 recent-cue ring buffer
- [x] `NFR-5` — Accessibility & UX compliance (no audio-only alerts, sentence-case labels, dark 9-slice `#151327` / `#FFB347` styling, visible focus rings, ARIA state)
- [x] `NFR-6` — Zero changes to `shared/`, `server/`, or SQLite schema
- [x] `AC-1` through `AC-8` — All acceptance criteria verified across unit, integration, coverage, smoke, and Playwright E2E layers

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| assets | `bun run fetch-assets:check` | pass | `conductor/archive/20261206-audio-foundation/verification/integrated.md` |
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | pass | `conductor/archive/20261206-audio-foundation/verification/integrated.md` |
| unit + integration | `bun run test` (79 files / 1213 tests) | pass | `conductor/archive/20261206-audio-foundation/verification/integrated.md` |
| coverage | `bun run test:coverage` (92.77% stmts / 86.52% branch) | pass | `conductor/archive/20261206-audio-foundation/verification/integrated.md` |
| smoke | `bun run smoke` (`/health 200`) | pass | `conductor/archive/20261206-audio-foundation/verification/integrated.md` |
| e2e | `bun run test:e2e -- tests/e2e/audio.spec.ts` & `bun run test:e2e:smoke` (8 specs / 14 tests) | pass | `conductor/archive/20261206-audio-foundation/verification/integrated.md` |

## Media

- Lobby mute toggle and expanded 4-bus volume popover at default mix (`80% / 55% / 85% / 65%`), captured at `72b04eb` (code `4a67401`):
  ![Lobby audio volume popover](https://github.com/user-attachments/assets/b2b5e125-a654-49f7-a9a6-e412371e4812)
- In-match HUD mute toggle and expanded 4-bus volume popover anchored cleanly below the top-right room badge (`ROOM A964`) with zero overlap, captured at `72b04eb` (code `4a67401`):
  ![HUD audio volume popover](https://github.com/user-attachments/assets/e2ac7308-3206-4221-9e47-42a89d837a8b)

## Review

- **Verdict:** `PASS`
- **Rounds:** 2
- **Fixed:** 13 findings (`F1`–`F12` in Round 1, `F13` in Round 2)
- **Accepted/deferred:** 0 (see `review.md`)

## Deviations and risks

- **Formatting cleanup in `AGENTS.md` (Phase 1):** Normalized two trailing blank lines in `AGENTS.md` so `bun fmt --check` stayed clean across the branch. No behavioral risk.
- **Minimal bus accessors on `AudioMixer` (Phase 3):** Exposed read-only bus/ducking helpers on `client/src/audio/mixer.ts` so `ambience.ts` and `music.ts` route through the mixer's master/ambience/music gains cleanly without duplicating gain graphs.
- **Snapshot-inferred gameplay edges (Phase 4):** Per `NFR-6` (zero `shared/`/`server/` protocol changes), remote hit/combat/boss cues are derived from client snapshot diffs in `client/src/audio/events.ts`, covering all shipped cues accurately without expanding the binary wire format.

## Follow-ups

- `RM-17` (Settings, three difficulty presets, and solo pause) can mount the reusable `AudioControls` controller and `emberfall.audio.v1` store directly inside the full Settings drawer.

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

Client-only change (zero server, protocol, or SQLite migrations). Any existing `emberfall.audio.v1` `localStorage` entry is harmlessly ignored if reverted.
