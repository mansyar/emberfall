# Review: Audio foundation: mixer, SFX, ambience, music, and volume

- **Track:** `20261206-audio-foundation`
- **Type:** `feature`
- **Branch:** `feat/20261206-audio-foundation`
- **Range:** `663baf19900f6d56a2f94559cbefddd0915a756c..6874870`
- **Date:** `2026-12-06T09:22:00+11:00`
- **Verdict:** `BLOCK`

## Summary

The audio foundation implements a clean, zero-dependency Web Audio architecture with verified CC0 assets (`353,800 / 2,000,000` bytes), token-only pixel styling, zero `shared/`/`server/` changes, and passing static/unit/coverage/smoke/E2E checks. Round 1 code inspection surfaced two High (blocking) runtime bugs — SFX voices never auto-releasing via `onended` (permanently exhausting the 16-voice cap after ~16 cues) and Warden boss snapshot transition edge bugs — alongside five Medium defects and five Low nits. All 12 findings are objective, localized, and scheduled for Phase R1.

## Verification

Reused fresh results from `conductor/tracks/20261206-audio-foundation/verification/integrated.md` (commit `c3342d4`; zero application or test code changed since).

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| assets | `bun run fetch-assets:check` | pass | `verification/integrated.md` (57 art, 26 audio / 353,800 B) |
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | pass | `verification/integrated.md` (184 files, 0 warnings, 210 formatted) |
| unit + integration | `bun run test` | pass | `verification/integrated.md` (79 files / 1202 tests) |
| coverage | `bun run test:coverage` | pass | `verification/integrated.md` (92.77% stmts / 86.52% branch) |
| smoke | `bun run smoke` | pass | `verification/integrated.md` (`/health` 200) |
| e2e | `bun run test:e2e -- tests/e2e/audio.spec.ts && bun run test:e2e:smoke` | pass | `verification/integrated.md` (8/8 specs, 14/14 tests) |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1.T1, P1.T2, P5.T1 | `client-audio-settings.test.ts`, `client-audio-mixer.test.ts`, `client-audio-ui.test.ts`, `tests/e2e/audio.spec.ts` | covered |
| FR-2 | P1.T2, P3.T3, P4.T2 | `client-audio-mixer.test.ts`, `client-audio-mix.test.ts`, `tests/e2e/audio.spec.ts` | partial (F1, F6) |
| FR-3 | P2.T1, P2.T2, P2.T3 | `bun run fetch-assets:check`, `audio-manifest.test.ts`, `client-audio-loader.test.ts` | partial (F4) |
| FR-4 | P3.T1, P3.T2, P3.T3 | `client-audio-mix.test.ts`, `tests/e2e/audio.spec.ts` | covered (jingles impacted by F1) |
| FR-5 | P1.T1, P4.T1, P4.T2 | `client-audio-events.test.ts`, `client-audio-mix.test.ts`, `tests/e2e/audio.spec.ts` | partial (F1, F2, F9, F10, F11) |
| FR-6 | P1.T3, P4.T2 | `client-audio-mixer.test.ts` | partial (F1, F4) |
| FR-7 | P5.T1, P5.T2 | `client-audio-ui.test.ts`, `tests/e2e/audio.spec.ts` | partial (F5, F7) |
| FR-8 | P3.T3, P4.T3 | `client-debug.test.ts`, `tests/e2e/audio.spec.ts` | partial (F3) |
| NFR-1 | P1.T2, P3.T2 | `package.json` untouched; `bun run verify` | covered |
| NFR-2 | P2.T1, P2.T2 | `bun run fetch-assets:check`, `audio-manifest.test.ts` | covered |
| NFR-3 | P1.T1, P2.T3, P3.T2 | unit suites + `tests/e2e/audio.spec.ts` | covered (F8 edge) |
| NFR-4 | P1.T3, P2.T3, P3.T1, P4.T3 | unit suites | partial (F1 voice leak) |
| NFR-5 | P5.T1, P5.T2 | `client-audio-ui.test.ts`, `tests/e2e/audio.spec.ts` | partial (F5 HUD overlap) |
| NFR-6 | P4.T2 | `git diff --stat` (zero `shared/`/`server/` changes) | covered |
| AC-1 | P1.T1, P1.T4, P5.T3, P6.T1 | unit + `tests/e2e/audio.spec.ts` | covered |
| AC-2 | P1.T2, P1.T4, P3.T4, P4.T2, P6.T2 | unit + `tests/e2e/audio.spec.ts` | partial (F1, F6) |
| AC-3 | P2.T4, P6.T1 | `fetch-assets:check`, unit suites | covered (F4) |
| AC-4 | P3.T4, P6.T2 | `client-audio-mix.test.ts`, `tests/e2e/audio.spec.ts` | covered |
| AC-5 | P4.T3, P6.T2 | `client-audio-events.test.ts`, `tests/e2e/audio.spec.ts` | partial (F1, F2) |
| AC-6 | P1.T4 | `client-audio-mixer.test.ts` | partial (F1, F4) |
| AC-7 | P5.T3, P6.T1 | `client-audio-ui.test.ts`, `tests/e2e/audio.spec.ts` | partial (F5, F7) |
| AC-8 | P4.T3, P6.T2 | `client-debug.test.ts`, `tests/e2e/audio.spec.ts` | partial (F3) |

