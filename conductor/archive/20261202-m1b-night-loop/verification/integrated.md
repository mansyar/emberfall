# Integrated Verification — M1b: Night Loop

| Field | Value |
|---|---|
| Track | `20261202-m1b-night-loop` — M1b: Night Loop |
| Branch | `feat/20261202-m1b-night-loop` |
| Base | `1f3be70` (`main`) |
| Head | `e8d3931` (plan state; code checkpoint `7cb34c1`) |
| Date | 2026-12-03 |
| Result | PASS for the automated layers at `e8d3931`; manual playtest **PARTIAL** for balance/feel (see below) |

## How to read this

Each phase has its own `phase-<n>.md` with command output and acceptance detail. This file records the
combined gate run on the finished branch, the requirement trace, the manual playtest, and the known
limits.

## Integrated run at `e8d3931`

Working tree clean apart from untracked `.conductor/`. This snapshot predates Phase R1; the current
gate run, counts, and review fixes are recorded in `phase-R1.md`.

| Layer | Command | Result |
|---|---|---|
| Static + unit + build | `bun run verify` | exit 0, **19.1 s**. 99 files typechecked, oxlint clean, 117 files formatted, 40 test files / **481 tests**, client 887 modules (436.56 kB entry), server 139.0 kB |
| Coverage | `bun run test:coverage` | exit 0. **95.71%** statements / **89.88%** branches / **98.43%** functions / **95.61%** lines (gate 80%) |
| Integration | `bun run test:integration` | exit 0. 9 files / **65 tests** in 9.06 s |
| Container image | `docker build -t emberfall:test .` | exit 0 — `sha256:95f6e5d68b41eeb187aca5e37c9209dd3312a48b83d125da13eae3a89a5d066f`, multi-stage `oven/bun:1.4.5`, non-root `bun` runtime |
| Container smoke | `bun run smoke:container` | `container-smoke: ok — /health 200 and the client served on host port 32817` |
| Two-client E2E | `bun run test:e2e:smoke` | exit 0. `1 passed (25.1 s)`; test body 23.1 s — night HUD, ammo, light, movement parity, validated kill with target-id absence on both tabs, downed teammate |
| CI | GitHub Actions on the PR | pending at this gate; the workflow already runs `static`, `unit`, and the container `docker` job on PRs, with `deploy` gated to `main` |

Coverage detail: `server/src/sim` **92.89%** lines (`embers.ts` 100%, `flow-field.ts` 98.26%,
`loadout.ts` 95.89%, `world.ts` 91.03%), `server/src/rooms.ts` 95.23%, `shared/src` 98.41%.
`client/` remains excluded by design.

## Manual two-player playtest (progression/UI proof; PARTIAL for balance/feel)

A two-player browser session ran against the real dev server and client at
`http://localhost:5173/?debug=1`:

- Room `HW7Q`: Aria created, Bram joined. Both HUDs showed `Players 2/4`, the same room code, night,
  fire HP, and enemy count.
- Night 1 ran to dawn with the fire at 100/100; the private dawn overlay showed three cards, stack
  counts, tag labels, and the countdown. Aria's first dawn auto-picked on timeout (`fire` tag); Bram
  took `greed`.
- Night 2 ran to dawn. Aria manually picked **Sharpened Embers** and pressed Ready; the dawn skipped
  when the team was ready and `Night 3` started.
- Night 3 ran to `0:10` with the fire at 100/100, then reached dawn. The next offer showed
  **Sharpened Embers Stack 2/3**, proving the server-owned stack. The dawn timed out into Night 4
  (`0:51`, fire 100/100), which was the end of the session.

Debug invulnerability and debug auto-targeting were used to keep the two avatars alive and to clear
waves without a human aiming, because this operator drives the browser, not a mouse. The session
therefore proves the night clock, dawn overlay, private offers, picks/stacks, Ready skip, HUD, and
night progression end to end; it is **not** a balance/feel assessment. **Status: PARTIAL** — this
playtest proves progression, HUD, offers, picks/stacks, and the Ready skip only; it says nothing
about balance or feel. The sibling Blaze playtest remains the human exit check.

## Requirement trace

### Functional

