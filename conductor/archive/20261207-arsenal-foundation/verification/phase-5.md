# Phase 5 Verification — HUD Weapon Readout, Dawn Card Tag Support, and Weapon Fire Audio

- Track: 20261207-arsenal-foundation
- Phase: 5
- Date: 2026-12-08
- Branch: feat/20261207-arsenal-foundation
- Base commit: 095d54dd69c26ad6a68fba93b87967ef7ce0c265
- Head commit: deb4ae439685ced22f25d683aeae1b6e359522b3
- Task commits: `cd6dd9af694731eb1674bfe1eb363f72bf700292` (P5.T1), `deb4ae439685ced22f25d683aeae1b6e359522b3` (P5.T2)
- Result: verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Typecheck | `bun check -b` | 0 | No type errors in 203 files across 1 project. |
| Lint | `bun lint` | 0 | oxlint found no findings. |
| Format | `bun fmt --check` | 0 | All 229 files are formatted. |
| Tests | `bun run test` | 0 | 80 test files passed; 1274 tests passed. |
| Build | `bun run build` | 0 | Client Vite build (931 modules) and server Bun build (128 modules) succeeded. |
| Full verification | `bun run verify` | 0 | All five layers above passed in sequence. |

Targeted checks run before the full verification: `bun run test --run tests/unit/client-audio-events.test.ts tests/unit/audio-manifest.test.ts tests/unit/client-ui-art.test.ts` (3 files, 58 tests passed).

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-7 | HUD shows the active weapon name alongside ammo; distinct `weapon.fire.scatter` and `weapon.fire.needle` cues are wired to local and remote shots. | `client/index.html` `#weapon-label`; `client/src/ui/hud.ts` `formatWeaponName`/`setWeapon`; `client/src/main.ts` `hud.setWeapon(game.stats.weaponId)` on welcome, loadout, snapshot and restart; `client/src/audio/cues.ts` catalog entries; `client/src/audio/synth.ts` distinct recipes; `client/src/game/combat-controller.ts` local and remote `playWeaponFire` calls; tests in `tests/unit/client-ui-art.test.ts` and `tests/unit/client-audio-events.test.ts`. | pass |
| AC-7 | HUD name and magazine capacity update on swap; new cues play distinctly locally and attenuated remotely. | `formatWeaponName` resolves canonical names from `weaponById`; `applyLoadout(cards, message.weaponId)` updates the weapon immediately; `Hud.setAmmo`/`setWeapon` update the readout; `resolveWeaponFireCue` maps each weapon id; audio tests assert distinct recipe signatures and `{ remote: true }` marking; mixer's `REMOTE_PLAYER_GAIN` attenuation remains unchanged and covered by existing tests. | pass |
| NFR-3 | Player-facing names and labels are terse, canonical, title case, no exclamation marks. | Names come from `@emberfall/content` (`Ember Pistol`, `Scattergun`, `Needle Bow`); tag `0` renders the label `Weapon` via `tagLabel`/`NEUTRAL_TAG_LABEL`; tests assert canonical formatting and no hardcoded name strings. | pass |
| NFR-4 | Weapon fire audio respects the 4-bus mixer, voice cap and remote attenuation with no new runtime dependencies. | Both new cues use `bus: 'sfx'`, `priority: 'normal'`, 80 ms cooldowns (below the 1.2–3 shots/s fire intervals) and procedural Web Audio synthesis only; no manifest assets or dependencies added; `tests/unit/audio-manifest.test.ts` now allows procedural-only cues while still rejecting unknown manifest ids. | pass |

## Evidence paths

- `client/index.html` — weapon readout markup (`#weapon-label`) beside the ammo label.
- `client/src/ui/hud.ts` — `formatWeaponName`, `HudElements.weaponLabel`, `Hud.setWeapon`.
- `client/src/ui/tags.ts` — `NEUTRAL_TAG_LABEL`, `tagLabel` for `tag: 0`.
- `client/src/ui/dawn.ts` — neutral weapon badge in place of `unknown`.
- `client/src/styles/hud.css`, `client/src/styles/dawn.css` — `.hud-weapon`, `.dawn-card-tag--neutral`.
- `client/src/main.ts` — HUD wiring and `message.weaponId` forwarding to `applyLoadout`.
- `client/src/audio/cues.ts`, `client/src/audio/synth.ts` — new cue registrations and distinct recipes.
- `tests/unit/client-ui-art.test.ts` — HUD weapon formatting and neutral tag tests.
- `tests/unit/client-audio-events.test.ts` — cue resolution, recipe distinctness, local/remote playback and shot-event wiring tests.
- `tests/unit/audio-manifest.test.ts` — procedural-only cue allowance and manifest validation.

## Deviations

- `tests/unit/audio-manifest.test.ts`: changed the assertion from exact equality between manifest asset ids and all `CUE_IDS` to a subset check (every manifest asset id must still be a known cue). This permits procedural-only cues while preserving the guarantee that no unknown sample asset is committed; no new sample files or dependencies were added.

## Notes

- `client/src/audio/index.ts`, `client/src/audio/types.ts`, `client/src/audio/events.ts`, `client/src/game/game.ts` and `client/src/game/combat-controller.ts` needed no changes: `playWeaponFire` already resolves cue ids generically, `PlayCueOptions.remote` already drives mixer attenuation, and Phase 4 had already wired both local and remote shot events. Tests lock that wiring in.
- The Vite build emitted a pre-existing `INEFFECTIVE_DYNAMIC_IMPORT` advisory for PixiJS; it is not an error and the build exited 0.
- The evidence file is intentionally left uncommitted for the primary state commit.

## Primary verification

- **Command:** `bun run verify`
- **Exit code:** `0`
- **Result:** PASS (`bun check -b` 203 files clean, `oxlint` 0 warnings / 0 errors, `bun fmt --check` 229 files formatted, `vitest run` 80 files / 1274 tests passed, client & server builds succeeded)
- **Deviations:** none (all 12 edited files are inside Touches)
- **Checkpoint:** `c2e2ba0`
