# Phase R1 Verification — Review Fixes F1–F12

- **Track:** 20261206-audio-foundation
- **Phase:** R1 — Review Fixes F1–F12
- **Date:** 2026-12-06
- **Branch:** `feat/20261206-audio-foundation`
- **Base commit:** `7e7eb8b24ba15e10962bf4322f9940c11028c37e`
- **Head commit:** `4f9dca245937cb62b7993bb30263579ffe1d8213` (task commit; this evidence is committed after it)
- **Result:** verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Format | `bun fmt` | 0 | Formatted `client/src/game/game.ts`; 209 files unchanged. A second `bun fmt` after test-harness fixes reported 210 files unchanged. |
| Types | `bun check -b` | 0 | No type errors in 184 files across 1 project (after fixing the test fakes). |
| Unit tests | `bun run test` | 0 | 79 test files / 1211 tests passed before the final chain. |
| Environment prep | `docker build -t emberfall:test .` | 0 | Rebuilt the production image from the Phase R1 source so the client bundle contains the CSS/JS fixes. |
| Environment prep | `docker rm -f emberfall-local && docker run -d --name emberfall-local -e DEV_TOOLS=1 -p 3000:3000 emberfall:test` | 0 | Refreshed the port-3000 server; `curl http://127.0.0.1:3000/` returned 200 before E2E. |
| Exact required chain | `bun run fetch-assets:check && bun run verify && bun run test:e2e -- tests/e2e/audio.spec.ts` | 0 | `art: 57 assets verified`; `audio: 26 assets verified (353800 bytes / 2000000 budget)`; `bun check -b` 0 errors; `oxlint` clean; `bun fmt --check` all 210 files formatted; `vitest run` 79 files / 1211 tests passed; client Vite build (922 modules) and server bundle succeeded; Playwright 2/2 audio tests passed in 21.3s. |

## Findings resolved

| Finding | Fix (file:line) | Regression test |
| --- | --- | --- |
| F1 — voice handles never released by sample/procedural end | `client/src/audio/types.ts:85` (`onEnded`); `client/src/audio/mixer.ts:270-287` (strictly idempotent `end`, `onEnded: () => handle.end()`), `:329-347` (`stopActiveVoices` used by `dispose` and resets via `client/src/audio/index.ts:214,227`); `client/src/audio/synth.ts:20,27,74,91,104-105,372,398-407,425` (`onended` wiring, `remainingSources`, single completion) | `tests/unit/client-audio-loader.test.ts` — "notifies once when a cached sample finishes and ignores a later manual stop" and "completes a procedural voice only when its last source ends"; `tests/unit/client-audio-mix.test.ts` — "frees synth voices on source end so the 16-voice cap never saturates" (20 cues) and "keeps pre-unlock cues inert and clears live voices on reset"; existing mixer cap test still passes with manual `handle.end()`. |
| F2 — wrong boss transition edges | `client/src/audio/events.ts:91` (weak-point opening `<= 0 -> > 0`), `:96` (`previous.enrageMs > 0 && next.enrageMs <= 0`), `:102` (`boss.defeat` suppressed on `NIGHT_PHASE.defeat`), `:137` (`next.phase` passed to `bossCues`) | `tests/unit/client-audio-events.test.ts` — "maps Warden intro, weak point, enrage and defeat edges" extended with opening-vs-expiry and wipe-suppression cases; full `bun run verify` suite. |
| F3 — rejected cues recorded in telemetry | `client/src/audio/index.ts:173-178` — `mixer.playCue` called first; `recentCues.push` only when a handle is returned | `tests/unit/client-audio-mix.test.ts` — "omits throttled and capped cues from recent-cue telemetry". |
| F4 — procedural fallback gain applied twice | `client/src/audio/synth.ts:425` — fallback uses gain `1` and forwards `request.onEnded` | `tests/unit/client-audio-loader.test.ts` — "applies request.gain exactly once in the procedural fallback" (asserts peak `0.34`, not `0.34 * 0.45`, and `0.16`). |
| F5 — HUD audio controls overlapped the room panel | `client/src/styles/audio.css:30` — `top: calc(var(--space-4) + var(--space-8) * 2)` (80px) | `tests/unit/client-audio-ui.test.ts` — "places the HUD controls below the room panel"; `tests/e2e/audio.spec.ts` first test — `#hud-audio` bounding-box `y` `>=` `.hud-room` `y + height`. |
| F6 — rejected autoplay resume never retried | `client/src/audio/mixer.ts:164-175` — `unlock()` returns early when disposed, retries `resumeContext()` when already unlocked, context suspended, tab visible and not muted | `tests/unit/client-audio-mixer.test.ts` — "retries a rejected resume on the next gesture without rebuilding the context". |
| F7 — audio-control listeners leaked on `destroy()` | `client/src/ui/audio-controls.ts:45,54,80` (`removeEventListener` in interfaces), `:173,191` (stored slider listeners), `:203-214` (removes all 7 element listeners plus host listeners) | `tests/unit/client-audio-ui.test.ts` — "removes every element listener on destroy" (mute, toggle, container pointerdown, all four sliders). |
| F8 — throwing wind start skipped ambience cleanup | `client/src/audio/ambience.ts:186-187` — `running = true` set before `crackleSource.start(at)` / `windSource.start(at)` | `tests/unit/client-audio-mix.test.ts` — "cleans up a partially started ambience bed when the wind source throws" (both sources stopped and disconnected). |
| F9 — duplicate help ping cue on local request | `client/src/game/game.ts:1330-1332` — removed `audio?.playPing('help')`; only `sendHelpPing()` is called, and the server-driven cue is emitted from telemetry | `tests/unit/client-audio-mix.test.ts` — "notifies subscribers and maps unknown weapon/ping IDs to defaults" confirms `ping.help` is recorded only by an explicit `playPing`; full `bun run verify` suite. |
| F10 — `boss.impact` missing when the player dodged | `client/src/game/game.ts:981-994` — `bossImpactDue` pre-check for `bash`/`slam` plays the cue once before the `effect === null` early return; `resolveBossImpact` still performs the single-use marking and damage geometry | `tests/unit/client-boss.test.ts:471-474` — proves `bossImpactDue` detects the due edge while `resolveBossImpact` may return `null`; full `bun run verify` suite guards gameplay regressions. |
| F11 — `campfire.stoke_complete` fired on a zero-charge stop | `client/src/game/game.ts:1315-1316` — guard adds `stokeStep.send.charge > 0` | Full `bun run verify` suite (no dedicated stoke integration fixture exists in the permitted Touches); helper-level stoke behavior is exercised by the existing unit suite. |
| F12 — literal audio budget and unused transition-cue export | `scripts/fetch-assets.ts:23,1035` — imports and logs `AUDIO_MAX_TOTAL_BYTES` instead of `2000000`; `client/src/audio/events.ts` — removed the unused `phaseTransitionCue` export (brief-permitted alternative) | `bun run fetch-assets:check` logs `353800 bytes / 2000000 budget` from the constant; `tests/unit/client-audio-events.test.ts` updated to drop the deleted-export assertion and still passes. |

