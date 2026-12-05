# Phase 3 Verification — Procedural Ambience and Adaptive Music Engine

- Track: 20261206-audio-foundation — Audio foundation: mixer, SFX, ambience, music, and volume
- Phase: 3 — Procedural Ambience and Adaptive Music Engine
- Date: 2026-12-06
- Branch: `feat/20261206-audio-foundation`
- Base commit: `31c6d54ca5c251c93a56eba73e9732346e3efa3b`
- Head commit: `8402c00` (implementation commit; evidence commit follows)
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Format | `bun fmt` | 0 | Formatted `client/src/audio/index.ts` and `tests/unit/client-audio-mix.test.ts`; 202 unchanged. |
| Types | `bun check -b` | 0 | `No type errors in 179 files across 1 project` (strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`). |
| Lint | `bun lint` | 0 | `oxlint` clean. |
| Focused tests | `bunx vitest run tests/unit/client-audio-mix.test.ts` | 0 | 14/14 passed after one corrective retry (see Notes). |
| Full verification | `bun run verify` | 0 | `bun check -b` 0 errors / 179 files; `bun lint` clean; `bun fmt --check` 204 files formatted; `vitest run` 77 files / 1173 tests passed; Vite client build (909 modules) and Bun server bundle succeeded. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-2 | Autoplay unlock, tab lifecycle and clean reset on leave/restart | `AudioEngine.unlock()`, `bindLifecycle()`, `setHidden()` delegate to the mixer; `onContextReady` starts both beds once; headless test confirms all transitions are safe no-ops | verified |
| FR-4 | Procedural fire/wind ambience and six adaptive music states with dawn ducking and Night 10 sunrise | `client/src/audio/ambience.ts` loops cached filtered noise buffers; `client/src/audio/music.ts` retunes one reusable oscillator set across `lobby`/`night`/`dawn`/`night10`/`victory`/`defeat`; `musicDuckFactor('dawn') === 0.35`; jingles fire on entry; tests cover state resolution and jingle telemetry | verified |
| NFR-1 | No new runtime dependencies; native Web Audio only | No changes to `package.json`; ambience and music use only `AudioBufferSourceNode`, `BiquadFilterNode`, `GainNode` and `OscillatorNode` factories through structural interfaces | verified |
| NFR-4 | Decode-once, no per-frame allocations, bounded vectors and cue log | `computeDynamicMix(input, out)` mutates a caller-supplied `DynamicMixTargets` and returns the same reference (test asserts identity); `update()` writes only `setTargetAtTime`/`setValueAtTime`; `MAX_RECENT_CUES = 50` ring-buffer test verifies eviction | verified |
| AC-2 | Restarting a run resets music to lobby or Night 1 cleanly | `resetToLobby()` → `lobby` with zero night pulse; `resetForRun()` → `night`, Night 1, HP 1, 0 enemies; both asserted in `tests/unit/client-audio-mix.test.ts` | verified |
| AC-4 | Crackle scales with campfire HP, wind rises as HP drops, pulse rises with enemy count, music ducks at dawn | Unit tests assert HP high/low crackle and wind ordering, enemy-count pulse growth and cap clamp, near-zero pulse outside night states, dawn-only duck factor, and Night 10's warmer pulse/crackle floor | verified |

## Evidence paths

- `client/src/audio/mix.ts`
- `client/src/audio/ambience.ts`
- `client/src/audio/music.ts`
- `client/src/audio/index.ts`
- `client/src/audio/mixer.ts` (minimal hook/accessors — see Deviations)
- `tests/unit/client-audio-mix.test.ts`

## Deviations

- Added three minimal read-only/hook members to `client/src/audio/mixer.ts`, explicitly permitted by the phase brief: `MixerOptions.onContextReady?: (context) => void` (invoked after buses exist), `getContext(): AudioContextLike | undefined` and `getBusNode(bus: CueBusId): GainNodeLike | undefined`. The hook is wrapped in `try/catch` so bed setup cannot break mixer operation. No other files outside Touches were changed.

## Notes

- One corrective retry was needed before full verification: the Night 10 crackle curve equalled the ordinary-night value at full HP (raised to `0.3 + 0.7 * warmth`), the headless unlock test expected `unlocked: false` although the mixer marks the gesture unlocked with a suspended context (test corrected), and headless transitions did not fire jingles because no `MusicController` exists (facade now emits transition jingles when no controller is attached, while `music.ts` emits them when one is). Final full verification passed with exit 0.
- `AudioEngine` keeps a stable `renderVoice` wrapper and swaps the renderer only after the lazy manifest loads, so no loader/loader.ts change was needed; a failed manifest fetch is swallowed and the procedural fallback remains active.
- This evidence file is committed in a separate `docs:` commit; the head commit above is the implementation commit.


## Primary verification

- **Date:** 2026-12-06T02:42:51+11:00
- **Command:** `bun run verify`
- **Exit code:** 0
- **Result:** verified (`bun check -b` 0 errors across 179 files, `oxlint` 0 warnings/0 errors, `bun fmt --check` all 204 files formatted, `vitest run` 77 files / 1173 tests passed, client Vite & server Bun builds succeeded)
- **Deviation review:** Accepted minimal bus/context accessors (`onContextReady`, `getContext`, `getBusNode`) in `client/src/audio/mixer.ts` so ambience and music route through the mixer buses.
- **Squashed checkpoint:** `59037d2`
