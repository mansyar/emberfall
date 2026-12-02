# Code Review — M1b: Night Loop

| Field | Value |
|---|---|
| Track | `20261202-m1b-night-loop` — M1b: Night Loop |
| Type | mvp |
| Branch | `feat/20261202-m1b-night-loop` |
| Range | `1f3be70..fe59856` |
| Date | 2026-12-03 |
| Verdict | **PASS WITH FINDINGS** - round 2; 0 High, 0 Medium, 2 Low |

## Summary

The ten-night loop is broadly implemented and the local gates pass: `bun run verify` (99 files,
117 formatted, 40 files / 481 tests), integration (9 files / 65 tests), and coverage
(95.71 / 89.88 / 98.43 / 95.61). The night state machine, five trash behaviours, embers, dawn,
private loadouts, ammo/reload, light, end states, determinism, and protocol v3 are present.

One High finding blocks: a piercing shot reports one hit per body, but the inherited server bucket
accepts only five hits per rolling second, so **Through and Through silently loses most of its
damage**. Two Medium correctness/evidence findings (v2 rejection code, scaled enemy HP bars) and one
Medium exit-proof honesty finding must also be resolved. The reviewer accepted the recorded Docker
and Playwright results without re-running them.

Round 2 re-reviewed the R1 delta `a80546b..fe59856`: all eight findings are fixed, with no new
Critical, High, or Medium issue. Two Low residuals remain (socket-layer three-body test depth and a
summary-row evidence citation that has since been corrected). Docker and Playwright were accepted as
recorded; the final primary run is in `verification/phase-R1.md`.

## Verification

| Check | Result |
|---|---|
| `bun run verify` | pass — 101 files, 119 formatted, 42 files / 492 tests, 22.76 s |
| `bun run test:integration` | pass — 9 files / 67 tests, 28.69 s |
| `bun run test:coverage` | pass — 95.46% statements / 90.02% branches / 98.46% functions / 95.34% lines |
| `docker build -t emberfall:test .` | pass — built by the two-client E2E on the final tree |
| `bun run smoke:container` | pass — `/health` 200 on port 32819 |
| `bun run test:e2e:smoke` | pass — `1 passed (16.4 s)` |

## Requirements

| ID | Status | Notes |
|---|---|---|
| FR-1 | covered | unit night + integration night-loop + full-run |
| FR-2 | covered | pressure budget/cap/scaling tests |
| FR-3 | covered | five kinds and firstNight |
| FR-4 | covered | fire damage sources |
| FR-5 | covered | embers threshold/cap/deposit/drop |
| FR-6 | covered | dawn effects and next night |
| FR-7 | covered | R1 F1: pierce bodies deduped/capped per sequence |
| FR-8 | covered | ammo/reload |
| FR-9 | covered | light regen and fire rate |
| FR-10 | covered | full-run victory, defeat overlay |
| FR-11 | covered | catch-up picks |
| FR-12 | covered | R1 F5: teammate roster moved bottom-centre |
| FR-13 | covered | determinism |
| FR-14 | covered | R1 F2: real codec code forwarded; v2 → `version_mismatch` |
| NFR-1 | partial | snapshot 1004/8192; 60 fps unmeasured |
| NFR-2 | covered | malformed frames |
| NFR-3 | covered | coverage gate |
| NFR-4 | partial | local verify 19.1 s; PR CI pending at review |
| NFR-5 | covered | R1 F5/F7 layout and focus browser probes |
| NFR-6 | covered | M0/M1a suites |
| NFR-7 | covered | R1 F6: `SIM` tuning lives in `content/src/tuning.ts` |
| NFR-8 | covered | server-owned loadouts |
| AC-1 | covered | same night/phase/timer |
| AC-2 | covered | dawn effects |
| AC-3 | covered | pressure |
| AC-4 | covered | unlocks and fire damage |
| AC-5 | covered | embers |
| AC-6 | covered | R1 F1 |

| AC-7 | covered | ammo |
| AC-8 | covered | light |
| AC-9 | covered | victory/defeat |
| AC-10 | covered | unit night-4/dawn; integration night 2 documented PARTIAL |
| AC-11 | covered | R1 F2 |
| AC-12 | covered | integrated run |
| AC-13 | covered | determinism |

## Findings

### F1 — High — Piercing hits are discarded by the 5-hits/s bucket

**File:** `server/src/sim/world.ts:108,629-635`; `client/src/game/game.ts:670-675`

A shot with Through and Through hits up to three bodies and sends one `hit` per body. The server
keeps a global five-hits-per-rolling-second bucket, so at the pistol's 3–4.79 shots/s a three-body
shot produces 9–14.4 legitimate hits/s and 4–9 are refused as `rate`. The upgrade silently loses
damage. **Fix:** rate-limit per shot sequence (allow `pierce + 1` distinct bodies for a sequence,
dedupe `(seq, enemyId)`) or raise the bucket to cover max cadence × max pierce, and add a
three-body regression. **Requirement:** FR-7, AC-6.

### F2 — Medium — `version_mismatch` is never sent

**File:** `server/src/server.ts:630-633`

Every decode error is answered as `protocol_error`, including the codec's `version_mismatch`.
FR-14/AC-11 name that code, and the integration test cited for v2 rejection only sends an
undecodable frame. **Fix:** send `decoded.error.code` and add a server-level v2-frame test.
**Requirement:** FR-14, AC-11.