## Evidence paths

- `client/src/audio/types.ts`, `client/src/audio/mixer.ts`, `client/src/audio/synth.ts`, `client/src/audio/ambience.ts`, `client/src/audio/index.ts`, `client/src/audio/events.ts` — F1–F4, F6, F8, F12 production fixes.
- `client/src/game/game.ts` — F9, F10, F11 production fixes.
- `client/src/ui/audio-controls.ts`, `client/src/styles/audio.css` — F7, F5 production fixes.
- `scripts/fetch-assets.ts` — F12 budget constant.
- `tests/unit/client-audio-{loader,mixer,mix,events,ui}.test.ts`, `tests/e2e/audio.spec.ts` — regression coverage.
- `conductor/tracks/20261206-audio-foundation/verification/phase-R1.md` — this report.
- Commit `4f9dca245937cb62b7993bb30263579ffe1d8213` — `fix(audio): resolve review findings F1-F12`.

## Deviations

None. All fixes and tests stay within the phase Touches plus this evidence file. F12 used the brief's explicitly permitted alternative (removing the unused export rather than wiring it into `transitionMusic`); see Notes.

## Notes

- `bun fmt` was run before verification; the final chain's `bun fmt --check` reported all 210 files formatted.
- The verification command was run exactly as specified: `bun run fetch-assets:check && bun run verify && bun run test:e2e -- tests/e2e/audio.spec.ts`. No additional verification steps were substituted.
- The pre-existing `emberfall-local` container was serving a stale Phase 6 build; the image and container were rebuilt/recreated from the Phase R1 source before the focused Playwright run, so the E2E proof used the current production bundle.
- F12 removed `phaseTransitionCue` from `client/src/audio/events.ts` and its assertion from `tests/unit/client-audio-events.test.ts`; jingle transitions remain covered by `AudioEngine.transitionMusic` and the existing mix tests.
- F9, F10 and F11 are gameplay-integration lines for which no dedicated integration fixture is present in the permitted Touches; they are covered by the underlying helper tests (`tests/unit/client-boss.test.ts`, `tests/unit/client-audio-mix.test.ts`) and the complete `bun run verify` suite, with no regression observed.
- No Conductor state files (`plan.md`, `spec.md`, `metadata.json`, `tracks.md`, `review.md`, `conductor/index.md`) were modified.


## Primary verification

- **Date:** 2026-12-06T09:38:05+11:00
- **Command:** `bun run fetch-assets:check && bun run verify && bun run test:e2e -- tests/e2e/audio.spec.ts`
- **Exit code:** 0
- **Result:** verified (`art: 57`, `audio: 26 (353800 / 2000000 bytes)`, `bun check -b` 0 errors across 184 files, `oxlint` 0 warnings/0 errors across 186 files, `bun fmt --check` all 210 files formatted, `vitest run` 79 files / 1211 tests passed, client Vite & server Bun builds succeeded, Playwright `tests/e2e/audio.spec.ts` 2/2 passed in 16.5s)
- **Deviation review:** None (zero deviations).
- **Squashed checkpoint:** `0255872`
