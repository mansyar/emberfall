# Integrated Verification — Audio Foundation

- **Track:** `20261206-audio-foundation` — Audio foundation: mixer, SFX, ambience, music, and volume
- **Date:** 2026-12-06T09:45:00+11:00
- **Branch:** `feat/20261206-audio-foundation`
- **Base commit:** `663baf19900f6d56a2f94559cbefddd0915a756c`
- **Head commit (code):** `4a67401` (includes Phase R1 `0255872` and Phase R2 `4a67401`)
- **Result:** `pass`

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| assets | `bun run fetch-assets:check` | 0 | `art: 57 assets verified (1397867 bytes)`; `audio: 26 assets verified (353800 bytes / 2000000 budget)` offline. |
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | 0 | 0 type errors (184 files); `oxlint` 0 warnings/0 errors (186 files); all 210 files formatted; Vite client (922 modules) and Bun server (121 modules) builds green. |
| unit + integration | `bun run test` | 0 | 79 test files / 1213 tests passed (including 103 new/regression audio tests across settings, mixer, manifest, loader/synth, mix/ambience/music, events, debug, and UI controls). |
| coverage | `bun run test:coverage` | 0 | All files: 92.77% stmts, 86.52% branch, 95.60% funcs, 92.74% lines (80% gate exceeded; `shared/` and `server/` untouched). |
| smoke | `bun run smoke` | 0 | `smoke: ok — /health 200` on ephemeral port. |
| e2e (focused) | `bun run test:e2e -- tests/e2e/audio.spec.ts` | 0 | 2/2 Playwright audio tests passed (16.5s) against refreshed Phase R1 build (including `#hud-audio` non-overlap check vs `.hud-room`) with zero console or page errors. |
| e2e (full smoke) | `bun run test:e2e:smoke` | 0 | All 8 E2E spec files / 14 Playwright tests passed (`art`, `audio`, `boss`, `dev-console`, `restart`, `revive`, `smoke`, `stoke`). |

## Phase Checkpoints

| Phase | Name | Checkpoint | Evidence | Result |
| --- | --- | --- | --- | --- |
| 1 | Audio Settings, Bus Mixer, and Lifecycle Core | `d609098` | `verification/phase-1.md` | verified |
| 2 | Pinned CC0 Audio Asset Pipeline and Sample Loader | `32c441b` | `verification/phase-2.md` | verified |
| 3 | Procedural Ambience and Adaptive Music Engine | `59037d2` | `verification/phase-3.md` | verified |
| 4 | Gameplay Cue Wiring and Debug Telemetry | `7d430d8` | `verification/phase-4.md` | verified |
| 5 | Lobby & HUD Mute Toggle and Collapsible Volume Popover | `231529a` | `verification/phase-5.md` | verified |
| 6 | Browser E2E Verification and Audio Telemetry Proof | `556fbcd` | `verification/phase-6.md` | verified |
| R1 | Review Fixes (F1–F12) | `0255872` | `verification/phase-R1.md` | verified |
| R2 | Trivial-Fix Fast Path (F13) | `4a67401` | `verification/phase-R2.md` | verified |

## Acceptance Criteria Summary

| ID | Criterion | Verified By | Status |
| --- | --- | --- | --- |
| AC-1 | 4-bus gains + mute (`M`) persist to `emberfall.audio.v1`, restore on reload, and suppress `M` in inputs | `client-audio-settings.test.ts`, `client-audio-mixer.test.ts`, `client-audio-ui.test.ts`, `tests/e2e/audio.spec.ts` | pass |
| AC-2 | Safe before gesture, unlock retry on gesture, hidden suspend/visible resume, clean leave/restart reset | `client-audio-mixer.test.ts`, `client-audio-mix.test.ts`, `tests/e2e/audio.spec.ts` | pass |
| AC-3 | Offline `fetch-assets:check` validates audio manifest & <= 2.0 MB budget; decode/fetch failures fall back cleanly | `audio-manifest.test.ts`, `client-audio-loader.test.ts`, `bun run fetch-assets:check` | pass |
| AC-4 | Dynamic mix scales crackle/wind with campfire HP and pulse with enemy count; Dawn ducks + jingle; Night 10 sunrise | `client-audio-mix.test.ts`, `tests/e2e/audio.spec.ts` | pass |
| AC-5 | All shipped gameplay cue categories wired with extensible weapon/ping hook fallbacks and accurate Warden boss edges | `client-audio-events.test.ts`, `client-audio-mixer.test.ts`, `client-audio-mix.test.ts`, `tests/e2e/audio.spec.ts` | pass |
| AC-6 | Remote ~45% gain (single attenuation), per-cue cooldowns, <= 16 auto-releasing normal voices, priority bypass + ducking | `client-audio-mixer.test.ts`, `client-audio-loader.test.ts`, `client-audio-mix.test.ts` | pass |
| AC-7 | Accessible Lobby & HUD controls (non-overlapping `.hud-room`, clean `destroy()`) with keyboard/focus/ARIA and two-way sync | `client-audio-ui.test.ts`, `tests/e2e/audio.spec.ts` | pass |
| AC-8 | Read-only `window.__emberfallDebug.getAudioState()` telemetry (played cues only) + zero console errors in Playwright | `client-debug.test.ts`, `client-audio-mix.test.ts`, `tests/e2e/audio.spec.ts` | pass |