## Findings

### Critical

- none

### High

- **F1 — SFX voices never auto-release on completion, leaking nodes and exhausting the 16-voice cap**
  - **File:** `client/src/audio/mixer.ts:250-285`, `client/src/audio/synth.ts:350-405`, `client/src/audio/types.ts:78-84`, `client/src/audio/index.ts:211-232`
  - **What:** `AudioMixer.playCue()` tracks every voice handle in `this.voices` and connects a per-voice `GainNode`, but no production caller or renderer invokes `handle.end()` when sample or synth playback completes; pre-unlock calls also retain handles indefinitely and `resetForRun()`/`resetToLobby()` never release transient voices.
  - **Why:** After ~16 normal SFX cues (~3 s of pistol fire), `MAX_NORMAL_SFX_VOICES` stays saturated for the entire browser session, silently dropping all subsequent normal SFX and jingles while leaking `GainNode`s.
  - **Fix:** Add idempotent `onEnded: () => void` to `VoiceRenderRequest`, pass `() => handle.end()` from `AudioMixer.playCue()`, wire `source.onended` on sample `AudioBufferSourceNode`s and procedural synth sources in `synth.ts`, avoid permanently wedging slots when `renderVoice` is configured without a live `AudioContext`, and release active transient voices on `resetForRun()`/`resetToLobby()`.
  - **Requirement:** FR-5, FR-6, NFR-4, AC-5, AC-6
  - **Test gap:** Add unit tests firing >20 cues through `AudioEngine` + `createSampleOrSynthRenderer` verifying `onended` releases slots and playback continues past 16 cues, plus pre-unlock and reset voice release.

- **F2 — Warden boss snapshot transition bugs (Phase 1 enrage spam, weak-point expiry trigger, defeat-on-wipe)**
  - **File:** `client/src/audio/events.ts:95-118`
  - **What:** (1) `boss.enrage` checks `next.enrageMs <= 0 && (previous.enrageMs > 0 || previous.phase !== BOSS_PHASE.two)`, re-firing every 2 s cooldown throughout Phase 1 enrage; (2) `boss.weakpoint_break` checks `previous.weakPointMs > 0 && next.weakPointMs <= 0` (window closing instead of opening); (3) `boss.defeat` fires whenever `previous.boss !== null && next.boss === null`, including team wipe (`NIGHT_PHASE.defeat`).
  - **Why:** Corrupts Warden audio cues during Phase 1 enrage, Slam/Phase 2 vulnerability windows, and Night 5 defeat.
  - **Fix:** Trigger `boss.enrage` on `previous.enrageMs > 0 && next.enrageMs <= 0`; trigger `boss.weakpoint_break` on opening (`previous.weakPointMs <= 0 && next.weakPointMs > 0`) alongside shield drop / stagger; pass `next.phase` into `bossCues` and suppress `boss.defeat` when `nextPhase === NIGHT_PHASE.defeat`.
  - **Requirement:** FR-5, AC-5
  - **Test gap:** Add unit tests in `tests/unit/client-audio-events.test.ts` for consecutive Phase 1 enraged snapshots, weak-point opening (`0 -> 300`) vs expiry (`300 -> 0`), and boss clear on `NIGHT_PHASE.defeat`.

