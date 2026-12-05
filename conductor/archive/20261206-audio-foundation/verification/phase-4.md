# Phase 4 Verification — Gameplay Cue Wiring and Debug Telemetry

- Track: 20261206-audio-foundation — Audio foundation: mixer, SFX, ambience, music, and volume
- Phase: 4 — Gameplay Cue Wiring and Debug Telemetry
- Date: 2026-12-06
- Branch: `feat/20261206-audio-foundation`
- Base commit: `045838fabb1f9a726d2e8665a4f0ae1634bd2e6b`
- Head commit: `4d37ae193a03cdb5e7199ab42457e45abeac03f9` (implementation commit; evidence commit follows)
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Format | `bun fmt` | 0 | Formatted `client/src/audio/events.ts` and `tests/unit/client-audio-events.test.ts`; after the corrective edits it formatted 1 more file with 205 unchanged. |
| Types | `bun check -b` | 0 | `No type errors in 181 files across 1 project` (strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`). |
| Lint | `bun lint` | 0 | `oxlint` clean. |
| Format check | `bun fmt --check` | 0 | All 206 files formatted. |
| Tests | `bun run test` | 0 | `vitest run`: 78 files / 1188 tests passed; includes the 11 new mapper tests and 6 debug-bridge tests. |
| Build | `bun run build` | 0 | Vite client build (920 modules) and Bun server bundle (121 modules, 197.34 KB) succeeded. |
| Full verification | `bun run verify` | 0 | `bun check -b` 0 errors / 181 files; `oxlint` clean; `bun fmt --check` 206 files; `vitest run` 78 files / 1188 tests passed; client and server builds succeeded. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-2 | Autoplay/tab lifecycle and clean resets on leave, disconnect and restart | One module-scope `AudioEngine` in `client/src/main.ts` calls `bindLifecycle()` once at startup in the `lobby` bed; `handleWelcome` and `handleRunRestarted` call `reset()` + `resetForRun()` + `night_start`, while `showLobbyScreen` and `handleClose` call `reset()` + `resetToLobby()` | verified |
| FR-5 | Typed cues for every shipped gameplay mechanic | `client/src/audio/events.ts` maps snapshot edges (campfire hit, downed, Last Ember, night start, Warden intro/weak point/enrage/defeat) and `client/src/game/game.ts` + `client/src/main.ts` hook weapon fire (local/remote), hit/death, dash, reload, hurt, revive tick/complete, help ping, stoke tick/complete, Dawn Flare, card pick, boss telegraph/impact | verified |
| FR-6 | Co-op mix clarity and remote attenuation | Remote shot events use `playWeaponFire('ember_pistol', { remote: true })`; all cues route through the typed registry and `AudioEngine`, inheriting its cooldown, 16-voice cap, priority bypass and ducking; no new gain paths introduced | verified |
| FR-8 | Read-only `getAudioState()` audio telemetry | `installDebugHook` accepts an optional provider and exposes `getAudioState` on `window.__emberfallDebug`; `main.ts` supplies `() => audio.getAudioState()`; unit tests cover both the safe fallback and the live provider | verified |
| NFR-4 | No per-frame allocations; bounded cue log | `writeDynamicMixInput(next, out)` mutates a caller-owned object and `main.ts` reuses one `dynamicMixInput` across snapshots; `observe()` returns an empty array on the baseline path; the bounded ring buffer lives in the already-verified Phase 3 engine | verified |
| NFR-6 | Zero `shared/`, `server/` or schema changes | `git status` shows changes only under `client/src/` and `tests/unit/`; verification builds both client and server without any protocol edits | verified |
| AC-2 | Locked before gesture; hidden suspends; visible resumes; room/restart resets cleanly | Unchanged Phase 3 lifecycle behavior (Phase 3 evidence) plus the new reset wiring in `handleWelcome`, `handleRunRestarted`, `showLobbyScreen` and `handleClose`; full verification passes | verified |
| AC-5 | Every shipped cue category wired with typed IDs and clean fallbacks | `client/src/audio/events.ts` uses `CueId` literals only; 11 new unit tests cover mapping and edges; `main.ts` and `game.ts` call only typed facade methods, whose `resolveWeaponFireCue`/`resolvePingCue` fallbacks were verified in Phase 2 | verified |
| AC-8 | Debug telemetry reports live audio state and bounded recent cues | `AudioTelemetryState` is re-exported through `client/src/audio` and returned unchanged by the debug bridge; test asserts provider identity and fallback shape; live Playwright E2E remains outside this phase's `bun run verify` command | verified |

## Evidence paths

- `client/src/audio/events.ts` (new)
- `client/src/game/game.ts`
- `client/src/main.ts`
- `client/src/debug.ts`
- `tests/unit/client-audio-events.test.ts` (new)
- `tests/unit/client-debug.test.ts`

## Deviations

- The brief asked for hit-result cues "with `{ remote }` when `playerId !== localPlayerId`". The shipped `HitResultMessage` (`shared/src/protocol.ts`) has no `playerId`, and `server/src/server.ts` sends it only to the reporting client, so every hit result is local by construction. `handleHitResult` therefore plays `combat.hit` / `combat.enemy_death` locally; remote shot attenuation is still applied via `ShotEventMessage.playerId` in `handleShotEvent`. No shared/server changes were made.
- Dawn/victory/defeat are mapped by `phaseTransitionCue()` for typed completeness but are deliberately not replayed as cues in `main.ts`: `AudioEngine.updateMix()` already fires those jingles exactly once on music-state entry, so replaying them would double-fire.
- `campfire.stoke_complete` is emitted on the `stepStoke` stop edge (channel close), which is the only client-side completion signal; the full-charge flare itself emits `flare.trigger` via `onFlareFired`.

## Notes

- Two corrective verification runs were needed before the final pass: `FALLBACK_AUDIO_STATE` was missing the required `loadedSampleCount` field, and four new tests had wrong expectations (a dawn→night transition legitimately emits `night_start`; a Last Ember baseline must be observed before expecting an edge; `window` must be stubbed before `removeDebugHook()`). All fixes were confined to the two new/updated test files and the debug fallback. Final `bun run verify` exited 0.
- `export const audio` in `client/src/main.ts` gives Phase 5 a single instance to mount Lobby/HUD `AudioControls` on.
- This evidence file is committed in a separate `docs:` commit; the head commit above is the implementation commit.

## Primary verification

- **Date:** 2026-12-06T02:55:00+11:00
- **Command:** `bun run verify`
- **Exit code:** 0
- **Result:** verified (`bun check -b` 0 errors across 181 files, `oxlint` 0 warnings/0 errors, `bun fmt --check` all 206 files formatted, `vitest run` 78 files / 1188 tests passed, client Vite 920 modules & server Bun builds succeeded)
- **Deviation review:** Accepted local-only hit cues (protocol `HitResultMessage` has no `playerId` and is sent only to the reporting client; remote shot attenuation is wired on `ShotEventMessage`), dawn/victory/defeat jingles owned by `AudioEngine.updateMix()`, and `campfire.stoke_complete` on channel stop edge.
- **Squashed checkpoint:** `7d430d8`
