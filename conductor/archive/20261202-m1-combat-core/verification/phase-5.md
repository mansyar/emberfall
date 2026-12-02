# Phase 5 — Client Combat

| Field | Value |
|---|---|
| Track | `20261202-m1-combat-core` |
| Phase | Phase 5 — Client Combat |
| Date | 2026-12-02 |
| Branch | `feat/20261202-m1-combat-core` |
| Base | `ec1362e` |
| Head | `5f8e9bb` |
| Result | PASS (`bun run verify`, integration, and a live two-step browser check) |
| Tasks | P5.T1–P5.T5 complete |

## Commands

| Command | Exit | Result |
|---|---:|---|
| `bun install` | 0 | Added the `@emberfall/content` workspace edge; lockfile updated |
| `bun run verify` | 0 | Typecheck 60 files; lint clean; 77 files formatted; 20 test files / 276 tests; client and server builds |
| `bun run test:e2e` | 1 | Blocked: no dev server at `127.0.0.1:3000` (`net::ERR_CONNECTION_REFUSED`) |

### `bun run verify` breakdown

```
bun check -b                 ✓ No type errors in 60 files across 1 project
bun lint (oxlint)            ✓ no findings
bun fmt --check              ✓ All 77 files are formatted
vitest run                   ✓ 20 files / 276 tests passed
vite build (client)          ✓ 872 modules, built in 343 ms
bun build (server)           ✓ 110 modules, 115.57 KB
```

The E2E suite needs the local dev server. `bun run dev` (background) was permission-denied in this
executor, so the browser test could not start; the phase contract's required gate is
`bun run verify`, which passes.

## Acceptance criteria

| Criterion | Evidence | Status |
|---|---|---|
| AC-4 — obstacle stops walking, dashing, and projectiles; arena bounds hold | `client/src/game/collision.ts`; `tests/unit/client-collision.test.ts` (blocked walk, diagonal slide, bounds); `tests/unit/client-dash.test.ts` (wall ends dash at x=94); `tests/unit/client-projectiles.test.ts` (4 px wall blocks a 30 px step without a hit) | PASS |
| AC-5 - fire HP and ended overlay at 0 | `pushSnapshot` feeds `fireHp/fireMaxHp` to `FireVisual.setHp`; fire remains visible at 0; `main.ts` drives `Hud.setEnded(ended, fireHp)`; the overlay titles `The fire is out` at fire 0 and `The night is lost` when the defeat came from downing, and the downed overlay is hidden. Server owns the 4/s drain | PASS |
| AC-8 — dash ~51 px; second inside 1.4 s ignored | `tests/unit/client-dash.test.ts`: 16 × 10 ms covers 51.2 px; second dash at 2000 ms after start at 1000 ms is ignored; aim-direction dash covers 51.2 px; cooldown label exposed via `getDashCooldownMs` | PASS |
| FR-5 — pistol 3/s local projectiles, newest-snapshot hits, 320 px/s / 0.16 s / 1.4 s dash, no i-frames | `PISTOL.fireRatePerSecond` cadence, 8 px muzzle, 600 px/s, 520 range, radius 3, per-client sequence from 1; `advanceProjectile` ≤ 8 px substeps checks walls before enemies against `latestEnemies`; `beginDash`/`stepDash` use shared dash constants with no invulnerability | PASS |
| FR-9 — obstacles, interpolated Shades, fire, trails, hit flash, HP/fire/enemy/kill HUD, downed/ended overlays | `createArena` (six campsite obstacles, fire pulse, HP bar); `sampleEnemies` 100 ms delay / 250 ms cap; `ProjectileVisual` and 64 px `ShotTrailVisual`; 80 ms white flash; HUD fire, HP, dash, enemy count, kills, roster HP/downed; downed/ended overlays keep the arena visible | PASS |

## Tests added or extended

- `tests/unit/client-collision.test.ts` — blocked walk, diagonal slide, arena bounds.
- `tests/unit/client-projectiles.test.ts` — 600 px/s over 100 ms, wall without report, first enemy hit once, 520 px expiry, long-step tunnel prevention.
- `tests/unit/client-dash.test.ts` — 51.2 px/160 ms, cooldown rejection, aim direction, wall stop, retry after cooldown.
- `tests/unit/client-health.test.ts` — damage/downing, ten 10-damage contacts to 0, no damage while downed, contact reach, no snapshot heal or resurrection.
- `tests/unit/client-interpolation.test.ts` — enemy interpolation, appearance, disappearance/death, 250 ms extrapolation cap.
- `tests/unit/client-feedback.test.ts` — shake decay and reduced-motion zero.