### Medium

- **F3 — `AudioEngine.playCue` logs cooldown/cap-rejected cues into `recentCues`**
  - **File:** `client/src/audio/index.ts:171-179`
  - **What:** `recentCues.push(...)` runs before checking whether `this.mixer.playCue()` returned a handle.
  - **Why:** 60 Hz `campfire.stoke_tick`/`player.revive_tick` calls flood the 50-entry ring buffer with rejected cues and make telemetry claim unplayed cues fired.
  - **Fix:** Call `const handle = this.mixer.playCue(cueId, options);` first and only push to `this.recentCues` when `handle !== undefined`.
  - **Requirement:** FR-8, NFR-4, AC-8
  - **Test gap:** Assert cooldown-throttled and voice-cap-dropped cues are omitted from `recentCues`.

- **F4 — Procedural fallback voices apply `request.gain` twice (quadratic attenuation)**
  - **File:** `client/src/audio/synth.ts:403`
  - **What:** `createSampleOrSynthRenderer` passes `request.gain` into `playProceduralCue(..., request.gainNode, request.gain)` even though `request.gainNode.gain.value` is already set to `request.gain`.
  - **Why:** Remote fallback shots attenuate to `0.45^2 = 20.25%` instead of `45%`, and low-gain fallback cues become nearly silent.
  - **Fix:** Pass `1` to `playProceduralCue(context, cueId, request.gainNode, 1)` so `request.gainNode` applies the gain exactly once.
  - **Requirement:** FR-3, FR-6, AC-6
  - **Test gap:** Add unit test asserting procedural fallback does not double-multiply `request.gain`.

- **F5 — `.audio-control--hud` overlaps `.hud-room` (`#room-code-display`)**
  - **File:** `client/src/styles/audio.css:29-32`
  - **What:** `.audio-control--hud` is anchored at `top: calc(var(--space-4) + var(--space-6))` (`40px`), overlapping `.hud-room` (`y = 16px..72px`).
  - **Why:** Obscures the 4-letter room code in the top-right HUD corner.
  - **Fix:** Offset `.audio-control--hud` below `.hud-room` (`top: calc(var(--space-4) + var(--space-8) * 2)` = `80px`, or `calc(var(--space-4) + 64px)` using tokens).
  - **Requirement:** FR-7, NFR-5, AC-7
  - **Test gap:** Add bounding-box non-overlap assertion between `#hud-audio` and `.hud-room` in `tests/e2e/audio.spec.ts`.

- **F6 — `AudioMixer.unlock()` does not retry `context.resume()` after a non-activation keydown**
  - **File:** `client/src/audio/mixer.ts:164-178`
  - **What:** `unlock()` returns early once `this.unlocked` is `true`, even if `this.context.state` remained `'suspended'` after a non-activation key (`Tab`/`Escape`/`Shift`).
  - **Why:** Subsequent clicks fail to resume the suspended `AudioContext` until mute toggle or tab switch.
  - **Fix:** When already `unlocked` and `!disposed`, still call `void this.resumeContext()` if `this.context?.state === 'suspended' && !this.hidden && !this.settings.muted`.
  - **Requirement:** FR-2, AC-2
  - **Test gap:** Add unit test in `client-audio-mixer.test.ts` where first `resume()` rejects/stays suspended and a second gesture successfully resumes.

- **F7 — `AudioControls.destroy()` leaks DOM element listeners**
  - **File:** `client/src/ui/audio-controls.ts:43-56, 76-78, 182-199`
  - **What:** `destroy()` removes `host` listeners and unsubscribes from `audio`, but leaves `click`, `pointerdown`, and 4 `input` listeners attached to DOM controls.
  - **Why:** Destroying and remounting `AudioControls` (e.g., in `RM-17` Settings) causes duplicate handlers on persistent DOM nodes.
  - **Fix:** Add `removeEventListener` to element interfaces, store listener references, and detach all 7 element listeners in `destroy()`.
  - **Requirement:** FR-7, AC-7
  - **Test gap:** Assert in `client-audio-ui.test.ts` that clicks/slider inputs after `destroy()` do not mutate `audio`.