| ID | Requirement | Evidence | Status |
|---|---|---|---|
| FR-1 | Ten-night state machine with `night`/`dawn`/`victory`/`defeat`, `{night, phase, remainingMs}` in every snapshot, state shared by all clients | `server/src/sim/world.ts`; `tests/unit/night.test.ts`; `tests/integration/night-loop.test.ts` (same night/phase, timer within 1000 ms) | PASS |
| FR-2 | 5 s pulse spends threat points, carries leftovers, 40 cap with queue, night/player scaling | `server/src/sim/world.ts` `spendPulse`; `tests/unit/pressure.test.ts`; content costs in `content/src/enemies.ts` | PASS |
| FR-3 | Five trash kinds with per-kind stats, `firstNight` unlocks, server simulation | `content/src/enemies.ts`; `server/src/sim/world.ts`; `tests/unit/behaviors.test.ts`; `tests/unit/pressure.test.ts` | PASS |
| FR-4 | Only Shade/Cinder/Brute damage the fire; Swarmling/Spitter target players | `server/src/sim/world.ts` fire gnaw / charger fuse; `tests/unit/behaviors.test.ts`; `tests/unit/night.test.ts` | PASS |
| FR-5 | Ember pity (5, or 3 below 50%), Swarmling half weight, 24 px pickup, cap 3, 40 px deposit for +5, drop on down, HUD carried | `server/src/sim/embers.ts`; `server/src/sim/world.ts`; `tests/unit/embers.test.ts`; `tests/integration/combat-state.test.ts`; HUD `#embers-label` in the E2E | PASS |
| FR-6 | Dawn clears trash, heals +15, revives at 50%, shrinks light 5 px, 20 s max, all-ready skip, victory after night 10 | `server/src/sim/world.ts` `endNight`/`startNextNight`; `tests/unit/night.test.ts`; `tests/integration/night-loop.test.ts`; manual playtest Ready skip | PASS |
| FR-7 | Eight cards with caps, private 1-of-3 valid offers, tag guarantee, server-validated picks, stacking, timeout auto-pick, only tag visible | `content/src/cards.ts`; `server/src/sim/loadout.ts`; `tests/unit/loadout-offers.test.ts`; `tests/integration/dawn-cards.test.ts`; manual playtest `Stack 2/3` | PASS |
| FR-8 | 12-round magazine, 1.2 s auto-reload when empty, fire blocked, movement/dash continue, in-light reload 20% faster, HUD progress | `client/src/game/ammo.ts`; `client/src/game/game.ts`; `tests/unit/client-ammo.test.ts`; HUD `Ammo 12/12` in the E2E | PASS |
| FR-9 | 160 px light, 5 px shrink per night, inside-light regen after 3 s, +10% fire rate, card conditions, client render | `shared/src/light.ts`; `client/src/game/conditions.ts`; `tests/unit/light.test.ts`; `tests/unit/client-conditions.test.ts`; E2E `lightRadiusPx > 0` / `insideLight` | PASS |
| FR-10 | Immediate defeat at fire 0 or team wipe; night-10 victory with nights/kills/seed copy/Restart; no endless | `server/src/sim/world.ts`; `tests/integration/full-run.test.ts` drives ten nights to `phase === victory`; `client/src/ui/victory.ts`; `tests/e2e/smoke.spec.ts` downed proof | PASS |
| FR-11 | Late join at night N banks `min(3, floor(N/2))`; joining during dawn joins that dawn | `server/src/sim/loadout.ts`; `server/src/sim/world.ts` `grantCatchUp`/`beginDawnOffer`; `tests/unit/night.test.ts:290,310`; `tests/integration/dawn-cards.test.ts:138` (night 2) | PASS (unit); PARTIAL (integration) |
| FR-12 | Night/fire/timer HUD, own HP/ammo/dash/embers, teammate pips, private dawn overlay with countdown and Ready | `client/index.html`; `client/src/ui/hud.ts`; `client/src/ui/dawn.ts`; `tests/e2e/smoke.spec.ts`; manual playtest night 1→4 | PASS |
| FR-13 | Spawns and offers derive from the room-code seed; same code reproduces offers and spawns; seed on victory | `shared/src/seeding.ts`; `server/src/sim/world.ts`; `tests/unit/determinism.test.ts`; victory overlay seed copy | PASS |
| FR-14 | Protocol v3 adds night/embers/projectiles/loadouts/offers; v2 rejected while v3 serves | `shared/src/protocol.ts`; `shared/src/codec.ts`; `tests/unit/protocol.test.ts`; `tests/integration/rooms.test.ts` v2 rejection | PASS |

### Non-functional

| ID | Requirement | Evidence | Status |
|---|---|---|---|
| NFR-1 | 20 Hz snapshots, 40 enemies/4 players under 8192 bytes, 60 fps | 50 ms server tick; `tests/unit/snapshot-budget.test.ts` measures exactly **1004/8192 bytes**; 60 fps is not instrumented | PARTIAL — budget PASS, frame rate unmeasured |
| NFR-2 | Malformed/oversized frames never stop the tick or crash a room | Codec range checks; `maxPayloadLength`; `tests/unit/protocol.test.ts`; `tests/integration/rooms.test.ts` protocol-error then continued snapshots | PASS |
| NFR-3 | 80% coverage on new `shared/`/`server/`, `client/` excluded | 95.71/89.88/98.43/95.61; `server/src/sim/**` in `vitest.config.ts` | PASS |
| NFR-4 | `verify` < 60 s, PR CI < 5 min, no PR deploy | Local verify **19.1 s**; PR CI shape unchanged, deploy gated to `main`; CI result recorded on the PR | PASS locally, CI pending at this gate |
| NFR-5 | 1280×720, keyboard + mouse, readable with 4 players/40 enemies | Fixed 1280×720 playfield, WASD/arrows + mouse aim, HUD counters; E2E and manual playtest | PASS |
| NFR-6 | M0/M1a behavior intact | 481 unit tests include the M0 room and M1a combat suites; integration 65; E2E still joins/moves/kills/downs | PASS |
| NFR-7 | Night table, enemy stats, card values, and sim tuning are data-only | `content/src/nights.ts`, `content/src/enemies.ts`, `content/src/cards.ts`, `content/src/tuning.ts` (`SIM`); the sim imports the block and keeps no literal tuning values | PASS |
| NFR-8 | Server authoritative for phase, embers, upgrades | `server/src/sim/world.ts` owns night, embers, loadouts; invalid picks refused in `tests/unit/loadout-offers.test.ts` and `tests/integration/dawn-cards.test.ts` | PASS |

