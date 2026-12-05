# Phase 5 verification — Client presentation

Branch: `feat/20261205-warden-boss` · base `d484aac2e26008ba08d87f43fc156bff83518c32`

Follow-up AC-13 fix: the server emits Shield Wall and Summon `bossAttack` events with
`radius: 0` (no content radius), so `bossAttackView` now supplies display-only
`BOSS_TELEGRAPH_WALL_RADIUS_PX = 40` / `BOSS_TELEGRAPH_SUMMON_RADIUS_PX = 28`
for `arc` / `ring` views. Bash/Slam hit geometry, damage and knockback are unchanged.

## Commands and exit codes (final)

| Command | Exit | Result |
| --- | --- | --- |
| `bun run verify` | 0 | typecheck ✓ (162 files), oxlint ✓, all 184 files formatted ✓, 72 test files / 1095 tests passed, client Vite build ✓, server bundle ✓ |
| `bun run fetch-assets --write` | 0 | `art: 57 assets verified (1397867 bytes)` (includes committed manifest/checksum check) |
| `bun run fetch-assets:check` | 0 | `art: 57 assets verified (1397867 bytes)`; no art files changed by the follow-up. |

The earlier `bun fmt --check` failure was resolved by the primary running `bun fmt` on the
flagged files; the final `bun run verify` and `bun run fetch-assets:check` are green.
Final runner state: **VERIFIED**.

## New tests (21)

`tests/unit/client-boss.test.ts` (17):

- hides the whole block when there is no boss
- maps name, health, phase, shield and enrage from the snapshot
- names phase two, a downed shield, the weak point and the entry warning
- switches to Enraged exactly when the timer is spent
- shows on the boss only during the warning state
- maps each attack kind to a distinct shape
- uses the server clock offset and hides the instant impact passes
- clamps progress and keeps the attack geometry
- sizes wall and summon telegraphs that arrive without a radius
- uses danger red with a white edge at two times scale
- hits inside the Bash cone and misses outside its angle
- counts the player radius at the edge of a Bash and a Slam
- never hurts with Shield Wall, Summon, or a zero-damage event
- knocks back only for Bash, directly away from the boss
- maps only the Warden kind to the pinned sprite
- falls back to shapes when art is off or a texture is missing
- fires shatter when the shield drops and death on disappearance

`tests/unit/art-boss.test.ts` (4):

- pins a 16x16 CC0 Tiny Dungeon body and separate shield
- accepts the committed manifest and keeps ids sorted
- uses the shape fallback when art is disabled, even for available textures
- credits the Warden knight and shield tiles in LICENSES.md

No existing test assertions changed; no E2E run (Phase 6 owns it).

## Acceptance criteria mapping

- **AC-12 / FR-14** — DOM boss HUD (`client/index.html`, `hud.css`, `ui/hud.ts`, `main.ts`) replaces the night countdown with name, HP value/bar, phase, shield, weak-point and warning state, enrage countdown/`Enraged`; hidden when no boss; fits 1280×720. Covered by `bossHudModel` tests.
- **AC-13 / FR-15** — server-timed cone/arc/circle/ring telegraphs in danger red `#e94560` with white `#ffffff` edge, offset by latest snapshot `serverTimeMs`, hidden at impact; entry warning marker in `warning` state; reduced motion freezes pulses and caps flashes at 3 Hz. Wall/arc and summon/ring views use non-zero display radii even though the server emits `radius: 0`. Covered by `bossAttackView`, `bossWarningMarker`, colour/scale, zero-radius fallback and FX-transition tests.
- **AC-14 / FR-16** — pinned CC0 Tiny Dungeon Warden art at 16×16 drawn at 2×, cold tint, separate shield, amber weak point; `?art=off`/missing texture falls back to readable body+shield+weak-point shapes; boss never hidden. Covered by `bossSpriteForKind`, `bossVisualPlan`, art manifest/licence tests.
- **AC-3 / AC-5 (client half of FR-5 / FR-7)** — `bossAttack` dispatched through `connection.ts`/`main.ts`; at impact the local player takes only positive `damage` when inside the event shape, with 80 px Bash knockback, once per `attackId`, via the shared `applyContact`/bleedout/HUD path; no fire damage, server still owns fire and weak-point damage. Covered by geometry, knockback and Wall/Summon/zero-damage tests.
- Feedback: shield true→false shatter burst, boss-disappearance death burst at last position, boss hit sparks before the enemy lookup; all reuse existing VFX kinds.

## Art tile sources (CC0)

- Body `actor.warden` → `client/public/art/actors/warden.png` ← pinned `tiny-dungeon` `Tiles/tile_0097.png` (cold full-plate knight).
- Shield `actor.warden-shield` → `client/public/art/actors/warden_shield.png` ← pinned `tiny-dungeon` `Tiles/tile_0092.png` (red shield).
- Both 16×16, `kind: "actor"`, pack hash unchanged; credited in `client/public/art/LICENSES.md`.

## Deviations

- `scripts/fetch-assets.ts`: `run()` copied `existing?.assets` on `--write`, so newly declared Warden entries were never copied before manifest regeneration (`ENOENT ... actors/warden.png`). Changed the `--write` copy source to pinned `SELECTION`; required to generate the two PNGs and their checksums.
- The primary's `bun fmt` formatting-only changes to the five previously flagged files were uncommitted and are folded into the follow-up fix commit.
- No `shared/**`, codec or server-simulation changes; no new runtime dependency; no E2E run.
