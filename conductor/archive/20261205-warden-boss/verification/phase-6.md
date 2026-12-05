# Phase 6 verification — Dev tools, container E2E, and docs

Branch: `feat/20261205-warden-boss`  
Phase base: `f5197b6e713c9240b1c464ac53828a870691dc37`  
Status: **VERIFIED** — dev verbs and integration coverage ship; the rebuilt container
suite passes 12/12 tests including the two-client Warden fight; README and GDD match the
shipped behavior.

## Commits and primary follow-ups

| Task | Commit | Summary |
|---|---|---|
| P6.T1 | `c5c1d5b` | `feat(dev): add night-five Warden boss verbs and completion` |
| P6.T2 | `f479852` | `test(e2e): cover night-five Warden fight across two clients` |
| P6.T3 | `3dd924e` | `docs: record shipped night-five Warden scope and as-built deltas` |
| Primary | squash | `feat(dev): add Warden dev tools, container E2E, and docs` (includes the
  primary fixes below and this evidence) |

The phase agent completed P6.T1–P6.T3 but was blocked by tool permissions on `docker`
and the smoke runner and by a formatting-only `bun fmt --check` failure. The primary
resolved both: formatted the spec, ran the full gate, rebuilt the image, and ran the
container suite. The primary also fixed a gameplay defect found while reviewing the
E2E: ordinary player projectiles could not target the Warden.

## Commands and exit codes (primary)

| Command | Exit | Result |
|---|---:|---|
| `bun run fmt` | 0 | Formatted `tests/e2e/boss.spec.ts` (1 file; 184 unchanged) |
| `bun run verify` | 0 | 163 files typechecked; lint clean; 185 files formatted; **72 test files / 1,105 tests passed**; client and server builds green |
| `docker build -t emberfall:test .` | 0 | Rebuilt after the Phase 5 client and the projectile-target fix; image `sha256:8633683756268cbf3866f00732b0d373ca0ebb2e60bd69ea25031d76e66df09f` |
| `bun run test:e2e:smoke` | 0 | **12 tests passed in 7 spec files**, including `tests/e2e/boss.spec.ts` (1.2 m) |

Container suite detail:

| Spec | Tests | Result |
|---|---:|---|
| `art.spec.ts` | 2 | passed (14.2 s) |
| `boss.spec.ts` | 1 | passed (1.2 m) |
| `dev-console.spec.ts` | 1 | passed (29.9 s) |
| `restart.spec.ts` | 3 | passed (47.0 s) |
| `revive.spec.ts` | 2 | passed (35.4 s) |
| `smoke.spec.ts` | 1 | passed (28.4 s) |
| `stoke.spec.ts` | 2 | passed (40.3 s) |

## Two-client Warden E2E

`tests/e2e/boss.spec.ts` runs two real 1280×720 browser contexts against the rebuilt
container (`DEV_TOOLS=1`, `/ws`, real HUD). It proves:

1. `boss warden` enters night 5 with the 1 s warning; both clients show `#boss-hud`,
   `The Warden`, `Entering`, and hide `#night-timer` while `Night 5` remains.
2. `boss attack wall` starts Shield Wall; a client shot into the front arc is rejected
   (`accepted === false`) and boss HP is unchanged on both the wire and the HUD.
3. `boss phase 2` exposes phase-2 HUD, `Shield down`, and a 4 s weak point.
4. With the weak point off, a client shot deals its normal damage; with it on, the same
   shot deals exactly 2×, and the `Weak point` marker tracks the state on both clients.
5. `boss hp 1` plus a killing shot sets `killed === true`; the boss disappears from both
   dev states and HUDs and `#dawn` is visible on both. The night still had > 300,000 ms
   remaining, so the 70 s timer was not what ended it.
6. No page or console errors.

The spec fires through the client's `attackEnemy` debug path, which sends the same
validated `shot`/`hit` frames as ordinary fire; server truth is read from the extended
dev `state`, presentation from the HUD DOM. The primary additionally fixed
`client/src/game/game.ts` so ordinary projectiles include the active/staggered Warden
(`WARDEN.radius`, warning pose excluded) and `debugAttackEnemy` can target it. The earlier
raw-socket injection workaround is gone.

## AC mapping

- **FR-17 / AC-15 — verified.** `c5c1d5b` implements `boss warden`,
  `boss hp <n>` (1..`MAX_BOSS_HP`, clamped), `boss phase <1|2>`, `boss attack
  <bash|wall|slam|summon>` with phase/cooldown gating, and `boss weakpoint <on|off>`
  under `DEV_TOOLS=1`. `boss gaunt` returns `The Gaunt arrives in RM-5.`. Help,
  autocomplete, and integration tests are updated; a production-gate rejection with
  `DEV_TOOLS` unset is covered. All 1,105 unit/integration tests pass.
- **AC-17 — verified.** The rebuilt container suite passes 12/12, including the
  two-client boss spec above. The v7 boss wire, HUD, telegraphs, shield rejection,
  weak point, death, and dawn are proven through the real overlay and `/ws`.

## Documentation

- `README.md`: night 5 is the Warden (1,600 HP solo, +50% per extra player, knight +
  separate shield, 1 s warning, boss HUD/telegraphs, 60% phase 2 with a 4 s weak point,
  120 s enrage); its death banks one extra dawn pick per connected player and ends the
  night; the 70 s timer is clamped while it lives; `?art=off` shape fallback; night 7
  remains trash; Gaunt and audio absent; no four-player clear claimed.
- `docs/GDD.md`: as-built notes for the 40 px standoff and soft push, the boss-night
  clock, the flare withdrawal (boss death precedes dawn), deferred attack audio, the
  banked-pick death reward, and the fact that the M2 four-player night-5 clear is a
  future RM-7 criterion.

## Deviations

- `tests/unit/dev-edits.test.ts` (outside Phase 6 `Touches`) was updated because its old
  stub asserted every boss verb was unsupported; it now covers the gaunt rejection and
  the night-5 spawn.
- `client/src/game/game.ts` (outside Phase 6 `Touches`) now includes the Warden in the
  player projectile target list and in `debugAttackEnemy`. This is a gameplay fix found
  during E2E review: without it normal player fire could not damage the boss. No server
  authority or protocol change.
- `tests/e2e/boss.spec.ts` uses the client debug attack path (not raw frames), sets HP to
  1,400 (the solo max is 1,600), and derives normal/weak-point damage from the first
  shot instead of hard-coding 5/10. It re-freezes the pause after `boss warden` because
  `jumpToNight` may reset it.
- The dev `state` payload gained boss fields (id, HP, phase, state, shield, facing,
  weak-point and attack timers, `simTimeMs`) for deterministic E2E assertions; this is
  text-frame dev data only, not the binary protocol.

## Blockers

None. The phase agent's denied `docker`/smoke commands and format failure were resolved
by the primary; the container suite is green on the rebuilt image.