### Acceptance criteria

| ID | Evidence | Status |
|---|---|---|
| AC-1 | `tests/integration/night-loop.test.ts`: both clients report the same night/phase and `remainingMs` within 1000 ms across a transition | PASS |
| AC-2 | `tests/unit/night.test.ts` and `night-loop.test.ts`: trash cleared, fire +15 clamped, downed revived at 50%, light shrinks 5 px, next night follows dawn | PASS |
| AC-3 | `tests/unit/pressure.test.ts`: spent points match the pulse budget, carry cap, 40 alive cap with queue, player scaling | PASS |
| AC-4 | `tests/unit/pressure.test.ts` unlock nights; `tests/unit/behaviors.test.ts` Cinder/Brute fire damage vs Swarmling/Spitter targeting | PASS |
| AC-5 | `tests/unit/embers.test.ts` pity/weight/cap/deposit; `tests/integration/combat-state.test.ts` drop on down; HUD carried count | PASS |
| AC-6 | `tests/unit/loadout-offers.test.ts` valid/excluded/maxed/tag guarantee/refusal; `tests/integration/dawn-cards.test.ts`; manual playtest stacks | PASS |
| AC-7 | `tests/unit/client-ammo.test.ts` 12 rounds, 1.2 s reload, fire block, 960 ms in light; E2E `Ammo 12/12` | PASS |
| AC-8 | `tests/unit/client-conditions.test.ts` no outside regen, 3 s delay inside, +10% fire rate; `light.test.ts` | PASS |
| AC-9 | `tests/integration/full-run.test.ts` ten nights to victory; E2E defeat overlay; victory overlay seed/Restart | PASS |
| AC-10 | Night-4 catch-up bank and dawn-join are unit tests: `tests/unit/night.test.ts:290` (bank) and `:310` (dawn join). `tests/integration/dawn-cards.test.ts:138` covers the night-2 integration case only (catch-up pick, not night 4). | PASS (unit); PARTIAL (integration — night 2, not night 4) |
| AC-11 | `tests/integration/rooms.test.ts:430-455` real v2 frame → `version_mismatch`, then a v3 join/sync; `tests/unit/protocol.test.ts` v2 → `version_mismatch`; `tests/integration/rooms.test.ts` v3 keeps serving | PASS |
| AC-12 | This integrated run: verify, integration, coverage, container smoke, two-client E2E all exit 0; PR CI result recorded on the PR | PASS locally; CI pending |
| AC-13 | `tests/unit/determinism.test.ts`: same seed → same offers, picks, queue, spawn ids/kinds/coordinates, stepped movement | PASS |

## Known limits (carried to later milestones)

- No bosses, no stoke/flare, no revive action, no presets, no endless, no meta-progression, no audio,
  no PWA. Boss nights 5 and 7 are trash-only pressure nights.
- 60 fps (NFR-1) is not measured; the snapshot budget (1004/8192 bytes at this snapshot; R1 adds
  `maxHp`, making it 1164/8192) and the 20 Hz cadence are.
- The manual playtest used debug invulnerability/auto-targeting for progression and UI; sibling
  balance/feel remains a human exercise.
- Hit reports stay client-computed and server-validated; a client can still lie about its own position,
  which controls range. Anti-cheat is out of scope for private sibling rooms.
- `welcome` is sent only to the joining socket (unchanged since M0); rosters converge on the next
  snapshot.
- `bun run test:e2e:smoke` runs a prebuilt `emberfall:test` image; rebuild it before a local run.

## Deviations carried by the track

- Phase 1 added `MAX_HP = 200`/`BASE_MAX_HP = 100` so Thicker Cloak can exceed the old 100-point wire
  ceiling; Phase 3 moved client HUD/baseline HP to `BASE_MAX_HP`.
- Phase 3 added `server/src/sim/{embers,loadout}.ts`; Phase 4 added the client ammo/conditions modules
  and dawn/victory overlays; Phase 5 added the read-only `getDebugState()` telemetry used by the E2E.
- The E2E raises its timeout to 45 s because the M1b two-client proof runs ~23 s.
- `README.md` documents the night loop and the M1b limits.
