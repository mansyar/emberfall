# Phase R1 — Review Fixes

| Field | Value |
|---|---|
| Track | `20261202-m1b-night-loop` — M1b: Night Loop |
| Phase | R1 — review fixes (`conductor/tracks/20261202-m1b-night-loop/review.md`) |
| Date | 2026-12-03 |
| Branch | `feat/20261202-m1b-night-loop` |
| Base | `a80546b` (`conductor(review): Record the M1b review and open fixes`) |
| Head under test | `5513dae` (`fix(dawn): trap tab and restore focus around the modal`) |
| Result | **PASS** for the automated gates; Docker, container smoke, and Playwright E2E are primary-owned and were not run in this phase |

The evidence commit follows `5513dae` and changes only this file.

## Findings

| ID | Severity | Fix | Proof |
|---|---|---|---|
| F1 | High | Hit reports are now validated per shot sequence: `(seq, enemyId)` repeats are rejected as `duplicate`, and a sequence may damage at most `stats.pierce + 1` distinct bodies (`pierce`). Both checks run before the global bucket and never consume it. The global bucket stays as a cadence-safe backstop at 20 accepted hits per rolling 1000 ms; reports without `seq` still use the global bucket only. Per-sequence body sets are bounded to 16 sequences, evicted with their shot origin, and cleared in `removePlayer`; shot history (and therefore the body sets) intentionally survives dawn, as it did before. | `tests/unit/damage.test.ts` `per-sequence pierce guard (F1)`: Through and Through ×2, one shot `seq 1`, three bodies accepted, a fourth distinct body → `pierce`, a repeat body → `duplicate`, bucket length 3. Cadence test: three 3-body shots 250 ms apart (9 hits) all accepted. Global cap test with no `seq`: 20 accepted, 21st `rate`. Existing forged-origin, range, damage, downed, and kill tests unchanged and passing. `tests/integration/damage.test.ts` repeats a hit on one body for `seq 1` and gets `accepted: false` with unchanged `enemyHp`. |
| F2 | Medium | `handleFrame` now forwards `decoded.error.code` (`version_mismatch`, `invalid_payload`, `truncated`, …) instead of flattening every codec failure to `protocol_error`. Text frames still get `protocol_error` because they never reach the codec. | `tests/integration/rooms.test.ts`: a hand-built v2 frame (length prefix, version 2, snapshot tag) answers `version_mismatch`, then a v3 join receives `welcome` and a snapshot containing that player. Non-finite state → `invalid_payload`; 3-byte frame → `truncated`. |
| F3 | Medium | `verification/integrated.md` now records the debug-assisted two-player session as **PARTIAL** for balance/feel, naming debug invulnerability and auto-targeting and stating that it proves progression, HUD, offers, picks/stacks, and the Ready skip only. The automated ten-night victory stays PASS; the sibling Blaze playtest is named as the human exit check. | `conductor/tracks/20261202-m1b-night-loop/verification/integrated.md`, header result and manual playtest section. |
| F4 | Medium | `SnapshotEnemy` carries the server's scaled `maxHp` immediately after `hp` on protocol v3 (float32, finite, `(0, 10000]`). The server sends `enemy.maxHp`; the client threads it through interpolation and draws `hp / maxHp`, hiding the bar only at full HP or death. | `tests/unit/protocol.test.ts` fixture/range tests (`maxHp` 0 and 10 001 rejected), `tests/unit/client-enemy-bar.test.ts` 60/120 → 50%, `tests/unit/client-interpolation.test.ts` carries the field, `tests/unit/snapshot-budget.test.ts` 1164 bytes. Integration snapshots decode the new field. |
| F5 | Low | The teammate roster moves to bottom centre (`bottom: 48px`, centred, wrapping row, no fixed item width). Room code stays top right, hint bottom left, ping bottom right; the roster's bottom edge sits 48 px above the viewport bottom while hint/ping sit at 16 px, so the 1280×720 row clears them. `#roster-list` and `.hud-roster-item--downed` markup/hooks are untouched and there is still one roster. | `client/src/styles/hud.css`; `client/src/ui/hud.ts` unchanged. Visual confirmation at 1280×720 with four players belongs to the primary's E2E/screenshot pass. |
| F6 | Low | The remaining pure sim tuning literals (field interval, night pulse, carry cap, spawn distance, fire/Cinder ranges, Cinder fuse, projectile lifetime, contact cap, night/player HP scaling, pulse points per player, night-one Swarmlings) move to `content/src/tuning.ts` as `SIM`. `world.ts` imports the block and re-exports the same constant names, preserving values for callers and tests. Formulas, types, and arena data stay out. | `tests/unit/tuning.test.ts` asserts every alias equals `SIM` and pins the shipped values. |
| F7 | Low | The dawn overlay remembers the element focused on the first open, focuses the first card, traps Tab/Shift+Tab across enabled controls inside the panel, and restores the remembered element on hide only when it is still connected and the overlay actually held focus. `blurInside` still releases WASD. | `client/src/ui/dawn.ts`; the client has no DOM test environment in `vitest.config.ts` (no `jsdom`/`happy-dom` dependency), so the keyboard proof is the primary-owned Playwright E2E rather than a new unit test. |
| F8 | Low | `verification/integrated.md` AC-10 now cites `tests/unit/night.test.ts:290` (night-4 catch-up bank) and `:310` (night-4 dawn join) for the stated behaviour, and `tests/integration/dawn-cards.test.ts:138` as the night-2 integration case, with status PASS (unit) / PARTIAL (integration). | `conductor/tracks/20261202-m1b-night-loop/verification/integrated.md` AC-10. |

