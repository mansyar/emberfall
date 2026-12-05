# Audio Foundation: Mixer, SFX, Ambience, Music, and Volume — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Build Emberfall's client-side Web Audio engine (`client/src/audio/`), pinned CC0
SFX/jingle asset pipeline, procedural ambience and dynamic music beds, full
gameplay audio cue wiring for all shipped systems, and a compact Lobby/HUD mute
and volume popover persisted in `localStorage`.

## Problem / Motivation

Emberfall currently ships ten tracks of gameplay — combat, down/revive, stoke
and Dawn Flare, ten-night progression, and the Night 5 Warden boss — with zero
audio. Players miss visceral hit/fire feedback, cozy-dark campfire atmosphere,
and urgent co-op alerts (campfire hit, ally downed, revive), and upcoming
weapon/boss tracks (`RM-4`, `RM-16`, `RM-22`, `RM-5`) and Settings (`RM-17`)
lack a mixer and cue-hook foundation to plug into.

## Goals & Success Metrics

- **Goal:** Give Emberfall warm, fire-anchored audio that stays legible during
  4-player chaos and Discord voice calls, while giving future weapons, bosses,
  and Settings a clean mixer API.
- **Metric:**
  - All 4 mixer buses (`master`, `sfx`, `ambience`, `music`) and mute state
    persist across reloads and respond smoothly without clicks or clipping.
  - All shipped gameplay events emit mapped cues with zero console errors in
    both normal and headless (autoplay-blocked / no-audio) browsers.
  - Committed CC0 audio subset passes `bun run fetch-assets:check` at <= 2.0 MB
    total with verified SHA-256 checksums and CC0 license files.
  - `bun run verify` passes and Playwright smoke/audio telemetry checks confirm
    dynamic mix changes, mute/volume persistence, and recent cue playback.

## Scope

### In Scope

- Native Web Audio API mixer with 4 buses (`master`, `sfx`, `ambience`, `music`),
  global mute (`M` shortcut), smooth gain ramping, and `localStorage` persistence.
- Autoplay unlock on first user gesture, automatic suspend on tab hidden and
  resume on tab visible, and clean state reset on leave/disconnect/restart.
- Pinned CC0 Kenney audio SFX/jingle subset fetched and checksum-verified via
  `scripts/fetch-assets.ts` (`client/public/audio/manifest.json` + licenses),
  with procedural synthesis fallback if any sample fails to load/decode.
- Procedural Web Audio ambience (campfire crackle, night wind) and dynamic music
  (menu/lobby bed, pulsing night loop, dawn ducking, dawn/victory jingles,
  Night 10 sunrise theme) reacting to campfire HP and enemy count.
- Gameplay cue wiring for all currently shipped mechanics (combat, player/co-op,
  campfire/stoke/Dawn Flare, progression, Warden boss) plus extensible
  `weapon.<id>` and `ping.<id>` hook registries for future tracks.
- Co-op mix ergonomics: remote player shot/hit attenuation (~45% gain), per-cue
  cooldown throttling, SFX voice cap, and priority alert bypass + brief ducking.
- Compact pixel-styled mute toggle + collapsible volume popover in both Lobby
  and HUD (reusable component for `RM-17`).
- Read-only audio telemetry on `window.__emberfallDebug` (`?debug=1` / `?dev=1`).

### Out of Scope

- Voice chat or WebRTC audio (siblings use Discord).
- Full `RM-17` Settings modal, difficulty presets, key remapping, or solo pause.
- 3D HRTF spatial audio panning (Emberfall is a single fixed-screen arena).
- Specific SFX tuning for unbuilt weapons (`RM-4`, `RM-16`, `RM-22`), The Gaunt
  (`RM-5`), or the 4-way Ping Wheel (`RM-18`) beyond extensible cue hook IDs.