### F3 — Medium — Exit-proof playtest is debug-assisted

**File:** `conductor/tracks/20261202-m1b-night-loop/verification/integrated.md:36-56`

The recorded two-player session used `?debug=1`, invulnerability, and auto-targeting; the document
says it is not a feel assessment. The automated ten-night proof is satisfied; the "2-player manual
Blaze playtest through night 3" is partial. **Fix:** record it as PARTIAL and keep the sibling
playtest as the human exit check, or run an unassisted session. **Requirement:** Goals & Success
Metrics exit proof.

### F4 — Medium — Scaled enemies render a wrong HP bar

**File:** `client/src/render/combat.ts:161-171`; `client/src/game/game.ts:704`

`EnemyVisual` uses the content base HP as `maxHp`, but the server spawns night/player-scaled HP. The
bar stays hidden until HP drops below base, then shows a wrong ratio. **Fix:** carry `maxHp` in
`SnapshotEnemy` (protocol v3) or compute the scaled max from night/roster and pass it to the visual.
**Requirement:** FR-3, NFR-5.

### F5 — Low — Teammate roster is not bottom-center pips

**File:** `client/src/styles/hud.css:39-43`

FR-12 asks for bottom-center teammate pips with HP/downed; the roster sits top-left. **Fix:** add a
bottom-center pip row (or move the roster) with HP and downed state.

### F6 — Low — Sim tuning constants are not in content

**File:** `server/src/sim/world.ts:78-112`

Pulse interval, Cinder fuse, projectile lifetime, spawn distance, carry cap, and scaling
coefficients are sim literals. **Fix:** move them to `content/src/tuning.ts` and import them, keeping
the formulas in `shared/`. **Requirement:** NFR-7.

### F7 — Low — Dawn modal does not trap or restore focus

**File:** `client/src/ui/dawn.ts:72-84,156-166`

The overlay blurs its active element but does not restore the previous focus or trap Tab. **Fix:**
remember the previously focused element, trap Tab inside the panel, restore on hide.

### F8 — Low — Catch-up evidence cites the wrong test

**File:** `conductor/tracks/20261202-m1b-night-loop/verification/integrated.md:74,105`

AC-10 is attributed to `dawn-cards.test.ts`, which only joins at night 2; the night-4/dawn cases are
unit tests in `night.test.ts:290,310`. **Fix:** cite both correctly and mark integration coverage
partial.

## Round 2 delta

Delta `a80546b..fe59856`, verdict **PASS WITH FINDINGS**.

| ID | Status | Evidence |
|---|---|---|
| F1 | fixed | `server/src/sim/world.ts:92,660-673`; three bodies, fourth and repeat rejected, 9 hits across three 250 ms shots (`tests/unit/damage.test.ts:258-337`) |
| F2 | fixed | `server/src/server.ts:630-633`; real v2 frame → `version_mismatch`, then v3 join (`tests/integration/rooms.test.ts:430-455`) |
| F3 | fixed | `verification/integrated.md:10,36-56` records the browser session as PARTIAL |
| F4 | fixed | `SnapshotEnemy.maxHp` end to end; 60/120 → 50% (`tests/unit/client-enemy-bar.test.ts`); budget 1164/8192 |
| F5 | fixed | roster bottom-centre; recorded probe 48 px above the playfield bottom |
| F6 | fixed | `content/src/tuning.ts:20-66`; `world.ts` aliases only; `tests/unit/tuning.test.ts` |
| F7 | fixed | `client/src/ui/dawn.ts:31-40,74-80,174-225`; browser probe focus/trap/restore |
| F8 | fixed | AC-10 cites `tests/unit/night.test.ts:290,310` and the night-2 integration case |

New residual findings (Low, non-blocking):

- **L1** — `tests/integration/damage.test.ts:414-455` proves duplicate rejection but not a three-body single shot at the socket layer; that proof lives in `tests/unit/damage.test.ts:258-337`. Recorded as debt.
- **L2** — integrated FR-11/AC-11 summary rows lagged the new tests; corrected in this review round.

## Overrides

None.

## Plan compliance

All 33 tasks across P1-P5 and R1 are checked and the six phase checkpoints exist. Recorded deviations
(`MAX_HP` 200, new embers/loadout/client modules, `getDebugState`, 45 s E2E timeout) are disclosed.
No bosses, endless, audio, or reconnect leaked in.

## Out of scope

Bosses, stoke/flare, revive action, presets, endless, meta-progression, audio, PWA, reconnect,
settings, other arenas.

## Debt

- 60 fps is unmeasured (NFR-1).
- PR CI result was pending at review time.
- L1: the socket-layer damage suite does not independently prove a three-body single shot or the
  3 shots/s cadence; the unit suite does.

## Doc sync

Complete: the manual playtest is PARTIAL, AC-10/AC-11 cite the correct tests, the pierce rate-limit
and enemy `maxHp` changes are documented, and the integrated summary rows were corrected.

## History

| Round | Verdict | Critical | High | Medium | Low |
|---|---|---|---|---|---|
| 1 | BLOCK | 0 | 1 | 3 | 4 |
| 2 | PASS WITH FINDINGS | 0 | 0 | 0 | 2 |