## Commands and counts

Run on `7c2f03d` with a clean working tree apart from untracked `.conductor/`.

| Command | Exit | Result |
|---|---|---|
| `bun run verify` | 0 | 101 files typechecked, oxlint clean, 119 files formatted, **42 test files / 492 tests** in 8.46 s, client build 887 modules (`index` 438.05 kB, gzip 133.13 kB), server bundle 140.35 kB |
| `bun run test:integration` | 0 | **9 files / 67 tests** in 11.34 s |
| `bun run test:coverage` | 0 | 42 files / 492 tests; **95.46%** statements, **90.02%** branches, **98.46%** functions, **95.34%** lines (gate 80%) |

Coverage detail: `server/src/sim` 92.47% lines (`world.ts` 90.48%, `loadout.ts` 95.89%,
`embers.ts` 100%, `flow-field.ts` 98.26%), `server/src/rooms.ts` 95.23%, `shared/src` 98.29%.
`client/` remains excluded by design.

No baseline gate was lowered: `bun run verify` tests rose 481 → 492 and integration 65 → 67.
Coverage moved from 95.71/89.88/98.43/95.61 to 95.46/90.02/98.46/95.34 as the new branches and
tests were added; every figure remains far above the 80% gate.

## Acceptance criteria touched

| ID | Previous | Now | Evidence |
|---|---|---|---|
| AC-6 (FR-7) | partial (F1) | **PASS** | The chosen `through_and_through` modifier is applied without the global bucket silently discarding its second and third bodies. `tests/unit/loadout-offers.test.ts` and `tests/integration/dawn-cards.test.ts` still cover offer validity/stacking; the new unit and integration pierce tests cover the modifier's effect. |
| AC-10 (FR-11) | mis-cited | **PASS (unit); PARTIAL (integration)** | Night-4 bank and dawn join: `tests/unit/night.test.ts:290,310`. Integration joins at night 2 only: `tests/integration/dawn-cards.test.ts:138`. |
| AC-11 (FR-14) | partial (F2) | **PASS** | `tests/integration/rooms.test.ts` v2 frame → `version_mismatch`, then v3 join/welcome/snapshot; `tests/unit/protocol.test.ts` keeps the codec-level v2 case. Protocol version stays 3. |
| FR-3 / NFR-5 (F4) | partial | **PASS** | Scaled `maxHp` on the wire and in the client bar; 60/120 renders 50%. |
| FR-12 (F5) | partial | **PASS (layout)** | Roster bottom centre with room/hint/ping clear at 1280×720; hooks preserved. |
| NFR-7 (F6) | partial | **PASS** | `content/src/tuning.ts` `SIM`; `world.ts` imports it and holds no literal tuning values in the moved block. |
| NFR-5 (F7) | partial | **PASS** | Dawn dialog moves focus to the first card, traps Tab/Shift+Tab inside, and restores the pre-open focus after hiding (browser probe below). |
| NFR-1 (regression) | PASS | **PASS** | Snapshot budget 1164/8192 bytes after `maxHp`; 20 Hz unchanged. |

## Regressions checked

- Existing kill, forged-origin, 8 px muzzle, shot fanout, killed-enemy, and out-of-range hit
  integration tests still pass.
- Existing rolling-window expiry and `registerShot` origin-history tests still pass.
- Determinism, night loop, pressure, embers, and loadout suites pass unchanged.
- The codec round-trip for every message, including the new enemy `maxHp`, passes at the
  worst-case 40-enemy/4-player frame.

## Deviations

- Added `tests/unit/client-enemy-bar.test.ts` and `tests/unit/tuning.test.ts` (new test files for
  F4/F6; inside the phase's test scope).
- `content/src/tuning.ts` gained a `SimSettings` interface alongside `SIM`; `content/src/index.ts`
  re-exports `SIM` so tests and future content consumers read one surface.
- `verification/integrated.md` was edited under F3/F8 as the brief directs; no plan, metadata,
  registry, review, or `.conductor/` file was touched.
- No source file outside the brief's `Touches` was modified.

## Primary verification

Independently run by the primary agent on the final tree at `7c2f03d` (plus this evidence edit).

| Check | Result |
|---|---|
| `bun run smoke:container` | exit 0 — `/health` 200 and the client served on host port 32819 |
| `bun run test:e2e:smoke` | exit 0 — `1 passed (16.4s)`; the two-client night HUD, kill, downed, and overlay proof |
| Roster layout at 1280×720 | computed geometry: roster `x=609 w=83` inside playfield `x=10 w=1280`, horizontal centre delta `< 4 px`, roster bottom `48 px` above the playfield bottom |
| Dawn focus (F7) | browser probe: focus moved to `.dawn-card` on open, Tab stayed inside after 8 presses, and the pre-open `#focus-origin` button regained focus after `hide()` |

The two-client E2E is the keyboard/focus and roster proof for F5/F7; the moved roster no longer
overlaps the hint, ping, or room code. Docker build/smoke and E2E therefore no longer remain open.
The sibling Blaze balance/feel playtest remains the human exit check recorded in
`verification/integrated.md`; PR CI remains the completion gate.
