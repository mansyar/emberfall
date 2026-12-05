# Audio Foundation: Mixer, SFX, Ambience, Music, and Volume — Implementation Plan

> **Branch:** `feat/20261206-audio-foundation`
> **Base:** `main` @ `663baf19900f6d56a2f94559cbefddd0915a756c`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Audio Settings, Bus Mixer, and Lifecycle Core

- **Goal:** Deliver the 4-bus Web Audio mixer (`master`, `sfx`, `ambience`, `music`), `localStorage` persistence, gesture unlock, tab visibility suspend/resume, and co-op SFX voice scheduler with unit tests.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-5, FR-6, NFR-1, NFR-3, NFR-4, AC-1, AC-2, AC-6
- **Touches:** `client/src/audio/types.ts`, `client/src/audio/settings.ts`, `client/src/audio/cues.ts`, `client/src/audio/mixer.ts`, `tests/unit/client-audio-settings.test.ts`, `tests/unit/client-audio-mixer.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P1.T1: Define audio types, cue registry, and `localStorage` settings model** — covers: FR-1, FR-5, NFR-3
  - [x] **P1.T1.1: Define bus, settings, dynamic-mix, and telemetry types in `client/src/audio/types.ts`**
  - [x] **P1.T1.2: Implement `emberfall.audio.v1` persistence with clamping and corrupt/blocked storage fallback in `client/src/audio/settings.ts`**
  - [x] **P1.T1.3: Define the typed cue catalog with extensible `weapon.fire.<id>` and `ping.<id>` resolution in `client/src/audio/cues.ts`**
- [x] **P1.T2: Implement 4-bus Web Audio mixer and lifecycle manager** — covers: FR-1, FR-2, NFR-1, NFR-3
  - [x] **P1.T2.1: Wire `master`, `sfx`, `ambience`, and `music` gain buses with smooth ramps and headless/no-`AudioContext` safe fallback**
  - [x] **P1.T2.2: Implement first-gesture unlock (`pointerdown`/`keydown`) and `visibilitychange` suspend/resume**
- [x] **P1.T3: Implement co-op SFX voice scheduler and priority ducking** — covers: FR-6, NFR-4
  - [x] **P1.T3.1: Enforce remote-player ~45% gain attenuation, per-cue cooldowns, and <= 16 concurrent normal SFX voices**
  - [x] **P1.T3.2: Mark priority alerts (`campfire.hit`, `player.downed`, `player.revive_complete`, `flare.trigger`) to bypass voice caps and briefly duck `music`/`ambience`**
- [x] **P1.T4: Add unit tests for settings, lifecycle, voice caps, and ducking** — covers: AC-1, AC-2, AC-6

**Result:** verified
**Checkpoint:** d609098
**Evidence:** conductor/tracks/20261206-audio-foundation/verification/phase-1.md

## Phase 2: Pinned CC0 Audio Asset Pipeline and Sample Loader

- **Goal:** Download, SHA-256 verify, and commit the pinned CC0 Kenney SFX/jingle subset under `client/public/audio/`, extend `fetch-assets:check`, and implement the cached `AudioBuffer` loader with procedural fallback.
- **Depends on:** Phase 1
- **Covers:** FR-3, NFR-2, NFR-3, NFR-4, AC-3
- **Touches:** `scripts/fetch-assets.ts`, `client/public/audio/**`, `client/src/audio/manifest.ts`, `client/src/audio/loader.ts`, `client/src/audio/synth.ts`, `tests/unit/audio-manifest.test.ts`, `tests/unit/client-audio-loader.test.ts`
- **Verification:** `bun run fetch-assets:check && bun run verify`
- **Status:** verified

- [x] **P2.T1: Extend `scripts/fetch-assets.ts` with pinned CC0 audio packs and manifest validator** — covers: FR-3, NFR-2
  - [x] **P2.T1.1: Create `client/src/audio/manifest.ts` to validate `client/public/audio/manifest.json` schema, SHA-256 hashes, byte counts, and CC0 licenses**
  - [x] **P2.T1.2: Add pinned CC0 Kenney audio packs and audio `--check` / `--write` support to `scripts/fetch-assets.ts`**
- [x] **P2.T2: Fetch and commit verified CC0 audio subset and licenses (<= 2.0 MB total)** — covers: FR-3, NFR-2
- [x] **P2.T3: Build cached `AudioBuffer` loader and procedural SFX fallback synthesizer** — covers: FR-3, NFR-3, NFR-4
  - [x] **P2.T3.1: Implement decode-once `AudioBuffer` cache in `client/src/audio/loader.ts`**
  - [x] **P2.T3.2: Implement procedural Web Audio SFX fallback voices in `client/src/audio/synth.ts` so failed fetches/decodes never throw or stay silent**
- [x] **P2.T4: Add unit tests for manifest integrity, size budget, licenses, and decode fallback** — covers: AC-3

**Result:** verified
**Checkpoint:** 32c441b
**Evidence:** conductor/tracks/20261206-audio-foundation/verification/phase-2.md

## Phase 3: Procedural Ambience and Adaptive Music Engine

- **Goal:** Build procedural campfire crackle, night wind, and adaptive music beds (`lobby`, `night`, `dawn`, `night10`, `victory`, `defeat`) with real-time campfire-HP and enemy-count mix scaling and dawn ducking.
- **Depends on:** Phase 2
- **Covers:** FR-2, FR-4, NFR-1, NFR-4, AC-2, AC-4
- **Touches:** `client/src/audio/mix.ts`, `client/src/audio/ambience.ts`, `client/src/audio/music.ts`, `client/src/audio/index.ts`, `tests/unit/client-audio-mix.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P3.T1: Implement pure dynamic-mix curve math in `client/src/audio/mix.ts`** — covers: FR-4, NFR-4
  - [x] **P3.T1.1: Map campfire HP ratio, active enemy count, dawn state, and night number to crackle, wind, and night-pulse target scalars with zero per-frame allocations**
- [x] **P3.T2: Implement procedural campfire crackle and night wind loops in `client/src/audio/ambience.ts`** — covers: FR-4, NFR-1
- [x] **P3.T3: Implement adaptive music controller and unified `AudioEngine` facade** — covers: FR-2, FR-4
  - [x] **P3.T3.1: Implement `lobby`, `night`, `dawn` (with ducking + jingle), `night10` sunrise theme, `victory`, and `defeat` transitions in `client/src/audio/music.ts`**
  - [x] **P3.T3.2: Compose mixer, loader, ambience, music, and bounded <= 50 cue telemetry log in `client/src/audio/index.ts`**
- [x] **P3.T4: Add unit tests for dynamic mix scaling, dawn ducking, Night 10 sunrise, and reset** — covers: AC-4, AC-2

**Result:** verified
**Checkpoint:** 59037d2
**Evidence:** conductor/tracks/20261206-audio-foundation/verification/phase-3.md

## Phase 4: Gameplay Cue Wiring and Debug Telemetry

- **Goal:** Wire `AudioEngine` into `Game`, `main.ts`, and overlays for all shipped gameplay events and expose read-only `getAudioState()` on `window.__emberfallDebug`.
- **Depends on:** Phase 3
- **Covers:** FR-2, FR-5, FR-6, FR-8, NFR-4, NFR-6, AC-2, AC-5, AC-8
- **Touches:** `client/src/audio/events.ts`, `client/src/game/game.ts`, `client/src/main.ts`, `client/src/debug.ts`, `tests/unit/client-audio-events.test.ts`, `tests/unit/client-debug.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P4.T1: Build pure gameplay transition-to-cue mapper in `client/src/audio/events.ts`** — covers: FR-5, FR-6
  - [x] **P4.T1.1: Map combat, player/co-op (hurt, downed, revive, help ping, Last Ember), campfire (stoke, hit, Dawn Flare), progression (night, dawn, card pick, victory/defeat), and Warden boss transitions to typed cues**
- [x] **P4.T2: Wire `AudioEngine` into `client/src/game/game.ts` and `client/src/main.ts`** — covers: FR-2, FR-5, FR-6, NFR-6
  - [x] **P4.T2.1: Trigger local vs. remote shot/hit cues, progression/boss cues, dynamic mix updates, and clean reset on leave/disconnect/restart**
- [x] **P4.T3: Expose read-only `getAudioState()` on `window.__emberfallDebug` and add unit tests** — covers: FR-8, NFR-4, AC-5, AC-8

**Result:** verified
**Checkpoint:** 7d430d8
**Evidence:** conductor/tracks/20261206-audio-foundation/verification/phase-4.md

## Phase 5: Lobby & HUD Mute Toggle and Collapsible Volume Popover

- **Goal:** Add the pixel-styled mute toggle (`M` shortcut) and collapsible 4-bus volume popover in both Lobby and HUD via a reusable controller ready for `RM-17`.
- **Depends on:** Phase 4
- **Covers:** FR-1, FR-7, NFR-5, AC-1, AC-7
- **Touches:** `client/index.html`, `client/src/styles/audio.css`, `client/src/ui/audio-controls.ts`, `client/src/main.ts`, `tests/unit/client-audio-ui.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P5.T1: Implement reusable `AudioControls` controller in `client/src/ui/audio-controls.ts`** — covers: FR-1, FR-7, NFR-5
  - [x] **P5.T1.1: Bind mute button, collapsible popover (`aria-expanded`, `aria-pressed`, `Esc` / outside-click dismissal), 4 range sliders, and global `M` hotkey (suppressed when typing in inputs/dev console)**
- [x] **P5.T2: Add pixel-panel audio controls markup and styles to Lobby and HUD** — covers: FR-7, NFR-5
  - [x] **P5.T2.1: Add Lobby and HUD audio toggles/popovers in `client/index.html` and `client/src/styles/audio.css` using Emberfall design tokens (`#151327` / `#FFB347`) and wire them in `client/src/main.ts`**
- [x] **P5.T3: Add unit tests for Lobby/HUD sync, slider clamping, `M` suppression, and ARIA state** — covers: AC-1, AC-7

**Result:** verified
**Checkpoint:** 231529a
**Evidence:** conductor/tracks/20261206-audio-foundation/verification/phase-5.md

## Phase 6: Browser E2E Verification and Audio Telemetry Proof

- **Goal:** Prove end-to-end in Playwright that audio runs with zero console errors, Lobby/HUD mute & volume persist across reloads, and live match events update cues and dynamic mix telemetry.
- **Depends on:** Phase 5
- **Covers:** FR-1, FR-2, FR-4, FR-5, FR-7, FR-8, NFR-3, AC-1, AC-2, AC-3, AC-4, AC-5, AC-7, AC-8
- **Touches:** `tests/e2e/audio.spec.ts`
- **Verification:** `bun run fetch-assets:check && bun run verify && bun run test:e2e -- tests/e2e/audio.spec.ts && bun run test:e2e:smoke`
- **Status:** verified

- [x] **P6.T1: Add Playwright tests for volume/mute persistence, `M` suppression, and Lobby-to-HUD sync** — covers: AC-1, AC-7, NFR-3
- [x] **P6.T2: Add Playwright tests for live match audio telemetry, dynamic mix updates, and leave/restart reset** — covers: AC-2, AC-4, AC-5, AC-8, NFR-3

**Result:** verified
**Checkpoint:** 556fbcd
**Evidence:** conductor/tracks/20261206-audio-foundation/verification/phase-6.md


## Phase R1: Review Fixes

- **Goal:** Resolve Round 1 review findings F1–F12 (voice auto-release, Warden boss cue edges, rejected-cue telemetry filtering, procedural double-gain fix, HUD overlap offset, unlock retry, UI listener cleanup, ambience partial-start cleanup, gameplay cue edge guards, and budget constant reuse) with regression tests.
- **Depends on:** Phase 6
- **Covers:** F1, F2, F3, F4, F5, F6, F7, F8, F9, F10, F11, F12
- **Touches:** `client/src/audio/types.ts`, `client/src/audio/mixer.ts`, `client/src/audio/synth.ts`, `client/src/audio/ambience.ts`, `client/src/audio/index.ts`, `client/src/audio/events.ts`, `client/src/game/game.ts`, `client/src/ui/audio-controls.ts`, `client/src/styles/audio.css`, `scripts/fetch-assets.ts`, `tests/unit/client-audio-mixer.test.ts`, `tests/unit/client-audio-loader.test.ts`, `tests/unit/client-audio-mix.test.ts`, `tests/unit/client-audio-events.test.ts`, `tests/unit/client-audio-ui.test.ts`, `tests/e2e/audio.spec.ts`
- **Verification:** `bun run fetch-assets:check && bun run verify && bun run test:e2e -- tests/e2e/audio.spec.ts`
- **Status:** verified

- [x] **R1.T1: Resolve F1, F3, F4, F6, F8 — voice `onended` auto-release, telemetry filtering, synth single-gain, unlock retry, and ambience cleanup** — covers: F1, F3, F4, F6, F8
- [x] **R1.T2: Resolve F2, F9, F10, F11, F12 — Warden boss cue edges, help ping single-trigger, dodged boss impact, stoke zero-charge guard, and `AUDIO_MAX_TOTAL_BYTES` reuse** — covers: F2, F9, F10, F11, F12
- [x] **R1.T3: Resolve F5, F7 — HUD audio offset below `.hud-room` and `AudioControls.destroy()` listener cleanup + regression tests** — covers: F5, F7

**Result:** verified
**Checkpoint:** 0255872
**Evidence:** conductor/tracks/20261206-audio-foundation/verification/phase-R1.md