- Server simulation, binary protocol, or SQLite changes.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Implement a Web Audio mixer with four independent gain buses (`master`, `sfx`, `ambience`, `music`), global mute toggle (`M` shortcut, ignored while an input/textarea/dev-console field has focus), smooth gain ramps to avoid clicks, and `localStorage` persistence (`emberfall.audio.v1`). | must |
| FR-2 | Respect browser autoplay and tab lifecycle: lazily create/unlock `AudioContext` on the first user gesture (`pointerdown` or `keydown`), suspend audio when `document.hidden` becomes `true`, resume automatically when visible again (if unlocked and unmuted), and reset combat/night music and transient loops on room leave, disconnect, or run restart. | must |
| FR-3 | Extend `scripts/fetch-assets.ts` (and `bun run fetch-assets:check`) to manage a pinned CC0 Kenney audio subset under `client/public/audio/` with `manifest.json` (SHA-256 checksums and byte counts) and `licenses/`, committed offline. If any sample fails to fetch or decode at runtime, fall back to a procedural Web Audio cue without errors. | must |
| FR-4 | Implement procedural ambience (campfire crackle + night wind) and dynamic music states (`lobby`, `night`, `dawn`, `night10`, `victory`, `defeat`) plus dawn/victory jingles: scale crackle and music intensity smoothly with campfire HP ratio, scale night pulse intensity with enemy count, duck music during Dawn, and switch to the sunrise theme on Night 10. | must |
| FR-5 | Wire gameplay SFX cues for all shipped mechanics via a typed cue registry: combat (`weapon.fire.ember_pistol`, hit confirm, enemy death, dash, reload), player/co-op (player hurt, downed, revive tick/complete, downed help ping, Last Ember), campfire (stoke tick/complete, campfire hit, Dawn Flare), progression (night start, dawn jingle, card pick, victory, defeat), and Warden boss (intro, telegraph, attack impact, weak-point break, enrage/defeat), with extensible `weapon.fire.<id>` and `ping.<id>` lookup hooks for future tracks. | must |
| FR-6 | Enforce co-op mix clarity: attenuate remote player shot and hit cues to ~45% gain, apply per-cue minimum retrigger cooldowns and an active SFX voice cap (<= 16 concurrent normal voices), and mark critical alerts (`campfire.hit`, `player.downed`, `player.revive_complete`, `flare.trigger`) as priority cues that bypass the voice cap and briefly duck music/ambience. | must |
| FR-7 | Add a compact pixel-styled audio control (mute toggle + collapsible popover with Master, Music, SFX, and Ambience sliders and mute status) accessible in both the Lobby and HUD, synchronized with the mixer and `M` shortcut, structured as a reusable UI controller for `RM-17`. | must |
| FR-8 | Expose read-only audio telemetry (`getAudioState()`) on `window.__emberfallDebug` (when `?debug=1` or `?dev=1`) reporting unlocked/suspended/muted flags, bus volumes, active music state, dynamic mix scalars (fire ratio, enemy intensity), loaded sample count, and a bounded ring buffer of recent played cues. | should |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Zero new runtime npm dependencies; use the native browser Web Audio API only. |
| NFR-2 | Committed CC0 audio assets under `client/public/audio/` total <= 2.0 MB, carry CC0-1.0 license files, and pass `bun run fetch-assets:check` offline. |
| NFR-3 | Zero console errors or uncaught promise rejections when `AudioContext` is blocked/unavailable (e.g., headless CI), when `localStorage` throws or holds corrupt JSON, or when sample loading fails. |
| NFR-4 | Hot-path efficiency: decode samples once into cached `AudioBuffer`s, avoid per-frame allocations in the dynamic mix update, cap concurrent normal SFX voices at <= 16, and bound the debug cue log to <= 50 entries. |
| NFR-5 | Accessibility & UX compliance (`conductor/product-guidelines.md`): no audio-only critical events (all existing visual feedback remains intact), sentence-case labels, dark 9-slice `#151327` / `#FFB347` pixel styling, visible keyboard focus rings, and proper `aria-label` / `aria-pressed` / `aria-expanded` / slider attributes. |
| NFR-6 | Zero changes to `shared/` binary protocol, `server/` simulation, or SQLite schema; all changes stay in `client/`, `scripts/`, and `tests/`. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | Setting Master, Music, SFX, or Ambience gain (0..100%) or toggling mute (`M` or UI button) updates the corresponding mixer bus gains immediately, persists to `localStorage` (`emberfall.audio.v1`), restores on reload, and ignores `M` when typing in Lobby inputs or Dev Console. | FR-1, FR-7 |
| AC-2 | Before any user gesture, the mixer remains safely locked without throwing; on the first `pointerdown`/`keydown`, it unlocks; when `document.hidden` becomes `true`, it suspends; when visible again, it resumes; leaving a room or restarting a run resets music to `lobby` or Night 1 cleanly without leaked loops. | FR-2 |
| AC-3 | `bun run fetch-assets:check` validates `client/public/audio/manifest.json` (all SHA-256 hashes, byte counts, license files, and <= 2.0 MB total); unit tests verify that a decode/fetch failure for any sample falls back to procedural synthesis without throwing. | FR-3 |
| AC-4 | Dynamic mix math unit tests and debug telemetry prove that lower campfire HP scales crackle/music intensity appropriately, higher enemy count raises night pulse intensity, Dawn ducks music and triggers the dawn jingle, and Night 10 activates the sunrise theme. | FR-4 |
| AC-5 | Unit tests and live client gameplay wiring confirm every shipped cue category (combat, player/co-op, campfire/stoke/Dawn Flare, progression, Warden boss) triggers the expected cue IDs, and unknown weapon/ping IDs fall back cleanly to default hooks. | FR-5 |
| AC-6 | Unit tests confirm remote-player shot/hit cues play at ~45% gain, rapid duplicate triggers respect per-cue cooldowns and the <= 16 voice cap, and priority cues (`campfire.hit`, `player.downed`, `player.revive_complete`, `flare.trigger`) bypass the cap and apply temporary music/ambience ducking. | FR-6 |
| AC-7 | Lobby and HUD both display the compact audio toggle and collapsible volume popover with keyboard navigation, visible focus rings, and ARIA state; changes in Lobby carry seamlessly into the HUD and vice versa. | FR-7 |
| AC-8 | With `?debug=1`, `window.__emberfallDebug.getAudioState()` returns accurate unlocked/muted/volume/musicState/mix values and records recently triggered cues in a bounded ring buffer (<= 50 entries); Playwright E2E verifies zero console errors, mute/volume persistence, and cue triggers during a live run. | FR-8 |

