# Phase 1 Verification — Audio Settings, Bus Mixer, and Lifecycle Core

- Track: `20261206-audio-foundation` — Audio foundation: mixer, SFX, ambience, music, and volume
- Phase: 1 — Audio Settings, Bus Mixer, and Lifecycle Core
- Date: 2026-12-06
- Branch: `feat/20261206-audio-foundation`
- Phase base commit: `3358ec12eef165e37170e3068cdc132e087b65fa`
- Head commit (implementation): `59d3c8c28f0cabda09fa3b9bc3e4fbb04da2ea2b`
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Format | `bun fmt` | 0 | Formatted `client/src/audio/cues.ts`, `tests/unit/client-audio-mixer.test.ts`, `AGENTS.md`; all subsequent files clean. |
| Verify (aggregate) | `bun run verify` | 0 | Full pipeline passed twice; final run clean with zero lint warnings. |
| Typecheck | `bun check -b` (via `bun run verify`) | 0 | No type errors in 169 files (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`). |
| Lint | `bun lint` (via `bun run verify`) | 0 | `oxlint` clean after replacing a useless spread in `dispose()`. |
| Format check | `bun fmt --check` (via `bun run verify`) | 0 | All 192 files formatted. |
| Unit tests | `bun run test` (via `bun run verify`) | 0 | 74 files, 1136 tests passed, including 20 new audio tests (settings 9, mixer 11). |
| Build | `bun run build` (via `bun run verify`) | 0 | Client Vite build and server Bun bundle succeeded. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | Gain settings and mute update mixer buses immediately, persist under `emberfall.audio.v1`, and restore on reload | `tests/unit/client-audio-settings.test.ts` (defaults, clamping, corrupt/blocked storage, round-trip), `tests/unit/client-audio-mixer.test.ts` (`ramps a changed volume and persists it`, `mutes the master bus and restores saved settings on a new mixer`) | Verified at phase scope — `M` shortcut and UI controls are outside Phase 1 Touches. |
| AC-2 | Mixer stays safely locked before a gesture, unlocks on first `pointerdown`/`keydown`, suspends when hidden, resumes when visible | `tests/unit/client-audio-mixer.test.ts` (`stays locked…`, `unlocks on pointerdown or keydown`, `suspends when hidden and resumes when visible`, `does not resume a muted mixer…`, `rebinds without leaking listeners and tears them all down on dispose`) | Verified at phase scope — room-leave/restart music reset belongs to the later `AudioEngine` phase. |
| AC-6 | Remote SFX attenuation, cooldowns, `<= 16` normal voices, and priority-alert bypass with temporary ducking | `tests/unit/client-audio-mixer.test.ts` (`attenuates remote-player cues to 45% gain`, `throttles duplicate cues…`, `caps normal voices at 16…`, `lets a priority alert bypass the cap, duck backgrounds, and recover`) | Verified. |

## Evidence paths

- `client/src/audio/types.ts` — bus/settings/mix/telemetry types and injectable Web Audio interfaces.
- `client/src/audio/settings.ts` — `emberfall.audio.v1` persistence, clamping, silent fallback.
- `client/src/audio/cues.ts` — typed 27-cue registry, `resolveWeaponFireCue` / `resolvePingCue`, priority duck metadata.
- `client/src/audio/mixer.ts` — four buses, duck stages, lifecycle, voice cap, `getMixerState()`.
- `tests/unit/client-audio-settings.test.ts` — 9 settings tests.
- `tests/unit/client-audio-mixer.test.ts` — 11 mixer/lifecycle/scheduler tests with fake context, clock, storage, and lifecycle target.
- Final `bun run verify` output: exit 0 (typecheck, lint, format check, 1136 tests, client + server builds).

## Deviations

- `AGENTS.md` gained two blank lines around the `<!-- conductor:start -->` / `<!-- conductor:end -->` markers. `bun fmt --check` includes Markdown at the repo root and failed on the checked-in file, so this minimal formatting change was required for the mandated `bun run verify` to pass. No Conductor state or product documentation content was changed.

## Notes

- No new dependencies; only the native Web Audio API is used, with an injectable context factory, clock, storage, lifecycle target, and voice renderer for deterministic tests (NFR-1, NFR-3).
- Headless/no-`AudioContext` and blocked/corrupt `localStorage` paths are covered by unit tests and never throw or log (NFR-3).
- NFR-4 sample caching, per-frame mix updates, and the bounded debug log are out of scope for Phase 1 and remain for later phases; the voice cap is enforced here.
- The first `bun run verify` passed with one `unicorn(no-useless-spread)` warning; the spread in `AudioMixer.dispose()` was replaced with `Array.from(...)`, and a second `bun run verify` passed cleanly. Both runs exited 0.
- Implementation commit `59d3c8c`; this evidence file is committed separately as a docs commit.


## Primary verification

- **Date:** 2026-12-06T02:22:07+11:00
- **Command:** `bun run verify`
- **Exit code:** 0
- **Result:** verified (`bun check -b` 0 errors across 169 files; `oxlint` 0 warnings/0 errors; `bun fmt --check` all 192 files formatted; `vitest run` 74 files / 1136 tests passed; client Vite and server Bun builds succeeded)
- **Deviation review:** Accepted `AGENTS.md` formatting adjustment (2 blank lines around Conductor comment markers required for `bun fmt --check`).
- **Squashed checkpoint:** `d609098`