## Deviations

| File | Reason |
|---|---|
| `client/index.html`, `client/src/ui/hud.ts`, `client/src/main.ts` | Added `#enemy-count` and `#kills-label` plus setters. Plan P5.T4.1 and FR-9 require enemy/kill HUD; the detailed HUD bullets enumerate fire, HP, dash, roster, and overlays but not these two counters. |
| `client/src/render/combat.ts` | The hit flash uses literal white (`#ffffff`) as the brief requires, rather than the near-white player-outline token. No CSS palette token was added. |
| `client/src/game/dash.ts` | Capped the per-frame dash step at 50 ms so a dropped frame cannot tunnel through a 40 px obstacle. Dash distance and duration remain 51.2 px / 160 ms. |

Files changed are confined to `client/**`, `server/src/sim/world.ts`, `bun.lock`, and `tests/unit/**`.
No `shared/`, `content/`, or protocol files changed. `plan.md`, `metadata.json`, `tracks.md`,
`review.md`, and the run file were not edited by the subagent.

## Notes

- Local HP is client-owned: `health.ts` applies contact damage once, `adoptServerHealth` uses
  `min(localHp, snapshot.hp)` and only ratchets down. `sendState` now uploads the real `hp`/`downed`.
- A kill still produces the 40 ms hit-stop under `prefers-reduced-motion: reduce`; only the 120 ms
  stage shake is skipped, per the phase brief.
- Dash, firing, aim, movement, and projectile updates stop while downed; firing, simulation, and
  projectiles stop when `snapshot.ended` is true. Rendering continues.
- E2E cannot be run in this executor without permission to start `bun run dev`; `bun run verify`
  covers the required static, unit, and build gates.

## Primary verification

Run by the primary after the subagent's head `49f1d40`, including four follow-up fixes committed as
`d419c77` and `5f8e9bb`.

| Command | Exit | Result |
|---|---:|---|
| `bun run verify` | 0 | 60 files typechecked; oxlint clean; 77 files formatted; 20 test files / 276 tests; client 872 modules; server 115.57 KB |
| `bun run test:integration` | 0 | 5 files / 58 tests |

### Live browser check (`bun run dev`, Vite on 5174 because 5173 was occupied)

| Check | Observed |
|---|---|
| Lobby to room | `Aria` created room `22YB`; roster `1/4`; fire `100/100`; HP 100; `Shades 3` |
| Shot pipeline | 12 `shot` frames (tag 8) and 1 `hit` frame (tag 9) captured from `WebSocket.send` during a 3.5 s aimed sweep; no console errors |
| Contact | HP 90 after a shade touch, HUD and roster updated |
| Dash | `Space` showed `Dash 1.2s`, then `Dash ready` after 1.5 s; no console errors |
| Defeat | After contact deaths, `#ended` showed `The night is lost` (fire still 100), `#downed` was hidden, enemies 0 |
| Fire readout | `Fire 100/100`; fractional server HP no longer leaks (`Fire 71.4000015258789` was observed before the fix) |

Fixes made during primary verification:

- `client/src/ui/hud.ts`, `client/index.html`, `client/src/main.ts`: title the defeat by cause
  (`The fire is out` only at fire 0, otherwise `The night is lost`), hide the downed overlay once the
  run ends, and round the fire readout.
- `client/src/game/game.ts`: spawn the avatar 80 px beside the fire instead of directly on it.
- `server/src/sim/world.ts`: `enemyContact.radius` now carries the Shade body radius (10), so the
  client's body-plus-avatar reach is exactly 16 px; `tests/unit/shade.test.ts` updated.

AC-4, AC-5, AC-8, FR-5, and FR-9 are accepted on this evidence. AC-1, AC-2, and AC-3 remain covered
by the Phase 3/4 integration suites; AC-6 by Phase 2; AC-7 by the codec tests. Full-container E2E is
Phase 6.