## Edge Cases

- **Autoplay blocked / headless browser:** `AudioContext` stays `suspended` or unavailable (`typeof AudioContext === 'undefined'`); all mixer calls become safe no-ops while state tracking and `getAudioState()` still work.
- **Corrupt or blocked `localStorage`:** Invalid JSON, out-of-range numbers, or `SecurityError` fall back silently to default volumes (`master: 0.8, music: 0.55, sfx: 0.85, ambience: 0.65, muted: false`).
- **Missing or failed sample fetch/decode:** Individual asset failures trigger the procedural fallback synthesizer and never block startup or combat.
- **4-player x 40-enemy voice storm:** Per-cue cooldowns, remote attenuation, and the 16-voice cap prevent distortion/clipping while priority alerts still cut through.
- **Typing `m` in Lobby name/code inputs or Dev Console:** Global `M` mute shortcut is ignored whenever an `<input>`, `<textarea>`, or `[contenteditable]` element has focus.
- **Rapid tab switching or room leave/restart:** Suspend/resume and music crossfades are idempotent and cancel stale timers/nodes without leaking oscillators.

## Dependencies

- **Tracks:** none
- **External:** Kenney CC0 audio packs (e.g., Kenney Interface Sounds / Digital Audio / Impact Sounds / Music Jingles, CC0-1.0) downloaded once via `scripts/fetch-assets.ts` and committed offline under `client/public/audio/`.

## Open Questions & Assumptions

- **Assumption:** Default initial volumes (`master: 80%`, `sfx: 85%`, `ambience: 65%`, `music: 55%`) balance cleanly alongside siblings talking on Discord; players can fine-tune immediately via the popover.
- **Assumption:** Procedural synthesis for fire crackle, night wind, and adaptive music beds provides smoother campfire-HP and enemy-count transitions than static MP3 loops while keeping the repository lightweight.
- **Assumption:** `RM-17` (Settings) will mount the same `AudioSettingsModel` / slider controller inside the full Settings drawer later without changing the `emberfall.audio.v1` storage schema.

## References

- `docs/GDD.md` (§19 Audio Direction, §22 Accessibility, §24 Milestones)
- `conductor/product-guidelines.md` (§4 Accessibility, §5 Design System, §7 Platform Conventions)
- `scripts/fetch-assets.ts` (existing pinned CC0 art asset pipeline)
- `client/src/main.ts`, `client/src/game/game.ts`, `client/src/ui/hud.ts`, `client/src/debug.ts`
