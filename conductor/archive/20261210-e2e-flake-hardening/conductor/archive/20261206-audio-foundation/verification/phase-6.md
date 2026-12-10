# Phase 6 Verification — Browser E2E Verification and Audio Telemetry Proof

- **Track:** 20261206-audio-foundation
- **Phase:** 6 — Browser E2E Verification and Audio Telemetry Proof
- **Date:** 2026-12-06
- **Branch:** `feat/20261206-audio-foundation`
- **Base commit:** `05647ba9c0147fd1bc80b871515564bdd1b54bc0`
- **Head commit:** `5f151535bca0cb46cb41cf2925728cdd17a92e17` (task commit; this evidence is committed after it)
- **Result:** verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Format | `bun fmt` | 0 | New spec already formatted; 210 files unchanged. |
| Types | `bun check -b` | 0 | No type errors in 184 files across 1 project. |
| Lint | `bunx oxlint tests/e2e/audio.spec.ts` | 0 | No warnings or errors. |
| Asset check | `bun run fetch-assets:check` | 0 | 57 art assets verified; 26 audio assets verified (353800 bytes / 2000000 budget). |
| Full verify | `bun run verify` | 0 | `bun check -b`, `bun lint`, `bun fmt --check` (210 files), `vitest run` (79 files / 1202 tests), client Vite build (922 modules) and server bundle passed. |
| Focused E2E | `bun run test:e2e -- tests/e2e/audio.spec.ts` | 0 | 2 tests passed (14.0s) against `http://127.0.0.1:3000`. |
| Smoke E2E | `bun run test:e2e:smoke` | 0 | All 8 E2E spec files passed (14 tests), including the 2 new audio tests. |
| Environment prep | `docker build -t emberfall:test .` | 0 | Rebuilt the smoke image from the phase head so the built client contains the audio UI; 922 modules and 121 server modules bundled. |
| Environment prep | `docker rm -f emberfall-local && docker run -d --name emberfall-local -e DEV_TOOLS=1 -p 3000:3000 emberfall:test` | 0 | Refreshed the port-3000 server used by the focused Playwright run; verified `lobby-audio-mute` is present in its `index.html`. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-1 | Four gain buses, global mute and `M` shortcut with `localStorage` persistence | Test 1 sets Master 40% and Music 25%, asserts both value outputs, toggles mute, checks `emberfall.audio.v1` holds `{ master: 0.4, music: 0.25, muted: true }`, and confirms restore after reload. `M` while `#display-name` holds "Mila" leaves mute false. | pass |
| FR-2 | Autoplay gesture unlock, lifecycle and clean room/run resets | Test 2 polls `getAudioState().unlocked === true` after the real Create-room click, and observes `musicState` return to `night` with `fireHpRatio >= 0.99` after `dev('restart')` and the Lobby after `leaveRoom()`. | pass |
| FR-4 | Dynamic mix and music states (night, dawn, Night 10) | Test 2 records full-HP crackle/nightPulse baselines, then verifies lower `crackle` at `fireHpRatio <= 0.3`, higher `nightPulse` at `enemyCount >= 12`, `musicState === 'dawn'` plus `progression.dawn_jingle`, and `musicState === 'night10'` after `dev('night 10')`. | pass |
| FR-5 | Typed cue registry wired into gameplay | Test 2 observes `progression.night_start`, `combat.dash` from a real Space press and `campfire.hit` from a live fire-HP drop through the bounded recent-cue ring. | pass |
| FR-7 | Lobby and HUD audio controls stay synchronized | Test 1 verifies HUD Master `40`, Music `25` and unmuted after Create room; opens and Escape-closes the HUD popover, then presses `m` outside any input and checks both HUD `aria-pressed` and `getAudioState().muted`. | pass |
| FR-8 | Read-only `getAudioState()` telemetry | Both tests read `unlocked`, `muted`, `musicState`, `mix` and `recentCues`; Test 2 asserts the ring buffer is non-empty and `<= 50` entries. | pass |
| NFR-3 | Zero console errors or uncaught rejections | Both tests capture `pageerror` and `console` messages of type `error` on every page and assert both arrays are `[]` after the full flows. | pass |
| AC-1 | Gains/mute update buses, persist, restore, `M` ignored while typing | Test 1 persistence, reload and "Mila" typing assertions; full `bun run verify` covers bus gain unit tests. | pass |
| AC-2 | Locked before gesture, unlock on gesture, clean reset/leave | Test 2 unlock and post-restart/post-leave telemetry and Lobby visibility assertions. | pass |
| AC-3 | Offline asset manifest validation and decode-failure fallback | `bun run fetch-assets:check` verified all art/audio assets and the 2.0 MB budget; full `bun run verify` covers fallback unit tests. | pass |
| AC-4 | Mix scaling, Dawn jingle and Night 10 visible in telemetry | Test 2 baseline-vs-damaged `crackle`/`nightPulse` assertions, Dawn jingle cue and `night10` music-state poll. | pass |
| AC-5 | Shipped cue categories wired to live gameplay | Test 2 dash, night start, campfire hit and dawn jingle cues recorded during a real run. | pass |
| AC-7 | Both screens expose accessible, synchronized controls | Test 1 toggle `aria-expanded`, mute `aria-pressed`, Escape close, and Lobby-to-HUD value sync. | pass |
| AC-8 | Telemetry accurate and E2E proves zero errors, persistence, live cues | Both new Playwright tests passed against a fresh production build: zero console/page errors, persisted settings, and live cue/mix telemetry. | pass |

## Evidence paths

- `tests/e2e/audio.spec.ts` — the two new Playwright tests (208 lines).
- `conductor/tracks/20261206-audio-foundation/verification/phase-6.md` — this report.
- Commit `5f151535bca0cb46cb41cf2925728cdd17a92e17` — `test(e2e): verify audio persistence and live telemetry`.

## Deviations

None. All code changes stay within the phase Touches (`tests/e2e/audio.spec.ts`) plus this evidence file. No client code fix was needed.

## Notes

- The pre-existing `emberfall:test` image was created before this branch's audio work and the port-3000 container served a client without the audio controls. Both were rebuilt/refreshed from the phase head before verification so the E2E proved the current production build; no test was run against a stale artifact.
- The verification command was run exactly as specified: `bun run fetch-assets:check && bun run verify && bun run test:e2e -- tests/e2e/audio.spec.ts && bun run test:e2e:smoke`.
- `tests/e2e/audio.spec.ts` is now included by `run-smoke.ts` and passed in that suite as well as in the focused run.
- Dev verbs used for the live-mix proof were `set fire - hp 20`, `spawn swarmling 12`, `phase dawn`, `night 10` and `restart`; all were accepted through `window.__emberfallDebug.dev()`.


## Primary verification

- **Date:** 2026-12-06T03:23:12+11:00
- **Command:** `bun run fetch-assets:check && bun run verify && bun run test:e2e -- tests/e2e/audio.spec.ts && bun run test:e2e:smoke`
- **Exit code:** 0
- **Result:** verified (`art: 57`, `audio: 26 (353800 / 2000000 bytes)`, `bun check -b` 0 errors across 184 files, `oxlint` 0 warnings/0 errors, `bun fmt --check` all 210 files formatted, `vitest run` 79 files / 1202 tests passed, client Vite & server Bun builds succeeded, `tests/e2e/audio.spec.ts` 2/2 passed in 13.8s, `bun run test:e2e:smoke` 8/8 spec files / 14 tests passed)
- **Deviation review:** None (zero deviations).
- **Squashed checkpoint:** `556fbcd`