### Low

- **F8 — `AmbienceController.start()` catch block leaves `crackleSource` running if `windSource.start()` throws**
  - **File:** `client/src/audio/ambience.ts:184-191`
  - **What:** `this.running = true` is set after `crackleSource.start(at)` and `windSource.start(at)`, so `this.stop()` in `catch` exits early on `!this.running`.
  - **Why:** Leaks `crackleSource` on partial startup failure.
  - **Fix:** Set `this.running = true` before calling `crackleSource.start(at)` (or let `stop()` clean up any initialized nodes).
  - **Requirement:** NFR-3
  - **Test gap:** Add unit test where `windSource.start()` throws after `crackleSource.start()`.

- **F9 — Local downed help ping double-triggers `playPing('help')`**
  - **File:** `client/src/game/game.ts:1320-1323`, `client/src/main.ts:281-285`
  - **What:** `game.ts` calls `playPing('help')` speculatively and `main.ts` calls it again on the server's `onHelpPing` broadcast echo.
  - **Why:** Plays locally even on cooldown-rejected pings and double-logs `ping.help`.
  - **Fix:** Remove the speculative `this.audio?.playPing('help')` in `game.ts:1322` so authoritative `onHelpPing` plays once for everyone.
  - **Requirement:** FR-5
  - **Test gap:** None.

- **F10 — `boss.impact` is silent when the local player dodges Warden Slam/Bash**
  - **File:** `client/src/game/game.ts:972-997`
  - **What:** `applyBossImpact()` returns early when `resolveBossImpact()` returns `null` (player outside AoE), skipping `boss.impact`.
  - **Why:** Dodged Warden slams/bashes have no impact sound.
  - **Fix:** Emit `boss.impact` when a `bash`/`slam` attack reaches its impact timestamp regardless of whether the local player took damage.
  - **Requirement:** FR-5
  - **Test gap:** None.

- **F11 — `campfire.stoke_complete` plays on 0-charge stoke cancel/interrupt**
  - **File:** `client/src/game/game.ts:1305-1307`
  - **What:** `campfire.stoke_complete` fires on every `stokeStep.send?.phase === 'stop'` edge, even when `charge === 0`.
  - **Why:** Plays positive completion sound on immediate cancel/interrupt.
  - **Fix:** Guard with `stokeStep.send.charge > 0`.
  - **Requirement:** FR-5
  - **Test gap:** None.

- **F12 — Unused `phaseTransitionCue` export and hardcoded `2000000` budget in `fetch-assets.ts`**
  - **File:** `client/src/audio/events.ts:21-35`, `scripts/fetch-assets.ts:1033`
  - **What:** `phaseTransitionCue` is unused in production code and `fetch-assets.ts` hardcodes `2000000` instead of `AUDIO_MAX_TOTAL_BYTES`.
  - **Why:** Minor dead code and duplicated constant.
  - **Fix:** Use `AUDIO_MAX_TOTAL_BYTES` in `scripts/fetch-assets.ts:1033` and wire `phaseTransitionCue` inside `AudioEngine.transitionMusic` (or remove unused export if redundant).
  - **Requirement:** NFR-2
  - **Test gap:** None.

## Overrides

- none

## Plan compliance

All 6 implementation phases (`d609098`, `32c441b`, `59037d2`, `7d430d8`, `231529a`, `556fbcd`) are verified with checkpoints, evidence reports, and integrated verification. No task was dropped.

## Out of scope

- `AGENTS.md` gained two blank lines around the Conductor comment block during Phase 1 formatting (harmless, accepted deviation).

## Debt

- none (all 12 findings are scheduled for Phase R1).

## Doc sync

`pending` — awaiting Phase R1 review fixes and Round 2 re-review.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 2 | 5 | 5 | 0 |
